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
const OUT_DIR = path.join(os.tmpdir(), `chatty-e2ee-android-diag-${process.pid}`);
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

const makeJwt = (payload) => {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

describe("Android Crypto Diagnostics, Re-Probe Recovery & E2EE Lifecycle", () => {
  let server;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  let secureStoreAvailable = true;
  let expoCryptoImpl = {
    getRandomValues: (arr) => nodeCrypto.webcrypto.getRandomValues(arr),
    getRandomBytes: (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
  };
  let expoCryptoThrows = null;
  let serverUsers = new Map();
  let serverDevices = new Map();
  let failKeysPost = false;

  let polyfillMod;
  let tokenStorageMod;
  let authStateMod;
  let e2eeCryptoMod;
  let e2eeKeyStoreMod;
  let e2eeDeviceMod;
  let e2eeManagerMod;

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
        path.join(APP_DIR, "src/lib/e2ee/e2eeMedia.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeManager.ts"),
      ],
      { cwd: APP_DIR },
    );

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawText = Buffer.concat(chunks).toString("utf8");
      const ct = String(req.headers["content-type"] || "");
      const body = rawText && ct.includes("application/json") ? JSON.parse(rawText) : {};
      const auth = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
      let uid = "user-a";
      try {
        uid = String(JSON.parse(Buffer.from(auth.split(".")[1], "base64url").toString("utf8")).userId || "user-a");
      } catch {
        uid = "user-a";
      }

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
          return send(500, { success: false, message: "Backend key store maintenance" });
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
          deviceName: body.deviceName || "Chatty Android",
          publicKey: body.publicKey,
          keyVersion: 1,
          isRevoked: false,
        };
        list.push(rec);
        serverDevices.set(uid, list);
        return send(201, { success: true, data: rec });
      }

      return send(404, { success: false, message: `Unhandled ${req.method} ${url.pathname}` });
    });

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (preloadedModules[request]) return preloadedModules[request];
      if (request === "react-native") return { Platform: { OS: "android" } };
      if (request === "expo-constants") return { default: { expoConfig: {} } };
      if (request === "expo-device") return { isDevice: true };
      if (request === "expo-file-system") return { File: function () {}, Paths: { cache: "/tmp" } };
      if (request === "expo-secure-store") {
        return {
          WHEN_UNLOCKED: "WHEN_UNLOCKED",
          isAvailableAsync: async () => secureStoreAvailable,
          getItemAsync: async (k) => secureStoreMap.get(k) ?? null,
          setItemAsync: async (k, v) => {
            if (!secureStoreAvailable) throw new Error("KeyStore unavailable");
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
        if (expoCryptoThrows) throw expoCryptoThrows;
        return expoCryptoImpl;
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
  });

  beforeEach(async () => {
    secureStoreAvailable = true;
    expoCryptoThrows = null;
    expoCryptoImpl = {
      getRandomValues: (arr) => nodeCrypto.webcrypto.getRandomValues(arr),
      getRandomBytes: (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
    };
    asyncStoreMap.clear();
    secureStoreMap.clear();
    serverUsers.clear();
    serverDevices.clear();
    failKeysPost = false;
    polyfillMod.resetExpoCryptoCacheForTest();
    e2eeManagerMod.mobileE2EEManager.clear();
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

  it("1. reprobeExpoCryptoAndPolyfill recovers when ExpoCrypto is initially missing and then becomes available", () => {
    const fakeGlobal = {};
    expoCryptoThrows = new Error("Cannot find native module 'ExpoCrypto'");

    const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    const origRequire = Module._load;
    try {
      Object.defineProperty(globalThis, "crypto", {
        value: fakeGlobal,
        configurable: true,
        writable: true,
      });
      polyfillMod.resetExpoCryptoCacheForTest();
      polyfillMod.installCryptoPolyfill();
      const diagFail = polyfillMod.getCryptoDiagnostics();
      assert.equal(diagFail.expoCryptoLoaded, false);
      assert.equal(diagFail.nativeModuleMissing, true);
      assert.match(diagFail.failureReason || "", /Cannot find native module 'ExpoCrypto'/);

      assert.throws(
        () => e2eeCryptoMod.assertCryptoReady(),
        (err) => err?.code === "CRYPTO_RUNTIME_UNAVAILABLE" && err?.nativeModuleMissing === true,
      );

      // Now simulate native module becoming available on explicit reprobe (Try again)
      expoCryptoThrows = null;
      e2eeCryptoMod.assertCryptoReady({ reprobe: true });
      const diagOk = polyfillMod.getCryptoDiagnostics();
      assert.equal(diagOk.available, true);
      assert.equal(diagOk.csprngSource, "expo-crypto");
      assert.equal(diagOk.nativeModuleMissing, false);
      assert.equal(diagOk.failureReason, null);
    } finally {
      Module._load = origRequire;
      if (desc) Object.defineProperty(globalThis, "crypto", desc);
      polyfillMod.reprobeExpoCryptoAndPolyfill();
    }
  });

  it("2. fillBytesFromNative copies cleanly into subarrays with non-zero byteOffset and >65536 bytes", () => {
    const seenOffsets = [];
    const mockExpo = {
      getRandomValues: (arr) => {
        seenOffsets.push(arr.byteOffset);
        return nodeCrypto.webcrypto.getRandomValues(arr);
      },
    };
    const backing = new Uint8Array(70000);
    const sub = backing.subarray(17, 68017);
    polyfillMod.polyfillGetRandomValues(sub, mockExpo);

    // Every slice passed to native ExpoCrypto.getRandomValues must have byteOffset === 0
    assert.ok(seenOffsets.length >= 2);
    assert.ok(seenOffsets.every((o) => o === 0));
    assert.ok(sub.some((b) => b !== 0));
    // Guard bytes outside the subarray remained untouched
    assert.equal(backing.slice(0, 17).every((b) => b === 0), true);
  });

  it("3. SecureStore unavailable fails closed with explicit diagnostic and zero AsyncStorage private-key fallback", async () => {
    secureStoreAvailable = false;
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "user-sec-fail", exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "ref",
    });

    const status = await e2eeManagerMod.mobileE2EEManager.init("user-sec-fail");
    assert.equal(status, e2eeManagerMod.E2EE_STATUS.ERROR);
    assert.equal(e2eeManagerMod.mobileE2EEManager.lifecycleState, "error");
    assert.equal(e2eeManagerMod.mobileE2EEManager.lastErrorCode, "E2EE_SECURE_STORAGE_UNAVAILABLE");
    assert.equal(
      e2eeManagerMod.mobileE2EEManager.lastError,
      "Secure key storage is unavailable. Your encryption keys have not been created.",
    );
    // Nothing written to AsyncStorage as fallback
    assert.equal(asyncStoreMap.size, 0);
  });

  it("4. retryInit() recovers cleanly from ERROR_CRYPTO_UNAVAILABLE when native ExpoCrypto throws initially", async () => {
    secureStoreMap.set("chatty_app_device_id", "mob-retry-dev-1");
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "user-retry-1", exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "ref",
    });

    const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    try {
      expoCryptoThrows = new Error("Cannot find native module 'ExpoCrypto'");
      Object.defineProperty(globalThis, "crypto", {
        value: {},
        configurable: true,
        writable: true,
      });
      polyfillMod.reprobeExpoCryptoAndPolyfill();

      const firstStatus = await e2eeManagerMod.mobileE2EEManager.init("user-retry-1");
      assert.equal(firstStatus, e2eeManagerMod.E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
      assert.equal(e2eeManagerMod.mobileE2EEManager.lifecycleState, "error");
      assert.match(
        e2eeManagerMod.mobileE2EEManager.lastError || "",
        /Cannot find native module 'ExpoCrypto'|Secure cryptography is unavailable/,
      );

      // Simulate fixed build / module recovery and tap Try again
      expoCryptoThrows = null;
      const retryStatus = await e2eeManagerMod.mobileE2EEManager.retryInit("user-retry-1");
      assert.equal(retryStatus, e2eeManagerMod.E2EE_STATUS.READY);
      assert.equal(e2eeManagerMod.mobileE2EEManager.lifecycleState, "ready");
      assert.equal(e2eeManagerMod.mobileE2EEManager.cryptoProviderState, "available");
      assert.equal(e2eeManagerMod.mobileE2EEManager.secureStorageState, "available");
      assert.equal(e2eeManagerMod.mobileE2EEManager.localKeyState, "generated");
      assert.equal(e2eeManagerMod.mobileE2EEManager.serverKeyState, "registered");
      assert.ok(e2eeCryptoMod.computeKeyFingerprint(e2eeManagerMod.mobileE2EEManager.me.publicJwk));
    } finally {
      if (desc) Object.defineProperty(globalThis, "crypto", desc);
      polyfillMod.reprobeExpoCryptoAndPolyfill();
    }
  });

  it("5. Backend registration failure surfaces actual error without masking as missing crypto or READY", async () => {
    secureStoreMap.set("chatty_app_device_id", "mob-reg-fail-1");
    failKeysPost = true;
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "user-reg-fail", exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "ref",
    });

    const status = await e2eeManagerMod.mobileE2EEManager.init("user-reg-fail");
    assert.equal(status, e2eeManagerMod.E2EE_STATUS.ERROR);
    assert.notEqual(status, e2eeManagerMod.E2EE_STATUS.READY);
    assert.notEqual(status, e2eeManagerMod.E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
    assert.equal(e2eeManagerMod.mobileE2EEManager.lastError, "Backend key store maintenance");
  });

  it("6. Web-created account logs into Android -> RESTORE_REQUIRED -> restores & registers Android device without overwriting Web device", async () => {
    const webPair = e2eeCryptoMod.generateP256KeyPair();
    const recovery = "ABCDEF12-34567890-ABCDEF12-34567890";
    const backup = e2eeCryptoMod.encryptPrivateKeyBackup(webPair.privateJwk, recovery);

    serverUsers.set("user-web-first", {
      publicKey: webPair.publicJwk,
      encryptedPrivateKey: backup.serialized,
      backupVersion: 1,
    });
    serverDevices.set("user-web-first", [
      { deviceId: "web-chrome-1", deviceName: "Chatty Web", publicKey: webPair.publicJwk, keyVersion: 1, isRevoked: false },
    ]);

    secureStoreMap.set("chatty_app_device_id", "android-pixel-1");
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "user-web-first", exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "ref",
    });

    const initialStatus = await e2eeManagerMod.mobileE2EEManager.init("user-web-first");
    assert.equal(initialStatus, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);

    const restoredStatus = await e2eeManagerMod.mobileE2EEManager.restoreIdentity(recovery);
    assert.equal(restoredStatus, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeManagerMod.mobileE2EEManager.lifecycleState, "ready");
    assert.equal(e2eeManagerMod.mobileE2EEManager.localKeyState, "restored");
    assert.equal(e2eeManagerMod.mobileE2EEManager.serverKeyState, "registered");

    // Both Web device and Android device exist side by side on the server
    const actualAndroidDeviceId = await e2eeDeviceMod.getDeviceId();
    const devices = serverDevices.get("user-web-first");
    assert.equal(devices.length, 2);
    assert.ok(devices.find((d) => d.deviceId === "web-chrome-1"));
    assert.ok(devices.find((d) => d.deviceId === actualAndroidDeviceId));
  });

  it("7. Direct globalThis.expo.modules.ExpoCrypto fallback works even if expo-crypto barrel throws on ExpoCryptoAES", () => {
    const prevExpo = globalThis.expo;
    const prevCryptoDesc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    try {
      expoCryptoThrows = new Error("Cannot find native module 'ExpoCryptoAES'");
      globalThis.expo = {
        modules: {
          ExpoCrypto: {
            getRandomValues: (arr) => nodeCrypto.webcrypto.getRandomValues(arr),
          },
        },
      };
      Object.defineProperty(globalThis, "crypto", {
        value: {},
        configurable: true,
        writable: true,
      });
      polyfillMod.reprobeExpoCryptoAndPolyfill();
      e2eeCryptoMod.assertCryptoReady({ reprobe: true });
      const diag = polyfillMod.getCryptoDiagnostics();
      assert.equal(diag.available, true);
      assert.equal(diag.csprngSource, "expo-crypto");
      assert.equal(diag.expoCryptoNativePresent, true);
    } finally {
      expoCryptoThrows = null;
      if (prevExpo === undefined) delete globalThis.expo;
      else globalThis.expo = prevExpo;
      if (prevCryptoDesc) Object.defineProperty(globalThis, "crypto", prevCryptoDesc);
      polyfillMod.reprobeExpoCryptoAndPolyfill();
    }
  });

  it("8. verifyIdentityKeyUsable validates ECDH+HKDF+AES-GCM operations and rejects invalid keys", () => {
    const validPair = e2eeCryptoMod.generateP256KeyPair();
    assert.equal(
      e2eeCryptoMod.verifyIdentityKeyUsable(validPair.privateJwk, validPair.publicJwk),
      true,
    );
    const otherPair = e2eeCryptoMod.generateP256KeyPair();
    assert.equal(
      e2eeCryptoMod.verifyIdentityKeyUsable(validPair.privateJwk, otherPair.publicJwk),
      false,
    );
    assert.equal(
      e2eeCryptoMod.verifyIdentityKeyUsable({ ...validPair.privateJwk, d: "AAAA" }, validPair.publicJwk),
      false,
    );
  });

  it("9. Server public-key verification failure prevents READY and sets serverKeyState='verification_failed'", async () => {
    const wrongPubPair = e2eeCryptoMod.generateP256KeyPair();
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "user-srv-mismatch", exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "ref",
    });

    // Intercept server getUserPublicKey response to simulate server returning mismatched key
    const origListeners = server.listeners("request");
    const wrappedHandler = (req, res) => {
      if (req.method === "GET" && req.url === "/api/v1/messages/e2ee/public-key/user-srv-mismatch") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, data: { userId: "user-srv-mismatch", publicKey: wrongPubPair.publicJwk } }));
        return;
      }
      origListeners[0](req, res);
    };
    server.removeAllListeners("request");
    server.on("request", wrappedHandler);

    try {
      const status = await e2eeManagerMod.mobileE2EEManager.init("user-srv-mismatch");
      assert.equal(status, e2eeManagerMod.E2EE_STATUS.ERROR);
      assert.equal(e2eeManagerMod.mobileE2EEManager.serverKeyState, "verification_failed");
      assert.match(
        e2eeManagerMod.mobileE2EEManager.lastError || "",
        /SERVER_KEY_VERIFICATION_FAILED|mismatch/i,
      );
    } finally {
      server.removeAllListeners("request");
      for (const l of origListeners) server.on("request", l);
    }
  });
});
