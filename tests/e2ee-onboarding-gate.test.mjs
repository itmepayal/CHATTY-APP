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
const CLIENT_DIR = path.resolve(APP_DIR, "../client");
const OUT_DIR = path.join(os.tmpdir(), `chatty-e2ee-onboarding-gate-${process.pid}`);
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

describe("STEP 2: Explicit E2EE Onboarding, SecureStore Hardening, Central App Gate & Compatibility", () => {
  let server;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  let secureStoreAvailable = true;
  let corruptReadbackAfterWrite = false;
  let sawKeyWrite = false;

  let serverUsers = new Map();
  let serverDevices = new Map();
  let keysPostCount = 0;
  let failKeysPost = false;
  let failStatusGet = false;

  let tokenStorageMod;
  let authStateMod;
  let e2eeCryptoMod;
  let e2eeKeyStoreMod;
  let e2eeDeviceMod;
  let e2eeManagerMod;
  let deepLinksMod;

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
        path.join(APP_DIR, "src/lib/navigation/deepLinks.ts"),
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
        uid = String(
          JSON.parse(Buffer.from(auth.split(".")[1], "base64url").toString("utf8")).userId ||
            "user-a",
        );
      } catch {
        uid = "user-a";
      }

      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/status") {
        if (failStatusGet) {
          return send(503, { success: false, message: "Network unreachable" });
        }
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
        keysPostCount += 1;
        if (failKeysPost) {
          return send(500, { success: false, message: "Backend key store unavailable" });
        }
        const existing = serverUsers.get(uid);
        if (
          existing?.publicKey &&
          (existing.publicKey.x !== body.publicKey?.x ||
            existing.publicKey.y !== body.publicKey?.y)
        ) {
          return send(409, {
            success: false,
            message: "A cryptographic public key is already registered for this account.",
          });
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
        if (!u?.encryptedPrivateKey) {
          return send(404, { success: false, message: "No backup" });
        }
        return send(200, {
          success: true,
          data: {
            encryptedPrivateKey: u.encryptedPrivateKey,
            backupVersion: u.backupVersion || 1,
          },
        });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/v1/messages/e2ee/public-key/")) {
        const target = decodeURIComponent(url.pathname.split("/").pop() || "");
        const u = serverUsers.get(target);
        if (!u?.publicKey) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: { userId: target, publicKey: u.publicKey } });
      }

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/devices") {
        return send(200, {
          success: true,
          data: { devices: serverDevices.get(uid) || [] },
        });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices") {
        const list = serverDevices.get(uid) || [];
        const existing = list.find((d) => d.deviceId === body.deviceId);
        if (existing) {
          if (existing.isRevoked) {
            return send(403, { success: false, message: "Device revoked" });
          }
          existing.publicKey = body.publicKey;
        } else {
          list.push({
            deviceId: body.deviceId,
            publicKey: body.publicKey,
            deviceName: body.deviceName,
            keyVersion: 1,
            isRevoked: false,
          });
          serverDevices.set(uid, list);
        }
        return send(201, {
          success: true,
          data: list.find((d) => d.deviceId === body.deviceId),
        });
      }

      return send(404, { success: false, message: `Unhandled ${req.method} ${url.pathname}` });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    originalLoad = Module._load;
    Module._load = function patchedLoad(request, parent, isMain) {
      if (preloadedModules[request]) return preloadedModules[request];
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
          isAvailableAsync: async () => secureStoreAvailable,
          getItemAsync: async (k) => {
            if (!secureStoreAvailable) throw new Error("SecureStore unavailable");
            if (corruptReadbackAfterWrite && sawKeyWrite && k.startsWith("chatty_e2ee_key_")) {
              corruptReadbackAfterWrite = false;
              sawKeyWrite = false;
              return null;
            }
            return secureStoreMap.get(k) ?? null;
          },
          setItemAsync: async (k, v) => {
            if (!secureStoreAvailable) throw new Error("SecureStore unavailable");
            if (corruptReadbackAfterWrite && k.startsWith("chatty_e2ee_key_")) {
              sawKeyWrite = true;
            }
            secureStoreMap.set(k, v);
          },
          deleteItemAsync: async (k) => {
            secureStoreMap.delete(k);
          },
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        const store = {
          getItem: async (k) => asyncStoreMap.get(k) ?? null,
          setItem: async (k, v) => {
            asyncStoreMap.set(k, v);
          },
          removeItem: async (k) => {
            asyncStoreMap.delete(k);
          },
        };
        return { __esModule: true, default: store, ...store };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    tokenStorageMod = reqFromApp(path.join(OUT_DIR, "lib/storage/tokenStorage.js"));
    authStateMod = reqFromApp(path.join(OUT_DIR, "lib/storage/authState.js"));
    e2eeCryptoMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeCrypto.js"));
    e2eeKeyStoreMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeKeyStore.js"));
    e2eeDeviceMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeDevice.js"));
    e2eeManagerMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeManager.js"));
    deepLinksMod = reqFromApp(path.join(OUT_DIR, "lib/navigation/deepLinks.js"));
  });

  after(async () => {
    if (originalLoad) Module._load = originalLoad;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    await new Promise((resolve) => server?.close(resolve));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    secureStoreAvailable = true;
    corruptReadbackAfterWrite = false;
    sawKeyWrite = false;
    failKeysPost = false;
    failStatusGet = false;
    keysPostCount = 0;
    serverUsers.clear();
    serverDevices.clear();
    asyncStoreMap.clear();
    secureStoreMap.clear();
    secureStoreMap.set("chatty_app_device_id", "mob-gate-dev-1");
    e2eeManagerMod.mobileE2EEManager.clear();
    await tokenStorageMod.tokenStorage.clear();
    authStateMod.authState.set(null);
  });

  async function loginAs(uid) {
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: uid, exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "ref-tok",
    });
    authStateMod.authState.set(true);
  }

  it("1 & 2. New user -> automatic E2EE initialization with P-256 + encrypted backup + device registration -> READY & Web-compatible", async () => {
    await loginAs("user-new-1");

    const status = await e2eeManagerMod.mobileE2EEManager.init("user-new-1");
    assert.equal(status, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeManagerMod.mobileE2EEManager.getGateState(), "READY");
    assert.equal(keysPostCount, 1, "Must automatically register keys once during init");
    const localRec = await e2eeKeyStoreMod.getKeyRecord("user-new-1");
    assert.ok(localRec?.privateJwk?.d && localRec?.publicJwk?.x);

    const recoveryKey = await e2eeKeyStoreMod.getRecoveryKey("user-new-1");
    assert.match(recoveryKey, /^[0-9A-F]{8}(-[0-9A-F]{8}){7}$/);

    // Subsequent login/init on existing device reuses keys without regenerating
    const initialPubX = e2eeManagerMod.mobileE2EEManager.me.publicJwk.x;
    e2eeManagerMod.mobileE2EEManager.clear();
    const reloginStatus = await e2eeManagerMod.mobileE2EEManager.init("user-new-1");
    assert.equal(reloginStatus, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me.publicJwk.x, initialPubX);
    assert.equal(keysPostCount, 1, "Re-login on existing device must NOT regenerate or re-upload keys");

    // Web client can decrypt server backup with the automatically generated 256-bit recovery key
    const serverRec = serverUsers.get("user-new-1");
    assert.ok(serverRec?.encryptedPrivateKey);
    assert.equal(serverRec.publicKey?.d, undefined, "Server must NEVER receive private key d component");
    const { decryptPrivateKeyBackup: webDecrypt } = await import(
      path.join(CLIENT_DIR, "src/lib/e2ee/e2eeBackup.crypto.js")
    );
    const webDecrypted = await webDecrypt(serverRec.encryptedPrivateKey, recoveryKey);
    assert.equal(webDecrypted.x, e2eeManagerMod.mobileE2EEManager.me.publicJwk.x);
    assert.equal(webDecrypted.d, e2eeManagerMod.mobileE2EEManager.me.privateJwk.d);

    // Mobile can restore with the 256-bit recovery key
    const mobileByRecovery = e2eeCryptoMod.decryptPrivateKeyBackup(
      serverRec.encryptedPrivateKey,
      recoveryKey,
    );
    assert.equal(mobileByRecovery.d, e2eeManagerMod.mobileE2EEManager.me.privateJwk.d);
  });

  it("3, 4, 8 & 9. Incomplete auto-onboarding & restart: offline never bypasses READY; online retry completes with same key without duplicates; restart keeps READY", async () => {
    await loginAs("user-incomplete-1");

    // Step 1: Initial login/register auto-onboarding runs while backend /e2ee/keys fails (network/500)
    failKeysPost = true;
    const failedStatus = await e2eeManagerMod.mobileE2EEManager.init("user-incomplete-1");
    assert.equal(failedStatus, e2eeManagerMod.E2EE_STATUS.ERROR);
    assert.equal(e2eeManagerMod.mobileE2EEManager.getGateState(), "ERROR");
    const savedDraft = await e2eeKeyStoreMod.getKeyRecord("user-incomplete-1");
    assert.ok(savedDraft?.publicJwk?.x, "Keypair saved locally before network attempt");
    assert.equal(await e2eeKeyStoreMod.getKeysHealthyFlag("user-incomplete-1"), false);

    // Step 2: App restarts offline -> must NOT unlock READY while keysHealthy is false
    e2eeManagerMod.mobileE2EEManager.clear();
    failStatusGet = true;
    const offlineStatus = await e2eeManagerMod.mobileE2EEManager.init("user-incomplete-1");
    assert.equal(offlineStatus, e2eeManagerMod.E2EE_STATUS.ERROR);
    assert.equal(e2eeManagerMod.mobileE2EEManager.getGateState(), "ERROR");

    // Step 3: Network returns and user retries -> finishes registration using the SAME public key
    failStatusGet = false;
    failKeysPost = false;
    const recoveredStatus = await e2eeManagerMod.mobileE2EEManager.retryInit("user-incomplete-1");
    assert.equal(recoveredStatus, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(
      e2eeManagerMod.mobileE2EEManager.me.publicJwk.x,
      savedDraft.publicJwk.x,
      "Must reuse existing keypair instead of generating a second identity",
    );
    assert.equal(await e2eeKeyStoreMod.getKeysHealthyFlag("user-incomplete-1"), true);

    // Step 4: Normal app restart when offline & healthy -> stays READY
    e2eeManagerMod.mobileE2EEManager.clear();
    failStatusGet = true;
    const offlineHealthy = await e2eeManagerMod.mobileE2EEManager.init("user-incomplete-1");
    assert.equal(offlineHealthy, e2eeManagerMod.E2EE_STATUS.READY);
  });

  it("5 & 6. SecureStore unavailable & readback failure fail closed with zero AsyncStorage fallback and zero server registration", async () => {
    await loginAs("user-sec-1");

    // Unavailable SecureStore
    secureStoreAvailable = false;
    const unavailStatus = await e2eeManagerMod.mobileE2EEManager.init("user-sec-1");
    assert.equal(unavailStatus, e2eeManagerMod.E2EE_STATUS.ERROR);
    assert.equal(e2eeManagerMod.mobileE2EEManager.lastErrorCode, "E2EE_SECURE_STORAGE_UNAVAILABLE");
    assert.equal(asyncStoreMap.size, 0);
    assert.equal(keysPostCount, 0);

    // SecureStore write succeeds but readback fails during automatic setup
    secureStoreAvailable = true;
    e2eeManagerMod.mobileE2EEManager.clear();
    corruptReadbackAfterWrite = true;
    sawKeyWrite = false;
    const readbackErrStatus = await e2eeManagerMod.mobileE2EEManager.init("user-sec-1");
    assert.equal(readbackErrStatus, e2eeManagerMod.E2EE_STATUS.ERROR);
    assert.match(
      String(e2eeManagerMod.mobileE2EEManager.lastErrorCode || ""),
      /E2EE_SECURE_STORAGE_UNAVAILABLE|E2EE_SECURE_STORAGE_VERIFICATION_FAILED/,
    );
    assert.equal(asyncStoreMap.size, 0);
    assert.equal(keysPostCount, 0, "Must never publish public key if readback verification failed");
  });

  it("10. Existing account on new device or corrupted local key -> RECOVERY_REQUIRED -> wrong key rejected without overwrite -> correct key restores READY", async () => {
    const webPair = e2eeCryptoMod.generateP256KeyPair();
    const webBackup = e2eeCryptoMod.encryptPrivateKeyBackup(webPair.privateJwk, "WebSecret#123");
    serverUsers.set("user-web-1", {
      publicKey: webPair.publicJwk,
      encryptedPrivateKey: webBackup.serialized,
      backupVersion: 1,
    });
    serverDevices.set("user-web-1", []);

    await loginAs("user-web-1");
    const initStatus = await e2eeManagerMod.mobileE2EEManager.init("user-web-1");
    assert.equal(initStatus, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);
    assert.equal(e2eeManagerMod.mobileE2EEManager.getGateState(), "RECOVERY_REQUIRED");
    assert.equal(keysPostCount, 0, "Must NEVER overwrite existing server keys");

    // Wrong passphrase
    await assert.rejects(() => e2eeManagerMod.mobileE2EEManager.restoreIdentity("WrongPass#000"));
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);
    assert.equal(serverUsers.get("user-web-1").publicKey.x, webPair.publicJwk.x);

    // Correct passphrase
    const restored = await e2eeManagerMod.mobileE2EEManager.restoreIdentity("WebSecret#123");
    assert.equal(restored, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me.publicJwk.x, webPair.publicJwk.x);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me.privateJwk.d, webPair.privateJwk.d);

    // Corrupted local private key -> must enter RESTORE_REQUIRED rather than silently overwriting server key
    e2eeManagerMod.mobileE2EEManager.clear();
    await e2eeKeyStoreMod.saveKeyRecord("user-web-1", {
      privateJwk: { ...webPair.privateJwk, d: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
      publicJwk: webPair.publicJwk,
      version: 1,
    });
    const corruptedStatus = await e2eeManagerMod.mobileE2EEManager.init("user-web-1");
    assert.equal(corruptedStatus, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);
    assert.equal(keysPostCount, 0, "Corrupted local key must NOT overwrite server key");
  });

  it("12. Logout notifies subscribers with IDLE and account switch auto-provisions isolated identity for new user", async () => {
    await loginAs("user-a");
    await e2eeManagerMod.mobileE2EEManager.init("user-a");
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.READY);
    const userAPubX = e2eeManagerMod.mobileE2EEManager.me.publicJwk.x;

    const observed = [];
    const unsub = e2eeManagerMod.mobileE2EEManager.subscribe((s) => observed.push(s));
    e2eeManagerMod.mobileE2EEManager.clear();
    unsub();

    assert.equal(observed.includes(e2eeManagerMod.E2EE_STATUS.IDLE), true);
    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.IDLE);
    // Keys for user-a remain safely persisted in SecureStore
    assert.ok(await e2eeKeyStoreMod.getKeyRecord("user-a"));

    // Account switch to fresh user-b auto-provisions an isolated keypair
    await loginAs("user-b");
    const statusB = await e2eeManagerMod.mobileE2EEManager.init("user-b");
    assert.equal(statusB, e2eeManagerMod.E2EE_STATUS.READY);
    assert.notEqual(e2eeManagerMod.mobileE2EEManager.me.publicJwk.x, userAPubX);
  });

  it("14. Concurrent automatic E2EE initialization calls are single-flight and register only once", async () => {
    await loginAs("user-tap-once");

    const results = await Promise.all([
      e2eeManagerMod.mobileE2EEManager.init("user-tap-once"),
      e2eeManagerMod.mobileE2EEManager.init("user-tap-once"),
      e2eeManagerMod.mobileE2EEManager.init("user-tap-once"),
    ]);

    assert.ok(results.every((s) => s === e2eeManagerMod.E2EE_STATUS.READY));
    assert.equal(keysPostCount, 1, "Concurrent init calls must issue only ONE POST /e2ee/keys");
  });

  it("11. Deep links & Central Gate structural guarantees: blocks protected routes/tabs until READY, Saira-only & zero hardcoded colors", () => {
    assert.equal(
      deepLinksMod.extractProtectedRouteFromDeepLink("chatty://chat/peer-42"),
      "/chat/peer-42",
    );
    assert.equal(
      deepLinksMod.extractProtectedRouteFromDeepLink("chatty://group/grp-9"),
      "/group/grp-9",
    );
    assert.equal(
      deepLinksMod.extractProtectedRouteFromDeepLink("chatty://auth/new-password?token=tok123"),
      null,
    );
    assert.equal(
      deepLinksMod.extractResetTokenFromDeepLink("chatty://auth/new-password?token=tok123"),
      "tok123",
    );

    const layoutSrc = fs.readFileSync(path.join(APP_DIR, "src/app/_layout.tsx"), "utf8");
    assert.match(layoutSrc, /if\s*\(authed === true && !isE2EEReady && !isMfaEnrollmentScreen\)/);
    assert.match(layoutSrc, /<E2EEGateScreen/);
    assert.match(layoutSrc, /pendingProtectedRouteRef/);
    assert.match(layoutSrc, /if\s*\(authed !== true \|\| !isE2EEReady \|\| !activeUserId\)\s*return;/);

    const notifSrc = fs.readFileSync(path.join(APP_DIR, "src/app/notifications.tsx"), "utf8");
    assert.match(notifSrc, /mobileE2EEManager\.status !== E2EE_STATUS\.READY/);

    const gateSrc = fs.readFileSync(
      path.join(APP_DIR, "src/components/security/E2EEGateScreen.tsx"),
      "utf8",
    );
    assert.equal(/Set Up Encryption|Enable Encryption/.test(gateSrc), false, "No manual E2EE onboarding buttons");
    assert.match(gateSrc, /DeviceLinkScreen/);
    assert.match(gateSrc, /Try again/);
    assert.match(gateSrc, /Logout/);
    assert.match(gateSrc, /usePalette/);
    assert.match(gateSrc, /SairaText/);
    // Zero hardcoded hex colors and zero logging of sensitive material
    assert.equal(/#[0-9a-fA-F]{3,8}/.test(gateSrc), false, "No hardcoded hex colors in E2EEGateScreen");
    assert.equal(/console\.(log|info|warn|error)\([^)]*(recoveryKey|passphrase|privateJwk)/i.test(gateSrc), false);

    const regSrc = fs.readFileSync(path.join(APP_DIR, "src/app/auth/register.tsx"), "utf8");
    assert.match(regSrc, /AFTER_REGISTER_ROUTE\s*=\s*"\/chats"/);
    assert.equal(/Go to Login/.test(regSrc), false);
  });
});
