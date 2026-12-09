import * as SecureStore from "expo-secure-store";
import { Directory, File, Paths } from "expo-file-system";
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  assertCryptoReady,
  b64ToBytes,
  bytesToB64,
  bytesToUtf8,
  randomBytes,
  randomIv,
  utf8ToBytes,
} from "./e2eeCrypto";

const PREFIX_MLS_SEAL_KEY = "chatty_mls_seal_v1_";
const MLS_STATE_DIR_NAME = "chatty_mls_state";

export interface MlsEncryptedBlobDriver {
  write(key: string, data: string): Promise<void>;
  read(key: string): Promise<string | null>;
  remove(key: string): Promise<void>;
}

export interface MlsSecureKeyDriver {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
  isAvailable(): Promise<boolean>;
}

function sanitizeId(val: string): string {
  return String(val || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_");
}

function sealKeyStorageName(userId: string, deviceId: string): string {
  return `${PREFIX_MLS_SEAL_KEY}${sanitizeId(userId)}_${sanitizeId(deviceId)}`;
}

function stateFileKey(userId: string, deviceId: string): string {
  return `${sanitizeId(userId)}_${sanitizeId(deviceId)}.mls.enc`;
}

function buildStateAad(userId: string, deviceId: string, version = 1): Uint8Array {
  return utf8ToBytes(
    `chatty:mls-state:v${version}|user=${String(userId)}|device=${String(deviceId)}`,
  );
}

const defaultSecureKeyDriver: MlsSecureKeyDriver = {
  async isAvailable() {
    if (typeof SecureStore.isAvailableAsync === "function") {
      return SecureStore.isAvailableAsync();
    }
    return typeof SecureStore.getItemAsync === "function";
  },
  async getItem(key) {
    return SecureStore.getItemAsync(key);
  },
  async setItem(key, value) {
    await SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED,
    });
  },
  async deleteItem(key) {
    await SecureStore.deleteItemAsync(key);
  },
};

const defaultBlobDriver: MlsEncryptedBlobDriver = {
  async write(fileName, data) {
    const dir = new Directory(Paths.document, MLS_STATE_DIR_NAME);
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
    const file = new File(dir, fileName);
    file.write(data);
  },
  async read(fileName) {
    const file = new File(Paths.document, MLS_STATE_DIR_NAME, fileName);
    if (!file.exists) return null;
    return file.text();
  },
  async remove(fileName) {
    const file = new File(Paths.document, MLS_STATE_DIR_NAME, fileName);
    if (file.exists) {
      file.delete();
    }
  },
};

/**
 * Persists serialized OpenMLS protocol state encrypted with AES-256-GCM.
 * Master sealing key lives strictly in Android Keystore / iOS Keychain via SecureStore
 * (with read-after-write verification and zero AsyncStorage fallback).
 */
export async function getOrCreateMlsSealingKey(
  userId: string,
  deviceId: string,
  keyDriver: MlsSecureKeyDriver = defaultSecureKeyDriver,
): Promise<Uint8Array> {
  if (!userId || !deviceId) {
    throw new Error("userId and deviceId are required for MLS sealing key.");
  }
  assertCryptoReady();

  const available = await keyDriver.isAvailable().catch(() => false);
  if (!available) {
    throw new Error("Secure storage (Android Keystore / SecureStore) is unavailable.");
  }

  const keyName = sealKeyStorageName(userId, deviceId);
  const existingB64 = await keyDriver.getItem(keyName);
  if (existingB64) {
    const decoded = b64ToBytes(existingB64);
    if (decoded.length === 32) {
      return decoded;
    }
    throw new Error("Corrupted MLS sealing key length in SecureStore.");
  }

  const rawKey = randomBytes(32);
  const rawB64 = bytesToB64(rawKey);
  await keyDriver.setItem(keyName, rawB64);
  const readback = await keyDriver.getItem(keyName);
  if (readback !== rawB64) {
    rawKey.fill(0);
    throw new Error("SecureStore read-after-write verification failed for MLS sealing key.");
  }
  return rawKey;
}

export async function saveSealedMlsState(
  userId: string,
  deviceId: string,
  plaintextState: Uint8Array | string,
  drivers?: {
    keyDriver?: MlsSecureKeyDriver;
    blobDriver?: MlsEncryptedBlobDriver;
  },
): Promise<{ persisted: boolean; updatedAt: string }> {
  const keyDriver = drivers?.keyDriver ?? defaultSecureKeyDriver;
  const blobDriver = drivers?.blobDriver ?? defaultBlobDriver;
  const sealKey = await getOrCreateMlsSealingKey(userId, deviceId, keyDriver);

  try {
    const plainBytes =
      plaintextState instanceof Uint8Array
        ? plaintextState
        : utf8ToBytes(plaintextState);
    const iv = randomIv();
    const aad = buildStateAad(userId, deviceId, 1);
    const ciphertext = aesGcmEncrypt(sealKey, iv, plainBytes, aad);
    const updatedAt = new Date().toISOString();
    const envelope = JSON.stringify({
      v: 1,
      userId: String(userId),
      deviceId: String(deviceId),
      iv: bytesToB64(iv),
      ciphertext: bytesToB64(ciphertext),
      updatedAt,
    });
    const fileName = stateFileKey(userId, deviceId);
    await blobDriver.write(fileName, envelope);
    const readback = await blobDriver.read(fileName);
    if (readback !== envelope) {
      throw new Error("Encrypted MLS state read-after-write verification failed.");
    }
    return { persisted: true, updatedAt };
  } finally {
    sealKey.fill(0);
  }
}

export async function loadSealedMlsState(
  userId: string,
  deviceId: string,
  opts?: {
    asText?: boolean;
    keyDriver?: MlsSecureKeyDriver;
    blobDriver?: MlsEncryptedBlobDriver;
  },
): Promise<Uint8Array | string | null> {
  if (!userId || !deviceId) return null;
  const keyDriver = opts?.keyDriver ?? defaultSecureKeyDriver;
  const blobDriver = opts?.blobDriver ?? defaultBlobDriver;

  const rawEnvelope = await blobDriver.read(stateFileKey(userId, deviceId));
  if (!rawEnvelope) return null;

  const parsed = JSON.parse(rawEnvelope) as {
    v?: number;
    iv?: string;
    ciphertext?: string;
  };
  if (!parsed?.iv || !parsed?.ciphertext) {
    throw new Error("Malformed sealed MLS state envelope.");
  }

  const sealKey = await getOrCreateMlsSealingKey(userId, deviceId, keyDriver);
  try {
    const aad = buildStateAad(userId, deviceId, parsed.v || 1);
    const plainBytes = aesGcmDecrypt(
      sealKey,
      b64ToBytes(parsed.iv),
      b64ToBytes(parsed.ciphertext),
      aad,
    );
    return opts?.asText ? bytesToUtf8(plainBytes) : plainBytes;
  } finally {
    sealKey.fill(0);
  }
}

export async function clearSealedMlsState(
  userId: string,
  deviceId: string,
  drivers?: {
    keyDriver?: MlsSecureKeyDriver;
    blobDriver?: MlsEncryptedBlobDriver;
  },
): Promise<void> {
  if (!userId || !deviceId) return;
  const keyDriver = drivers?.keyDriver ?? defaultSecureKeyDriver;
  const blobDriver = drivers?.blobDriver ?? defaultBlobDriver;
  await blobDriver.remove(stateFileKey(userId, deviceId));
  await keyDriver.deleteItem(sealKeyStorageName(userId, deviceId));
}
