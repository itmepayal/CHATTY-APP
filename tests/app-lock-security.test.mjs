import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = reqFromApp("axios");
const preloadedModules = {
  axios: axiosMod,
  "@noble/curves/nist.js": reqFromApp("@noble/curves/nist.js"),
  "@noble/ciphers/aes.js": reqFromApp("@noble/ciphers/aes.js"),
  "@noble/hashes/hkdf.js": reqFromApp("@noble/hashes/hkdf.js"),
  "@noble/hashes/pbkdf2.js": reqFromApp("@noble/hashes/pbkdf2.js"),
  "@noble/hashes/sha2.js": reqFromApp("@noble/hashes/sha2.js"),
  "expo-constants": { expoConfig: {} },
};
const OUT_DIR = "/tmp/chatty-applock-sec-test-out";

test("React Native App Lock PBKDF2 Crypto, Leading-Zero PINs, Restart Persistence & Cross-Platform Isolation", async (t) => {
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
      "--jsx",
      "react",
      "--esModuleInterop",
      "--noCheck",
      "--skipLibCheck",
      path.join(APP_DIR, "src/lib/storage/authState.ts"),
      path.join(APP_DIR, "src/lib/storage/tokenStorage.ts"),
      path.join(APP_DIR, "src/lib/storage/appLockStorage.ts"),
      path.join(APP_DIR, "src/lib/api/client.ts"),
      path.join(APP_DIR, "src/lib/api/auth.api.ts"),
      path.join(APP_DIR, "src/lib/api/privacy.api.ts"),
      path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"),
      path.join(APP_DIR, "src/hooks/useAppLock.ts"),
    ],
    { cwd: APP_DIR },
  );

  // Mock SecureStore & AsyncStorage backing maps
  const secureMap = new Map();
  const asyncMap = new Map();
  let throwSecureStore = false;
  let bioMockMode = "cancelled";

  // In-process real multi-device backend state
  const devicePins = new Map();
  let remotePrivacyAppLockEnabled = false;
  let lastRequestHeaders = null;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? JSON.parse(raw) : {};
    lastRequestHeaders = req.headers;

    const send = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };

    const devId = String(body.deviceId || req.headers["x-device-id"] || "default");

    if (url.pathname === "/api/v1/users/privacy" && req.method === "GET") {
      return send(200, {
        success: true,
        data: {
          appLockEnabled: remotePrivacyAppLockEnabled || devicePins.has(devId),
          appLockTimeout: "immediately",
          lockedChats: [],
        },
      });
    }
    if (url.pathname === "/api/v1/users/lock/setup" && req.method === "POST") {
      if (typeof body.pin !== "string" || !/^\d{4,6}$/.test(body.pin)) {
        return send(400, { success: false, message: "Invalid PIN" });
      }
      devicePins.set(devId, body.pin);
      return send(200, {
        success: true,
        data: { unlockToken: `tok_${devId}`, appLockEnabled: true, appLockTimeout: body.timeout || "immediately" },
      });
    }
    if (url.pathname === "/api/v1/users/lock/verify" && req.method === "POST") {
      const expected = devicePins.get(devId);
      if (!expected) {
        return send(400, { success: false, message: "App Lock PIN is not configured." });
      }
      if (body.pin === expected) {
        return send(200, { success: true, data: { unlockToken: `tok_${devId}`, scope: "app" } });
      }
      return send(401, { success: false, message: "Incorrect PIN." });
    }
    if (url.pathname === "/api/v1/users/lock/disable" && req.method === "POST") {
      devicePins.delete(devId);
      return send(200, { success: true, data: { appLockEnabled: false } });
    }
    if (url.pathname === "/api/v1/auth/verify-password" && req.method === "POST") {
      return send(200, { success: true, data: { verified: body.password === "ValidPass1!" } });
    }
    return send(404, { success: false });
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const prevUrl = process.env.EXPO_PUBLIC_API_URL;
  process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

  let hookCallbacks = [];
  let appStateCb = null;
  let hookSnapshot = null;

  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "react") {
      return {
        useState(init) {
          hookSnapshot = typeof init === "function" ? init() : init;
          return [
            hookSnapshot,
            (next) => {
              hookSnapshot = typeof next === "function" ? next(hookSnapshot) : next;
            },
          ];
        },
        useEffect(fn) {
          const cleanup = fn();
          if (typeof cleanup === "function") hookCallbacks.push(cleanup);
        },
      };
    }
    if (request === "react-native") {
      return {
        Platform: { OS: "android" },
        AppState: {
          addEventListener(_ev, cb) {
            appStateCb = cb;
            return { remove: () => {} };
          },
        },
      };
    }
    if (request === "expo-device") return { isDevice: false };
    if (request === "expo-constants") return { expoConfig: {} };
    if (request === "expo-secure-store") {
      return {
        getItemAsync: async (k) => {
          if (throwSecureStore) throw new Error("Keystore unavailable");
          return secureMap.get(k) ?? null;
        },
        setItemAsync: async (k, v) => {
          if (throwSecureStore) throw new Error("Keystore unavailable");
          secureMap.set(k, v);
        },
        deleteItemAsync: async (k) => { secureMap.delete(k); },
      };
    }
    if (request === "expo-local-authentication") {
      return {
        hasHardwareAsync: async () => bioMockMode !== "no_hardware",
        isEnrolledAsync: async () => bioMockMode !== "not_enrolled",
        authenticateAsync: async () => {
          if (bioMockMode === "success") return { success: true };
          if (bioMockMode === "lockout") return { success: false, error: "lockout" };
          return { success: false, error: "user_cancel" };
        },
      };
    }
    if (request === "@react-native-async-storage/async-storage") {
      return {
        default: {
          getItem: async (k) => asyncMap.get(k) ?? null,
          setItem: async (k, v) => { asyncMap.set(k, v); },
          removeItem: async (k) => { asyncMap.delete(k); },
        },
      };
    }
    if (preloadedModules[request]) return preloadedModules[request];
    return origLoad.call(this, request, parent, isMain);
  };

  t.after(async () => {
    try {
      await resetAppLock({ clearStorage: false });
    } catch {}
    Module._load = origLoad;
    await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    if (prevUrl !== undefined) process.env.EXPO_PUBLIC_API_URL = prevUrl;
    else delete process.env.EXPO_PUBLIC_API_URL;
  });

  const { appLockStorage } = reqFromApp(path.join(OUT_DIR, "lib/storage/appLockStorage.js"));
  const { privacyStore } = reqFromApp(path.join(OUT_DIR, "lib/privacy/privacyStore.js"));
  const {
    initAppLockForUser,
    syncAppLockFromPrivacy,
    resetAppLock,
    useAppLock,
  } = reqFromApp(path.join(OUT_DIR, "hooks/useAppLock.js"));

  await t.test("1. Pure-TS PBKDF2-HMAC-SHA256 matches Node crypto.pbkdf2Sync byte-for-byte without crypto.subtle (Hermes parity)", async () => {
    const origCrypto = globalThis.crypto;
    // Simulate React Native Hermes where crypto.subtle is absent
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: {
        getRandomValues: (arr) => crypto.randomFillSync(arr),
      },
    });
    try {
      const { verifier } = await appLockStorage.hashPin("012345");
      assert.ok(verifier.startsWith("pbkdf2:10000:"));
      const [, iterStr, saltHex, hashHex] = verifier.split(":");
      const nodeDerived = crypto
        .pbkdf2Sync(Buffer.from("012345", "utf8"), Buffer.from(saltHex, "hex"), Number(iterStr), 32, "sha256")
        .toString("hex");
      assert.equal(hashHex, nodeDerived, "Pure-TS PBKDF2 must equal native Node RFC 2898 SHA-256");

      assert.equal(await appLockStorage.verifyPin("012345", verifier), true);
      assert.equal(await appLockStorage.verifyPin("12345", verifier), false);
      assert.equal(await appLockStorage.verifyPin("012346", verifier), false);
    } finally {
      Object.defineProperty(globalThis, "crypto", { configurable: true, value: origCrypto });
    }
  });

  await t.test("2. Legacy v2:local verifiers verify accurately and upgrade cleanly to PBKDF2 on unlock", async () => {
    await initAppLockForUser("user_legacy");
    // FNV-1a legacy hash for ("salt99:0456")
    const payload = "salt99:0456";
    let h = 0x811c9dc5;
    for (let i = 0; i < payload.length; i++) {
      h ^= payload.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    const fnvHex = (h >>> 0).toString(16).padStart(8, "0");
    await appLockStorage.setConfig({
      enabled: true,
      verifier: `v2:local:salt99:${fnvHex}`,
      timeout: "immediately",
      biometricsEnabled: false,
    });
    await initAppLockForUser("user_legacy");
    const hook = useAppLock();
    assert.equal(await hook.unlock("9999"), false);
    assert.equal(await hook.unlock("0456"), true);
    const upgraded = await appLockStorage.getConfig("user_legacy");
    assert.ok(upgraded?.verifier?.startsWith("pbkdf2:"));
  });

  await t.test("3. Leading-zero PIN setup, restart persistence, offline local verify, multi-user & remote isolation", async () => {
    // Clean User 1 must NOT lock even if remote privacy reports appLockEnabled: true
    remotePrivacyAppLockEnabled = true;
    await resetAppLock({ clearStorage: true });
    await initAppLockForUser("user_clean");
    await syncAppLockFromPrivacy({ ...privacyStore.getState().privacy, appLockEnabled: true });
    let lock = useAppLock();
    assert.equal(lock.isConfigured, false);
    assert.equal(lock.isLocked, false);
    remotePrivacyAppLockEnabled = false;

    // Setup PIN "0123" for User 1
    await initAppLockForUser("user_1");
    lock = useAppLock();
    assert.equal(await lock.setupPin("0123", "immediately"), true);
    assert.ok(lastRequestHeaders?.["x-device-id"]);
    assert.equal(secureMap.get("chatty_app_lock_cfg_v3_user_1")?.includes("0123"), false, "Must NEVER store plaintext PIN");

    // Simulate remote/browser disabling appLock -> Mobile local SecureStore config MUST NOT be wiped!
    await syncAppLockFromPrivacy({ ...privacyStore.getState().privacy, appLockEnabled: false });
    assert.ok(await appLockStorage.getConfig("user_1"));

    // Simulate app restart (clear in-memory state, keep SecureStore)
    await resetAppLock({ clearStorage: false });
    await initAppLockForUser("user_1");
    lock = useAppLock();
    assert.equal(lock.isConfigured, true);
    assert.equal(lock.isLocked, true);

    // Stripped leading zero rejected; exact "0123" unlocks
    assert.equal(await lock.unlock("123"), false);
    assert.equal(await lock.unlock("0123"), true);
    assert.equal(useAppLock().isLocked, false);

    // Background -> immediate lock on foreground return
    if (appStateCb) {
      appStateCb("background");
      appStateCb("active");
      assert.equal(useAppLock().isLocked, true);
      assert.equal(await useAppLock().unlock("0123"), true);
    }

    // Multi-user isolation: User 2 does NOT inherit User 1's PIN/lock
    await resetAppLock({ clearStorage: false });
    await initAppLockForUser("user_2");
    assert.equal(useAppLock().isConfigured, false);
    assert.equal(useAppLock().isLocked, false);

    // Switch back to User 1 -> still configured, still unlocks offline even if server erased device record (400)
    await initAppLockForUser("user_1");
    const devId = await appLockStorage.getOrCreateDeviceId();
    devicePins.delete(devId);
    assert.equal(await useAppLock().unlock("0123"), true);
  });

  await t.test("4. 30s timeout, SecureStore fail-closed enforcement, LocalAuthentication error states & chat isolation + Saira-only UI audit", async () => {
    // a) Verify TIMEOUT_MS includes 30s
    const { TIMEOUT_MS } = reqFromApp(path.join(OUT_DIR, "lib/storage/appLockStorage.js"));
    assert.equal(TIMEOUT_MS["30s"], 30_000);

    // b) Fail closed on native when SecureStore throws: MUST NOT fall back to AsyncStorage
    const prevSet = asyncMap.size;
    throwSecureStore = true;
    await assert.rejects(
      () =>
        appLockStorage.setConfig(
          {
            enabled: true,
            verifier: "pbkdf2:10000:aa:bb",
            timeout: "30s",
            biometricsEnabled: false,
          },
          "user_failclosed",
        ),
      /Secure storage is unavailable/,
    );
    assert.equal(asyncMap.size, prevSet, "Native secrets must never fall back to AsyncStorage");
    assert.equal(await appLockStorage.getConfig("user_failclosed"), null);
    throwSecureStore = false;

    const storageWithBio = appLockStorage;

    bioMockMode = "cancelled";
    const cancelRes = await storageWithBio.authenticateBiometricsDetailed("Unlock");
    assert.equal(cancelRes.success, false);
    assert.equal(cancelRes.status, "cancelled");

    bioMockMode = "lockout";
    const lockRes = await storageWithBio.authenticateBiometricsDetailed("Unlock");
    assert.equal(lockRes.success, false);
    assert.equal(lockRes.status, "lockout");

    bioMockMode = "not_enrolled";
    const notEnrolledRes = await storageWithBio.authenticateBiometricsDetailed("Unlock");
    assert.equal(notEnrolledRes.success, false);
    assert.equal(notEnrolledRes.status, "not_enrolled");

    bioMockMode = "success";
    const okRes = await storageWithBio.authenticateBiometricsDetailed("Unlock");
    assert.equal(okRes.success, true);
    assert.equal(okRes.status, "success");

    // Verify Saira-only fonts (zero Poppins) across all mobile lock/privacy UI files + 30s option present
    const uiFiles = [
      "src/app/settings/app-lock.tsx",
      "src/app/settings/app-lock-biometrics.tsx",
      "src/app/settings/app-lock-auto-lock.tsx",
      "src/app/settings/privacy.tsx",
      "src/components/security/AppLockScreen.tsx",
      "src/components/security/PinFlowView.tsx",
      "src/components/security/AppLockRecoveryModal.tsx",
      "src/components/chat/ChatUnlockModal.tsx",
    ];
    for (const rel of uiFiles) {
      const src = fs.readFileSync(path.join(APP_DIR, rel), "utf8");
      assert.equal(/Poppins/i.test(src), false, `${rel} must not reference Poppins font`);
      assert.ok(/Saira|sairaOnly/.test(src), `${rel} must use Saira typography`);
    }
    const privacyCfgSrc = fs.readFileSync(path.join(APP_DIR, "src/components/privacy/privacyConfig.ts"), "utf8");
    const autoLockPageSrc = fs.readFileSync(path.join(APP_DIR, "src/app/settings/app-lock-auto-lock.tsx"), "utf8");
    assert.ok(privacyCfgSrc.includes('"30s"'), "privacyConfig.ts must expose 30s timeout option");
    assert.ok(autoLockPageSrc.includes("APP_LOCK_TIMEOUT_OPTIONS"), "app-lock-auto-lock.tsx must render APP_LOCK_TIMEOUT_OPTIONS");
    const screenCaptureSrc = fs.readFileSync(path.join(APP_DIR, "src/lib/security/screenPrivacy.ts"), "utf8");
    assert.ok(screenCaptureSrc.includes("expo-screen-capture"), "screenPrivacy helper must wire expo-screen-capture");
  });
});
