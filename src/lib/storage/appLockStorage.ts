import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type AppLockTimeout =
  | "immediately"
  | "30s"
  | "1m"
  | "5m"
  | "15m"
  | "1h";

export const TIMEOUT_MS: Record<AppLockTimeout, number> = {
  immediately: 0,
  "30s": 30 * 1000,
  "1m": 60 * 1000,
  "5m": 5 * 60 * 1000,
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
};

export interface LocalAppLockConfig {
  enabled: boolean;
  verifier: string;
  timeout: AppLockTimeout;
  biometricsEnabled: boolean;
}

export type AppLockConfig = LocalAppLockConfig;

export interface LockoutState {
  failedAttempts: number;
  lockoutUntil: number;
}

// SecureStore keys on Android/iOS only permit [a-zA-Z0-9._-] (no colons).
const DEVICE_ID_KEY = "chatty_app_device_id";
const LEGACY_CONFIG_KEY = "chatty_app_lock_config";
const LEGACY_LOCKOUT_KEY = "chatty_app_lock_lockout";
const SCOPED_CFG_PREFIX = "chatty_app_lock_cfg_v3_";
const SCOPED_LOCKOUT_PREFIX = "chatty_app_lock_lockout_v3_";
const PBKDF2_ITERATIONS = 10_000;

let activeUserId: string | null = null;
let cachedDeviceId: string | null = null;

function sanitizeUserId(userId?: string | null): string {
  const raw = typeof userId === "string" ? userId.trim() : "";
  if (!raw || raw === "default" || raw === "undefined" || raw === "null") {
    return "device";
  }
  return raw.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function getScopedKeys(userId?: string | null): {
  configKey: string;
  lockoutKey: string;
  hasExplicitUser: boolean;
} {
  const effective = sanitizeUserId(userId ?? activeUserId);
  return {
    configKey: `${SCOPED_CFG_PREFIX}${effective}`,
    lockoutKey: `${SCOPED_LOCKOUT_PREFIX}${effective}`,
    hasExplicitUser: effective !== "device",
  };
}

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS !== "web") {
    try {
      const val = await SecureStore.getItemAsync(key);
      if (val !== null && val !== undefined) {
        return val;
      }
      return null;
    } catch (err) {
      console.warn(`[appLockStorage] SecureStore read failed for ${key}:`, err);
      // Fail closed on native platforms: never read sensitive PIN/lockout secrets from AsyncStorage.
      return null;
    }
  }
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

async function secureSet(key: string, value: string): Promise<void> {
  if (Platform.OS !== "web") {
    try {
      await SecureStore.setItemAsync(key, value);
      try {
        await AsyncStorage.removeItem(key);
      } catch {}
      return;
    } catch (err) {
      console.warn(`[appLockStorage] SecureStore write failed for ${key}:`, err);
      // Fail closed on native platforms: never downgrade PIN verifiers/lockout secrets to AsyncStorage.
      throw new Error("Secure storage is unavailable on this device.");
    }
  }
  try {
    await AsyncStorage.setItem(key, value);
  } catch {}
}

async function secureDel(key: string): Promise<void> {
  try {
    if (Platform.OS !== "web") {
      await SecureStore.deleteItemAsync(key);
    } else {
      await AsyncStorage.removeItem(key);
    }
  } catch (err) {
    console.warn(`[appLockStorage] delete failed for ${key}:`, err);
  }
  try {
    await AsyncStorage.removeItem(key);
  } catch {}
}

function generateSecureRandomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  const cryptoObj =
    typeof globalThis !== "undefined" ? (globalThis as any).crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(out);
    return out;
  }
  try {
    const mod = "expo-crypto";
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ExpoCrypto = require(mod);
    if (typeof ExpoCrypto?.getRandomBytes === "function") {
      return ExpoCrypto.getRandomBytes(length);
    }
  } catch {
    // Fall through to fail-closed error below
  }
  throw new Error("[appLockStorage] Secure CSPRNG unavailable on this runtime");
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (typeof hex !== "string" || hex.length === 0 || hex.length % 2 !== 0) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    const b = Number.parseInt(hex.slice(i, i + 2), 16);
    if (Number.isNaN(b)) return null;
    out[i / 2] = b;
  }
  return out;
}

function utf8Encode(str: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(str);
  }
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(++i);
      code = 0x10000 + ((code & 0x3ff) << 10) + (next & 0x3ff);
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      out.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(out);
}

// Pure-TypeScript FIPS 180-4 SHA-256 for Hermes & environments without crypto.subtle
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_W = new Uint32Array(64);

function sha256CompressBlock(state: Uint32Array, block: Uint8Array, offset: number): void {
  for (let i = 0; i < 16; i++) {
    const j = offset + i * 4;
    SHA256_W[i] =
      ((block[j] << 24) |
        (block[j + 1] << 16) |
        (block[j + 2] << 8) |
        block[j + 3]) >>>
      0;
  }
  for (let i = 16; i < 64; i++) {
    const s0 =
      ((SHA256_W[i - 15] >>> 7) | (SHA256_W[i - 15] << 25)) ^
      ((SHA256_W[i - 15] >>> 18) | (SHA256_W[i - 15] << 14)) ^
      (SHA256_W[i - 15] >>> 3);
    const s1 =
      ((SHA256_W[i - 2] >>> 17) | (SHA256_W[i - 2] << 15)) ^
      ((SHA256_W[i - 2] >>> 19) | (SHA256_W[i - 2] << 13)) ^
      (SHA256_W[i - 2] >>> 10);
    SHA256_W[i] = (SHA256_W[i - 16] + s0 + SHA256_W[i - 7] + s1) >>> 0;
  }

  let a = state[0];
  let b = state[1];
  let c = state[2];
  let d = state[3];
  let e = state[4];
  let f = state[5];
  let g = state[6];
  let h = state[7];

  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = (e & f) ^ (~e & g);
    const temp1 = (h + S1 + ch + SHA256_K[i] + SHA256_W[i]) >>> 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const temp2 = (S0 + maj) >>> 0;

    h = g;
    g = f;
    f = e;
    e = (d + temp1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (temp1 + temp2) >>> 0;
  }

  state[0] = (state[0] + a) >>> 0;
  state[1] = (state[1] + b) >>> 0;
  state[2] = (state[2] + c) >>> 0;
  state[3] = (state[3] + d) >>> 0;
  state[4] = (state[4] + e) >>> 0;
  state[5] = (state[5] + f) >>> 0;
  state[6] = (state[6] + g) >>> 0;
  state[7] = (state[7] + h) >>> 0;
}

function sha256Bytes(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const totalLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  padded[totalLen - 8] = (hi >>> 24) & 0xff;
  padded[totalLen - 7] = (hi >>> 16) & 0xff;
  padded[totalLen - 6] = (hi >>> 8) & 0xff;
  padded[totalLen - 5] = hi & 0xff;
  padded[totalLen - 4] = (lo >>> 24) & 0xff;
  padded[totalLen - 3] = (lo >>> 16) & 0xff;
  padded[totalLen - 2] = (lo >>> 8) & 0xff;
  padded[totalLen - 1] = lo & 0xff;

  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  for (let offset = 0; offset < totalLen; offset += 64) {
    sha256CompressBlock(state, padded, offset);
  }
  const digest = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    digest[i * 4] = (state[i] >>> 24) & 0xff;
    digest[i * 4 + 1] = (state[i] >>> 16) & 0xff;
    digest[i * 4 + 2] = (state[i] >>> 8) & 0xff;
    digest[i * 4 + 3] = state[i] & 0xff;
  }
  return digest;
}

/**
 * RFC 2898 PBKDF2-HMAC-SHA256 with precomputed HMAC inner/outer midstates.
 * Works identically on Hermes (native iOS/Android), Web, and Node.
 */
function pbkdf2HmacSha256Pure(
  passwordBytes: Uint8Array,
  saltBytes: Uint8Array,
  iterations: number,
  keyLen: number,
): Uint8Array {
  const key =
    passwordBytes.length > 64 ? sha256Bytes(passwordBytes) : passwordBytes;

  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const k = i < key.length ? key[i] : 0;
    ipad[i] = k ^ 0x36;
    opad[i] = k ^ 0x5c;
  }

  const ipadMid = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  sha256CompressBlock(ipadMid, ipad, 0);

  const opadMid = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  sha256CompressBlock(opadMid, opad, 0);

  // Inner padded block buffer for 32-byte digest after 64-byte ipad block (total msg len = 96 bytes = 768 bits)
  const innerBuf = new Uint8Array(64);
  innerBuf[32] = 0x80;
  innerBuf[62] = 0x03;
  innerBuf[63] = 0x00;

  // Outer padded block buffer for 32-byte digest after 64-byte opad block
  const outerBuf = new Uint8Array(64);
  outerBuf[32] = 0x80;
  outerBuf[62] = 0x03;
  outerBuf[63] = 0x00;

  const innerState = new Uint32Array(8);
  const outerState = new Uint32Array(8);

  const hmacWithMidstates = (msg: Uint8Array): Uint8Array => {
    // Inner hash
    innerState.set(ipadMid);
    if (msg.length === 32) {
      for (let i = 0; i < 32; i++) innerBuf[i] = msg[i];
      sha256CompressBlock(innerState, innerBuf, 0);
    } else {
      const totalMsgLen = 64 + msg.length;
      const bitLen = totalMsgLen * 8;
      const remLen = Math.ceil((msg.length + 9) / 64) * 64;
      const dyn = new Uint8Array(remLen);
      dyn.set(msg);
      dyn[msg.length] = 0x80;
      const hi = Math.floor(bitLen / 0x100000000);
      const lo = bitLen >>> 0;
      dyn[remLen - 8] = (hi >>> 24) & 0xff;
      dyn[remLen - 7] = (hi >>> 16) & 0xff;
      dyn[remLen - 6] = (hi >>> 8) & 0xff;
      dyn[remLen - 5] = hi & 0xff;
      dyn[remLen - 4] = (lo >>> 24) & 0xff;
      dyn[remLen - 3] = (lo >>> 16) & 0xff;
      dyn[remLen - 2] = (lo >>> 8) & 0xff;
      dyn[remLen - 1] = lo & 0xff;
      for (let off = 0; off < remLen; off += 64) {
        sha256CompressBlock(innerState, dyn, off);
      }
    }

    for (let i = 0; i < 8; i++) {
      outerBuf[i * 4] = (innerState[i] >>> 24) & 0xff;
      outerBuf[i * 4 + 1] = (innerState[i] >>> 16) & 0xff;
      outerBuf[i * 4 + 2] = (innerState[i] >>> 8) & 0xff;
      outerBuf[i * 4 + 3] = innerState[i] & 0xff;
    }

    outerState.set(opadMid);
    sha256CompressBlock(outerState, outerBuf, 0);

    const res = new Uint8Array(32);
    for (let i = 0; i < 8; i++) {
      res[i * 4] = (outerState[i] >>> 24) & 0xff;
      res[i * 4 + 1] = (outerState[i] >>> 16) & 0xff;
      res[i * 4 + 2] = (outerState[i] >>> 8) & 0xff;
      res[i * 4 + 3] = outerState[i] & 0xff;
    }
    return res;
  };

  const blockCount = Math.ceil(keyLen / 32);
  const dk = new Uint8Array(blockCount * 32);
  const blockInput = new Uint8Array(saltBytes.length + 4);
  blockInput.set(saltBytes);

  for (let blockIdx = 1; blockIdx <= blockCount; blockIdx++) {
    blockInput[saltBytes.length] = (blockIdx >>> 24) & 0xff;
    blockInput[saltBytes.length + 1] = (blockIdx >>> 16) & 0xff;
    blockInput[saltBytes.length + 2] = (blockIdx >>> 8) & 0xff;
    blockInput[saltBytes.length + 3] = blockIdx & 0xff;

    let u = hmacWithMidstates(blockInput);
    const t = new Uint8Array(u);
    for (let iter = 2; iter <= iterations; iter++) {
      u = hmacWithMidstates(u);
      for (let j = 0; j < 32; j++) {
        t[j] ^= u[j];
      }
    }
    dk.set(t, (blockIdx - 1) * 32);
  }

  return dk.slice(0, keyLen);
}

async function derivePbkdf2Sha256(
  pin: string,
  saltBytes: Uint8Array,
  iterations: number,
  keyLen = 32,
): Promise<Uint8Array> {
  const pinBytes = utf8Encode(pin);
  const subtle =
    typeof globalThis !== "undefined"
      ? (globalThis as any).crypto?.subtle
      : undefined;
  if (
    subtle &&
    typeof subtle.importKey === "function" &&
    typeof subtle.deriveBits === "function"
  ) {
    try {
      const keyMaterial = await subtle.importKey(
        "raw",
        pinBytes,
        "PBKDF2",
        false,
        ["deriveBits"],
      );
      const derived = await subtle.deriveBits(
        {
          name: "PBKDF2",
          hash: "SHA-256",
          salt: saltBytes,
          iterations,
        },
        keyMaterial,
        keyLen * 8,
      );
      return new Uint8Array(derived);
    } catch {
      // Fallback to pure-TS implementation if platform subtle fails
    }
  }
  return pbkdf2HmacSha256Pure(pinBytes, saltBytes, iterations, keyLen);
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function legacyFnv1aHex(pin: string, salt: string): string {
  const payload = `${salt}:${pin}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function legacySha256Hex(pin: string, salt: string): string {
  return bytesToHex(sha256Bytes(utf8Encode(`${salt}:${pin}`)));
}

export const appLockStorage = {
  setActiveUserId(userId: string | null): void {
    activeUserId =
      typeof userId === "string" && userId.trim() ? userId.trim() : null;
  },

  getActiveUserId(): string | null {
    return activeUserId;
  },

  async getOrCreateDeviceId(): Promise<string> {
    if (cachedDeviceId) return cachedDeviceId;
    const stored = await secureGet(DEVICE_ID_KEY);
    if (stored && /^[A-Za-z0-9._:-]{8,128}$/.test(stored.trim())) {
      cachedDeviceId = stored.trim();
      return cachedDeviceId;
    }
    const bytes = generateSecureRandomBytes(16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytesToHex(bytes);
    const created = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    cachedDeviceId = created;
    await secureSet(DEVICE_ID_KEY, created);
    return created;
  },

  async getConfig(userId?: string | null): Promise<LocalAppLockConfig | null> {
    const { configKey, hasExplicitUser } = getScopedKeys(userId);
    let raw = await secureGet(configKey);

    // One-time migration from legacy unscoped SecureStore key
    if (!raw) {
      const legacyRaw = await secureGet(LEGACY_CONFIG_KEY);
      if (legacyRaw) {
        try {
          const parsedLegacy = JSON.parse(legacyRaw);
          if (
            parsedLegacy &&
            typeof parsedLegacy.verifier === "string" &&
            parsedLegacy.enabled === true
          ) {
            await secureSet(configKey, legacyRaw);
            if (hasExplicitUser) {
              await secureDel(LEGACY_CONFIG_KEY);
            }
            raw = legacyRaw;
          }
        } catch {}
      }
    }

    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.verifier === "string") {
        return {
          enabled: Boolean(parsed.enabled),
          verifier: parsed.verifier,
          timeout: (parsed.timeout as AppLockTimeout) || "immediately",
          biometricsEnabled: Boolean(parsed.biometricsEnabled),
        };
      }
      return null;
    } catch {
      return null;
    }
  },

  async setConfig(
    config: LocalAppLockConfig | null,
    userId?: string | null,
  ): Promise<void> {
    const { configKey } = getScopedKeys(userId);
    if (!config) {
      await secureDel(configKey);
      await secureDel(LEGACY_CONFIG_KEY);
      return;
    }
    await secureSet(configKey, JSON.stringify(config));
  },

  async getLockout(userId?: string | null): Promise<LockoutState> {
    const { lockoutKey, hasExplicitUser } = getScopedKeys(userId);
    let raw = await secureGet(lockoutKey);
    if (!raw) {
      const legacyRaw = await secureGet(LEGACY_LOCKOUT_KEY);
      if (legacyRaw) {
        await secureSet(lockoutKey, legacyRaw);
        if (hasExplicitUser) {
          await secureDel(LEGACY_LOCKOUT_KEY);
        }
        raw = legacyRaw;
      }
    }
    if (!raw) return { failedAttempts: 0, lockoutUntil: 0 };
    try {
      const parsed = JSON.parse(raw);
      return {
        failedAttempts: Number(parsed.failedAttempts) || 0,
        lockoutUntil: Number(parsed.lockoutUntil) || 0,
      };
    } catch {
      return { failedAttempts: 0, lockoutUntil: 0 };
    }
  },

  async setLockout(state: LockoutState, userId?: string | null): Promise<void> {
    const { lockoutKey } = getScopedKeys(userId);
    await secureSet(lockoutKey, JSON.stringify(state));
  },

  async hashPin(pin: string): Promise<{ verifier: string }> {
    const pinStr = typeof pin === "string" ? pin : String(pin ?? "");
    const saltBytes = generateSecureRandomBytes(16);
    const saltHex = bytesToHex(saltBytes);
    const derived = await derivePbkdf2Sha256(
      pinStr,
      saltBytes,
      PBKDF2_ITERATIONS,
      32,
    );
    const hashHex = bytesToHex(derived);
    return {
      verifier: `pbkdf2:${PBKDF2_ITERATIONS}:${saltHex}:${hashHex}`,
    };
  },

  async verifyPin(pin: string, verifier: string): Promise<boolean> {
    if (!verifier || typeof verifier !== "string") return false;
    const pinStr = typeof pin === "string" ? pin : String(pin ?? "");
    if (!pinStr) return false;

    if (verifier.startsWith("pbkdf2:")) {
      const parts = verifier.split(":");
      if (parts.length !== 4) return false;
      const iterations = Number.parseInt(parts[1], 10);
      const saltHex = parts[2];
      const expectedHex = parts[3];
      if (!Number.isFinite(iterations) || iterations < 1 || iterations > 500_000) {
        return false;
      }
      const saltBytes = hexToBytes(saltHex);
      if (!saltBytes || !expectedHex) return false;
      const derived = await derivePbkdf2Sha256(
        pinStr,
        saltBytes,
        iterations,
        expectedHex.length / 2,
      );
      const computedHex = bytesToHex(derived).toLowerCase();
      return constantTimeHexEqual(computedHex, expectedHex.toLowerCase());
    }

    if (verifier.startsWith("v2:local:")) {
      const parts = verifier.split(":");
      if (parts.length !== 4) return false;
      const salt = parts[2];
      const expected = parts[3];
      if (expected.length === 8) {
        return constantTimeHexEqual(legacyFnv1aHex(pinStr, salt), expected);
      }
      if (expected.length === 64) {
        return constantTimeHexEqual(legacySha256Hex(pinStr, salt), expected);
      }
      return false;
    }

    // Legacy 2-part fallback: "<salt>:<hash>"
    const [salt, expected] = verifier.split(":");
    if (!salt || !expected) return false;
    if (expected.length === 8) {
      return constantTimeHexEqual(legacyFnv1aHex(pinStr, salt), expected);
    }
    return constantTimeHexEqual(legacySha256Hex(pinStr, salt), expected);
  },

  isLegacyVerifier(verifier?: string | null): boolean {
    if (!verifier || typeof verifier !== "string") return false;
    return !verifier.startsWith("pbkdf2:");
  },

  async isBiometricsSupported(): Promise<boolean> {
    if (Platform.OS === "web") return false;
    try {
      const mod = "expo-local-authentication";
      const LocalAuth = require(mod);
      if (!LocalAuth) return false;
      const hasHardware = await LocalAuth.hasHardwareAsync();
      const isEnrolled = await LocalAuth.isEnrolledAsync();
      return Boolean(hasHardware && isEnrolled);
    } catch {
      return false;
    }
  },

  async authenticateBiometricsDetailed(
    promptMessage = "Unlock Chatty",
  ): Promise<{
    success: boolean;
    status: "success" | "cancelled" | "lockout" | "not_enrolled" | "unavailable" | "error";
    message?: string;
  }> {
    if (Platform.OS === "web") {
      return {
        success: false,
        status: "unavailable",
        message: "Biometric unlock is unavailable on web.",
      };
    }
    try {
      const mod = "expo-local-authentication";
      const LocalAuth = require(mod);
      if (!LocalAuth) {
        return {
          success: false,
          status: "unavailable",
          message: "Biometric authentication is unavailable.",
        };
      }
      const hasHardware = await LocalAuth.hasHardwareAsync();
      if (!hasHardware) {
        return {
          success: false,
          status: "unavailable",
          message: "No biometric hardware available on this device.",
        };
      }
      const isEnrolled = await LocalAuth.isEnrolledAsync();
      if (!isEnrolled) {
        return {
          success: false,
          status: "not_enrolled",
          message: "No biometrics enrolled. Use your PIN or enroll biometrics in device settings.",
        };
      }

      const res = await LocalAuth.authenticateAsync({
        promptMessage,
        cancelLabel: "Use PIN",
        fallbackLabel: "Use PIN",
        disableDeviceFallback: true,
      });

      if (res?.success) {
        return { success: true, status: "success" };
      }

      const code = String(res?.error || "");
      if (
        code === "user_cancel" ||
        code === "system_cancel" ||
        code === "app_cancel" ||
        code === "user_fallback"
      ) {
        return {
          success: false,
          status: "cancelled",
          message: "Biometric verification canceled. Enter your PIN.",
        };
      }
      if (code === "lockout" || code === "lockout_permanent") {
        return {
          success: false,
          status: "lockout",
          message: "Biometrics temporarily locked. Please unlock with your PIN.",
        };
      }
      if (code === "not_enrolled" || code === "passcode_not_set") {
        return {
          success: false,
          status: "not_enrolled",
          message: "Device biometrics not enrolled. Enter your PIN.",
        };
      }

      return {
        success: false,
        status: "error",
        message: "Biometric verification failed. Please enter your PIN.",
      };
    } catch (err) {
      console.warn("[appLockStorage] Biometrics authentication error:", err);
      return {
        success: false,
        status: "error",
        message: "Biometric verification failed. Please enter your PIN.",
      };
    }
  },

  async authenticateBiometrics(
    promptMessage = "Unlock Chatty",
  ): Promise<boolean> {
    const res = await this.authenticateBiometricsDetailed(promptMessage);
    return res.success;
  },
};
