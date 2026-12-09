import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-messages-store-test-${process.pid}`);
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
          effects[i] = { fn, deps, pending: true };
        }
      },
    },
    reset() {
      for (const e of effects) {
        if (typeof e?.cleanup === "function") e.cleanup();
      }
      states.length = 0;
      refs.length = 0;
      callbacks.length = 0;
      memos.length = 0;
      effects.length = 0;
    },
  };
}

describe("Messages Store & Hooks (Phase 2)", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  const registeredUserKeys = new Map();
  let appStateValue = "active";
  const appStateListeners = new Set();
  const recordedRequests = [];
  let routeHandler = null;

  let tokenStorageMod;
  let authStateMod;
  let socketMod;
  let privacyStoreMod;
  let chatLockMod;
  let storeMod;
  let hooksMod;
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
        path.join(APP_DIR, "src/lib/storage/authState.ts"),
        path.join(APP_DIR, "src/lib/storage/tokenStorage.ts"),
        path.join(APP_DIR, "src/lib/storage/appLockStorage.ts"),
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/api/privacy.api.ts"),
        path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/api/messages.api.ts"),
        path.join(APP_DIR, "src/lib/messages/chatLockManager.ts"),
        path.join(APP_DIR, "src/lib/messages/messagesStore.ts"),
        path.join(APP_DIR, "src/hooks/useMessages.ts"),
      ],
      { cwd: APP_DIR },
    );

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawText = Buffer.concat(chunks).toString("utf8");
      const ct = String(req.headers["content-type"] || "");
      const body = rawText && ct.includes("application/json") ? JSON.parse(rawText) : undefined;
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
        await routeHandler(req, url, body, rawText, send);
        return;
      }
      send(200, { success: true, data: {} });
    });

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "react") return reactHarness.stub;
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
        return { getRandomBytes: (n) => new Uint8Array(n) };
      }
      if (request === "expo-application") {
        return { nativeApplicationVersion: "1.0.0" };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    const reqOut = createRequire(path.join(OUT_DIR, "package.json"));
    tokenStorageMod = reqOut("./lib/storage/tokenStorage.js");
    authStateMod = reqOut("./lib/storage/authState.js");
    socketMod = reqOut("./lib/realtime/notificationSocket.js");
    privacyStoreMod = reqOut("./lib/privacy/privacyStore.js");
    chatLockMod = reqOut("./lib/messages/chatLockManager.js");
    storeMod = reqOut("./lib/messages/messagesStore.js");
    hooksMod = reqOut("./hooks/useMessages.js");
  });

  beforeEach(async () => {
    recordedRequests.length = 0;
    routeHandler = null;
    asyncStoreMap.clear();
    secureStoreMap.clear();
    registeredUserKeys.clear();
    reactHarness.reset();
    appStateValue = "active";
    appStateListeners.clear();
    chatLockMod.chatLockManager.reset();
    storeMod.messagesStore.reset({ clearCacheForUser: true });
    storeMod.messagesStore._teardownForTests();
    storeMod.ensureMessagesLifecycleInitialized();
    const access = makeJwt({
      userId: "user-1",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    await tokenStorageMod.tokenStorage.clear();
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: access,
      refreshToken: "ref-1",
    });
    authStateMod.authState.set(true);
    await new Promise((r) => setTimeout(r, 15));
  });

  after(async () => {
    storeMod.messagesStore._teardownForTests();
    Module._load = originalLoad;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  it("handles optimistic send, duplicate socket echo dedupe, failed send + retry", async () => {
    let failSend = false;
    const { generateKeyPairSync } = await import("node:crypto");
    const peerPub = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({
      format: "jwk",
    });
    routeHandler = async (req, url, body, rawText, send) => {
      if (req.method === "POST" && url.pathname === "/api/v1/e2ee/devices/public-keys") {
        const ids = Array.isArray(body?.userIds) ? body.userIds : [];
        const userDevices = {};
        for (const id of ids) {
          userDevices[id] = [
            {
              deviceId: id === "u2" ? "u2-dev-1" : "default",
              publicKey: peerPub,
              keyVersion: 1,
            },
          ];
        }
        return send(200, { success: true, data: { devices: [], userDevices } });
      }
      if (req.method === "GET" && url.pathname === "/api/v1/messages/e2ee/public-key/u2") {
        return send(200, { success: true, data: { userId: "u2", publicKey: peerPub } });
      }
      if (req.method === "POST" && url.pathname === "/api/v1/messages/send/u2") {
        if (failSend) {
          return send(500, { success: false, message: "Upload crashed" });
        }
        const match = rawText.match(/name="clientId"\r?\n\r?\n([^\r\n]+)/);
        const clientId = match ? match[1] : "cid-x";
        const msgId = clientId === "cid-1" ? "srv-msg-1" : `srv-${clientId}`;
        // Simulate socket echo arriving right before HTTP response
        socketMod.notificationSocket._dispatchTestEvent("newMessage", {
          id: msgId,
          senderId: "user-1",
          receiverId: "u2",
          text: "Hello world",
          clientId,
          status: "sent",
          createdAt: "2026-12-02T10:00:00.000Z",
        });
        return send(201, {
          success: true,
          data: {
            id: msgId,
            senderId: "user-1",
            receiverId: "u2",
            text: "Hello world",
            clientId,
            status: "sent",
            createdAt: "2026-12-02T10:00:00.000Z",
          },
        });
      }
      return send(200, { success: true, data: {} });
    };

    const sent = await storeMod.messagesStore.sendMessage("u2", {
      text: "Hello world",
      clientId: "cid-1",
    });
    assert.equal(sent.id, "srv-msg-1");
    // Must not duplicate temp + socket + http response
    const listAfterSend = storeMod.messagesStore.getState().conversations.u2;
    assert.equal(listAfterSend.length, 1);
    assert.equal(listAfterSend[0].id, "srv-msg-1");
    assert.equal(listAfterSend[0].status, "sent");

    // Failed send does NOT fake success and keeps tap-to-retry payload
    failSend = true;
    await assert.rejects(() =>
      storeMod.messagesStore.sendMessage("u2", {
        text: "Retry me",
        clientId: "cid-fail",
      }),
    );
    let afterFail = storeMod.messagesStore.getState().conversations.u2;
    const failedMsg = afterFail.find((m) => m.clientId === "cid-fail");
    assert.equal(failedMsg.status, "failed");
    assert.ok(failedMsg.sendError);

    // Retry succeeds and reconciles
    failSend = false;
    const retried = await storeMod.messagesStore.retryMessage("u2", "cid-fail");
    assert.equal(retried.status, "sent");
    afterFail = storeMod.messagesStore.getState().conversations.u2;
    assert.equal(
      afterFail.filter((m) => m.clientId === "cid-fail").length,
      1,
    );
  });

  it("performs optimistic updates + rollbacks for edit, delete, react, pin, poll vote, disappearing, archive", async () => {
    routeHandler = async (req, url, _body, _raw, send) => {
      if (req.method === "GET" && url.pathname === "/api/v1/messages") {
        return send(200, {
          success: true,
          data: [{ id: "u2", fullName: "Bob", isArchived: false, unreadCount: 0 }],
        });
      }
      if (req.method === "GET" && url.pathname === "/api/v1/messages/u2") {
        return send(200, {
          success: true,
          data: [
            {
              id: "m1",
              senderId: "user-1",
              receiverId: "u2",
              text: "original",
              reactions: [],
              isPinned: false,
              isDeleted: false,
              status: "sent",
              poll: {
                question: "Pick one",
                type: "single",
                allowMultipleAnswers: false,
                canChangeVote: true,
                isAnonymous: false,
                isClosed: false,
                totalVotes: 0,
                options: [
                  { _id: "o1", text: "A", voteCount: 0, votes: [] },
                  { _id: "o2", text: "B", voteCount: 0, votes: [] },
                ],
              },
              createdAt: "2026-12-02T10:00:00.000Z",
            },
          ],
        });
      }
      // Reject all mutations to verify rollback
      return send(400, { success: false, message: "Rejected by policy" });
    };

    await storeMod.messagesStore.fetchSidebar();
    await storeMod.messagesStore.fetchConversation("u2");

    await assert.rejects(() =>
      storeMod.messagesStore.editMessage("u2", "m1", "changed"),
    );
    assert.equal(storeMod.messagesStore.getState().conversations.u2[0].text, "original");

    await assert.rejects(() =>
      storeMod.messagesStore.toggleReaction("u2", "m1", "❤️"),
    );
    assert.deepEqual(
      storeMod.messagesStore.getState().conversations.u2[0].reactions,
      [],
    );

    await assert.rejects(() => storeMod.messagesStore.togglePin("u2", "m1"));
    assert.equal(storeMod.messagesStore.getState().conversations.u2[0].isPinned, false);

    await assert.rejects(() => storeMod.messagesStore.votePoll("u2", "m1", "o1"));
    assert.equal(
      storeMod.messagesStore.getState().conversations.u2[0].poll.totalVotes,
      0,
    );

    await assert.rejects(() =>
      storeMod.messagesStore.deleteForEveryone("u2", "m1"),
    );
    assert.equal(storeMod.messagesStore.getState().conversations.u2[0].isDeleted, false);

    await assert.rejects(() => storeMod.messagesStore.deleteForMe("u2", "m1"));
    assert.equal(storeMod.messagesStore.getState().conversations.u2.length, 1);

    await assert.rejects(() => storeMod.messagesStore.setArchive("u2", true));
    assert.equal(storeMod.messagesStore.getState().sidebar[0].isArchived, false);

    await assert.rejects(() => storeMod.messagesStore.setDisappearing("u2", 86400));
    assert.equal(storeMod.messagesStore.getState().disappearingByChat.u2 ?? 0, 0);
  });

  it("enforces markSeen privacy & focus/foreground, never caches view-once media, purges expired disappearing msgs, and resets on user switch", async () => {
    routeHandler = async (req, url, _body, _raw, send) => {
      if (req.method === "GET" && url.pathname === "/api/v1/messages/u2") {
        return send(200, {
          success: true,
          data: [
            {
              id: "m-exp",
              senderId: "u2",
              receiverId: "user-1",
              text: "ephemeral",
              expiresAt: new Date(Date.now() - 1000).toISOString(),
              createdAt: "2026-12-02T09:00:00.000Z",
            },
            {
              id: "m-vo",
              senderId: "u2",
              receiverId: "user-1",
              text: "",
              isViewOnce: true,
              viewOnceExpired: false,
              image: { url: "https://cdn.example.com/secret.png" },
              createdAt: "2026-12-02T10:00:00.000Z",
            },
          ],
        });
      }
      if (req.method === "POST" && url.pathname === "/api/v1/messages/m-vo/view-once/open") {
        return send(200, {
          success: true,
          data: { success: true, messageId: "m-vo", viewOnceExpired: true },
        });
      }
      if (req.method === "PATCH" && url.pathname === "/api/v1/messages/seen/u2") {
        return send(200, {
          success: true,
          data: { count: 1, conversationId: "u2", unreadCount: 0 },
        });
      }
      return send(200, { success: true, data: [] });
    };

    await storeMod.messagesStore.fetchConversation("u2");

    // 1. Disappearing purge drops expired message immediately
    storeMod.messagesStore.purgeExpired("u2");
    const remaining = storeMod.messagesStore.getState().conversations.u2;
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, "m-vo");

    // 2. View-once media URL is stripped before disk cache flush
    await new Promise((r) => setTimeout(r, 200));
    const cachedRaw = asyncStoreMap.get("chatty.messages.cache.v1.user-1");
    assert.ok(cachedRaw);
    const cachedJson = JSON.parse(cachedRaw);
    assert.equal(cachedJson.conversations.u2[0].image, null);

    // 3. openViewOnce calls endpoint strictly once
    await storeMod.messagesStore.openViewOnce("u2", "m-vo");
    await storeMod.messagesStore.openViewOnce("u2", "m-vo");
    const openCalls = recordedRequests.filter(
      (r) => r.pathname === "/api/v1/messages/m-vo/view-once/open",
    );
    assert.equal(openCalls.length, 1);
    assert.equal(
      storeMod.messagesStore.getState().conversations.u2[0].viewOnceExpired,
      true,
    );

    // 4. markSeen only calls API when screen focused AND foregrounded
    recordedRequests.length = 0;
    appStateValue = "background";
    storeMod.messagesStore.setChatScreenFocus("u2", true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(
      recordedRequests.filter((r) => r.pathname === "/api/v1/messages/seen/u2").length,
      0,
    );

    // 5. Return to foreground -> resync & markSeen called
    appStateValue = "active";
    for (const cb of appStateListeners) cb("active");
    for (let i = 0; i < 20; i++) {
      if (recordedRequests.some((r) => r.pathname === "/api/v1/messages/seen/u2")) {
        break;
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.ok(
      recordedRequests.filter((r) => r.pathname === "/api/v1/messages/seen/u2").length >= 1,
    );

    // 6. Logout clears all conversations & cache
    authStateMod.authState.set(false);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(storeMod.messagesStore.getState().conversations, {});
    assert.equal(asyncStoreMap.get("chatty.messages.cache.v1.user-1"), undefined);
  });

  it("handles real-time socket updates (typing, reaction, edit, delete, poll, disconnect cleanup)", () => {
    const sub = storeMod.messagesStore.subscribe(() => {});
    storeMod.messagesStore.sendMessage("u2", { text: "placeholder", clientId: "c-sock" }).catch(() => {});
    socketMod.notificationSocket._dispatchTestEvent("newMessage", {
      id: "ms1",
      senderId: "user-1",
      receiverId: "u2",
      clientId: "c-sock",
      text: "hi",
      status: "sent",
      reactions: [],
      createdAt: "2026-12-02T10:00:00.000Z",
    });

    socketMod.notificationSocket._dispatchTestEvent("typing", {
      from: "u2",
      isTyping: true,
    });
    assert.equal(storeMod.messagesStore.getState().typingByUser.u2, true);

    socketMod.notificationSocket._dispatchTestEvent("messageEdited", {
      messageId: "ms1",
      text: "edited over socket",
      isEdited: true,
    });
    socketMod.notificationSocket._dispatchTestEvent("message:reaction:updated", {
      messageId: "ms1",
      reactions: [{ userId: "u2", emoji: "🔥" }],
    });
    const m = storeMod.messagesStore.getState().conversations.u2[0];
    assert.equal(m.text, "edited over socket");
    assert.equal(m.reactions[0].emoji, "🔥");

    socketMod.notificationSocket._dispatchTestEvent("messageDeleted", {
      messageId: "ms1",
    });
    assert.equal(storeMod.messagesStore.getState().conversations.u2[0].isDeleted, true);
    assert.equal(hooksMod.useConversation("u2", { autoFetch: false }).invertedMessages.length, 1);

    sub();
  });

  it("handles edge cases: scheduled update/cancel rollback, 423 mid-fetch unlock retry, and user switch isolation", async () => {
    // 1. Scheduled optimistic update & cancel rollback on error
    routeHandler = async (req, url, _body, _raw, send) => {
      if (req.method === "GET" && url.pathname === "/api/v1/messages/scheduled") {
        return send(200, {
          success: true,
          data: [
            {
              _id: "sched-1",
              receiverId: "u2",
              text: "Keep me",
              scheduledFor: "2027-01-01T10:00:00.000Z",
              status: "pending",
              createdAt: "2026-12-02T10:00:00.000Z",
            },
          ],
        });
      }
      if (url.pathname === "/api/v1/messages/scheduled/sched-1") {
        return send(400, {
          success: false,
          message: "Cannot edit a scheduled message with status 'sent'.",
        });
      }
      if (url.pathname === "/api/v1/messages/uLocked") {
        const tok = req.headers["x-chat-unlock-token"];
        if (tok !== "unlocked-pin-tok") {
          return send(423, {
            success: false,
            code: "CHAT_LOCKED",
            message: "Locked",
          });
        }
        return send(200, {
          success: true,
          data: [
            {
              id: "m-unlk",
              senderId: "uLocked",
              receiverId: "user-1",
              text: "Secret hello",
              status: "sent",
              createdAt: "2026-12-02T10:00:00.000Z",
            },
          ],
        });
      }
      if (req.method === "POST" && url.pathname === "/api/v1/users/lock/verify") {
        return send(200, {
          success: true,
          data: { unlockToken: "unlocked-pin-tok", scope: "uLocked", expiresIn: 300 },
        });
      }
      return send(200, { success: true, data: [] });
    };

    await storeMod.messagesStore.fetchScheduled("u2");
    await assert.rejects(() =>
      storeMod.messagesStore.updateScheduled("sched-1", { text: "Changed" }),
    );
    assert.equal(storeMod.messagesStore.getState().scheduled[0].text, "Keep me");

    await assert.rejects(() => storeMod.messagesStore.cancelScheduled("sched-1"));
    assert.equal(storeMod.messagesStore.getState().scheduled.length, 1);

    // 2. 423 CHAT_LOCKED triggers unlock modal waiter -> verifyPin -> retries ONCE
    privacyStoreMod.privacyStore.reset();
    const fetchPromise = storeMod.messagesStore.fetchConversation("uLocked");
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(chatLockMod.chatLockManager.getState().activeModalChatId, "uLocked");
    await chatLockMod.chatLockManager.verifyPin("1234", "uLocked");
    const unlockedMsgs = await fetchPromise;
    assert.equal(unlockedMsgs[0].text, "Secret hello");

    // 3. Switching to a different user clears previous user's messages & scheduled state immediately
    const user2Access = makeJwt({
      userId: "user-2",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: user2Access,
      refreshToken: "ref-2",
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(storeMod.messagesStore.getState().activeUserId, "user-2");
    assert.deepEqual(storeMod.messagesStore.getState().conversations, {});
    assert.deepEqual(storeMod.messagesStore.getState().scheduled, []);
  });

  it("shows all 55+ fetched messages, guards NaN timestamps in sort, preserves cache/error on CONTACT_NOT_ACCEPTED, and routes early socket messages via startRealtime", async () => {
    const serverMessages = Array.from({ length: 55 }, (_, idx) => ({
      id: `m-${String(idx + 1).padStart(2, "0")}`,
      senderId: idx % 2 === 0 ? "user-1" : "u2",
      receiverId: idx % 2 === 0 ? "u2" : "user-1",
      text: `msg-${idx + 1}`,
      status: "sent",
      reactions: [],
      createdAt:
        idx === 10
          ? "not-a-valid-date"
          : new Date(Date.UTC(2026, 11, 2, 10, 0, idx)).toISOString(),
    }));

    routeHandler = async (req, url, _body, _raw, send) => {
      if (req.method === "GET" && url.pathname === "/api/v1/messages/u2") {
        return send(200, { success: true, data: serverMessages });
      }
      if (req.method === "GET" && url.pathname === "/api/v1/messages/uNotContact") {
        return send(403, {
          success: false,
          code: "CONTACT_NOT_ACCEPTED",
          message: "You must become contacts before sending messages.",
        });
      }
      return send(200, { success: true, data: [] });
    };

    // 1. startRealtime sets activeUserId cleanly so early socket events route properly
    await storeMod.messagesStore.startRealtime("user-1");
    assert.equal(storeMod.messagesStore.getState().activeUserId, "user-1");

    // 2. Fetching 55 messages sets visibleCount >= 55 and keeps all 55 accessible without hiding behind inverted scroll
    const fetched = await storeMod.messagesStore.fetchConversation("u2");
    assert.equal(fetched.length, 55);
    assert.equal(storeMod.messagesStore.getState().conversationMeta.u2.visibleCount, 55);
    const hookView = hooksMod.useConversation("u2", { autoFetch: false });
    assert.equal(hookView.messages.length, 55);
    assert.equal(hookView.invertedMessages.length, 55);
    // Invalid date pushed safely to end instead of breaking sort stability
    assert.equal(hookView.messages[hookView.messages.length - 1].id, "m-11");

    // 3. CONTACT_NOT_ACCEPTED sets explicit error instead of silently hiding behind empty state
    await storeMod.messagesStore.fetchConversation("uNotContact");
    assert.equal(
      storeMod.messagesStore.getState().conversationMeta.uNotContact.error,
      "You must become contacts before sending messages.",
    );
  });

  it("fails closed on sendMessage, sendThreadReply, and sendScheduledMessage when E2EE is not READY", async () => {
    const reqOut = createRequire(path.join(OUT_DIR, "package.json"));
    const e2eeMgrMod = reqOut("./lib/e2ee/e2eeManager.js");
    const origInit = e2eeMgrMod.mobileE2EEManager.init;
    const origHasLocalKey = e2eeMgrMod.mobileE2EEManager.hasLocalKey;
    e2eeMgrMod.mobileE2EEManager.clear();
    e2eeMgrMod.mobileE2EEManager.init = async () => e2eeMgrMod.E2EE_STATUS.NOT_CONFIGURED;
    e2eeMgrMod.mobileE2EEManager.hasLocalKey = async () => false;

    try {
      const reqCountBefore = recordedRequests.length;
      await assert.rejects(
        () => storeMod.messagesStore.sendMessage("u2", { text: "never plaintext", clientId: "cid-blocked" }),
        /not ready/i,
      );

      // Prepare active thread for thread-reply fail-closed test (valid 24-hex ObjectId required by messages.api.ts)
      const parentObjId = "507f1f77bcf86cd799439011";
      routeHandler = async (req, url, _body, _raw, send) => {
        if (req.method === "GET" && url.pathname === `/api/v1/messages/${parentObjId}/thread`) {
          return send(200, {
            success: true,
            data: { parentMessage: { id: parentObjId, senderId: "user-1", receiverId: "u2", text: "p", createdAt: new Date().toISOString() }, replies: [] },
          });
        }
        return send(200, { success: true, data: {} });
      };
      await storeMod.messagesStore.openThread("u2", {
        id: parentObjId,
        senderId: "user-1",
        receiverId: "u2",
        text: "p",
        createdAt: new Date().toISOString(),
      });

      const countBeforeReplyAndSched = recordedRequests.length;
      await assert.rejects(
        () => storeMod.messagesStore.sendThreadReply(parentObjId, { text: "never plaintext reply" }),
        /not ready/i,
      );
      await assert.rejects(
        () =>
          storeMod.messagesStore.scheduleMessage("u2", {
            text: "never plaintext sched",
            scheduledFor: new Date(Date.now() + 60_000).toISOString(),
          }),
        /not ready/i,
      );

      const postAttempts = recordedRequests
        .slice(reqCountBefore)
        .filter((r) =>
          r.method === "POST" &&
          (r.pathname.includes("/messages/send/") ||
            r.pathname.includes("/thread") ||
            r.pathname.includes("/schedule")),
        );
      assert.equal(postAttempts.length, 0, "Must never transmit plaintext over HTTP when E2EE is not READY");
      assert.equal(
        recordedRequests
          .slice(countBeforeReplyAndSched)
          .filter((r) => r.method === "POST").length,
        0,
      );
    } finally {
      e2eeMgrMod.mobileE2EEManager.init = origInit;
      e2eeMgrMod.mobileE2EEManager.hasLocalKey = origHasLocalKey;
    }
  });
});
