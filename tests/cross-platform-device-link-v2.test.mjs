import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

import {
  buildDeviceLinkAad as webBuildLinkAad,
  decryptKeyMaterial as webDecryptKeyMaterial,
  encryptKeyMaterial as webEncryptKeyMaterial,
  generateDeviceKeyPair as webGenerateDeviceKeyPair,
} from "../../client/src/lib/e2ee/deviceLinkCrypto.js";
import { importNonExtractablePrivateKey as webImportNonExtractable } from "../../client/src/lib/e2ee/e2eeBackup.crypto.js";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-xplat-v2-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = reqFromApp("axios");

const preloadedModules = {
  axios: axiosMod,
  "@noble/curves/nist.js": reqFromApp("@noble/curves/nist.js"),
  "@noble/ciphers/aes.js": reqFromApp("@noble/ciphers/aes.js"),
  "@noble/hashes/hkdf.js": reqFromApp("@noble/hashes/hkdf.js"),
  "@noble/hashes/pbkdf2.js": reqFromApp("@noble/hashes/pbkdf2.js"),
  "@noble/hashes/sha2.js": reqFromApp("@noble/hashes/sha2.js"),
};

const subtle = nodeCrypto.webcrypto.subtle;

describe("PHASE 4 Cross-Platform E2EE Device-Link Compatibility & Security Audit (WebCrypto <-> @noble)", () => {
  let originalLoad;
  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  let secureStoreAvailable = true;

  let e2eeCryptoMod;
  let e2eeKeyStoreMod;
  let keyTransferMod;
  let e2eeManagerMod;
  let apiClientMod;
  let tokenStorageMod;

  const makeJwt = (payload) => {
    const b64 = (obj) =>
      globalThis.Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
    return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
  };

  before(() => {
    if (!globalThis.crypto?.subtle) {
      globalThis.crypto = nodeCrypto.webcrypto;
    }

    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    execFileSync(
      path.join(APP_DIR, "node_modules/.bin/tsc"),
      [
        "--ignoreConfig",
        "--outDir",
        OUT_DIR,
        "--rootDir",
        path.join(APP_DIR, "src"),
        "--module",
        "commonjs",
        "--target",
        "es2022",
        "--moduleResolution",
        "node",
        "--ignoreDeprecations",
        "6.0",
        "--esModuleInterop",
        "--noCheck",
        "--skipLibCheck",
        path.join(APP_DIR, "src/lib/polyfills/crypto.ts"),
        path.join(APP_DIR, "src/lib/storage/authState.ts"),
        path.join(APP_DIR, "src/lib/storage/tokenStorage.ts"),
        path.join(APP_DIR, "src/lib/storage/appLockStorage.ts"),
        path.join(APP_DIR, "src/lib/sessions/deviceInfo.ts"),
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeCrypto.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2ee.api.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeKeyStore.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeDevice.ts"),
        path.join(APP_DIR, "src/lib/e2ee/deviceIdentity.ts"),
        path.join(APP_DIR, "src/lib/e2ee/keyTransferManager.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeMedia.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeManager.ts"),
      ],
      { cwd: APP_DIR },
    );

    originalLoad = Module._load;
    Module._load = function patchedLoad(request, parent, isMain) {
      if (preloadedModules[request]) return preloadedModules[request];
      if (request === "react-native") {
        return { Platform: { OS: "android", Version: 34 } };
      }
      if (request === "expo-constants") {
        return { default: { expoConfig: { version: "1.0.0" } } };
      }
      if (request === "expo-device") {
        return {
          isDevice: true,
          manufacturer: "Samsung",
          modelName: "Galaxy S24",
          osName: "Android",
          osVersion: "14",
          deviceType: 1,
          DeviceType: { PHONE: 1, TABLET: 2, DESKTOP: 3, TV: 4 },
        };
      }
      if (request === "expo-crypto") {
        return {
          getRandomValues: (arr) => nodeCrypto.webcrypto.getRandomValues(arr),
          getRandomBytes: (len) => new Uint8Array(nodeCrypto.randomBytes(len)),
        };
      }
      if (request === "expo-secure-store") {
        return {
          WHEN_UNLOCKED: 1,
          isAvailableAsync: async () => secureStoreAvailable,
          getItemAsync: async (k) => {
            if (!secureStoreAvailable) throw new Error("SecureStore unavailable");
            return secureStoreMap.has(k) ? secureStoreMap.get(k) : null;
          },
          setItemAsync: async (k, v) => {
            if (!secureStoreAvailable) throw new Error("SecureStore unavailable");
            secureStoreMap.set(k, String(v));
          },
          deleteItemAsync: async (k) => {
            if (!secureStoreAvailable) throw new Error("SecureStore unavailable");
            secureStoreMap.delete(k);
          },
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        return {
          default: {
            getItem: async (k) => (asyncStoreMap.has(k) ? asyncStoreMap.get(k) : null),
            setItem: async (k, v) => {
              asyncStoreMap.set(k, String(v));
            },
            removeItem: async (k) => {
              asyncStoreMap.delete(k);
            },
          },
        };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    e2eeCryptoMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeCrypto.js"));
    e2eeKeyStoreMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeKeyStore.js"));
    keyTransferMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/keyTransferManager.js"));
    e2eeManagerMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeManager.js"));
    apiClientMod = reqFromApp(path.join(OUT_DIR, "lib/api/client.js"));
    tokenStorageMod = reqFromApp(path.join(OUT_DIR, "lib/storage/tokenStorage.js"));
  });

  after(() => {
    Module._load = originalLoad;
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    secureStoreAvailable = true;
    secureStoreMap.clear();
    asyncStoreMap.clear();
    e2eeManagerMod.mobileE2EEManager.clear();
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "xplat-user-1", sessionId: "sess-x" }),
      refreshToken: "ref-x",
    });
  });

  it("Primitive Byte-Parity: WebCrypto ECDH+HKDF-SHA256+AAD matches Mobile @noble byte-for-byte", async () => {
    const uid = "parity-user-42";

    // Fixed keypairs imported into BOTH WebCrypto and @noble
    const mobilePairA = e2eeCryptoMod.generateP256KeyPair();
    const mobilePairB = e2eeCryptoMod.generateP256KeyPair();

    const webPrivA = await subtle.importKey(
      "jwk",
      mobilePairA.privateJwk,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveBits"],
    );
    const webPubB = await subtle.importKey(
      "jwk",
      mobilePairB.publicJwk,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );

    const webSharedBits = new Uint8Array(
      await subtle.deriveBits({ name: "ECDH", public: webPubB }, webPrivA, 256),
    );
    const nobleSharedPoint = preloadedModules["@noble/curves/nist.js"].p256.getSharedSecret(
      mobilePairA.privateKeyBytes,
      mobilePairB.publicKeyRaw,
      false,
    );
    assert.deepEqual(webSharedBits, nobleSharedPoint.slice(1, 33));

    // Compare HKDF-SHA256 output bytes (32 zero salt, "chatty-device-link-v2")
    const webHkdfBase = await subtle.importKey("raw", webSharedBits, "HKDF", false, [
      "deriveBits",
    ]);
    const webDerived = new Uint8Array(
      await subtle.deriveBits(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: new Uint8Array(32),
          info: new TextEncoder().encode("chatty-device-link-v2"),
        },
        webHkdfBase,
        256,
      ),
    );
    const nobleDerived = e2eeCryptoMod.deriveLinkAesKeyV2(
      mobilePairA.privateKeyBytes,
      mobilePairB.publicKeyRaw,
    );
    assert.deepEqual(webDerived, nobleDerived);

    // Compare AAD bytes
    assert.deepEqual(webBuildLinkAad(uid), e2eeCryptoMod.buildLinkAad(uid));
  });

  it("Test A (WebCrypto -> @noble): REAL Web deviceLinkCrypto encrypts, REAL RN keyTransferManager decrypts", async () => {
    const userId = "user-web-to-rn-001";
    const acct = e2eeCryptoMod.generateP256KeyPair();
    const recoveryKey = e2eeKeyStoreMod.generateRecoveryKey();
    const historyEntry = {
      version: 1,
      privateJwk: acct.privateJwk,
      publicJwk: acct.publicJwk,
      createdAt: "2026-01-01T00:00:00.000Z",
    };

    // 1. Mobile (new phone) generates P-256 ephemeral/linking pair in @noble
    const mobilePending = keyTransferMod.generatePendingDeviceKeyPair();

    // 2. Web (trusted browser) encrypts account material using REAL WebCrypto helper
    const wirePayload = await webEncryptKeyMaterial(
      {
        privateJwk: acct.privateJwk,
        recoveryKey,
        keyVersion: 2,
        history: [historyEntry],
      },
      mobilePending.publicJwk,
      userId,
    );

    // Confirm JSON serialization over REST/Socket wire works cleanly
    const jsonRoundTrip = JSON.parse(JSON.stringify(wirePayload));
    assert.equal(jsonRoundTrip.linkVersion, 2);

    // 3. Mobile decrypts using REAL @noble keyTransferManager
    const decrypted = keyTransferMod.decryptDeviceLinkPayloadV2({
      encryptedPayload: jsonRoundTrip,
      recipientPrivateJwk: mobilePending.privateJwk,
      userId,
    });

    assert.deepEqual(decrypted.privateJwk, acct.privateJwk);
    assert.deepEqual(decrypted.publicJwk, acct.publicJwk);
    assert.equal(decrypted.recoveryKey, recoveryKey);
    assert.equal(decrypted.keyVersion, 2);
    assert.equal(decrypted.history.length, 1);
    assert.deepEqual(decrypted.history[0].privateJwk, historyEntry.privateJwk);
  });

  it("Test B (@noble -> WebCrypto): REAL RN keyTransferManager encrypts, REAL Web deviceLinkCrypto decrypts with non-extractable key", async () => {
    const userId = "user-rn-to-web-002";
    const acct = e2eeCryptoMod.generateP256KeyPair();
    const recoveryKey = e2eeKeyStoreMod.generateRecoveryKey();

    // 1. Web (new browser) generates REAL non-extractable ECDH CryptoKey
    const webPending = await webGenerateDeviceKeyPair();
    assert.equal(webPending.privateKey.extractable, false);

    // 2. Mobile (trusted phone) encrypts using REAL @noble keyTransferManager
    const wirePayload = keyTransferMod.encryptDeviceLinkPayloadV2({
      keyMaterial: {
        privateJwk: acct.privateJwk,
        recoveryKey,
        keyVersion: 3,
        history: [],
      },
      recipientPublicJwk: webPending.publicJwk,
      userId,
    });

    const jsonRoundTrip = JSON.parse(JSON.stringify(wirePayload));

    // 3. Web decrypts using REAL WebCrypto decryptKeyMaterial
    const decrypted = await webDecryptKeyMaterial(
      jsonRoundTrip,
      webPending.privateKey,
      userId,
    );

    assert.equal(decrypted.privateJwk.kty, "EC");
    assert.equal(decrypted.privateJwk.crv, "P-256");
    assert.equal(decrypted.privateJwk.d, acct.privateJwk.d);
    assert.equal(decrypted.privateJwk.x, acct.privateJwk.x);
    assert.equal(decrypted.privateJwk.y, acct.privateJwk.y);
    assert.equal(decrypted.recoveryKey, recoveryKey);
    assert.equal(decrypted.keyVersion, 3);

    // 4. Web imports received JWK as non-extractable identity CryptoKey
    const importedNonExt = await webImportNonExtractable(decrypted.privateJwk);
    assert.equal(importedNonExt.extractable, false);
  });

  it("Security Negative Tests: rejects ciphertext/tag/IV/AAD/HKDF tampering, invalid keys, truncated/bad base64", async () => {
    const userId = "user-sec-neg-003";
    const acct = e2eeCryptoMod.generateP256KeyPair();
    const rnRecv = keyTransferMod.generatePendingDeviceKeyPair();
    const webRecv = await webGenerateDeviceKeyPair();

    const rnPayload = keyTransferMod.encryptDeviceLinkPayloadV2({
      keyMaterial: { privateJwk: acct.privateJwk, recoveryKey: "RKEY-1", keyVersion: 1 },
      recipientPublicJwk: webRecv.publicJwk,
      userId,
    });
    const webPayload = await webEncryptKeyMaterial(
      { privateJwk: acct.privateJwk, recoveryKey: "RKEY-1", keyVersion: 1 },
      rnRecv.publicJwk,
      userId,
    );

    const flipByte = (b64, fromStart = false) => {
      const buf = globalThis.Buffer.from(b64, "base64");
      const idx = fromStart ? 0 : buf.length - 1;
      buf[idx] ^= 0xff;
      return buf.toString("base64");
    };

    // 1. Modified ciphertext body
    await assert.rejects(() =>
      webDecryptKeyMaterial(
        { ...rnPayload, ciphertext: flipByte(rnPayload.ciphertext, true) },
        webRecv.privateKey,
        userId,
      ),
    );
    assert.throws(() =>
      keyTransferMod.decryptDeviceLinkPayloadV2({
        encryptedPayload: { ...webPayload, ciphertext: flipByte(webPayload.ciphertext, true) },
        recipientPrivateJwk: rnRecv.privateJwk,
        userId,
      }),
    );

    // 2. Modified GCM authentication tag (trailing 16 bytes)
    await assert.rejects(() =>
      webDecryptKeyMaterial(
        { ...rnPayload, ciphertext: flipByte(rnPayload.ciphertext, false) },
        webRecv.privateKey,
        userId,
      ),
    );
    assert.throws(() =>
      keyTransferMod.decryptDeviceLinkPayloadV2({
        encryptedPayload: { ...webPayload, ciphertext: flipByte(webPayload.ciphertext, false) },
        recipientPrivateJwk: rnRecv.privateJwk,
        userId,
      }),
    );

    // 3. Wrong user ID / AAD mismatch
    await assert.rejects(() =>
      webDecryptKeyMaterial(rnPayload, webRecv.privateKey, "other-user"),
    );
    assert.throws(() =>
      keyTransferMod.decryptDeviceLinkPayloadV2({
        encryptedPayload: webPayload,
        recipientPrivateJwk: rnRecv.privateJwk,
        userId: "other-user",
      }),
    );

    // 4. Modified IV & wrong IV length (!= 12 bytes)
    assert.throws(() =>
      keyTransferMod.decryptDeviceLinkPayloadV2({
        encryptedPayload: { ...webPayload, iv: flipByte(webPayload.iv, true) },
        recipientPrivateJwk: rnRecv.privateJwk,
        userId,
      }),
    );
    assert.throws(() =>
      keyTransferMod.decryptDeviceLinkPayloadV2({
        encryptedPayload: {
          ...webPayload,
          iv: globalThis.Buffer.alloc(16, 1).toString("base64"),
        },
        recipientPrivateJwk: rnRecv.privateJwk,
        userId,
      }),
    );

    // 5. Wrong recipient key
    const wrongRn = keyTransferMod.generatePendingDeviceKeyPair();
    assert.throws(() =>
      keyTransferMod.decryptDeviceLinkPayloadV2({
        encryptedPayload: webPayload,
        recipientPrivateJwk: wrongRn.privateJwk,
        userId,
      }),
    );

    // 6. Wrong HKDF info or non-zero salt produces incompatible AES key
    const p256 = preloadedModules["@noble/curves/nist.js"].p256;
    const { hkdf } = preloadedModules["@noble/hashes/hkdf.js"];
    const { sha256 } = preloadedModules["@noble/hashes/sha2.js"];
    const sharedX = p256
      .getSharedSecret(
        e2eeCryptoMod.jwkToPrivateBytes(rnRecv.privateJwk),
        e2eeCryptoMod.jwkToPublicPointBytes(webPayload.ephemeralPublicKey),
        false,
      )
      .slice(1, 33);
    const wrongInfoKey = hkdf(
      sha256,
      sharedX,
      new Uint8Array(32),
      new TextEncoder().encode("chatty-wrong-info"),
      32,
    );
    const nonZeroSaltKey = hkdf(
      sha256,
      sharedX,
      new Uint8Array(32).fill(7),
      new TextEncoder().encode("chatty-device-link-v2"),
      32,
    );
    assert.throws(() =>
      e2eeCryptoMod.aesGcmDecrypt(
        wrongInfoKey,
        e2eeCryptoMod.b64ToBytes(webPayload.iv),
        e2eeCryptoMod.b64ToBytes(webPayload.ciphertext),
        e2eeCryptoMod.buildLinkAad(userId),
      ),
    );
    assert.throws(() =>
      e2eeCryptoMod.aesGcmDecrypt(
        nonZeroSaltKey,
        e2eeCryptoMod.b64ToBytes(webPayload.iv),
        e2eeCryptoMod.b64ToBytes(webPayload.ciphertext),
        e2eeCryptoMod.buildLinkAad(userId),
      ),
    );

    // 7. Invalid public keys (private field exposed, wrong curve, off-curve point)
    assert.equal(keyTransferMod.isValidPublicJwkV2({ ...acct.privateJwk }), false);
    assert.equal(keyTransferMod.isValidPublicJwkV2({ kty: "RSA", crv: "P-256", x: "a", y: "b" }), false);
    assert.equal(
      keyTransferMod.isValidPublicJwkV2({
        kty: "EC",
        crv: "P-256",
        x: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        y: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      }),
      false,
    );

    // 8. Truncated ciphertext & invalid Base64 & wrong linkVersion
    assert.throws(() =>
      keyTransferMod.decryptDeviceLinkPayloadV2({
        encryptedPayload: {
          ...webPayload,
          ciphertext: globalThis.Buffer.from([1, 2, 3]).toString("base64"),
        },
        recipientPrivateJwk: rnRecv.privateJwk,
        userId,
      }),
    );
    assert.throws(() =>
      keyTransferMod.decryptDeviceLinkPayloadV2({
        encryptedPayload: { ...webPayload, ciphertext: "!!!not-base64!!!" },
        recipientPrivateJwk: rnRecv.privateJwk,
        userId,
      }),
    );
    assert.throws(() =>
      keyTransferMod.decryptDeviceLinkPayloadV2({
        encryptedPayload: { ...webPayload, linkVersion: 1 },
        recipientPrivateJwk: rnRecv.privateJwk,
        userId,
      }),
    );

    // 9. Corrupt inner privateJwk coordinates (d does not match x/y) fail verification
    const otherAcct = e2eeCryptoMod.generateP256KeyPair();
    const badInnerPayload = await webEncryptKeyMaterial(
      {
        privateJwk: { ...acct.privateJwk, x: otherAcct.publicJwk.x },
        recoveryKey: "RKEY-BAD",
        keyVersion: 1,
      },
      rnRecv.publicJwk,
      userId,
    );
    assert.throws(
      () =>
        keyTransferMod.decryptDeviceLinkPayloadV2({
          encryptedPayload: badInnerPayload,
          recipientPrivateJwk: rnRecv.privateJwk,
          userId,
        }),
      /verification/i,
    );
  });

  it("Lifecycle Replay, Expiry, Wrong Device, Server Identity Mismatch & Cross-Account Isolation", async () => {
    const uid = "xplat-user-1";
    const acct = e2eeCryptoMod.generateP256KeyPair();
    const rogueAcct = e2eeCryptoMod.generateP256KeyPair();
    const recKey = e2eeKeyStoreMod.generateRecoveryKey();
    const prevAdapter = apiClientMod.api.defaults.adapter;

    let serveMismatchKey = false;
    apiClientMod.api.defaults.adapter = async (config) => {
      const url = String(config.url || "");
      const method = String(config.method || "get").toUpperCase();
      const body =
        typeof config.data === "string"
          ? JSON.parse(config.data)
          : config.data || {};
      const ok = (data, status = 200) => ({
        data: { success: true, data },
        status,
        statusText: "OK",
        headers: {},
        config,
      });

      if (method === "GET" && url === "/e2ee/status") {
        return ok({ hasPublicKey: true, hasKey: true, hasBackup: true, backupVersion: 1 });
      }
      if (method === "GET" && url.startsWith("/messages/e2ee/public-key/")) {
        return ok({
          userId: uid,
          publicKey: serveMismatchKey ? rogueAcct.publicJwk : acct.publicJwk,
        });
      }
      if (method === "POST" && url === "/e2ee/devices") {
        return ok({ deviceId: body.deviceId, trusted: true }, 201);
      }
      if (method === "POST" && url === "/devices/link-request") {
        return ok(
          {
            id: "req-lc-1",
            requestId: "req-lc-1",
            deviceId: body.deviceId,
            newDevicePublicKey: body.newDevicePublicKey,
            status: "pending",
            expiresAt: new Date(Date.now() + 300000).toISOString(),
            hasTrustedDevices: true,
            trustedDeviceCount: 1,
          },
          201,
        );
      }
      if (method === "POST" && url === "/devices/challenge") {
        const eph = e2eeCryptoMod.generateP256KeyPair();
        return ok({
          challengeId: "ch-xplat-1",
          nonce: Buffer.from(nodeCrypto.randomBytes(32)).toString("base64url"),
          serverEphemeralPublicKey: eph.publicJwk,
          expiresAt: new Date(Date.now() + 120000).toISOString(),
        });
      }
      if (method === "POST" && url === "/devices/link-request/req-lc-1/complete") {
        assert.ok(body.challengeId);
        assert.ok(body.proofMac);
        return ok({
          verified: true,
          trustStatus: "verified",
          requestId: "req-lc-1",
          device: { deviceId: body.deviceId, trustStatus: "verified", trusted: true },
        });
      }
      throw new Error(`Unexpected HTTP call: ${method} ${url}`);
    };

    try {
      await e2eeManagerMod.mobileE2EEManager.init(uid);
      assert.equal(
        e2eeManagerMod.mobileE2EEManager.status,
        e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED,
      );

      const req = await e2eeManagerMod.mobileE2EEManager.initiateNewDeviceLinkRequest();
      assert.ok(req?.requestId);

      // Build legitimate payload encrypted by WebCrypto for phone's pending key
      const webEncrypted = await webEncryptKeyMaterial(
        { privateJwk: acct.privateJwk, recoveryKey: recKey, keyVersion: 1 },
        req.newDevicePublicKey,
        uid,
      );

      // 1. Server public key mismatch fails closed and leaves status RESTORE_REQUIRED (never READY)
      serveMismatchKey = true;
      await assert.rejects(
        () =>
          e2eeManagerMod.mobileE2EEManager.consumeNewDeviceApproval(
            req.requestId,
            webEncrypted,
          ),
        /did not match your account/i,
      );
      assert.notEqual(
        e2eeManagerMod.mobileE2EEManager.status,
        e2eeManagerMod.E2EE_STATUS.READY,
      );
      assert.equal(await e2eeKeyStoreMod.getKeyRecord(uid), null);
      serveMismatchKey = false;

      // 2. Wrong deviceId stored in SecureStore pending record fails closed
      const pending = await e2eeKeyStoreMod.getPendingLinkSessionRecord(uid);
      await e2eeKeyStoreMod.savePendingLinkSessionRecord(uid, {
        ...pending,
        deviceId: "different-device-id",
      });
      await assert.rejects(
        () =>
          e2eeManagerMod.mobileE2EEManager.consumeNewDeviceApproval(
            req.requestId,
            webEncrypted,
          ),
        /does not belong to this device/i,
      );

      // 3. Expired pending link session fails closed & clears SecureStore
      await e2eeKeyStoreMod.savePendingLinkSessionRecord(uid, {
        ...pending,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      });
      const expiredRes =
        await e2eeManagerMod.mobileE2EEManager.consumeNewDeviceApproval(
          req.requestId,
          webEncrypted,
        );
      assert.equal(expiredRes, null);
      assert.equal(e2eeManagerMod.mobileE2EEManager.newDeviceLinkState, "expired");
      assert.equal(await e2eeKeyStoreMod.getPendingLinkSessionRecord(uid), null);

      // 4. Re-restore valid pending record -> consume succeeds cleanly -> replay blocked!
      await e2eeKeyStoreMod.savePendingLinkSessionRecord(uid, pending);
      e2eeManagerMod.mobileE2EEManager.newDeviceLinkRequest = req;
      const loaded = await e2eeManagerMod.mobileE2EEManager.consumeNewDeviceApproval(
        req.requestId,
        webEncrypted,
      );
      assert.equal(loaded.privateJwk.d, acct.privateJwk.d);
      assert.equal(
        e2eeManagerMod.mobileE2EEManager.status,
        e2eeManagerMod.E2EE_STATUS.READY,
      );
      assert.equal(await e2eeKeyStoreMod.getPendingLinkSessionRecord(uid), null);

      // Simulate replay attempt after logout/re-init with same consumed requestId
      e2eeManagerMod.mobileE2EEManager.status =
        e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED;
      e2eeManagerMod.mobileE2EEManager.me = null;
      await e2eeKeyStoreMod.savePendingLinkSessionRecord(uid, pending);
      await assert.rejects(
        () =>
          e2eeManagerMod.mobileE2EEManager.consumeNewDeviceApproval(
            req.requestId,
            webEncrypted,
          ),
        /already been used/i,
      );

      // 5. Cross-account isolation: switching to User B cannot access User A's keys
      await tokenStorageMod.tokenStorage.setTokens({
        accessToken: makeJwt({ userId: "xplat-user-2", sessionId: "sess-b" }),
        refreshToken: "ref-b",
      });
      e2eeManagerMod.mobileE2EEManager.clear();
      assert.equal(await e2eeKeyStoreMod.getKeyRecord("xplat-user-2"), null);
    } finally {
      apiClientMod.api.defaults.adapter = prevAdapter;
    }
  });
});
