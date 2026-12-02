import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-contacts-api-hooks-test-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = reqFromApp("axios");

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
    useSyncExternalStore(_subscribe, getSnapshot) {
      return getSnapshot();
    },
    useState(init) {
      const i = idxState++;
      if (!(i in states)) {
        states[i] = typeof init === "function" ? init() : init;
      }
      const setState = (val) => {
        const next = typeof val === "function" ? val(states[i]) : val;
        states[i] = next;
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
    runHook(fn) {
      idxState = 0;
      idxRef = 0;
      idxCb = 0;
      idxMemo = 0;
      idxEffect = 0;
      const result = fn();
      for (const e of effects) {
        if (e?.pending) {
          e.pending = false;
          if (typeof e.cleanup === "function") e.cleanup();
          e.cleanup = e.fn();
        }
      }
      return result;
    },
  };
}

describe("Contacts API (all 19 endpoints), Data Layer Hooks & Socket.IO", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  const recordedRequests = [];
  let routeHandler = null;

  let contactsApiMod;
  let contactsStoreMod;
  let useContactsMod;
  let tokenStorageMod;
  let authStateMod;
  let socketMod;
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
        path.join(APP_DIR, "src/lib/api/contacts.api.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"),
        path.join(APP_DIR, "src/lib/contacts/contactsStore.ts"),
        path.join(APP_DIR, "src/hooks/useContacts.ts"),
      ],
      { cwd: APP_DIR },
    );

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = raw ? JSON.parse(raw) : undefined;
      recordedRequests.push({
        method: req.method,
        pathname: url.pathname,
        search: url.search,
        query: Object.fromEntries(url.searchParams.entries()),
        headers: req.headers,
        body,
      });

      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };

      if (routeHandler) {
        await routeHandler(req, url, body, send);
        return;
      }
      send(404, { success: false, message: "Unhandled route" });
    });

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "react") return hookHarness.reactStub;
      if (request === "axios") return axiosMod;
      if (request === "react-native") {
        return {
          Platform: { OS: "ios" },
          AppState: { addEventListener: () => ({ remove() {} }) },
        };
      }
      if (request === "expo-constants") return { default: { expoConfig: {} } };
      if (request === "expo-device") return { isDevice: true };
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
      if (request === "expo-local-authentication") {
        return {
          hasHardwareAsync: async () => false,
          isEnrolledAsync: async () => false,
        };
      }
      if (request === "expo-crypto") {
        return { getRandomBytes: (n) => new Uint8Array(n) };
      }
      if (request === "expo-application") {
        return { nativeApplicationVersion: "1.0.0" };
      }
      if (request.endsWith("toastService")) {
        return { toast: { success() {}, error() {}, info() {}, warning() {} } };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    const reqOut = createRequire(path.join(OUT_DIR, "package.json"));
    tokenStorageMod = reqOut("./lib/storage/tokenStorage.js");
    authStateMod = reqOut("./lib/storage/authState.js");
    contactsApiMod = reqOut("./lib/api/contacts.api.js");
    socketMod = reqOut("./lib/realtime/notificationSocket.js");
    contactsStoreMod = reqOut("./lib/contacts/contactsStore.js");
    useContactsMod = reqOut("./hooks/useContacts.js");
  });

  beforeEach(async () => {
    recordedRequests.length = 0;
    routeHandler = null;
    asyncStoreMap.clear();
    secureStoreMap.clear();
    hookHarness.reset();
    contactsStoreMod.contactsStore.reset({ clearStorage: true });
    await tokenStorageMod.tokenStorage.clear();
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "user-a" }),
      refreshToken: "ref-a",
    });
    authStateMod.authState.set(true);
  });

  after(async () => {
    Module._load = originalLoad;
    process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    if (server) {
      await new Promise((r) => server.close(r));
    }
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  it("tests all 19 Contacts API endpoints: method, URL encoding, payload, response, and error normalization", async () => {
    const api = contactsApiMod.contactsApi;
    const specialId = "user/with space";
    const encodedUser = encodeURIComponent(specialId);
    const reqSpecialId = "req/42";
    const encodedReq = encodeURIComponent(reqSpecialId);

    routeHandler = async (_req, url, body, send) => {
      if (url.pathname === "/api/v1/contacts" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            contacts: [
              { _id: "u2", fullName: "Jane Doe", username: "jane", nickname: "J" },
            ],
            total: 1,
            page: Number(url.searchParams.get("page") || 1),
            limit: Number(url.searchParams.get("limit") || 50),
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/count" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: { totalContacts: 7, count: 7 },
        });
      }
      if (url.pathname === "/api/v1/contacts/search" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            users: [
              {
                _id: "u8",
                fullName: "Search User",
                username: "search_u",
                isContact: false,
                relationship: "none",
                mutualCount: 2,
              },
            ],
          },
        });
      }
      if (url.pathname === `/api/v1/contacts/mutual/${encodedUser}` && _req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            mutualContacts: [
              { _id: "u9", fullName: "Mutual Pal", username: "mutual_pal", nickname: null },
            ],
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/bulk" && _req.method === "POST") {
        return send(201, {
          success: true,
          data: {
            addedCount: 1,
            alreadyExistsCount: 1,
            invalidCount: 1,
            blockedCount: 0,
            totalProcessed: 1,
            skippedCount: 2,
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/chats") {
        return send(200, {
          success: true,
          data: {
            chats: [
              {
                user: { _id: "u2", fullName: "Jane Doe", username: "jane", avatar: { url: "https://x/a.png" } },
                lastMessage: { id: "m1", senderId: "u2", receiverId: "user-a", text: "Hello", createdAt: "2026-12-01T10:00:00Z" },
                unread: 2,
              },
            ],
            totalContacts: 5,
          },
        });
      }
      if (url.pathname === `/api/v1/contacts/${encodedUser}`) {
        if (_req.method === "GET") {
          return send(200, { success: true, data: { _id: specialId, fullName: "Jane", username: "jane", nickname: "J" } });
        }
        if (_req.method === "POST") {
          return send(201, { success: true, data: { contactId: specialId, nickname: body?.nickname ?? null, isContact: true } });
        }
        if (_req.method === "PATCH" || _req.method === "PUT") {
          return send(200, { success: true, data: { contactId: specialId, nickname: body?.nickname ?? null } });
        }
        if (_req.method === "DELETE") {
          return send(200, { success: true, data: { contactId: specialId, isContact: false } });
        }
      }
      if (url.pathname === `/api/v1/contacts/${encodedUser}/nickname` && _req.method === "PATCH") {
        return send(200, { success: true, data: { contactId: specialId, nickname: body?.nickname ?? null } });
      }
      if (url.pathname === "/api/v1/contacts/requests" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            incoming: [{ requestId: "r1", sender: { _id: "u3", fullName: "Bob", username: "bob" }, note: "Hi", mutualCount: 1, createdAt: "2026-12-01T00:00:00Z" }],
            outgoing: [{ requestId: "r2", recipient: { _id: "u4", fullName: "Alice", username: "alice" }, note: "", createdAt: "2026-12-01T00:00:00Z" }],
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/requests/history" && _req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            items: [{ _id: "r3", senderId: "user-a", recipientId: "u5", status: "accepted", createdAt: "2026-11-30T00:00:00Z", respondedAt: "2026-12-01T00:00:00Z" }],
            total: 1,
            page: Number(url.searchParams.get("page") || 1),
            limit: Number(url.searchParams.get("limit") || 20),
            totalPages: 1,
          },
        });
      }
      if (url.pathname === `/api/v1/contacts/requests/${encodedUser}` && _req.method === "POST") {
        return send(201, { success: true, data: { requestId: "r99", recipientId: specialId, status: "pending", message: "Sent" } });
      }
      if (url.pathname === `/api/v1/contacts/requests/${encodedReq}/accept`) {
        return send(200, { success: true, data: { requestId: reqSpecialId, contactId: "u3", status: "accepted" } });
      }
      if (url.pathname === `/api/v1/contacts/requests/${encodedReq}/reject`) {
        return send(200, { success: true, data: { requestId: reqSpecialId, status: "rejected" } });
      }
      if (url.pathname === `/api/v1/contacts/requests/${encodedReq}/cancel`) {
        return send(200, { success: true, data: { requestId: reqSpecialId, status: "cancelled" } });
      }
      if (url.pathname === `/api/v1/contacts/requests/${encodedReq}` && _req.method === "DELETE") {
        return send(200, { success: true, data: { requestId: reqSpecialId, status: "cancelled" } });
      }
      return send(404, { success: false, message: "Not found" });
    };

    const list = await api.getContacts({ page: 1, limit: 25, search: "jane" });
    assert.equal(list.contacts.length, 1);
    assert.equal(list.total, 1);

    const cnt = await api.getContactsCount();
    assert.equal(cnt.count, 7);
    assert.equal(cnt.totalContacts, 7);

    const searched = await api.searchUsers({ q: "a+b@test" });
    assert.equal(searched.length, 1);
    assert.equal(searched[0].mutualCount, 2);
    // Short query < 2 chars must not issue HTTP request
    const emptySearch = await api.searchUsers("a");
    assert.deepEqual(emptySearch, []);

    const mutual = await api.getMutualContacts(specialId);
    assert.equal(mutual.length, 1);
    assert.equal(mutual[0].id, "u9");

    const bulk = await api.bulkAddContacts(["u8", "u2", "bad-id"]);
    assert.equal(bulk.addedCount, 1);
    assert.equal(bulk.skippedCount, 2);

    const chats = await api.getChatList();
    assert.equal(chats.chats.length, 1);
    assert.equal(chats.totalContacts, 5);
    assert.equal(chats.chats[0].unread, 2);

    const single = await api.getContactById(specialId);
    assert.equal(single.id, specialId);
    assert.equal(single.nickname, "J");

    const added = await api.addContact(specialId, { nickname: "  Bestie  " });
    assert.equal(added.isContact, true);
    assert.equal(added.nickname, "Bestie");

    const patched = await api.updateContactNickname(specialId, { nickname: "  Janey  " });
    assert.equal(patched.nickname, "Janey");

    const putRes = await api.putContact(specialId, { nickname: "PutNick" });
    assert.equal(putRes.nickname, "PutNick");

    const patchAlias = await api.patchContactNickname(specialId, { nickname: "AliasNick" });
    assert.equal(patchAlias.nickname, "AliasNick");

    const removed = await api.removeContact(specialId);
    assert.equal(removed.isContact, false);

    const reqs = await api.getContactRequests();
    assert.equal(reqs.incoming.length, 1);
    assert.equal(reqs.outgoing.length, 1);

    const hist = await api.getContactRequestHistory({ page: 2, limit: 10, status: "accepted" });
    assert.equal(hist.items.length, 1);
    assert.equal(hist.page, 2);

    const sent = await api.sendContactRequest(specialId, { note: "  Hey!  " });
    assert.equal(sent.requestId, "r99");

    const accepted = await api.acceptContactRequest(reqSpecialId);
    assert.equal(accepted.status, "accepted");

    const rejected = await api.rejectContactRequest(reqSpecialId);
    assert.equal(rejected.status, "rejected");

    const cancelled = await api.cancelContactRequest(reqSpecialId);
    assert.equal(cancelled.status, "cancelled");

    const deletedReq = await api.deleteContactRequest(reqSpecialId);
    assert.equal(deletedReq.status, "cancelled");

    // Verify exact HTTP methods, URLs, and payloads recorded (all 19 endpoints)
    assert.deepEqual(
      recordedRequests.map((r) => `${r.method} ${r.pathname}${r.search}`),
      [
        "GET /api/v1/contacts?page=1&limit=25&search=jane",
        "GET /api/v1/contacts/count",
        "GET /api/v1/contacts/search?q=a%2Bb%40test",
        `GET /api/v1/contacts/mutual/${encodedUser}`,
        "POST /api/v1/contacts/bulk",
        "GET /api/v1/contacts/chats",
        `GET /api/v1/contacts/${encodedUser}`,
        `POST /api/v1/contacts/${encodedUser}`,
        `PATCH /api/v1/contacts/${encodedUser}`,
        `PUT /api/v1/contacts/${encodedUser}`,
        `PATCH /api/v1/contacts/${encodedUser}/nickname`,
        `DELETE /api/v1/contacts/${encodedUser}`,
        "GET /api/v1/contacts/requests",
        "GET /api/v1/contacts/requests/history?page=2&limit=10&status=accepted",
        `POST /api/v1/contacts/requests/${encodedUser}`,
        `POST /api/v1/contacts/requests/${encodedReq}/accept`,
        `POST /api/v1/contacts/requests/${encodedReq}/reject`,
        `POST /api/v1/contacts/requests/${encodedReq}/cancel`,
        `DELETE /api/v1/contacts/requests/${encodedReq}`,
      ],
    );
    assert.deepEqual(recordedRequests[4].body, { contactIds: ["u8", "u2", "bad-id"] });
    assert.deepEqual(recordedRequests[7].body, { nickname: "Bestie" });
    assert.deepEqual(recordedRequests[8].body, { nickname: "Janey" });
    assert.deepEqual(recordedRequests[14].body, { note: "Hey!" });

    // Error normalization checks (400 self, 403 blocked, 409 already sent, 404 not found)
    routeHandler = async (_req, _url, _body, send) => {
      send(409, { success: false, message: "Contact request already sent." });
    };
    await assert.rejects(
      () => api.sendContactRequest("u5"),
      (err) => err.code === "REQUEST_ALREADY_SENT" && err.status === 409,
    );

    routeHandler = async (_req, _url, _body, send) => {
      send(400, { success: false, message: "You can't add yourself." });
    };
    await assert.rejects(
      () => api.addContact("user-a"),
      (err) => err.code === "CANNOT_ADD_SELF" && err.status === 400,
    );

    routeHandler = async (_req, _url, _body, send) => {
      send(403, { success: false, message: "Cannot add this user as a contact." });
    };
    await assert.rejects(
      () => api.sendContactRequest("blocked-1"),
      (err) => err.code === "CANNOT_ADD_BLOCKED" && err.status === 403,
    );
  });

  it("supports hook fetching, optimistic updates, rollback on failure, duplicate protection, and query invalidation", async () => {
    let nicknameFail = false;
    let currentNickname = "OldNick";
    let requestsRefreshCount = 0;

    routeHandler = async (req, url, body, send) => {
      if (url.pathname === "/api/v1/contacts/chats") {
        return send(200, {
          success: true,
          data: {
            chats: [
              { user: { _id: "u2", fullName: "Jane Doe", username: "jane" }, lastMessage: null, unread: 1 },
            ],
            totalContacts: 1,
          },
        });
      }
      if (url.pathname === "/api/v1/contacts" && req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            contacts: [{ _id: "u2", fullName: "Jane Doe", username: "jane", nickname: currentNickname }],
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/u2" && req.method === "PATCH") {
        await new Promise((r) => setTimeout(r, 20));
        if (nicknameFail) {
          return send(500, { success: false, message: "DB unavailable" });
        }
        currentNickname = body?.nickname ?? null;
        return send(200, { success: true, data: { contactId: "u2", nickname: currentNickname } });
      }
      if (url.pathname === "/api/v1/contacts/requests" && req.method === "GET") {
        requestsRefreshCount += 1;
        return send(200, {
          success: true,
          data: {
            incoming: [{ requestId: "req1", sender: { _id: "u3", fullName: "Bob", username: "bob" }, note: "", mutualCount: 0, createdAt: "2026-12-01T00:00:00Z" }],
            outgoing: [],
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/requests/req1/accept" && req.method === "POST") {
        return send(200, { success: true, data: { requestId: "req1", contactId: "u3", status: "accepted" } });
      }
      return send(404, { success: false });
    };

    hookHarness.runHook(() => useContactsMod.useContactChats());
    for (let i = 0; i < 40 && !contactsStoreMod.contactsStore.getState().chatsLoaded; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }

    const chatsRes = hookHarness.runHook(() => useContactsMod.useContactChats({ autoFetch: false }));
    assert.equal(chatsRes.chats.length, 1);
    assert.equal(chatsRes.chats[0].nickname, "OldNick");

    // Optimistic update + rollback on failure
    nicknameFail = true;
    const nickHarness = createHookHarness();
    const nickHook = nickHarness.runHook(() => useContactsMod.useUpdateNickname());
    const failPromise = nickHook.updateNickname("u2", "TempNick");
    // Optimistically updated right away
    assert.equal(contactsStoreMod.contactsStore.getState().contacts[0].nickname, "TempNick");
    await assert.rejects(() => failPromise);
    // Rolled back cleanly!
    assert.equal(contactsStoreMod.contactsStore.getState().contacts[0].nickname, "OldNick");

    // Duplicate submission protection
    nicknameFail = false;
    const p1 = nickHook.updateNickname("u2", "NewNick");
    await assert.rejects(() => nickHook.updateNickname("u2", "SecondTap"));
    await p1;
    assert.equal(contactsStoreMod.contactsStore.getState().contacts[0].nickname, "NewNick");

    // Query invalidation on acceptRequest
    await contactsStoreMod.contactsStore.fetchRequests();
    const beforeRefresh = requestsRefreshCount;
    const acceptHarness = createHookHarness();
    const acceptHook = acceptHarness.runHook(() => useContactsMod.useAcceptRequest());
    await acceptHook.acceptRequest("req1");
    assert.ok(requestsRefreshCount > beforeRefresh, "Expected requests query invalidation after accept");
  });

  it("isolates cache per user across account switching and clears on logout", async () => {
    routeHandler = async (_req, url, _body, send) => {
      if (url.pathname === "/api/v1/contacts/chats") {
        const uid = contactsStoreMod.contactsStore.getState().activeUserId;
        return send(200, {
          success: true,
          data: {
            chats: [
              {
                user: { _id: `peer-${uid}`, fullName: `Peer of ${uid}`, username: `peer_${uid}` },
                lastMessage: null,
                unread: 0,
              },
            ],
            totalContacts: 1,
          },
        });
      }
      if (url.pathname === "/api/v1/contacts") {
        return send(200, { success: true, data: { contacts: [] } });
      }
      return send(200, { success: true, data: {} });
    };

    await contactsStoreMod.contactsStore.startRealtime("user-a");
    await contactsStoreMod.contactsStore.fetchChats();
    assert.equal(contactsStoreMod.contactsStore.getState().chats[0].user.id, "peer-user-a");

    // Switch to User B -> User A's data must not bleed into User B
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "user-b" }),
      refreshToken: "ref-b",
    });
    await contactsStoreMod.contactsStore.switchUser("user-b");
    assert.equal(contactsStoreMod.contactsStore.getState().chats.length, 0);

    await contactsStoreMod.contactsStore.fetchChats();
    assert.equal(contactsStoreMod.contactsStore.getState().chats[0].user.id, "peer-user-b");

    // Logout clears state and storage cache for user-b
    authStateMod.authState.set(false);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(contactsStoreMod.contactsStore.getState().activeUserId, null);
    assert.equal(contactsStoreMod.contactsStore.getState().chats.length, 0);
    assert.equal(asyncStoreMap.has("chatty.contacts.cache.v1.user-b"), false);

    // Socket.IO event dispatch updates store cleanly + dedup + conversationUpdated + reconnect
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "user-a" }),
      refreshToken: "ref-a",
    });
    authStateMod.authState.set(true);
    await contactsStoreMod.contactsStore.startRealtime("user-a");
    await contactsStoreMod.contactsStore.fetchChats();
    socketMod.notificationSocket._dispatchTestEvent("contact:request:received", {
      requestId: "sock-req-1",
      sender: { _id: "u9", fullName: "Socket Sender", username: "socks" },
      note: "Hello!",
    });
    assert.equal(
      contactsStoreMod.contactsStore.getState().incomingRequests.some((r) => r.requestId === "sock-req-1"),
      true,
    );

    // Duplicate newMessage event with same ID must not double-increment unread
    socketMod.notificationSocket._dispatchTestEvent("newMessage", {
      id: "msg-dup-1",
      senderId: "peer-user-a",
      receiverId: "user-a",
      text: "Ping",
      createdAt: "2026-12-02T01:00:00Z",
    });
    socketMod.notificationSocket._dispatchTestEvent("newMessage", {
      id: "msg-dup-1",
      senderId: "peer-user-a",
      receiverId: "user-a",
      text: "Ping",
      createdAt: "2026-12-02T01:00:00Z",
    });
    assert.equal(contactsStoreMod.contactsStore.getState().chats[0].unread, 1);

    // conversationUpdated resets unread to authoritative server value
    socketMod.notificationSocket._dispatchTestEvent("conversationUpdated", {
      userId: "peer-user-a",
      unreadCount: 0,
      lastMessage: { id: "msg-dup-1", senderId: "peer-user-a", receiverId: "user-a", text: "Ping", status: "seen" },
    });
    assert.equal(contactsStoreMod.contactsStore.getState().chats[0].unread, 0);
  });

  it("supports debounced search with AbortController cancellation, pagination, count, mutual contacts, and bulk add", async () => {
    const searchQueries = [];
    routeHandler = async (req, url, body, send) => {
      if (url.pathname === "/api/v1/contacts/search") {
        const q = url.searchParams.get("q");
        searchQueries.push(q);
        const delay = q === "al" ? 80 : 10;
        await new Promise((r) => setTimeout(r, delay));
        return send(200, {
          success: true,
          data: {
            users: [{ _id: `u-${q}`, fullName: `User ${q}`, username: `u_${q}`, isContact: false, relationship: "none" }],
          },
        });
      }
      if (url.pathname === "/api/v1/contacts" && req.method === "GET") {
        const page = Number(url.searchParams.get("page") || 1);
        return send(200, {
          success: true,
          data: {
            contacts: [
              page === 1
                ? { _id: "c1", fullName: "Alice", username: "alice", nickname: null }
                : { _id: "c2", fullName: "Bob", username: "bob", nickname: null },
            ],
            total: 2,
            page,
            limit: 1,
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/count") {
        return send(200, { success: true, data: { totalContacts: 2, count: 2 } });
      }
      if (url.pathname === "/api/v1/contacts/mutual/c1") {
        return send(200, {
          success: true,
          data: { mutualContacts: [{ _id: "m1", fullName: "Mutual One", username: "m1", nickname: null }] },
        });
      }
      if (url.pathname === "/api/v1/contacts/bulk") {
        return send(201, {
          success: true,
          data: { addedCount: 1, alreadyExistsCount: 1, invalidCount: 0, blockedCount: 0, totalProcessed: 1, skippedCount: 1 },
        });
      }
      return send(200, { success: true, data: {} });
    };

    // Debounced search + cancellation of stale request
    hookHarness.reset();
    let searchState = hookHarness.runHook(() => useContactsMod.useContactSearch({ debounceMs: 30 }));
    searchState.setQuery("al");
    hookHarness.runHook(() => useContactsMod.useContactSearch({ debounceMs: 30 }));
    await new Promise((r) => setTimeout(r, 40)); // "al" request started (80ms delay)
    searchState = hookHarness.runHook(() => useContactsMod.useContactSearch({ debounceMs: 30 }));
    searchState.setQuery("bob");
    hookHarness.runHook(() => useContactsMod.useContactSearch({ debounceMs: 30 }));
    await new Promise((r) => setTimeout(r, 120));
    searchState = hookHarness.runHook(() => useContactsMod.useContactSearch({ debounceMs: 30 }));
    assert.equal(searchState.results.length, 1);
    assert.equal(searchState.results[0].id, "u-bob");

    // Empty query resets results without issuing request
    searchState.setQuery("");
    searchState = hookHarness.runHook(() => useContactsMod.useContactSearch({ debounceMs: 30 }));
    assert.deepEqual(searchState.results, []);

    // Pagination + count + mutual + bulkAdd hooks
    await contactsStoreMod.contactsStore.fetchContacts({ page: 1, limit: 1 });
    assert.equal(contactsStoreMod.contactsStore.getState().contacts.length, 1);
    assert.equal(contactsStoreMod.contactsStore.getState().contactsHasMore, true);
    await contactsStoreMod.contactsStore.loadMoreContacts(1);
    assert.equal(contactsStoreMod.contactsStore.getState().contacts.length, 2);
    assert.equal(contactsStoreMod.contactsStore.getState().contactsHasMore, false);

    hookHarness.reset();
    hookHarness.runHook(() => useContactsMod.useContactsCount());
    for (let i = 0; i < 40 && !contactsStoreMod.contactsStore.getState().contactsCountLoaded; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const cntRes = hookHarness.runHook(() => useContactsMod.useContactsCount({ autoFetch: false }));
    assert.equal(cntRes.count, 2);

    hookHarness.reset();
    hookHarness.runHook(() => useContactsMod.useMutualContacts("c1"));
    for (let i = 0; i < 40; i++) {
      const mutCheck = hookHarness.runHook(() => useContactsMod.useMutualContacts("c1", { autoFetch: false }));
      if (mutCheck.count === 1) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const mutRes = hookHarness.runHook(() => useContactsMod.useMutualContacts("c1", { autoFetch: false }));
    assert.equal(mutRes.count, 1);

    hookHarness.reset();
    const bulkActions = hookHarness.runHook(() => useContactsMod.useBulkAddContacts());
    const bulkRes = await bulkActions.bulkAddContacts(["u-bob", "c1"]);
    assert.equal(bulkRes.addedCount, 1);
    assert.equal(bulkRes.alreadyExistsCount, 1);
  });
});
