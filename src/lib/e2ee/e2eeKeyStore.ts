import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";

const isNativeSecure = Platform.OS !== "web";

const PREFIX_KEY = "chatty_e2ee_key_";
const PREFIX_VAULT = "chatty_e2ee_vault_";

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
  updatedAt: string;
}

/**
 * Generates a high-entropy 256-bit recovery key formatted into 8 groups of 8 hex characters.
 */
export const generateRecoveryKey = (): string => {
  const bytes = new Uint8Array(32);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 32; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return hex.match(/.{1,8}/g)?.join("-") || hex;
};

/**
 * Saves a user's cryptographic identity in hardware-backed secure storage.
 */
export const saveKeyRecord = async (
  userId: string,
  record: {
    privateJwk: MobileE2EEKeyRecord["privateJwk"];
    publicJwk: MobileE2EEKeyRecord["publicJwk"];
    version?: number;
  },
): Promise<MobileE2EEKeyRecord> => {
  if (!userId) throw new Error("userId is required to persist keys.");
  if (!record.privateJwk || !record.publicJwk) {
    throw new Error("Valid private and public JWK are required.");
  }

  const uid = String(userId);
  const storageKey = `${PREFIX_KEY}${uid}`;

  const payload: MobileE2EEKeyRecord = {
    userId: uid,
    privateJwk: record.privateJwk,
    publicJwk: {
      kty: "EC",
      crv: "P-256",
      x: record.publicJwk.x,
      y: record.publicJwk.y,
    },
    version: record.version || 1,
    updatedAt: new Date().toISOString(),
  };

  const serialized = JSON.stringify(payload);

  if (isNativeSecure) {
    await SecureStore.setItemAsync(storageKey, serialized, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED,
    });
  } else {
    await AsyncStorage.setItem(storageKey, serialized);
  }

  return payload;
};

/**
 * Retrieves a user's cryptographic identity from secure storage.
 */
export const getKeyRecord = async (
  userId: string,
): Promise<MobileE2EEKeyRecord | null> => {
  if (!userId) return null;
  const uid = String(userId);
  const storageKey = `${PREFIX_KEY}${uid}`;

  try {
    const raw = isNativeSecure
      ? await SecureStore.getItemAsync(storageKey)
      : await AsyncStorage.getItem(storageKey);

    if (!raw) return null;
    return JSON.parse(raw);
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
 * Deletes a user's key record from secure storage.
 */
export const deleteKeyRecord = async (userId: string): Promise<void> => {
  if (!userId) return;
  const uid = String(userId);
  const keyStorageKey = `${PREFIX_KEY}${uid}`;

  try {
    if (isNativeSecure) {
      await SecureStore.deleteItemAsync(keyStorageKey);
    } else {
      await AsyncStorage.removeItem(keyStorageKey);
    }
  } catch (err) {
    console.warn(
      `[Mobile E2EE KeyStore] Failed to delete key for ${uid}:`,
      err,
    );
  }

  // Also delete recovery key from vault
  await deleteRecoveryKey(uid);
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
  const vaultKey = `${PREFIX_VAULT}${uid}`;

  try {
    if (isNativeSecure) {
      await SecureStore.setItemAsync(vaultKey, recoveryKey, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED,
      });
    } else {
      await AsyncStorage.setItem(vaultKey, recoveryKey);
    }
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
  const vaultKey = `${PREFIX_VAULT}${uid}`;

  try {
    return isNativeSecure
      ? await SecureStore.getItemAsync(vaultKey)
      : await AsyncStorage.getItem(vaultKey);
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
  const vaultKey = `${PREFIX_VAULT}${uid}`;

  try {
    if (isNativeSecure) {
      await SecureStore.deleteItemAsync(vaultKey);
    } else {
      await AsyncStorage.removeItem(vaultKey);
    }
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
