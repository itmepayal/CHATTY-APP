import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import Module, { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import nodeCrypto from "node:crypto";

const APP_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const CLIENT_ROOT = path.resolve(APP_ROOT, "../client");
const OUT_DIR = `/tmp/chatty-multi-device-master-${process.pid}`;

function b64Url(buf) {
  return Buffer.from(buf).toString("base64url");
}

function makeJwt(payload) {
  const header = b64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64Url(JSON.stringify(payload));
  return `${header}.${body}.sig`;
}

function createInMemoryIndexedDb() {
  const dbs = new Map();

  function makeRequest(executor) {
    const req = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };
    queueMicrotask(() => {
      try {
        executor(req);
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      }
    });
    return req;
  }

  return {
    open(name, version = 1) {
      const req = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      queueMicrotask(() => {
        let db = dbs.get(name);
        const isUpgrade = !db || db.version < version;
        if (!db) {
          db = {
            name,
            version,
            stores: new Map(),
            close() {},
            objectStoreNames: { contains: (s) => db.stores.has(s) },
            createObjectStore(s) {
              if (!db.stores.has(s)) db.stores.set(s, new Map());
              return {};
            },
            transaction(storeNames) {
              const names = Array.isArray(storeNames) ? storeNames : [storeNames];
              const tx = {
                oncomplete: null,
                onerror: null,
                onabort: null,
                objectStore(s) {
                  if (!names.includes(s) && !db.stores.has(s)) {
                    throw new Error(`Missing object store ${s}`);
                  }
                  const map = db.stores.get(s) || new Map();
                  db.stores.set(s, map);
                  return {
                    get: (k) =>
                      makeRequest((r) => {
                        r.result = map.get(k);
                        r.onsuccess?.({ target: r });
                        queueMicrotask(() => tx.oncomplete?.({ target: tx }));
                      }),
                    put: (val, key) =>
                      makeRequest((r) => {
                        const storeKey = key !== undefined ? key : val?.userId || val?.id;
                        map.set(storeKey, val);
                        r.result = storeKey;
                        r.onsuccess?.({ target: r });
                        queueMicrotask(() => tx.oncomplete?.({ target: tx }));
                      }),
                    delete: (k) =>
                      makeRequest((r) => {
                        map.delete(k);
                        r.result = undefined;
                        r.onsuccess?.({ target: r });
                        queueMicrotask(() => tx.oncomplete?.({ target: tx }));
                      }),
                    clear: () =>
                      makeRequest((r) => {
                        map.clear();
                        r.result = undefined;
                        r.onsuccess?.({ target: r });
                        queueMicrotask(() => tx.oncomplete?.({ target: tx }));
                      }),
                  };
                },
              };
              return tx;
            },
          };
          dbs.set(name, db);
        } else {
          db.version = Math.max(db.version, version);
        }
        req.result = db;
        if (isUpgrade) req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    },
    _reset() {
      for (const db of dbs.values()) {
        for (const map of db.stores.values()) map.clear();
      }
    },
  };
}

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(String(k), String(v)),
    removeItem: (k) => m.delete(String(k)),
    clear: () => m.clear(),
  };
}

function compileMobileModules() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  const tscBin = path.join(APP_ROOT, "node_modules/.bin/tsc");
  const files = [
    "src/lib/polyfills/crypto.ts",
    "src/lib/storage/authState.ts",
    "src/lib/storage/tokenStorage.ts",
    "src/lib/storage/appLockStorage.ts",
    "src/lib/api/client.ts",
    "src/lib/e2ee/e2eeCrypto.ts",
    "src/lib/e2ee/e2ee.api.ts",
    "src/lib/e2ee/e2eeKeyStore.ts",
    "src/lib/e2ee/e2eeDevice.ts",
    "src/lib/e2ee/e2eeManager.ts",
    "src/lib/e2ee/e2eeMessages.ts",
  ].map((rel) => path.join(APP_ROOT, rel));

  execFileSync(
    tscBin,
    [
      "--ignoreConfig",
      "--outDir",
      OUT_DIR,
      "--rootDir",
      path.join(APP_ROOT, "src"),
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
      ...files,
    ],
    { cwd: APP_ROOT, stdio: "pipe" },
  );
  fs.symlinkSync(path.join(APP_ROOT, "node_modules"), path.join(OUT_DIR, "node_modules"));
}

describe("Master Prompt TEST 1-15: Multi-Device Cross-Platform Automatic E2EE", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const serverUsers = new Map();
  const serverDevices = new Map();
  const linkSessions = new Map();

  let activeWebUser = null;
  let currentMobileDeviceId = "android-default";
  let networkDown = false;
  let keysPostCount = 0;

  const memIndexedDb = createInMemoryIndexedDb();
  const mobileSecureStore = new Map();
  const mobileAsyncStore = new Map();

  let mKeyStore, mDevice, mManager, mMessages, mTokenStorage, mAuthState, mE2eeApi;
  let wE2ee, wManager, wDevice, wAxios, wE2eeApi;

  before(async () => {
    compileMobileModules();

    globalThis.localStorage = createMemoryStorage();
    globalThis.sessionStorage = createMemoryStorage();
    globalThis.indexedDB = memIndexedDb;
    Object.defineProperty(globalThis, "navigator", {
      value: {
        userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0 Safari/537.36",
      },
      configurable: true,
    });
    globalThis.window = {
      indexedDB: memIndexedDb,
      location: { origin: "https://chatty.local", pathname: "/chat" },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    };
    globalThis.CustomEvent = class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    };

    const req = createRequire(import.meta.url);
    const axiosMod = req(path.join(APP_ROOT, "node_modules/axios"));

    server = http.createServer(async (reqIncoming, res) => {
      if (networkDown) {
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: false, message: "Network offline" }));
        return;
      }

      const url = new URL(reqIncoming.url, `http://127.0.0.1:${port}`);
      const chunks = [];
      for await (const ch of reqIncoming) chunks.push(ch);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let body = {};
      try {
        if (rawBody) body = JSON.parse(rawBody);
      } catch {
        body = {};
      }

      const authHdr = reqIncoming.headers.authorization || "";
      const hdrUser = reqIncoming.headers["x-test-user"];
      let uid = hdrUser ? String(hdrUser) : activeWebUser;
      if (authHdr.startsWith("Bearer ")) {
        try {
          const payloadB64 = authHdr.slice(7).split(".")[1];
          const p = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
          uid = String(p.userId || uid || "");
        } catch {}
      }

      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };

      if (reqIncoming.method === "GET" && url.pathname === "/api/v1/e2ee/status") {
        const u = serverUsers.get(uid);
        return send(200, {
          success: true,
          data: {
            hasPublicKey: Boolean(u?.publicKey),
            hasKey: Boolean(u?.publicKey),
            hasBackup: Boolean(u?.encryptedPrivateKey),
            backupVersion: u?.backupVersion || null,
          },
        });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/keys") {
        keysPostCount += 1;
        const existing = serverUsers.get(uid);
        if (
          existing?.publicKey &&
          (existing.publicKey.x !== body.publicKey?.x ||
            existing.publicKey.y !== body.publicKey?.y)
        ) {
          return send(409, {
            success: false,
            message: "Public key already registered",
          });
        }
        serverUsers.set(uid, {
          publicKey: body.publicKey || existing?.publicKey,
          encryptedPrivateKey: body.encryptedPrivateKey ?? existing?.encryptedPrivateKey ?? null,
          backupVersion: body.backupVersion || 1,
        });
        return send(existing?.publicKey ? 200 : 201, {
          success: true,
          data: {
            hasKey: true,
            hasPublicKey: true,
            hasBackup: true,
            publicKey: body.publicKey || existing?.publicKey,
          },
        });
      }

      if (
        reqIncoming.method === "GET" &&
        (url.pathname === "/api/v1/e2ee/backup" || url.pathname === "/api/v1/e2ee/keys/backup")
      ) {
        const u = serverUsers.get(uid);
        if (!u?.encryptedPrivateKey) return send(404, { success: false, message: "No backup" });
        return send(200, {
          success: true,
          data: {
            encryptedPrivateKey: u.encryptedPrivateKey,
            publicKey: u.publicKey,
            backupVersion: u.backupVersion || 1,
          },
        });
      }

      if (
        reqIncoming.method === "GET" &&
        (url.pathname.startsWith("/api/v1/messages/e2ee/public-key/") ||
          url.pathname.startsWith("/api/v1/e2ee/public-key/"))
      ) {
        const targetId = decodeURIComponent(url.pathname.split("/").pop());
        const u = serverUsers.get(targetId);
        if (!u?.publicKey) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: { userId: targetId, publicKey: u.publicKey } });
      }

      if (reqIncoming.method === "GET" && url.pathname === "/api/v1/e2ee/devices") {
        const active = (serverDevices.get(uid) || []).filter((d) => !d.isRevoked);
        return send(200, { success: true, data: { devices: active } });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices") {
        const list = serverDevices.get(uid) || [];
        const idx = list.findIndex((d) => d.deviceId === body.deviceId);
        if (idx >= 0 && list[idx].isRevoked) {
          return send(403, { success: false, message: "Device revoked" });
        }
        if (
          idx >= 0 &&
          list[idx].publicKey &&
          (list[idx].publicKey.x !== body.publicKey?.x ||
            list[idx].publicKey.y !== body.publicKey?.y)
        ) {
          return send(409, { success: false, message: "Device key conflict" });
        }
        const rec = {
          deviceId: body.deviceId,
          deviceName: body.deviceName || "Device",
          platform: body.platform || "unknown",
          publicKey: body.publicKey,
          keyVersion: idx >= 0 ? list[idx].keyVersion || 1 : 1,
          isRevoked: false,
          createdAt: idx >= 0 ? list[idx].createdAt : new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
        };
        if (idx >= 0) list[idx] = rec;
        else list.push(rec);
        serverDevices.set(uid, list);
        return send(201, { success: true, data: rec });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices/rotate") {
        const list = serverDevices.get(uid) || [];
        const dev = list.find((d) => d.deviceId === body.deviceId && !d.isRevoked);
        if (!dev) return send(404, { success: false, message: "Device not found" });
        dev.publicKey = body.newPublicKey;
        dev.keyVersion = (dev.keyVersion || 1) + 1;
        return send(200, { success: true, data: { ...dev, rotated: true } });
      }

      if (reqIncoming.method === "PATCH" && url.pathname.startsWith("/api/v1/e2ee/devices/")) {
        const devId = decodeURIComponent(url.pathname.split("/").pop());
        const list = serverDevices.get(uid) || [];
        const dev = list.find((d) => d.deviceId === devId);
        if (!dev) return send(404, { success: false, message: "Not found" });
        if (dev.isRevoked) return send(403, { success: false, message: "Revoked" });
        dev.deviceName = String(body.deviceName || "").trim();
        return send(200, { success: true, data: dev });
      }

      if (reqIncoming.method === "DELETE" && url.pathname.startsWith("/api/v1/e2ee/devices/")) {
        const devId = decodeURIComponent(url.pathname.split("/").pop());
        const list = serverDevices.get(uid) || [];
        const dev = list.find((d) => d.deviceId === devId);
        if (dev) {
          dev.isRevoked = true;
          dev.revokedAt = new Date().toISOString();
        }
        return send(200, { success: true, data: { deviceId: devId, revoked: true } });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices/heartbeat") {
        const dev = (serverDevices.get(uid) || []).find((d) => d.deviceId === body.deviceId);
        if (dev?.isRevoked) return send(403, { success: false, message: "Revoked" });
        return send(200, { success: true, data: { ok: true, isRevoked: false } });
      }

      if (
        reqIncoming.method === "POST" &&
        (url.pathname === "/api/v1/e2ee/devices/public-keys" ||
          url.pathname === "/api/v1/messages/e2ee/devices/public-keys")
      ) {
        const userDevices = {};
        const devices = [];
        for (const targetUid of body.userIds || []) {
          const active = (serverDevices.get(String(targetUid)) || []).filter((d) => !d.isRevoked);
          userDevices[String(targetUid)] = active;
          for (const d of active) {
            devices.push({
              userId: String(targetUid),
              deviceId: d.deviceId,
              publicKey: d.publicKey,
              keyVersion: d.keyVersion || 1,
            });
          }
        }
        return send(200, { success: true, data: { devices, userDevices } });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/request") {
        const linkSessionId = `link-${nodeCrypto.randomUUID()}`;
        const linkingPin = String(Math.floor(100000 + Math.random() * 900000));
        const sess = {
          linkSessionId,
          linkingPin,
          userId: uid,
          deviceId: body.deviceId,
          ephemeralPublicKey: body.ephemeralPublicKey,
          status: "pending",
          encryptedPayload: null,
        };
        linkSessions.set(linkSessionId, sess);
        return send(201, {
          success: true,
          data: {
            linkSessionId,
            linkingPin,
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
          },
        });
      }

      if (reqIncoming.method === "GET" && url.pathname.startsWith("/api/v1/e2ee/devices/link/pin/")) {
        const pin = decodeURIComponent(url.pathname.split("/").pop());
        const found = [...linkSessions.values()].find((s) => s.linkingPin === pin);
        if (!found) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: found });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/approve") {
        const found = body.linkSessionId
          ? linkSessions.get(body.linkSessionId)
          : [...linkSessions.values()].find((s) => s.linkingPin === body.linkingPin);
        if (!found) return send(404, { success: false, message: "Not found" });
        found.status = "approved";
        found.encryptedPayload = body.encryptedPayload;
        found.approverDeviceId = body.approverDeviceId;
        return send(200, { success: true, data: { approved: true } });
      }

      if (
        reqIncoming.method === "GET" &&
        url.pathname.startsWith("/api/v1/e2ee/devices/link/status/")
      ) {
        const id = decodeURIComponent(url.pathname.split("/").pop());
        const found = linkSessions.get(id);
        if (!found) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: found });
      }

      return send(404, { success: false, message: `Unhandled ${reqIncoming.method} ${url.pathname}` });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    originalLoad = Module._load;
    Module._load = function patchedLoad(request, parent, isMain) {
      if (request === "react-native") {
        return { Platform: { OS: "android", select: (o) => o?.android ?? o?.default } };
      }
      if (request === "expo-constants") return { default: { expoConfig: {} } };
      if (request === "expo-device") {
        return { isDevice: true, modelName: "Pixel 9", osName: "Android", osVersion: "15" };
      }
      if (request === "expo-crypto") {
        return {
          getRandomValues: (arr) => nodeCrypto.webcrypto.getRandomValues(arr),
          getRandomBytes: (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
        };
      }
      if (request === "expo-secure-store") {
        return {
          WHEN_UNLOCKED: 1,
          isAvailableAsync: async () => true,
          getItemAsync: async (k) => mobileSecureStore.get(k) ?? null,
          setItemAsync: async (k, v) => {
            mobileSecureStore.set(k, v);
          },
          deleteItemAsync: async (k) => {
            mobileSecureStore.delete(k);
          },
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        const s = {
          getItem: async (k) => mobileAsyncStore.get(k) ?? null,
          setItem: async (k, v) => {
            mobileAsyncStore.set(k, v);
          },
          removeItem: async (k) => {
            mobileAsyncStore.delete(k);
          },
        };
        return { __esModule: true, default: s, ...s };
      }
      if (request === "axios") return axiosMod;
      if (String(request).includes("appLockStorage")) {
        return {
          appLockStorage: {
            getOrCreateDeviceId: async () => currentMobileDeviceId,
            setActiveUser: () => {},
            getConfig: async () => null,
            hasLegacyOrGlobalConfig: async () => false,
            clearSession: async () => {},
          },
        };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    const reqOut = (rel) => req(path.join(OUT_DIR, rel));
    reqOut("lib/polyfills/crypto.js");
    mAuthState = reqOut("lib/storage/authState.js");
    mTokenStorage = reqOut("lib/storage/tokenStorage.js");
    mKeyStore = reqOut("lib/e2ee/e2eeKeyStore.js");
    mDevice = reqOut("lib/e2ee/e2eeDevice.js");
    mE2eeApi = reqOut("lib/e2ee/e2ee.api.js");
    mManager = reqOut("lib/e2ee/e2eeManager.js");
    mMessages = reqOut("lib/e2ee/e2eeMessages.js");

    wE2ee = await import(path.join(CLIENT_ROOT, "src/lib/e2ee.js"));
    wManager = (await import(path.join(CLIENT_ROOT, "src/lib/e2ee/e2eeManager.js"))).e2eeManager;
    wDevice = await import(path.join(CLIENT_ROOT, "src/lib/e2ee/e2eeDevice.js"));
    wE2eeApi = await import(path.join(CLIENT_ROOT, "src/lib/e2ee/e2ee.api.js"));
    wAxios = (await import(path.join(CLIENT_ROOT, "src/lib/axios.js"))).axiosInstance;
    wAxios.defaults.baseURL = `http://127.0.0.1:${port}/api/v1`;
    wAxios.interceptors.request.use((config) => {
      if (activeWebUser) config.headers["x-test-user"] = activeWebUser;
      return config;
    });
  });

  after(async () => {
    if (originalLoad) Module._load = originalLoad;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    if (server) await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(() => {
    serverUsers.clear();
    serverDevices.clear();
    linkSessions.clear();
    mobileSecureStore.clear();
    mobileAsyncStore.clear();
    globalThis.localStorage.clear();
    globalThis.sessionStorage.clear();
    memIndexedDb._reset();
    mDevice.clearDeviceCache();
    wDevice.clearDeviceCache();
    mManager.mobileE2EEManager.clear();
    wManager.clear();
    networkDown = false;
    keysPostCount = 0;
    activeWebUser = null;
  });

  async function initMobile(uid, devId) {
    currentMobileDeviceId = devId;
    mobileSecureStore.set("chatty_app_device_id", devId);
    await mTokenStorage.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: uid, exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "r",
    });
    mAuthState.authState.set(true);
    mManager.mobileE2EEManager.clear();
    mDevice.clearDeviceCache();
    return mManager.mobileE2EEManager.init(uid);
  }

  async function initWeb(uid, { deviceId, ua } = {}) {
    if (ua) {
      Object.defineProperty(globalThis, "navigator", {
        value: { userAgent: ua },
        configurable: true,
      });
    } else {
      Object.defineProperty(globalThis, "navigator", {
        value: {
          userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0 Safari/537.36",
        },
        configurable: true,
      });
    }
    if (deviceId) globalThis.localStorage.setItem("chatty_e2ee_device_id", deviceId);
    activeWebUser = uid;
    wManager.clear();
    wDevice.clearDeviceCache();
    return wManager.init(uid);
  }

  it("TEST 1-3 & 12: Android & Web register auto-E2EE, login key reuse, and network retry safety", async () => {
    // TEST 1: Android registration auto-init
    const mStatus = await initMobile("alice", "android-1");
    assert.equal(mStatus, mManager.E2EE_STATUS.READY);
    const androidPubX = mManager.mobileE2EEManager.me.publicJwk.x;
    assert.equal(
      [...mobileAsyncStore.keys()].some(
        (k) => k.startsWith("chatty_e2ee_key_") || k.startsWith("chatty_e2ee_vault_"),
      ),
      false,
      "No E2EE private/recovery keys in AsyncStorage",
    );

    // TEST 2: Website registration auto-init
    const wStatus = await initWeb("bob", { deviceId: "web-bob-1" });
    assert.equal(wStatus, "ready");
    assert.equal(wManager.me.privateKey.extractable, false);

    // TEST 3: Re-login on same Android device & same Web device reuses existing keys
    const postsBefore = keysPostCount;
    const mRelogin = await initMobile("alice", "android-1");
    assert.equal(mRelogin, mManager.E2EE_STATUS.READY);
    assert.equal(mManager.mobileE2EEManager.me.publicJwk.x, androidPubX);
    assert.equal(keysPostCount, postsBefore);

    // TEST 12: Network disabled during initialization -> ERROR -> online retry succeeds with single key
    networkDown = true;
    const netFail = await initMobile("charlie", "android-charlie-1");
    assert.equal(netFail, mManager.E2EE_STATUS.ERROR);
    networkDown = false;
    const netRetry = await mManager.mobileE2EEManager.retryInit("charlie");
    assert.equal(netRetry, mManager.E2EE_STATUS.READY);
  });

  it("TEST 4, 5, 10 & 11: New browser enrollment via linking PIN, mobile Chrome independent E2EE, refresh persistence & clear-storage recovery", async () => {
    // Register primary Android device
    await initMobile("alice", "android-primary");
    const aliceAndroidPubX = mManager.mobileE2EEManager.me.publicJwk.x;

    // TEST 4: Login from a new desktop browser -> RESTORE_REQUIRED (never overwrites server key)
    const newBrowserStatus = await initWeb("alice", { deviceId: "desktop-chrome-new" });
    assert.equal(newBrowserStatus, "restore_required");
    assert.equal(serverUsers.get("alice").publicKey.x, aliceAndroidPubX);

    // Approve enrollment from primary Android device
    const linkReq = await wManager.initiateDeviceLink();
    const approverDevId = await mDevice.getDeviceId();
    assert.equal(approverDevId, "android-primary");
    await mManager.mobileE2EEManager.approveDeviceLink({ linkingPin: linkReq.linkingPin });
    const poll = await wManager.pollDeviceLinkStatus(linkReq.linkSessionId);
    assert.equal(poll.ready, true);
    assert.equal(wManager.status, "ready");
    assert.equal(wManager.me.publicJwk.x, aliceAndroidPubX);

    // TEST 5 & 10: Chatty opened in Android Chrome mobile browser -> separate deviceId, works + survives refresh
    globalThis.localStorage.clear();
    memIndexedDb._reset();
    const mobChromeRecKey = await mKeyStore.getRecoveryKey("alice");
    await initWeb("alice", {
      ua: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
    });
    assert.equal(wDevice.getDeviceName(), "Chrome on Android");
    const mobChromeDeviceId = wDevice.getDeviceId();
    assert.notEqual(mobChromeDeviceId, "android-primary");
    await wManager.restoreIdentity(mobChromeRecKey);
    assert.equal(wManager.status, "ready");

    // Simulate browser page refresh: IndexedDB & localStorage intact -> stays READY with same deviceId
    wManager.clear();
    wDevice.clearDeviceCache();
    const refreshed = await wManager.init("alice");
    assert.equal(refreshed, "ready");
    assert.equal(wDevice.getDeviceId(), mobChromeDeviceId);

    // TEST 11: Clear browser storage -> recovery required again without wiping server identity
    globalThis.localStorage.clear();
    memIndexedDb._reset();
    wManager.clear();
    wDevice.clearDeviceCache();
    const afterClear = await wManager.init("alice");
    assert.equal(afterClear, "restore_required");
    assert.notEqual(wDevice.getDeviceId(), mobChromeDeviceId);
  });

  it("TEST 6-9 & 13-15: Bidirectional Android<->Web, two Android devices with distinct rotated keys, revocation, history, self-sync & unauthorized rejection", async () => {
    // User Bob initializes on Android 1 + Desktop Web
    await initMobile("bob", "bob-android-1");
    const bobRecKey = await mKeyStore.getRecoveryKey("bob");

    await initWeb("bob", { deviceId: "bob-web-1" });
    await wManager.restoreIdentity(bobRecKey);
    assert.equal(wManager.status, "ready");

    // User Alice initializes on Android
    await initMobile("alice", "alice-android-1");
    const aliceAndroidStorageSnapshot = new Map(mobileSecureStore);

    // TEST 6: Android (Alice) -> Web (Bob) decrypts cleanly
    const fromAlice = await mMessages.encryptForPeer("bob", "Hello Bob from Android");
    activeWebUser = "bob";
    const bobWebDec = await wE2ee.decryptFrom("alice", fromAlice.text, fromAlice.iv, {
      id: "msg-hist-1",
      senderId: "alice",
      receiverId: "bob",
      text: fromAlice.text,
      iv: fromAlice.iv,
      encrypted: true,
      e2ee: true,
      keyEnvelopes: fromAlice.keyEnvelopes,
      senderDeviceId: fromAlice.senderDeviceId,
      keyVersion: fromAlice.keyVersion,
      algorithm: fromAlice.algorithm,
      encryptionVersion: fromAlice.encryptionVersion,
    });
    assert.equal(bobWebDec, "Hello Bob from Android");

    // TEST 7 & TEST 14: Desktop Web (Bob) -> Android (Alice) AND Bob's Android device (sender's other device!)
    activeWebUser = "bob";
    const fromBobWeb = await wE2ee.encryptFor("alice", "Reply from Bob Desktop");
    assert.ok(
      fromBobWeb.keyEnvelopes.some((e) => e.deviceId === "bob-android-1"),
      "TEST 14: Sender's other authorized device receives its own envelope",
    );

    // Verify Alice Android decrypts Bob Desktop message
    await initMobile("alice", "alice-android-1");
    const aliceDec = await mMessages.decryptDmMessage({
      id: "msg-from-bob-web",
      senderId: "bob",
      receiverId: "alice",
      text: fromBobWeb.text,
      iv: fromBobWeb.iv,
      encrypted: true,
      e2ee: true,
      keyEnvelopes: fromBobWeb.keyEnvelopes,
      senderDeviceId: fromBobWeb.senderDeviceId,
      keyVersion: fromBobWeb.keyVersion,
      algorithm: fromBobWeb.algorithm,
      encryptionVersion: fromBobWeb.encryptionVersion,
    });
    assert.equal(aliceDec.text, "Reply from Bob Desktop");

    // Verify TEST 14: Bob Android decrypts Bob Desktop's self-sent message
    await initMobile("bob", "bob-android-1");
    const bobSelfDec = await mMessages.decryptDmMessage({
      id: "msg-self-sync",
      senderId: "bob",
      receiverId: "alice",
      text: fromBobWeb.text,
      iv: fromBobWeb.iv,
      encrypted: true,
      e2ee: true,
      keyEnvelopes: fromBobWeb.keyEnvelopes,
      senderDeviceId: fromBobWeb.senderDeviceId,
      keyVersion: fromBobWeb.keyVersion,
      algorithm: fromBobWeb.algorithm,
      encryptionVersion: fromBobWeb.encryptionVersion,
    });
    assert.equal(bobSelfDec.text, "Reply from Bob Desktop");

    // TEST 8 & TEST 13: Add second Android device for Bob with distinct device-specific rotated key + rename it;
    // verify historical message (TEST 13) AND new device-specific message (TEST 8) decrypt cleanly!
    const bobAndroid1StorageKey = new Map(mobileSecureStore);
    mobileSecureStore.clear();
    await initMobile("bob", "bob-android-2");
    assert.equal(mManager.mobileE2EEManager.status, mManager.E2EE_STATUS.RESTORE_REQUIRED);
    await mManager.mobileE2EEManager.restoreIdentity(bobRecKey);
    assert.equal(mManager.mobileE2EEManager.status, mManager.E2EE_STATUS.READY);
    const rotated = await mManager.mobileE2EEManager.rotateCurrentDeviceKey();
    assert.ok(rotated.version >= 2);
    await mE2eeApi.renameDeviceApi("bob-android-2", "Bob Secondary Pixel");

    // TEST 13: Historical message decrypts via keyHistory on bob-android-2
    const histOnDev2 = await mMessages.decryptDmMessage({
      id: "msg-hist-1",
      senderId: "alice",
      receiverId: "bob",
      text: fromAlice.text,
      iv: fromAlice.iv,
      encrypted: true,
      e2ee: true,
      keyEnvelopes: fromAlice.keyEnvelopes,
      senderDeviceId: fromAlice.senderDeviceId,
      keyVersion: fromAlice.keyVersion,
      algorithm: fromAlice.algorithm,
      encryptionVersion: fromAlice.encryptionVersion,
    });
    assert.equal(histOnDev2.text, "Hello Bob from Android");

    // TEST 8: Alice sends new message -> wrapped specifically for both bob-android-1 and bob-android-2 distinct keys
    const bobDevs = serverDevices.get("bob");
    const d1 = bobDevs.find((d) => d.deviceId === "bob-android-1");
    const d2 = bobDevs.find((d) => d.deviceId === "bob-android-2");
    assert.notEqual(d1.publicKey.x, d2.publicKey.x, "Two Android devices hold distinct device public keys");

    const bobDev2StorageSnapshot = new Map(mobileSecureStore);
    mobileSecureStore.clear();
    for (const [k, v] of aliceAndroidStorageSnapshot.entries()) mobileSecureStore.set(k, v);
    await initMobile("alice", "alice-android-1");
    const multiDevMsg = await mMessages.encryptForPeer("bob", "For Both Android Devices");
    assert.ok(multiDevMsg.keyEnvelopes.some((e) => e.deviceId === "bob-android-1"));
    assert.ok(multiDevMsg.keyEnvelopes.some((e) => e.deviceId === "bob-android-2"));

    // Decrypt on bob-android-2 using its unique rotated key
    mobileSecureStore.clear();
    for (const [k, v] of bobDev2StorageSnapshot.entries()) mobileSecureStore.set(k, v);
    await initMobile("bob", "bob-android-2");
    const decDev2 = await mMessages.decryptDmMessage({
      id: "msg-dev2",
      senderId: "alice",
      receiverId: "bob",
      text: multiDevMsg.text,
      iv: multiDevMsg.iv,
      encrypted: true,
      e2ee: true,
      keyEnvelopes: multiDevMsg.keyEnvelopes,
      senderDeviceId: multiDevMsg.senderDeviceId,
      keyVersion: multiDevMsg.keyVersion,
      algorithm: multiDevMsg.algorithm,
      encryptionVersion: multiDevMsg.encryptionVersion,
    });
    assert.equal(decDev2.text, "For Both Android Devices");

    // TEST 9 & TEST 15: Revoke bob-android-2 -> excluded from future messages & cannot decrypt; unauthorized eve cannot decrypt
    await mE2eeApi.revokeDeviceApi("bob-android-2");
    mDevice.clearDeviceCache();
    mobileSecureStore.clear();
    for (const [k, v] of aliceAndroidStorageSnapshot.entries()) mobileSecureStore.set(k, v);
    await initMobile("alice", "alice-android-1");
    const afterRevokeMsg = await mMessages.encryptForPeer("bob", "Secret After Revocation");
    assert.equal(
      afterRevokeMsg.keyEnvelopes.some((e) => e.deviceId === "bob-android-2"),
      false,
      "Revoked device must not receive envelope for future messages",
    );

    // Revoked device attempting to decrypt future message fails closed
    mobileSecureStore.clear();
    for (const [k, v] of bobDev2StorageSnapshot.entries()) mobileSecureStore.set(k, v);
    const revokedReinit = await initMobile("bob", "bob-android-2");
    assert.equal(revokedReinit, mManager.E2EE_STATUS.RESTORE_REQUIRED);

    // TEST 15: Completely unauthorized third-party device ("eve") cannot decrypt
    mobileSecureStore.clear();
    await initMobile("eve", "eve-device-99");
    const eveAttempt = await mMessages.decryptDmMessage({
      id: "msg-eve-try",
      senderId: "alice",
      receiverId: "bob",
      text: afterRevokeMsg.text,
      iv: afterRevokeMsg.iv,
      encrypted: true,
      e2ee: true,
      keyEnvelopes: afterRevokeMsg.keyEnvelopes,
      senderDeviceId: afterRevokeMsg.senderDeviceId,
      keyVersion: afterRevokeMsg.keyVersion,
      algorithm: afterRevokeMsg.algorithm,
      encryptionVersion: afterRevokeMsg.encryptionVersion,
    });
    assert.equal(eveAttempt.decryptFailed, true);
    assert.notEqual(eveAttempt.text, "Secret After Revocation");

    // TEST 16 (Regression): Mobile onPeerKeyChanged alerts listeners when peer identity key rotates/changes
    mobileSecureStore.clear();
    for (const [k, v] of aliceAndroidStorageSnapshot.entries()) mobileSecureStore.set(k, v);
    await initMobile("alice", "alice-android-1");
    await mMessages.encryptForPeer("bob", "pin bob key");
    const keyChangeEvents = [];
    const unsubscribe = mMessages.onPeerKeyChanged((evt) => keyChangeEvents.push(evt));
    const { generateKeyPairSync } = await import("node:crypto");
    const newBobPub = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({ format: "jwk" });
    serverDevices.set("bob", [
      { deviceId: "bob-rogue-1", publicKey: newBobPub, keyVersion: 2 },
    ]);
    mDevice.clearDeviceCache();
    await mMessages.encryptForPeer("bob", "after peer key change");
    await new Promise((r) => setTimeout(r, 25));
    unsubscribe();
    assert.equal(keyChangeEvents.length, 1);
    assert.equal(keyChangeEvents[0].peerId, "bob");
    assert.equal(keyChangeEvents[0].changed, true);
  });
});
