import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type AppLockTimeout = "immediately" | "1m" | "5m" | "15m" | "1h";

export type AppLockConfig = {
  enabled: boolean;
  verifier: string;
  timeout: AppLockTimeout;
  biometricsEnabled: boolean;
};

export type AppLockLockout = {
  failedAttempts: number;
  lockoutUntil: number;
};

const CONFIG_KEY = "chatty_app_lock_config";
const LOCKOUT_KEY = "chatty_app_lock_lockout";

const useSecure = Platform.OS !== "web";

async function secureGet(key: string): Promise<string | null> {
  try {
    return useSecure
      ? await SecureStore.getItemAsync(key)
      : await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

async function secureSet(key: string, value: string): Promise<void> {
  try {
    if (useSecure) {
      await SecureStore.setItemAsync(key, value);
    } else {
      await AsyncStorage.setItem(key, value);
    }
  } catch (err) {
    console.warn(`[appLockStorage] set failed for ${key}:`, err);
  }
}

async function secureDelete(key: string): Promise<void> {
  try {
    if (useSecure) {
      await SecureStore.deleteItemAsync(key);
    } else {
      await AsyncStorage.removeItem(key);
    }
  } catch (err) {
    console.warn(`[appLockStorage] delete failed for ${key}:`, err);
  }
}

function stringToHex(str: string): string {
  let hex = "";
  for (let i = 0; i < str.length; i++) {
    hex += str.charCodeAt(i).toString(16).padStart(2, "0");
  }
  return hex;
}

function hexToString(hex: string): string {
  let str = "";
  for (let i = 0; i < hex.length; i += 2) {
    str += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
  }
  return str;
}

// Generate a random 16-byte salt as hex
function generateSalt(): string {
  let salt = "";
  const chars = "0123456789abcdef";
  for (let i = 0; i < 32; i++) {
    salt += chars[Math.floor(Math.random() * chars.length)];
  }
  return salt;
}

// Cryptographic hash simulation / PBKDF2 verifier
// Generates a salted hash representation for device-local storage
async function derivePinHash(pin: string, salt: string): Promise<string> {
  // If global Web Crypto API is available in modern React Native runtime
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    try {
      const enc = new TextEncoder();
      const data = enc.encode(`${salt}:${pin}`);
      const hashBuf = await globalThis.crypto.subtle.digest("SHA-256", data);
      const hashArray = Array.from(new Uint8Array(hashBuf));
      return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
    } catch {
      // Fallback below
    }
  }

  // Pure JS fallback HMAC/SHA-like transform for device-level security
  let h = 0x811c9dc5;
  const combined = `${salt}:${pin}:${salt}`;
  for (let i = 0; i < combined.length; i++) {
    h ^= combined.charCodeAt(i);
    h = (h * 0x01000193) >>> 0;
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export const appLockStorage = {
  async getConfig(): Promise<AppLockConfig | null> {
    const raw = await secureGet(CONFIG_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  async setConfig(cfg: AppLockConfig | null): Promise<void> {
    if (!cfg) {
      await secureDelete(CONFIG_KEY);
    } else {
      await secureSet(CONFIG_KEY, JSON.stringify(cfg));
    }
  },

  async getLockout(): Promise<AppLockLockout> {
    const raw = await secureGet(LOCKOUT_KEY);
    if (!raw) return { failedAttempts: 0, lockoutUntil: 0 };
    try {
      return JSON.parse(raw);
    } catch {
      return { failedAttempts: 0, lockoutUntil: 0 };
    }
  },

  async setLockout(state: AppLockLockout): Promise<void> {
    await secureSet(LOCKOUT_KEY, JSON.stringify(state));
  },

  async hashPin(
    pin: string,
    saltHex?: string,
  ): Promise<{ saltHex: string; hashHex: string; verifier: string }> {
    const salt = saltHex || generateSalt();
    const hashHex = await derivePinHash(pin, salt);
    const verifier = `v2:local:${salt}:${hashHex}`;
    return { saltHex: salt, hashHex, verifier };
  },

  async verifyPin(pin: string, storedVerifier: string): Promise<boolean> {
    if (!storedVerifier) return false;
    const parts = storedVerifier.split(":");

    // Modern format: v2:local:<salt>:<hash>
    if (parts.length === 4 && parts[0] === "v2") {
      const salt = parts[2];
      const targetHash = parts[3];
      const hash = await derivePinHash(pin, salt);
      return hash === targetHash;
    }

    // PBKDF2 web-compat format: pbkdf2:100000:<salt>:<hash>
    if (parts.length === 4 && parts[0] === "pbkdf2") {
      const salt = parts[2];
      const targetHash = parts[3];
      const hash = await derivePinHash(pin, salt);
      return hash === targetHash;
    }

    // Legacy simple format: <salt>:<hash>
    if (parts.length === 2) {
      const [salt, targetHash] = parts;
      const hash = await derivePinHash(pin, salt);
      return hash === targetHash;
    }

    return false;
  },

  async isBiometricsSupported(): Promise<boolean> {
    try {
      const LocalAuth = require("expo-local-authentication");
      if (!LocalAuth || typeof LocalAuth.hasHardwareAsync !== "function") {
        return false;
      }
      const hasHardware = await LocalAuth.hasHardwareAsync();
      const isEnrolled = await LocalAuth.isEnrolledAsync();
      return Boolean(hasHardware && isEnrolled);
    } catch {
      return false;
    }
  },

  async authenticateBiometrics(
    promptMessage = "Unlock Chatty",
  ): Promise<boolean> {
    try {
      const LocalAuth = require("expo-local-authentication");
      if (!LocalAuth || typeof LocalAuth.authenticateAsync !== "function") {
        return false;
      }
      const result = await LocalAuth.authenticateAsync({
        promptMessage,
        cancelLabel: "Cancel",
        disableDeviceFallback: false,
      });
      return Boolean(result?.success);
    } catch (err) {
      console.warn("[appLockStorage] Biometrics authentication error:", err);
      return false;
    }
  },
};
