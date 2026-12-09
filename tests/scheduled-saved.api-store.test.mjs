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
const OUT_DIR = path.join(os.tmpdir(), `chatty-sched-saved-test-${process.pid}`);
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
      idxState = 0;
      idxRef = 0;
      idxCb = 0;
      idxMemo = 0;
      idxEffect = 0;
    },
  };
}

describe("Scheduled Messages & Saved Messages Modules", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  const registeredUserKeys = new Map();
  const recordedRequests = [];
  let routeHandler = null;

  let tokenStorageMod;
  let authStateMod;
  let socketMod;
  let scheduledApiMod;
  let scheduledStoreMod;
  let savedApiMod;
  let savedStoreMod;
  let messagesStoreMod;
  let groupsStoreMod;
  let savedAdapterMod;
  let scheduledAdapterMod;
  const reactHarness = createReactStub();

  const OID_USER1 = "507f1f77bcf86cd799439011";
  const OID_PEER2 = "507f1f77bcf86cd799439022";
  const OID_GROUP1 = "507f1f77bcf86cd799439033";
  const OID_MSG1 = "507f1f77bcf86cd799439044";
  const OID_GMSG1 = "507f1f77bcf86cd799439055";
  const OID_SAVED1 = "507f1f77bcf86cd799439066";
  const OID_SAVED2 = "507f1f77bcf86cd799439077";
  const OID_NOTE1 = "507f1f77bcf86cd799439088";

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
        path.join(APP_DIR, "src/lib/api/privacy.api.ts"),
        path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/api/messages.api.ts"),
        path.join(APP_DIR, "src/lib/api/groups.api.ts"),
        path.join(APP_DIR, "src/lib/api/scheduled.api.ts"),
        path.join(APP_DIR, "src/lib/api/savedMessages.api.ts"),
        path.join(APP_DIR, "src/lib/messages/chatLockManager.ts"),
        path.join(APP_DIR, "src/lib/messages/messagesStore.ts"),
        path.join(APP_DIR, "src/lib/groups/groupsStore.ts"),
        path.join(APP_DIR, "src/lib/scheduled/scheduledStore.ts"),
        path.join(APP_DIR, "src/lib/scheduled/scheduledBubbleAdapter.ts"),
        path.join(APP_DIR, "src/lib/saved/savedMessagesStore.ts"),
        path.join(APP_DIR, "src/lib/saved/savedBubbleAdapter.ts"),
        path.join(APP_DIR, "src/hooks/useScheduled.ts"),
        path.join(APP_DIR, "src/hooks/useSavedMessages.ts"),
      ],
      { cwd: APP_DIR },
    );

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawText = Buffer.concat(chunks).toString("utf8");
      const ct = String(req.headers["content-type"] || "");
      const body =
        rawText && ct.includes("application/json") ? JSON.parse(rawText) : undefined;
      recordedRequests.push({
        method: req.method,
        pathname: url.pathname,
        query: Object.fromEntries(url.searchParams.entries()),
        headers: req.headers,
        body,
      });

      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };
      const extractUserId = () => {
        try {
          const auth = String(req.headers.authorization || "");
          const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
          const payloadPart = token.split(".")[1];
          if (!payloadPart) return "self";
          const decoded = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
          return decoded?.userId || decoded?.id || "self";
        } catch {
          return "self";
        }
      };
      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/keys" && body?.publicKey) {
        registeredUserKeys.set(extractUserId(), body.publicKey);
      }
      if (req.method === "GET" && url.pathname.startsWith("/api/v1/messages/e2ee/public-key/")) {
        const targetId = decodeURIComponent(
          url.pathname.slice("/api/v1/messages/e2ee/public-key/".length),
        );
        if (registeredUserKeys.has(targetId)) {
          send(200, {
            success: true,
            data: { userId: targetId, publicKey: registeredUserKeys.get(targetId) },
          });
          return;
        }
      }
      if (routeHandler) {
        await routeHandler(req, url, body, send);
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
    scheduledApiMod = reqFromApp(path.join(OUT_DIR, "lib/api/scheduled.api.js"));
    scheduledStoreMod = reqFromApp(path.join(OUT_DIR, "lib/scheduled/scheduledStore.js"));
    savedApiMod = reqFromApp(path.join(OUT_DIR, "lib/api/savedMessages.api.js"));
    savedStoreMod = reqFromApp(path.join(OUT_DIR, "lib/saved/savedMessagesStore.js"));
    messagesStoreMod = reqFromApp(path.join(OUT_DIR, "lib/messages/messagesStore.js"));
    groupsStoreMod = reqFromApp(path.join(OUT_DIR, "lib/groups/groupsStore.js"));
    savedAdapterMod = reqFromApp(path.join(OUT_DIR, "lib/saved/savedBubbleAdapter.js"));
    scheduledAdapterMod = reqFromApp(
      path.join(OUT_DIR, "lib/scheduled/scheduledBubbleAdapter.js"),
    );
  });

  after(async () => {
    messagesStoreMod?.messagesStore?._teardownForTests?.();
    groupsStoreMod?.groupsStore?._teardownForTests?.();
    if (originalLoad) Module._load = originalLoad;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    recordedRequests.length = 0;
    asyncStoreMap.clear();
    secureStoreMap.clear();
    registeredUserKeys.clear();
    reactHarness.reset();
    routeHandler = null;
    scheduledStoreMod.scheduledStore.reset();
    savedStoreMod.savedMessagesStore.reset();
    authStateMod.authState.set(true);
    await tokenStorageMod.tokenStorage.clear();
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({
        userId: OID_USER1,
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
      refreshToken: "ref-1",
    });
  });

  it("Scheduled Messages: fetches, dedupes, sorts, creates DM & Group, validates past/30d, edits, sends now, cancels, and prevents duplicate requests", async () => {
    const tPlus2h = new Date(Date.now() + 2 * 3600_000).toISOString();
    const tPlus1h = new Date(Date.now() + 1 * 3600_000).toISOString();
    const tPlus3h = new Date(Date.now() + 3 * 3600_000).toISOString();
    const peerKeyPair = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    const peerPublicJwk = peerKeyPair.publicKey.export({ format: "jwk" });
    let failSendNow = true;

    routeHandler = async (req, url, body, send) => {
      const p = url.pathname;
      if (req.method === "GET" && p === "/api/v1/scheduled") {
        // Deliberately unsorted + duplicate ID to verify dedupe & ascending sort
        send(200, {
          success: true,
          data: [
            {
              _id: "sched-b",
              senderId: OID_USER1,
              messageType: "group",
              groupId: OID_GROUP1,
              text: "Group update later",
              scheduledFor: tPlus2h,
              status: "pending",
              timezone: "Asia/Kolkata",
              createdAt: new Date().toISOString(),
            },
            {
              _id: "sched-a",
              senderId: OID_USER1,
              messageType: "direct",
              receiverId: OID_PEER2,
              text: "Direct msg sooner",
              scheduledFor: tPlus1h,
              status: "pending",
              timezone: "UTC",
              createdAt: new Date().toISOString(),
            },
            {
              _id: "sched-a",
              senderId: OID_USER1,
              messageType: "direct",
              receiverId: OID_PEER2,
              text: "Direct msg sooner",
              scheduledFor: tPlus1h,
              status: "pending",
              timezone: "UTC",
              createdAt: new Date().toISOString(),
            },
          ],
        });
        return;
      }
      if (req.method === "POST" && p === "/api/v1/scheduled") {
        send(201, {
          success: true,
          data: {
            _id: body.groupId ? "sched-grp-new" : "sched-dm-new",
            senderId: OID_USER1,
            messageType: body.messageType,
            receiverId: body.receiverId,
            groupId: body.groupId,
            text: body.text,
            scheduledFor: body.scheduledFor,
            timezone: body.timezone || "UTC",
            status: "pending",
            createdAt: new Date().toISOString(),
          },
        });
        return;
      }
      if (req.method === "PATCH" && p === "/api/v1/scheduled/sched-a") {
        send(200, {
          success: true,
          data: {
            _id: "sched-a",
            senderId: OID_USER1,
            messageType: "direct",
            receiverId: OID_PEER2,
            text: body.text || "Edited DM",
            scheduledFor: body.scheduledFor || tPlus3h,
            status: "pending",
            createdAt: new Date().toISOString(),
          },
        });
        return;
      }
      if (req.method === "POST" && p === "/api/v1/scheduled/sched-dm-new/send-now") {
        if (failSendNow) {
          send(500, { success: false, message: "Delivery gateway timeout" });
          return;
        }
        await new Promise((r) => setTimeout(r, 40));
        send(200, {
          success: true,
          data: {
            _id: "sched-dm-new",
            status: "processing",
          },
        });
        return;
      }
      if (req.method === "POST" && p === "/api/v1/scheduled/sched-grp-new/send") {
        send(200, {
          success: true,
          data: { _id: "sched-grp-new", status: "processing" },
        });
        return;
      }
      if (req.method === "DELETE" && p === "/api/v1/scheduled/sched-b") {
        send(200, { success: true, data: { id: "sched-b" } });
        return;
      }
      if (req.method === "GET" && p === `/api/v1/messages/e2ee/public-key/${OID_PEER2}`) {
        send(200, { success: true, data: { userId: OID_PEER2, publicKey: peerPublicJwk } });
        return;
      }
      if (req.method === "POST" && p === "/api/v1/e2ee/devices/public-keys") {
        send(200, {
          success: true,
          data: {
            devices: [
              {
                userId: OID_PEER2,
                deviceId: "peer-dev-1",
                publicKey: peerPublicJwk,
                keyVersion: 1,
              },
            ],
            userDevices: {},
          },
        });
        return;
      }
      if (p.startsWith("/api/v1/e2ee/")) {
        send(200, { success: true, data: { hasKey: false, hasPublicKey: false } });
        return;
      }
      send(404, { success: false, message: "Unhandled route" });
    };

    const store = scheduledStoreMod.scheduledStore;

    // 1. Load pending schedules -> deduplicated and sorted ascending
    const initial = await store.fetchScheduled();
    assert.equal(initial.length, 2);
    assert.equal(initial[0]._id, "sched-a");
    assert.equal(initial[1]._id, "sched-b");

    // 2. Validate past dates & > 30 day range & empty text
    await assert.rejects(
      () =>
        store.createSchedule({
          messageType: "direct",
          receiverId: OID_PEER2,
          text: "Too late",
          scheduledFor: new Date(Date.now() - 60_000).toISOString(),
        }),
      /at least 1 minute/i,
    );
    await assert.rejects(
      () =>
        store.createSchedule({
          messageType: "direct",
          receiverId: OID_PEER2,
          text: "Too far",
          scheduledFor: new Date(Date.now() + 35 * 86_400_000).toISOString(),
        }),
      /30 days/i,
    );
    await assert.rejects(
      () =>
        store.createSchedule({
          messageType: "direct",
          receiverId: OID_PEER2,
          text: "   ",
          scheduledFor: tPlus1h,
        }),
      /enter a message/i,
    );

    // 3. Create direct (E2EE encrypted!) & group scheduled messages
    const createdDm = await store.createSchedule({
      messageType: "direct",
      receiverId: OID_PEER2,
      text: "Hello tomorrow!",
      scheduledFor: tPlus3h,
    });
    assert.equal(createdDm._id, "sched-dm-new");
    assert.equal(createdDm.text, "Hello tomorrow!");
    const dmPostReq = recordedRequests.find(
      (r) => r.method === "POST" && r.pathname === "/api/v1/scheduled" && r.body?.receiverId === OID_PEER2,
    );
    assert.equal(dmPostReq.body.encrypted, true);
    assert.equal(dmPostReq.body.e2ee, true);
    assert.ok(dmPostReq.body.iv);
    assert.ok(dmPostReq.body.keyEnvelopes.length >= 1);
    assert.notEqual(dmPostReq.body.text, "Hello tomorrow!");

    const createdGrp = await store.createSchedule({
      messageType: "group",
      groupId: OID_GROUP1,
      text: "Team standup reminder",
      scheduledFor: tPlus3h,
    });
    assert.equal(createdGrp._id, "sched-grp-new");
    assert.equal(store.getState().items.length, 4);

    // 4. Edit pending schedule
    const edited = await store.updateSchedule("sched-a", {
      text: "Updated DM text",
      scheduledFor: tPlus3h,
    });
    assert.equal(edited.text, "Updated DM text");

    // 5. Failed send-now preserves card in store!
    await assert.rejects(
      () => store.sendNow("sched-dm-new"),
      (err) => err.status === 500 && /Server error/i.test(err.message),
    );
    assert.ok(
      store.getState().items.some((x) => x._id === "sched-dm-new"),
      "Failed send-now must NOT remove scheduled message card",
    );

    // 6. Send-now prevents duplicate concurrent clicks & removes on success
    failSendNow = false;
    const firstSend = store.sendNow("sched-dm-new");
    await assert.rejects(
      () => store.sendNow("sched-dm-new"),
      /already in progress/i,
    );
    await firstSend;
    assert.ok(!store.getState().items.some((x) => x._id === "sched-dm-new"));

    // 7. Send alias (/send) works too
    await store.sendNow("sched-grp-new", { useAlias: true });
    assert.ok(!store.getState().items.some((x) => x._id === "sched-grp-new"));

    // 8. Cancel removes card
    await store.cancelSchedule("sched-b");
    assert.ok(!store.getState().items.some((x) => x._id === "sched-b"));
    assert.equal(store.getState().items.length, 1);

    // 9. Socket events sync & logout resets store
    authStateMod.authState.set(false);
    assert.equal(store.getState().items.length, 0);
  });

  it("Saved Messages: lists, paginates, filters, escapes regex search, saves DM & Group messages, creates notes (incl. 409), edits metadata, removes without deleting originals", async () => {
    routeHandler = async (req, url, body, send) => {
      const p = url.pathname;
      if (req.method === "GET" && p === "/api/v1/saved-messages/meta") {
        send(200, {
          success: true,
          data: {
            categories: [
              { name: "Important", count: 1 },
              { name: "Work", count: 1 },
              { name: "Personal", count: 1 },
            ],
            folders: ["General", "Projects", "Notes"],
            tags: ["urgent", "design"],
          },
        });
        return;
      }
      if (req.method === "GET" && p === "/api/v1/saved-messages") {
        const page = Number(url.searchParams.get("page") || 1);
        if (page === 2) {
          send(200, {
            success: true,
            data: {
              items: [
                {
                  _id: OID_SAVED2,
                  userId: OID_USER1,
                  messageId: OID_GMSG1,
                  messageModel: "GroupMessage",
                  chatType: "group",
                  groupId: { _id: OID_GROUP1, name: "Product Team" },
                  category: "Work",
                  folder: "Projects",
                  tags: ["design"],
                  note: "Spec decision",
                  isPinned: false,
                  cachedPreview: { senderName: "Alice", text: "" },
                },
              ],
              total: 2,
              page: 2,
              limit: 50,
              totalPages: 2,
            },
          });
          return;
        }
        send(200, {
          success: true,
          data: {
            items: [
              null,
              { _id: "" },
              "corrupt-entry",
              {
                _id: OID_SAVED1,
                userId: OID_USER1,
                messageId: OID_MSG1,
                messageModel: "Message",
                chatType: "direct",
                peerId: { _id: OID_PEER2, fullName: "Bob Smith" },
                category: "Important",
                folder: "General",
                tags: ["urgent"],
                note: "Follow up Friday",
                isPinned: true,
                cachedPreview: { senderName: "Bob Smith", text: "" },
              },
            ],
            total: 2,
            page: 1,
            limit: 50,
            totalPages: 2,
          },
        });
        return;
      }
      if (req.method === "POST" && p === "/api/v1/saved-messages") {
        send(201, {
          success: true,
          data: {
            _id: body.messageModel === "GroupMessage" ? OID_SAVED2 : OID_SAVED1,
            userId: OID_USER1,
            messageId: body.messageId,
            messageModel: body.messageModel || "Message",
            chatType: body.messageModel === "GroupMessage" ? "group" : "direct",
            category: body.category || "Important",
            folder: body.folder || "General",
            tags: body.tags || [],
            note: body.note || "",
            isPinned: false,
            createdAt: new Date().toISOString(),
          },
        });
        return;
      }
      if (req.method === "POST" && p === "/api/v1/saved-messages/notes") {
        if (body.note === "SECOND_NOTE") {
          send(409, {
            success: false,
            message: "Duplicate value for userId.",
          });
          return;
        }
        send(201, {
          success: true,
          data: {
            _id: OID_NOTE1,
            userId: OID_USER1,
            messageId: null,
            messageModel: "Message",
            chatType: "note",
            category: body.category || "Personal",
            folder: body.folder || "Notes",
            tags: body.tags || [],
            note: body.note,
            isPinned: false,
            createdAt: new Date().toISOString(),
          },
        });
        return;
      }
      if (req.method === "PATCH" && p === `/api/v1/saved-messages/${OID_SAVED1}`) {
        send(200, {
          success: true,
          data: {
            _id: OID_SAVED1,
            userId: OID_USER1,
            messageId: OID_MSG1,
            chatType: "direct",
            category: body.category || "Work",
            folder: body.folder || "Projects",
            tags: body.tags || ["updated"],
            note: body.note ?? "Follow up Monday",
            isPinned: body.isPinned ?? false,
          },
        });
        return;
      }
      if (req.method === "DELETE" && p === `/api/v1/saved-messages/${OID_SAVED1}`) {
        send(200, {
          success: true,
          data: {
            success: true,
            savedMessageId: OID_SAVED1,
            messageId: OID_MSG1,
          },
        });
        return;
      }
      send(404, { success: false, message: "Unhandled" });
    };

    const store = savedStoreMod.savedMessagesStore;

    // 1. Meta + list + pagination
    const meta = await store.fetchMeta();
    assert.deepEqual(meta.folders, ["General", "Projects", "Notes"]);
    assert.deepEqual(meta.tags, ["urgent", "design"]);

    const page1 = await store.fetchSavedMessages();
    assert.equal(page1.length, 1);
    assert.equal(store.getState().totalPages, 2);
    assert.equal(store.getState().savedIdByMessageId[OID_MSG1], OID_SAVED1);

    const page2 = await store.fetchSavedMessages({ page: 2 });
    assert.equal(page2.length, 2);
    assert.equal(store.getState().savedIdByMessageId[OID_GMSG1], OID_SAVED2);

    // 2. Search escapes regex special chars safely
    store.setFilter("searchQuery", "C++ (v2)?", { refetch: false });
    await store.fetchSavedMessages({}, { refresh: true });
    const searchReq = recordedRequests
      .filter((r) => r.pathname === "/api/v1/saved-messages" && r.query.q)
      .pop();
    assert.equal(searchReq.query.q, "C\\+\\+ \\(v2\\)\\?");
    store.resetFilters({ refetch: false });

    // 3. Save DM & Group messages + local plaintext snippet preservation
    const savedDm = await store.saveMessage(
      {
        messageId: OID_MSG1,
        messageModel: "Message",
        category: "Important",
        folder: "General",
        tags: ["vip"],
        note: "Key contract detail",
      },
      { localPlaintext: "Decrypted secret contract detail" },
    );
    assert.equal(savedDm._id, OID_SAVED1);
    assert.equal(
      store.getState().decryptedSnippetByMessageId[OID_MSG1],
      "Decrypted secret contract detail",
    );

    const savedGrp = await store.saveMessage({
      messageId: OID_GMSG1,
      messageModel: "GroupMessage",
      category: "Work",
      folder: "Projects",
      tags: ["design"],
      note: "Launch spec",
    });
    assert.equal(savedGrp.chatType, "group");

    // 4. Create personal note + validation + 409 Conflict handling
    await assert.rejects(
      () => store.createNote({ note: "   " }),
      /Note text is required/i,
    );
    await assert.rejects(
      () => store.createNote({ note: "x".repeat(1001) }),
      /1000 characters/i,
    );
    const createdNote = await store.createNote({
      note: "Remember API migration checklist",
      category: "Personal",
      folder: "Notes",
      tags: ["todo"],
    });
    assert.equal(createdNote.chatType, "note");

    await assert.rejects(
      () => store.createNote({ note: "SECOND_NOTE" }),
      (err) => err.status === 409,
    );

    // 5. Update metadata & pin toggle
    const updated = await store.updateSavedItem(OID_SAVED1, {
      category: "Work",
      folder: "Projects",
      tags: ["updated"],
      note: "Follow up Monday",
      isPinned: false,
    });
    assert.equal(updated.category, "Work");
    assert.equal(updated.folder, "Projects");

    // 6. Client-side ObjectId validation prevents invalid DELETE hitting backend 500
    await assert.rejects(
      () => savedApiMod.deleteSavedMessage("not-an-object-id"),
      /Invalid saved message ID/i,
    );

    // 7. Remove saved message does NOT delete original message in messagesStore
    await store.removeSavedItem(OID_SAVED1);
    assert.equal(store.getState().savedIdByMessageId[OID_MSG1], undefined);
    const deleteCalls = recordedRequests.filter((r) => r.method === "DELETE");
    assert.equal(deleteCalls.length, 1);
    assert.equal(deleteCalls[0].pathname, `/api/v1/saved-messages/${OID_SAVED1}`);

    // 8. Logout clears saved store completely
    authStateMod.authState.set(false);
    assert.deepEqual(store.getState().items, []);
    assert.deepEqual(store.getState().savedIdByMessageId, {});
  });

  it("3. Chat-bubble adapters format Saved Messages, Personal Notes & Scheduled Timeline Entries cleanly", () => {
    const contacts = new Map([[OID_PEER2, { id: OID_PEER2, name: "Alice", avatarUrl: null }]]);
    const groups = new Map([[OID_GROUP1, { id: OID_GROUP1, name: "Design Team", avatarUrl: null }]]);

    // Null / malformed saved record returns null cleanly
    assert.equal(
      savedAdapterMod.buildSavedTimelineEntry({
        item: null,
        currentUserId: OID_USER1,
        contactById: contacts,
        groupById: groups,
        decryptedSnippetByMessageId: {},
        dmConversations: {},
        groupMessagesByGroup: {},
      }),
      null,
    );

    // Saved DM message maps to received chat bubble with decrypted snippet & annotation note
    const dmEntry = savedAdapterMod.buildSavedTimelineEntry({
      item: {
        _id: OID_SAVED1,
        userId: OID_USER1,
        messageId: OID_MSG1,
        messageModel: "Message",
        chatType: "direct",
        peerId: OID_PEER2,
        category: "Work",
        folder: "Projects",
        tags: ["q4"],
        note: "Follow up tomorrow",
        isPinned: true,
        cachedPreview: {
          textSnippet: "Ciphertext fallback",
          senderName: "Alice",
          createdAt: "2026-12-03T10:15:00.000Z",
          hasAttachment: false,
          isE2EE: true,
        },
        savedAt: "2026-12-03T11:00:00.000Z",
      },
      currentUserId: OID_USER1,
      contactById: contacts,
      groupById: groups,
      decryptedSnippetByMessageId: { [OID_MSG1]: "Quarterly budget approved" },
      dmConversations: {},
      groupMessagesByGroup: {},
    });
    assert.equal(dmEntry.isMine, false);
    assert.equal(dmEntry.isNote, false);
    assert.equal(dmEntry.bubbleMessage.text, "Quarterly budget approved");
    assert.equal(dmEntry.annotationText, "Follow up tomorrow");
    assert.equal(dmEntry.canOpenOriginal, true);
    assert.equal(dmEntry.contextLabel, "From Alice");

    // Personal Note maps to sent-style bubble with subtle note distinction
    const noteEntry = savedAdapterMod.buildSavedTimelineEntry({
      item: {
        _id: OID_NOTE1,
        userId: OID_USER1,
        messageId: null,
        chatType: "note",
        category: "Personal",
        folder: "Notes",
        tags: ["idea"],
        note: "Call mom at 7 PM",
        isPinned: false,
        savedAt: "2026-12-03T11:30:00.000Z",
      },
      currentUserId: OID_USER1,
      contactById: contacts,
      groupById: groups,
      decryptedSnippetByMessageId: {},
      dmConversations: {},
      groupMessagesByGroup: {},
    });
    assert.equal(noteEntry.isNote, true);
    assert.equal(noteEntry.isMine, true);
    assert.equal(noteEntry.bubbleMessage.text, "Call mom at 7 PM");
    assert.equal(noteEntry.canOpenOriginal, false);

    // Scheduled message maps to sent-style bubble + future date separator formatting
    const tomorrowIso = new Date(Date.now() + 86_400_000).toISOString();
    const todayIso = new Date().toISOString();
    assert.equal(scheduledAdapterMod.formatScheduledDaySeparator(todayIso), "Today");
    assert.equal(scheduledAdapterMod.formatScheduledDaySeparator(tomorrowIso), "Tomorrow");

    const schedEntry = scheduledAdapterMod.buildScheduledTimelineEntry({
      item: {
        _id: "sched-1",
        senderId: OID_USER1,
        receiverId: OID_PEER2,
        messageType: "direct",
        text: "Happy birthday!",
        scheduledFor: tomorrowIso,
        status: "pending",
      },
      currentUserId: OID_USER1,
      recipientName: "Alice",
      isGroup: false,
    });
    assert.equal(schedEntry.contextLabel, "To Alice");
    assert.equal(schedEntry.isPending, true);
    assert.equal(schedEntry.bubbleMessage.text, "Happy birthday!");
    assert.ok(schedEntry.footerMetaLabel.includes("Pending"));
  });
});
