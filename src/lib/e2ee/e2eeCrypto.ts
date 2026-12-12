import { p256 } from "@noble/curves/nist.js";
import { gcm } from "@noble/ciphers/aes.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { pbkdf2, pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  getCachedExpoCrypto,
  getCryptoDiagnostics,
  isInsecureDevFallbackActive,
  reprobeExpoCryptoAndPolyfill,
  type CryptoDiagnostics,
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

export const PROTOCOL_VERSION = 2;
export const E2EE_ALGORITHM = "ECDH-P256-HKDF-AES-256-GCM";
export const E2EE_ALGORITHM_V2 = "ECDH-P256-HKDF-AES-256-GCM-V2";
export const HKDF_SALT_LENGTH = 32;
export const HKDF_INFO_STRING = "chatty-e2ee-v1";
export const LINK_HKDF_INFO = "chatty-device-link-v2";
export const MEDIA_ENVELOPE_PREFIX = "__chatty_media_v2__:";
export const AES_GCM_IV_BYTES = 12;
export const PBKDF2_DEFAULT_ITERATIONS = 600_000;
export const PBKDF2_SALT_BYTES = 16;

export const CRYPTO_RUNTIME_UNAVAILABLE_CODE = "CRYPTO_RUNTIME_UNAVAILABLE";

export class CryptoRuntimeError extends Error {
  readonly code = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
  readonly retryable = true;
  readonly nativeModuleMissing: boolean;
  readonly diagnosticReason: string | null;

  constructor(
    message: string,
    opts?: { nativeModuleMissing?: boolean; diagnosticReason?: string | null },
  ) {
    super(message);
    this.name = "CryptoRuntimeError";
    this.nativeModuleMissing = Boolean(opts?.nativeModuleMissing);
    this.diagnosticReason = opts?.diagnosticReason ?? null;
  }
}

export const MISSING_SECURE_CRYPTO_MSG =
  "Secure cryptography is unavailable in this app build. Install a compatible development build.";

export function getMobileCryptoDiagnostics(): CryptoDiagnostics {
  return getCryptoDiagnostics();
}

export function isCryptoRuntimeError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  if (code === CRYPTO_RUNTIME_UNAVAILABLE_CODE) return true;
  const msg = String((err as { message?: unknown }).message || "");
  return (
    msg.includes("getRandomValues must be defined") ||
    msg.includes("Secure random number generator unavailable") ||
    msg.includes("Secure crypto module missing") ||
    msg.includes("Secure cryptography is unavailable") ||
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

export function validatePrivateKeyMatchesPublic(
  privateJwk?: EcPrivateJwk | null,
  publicJwk?: Partial<EcPublicJwk> | null,
): boolean {
  if (!privateJwk?.d || !publicJwk?.x || !publicJwk?.y) return false;
  try {
    const privBytes = jwkToPrivateBytes(privateJwk);
    const pubRaw = p256.getPublicKey(privBytes, false);
    const derivedX = bytesToB64Url(pubRaw.slice(1, 33));
    const derivedY = bytesToB64Url(pubRaw.slice(33, 65));
    return publicKeysMatch({ x: derivedX, y: derivedY }, publicJwk);
  } catch {
    return false;
  }
}

/**
 * Verifies a restored or persisted identity keypair is valid AND can perform
 * real P-256 ECDH + HKDF-SHA256 + AES-256-GCM AAD encrypt/decrypt operations.
 */
export function verifyIdentityKeyUsable(
  privateJwk?: EcPrivateJwk | null,
  publicJwk?: Partial<EcPublicJwk> | null,
): boolean {
  if (!validatePrivateKeyMatchesPublic(privateJwk, publicJwk)) {
    return false;
  }
  let privBytes: Uint8Array | null = null;
  let ephPriv: Uint8Array | null = null;
  let kEnc: Uint8Array | null = null;
  let kDec: Uint8Array | null = null;
  try {
    privBytes = jwkToPrivateBytes(privateJwk!);
    const pubPoint = jwkToPublicPointBytes(publicJwk as EcPublicJwk);
    const eph = generateP256KeyPair();
    ephPriv = eph.privateKeyBytes;
    kEnc = deriveSharedAesKey(eph.privateKeyBytes, pubPoint);
    kDec = deriveSharedAesKey(privBytes, eph.publicKeyRaw);
    const iv = randomIv();
    const aad = buildEnvelopeAad("verify", "self", 1);
    const ct = aesGcmEncrypt(kEnc, iv, utf8ToBytes("key-usable-check"), aad);
    const pt = bytesToUtf8(aesGcmDecrypt(kDec, iv, ct, aad));
    return pt === "key-usable-check";
  } catch {
    return false;
  } finally {
    privBytes?.fill(0);
    ephPriv?.fill(0);
    kEnc?.fill(0);
    kDec?.fill(0);
  }
}

export function deriveLinkAesKeyV2(
  privateKeyBytes: Uint8Array,
  peerPublicPointBytes: Uint8Array,
): Uint8Array {
  const sharedPoint = p256.getSharedSecret(privateKeyBytes, peerPublicPointBytes, false);
  const sharedX = sharedPoint.slice(1, 33);
  return hkdf(
    sha256,
    sharedX,
    new Uint8Array(HKDF_SALT_LENGTH),
    utf8ToBytes(LINK_HKDF_INFO),
    32,
  );
}

/**
 * Derives the raw 32-byte ECDH shared secret (X coordinate), matching
 * WebCrypto `subtle.deriveKey({ name: "ECDH" }, priv, { name: "AES-GCM", length: 256 })`
 * used by the legacy v1 device linking flow.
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
  aad?: Uint8Array,
): Uint8Array {
  if (ivBytes.length !== AES_GCM_IV_BYTES) {
    throw new Error(`Invalid AES-GCM IV length: ${ivBytes.length}`);
  }
  return (aad ? gcm(keyBytes, ivBytes, aad) : gcm(keyBytes, ivBytes)).encrypt(
    plaintextBytes,
  );
}

export function aesGcmDecrypt(
  keyBytes: Uint8Array,
  ivBytes: Uint8Array,
  ciphertextBytes: Uint8Array,
  aad?: Uint8Array,
): Uint8Array {
  if (ivBytes.length !== AES_GCM_IV_BYTES && ivBytes.length !== 16) {
    throw new Error(`Invalid AES-GCM IV length: ${ivBytes.length}`);
  }
  return (aad ? gcm(keyBytes, ivBytes, aad) : gcm(keyBytes, ivBytes)).decrypt(
    ciphertextBytes,
  );
}

function normAadId(v: unknown): string {
  if (!v) return "";
  if (typeof v === "object") {
    const o = v as { _id?: unknown; id?: unknown };
    return String(o._id ?? o.id ?? "");
  }
  return String(v);
}

export function buildDmMessageAad(
  senderId: unknown,
  receiverId: unknown,
  senderDeviceId: unknown,
  keyVersion: unknown,
): Uint8Array {
  return utf8ToBytes(
    `chatty:dm:v2|sender=${normAadId(senderId)}|receiver=${normAadId(receiverId)}|senderDevice=${String(senderDeviceId || "default")}|keyVersion=${Number(keyVersion || 1)}`,
  );
}

export function buildEnvelopeAad(
  userId: unknown,
  deviceId: unknown,
  keyVersion: unknown,
): Uint8Array {
  return utf8ToBytes(
    `chatty:env:v2|user=${normAadId(userId)}|device=${String(deviceId || "default")}|keyVersion=${Number(keyVersion || 1)}`,
  );
}

export function buildGroupMessageAad(
  groupId: unknown,
  senderId: unknown,
  keyVersion: unknown,
): Uint8Array {
  return utf8ToBytes(
    `chatty:group:v2|group=${normAadId(groupId)}|sender=${normAadId(senderId)}|keyVersion=${Number(keyVersion || 1)}`,
  );
}

export function buildMediaAad(mimeType: unknown, byteLength: unknown): Uint8Array {
  return utf8ToBytes(
    `chatty:media:v2|mime=${String(mimeType || "application/octet-stream")}|size=${Number(byteLength || 0)}`,
  );
}

export function buildLinkAad(userId: unknown): Uint8Array {
  return utf8ToBytes(`chatty:link:v2|user=${normAadId(userId)}`);
}

export function sha256Hex(bytes: Uint8Array): string {
  const digest = sha256(bytes);
  return Array.from(digest)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface EncryptedMediaMetadata {
  v: number;
  mediaKey: string;
  mediaIv: string;
  mimeType: string;
  fileName: string;
  size: number;
  cipherSize?: number;
  cipherSha256?: string;
  duration?: number | null;
  kind?: string | null;
  caption?: string;
}

export function parseMediaEnvelope(text?: string | null): EncryptedMediaMetadata | null {
  if (typeof text !== "string" || !text.startsWith(MEDIA_ENVELOPE_PREFIX)) {
    return null;
  }
  try {
    const parsed = JSON.parse(text.slice(MEDIA_ENVELOPE_PREFIX.length)) as EncryptedMediaMetadata;
    if (!parsed || typeof parsed !== "object" || !parsed.mediaKey || !parsed.mediaIv) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function encryptMediaBytes(
  plainBytes: Uint8Array,
  options: {
    mimeType?: string;
    fileName?: string;
    duration?: number | null;
    kind?: string | null;
    caption?: string;
  } = {},
): {
  encryptedBytes: Uint8Array;
  metadataString: string;
  meta: EncryptedMediaMetadata;
} {
  const mimeType = options.mimeType || "application/octet-stream";
  const fileName = options.fileName || "attachment";
  const mediaKey = randomBytes(32);
  const mediaIv = randomIv();
  try {
    const aad = buildMediaAad(mimeType, plainBytes.byteLength);
    const encryptedBytes = aesGcmEncrypt(mediaKey, mediaIv, plainBytes, aad);
    const cipherSha256 = sha256Hex(encryptedBytes);
    const meta: EncryptedMediaMetadata = {
      v: 2,
      mediaKey: bytesToB64(mediaKey),
      mediaIv: bytesToB64(mediaIv),
      mimeType,
      fileName,
      size: plainBytes.byteLength,
      cipherSize: encryptedBytes.byteLength,
      cipherSha256,
      duration: options.duration ?? null,
      kind: options.kind ?? null,
      caption: options.caption ?? "",
    };
    return {
      encryptedBytes,
      metadataString: `${MEDIA_ENVELOPE_PREFIX}${JSON.stringify(meta)}`,
      meta,
    };
  } finally {
    mediaKey.fill(0);
  }
}

export function decryptMediaBytes(
  encryptedBytes: Uint8Array,
  meta: EncryptedMediaMetadata,
): { bytes: Uint8Array; mimeType: string; fileName: string } {
  if (!meta?.mediaKey || !meta?.mediaIv) {
    throw new Error("INVALID_MEDIA_ENVELOPE");
  }
  if (meta.cipherSha256) {
    const actualSha = sha256Hex(encryptedBytes);
    if (actualSha !== meta.cipherSha256) {
      throw new Error("MEDIA_INTEGRITY_FAILED");
    }
  }
  const keyBytes = b64ToBytes(meta.mediaKey);
  try {
    const aad = buildMediaAad(meta.mimeType, meta.size);
    const bytes = aesGcmDecrypt(keyBytes, b64ToBytes(meta.mediaIv), encryptedBytes, aad);
    return {
      bytes,
      mimeType: meta.mimeType || "application/octet-stream",
      fileName: meta.fileName || "attachment",
    };
  } finally {
    keyBytes.fill(0);
  }
}

export function computeSafetyNumber(
  myUserId: string,
  myPublicJwk?: Partial<EcPublicJwk> | null,
  peerUserId?: string | null,
  peerPublicJwk?: Partial<EcPublicJwk> | null,
): { safetyNumber: string; blocks: string[]; qrPayload: string } | null {
  if (
    !myUserId ||
    !peerUserId ||
    !myPublicJwk?.x ||
    !myPublicJwk?.y ||
    !peerPublicJwk?.x ||
    !peerPublicJwk?.y
  ) {
    return null;
  }

  try {
    const keys = [jwkToPublicPointBytes(myPublicJwk as EcPublicJwk), jwkToPublicPointBytes(peerPublicJwk as EcPublicJwk)]
      .sort(compareBytes);
    const prefix = utf8ToBytes("chatty-safety-v3\0");
    const raw = new Uint8Array(prefix.length + 8 + keys[0].length + keys[1].length);
    raw.set(prefix, 0);
    const view = new DataView(raw.buffer);
    let offset = prefix.length;
    view.setUint32(offset, keys[0].length, false);
    offset += 4;
    raw.set(keys[0], offset);
    offset += keys[0].length;
    view.setUint32(offset, keys[1].length, false);
    offset += 4;
    raw.set(keys[1], offset);
    const digest = sha256(raw);
    const expand = (counter: number) => {
      const input = new Uint8Array(digest.length + 1);
      input.set(digest);
      input[input.length - 1] = counter;
      return sha256(input);
    };
    const buf = new Uint8Array(64);
    buf.set(expand(0), 0);
    buf.set(expand(1), 32);

  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const blocks: string[] = [];
  for (let i = 0; i < 12; i++) {
    const n = dv.getUint32(i * 4, false) % 100000;
    blocks.push(String(n).padStart(5, "0"));
  }
  return {
    safetyNumber: blocks.join(" "),
    blocks,
    qrPayload: `chatty-safety-v3:${bytesToHex(keys[0])}:${bytesToHex(keys[1])}`,
  };
  } catch { return null; }
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}
function bytesToHex(bytes: Uint8Array): string { return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""); }

function parseEnvelopeObject(envelopeInput: string | Record<string, unknown>): Record<string, unknown> {
  let env = envelopeInput;
  if (typeof envelopeInput === "string") {
    try {
      env = JSON.parse(envelopeInput) as Record<string, unknown>;
    } catch {
      throw new Error("Corrupted E2EE backup envelope.");
    }
  }
  if (!env || typeof env !== "object") {
    throw new Error("Corrupted E2EE backup envelope.");
  }
  return env;
}

function parseBackupEnvelope(envelopeInput: string | Record<string, unknown>): {
  iterations: number;
  salt: Uint8Array;
  iv: Uint8Array;
  ciphertext: Uint8Array;
  recoveryEnvelope?: Record<string, unknown> | null;
} {
  const env = parseEnvelopeObject(envelopeInput);
  if (!env.salt || !env.iv || !env.ciphertext) {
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
  const recoveryEnvelope =
    env.recoveryEnvelope && typeof env.recoveryEnvelope === "object"
      ? (env.recoveryEnvelope as Record<string, unknown>)
      : null;
  return {
    iterations,
    salt: b64ToBytes(String(env.salt)),
    iv: b64ToBytes(String(env.iv)),
    ciphertext: b64ToBytes(String(env.ciphertext)),
    recoveryEnvelope,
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
  options?: { recoveryKey?: string },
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
  key.fill(0);

  const envelope: Record<string, unknown> = {
    version: 1,
    algorithm: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_DEFAULT_ITERATIONS,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ciphertext: bytesToB64(ciphertext),
  };

  const recoverySecret = options?.recoveryKey?.trim();
  if (recoverySecret && recoverySecret !== passphrase) {
    const recSalt = randomBytes(PBKDF2_SALT_BYTES);
    const recIv = randomIv();
    const recKey = pbkdf2(sha256, utf8ToBytes(recoverySecret), recSalt, {
      c: PBKDF2_DEFAULT_ITERATIONS,
      dkLen: 32,
    });
    const recCiphertext = aesGcmEncrypt(recKey, recIv, utf8ToBytes(JSON.stringify(privateJwk)));
    recKey.fill(0);
    envelope.recoveryEnvelope = {
      version: 1,
      algorithm: "AES-256-GCM",
      kdf: "PBKDF2-SHA256",
      iterations: PBKDF2_DEFAULT_ITERATIONS,
      salt: bytesToB64(recSalt),
      iv: bytesToB64(recIv),
      ciphertext: bytesToB64(recCiphertext),
    };
  }

  return { serialized: JSON.stringify(envelope), envelope };
}

export async function encryptPrivateKeyBackupAsync(
  privateJwk: EcPrivateJwk,
  passphrase: string,
  options?: { recoveryKey?: string },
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
  key.fill(0);

  const envelope: Record<string, unknown> = {
    version: 1,
    algorithm: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_DEFAULT_ITERATIONS,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ciphertext: bytesToB64(ciphertext),
  };

  const recoverySecret = options?.recoveryKey?.trim();
  if (recoverySecret && recoverySecret !== passphrase) {
    const recSalt = randomBytes(PBKDF2_SALT_BYTES);
    const recIv = randomIv();
    const recKey = await pbkdf2Async(sha256, utf8ToBytes(recoverySecret), recSalt, {
      c: PBKDF2_DEFAULT_ITERATIONS,
      dkLen: 32,
      asyncTick: 15,
    });
    const recCiphertext = aesGcmEncrypt(recKey, recIv, utf8ToBytes(JSON.stringify(privateJwk)));
    recKey.fill(0);
    envelope.recoveryEnvelope = {
      version: 1,
      algorithm: "AES-256-GCM",
      kdf: "PBKDF2-SHA256",
      iterations: PBKDF2_DEFAULT_ITERATIONS,
      salt: bytesToB64(recSalt),
      iv: bytesToB64(recIv),
      ciphertext: bytesToB64(recCiphertext),
    };
  }

  return { serialized: JSON.stringify(envelope), envelope };
}

export function decryptPrivateKeyBackup(
  envelopeInput: string | Record<string, unknown>,
  passphrase: string,
): EcPrivateJwk {
  const { iterations, salt, iv, ciphertext, recoveryEnvelope } =
    parseBackupEnvelope(envelopeInput);

  const key = pbkdf2(sha256, utf8ToBytes(passphrase), salt, {
    c: iterations,
    dkLen: 32,
  });
  try {
    const plainBytes = aesGcmDecrypt(key, iv, ciphertext);
    return validateDecryptedBackupJwk(plainBytes);
  } catch (err) {
    if (recoveryEnvelope) {
      try {
        return decryptPrivateKeyBackup(recoveryEnvelope, passphrase);
      } catch {
        // fall through to consistent error below
      }
    }
    if (err instanceof Error && err.message.includes("valid EC P-256 JWK")) {
      throw err;
    }
    throw new Error("Invalid recovery key or passphrase.");
  } finally {
    key.fill(0);
  }
}

export async function decryptPrivateKeyBackupAsync(
  envelopeInput: string | Record<string, unknown>,
  passphrase: string,
): Promise<EcPrivateJwk> {
  const { iterations, salt, iv, ciphertext, recoveryEnvelope } =
    parseBackupEnvelope(envelopeInput);

  const key = await pbkdf2Async(sha256, utf8ToBytes(passphrase), salt, {
    c: iterations,
    dkLen: 32,
    asyncTick: 15,
  });
  try {
    const plainBytes = aesGcmDecrypt(key, iv, ciphertext);
    return validateDecryptedBackupJwk(plainBytes);
  } catch (err) {
    if (recoveryEnvelope) {
      try {
        return await decryptPrivateKeyBackupAsync(recoveryEnvelope, passphrase);
      } catch {
        // fall through to consistent error below
      }
    }
    if (err instanceof Error && err.message.includes("valid EC P-256 JWK")) {
      throw err;
    }
    throw new Error("Invalid recovery key or passphrase.");
  } finally {
    key.fill(0);
  }
}

export function computeKeyFingerprint(publicJwk?: Partial<EcPublicJwk> | null): string {
  if (!publicJwk?.x || !publicJwk?.y) return "";
  let digest: Uint8Array;
  try { digest = sha256(jwkToPublicPointBytes(publicJwk as EcPublicJwk)); } catch { return ""; }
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
  const diag = getCryptoDiagnostics();
  if (isDev && !selfTestBootLogged && process.env.NODE_ENV !== "test") {
    selfTestBootLogged = true;
    console.info("[Crypto SelfTest Pre-Check]", {
      typeofCrypto: typeof globalThis.crypto,
      typeofGetRandomValues: typeof globalThis.crypto?.getRandomValues,
      typeofRandomUUID: typeof globalThis.crypto?.randomUUID,
      csprngSource: diag.csprngSource,
      nativeModuleMissing: diag.nativeModuleMissing,
      failureCode: diag.failureCode,
    });
  }

  try {
    if (typeof globalThis.crypto?.getRandomValues !== "function") {
      const reason = diag.failureReason || "crypto.getRandomValues must be defined.";
      throw new CryptoRuntimeError(
        `${CRYPTO_RUNTIME_UNAVAILABLE_CODE}: ${reason}`,
        {
          nativeModuleMissing: diag.nativeModuleMissing,
          diagnosticReason: reason,
        },
      );
    }
    const probe = new Uint8Array(32);
    globalThis.crypto.getRandomValues(probe);
    if (probe.length !== 32 || probe.every((b) => b === 0)) {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: crypto.getRandomValues produced invalid output.",
        {
          nativeModuleMissing: diag.nativeModuleMissing,
          diagnosticReason: "CSPRNG returned all-zero buffer",
        },
      );
    }
    if (isInsecureDevFallbackActive()) {
      const postDiag = getCryptoDiagnostics();
      const detail = postDiag.failureReason ? ` (${postDiag.failureReason})` : "";
      throw new CryptoRuntimeError(
        postDiag.nativeModuleMissing
          ? `${MISSING_SECURE_CRYPTO_MSG}${detail}`
          : `${CRYPTO_RUNTIME_UNAVAILABLE_CODE}: ${postDiag.failureReason || MISSING_SECURE_CRYPTO_MSG}`,
        {
          nativeModuleMissing: postDiag.nativeModuleMissing,
          diagnosticReason: postDiag.failureReason,
        },
      );
    }

    const msg = "chatty-e2ee-selftest";
    const key = randomBytes(32);
    const iv = randomIv();
    const aad = buildDmMessageAad("self", "peer", "probe-dev", 1);
    const ct = aesGcmEncrypt(key, iv, utf8ToBytes(msg), aad);
    const pt = bytesToUtf8(aesGcmDecrypt(key, iv, ct, aad));
    if (pt !== msg) {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: AES-256-GCM self-test roundtrip mismatch.",
        { diagnosticReason: "AES-256-GCM roundtrip mismatch" },
      );
    }
    let aadMismatchRejected = false;
    try {
      aesGcmDecrypt(key, iv, ct, buildDmMessageAad("self", "peer", "wrong-dev", 1));
    } catch {
      aadMismatchRejected = true;
    }
    if (!aadMismatchRejected) {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: AES-256-GCM AAD verification failed.",
        { diagnosticReason: "AES-256-GCM AAD mismatch accepted" },
      );
    }
    const tampered = new Uint8Array(ct);
    tampered[0] ^= 0xff;
    let tamperRejected = false;
    try {
      aesGcmDecrypt(key, iv, tampered, aad);
    } catch {
      tamperRejected = true;
    }
    if (!tamperRejected) {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: AES-256-GCM tag verification failed.",
        { diagnosticReason: "AES-256-GCM tampered tag accepted" },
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
        { diagnosticReason: "ECDH/HKDF shared key mismatch" },
      );
    }

    // Fast PBKDF2-SHA256 + SHA-256 smoke check (full backups use 600,000 iterations)
    const pbkdfProbe = pbkdf2(sha256, utf8ToBytes("selftest"), iv, { c: 1, dkLen: 32 });
    if (pbkdfProbe.length !== 32) {
      throw new CryptoRuntimeError(
        "CRYPTO_RUNTIME_UNAVAILABLE: PBKDF2-SHA256 self-test failed.",
        { diagnosticReason: "PBKDF2-SHA256 produced invalid key length" },
      );
    }
  } catch (err: unknown) {
    if (err instanceof CryptoRuntimeError) throw err;
    const msg = err instanceof Error ? err.message : String(err || "unknown error");
    const postDiag = getCryptoDiagnostics();
    throw new CryptoRuntimeError(`${CRYPTO_RUNTIME_UNAVAILABLE_CODE}: ${msg}`, {
      nativeModuleMissing: postDiag.nativeModuleMissing,
      diagnosticReason: msg,
    });
  }
}

function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  const k = key.length > blockSize ? sha256(key) : key;
  const padded = new Uint8Array(blockSize);
  padded.set(k);
  const innerBuf = new Uint8Array(blockSize + message.length);
  const outerBuf = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i++) {
    innerBuf[i] = padded[i] ^ 0x36;
    outerBuf[i] = padded[i] ^ 0x5c;
  }
  innerBuf.set(message, blockSize);
  outerBuf.set(sha256(innerBuf), blockSize);
  return sha256(outerBuf);
}

export function computeDevicePopProofMacNoble(params: {
  privateJwk: EcPrivateJwk;
  serverEphemeralPublicKey: EcPublicJwk;
  nonce: string;
  userId: string;
  deviceId: string;
  sessionId?: string;
  challengeId: string;
  purpose?: string;
  requestId?: string;
}): string {
  const privBytes = pad32(b64ToBytes(params.privateJwk.d));
  const peerX = pad32(b64ToBytes(params.serverEphemeralPublicKey.x));
  const peerY = pad32(b64ToBytes(params.serverEphemeralPublicKey.y));
  const peerPoint = new Uint8Array(65);
  peerPoint[0] = 0x04;
  peerPoint.set(peerX, 1);
  peerPoint.set(peerY, 33);

  const sharedPoint = p256.getSharedSecret(privBytes, peerPoint, true);
  const sharedX = sharedPoint.slice(1, 33);

  const hkdfKey = hkdf(
    sha256,
    sharedX,
    b64ToBytes(params.nonce),
    utf8ToBytes("chatty-device-pop-v1"),
    32,
  );
  const purpose = params.purpose || "device_verify";
  const canonical = `chatty:device-pop:v1|${purpose}|${String(params.userId)}|${String(params.deviceId)}|${String(params.challengeId)}|${String(params.requestId || "")}`;
  const macBytes = hmacSha256(hkdfKey, utf8ToBytes(canonical));
  return bytesToB64Url(macBytes);
}

let testSelfTestRunCounterForUnitTests: number | null = null;
export function _getSelfTestBootLogged(): boolean {
  return selfTestBootLogged;
}
void testSelfTestRunCounterForUnitTests;
