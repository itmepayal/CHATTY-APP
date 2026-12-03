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
const OUT_DIR = path.join(os.tmpdir(), `chatty-stories-test-${process.pid}`);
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

describe("Stories API, Stories Store, Expiration, Reply & Socket Sync", () => {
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
  let storiesApiMod;
  let storiesStoreMod;
  let storyOverlaysMod;
  let useStoriesMod;
  let notifHelpersMod;
  const reactHarness = createReactStub();

  const futureIso = (hours = 12) =>
    new Date(Date.now() + hours * 3600 * 1000).toISOString();
  const pastIso = (minutes = 5) =>
    new Date(Date.now() - minutes * 60 * 1000).toISOString();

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
        path.join(APP_DIR, "src/lib/api/stories.api.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/stories/storyOverlays.ts"),
        path.join(APP_DIR, "src/lib/stories/storiesStore.ts"),
        path.join(APP_DIR, "src/hooks/useStories.ts"),
        path.join(APP_DIR, "src/lib/notifications/notificationHelpers.ts"),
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
    storiesApiMod = reqFromApp(path.join(OUT_DIR, "lib/api/stories.api.js"));
    storyOverlaysMod = reqFromApp(path.join(OUT_DIR, "lib/stories/storyOverlays.js"));
    storiesStoreMod = reqFromApp(path.join(OUT_DIR, "lib/stories/storiesStore.js"));
    useStoriesMod = reqFromApp(path.join(OUT_DIR, "hooks/useStories.js"));
    notifHelpersMod = reqFromApp(
      path.join(OUT_DIR, "lib/notifications/notificationHelpers.js"),
    );
  });

  after(async () => {
    storiesStoreMod?.storiesStore?._teardownForTests?.();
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
    storiesStoreMod.storiesStore.reset();
    authStateMod.authState.reset?.();

    const token = makeJwt({
      sub: "u-self",
      id: "u-self",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    await tokenStorageMod.tokenStorage.setTokens(token, "refresh-token");
    authStateMod.authState.setStatus?.("authenticated");
  });

  it("1. Covers all 9 Stories REST endpoints and validates client payloads", async () => {
    const aliceStory = {
      _id: "st-alice-1",
      userId: { _id: "u-alice", fullName: "Alice", username: "alice", avatar: null },
      mediaType: "image",
      mediaUrl: "https://cdn.example.com/alice.jpg",
      caption: "Morning hike",
      privacy: "contacts",
      expiresAt: futureIso(18),
      createdAt: new Date().toISOString(),
      hasViewed: false,
      reactionCounts: {},
    };
    const myStory = {
      _id: "st-self-1",
      userId: "u-self",
      mediaType: "text",
      textContent: "Shipping Stories today!",
      privacy: "everyone",
      expiresAt: futureIso(20),
      createdAt: new Date().toISOString(),
      viewCount: 2,
      uniqueViewers: 2,
      reactionCounts: { "🔥": 1 },
    };

    routeHandler = async (req, url, body, rawText, send) => {
      if (req.method === "GET" && url.pathname === "/api/v1/stories/feed") {
        return send(200, {
          success: true,
          data: [
            {
              user: { _id: "u-self", fullName: "Me", username: "me" },
              isSelf: true,
              hasUnseen: false,
              stories: [myStory],
            },
            {
              user: aliceStory.userId,
              isSelf: false,
              hasUnseen: true,
              stories: [aliceStory],
            },
          ],
        });
      }
      if (req.method === "GET" && url.pathname === "/api/v1/stories/my") {
        return send(200, { success: true, data: [myStory] });
      }
      if (req.method === "GET" && url.pathname === "/api/v1/stories/user/u-alice") {
        return send(200, { success: true, data: [aliceStory] });
      }
      if (req.method === "POST" && url.pathname === "/api/v1/stories") {
        return send(201, {
          success: true,
          data: {
            _id: "st-new-1",
            userId: "u-self",
            mediaType: "text",
            textContent: "Hello world",
            privacy: "custom",
            allowedViewers: ["u-alice"],
            expiresAt: futureIso(24),
            createdAt: new Date().toISOString(),
            rawMultipartMatched: rawText.includes("Hello world"),
          },
        });
      }
      if (req.method === "POST" && url.pathname === "/api/v1/stories/st-alice-1/view") {
        return send(200, {
          success: true,
          data: { success: true, alreadyViewed: false, viewCount: 1, uniqueViewers: 1 },
        });
      }
      if (req.method === "POST" && url.pathname === "/api/v1/stories/st-alice-1/react") {
        return send(200, {
          success: true,
          data: { success: true, emoji: body.emoji, storyId: "st-alice-1" },
        });
      }
      if (req.method === "POST" && url.pathname === "/api/v1/stories/st-alice-1/reply") {
        return send(201, {
          status: 201,
          message: "Story reply sent",
          payload: {
            _id: "msg-story-reply-1",
            senderId: "u-self",
            recipientId: "u-alice",
            text: body.text,
            messageType: "story_reply",
            storyReply: {
              storyId: "st-alice-1",
              mediaType: "image",
              mediaUrl: aliceStory.mediaUrl,
            },
            createdAt: new Date().toISOString(),
          },
        });
      }
      if (req.method === "GET" && url.pathname === "/api/v1/stories/st-self-1/viewers") {
        const page = Number(url.searchParams.get("page") || "1");
        return send(200, {
          success: true,
          data: {
            storyId: "st-self-1",
            totalViews: 2,
            uniqueViewers: 2,
            page,
            limit: 1,
            hasMore: page === 1,
            viewers:
              page === 1
                ? [
                    {
                      user: { _id: "u-alice", fullName: "Alice", username: "alice" },
                      viewedAt: new Date().toISOString(),
                      reaction: "🔥",
                    },
                  ]
                : [
                    {
                      user: { _id: "u-bob", fullName: "Bob", username: "bob" },
                      viewedAt: new Date().toISOString(),
                      reaction: null,
                    },
                  ],
          },
        });
      }
      if (req.method === "DELETE" && url.pathname === "/api/v1/stories/st-self-1") {
        return send(200, { success: true, message: "Story deleted" });
      }
      send(404, { message: "Not found" });
    };

    // 1. GET /stories/feed
    const feed = await storiesApiMod.getStoryFeed();
    assert.equal(feed.length, 2);
    assert.equal(feed[1].hasUnseen, true);

    // 2. GET /stories/my
    const mine = await storiesApiMod.getMyStories();
    assert.equal(mine.length, 1);
    assert.equal(mine[0].viewCount, 2);

    // 3. GET /stories/user/:userId
    const userStories = await storiesApiMod.getUserStories("u-alice");
    assert.equal(userStories.length, 1);
    assert.equal(userStories[0]._id, "st-alice-1");

    // 4. POST /stories (text multipart + client validation checks)
    await assert.rejects(
      () =>
        storiesApiMod.createStory({
          mediaType: "image",
          media: {
            uri: "file:///big.jpg",
            name: "big.jpg",
            type: "image/jpeg",
            size: 11 * 1024 * 1024,
          },
        }),
      (e) => e.status === 413,
    );
    await assert.rejects(
      () =>
        storiesApiMod.createStory({
          mediaType: "video",
          media: {
            uri: "file:///bad.exe",
            name: "payload.exe",
            type: "application/octet-stream",
            size: 1024,
          },
        }),
      (e) => e.status === 400,
    );
    const created = await storiesApiMod.createStory({
      mediaType: "text",
      textContent: "Hello world",
      privacy: "custom",
      allowedViewers: ["u-alice"],
    });
    assert.equal(created._id, "st-new-1");

    // 5. POST /stories/:storyId/view
    const viewRes = await storiesApiMod.recordStoryView("st-alice-1");
    assert.equal(viewRes.viewCount, 1);

    // 6. POST /stories/:storyId/react
    const reactRes = await storiesApiMod.reactToStory("st-alice-1", "🔥");
    assert.equal(reactRes.emoji, "🔥");

    // 7. POST /stories/:storyId/reply
    const replyRes = await storiesApiMod.replyToStory("st-alice-1", "Nice photo!");
    assert.equal(replyRes.payload.messageType, "story_reply");
    assert.equal(replyRes.payload.storyReply.storyId, "st-alice-1");

    // 8. GET /stories/:storyId/viewers
    const viewersPage1 = await storiesApiMod.getStoryViewers("st-self-1", {
      page: 1,
      limit: 1,
    });
    assert.equal(viewersPage1.hasMore, true);
    assert.equal(viewersPage1.viewers[0].user.fullName, "Alice");

    // 9. DELETE /stories/:storyId
    const delRes = await storiesApiMod.deleteStory("st-self-1");
    assert.equal(delRes.success, true);

    assert.equal(
      recordedRequests.filter((r) => r.pathname.startsWith("/api/v1/stories")).length,
      9,
    );

    // 10. Video story validation (duration & format) + multipart upload + cancellation
    await assert.rejects(
      () =>
        storiesApiMod.createStory({
          mediaType: "video",
          duration: 120,
          media: {
            uri: "file:///long.mp4",
            name: "long.mp4",
            type: "video/mp4",
            size: 1024,
          },
        }),
      (e) => e.status === 400 && /exceed/i.test(e.message),
    );

    await assert.rejects(
      () =>
        storiesApiMod.createStory({
          mediaType: "video",
          duration: 10,
          media: {
            uri: "file:///bad.avi",
            name: "bad.avi",
            type: "video/x-msvideo",
            size: 1024,
          },
        }),
      (e) => e.status === 400 && /unsupported video/i.test(e.message),
    );
  });

  it("2. Store manages viewer navigation, view dedupe, failure safety, pagination & reply errors", async () => {
    const st1 = {
      _id: "st-a1",
      userId: { _id: "u-alice", fullName: "Alice", username: "alice" },
      mediaType: "text",
      textContent: "First",
      privacy: "contacts",
      expiresAt: futureIso(10),
      createdAt: new Date().toISOString(),
      hasViewed: false,
      reactionCounts: {},
    };
    const st2 = {
      _id: "st-a2",
      userId: { _id: "u-alice", fullName: "Alice", username: "alice" },
      mediaType: "text",
      textContent: "Second",
      privacy: "contacts",
      expiresAt: futureIso(10),
      createdAt: new Date().toISOString(),
      hasViewed: false,
      reactionCounts: {},
    };

    let failViewFirstCall = true;
    routeHandler = async (req, url, body, _raw, send) => {
      if (url.pathname === "/api/v1/stories/feed") {
        return send(200, {
          success: true,
          data: [
            {
              user: { _id: "u-alice", fullName: "Alice", username: "alice" },
              isSelf: false,
              hasUnseen: true,
              stories: [st1, st2],
            },
          ],
        });
      }
      if (url.pathname === "/api/v1/stories/st-a1/view") {
        if (failViewFirstCall) {
          failViewFirstCall = false;
          return send(500, { message: "Temporary failure" });
        }
        return send(200, { success: true, data: { viewCount: 1, uniqueViewers: 1 } });
      }
      if (url.pathname === "/api/v1/stories/st-a1/react") {
        return send(200, { success: true, data: { success: true, emoji: body.emoji } });
      }
      if (url.pathname === "/api/v1/stories/st-a1/reply") {
        return send(403, {
          code: "CONTACT_NOT_ACCEPTED",
          message: "You must be mutual contacts to reply to this story.",
        });
      }
      if (url.pathname === "/api/v1/stories/st-self-x/viewers") {
        const page = Number(url.searchParams.get("page") || "1");
        return send(200, {
          success: true,
          data: {
            storyId: "st-self-x",
            totalViews: 2,
            uniqueViewers: 2,
            page,
            limit: 1,
            hasMore: page === 1,
            viewers: [
              {
                user: { _id: `u-${page}`, fullName: `User ${page}` },
                viewedAt: new Date().toISOString(),
                reaction: null,
              },
            ],
          },
        });
      }
      send(200, { success: true, data: {} });
    };

    await storiesStoreMod.storiesStore.fetchFeed();
    storiesStoreMod.storiesStore.openFeedViewer(0, 0);
    assert.equal(storiesStoreMod.storiesStore.getState().viewerOpen, true);

    // Failed view request must NOT mark st-a1 as viewed
    await storiesStoreMod.storiesStore.recordView("st-a1");
    assert.equal(
      storiesStoreMod.storiesStore.getState().feed[0].stories[0].hasViewed,
      false,
    );

    // Retry succeeds and flips st-a1 to viewed, while st-a2 keeps group unseen
    await storiesStoreMod.storiesStore.recordView("st-a1");
    assert.equal(
      storiesStoreMod.storiesStore.getState().feed[0].stories[0].hasViewed,
      true,
    );
    assert.equal(storiesStoreMod.storiesStore.getState().feed[0].hasUnseen, true);

    // Concurrent recordView calls for same story are deduplicated
    await Promise.all([
      storiesStoreMod.storiesStore.recordView("st-a1"),
      storiesStoreMod.storiesStore.recordView("st-a1"),
    ]);
    assert.equal(
      recordedRequests.filter((r) => r.pathname.endsWith("/st-a1/view")).length,
      3,
    );

    // Optimistic react + next/prev navigation
    await storiesStoreMod.storiesStore.reactToStory("st-a1", "❤️");
    assert.equal(
      storiesStoreMod.storiesStore.getState().feed[0].stories[0].reactionCounts["❤️"],
      1,
    );
    storiesStoreMod.storiesStore.nextStory();
    assert.equal(storiesStoreMod.storiesStore.getState().activeStoryIndex, 1);
    storiesStoreMod.storiesStore.prevStory();
    assert.equal(storiesStoreMod.storiesStore.getState().activeStoryIndex, 0);

    // Mutual-contact reply failure propagates clean error
    await assert.rejects(
      () => storiesStoreMod.storiesStore.replyToStory("st-a1", "Hey!"),
      (e) => e.status === 403 && e.code === "CONTACT_NOT_ACCEPTED",
    );

    // Paginated viewers loadMoreViewers appends page 2
    await storiesStoreMod.storiesStore.fetchStoryViewers({
      _id: "st-self-x",
      id: "st-self-x",
      userId: "u-self",
      mediaType: "text",
      mediaUrl: "",
      duration: 7,
      textContent: "Hi",
      caption: "",
      textAlignment: "center",
      textSize: "lg",
      overlays: [],
      background: { type: "color", value: "#000", textColor: "#fff", font: "sans" },
      privacy: "contacts",
      expiresAt: futureIso(10),
    });
    assert.equal(storiesStoreMod.storiesStore.getState().viewersList.length, 1);
    await storiesStoreMod.storiesStore.loadMoreViewers();
    assert.equal(storiesStoreMod.storiesStore.getState().viewersList.length, 2);
    assert.equal(storiesStoreMod.storiesStore.getState().viewersHasMore, false);
  });

  it("3. Purges expired 24h stories, handles FEATURE_DISABLED & syncs all 4 Socket.IO events", async () => {
    let includeBobInFeed = false;
    routeHandler = async (req, url, _body, _raw, send) => {
      if (url.pathname === "/api/v1/stories/feed") {
        const groups = [
          {
            user: { _id: "u-self", fullName: "Me" },
            isSelf: true,
            hasUnseen: false,
            stories: [
              {
                _id: "st-expired",
                userId: "u-self",
                mediaType: "text",
                textContent: "Old story",
                expiresAt: pastIso(5),
              },
              {
                _id: "st-live",
                userId: "u-self",
                mediaType: "text",
                textContent: "Fresh story",
                expiresAt: futureIso(5),
                viewCount: 0,
                uniqueViewers: 0,
                reactionCounts: {},
              },
            ],
          },
        ];
        if (includeBobInFeed) {
          groups.push({
            user: { _id: "u-bob", fullName: "Bob", username: "bob" },
            isSelf: false,
            hasUnseen: true,
            stories: [
              {
                _id: "st-bob-1",
                userId: "u-bob",
                mediaType: "text",
                textContent: "Live socket story",
                expiresAt: futureIso(24),
                hasViewed: false,
              },
            ],
          });
        }
        return send(200, { success: true, data: groups });
      }
      if (url.pathname === "/api/v1/stories/my") {
        return send(200, {
          success: true,
          data: [
            {
              _id: "st-expired",
              userId: "u-self",
              mediaType: "text",
              textContent: "Old story",
              expiresAt: pastIso(5),
            },
            {
              _id: "st-live",
              userId: "u-self",
              mediaType: "text",
              textContent: "Fresh story",
              expiresAt: futureIso(5),
              viewCount: 0,
              uniqueViewers: 0,
              reactionCounts: {},
            },
          ],
        });
      }
      if (req.method === "GET" && url.pathname === "/api/v1/stories/user/u-disabled") {
        return send(403, {
          code: "FEATURE_DISABLED",
          feature: "storiesEnabled",
          message: "Stories feature is disabled.",
        });
      }
      send(200, { success: true, data: {} });
    };

    await storiesStoreMod.storiesStore.fetchFeed();
    await storiesStoreMod.storiesStore.fetchMyStories();

    // Expired stories are pruned automatically on load
    assert.equal(storiesStoreMod.storiesStore.getState().myStories.length, 1);
    assert.equal(storiesStoreMod.storiesStore.getState().myStories[0]._id, "st-live");

    // Socket.IO: story:viewed updates counts live
    socketMod.notificationSocket._dispatchTestEvent("story:viewed", {
      storyId: "st-live",
      viewCount: 4,
      uniqueViewers: 3,
      viewerId: "u-alice",
    });
    assert.equal(storiesStoreMod.storiesStore.getState().myStories[0].viewCount, 4);
    assert.equal(
      storiesStoreMod.storiesStore.getState().myStories[0].uniqueViewers,
      3,
    );

    // Socket.IO: story:reaction increments reaction count live
    socketMod.notificationSocket._dispatchTestEvent("story:reaction", {
      storyId: "st-live",
      emoji: "👏",
      userId: "u-alice",
    });
    assert.equal(
      storiesStoreMod.storiesStore.getState().myStories[0].reactionCounts["👏"],
      1,
    );

    // Socket.IO: story:new refreshes feed so new peer story appears
    includeBobInFeed = true;
    socketMod.notificationSocket._dispatchTestEvent("story:new", {
      storyId: "st-bob-1",
      userId: "u-bob",
      mediaType: "text",
    });
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(
      storiesStoreMod.storiesStore
        .getState()
        .feed.some((g) => g.user._id === "u-bob" && g.hasUnseen),
    );

    // Socket.IO: story:deleted removes story cleanly
    socketMod.notificationSocket._dispatchTestEvent("story:deleted", {
      storyId: "st-bob-1",
      userId: "u-bob",
    });
    assert.equal(
      storiesStoreMod.storiesStore
        .getState()
        .feed.some((g) => g.user._id === "u-bob"),
      false,
    );

    // FEATURE_DISABLED sets storiesDisabled cleanly
    const ok = await storiesStoreMod.storiesStore.openUserStories("u-disabled");
    assert.equal(ok, false);
    assert.equal(storiesStoreMod.storiesStore.getState().storiesDisabled, true);

    // Notification helper routes story notifications properly
    const replyDest = notifHelpersMod.resolveNotificationDestination({
      id: "n1",
      category: "story",
      type: "story_reply",
      title: "New story reply",
      body: "Hey!",
      isRead: false,
      sender: { id: "u-alice", fullName: "Alice" },
      data: { chatId: "u-alice", storyId: "st-live" },
      createdAt: new Date().toISOString(),
    });
    assert.deepEqual(replyDest, {
      pathname: "/chat/[id]",
      params: { id: "u-alice" },
    });

    // Store cancelCreateStory aborts in-flight video upload and resets creating state
    routeHandler = async (req, url, _body, _raw, send) => {
      if (req.method === "POST" && url.pathname === "/api/v1/stories") {
        await new Promise((r) => setTimeout(r, 1500));
        return send(201, {
          success: true,
          data: { _id: "st-never", userId: "u-self", mediaType: "video", expiresAt: futureIso(24) },
        });
      }
      send(200, { success: true, data: {} });
    };

    const uploadPromise = storiesStoreMod.storiesStore.createStory({
      mediaType: "video",
      duration: 12,
      media: {
        uri: "file:///clip.mp4",
        name: "clip.mp4",
        type: "video/mp4",
        size: 2048,
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(storiesStoreMod.storiesStore.getState().creating, true);
    storiesStoreMod.storiesStore.cancelCreateStory();
    assert.rejects(() => uploadPromise, (e) => e.code === "ERR_CANCELED");
  });

  it("4. Interactive overlay math, clamping, duplicate/delete & emoji-in-reply contract", async () => {
    const first = storyOverlaysMod.createStoryOverlay({
      type: "emoji",
      content: "🔥",
      existingCount: 0,
    });
    const second = storyOverlaysMod.createStoryOverlay({
      type: "text",
      content: "Weekend Trip",
      existingCount: 1,
      color: "#facc15",
      font: "mono",
    });

    assert.notEqual(first.id, second.id);
    assert.ok(first.x !== second.x || first.y !== second.y);

    // Drag, scale & rotate within canvas bounds (clamped)
    const canvas = { width: 320, height: 390 };
    const updatedList = storyOverlaysMod.updateOverlayById(
      [first, second],
      first.id,
      { x: 140, y: -25, scale: 9, rotation: 405 },
      canvas,
      { width: 60, height: 60 },
    );
    const moved = updatedList.find((o) => o.id === first.id);
    assert.ok(moved.x <= 92 && moved.x >= 70);
    assert.ok(moved.y >= 8 && moved.y <= 25);
    assert.equal(moved.scale, storyOverlaysMod.OVERLAY_MAX_SCALE);
    assert.equal(moved.rotation, 45);

    // Duplicate creates distinct copy and keeps original intact
    const dup = storyOverlaysMod.duplicateOverlayById(updatedList, second.id);
    assert.equal(dup.overlays.length, 3);
    assert.ok(dup.duplicatedId);

    // Delete targets only the specified sticker
    const afterDelete = storyOverlaysMod.removeOverlayById(dup.overlays, first.id);
    assert.equal(afterDelete.length, 2);
    assert.equal(afterDelete.some((o) => o.id === first.id), false);

    // Sanitize for submit trims text & excludes blank stickers
    const sanitized = storyOverlaysMod.sanitizeOverlaysForSubmit([
      ...afterDelete,
      { ...second, id: "empty-1", content: "   " },
    ]);
    assert.equal(sanitized.length, 2);

    // Reply containing multiple emojis preserves message text cleanly without sending a reaction
    let replyBody = null;
    let reactCalled = 0;
    routeHandler = async (req, url, body, _raw, send) => {
      if (req.method === "POST" && url.pathname.endsWith("/reply")) {
        replyBody = body;
        return send(200, {
          success: true,
          data: {
            payload: { _id: "m-emoji", receiverId: "u-alice", text: body.text },
          },
        });
      }
      if (req.method === "POST" && url.pathname.endsWith("/react")) {
        reactCalled += 1;
        return send(200, { success: true, data: { success: true } });
      }
      send(200, { success: true, data: {} });
    };

    const replyRes = await storiesStoreMod.storiesStore.replyToStory(
      "st-alice-2",
      "So good 😍🔥🥳",
      "u-alice",
    );
    assert.equal(replyBody?.text, "So good 😍🔥🥳");
    assert.equal(replyRes.peerId, "u-alice");
    assert.equal(reactCalled, 0);
  });
});
