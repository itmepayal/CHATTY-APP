import type {
  GroupKeyEntryInput,
  GroupMessageView,
} from "../api/groups.api";
import { groupsApi } from "../api/groups.api";
import type { MessageReplyPreview } from "../api/messages.api";
import { getBatchPublicKeysApi, getUserPublicKeyApi } from "./e2ee.api";
import {
  E2EE_ALGORITHM_V2,
  PROTOCOL_VERSION,
  aesGcmDecrypt,
  aesGcmEncrypt,
  b64ToBytes,
  buildGroupMessageAad,
  bytesToB64,
  bytesToUtf8,
  deriveSharedAesKey,
  jwkToPrivateBytes,
  jwkToPublicPointBytes,
  parseMediaEnvelope,
  prioritizeKeyVersions,
  randomBytes,
  randomIv,
  utf8ToBytes,
  type EcPrivateJwk,
  type EcPublicJwk,
  type EncryptedMediaMetadata,
} from "./e2eeCrypto";
import { getDeviceId } from "./e2eeDevice";
import { getCachedPlaintext } from "./e2eeKeyStore";
import { E2EE_STATUS, mobileE2EEManager } from "./e2eeManager";
import { hydrateMobileEncryptedMedia } from "./e2eeMedia";
import {
  LEGACY_UNDECRYPTABLE_TEXT,
  PENDING_KEYS_TEXT,
  UNABLE_TO_DECRYPT_TEXT,
  type MessageCryptoState,
} from "./e2eeMessages";

const groupKeyCache = new Map<string, Uint8Array>();
const groupLatest = new Map<string, number>();
const loadingKeys = new Map<string, Promise<number>>();
const lastKeyLoad = new Map<string, number>();

const keyCacheId = (groupId: string, version: number): string =>
  `${String(groupId)}:${Number(version)}`;

function getId(val: unknown): string {
  if (!val) return "";
  if (typeof val === "object") {
    const o = val as { _id?: unknown; id?: unknown; userId?: unknown };
    return String(o._id || o.id || o.userId || "");
  }
  return String(val);
}

function getAllCandidatePrivateKeys(): Array<{ version: number; privateJwk: EcPrivateJwk }> {
  const me = mobileE2EEManager.me;
  if (!me?.privateJwk) return [];
  const out: Array<{ version: number; privateJwk: EcPrivateJwk }> = [
    { version: me.version, privateJwk: me.privateJwk },
  ];
  for (const h of me.history || []) {
    if (h?.privateJwk && h.version !== me.version) {
      out.push({ version: h.version, privateJwk: h.privateJwk });
    }
  }
  return out;
}

export function clearAllGroupKeyCache(): void {
  groupKeyCache.clear();
  groupLatest.clear();
  loadingKeys.clear();
  lastKeyLoad.clear();
}

export function forgetGroupKeys(groupId: string): void {
  const gid = String(groupId);
  groupLatest.delete(gid);
  lastKeyLoad.delete(gid);
  for (const k of Array.from(groupKeyCache.keys())) {
    if (k.startsWith(`${gid}:`)) {
      groupKeyCache.delete(k);
    }
  }
}

export function getGroupLatestVersion(groupId: string): number {
  return groupLatest.get(String(groupId)) || 0;
}

export function hasGroupEncryptionKey(groupId: string, version: number): boolean {
  return groupKeyCache.has(keyCacheId(String(groupId), Number(version)));
}

export function cacheGroupKeyRaw(
  groupId: string,
  version: number,
  raw: Uint8Array,
): void {
  const gid = String(groupId);
  groupKeyCache.set(keyCacheId(gid, version), raw);
  groupLatest.set(gid, Math.max(groupLatest.get(gid) || 0, Number(version)));
}

async function resolvePublicKeysForUsers(
  userIds: string[],
  known?: Record<string, EcPublicJwk | null | undefined>,
): Promise<Record<string, EcPublicJwk>> {
  const me = mobileE2EEManager.me;
  const result: Record<string, EcPublicJwk> = {};
  const missing: string[] = [];

  for (const rawId of userIds) {
    const uid = String(rawId || "").trim();
    if (!uid) continue;
    if (me && uid === String(me.userId) && me.publicJwk) {
      result[uid] = me.publicJwk;
      continue;
    }
    const preset = known?.[uid];
    if (preset?.x && preset?.y) {
      result[uid] = preset;
      continue;
    }
    missing.push(uid);
  }

  if (missing.length > 0) {
    try {
      const batch = await getBatchPublicKeysApi(missing);
      const map = (batch?.publicKeys || {}) as Record<string, EcPublicJwk | null>;
      for (const uid of missing) {
        const pub = map[uid];
        if (pub?.x && pub?.y) {
          result[uid] = pub;
        }
      }
      const list = Array.isArray(batch?.keys)
        ? (batch.keys as Array<{ userId?: string; id?: string; publicKey?: EcPublicJwk }>)
        : [];
      for (const entry of list) {
        const uid = String(entry.userId || entry.id || "");
        if (uid && entry.publicKey?.x && entry.publicKey?.y) {
          result[uid] = entry.publicKey;
        }
      }
    } catch {
      for (const uid of missing) {
        try {
          const single = await getUserPublicKeyApi(uid);
          if (single?.publicKey?.x && single.publicKey?.y) {
            result[uid] = single.publicKey;
          }
        } catch {
          // skip member without public key
        }
      }
    }
  }

  return result;
}

export async function wrapGroupKeyForUser(
  rawGroupKey: Uint8Array,
  targetUserId: string,
  targetPublicJwk?: EcPublicJwk | null,
): Promise<{ wrappedKey: string; iv: string } | null> {
  await mobileE2EEManager.whenReady();
  const me = mobileE2EEManager.me;
  if (!me?.privateJwk || mobileE2EEManager.status !== E2EE_STATUS.READY) {
    throw new Error("e2ee-not-ready");
  }

  let pubJwk = targetPublicJwk || null;
  if (!pubJwk) {
    if (String(targetUserId) === String(me.userId) && me.publicJwk) {
      pubJwk = me.publicJwk;
    } else {
      const fetched = await getUserPublicKeyApi(String(targetUserId));
      pubJwk = fetched?.publicKey || null;
    }
  }
  if (!pubJwk?.x || !pubJwk?.y) {
    return null;
  }

  const shared = deriveSharedAesKey(
    jwkToPrivateBytes(me.privateJwk),
    jwkToPublicPointBytes(pubJwk),
  );
  const iv = randomIv();
  const ct = aesGcmEncrypt(shared, iv, rawGroupKey);
  return {
    wrappedKey: bytesToB64(ct),
    iv: bytesToB64(iv),
  };
}

export async function buildGroupKeyEntries(
  userIds: string[],
  version: number,
  knownPubKeys?: Record<string, EcPublicJwk | null | undefined>,
): Promise<{ raw: Uint8Array; entries: GroupKeyEntryInput[] }> {
  await mobileE2EEManager.whenReady();
  const me = mobileE2EEManager.me;
  if (!me?.privateJwk || mobileE2EEManager.status !== E2EE_STATUS.READY) {
    throw new Error("e2ee-not-ready");
  }

  const uniqueIds = Array.from(
    new Set([String(me.userId), ...userIds.map(String)].filter(Boolean)),
  );
  const pubKeys = await resolvePublicKeysForUsers(uniqueIds, knownPubKeys);
  const raw = randomBytes(32);
  const entries: GroupKeyEntryInput[] = [];

  for (const uid of uniqueIds) {
    const wrapped = await wrapGroupKeyForUser(raw, uid, pubKeys[uid]);
    if (wrapped) {
      entries.push({
        userId: uid,
        version,
        wrappedKey: wrapped.wrappedKey,
        iv: wrapped.iv,
      });
    }
  }

  return { raw, entries };
}

export async function loadGroupKeys(
  groupId: string,
  { force = false }: { force?: boolean } = {},
): Promise<number> {
  const gid = String(groupId || "").trim();
  if (!gid) return 0;

  const existingLoad = loadingKeys.get(gid);
  if (existingLoad) return existingLoad;

  if (!force && Date.now() - (lastKeyLoad.get(gid) || 0) < 10_000) {
    return groupLatest.get(gid) || 0;
  }

  const task = (async () => {
    await mobileE2EEManager.whenReady();
    const me = mobileE2EEManager.me;
    if (!me?.privateJwk || mobileE2EEManager.status !== E2EE_STATUS.READY) {
      return 0;
    }

    const payload = await groupsApi.getGroupKeys(gid);
    const latestVersion = Number(payload?.latestVersion || 0);
    const keys = Array.isArray(payload?.keys) ? payload.keys : [];
    groupLatest.set(gid, latestVersion);

    const candidates = prioritizeKeyVersions(
      getAllCandidatePrivateKeys(),
      me.version,
    );

    for (const k of keys) {
      const ck = keyCacheId(gid, k.version);
      if (groupKeyCache.has(ck) || !k.wrapperPublicKey) continue;

      let pubBytes: Uint8Array;
      try {
        pubBytes = jwkToPublicPointBytes(k.wrapperPublicKey);
      } catch {
        continue;
      }

      const ivBytes = b64ToBytes(k.iv);
      const wrappedBytes = b64ToBytes(k.wrappedKey);

      for (const cand of candidates) {
        try {
          const shared = deriveSharedAesKey(
            jwkToPrivateBytes(cand.privateJwk),
            pubBytes,
          );
          const raw = aesGcmDecrypt(shared, ivBytes, wrappedBytes);
          groupKeyCache.set(ck, raw);
          break;
        } catch {
          // try historical identity key if sender wrapped with an earlier key version
        }
      }
    }

    return latestVersion;
  })().finally(() => {
    loadingKeys.delete(gid);
    lastKeyLoad.set(gid, Date.now());
  });

  loadingKeys.set(gid, task);
  return task;
}

async function getGroupKey(
  groupId: string,
  version: number,
): Promise<Uint8Array | null> {
  const gid = String(groupId);
  const ver = Number(version);
  let k = groupKeyCache.get(keyCacheId(gid, ver));
  if (!k) {
    await loadGroupKeys(gid);
    k = groupKeyCache.get(keyCacheId(gid, ver));
  }
  return k || null;
}

export async function provisionGroupKey(
  groupId: string,
  memberIds: string[],
  version = 1,
): Promise<number> {
  const gid = String(groupId);
  const me = mobileE2EEManager.me;
  if (!me?.userId) return 0;

  const { raw, entries } = await buildGroupKeyEntries(memberIds, version);
  const hasSelf = entries.some((e) => e.userId === String(me.userId));
  if (!hasSelf) return 0;

  try {
    await groupsApi.postGroupKeys(gid, { version, keys: entries });
    cacheGroupKeyRaw(gid, version, raw);
    return version;
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number }; status?: number })
      ?.response?.status ?? (err as { status?: number })?.status;
    if (status === 409) {
      return loadGroupKeys(gid, { force: true });
    }
    throw err;
  }
}

export async function shareGroupKeyWith(
  groupId: string,
  memberIds: string[],
): Promise<void> {
  const gid = String(groupId);
  const ids = Array.from(new Set(memberIds.map(String).filter(Boolean)));
  if (!ids.length) return;

  await mobileE2EEManager.whenReady();
  if (mobileE2EEManager.status !== E2EE_STATUS.READY) return;

  let latest = groupLatest.get(gid) || 0;
  if (!latest) latest = await loadGroupKeys(gid, { force: true });
  if (!latest) return;

  let raw = await getGroupKey(gid, latest);
  if (!raw) {
    latest = await loadGroupKeys(gid, { force: true });
    if (latest) raw = await getGroupKey(gid, latest);
  }
  if (!raw) return;

  const pubKeys = await resolvePublicKeysForUsers(ids);
  const entries: GroupKeyEntryInput[] = [];
  for (const uid of ids) {
    const wrapped = await wrapGroupKeyForUser(raw, uid, pubKeys[uid]);
    if (wrapped) {
      entries.push({
        userId: uid,
        version: latest,
        wrappedKey: wrapped.wrappedKey,
        iv: wrapped.iv,
      });
    }
  }
  if (entries.length > 0) {
    await groupsApi.postGroupKeys(gid, { version: latest, keys: entries });
  }
}

export async function syncPendingGroupKeys(groupId: string): Promise<void> {
  const gid = String(groupId);
  await mobileE2EEManager.whenReady();
  if (mobileE2EEManager.status !== E2EE_STATUS.READY) return;

  let pendingPayload;
  try {
    pendingPayload = await groupsApi.getPendingGroupKeys(gid);
  } catch {
    return;
  }
  if (!pendingPayload || pendingPayload.notEncrypted || !pendingPayload.pending?.length) {
    return;
  }

  await loadGroupKeys(gid);
  const entries: GroupKeyEntryInput[] = [];

  for (const item of pendingPayload.pending) {
    if (!item.publicKey?.x || !item.publicKey?.y) continue;
    for (const ver of item.missingVersions || []) {
      const raw = await getGroupKey(gid, ver);
      if (!raw) continue;
      const wrapped = await wrapGroupKeyForUser(raw, item.userId, item.publicKey);
      if (wrapped) {
        entries.push({
          userId: item.userId,
          version: ver,
          wrappedKey: wrapped.wrappedKey,
          iv: wrapped.iv,
        });
      }
    }
  }

  if (entries.length > 0) {
    await groupsApi.postGroupKeys(gid, { keys: entries });
  }
}

export async function rotateGroupKey(
  groupId: string,
  memberIds: string[],
): Promise<number> {
  const gid = String(groupId);
  const latest = (await loadGroupKeys(gid, { force: true }).catch(() => 0)) ||
    groupLatest.get(gid) ||
    0;
  return provisionGroupKey(gid, memberIds, latest + 1);
}

export async function prepareGroupKeys(
  groupId: string,
  memberIds: string[] = [],
): Promise<number> {
  const gid = String(groupId);
  await mobileE2EEManager.whenReady();
  if (mobileE2EEManager.status !== E2EE_STATUS.READY) return 0;

  const latest = await loadGroupKeys(gid).catch(() => 0);
  if (!latest && memberIds.length > 0) {
    try {
      return await provisionGroupKey(gid, memberIds, 1);
    } catch {
      return loadGroupKeys(gid, { force: true }).catch(() => 0);
    }
  }
  if (latest) {
    void syncPendingGroupKeys(gid).catch(() => {});
  }
  return latest;
}

export async function encryptGroupText(
  groupId: string,
  plaintext: string,
): Promise<{
  text: string;
  iv: string;
  keyVersion: number;
  senderDeviceId: string;
  encryptionVersion: number;
  algorithm: string;
}> {
  await mobileE2EEManager.whenReady();
  const me = mobileE2EEManager.me;
  if (!me?.userId || mobileE2EEManager.status !== E2EE_STATUS.READY) {
    throw new Error("e2ee-not-ready");
  }

  const gid = String(groupId);
  let version = groupLatest.get(gid) || 0;
  if (!version) {
    version = await loadGroupKeys(gid, { force: true });
  }
  if (!version) {
    throw new Error("group-not-encrypted");
  }

  let raw = await getGroupKey(gid, version);
  if (!raw) {
    version = await loadGroupKeys(gid, { force: true });
    if (version) {
      raw = await getGroupKey(gid, version);
    }
  }
  if (!raw) {
    throw new Error("no-group-key");
  }

  const iv = randomIv();
  const aad = buildGroupMessageAad(gid, me.userId, version);
  const ct = aesGcmEncrypt(raw, iv, utf8ToBytes(plaintext), aad);
  return {
    text: bytesToB64(ct),
    iv: bytesToB64(iv),
    keyVersion: version,
    senderDeviceId: await getDeviceId(),
    encryptionVersion: PROTOCOL_VERSION,
    algorithm: E2EE_ALGORITHM_V2,
  };
}

export async function decryptGroupText(
  groupId: string,
  version: number,
  cipherB64: string,
  ivB64: string,
  messageMeta?: {
    id?: string;
    _id?: string;
    senderId?: unknown;
    sender?: unknown;
    encryptionVersion?: number;
    protocolVersion?: string;
    mlsGroupId?: string;
    mlsEpoch?: number;
    algorithm?: string;
  } | null,
): Promise<string> {
  const gid = String(groupId);
  if (
    messageMeta?.protocolVersion === "mls-v3" ||
    messageMeta?.encryptionVersion === 3 ||
    messageMeta?.algorithm === "MLS-RFC9420"
  ) {
    const { mobileMlsCoordinator } = await import("./mlsCoordinator");
    const res = await mobileMlsCoordinator.handleMlsSocketEvent("e2ee:mls:message", {
      id: messageMeta?.id || messageMeta?._id || undefined,
      mlsGroupId: messageMeta?.mlsGroupId || gid,
      epoch: messageMeta?.mlsEpoch ?? 0,
      payload: cipherB64,
    });
    const pt = (res?.result as { plaintextUtf8?: string } | undefined)?.plaintextUtf8;
    if (res?.handled && typeof pt === "string") {
      return pt;
    }
    throw new Error(res?.reason || "MLS_DECRYPTION_UNAVAILABLE");
  }
  if (
    messageMeta?.encryptionVersion != null &&
    Number(messageMeta.encryptionVersion) > PROTOCOL_VERSION
  ) {
    throw new Error("UNSUPPORTED_PROTOCOL_VERSION");
  }

  await mobileE2EEManager.whenReady();
  const ver = Number(version || groupLatest.get(gid) || 0);
  if (!ver) {
    throw new Error("no-group-key");
  }
  let raw = await getGroupKey(gid, ver);
  if (!raw) {
    await loadGroupKeys(gid, { force: true }).catch(() => 0);
    raw = groupKeyCache.get(keyCacheId(gid, ver)) || null;
  }
  if (!raw) {
    throw new Error("no-group-key");
  }

  const isV2 =
    messageMeta?.encryptionVersion === PROTOCOL_VERSION ||
    messageMeta?.algorithm === E2EE_ALGORITHM_V2;
  if (isV2) {
    const senderId = getId(messageMeta?.senderId || messageMeta?.sender);
    if (!senderId) {
      throw new Error("GROUP_V2_MISSING_SENDER");
    }
    const aad = buildGroupMessageAad(gid, senderId, ver);
    const plainBytes = aesGcmDecrypt(raw, b64ToBytes(ivB64), b64ToBytes(cipherB64), aad);
    return bytesToUtf8(plainBytes);
  }

  const plainBytes = aesGcmDecrypt(raw, b64ToBytes(ivB64), b64ToBytes(cipherB64));
  return bytesToUtf8(plainBytes);
}

type DecryptableGroupTarget = {
  id?: string;
  _id?: string;
  groupId?: string;
  senderId?: unknown;
  sender?: unknown;
  senderDeviceId?: string;
  encryptionVersion?: number;
  protocolVersion?: string;
  mlsGroupId?: string;
  mlsEpoch?: number;
  algorithm?: string;
  encryptedMedia?: boolean;
  text?: string;
  encrypted?: boolean;
  e2ee?: boolean;
  iv?: string | null;
  keyVersion?: number | null;
  isDeleted?: boolean;
  decrypted?: boolean;
  decryptFailed?: boolean;
  decryptError?: string | null;
  legacyUndecryptable?: boolean;
  cryptoState?: MessageCryptoState;
  _cipher?: string;
  encryptedMediaMeta?: EncryptedMediaMetadata | null;
  replyTo?: MessageReplyPreview | null;
};

async function decryptGroupField<T extends DecryptableGroupTarget>(
  item: T,
  groupId: string,
  myUserId?: string | null,
): Promise<T> {
  const isEnc = Boolean(item.encrypted || item.e2ee || item.iv);
  const cipher = item._cipher ?? item.text;
  if (!isEnc || !cipher || item.isDeleted) {
    return {
      ...item,
      decrypted: true,
      decryptFailed: false,
      decryptError: null,
      cryptoState: "plaintext",
    };
  }
  if (item.decrypted && !item.decryptFailed && item.text && !item._cipher) {
    return item;
  }

  const msgId = String(item.id || item._id || "");
  if (myUserId && msgId) {
    const cached = await getCachedPlaintext(myUserId, msgId).catch(() => null);
    if (cached !== null) {
      return {
        ...item,
        text: cached,
        _cipher: cipher,
        decrypted: true,
        decryptFailed: false,
        decryptError: null,
        cryptoState: "decrypted",
      };
    }
  }

  if (!item.iv) {
    return {
      ...item,
      text: "",
      _cipher: cipher,
      decrypted: false,
      decryptFailed: true,
      legacyUndecryptable: true,
      decryptError: LEGACY_UNDECRYPTABLE_TEXT,
      cryptoState: "legacy",
    };
  }

  if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
    const waiting =
      mobileE2EEManager.status === E2EE_STATUS.IDLE ||
      mobileE2EEManager.status === E2EE_STATUS.LOADING ||
      mobileE2EEManager.status === E2EE_STATUS.SETTING_UP ||
      mobileE2EEManager.status === E2EE_STATUS.RESTORING;
    return {
      ...item,
      text: "",
      _cipher: cipher,
      decrypted: false,
      decryptFailed: !waiting,
      decryptError: waiting ? PENDING_KEYS_TEXT : UNABLE_TO_DECRYPT_TEXT,
      cryptoState: waiting ? "pending_keys" : "decryption_failed",
    };
  }

  try {
    const ver = item.keyVersion ?? getGroupLatestVersion(groupId);
    const plain = await decryptGroupText(groupId, Number(ver), cipher, item.iv, item);
    const mediaMeta = parseMediaEnvelope(plain);
    return {
      ...item,
      text: mediaMeta ? mediaMeta.caption || "" : plain,
      encryptedMediaMeta: mediaMeta || item.encryptedMediaMeta || null,
      _cipher: cipher,
      decrypted: true,
      decryptFailed: false,
      decryptError: null,
      cryptoState: "decrypted",
    };
  } catch {
    return {
      ...item,
      text: "",
      _cipher: cipher,
      decrypted: false,
      decryptFailed: true,
      decryptError: UNABLE_TO_DECRYPT_TEXT,
      cryptoState: "decryption_failed",
    };
  }
}

export async function decryptGroupMessage<T extends DecryptableGroupTarget>(
  msg: T,
  fallbackGroupId?: string | null,
  myUserId?: string | null,
): Promise<T & DecryptableGroupTarget> {
  const gid = getId(msg.groupId || fallbackGroupId);
  if (!gid) return msg as T & DecryptableGroupTarget;

  let decryptedMsg = await decryptGroupField(
    msg as T & DecryptableGroupTarget,
    gid,
    myUserId,
  );
  if (decryptedMsg.encryptedMedia && decryptedMsg.encryptedMediaMeta) {
    decryptedMsg = await hydrateMobileEncryptedMedia(decryptedMsg);
  }
  if (decryptedMsg.replyTo) {
    const replyTarget = decryptedMsg.replyTo as MessageReplyPreview &
      DecryptableGroupTarget;
    const decReply = await decryptGroupField(
      {
        ...replyTarget,
        keyVersion: replyTarget.keyVersion ?? decryptedMsg.keyVersion,
      },
      gid,
      myUserId,
    );
    return {
      ...decryptedMsg,
      replyTo: decReply as MessageReplyPreview,
    };
  }
  return decryptedMsg;
}

const hasDecryptFailure = (m: DecryptableGroupTarget & { replyTo?: DecryptableGroupTarget | null }) =>
  Boolean(m?.decryptFailed || m?.replyTo?.decryptFailed);

export async function decryptGroupList<T extends DecryptableGroupTarget>(
  list: T[],
  groupId: string,
  myUserId?: string | null,
): Promise<Array<T & DecryptableGroupTarget>> {
  const gid = getId(groupId);
  if (!gid) return list as Array<T & DecryptableGroupTarget>;

  let out = await Promise.all(
    (list || []).map((m) => decryptGroupMessage(m, gid, myUserId)),
  );
  if (
    mobileE2EEManager.status === E2EE_STATUS.READY &&
    out.some(hasDecryptFailure)
  ) {
    await loadGroupKeys(gid, { force: true }).catch(() => 0);
    out = await Promise.all(
      out.map((m) => (hasDecryptFailure(m) ? decryptGroupMessage(m, gid, myUserId) : m)),
    );
  }
  return out;
}

export async function decryptGroupPreview(
  lastMessage: GroupMessageView | null | undefined,
  groupId: string,
  myUserId?: string | null,
): Promise<GroupMessageView | null> {
  if (!lastMessage || typeof lastMessage !== "object") return lastMessage ?? null;
  const gid = getId(groupId);
  if (!gid) return lastMessage;
  return decryptGroupField(lastMessage, gid, myUserId);
}

export async function decryptGroupEdit(params: {
  groupId: string;
  text: string;
  iv?: string | null;
  keyVersion?: number | null;
  encrypted?: boolean;
  senderId?: unknown;
  encryptionVersion?: number;
  protocolVersion?: string;
  mlsGroupId?: string;
  mlsEpoch?: number;
  algorithm?: string;
}): Promise<{
  text: string;
  encryptedMediaMeta?: EncryptedMediaMetadata | null;
  decrypted: boolean;
  decryptFailed: boolean;
}> {
  const gid = getId(params.groupId);
  if (!params.encrypted || !params.iv || !gid) {
    return { text: params.text ?? "", decrypted: true, decryptFailed: false };
  }
  try {
    const ver = params.keyVersion ?? getGroupLatestVersion(gid);
    const plain = await decryptGroupText(gid, Number(ver), params.text, params.iv, params);
    const mediaMeta = parseMediaEnvelope(plain);
    return {
      text: mediaMeta ? mediaMeta.caption || "" : plain,
      encryptedMediaMeta: mediaMeta || null,
      decrypted: true,
      decryptFailed: false,
    };
  } catch {
    return { text: "", decrypted: false, decryptFailed: true };
  }
}
