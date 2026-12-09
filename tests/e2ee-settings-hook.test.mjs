import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-e2ee-settings-hook-test-${process.pid}`);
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

function createHookHarness() {
  const states = [];
  const refs = [];
  const callbacks = [];
  const memos = [];
  const effects = [];
  const extSubCleanups = [];
  let idxState = 0;
  let idxRef = 0;
  let idxCb = 0;
  let idxMemo = 0;
  let idxEffect = 0;
  let currentFn = null;
  let rerenderScheduled = false;

  const depsChanged = (prev, next) => {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    return next.some((v, i) => !Object.is(v, prev[i]));
  };

  const triggerRerender = () => {
    if (!currentFn || rerenderScheduled) return;
    rerenderScheduled = true;
    queueMicrotask(() => {
      rerenderScheduled = false;
      if (currentFn) runHook(currentFn);
    });
  };

  let lastResult = null;
  function runHook(fn) {
    currentFn = fn;
    idxState = 0;
    idxRef = 0;
    idxCb = 0;
    idxMemo = 0;
    idxEffect = 0;
    lastResult = fn();
    for (const e of effects) {
      if (e?.pending) {
        e.pending = false;
        if (typeof e.cleanup === "function") e.cleanup();
        e.cleanup = e.fn();
      }
    }
    return lastResult;
  }

  const reactStub = {
    Fragment: Symbol.for("react.fragment"),
    createContext(defaultValue) {
      return {
        _currentValue: defaultValue,
        Provider: ({ children }) => children ?? null,
      };
    },
    useContext(ctx) {
      return ctx?._currentValue;
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      // Subscribe once per mount so store changes re-render cleanly
      if (typeof subscribe === "function" && extSubCleanups.length === 0) {
        extSubCleanups.push(subscribe(triggerRerender));
      }
      return getSnapshot();
    },
    useState(init) {
      const i = idxState++;
      if (!(i in states)) {
        states[i] = typeof init === "function" ? init() : init;
      }
      const setState = (val) => {
        const next = typeof val === "function" ? val(states[i]) : val;
        if (!Object.is(next, states[i])) {
          states[i] = next;
          triggerRerender();
        }
      };
      return [states[i], setState];
    },
    useRef(init) {
      const i = idxRef++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i];
    },
    useCallback(fn, deps) {
      const i = idxCb++;
      if (!callbacks[i] || depsChanged(callbacks[i].deps, deps)) {
        callbacks[i] = { fn, deps };
      }
      return callbacks[i].fn;
    },
    useMemo(fn, deps) {
      const i = idxMemo++;
      if (!memos[i] || depsChanged(memos[i].deps, deps)) {
        memos[i] = { val: fn(), deps };
      }
      return memos[i].val;
    },
    useEffect(fn, deps) {
      const i = idxEffect++;
      if (!effects[i] || depsChanged(effects[i].deps, deps)) {
        effects[i] = { fn, deps, pending: true };
      }
    },
  };

  return {
    reactStub,
    runHook,
    getCurrent() {
      return lastResult;
    },
    async flush(ms = 20) {
      await new Promise((r) => setTimeout(r, ms));
    },
    async waitFor(predicate, timeoutMs = 6000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (predicate(lastResult)) return lastResult;
        await new Promise((r) => setTimeout(r, 25));
      }
      return lastResult;
    },
    unmount() {
      currentFn = null;
      for (const e of effects) {
        if (typeof e?.cleanup === "function") e.cleanup();
      }
      while (extSubCleanups.length > 0) {
        const c = extSubCleanups.pop();
        if (typeof c === "function") c();
      }
      states.length = 0;
      refs.length = 0;
      callbacks.length = 0;
      memos.length = 0;
      effects.length = 0;
    },
  };
}

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = MockWebSocket.CONNECTING;
    this.sent = [];
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.onclose = null;
    MockWebSocket.instances.push(this);

    queueMicrotask(() => {
      if (this.readyState !== MockWebSocket.CONNECTING) return;
      this.readyState = MockWebSocket.OPEN;
      this.onopen?.();
      this.onmessage?.({ data: '0{"sid":"eio-test"}' });
    });
  }

  send(data) {
    this.sent.push(data);
    if (typeof data === "string" && data.startsWith("40")) {
      queueMicrotask(() => {
        if (this.readyState === MockWebSocket.OPEN) {
          this.onmessage?.({ data: '40{"sid":"sio-test"}' });
        }
      });
    }
  }

  emitEvent(eventName, payload) {
    this.onmessage?.({
      data: `42${JSON.stringify([eventName, payload])}`,
    });
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
  }
}

describe("Phase 2: getE2EEStatusDisplay & useE2eeSettings Hook", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;
  let origWebSocket;

  const secureStore = new Map();
  const asyncStore = new Map();
  const serverUsers = new Map();
  const serverDevices = new Map();
  const linkSessions = new Map();
  let statusRequestCount = 0;
  let devicesRequestCount = 0;
  let simulateStatusError = false;
  let simulateDevicesError = false;

  let tokenStorageMod;
  let authApiMod;
  let e2eeManagerMod;
  let e2eeCryptoMod;
  let e2eeDeviceMod;
  let notificationSocketMod;
  let messagesStoreMod;
  let useE2eeSettingsMod;

  const hookHarness = createHookHarness();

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
        path.join(APP_DIR, "src/lib/api/auth.api.ts"),
        path.join(APP_DIR, "src/lib/api/notifications.api.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeCrypto.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2ee.api.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeKeyStore.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeDevice.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeManager.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeMessages.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/messages/messagesStore.ts"),
        path.join(APP_DIR, "src/hooks/useE2eeSettings.ts"),
      ],
      { cwd: APP_DIR },
    );

    const decodeSubFromReq = (req) => {
      const auth = String(req.headers.authorization || "");
      const tok = auth.replace(/^Bearer\s+/i, "");
      if (!tok || !tok.includes(".")) return "user-hook-1";
      try {
        const p = JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString("utf8"));
        return String(p.userId || "user-hook-1");
      } catch {
        return "user-hook-1";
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
        statusRequestCount += 1;
        if (simulateStatusError) {
          return send(500, { success: false, message: "Status endpoint unavailable" });
        }
        const u = serverUsers.get(uid) || {};
        return send(200, {
          success: true,
          data: {
            hasPublicKey: Boolean(u.publicKey),
            hasKey: Boolean(u.publicKey),
            hasBackup: Boolean(u.encryptedPrivateKey),
            backupVersion: u.backupVersion || null,
            backupUpdatedAt: u.backupUpdatedAt || null,
            publicKeyUpdatedAt: u.publicKeyUpdatedAt || null,
          },
        });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/keys") {
        await new Promise((r) => setTimeout(r, 40));
        const now = new Date().toISOString();
        serverUsers.set(uid, {
          publicKey: body.publicKey,
          encryptedPrivateKey: body.encryptedPrivateKey,
          backupVersion: body.backupVersion || 1,
          backupUpdatedAt: now,
          publicKeyUpdatedAt: now,
        });
        return send(201, { success: true, data: serverUsers.get(uid) });
      }

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/backup") {
        const u = serverUsers.get(uid);
        if (!u?.encryptedPrivateKey) return send(404, { success: false, message: "No backup" });
        return send(200, {
          success: true,
          data: {
            encryptedPrivateKey: u.encryptedPrivateKey,
            backupVersion: u.backupVersion || 1,
            backupUpdatedAt: u.backupUpdatedAt || null,
          },
        });
      }

      if (req.method === "PUT" && url.pathname === "/api/v1/e2ee/backup") {
        const u = serverUsers.get(uid) || {};
        const nextVer = body.backupVersion || (u.backupVersion || 1) + 1;
        const now = new Date().toISOString();
        serverUsers.set(uid, {
          ...u,
          encryptedPrivateKey: body.encryptedPrivateKey,
          backupVersion: nextVer,
          backupUpdatedAt: now,
        });
        return send(200, {
          success: true,
          data: { hasBackup: true, backupVersion: nextVer, backupUpdatedAt: now },
        });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/reset") {
        if (body.password !== "correct-pw" || body.confirm !== "RESET_E2EE_IDENTITY") {
          return send(401, { success: false, message: "Incorrect password." });
        }
        serverUsers.delete(uid);
        serverDevices.set(uid, []);
        return send(200, { success: true, data: { reset: true, warning: "Identity reset." } });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/v1/messages/e2ee/public-key/")) {
        const target = decodeURIComponent(url.pathname.split("/").pop());
        const u = serverUsers.get(target);
        if (!u?.publicKey) return send(404, { success: false, message: "No key" });
        return send(200, { success: true, data: { userId: target, publicKey: u.publicKey } });
      }

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/devices") {
        devicesRequestCount += 1;
        if (simulateDevicesError) {
          return send(500, { success: false, message: "Could not fetch connected devices" });
        }
        return send(200, { success: true, data: { devices: serverDevices.get(uid) || [] } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices") {
        const list = serverDevices.get(uid) || [];
        const existing = list.find((d) => d.deviceId === body.deviceId);
        if (existing?.isRevoked) {
          return send(403, { success: false, message: "Device revoked", code: "DEVICE_REVOKED" });
        }
        const rec = {
          deviceId: body.deviceId,
          deviceName: body.deviceName || "Mobile",
          publicKey: body.publicKey,
          keyVersion: 1,
          isRevoked: false,
          lastActiveAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        };
        if (existing) {
          Object.assign(existing, rec);
        } else {
          list.push(rec);
        }
        serverDevices.set(uid, list);
        return send(201, { success: true, data: rec });
      }

      if (req.method === "DELETE" && url.pathname.startsWith("/api/v1/e2ee/devices/link/")) {
        const sid = decodeURIComponent(url.pathname.split("/").pop());
        linkSessions.delete(sid);
        return send(200, { success: true, data: { cancelled: true } });
      }

      if (req.method === "DELETE" && url.pathname.startsWith("/api/v1/e2ee/devices/")) {
        const targetDevId = decodeURIComponent(url.pathname.split("/").pop());
        const list = serverDevices.get(uid) || [];
        serverDevices.set(
          uid,
          list.filter((d) => d.deviceId !== targetDevId),
        );
        return send(200, { success: true, data: { revoked: true } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/request") {
        const sid = `link-${linkSessions.size + 1}`;
        const sess = {
          linkSessionId: sid,
          linkingPin: "482915",
          ephemeralPublicKey: body.ephemeralPublicKey,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          status: "pending",
        };
        linkSessions.set(sid, sess);
        return send(201, {
          success: true,
          data: {
            linkSessionId: sess.linkSessionId,
            linkingPin: sess.linkingPin,
            expiresAt: sess.expiresAt,
          },
        });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/v1/e2ee/devices/link/status/")) {
        const sid = decodeURIComponent(url.pathname.split("/").pop());
        const sess = linkSessions.get(sid);
        return send(200, { success: true, data: sess || { status: "expired" } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/approve") {
        return send(200, { success: true, data: { approved: true } });
      }

      return send(404, { success: false, message: `Unhandled: ${req.method} ${url.pathname}` });
    });

    server.keepAliveTimeout = 60_000;
    server.headersTimeout = 65_000;
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    origWebSocket = globalThis.WebSocket;
    globalThis.WebSocket = MockWebSocket;

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "react") return hookHarness.reactStub;
      if (request in preloadedModules) return preloadedModules[request];
      if (request === "react-native") {
        return {
          Platform: { OS: "android" },
          AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) },
        };
      }
      if (request === "expo-constants") return { default: { expoConfig: {} } };
      if (request === "expo-device") return { isDevice: true, modelName: "Pixel 8" };
      if (request === "expo-application") return { nativeApplicationVersion: "1.0.0" };
      if (request === "expo-crypto") {
        return {
          getRandomValues: (arr) => crypto.webcrypto.getRandomValues(arr),
          getRandomBytes: (len) => new Uint8Array(crypto.randomBytes(len)),
        };
      }
      if (request === "expo-secure-store") {
        return {
          WHEN_UNLOCKED: "WHEN_UNLOCKED",
          isAvailableAsync: async () => true,
          getItemAsync: async (k) => secureStore.get(k) ?? null,
          setItemAsync: async (k, v) => {
            secureStore.set(k, v);
          },
          deleteItemAsync: async (k) => {
            secureStore.delete(k);
          },
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        return {
          __esModule: true,
          default: {
            getItem: async (k) => asyncStore.get(k) ?? null,
            setItem: async (k, v) => {
              asyncStore.set(k, v);
            },
            removeItem: async (k) => {
              asyncStore.delete(k);
            },
          },
        };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    const reqOut = createRequire(import.meta.url);
    reqOut(path.join(OUT_DIR, "lib/polyfills/crypto.js"));
    tokenStorageMod = reqOut(path.join(OUT_DIR, "lib/storage/tokenStorage.js"));
    authApiMod = reqOut(path.join(OUT_DIR, "lib/api/auth.api.js"));
    e2eeCryptoMod = reqOut(path.join(OUT_DIR, "lib/e2ee/e2eeCrypto.js"));
    e2eeDeviceMod = reqOut(path.join(OUT_DIR, "lib/e2ee/e2eeDevice.js"));
    e2eeManagerMod = reqOut(path.join(OUT_DIR, "lib/e2ee/e2eeManager.js"));
    notificationSocketMod = reqOut(path.join(OUT_DIR, "lib/realtime/notificationSocket.js"));
    messagesStoreMod = reqOut(path.join(OUT_DIR, "lib/messages/messagesStore.js"));
    useE2eeSettingsMod = reqOut(path.join(OUT_DIR, "hooks/useE2eeSettings.js"));
    void authApiMod;
  });

  after(async () => {
    hookHarness.unmount();
    notificationSocketMod?.notificationSocket?.disconnect?.();
    Module._load = originalLoad;
    if (origWebSocket === undefined) delete globalThis.WebSocket;
    else globalThis.WebSocket = origWebSocket;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    hookHarness.unmount();
    notificationSocketMod.notificationSocket.disconnect();
    MockWebSocket.instances.length = 0;
    secureStore.clear();
    asyncStore.clear();
    serverUsers.clear();
    serverDevices.clear();
    linkSessions.clear();
    statusRequestCount = 0;
    devicesRequestCount = 0;
    simulateStatusError = false;
    simulateDevicesError = false;
    e2eeManagerMod.mobileE2EEManager.clear();
    e2eeDeviceMod.clearDeviceCache();
    await tokenStorageMod.tokenStorage.clear();
  });

  async function loginAs(userId) {
    const tok = makeJwt({ userId });
    await tokenStorageMod.tokenStorage.set(tok);
    e2eeManagerMod.mobileE2EEManager.clear();
  }

  it("1. Status-to-label mapping matches Phase 2 copy and badge tones", () => {
    const { E2EE_STATUS, getE2EEStatusDisplay } = e2eeManagerMod;
    assert.deepEqual(getE2EEStatusDisplay(E2EE_STATUS.READY), {
      label: "Protection is active",
      tone: "success",
    });
    assert.deepEqual(getE2EEStatusDisplay(E2EE_STATUS.RESTORE_REQUIRED), {
      label: "Restore needed",
      tone: "warn",
    });
    assert.deepEqual(getE2EEStatusDisplay(E2EE_STATUS.NOT_CONFIGURED), {
      label: "Setup required",
      tone: "warn",
    });
    assert.deepEqual(getE2EEStatusDisplay(E2EE_STATUS.ERROR), {
      label: "Error",
      tone: "danger",
    });
    assert.deepEqual(getE2EEStatusDisplay(E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE), {
      label: "Error",
      tone: "danger",
    });
    for (const s of [
      E2EE_STATUS.IDLE,
      E2EE_STATUS.LOADING,
      E2EE_STATUS.SETTING_UP,
      E2EE_STATUS.RESTORING,
    ]) {
      assert.deepEqual(getE2EEStatusDisplay(s), {
        label: "Setting up...",
        tone: "muted",
      });
    }
  });

  it("2. Avoids init storms, exposes fingerprints, action loading/error states, and full recovery actions", async () => {
    await loginAs("user-hook-1");
    e2eeManagerMod.mobileE2EEManager.currentUserId = "user-hook-1";
    // Move manager to NOT_CONFIGURED cleanly so we test explicit setupIdentity path too
    e2eeManagerMod.mobileE2EEManager.status = e2eeManagerMod.E2EE_STATUS.NOT_CONFIGURED;

    let hook = hookHarness.runHook(() =>
      useE2eeSettingsMod.useE2eeSettings({ userId: "user-hook-1" }),
    );
    await hookHarness.flush(40);
    // Re-render repeatedly: init() must NOT fire again once non-IDLE for same userId
    for (let i = 0; i < 5; i += 1) {
      hook = hookHarness.runHook(() =>
        useE2eeSettingsMod.useE2eeSettings({ userId: "user-hook-1" }),
      );
    }
    assert.equal(statusRequestCount, 0);
    assert.equal(hook.status, e2eeManagerMod.E2EE_STATUS.NOT_CONFIGURED);
    assert.equal(hook.statusDisplay.label, "Setup required");

    // Failing setup validation exposes per-action error without throwing
    const badSetup = await hook.setupIdentity("123");
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(badSetup.ok, false);
    assert.match(hook.actionState.setupIdentity.error || "", /at least 6 characters/i);
    assert.equal(hook.actionState.setupIdentity.loading, false);

    // Clear error explicitly
    hook.clearActionError("setupIdentity");
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(hook.actionState.setupIdentity.error, null);

    // Track in-flight loading state for setupIdentity
    const setupPromise = hook.setupIdentity("StrongPass#2026");
    await hookHarness.flush(10);
    hook = hookHarness.getCurrent();
    assert.equal(hook.actionState.setupIdentity.loading, true);
    const setupRes = await setupPromise;
    await hookHarness.flush(30);
    hook = hookHarness.getCurrent();
    assert.equal(setupRes.ok, true);
    assert.equal(hook.status, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(hook.statusDisplay.label, "Protection is active");
    assert.equal(hook.actionState.setupIdentity.loading, false);
    assert.equal(hook.actionState.setupIdentity.error, null);
    assert.ok(hook.lastSyncedAt && hook.lastSyncedAt > 0);
    assert.ok(hook.localFingerprint.length > 0);
    assert.equal(hook.localFingerprint, hook.serverFingerprint);
    assert.equal(hook.keysMatch, true);
    assert.equal(hook.devices.length, 1);
    assert.equal(hook.devices[0].isCurrentDevice, true);

    // verifyRecoveryPassword & getStoredRecoveryKey (must not leak/log)
    const rkRes = await hook.getStoredRecoveryKey();
    assert.equal(rkRes.ok, true);
    assert.equal(rkRes.recoveryKey, "StrongPass#2026");

    const verifyOk = await hook.verifyRecoveryPassword("StrongPass#2026");
    assert.equal(verifyOk.ok, true);
    assert.equal(verifyOk.valid, true);
    const verifyBad = await hook.verifyRecoveryPassword("WrongPass");
    assert.equal(verifyBad.ok, true);
    assert.equal(verifyBad.valid, false);

    // Wrong current password in changePassphrase sets action error cleanly
    const badChange = await hook.changePassphrase("WrongOldPass", "NewStrong#999");
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(badChange.ok, false);
    assert.ok(hook.actionState.changePassphrase.error);
    assert.equal(hook.actionState.changePassphrase.loading, false);

    // Valid changePassphrase succeeds & bumps backupVersion
    const goodChange = await hook.changePassphrase("StrongPass#2026", "NewStrong#999");
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(goodChange.ok, true);
    assert.equal(goodChange.backupVersion, 2);
    assert.equal(hook.backupVersion, 2);
    assert.equal(hook.actionState.changePassphrase.error, null);
    assert.equal((await hook.getStoredRecoveryKey()).recoveryKey, "NewStrong#999");

    // Refresh server status (with transient failure on devices endpoint -> error captured safely)
    simulateDevicesError = true;
    const failedRefresh = await hook.refreshServerStatus();
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(failedRefresh.ok, false);
    assert.match(hook.actionState.refresh.error || "", /Could not fetch connected devices/);

    simulateDevicesError = false;
    const okRefresh = await hook.refreshServerStatus();
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(okRefresh.ok, true);
    assert.equal(hook.actionState.refresh.error, null);
  });

  it("3. Handles device revocation guard, live socket events, resetIdentity, and unmount cleanup", async () => {
    await loginAs("user-hook-socket");
    // Initial init automatically activates E2EE -> READY without manual setup
    let hook = hookHarness.runHook(() =>
      useE2eeSettingsMod.useE2eeSettings({ userId: "user-hook-socket" }),
    );
    hook = await hookHarness.waitFor(
      (h) => h?.status === e2eeManagerMod.E2EE_STATUS.READY,
      15000,
    );
    assert.equal(hook.status, e2eeManagerMod.E2EE_STATUS.READY);
    const countAfterInit = statusRequestCount;
    assert.equal(countAfterInit, 2);
    for (let i = 0; i < 5; i += 1) {
      hook = hookHarness.runHook(() =>
        useE2eeSettingsMod.useE2eeSettings({ userId: "user-hook-socket" }),
      );
    }
    await hookHarness.flush(20);
    assert.equal(statusRequestCount, countAfterInit);

    // Block revoking current device without server call
    const selfRevoke = await hook.revokeDevice(hook.deviceId);
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(selfRevoke.ok, false);
    assert.equal(selfRevoke.error, useE2eeSettingsMod.CURRENT_DEVICE_REVOKE_BLOCKED_MSG);
    assert.equal(hook.actionState.revokeDevice.error, useE2eeSettingsMod.CURRENT_DEVICE_REVOKE_BLOCKED_MSG);

    // Connect WebSocket and simulate live E2EE events
    notificationSocketMod.notificationSocket.connect();
    await hookHarness.flush(30);
    const sock = MockWebSocket.instances[0];
    assert.ok(sock);

    // 1) Secondary device registered on server + socket event refreshes device list
    const otherPair = e2eeCryptoMod.generateP256KeyPair();
    serverDevices.get("user-hook-socket").push({
      deviceId: "secondary-dev-9",
      deviceName: "Chrome on Linux",
      publicKey: otherPair.publicJwk,
      keyVersion: 1,
      isRevoked: false,
      lastActiveAt: new Date().toISOString(),
    });
    sock.emitEvent("e2ee:device:registered", { deviceId: "secondary-dev-9" });
    await hookHarness.flush(40);
    hook = hookHarness.getCurrent();
    assert.equal(hook.devices.length, 2);

    // Revoke secondary device works cleanly
    const revOther = await hook.revokeDevice("secondary-dev-9");
    await hookHarness.flush(30);
    hook = hookHarness.getCurrent();
    assert.equal(revOther.ok, true);
    assert.equal(hook.devices.length, 1);

    // 2) Device link request & initiate/connecting/completed live updates
    sock.emitEvent("e2ee:device-link:requested", {
      linkSessionId: "sess-in-1",
      linkingPin: "918273",
      newDeviceId: "ipad-dev",
      newDeviceName: "iPad Pro",
    });
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(hook.incomingLinkRequest?.linkSessionId, "sess-in-1");

    const linkStart = await hook.initiateDeviceLink();
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(linkStart.ok, true);
    assert.equal(hook.linkState.status, "pending");
    assert.equal(hook.linkState.session?.linkingPin, "482915");

    sock.emitEvent("e2ee:device-link:connecting", {
      linkSessionId: linkStart.session.linkSessionId,
    });
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(hook.linkState.status, "connecting");

    sock.emitEvent("e2ee:device-link:completed", {
      linkSessionId: linkStart.session.linkSessionId,
      deviceId: "linked-dev-2",
    });
    await hookHarness.flush(30);
    hook = hookHarness.getCurrent();
    assert.equal(hook.linkState.status, "completed");
    assert.equal(hook.linkState.completedDeviceId, "linked-dev-2");

    // 3) e2ee:reset socket event drops identity to NOT_CONFIGURED ("Setup required")
    sock.emitEvent("e2ee:reset", { resetAt: new Date().toISOString() });
    await hookHarness.flush(30);
    hook = hookHarness.getCurrent();
    assert.equal(hook.status, e2eeManagerMod.E2EE_STATUS.NOT_CONFIGURED);
    assert.equal(hook.statusDisplay.label, "Setup required");
    assert.equal(hook.devices.length, 0);

    // 4) Re-setup then test resetIdentity failure & success
    await hook.setupIdentity("ReSetup#123");
    await hookHarness.flush(30);
    hook = hookHarness.getCurrent();
    assert.equal(hook.status, e2eeManagerMod.E2EE_STATUS.READY);
    const fpBeforeReset = hook.localFingerprint;

    const badReset = await hook.resetIdentity("wrong-pw");
    await hookHarness.flush(20);
    hook = hookHarness.getCurrent();
    assert.equal(badReset.ok, false);
    assert.match(hook.actionState.resetIdentity.error || "", /Incorrect password/);
    assert.equal(hook.localFingerprint, fpBeforeReset);

    const goodReset = await hook.resetIdentity("correct-pw");
    await hookHarness.flush(40);
    hook = hookHarness.getCurrent();
    assert.equal(goodReset.ok, true);
    assert.equal(goodReset.status, e2eeManagerMod.E2EE_STATUS.READY);
    assert.notEqual(hook.localFingerprint, fpBeforeReset);

    // 5) Dismiss incoming link request and verify unmount cleans up all subscriptions
    hook.dismissIncomingLinkRequest();
    await hookHarness.flush(10);
    hook = hookHarness.getCurrent();
    assert.equal(hook.incomingLinkRequest, null);
    const devicesReqsBeforeUnmount = devicesRequestCount;
    const managerListenersBeforeUnmount = e2eeManagerMod.mobileE2EEManager.listeners.size;
    hookHarness.unmount();
    assert.equal(
      e2eeManagerMod.mobileE2EEManager.listeners.size,
      managerListenersBeforeUnmount - 1,
    );
    sock.emitEvent("e2ee:device:registered", { deviceId: "ghost-dev" });
    sock.emitEvent("e2ee:device-link:requested", {
      linkSessionId: "ghost-link",
      linkingPin: "000111",
    });
    sock.emitEvent("e2ee:device-link:completed", {
      linkSessionId: "ghost-link",
      deviceId: "ghost-dev",
    });
    await hookHarness.flush(30);
    assert.equal(devicesRequestCount, devicesReqsBeforeUnmount);
  });

  it("4. Cached ERROR_CRYPTO_UNAVAILABLE does not loop init() on repeated renders", async () => {
    await loginAs("user-no-crypto");
    const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    Object.defineProperty(globalThis, "crypto", {
      value: {
        getRandomValues() {
          throw new Error("Simulated Hermes missing CSPRNG");
        },
      },
      configurable: true,
      writable: true,
    });
    let warnCount = 0;
    const origWarn = console.warn;
    console.warn = () => {
      warnCount += 1;
    };
    try {
      let hook = hookHarness.runHook(() =>
        useE2eeSettingsMod.useE2eeSettings({ userId: "user-no-crypto" }),
      );
      await hookHarness.flush(40);
      hook = hookHarness.getCurrent();
      assert.equal(hook.status, e2eeManagerMod.E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
      assert.equal(hook.statusDisplay.label, "Error");
      assert.equal(hook.statusDisplay.tone, "danger");

      for (let i = 0; i < 6; i += 1) {
        hook = hookHarness.runHook(() =>
          useE2eeSettingsMod.useE2eeSettings({ userId: "user-no-crypto" }),
        );
      }
      await hookHarness.flush(30);
      assert.equal(warnCount, 1);
      assert.equal(statusRequestCount, 0);
    } finally {
      console.warn = origWarn;
      if (desc) Object.defineProperty(globalThis, "crypto", desc);
    }
  });
});
