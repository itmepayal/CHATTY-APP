import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  randomBytes,
} from "./e2eeCrypto";

const isNativeSecure = Platform.OS !== "web";

const PREFIX_KEY = "chatty_e2ee_key_";
const PREFIX_KEY_HISTORY = "chatty_e2ee_khist_";
const PREFIX_VAULT = "chatty_e2ee_vault_";
const PREFIX_PLAINTEXT_CACHE = "chatty_e2ee_pt_";
const PREFIX_PT_MSG = "chatty_e2ee_pt_m_";
const PREFIX_PT_INDEX = "chatty_e2ee_pt_idx_";
const PREFIX_KEYS_HEALTHY = "chatty_e2ee_healthy_";
const PREFIX_TRUSTED_PEER = "chatty_e2ee_peer_";
const PREFIX_PENDING_LINK = "chatty_e2ee_v2_link_";
const SECURE_STORAGE_ERROR =
  "E2EE_SECURE_STORAGE_UNAVAILABLE: Chatty cannot access protected key storage on this device. Encryption is paused; your existing keys have not been replaced.";

export interface MobileE2EEKeyVersionEntry {
  version: number;
  privateJwk: {
    kty: string;
    crv: string;
    d: string;
    x: string;
    y: string;
  };
  publicJwk: {
    kty: string;
    crv: string;
    x: string;
    y: string;
  };
  createdAt: string;
}

export interface MobileE2EEKeyRecord {
  userId: string;
  privateJwk: {
    kty: string;
    crv: string;
    d: string;
    x: string;
    y: string;
  };
  publicJwk: {
    kty: string;
    crv: string;
    x: string;
    y: string;
  };
  version: number;
  history?: MobileE2EEKeyVersionEntry[];
  historyKeys?: string[];
  updatedAt: string;
}

const memoryPlaintextCache = new Map<string, string>();

function sanitizeIdForKey(userId: string): string {
  return String(userId).trim().replace(/[^a-zA-Z0-9._-]/g, "_");
}

function getStorageAdapter() {
  const m = AsyncStorage as unknown as {
    getItem?: (k: string) => Promise<string | null>;
    setItem?: (k: string, v: string) => Promise<void>;
    removeItem?: (k: string) => Promise<void>;
    default?: {
      getItem?: (k: string) => Promise<string | null>;
      setItem?: (k: string, v: string) => Promise<void>;
      removeItem?: (k: string) => Promise<void>;
    };
  };
  return typeof m?.getItem === "function" ? m : m?.default ?? null;
}

async function secureReadItemWithSource(
  key: string,
): Promise<{ value: string | null; backend: "SecureStore" | "none" }> {
  await assertSecureStorageAvailable();
  let value: string | null;
  try {
    value = await SecureStore.getItemAsync(key);
  } catch {
    throw new Error(SECURE_STORAGE_ERROR);
  }
  if (value !== null && value !== undefined) {
    return { value, backend: "SecureStore" };
  }

  // Migrate an old ordinary-storage record only after secure write/read-back.
  const legacyStore = getStorageAdapter();
  const legacyValue = await legacyStore?.getItem?.(key);
  if (legacyValue == null) return { value: null, backend: "none" };
  try {
    await SecureStore.setItemAsync(key, legacyValue, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED,
    });
    const verified = await SecureStore.getItemAsync(key);
    if (verified !== legacyValue) throw new Error("Secure storage migration mismatch");
    await legacyStore?.removeItem?.(key);
    return { value: verified, backend: "SecureStore" };
  } catch {
    throw new Error(SECURE_STORAGE_ERROR);
  }
}

async function secureReadItem(key: string): Promise<string | null> {
  const { value } = await secureReadItemWithSource(key);
  return value;
}

async function secureWriteItemWithSource(
  key: string,
  value: string,
): Promise<"SecureStore"> {
  await assertSecureStorageAvailable();
  try {
    await SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED,
    });
    if ((await SecureStore.getItemAsync(key)) !== value) {
      throw new Error("Secure storage read-back mismatch");
    }
    await getStorageAdapter()?.removeItem?.(key);
    return "SecureStore";
  } catch {
    throw new Error(SECURE_STORAGE_ERROR);
  }
}

async function secureWriteItem(key: string, value: string): Promise<void> {
  await secureWriteItemWithSource(key, value);
}

function logKeyStoreDev(params: {
  action: "saveKeyRecord" | "getKeyRecord";
  backend: "SecureStore" | "none";
  present: boolean;
  hasPrivateJwk: boolean;
  hasPublicJwk: boolean;
  byteLength: number;
  version: number | null;
}) {
  const isDev =
    typeof __DEV__ !== "undefined"
      ? Boolean(__DEV__)
      : process.env.NODE_ENV !== "production";
  if (!isDev || process.env.NODE_ENV === "test") return;
  // Do not put account IDs or key-state breadcrumbs into application logs.
  void params;
}

async function secureDeleteItem(key: string): Promise<void> {
  const asyncStore = getStorageAdapter();
  await assertSecureStorageAvailable();
  try {
    await SecureStore.deleteItemAsync(key);
    await asyncStore?.removeItem?.(key);
  } catch {
    throw new Error(SECURE_STORAGE_ERROR);
  }
}

export async function assertSecureStorageAvailable(): Promise<void> {
  if (
    !isNativeSecure ||
    typeof SecureStore?.isAvailableAsync !== "function" ||
    typeof SecureStore?.getItemAsync !== "function" ||
    typeof SecureStore?.setItemAsync !== "function"
  ) {
    throw new Error(SECURE_STORAGE_ERROR);
  }
  try {
    if (!(await SecureStore.isAvailableAsync())) throw new Error("Unavailable");
  } catch {
    throw new Error(SECURE_STORAGE_ERROR);
  }
}

function makeHistoryEntryKey(uid: string, entry: MobileE2EEKeyVersionEntry): string {
  const tag = sanitizeIdForKey(String(entry.publicJwk?.x || "").slice(0, 12) || "k");
  return `${PREFIX_KEY_HISTORY}${sanitizeIdForKey(uid)}_v${entry.version || 1}_${tag}`;
}

function dedupeHistory(entries: MobileE2EEKeyVersionEntry[]): MobileE2EEKeyVersionEntry[] {
  const out: MobileE2EEKeyVersionEntry[] = [];
  const seen = new Set<string>();
  for (const h of entries) {
    if (!h?.privateJwk?.d || !h?.publicJwk?.x || !h?.publicJwk?.y) continue;
    const sig = `${h.version || 1}:${h.publicJwk.x}:${h.publicJwk.y}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(h);
  }
  return out;
}

/**
 * Generates a high-entropy 256-bit recovery key formatted into 8 groups of 8 hex characters.
 */
export const generateRecoveryKey = (): string => {
  const bytes = randomBytes(32);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return hex.match(/.{1,8}/g)?.join("-") || hex;
};

/**
 * Saves a user's cryptographic identity in hardware-backed secure storage.
 * Key history is stored in separate per-version entries so the main SecureStore item stays well under 2KB.
 */
export const saveKeyRecord = async (
  userId: string,
  record: {
    privateJwk: MobileE2EEKeyRecord["privateJwk"];
    publicJwk: MobileE2EEKeyRecord["publicJwk"];
    version?: number;
    history?: MobileE2EEKeyVersionEntry[];
  },
): Promise<MobileE2EEKeyRecord> => {
  if (!userId) throw new Error("userId is required to persist keys.");
  if (!record.privateJwk || !record.publicJwk) {
    throw new Error("Valid private and public JWK are required.");
  }

  const uid = String(userId);
  const storageKey = `${PREFIX_KEY}${sanitizeIdForKey(uid)}`;
  const existing = await getKeyRecord(uid);

  const mergedHistory = dedupeHistory(
    Array.isArray(record.history)
      ? [...record.history]
      : Array.isArray(existing?.history)
        ? [...existing.history]
        : [],
  );

  const historyKeys: string[] = [];
  for (const entry of mergedHistory) {
    const hKey = makeHistoryEntryKey(uid, entry);
    historyKeys.push(hKey);
    await secureWriteItem(hKey, JSON.stringify(entry));
  }

  const normalizedPrivateJwk: MobileE2EEKeyRecord["privateJwk"] = {
    kty: "EC",
    crv: "P-256",
    d: record.privateJwk.d,
    x: record.privateJwk.x,
    y: record.privateJwk.y,
  };

  const diskPayload: Omit<MobileE2EEKeyRecord, "history"> = {
    userId: uid,
    privateJwk: normalizedPrivateJwk,
    publicJwk: {
      kty: "EC",
      crv: "P-256",
      x: record.publicJwk.x,
      y: record.publicJwk.y,
    },
    version: record.version || 1,
    historyKeys,
    updatedAt: new Date().toISOString(),
  };

  const serializedPayload = JSON.stringify(diskPayload);
  const backend = await secureWriteItemWithSource(storageKey, serializedPayload);
  // Replace the manifest before pruning prior entries. If any earlier write
  // fails, the old main record and all of its history remain usable.
  if (existing?.historyKeys?.length) {
    const keepSet = new Set(historyKeys);
    for (const oldKey of existing.historyKeys) {
      if (!keepSet.has(oldKey)) await secureDeleteItem(oldKey);
    }
  }
  logKeyStoreDev({
    action: "saveKeyRecord",
    backend,
    present: true,
    hasPrivateJwk: Boolean(normalizedPrivateJwk.d),
    hasPublicJwk: Boolean(diskPayload.publicJwk.x && diskPayload.publicJwk.y),
    byteLength: serializedPayload.length,
    version: diskPayload.version,
  });

  return {
    ...diskPayload,
    history: mergedHistory,
  };
};

/**
 * Archives the current active key pair into `history` and stores the newly rotated active key.
 */
export const rotateKeyRecord = async (
  userId: string,
  next: {
    privateJwk: MobileE2EEKeyRecord["privateJwk"];
    publicJwk: MobileE2EEKeyRecord["publicJwk"];
    nextVersion?: number;
  },
): Promise<MobileE2EEKeyRecord> => {
  const uid = String(userId);
  const existing = await getKeyRecord(uid);
  const history = Array.isArray(existing?.history) ? [...existing.history] : [];

  if (existing?.privateJwk && existing?.publicJwk) {
    const prevVersion = existing.version || 1;
    const exists = history.some(
      (h) =>
        h.version === prevVersion &&
        h.publicJwk?.x === existing.publicJwk.x &&
        h.publicJwk?.y === existing.publicJwk.y,
    );
    if (!exists) {
      history.push({
        version: prevVersion,
        privateJwk: existing.privateJwk,
        publicJwk: existing.publicJwk,
        createdAt: existing.updatedAt || new Date().toISOString(),
      });
    }
  }

  const version =
    typeof next.nextVersion === "number" && next.nextVersion >= 1
      ? next.nextVersion
      : (existing?.version || 1) + 1;

  return saveKeyRecord(uid, {
    privateJwk: next.privateJwk,
    publicJwk: next.publicJwk,
    version,
    history,
  });
};

/**
 * Retrieves a user's cryptographic identity from secure storage (including separated history entries).
 */
export const getKeyRecord = async (
  userId: string,
): Promise<MobileE2EEKeyRecord | null> => {
  if (!userId) return null;
  const uid = String(userId);
  const storageKey = `${PREFIX_KEY}${sanitizeIdForKey(uid)}`;

  const { value: raw, backend } = await secureReadItemWithSource(storageKey);
  if (!raw) {
      logKeyStoreDev({
        action: "getKeyRecord",
        backend,
        present: false,
        hasPrivateJwk: false,
        hasPublicJwk: false,
        byteLength: 0,
        version: null,
      });
    return null;
  }
  let parsed: MobileE2EEKeyRecord;
  try {
    parsed = JSON.parse(raw) as MobileE2EEKeyRecord;
  } catch {
    throw new Error("E2EE_KEY_RECORD_INVALID: Stored encryption identity is unreadable; it was not replaced.");
  }
    logKeyStoreDev({
      action: "getKeyRecord",
      backend,
      present: true,
      hasPrivateJwk: Boolean(parsed?.privateJwk?.d),
      hasPublicJwk: Boolean(parsed?.publicJwk?.x && parsed?.publicJwk?.y),
      byteLength: raw.length,
      version: typeof parsed?.version === "number" ? parsed.version : null,
    });
    const loadedHistory: MobileE2EEKeyVersionEntry[] = [];

    if (Array.isArray(parsed.history)) {
      loadedHistory.push(...parsed.history);
    }

    if (Array.isArray(parsed.historyKeys)) {
      for (const hKey of parsed.historyKeys) {
        const hRaw = await secureReadItem(hKey);
        if (!hRaw) {
          throw new Error("E2EE_KEY_HISTORY_MISSING: A previous key version is unavailable; encryption is paused to preserve access to history.");
        }
        try {
          loadedHistory.push(JSON.parse(hRaw) as MobileE2EEKeyVersionEntry);
        } catch {
          throw new Error("E2EE_KEY_HISTORY_INVALID: A previous key version is unreadable; encryption is paused to preserve history.");
        }
      }
    }

    return {
      ...parsed,
      history: dedupeHistory(loadedHistory),
    };
};

/**
 * Checks if a key record exists for the given user.
 */
export const hasKeyRecord = async (userId: string): Promise<boolean> => {
  if (!userId) return false;
  const record = await getKeyRecord(userId);
  return Boolean(record?.privateJwk && record?.publicJwk);
};

/**
 * Deletes a user's key record and separated history entries from secure storage.
 */
export const deleteKeyRecord = async (userId: string): Promise<void> => {
  if (!userId) return;
  const uid = String(userId);
  const keyStorageKey = `${PREFIX_KEY}${sanitizeIdForKey(uid)}`;

  const existing = await getKeyRecord(uid);
  if (existing?.historyKeys?.length) {
    for (const hKey of existing.historyKeys) {
      await secureDeleteItem(hKey);
    }
  }
  await secureDeleteItem(keyStorageKey);

  await deleteRecoveryKey(uid);
  await setKeysHealthyFlag(uid, false);
};

/**
 * Persists user's recovery key in hardware-backed device vault.
 */
export const saveRecoveryKey = async (
  userId: string,
  recoveryKey: string,
): Promise<void> => {
  if (!userId || !recoveryKey) return;
  const uid = String(userId);
  const vaultKey = `${PREFIX_VAULT}${sanitizeIdForKey(uid)}`;

  await secureWriteItem(vaultKey, recoveryKey);
};

/**
 * Retrieves the user's recovery key from the device vault.
 */
export const getRecoveryKey = async (
  userId: string,
): Promise<string | null> => {
  if (!userId) return null;
  const uid = String(userId);
  const vaultKey = `${PREFIX_VAULT}${sanitizeIdForKey(uid)}`;

  return secureReadItem(vaultKey);
};

/**
 * Deletes the user's recovery key from the device vault.
 */
export const deleteRecoveryKey = async (userId: string): Promise<void> => {
  if (!userId) return;
  const uid = String(userId);
  const vaultKey = `${PREFIX_VAULT}${sanitizeIdForKey(uid)}`;

  await secureDeleteItem(vaultKey);
};

/**
 * Clears all stored keys and vault entries.
 */
export const clearAllKeys = async (userId?: string): Promise<void> => {
  if (userId) {
    await deleteKeyRecord(userId);
  }
};

/* ---------------- IN-MEMORY PLAINTEXT CACHE ---------------- */

function getMsgBlobKey(uid: string, mid: string): string {
  return `${PREFIX_PT_MSG}${sanitizeIdForKey(uid)}_${sanitizeIdForKey(mid)}`;
}

export const getCachedPlaintext = async (
  userId: string,
  messageId: string,
): Promise<string | null> => {
  if (!userId || !messageId) return null;
  return memoryPlaintextCache.get(`${String(userId)}:${String(messageId)}`) ?? null;
};

export const setCachedPlaintext = async (
  userId: string,
  messageId: string,
  plaintext: string,
): Promise<void> => {
  if (!userId || !messageId || typeof plaintext !== "string") return;
  memoryPlaintextCache.set(`${String(userId)}:${String(messageId)}`, plaintext);
};

export const rekeyCachedPlaintext = async (
  userId: string,
  oldKey: string,
  newKey: string,
  plaintext?: string,
): Promise<void> => {
  if (!userId || !newKey) return;
  const uid = String(userId);
  const existing =
    typeof plaintext === "string"
      ? plaintext
      : oldKey
        ? await getCachedPlaintext(uid, oldKey)
        : null;
  if (typeof existing === "string") {
    await setCachedPlaintext(uid, newKey, existing);
  }
  if (oldKey && oldKey !== newKey) {
    memoryPlaintextCache.delete(`${uid}:${oldKey}`);
  }
};

export const getKeysHealthyFlag = async (userId: string): Promise<boolean> => {
  if (!userId) return false;
  try {
    const asyncStore = getStorageAdapter();
    const val = await asyncStore?.getItem?.(
      `${PREFIX_KEYS_HEALTHY}${sanitizeIdForKey(String(userId))}`,
    );
    return val === "1";
  } catch {
    return false;
  }
};

export const setKeysHealthyFlag = async (
  userId: string,
  healthy: boolean,
): Promise<void> => {
  if (!userId) return;
  try {
    const asyncStore = getStorageAdapter();
    const key = `${PREFIX_KEYS_HEALTHY}${sanitizeIdForKey(String(userId))}`;
    if (healthy) {
      await asyncStore?.setItem?.(key, "1");
    } else {
      await asyncStore?.removeItem?.(key);
    }
  } catch {
    // ignore
  }
};

export const clearPlaintextCache = async (userId?: string): Promise<void> => {
  if (!userId) {
    memoryPlaintextCache.clear();
    return;
  }
  const uid = String(userId);
  for (const key of [...memoryPlaintextCache.keys()]) {
    if (key.startsWith(`${uid}:`)) memoryPlaintextCache.delete(key);
  }
  // Purge persisted cache records from older releases, including the legacy
  // plaintext map. New versions never persist decrypted message text.
  const asyncStore = getStorageAdapter();
  const idxKey = `${PREFIX_PT_INDEX}${sanitizeIdForKey(uid)}`;
  let rawIdx: string | null = null;
  try {
    rawIdx = (await asyncStore?.getItem?.(idxKey)) ?? null;
  } catch {
    // Continue best-effort cleanup of known legacy cache keys.
  }
  if (rawIdx) {
    try {
      const parsed: unknown = JSON.parse(rawIdx);
      if (Array.isArray(parsed)) {
        for (const mid of parsed) {
          await asyncStore?.removeItem?.(getMsgBlobKey(uid, String(mid)));
        }
      }
    } catch {
      // Continue to remove the index and legacy aggregate below.
    }
  }
  await asyncStore?.removeItem?.(idxKey);
  await asyncStore?.removeItem?.(`${PREFIX_PLAINTEXT_CACHE}${sanitizeIdForKey(uid)}`);
};

export interface TrustedPeerRecord {
  ownerUserId: string;
  peerUserId: string;
  publicJwk: { kty?: string; crv?: string; x: string; y: string };
  verified: boolean;
  verifiedAt?: string | null;
  pinnedAt?: string;
  updatedAt?: string;
}

export const getTrustedPeerIdentity = async (
  ownerUserId: string,
  peerUserId: string,
): Promise<TrustedPeerRecord | null> => {
  if (!ownerUserId || !peerUserId) return null;
  const key = `${PREFIX_TRUSTED_PEER}${sanitizeIdForKey(ownerUserId)}_${sanitizeIdForKey(peerUserId)}`;
  try {
    const raw = await secureReadItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as TrustedPeerRecord;
  } catch {
    return null;
  }
};

export const saveTrustedPeerIdentity = async (
  ownerUserId: string,
  peerUserId: string,
  record: {
    publicJwk: { kty?: string; crv?: string; x: string; y: string };
    verified?: boolean;
    verifiedAt?: string | null;
  },
): Promise<TrustedPeerRecord | null> => {
  if (!ownerUserId || !peerUserId || !record?.publicJwk?.x || !record?.publicJwk?.y) {
    return null;
  }
  const key = `${PREFIX_TRUSTED_PEER}${sanitizeIdForKey(ownerUserId)}_${sanitizeIdForKey(peerUserId)}`;
  const existing = await getTrustedPeerIdentity(ownerUserId, peerUserId);
  const now = new Date().toISOString();
  const payload: TrustedPeerRecord = {
    ownerUserId: String(ownerUserId),
    peerUserId: String(peerUserId),
    publicJwk: {
      kty: record.publicJwk.kty || "EC",
      crv: record.publicJwk.crv || "P-256",
      x: String(record.publicJwk.x),
      y: String(record.publicJwk.y),
    },
    verified: Boolean(record.verified),
    verifiedAt: record.verifiedAt ?? existing?.verifiedAt ?? null,
    pinnedAt: existing?.pinnedAt ?? now,
    updatedAt: now,
  };
  await secureWriteItem(key, JSON.stringify(payload));
  return payload;
};

export interface PendingDeviceLinkSessionRecord {
  requestId: string;
  userId: string;
  deviceId: string;
  privateJwk: {
    kty: string;
    crv: string;
    d: string;
    x: string;
    y: string;
  };
  publicJwk: {
    kty: string;
    crv: string;
    x: string;
    y: string;
  };
  expiresAt: string;
  hasTrustedDevices?: boolean;
  trustedDeviceCount?: number;
  createdAt: string;
}

export const savePendingLinkSessionRecord = async (
  userId: string,
  record: PendingDeviceLinkSessionRecord,
): Promise<PendingDeviceLinkSessionRecord> => {
  if (!userId || !record?.requestId || !record?.privateJwk?.d || !record?.publicJwk?.x) {
    throw new Error("Invalid pending device-link session record.");
  }
  const uid = String(userId);
  const key = `${PREFIX_PENDING_LINK}${sanitizeIdForKey(uid)}`;
  await secureWriteItem(key, JSON.stringify(record));
  return record;
};

export const getPendingLinkSessionRecord = async (
  userId: string,
): Promise<PendingDeviceLinkSessionRecord | null> => {
  if (!userId) return null;
  const uid = String(userId);
  const key = `${PREFIX_PENDING_LINK}${sanitizeIdForKey(uid)}`;
  const raw = await secureReadItem(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingDeviceLinkSessionRecord;
    if (!parsed?.requestId || !parsed?.privateJwk?.d || !parsed?.publicJwk?.x) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

export const deletePendingLinkSessionRecord = async (
  userId: string,
): Promise<void> => {
  if (!userId) return;
  const uid = String(userId);
  const key = `${PREFIX_PENDING_LINK}${sanitizeIdForKey(uid)}`;
  try {
    await secureDeleteItem(key);
  } catch {
    // fallback best-effort delete without leaking key state
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // ignore if unavailable
    }
  }
};
