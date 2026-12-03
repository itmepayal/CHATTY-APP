import { p256 } from "@noble/curves/nist.js";
import { gcm } from "@noble/ciphers/aes.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { pbkdf2, pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  getCachedExpoCrypto,
  isInsecureDevFallbackActive,
  reprobeExpoCryptoAndPolyfill,
} from "../polyfills/crypto";

export interface EcPublicJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
}

export interface EcPrivateJwk extends EcPublicJwk {
  d: string;
}

export const E2EE_ALGORITHM = "ECDH-P256-HKDF-AES-256-GCM";
export const HKDF_SALT_LENGTH = 32;
export const HKDF_INFO_STRING = "chatty-e2ee-v1";
export const AES_GCM_IV_BYTES = 12;
export const PBKDF2_DEFAULT_ITERATIONS = 600_000;
export const PBKDF2_SALT_BYTES = 16;

export const CRYPTO_RUNTIME_UNAVAILABLE_CODE = "CRYPTO_RUNTIME_UNAVAILABLE";

export class CryptoRuntimeError extends Error {
  readonly code = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
  readonly retryable = true;

  constructor(message: string) {
    super(message);
    this.name = "CryptoRuntimeError";
  }
}

export const MISSING_SECURE_CRYPTO_MSG =
  "Secure crypto module missing in this app build. Rebuild the app.";

export function isCryptoRuntimeError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  if (code === CRYPTO_RUNTIME_UNAVAILABLE_CODE) return true;
  const msg = String((err as { message?: unknown }).message || "");
  return (
    msg.includes("getRandomValues must be defined") ||
    msg.includes("Secure random number generator unavailable") ||
    msg.includes("Secure crypto module missing") ||
    msg.includes(CRYPTO_RUNTIME_UNAVAILABLE_CODE)
  );
}

type NodeBufferShim = {
  from(value: string | Uint8Array, encoding?: string): Uint8Array & {
    toString(encoding?: string): string;
  };
};

function getRandomBytesCompat(size: number): Uint8Array {
  if (isInsecureDevFallbackActive()) {
    throw new CryptoRuntimeError(MISSING_SECURE_CRYPTO_MSG);
  }
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const out = new Uint8Array(size);
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  const expoMod = getCachedExpoCrypto();
  if (typeof expoMod?.getRandomValues === "function") {
    const out = new Uint8Array(size);
    expoMod.getRandomValues(out);
    return out;
  }
  if (typeof expoMod?.getRandomBytes === "function") {
    return expoMod.getRandomBytes(size);
  }
  throw new CryptoRuntimeError(
    "crypto.getRandomValues must be defined (secure random number generator unavailable).",
  );
}

const B64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function utf8ToBytesPure(str: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        i++;
        code = 0x10000 + ((code & 0x3ff) << 10) + (next & 0x3ff);
        out.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      } else {
        out.push(0xef, 0xbf, 0xbd);
      }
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

function bytesToUtf8Pure(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      if (i >= bytes.length) throw new Error("Invalid UTF-8 sequence");
      const b1 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80 || b0 < 0xc2) throw new Error("Invalid UTF-8 sequence");
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0) {
      if (i + 1 >= bytes.length) throw new Error("Invalid UTF-8 sequence");
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) {
        throw new Error("Invalid UTF-8 sequence");
      }
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) {
        throw new Error("Invalid UTF-8 sequence");
      }
      out += String.fromCharCode(cp);
    } else if ((b0 & 0xf8) === 0xf0) {
      if (i + 2 >= bytes.length) throw new Error("Invalid UTF-8 sequence");
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) {
        throw new Error("Invalid UTF-8 sequence");
      }
      const cp =
        ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) throw new Error("Invalid UTF-8 sequence");
      const adj = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
    } else {
      throw new Error("Invalid UTF-8 sequence");
    }
  }
  return out;
}

export function utf8ToBytes(str: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") {
    try {
      return new TextEncoder().encode(str);
    } catch {
      // Fallback to pure JS on partial Hermes TextEncoder
    }
  }
  return utf8ToBytesPure(str);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (err: unknown) {
      // Hermes without full ICU can throw RangeError for { fatal: true } on constructor;
      // fall through to strict pure-JS UTF-8 decoder.
      if (!(err instanceof RangeError) && !(err instanceof TypeError)) {
        throw err;
      }
    }
  }
  return bytesToUtf8Pure(bytes);
}

export function bytesToB64(bytes: Uint8Array): string {
  if (typeof btoa === "function") {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }
  const nodeBuf = (globalThis as { Buffer?: NodeBufferShim }).Buffer;
  if (nodeBuf) {
    return nodeBuf.from(bytes).toString("base64");
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const hasB = i + 1 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0;
    const hasC = i + 2 < bytes.length;
    const c = hasC ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out +=
      B64_ALPHABET[(n >> 18) & 63] +
      B64_ALPHABET[(n >> 12) & 63] +
      (hasB ? B64_ALPHABET[(n >> 6) & 63] : "=") +
      (hasC ? B64_ALPHABET[n & 63] : "=");
  }
  return out;
}

/**
 * Decodes either standard base64 or base64url, stripping whitespace and restoring missing padding.
 */
export function b64ToBytes(input: string): Uint8Array {
  const clean = String(input || "")
    .trim()
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/\s+/g, "");
  if (!clean) return new Uint8Array(0);
  const padded = clean.padEnd(Math.ceil(clean.length / 4) * 4, "=");

  if (typeof atob === "function") {
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  const nodeBuf = (globalThis as { Buffer?: NodeBufferShim }).Buffer;
  if (nodeBuf) {
    return new Uint8Array(nodeBuf.from(padded, "base64"));
  }
  const bytes: number[] = [];
  for (let i = 0; i < padded.length; i += 4) {
    const c0 = B64_ALPHABET.indexOf(padded[i]);
    const c1 = B64_ALPHABET.indexOf(padded[i + 1]);
    const p2 = padded[i + 2];
    const p3 = padded[i + 3];
    const c2 = p2 === "=" ? 0 : B64_ALPHABET.indexOf(p2);
    const c3 = p3 === "=" ? 0 : B64_ALPHABET.indexOf(p3);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      throw new Error("Invalid base64 encoding.");
    }
    const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    bytes.push((n >> 16) & 0xff);
    if (p2 !== "=") bytes.push((n >> 8) & 0xff);
    if (p3 !== "=") bytes.push(n & 0xff);
  }
  return new Uint8Array(bytes);
}

export function bytesToB64Url(bytes: Uint8Array): string {
  return bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function b64UrlToBytes(input: string): Uint8Array {
  return b64ToBytes(input);
}

function pad32(bytes: Uint8Array): Uint8Array {
  if (bytes.length === 32) return bytes;
  if (bytes.length > 32) return bytes.slice(bytes.length - 32);
  const out = new Uint8Array(32);
  out.set(bytes, 32 - bytes.length);
  return out;
}

export function randomIv(length = AES_GCM_IV_BYTES): Uint8Array {
  return getRandomBytesCompat(length);
}

export function randomBytes(length: number): Uint8Array {
  return getRandomBytesCompat(length);
}

export function generateP256KeyPair(): {
  privateKeyBytes: Uint8Array;
  publicKeyRaw: Uint8Array;
  privateJwk: EcPrivateJwk;
  publicJwk: EcPublicJwk;
} {
  if (isInsecureDevFallbackActive()) {
    throw new CryptoRuntimeError(MISSING_SECURE_CRYPTO_MSG);
  }
  const privateKeyBytes = p256.utils.randomSecretKey();
  const publicKeyRaw = p256.getPublicKey(privateKeyBytes, false);
  const x = bytesToB64Url(publicKeyRaw.slice(1, 33));
  const y = bytesToB64Url(publicKeyRaw.slice(33, 65));
  const d = bytesToB64Url(pad32(privateKeyBytes));
  const publicJwk: EcPublicJwk = { kty: "EC", crv: "P-256", x, y };
  const privateJwk: EcPrivateJwk = { ...publicJwk, d };
  return { privateKeyBytes, publicKeyRaw, privateJwk, publicJwk };
}

export function jwkToPrivateBytes(jwk: EcPrivateJwk): Uint8Array {
  if (!jwk?.d) {
    throw new Error("Invalid private JWK: missing d.");
  }
  return pad32(b64UrlToBytes(jwk.d));
}

export function jwkToPublicPointBytes(jwk: EcPublicJwk): Uint8Array {
  if (!jwk?.x || !jwk?.y) {
    throw new Error("Invalid public JWK: missing x/y.");
  }
  if (jwk.kty && jwk.kty !== "EC") {
    throw new Error(`Invalid public JWK kty: ${jwk.kty}`);
  }
  if (jwk.crv && jwk.crv !== "P-256") {
    throw new Error(`Invalid public JWK curve: ${jwk.crv}`);
  }
  const x = pad32(b64UrlToBytes(jwk.x));
  const y = pad32(b64UrlToBytes(jwk.y));
  const point = new Uint8Array(65);
  point[0] = 0x04;
  point.set(x, 1);
  point.set(y, 33);
  p256.Point.fromBytes(point).assertValidity();
  return point;
}

export function publicKeysMatch(
  a?: Partial<EcPublicJwk> | null,
  b?: Partial<EcPublicJwk> | null,
): boolean {
  if (!a?.x || !a?.y || !b?.x || !b?.y) return false;
  return String(a.x) === String(b.x) && String(a.y) === String(b.y);
}

/** Prefer the envelope's declared version, but never discard available history keys. */
export function prioritizeKeyVersions<T extends { version: number }>(
  keys: T[],
  preferredVersion?: number | null,
): T[] {
  if (preferredVersion == null) return [...keys];
  return [
    ...keys.filter((key) => key.version === preferredVersion),
    ...keys.filter((key) => key.version !== preferredVersion),
  ];
}

/**
 * Derives the raw 32-byte ECDH shared secret (X coordinate), matching
 * WebCrypto `subtle.deriveKey({ name: "ECDH" }, priv, { name: "AES-GCM", length: 256 })`
 * used by the web client's device linking flow.
 */
export function deriveRawEcdhAesKey(
  privateKeyBytes: Uint8Array,
  peerPublicPointBytes: Uint8Array,
): Uint8Array {
  const sharedPoint = p256.getSharedSecret(privateKeyBytes, peerPublicPointBytes, false);
  return sharedPoint.slice(1, 33);
}

/**
 * Derives a 256-bit AES-GCM key from P-256 ECDH + HKDF-SHA256 matching WebCrypto exactly.
 */
export function deriveSharedAesKey(
  privateKeyBytes: Uint8Array,
  peerPublicPointBytes: Uint8Array,
): Uint8Array {
  const sharedPoint = p256.getSharedSecret(privateKeyBytes, peerPublicPointBytes, false);
  // ECDH deriveBits uses the 32-byte x coordinate (bytes 1..32 of uncompressed point)
  const sharedX = sharedPoint.slice(1, 33);
  return hkdf(
    sha256,
    sharedX,
    new Uint8Array(HKDF_SALT_LENGTH),
    utf8ToBytes(HKDF_INFO_STRING),
    32,
  );
}

export function aesGcmEncrypt(
  keyBytes: Uint8Array,
  ivBytes: Uint8Array,
  plaintextBytes: Uint8Array,
): Uint8Array {
  if (ivBytes.length !== AES_GCM_IV_BYTES) {
    throw new Error(`Invalid AES-GCM IV length: ${ivBytes.length}`);
  }
  return gcm(keyBytes, ivBytes).encrypt(plaintextBytes);
}

export function aesGcmDecrypt(
  keyBytes: Uint8Array,
  ivBytes: Uint8Array,
  ciphertextBytes: Uint8Array,
): Uint8Array {
  if (ivBytes.length !== AES_GCM_IV_BYTES && ivBytes.length !== 16) {
    throw new Error(`Invalid AES-GCM IV length: ${ivBytes.length}`);
  }
  return gcm(keyBytes, ivBytes).decrypt(ciphertextBytes);
}

function parseBackupEnvelope(envelopeInput: string | Record<string, unknown>): {
  iterations: number;
  salt: Uint8Array;
  iv: Uint8Array;
  ciphertext: Uint8Array;
} {
  let env = envelopeInput;
  if (typeof envelopeInput === "string") {
    try {
      env = JSON.parse(envelopeInput) as Record<string, unknown>;
    } catch {
      throw new Error("Corrupted E2EE backup envelope.");
    }
  }
  if (!env || typeof env !== "object" || !env.salt || !env.iv || !env.ciphertext) {
    throw new Error("Corrupted E2EE backup envelope.");
  }
  const version = env.version;
  if (version !== undefined && version !== 1) {
    throw new Error(`Unsupported backup version: ${String(version)}`);
  }
  const algorithm = env.algorithm;
  if (algorithm !== undefined && algorithm !== "AES-256-GCM") {
    throw new Error(`Unsupported backup algorithm: ${String(algorithm)}`);
  }
  const iterations = Number(env.iterations) || PBKDF2_DEFAULT_ITERATIONS;
  if (!Number.isFinite(iterations) || iterations < 100_000) {
    throw new Error("Invalid iteration count in backup envelope.");
  }
  return {
    iterations,
    salt: b64ToBytes(String(env.salt)),
    iv: b64ToBytes(String(env.iv)),
    ciphertext: b64ToBytes(String(env.ciphertext)),
  };
}

function validateDecryptedBackupJwk(plainBytes: Uint8Array): EcPrivateJwk {
  const jwk = JSON.parse(bytesToUtf8(plainBytes)) as EcPrivateJwk;
  if (
    !jwk ||
    jwk.kty !== "EC" ||
    jwk.crv !== "P-256" ||
    !jwk.d ||
    !jwk.x ||
    !jwk.y
  ) {
    throw new Error("Decrypted backup does not contain valid EC P-256 JWK.");
  }
  return jwk;
}

export function encryptPrivateKeyBackup(
  privateJwk: EcPrivateJwk,
  passphrase: string,
): { serialized: string; envelope: Record<string, unknown> } {
  if (!privateJwk?.d || !privateJwk?.x || !privateJwk?.y) {
    throw new Error("Invalid private JWK for backup.");
  }
  const salt = randomBytes(PBKDF2_SALT_BYTES);
  const iv = randomIv();
  const key = pbkdf2(sha256, utf8ToBytes(passphrase), salt, {
    c: PBKDF2_DEFAULT_ITERATIONS,
    dkLen: 32,
  });
  const ciphertext = aesGcmEncrypt(key, iv, utf8ToBytes(JSON.stringify(privateJwk)));
  const envelope = {
    version: 1,
    algorithm: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_DEFAULT_ITERATIONS,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ciphertext: bytesToB64(ciphertext),
  };
  return { serialized: JSON.stringify(envelope), envelope };
}

export async function encryptPrivateKeyBackupAsync(
  privateJwk: EcPrivateJwk,
  passphrase: string,
): Promise<{ serialized: string; envelope: Record<string, unknown> }> {
  if (!privateJwk?.d || !privateJwk?.x || !privateJwk?.y) {
    throw new Error("Invalid private JWK for backup.");
  }
  const salt = randomBytes(PBKDF2_SALT_BYTES);
  const iv = randomIv();
  const key = await pbkdf2Async(sha256, utf8ToBytes(passphrase), salt, {
    c: PBKDF2_DEFAULT_ITERATIONS,
    dkLen: 32,
    asyncTick: 15,
  });
  const ciphertext = aesGcmEncrypt(key, iv, utf8ToBytes(JSON.stringify(privateJwk)));
  const envelope = {
    version: 1,
    algorithm: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_DEFAULT_ITERATIONS,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ciphertext: bytesToB64(ciphertext),
  };
  return { serialized: JSON.stringify(envelope), envelope };
}

export function decryptPrivateKeyBackup(
  envelopeInput: string | Record<string, unknown>,
  passphrase: string,
): EcPrivateJwk {
  const { iterations, salt, iv, ciphertext } = parseBackupEnvelope(envelopeInput);

  const key = pbkdf2(sha256, utf8ToBytes(passphrase), salt, {
    c: iterations,
    dkLen: 32,
  });
  let plainBytes: Uint8Array;
  try {
    plainBytes = aesGcmDecrypt(key, iv, ciphertext);
  } catch {
    throw new Error("Invalid recovery key or passphrase.");
  }
  return validateDecryptedBackupJwk(plainBytes);
}

export async function decryptPrivateKeyBackupAsync(
  envelopeInput: string | Record<string, unknown>,
  passphrase: string,
): Promise<EcPrivateJwk> {
  const { iterations, salt, iv, ciphertext } = parseBackupEnvelope(envelopeInput);

  const key = await pbkdf2Async(sha256, utf8ToBytes(passphrase), salt, {
    c: iterations,
    dkLen: 32,
    asyncTick: 15,
  });
  let plainBytes: Uint8Array;
  try {
    plainBytes = aesGcmDecrypt(key, iv, ciphertext);
  } catch {
    throw new Error("Invalid recovery key or passphrase.");
  }
  return validateDecryptedBackupJwk(plainBytes);
}

export function computeKeyFingerprint(publicJwk?: Partial<EcPublicJwk> | null): string {
  if (!publicJwk?.x || !publicJwk?.y) return "";
  const digest = sha256(utf8ToBytes(`P-256:${publicJwk.x}:${publicJwk.y}`));
  const hex = Array.from(digest)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()
    .slice(0, 32);
  return hex.match(/.{1,4}/g)?.join(" ") || hex;
}

export function formatShortFingerprint(publicJwk?: Partial<EcPublicJwk> | null): string {
  const full = computeKeyFingerprint(publicJwk);
  return full ? full.split(" ").slice(0, 3).join(" ") : "";
}

let selfTestBootLogged = false;

export function resetCryptoSelfTestLogForRetry(): void {
  selfTestBootLogged = false;
}

/**
 * Verifies at E2EE startup that the JS/native CSPRNG (`crypto.getRandomValues`),
 * AES-256-GCM roundtrip, and P-256 ECDH + HKDF shared secret derivation work cleanly.
 */
export function assertCryptoReady(opts?: { reprobe?: boolean }): void {
  const isDev =
    typeof __DEV__ !== "undefined"
      ? Boolean(__DEV__)
      : process.env.NODE_ENV !== "production";
  if (opts?.reprobe) {
    reprobeExpoCryptoAndPolyfill();
  }
  if (isDev && !selfTestBootLogged && process.env.NODE_ENV !== "test") {
    selfTestBootLogged = true;
    console.info("[Crypto SelfTest Pre-Check]", {
      typeofCrypto: typeof globalThis.crypto,
      typeofGetRandomValues: typeof globalThis.crypto?.getRandomValues,
      typeofRandomUUID: typeof globalThis.crypto?.randomUUID,
    });
  }

  try {
    if (typeof globalThis.crypto?.getRandomValues !== "function") {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: crypto.getRandomValues must be defined.",
      );
    }
    const probe = new Uint8Array(32);
    globalThis.crypto.getRandomValues(probe);
    if (probe.length !== 32 || probe.every((b) => b === 0)) {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: crypto.getRandomValues produced invalid output.",
      );
    }
    if (isInsecureDevFallbackActive()) {
      throw new CryptoRuntimeError(MISSING_SECURE_CRYPTO_MSG);
    }

    const msg = "chatty-e2ee-selftest";
    const key = randomBytes(32);
    const iv = randomIv();
    const ct = aesGcmEncrypt(key, iv, utf8ToBytes(msg));
    const pt = bytesToUtf8(aesGcmDecrypt(key, iv, ct));
    if (pt !== msg) {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: AES-256-GCM self-test roundtrip mismatch.",
      );
    }
    const tampered = new Uint8Array(ct);
    tampered[0] ^= 0xff;
    let tamperRejected = false;
    try {
      aesGcmDecrypt(key, iv, tampered);
    } catch {
      tamperRejected = true;
    }
    if (!tamperRejected) {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: AES-256-GCM tag verification failed.",
      );
    }

    const a = generateP256KeyPair();
    const b = generateP256KeyPair();
    const sharedA = deriveSharedAesKey(a.privateKeyBytes, b.publicKeyRaw);
    const sharedB = deriveSharedAesKey(b.privateKeyBytes, a.publicKeyRaw);
    if (
      sharedA.length !== 32 ||
      sharedB.length !== 32 ||
      !sharedA.every((v, idx) => v === sharedB[idx])
    ) {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: P-256 ECDH self-test derivation mismatch.",
      );
    }
  } catch (err: unknown) {
    if (err instanceof CryptoRuntimeError) throw err;
    const msg = err instanceof Error ? err.message : String(err || "unknown error");
    throw new CryptoRuntimeError(`${CRYPTO_RUNTIME_UNAVAILABLE_CODE}: ${msg}`);
  }
}

let testSelfTestRunCounterForUnitTests: number | null = null;
export function _getSelfTestBootLogged(): boolean {
  return selfTestBootLogged;
}
void testSelfTestRunCounterForUnitTests;
