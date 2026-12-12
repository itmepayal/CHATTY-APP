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
const OUT_DIR = `/tmp/chatty-cross-platform-e2ee-${process.pid}`;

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
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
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
      const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      queueMicrotask(() => {
        let db = dbs.get(name);
        const isUpgrade = !db || db.version < version;
        if (!db) {
          db = {
            name,
            version,
            stores: new Map(),
            close() {},
            objectStoreNames: {
              contains: (s) => db.stores.has(s),
            },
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
        if (isUpgrade) {
          req.onupgradeneeded?.({ target: req });
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
    _reset() {
      for (const db of dbs.values()) {
        for (const map of db.stores.values()) {
          map.clear();
        }
      }
    },
  };
}

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      m.set(String(k), String(v));
    },
    removeItem: (k) => {
      m.delete(String(k));
    },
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
    "src/lib/e2ee/e2eeMedia.ts",
    "src/lib/e2ee/e2eeMessages.ts",
    "src/lib/e2ee/e2eeGroup.ts",
    "src/lib/api/groups.api.ts",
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

describe("Cross-Platform E2EE Protocol v2 Interoperability & Security Suite (Web <-> Mobile)", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;
  let axiosMod;

  let serverUsers = new Map();
  let serverDevices = new Map();
  let serverGroups = new Map();
  let linkSessions = new Map();

  let activeWebUser = null;
  const webStore = new Map();
  const mobileSecureStore = new Map();
  const mobileAsyncStore = new Map();
  const memIndexedDb = createInMemoryIndexedDb();
  const dispatchedEvents = [];

  // Mobile modules
  let mCrypto, mKeyStore, mDevice, mManager, mMessages, mGroup, mTokenStorage, mAuthState;
  // Web modules
  let wE2ee, wManager, wDevice, wAxios, wClearTrusted;

  before(async () => {
    compileMobileModules();

    // Browser globals for real Web E2EE modules running in Node
    globalThis.localStorage = createMemoryStorage();
    globalThis.sessionStorage = createMemoryStorage();
    globalThis.indexedDB = memIndexedDb;
    globalThis.window = {
      indexedDB: memIndexedDb,
      location: { origin: "https://chatty.local", pathname: "/chat" },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: (ev) => dispatchedEvents.push({ type: ev?.type, detail: ev?.detail }),
    };
    globalThis.CustomEvent = class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    };

    const req = createRequire(import.meta.url);
    axiosMod = req(path.join(APP_ROOT, "node_modules/axios"));

    server = http.createServer(async (reqIncoming, res) => {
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

      // Identify caller userId either from Bearer JWT (mobile) or x-test-user header (web)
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

      // E2EE status & keys
      if (reqIncoming.method === "GET" && url.pathname === "/api/v1/e2ee/status") {
        const u = serverUsers.get(uid);
        return send(200, {
          success: true,
          data: {
            hasPublicKey: Boolean(u?.publicKey),
            hasKey: Boolean(u?.publicKey),
            hasBackup: Boolean(u?.encryptedPrivateKey),
            backupVersion: u?.backupVersion || 1,
          },
        });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/keys") {
        const prev = serverUsers.get(uid) || {};
        serverUsers.set(uid, {
          ...prev,
          publicKey: body.publicKey || prev.publicKey,
          encryptedPrivateKey: body.encryptedPrivateKey ?? prev.encryptedPrivateKey ?? null,
          backupVersion: body.backupVersion ?? prev.backupVersion ?? 1,
        });
        return send(200, { success: true, data: { ok: true } });
      }

      if (reqIncoming.method === "GET" && url.pathname === "/api/v1/e2ee/keys/backup") {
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

      if (reqIncoming.method === "GET" && url.pathname.startsWith("/api/v1/messages/e2ee/public-key/")) {
        const targetId = decodeURIComponent(url.pathname.split("/").pop());
        const u = serverUsers.get(targetId);
        if (!u?.publicKey) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: { userId: targetId, publicKey: u.publicKey } });
      }

      if (reqIncoming.method === "GET" && url.pathname === "/api/v1/e2ee/devices") {
        return send(200, { success: true, data: { devices: serverDevices.get(uid) || [] } });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices") {
        const list = serverDevices.get(uid) || [];
        const idx = list.findIndex((d) => d.deviceId === body.deviceId);
        const rec = {
          deviceId: body.deviceId,
          deviceName: body.deviceName || "Device",
          publicKey: body.publicKey,
          keyVersion: idx >= 0 ? list[idx].keyVersion || 1 : 1,
          isRevoked: idx >= 0 ? Boolean(list[idx].isRevoked) : false,
        };
        if (idx >= 0) list[idx] = rec;
        else list.push(rec);
        serverDevices.set(uid, list);
        return send(201, { success: true, data: rec });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices/heartbeat") {
        const list = serverDevices.get(uid) || [];
        const dev = list.find((d) => d.deviceId === body.deviceId);
        if (dev?.isRevoked) return send(403, { success: false, message: "Revoked" });
        return send(200, { success: true, data: { ok: true, isRevoked: false } });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices/public-keys") {
        const userDevices = {};
        const flat = [];
        for (const id of body.userIds || []) {
          const active = (serverDevices.get(String(id)) || []).filter((d) => !d.isRevoked);
          userDevices[String(id)] = active;
          for (const d of active) flat.push({ userId: String(id), ...d });
        }
        return send(200, { success: true, data: { devices: flat, userDevices } });
      }

      // Group keys endpoint
      const grpKeysMatch = url.pathname.match(/^\/api\/v1\/groups\/([^/]+)\/keys$/);
      if (grpKeysMatch) {
        const gid = decodeURIComponent(grpKeysMatch[1]);
        const grp = serverGroups.get(gid) || { latestVersion: 0, keysByVersion: new Map() };
        if (reqIncoming.method === "POST") {
          const entries = Array.isArray(body.keys) ? body.keys : Array.isArray(body.entries) ? body.entries : [];
          const ver = Number(body.version || (grp.latestVersion + 1));
          const wrappedBy = uid;
          const wrapperPublicKey = serverUsers.get(uid)?.publicKey || null;
          grp.latestVersion = Math.max(grp.latestVersion, ver);
          grp.keysByVersion.set(
            ver,
            entries.map((e) => ({
              userId: String(e.userId),
              version: ver,
              wrappedKey: e.wrappedKey,
              iv: e.iv,
              wrappedBy,
              wrapperPublicKey,
            })),
          );
          serverGroups.set(gid, grp);
          return send(200, { success: true, data: { latestVersion: grp.latestVersion } });
        }
        if (reqIncoming.method === "GET") {
          const keys = [];
          for (const [, list] of grp.keysByVersion.entries()) {
            for (const entry of list) {
              if (String(entry.userId) === String(uid)) keys.push(entry);
            }
          }
          return send(200, { success: true, data: { latestVersion: grp.latestVersion, keys } });
        }
      }

      // Device linking endpoints
      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/request") {
        const linkSessionId = `ls-${linkSessions.size + 1}`;
        const linkingPin = String(100000 + linkSessions.size);
        const sess = {
          userId: uid,
          linkSessionId,
          linkingPin,
          ephemeralPublicKey: body.ephemeralPublicKey,
          newDeviceId: body.deviceId,
          status: "pending",
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        };
        linkSessions.set(linkSessionId, sess);
        return send(201, { success: true, data: sess });
      }

      if (reqIncoming.method === "GET" && url.pathname.startsWith("/api/v1/e2ee/devices/link/pin/")) {
        const pin = decodeURIComponent(url.pathname.split("/").pop());
        const sess = [...linkSessions.values()].find((s) => s.linkingPin === pin);
        if (!sess) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: sess });
      }

      if (reqIncoming.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/approve") {
        const sess = body.linkSessionId
          ? linkSessions.get(body.linkSessionId)
          : [...linkSessions.values()].find((s) => s.linkingPin === body.linkingPin);
        if (!sess) return send(404, { success: false, message: "Not found" });
        sess.status = "approved";
        sess.encryptedPayload = body.encryptedPayload;
        sess.approverDeviceId = body.approverDeviceId;
        return send(200, { success: true, data: sess });
      }

      if (reqIncoming.method === "GET" && url.pathname.startsWith("/api/v1/e2ee/devices/link/status/")) {
        const sid = decodeURIComponent(url.pathname.split("/").pop());
        const sess = linkSessions.get(sid);
        if (!sess) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: sess });
      }

      return send(200, { success: true, data: {} });
    });

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;
    process.env.VITE_API_URL = `http://127.0.0.1:${port}/api/v1`;

    // Hook CJS modules for Mobile
    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "axios") return axiosMod;
      if (request === "react-native") return { Platform: { OS: "android" } };
      if (request === "expo-constants") return { default: { expoConfig: {} } };
      if (request === "expo-device") return { isDevice: true };
      if (request === "expo-secure-store") {
        return {
          WHEN_UNLOCKED: "WHEN_UNLOCKED",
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
        return {
          __esModule: true,
          default: {
            getItem: async (k) => mobileAsyncStore.get(k) ?? null,
            setItem: async (k, v) => {
              mobileAsyncStore.set(k, v);
            },
            removeItem: async (k) => {
              mobileAsyncStore.delete(k);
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
    mCrypto = reqOut("./lib/e2ee/e2eeCrypto.js");
    mKeyStore = reqOut("./lib/e2ee/e2eeKeyStore.js");
    mDevice = reqOut("./lib/e2ee/e2eeDevice.js");
    mManager = reqOut("./lib/e2ee/e2eeManager.js");
    mMessages = reqOut("./lib/e2ee/e2eeMessages.js");
    mGroup = reqOut("./lib/e2ee/e2eeGroup.js");
    mTokenStorage = reqOut("./lib/storage/tokenStorage.js");
    mAuthState = reqOut("./lib/storage/authState.js");

    // Import REAL Web E2EE ESM modules
    wAxios = await import(path.join(CLIENT_ROOT, "src/lib/axios.js"));
    wAxios.axiosInstance.defaults.baseURL = `http://127.0.0.1:${port}/api/v1`;
    wAxios.axiosInstance.interceptors.request.use((cfg) => {
      if (activeWebUser) {
        cfg.headers = cfg.headers || {};
        cfg.headers["x-test-user"] = activeWebUser;
      }
      return cfg;
    });
    wE2ee = await import(path.join(CLIENT_ROOT, "src/lib/e2ee.js"));
    const wMgrMod = await import(path.join(CLIENT_ROOT, "src/lib/e2ee/e2eeManager.js"));
    const wDevMod = await import(path.join(CLIENT_ROOT, "src/lib/e2ee/e2eeDevice.js"));
    const wKsMod = await import(path.join(CLIENT_ROOT, "src/lib/e2ee/e2eeKeyStore.js"));
    wManager = wMgrMod.e2eeManager;
    wDevice = wDevMod;
    wClearTrusted = wKsMod.clearTrustedPeerCache;
  });

  beforeEach(async () => {
    serverUsers.clear();
    serverDevices.clear();
    serverGroups.clear();
    linkSessions.clear();
    webStore.clear();
    mobileSecureStore.clear();
    mobileAsyncStore.clear();
    memIndexedDb._reset();
    globalThis.localStorage.clear();
    globalThis.sessionStorage.clear();
    dispatchedEvents.length = 0;
    activeWebUser = null;
    wE2ee.clearE2EECache();
    wClearTrusted?.();
    mManager.mobileE2EEManager.clear();
    mDevice.clearDeviceCache();
    mGroup.clearAllGroupKeyCache();
    mMessages.clearFailedDecryptCache();
    await mKeyStore.clearPlaintextCache();
    await mTokenStorage.tokenStorage.clear();
  });

  after(async () => {
    mDevice?.stopDeviceHeartbeat?.();
    Module._load = originalLoad;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  async function initWebUser(uid) {
    activeWebUser = uid;
    wE2ee.clearE2EECache();
    await wE2ee.initE2EE(uid);
    assert.equal(wManager.status, "ready");
    return { userId: uid, deviceId: wDevice.getDeviceId(), publicJwk: wManager.me.publicJwk };
  }

  async function initMobileUser(uid, deviceId = "mob-dev-1") {
    mobileSecureStore.set("chatty_app_device_id", deviceId);
    await mTokenStorage.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: uid, exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "ref",
    });
    mAuthState.authState.set(true);
    mManager.mobileE2EEManager.clear();
    mDevice.clearDeviceCache();
    let status = await mManager.mobileE2EEManager.init(uid);
    if (status === mManager.E2EE_STATUS.NOT_CONFIGURED) {
      await mManager.mobileE2EEManager.setupIdentity("CrossPlatformTestPass123!");
      status = mManager.mobileE2EEManager.status;
    }
    assert.equal(status, mManager.E2EE_STATUS.READY);
    return { userId: uid, deviceId: await mDevice.getDeviceId(), publicJwk: mManager.mobileE2EEManager.me.publicJwk };
  }

  it("1. Web <-> Mobile DM v2: Web->Mobile and Mobile->Web decrypt cleanly with Protocol v2 AAD", async () => {
    await initWebUser("alice-web");
    await initMobileUser("bob-mob", "mob-bob-1");

    // Re-init web user as active caller before encrypting from Alice (Web) -> Bob (Mobile)
    activeWebUser = "alice-web";
    const fromWeb = await wE2ee.encryptFor("bob-mob", "Hello Bob from Web Client! 🔐");
    assert.equal(fromWeb.encryptionVersion, 2);
    assert.equal(fromWeb.algorithm, "ECDH-P256-HKDF-AES-256-GCM-V2");

    const mobReceived = await mMessages.decryptDmMessage(
      {
        id: "m-web-2-mob",
        senderId: "alice-web",
        receiverId: "bob-mob",
        text: fromWeb.text,
        iv: fromWeb.iv,
        encrypted: true,
        e2ee: true,
        encryptionVersion: fromWeb.encryptionVersion,
        algorithm: fromWeb.algorithm,
        senderDeviceId: fromWeb.senderDeviceId,
        keyVersion: fromWeb.keyVersion,
        keyEnvelopes: fromWeb.keyEnvelopes,
      },
      "bob-mob",
      "alice-web",
    );
    assert.equal(mobReceived.decrypted, true);
    assert.equal(mobReceived.text, "Hello Bob from Web Client! 🔐");

    // Mobile -> Web
    const fromMobile = await mMessages.encryptForPeer("alice-web", "Reply from Expo Mobile! 📱");
    assert.equal(fromMobile.encryptionVersion, 2);
    assert.equal(fromMobile.algorithm, "ECDH-P256-HKDF-AES-256-GCM-V2");

    const webDecrypted = await wE2ee.decryptFrom("bob-mob", fromMobile.text, fromMobile.iv, {
      id: "m-mob-2-web",
      senderId: "bob-mob",
      receiverId: "alice-web",
      encryptionVersion: fromMobile.encryptionVersion,
      algorithm: fromMobile.algorithm,
      senderDeviceId: fromMobile.senderDeviceId,
      keyVersion: fromMobile.keyVersion,
      keyEnvelopes: fromMobile.keyEnvelopes,
    });
    assert.equal(webDecrypted, "Reply from Expo Mobile! 📱");
  });

  it("2. Security: Rejects tampered ciphertext, spoofed AAD, downgrade to v1, and legacy v1 still decrypts", async () => {
    await initWebUser("alice-web");
    await initMobileUser("bob-mob", "mob-bob-2");
    activeWebUser = "alice-web";

    const enc = await wE2ee.encryptFor("bob-mob", "Authentic v2 secret");
    const wire = {
      id: "m-tamper-1",
      senderId: "alice-web",
      receiverId: "bob-mob",
      text: enc.text,
      iv: enc.iv,
      encrypted: true,
      e2ee: true,
      encryptionVersion: 2,
      algorithm: "ECDH-P256-HKDF-AES-256-GCM-V2",
      senderDeviceId: enc.senderDeviceId,
      keyVersion: enc.keyVersion,
      keyEnvelopes: enc.keyEnvelopes,
    };

    // 2a. Tampered ciphertext byte fails auth tag
    const rawCt = Buffer.from(wire.text, "base64");
    rawCt[0] ^= 0xff;
    const tamperedRes = await mMessages.decryptDmMessage(
      { ...wire, id: "m-tamper-ct", text: rawCt.toString("base64") },
      "bob-mob",
      "alice-web",
    );
    assert.equal(tamperedRes.decryptFailed, true);

    // 2b. Spoofed senderId fails v2 AAD check
    const spoofedRes = await mMessages.decryptDmMessage(
      { ...wire, id: "m-spoof-sender", senderId: "eve-attacker" },
      "bob-mob",
      "eve-attacker",
    );
    assert.equal(spoofedRes.decryptFailed, true);

    // 2c. Downgrade attempt (stripping v2 header while ciphertext was v2-authenticated) fails
    const downgradedRes = await mMessages.decryptDmMessage(
      {
        ...wire,
        id: "m-downgrade",
        encryptionVersion: 1,
        algorithm: "ECDH-P256-HKDF-AES-256-GCM",
      },
      "bob-mob",
      "alice-web",
    );
    assert.equal(downgradedRes.decryptFailed, true);

    // 2d. Genuine legacy v1 message (encrypted without AAD) still decrypts
    const { subtle } = globalThis.crypto;
    const msgKeyRaw = nodeCrypto.randomBytes(32);
    const msgIv = nodeCrypto.randomBytes(12);
    const msgKey = await subtle.importKey("raw", msgKeyRaw, "AES-GCM", false, ["encrypt"]);
    const legacyCt = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: msgIv }, msgKey, new TextEncoder().encode("Legacy v1 msg")));
    const bobPub = mManager.mobileE2EEManager.me.publicJwk;
    const eph = mCrypto.generateP256KeyPair();
    const wrapKey = mCrypto.deriveSharedAesKey(eph.privateKeyBytes, mCrypto.jwkToPublicPointBytes(bobPub));
    const wrapIv = nodeCrypto.randomBytes(12);
    const wrapped = mCrypto.aesGcmEncrypt(wrapKey, wrapIv, msgKeyRaw);

    const legacyRes = await mMessages.decryptDmMessage(
      {
        id: "m-legacy-v1",
        senderId: "alice-web",
        receiverId: "bob-mob",
        text: Buffer.from(legacyCt).toString("base64"),
        iv: Buffer.from(msgIv).toString("base64"),
        encrypted: true,
        encryptionVersion: 1,
        algorithm: "ECDH-P256-HKDF-AES-256-GCM",
        keyEnvelopes: [
          {
            userId: "bob-mob",
            deviceId: "mob-bob-2",
            wrappedKey: `v2:${Buffer.from(eph.publicKeyRaw).toString("base64")}:${Buffer.from(wrapped).toString("base64")}`,
            iv: Buffer.from(wrapIv).toString("base64"),
            keyVersion: 1,
          },
        ],
      },
      "bob-mob",
      "alice-web",
    );
    assert.equal(legacyRes.decrypted, true);
    assert.equal(legacyRes.text, "Legacy v1 msg");
  });

  it("3. Group Chat E2EE v2 (Web <-> Mobile) + Member Removal Rotation Security", async () => {
    // Charlie gets his own server keypair
    const charliePair = mCrypto.generateP256KeyPair();
    serverUsers.set("charlie", { publicKey: charliePair.publicJwk });

    await initWebUser("alice-web");
    await initMobileUser("bob-mob", "mob-bob-grp");

    // Alice (Web) creates group key v1 for Alice, Bob, Charlie
    activeWebUser = "alice-web";
    const { raw: v1Raw, entries: v1Entries } = await wE2ee.buildGroupKeyEntries(
      ["alice-web", "bob-mob", "charlie"],
      1,
    );
    await wAxios.axiosInstance.post("/groups/grp-1/keys", { version: 1, keys: v1Entries });
    await wE2ee.cacheGroupKeyRaw("grp-1", 1, v1Raw);

    const webGrpMsg = await wE2ee.encryptGroupText("grp-1", "Group v2 secret from Web!");
    assert.equal(webGrpMsg.encryptionVersion, 2);
    assert.equal(webGrpMsg.algorithm, "ECDH-P256-HKDF-AES-256-GCM-V2");

    // Bob (Mobile) loads keys & decrypts Web's group message
    await mGroup.loadGroupKeys("grp-1", { force: true });
    const bobDec = await mGroup.decryptGroupMessage(
      {
        id: "gm-1",
        groupId: "grp-1",
        senderId: "alice-web",
        text: webGrpMsg.text,
        iv: webGrpMsg.iv,
        keyVersion: webGrpMsg.keyVersion,
        encryptionVersion: webGrpMsg.encryptionVersion,
        algorithm: webGrpMsg.algorithm,
        encrypted: true,
      },
      "grp-1",
      "bob-mob",
    );
    assert.equal(bobDec.decrypted, true);
    assert.equal(bobDec.text, "Group v2 secret from Web!");

    // Bob (Mobile) sends group message -> Alice (Web) decrypts
    const mobGrpMsg = await mGroup.encryptGroupText("grp-1", "Mobile group reply!");
    assert.equal(mobGrpMsg.encryptionVersion, 2);
    const aliceDec = await wE2ee.decryptGroupText("grp-1", mobGrpMsg.keyVersion, mobGrpMsg.text, mobGrpMsg.iv, {
      senderId: "bob-mob",
      encryptionVersion: mobGrpMsg.encryptionVersion,
      algorithm: mobGrpMsg.algorithm,
    });
    assert.equal(aliceDec, "Mobile group reply!");

    // Wrong-group / cross-sender AAD replay must fail
    await assert.rejects(() =>
      wE2ee.decryptGroupText("grp-1", mobGrpMsg.keyVersion, mobGrpMsg.text, mobGrpMsg.iv, {
        senderId: "charlie",
        encryptionVersion: 2,
      }),
    );

    // Rotate to v2 EXCLUDING Charlie (removal) -> Charlie's key v1 cannot decrypt v2 message
    activeWebUser = "alice-web";
    const { raw: v2Raw, entries: v2Entries } = await wE2ee.buildGroupKeyEntries(["alice-web", "bob-mob"], 2);
    await wAxios.axiosInstance.post("/groups/grp-1/keys", { version: 2, keys: v2Entries });
    await wE2ee.cacheGroupKeyRaw("grp-1", 2, v2Raw);
    await mGroup.loadGroupKeys("grp-1", { force: true });

    const postRemoveMsg = await wE2ee.encryptGroupText("grp-1", "Post-removal secret");
    assert.equal(postRemoveMsg.keyVersion, 2);
    const mobV2Dec = await mGroup.decryptGroupText("grp-1", 2, postRemoveMsg.text, postRemoveMsg.iv, {
      senderId: "alice-web",
      encryptionVersion: 2,
    });
    assert.equal(mobV2Dec, "Post-removal secret");

    // Attempting to decrypt v2 ciphertext with old v1 key must fail
    assert.throws(() =>
      mCrypto.aesGcmDecrypt(
        v1Raw,
        mCrypto.b64ToBytes(postRemoveMsg.iv),
        mCrypto.b64ToBytes(postRemoveMsg.text),
        mCrypto.buildGroupMessageAad("grp-1", "alice-web", 2),
      ),
    );
  });

  it("4. Cross-Platform Encrypted Media + Integrity Verification (Web <-> Mobile)", async () => {
    await initWebUser("alice-web");
    await initMobileUser("bob-mob", "mob-bob-media");
    activeWebUser = "alice-web";

    const rawBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 99, 255]);
    const encMedia = await wE2ee.encryptMediaFile(rawBytes, {
      mimeType: "image/png",
      fileName: "photo.png",
      kind: "image",
      caption: "Encrypted pic",
    });

    // Server stores opaque encrypted bytes, NOT original bytes
    assert.notDeepEqual(encMedia.encryptedBytes, rawBytes);
    assert.ok(encMedia.metadataString.startsWith("__chatty_media_v2__:"));

    // Encrypt media envelope inside 1:1 E2EE message Web -> Mobile
    const wireEnc = await wE2ee.encryptFor("bob-mob", encMedia.metadataString);
    const bobMsg = await mMessages.decryptDmMessage(
      {
        id: "m-media-1",
        senderId: "alice-web",
        receiverId: "bob-mob",
        text: wireEnc.text,
        iv: wireEnc.iv,
        encrypted: true,
        encryptedMedia: true,
        encryptionVersion: wireEnc.encryptionVersion,
        algorithm: wireEnc.algorithm,
        senderDeviceId: wireEnc.senderDeviceId,
        keyVersion: wireEnc.keyVersion,
        keyEnvelopes: wireEnc.keyEnvelopes,
      },
      "bob-mob",
      "alice-web",
    );
    assert.equal(bobMsg.text, "Encrypted pic");
    assert.ok(bobMsg.encryptedMediaMeta);

    const mobPlainMedia = mCrypto.decryptMediaBytes(encMedia.encryptedBytes, bobMsg.encryptedMediaMeta);
    assert.deepEqual(mobPlainMedia.bytes, rawBytes);
    assert.equal(mobPlainMedia.mimeType, "image/png");
    assert.equal(mobPlainMedia.fileName, "photo.png");

    // Tampered encrypted media blob fails SHA-256 integrity check
    const tamperedBlob = new Uint8Array(encMedia.encryptedBytes);
    tamperedBlob[2] ^= 0xff;
    assert.throws(() => mCrypto.decryptMediaBytes(tamperedBlob, bobMsg.encryptedMediaMeta), /MEDIA_INTEGRITY_FAILED/);

    // Mobile -> Web media encryption
    const mobAudio = Uint8Array.from([10, 20, 30, 40, 50]);
    const mobEncMedia = mCrypto.encryptMediaBytes(mobAudio, {
      mimeType: "audio/mp4",
      fileName: "voice.m4a",
      kind: "voice",
      duration: 4,
      caption: "",
    });
    const parsedMeta = wE2ee.parseMediaEnvelope(mobEncMedia.metadataString);
    const webDecAudio = await wE2ee.decryptMediaBytes(mobEncMedia.encryptedBytes, parsedMeta);
    assert.deepEqual(webDecAudio.bytes, mobAudio);
    assert.equal(webDecAudio.mimeType, "audio/mp4");
  });

  it("5. Cross-Platform Safety Number Parity & Peer Key-Change Detection", async () => {
    const alice = await initWebUser("alice-web");
    const bob = await initMobileUser("bob-mob", "mob-bob-sn");

    const webSafety = await wE2ee.computeSafetyNumber("alice-web", alice.publicJwk, "bob-mob", bob.publicJwk);
    const mobSafety = mCrypto.computeSafetyNumber("bob-mob", bob.publicJwk, "alice-web", alice.publicJwk);

    assert.ok(webSafety && mobSafety);
    assert.equal(webSafety.safetyNumber, mobSafety.safetyNumber);
    assert.equal(webSafety.qrPayload, mobSafety.qrPayload);
    assert.equal(webSafety.blocks.length, 12);
    const reversedWebSafety = await wE2ee.computeSafetyNumber("bob-mob", bob.publicJwk, "alice-web", alice.publicJwk);
    assert.equal(reversedWebSafety.safetyNumber, webSafety.safetyNumber);
    assert.equal(await wDevice.computeKeyFingerprint(alice.publicJwk), mCrypto.computeKeyFingerprint(alice.publicJwk));
    assert.equal(await wE2ee.computeSafetyNumber("alice-web", alice.publicJwk, "bob-mob", { ...bob.publicJwk, x: "invalid" }), null);

    const compactCoordinate = (value) => {
      const bytes = Buffer.from(value, "base64url");
      let start = 0;
      while (start < bytes.length - 1 && bytes[start] === 0) start++;
      return bytes.subarray(start).toString("base64url");
    };
    const normalized = await wE2ee.computeSafetyNumber("alice-web", {
      ...alice.publicJwk, x: compactCoordinate(alice.publicJwk.x), y: compactCoordinate(alice.publicJwk.y),
    }, "bob-mob", bob.publicJwk);
    assert.equal(normalized.safetyNumber, webSafety.safetyNumber);
    const normalizedMobile = mCrypto.computeSafetyNumber("alice-web", {
      ...alice.publicJwk, x: compactCoordinate(alice.publicJwk.x), y: compactCoordinate(alice.publicJwk.y),
    }, "bob-mob", bob.publicJwk);
    assert.equal(normalizedMobile.safetyNumber, webSafety.safetyNumber);
    assert.equal(mCrypto.computeSafetyNumber("alice-web", alice.publicJwk, "bob-mob", { ...bob.publicJwk, y: "bad" }), null);

    // Pin Bob's identity on Web, mark verified, then simulate key rotation/change alert
    const t1 = await wE2ee.verifyPeerIdentityKey("alice-web", "bob-mob", bob.publicJwk);
    assert.equal(t1.status, "pinned");
    await wE2ee.markPeerVerified("alice-web", "bob-mob", bob.publicJwk);
    const t2 = await wE2ee.verifyPeerIdentityKey("alice-web", "bob-mob", bob.publicJwk);
    assert.equal(t2.status, "verified");

    const newPair = mCrypto.generateP256KeyPair();
    const t3 = await wE2ee.verifyPeerIdentityKey("alice-web", "bob-mob", newPair.publicJwk);
    assert.equal(t3.status, "key_changed");
    assert.equal(t3.changed, true);

    await wE2ee.acceptPeerKeyChange("alice-web", "bob-mob", newPair.publicJwk);
    const t4 = await wE2ee.verifyPeerIdentityKey("alice-web", "bob-mob", newPair.publicJwk);
    assert.equal(t4.status, "pinned");
    assert.equal(t4.changed, false);
  });

  it("6. Cross-Platform Device Linking v2 (HKDF-SHA256 + AAD) & History Sync", async () => {
    // 6a. Alice starts on Mobile, links a new Web browser via v2 protocol
    await initMobileUser("alice-link", "alice-mob-primary");
    activeWebUser = "alice-link";

    // Simulate Web initializing on a fresh device (sees server key -> RESTORE_REQUIRED) and calling initiateDeviceLink()
    const webInitStatus = await wE2ee.initE2EE("alice-link");
    assert.equal(webInitStatus, "restore_required");
    const webLinkReq = await wManager.initiateDeviceLink();
    const pin = webLinkReq.linkingPin;

    // Mobile approves link (v2 HKDF + linkVersion: 2 + AAD)
    await mManager.mobileE2EEManager.approveDeviceLink({ linkingPin: pin });
    const statusRes = await wAxios.axiosInstance.get(`/e2ee/devices/link/status/${webLinkReq.linkSessionId}`);
    const encPayload = statusRes.data.data.encryptedPayload;
    assert.equal(encPayload.linkVersion, 2);

    // Web consumes v2 payload & becomes READY with identical public identity key
    await wManager.consumeDeviceLinkPayload(encPayload);
    assert.equal(wManager.status, "ready");
    assert.equal(wManager.me.publicJwk.x, mManager.mobileE2EEManager.me.publicJwk.x);
  });

  it("7. Revoked Device Is Excluded From Future Message Envelopes", async () => {
    await initWebUser("alice-web");
    const bobMob = await initMobileUser("bob-mob", "mob-bob-active");
    // Add a second Bob device that gets revoked
    const revokedPair = mCrypto.generateP256KeyPair();
    serverDevices.get("bob-mob").push({
      deviceId: "mob-bob-revoked",
      publicKey: revokedPair.publicJwk,
      keyVersion: 1,
      isRevoked: true,
    });

    activeWebUser = "alice-web";
    const enc = await wE2ee.encryptFor("bob-mob", "After revocation secret");
    assert.ok(enc.keyEnvelopes.some((e) => e.deviceId === bobMob.deviceId));
    assert.equal(
      enc.keyEnvelopes.some((e) => e.deviceId === "mob-bob-revoked"),
      false,
      "Revoked device must not receive key envelope",
    );
  });
});
