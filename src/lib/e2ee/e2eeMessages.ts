import type { MessageKeyEnvelope, MessageView } from "../api/messages.api";
import { getUserPublicKeyApi } from "./e2ee.api";
import {
  E2EE_ALGORITHM,
  E2EE_ALGORITHM_V2,
  PROTOCOL_VERSION,
  aesGcmDecrypt,
  aesGcmEncrypt,
  b64ToBytes,
  buildDmMessageAad,
  buildEnvelopeAad,
  bytesToB64,
  bytesToUtf8,
  deriveSharedAesKey,
  generateP256KeyPair,
  jwkToPrivateBytes,
  jwkToPublicPointBytes,
  parseMediaEnvelope,
  publicKeysMatch,
  randomBytes,
  randomIv,
  prioritizeKeyVersions,
  utf8ToBytes,
  type EcPrivateJwk,
  type EncryptedMediaMetadata,
} from "./e2eeCrypto";

export interface PeerKeyChangedEvent {
  peerId: string;
  status: string;
  changed: boolean;
  verified: boolean;
  previousKey?: unknown;
  currentKey?: unknown;
}

const peerKeyChangedListeners = new Set<(event: PeerKeyChangedEvent) => void>();

/** Registers a listener invoked whenever TOFU identity verification detects a peer key change. */
export function onPeerKeyChanged(listener: (event: PeerKeyChangedEvent) => void): () => void {
  peerKeyChangedListeners.add(listener);
  return () => {
    peerKeyChangedListeners.delete(listener);
  };
}
import {
  fetchActiveDevicesForUsers,
  getDeviceId,
  verifyPeerIdentityKey,
} from "./e2eeDevice";
import {
  getCachedPlaintext,
  rekeyCachedPlaintext,
  setCachedPlaintext,
} from "./e2eeKeyStore";
import { E2EE_STATUS, mobileE2EEManager } from "./e2eeManager";
import { hydrateMobileEncryptedMedia } from "./e2eeMedia";

export const UNABLE_TO_DECRYPT_TEXT = "Couldn't decrypt";
export const LEGACY_UNDECRYPTABLE_TEXT = "Sent before encryption was enabled";
export const MISSING_DEVICE_ENVELOPE_TEXT = "Sent to your other device(s)";
export const PENDING_KEYS_TEXT = "Waiting for encryption keys...";

export type MessageCryptoState =
  | "plaintext"
  | "decrypting"
  | "decrypted"
  | "legacy"
  | "missing_device_envelope"
  | "decryption_failed"
  | "pending_keys";

export interface EncryptedMessageResult {
  text: string;
  iv: string;
  keyEnvelopes: MessageKeyEnvelope[];
  senderDeviceId: string;
  keyVersion: number;
  algorithm: string;
  encryptionVersion: number;
}

export type DecryptedMessageFields<T extends Partial<MessageView>> = T & {
  encrypted?: boolean;
  e2ee?: boolean;
  decrypted?: boolean;
  decryptFailed?: boolean;
  decryptError?: string | null;
  legacyUndecryptable?: boolean;
  cryptoState?: MessageCryptoState;
  _cipher?: string;
  encryptedMediaMeta?: EncryptedMediaMetadata | null;
};

const failedDecryptCache = new Map<
  string,
  { cryptoState: MessageCryptoState; decryptError: string; legacyUndecryptable: boolean }
>();
const loggedNotReadyConversations = new Set<string>();

export function clearFailedDecryptCache(): void {
  failedDecryptCache.clear();
  loggedNotReadyConversations.clear();
}

function logDecryptionEventDev(params: {
  messageId: string;
  myDeviceId: string;
  message?: Partial<MessageView> | null;
  envelopesTried: number;
  succeededDeviceId: string | null;
  failureReason?: string | null;
}) {
  const isDev =
    typeof __DEV__ !== "undefined"
      ? Boolean(__DEV__)
      : process.env.NODE_ENV !== "production";
  if (!isDev) return;

  const envelopes = Array.isArray(params.message?.keyEnvelopes)
    ? params.message!.keyEnvelopes
    : [];
  const payload = {
    messageId: params.messageId || "(unknown)",
    myDeviceId: params.myDeviceId || "(unknown)",
    envelopeDeviceIds: envelopes.map((e) => String(e.deviceId)),
    envelopesTried: params.envelopesTried,
    succeededDeviceId: params.succeededDeviceId,
    algorithm: params.message?.algorithm || null,
    keyVersion: params.message?.keyVersion ?? null,
    encryptionVersion: params.message?.encryptionVersion ?? null,
    failureReason: params.failureReason ?? null,
  };
  if (params.failureReason) {
    console.warn("[E2EE Decrypt]", payload);
  } else {
    console.debug("[E2EE Decrypt]", payload);
  }
}

function getIdentityCacheKey(): string {
  const me = mobileE2EEManager.me;
  if (!me?.publicJwk?.x) return "none";
  return `${me.userId}:${me.version}:${me.publicJwk.x.slice(0, 8)}:${me.history?.length || 0}`;
}

interface CandidatePrivateKey {
  version: number;
  privateJwk: EcPrivateJwk;
}

const getId = (v: unknown): string => {
  if (!v) return "";
  if (typeof v === "object") {
    const obj = v as { _id?: unknown; id?: unknown };
    return String(obj._id || obj.id || "");
  }
  return String(v);
};

export const dmPeerOf = (
  msg: Partial<MessageView>,
  meId?: string | null,
): string => {
  const sId = getId(msg?.senderId);
  const rId = getId(msg?.receiverId);
  const myId = getId(meId || mobileE2EEManager.currentUserId);
  if (myId && sId === myId) return rId;
  return sId || rId;
};

/**
 * Encrypts a 1-on-1 message for ALL active devices of the recipient AND ALL active devices of the sender.
 */
export async function encryptForPeer(
  peerId: string,
  plaintext: string,
): Promise<EncryptedMessageResult> {
  await mobileE2EEManager.whenReady();
  const me = mobileE2EEManager.me;
  if (!me?.privateJwk || mobileE2EEManager.status !== E2EE_STATUS.READY) {
    throw new Error("e2ee-not-ready");
  }

  const msgKeyRaw = randomBytes(32);
  const msgIv = randomIv();
  const senderKeyVersion = me.version || 1;
  const myDeviceId = await getDeviceId();
  const dmAad = buildDmMessageAad(me.userId, peerId, myDeviceId, senderKeyVersion);
  const ctBytes = aesGcmEncrypt(msgKeyRaw, msgIv, utf8ToBytes(plaintext), dmAad);

  const destDevices = await fetchActiveDevicesForUsers([peerId, me.userId], { force: true });

  const hasPeerDevice = destDevices.some(
    (d) => String(d.userId) === String(peerId),
  );
  if (!hasPeerDevice) {
    const peerPub = await getUserPublicKeyApi(peerId).catch(() => null);
    if (!peerPub?.publicKey) {
      throw new Error("peer-has-no-key");
    }
    destDevices.push({
      userId: String(peerId),
      deviceId: "default",
      publicKey: peerPub.publicKey,
      keyVersion: 1,
    });
  }

  const primaryPeerDev = destDevices.find((d) => String(d.userId) === String(peerId));
  if (primaryPeerDev?.publicKey && String(peerId) !== String(me.userId)) {
    void verifyPeerIdentityKey(me.userId, String(peerId), primaryPeerDev.publicKey)
      .then((res) => {
        if (res?.changed) {
          const event: PeerKeyChangedEvent = {
            peerId: String(peerId),
            ...res,
          };
          console.warn("[E2EE] Peer identity key changed for", String(peerId));
          for (const listener of peerKeyChangedListeners) {
            try {
              listener(event);
            } catch {}
          }
        }
      })
      .catch(() => {});
  }

  // Check if server's key for myDeviceId differs from our local public key.
  const serverSelfDevice = destDevices.find(
    (d) =>
      String(d.userId).trim() === String(me.userId).trim() &&
      String(d.deviceId).trim() === String(myDeviceId).trim(),
  );
  if (
    serverSelfDevice?.publicKey &&
    me.publicJwk &&
    !publicKeysMatch(serverSelfDevice.publicKey, me.publicJwk)
  ) {
    if (typeof __DEV__ === "undefined" || __DEV__) {
      console.warn(
        "[E2EE] Server public key for myDeviceId differs from local key; wrapping with local key and triggering resync",
        { deviceId: myDeviceId },
      );
    }
    void mobileE2EEManager.resyncDeviceKey().catch(() => {});
  }

  // ALWAYS wrap sender's own myDeviceId envelope with local me.publicJwk, never the server-returned key.
  const filteredDevices = destDevices.filter(
    (d) =>
      !(
        String(d.userId).trim() === String(me.userId).trim() &&
        String(d.deviceId).trim() === String(myDeviceId).trim()
      ),
  );
  if (me.publicJwk) {
    filteredDevices.push({
      userId: String(me.userId),
      deviceId: myDeviceId,
      publicKey: me.publicJwk,
      keyVersion: me.version || 1,
    });
  }

  const seen = new Set<string>();
  const uniqueDevices = filteredDevices.filter((d) => {
    if (!d?.publicKey || !d.deviceId || !d.userId) return false;
    const key = `${d.userId}:${d.deviceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (!uniqueDevices.some((d) => String(d.userId) === String(peerId))) {
    throw new Error("peer-has-no-key");
  }

  const ephem = generateP256KeyPair();
  const ephemPubB64 = bytesToB64(ephem.publicKeyRaw);
  const keyEnvelopes: MessageKeyEnvelope[] = [];

  for (const dev of uniqueDevices) {
    try {
      const targetKeyVersion = dev.keyVersion || 1;
      const wrapKey = deriveSharedAesKey(
        ephem.privateKeyBytes,
        jwkToPublicPointBytes(dev.publicKey),
      );
      const wrapIv = randomIv();
      const envAad = buildEnvelopeAad(dev.userId, dev.deviceId, targetKeyVersion);
      const wrapped = aesGcmEncrypt(wrapKey, wrapIv, msgKeyRaw, envAad);
      keyEnvelopes.push({
        deviceId: String(dev.deviceId),
        userId: String(dev.userId),
        wrappedKey: `v2:${ephemPubB64}:${bytesToB64(wrapped)}`,
        iv: bytesToB64(wrapIv),
        keyVersion: targetKeyVersion,
      });
    } catch {
      // The complete fan-out check below fails the send if any device cannot be wrapped.
    }
  }
  msgKeyRaw.fill(0);
  ephem.privateKeyBytes.fill(0);

  const envelopeIds = new Set(keyEnvelopes.map((e) => `${e.userId}:${e.deviceId}`));
  const missingTargets = uniqueDevices
    .filter((d) => !envelopeIds.has(`${d.userId}:${d.deviceId}`))
    .map((d) => `${d.userId}:${d.deviceId}`);
  if (missingTargets.length) {
    throw new Error(`e2ee-device-envelope-failed:${missingTargets.join(",")}`);
  }

  return {
    text: bytesToB64(ctBytes),
    iv: bytesToB64(msgIv),
    keyEnvelopes,
    senderDeviceId: myDeviceId,
    keyVersion: senderKeyVersion,
    algorithm: E2EE_ALGORITHM_V2,
    encryptionVersion: PROTOCOL_VERSION,
  };
}

export interface DecryptAttemptTrace {
  envelopesTried: number;
  succeededDeviceId: string | null;
}

class DecryptionErrorWithTrace extends Error {
  envelopesTried: number;
  constructor(message: string, envelopesTried: number) {
    super(message);
    this.envelopesTried = envelopesTried;
  }
}

/**
 * Decrypts an encrypted DM payload using:
 *   (a) envelope where deviceId === currentDeviceId
 *   (b) else envelope where deviceId === "default"
 *   (c) else every envelope where userId === me.userId (other devices sharing account identity)
 * trying current + historical private keys and stopping at the first success.
 */
export async function decryptFromPeer(
  peerId: string,
  cipherB64: string,
  ivB64: string,
  message?: Partial<MessageView> | null,
  trace?: DecryptAttemptTrace,
): Promise<string> {
  if (
    mobileE2EEManager.status === E2EE_STATUS.IDLE ||
    mobileE2EEManager.status === E2EE_STATUS.LOADING ||
    mobileE2EEManager.status === E2EE_STATUS.SETTING_UP ||
    mobileE2EEManager.status === E2EE_STATUS.RESTORING
  ) {
    await mobileE2EEManager.whenReady();
  }
  const me = mobileE2EEManager.me;
  const currentDeviceId = await getDeviceId();
  const msgId = getId(message?.id || message?._id);
  const envelopes = Array.isArray(message?.keyEnvelopes)
    ? message!.keyEnvelopes
    : [];
  const msgMeta = message as {
    keyVersion?: number;
    encryptionVersion?: number;
    protocolVersion?: string;
    mlsGroupId?: string;
    mlsEpoch?: number;
    algorithm?: string;
    senderDeviceId?: string;
  } | null;
  if (
    msgMeta?.protocolVersion === "mls-v3" ||
    msgMeta?.encryptionVersion === 3 ||
    msgMeta?.algorithm === "MLS-RFC9420"
  ) {
    const { mobileMlsCoordinator } = await import("./mlsCoordinator");
    const res = await mobileMlsCoordinator.handleMlsSocketEvent("e2ee:mls:message", {
      id: msgId || undefined,
      mlsGroupId: msgMeta?.mlsGroupId,
      epoch: msgMeta?.mlsEpoch ?? 0,
      payload: cipherB64,
    });
    const pt = (res?.result as { plaintextUtf8?: string } | undefined)?.plaintextUtf8;
    if (res?.handled && typeof pt === "string") {
      return pt;
    }
    throw new DecryptionErrorWithTrace(res?.reason || "MLS_DECRYPTION_UNAVAILABLE", 0);
  }
  if (msgMeta?.encryptionVersion != null && Number(msgMeta.encryptionVersion) > PROTOCOL_VERSION) {
    throw new DecryptionErrorWithTrace("UNSUPPORTED_PROTOCOL_VERSION", 0);
  }
  const messageKeyVersion = msgMeta?.keyVersion ?? null;
  const isV2 =
    msgMeta?.encryptionVersion === PROTOCOL_VERSION ||
    msgMeta?.algorithm === E2EE_ALGORITHM_V2;
  const cacheKey = msgId ? `${msgId}:${String(cipherB64 || "").slice(0, 24)}` : null;

  if (trace) {
    trace.envelopesTried = 0;
    trace.succeededDeviceId = null;
  }

  if (!me?.privateJwk || mobileE2EEManager.status !== E2EE_STATUS.READY) {
    throw new DecryptionErrorWithTrace("e2ee-not-ready", 0);
  }

  if (cacheKey) {
    const cached = await getCachedPlaintext(me.userId, cacheKey);
    if (typeof cached === "string") {
      return cached;
    }
  }
  const clientId = typeof message?.clientId === "string" ? message.clientId : "";
  if (clientId) {
    const cidKey = `${clientId}:${String(cipherB64 || "").slice(0, 24)}`;
    const cachedByCid = await getCachedPlaintext(me.userId, cidKey);
    if (typeof cachedByCid === "string") {
      if (cacheKey) {
        await rekeyCachedPlaintext(me.userId, cidKey, cacheKey, cachedByCid);
      }
      return cachedByCid;
    }
  }

  const candidateKeys: CandidatePrivateKey[] = [
    { version: me.version || 1, privateJwk: me.privateJwk },
    ...[...(me.history || [])]
      .reverse()
      .filter((k) => Boolean(k?.privateJwk?.d))
      .map((k) => ({ version: k.version || 1, privateJwk: k.privateJwk })),
  ];

  const normMyId = String(me.userId).trim();
  const normDevId = String(currentDeviceId).trim();
  const msgSenderId = getId(message?.senderId) || String(peerId || "").trim();
  const msgReceiverId =
    getId(message?.receiverId) ||
    (msgSenderId === normMyId ? String(peerId || "").trim() : normMyId);
  const msgSenderDeviceId = String(msgMeta?.senderDeviceId || "default");
  const dmAad = isV2
    ? buildDmMessageAad(
        msgSenderId,
        msgReceiverId,
        msgSenderDeviceId,
        Number(messageKeyVersion || 1),
      )
    : undefined;
  const myEnvelopes = envelopes.filter(
    (e) => String(e.userId).trim() === normMyId,
  );
  const cipherBytes = b64ToBytes(cipherB64);
  const msgIvBytes = b64ToBytes(ivB64);

  if (envelopes.length > 0) {
    // Priority: (a) own deviceId -> (b) "default" -> (c) every other envelope for my userId
    const exactEnvelopes = myEnvelopes.filter(
      (e) => String(e.deviceId).trim() === normDevId,
    );
    const defaultEnvelopes = myEnvelopes.filter(
      (e) =>
        String(e.deviceId).trim() === "default" &&
        !exactEnvelopes.includes(e),
    );
    const otherMyEnvelopes = myEnvelopes.filter(
      (e) =>
        !exactEnvelopes.includes(e) &&
        !defaultEnvelopes.includes(e),
    );
    const orderedEnvelopes = [
      ...exactEnvelopes,
      ...defaultEnvelopes,
      ...otherMyEnvelopes,
    ];

    if (orderedEnvelopes.length === 0) {
      throw new DecryptionErrorWithTrace("MISSING_DEVICE_ENVELOPE", 0);
    }

    let envelopesTried = 0;
    for (const env of orderedEnvelopes) {
      envelopesTried += 1;
      if (trace) trace.envelopesTried = envelopesTried;

      const targetVersion =
        (env as { keyVersion?: number }).keyVersion ?? messageKeyVersion ?? null;
      const orderedKeys = prioritizeKeyVersions(candidateKeys, targetVersion);
      const rawWrapped =
        typeof env.wrappedKey === "string" && env.wrappedKey
          ? env.wrappedKey
          : typeof (env as { encryptedKey?: string }).encryptedKey === "string"
            ? (env as { encryptedKey?: string }).encryptedKey!
            : "";

      for (const kEntry of orderedKeys) {
        try {
          let rawMsgKey: Uint8Array | null = null;
          const privBytes = jwkToPrivateBytes(kEntry.privateJwk);

          if (rawWrapped.startsWith("v2:")) {
            const parts = rawWrapped.split(":");
            if (parts.length !== 3 || !parts[1] || !parts[2]) {
              throw new Error("Malformed v2 wrappedKey; expected v2:<ephemeralPub>:<wrapped>");
            }
            const ephemPubRaw = b64ToBytes(parts[1]);
            const wrappedBytes = b64ToBytes(parts[2]);
            const wrapKey = deriveSharedAesKey(privBytes, ephemPubRaw);
            const envAad = isV2
              ? buildEnvelopeAad(
                  env.userId || me.userId,
                  env.deviceId || currentDeviceId,
                  (env as { keyVersion?: number }).keyVersion || 1,
                )
              : undefined;
            rawMsgKey = aesGcmDecrypt(
              wrapKey,
              b64ToBytes(env.iv),
              wrappedBytes,
              envAad,
            );
          } else if (!isV2 && peerId && rawWrapped) {
            const isMine = getId(message?.senderId) === getId(me.userId);
            const senderPubRes = await getUserPublicKeyApi(
              isMine ? me.userId : peerId,
            ).catch(() => null);
            if (senderPubRes?.publicKey) {
              const wrapKey = deriveSharedAesKey(
                privBytes,
                jwkToPublicPointBytes(senderPubRes.publicKey),
              );
              rawMsgKey = aesGcmDecrypt(
                wrapKey,
                b64ToBytes(env.iv),
                b64ToBytes(rawWrapped),
              );
            }
          }

          if (rawMsgKey) {
            const ptBytes = aesGcmDecrypt(rawMsgKey, msgIvBytes, cipherBytes, dmAad);
            rawMsgKey.fill(0);
            const decoded = bytesToUtf8(ptBytes);
            if (trace) trace.succeededDeviceId = String(env.deviceId);
            if (cacheKey) {
              await setCachedPlaintext(me.userId, cacheKey, decoded);
            }
            return decoded;
          }
        } catch {
          // Try historical/current private keys and other same-user envelopes before failing.
        }
      }
    }

    throw new DecryptionErrorWithTrace("MESSAGE_DECRYPTION_FAILED", envelopesTried);
  }

  if (isV2) {
    throw new DecryptionErrorWithTrace("MESSAGE_DECRYPTION_FAILED", 0);
  }

  // Legacy pairwise fallback across current + rotated private keys (v1 only)
  if (peerId && envelopes.length === 0) {
    const peerPub = await getUserPublicKeyApi(peerId).catch(() => null);
    if (peerPub?.publicKey) {
      const peerPoint = jwkToPublicPointBytes(peerPub.publicKey);
      for (const kEntry of candidateKeys) {
        try {
          const sharedKey = deriveSharedAesKey(
            jwkToPrivateBytes(kEntry.privateJwk),
            peerPoint,
          );
          const ptBytes = aesGcmDecrypt(sharedKey, msgIvBytes, cipherBytes);
          const decoded = bytesToUtf8(ptBytes);
          if (cacheKey) {
            await setCachedPlaintext(me.userId, cacheKey, decoded);
          }
          return decoded;
        } catch {}
      }
    }
  }

  throw new DecryptionErrorWithTrace("MESSAGE_DECRYPTION_FAILED", 0);
}

function needsDecrypt(m: Partial<MessageView> & { decrypted?: boolean; _cipher?: string }): boolean {
  return Boolean(
    m &&
      (m.encrypted || m.e2ee) &&
      !m.decrypted &&
      !m.isDeleted &&
      (m._cipher ?? m.text),
  );
}

export async function decryptDmMessage<T extends Partial<MessageView>>(
  m: T,
  meId?: string | null,
  fallbackPeer?: string | null,
  opts?: { force?: boolean },
): Promise<DecryptedMessageFields<T>> {
  if (!m) return m as DecryptedMessageFields<T>;
  const existing = m as DecryptedMessageFields<T>;
  const hasEnvelope = Boolean(existing.keyEnvelopes?.length);
  const hasCryptoMetadata = Boolean(existing.iv || hasEnvelope);
  const isEnc = Boolean(existing.encrypted || existing.e2ee || hasCryptoMetadata);

  if ((!isEnc && !hasCryptoMetadata) || existing.isDeleted) {
    return {
      ...existing,
      decrypted: true,
      decryptFailed: false,
      cryptoState: "plaintext",
      decryptError: null,
    };
  }

  if (existing.decrypted && existing.text && !existing.decryptFailed) {
    return {
      ...existing,
      cryptoState: "decrypted",
    };
  }

  const msgId = getId(existing.id || existing._id);
  const currentDeviceId = await getDeviceId();

  const cipher = existing._cipher ?? existing.text ?? "";
  if (!existing.iv && !hasEnvelope) {
    // No encryption metadata means old plaintext: display it as-is. A message
    // marked encrypted with no metadata is legacy undecryptable, and must hide cipher.
    if (!existing.encrypted && !existing.e2ee) {
      return { ...existing, decrypted: true, decryptFailed: false, cryptoState: "plaintext", decryptError: null };
    }
    logDecryptionEventDev({
      messageId: msgId,
      myDeviceId: currentDeviceId,
      message: existing,
      envelopesTried: 0,
      succeededDeviceId: null,
      failureReason: "missing_iv_and_envelopes_legacy",
    });
    return {
      ...existing,
      text: "",
      _cipher: cipher || undefined,
      decrypted: false,
      decryptFailed: true,
      legacyUndecryptable: true,
      cryptoState: "legacy",
      decryptError: LEGACY_UNDECRYPTABLE_TEXT,
    };
  }
  if (!existing.iv || !cipher) {
    logDecryptionEventDev({
      messageId: msgId,
      myDeviceId: currentDeviceId,
      message: existing,
      envelopesTried: 0,
      succeededDeviceId: null,
      failureReason: !existing.iv ? "missing_iv" : "missing_ciphertext",
    });
    return {
      ...existing,
      text: "",
      _cipher: cipher || undefined,
      decrypted: false,
      decryptFailed: true,
      legacyUndecryptable: false,
      cryptoState: "decryption_failed",
      decryptError: UNABLE_TO_DECRYPT_TEXT,
    };
  }

  const failCacheKey = msgId
    ? `${msgId}:${getIdentityCacheKey()}:${currentDeviceId}`
    : "";
  if (!opts?.force && failCacheKey && failedDecryptCache.has(failCacheKey)) {
    const cachedFail = failedDecryptCache.get(failCacheKey)!;
    return {
      ...existing,
      text: "",
      _cipher: cipher,
      decrypted: false,
      decryptFailed: true,
      cryptoState: cachedFail.cryptoState,
      decryptError: cachedFail.decryptError,
      legacyUndecryptable: cachedFail.legacyUndecryptable,
    };
  }

  const peer = dmPeerOf(existing, meId) || String(fallbackPeer || "");
  const uidForInit = getId(meId || mobileE2EEManager.currentUserId);
  const trace: DecryptAttemptTrace = { envelopesTried: 0, succeededDeviceId: null };

  const buildNotReadyResult = (): DecryptedMessageFields<T> => {
    const st = mobileE2EEManager.status;
    const isCryptoUnavailable = st === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE;
    const isErrorState = isCryptoUnavailable || st === E2EE_STATUS.ERROR;
    const convKey = `${peer || fallbackPeer || "global"}:${st}`;
    if (!loggedNotReadyConversations.has(convKey)) {
      loggedNotReadyConversations.add(convKey);
      logDecryptionEventDev({
        messageId: msgId,
        myDeviceId: currentDeviceId,
        message: existing,
        envelopesTried: 0,
        succeededDeviceId: null,
        failureReason: isCryptoUnavailable
          ? "crypto_unavailable"
          : `e2ee-not-ready (${st})`,
      });
    }
    return {
      ...existing,
      text: "",
      _cipher: cipher,
      decrypted: false,
      decryptFailed: true,
      legacyUndecryptable: false,
      cryptoState: isErrorState ? "decryption_failed" : "pending_keys",
      decryptError: isCryptoUnavailable
        ? "Couldn't decrypt (crypto unavailable)"
        : isErrorState
          ? UNABLE_TO_DECRYPT_TEXT
          : PENDING_KEYS_TEXT,
    };
  };

  if (mobileE2EEManager.status === E2EE_STATUS.IDLE && uidForInit) {
    await mobileE2EEManager.init(uidForInit).catch(() => {});
  } else if (
    mobileE2EEManager.status === E2EE_STATUS.LOADING ||
    mobileE2EEManager.status === E2EE_STATUS.SETTING_UP ||
    mobileE2EEManager.status === E2EE_STATUS.RESTORING
  ) {
    await mobileE2EEManager.whenReady(5000).catch(() => {});
  }

  if (mobileE2EEManager.status !== E2EE_STATUS.READY || !mobileE2EEManager.me?.privateJwk) {
    return buildNotReadyResult();
  }

  const runDecrypt = async (): Promise<DecryptedMessageFields<T>> => {
    const plaintext = await decryptFromPeer(peer, cipher, existing.iv!, existing, trace);
    if (failCacheKey) failedDecryptCache.delete(failCacheKey);
    if (trace.envelopesTried > 0) {
      logDecryptionEventDev({
        messageId: msgId,
        myDeviceId: currentDeviceId,
        message: existing,
        envelopesTried: trace.envelopesTried,
        succeededDeviceId: trace.succeededDeviceId,
      });
    }
    const mediaMeta = parseMediaEnvelope(plaintext);
    let out: DecryptedMessageFields<T> = {
      ...existing,
      text: mediaMeta ? mediaMeta.caption || "" : plaintext,
      encryptedMediaMeta:
        mediaMeta ||
        (existing as { encryptedMediaMeta?: EncryptedMediaMetadata | null }).encryptedMediaMeta ||
        null,
      decrypted: true,
      decryptFailed: false,
      legacyUndecryptable: false,
      cryptoState: "decrypted",
      decryptError: null,
    };
    delete out._cipher;
    if ((out as { encryptedMedia?: boolean }).encryptedMedia && out.encryptedMediaMeta) {
      out = await hydrateMobileEncryptedMedia(out);
    }
    if (out.replyTo && (out.replyTo.encrypted || (out.replyTo as { e2ee?: boolean }).e2ee)) {
      out.replyTo = await decryptDmMessage(out.replyTo as any, meId, peer);
    }
    return out;
  };

  try {
    return await runDecrypt();
  } catch (firstErr: any) {
    let finalErr = firstErr;
    if (firstErr?.message === "e2ee-not-ready") {
      await mobileE2EEManager.whenReady(5000).catch(() => {});
      if (mobileE2EEManager.status === E2EE_STATUS.READY && mobileE2EEManager.me?.privateJwk) {
        try {
          return await runDecrypt();
        } catch (retryErr: any) {
          finalErr = retryErr;
        }
      }
    }

    const reason = String(finalErr?.message || "unknown");
    if (reason === "e2ee-not-ready") {
      return buildNotReadyResult();
    }

    const triedCount =
      typeof finalErr?.envelopesTried === "number"
        ? finalErr.envelopesTried
        : trace.envelopesTried;
    logDecryptionEventDev({
      messageId: msgId,
      myDeviceId: currentDeviceId,
      message: existing,
      envelopesTried: triedCount,
      succeededDeviceId: null,
      failureReason: reason,
    });

    const isMissingEnvelope =
      reason === "MISSING_DEVICE_ENVELOPE" ||
      reason === "DECRYPTION_KEY_UNAVAILABLE";
    const cryptoState: MessageCryptoState = isMissingEnvelope
      ? "missing_device_envelope"
      : "decryption_failed";
    const decryptError = isMissingEnvelope
      ? MISSING_DEVICE_ENVELOPE_TEXT
      : UNABLE_TO_DECRYPT_TEXT;

    if (failCacheKey) {
      failedDecryptCache.set(failCacheKey, {
        cryptoState,
        decryptError,
        legacyUndecryptable: false,
      });
    }

    return {
      ...existing,
      text: "",
      _cipher: cipher,
      decrypted: false,
      decryptFailed: true,
      cryptoState,
      decryptError,
      legacyUndecryptable: false,
    };
  }
}

export async function decryptDmList<T extends Partial<MessageView>>(
  list: T[],
  meId?: string | null,
  fallbackPeer?: string | null,
): Promise<Array<DecryptedMessageFields<T>>> {
  if (!Array.isArray(list) || !list.length) return [];
  return Promise.all(list.map((m) => decryptDmMessage(m, meId, fallbackPeer)));
}

export async function decryptDmPreview<T extends Partial<MessageView>>(
  lm: T | null | undefined,
  peerId?: string | null,
  meId?: string | null,
): Promise<DecryptedMessageFields<T> | null> {
  if (!lm || typeof lm !== "object") return null;
  if (!(lm.encrypted || lm.e2ee || lm.iv || lm.keyEnvelopes?.length) || lm.isDeleted) {
    return lm as DecryptedMessageFields<T>;
  }
  return decryptDmMessage(lm, meId, peerId);
}

export function getDisplayMessageText(
  m?: Partial<MessageView> & {
    decrypted?: boolean;
    decryptFailed?: boolean;
    decryptError?: string | null;
  } | null,
): string {
  if (!m) return "";
  if (m.decryptFailed || ((m.encrypted || m.e2ee) && !m.decrypted)) {
    return m.decryptError || UNABLE_TO_DECRYPT_TEXT;
  }
  return m.text ?? "";
}
