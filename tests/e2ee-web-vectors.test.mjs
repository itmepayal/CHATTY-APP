import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import nodeCrypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const { subtle } = nodeCrypto.webcrypto;
const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-e2ee-web-vectors-test-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const preloadedModules = {
  axios: reqFromApp("axios"),
  "@noble/curves/nist.js": reqFromApp("@noble/curves/nist.js"),
  "@noble/ciphers/aes.js": reqFromApp("@noble/ciphers/aes.js"),
  "@noble/hashes/hkdf.js": reqFromApp("@noble/hashes/hkdf.js"),
  "@noble/hashes/pbkdf2.js": reqFromApp("@noble/hashes/pbkdf2.js"),
  "@noble/hashes/sha2.js": reqFromApp("@noble/hashes/sha2.js"),
};

const makeJwt = (payload) => {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

// Fixed Web-generated test vector constants (source of truth: client/src/lib/e2ee/*)
const WEB_FIXED_RECOVERY_KEY =
  "A1B2C3D4-E5F60718-293A4B5C-6D7E8F90-11223344-55667788-99AABBCC-DDEEFF00";

async function webComputeFingerprint(publicJwk) {
  const decode = (value) => {
    const bytes = Buffer.from(value, "base64url");
    const point = new Uint8Array(32);
    point.set(bytes, 32 - bytes.length);
    return point;
  };
  const x = decode(publicJwk.x), y = decode(publicJwk.y);
  const point = new Uint8Array(65);
  point[0] = 4; point.set(x, 1); point.set(y, 33);
  await subtle.importKey("jwk", publicJwk, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const hashBuf = await subtle.digest("SHA-256", point);
  const hex = Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase().slice(0, 32);
  return hex.match(/.{1,4}/g)?.join(" ") || hex;
}

async function webEncryptBackup(privateJwk, passphrase) {
  const enc = new TextEncoder();
  const salt = Buffer.from("00112233445566778899aabbccddeeff", "hex");
  const iv = Buffer.from("0102030405060708090a0b0c", "hex");
  const baseKey = await subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, [
    "deriveKey",
  ]);
  const derivedKey = await subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600_000, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const cipherBuf = await subtle.encrypt(
    { name: "AES-GCM", iv },
    derivedKey,
    enc.encode(JSON.stringify(privateJwk)),
  );
  return JSON.stringify({
    version: 1,
    algorithm: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations: 600_000,
    salt: Buffer.from(salt).toString("base64"),
    iv: Buffer.from(iv).toString("base64"),
    ciphertext: Buffer.from(cipherBuf).toString("base64"),
  });
}

describe("Web Client Fixed-Vector Compatibility (Recovery, Backup, Fingerprint, Linking & Live Decrypt)", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const secureStoreMap = new Map();
  const asyncStoreMap = new Map();
  const serverUsers = new Map();
  const serverDevices = new Map();
  const linkSessions = new Map();

  let tokenStorageMod;
  let e2eeCryptoMod;
  let e2eeKeyStoreMod;
  let e2eeDeviceMod;
  let e2eeManagerMod;
  let e2eeMessagesMod;

  before(async () => {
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
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeCrypto.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2ee.api.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeKeyStore.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeDevice.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeManager.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeMessages.ts"),
      ],
      { cwd: APP_DIR },
    );

    const decodeSubFromReq = (req) => {
      const auth = String(req.headers.authorization || "");
      const tok = auth.replace(/^Bearer\s+/i, "");
      if (!tok || !tok.includes(".")) return "web-user-1";
      try {
        const p = JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString("utf8"));
        return String(p.userId || "web-user-1");
      } catch {
        return "web-user-1";
      }
    };

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawText = Buffer.concat(chunks).toString("utf8");
      const ct = String(req.headers["content-type"] || "");
      const body = rawText && ct.includes("application/json") ? JSON.parse(rawText) : {};
      const uid = decodeSubFromReq(req);

      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/status") {
        const u = serverUsers.get(uid) || {};
        return send(200, {
          success: true,
          data: {
            hasPublicKey: Boolean(u.publicKey),
            hasKey: Boolean(u.publicKey),
            hasBackup: Boolean(u.encryptedPrivateKey),
            backupVersion: u.backupVersion || null,
          },
        });
      }

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/backup") {
        const u = serverUsers.get(uid);
        if (!u?.encryptedPrivateKey) return send(404, { success: false, message: "No backup" });
        return send(200, {
          success: true,
          data: {
            encryptedPrivateKey: u.encryptedPrivateKey,
            backupVersion: u.backupVersion || 1,
          },
        });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/v1/messages/e2ee/public-key/")) {
        const target = decodeURIComponent(url.pathname.split("/").pop());
        const u = serverUsers.get(target);
        if (!u?.publicKey) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: { userId: target, publicKey: u.publicKey } });
      }

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/devices") {
        return send(200, { success: true, data: { devices: serverDevices.get(uid) || [] } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices") {
        const list = serverDevices.get(uid) || [];
        const existing = list.find((d) => d.deviceId === body.deviceId);
        const rec = {
          deviceId: body.deviceId,
          deviceName: body.deviceName || "Mobile",
          publicKey: body.publicKey,
          keyVersion: 1,
          isRevoked: false,
          lastActiveAt: new Date().toISOString(),
        };
        if (existing) Object.assign(existing, rec);
        else list.push(rec);
        serverDevices.set(uid, list);
        return send(201, { success: true, data: rec });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/request") {
        const sid = `link-${linkSessions.size + 1}`;
        const sess = {
          userId: uid,
          linkSessionId: sid,
          linkingPin: "654321",
          ephemeralPublicKey: body.ephemeralPublicKey,
          status: "pending",
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        };
        linkSessions.set(sid, sess);
        return send(201, {
          success: true,
          data: {
            linkSessionId: sid,
            linkingPin: sess.linkingPin,
            expiresAt: sess.expiresAt,
          },
        });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/v1/e2ee/devices/link/pin/")) {
        const pin = decodeURIComponent(url.pathname.split("/").pop());
        const sess = [...linkSessions.values()].find((s) => s.linkingPin === pin);
        if (!sess) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: sess });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/approve") {
        const sess =
          linkSessions.get(body.linkSessionId) ||
          [...linkSessions.values()].find((s) => s.linkingPin === body.linkingPin);
        if (!sess) return send(404, { success: false, message: "Not found" });
        sess.status = "approved";
        sess.encryptedPayload = body.encryptedPayload;
        return send(200, { success: true, data: { success: true, linkSessionId: sess.linkSessionId } });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/v1/e2ee/devices/link/status/")) {
        const sid = decodeURIComponent(url.pathname.split("/").pop());
        const sess = linkSessions.get(sid);
        if (!sess) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: sess });
      }

      return send(200, { success: true, data: {} });
    });

    server.keepAliveTimeout = 60_000;
    server.headersTimeout = 65_000;
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request in preloadedModules) return preloadedModules[request];
      if (request === "react-native") return { Platform: { OS: "android" } };
      if (request === "expo-constants") return { default: { expoConfig: {} } };
      if (request === "expo-device") return { isDevice: true };
      if (request === "expo-secure-store") {
        return {
          WHEN_UNLOCKED: "WHEN_UNLOCKED",
          isAvailableAsync: async () => true,
          getItemAsync: async (k) => secureStoreMap.get(k) ?? null,
          setItemAsync: async (k, v) => {
            secureStoreMap.set(k, v);
          },
          deleteItemAsync: async (k) => {
            secureStoreMap.delete(k);
          },
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        return {
          __esModule: true,
          default: {
            getItem: async (k) => asyncStoreMap.get(k) ?? null,
            setItem: async (k, v) => {
              asyncStoreMap.set(k, v);
            },
            removeItem: async (k) => {
              asyncStoreMap.delete(k);
            },
          },
        };
      }
      if (request === "expo-crypto") {
        return {
          getRandomValues: (arr) => nodeCrypto.webcrypto.getRandomValues(arr),
          getRandomBytes: (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
        };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    const reqOut = createRequire(path.join(OUT_DIR, "package.json"));
    reqOut("./lib/polyfills/crypto.js");
    tokenStorageMod = reqOut("./lib/storage/tokenStorage.js");
    e2eeCryptoMod = reqOut("./lib/e2ee/e2eeCrypto.js");
    e2eeKeyStoreMod = reqOut("./lib/e2ee/e2eeKeyStore.js");
    e2eeDeviceMod = reqOut("./lib/e2ee/e2eeDevice.js");
    e2eeManagerMod = reqOut("./lib/e2ee/e2eeManager.js");
    e2eeMessagesMod = reqOut("./lib/e2ee/e2eeMessages.js");
  });

  after(async () => {
    e2eeDeviceMod?.stopDeviceHeartbeat?.();
    Module._load = originalLoad;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    secureStoreMap.clear();
    asyncStoreMap.clear();
    serverUsers.clear();
    serverDevices.clear();
    linkSessions.clear();
    e2eeManagerMod.mobileE2EEManager.clear();
    e2eeMessagesMod.clearFailedDecryptCache();
    e2eeDeviceMod.clearDeviceCache();
    await tokenStorageMod.tokenStorage.clear();
  });

  it("1. Web recovery key decode, backup decrypt, fingerprint match, persistence across restart, and clear errors", async () => {
    // Generate real WebCrypto ECDH P-256 identity + Web PBKDF2 backup
    const webPair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ]);
    const webPrivJwk = await subtle.exportKey("jwk", webPair.privateKey);
    const webPubJwk = { kty: "EC", crv: "P-256", x: webPrivJwk.x, y: webPrivJwk.y };
    const serializedBackup = await webEncryptBackup(webPrivJwk, WEB_FIXED_RECOVERY_KEY);

    // Fingerprint match check (Web subtle SHA-256 vs Mobile @noble sha256)
    const webFp = await webComputeFingerprint(webPubJwk);
    const mobileFp = e2eeCryptoMod.computeKeyFingerprint(webPubJwk);
    assert.equal(mobileFp, webFp);

    const uid = "web-restore-user";
    serverUsers.set(uid, {
      publicKey: webPubJwk,
      encryptedPrivateKey: serializedBackup,
      backupVersion: 1,
    });
    serverDevices.set(uid, [
      { deviceId: "web-chrome", publicKey: webPubJwk, keyVersion: 1, isRevoked: false },
    ]);

    await tokenStorageMod.tokenStorage.set(makeJwt({ userId: uid }));
    const initStatus = await e2eeManagerMod.mobileE2EEManager.init(uid);
    assert.equal(initStatus, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);

    // Wrong recovery key gives clear user-friendly message and returns to RESTORE_REQUIRED
    await assert.rejects(
      () => e2eeManagerMod.mobileE2EEManager.restoreIdentity("WRONG-KEY-0000"),
      (err) => err && /Invalid recovery key or passphrase/i.test(err.message),
    );
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);
    assert.equal(await e2eeKeyStoreMod.hasKeyRecord(uid), false);

    // Correct Web recovery key (even with surrounding whitespace) restores & verifies against server key
    const restoredStatus = await e2eeManagerMod.mobileE2EEManager.restoreIdentity(
      `  ${WEB_FIXED_RECOVERY_KEY}  `,
    );
    assert.equal(restoredStatus, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me?.publicJwk.x, webPubJwk.x);
    assert.equal(await e2eeKeyStoreMod.hasKeyRecord(uid), true);

    // Verify key persisted in SecureStore survives a simulated app restart
    e2eeManagerMod.mobileE2EEManager.clear();
    const afterRestartStatus = await e2eeManagerMod.mobileE2EEManager.init(uid);
    assert.equal(afterRestartStatus, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeCryptoMod.computeKeyFingerprint(e2eeManagerMod.mobileE2EEManager.me?.publicJwk), webFp);

    // Mismatched server public key refuses restore cleanly
    const otherPair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ]);
    const otherPubJwk = await subtle.exportKey("jwk", otherPair.publicKey);
    const mismatchUid = "web-mismatch-user";
    serverUsers.set(mismatchUid, {
      publicKey: { kty: "EC", crv: "P-256", x: otherPubJwk.x, y: otherPubJwk.y },
      encryptedPrivateKey: serializedBackup,
      backupVersion: 1,
    });
    await tokenStorageMod.tokenStorage.set(makeJwt({ userId: mismatchUid }));
    e2eeManagerMod.mobileE2EEManager.clear();
    await e2eeManagerMod.mobileE2EEManager.init(mismatchUid);
    await assert.rejects(
      () => e2eeManagerMod.mobileE2EEManager.restoreIdentity(WEB_FIXED_RECOVERY_KEY),
      (err) => err && /does not match/i.test(err.message),
    );
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);
    assert.equal(await e2eeKeyStoreMod.hasKeyRecord(mismatchUid), false);
  });

  it("2. Web-approved link payload consumes cleanly (raw ECDH without HKDF), decrypts web chat history immediately, and mobile approves web PIN", async () => {
    const uid = "web-link-user";
    const webIdPair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ]);
    const webIdPrivJwk = await subtle.exportKey("jwk", webIdPair.privateKey);
    const webIdPubJwk = { kty: "EC", crv: "P-256", x: webIdPrivJwk.x, y: webIdPrivJwk.y };
    const serializedBackup = await webEncryptBackup(webIdPrivJwk, WEB_FIXED_RECOVERY_KEY);

    serverUsers.set(uid, {
      publicKey: webIdPubJwk,
      encryptedPrivateKey: serializedBackup,
      backupVersion: 1,
    });
    serverDevices.set(uid, [
      { deviceId: "web-primary", publicKey: webIdPubJwk, keyVersion: 1, isRevoked: false },
    ]);

    // Pre-existing encrypted message sent from Web to Peer (wrapped for web-primary only)
    const enc = new TextEncoder();
    const peerPair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const msgKeyRaw = nodeCrypto.randomBytes(32);
    const msgKey = await subtle.importKey("raw", msgKeyRaw, "AES-GCM", false, ["encrypt"]);
    const msgIv = nodeCrypto.randomBytes(12);
    const cipherCt = await subtle.encrypt({ name: "AES-GCM", iv: msgIv }, msgKey, enc.encode("Hi from Web!"));

    const webMsgEphem = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const webMsgEphemRaw = await subtle.exportKey("raw", webMsgEphem.publicKey);
    const wrapBits = await subtle.deriveBits(
      { name: "ECDH", public: webIdPair.publicKey },
      webMsgEphem.privateKey,
      256,
    );
    const wrapHkdf = await subtle.importKey("raw", wrapBits, "HKDF", false, ["deriveKey"]);
    const wrapAes = await subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("chatty-e2ee-v1") },
      wrapHkdf,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt"],
    );
    const wrapIv = nodeCrypto.randomBytes(12);
    const wrappedKeyBytes = await subtle.encrypt({ name: "AES-GCM", iv: wrapIv }, wrapAes, msgKeyRaw);

    const historicalMsg = {
      id: "hist-web-1",
      senderId: uid,
      receiverId: "peer-1",
      encrypted: true,
      e2ee: true,
      text: Buffer.from(cipherCt).toString("base64"),
      iv: Buffer.from(msgIv).toString("base64"),
      keyEnvelopes: [
        {
          userId: uid,
          deviceId: "web-primary",
          wrappedKey: `v2:${Buffer.from(webMsgEphemRaw).toString("base64")}:${Buffer.from(wrappedKeyBytes).toString("base64")}`,
          iv: Buffer.from(wrapIv).toString("base64"),
        },
      ],
    };

    await tokenStorageMod.tokenStorage.set(makeJwt({ userId: uid }));
    const initStatus = await e2eeManagerMod.mobileE2EEManager.init(uid);
    assert.equal(initStatus, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);

    // 1) Mobile initiates link session
    const session = await e2eeManagerMod.mobileE2EEManager.initiateDeviceLink();
    assert.equal(session.linkingPin, "654321");

    // 2) Web approves using EXACT WebCrypto subtle.deriveKey("ECDH", ..., "AES-GCM", 256) (NO HKDF)
    const serverSess = linkSessions.get(session.linkSessionId);
    const mobileEphemPub = await subtle.importKey(
      "jwk",
      serverSess.ephemeralPublicKey,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    const webApproverEphem = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
      "deriveKey",
    ]);
    const webApproverEphemJwk = await subtle.exportKey("jwk", webApproverEphem.publicKey);
    const webLinkAes = await subtle.deriveKey(
      { name: "ECDH", public: mobileEphemPub },
      webApproverEphem.privateKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt"],
    );
    const linkIv = nodeCrypto.randomBytes(12);
    const linkCt = await subtle.encrypt(
      { name: "AES-GCM", iv: linkIv },
      webLinkAes,
      enc.encode(JSON.stringify({ privateJwk: webIdPrivJwk, recoveryKey: WEB_FIXED_RECOVERY_KEY })),
    );
    serverSess.status = "approved";
    serverSess.encryptedPayload = {
      ephemeralPublicKey: {
        kty: "EC",
        crv: "P-256",
        x: webApproverEphemJwk.x,
        y: webApproverEphemJwk.y,
      },
      iv: Buffer.from(linkIv).toString("base64"),
      ciphertext: Buffer.from(linkCt).toString("base64"),
    };

    // 3) Mobile polls/consumes link payload -> becomes READY + stores key + decrypts historical message WITHOUT restart
    const pollRes = await e2eeManagerMod.mobileE2EEManager.pollDeviceLinkStatus(session.linkSessionId);
    assert.equal(pollRes.ready, true);
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(await e2eeKeyStoreMod.hasKeyRecord(uid), true);

    const decrypted = await e2eeMessagesMod.decryptDmMessage(historicalMsg, uid, "peer-1");
    assert.equal(decrypted.decrypted, true);
    assert.equal(decrypted.text, "Hi from Web!");

    // 4) Reverse direction: Web initiates a link PIN -> Mobile approves -> Web decrypts via subtle.deriveKey("ECDH", ..., "AES-GCM", 256)
    const webNewPair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
      "deriveKey",
    ]);
    const webNewPubJwk = await subtle.exportKey("jwk", webNewPair.publicKey);
    const webSessId = "web-new-sess";
    linkSessions.set(webSessId, {
      userId: uid,
      linkSessionId: webSessId,
      linkingPin: "778899",
      ephemeralPublicKey: { kty: "EC", crv: "P-256", x: webNewPubJwk.x, y: webNewPubJwk.y },
      status: "pending",
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });

    await e2eeManagerMod.mobileE2EEManager.approveDeviceLink({ linkingPin: "778 899" });
    const approvedSess = linkSessions.get(webSessId);
    assert.equal(approvedSess.status, "approved");
    assert.equal(approvedSess.encryptedPayload.linkVersion, 2);

    const mobApproverPub = await subtle.importKey(
      "jwk",
      approvedSess.encryptedPayload.ephemeralPublicKey,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    const linkBits = await subtle.deriveBits(
      { name: "ECDH", public: mobApproverPub },
      webNewPair.privateKey,
      256,
    );
    const linkHkdf = await subtle.importKey("raw", linkBits, "HKDF", false, ["deriveKey"]);
    const webDecryptKey = await subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: new Uint8Array(32),
        info: enc.encode("chatty-device-link-v2"),
      },
      linkHkdf,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"],
    );
    const webPlainBuf = await subtle.decrypt(
      {
        name: "AES-GCM",
        iv: Buffer.from(approvedSess.encryptedPayload.iv, "base64"),
        additionalData: enc.encode(`chatty:link:v2|user=${uid}`),
      },
      webDecryptKey,
      Buffer.from(approvedSess.encryptedPayload.ciphertext, "base64"),
    );
    const recoveredFromMobile = JSON.parse(new TextDecoder().decode(webPlainBuf));
    assert.equal(recoveredFromMobile.privateJwk.d, webIdPrivJwk.d);
    assert.equal(recoveredFromMobile.recoveryKey, WEB_FIXED_RECOVERY_KEY);
    void peerPair;
  });
});
