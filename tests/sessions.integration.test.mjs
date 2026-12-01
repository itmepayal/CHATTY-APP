import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-app-sessions-test-${process.pid}`);
const requireFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = requireFromApp("axios");

const makeJwt = (payload) => {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

// Lightweight React hook driver to execute the real Sessions component tree in Node
function createHookHarness() {
  const states = [];
  const refs = [];
  const callbacks = [];
  const memos = [];
  const effects = [];
  const focusCallbacks = [];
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

  let rerenderRequested = false;

  const reactStub = {
    createElement(type, props, ...children) {
      return {
        $$typeof: Symbol.for("react.element"),
        type,
        props: {
          ...(props || {}),
          children:
            children.length === 1
              ? children[0]
              : children.length > 1
                ? children
                : props?.children,
        },
      };
    },
    Fragment: Symbol.for("react.fragment"),
    useState(init) {
      const i = idxState++;
      if (!(i in states)) {
        states[i] = typeof init === "function" ? init() : init;
      }
      const setState = (val) => {
        const next = typeof val === "function" ? val(states[i]) : val;
        if (!Object.is(next, states[i])) {
          states[i] = next;
          rerenderRequested = true;
        }
      };
      return [states[i], setState];
    },
    useRef(init) {
      const i = idxRef++;
      if (!(i in refs)) {
        refs[i] = { current: init };
      }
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
      states.length = 0;
      refs.length = 0;
      callbacks.length = 0;
      memos.length = 0;
      for (const e of effects) {
        if (typeof e?.cleanup === "function") e.cleanup();
      }
      effects.length = 0;
      focusCallbacks.length = 0;
      rerenderRequested = false;
    },
    registerFocusEffect(cb) {
      focusCallbacks.push(cb);
    },
    render(Component, { triggerFocus = false } = {}) {
      let tree;
      for (let pass = 0; pass < 10; pass++) {
        idxState = 0;
        idxRef = 0;
        idxCb = 0;
        idxMemo = 0;
        idxEffect = 0;
        rerenderRequested = false;
        focusCallbacks.length = 0;
        tree = Component({});
        for (const e of effects) {
          if (e.pending) {
            e.pending = false;
            if (typeof e.cleanup === "function") e.cleanup();
            e.cleanup = e.fn() || undefined;
          }
        }
        if (triggerFocus && pass === 0) {
          for (const fc of focusCallbacks) {
            fc();
          }
        }
        if (!rerenderRequested) break;
      }
      return tree;
    },
    unmount() {
      for (const e of effects) {
        if (typeof e?.cleanup === "function") e.cleanup();
      }
    },
  };
}

const expandStateless = (node) => {
  if (
    node &&
    typeof node === "object" &&
    typeof node.type === "function" &&
    node.type.name !== "SkeletonCard"
  ) {
    return expandStateless(node.type(node.props || {}));
  }
  return node;
};

function collectNodes(rawNode, pred, out = []) {
  const node = expandStateless(rawNode);
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, pred, out);
    return out;
  }
  if (pred(node)) out.push(node);
  if (node.props?.children) collectNodes(node.props.children, pred, out);
  if (node.props?.footer) collectNodes(node.props.footer, pred, out);
  return out;
}

const textContent = (rawNode) => {
  const node = expandStateless(rawNode);
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  if (typeof node === "object") {
    return [
      node.props?.label,
      node.props?.title,
      node.props?.subtitle,
      node.props?.text,
      node.props?.message,
      textContent(node.props?.children),
    ]
      .filter(Boolean)
      .join(" ");
  }
  return "";
};

const waitTick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

describe("Sessions API Frontend Integration", () => {
  let server;
  let baseUrl;
  let mockState;
  let calls = [];
  let tokenStorage;
  let authState;
  let authApi;
  let clientMod;
  let SessionsComponent;
  let hookHarness;
  let routerCalls;
  let unauthorizedEvents = 0;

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
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/api/auth.api.ts"),
        path.join(APP_DIR, "src/lib/sessions/deviceInfo.ts"),
        path.join(APP_DIR, "src/lib/sessions/sessionHelpers.ts"),
        path.join(APP_DIR, "src/components/sessions/SecurityOverviewCard.tsx"),
        path.join(APP_DIR, "src/components/sessions/SessionCard.tsx"),
        path.join(APP_DIR, "src/components/sessions/SessionSkeletons.tsx"),
        path.join(APP_DIR, "src/app/settings/sessions.tsx"),
      ],
      { stdio: "inherit" },
    );

    // Local HTTP server replicating backend /auth/sessions & /auth/refresh contracts
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let body = {};
      try {
        body = rawBody ? JSON.parse(rawBody) : {};
      } catch {}

      calls.push({ method: req.method, path: url.pathname, headers: req.headers, body });

      const send = (status, payload) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      if (url.pathname === "/api/v1/auth/refresh" && req.method === "POST") {
        const rt = body.refreshToken || req.headers["x-refresh-token"];
        if (!rt || rt !== mockState.validRefreshToken || mockState.revokedCurrent) {
          return send(401, {
            success: false,
            message: "Session has been revoked or expired. Please sign in again.",
          });
        }
        mockState.validAccessToken = makeJwt({
          id: "user1",
          sessionId: mockState.currentSessionId,
          exp: 9999999999,
        });
        mockState.validRefreshToken = `refresh-rotated-${++mockState.refreshSeq}`;
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            token: {
              accessToken: mockState.validAccessToken,
              refreshToken: mockState.validRefreshToken,
            },
          },
        });
      }

      const authHeader = req.headers.authorization || "";
      const bearer = authHeader.replace(/^Bearer\s+/i, "");
      if (!bearer || bearer !== mockState.validAccessToken || mockState.revokedCurrent) {
        return send(401, { success: false, message: "Invalid token" });
      }

      if (url.pathname === "/api/v1/auth/sessions" && req.method === "GET") {
        if (mockState.listError) {
          return send(mockState.listError.status, {
            success: false,
            message: mockState.listError.message,
          });
        }
        if (mockState.delayMs) {
          await waitTick(mockState.delayMs);
        }
        return send(200, {
          statusCode: 200,
          success: true,
          message: "Sessions retrieved.",
          data: { sessions: mockState.sessions },
        });
      }

      if (
        url.pathname === "/api/v1/auth/sessions/revoke-others" &&
        req.method === "POST"
      ) {
        if (mockState.revokeOthersError) {
          return send(mockState.revokeOthersError.status, {
            success: false,
            message: mockState.revokeOthersError.message,
          });
        }
        const beforeCount = mockState.sessions.length;
        mockState.sessions = mockState.sessions.filter((s) => s.current);
        const revokedCount = beforeCount - mockState.sessions.length;
        return send(200, {
          statusCode: 200,
          success: true,
          message: `Signed out of ${revokedCount} other session${revokedCount !== 1 ? "s" : ""}.`,
          data: { revokedCount },
        });
      }

      if (
        url.pathname.startsWith("/api/v1/auth/sessions/") &&
        req.method === "DELETE"
      ) {
        const sid = decodeURIComponent(
          url.pathname.replace("/api/v1/auth/sessions/", ""),
        );
        if (!/^[a-f0-9]{24}$/i.test(sid)) {
          return send(400, { success: false, message: "Invalid session ID." });
        }
        if (mockState.alreadyRevokedIds.has(sid)) {
          return send(409, {
            success: false,
            message: "Session is already revoked.",
          });
        }
        const idx = mockState.sessions.findIndex((s) => s.id === sid);
        if (idx === -1) {
          return send(404, { success: false, message: "Session not found." });
        }
        const removed = mockState.sessions[idx];
        mockState.sessions.splice(idx, 1);
        if (removed.current) {
          mockState.revokedCurrent = true;
        }
        return send(200, {
          statusCode: 200,
          success: true,
          data: null,
          message: "Session revoked successfully.",
        });
      }

      return send(404, { success: false, message: "Not found" });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
    process.env.EXPO_PUBLIC_API_URL = baseUrl;

    hookHarness = createHookHarness();
    routerCalls = { replace: [], push: [] };
    const secureMap = new Map();
    const asyncMap = new Map();

    const NamedBox = (name) => name;

    const originalLoad = Module._load;
    Module._load = function (request) {
      if (request === "react") {
        return {
          ...hookHarness.reactStub,
          default: hookHarness.reactStub,
          __esModule: true,
        };
      }
      if (request === "react-native") {
        class AnimatedValue {
          constructor(v) {
            this.v = v;
          }
        }
        return {
          Platform: { OS: "ios" },
          View: NamedBox("View"),
          Pressable: NamedBox("Pressable"),
          ActivityIndicator: NamedBox("ActivityIndicator"),
          RefreshControl: NamedBox("RefreshControl"),
          StyleSheet: { create: (s) => s, hairlineWidth: 1 },
          Animated: {
            Value: AnimatedValue,
            View: NamedBox("AnimatedView"),
            loop: () => ({ start: () => {}, stop: () => {} }),
            sequence: (x) => x,
            timing: () => ({}),
          },
        };
      }
      if (request === "expo-device") {
        return {
          manufacturer: "Apple",
          modelName: "iPhone",
          deviceName: "iPhone",
          osName: "iOS",
          osVersion: "18.0",
          deviceType: 1,
          DeviceType: { UNKNOWN: 0, PHONE: 1, TABLET: 2, DESKTOP: 3, TV: 4 },
        };
      }
      if (request === "expo-constants") {
        return { default: { expoConfig: { version: "1.0.0" } }, __esModule: true };
      }
      if (request === "expo-secure-store") {
        return {
          getItemAsync: async (k) => secureMap.get(k) ?? null,
          setItemAsync: async (k, v) => {
            secureMap.set(k, v);
          },
          deleteItemAsync: async (k) => {
            secureMap.delete(k);
          },
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        return {
          default: {
            getItem: async (k) => asyncMap.get(k) ?? null,
            setItem: async (k, v) => {
              asyncMap.set(k, v);
            },
            removeItem: async (k) => {
              asyncMap.delete(k);
            },
          },
        };
      }
      if (request === "expo-router") {
        return {
          useFocusEffect: (cb) => hookHarness.registerFocusEffect(cb),
          useRouter: () => ({
            replace: (to) => routerCalls.replace.push(to),
            push: (to) => routerCalls.push.push(to),
            back: () => {},
          }),
        };
      }
      if (request === "@expo/vector-icons") {
        return { Ionicons: NamedBox("Ionicons") };
      }
      if (request === "axios") {
        return axiosMod;
      }
      if (request.endsWith("theme/theme")) {
        return { alpha: (c, a) => `${c}@${a}` };
      }
      if (request.endsWith("/ui") || request.endsWith("components/ui")) {
        return {
          Text: NamedBox("Text"),
          fonts: { regular: "reg", medium: "med", semiBold: "semi" },
          usePalette: () => ({
            primary: "#6D28D9",
            muted: "#64748B",
            text: "#0F172A",
            text2: "#334155",
            line: "#E2E8F0",
            card: "#FFFFFF",
            surface: "#F8FAFC",
          }),
        };
      }
      if (request.endsWith("components/common/AppAlert")) {
        return {
          __esModule: true,
          default: NamedBox("AppAlert"),
        };
      }
      if (
        request.endsWith("settings/settings") ||
        request.endsWith("components/settings/settings")
      ) {
        return {
          ActionButton: NamedBox("ActionButton"),
          Banner: NamedBox("Banner"),
          DANGER: "#DC2626",
          SUCCESS: "#16A34A",
          Hero: NamedBox("Hero"),
          Page: NamedBox("Page"),
          SectionTitle: NamedBox("SectionTitle"),
        };
      }
      return originalLoad.apply(this, arguments);
    };

    const reqOut = createRequire(import.meta.url);
    tokenStorage = reqOut(path.join(OUT_DIR, "lib/storage/tokenStorage.js")).tokenStorage;
    authState = reqOut(path.join(OUT_DIR, "lib/storage/authState.js")).authState;
    clientMod = reqOut(path.join(OUT_DIR, "lib/api/client.js"));
    authApi = reqOut(path.join(OUT_DIR, "lib/api/auth.api.js")).authApi;
    SessionsComponent = reqOut(path.join(OUT_DIR, "app/settings/sessions.js")).default;

    clientMod.setUnauthorizedHandler(() => {
      unauthorizedEvents += 1;
    });
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    hookHarness.reset();
    calls = [];
    routerCalls = { replace: [], push: [] };
    const sid1 = "507f1f77bcf86cd799439011";
    const sid2 = "507f1f77bcf86cd799439012";
    const sid3 = "507f1f77bcf86cd799439013";
    mockState = {
      currentSessionId: sid1,
      validAccessToken: makeJwt({ id: "user1", sessionId: sid1, exp: 9999999999 }),
      validRefreshToken: "refresh-initial-1",
      refreshSeq: 1,
      revokedCurrent: false,
      alreadyRevokedIds: new Set(),
      listError: null,
      revokeOthersError: null,
      delayMs: 0,
      sessions: [
        {
          id: sid1,
          device: "Chrome on Linux",
          browser: "Chrome",
          os: "Linux",
          deviceType: "desktop",
          location: "Chandigarh, IN",
          lastActivity: "2026-12-01T08:00:00.000Z",
          createdAt: "2026-11-28T10:00:00.000Z",
          lastActiveLabel: "Just now",
          current: true,
        },
        {
          id: sid2,
          device: "Chatty iOS",
          browser: "Mobile Safari",
          os: "iOS 18",
          deviceType: "mobile",
          ip: "203.0.113.42",
          lastActivity: "2026-11-30T12:00:00.000Z",
          createdAt: "2026-11-25T10:00:00.000Z",
          lastActiveLabel: "2 hours ago",
          current: false,
        },
        {
          id: sid3,
          device: "iPad Pro",
          deviceType: "tablet",
          createdAt: "2026-11-20T10:00:00.000Z",
          current: false,
        },
      ],
    };
    await tokenStorage.setTokens({
      accessToken: mockState.validAccessToken,
      refreshToken: mockState.validRefreshToken,
    });
    authState.set(true);
  });

  it("1-2. Displays loading skeletons initially and loads authenticated sessions with optional fields only", async () => {
    mockState.delayMs = 50;
    const loadingTree = hookHarness.render(SessionsComponent, { triggerFocus: true });
    assert.ok(textContent(loadingTree).includes("Loading..."));
    assert.equal(collectNodes(loadingTree, (n) => n.type?.name === "SkeletonCard").length, 3);

    let loadedTree = loadingTree;
    for (let i = 0; i < 20; i++) {
      await waitTick(25);
      loadedTree = hookHarness.render(SessionsComponent);
      if (textContent(loadedTree).includes("3 devices signed in")) break;
    }
    const txt = textContent(loadedTree);
    assert.ok(txt.includes("3 devices signed in"));
    assert.ok(txt.includes("Chrome on Linux"));
    assert.ok(txt.includes("Chatty iOS"));
    assert.ok(txt.includes("203.0.113.42"));
    assert.ok(txt.includes("iPad Pro"));
    assert.ok(!txt.includes("Unknown location"), "Must not fabricate missing location");
    assert.ok(!txt.includes("Recently active"), "Must not fabricate missing lastActiveLabel");
  });

  it("3. Displays empty state cleanly when backend returns zero sessions", async () => {
    mockState.sessions = [];
    hookHarness.render(SessionsComponent, { triggerFocus: true });
    await waitTick();
    const tree = hookHarness.render(SessionsComponent);
    const txt = textContent(tree);
    assert.ok(txt.includes("No active sessions"));
    assert.ok(!txt.includes("All clear"));
  });

  it("4. Displays error banner and Retry button on API error instead of fake empty state", async () => {
    mockState.listError = { status: 500, message: "Sessions service unavailable" };
    hookHarness.render(SessionsComponent, { triggerFocus: true });
    await waitTick();
    const errTree = hookHarness.render(SessionsComponent);
    const errTxt = textContent(errTree);
    assert.ok(errTxt.includes("Sessions service unavailable"));
    assert.ok(errTxt.includes("Retry"));
    assert.ok(!errTxt.includes("All clear"));

    // Click Retry after recovery
    mockState.listError = null;
    const retryBtn = collectNodes(
      errTree,
      (n) => n.type === "ActionButton" && n.props?.label === "Retry",
    )[0];
    assert.ok(retryBtn);
    retryBtn.props.onPress();
    await waitTick();
    const recoveredTree = hookHarness.render(SessionsComponent);
    assert.ok(textContent(recoveredTree).includes("3 devices signed in"));
  });

  it("5, 7, 8, 10. Revoke other sessions shows confirmation, locks pending state, calls POST /auth/sessions/revoke-others, refreshes list, keeps user logged in", async () => {
    hookHarness.render(SessionsComponent, { triggerFocus: true });
    await waitTick();
    let tree = hookHarness.render(SessionsComponent);

    const revokeAllBtn = collectNodes(
      tree,
      (n) =>
        n.type === "ActionButton" &&
        n.props?.label === "Sign out of all other devices",
    )[0];
    assert.ok(revokeAllBtn);
    assert.equal(revokeAllBtn.props.disabled, false);
    revokeAllBtn.props.onPress();

    tree = hookHarness.render(SessionsComponent);
    const confirmAlert = collectNodes(
      tree,
      (n) => n.type === "AppAlert" && n.props?.title === "Sign out all other devices?",
    )[0];
    assert.equal(confirmAlert.props.visible, true);

    const signOutAllAction = confirmAlert.props.buttons.find((b) => b.text === "Sign out all");
    await signOutAllAction.onPress();
    await waitTick();

    const postCall = calls.find(
      (c) => c.method === "POST" && c.path === "/api/v1/auth/sessions/revoke-others",
    );
    assert.ok(postCall);
    assert.equal(authState.get(), true, "Current user stays signed in");
    assert.ok(await tokenStorage.get());

    const afterTree = hookHarness.render(SessionsComponent);
    assert.ok(textContent(afterTree).includes("1 device signed in"));
    assert.ok(textContent(afterTree).includes("Signed out of 2 other devices."));
  });

  it("6, 7, 8, 10. Revoke individual other session passes exact ID, confirms, refreshes list, preserves current login", async () => {
    hookHarness.render(SessionsComponent, { triggerFocus: true });
    await waitTick();
    let tree = hookHarness.render(SessionsComponent);

    const targetBtn = collectNodes(
      tree,
      (n) => n.type === "Pressable" && n.props?.accessibilityLabel === "Sign out Chatty iOS",
    )[0];
    assert.ok(targetBtn);
    targetBtn.props.onPress();

    tree = hookHarness.render(SessionsComponent);
    const alert = collectNodes(
      tree,
      (n) => n.type === "AppAlert" && n.props?.title === "Sign out this device?",
    )[0];
    assert.equal(alert.props.visible, true);

    const confirmBtn = alert.props.buttons.find((b) => b.text === "Sign out");
    await confirmBtn.onPress();
    await waitTick();

    const delCall = calls.find(
      (c) =>
        c.method === "DELETE" &&
        c.path === "/api/v1/auth/sessions/507f1f77bcf86cd799439012",
    );
    assert.ok(delCall);
    assert.equal(authState.get(), true);
    assert.equal(routerCalls.replace.length, 0);

    const afterTree = hookHarness.render(SessionsComponent);
    const afterText = textContent(afterTree);
    assert.ok(afterText.includes("2 devices signed in"));
    assert.ok(afterText.includes("Chatty iOS has been signed out."));
    const remainingSignOutButtons = collectNodes(
      afterTree,
      (n) =>
        n.type === "Pressable" &&
        typeof n.props?.accessibilityLabel === "string" &&
        n.props.accessibilityLabel.startsWith("Sign out "),
    );
    assert.ok(
      !remainingSignOutButtons.some(
        (b) => b.props.accessibilityLabel === "Sign out Chatty iOS",
      ),
    );
  });

  it("9. Revoking current session clears auth tokens, sets authState=false, and redirects to /auth/login", async () => {
    hookHarness.render(SessionsComponent, { triggerFocus: true });
    await waitTick();
    let tree = hookHarness.render(SessionsComponent);

    const currentSignOutBtn = collectNodes(
      tree,
      (n) => n.type === "Pressable" && n.props?.accessibilityLabel === "Sign out Chrome on Linux",
    )[0];
    assert.ok(currentSignOutBtn);
    currentSignOutBtn.props.onPress();

    tree = hookHarness.render(SessionsComponent);
    const alert = collectNodes(
      tree,
      (n) => n.type === "AppAlert" && n.props?.title === "Sign out current device?",
    )[0];
    assert.equal(alert.props.visible, true);

    const confirmBtn = alert.props.buttons.find((b) => b.text === "Sign out");
    await confirmBtn.onPress();
    await waitTick();

    assert.equal(authState.get(), false);
    assert.equal(await tokenStorage.get(), null);
    assert.equal(await tokenStorage.getRefreshToken(), null);
    assert.ok(routerCalls.replace.includes("/auth/login"));
  });

  it("11-12. Concurrent getSessions deduplicates, expired access token refreshes cleanly, and revoked session stops without refresh loop", async () => {
    // 1) Deduplicate concurrent getSessions()
    calls = [];
    const [a, b] = await Promise.all([authApi.getSessions(), authApi.getSessions()]);
    assert.equal(a.length, 3);
    assert.equal(b.length, 3);
    const getCount = calls.filter((c) => c.path === "/api/v1/auth/sessions").length;
    assert.equal(getCount, 1, "Concurrent getSessions should share in-flight request");

    // 2) Expired access token with valid refresh token -> auto-refreshes & retries GET /auth/sessions
    await tokenStorage.set("expired-access-token");
    calls = [];
    const refreshedList = await authApi.getSessions();
    assert.equal(refreshedList.length, 3);
    assert.equal(
      calls.filter((c) => c.path === "/api/v1/auth/refresh").length,
      1,
    );
    assert.equal(authState.get(), true);

    // 3) Invalid session ID rejected
    await assert.rejects(() => authApi.revokeSession("   "), /Invalid session ID/);
    await assert.rejects(
      () => authApi.revokeSession("bad-id"),
      (err) => err?.response?.status === 400,
    );

    // 4) Revoked current session on backend -> 401 -> single refresh fails -> clears session, zero loop
    mockState.revokedCurrent = true;
    const unauthBefore = unauthorizedEvents;
    calls = [];
    await assert.rejects(() => authApi.getSessions());
    assert.equal(calls.filter((c) => c.path === "/api/v1/auth/refresh").length, 1);
    assert.equal(unauthorizedEvents, unauthBefore + 1);
    assert.equal(authState.get(), false);
    assert.equal(await tokenStorage.get(), null);
  });
});
