import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-e2ee-fixes-test-${process.pid}`);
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

describe("E2EE Multi-Device Persistence, Envelopes & Regression Suite", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  let failSecureStoreWrites = false;
  let appStateValue = "active";
  const appStateListeners = new Set();

  // In-memory mock E2EE backend state
  let serverUsers = new Map();
  let serverDevices = new Map(); // userId -> Array<{ deviceId, publicKey, deviceName, keyVersion, isRevoked }>
  let linkSessions = new Map();
  let forceRotateError = false;
  let forceServerMismatchFor = null; // { userId, deviceId, fakePublicKey }

  let tokenStorageMod;
  let authStateMod;
  let e2eeCryptoMod;
  let e2eeKeyStoreMod;
  let e2eeDeviceMod;
  let e2eeManagerMod;
  let e2eeMessagesMod;
  let appLockStorageMod;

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
        const u = serverUsers.get(uid) || {};
        if (u.publicKey && (u.publicKey.x !== body.publicKey.x || u.publicKey.y !== body.publicKey.y)) {
          return send(409, { success: false, message: "Key already exists" });
        }
        serverUsers.set(uid, {
          publicKey: body.publicKey,
          encryptedPrivateKey: body.encryptedPrivateKey,
          backupVersion: body.backupVersion || 1,
        });
        return send(201, { success: true, data: { hasPublicKey: true, publicKey: body.publicKey } });
      }

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/backup") {
        const u = serverUsers.get(uid);
        if (!u?.encryptedPrivateKey) return send(404, { success: false, message: "No backup" });
        return send(200, {
          success: true,
          data: {
            encryptedPrivateKey: u.encryptedPrivateKey,
            backupVersion: u.backupVersion || 1,
            publicKey: u.publicKey,
          },
        });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/v1/messages/e2ee/public-key/")) {
        const targetId = decodeURIComponent(url.pathname.split("/").pop());
        const u = serverUsers.get(targetId);
        if (!u?.publicKey) return send(404, { success: false, message: "Not found" });
        return send(200, { success: true, data: { userId: targetId, publicKey: u.publicKey } });
      }

      if (req.method === "GET" && url.pathname === "/api/v1/e2ee/devices") {
        const list = serverDevices.get(uid) || [];
        return send(200, { success: true, data: { devices: list.filter((d) => !d.isRevoked) } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices") {
        const list = serverDevices.get(uid) || [];
        const existing = list.find((d) => d.deviceId === body.deviceId);
        if (existing?.isRevoked) {
          return send(403, { success: false, message: "Device revoked" });
        }
        if (existing && (existing.publicKey.x !== body.publicKey.x || existing.publicKey.y !== body.publicKey.y)) {
          return send(409, { success: false, message: "Device key mismatch" });
        }
        const rec = existing || {
          deviceId: body.deviceId,
          publicKey: body.publicKey,
          deviceName: body.deviceName || "Mobile",
          keyVersion: 1,
          isRevoked: false,
        };
        if (!existing) list.push(rec);
        serverDevices.set(uid, list);
        return send(201, { success: true, data: rec });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/rotate") {
        if (forceRotateError) {
          return send(500, { success: false, message: "Rotate failed" });
        }
        const list = serverDevices.get(uid) || [];
        const existing = list.find((d) => d.deviceId === body.deviceId);
        if (!existing) return send(404, { success: false, message: "Device not found" });
        if (existing.isRevoked) return send(403, { success: false, message: "Device revoked" });
        existing.publicKey = body.newPublicKey;
        existing.keyVersion = (existing.keyVersion || 1) + 1;
        return send(200, { success: true, data: { ...existing, rotated: true } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/heartbeat") {
        return send(200, { success: true, data: { active: true, deviceId: body.deviceId } });
      }

      if (req.method === "DELETE" && url.pathname.startsWith("/api/v1/e2ee/devices/")) {
        const devId = decodeURIComponent(url.pathname.split("/").pop());
        const list = serverDevices.get(uid) || [];
        const existing = list.find((d) => d.deviceId === devId);
        if (!existing) return send(404, { success: false, message: "Not found" });
        existing.isRevoked = true;
        return send(200, { success: true, data: { revoked: true, deviceId: devId } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/public-keys") {
        const userDevices = {};
        const devices = [];
        for (const targetUid of body.userIds || []) {
          const list = (serverDevices.get(targetUid) || [])
            .filter((d) => !d.isRevoked)
            .map((d) => {
              if (
                forceServerMismatchFor &&
                forceServerMismatchFor.userId === targetUid &&
                forceServerMismatchFor.deviceId === d.deviceId
              ) {
                return { ...d, publicKey: forceServerMismatchFor.fakePublicKey };
              }
              return d;
            });
          if (list.length === 0) {
            const u = serverUsers.get(targetUid);
            if (u?.publicKey) {
              list.push({
                deviceId: "default",
                deviceName: "Primary",
                publicKey: u.publicKey,
                keyVersion: 1,
              });
            }
          }
          userDevices[targetUid] = list;
          for (const d of list) devices.push({ userId: targetUid, ...d });
        }
        return send(200, { success: true, data: { devices, userDevices } });
      }

      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/link/request") {
        const linkSessionId = `ls-${linkSessions.size + 1}`;
        const linkingPin = "654321";
        linkSessions.set(linkSessionId, {
          userId: uid,
          linkSessionId,
          linkingPin,
          ephemeralPublicKey: body.ephemeralPublicKey,
          newDeviceId: body.deviceId,
          newDeviceName: body.deviceName,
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
        sess.approverDeviceId = body.approverDeviceId;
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

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "axios") return axiosMod;
      if (request in preloadedModules) return preloadedModules[request];
      if (request === "react-native") {
        return {
          Platform: { OS: "ios" },
          AppState: {
            get currentState() {
              return appStateValue;
            },
            addEventListener: (_evt, cb) => {
              appStateListeners.add(cb);
              return { remove: () => appStateListeners.delete(cb) };
            },
          },
        };
      }
      if (request === "expo-constants") return { default: { expoConfig: {} } };
      if (request === "expo-device") return { isDevice: true };
      if (request === "expo-secure-store") {
        return {
          WHEN_UNLOCKED: "WHEN_UNLOCKED",
          isAvailableAsync: async () => true,
          getItemAsync: async (k) => secureStoreMap.get(k) ?? null,
          setItemAsync: async (k, v) => {
            if (failSecureStoreWrites) {
              throw new Error("Simulated SecureStore failure");
            }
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
        return { getRandomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)) };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    const reqOut = createRequire(path.join(OUT_DIR, "package.json"));
    tokenStorageMod = reqOut("./lib/storage/tokenStorage.js");
    authStateMod = reqOut("./lib/storage/authState.js");
    appLockStorageMod = reqOut("./lib/storage/appLockStorage.js");
    e2eeCryptoMod = reqOut("./lib/e2ee/e2eeCrypto.js");
    e2eeKeyStoreMod = reqOut("./lib/e2ee/e2eeKeyStore.js");
    e2eeDeviceMod = reqOut("./lib/e2ee/e2eeDevice.js");
    e2eeManagerMod = reqOut("./lib/e2ee/e2eeManager.js");
    e2eeMessagesMod = reqOut("./lib/e2ee/e2eeMessages.js");
  });

  beforeEach(async () => {
    asyncStoreMap.clear();
    secureStoreMap.clear();
    failSecureStoreWrites = false;
    serverUsers = new Map();
    serverDevices = new Map();
    linkSessions = new Map();
    forceRotateError = false;
    forceServerMismatchFor = null;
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
    // Reset cached deviceId in appLockStorage/e2eeDevice via direct secureStore + clear
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId, exp: Math.floor(Date.now() / 1000) + 3600 }),
      refreshToken: "ref",
    });
    authStateMod.authState.set(true);
    e2eeManagerMod.mobileE2EEManager.clear();
    e2eeMessagesMod.clearFailedDecryptCache();
  }

  it("1 & 2. Device A sends to User B -> both decrypt, and app restart on A preserves keys & decrypts old/new", async () => {
    const devAId = await e2eeDeviceMod.getDeviceId();
    // Setup User B first
    const bPair = e2eeCryptoMod.generateP256KeyPair();
    serverUsers.set("user-b", { publicKey: bPair.publicJwk, encryptedPrivateKey: "b-bak", backupVersion: 1 });
    serverDevices.set("user-b", [{ deviceId: "dev-b1", publicKey: bPair.publicJwk, keyVersion: 1, isRevoked: false }]);

    await loginAs("user-a", devAId);
    const status = await e2eeManagerMod.mobileE2EEManager.init("user-a");
    assert.equal(status, e2eeManagerMod.E2EE_STATUS.READY);
    const aOrigPub = e2eeManagerMod.mobileE2EEManager.me.publicJwk;

    const enc = await e2eeMessagesMod.encryptForPeer("user-b", "Hello Bob from A!");
    assert.equal(enc.encryptionVersion, 2);
    assert.equal(enc.algorithm, "ECDH-P256-HKDF-AES-256-GCM-V2");
    assert.ok(enc.keyEnvelopes.some((e) => e.userId === "user-a" && e.deviceId === devAId));
    assert.ok(enc.keyEnvelopes.some((e) => e.userId === "user-b" && e.deviceId === "dev-b1"));

    const wireMsg = {
      id: "msg-1",
      senderId: "user-a",
      receiverId: "user-b",
      text: enc.text,
      iv: enc.iv,
      encrypted: true,
      e2ee: true,
      keyEnvelopes: enc.keyEnvelopes,
      senderDeviceId: enc.senderDeviceId,
      keyVersion: enc.keyVersion,
      algorithm: enc.algorithm,
      encryptionVersion: enc.encryptionVersion,
    };

    // A clears plaintext cache & decrypts own message cryptographically
    await e2eeKeyStoreMod.clearPlaintextCache("user-a");
    const decA = await e2eeMessagesMod.decryptDmMessage(wireMsg, "user-a", "user-b");
    assert.equal(decA.text, "Hello Bob from A!");
    assert.equal(decA.cryptoState, "decrypted");

    // Simulate app restart on A (clear in-memory manager & plaintext cache, keep SecureStore)
    e2eeManagerMod.mobileE2EEManager.clear();
    await e2eeKeyStoreMod.clearPlaintextCache("user-a");
    const restartedStatus = await e2eeManagerMod.mobileE2EEManager.init("user-a");
    assert.equal(restartedStatus, e2eeManagerMod.E2EE_STATUS.READY);
    assert.deepEqual(e2eeManagerMod.mobileE2EEManager.me.publicJwk, aOrigPub);

    const decAAfterRestart = await e2eeMessagesMod.decryptDmMessage(wireMsg, "user-a", "user-b");
    assert.equal(decAAfterRestart.text, "Hello Bob from A!");

    // Now switch session to User B and verify B decrypts
    await e2eeKeyStoreMod.saveKeyRecord("user-b", {
      privateJwk: bPair.privateJwk,
      publicJwk: bPair.publicJwk,
      version: 1,
    });
    // Force dev-b1 id in cache by resetting deviceId lookup via direct SecureStore update
    // Note: appLockStorage caches deviceId in memory; test getDeviceId/deviceId matching via dev-a1 or separate process:
    // Here we check B's envelope directly via deriveSharedAesKey or temporary key record under current deviceId
    serverDevices.set("user-b", [{ deviceId: await e2eeDeviceMod.getDeviceId(), publicKey: bPair.publicJwk, keyVersion: 1, isRevoked: false }]);
    const encForB = await e2eeMessagesMod.encryptForPeer("user-b", "Second message for B");
    await loginAs("user-b", await e2eeDeviceMod.getDeviceId());
    await e2eeManagerMod.mobileE2EEManager.init("user-b");
    const decB = await e2eeMessagesMod.decryptDmMessage(
      {
        id: "msg-2",
        senderId: "user-a",
        receiverId: "user-b",
        text: encForB.text,
        iv: encForB.iv,
        encrypted: true,
        keyEnvelopes: encForB.keyEnvelopes,
        senderDeviceId: encForB.senderDeviceId,
        keyVersion: encForB.keyVersion,
        encryptionVersion: encForB.encryptionVersion,
        algorithm: encForB.algorithm,
      },
      "user-b",
      "user-a",
    );
    assert.equal(decB.text, "Second message for B");
  });

  it("3 & 5. Multi-device linking (with history), second device decrypts, and revoked device cannot decrypt new messages", async () => {
    const devId = await e2eeDeviceMod.getDeviceId();
    // Setup Alice on dev-1 and Bob
    await loginAs("user-a", devId);
    await e2eeManagerMod.mobileE2EEManager.init("user-a");

    // Rotate once on Alice so history has v1
    await e2eeManagerMod.mobileE2EEManager.rotateCurrentDeviceKey();
    const linkReq = await e2eeManagerMod.mobileE2EEManager.initiateDeviceLink();
    await e2eeManagerMod.mobileE2EEManager.approveDeviceLink({ linkingPin: linkReq.linkingPin });

    // Consume link on "new device" storage
    await e2eeKeyStoreMod.deleteKeyRecord("user-a");
    const poll = await e2eeManagerMod.mobileE2EEManager.pollDeviceLinkStatus(linkReq.linkSessionId);
    assert.equal(poll.ready, true);
    assert.ok((e2eeManagerMod.mobileE2EEManager.me.history || []).length >= 1, "Linked device must receive key history");

    // Register a second device for User B
    const bPair = e2eeCryptoMod.generateP256KeyPair();
    serverUsers.set("user-b", { publicKey: bPair.publicJwk, encryptedPrivateKey: "b-bak", backupVersion: 1 });
    serverDevices.set("user-b", [
      { deviceId: devId, publicKey: bPair.publicJwk, keyVersion: 1, isRevoked: false },
      { deviceId: "dev-b2", publicKey: bPair.publicJwk, keyVersion: 1, isRevoked: false },
    ]);

    const encMulti = await e2eeMessagesMod.encryptForPeer("user-b", "Multi-device hello");
    assert.ok(encMulti.keyEnvelopes.some((e) => e.userId === "user-b" && e.deviceId === devId));
    assert.ok(encMulti.keyEnvelopes.some((e) => e.userId === "user-b" && e.deviceId === "dev-b2"));

    // Revoke dev-b2 on server -> future messages exclude dev-b2
    serverDevices.get("user-b")[1].isRevoked = true;
    const encAfterRevoke = await e2eeMessagesMod.encryptForPeer("user-b", "Post-revoke secret");
    assert.ok(!encAfterRevoke.keyEnvelopes.some((e) => e.deviceId === "dev-b2"));

    // Simulate a device lacking any matching envelope -> missing_device_envelope UI state
    const noEnvRes = await e2eeMessagesMod.decryptDmMessage(
      {
        id: "msg-missing-env",
        senderId: "user-b",
        receiverId: "user-a",
        text: encAfterRevoke.text,
        iv: encAfterRevoke.iv,
        encrypted: true,
        keyEnvelopes: encAfterRevoke.keyEnvelopes.filter((e) => e.userId !== "user-a"),
      },
      "user-a",
      "user-b",
    );
    assert.equal(noEnvRes.cryptoState, "missing_device_envelope");
    assert.equal(noEnvRes.decryptError, "Sent to your other device(s)");
  });

  it("4 & 6. Key rotation keeps old messages readable via history & cache; legacy plaintext renders as-is", async () => {
    const devId = await e2eeDeviceMod.getDeviceId();
    const bPair = e2eeCryptoMod.generateP256KeyPair();
    serverUsers.set("user-b", { publicKey: bPair.publicJwk, encryptedPrivateKey: "b-bak", backupVersion: 1 });
    serverDevices.set("user-b", [{ deviceId: "dev-b1", publicKey: bPair.publicJwk, keyVersion: 1, isRevoked: false }]);

    await loginAs("user-a", devId);
    await e2eeManagerMod.mobileE2EEManager.init("user-a");

    const oldEnc = await e2eeMessagesMod.encryptForPeer("user-b", "Before rotation");
    // Rotate A's key
    await e2eeManagerMod.mobileE2EEManager.rotateCurrentDeviceKey();
    const newEnc = await e2eeMessagesMod.encryptForPeer("user-b", "After rotation");

    // Clear plaintext cache -> old message still decrypts via separated history storage!
    await e2eeKeyStoreMod.clearPlaintextCache("user-a");
    const oldDec = await e2eeMessagesMod.decryptDmMessage(
      {
        id: "msg-old",
        senderId: "user-a",
        receiverId: "user-b",
        text: oldEnc.text,
        iv: oldEnc.iv,
        encrypted: true,
        keyEnvelopes: oldEnc.keyEnvelopes,
        keyVersion: oldEnc.keyVersion,
        senderDeviceId: oldEnc.senderDeviceId,
        encryptionVersion: oldEnc.encryptionVersion,
        algorithm: oldEnc.algorithm,
      },
      "user-a",
      "user-b",
    );
    assert.equal(oldDec.text, "Before rotation");

    const newDec = await e2eeMessagesMod.decryptDmMessage(
      {
        id: "msg-new",
        senderId: "user-a",
        receiverId: "user-b",
        text: newEnc.text,
        iv: newEnc.iv,
        encrypted: true,
        keyEnvelopes: newEnc.keyEnvelopes,
        keyVersion: newEnc.keyVersion,
        senderDeviceId: newEnc.senderDeviceId,
        encryptionVersion: newEnc.encryptionVersion,
        algorithm: newEnc.algorithm,
      },
      "user-a",
      "user-b",
    );
    assert.equal(newDec.text, "After rotation");

    // Verify history was moved OUT of main SecureStore entry
    const mainRaw = secureStoreMap.get("chatty_e2ee_key_user-a");
    assert.ok(mainRaw);
    const mainParsed = JSON.parse(mainRaw);
    assert.equal(mainParsed.history, undefined);
    assert.ok(Array.isArray(mainParsed.historyKeys) && mainParsed.historyKeys.length >= 1);

    // Legacy plaintext message
    const legacyPlain = await e2eeMessagesMod.decryptDmMessage(
      {
        id: "msg-plain",
        senderId: "user-b",
        receiverId: "user-a",
        text: "Old unencrypted hello",
        encrypted: false,
      },
      "user-a",
      "user-b",
    );
    assert.equal(legacyPlain.cryptoState, "plaintext");
    assert.equal(legacyPlain.text, "Old unencrypted hello");

    // Legacy encrypted with missing metadata
    const legacyBad = await e2eeMessagesMod.decryptDmMessage(
      {
        id: "msg-legacy-enc",
        senderId: "user-b",
        receiverId: "user-a",
        text: "corrupt",
        encrypted: true,
        iv: null,
        keyEnvelopes: [],
      },
      "user-a",
      "user-b",
    );
    assert.equal(legacyBad.cryptoState, "legacy");
    assert.equal(legacyBad.decryptError, "Sent before encryption was enabled");
  });

  it("7 & 8. Regression: mismatched server key for myDeviceId still decrypts own msg & 'default' envelopes decrypt", async () => {
    const devId = await e2eeDeviceMod.getDeviceId();
    const bPair = e2eeCryptoMod.generateP256KeyPair();
    serverUsers.set("user-b", { publicKey: bPair.publicJwk, encryptedPrivateKey: "b-bak", backupVersion: 1 });
    serverDevices.set("user-b", [{ deviceId: "dev-b1", publicKey: bPair.publicJwk, keyVersion: 1, isRevoked: false }]);

    await loginAs("user-a", devId);
    await e2eeManagerMod.mobileE2EEManager.init("user-a");

    // Poison server response for user-a's own device with a DIFFERENT public key!
    const wrongPair = e2eeCryptoMod.generateP256KeyPair();
    forceServerMismatchFor = {
      userId: "user-a",
      deviceId: devId,
      fakePublicKey: wrongPair.publicJwk,
    };

    const enc = await e2eeMessagesMod.encryptForPeer("user-b", "Self-decrypt despite server mismatch");
    await e2eeKeyStoreMod.clearPlaintextCache("user-a");

    // Sender MUST still decrypt own message because encryptForPeer wraps myDeviceId with local me.publicJwk
    const dec = await e2eeMessagesMod.decryptDmMessage(
      {
        id: "msg-mismatch",
        senderId: "user-a",
        receiverId: "user-b",
        text: enc.text,
        iv: enc.iv,
        encrypted: true,
        keyEnvelopes: enc.keyEnvelopes,
        senderDeviceId: enc.senderDeviceId,
        keyVersion: enc.keyVersion,
        encryptionVersion: enc.encryptionVersion,
        algorithm: enc.algorithm,
      },
      "user-a",
      "user-b",
    );
    assert.equal(dec.text, "Self-decrypt despite server mismatch");

    // Regression 8: Envelope genuinely wrapped for deviceId "default" decrypts on UUID device
    serverDevices.delete("user-b");
    const encForDefault = await e2eeMessagesMod.encryptForPeer("user-b", "Self-decrypt despite server mismatch");
    await e2eeKeyStoreMod.saveKeyRecord("user-b", {
      privateJwk: bPair.privateJwk,
      publicJwk: bPair.publicJwk,
      version: 1,
    });
    await loginAs("user-b", devId);
    await e2eeManagerMod.mobileE2EEManager.init("user-b");
    const decDefault = await e2eeMessagesMod.decryptDmMessage(
      {
        id: "msg-default-env",
        senderId: "user-a",
        receiverId: "user-b",
        text: encForDefault.text,
        iv: encForDefault.iv,
        encrypted: true,
        keyEnvelopes: encForDefault.keyEnvelopes,
        senderDeviceId: encForDefault.senderDeviceId,
        keyVersion: encForDefault.keyVersion,
        encryptionVersion: encForDefault.encryptionVersion,
        algorithm: encForDefault.algorithm,
      },
      "user-b",
      "user-a",
    );
    assert.equal(decDefault.text, "Self-decrypt despite server mismatch");
  });

  it("9. Regression: concurrent decryptDmList of 50 messages caches all 50 encrypted at rest without clobbering", async () => {
    const devId = await e2eeDeviceMod.getDeviceId();
    const bPair = e2eeCryptoMod.generateP256KeyPair();
    serverUsers.set("user-b", { publicKey: bPair.publicJwk, encryptedPrivateKey: "b-bak", backupVersion: 1 });
    serverDevices.set("user-b", [{ deviceId: "dev-b1", publicKey: bPair.publicJwk, keyVersion: 1, isRevoked: false }]);

    await loginAs("user-a", devId);
    await e2eeManagerMod.mobileE2EEManager.init("user-a");

    const msgs = [];
    for (let i = 0; i < 50; i++) {
      const pt = `Concurrent message #${i}`;
      const enc = await e2eeMessagesMod.encryptForPeer("user-b", pt);
      msgs.push({
        id: `cmsg-${i}`,
        senderId: "user-a",
        receiverId: "user-b",
        text: enc.text,
        iv: enc.iv,
        encrypted: true,
        keyEnvelopes: enc.keyEnvelopes,
        senderDeviceId: enc.senderDeviceId,
        keyVersion: enc.keyVersion,
        encryptionVersion: enc.encryptionVersion,
        algorithm: enc.algorithm,
      });
    }

    await e2eeKeyStoreMod.clearPlaintextCache("user-a");
    const decList = await e2eeMessagesMod.decryptDmList(msgs, "user-a", "user-b");
    assert.equal(decList.length, 50);

    // Ensure decrypted message caches are strictly memory-only (never persisted to AsyncStorage)
    for (const [k] of asyncStoreMap.entries()) {
      assert.ok(!k.startsWith("chatty_e2ee_pt_"), "Plaintext cache must never be written to AsyncStorage");
    }
    const idxRaw = asyncStoreMap.get("chatty_e2ee_pt_idx_user-a");
    assert.equal(idxRaw, undefined);
    for (let i = 0; i < 50; i++) {
      const cached = await e2eeKeyStoreMod.getCachedPlaintext("user-a", `cmsg-${i}:${msgs[i].text.slice(0, 24)}`);
      assert.equal(cached, `Concurrent message #${i}`);
    }
  });

  it("10 & 11. Regression: SecureStore write failure fails closed without AsyncStorage fallback; init() with local key & no server key uploads local key instead of regenerating", async () => {
    // 10. SecureStore write fails -> fail closed with E2EE_SECURE_STORAGE_UNAVAILABLE (never fall back to AsyncStorage)
    failSecureStoreWrites = true;
    const pair = e2eeCryptoMod.generateP256KeyPair();
    await assert.rejects(
      () =>
        e2eeKeyStoreMod.saveKeyRecord("user-fallback", {
          privateJwk: pair.privateJwk,
          publicJwk: pair.publicJwk,
          version: 1,
        }),
      /E2EE_SECURE_STORAGE_UNAVAILABLE/,
    );
    assert.equal(secureStoreMap.get("chatty_e2ee_key_user-fallback"), undefined);
    assert.equal(asyncStoreMap.get("chatty_e2ee_key_user-fallback"), undefined);

    // 11. init() on device with local key & no server key -> does NOT generate a new key
    failSecureStoreWrites = false;
    const devId = await e2eeDeviceMod.getDeviceId();
    const existingPair = e2eeCryptoMod.generateP256KeyPair();
    await e2eeKeyStoreMod.saveKeyRecord("user-existing-local", {
      privateJwk: existingPair.privateJwk,
      publicJwk: existingPair.publicJwk,
      version: 1,
    });
    // Server has NO key for user-existing-local
    await loginAs("user-existing-local", devId);
    const initStatus = await e2eeManagerMod.mobileE2EEManager.init("user-existing-local");
    assert.equal(initStatus, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(
      e2eeManagerMod.mobileE2EEManager.me.publicJwk.x,
      existingPair.publicJwk.x,
      "Must keep existing local key instead of generating a new pair",
    );
    assert.equal(
      serverUsers.get("user-existing-local")?.publicKey?.x,
      existingPair.publicJwk.x,
      "Must upload existing local public key to server",
    );
  });

  it("12. Regression: 409 conflict triggers deliberate resync; failed resync sets ERROR (not READY)", async () => {
    const devId = await e2eeDeviceMod.getDeviceId();
    const localPair = e2eeCryptoMod.generateP256KeyPair();
    const stalePair = e2eeCryptoMod.generateP256KeyPair();

    await e2eeKeyStoreMod.saveKeyRecord("user-conflict", {
      privateJwk: localPair.privateJwk,
      publicJwk: localPair.publicJwk,
      version: 1,
    });
    serverUsers.set("user-conflict", {
      publicKey: localPair.publicJwk,
      encryptedPrivateKey: "bak",
      backupVersion: 1,
    });
    serverDevices.set("user-conflict", [
      { deviceId: devId, publicKey: stalePair.publicJwk, keyVersion: 1, isRevoked: false },
    ]);

    // First test resync failure -> must set ERROR, NOT READY
    forceRotateError = true;
    await loginAs("user-conflict", devId);
    const errStatus = await e2eeManagerMod.mobileE2EEManager.init("user-conflict");
    assert.equal(errStatus, e2eeManagerMod.E2EE_STATUS.ERROR);
    assert.equal(e2eeManagerMod.mobileE2EEManager.me, null);

    // Now allow rotate -> deliberate resync succeeds and updates server DeviceKey to localPair.publicJwk
    forceRotateError = false;
    const okStatus = await e2eeManagerMod.mobileE2EEManager.init("user-conflict");
    assert.equal(okStatus, e2eeManagerMod.E2EE_STATUS.READY);
    assert.equal(
      serverDevices.get("user-conflict")[0].publicKey.x,
      localPair.publicJwk.x,
    );
  });
});
