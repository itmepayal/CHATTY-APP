import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  b64ToBytes,
  bytesToB64,
  bytesToUtf8,
  randomBytes,
  randomIv,
  utf8ToBytes,
} from "./e2eeCrypto";

const isNativeSecure = Platform.OS !== "web";

const PREFIX_KEY = "chatty_e2ee_key_";
const PREFIX_KEY_HISTORY = "chatty_e2ee_khist_";
const PREFIX_VAULT = "chatty_e2ee_vault_";
const PREFIX_PLAINTEXT_CACHE = "chatty_e2ee_pt_";
const PREFIX_PT_KEY = "chatty_e2ee_pt_key_";
const PREFIX_PT_MSG = "chatty_e2ee_pt_m_";
const PREFIX_PT_INDEX = "chatty_e2ee_pt_idx_";
const PREFIX_KEYS_HEALTHY = "chatty_e2ee_healthy_";
const MAX_PLAINTEXT_CACHE_ENTRIES = 500;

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
const cacheKeyMemory = new Map<string, Uint8Array>();
const cacheKeyInFlight = new Map<string, Promise<Uint8Array | null>>();
const cacheWriteQueues = new Map<string, Promise<unknown>>();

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
): Promise<{ value: string | null; backend: "SecureStore" | "AsyncStorage" | "none" }> {
  const asyncStore = getStorageAdapter();
  if (isNativeSecure && typeof SecureStore?.getItemAsync === "function") {
    try {
      const val = await SecureStore.getItemAsync(key);
      if (val !== null && val !== undefined) {
        return { value: val, backend: "SecureStore" };
      }
    } catch {
      // Fall through to AsyncStorage fallback
    }
  }
  try {
    const fallbackVal = (await asyncStore?.getItem?.(key)) ?? null;
    return {
      value: fallbackVal,
      backend: fallbackVal !== null ? "AsyncStorage" : "none",
    };
  } catch {
    return { value: null, backend: "none" };
  }
}

async function secureReadItem(key: string): Promise<string | null> {
  const { value } = await secureReadItemWithSource(key);
  return value;
}

async function secureWriteItemWithSource(
  key: string,
  value: string,
): Promise<"SecureStore" | "AsyncStorage"> {
  const asyncStore = getStorageAdapter();
  if (isNativeSecure && typeof SecureStore?.setItemAsync === "function") {
    try {
      await SecureStore.setItemAsync(key, value, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED,
      });
      await asyncStore?.removeItem?.(key).catch(() => {});
      return "SecureStore";
    } catch {
      // Fall back to AsyncStorage if SecureStore write fails (e.g. size/keystore issue)
    }
  }
  await asyncStore?.setItem?.(key, value);
  return "AsyncStorage";
}

async function secureWriteItem(key: string, value: string): Promise<void> {
  await secureWriteItemWithSource(key, value);
}

function logKeyStoreDev(params: {
  action: "saveKeyRecord" | "getKeyRecord";
  backend: "SecureStore" | "AsyncStorage" | "none";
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
  console.debug("[Mobile E2EE KeyStore]", params);
}

async function secureDeleteItem(key: string): Promise<void> {
  const asyncStore = getStorageAdapter();
  if (isNativeSecure && typeof SecureStore?.deleteItemAsync === "function") {
    await SecureStore.deleteItemAsync(key).catch(() => {});
  }
  await asyncStore?.removeItem?.(key).catch(() => {});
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
    overwriteHistory?: boolean;
  },
): Promise<MobileE2EEKeyRecord> => {
  if (!userId) throw new Error("userId is required to persist keys.");
  if (!record.privateJwk || !record.publicJwk) {
    throw new Error("Valid private and public JWK are required.");
  }

  const uid = String(userId);
  const storageKey = `${PREFIX_KEY}${sanitizeIdForKey(uid)}`;
  const existing = record.overwriteHistory
    ? null
    : await getKeyRecord(uid).catch(() => null);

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

  if (existing?.historyKeys?.length) {
    const keepSet = new Set(historyKeys);
    for (const oldKey of existing.historyKeys) {
      if (!keepSet.has(oldKey)) {
        await secureDeleteItem(oldKey);
      }
    }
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
  const existing = await getKeyRecord(uid).catch(() => null);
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
    overwriteHistory: true,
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

  try {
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
    const parsed = JSON.parse(raw) as MobileE2EEKeyRecord;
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
        try {
          const hRaw = await secureReadItem(hKey);
          if (hRaw) {
            loadedHistory.push(JSON.parse(hRaw) as MobileE2EEKeyVersionEntry);
          }
        } catch {
          // ignore single corrupt history item
        }
      }
    }

    return {
      ...parsed,
      history: dedupeHistory(loadedHistory),
    };
  } catch (err) {
    console.warn(`[Mobile E2EE KeyStore] Failed to get key for ${uid}:`, err);
    return null;
  }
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

  try {
    const existing = await getKeyRecord(uid).catch(() => null);
    if (existing?.historyKeys?.length) {
      for (const hKey of existing.historyKeys) {
        await secureDeleteItem(hKey);
      }
    }
    await secureDeleteItem(keyStorageKey);
  } catch (err) {
    console.warn(
      `[Mobile E2EE KeyStore] Failed to delete key for ${uid}:`,
      err,
    );
  }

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

  try {
    await secureWriteItem(vaultKey, recoveryKey);
  } catch (err) {
    console.warn(
      `[Mobile E2EE KeyStore] Failed to save vault key for ${uid}:`,
      err,
    );
  }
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

  try {
    return await secureReadItem(vaultKey);
  } catch (err) {
    console.warn(
      `[Mobile E2EE KeyStore] Failed to get vault key for ${uid}:`,
      err,
    );
    return null;
  }
};

/**
 * Deletes the user's recovery key from the device vault.
 */
export const deleteRecoveryKey = async (userId: string): Promise<void> => {
  if (!userId) return;
  const uid = String(userId);
  const vaultKey = `${PREFIX_VAULT}${sanitizeIdForKey(uid)}`;

  try {
    await secureDeleteItem(vaultKey);
  } catch (err) {
    console.warn(
      `[Mobile E2EE KeyStore] Failed to delete vault key for ${uid}:`,
      err,
    );
  }
};

/**
 * Clears all stored keys and vault entries.
 */
export const clearAllKeys = async (userId?: string): Promise<void> => {
  if (userId) {
    await deleteKeyRecord(userId);
  }
};

/* ---------------- ENCRYPTED & SERIALIZED LOCAL PLAINTEXT CACHE ---------------- */

function enqueueCacheOp<T>(uid: string, op: () => Promise<T>): Promise<T> {
  const prev = cacheWriteQueues.get(uid) ?? Promise.resolve();
  const next = prev.then(op, op);
  cacheWriteQueues.set(
    uid,
    next.catch(() => undefined),
  );
  return next;
}

async function getOrCreateCacheKey(uid: string): Promise<Uint8Array | null> {
  const mem = cacheKeyMemory.get(uid);
  if (mem && mem.length === 32) return mem;

  const existingPromise = cacheKeyInFlight.get(uid);
  if (existingPromise) return existingPromise;

  const p = (async () => {
    try {
      const keyStorage = `${PREFIX_PT_KEY}${sanitizeIdForKey(uid)}`;
      const existingB64 = await secureReadItem(keyStorage);
      if (existingB64) {
        const bytes = b64ToBytes(existingB64);
        if (bytes.length === 32) {
          cacheKeyMemory.set(uid, bytes);
          return bytes;
        }
      }
      const created = randomBytes(32);
      await secureWriteItem(keyStorage, bytesToB64(created));
      cacheKeyMemory.set(uid, created);
      return created;
    } catch {
      return null;
    } finally {
      cacheKeyInFlight.delete(uid);
    }
  })();

  cacheKeyInFlight.set(uid, p);
  return p;
}

function getMsgBlobKey(uid: string, mid: string): string {
  return `${PREFIX_PT_MSG}${sanitizeIdForKey(uid)}_${sanitizeIdForKey(mid)}`;
}

function getMsgIndexKey(uid: string): string {
  return `${PREFIX_PT_INDEX}${sanitizeIdForKey(uid)}`;
}

export const getCachedPlaintext = async (
  userId: string,
  messageId: string,
): Promise<string | null> => {
  if (!userId || !messageId) return null;
  const uid = String(userId);
  const mid = String(messageId);
  const memKey = `${uid}:${mid}`;
  if (memoryPlaintextCache.has(memKey)) {
    return memoryPlaintextCache.get(memKey) ?? null;
  }

  try {
    const asyncStore = getStorageAdapter();
    if (!asyncStore?.getItem) return null;

    const encBlobRaw = await asyncStore.getItem(getMsgBlobKey(uid, mid));
    if (encBlobRaw) {
      const parsed = JSON.parse(encBlobRaw) as {
        v?: number;
        iv?: string;
        ct?: string;
      };
      if (parsed?.iv && parsed?.ct) {
        const cacheKey = await getOrCreateCacheKey(uid);
        if (cacheKey) {
          const plainBytes = aesGcmDecrypt(
            cacheKey,
            b64ToBytes(parsed.iv),
            b64ToBytes(parsed.ct),
          );
          const decoded = bytesToUtf8(plainBytes);
          memoryPlaintextCache.set(memKey, decoded);
          return decoded;
        }
      }
    }

    // Legacy unencrypted map fallback (read-only)
    const legacyRaw = await asyncStore.getItem(
      `${PREFIX_PLAINTEXT_CACHE}${sanitizeIdForKey(uid)}`,
    );
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw) as Record<string, string>;
      if (typeof legacyParsed[mid] === "string") {
        memoryPlaintextCache.set(memKey, legacyParsed[mid]);
        return legacyParsed[mid];
      }
    }
    return null;
  } catch {
    return null;
  }
};

export const setCachedPlaintext = async (
  userId: string,
  messageId: string,
  plaintext: string,
): Promise<void> => {
  if (!userId || !messageId || typeof plaintext !== "string") return;
  const uid = String(userId);
  const mid = String(messageId);
  memoryPlaintextCache.set(`${uid}:${mid}`, plaintext);

  await enqueueCacheOp(uid, async () => {
    try {
      const asyncStore = getStorageAdapter();
      if (!asyncStore?.setItem) return;
      const cacheKey = await getOrCreateCacheKey(uid);
      if (!cacheKey) return;

      const iv = randomIv();
      const ct = aesGcmEncrypt(cacheKey, iv, utf8ToBytes(plaintext));
      const blob = JSON.stringify({
        v: 1,
        iv: bytesToB64(iv),
        ct: bytesToB64(ct),
      });
      await asyncStore.setItem(getMsgBlobKey(uid, mid), blob);

      const idxKey = getMsgIndexKey(uid);
      const rawIdx = await asyncStore.getItem?.(idxKey);
      let indexList: string[] = [];
      if (rawIdx) {
        try {
          const parsed = JSON.parse(rawIdx);
          if (Array.isArray(parsed)) indexList = parsed.map(String);
        } catch {
          indexList = [];
        }
      }
      indexList = indexList.filter((id) => id !== mid);
      indexList.push(mid);

      if (indexList.length > MAX_PLAINTEXT_CACHE_ENTRIES) {
        const evicted = indexList.splice(
          0,
          indexList.length - MAX_PLAINTEXT_CACHE_ENTRIES,
        );
        for (const oldMid of evicted) {
          memoryPlaintextCache.delete(`${uid}:${oldMid}`);
          await asyncStore.removeItem?.(getMsgBlobKey(uid, oldMid)).catch(() => {});
        }
      }
      await asyncStore.setItem(idxKey, JSON.stringify(indexList));
    } catch {
      // ignore cache write failure
    }
  });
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
    await enqueueCacheOp(uid, async () => {
      try {
        const asyncStore = getStorageAdapter();
        await asyncStore?.removeItem?.(getMsgBlobKey(uid, oldKey));
      } catch {
        // ignore
      }
    });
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
    cacheKeyMemory.clear();
    return;
  }
  const uid = String(userId);
  for (const key of [...memoryPlaintextCache.keys()]) {
    if (key.startsWith(`${uid}:`)) memoryPlaintextCache.delete(key);
  }
  cacheKeyMemory.delete(uid);

  await enqueueCacheOp(uid, async () => {
    try {
      const asyncStore = getStorageAdapter();
      if (!asyncStore) return;
      const idxKey = getMsgIndexKey(uid);
      const rawIdx = await asyncStore.getItem?.(idxKey);
      if (rawIdx) {
        try {
          const parsed = JSON.parse(rawIdx);
          if (Array.isArray(parsed)) {
            for (const mid of parsed) {
              await asyncStore.removeItem?.(getMsgBlobKey(uid, String(mid))).catch(() => {});
            }
          }
        } catch {
          // ignore
        }
      }
      await asyncStore.removeItem?.(idxKey).catch(() => {});
      await asyncStore.removeItem
        ?.(`${PREFIX_PLAINTEXT_CACHE}${sanitizeIdForKey(uid)}`)
        .catch(() => {});
      await secureDeleteItem(`${PREFIX_PT_KEY}${sanitizeIdForKey(uid)}`);
    } catch {
      // ignore
    }
  });
};
