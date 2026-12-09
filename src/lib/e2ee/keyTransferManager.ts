import {
  AES_GCM_IV_BYTES,
  aesGcmDecrypt,
  aesGcmEncrypt,
  assertCryptoReady,
  b64ToBytes,
  buildLinkAad,
  bytesToB64,
  bytesToUtf8,
  deriveLinkAesKeyV2,
  generateP256KeyPair,
  jwkToPrivateBytes,
  jwkToPublicPointBytes,
  randomIv,
  utf8ToBytes,
  validatePrivateKeyMatchesPublic,
  type EcPrivateJwk,
  type EcPublicJwk,
} from "./e2eeCrypto";
import type { DeviceLinkV2EncryptedPayload } from "./e2ee.api";
import type { MobileE2EEKeyVersionEntry } from "./e2eeKeyStore";

export interface TransferredAccountKeyMaterial {
  privateJwk: EcPrivateJwk;
  recoveryKey?: string | null;
  keyVersion?: number;
  history?: MobileE2EEKeyVersionEntry[];
}

export function validatePublicJwkV2(jwk: unknown): EcPublicJwk {
  if (!jwk || typeof jwk !== "object") {
    throw new Error("Invalid device public key.");
  }
  const candidate = jwk as Record<string, unknown>;
  if (
    "d" in candidate ||
    candidate.kty !== "EC" ||
    candidate.crv !== "P-256" ||
    typeof candidate.x !== "string" ||
    !candidate.x.trim() ||
    typeof candidate.y !== "string" ||
    !candidate.y.trim()
  ) {
    throw new Error("Invalid ECDH P-256 public key.");
  }
  const normalized: EcPublicJwk = {
    kty: "EC",
    crv: "P-256",
    x: candidate.x.trim(),
    y: candidate.y.trim(),
  };
  // Throws cleanly if coordinates do not encode a valid curve point
  jwkToPublicPointBytes(normalized);
  return normalized;
}

export function isValidPublicJwkV2(jwk: unknown): boolean {
  try {
    validatePublicJwkV2(jwk);
    return true;
  } catch {
    return false;
  }
}

export function generatePendingDeviceKeyPair(): {
  privateJwk: EcPrivateJwk;
  publicJwk: EcPublicJwk;
} {
  assertCryptoReady();
  const pair = generateP256KeyPair();
  pair.privateKeyBytes.fill(0);
  return {
    privateJwk: pair.privateJwk,
    publicJwk: pair.publicJwk,
  };
}

export function encryptDeviceLinkPayloadV2(params: {
  keyMaterial: TransferredAccountKeyMaterial;
  recipientPublicJwk: EcPublicJwk;
  userId: string;
}): DeviceLinkV2EncryptedPayload {
  assertCryptoReady();
  if (!params.userId) {
    throw new Error("User ID is required for key transfer.");
  }
  const priv = params.keyMaterial?.privateJwk;
  if (!priv?.d || !priv?.x || !priv?.y) {
    throw new Error("Account key material is unavailable on this device.");
  }
  const recipientPub = validatePublicJwkV2(params.recipientPublicJwk);
  const recipientPoint = jwkToPublicPointBytes(recipientPub);

  const ephemeral = generateP256KeyPair();
  const sharedAesKey = deriveLinkAesKeyV2(
    ephemeral.privateKeyBytes,
    recipientPoint,
  );
  const iv = randomIv();
  const aad = buildLinkAad(params.userId);
  const serialized = utf8ToBytes(
    JSON.stringify({
      privateJwk: {
        kty: "EC",
        crv: "P-256",
        d: priv.d,
        x: priv.x,
        y: priv.y,
      },
      recoveryKey: params.keyMaterial.recoveryKey ?? null,
      keyVersion:
        Number.isInteger(params.keyMaterial.keyVersion) &&
        (params.keyMaterial.keyVersion as number) >= 1
          ? params.keyMaterial.keyVersion
          : 1,
      history: Array.isArray(params.keyMaterial.history)
        ? params.keyMaterial.history
        : [],
    }),
  );

  try {
    const cipherBytes = aesGcmEncrypt(sharedAesKey, iv, serialized, aad);
    return {
      linkVersion: 2,
      ephemeralPublicKey: ephemeral.publicJwk,
      iv: bytesToB64(iv),
      ciphertext: bytesToB64(cipherBytes),
    };
  } finally {
    ephemeral.privateKeyBytes.fill(0);
    sharedAesKey.fill(0);
    serialized.fill(0);
  }
}

export function decryptDeviceLinkPayloadV2(params: {
  encryptedPayload: DeviceLinkV2EncryptedPayload;
  recipientPrivateJwk: EcPrivateJwk;
  userId: string;
}): {
  privateJwk: EcPrivateJwk;
  publicJwk: EcPublicJwk;
  recoveryKey: string | null;
  keyVersion: number;
  history: MobileE2EEKeyVersionEntry[];
} {
  assertCryptoReady();
  if (!params.userId) {
    throw new Error("User ID is required to verify transfer.");
  }
  const payload = params.encryptedPayload;
  if (
    !payload ||
    typeof payload !== "object" ||
    Number(payload.linkVersion) !== 2 ||
    !payload.ephemeralPublicKey ||
    !payload.iv ||
    !payload.ciphertext
  ) {
    throw new Error("Received an incomplete or unsupported approval payload.");
  }

  const peerPub = validatePublicJwkV2(payload.ephemeralPublicKey);
  const peerPoint = jwkToPublicPointBytes(peerPub);
  const recipientPrivBytes = jwkToPrivateBytes(params.recipientPrivateJwk);
  const sharedAesKey = deriveLinkAesKeyV2(recipientPrivBytes, peerPoint);

  let plainBytes: Uint8Array;
  try {
    const iv = b64ToBytes(payload.iv);
    if (iv.length !== AES_GCM_IV_BYTES) {
      throw new Error("Invalid device transfer IV length.");
    }
    const ciphertext = b64ToBytes(payload.ciphertext);
    if (ciphertext.length < 16) {
      throw new Error("Invalid device transfer ciphertext length.");
    }
    const aad = buildLinkAad(params.userId);
    plainBytes = aesGcmDecrypt(sharedAesKey, iv, ciphertext, aad);
  } catch {
    throw new Error("Could not verify encrypted approval payload.");
  } finally {
    recipientPrivBytes.fill(0);
    sharedAesKey.fill(0);
  }

  let parsed: {
    privateJwk?: EcPrivateJwk;
    recoveryKey?: string | null;
    keyVersion?: number;
    history?: MobileE2EEKeyVersionEntry[];
  };
  try {
    parsed = JSON.parse(bytesToUtf8(plainBytes));
  } catch {
    throw new Error("Received malformed approval data.");
  } finally {
    plainBytes.fill(0);
  }

  const p = parsed?.privateJwk;
  if (!p || p.kty !== "EC" || p.crv !== "P-256" || !p.d || !p.x || !p.y) {
    throw new Error("Transferred account credentials are invalid.");
  }
  const privateJwk: EcPrivateJwk = {
    kty: "EC",
    crv: "P-256",
    d: p.d,
    x: p.x,
    y: p.y,
  };
  const publicJwk: EcPublicJwk = {
    kty: "EC",
    crv: "P-256",
    x: p.x,
    y: p.y,
  };
  if (!validatePrivateKeyMatchesPublic(privateJwk, publicJwk)) {
    throw new Error("Transferred keypair failed cryptographic verification.");
  }

  return {
    privateJwk,
    publicJwk,
    recoveryKey: typeof parsed.recoveryKey === "string" ? parsed.recoveryKey : null,
    keyVersion:
      Number.isInteger(parsed.keyVersion) && (parsed.keyVersion as number) >= 1
        ? (parsed.keyVersion as number)
        : 1,
    history: Array.isArray(parsed.history) ? parsed.history : [],
  };
}
