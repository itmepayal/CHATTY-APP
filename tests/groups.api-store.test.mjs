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
const OUT_DIR = path.join(os.tmpdir(), `chatty-groups-test-${process.pid}`);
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

function createReactStub() {
  const states = [];
  const refs = [];
  const callbacks = [];
  const memos = [];
  const effects = [];
  let idxState = 0;
  let idxRef = 0;
  let idxCb = 0;
  let idxMemo = 0;
  let idxEffect = 0;

  const depsChanged = (prev, next) => {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    return next.some((v, i) => !Object.is(v, prev[i]));
  };

  return {
    stub: {
      Fragment: Symbol.for("react.fragment"),
      useSyncExternalStore(_sub, getSnap) {
        return getSnap();
      },
      useState(init) {
        const i = idxState++;
        if (!(i in states)) {
          states[i] = typeof init === "function" ? init() : init;
        }
        return [
          states[i],
          (val) => {
            states[i] = typeof val === "function" ? val(states[i]) : val;
          },
        ];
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
          effects[i] = { fn, deps };
        }
      },
    },
    reset() {
      states.length = 0;
      refs.length = 0;
      callbacks.length = 0;
      memos.length = 0;
      effects.length = 0;
    },
  };
}

describe("Groups API, Group E2EE, Groups Store & Socket Sync", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  const recordedRequests = [];
  let routeHandler = null;

  let tokenStorageMod;
  let authStateMod;
  let socketMod;
  let groupsApiMod;
  let scheduledApiMod;
  let e2eeCryptoMod;
  let e2eeKeyStoreMod;
  let e2eeManagerMod;
  let e2eeGroupMod;
  let groupsStoreMod;
  let useGroupsMod;
  const reactHarness = createReactStub();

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
        path.join(APP_DIR, "src/lib/api/messages.api.ts"),
        path.join(APP_DIR, "src/lib/api/scheduled.api.ts"),
        path.join(APP_DIR, "src/lib/api/groups.api.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/messages/chatLockManager.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2ee.api.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeCrypto.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeDevice.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeKeyStore.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeManager.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeMessages.ts"),
        path.join(APP_DIR, "src/lib/e2ee/e2eeGroup.ts"),
        path.join(APP_DIR, "src/lib/groups/groupsStore.ts"),
        path.join(APP_DIR, "src/hooks/useGroups.ts"),
      ],
      { cwd: APP_DIR },
    );

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawText = Buffer.concat(chunks).toString("utf8");
      const contentType = String(req.headers["content-type"] || "");
      let body = undefined;
      if (rawText && contentType.includes("application/json")) {
        body = JSON.parse(rawText);
      }
      recordedRequests.push({
        method: req.method,
        pathname: url.pathname,
        query: Object.fromEntries(url.searchParams.entries()),
        headers: req.headers,
        body,
        rawText,
      });

      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (routeHandler) {
        await routeHandler(req, url, body, rawText, send);
        return;
      }
      send(200, { success: true, data: {} });
    });

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    if (!globalThis.crypto?.getRandomValues) {
      globalThis.crypto = crypto.webcrypto;
    }

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request in preloadedModules) return preloadedModules[request];
      if (request === "axios") return axiosMod;
      if (request === "react") return reactHarness.stub;
      if (request === "react-native") {
        return {
          Platform: { OS: "ios" },
          AppState: {
            currentState: "active",
            addEventListener: () => ({ remove() {} }),
          },
        };
      }
      if (request === "expo-constants") return { default: { expoConfig: {} } };
      if (request === "expo-device") return { isDevice: true, modelName: "TestDevice" };
      if (request === "expo-crypto") {
        return {
          getRandomValues: (arr) => crypto.webcrypto.getRandomValues(arr),
          getRandomBytes: (n) => new Uint8Array(crypto.randomBytes(n)),
        };
      }
      if (request === "expo-secure-store") {
        return {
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
      return originalLoad.call(this, request, parent, isMain);
    };

    tokenStorageMod = reqFromApp(path.join(OUT_DIR, "lib/storage/tokenStorage.js"));
    authStateMod = reqFromApp(path.join(OUT_DIR, "lib/storage/authState.js"));
    socketMod = reqFromApp(path.join(OUT_DIR, "lib/realtime/notificationSocket.js"));
    groupsApiMod = reqFromApp(path.join(OUT_DIR, "lib/api/groups.api.js"));
    scheduledApiMod = reqFromApp(path.join(OUT_DIR, "lib/api/scheduled.api.js"));
    e2eeCryptoMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeCrypto.js"));
    e2eeKeyStoreMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeKeyStore.js"));
    e2eeManagerMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeManager.js"));
    e2eeGroupMod = reqFromApp(path.join(OUT_DIR, "lib/e2ee/e2eeGroup.js"));
    groupsStoreMod = reqFromApp(path.join(OUT_DIR, "lib/groups/groupsStore.js"));
    useGroupsMod = reqFromApp(path.join(OUT_DIR, "hooks/useGroups.js"));
  });

  after(async () => {
    groupsStoreMod?.groupsStore?._teardownForTests?.();
    if (originalLoad) Module._load = originalLoad;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    recordedRequests.length = 0;
    routeHandler = null;
    asyncStoreMap.clear();
    secureStoreMap.clear();
    reactHarness.reset();
    e2eeGroupMod.clearAllGroupKeyCache();
    groupsStoreMod.groupsStore._teardownForTests();
    groupsStoreMod.groupsStore.reset();
    e2eeManagerMod.mobileE2EEManager.status = e2eeManagerMod.E2EE_STATUS.NOT_CONFIGURED;
    e2eeManagerMod.mobileE2EEManager.me = null;
    e2eeManagerMod.mobileE2EEManager.currentUserId = null;

    await tokenStorageMod.tokenStorage.set(
      makeJwt({ userId: "u1", exp: Math.floor(Date.now() / 1000) + 3600 }),
    );
    authStateMod.authState.set(true);
  });

  it("calls all 14 group APIs with verified HTTP methods, paths, and payloads", async () => {
    routeHandler = (_req, url, body, _raw, send) => {
      const p = url.pathname;
      if (p === "/api/v1/groups/g1/messages/m1/me") {
        return send(200, { success: true, data: { groupId: "g1", messageId: "m1" } });
      }
      if (p === "/api/v1/groups/g1/messages/m1/pin") {
        return send(200, {
          success: true,
          data: { groupId: "g1", messageId: "m1", isPinned: true, pinnedBy: "u1" },
        });
      }
      if (p === "/api/v1/groups/g1/messages/m1/star") {
        return send(200, {
          success: true,
          data: { groupId: "g1", messageId: "m1", isStarred: true, userId: "u1" },
        });
      }
      if (p === "/api/v1/groups/g1/messages/m1/reactions" && _req.method === "POST") {
        return send(200, {
          success: true,
          data: {
            messageId: "m1",
            reactions: [{ userId: "u1", emoji: "🔥" }],
            summary: [{ emoji: "🔥", count: 1, users: [{ id: "u1", fullName: "Alice" }] }],
            total: 1,
            action: "added",
          },
        });
      }
      if (p === "/api/v1/groups/g1/messages/m1/reactions" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            messageId: "m1",
            total: 1,
            summary: [{ emoji: "🔥", count: 1, users: [{ id: "u1", fullName: "Alice" }] }],
            reactions: [{ userId: "u1", emoji: "🔥" }],
          },
        });
      }
      if (p === "/api/v1/groups/g1/messages/m1/thread" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            parentMessage: { id: "m1", groupId: "g1", text: "Root" },
            replies: [{ id: "r1", groupId: "g1", text: "Reply 1" }],
            totalReplies: 1,
            page: 1,
            limit: 50,
            totalPages: 1,
            isGroup: true,
            groupId: "g1",
          },
        });
      }
      if (p === "/api/v1/groups/g1/messages/m1/thread" && _req.method === "POST") {
        return send(201, {
          success: true,
          data: {
            id: "r2",
            reply: { id: "r2", groupId: "g1", senderId: "u1", text: body.text },
            parentMessage: { id: "m1", threadReplyCount: 2, threadLastReplyAt: "2026-12-02T18:00:00Z" },
          },
        });
      }
      if (p === "/api/v1/groups/g1/polls" && _req.method === "POST") {
        return send(201, {
          success: true,
          data: {
            message: { id: "pm1", groupId: "g1", messageType: "poll", poll: { question: body.question, options: [] } },
            poll: { question: body.question, options: [] },
          },
        });
      }
      if (p === "/api/v1/groups/g1/messages/pm1/poll/vote") {
        return send(200, {
          success: true,
          data: { messageId: "pm1", isGroup: true, groupId: "g1", poll: { question: "Q", options: [] } },
        });
      }
      if (p === "/api/v1/groups/g1/messages/pm1/poll/close") {
        return send(200, {
          success: true,
          data: { messageId: "pm1", isGroup: true, groupId: "g1", poll: { question: "Q", isClosed: true, options: [] } },
        });
      }
      if (p === "/api/v1/groups/g1/messages/pm1/poll" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: { messageId: "pm1", isGroup: true, groupId: "g1", poll: { question: "Q", options: [] } },
        });
      }
      if (p === "/api/v1/groups/g1/disappearing" && _req.method === "PATCH") {
        return send(200, {
          success: true,
          data: { groupId: "g1", disappearAfter: body.seconds, updatedBy: "u1" },
        });
      }
      if (p === "/api/v1/groups/g1/messages/m2/view-once/open") {
        return send(200, {
          success: true,
          data: { success: true, messageId: "m2", viewOnceExpired: false },
        });
      }
      if (p === "/api/v1/groups/g1/schedule" && _req.method === "POST") {
        return send(201, {
          success: true,
          data: { _id: "sch1", groupId: "g1", messageType: "group", text: body.text, scheduledFor: body.scheduledFor, status: "pending" },
        });
      }
      send(404, { success: false, message: "Not found" });
    };

    const gApi = groupsApiMod.groupsApi;
    const d1 = await gApi.deleteGroupMessageForMe("g1", "m1");
    assert.equal(d1.messageId, "m1");

    const d2 = await gApi.togglePinGroupMessage("g1", "m1");
    assert.equal(d2.isPinned, true);

    const d3 = await gApi.toggleStarGroupMessage("g1", "m1");
    assert.equal(d3.isStarred, true);

    const d4 = await gApi.toggleGroupReaction("g1", "m1", { emoji: "🔥" });
    assert.equal(d4.action, "added");

    const d5 = await gApi.getGroupReactionDetails("g1", "m1");
    assert.equal(d5.total, 1);

    const d6 = await gApi.getGroupThread("g1", "m1", { page: 2, limit: 25 });
    assert.equal(d6.totalReplies, 1);

    const d7 = await gApi.sendGroupThreadReply("g1", "m1", { text: "Reply 2" });
    assert.equal(d7.reply.id, "r2");

    const d8 = await gApi.createGroupPoll("g1", {
      question: "Lunch?",
      options: ["Pizza", "Tacos"],
      allowMultipleAnswers: false,
      isAnonymous: true,
    });
    assert.equal(d8.message.id, "pm1");

    const d9 = await gApi.voteGroupPoll("g1", "pm1", ["opt1"]);
    assert.equal(d9.groupId, "g1");

    const d10 = await gApi.closeGroupPoll("g1", "pm1");
    assert.equal(d10.poll.isClosed, true);

    const d11 = await gApi.getGroupPollDetails("g1", "pm1");
    assert.equal(d11.isGroup, true);

    const d12 = await gApi.setGroupDisappearing("g1", 86400);
    assert.equal(d12.disappearAfter, 86400);

    const d13 = await gApi.markGroupViewOnceOpened("g1", "m2");
    assert.equal(d13.messageId, "m2");

    const d14 = await gApi.scheduleGroupMessage("g1", {
      text: "Hello tomorrow",
      scheduledFor: "2026-12-05T10:00:00.000Z",
    });
    assert.equal(d14._id, "sch1");

    assert.equal(recordedRequests.length, 14);
    assert.equal(recordedRequests[5].query.page, "2");
    assert.equal(recordedRequests[5].query.limit, "25");
    assert.deepEqual(recordedRequests[8].body, { optionIds: ["opt1"] });
    assert.deepEqual(recordedRequests[11].body, { seconds: 86400 });
  });

  it("encrypts/decrypts group keys & messages matching ECDH P-256 + HKDF-SHA256 + AES-GCM and handles E2EE store flows + rollbacks + sockets", async () => {
    const aliceKeys = e2eeCryptoMod.generateP256KeyPair();
    const bobKeys = e2eeCryptoMod.generateP256KeyPair();

    e2eeManagerMod.mobileE2EEManager.currentUserId = "u1";
    e2eeManagerMod.mobileE2EEManager.status = e2eeManagerMod.E2EE_STATUS.READY;
    e2eeManagerMod.mobileE2EEManager.me = {
      userId: "u1",
      privateJwk: aliceKeys.privateJwk,
      publicJwk: aliceKeys.publicJwk,
      version: 1,
      history: [{ version: 1, privateJwk: aliceKeys.privateJwk, publicJwk: aliceKeys.publicJwk }],
    };

    const serverKeys = [];
    let failNextDeleteForMe = true;
    let failNextVote = true;
    let e2eeHasBackup = false;

    routeHandler = (_req, url, body, _raw, send) => {
      const p = url.pathname;
      if (p === "/api/v1/e2ee/status") {
        return send(200, {
          success: true,
          data: { hasPublicKey: e2eeHasBackup, hasKey: e2eeHasBackup, hasBackup: e2eeHasBackup },
        });
      }
      if (p === "/api/v1/e2ee/public-keys") {
        return send(200, {
          success: true,
          data: {
            publicKeys: { u1: aliceKeys.publicJwk, u2: bobKeys.publicJwk },
            keys: [
              { userId: "u1", publicKey: aliceKeys.publicJwk },
              { userId: "u2", publicKey: bobKeys.publicJwk },
            ],
          },
        });
      }
      if (p === "/api/v1/groups/g1/keys" && _req.method === "POST") {
        for (const e of body.keys) {
          serverKeys.push({
            version: e.version,
            userId: e.userId,
            wrappedKey: e.wrappedKey,
            iv: e.iv,
            wrappedBy: "u1",
            wrapperPublicKey: aliceKeys.publicJwk,
          });
        }
        return send(200, { success: true, data: { latestVersion: body.version, saved: body.keys.length } });
      }
      if (p === "/api/v1/groups/g1/keys" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            latestVersion: 1,
            keys: serverKeys.filter((k) => k.userId === "u1"),
          },
        });
      }
      if (p === "/api/v1/groups/g1/keys/pending") {
        return send(200, { success: true, data: { notEncrypted: false, latestVersion: 1, pending: [] } });
      }
      if (p === "/api/v1/groups" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: [
            {
              _id: "g1",
              name: "Engineering",
              owner: "u1",
              e2ee: true,
              latestKeyVersion: 1,
              disappearAfter: 0,
              whoCanPin: "all",
              members: [
                { userId: { _id: "u1", fullName: "Alice" }, role: "admin" },
                { userId: { _id: "u2", fullName: "Bob" }, role: "member" },
              ],
            },
          ],
        });
      }
      if (p === "/api/v1/groups/g1" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            _id: "g1",
            name: "Engineering",
            owner: "u1",
            e2ee: true,
            latestKeyVersion: 1,
            disappearAfter: 0,
            whoCanPin: "all",
            members: [
              { userId: { _id: "u1", fullName: "Alice" }, role: "admin" },
              { userId: { _id: "u2", fullName: "Bob" }, role: "member" },
            ],
          },
        });
      }
      if (p === "/api/v1/groups/g1/messages" && _req.method === "GET") {
        return send(200, { success: true, data: [] });
      }
      if (p === "/api/v1/groups/g1/messages" && _req.method === "POST") {
        return send(201, {
          success: true,
          data: {
            id: "gm1",
            groupId: "g1",
            senderId: "u1",
            text: "encrypted-server-cipher",
            encrypted: true,
            e2ee: true,
            iv: "iv123",
            keyVersion: 1,
            reactions: [],
            poll: {
              question: "Deploy?",
              type: "single",
              options: [
                { _id: "o1", text: "Yes", voteCount: 0, votes: [] },
                { _id: "o2", text: "No", voteCount: 0, votes: [] },
              ],
              isAnonymous: false,
              allowMultipleAnswers: false,
              canChangeVote: true,
              isClosed: false,
              createdBy: "u1",
              totalVotes: 0,
            },
            createdAt: "2026-12-02T18:00:00.000Z",
          },
        });
      }
      if (p === "/api/v1/groups/g1/messages/gm1/me" && _req.method === "DELETE") {
        if (failNextDeleteForMe) {
          failNextDeleteForMe = false;
          return send(500, { success: false, message: "Server failure" });
        }
        return send(200, { success: true, data: { groupId: "g1", messageId: "gm1" } });
      }
      if (p === "/api/v1/groups/g1/messages/gm2/poll/vote" && _req.method === "POST") {
        if (failNextVote) {
          failNextVote = false;
          return send(409, { success: false, message: "Conflict" });
        }
        return send(200, {
          success: true,
          data: {
            messageId: "gm2",
            isGroup: true,
            groupId: "g1",
            poll: {
              question: "Deploy?",
              type: "single",
              options: [
                { _id: "o1", text: "Yes", voteCount: 1, percentage: 100, hasVoted: true, votes: ["u1"] },
                { _id: "o2", text: "No", voteCount: 0, percentage: 0, hasVoted: false, votes: [] },
              ],
              isAnonymous: false,
              allowMultipleAnswers: false,
              canChangeVote: true,
              isClosed: false,
              createdBy: "u1",
              totalVotes: 1,
            },
          },
        });
      }
      if (p === "/api/v1/groups/g1/messages/gm2/thread" && _req.method === "POST") {
        return send(201, {
          success: true,
          data: {
            reply: {
              id: "tr1",
              groupId: "g1",
              senderId: "u1",
              text: body.text,
              encrypted: body.encrypted,
              e2ee: body.e2ee,
              iv: body.iv,
              keyVersion: body.keyVersion,
              createdAt: "2026-12-02T18:05:00.000Z",
            },
            parentMessage: { id: "gm2", threadReplyCount: 1, threadLastReplyAt: "2026-12-02T18:05:00.000Z" },
          },
        });
      }
      if (p === "/api/v1/groups/g1/schedule" && _req.method === "POST") {
        return send(201, {
          success: true,
          data: {
            _id: "gs1",
            groupId: "g1",
            senderId: "u1",
            messageType: "group",
            text: body.text,
            iv: body.iv,
            e2ee: body.e2ee,
            groupKeyVersion: body.groupKeyVersion,
            encryptionVersion: body.encryptionVersion,
            algorithm: body.algorithm,
            senderDeviceId: body.senderDeviceId,
            scheduledFor: body.scheduledFor,
            status: "pending",
          },
        });
      }
      if (p === "/api/v1/scheduled" && _req.method === "GET") {
        const lastSchedReq = recordedRequests.find(
          (r) => r.pathname === "/api/v1/groups/g1/schedule",
        );
        return send(200, {
          success: true,
          data: [
            {
              _id: "gs1",
              groupId: "g1",
              senderId: "u1",
              messageType: "group",
              text: lastSchedReq.body.text,
              iv: lastSchedReq.body.iv,
              e2ee: true,
              groupKeyVersion: lastSchedReq.body.groupKeyVersion,
              encryptionVersion: lastSchedReq.body.encryptionVersion,
              algorithm: lastSchedReq.body.algorithm,
              senderDeviceId: lastSchedReq.body.senderDeviceId,
              scheduledFor: lastSchedReq.body.scheduledFor,
              status: "pending",
            },
          ],
        });
      }
      if (p === "/api/v1/groups/g1/messages/vo1/view-once/open") {
        return send(200, { success: true, data: { success: true, messageId: "vo1", viewOnceExpired: false } });
      }
      send(200, { success: true, data: {} });
    };

    // Provision key v1 and verify encrypt/decrypt roundtrip
    const ver = await e2eeGroupMod.provisionGroupKey("g1", ["u1", "u2"], 1);
    assert.equal(ver, 1);

    // Clear cache and force loadGroupKeys from mock server (with Bob unwrapping via his key too)
    e2eeGroupMod.clearAllGroupKeyCache();
    const loadedVer = await e2eeGroupMod.loadGroupKeys("g1", { force: true });
    assert.equal(loadedVer, 1);

    const enc = await e2eeGroupMod.encryptGroupText("g1", "Secret Group Message");
    assert.equal(enc.keyVersion, 1);
    assert.equal(enc.encryptionVersion, 2);
    assert.notEqual(enc.text, "Secret Group Message");
    const plain = await e2eeGroupMod.decryptGroupText("g1", enc.keyVersion, enc.text, enc.iv, {
      senderId: "u1",
      encryptionVersion: enc.encryptionVersion,
      algorithm: enc.algorithm,
    });
    assert.equal(plain, "Secret Group Message");

    // Store lifecycle & E2EE message send
    const store = groupsStoreMod.groupsStore;
    await store.fetchGroups();
    await store.fetchGroupMessages("g1");
    await store.sendMessage("g1", { text: "Deploy check" });

    // Confirm wire send was encrypted
    const sendReq = recordedRequests.find(
      (r) => r.pathname === "/api/v1/groups/g1/messages" && r.method === "POST",
    );
    assert.ok(sendReq.rawText.includes("encrypted"));
    assert.ok(!sendReq.rawText.includes("Deploy check"));

    // Optimistic deleteForMe rollback on 500 error, then succeed
    await assert.rejects(() => store.deleteForMe("g1", "gm1"));
    assert.equal(store.getState().messagesByGroup.g1.length, 1);
    await store.deleteForMe("g1", "gm1");
    assert.equal(store.getState().messagesByGroup.g1.length, 0);

    // Re-insert via socket group:newMessage (encrypted!)
    const incomingEnc = await e2eeGroupMod.encryptGroupText("g1", "Incoming Encrypted");
    socketMod.notificationSocket._dispatchTestEvent("group:newMessage", {
      id: "gm2",
      groupId: "g1",
      senderId: "u1",
      text: incomingEnc.text,
      encrypted: true,
      e2ee: true,
      iv: incomingEnc.iv,
      keyVersion: 1,
      encryptionVersion: incomingEnc.encryptionVersion,
      algorithm: incomingEnc.algorithm,
      poll: {
        question: "Deploy?",
        type: "single",
        options: [
          { _id: "o1", text: "Yes", voteCount: 0, votes: [] },
          { _id: "o2", text: "No", voteCount: 0, votes: [] },
        ],
        isAnonymous: false,
        allowMultipleAnswers: false,
        canChangeVote: true,
        isClosed: false,
        createdBy: "u1",
        totalVotes: 0,
      },
      createdAt: "2026-12-02T18:01:00.000Z",
    });

    // Wait briefly for async decrypt in socket handler
    await new Promise((r) => setTimeout(r, 30));
    const gm2 = store.getState().messagesByGroup.g1.find((m) => m.id === "gm2");
    assert.equal(gm2.text, "Incoming Encrypted");

    // Optimistic poll vote rollback on 409, then success
    await assert.rejects(() => store.votePoll("g1", "gm2", ["o1"]));
    assert.equal(store.getState().messagesByGroup.g1[0].poll.totalVotes, 0);
    await store.votePoll("g1", "gm2", ["o1"]);
    assert.equal(store.getState().messagesByGroup.g1[0].poll.totalVotes, 1);

    // Thread reply E2EE
    await store.openThread("g1", gm2);
    const reply = await store.sendThreadReply("g1", "gm2", { text: "Thread E2EE" });
    assert.equal(reply.text, "Thread E2EE");
    const threadReq = recordedRequests.find(
      (r) => r.pathname === "/api/v1/groups/g1/messages/gm2/thread" && r.method === "POST",
    );
    assert.equal(threadReq.body.e2ee, true);
    assert.notEqual(threadReq.body.text, "Thread E2EE");

    // Schedule group message E2EE + decrypt on fetchScheduled
    const sched = await store.scheduleGroupMessage("g1", {
      text: "Scheduled secret",
      scheduledFor: "2026-12-06T09:00:00.000Z",
    });
    assert.equal(sched.text, "Scheduled secret");
    const schedReq = recordedRequests.find(
      (r) => r.pathname === "/api/v1/groups/g1/schedule" && r.method === "POST",
    );
    assert.equal(schedReq.body.e2ee, true);
    assert.notEqual(schedReq.body.text, "Scheduled secret");

    const fetchedSched = await store.fetchScheduled("g1");
    assert.equal(fetchedSched[0].text, "Scheduled secret");

    // View-once group message opens and strips local media URL
    socketMod.notificationSocket._dispatchTestEvent("group:newMessage", {
      id: "vo1",
      groupId: "g1",
      senderId: "u2",
      text: "",
      isViewOnce: true,
      viewOnceExpired: false,
      viewOnceViewedBy: [],
      image: { url: "https://cdn.example.com/secret.jpg" },
      createdAt: "2026-12-02T18:02:00.000Z",
    });
    await store.openViewOnce("g1", "vo1");
    const vo1 = store.getState().messagesByGroup.g1.find((m) => m.id === "vo1");
    assert.equal(vo1.viewOnceExpired, true);
    assert.equal(vo1.image, null);

    // Socket events: disappearing, pin, star, reaction
    socketMod.notificationSocket._dispatchTestEvent("groupDisappearingUpdated", {
      groupId: "g1",
      disappearAfter: 604800,
    });
    assert.equal(store.getState().groups[0].disappearAfter, 604800);

    socketMod.notificationSocket._dispatchTestEvent("group:messageStarred", {
      groupId: "g1",
      messageId: "gm2",
      isStarred: true,
    });
    assert.equal(
      store.getState().messagesByGroup.g1.find((m) => m.id === "gm2").isStarred,
      true,
    );

    socketMod.notificationSocket._dispatchTestEvent("groupMessageReaction", {
      groupId: "g1",
      messageId: "gm2",
      reactions: [{ userId: "u2", emoji: "❤️" }],
    });
    assert.equal(
      store.getState().messagesByGroup.g1.find((m) => m.id === "gm2").reactions[0].emoji,
      "❤️",
    );

    // Ensure no plaintext fallback when E2EE keys are unavailable on an encrypted group
    e2eeHasBackup = true;
    e2eeManagerMod.mobileE2EEManager.me = null;
    e2eeManagerMod.mobileE2EEManager.status = e2eeManagerMod.E2EE_STATUS.RESTORE_REQUIRED;
    e2eeManagerMod.mobileE2EEManager.lastError = "Encryption keys need restore.";
    await assert.rejects(
      () => store.sendMessage("g1", { text: "Should fail safely" }),
      /encryption keys/i,
    );
  });

  it("integrates ALL remaining group CRUD, role, invite, count, location, key sync, call history & socket flows", async () => {
    const store = groupsStoreMod.groupsStore;
    const api = groupsApiMod.groupsApi;
    store.subscribe(() => {});

    let invitesList = [
      {
        id: "inv1",
        groupId: "g2",
        groupName: "Design Team",
        memberCount: 3,
        inviter: { id: "u2", fullName: "Bob", username: "bob" },
        expiresAt: "2026-12-10T00:00:00.000Z",
      },
      {
        id: "inv2",
        groupId: "g3",
        groupName: "Random",
        memberCount: 2,
        inviter: { id: "u3", fullName: "Cara", username: "cara" },
        expiresAt: "2026-12-10T00:00:00.000Z",
      },
    ];

    routeHandler = (req, url, body, raw, send) => {
      const p = url.pathname;
      if (p === "/api/v1/groups" && req.method === "GET") {
        return send(200, {
          success: true,
          data: [
            {
              id: "g1",
              name: "Alpha",
              owner: "u1",
              archived: true,
              keyVersion: 2,
              members: [
                { id: "u1", fullName: "Alice", role: "admin" },
                { id: "u2", fullName: "Bob", role: "member" },
              ],
            },
          ],
        });
      }
      if (p === "/api/v1/groups" && req.method === "POST") {
        return send(201, {
          success: true,
          data: {
            id: "gNew",
            name: body?.name || "Created",
            owner: "u1",
            archived: false,
            keyVersion: 0,
            members: [
              { id: "u1", fullName: "Alice", role: "admin" },
              { id: "u2", fullName: "Bob", role: "member" },
            ],
          },
        });
      }
      if (p === "/api/v1/groups/g1" && req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            id: "g1",
            name: "Alpha",
            owner: "u1",
            archived: false,
            keyVersion: 2,
            members: [
              { id: "u1", fullName: "Alice", role: "admin" },
              { id: "u2", fullName: "Bob", role: "member" },
            ],
          },
        });
      }
      if (p === "/api/v1/groups/g1" && req.method === "PATCH") {
        return send(200, {
          success: true,
          data: {
            id: "g1",
            name: body?.name || "Alpha Updated",
            whoCanPin: body?.whoCanPin || "admins",
            mentionAllPermission: body?.mentionAllPermission || "admins_only",
            owner: "u1",
            members: [
              { id: "u1", fullName: "Alice", role: "admin" },
              { id: "u2", fullName: "Bob", role: "member" },
            ],
          },
        });
      }
      if (p === "/api/v1/groups/g1/members" && req.method === "POST") {
        return send(200, {
          success: true,
          data: {
            id: "g1",
            name: "Alpha",
            owner: "u1",
            members: [
              { id: "u1", fullName: "Alice", role: "admin" },
              { id: "u2", fullName: "Bob", role: "member" },
              { id: "u3", fullName: "Cara", role: "member" },
            ],
          },
        });
      }
      if (p === "/api/v1/groups/g1/members/u2/role" && req.method === "PATCH") {
        return send(200, {
          success: true,
          data: {
            id: "g1",
            name: "Alpha",
            owner: "u1",
            members: [
              { id: "u1", fullName: "Alice", role: "admin" },
              { id: "u2", fullName: "Bob", role: body.role },
            ],
          },
        });
      }
      if (p === "/api/v1/groups/g1/members/u3" && req.method === "DELETE") {
        return send(200, {
          success: true,
          data: {
            id: "g1",
            name: "Alpha",
            owner: "u1",
            members: [
              { id: "u1", fullName: "Alice", role: "admin" },
              { id: "u2", fullName: "Bob", role: "admin" },
            ],
          },
        });
      }
      if (p === "/api/v1/groups/g1/archive") {
        return send(200, {
          success: true,
          data: { groupId: "g1", archived: req.method === "PUT" },
        });
      }
      if (p === "/api/v1/groups/g1/messages/count") {
        return send(200, { success: true, data: { count: 42 } });
      }
      if (p === "/api/v1/groups/g1/seen") {
        return send(200, { success: true, data: { count: 2 } });
      }
      if (p === "/api/v1/groups/invites/my") {
        return send(200, { success: true, data: invitesList });
      }
      if (p === "/api/v1/groups/invites/inv1/accept") {
        invitesList = invitesList.filter((i) => i.id !== "inv1");
        return send(200, {
          success: true,
          data: { success: true, groupId: "g2", groupName: "Design Team" },
        });
      }
      if (p === "/api/v1/groups/invites/inv2/decline") {
        invitesList = invitesList.filter((i) => i.id !== "inv2");
        return send(200, {
          success: true,
          data: { success: true, message: "Invitation declined." },
        });
      }
      if (p === "/api/v1/groups/g1/invites" && req.method === "POST") {
        return send(201, {
          success: true,
          data: { id: "invNew", groupId: "g1", inviteeId: body.userId, status: "pending" },
        });
      }
      if (p === "/api/v1/groups/g1/location" && req.method === "POST") {
        if (body.mode === "current") {
          return send(201, {
            success: true,
            data: {
              id: "locMsg1",
              groupId: "g1",
              senderId: "u1",
              location: { lat: body.lat, lng: body.lng, isLive: false },
              createdAt: "2026-12-02T18:10:00.000Z",
            },
          });
        }
        return send(201, {
          success: true,
          data: {
            message: {
              id: "locMsg2",
              groupId: "g1",
              senderId: "u1",
              location: { lat: body.lat, lng: body.lng, isLive: true, shareId: "sh1" },
              createdAt: "2026-12-02T18:11:00.000Z",
            },
            share: {
              id: "sh1",
              groupId: "g1",
              sharerId: "u1",
              status: "active",
              expiresAt: "2026-12-02T19:11:00.000Z",
              lastLocation: { lat: body.lat, lng: body.lng },
            },
          },
        });
      }
      if (p === "/api/v1/groups/g1/location/active") {
        return send(200, { success: true, data: { mine: [], inGroup: [] } });
      }
      if (p === "/api/v1/groups/g1/location/sh1" && req.method === "PATCH") {
        return send(200, { success: true, data: { skipped: false, shareId: "sh1" } });
      }
      if (p === "/api/v1/groups/g1/location/sh1/stop" && req.method === "POST") {
        return send(200, { success: true, data: { shareId: "sh1" } });
      }
      if (p === "/api/v1/group-calls/history") {
        return send(200, {
          success: true,
          data: [
            {
              id: "gc1",
              groupId: "g1",
              type: "video",
              status: "completed",
              duration: 95,
              startedAt: "2026-12-02T18:00:00.000Z",
              participantCount: 3,
              startedByMe: true,
              startedBy: { id: "u1", fullName: "Alice" },
              participants: [],
            },
          ],
        });
      }
      if (p === "/api/v1/group-calls/group/g1") {
        return send(200, {
          success: true,
          data: [
            {
              id: "gc1",
              groupId: "g1",
              type: "video",
              status: "completed",
              duration: 95,
              startedAt: "2026-12-02T18:00:00.000Z",
              participantCount: 3,
              startedByMe: true,
              startedBy: { id: "u1", fullName: "Alice" },
              participants: [],
            },
          ],
        });
      }
      if (p === "/api/v1/groups/g1/leave" || (p === "/api/v1/groups/gNew" && req.method === "DELETE")) {
        return send(200, { success: true, data: { groupId: p.split("/")[4] } });
      }
      return send(200, { success: true, data: {} });
    };

    // 1. Server field normalization: archived -> isArchived, keyVersion -> latestKeyVersion
    const groups = await store.fetchGroups();
    assert.equal(groups[0].isArchived, true);
    assert.equal(groups[0].latestKeyVersion, 2);

    // 2. Create group with avatar FormData & safe non-E2EE fallback when keys missing
    const created = await store.createGroup({
      name: "New Team",
      memberIds: ["u2"],
      avatar: { uri: "file:///tmp/a.jpg", name: "a.jpg", type: "image/jpeg" },
    });
    assert.equal(created.id, "gNew");

    // 3. Update group (JSON + FormData avatar) & changeMemberRole
    const upd = await store.updateGroup("g1", {
      name: "Alpha Updated",
      whoCanPin: "admins",
      mentionAllPermission: "admins_only",
    });
    assert.equal(upd.name, "Alpha Updated");
    assert.equal(upd.whoCanPin, "admins");

    await store.updateGroup("g1", {
      name: "Alpha Photo",
      avatar: { uri: "file:///tmp/b.jpg", name: "b.jpg", type: "image/jpeg" },
    });

    await store.addMembers("g1", ["u3"]);
    const roleChanged = await store.changeMemberRole("g1", "u2", "admin");
    assert.equal(
      roleChanged.members.find((m) => m.userId === "u2").role,
      "admin",
    );
    await store.removeMember("g1", "u3");

    // 4. Archive / Unarchive
    await store.setArchive("g1", false);
    assert.equal(store.getState().groups.find((g) => g.id === "g1").isArchived, false);
    await store.setArchive("g1", true);
    assert.equal(store.getState().groups.find((g) => g.id === "g1").isArchived, true);

    // 5. Message count & seen
    const count = await store.fetchMessageCount("g1");
    assert.equal(count, 42);
    assert.equal(store.getState().messageCountByGroup.g1, 42);
    await api.markGroupSeen("g1");

    // 6. Invites (getMy, send, accept, decline)
    const invites = await store.fetchInvites();
    assert.equal(invites.length, 2);
    await store.inviteUser("g1", "u4");
    await store.acceptInvite("inv1");
    assert.equal(store.getState().invites.length, 1);
    await store.declineInvite("inv2");
    assert.equal(store.getState().invites.length, 0);

    // 7. Group location (current, live, active, patch update, stop, sockets)
    await store.fetchActiveLocationShares("g1");
    await store.shareCurrentLocation("g1", { lat: 30.7333, lng: 76.7794 });
    const live = await store.startLiveLocation("g1", { lat: 30.7333, lng: 76.7794 }, 60);
    assert.equal(live.share.id, "sh1");
    assert.equal(store.getState().activeSharesByGroup.g1.mine.length, 1);

    await store.updateLiveLocation("g1", "sh1", { lat: 30.74, lng: 76.78 });
    socketMod.notificationSocket._dispatchTestEvent("group:location:update", {
      groupId: "g1",
      shareId: "sh1",
      sharerId: "u1",
      lat: 30.75,
      lng: 76.79,
    });
    assert.equal(
      store.getState().messagesByGroup.g1.find((m) => m.location?.shareId === "sh1").location.lat,
      30.75,
    );

    await store.stopLiveLocation("g1", "sh1");
    assert.equal(store.getState().activeSharesByGroup.g1.mine.length, 0);

    // 8. Group Call History (my & per-group)
    const myCalls = await api.getMyGroupCallHistory({ limit: 50 });
    assert.equal(myCalls.length, 1);
    const gCalls = await store.fetchGroupCallHistory("g1");
    assert.equal(gCalls.length, 1);
    assert.equal(store.getState().callHistoryByGroup.g1.length, 1);

    // 9. Socket group:updated normalizes members & leave/delete remove group
    socketMod.notificationSocket._dispatchTestEvent("group:updated", {
      id: "g1",
      name: "Socket Alpha",
      archived: false,
      keyVersion: 3,
      members: [{ id: "u1", fullName: "Alice", role: "admin" }],
    });
    const updatedFromSocket = store.getState().groups.find((g) => g.id === "g1");
    assert.equal(updatedFromSocket.name, "Socket Alpha");
    assert.equal(updatedFromSocket.members[0].userId, "u1");
    assert.equal(updatedFromSocket.latestKeyVersion, 3);

    await store.leaveGroup("g1");
    assert.equal(store.getState().groups.some((g) => g.id === "g1"), false);
    await store.deleteGroup("gNew");
    assert.equal(store.getState().groups.some((g) => g.id === "gNew"), false);
  });
});
