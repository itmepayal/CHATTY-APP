import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-e2ee-crypto-fix-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = reqFromApp("axios");
const preloadedModules = {
  "@noble/curves/nist.js": reqFromApp("@noble/curves/nist.js"),
  "@noble/ciphers/aes.js": reqFromApp("@noble/ciphers/aes.js"),
  "@noble/hashes/hkdf.js": reqFromApp("@noble/hashes/hkdf.js"),
  "@noble/hashes/pbkdf2.js": reqFromApp("@noble/hashes/pbkdf2.js"),
  "@noble/hashes/sha2.js": reqFromApp("@noble/hashes/sha2.js"),
};

const makeJwt = (payload) => {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

describe("Hermes Crypto Polyfill, Runtime Self-Test, Error Mapping & Envelope Fallbacks", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  let serverUsers = new Map();
  let serverDevices = new Map();
  let linkSessions = new Map();
  let failKeysPost = false;

  let polyfillMod;
  let tokenStorageMod;
  let authStateMod;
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
      if (!tok || !tok.includes(".")) return "user-a";
      try {
        const p = JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString("utf8"));
        return String(p.userId || "user-a");
      } catch {
        return "user-a";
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

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/keys") {
        if (failKeysPost) {
          return send(500, { success: false, message: "Simulated post-reset key upload failure" });
        }
        serverUsers.set(uid, {
          publicKey: body.publicKey,
          encryptedPrivateKey: body.encryptedPrivateKey,
          backupVersion: body.backupVersion || 1,
        });
        return send(201, { success: true, data: serverUsers.get(uid) });
      }

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/backup") {
        const u = serverUsers.get(uid);
        if (!u?.encryptedPrivateKey) return send(404, { success: false, message: "No backup" });
        return send(200, {
          success: true,
          data: { encryptedPrivateKey: u.encryptedPrivateKey, backupVersion: u.backupVersion || 1 },
        });
      }

      if (req.method === "PUT" && url.pathname === "/api/v1/e2ee/backup") {
        const u = serverUsers.get(uid) || {};
        const nextVer = body.backupVersion || (u.backupVersion || 1) + 1;
        serverUsers.set(uid, {
          ...u,
          encryptedPrivateKey: body.encryptedPrivateKey,
          backupVersion: nextVer,
        });
        return send(200, {
          success: true,
          data: { hasBackup: true, backupVersion: nextVer, backupUpdatedAt: new Date().toISOString() },
        });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/reset") {
        if (body.password !== "correct-account-pw" || body.confirm !== "RESET_E2EE_IDENTITY") {
          return send(401, { success: false, message: "Invalid account password or confirmation keyword" });
        }
        serverUsers.delete(uid);
        serverDevices.set(uid, []);
        return send(200, { success: true, data: { reset: true, warning: "Keys reset" } });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/v1/messages/e2ee/public-key/")) {
        const targetId = decodeURIComponent(url.pathname.split("/").pop());
        const u = serverUsers.get(targetId);
        if (!u?.publicKey) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: { userId: targetId, publicKey: u.publicKey } });
      }

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/devices") {
        return send(200, { success: true, data: { devices: serverDevices.get(uid) || [] } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices") {
        const list = serverDevices.get(uid) || [];
        const existing = list.find((d) => d.deviceId === body.deviceId);
        if (existing) {
          if (existing.publicKey.x !== body.publicKey.x) {
            return send(409, { success: false, message: "Device key conflict" });
          }
          return send(200, { success: true, data: existing });
        }
        const rec = {
          deviceId: body.deviceId,
          deviceName: body.deviceName || "Mobile",
          publicKey: body.publicKey,
          keyVersion: 1,
          isRevoked: false,
        };
        list.push(rec);
        serverDevices.set(uid, list);
        return send(201, { success: true, data: rec });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/rotate") {
        const list = serverDevices.get(uid) || [];
        const existing = list.find((d) => d.deviceId === body.deviceId);
        if (existing) {
          existing.publicKey = body.newPublicKey;
          existing.keyVersion = (existing.keyVersion || 1) + 1;
          return send(200, { success: true, data: existing });
        }
        return send(404, { success: false, message: "Not found" });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/public-keys") {
        const userDevices = {};
        const flat = [];
        for (const id of body.userIds || []) {
          const active = (serverDevices.get(String(id)) || []).filter((d) => !d.isRevoked);
          userDevices[String(id)] = active;
          for (const d of active) flat.push({ userId: String(id), ...d });
        }
        return send(200, { success: true, data: { devices: flat, userDevices } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/request") {
        const linkSessionId = `ls-${linkSessions.size + 1}`;
        const linkingPin = "987654";
        linkSessions.set(linkSessionId, {
          userId: uid,
          linkSessionId,
          linkingPin,
          ephemeralPublicKey: body.ephemeralPublicKey,
          newDeviceId: body.deviceId,
          status: "pending",
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        });
        return send(201, {
          success: true,
          data: { linkSessionId, linkingPin, expiresAt: new Date(Date.now() + 600_000).toISOString() },
        });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/v1/e2ee/devices/link/pin/")) {
        const pin = decodeURIComponent(url.pathname.split("/").pop());
        const found = [...linkSessions.values()].find((s) => s.linkingPin === pin && s.userId === uid);
        if (!found) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: found });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/approve") {
        const sess = linkSessions.get(body.linkSessionId) ||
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
      if (request === "axios") return axiosMod;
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
    polyfillMod = reqOut("./lib/polyfills/crypto.js");
    tokenStorageMod = reqOut("./lib/storage/tokenStorage.js");
    authStateMod = reqOut("./lib/storage/authState.js");
    e2eeCryptoMod = reqOut("./lib/e2ee/e2eeCrypto.js");
    e2eeKeyStoreMod = reqOut("./lib/e2ee/e2eeKeyStore.js");
    e2eeDeviceMod = reqOut("./lib/e2ee/e2eeDevice.js");
    e2eeManagerMod = reqOut("./lib/e2ee/e2eeManager.js");
    e2eeMessagesMod = reqOut("./lib/e2ee/e2eeMessages.js");
  });

  beforeEach(async () => {
    asyncStoreMap.clear();
    secureStoreMap.clear();
    serverUsers = new Map();
    serverDevices = new Map();
    linkSessions = new Map();
    failKeysPost = false;
    e2eeManagerMod.mobileE2EEManager.clear();
    e2eeMessagesMod.clearFailedDecryptCache();
    await e2eeKeyStoreMod.clearPlaintextCache();
    await tokenStorageMod.tokenStorage.clear();
  });

  after(async () => {
    e2eeDeviceMod.stopDeviceHeartbeat();
    Module._load = originalLoad;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  async function loginAs(userId, deviceId) {
    secureStoreMap.set("chatty_app_device_id", deviceId);
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId, exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "ref",
    });
    authStateMod.authState.set(true);
    e2eeManagerMod.mobileE2EEManager.clear();
    e2eeMessagesMod.clearFailedDecryptCache();
  }

  it("0. App entry package.json -> index.ts imports crypto polyfill BEFORE expo-router/entry", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, "package.json"), "utf8"));
    assert.equal(pkg.main, "index.ts");
    const entryLines = fs
      .readFileSync(path.join(APP_DIR, "index.ts"), "utf8")
      .trim()
      .split(/\r?\n/);
    assert.ok(entryLines[0].includes("./src/lib/polyfills/crypto"));
    assert.ok(entryLines[1].includes("expo-router/entry"));
  });

  it("1. assertCryptoReady throws CRYPTO_RUNTIME_UNAVAILABLE without getRandomValues, and passes with polyfill", () => {
    const fakeGlobal = {};
    assert.equal(typeof fakeGlobal.crypto, "undefined");

    const installed = polyfillMod.installCryptoPolyfill(fakeGlobal, {
      getRandomValues: (arr) => nodeCrypto.webcrypto.getRandomValues(arr),
    });
    assert.equal(installed, true);
    assert.equal(typeof fakeGlobal.crypto.getRandomValues, "function");
    assert.equal(typeof fakeGlobal.crypto.randomUUID, "function");
    assert.match(fakeGlobal.crypto.randomUUID(), /^[0-9a-f-]{36}$/);
    const probe = new Uint8Array(16);
    fakeGlobal.crypto.getRandomValues(probe);
    assert.ok(probe.some((b) => b !== 0));

    // Verify assertCryptoReady fails with CRYPTO_RUNTIME_UNAVAILABLE when globalThis.crypto.getRandomValues is absent
    const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    try {
      Object.defineProperty(globalThis, "crypto", {
        value: undefined,
        configurable: true,
        writable: true,
      });
      assert.throws(
        () => e2eeCryptoMod.assertCryptoReady(),
        (err) => err && err.code === "CRYPTO_RUNTIME_UNAVAILABLE",
      );

      // Re-install polyfill onto empty globalThis and verify assertCryptoReady passes
      polyfillMod.installCryptoPolyfill(globalThis, {
        getRandomValues: (arr) => nodeCrypto.webcrypto.getRandomValues(arr),
      });
      e2eeCryptoMod.assertCryptoReady();
    } finally {
      if (desc) Object.defineProperty(globalThis, "crypto", desc);
    }
  });

  it("2. init() with local key & failing random sets ERROR_CRYPTO_UNAVAILABLE (NOT restore_required), keeps local key untouched, and retryInit() recovers", async () => {
    const devId = await e2eeDeviceMod.getDeviceId();
    const pair = e2eeCryptoMod.generateP256KeyPair();
    await e2eeKeyStoreMod.saveKeyRecord("user-local-safe", {
      privateJwk: pair.privateJwk,
      publicJwk: pair.publicJwk,
      version: 1,
    });
    serverUsers.set("user-local-safe", {
      publicKey: pair.publicJwk,
      encryptedPrivateKey: "bak",
      backupVersion: 1,
    });
    serverDevices.set("user-local-safe", [
      { deviceId: devId, publicKey: pair.publicJwk, keyVersion: 1, isRevoked: false },
    ]);
    await loginAs("user-local-safe", devId);

    const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    try {
      Object.defineProperty(globalThis, "crypto", {
        value: {
          getRandomValues: () => {
            throw new Error("Simulated Hermes missing CSPRNG");
          },
        },
        configurable: true,
        writable: true,
      });

      const failStatus = await e2eeManagerMod.mobileE2EEManager.init("user-local-safe");
      assert.equal(failStatus, e2eeManagerMod.E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
      assert.notEqual(failStatus, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);
      assert.equal(e2eeManagerMod.mobileE2EEManager.lastErrorCode, "CRYPTO_RUNTIME_UNAVAILABLE");
      assert.equal(e2eeManagerMod.mobileE2EEManager.retryable, true);

      // Local private key must NEVER be regenerated or removed
      const preserved = await e2eeKeyStoreMod.getKeyRecord("user-local-safe");
      assert.ok(preserved);
      assert.equal(preserved.privateJwk.d, pair.privateJwk.d);
      assert.equal(preserved.publicJwk.x, pair.publicJwk.x);
    } finally {
      if (desc) Object.defineProperty(globalThis, "crypto", desc);
    }

    // Retry init once crypto runtime is available -> transitions to READY without stuck readyPromise
    const okStatus = await e2eeManagerMod.mobileE2EEManager.retryInit("user-local-safe");
    assert.equal(okStatus, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me.privateJwk.d, pair.privateJwk.d);
  });

  it("3. decryptFromPeer fallback order (own deviceId -> 'default' -> same-user other-device envelope) and error classification", async () => {
    const devId = await e2eeDeviceMod.getDeviceId();
    const bPair = e2eeCryptoMod.generateP256KeyPair();
    serverUsers.set("user-b", { publicKey: bPair.publicJwk, encryptedPrivateKey: "b", backupVersion: 1 });
    serverDevices.set("user-b", [{ deviceId: "dev-b1", publicKey: bPair.publicJwk, keyVersion: 1, isRevoked: false }]);

    await loginAs("user-a", devId);
    await e2eeManagerMod.mobileE2EEManager.init("user-a");

    // Simulate two older devices of user-a ("bfdcb921..." and "436ff620...") sharing the account public key
    const aPub = e2eeManagerMod.mobileE2EEManager.me.publicJwk;
    serverDevices.set("user-a", [
      { deviceId: "bfdcb921-06a9-4c86-b1b3-506a1d2e74ab", publicKey: aPub, keyVersion: 1, isRevoked: false },
      { deviceId: "436ff620-231f-47dd-bda2-cf047e5050b0", publicKey: aPub, keyVersion: 1, isRevoked: false },
    ]);

    // Build message wrapped ONLY for those two other devices (currentDeviceId devId is NOT in envelopeDeviceIds!)
    const msgKey = e2eeCryptoMod.randomBytes(32);
    const msgIv = e2eeCryptoMod.randomIv();
    const ct = e2eeCryptoMod.aesGcmEncrypt(
      msgKey,
      msgIv,
      e2eeCryptoMod.utf8ToBytes("Message encrypted before 28d117b9 registered"),
    );
    const ephem = e2eeCryptoMod.generateP256KeyPair();
    const ephemRawB64 = e2eeCryptoMod.bytesToB64(ephem.publicKeyRaw);
    const wrapFor = (targetUserId, targetDeviceId, targetPub) => {
      const wk = e2eeCryptoMod.deriveSharedAesKey(
        ephem.privateKeyBytes,
        e2eeCryptoMod.jwkToPublicPointBytes(targetPub),
      );
      const wIv = e2eeCryptoMod.randomIv();
      const wrapped = e2eeCryptoMod.aesGcmEncrypt(wk, wIv, msgKey);
      return {
        userId: targetUserId,
        deviceId: targetDeviceId,
        wrappedKey: `v2:${ephemRawB64}:${e2eeCryptoMod.bytesToB64(wrapped)}`,
        iv: e2eeCryptoMod.bytesToB64(wIv),
        keyVersion: 1,
      };
    };

    const msgOtherDevsOnly = {
      id: "msg-other-dev-fallback",
      senderId: "user-b",
      receiverId: "user-a",
      text: e2eeCryptoMod.bytesToB64(ct),
      iv: e2eeCryptoMod.bytesToB64(msgIv),
      encrypted: true,
      e2ee: true,
      encryptionVersion: 1,
      keyEnvelopes: [
        wrapFor("user-a", "bfdcb921-06a9-4c86-b1b3-506a1d2e74ab", aPub),
        wrapFor("user-a", "436ff620-231f-47dd-bda2-cf047e5050b0", aPub),
      ],
    };

    // Tier (c): same-user other-device envelope decrypts cleanly with shared identity key
    const traceOther = { envelopesTried: 0, succeededDeviceId: null };
    const plainOther = await e2eeMessagesMod.decryptFromPeer(
      "user-b",
      msgOtherDevsOnly.text,
      msgOtherDevsOnly.iv,
      msgOtherDevsOnly,
      traceOther,
    );
    assert.equal(plainOther, "Message encrypted before 28d117b9 registered");
    assert.equal(traceOther.succeededDeviceId, "bfdcb921-06a9-4c86-b1b3-506a1d2e74ab");
    assert.equal(traceOther.envelopesTried, 1);

    // Tier (b): prefers "default" over other devices when exact currentDeviceId is missing
    await e2eeKeyStoreMod.clearPlaintextCache("user-a");
    const traceDefault = { envelopesTried: 0, succeededDeviceId: null };
    const plainDefault = await e2eeMessagesMod.decryptFromPeer(
      "user-b",
      msgOtherDevsOnly.text,
      msgOtherDevsOnly.iv,
      {
        ...msgOtherDevsOnly,
        id: "msg-default-priority",
        keyEnvelopes: [
          ...msgOtherDevsOnly.keyEnvelopes,
          wrapFor("user-a", "default", aPub),
        ],
      },
      traceDefault,
    );
    assert.equal(plainDefault, "Message encrypted before 28d117b9 registered");
    assert.equal(traceDefault.succeededDeviceId, "default");
    assert.equal(traceDefault.envelopesTried, 1);

    // Tier (a): prefers exact currentDeviceId over "default" and other devices
    await e2eeKeyStoreMod.clearPlaintextCache("user-a");
    const traceExact = { envelopesTried: 0, succeededDeviceId: null };
    const plainExact = await e2eeMessagesMod.decryptFromPeer(
      "user-b",
      msgOtherDevsOnly.text,
      msgOtherDevsOnly.iv,
      {
        ...msgOtherDevsOnly,
        id: "msg-exact-priority",
        keyEnvelopes: [
          ...msgOtherDevsOnly.keyEnvelopes,
          wrapFor("user-a", "default", aPub),
          wrapFor("user-a", devId, aPub),
        ],
      },
      traceExact,
    );
    assert.equal(plainExact, "Message encrypted before 28d117b9 registered");
    assert.equal(traceExact.succeededDeviceId, devId);
    assert.equal(traceExact.envelopesTried, 1);

    // Classification (1): no envelope for me at all -> missing_device_envelope
    const missingEnvRes = await e2eeMessagesMod.decryptDmMessage(
      {
        ...msgOtherDevsOnly,
        id: "msg-no-me-env",
        keyEnvelopes: [wrapFor("user-b", "dev-b1", bPair.publicJwk)],
      },
      "user-a",
      "user-b",
    );
    assert.equal(missingEnvRes.cryptoState, "missing_device_envelope");

    // Classification (2): same-user envelope tried with WRONG key -> decryption_failed
    const otherIdentity = e2eeCryptoMod.generateP256KeyPair();
    const wrongKeyRes = await e2eeMessagesMod.decryptDmMessage(
      {
        ...msgOtherDevsOnly,
        id: "msg-wrong-key",
        keyEnvelopes: [wrapFor("user-a", "old-dev", otherIdentity.publicJwk)],
      },
      "user-a",
      "user-b",
    );
    assert.equal(wrongKeyRes.cryptoState, "decryption_failed");
  });

  it("4. WebCrypto <-> Mobile cross-compatibility (fixed HKDF/AES-GCM parameters + PBKDF2 backup) & restoreIdentity error state reset", async () => {
    const subtle = nodeCrypto.webcrypto.subtle;
    const enc = new TextEncoder();
    const dec = new TextDecoder();

    // Fixed web-style ECDH P-256 + HKDF-SHA256 ("chatty-e2ee-v1", 32 zero bytes salt) + AES-256-GCM vector
    const receiverPair = e2eeCryptoMod.generateP256KeyPair();
    const webSenderEphem = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const webEphemPubRaw = new Uint8Array(await subtle.exportKey("raw", webSenderEphem.publicKey));
    const recvWebPub = await subtle.importKey(
      "jwk",
      receiverPair.publicJwk,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      [],
    );
    const ecdhBits = await subtle.deriveBits({ name: "ECDH", public: recvWebPub }, webSenderEphem.privateKey, 256);
    const hkdfKey = await subtle.importKey("raw", ecdhBits, "HKDF", false, ["deriveKey"]);
    const wrapAesKey = await subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: new Uint8Array(32),
        info: enc.encode("chatty-e2ee-v1"),
      },
      hkdfKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );

    const msgKeyRaw = nodeCrypto.webcrypto.getRandomValues(new Uint8Array(32));
    const msgKey = await subtle.importKey("raw", msgKeyRaw, "AES-GCM", false, ["encrypt", "decrypt"]);
    const msgIv = nodeCrypto.webcrypto.getRandomValues(new Uint8Array(12));
    const webPlaintext = "Cross-platform WebCrypto -> Mobile Noble vector 🎉";
    const msgCipher = new Uint8Array(
      await subtle.encrypt({ name: "AES-GCM", iv: msgIv }, msgKey, enc.encode(webPlaintext)),
    );
    const wrapIv = nodeCrypto.webcrypto.getRandomValues(new Uint8Array(12));
    const wrapped = new Uint8Array(
      await subtle.encrypt({ name: "AES-GCM", iv: wrapIv }, wrapAesKey, msgKeyRaw),
    );

    // Setup receiver on mobile
    const devId = await e2eeDeviceMod.getDeviceId();
    const backup = e2eeCryptoMod.encryptPrivateKeyBackup(receiverPair.privateJwk, "my-secret-pass");
    serverUsers.set("user-web-compat", {
      publicKey: receiverPair.publicJwk,
      encryptedPrivateKey: backup.serialized,
      backupVersion: 1,
    });
    serverDevices.set("user-web-compat", [
      { deviceId: "web-browser-dev", publicKey: receiverPair.publicJwk, keyVersion: 1, isRevoked: false },
    ]);
    await loginAs("user-web-compat", devId);

    // Before key exists locally: wrong passphrase must reset status back to RESTORE_REQUIRED (not stuck RESTORING)
    await e2eeManagerMod.mobileE2EEManager.init("user-web-compat");
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);
    await assert.rejects(() => e2eeManagerMod.mobileE2EEManager.restoreIdentity("wrong-passphrase"));
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);

    // Correct passphrase restores identity -> READY
    const restoredStatus = await e2eeManagerMod.mobileE2EEManager.restoreIdentity("my-secret-pass");
    assert.equal(restoredStatus, e2eeManagerMod.E2EE_STATUS.READY);

    // Decrypt WebCrypto message on mobile
    const decryptedOnMobile = await e2eeMessagesMod.decryptDmMessage(
      {
        id: "web-vector-msg",
        senderId: "user-peer",
        receiverId: "user-web-compat",
        text: Buffer.from(msgCipher).toString("base64"),
        iv: Buffer.from(msgIv).toString("base64"),
        encrypted: true,
        e2ee: true,
        keyEnvelopes: [
          {
            userId: "user-web-compat",
            deviceId: "web-browser-dev",
            wrappedKey: `v2:${Buffer.from(webEphemPubRaw).toString("base64")}:${Buffer.from(wrapped).toString("base64")}`,
            iv: Buffer.from(wrapIv).toString("base64"),
          },
        ],
      },
      "user-web-compat",
      "user-peer",
    );
    assert.equal(decryptedOnMobile.text, webPlaintext);

    // Now encrypt on mobile -> decrypt with Node WebCrypto (web client simulation)
    const webPeerPair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const webPeerJwk = await subtle.exportKey("jwk", webPeerPair.publicKey);
    serverUsers.set("user-peer-web", { publicKey: webPeerJwk });
    serverDevices.set("user-peer-web", [
      { deviceId: "web-chrome-1", publicKey: webPeerJwk, keyVersion: 1, isRevoked: false },
    ]);

    const mobilePlain = "Hello Web from Mobile Noble!";
    const encFromMobile = await e2eeMessagesMod.encryptForPeer("user-peer-web", mobilePlain);
    const peerEnv = encFromMobile.keyEnvelopes.find((e) => e.deviceId === "web-chrome-1");
    assert.ok(peerEnv);
    const [, mobEphemB64, mobWrappedB64] = peerEnv.wrappedKey.split(":");
    const mobEphemKey = await subtle.importKey(
      "raw",
      Buffer.from(mobEphemB64, "base64"),
      { name: "ECDH", namedCurve: "P-256" },
      true,
      [],
    );
    const peerBits = await subtle.deriveBits({ name: "ECDH", public: mobEphemKey }, webPeerPair.privateKey, 256);
    const peerHkdf = await subtle.importKey("raw", peerBits, "HKDF", false, ["deriveKey"]);
    const peerWrapAes = await subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("chatty-e2ee-v1") },
      peerHkdf,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"],
    );
    const envAad = enc.encode(
      `chatty:env:v2|user=user-peer-web|device=web-chrome-1|keyVersion=${peerEnv.keyVersion || 1}`,
    );
    const unwrappedMsgKeyRaw = new Uint8Array(
      await subtle.decrypt(
        { name: "AES-GCM", iv: Buffer.from(peerEnv.iv, "base64"), additionalData: envAad },
        peerWrapAes,
        Buffer.from(mobWrappedB64, "base64"),
      ),
    );
    const unwrappedMsgKey = await subtle.importKey("raw", unwrappedMsgKeyRaw, "AES-GCM", false, ["decrypt"]);
    const dmAad = enc.encode(
      `chatty:dm:v2|sender=user-web-compat|receiver=user-peer-web|senderDevice=${encFromMobile.senderDeviceId}|keyVersion=${encFromMobile.keyVersion}`,
    );
    const webRecovered = dec.decode(
      await subtle.decrypt(
        { name: "AES-GCM", iv: Buffer.from(encFromMobile.iv, "base64"), additionalData: dmAad },
        unwrappedMsgKey,
        Buffer.from(encFromMobile.text, "base64"),
      ),
    );
    assert.equal(webRecovered, mobilePlain);
  });

  it("5. Status-to-label mapping never exposes raw enum strings", () => {
    const map = e2eeManagerMod.getE2EEStatusDisplay;
    assert.deepEqual(map(e2eeManagerMod.E2EE_STATUS.READY), {
      label: "Protection is active",
      tone: "success",
    });
    assert.deepEqual(map(e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED), {
      label: "Restore needed",
      tone: "warn",
    });
    assert.deepEqual(map(e2eeManagerMod.E2EE_STATUS.NOT_CONFIGURED), {
      label: "Setup required",
      tone: "warn",
    });
    assert.deepEqual(map(e2eeManagerMod.E2EE_STATUS.ERROR), { label: "Error", tone: "danger" });
    assert.deepEqual(map(e2eeManagerMod.E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE), {
      label: "Error",
      tone: "danger",
    });
    for (const s of [
      e2eeManagerMod.E2EE_STATUS.IDLE,
      e2eeManagerMod.E2EE_STATUS.LOADING,
      e2eeManagerMod.E2EE_STATUS.SETTING_UP,
      e2eeManagerMod.E2EE_STATUS.RESTORING,
    ]) {
      assert.deepEqual(map(s), { label: "Setting up...", tone: "muted" });
    }
  });

  it("6. Stop init storm: 20 concurrent init() calls run self-test ONCE, cached ERROR_CRYPTO_UNAVAILABLE avoids re-init, and decryptDmList logs ONCE per conversation", async () => {
    const devId = await e2eeDeviceMod.getDeviceId();
    const pair = e2eeCryptoMod.generateP256KeyPair();
    await e2eeKeyStoreMod.saveKeyRecord("user-storm", {
      privateJwk: pair.privateJwk,
      publicJwk: pair.publicJwk,
      version: 1,
    });
    await loginAs("user-storm", devId);

    const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    let getRandomCalls = 0;
    const origWarn = console.warn;
    const warnMessages = [];
    console.warn = (...args) => {
      warnMessages.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    };

    try {
      Object.defineProperty(globalThis, "crypto", {
        value: {
          getRandomValues: () => {
            getRandomCalls += 1;
            throw new Error("crypto.getRandomValues must be defined");
          },
        },
        configurable: true,
        writable: true,
      });

      // 20 concurrent init() calls -> single in-flight promise runs self-test ONCE
      const results = await Promise.all(
        Array.from({ length: 20 }, () => e2eeManagerMod.mobileE2EEManager.init("user-storm")),
      );
      assert.ok(results.every((r) => r === e2eeManagerMod.E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE));
      assert.equal(getRandomCalls, 1, "20 concurrent init() calls must run self-test only ONCE");

      // Sequential init() calls while cached ERROR_CRYPTO_UNAVAILABLE do NOT re-run self-test
      const cachedRes = await e2eeManagerMod.mobileE2EEManager.init("user-storm");
      assert.equal(cachedRes, e2eeManagerMod.E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
      assert.equal(getRandomCalls, 1, "Cached crypto failure must not re-run self-test until retryInit()");

      // Decrypting 20 messages in one conversation logs ONCE per conversation and does not re-run init()
      const msgs = Array.from({ length: 20 }, (_, i) => ({
        id: `storm-m-${i}`,
        senderId: "peer-1",
        receiverId: "user-storm",
        text: "cipher",
        iv: "iv",
        encrypted: true,
        e2ee: true,
        keyEnvelopes: [{ userId: "user-storm", deviceId: "other-dev", wrappedKey: "v2:a:b", iv: "c" }],
      }));
      const decList = await e2eeMessagesMod.decryptDmList(msgs, "user-storm", "peer-1");
      assert.equal(decList.length, 20);
      assert.ok(decList.every((m) => m.cryptoState === "decryption_failed"));
      assert.equal(getRandomCalls, 1, "decryptDmList must not call init() per message");

      const decryptWarnCount = warnMessages.filter((w) => w.includes("[E2EE Decrypt]")).length;
      assert.equal(decryptWarnCount, 1, "Must log [E2EE Decrypt] only ONCE per conversation");

      const initWarnCount = warnMessages.filter((w) =>
        w.includes("Crypto runtime self-test failed"),
      ).length;
      assert.equal(initWarnCount, 1, "Must log self-test failure only ONCE");
    } finally {
      console.warn = origWarn;
      if (desc) Object.defineProperty(globalThis, "crypto", desc);
    }

    // Now explicit retryInit() re-runs self-test and clears cached error -> READY
    const recovered = await e2eeManagerMod.mobileE2EEManager.retryInit("user-storm");
    assert.equal(recovered, e2eeManagerMod.E2EE_STATUS.READY);
    const localAfter = await e2eeKeyStoreMod.getKeyRecord("user-storm");
    assert.equal(localAfter.privateJwk.d, pair.privateJwk.d, "Local private key untouched");
  });

  it("7. Fixed web backup vector (client/src/lib/e2ee/e2eeBackup.crypto.js) restores on mobile & changePassphrase round-trips back to web", async () => {
    // Vector generated directly via client/src/lib/e2ee/e2eeBackup.crypto.js encryptPrivateKeyBackup()
    const webFixedPublicJwk = {
      kty: "EC",
      crv: "P-256",
      x: "Rje2hX9ZusQS7VCbgTZ_VO-SB-wWJuhegKlUAP-x3F0",
      y: "4SvWY8CNeU91aPV-hbyadsKp-ufo2m_Lsl6E4_wiDoI",
    };
    const webFixedPrivateD = "XKJkViPs49GAoOcpL6XfeLrnTHhIW6S1OKeJrASxeYY";
    const webFixedBackupSerialized = JSON.stringify({
      version: 1,
      algorithm: "AES-256-GCM",
      kdf: "PBKDF2-SHA256",
      iterations: 600000,
      salt: "OFpYjlQ3ArNFfW4EKhYkvg==",
      iv: "wOgvH4fm2UBr0q9I",
      ciphertext:
        "KbwVsChlIj1X1opnLvJ/s9vdzjjyroo1OVdWRr2AP62C3pmH9A8YA0XCovs7zEAiesncK6YWmNn1dupNFdf/Zps8BYGAdmDQzYBV00r6KQrTH4p2N6YuQuk4FxT6E7vhGYUhGVa8quswaUWQisYzXBhoJ3e8Ys3sD3cbfq2HD41a1LqtV/lUB/HV3hzglZnnb1v3g+wmic9CjkNuys41eAdt6G2jQQG/CkemY1/RvYa9UlgLlsKa1tDlUsA8vzEMty/g66RCAiSgy8YvvP4S4Zp2eCXE7hAkXGKMHvOvUOo9gqEj",
    });

    const devId = await e2eeDeviceMod.getDeviceId();
    serverUsers.set("user-fixed-vec", {
      publicKey: webFixedPublicJwk,
      encryptedPrivateKey: webFixedBackupSerialized,
      backupVersion: 1,
    });
    serverDevices.set("user-fixed-vec", []);
    await loginAs("user-fixed-vec", devId);

    const initStatus = await e2eeManagerMod.mobileE2EEManager.init("user-fixed-vec");
    assert.equal(initStatus, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);

    const afterRestore = await e2eeManagerMod.mobileE2EEManager.restoreIdentity("WebBackupPass#2026");
    assert.equal(afterRestore, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me.publicJwk.x, webFixedPublicJwk.x);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me.privateJwk.d, webFixedPrivateD);
    assert.ok(e2eeManagerMod.mobileE2EEManager.lastSyncedAt > 0);

    // Verify recovery password verification helper
    assert.equal(
      await e2eeManagerMod.mobileE2EEManager.verifyRecoveryPassword("WebBackupPass#2026"),
      true,
    );
    assert.equal(
      await e2eeManagerMod.mobileE2EEManager.verifyRecoveryPassword("wrong-pass"),
      false,
    );

    // Rotate recovery password on mobile and verify backup decrypts via WebCrypto PBKDF2 + AES-GCM
    const rotated = await e2eeManagerMod.mobileE2EEManager.changePassphrase(
      "WebBackupPass#2026",
      "NewMobilePass#99",
    );
    assert.equal(rotated.backupVersion, 2);
    assert.equal(await e2eeManagerMod.mobileE2EEManager.getStoredRecoveryKey(), "NewMobilePass#99");

    const { decryptPrivateKeyBackup: webDecryptBackup } = await import(
      "../../client/src/lib/e2ee/e2eeBackup.crypto.js"
    );
    const decryptedByWeb = await webDecryptBackup(
      serverUsers.get("user-fixed-vec").encryptedPrivateKey,
      "NewMobilePass#99",
    );
    assert.equal(decryptedByWeb.d, webFixedPrivateD);
    assert.equal(decryptedByWeb.x, webFixedPublicJwk.x);
  });

  it("8. resetIdentity is atomic: failed server reset keeps local keys/cache; success wipes and provisions fresh identity (or lands recoverable on setup failure)", async () => {
    const devId = await e2eeDeviceMod.getDeviceId();
    await loginAs("user-reset-atomic", devId);
    e2eeManagerMod.mobileE2EEManager.currentUserId = "user-reset-atomic";

    // Manual setupIdentity creates initial identity & backup
    const setupStatus = await e2eeManagerMod.mobileE2EEManager.setupIdentity("InitialPass#1");
    assert.equal(setupStatus, e2eeManagerMod.E2EE_STATUS.READY);
    const origPubX = e2eeManagerMod.mobileE2EEManager.me.publicJwk.x;
    await e2eeKeyStoreMod.setCachedPlaintext("user-reset-atomic", "old-msg-1", "secret old text");

    // 1. Wrong password -> server rejects -> local keys, plaintext cache & READY stay untouched
    await assert.rejects(() =>
      e2eeManagerMod.mobileE2EEManager.resetIdentity("wrong-password"),
    );
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me.publicJwk.x, origPubX);
    assert.equal(
      await e2eeKeyStoreMod.getCachedPlaintext("user-reset-atomic", "old-msg-1"),
      "secret old text",
    );

    // 2. Correct password + post-reset key upload failure -> wipes old keys & lands cleanly in NOT_CONFIGURED retryable
    failKeysPost = true;
    await assert.rejects(() =>
      e2eeManagerMod.mobileE2EEManager.resetIdentity("correct-account-pw"),
    );
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.NOT_CONFIGURED);
    assert.equal(e2eeManagerMod.mobileE2EEManager.lastErrorCode, "POST_RESET_SETUP_FAILED");
    assert.equal(e2eeManagerMod.mobileE2EEManager.retryable, true);
    assert.equal(await e2eeKeyStoreMod.getKeyRecord("user-reset-atomic"), null);
    assert.equal(await e2eeKeyStoreMod.getCachedPlaintext("user-reset-atomic", "old-msg-1"), null);

    // 3. Retry recovery -> autoSetupIdentity provisions fresh identity cleanly; full resetIdentity replaces key cleanly
    failKeysPost = false;
    const retryStatus = await e2eeManagerMod.mobileE2EEManager.retryInit("user-reset-atomic");
    assert.equal(retryStatus, e2eeManagerMod.E2EE_STATUS.READY);
    const firstResetPubX = e2eeManagerMod.mobileE2EEManager.me.publicJwk.x;
    assert.notEqual(firstResetPubX, origPubX);

    await e2eeKeyStoreMod.setCachedPlaintext("user-reset-atomic", "mid-msg", "mid secret");
    const res = await e2eeManagerMod.mobileE2EEManager.resetIdentity("correct-account-pw");
    assert.equal(res.reset, true);
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.READY);
    assert.notEqual(e2eeManagerMod.mobileE2EEManager.me.publicJwk.x, firstResetPubX);
    assert.equal(await e2eeKeyStoreMod.getCachedPlaintext("user-reset-atomic", "mid-msg"), null);
  });
});
