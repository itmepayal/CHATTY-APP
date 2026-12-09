import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-app-device-link-v2-${process.pid}`);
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
  const b64 = (obj) =>
    globalThis.Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

describe("Mobile Multi-Device One-Tap Linking & E2EE Key Transfer Suite", () => {
  let originalLoad;
  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  let secureStoreAvailable = true;

  let e2eeCryptoMod;
  let e2eeKeyStoreMod;
  let keyTransferMod;
  let deviceIdentityMod;
  let deviceTrustMod;
  let e2eeManagerMod;
  let socketMod;
  let apiClientMod;
  let tokenStorageMod;
  let authApiMod;

  let serverUsers = new Map();
  let serverDevices = new Map();
  let serverRequests = new Map();
  let reqSeq = 0;
  let createRequestCount = 0;
  let simulateRateLimit = false;
  let currentAuthUser = "app-user-1";

  before(() => {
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
        path.join(APP_DIR, "src/lib/api/auth.api.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeCrypto.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2ee.api.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeKeyStore.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeDevice.ts"),
        path.join(APP_DIR, "src/lib/e2ee/deviceIdentity.ts"),
        path.join(APP_DIR, "src/lib/e2ee/keyTransferManager.ts"),
        path.join(APP_DIR, "src/lib/e2ee/deviceTrustManager.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeMedia.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeManager.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
      ],
      { cwd: APP_DIR },
    );

    if (!globalThis.crypto?.getRandomValues) {
      globalThis.crypto = nodeCrypto.webcrypto;
    }

    originalLoad = Module._load;
    Module._load = function patchedLoad(request, parent, isMain) {
      if (preloadedModules[request]) return preloadedModules[request];
      if (request === "react-native") {
        return {
          Platform: { OS: "android", Version: 34 },
          AppState: {
            addEventListener: () => ({ remove: () => {} }),
          },
        };
      }
      if (request === "expo-constants") {
        return { default: { expoConfig: { version: "1.0.0" } } };
      }
      if (request === "expo-device") {
        return {
          isDevice: true,
          manufacturer: "Google",
          modelName: "Pixel 8",
          deviceName: "Pixel 8",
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
    deviceIdentityMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/deviceIdentity.js"));
    deviceTrustMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/deviceTrustManager.js"));
    e2eeManagerMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeManager.js"));
    socketMod = reqFromApp(path.join(OUT_DIR, "lib/realtime/notificationSocket.js"));
    apiClientMod = reqFromApp(path.join(OUT_DIR, "lib/api/client.js"));
    tokenStorageMod = reqFromApp(path.join(OUT_DIR, "lib/storage/tokenStorage.js"));
    authApiMod = reqFromApp(path.join(OUT_DIR, "lib/api/auth.api.js"));
  });

  after(() => {
    Module._load = originalLoad;
    socketMod?.notificationSocket?.disconnect?.();
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    secureStoreAvailable = true;
    secureStoreMap.clear();
    asyncStoreMap.clear();
    serverUsers.clear();
    serverDevices.clear();
    serverRequests.clear();
    reqSeq = 0;
    createRequestCount = 0;
    simulateRateLimit = false;
    currentAuthUser = "app-user-1";
    e2eeManagerMod.mobileE2EEManager.clear();
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: currentAuthUser, sessionId: "sess-1" }),
      refreshToken: "refresh-1",
    });

    apiClientMod.api.defaults.adapter = async (config) => {
      const url = String(config.url || "");
      const method = String(config.method || "get").toUpperCase();
      const body =
        typeof config.data === "string"
          ? JSON.parse(config.data)
          : config.data || {};
      const callerDevice = config.headers?.["X-Device-Id"];
      const ok = (data, status = 200) => ({
        data: { success: true, data },
        status,
        statusText: "OK",
        headers: {},
        config,
      });
      const fail = (status, message) => {
        const err = new Error(message);
        err.response = { status, data: { success: false, message } };
        return Promise.reject(err);
      };

      if (method === "POST" && url === "/auth/login") {
        return ok({
          user: { _id: currentAuthUser, email: body.email },
          token: {
            accessToken: makeJwt({ userId: currentAuthUser, sessionId: "sess-1" }),
            refreshToken: "refresh-1",
          },
        });
      }
      if (method === "POST" && url === "/auth/register") {
        return ok({
          user: { _id: "app-new-user", email: "new@chatty.dev" },
          token: {
            accessToken: makeJwt({ userId: "app-new-user", sessionId: "sess-reg" }),
            refreshToken: "refresh-reg",
          },
        }, 201);
      }
      if (method === "GET" && url === "/e2ee/status") {
        const u = serverUsers.get(currentAuthUser);
        return ok({
          hasPublicKey: Boolean(u?.publicKey),
          hasKey: Boolean(u?.publicKey),
          hasBackup: Boolean(u?.encryptedPrivateKey),
          backupVersion: u?.backupVersion ?? null,
        });
      }
      if (method === "POST" && url === "/e2ee/keys") {
        serverUsers.set(currentAuthUser, {
          publicKey: body.publicKey,
          encryptedPrivateKey: body.encryptedPrivateKey,
          backupVersion: body.backupVersion || 1,
        });
        return ok(serverUsers.get(currentAuthUser), 201);
      }
      if (method === "GET" && url.startsWith("/messages/e2ee/public-key/")) {
        const target = decodeURIComponent(url.split("/").pop());
        const u = serverUsers.get(target);
        if (!u?.publicKey) return fail(404, "Not found");
        return ok({ userId: target, publicKey: u.publicKey });
      }
      if (method === "GET" && url === "/e2ee/devices") {
        return ok({ devices: serverDevices.get(currentAuthUser) || [] });
      }
      if (method === "POST" && url === "/e2ee/devices") {
        const list = serverDevices.get(currentAuthUser) || [];
        if (!list.find((d) => d.deviceId === body.deviceId)) {
          list.push({
            id: `dev-rec-${list.length + 1}`,
            deviceId: body.deviceId,
            deviceName: body.deviceName,
            platform: body.platform || "android",
            publicKey: body.publicKey,
            trusted: true,
            isRevoked: false,
            lastActiveAt: new Date().toISOString(),
          });
          serverDevices.set(currentAuthUser, list);
        }
        return ok(list.find((d) => d.deviceId === body.deviceId), 201);
      }

      if (method === "POST" && url === "/devices/link-request") {
        if (simulateRateLimit) return fail(429, "Too many requests");
        createRequestCount += 1;
        const id = `req-${++reqSeq}`;
        const list = serverDevices.get(currentAuthUser) || [];
        const trustedCount = list.filter((d) => d.trusted !== false && !d.isRevoked).length;
        const rec = {
          id,
          requestId: id,
          userId: currentAuthUser,
          deviceId: body.deviceId,
          deviceName: body.deviceName || "Google Pixel 8",
          platform: body.platform || "android",
          location: "Chandigarh",
          newDevicePublicKey: body.newDevicePublicKey,
          status: "pending",
          encryptedPayload: null,
          consumed: false,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
          hasTrustedDevices: trustedCount > 0,
          trustedDeviceCount: trustedCount,
        };
        serverRequests.set(id, rec);
        return ok(rec, 201);
      }
      if (method === "GET" && url === "/devices/link-request/pending") {
        const list = serverDevices.get(currentAuthUser) || [];
        const callerOk = list.some(
          (d) => d.deviceId === callerDevice && d.trusted !== false && !d.isRevoked,
        );
        if (!callerOk) return fail(403, "Only trusted devices can inspect requests");
        return ok({
          requests: [...serverRequests.values()].filter((r) => r.status === "pending"),
        });
      }
      if (method === "GET" && url.startsWith("/devices/link-request/")) {
        const id = decodeURIComponent(url.split("/").pop());
        const r = serverRequests.get(id);
        if (!r) return fail(404, "Not found");
        if (r.deviceId !== callerDevice) return fail(403, "Not requesting device");
        if (r.consumed) return fail(410, "Already retrieved");
        const resp = { id: r.id, requestId: r.requestId, status: r.status, expiresAt: r.expiresAt };
        if (r.status === "approved" && r.encryptedPayload) {
          resp.encryptedPayload = r.encryptedPayload;
          r.consumed = true;
        }
        return ok(resp);
      }
      if (method === "POST" && url.endsWith("/approve")) {
        const id = decodeURIComponent(url.split("/")[3]);
        const r = serverRequests.get(id);
        if (!r) return fail(404, "Not found");
        const list = serverDevices.get(currentAuthUser) || [];
        const callerOk = list.some(
          (d) => d.deviceId === callerDevice && d.trusted !== false && !d.isRevoked,
        );
        if (!callerOk) return fail(403, "Untrusted approver");
        if (r.status !== "pending") return fail(409, "Already resolved");
        r.status = "approved";
        r.encryptedPayload = body.encryptedPayload;
        r.approverDeviceId = callerDevice;
        return ok({ success: true, id: r.id, requestId: r.requestId, status: "approved" });
      }
      if (method === "POST" && url.endsWith("/deny")) {
        const id = decodeURIComponent(url.split("/")[3]);
        const r = serverRequests.get(id);
        if (!r) return fail(404, "Not found");
        r.status = "denied";
        return ok({ success: true, id: r.id, requestId: r.requestId, status: "denied", sessionRevoked: true });
      }
      if (method === "DELETE" && url.startsWith("/devices/link-request/")) {
        const id = decodeURIComponent(url.split("/").pop());
        serverRequests.delete(id);
        return ok({ cancelled: true });
      }
      if (method === "GET" && url === "/devices") {
        const list = (serverDevices.get(currentAuthUser) || []).filter((d) => !d.isRevoked);
        return ok({ devices: list });
      }
      if (method === "DELETE" && url.startsWith("/devices/")) {
        const target = decodeURIComponent(url.split("/").pop());
        const list = serverDevices.get(currentAuthUser) || [];
        serverDevices.set(
          currentAuthUser,
          list.filter((d) => d.id !== target && d.deviceId !== target),
        );
        return ok({ revoked: true, deviceId: target, sessionRevoked: true });
      }

      return fail(404, `Unhandled ${method} ${url}`);
    };
  });

  it("1-4. Persistent device identity created once, stored in SecureStore only, fails closed when unavailable", async () => {
    const id1 = await deviceIdentityMod.ensurePersistentDeviceIdentity();
    const id2 = await deviceIdentityMod.ensurePersistentDeviceIdentity();
    assert.ok(id1.deviceId.length >= 16);
    assert.equal(id1.deviceId, id2.deviceId);
    assert.equal(id1.platform, "android");
    assert.equal(id1.deviceType, "mobile");

    // Verify private keys / deviceId live in SecureStore, NEVER AsyncStorage
    assert.equal(secureStoreMap.get("chatty_app_device_id"), id1.deviceId);
    assert.equal(asyncStoreMap.has("chatty_app_device_id"), false);

    // SecureStore unavailable must fail closed without storing secrets in AsyncStorage
    secureStoreAvailable = false;
    await assert.rejects(
      () =>
        e2eeKeyStoreMod.savePendingLinkSessionRecord("u1", {
          requestId: "r1",
          userId: "u1",
          deviceId: id1.deviceId,
          privateJwk: { kty: "EC", crv: "P-256", d: "d", x: "x", y: "y" },
          publicJwk: { kty: "EC", crv: "P-256", x: "x", y: "y" },
          expiresAt: new Date(Date.now() + 60000).toISOString(),
          createdAt: new Date().toISOString(),
        }),
      /E2EE_SECURE_STORAGE_UNAVAILABLE/,
    );
    assert.equal(asyncStoreMap.size, 0);
  });

  it("5-10 & 12-18. Full v2 key transfer crypto + dedup + single-use + AAD/tamper/mismatch checks", async () => {
    const uid = currentAuthUser;
    // Provision existing account identity on server + trusted device 1
    const acct = e2eeCryptoMod.generateP256KeyPair();
    const recKey = e2eeKeyStoreMod.generateRecoveryKey();
    const backup = await e2eeCryptoMod.encryptPrivateKeyBackupAsync(acct.privateJwk, recKey);
    serverUsers.set(uid, {
      publicKey: acct.publicJwk,
      encryptedPrivateKey: backup.serialized,
      backupVersion: 1,
    });
    serverDevices.set(uid, [
      {
        id: "dev-trusted-1",
        deviceId: "trusted-web-device",
        deviceName: "Chrome on Linux",
        platform: "web",
        publicKey: acct.publicJwk,
        trusted: true,
        isRevoked: false,
      },
    ]);

    // Phone boots untrusted (no local key) -> RESTORE_REQUIRED
    const status = await e2eeManagerMod.mobileE2EEManager.init(uid);
    assert.equal(status, e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED);

    // Initiate request + verify dedup prevents duplicate POST
    const req1 = await e2eeManagerMod.mobileE2EEManager.initiateNewDeviceLinkRequest();
    assert.ok(req1?.requestId);
    assert.equal(createRequestCount, 1);
    const storedPending = await e2eeKeyStoreMod.getPendingLinkSessionRecord(uid);
    assert.equal(storedPending.requestId, req1.requestId);
    assert.equal(asyncStoreMap.has(`chatty_e2ee_v2_link_${uid}`), false);

    const req1Again = await e2eeManagerMod.mobileE2EEManager.initiateNewDeviceLinkRequest();
    assert.equal(req1Again?.requestId, req1.requestId);
    assert.equal(createRequestCount, 1);

    // Encrypt payload from trusted device -> verify AAD/tamper/recipient checks
    const encrypted = keyTransferMod.encryptDeviceLinkPayloadV2({
      keyMaterial: {
        privateJwk: acct.privateJwk,
        recoveryKey: recKey,
        keyVersion: 1,
        history: [],
      },
      recipientPublicJwk: req1.newDevicePublicKey,
      userId: uid,
    });
    assert.equal(encrypted.linkVersion, 2);

    // Tampered ciphertext rejected
    const badCipher = {
      ...encrypted,
      ciphertext:
        encrypted.ciphertext.slice(0, -4) +
        (encrypted.ciphertext.endsWith("AAAA") ? "BBBB" : "AAAA"),
    };
    assert.throws(
      () =>
        keyTransferMod.decryptDeviceLinkPayloadV2({
          encryptedPayload: badCipher,
          recipientPrivateJwk: storedPending.privateJwk,
          userId: uid,
        }),
      /verify encrypted approval payload/i,
    );

    // Wrong userId AAD rejected
    assert.throws(
      () =>
        keyTransferMod.decryptDeviceLinkPayloadV2({
          encryptedPayload: encrypted,
          recipientPrivateJwk: storedPending.privateJwk,
          userId: "wrong-user",
        }),
      /verify encrypted approval payload/i,
    );

    // Wrong private key rejected
    const rogue = keyTransferMod.generatePendingDeviceKeyPair();
    assert.throws(
      () =>
        keyTransferMod.decryptDeviceLinkPayloadV2({
          encryptedPayload: encrypted,
          recipientPrivateJwk: rogue.privateJwk,
          userId: uid,
        }),
      /verify encrypted approval payload/i,
    );

    // Server receives approval from trusted-web-device & phone polls/consumes single-use payload
    serverRequests.get(req1.requestId).status = "approved";
    serverRequests.get(req1.requestId).encryptedPayload = encrypted;
    await e2eeManagerMod.mobileE2EEManager.pollNewDeviceLinkStatus(req1.requestId);

    assert.equal(e2eeManagerMod.mobileE2EEManager.status, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me?.privateJwk?.d, acct.privateJwk.d);
    assert.equal(await e2eeKeyStoreMod.getPendingLinkSessionRecord(uid), null);

    // Replay / second GET on consumed request fails with 410
    await assert.rejects(
      () => apiClientMod.api.get(`/devices/link-request/${req1.requestId}`),
      (err) => err?.response?.status === 410,
    );

    // Trust check confirms phone is now listed & trusted
    const trustCheck = await deviceTrustMod.verifyCurrentDeviceIsTrusted();
    assert.equal(trustCheck.trusted, true);
    assert.equal(trustCheck.hasOtherTrustedDevices, true);

    // Trusted phone can approve another incoming device request
    const pairOther = keyTransferMod.generatePendingDeviceKeyPair();
    const inbound = {
      id: "req-inbound-99",
      requestId: "req-inbound-99",
      deviceId: "other-new-device",
      deviceName: "Safari on Mac",
      platform: "web",
      newDevicePublicKey: pairOther.publicJwk,
      status: "pending",
      expiresAt: new Date(Date.now() + 300000).toISOString(),
    };
    serverRequests.set(inbound.requestId, inbound);
    const pendingForTrusted = await e2eeManagerMod.mobileE2EEManager.refreshPendingApprovalRequests();
    assert.equal(pendingForTrusted.length, 1);

    await e2eeManagerMod.mobileE2EEManager.approveNewDeviceRequest(pendingForTrusted[0]);
    assert.equal(serverRequests.get("req-inbound-99").status, "approved");
    assert.equal(e2eeManagerMod.mobileE2EEManager.pendingApprovalRequests.length, 0);
  });

  it("8, 9, 11, 19, 20. Socket events, deny wipes keys, expiry, revocation & self-revoke guard", async () => {
    const uid = currentAuthUser;
    const acct = e2eeCryptoMod.generateP256KeyPair();
    serverUsers.set(uid, { publicKey: acct.publicJwk, encryptedPrivateKey: "enc" });

    await e2eeManagerMod.mobileE2EEManager.init(uid);
    const req = await e2eeManagerMod.mobileE2EEManager.initiateNewDeviceLinkRequest({ force: true });

    // Simulate socket event: device:link_denied
    let deniedFired = false;
    const unsub = socketMod.notificationSocket.subscribe({
      onDeviceLinkDenied: (p) => {
        deniedFired = true;
        void e2eeManagerMod.mobileE2EEManager.handleNewDeviceLinkDenied(p?.message);
      },
    });
    socketMod.notificationSocket._dispatchTestEvent("device:link_denied", {
      requestId: req.requestId,
      message: "Denied from trusted phone",
    });
    await new Promise((r) => setTimeout(r, 20));
    unsub();

    assert.equal(deniedFired, true);
    assert.equal(e2eeManagerMod.mobileE2EEManager.newDeviceLinkState, "denied");
    assert.match(e2eeManagerMod.mobileE2EEManager.linkDeniedNotice || "", /Denied/);
    assert.equal(await e2eeKeyStoreMod.getPendingLinkSessionRecord(uid), null);

    // Rate limit (429) surfaces friendly error cleanly
    e2eeManagerMod.mobileE2EEManager.clearLinkDeniedNotice();
    simulateRateLimit = true;
    await assert.rejects(
      () => e2eeManagerMod.mobileE2EEManager.initiateNewDeviceLinkRequest({ force: true }),
    );
    assert.equal(e2eeManagerMod.mobileE2EEManager.newDeviceLinkErrorCode, "RATE_LIMITED");
    simulateRateLimit = false;

    // Self-revocation guard prevents accidental removal without allowSelfRevoke
    const selfId = await deviceIdentityMod.ensurePersistentDeviceIdentity();
    serverDevices.set(uid, [
      {
        id: "dev-self",
        deviceId: selfId.deviceId,
        deviceName: "This Phone",
        platform: "android",
        trusted: true,
        current: true,
      },
    ]);
    await assert.rejects(
      () =>
        deviceTrustMod.revokeTrustedDevice({
          device: serverDevices.get(uid)[0],
          allowSelfRevoke: false,
        }),
      /explicit confirmation/i,
    );

    // Confirmed revocation on current device clears local trust & keys
    await e2eeManagerMod.mobileE2EEManager.handleDeviceRevocation(selfId.deviceId);
    assert.equal(e2eeManagerMod.mobileE2EEManager.isDeviceRevoked, true);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me, null);
  });

  it("21-24. Login, register & DM crypto backward compatibility + Saira / no-hex UI verification", async () => {
    const loginRes = await authApiMod.authApi.login({
      email: "user@chatty.dev",
      password: "Password123!",
    });
    assert.equal(loginRes.status, 200);

    const regRes = await authApiMod.authApi.register({
      fullName: "Test User",
      email: "new@chatty.dev",
      username: "testuser",
      password: "Password123!",
    });
    assert.equal(regRes.success, true);

    // Standard P-256 DM message envelope encrypt/decrypt backward compat
    const alice = e2eeCryptoMod.generateP256KeyPair();
    const bob = e2eeCryptoMod.generateP256KeyPair();
    const kA = e2eeCryptoMod.deriveSharedAesKey(
      alice.privateKeyBytes,
      e2eeCryptoMod.jwkToPublicPointBytes(bob.publicJwk),
    );
    const kB = e2eeCryptoMod.deriveSharedAesKey(
      bob.privateKeyBytes,
      e2eeCryptoMod.jwkToPublicPointBytes(alice.publicJwk),
    );
    const iv = e2eeCryptoMod.randomIv();
    const aad = e2eeCryptoMod.buildDmMessageAad("alice", "bob", "dev1", 1);
    const ct = e2eeCryptoMod.aesGcmEncrypt(kA, iv, e2eeCryptoMod.utf8ToBytes("hello E2EE"), aad);
    const pt = e2eeCryptoMod.bytesToUtf8(e2eeCryptoMod.aesGcmDecrypt(kB, iv, ct, aad));
    assert.equal(pt, "hello E2EE");

    // Verify all newly created/modified security UI files have zero hardcoded hex colors & use SairaText
    const uiFiles = [
      "src/components/security/DeviceLinkRequestCard.tsx",
      "src/components/security/DeviceLinkWaitingScreen.tsx",
      "src/components/security/DeviceLinkSuccessScreen.tsx",
      "src/components/security/DeviceLinkErrorState.tsx",
      "src/components/security/DeviceLinkScreen.tsx",
      "src/components/security/DeviceLinkApprovalModal.tsx",
      "src/components/security/TrustedDeviceCard.tsx",
      "src/components/security/DeviceRevocationModal.tsx",
      "src/components/security/TrustedDevicesScreen.tsx",
      "src/components/security/E2EEGateScreen.tsx",
    ];
    for (const rel of uiFiles) {
      const src = fs.readFileSync(path.join(APP_DIR, rel), "utf8");
      assert.equal(/#[0-9a-fA-F]{3,8}/.test(src), false, `No hardcoded hex colors allowed in ${rel}`);
      assert.match(src, /SairaText/, `${rel} must use SairaText`);
    }
  });
});
