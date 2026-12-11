import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-app-notif-test-${process.pid}`);
const requireFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = requireFromApp("axios");
const preloadedModules = {
  "@noble/curves/nist.js": requireFromApp("@noble/curves/nist.js"),
  "@noble/ciphers/aes.js": requireFromApp("@noble/ciphers/aes.js"),
  "@noble/hashes/hkdf.js": requireFromApp("@noble/hashes/hkdf.js"),
  "@noble/hashes/pbkdf2.js": requireFromApp("@noble/hashes/pbkdf2.js"),
  "@noble/hashes/sha2.js": requireFromApp("@noble/hashes/sha2.js"),
};

const makeJwt = (payload) => {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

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
  let rerenderRequested = false;

  const depsChanged = (prev, next) => {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    return next.some((v, i) => !Object.is(v, prev[i]));
  };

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
    memo: (Comp) => Comp,
    forwardRef: (Comp) => Comp,
    createContext(defaultValue) {
      return {
        _currentValue: defaultValue,
        Provider: ({ value, children }) => children ?? value ?? null,
        Consumer: ({ children }) =>
          typeof children === "function" ? children(defaultValue) : null,
      };
    },
    useContext(ctx) {
      return ctx?._currentValue;
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      return getSnapshot();
    },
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
          for (const fc of focusCallbacks) fc();
        }
        if (!rerenderRequested) break;
      }
      return tree;
    },
  };
}

const expandNode = (node) => {
  if (
    node &&
    typeof node === "object" &&
    typeof node.type === "function" &&
    node.type.name !== "NotificationSkeletonCard"
  ) {
    return expandNode(node.type(node.props || {}));
  }
  return node;
};

function collectNodes(rawNode, pred, out = []) {
  const node = expandNode(rawNode);
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, pred, out);
    return out;
  }
  if (pred(node)) out.push(node);
  if (Array.isArray(node.props?.data) && typeof node.props?.renderItem === "function") {
    for (const item of node.props.data) {
      collectNodes(node.props.renderItem({ item }), pred, out);
    }
  }
  if (node.props?.children) collectNodes(node.props.children, pred, out);
  if (node.props?.ListFooterComponent) collectNodes(node.props.ListFooterComponent, pred, out);
  return out;
}

const textContent = (rawNode) => {
  const node = expandNode(rawNode);
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  if (typeof node === "object") {
    const listText =
      Array.isArray(node.props?.data) && typeof node.props?.renderItem === "function"
        ? node.props.data
            .map((item) => textContent(node.props.renderItem({ item })))
            .join(" ")
        : "";
    return [
      node.props?.label,
      node.props?.title,
      node.props?.subtitle,
      node.props?.text,
      node.props?.message,
      listText,
      textContent(node.props?.children),
    ]
      .filter(Boolean)
      .join(" ");
  }
  return "";
};

const waitTick = (ms = 35) => new Promise((r) => setTimeout(r, ms));

describe("Notifications Backend <-> React Native Integration (All 8 APIs + Socket + UI)", () => {
  let server;
  let state;
  let calls = [];
  let tokenStorage;
  let authState;
  let notificationsApi;
  let notificationStore;
  let notificationHelpers;
  let notificationSocket;
  let NotificationsScreen;
  let NotificationCard;
  let HeaderButton;
  let hookHarness;
  let routerCalls;
  let appStateListeners = [];

  const emitAppState = (next) => {
    for (const cb of [...appStateListeners]) cb(next);
  };

  const computeCounts = (items) => {
    const unreadCount = items.filter((n) => !n.isRead).length;
    const categoryCounts = {
      message: 0,
      group: 0,
      call: 0,
      contact: 0,
      security: 0,
      system: 0,
      story: 0,
    };
    for (const n of items) {
      if (!n.isRead && categoryCounts[n.category] !== undefined) {
        categoryCounts[n.category] += 1;
      }
    }
    return { unreadCount, categoryCounts };
  };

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
        path.join(APP_DIR, "src/lib/sessions/deviceInfo.ts"),
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/api/auth.api.ts"),
        path.join(APP_DIR, "src/lib/api/notifications.api.ts"),
        path.join(APP_DIR, "src/lib/notifications/notificationHelpers.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/notifications/notificationStore.ts"),
        path.join(APP_DIR, "src/components/privacy/PrivacyFootnote.tsx"),
        path.join(APP_DIR, "src/components/notifications/NotificationCard.tsx"),
        path.join(APP_DIR, "src/components/notifications/NotificationSkeletons.tsx"),
        path.join(APP_DIR, "src/app/notifications.tsx"),
      ],
      { stdio: "inherit" },
    );

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let body = {};
      try {
        body = rawBody ? JSON.parse(rawBody) : {};
      } catch {}

      calls.push({
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams.entries()),
        body,
      });

      const send = (status, payload) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      const authHeader = req.headers.authorization || "";
      if (authHeader.replace(/^Bearer\s+/i, "") !== state.validAccessToken) {
        return send(401, { success: false, message: "Authentication required" });
      }

      if (url.pathname === "/api/v1/notifications/unread-count" && req.method === "GET") {
        const { unreadCount, categoryCounts } = computeCounts(state.notifications);
        return send(200, {
          statusCode: 200,
          success: true,
          data: { count: unreadCount, categoryCounts },
        });
      }

      if (url.pathname === "/api/v1/notifications/read-all" && req.method === "PATCH") {
        const cat = url.searchParams.get("category") || body.category || "all";
        for (const n of state.notifications) {
          if (cat === "all" || n.category === cat) n.isRead = true;
        }
        const { unreadCount, categoryCounts } = computeCounts(state.notifications);
        return send(200, {
          statusCode: 200,
          success: true,
          data: { success: true, unreadCount, categoryCounts },
        });
      }

      if (url.pathname === "/api/v1/notifications/clear-read" && req.method === "DELETE") {
        const cat = url.searchParams.get("category") || "all";
        state.notifications = state.notifications.filter(
          (n) => !n.isRead || (cat !== "all" && n.category !== cat),
        );
        const { unreadCount, categoryCounts } = computeCounts(state.notifications);
        return send(200, {
          statusCode: 200,
          success: true,
          data: { success: true, unreadCount, categoryCounts },
        });
      }

      if (url.pathname === "/api/v1/notifications/clear-all" && req.method === "DELETE") {
        const cat = url.searchParams.get("category") || "all";
        state.notifications =
          cat === "all"
            ? []
            : state.notifications.filter((n) => n.category !== cat);
        const { unreadCount, categoryCounts } = computeCounts(state.notifications);
        return send(200, {
          statusCode: 200,
          success: true,
          data: { success: true, unreadCount, categoryCounts },
        });
      }

      const readMatch = url.pathname.match(/^\/api\/v1\/notifications\/([^/]+)\/read$/);
      if (readMatch && req.method === "PATCH") {
        const n = state.notifications.find((x) => x.id === readMatch[1]);
        if (!n) return send(404, { success: false, message: "Notification not found." });
        n.isRead = true;
        const { unreadCount, categoryCounts } = computeCounts(state.notifications);
        return send(200, {
          statusCode: 200,
          success: true,
          data: { id: n.id, isRead: true, unreadCount, categoryCounts },
        });
      }

      const unreadMatch = url.pathname.match(/^\/api\/v1\/notifications\/([^/]+)\/unread$/);
      if (unreadMatch && req.method === "PATCH") {
        const n = state.notifications.find((x) => x.id === unreadMatch[1]);
        if (!n) return send(404, { success: false, message: "Notification not found." });
        n.isRead = false;
        const { unreadCount, categoryCounts } = computeCounts(state.notifications);
        return send(200, {
          statusCode: 200,
          success: true,
          data: { id: n.id, isRead: false, unreadCount, categoryCounts },
        });
      }

      const delMatch = url.pathname.match(/^\/api\/v1\/notifications\/([^/]+)$/);
      if (delMatch && req.method === "DELETE") {
        if (state.failDelete) {
          return send(500, { success: false, message: "Delete failed" });
        }
        const idx = state.notifications.findIndex((x) => x.id === delMatch[1]);
        if (idx === -1) return send(404, { success: false, message: "Notification not found." });
        state.notifications.splice(idx, 1);
        const { unreadCount, categoryCounts } = computeCounts(state.notifications);
        return send(200, {
          statusCode: 200,
          success: true,
          data: { id: delMatch[1], deleted: true, unreadCount, categoryCounts },
        });
      }

      if (url.pathname === "/api/v1/notifications" && req.method === "GET") {
        if (state.failList) {
          return send(500, { success: false, message: "Notifications service unavailable" });
        }
        const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10));
        const limit = Math.max(1, parseInt(url.searchParams.get("limit") || "20", 10));
        const category = url.searchParams.get("category") || "all";
        const unreadOnly = url.searchParams.get("unreadOnly") === "true";

        let filtered = state.notifications;
        if (category !== "all") {
          filtered = filtered.filter((n) => n.category === category);
        }
        if (unreadOnly) {
          filtered = filtered.filter((n) => !n.isRead);
        }

        const total = filtered.length;
        const start = (page - 1) * limit;
        const items = filtered.slice(start, start + limit);
        const { unreadCount, categoryCounts } = computeCounts(state.notifications);

        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            items,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
            unreadCount,
            categoryCounts,
          },
        });
      }

      return send(404, { success: false, message: "Not found" });
    });

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${server.address().port}/api/v1`;

    hookHarness = createHookHarness();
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
        return {
          Platform: { OS: "android" },
          AppState: {
            addEventListener: (_event, cb) => {
              appStateListeners.push(cb);
              return {
                remove: () => {
                  appStateListeners = appStateListeners.filter((fn) => fn !== cb);
                },
              };
            },
          },
          View: NamedBox("View"),
          FlatList: NamedBox("FlatList"),
          ScrollView: NamedBox("ScrollView"),
          Modal: NamedBox("Modal"),
          Pressable: NamedBox("Pressable"),
          RefreshControl: NamedBox("RefreshControl"),
          ActivityIndicator: NamedBox("ActivityIndicator"),
          Animated: {
            Value: class { constructor(v) { this.v = v; } },
            View: NamedBox("AnimatedView"),
            loop: () => ({ start: () => {}, stop: () => {} }),
            sequence: (x) => x,
            timing: () => ({}),
          },
          StyleSheet: { create: (s) => s, hairlineWidth: 1 },
        };
      }
      if (request === "expo-device") {
        return {
          manufacturer: "Google",
          modelName: "Pixel 8",
          osName: "Android",
          osVersion: "15",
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
          setItemAsync: async (k, v) => secureMap.set(k, v),
          deleteItemAsync: async (k) => secureMap.delete(k),
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        return {
          default: {
            getItem: async (k) => asyncMap.get(k) ?? null,
            setItem: async (k, v) => asyncMap.set(k, v),
            removeItem: async (k) => asyncMap.delete(k),
          },
        };
      }
      if (request === "expo-router") {
        return {
          useFocusEffect: (cb) => hookHarness.registerFocusEffect(cb),
          useRouter: () => ({
            push: (to) => routerCalls.push.push(to),
            replace: (to) => routerCalls.replace.push(to),
            back: () => routerCalls.back++,
          }),
        };
      }
      if (request === "expo-status-bar") {
        return { StatusBar: NamedBox("StatusBar") };
      }
      if (request === "react-native-safe-area-context") {
        return {
          SafeAreaView: NamedBox("SafeAreaView"),
          SafeAreaProvider: NamedBox("SafeAreaProvider"),
          useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
        };
      }
      if (preloadedModules[request]) {
        return preloadedModules[request];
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
          fonts: { regular: "reg", medium: "med", semiBold: "semi", bold: "bold" },
          secondaryFonts: { regular: "reg", medium: "med", semiBold: "semi", bold: "bold" },
          radius: { control: 12, pill: 10, card: 18 },
          usePalette: () => ({
            bg: "#FFFFFF",
            primary: "#6D28D9",
            onPrimary: "#FFFFFF",
            muted: "#64748B",
            text: "#0F172A",
            text2: "#334155",
            line: "#E2E8F0",
            card: "#FFFFFF",
            surface: "#F8FAFC",
            danger: "#DC2626",
            onDanger: "#FFFFFF",
            isDarkBg: false,
          }),
        };
      }
      if (request.endsWith("components/ui/SairaText")) {
        return {
          SairaText: NamedBox("SairaText"),
          SairaTextInput: NamedBox("SairaTextInput"),
        };
      }
      if (request.endsWith("components/stories/StoryViewerModal")) {
        return { StoryViewerModal: NamedBox("StoryViewerModal") };
      }
      if (request.endsWith("components/stories/StoryViewersSheet")) {
        return { StoryViewersSheet: NamedBox("StoryViewersSheet") };
      }
      if (request.endsWith("lib/stories/storiesStore")) {
        return {
          storiesStore: {
            openUserStory: async () => {},
            openStoryById: async () => {},
          },
        };
      }
      if (request.endsWith("components/common/AppAlert")) {
        return { __esModule: true, default: NamedBox("AppAlert") };
      }
      if (request.endsWith("gifts/GiftSkeletonBlock")) {
        return { GiftSkeletonBlock: NamedBox("GiftSkeletonBlock") };
      }
      if (request.endsWith("privacy/PrivacySkeletons")) {
        return {
          PrivacyHeaderSkeleton: NamedBox("PrivacyHeaderSkeleton"),
          SkeletonBone: NamedBox("SkeletonBone"),
          SkeletonIntroCard: NamedBox("SkeletonIntroCard"),
          SkeletonSectionTitle: NamedBox("SkeletonSectionTitle"),
          SkeletonSettingRow: NamedBox("SkeletonSettingRow"),
        };
      }
      if (
        request.endsWith("settings/settings") ||
        request.endsWith("components/settings/settings")
      ) {
        return {
          ActionButton: NamedBox("ActionButton"),
          Banner: NamedBox("Banner"),
          Gap: NamedBox("Gap"),
          HeaderPill: NamedBox("HeaderPill"),
          NavRow: NamedBox("NavRow"),
          ScreenHeader: NamedBox("ScreenHeader"),
          SectionTitle: NamedBox("SectionTitle"),
          Setting: NamedBox("Setting"),
          SettingsGroup: NamedBox("SettingsGroup"),
          useSettingsStyles: () => ({
            safe: {},
            content: {},
            contentCompact: {},
            backBtn: {},
            setting: {},
            settingCompact: {},
            settingDivider: {},
          }),
          DANGER: "#DC2626",
          INFO: "#3B82F6",
          SUCCESS: "#16A34A",
          WARN: "#D97706",
        };
      }
      return originalLoad.apply(this, arguments);
    };

    const reqOut = createRequire(import.meta.url);
    tokenStorage = reqOut(path.join(OUT_DIR, "lib/storage/tokenStorage.js")).tokenStorage;
    authState = reqOut(path.join(OUT_DIR, "lib/storage/authState.js")).authState;
    notificationsApi = reqOut(path.join(OUT_DIR, "lib/api/notifications.api.js")).notificationsApi;
    notificationStore = reqOut(path.join(OUT_DIR, "lib/notifications/notificationStore.js")).notificationStore;
    notificationHelpers = reqOut(path.join(OUT_DIR, "lib/notifications/notificationHelpers.js"));
    notificationSocket = reqOut(path.join(OUT_DIR, "lib/realtime/notificationSocket.js")).notificationSocket;
    NotificationCard = reqOut(path.join(OUT_DIR, "components/notifications/NotificationCard.js")).NotificationCard;
    NotificationsScreen = reqOut(path.join(OUT_DIR, "app/notifications.js")).default;
  });

  after(async () => {
    notificationStore.reset();
    if (server) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    hookHarness.reset();
    notificationStore.reset();
    appStateListeners = [];
    calls = [];
    routerCalls = { push: [], replace: [], back: 0 };
    const token = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999 });
    await tokenStorage.setTokens({ accessToken: token, refreshToken: "r1" });
    authState.set(true);

    state = {
      validAccessToken: token,
      failList: false,
      failDelete: false,
      notifications: [
        {
          id: "65f000000000000000000001",
          category: "message",
          type: "message_received",
          title: "New message from Priya",
          body: "Hey, are we still on for the demo?",
          data: { senderId: "u2", chatId: "u2" },
          isRead: false,
          createdAt: new Date(Date.now() - 120000).toISOString(),
          sender: { id: "u2", fullName: "Priya", username: "priya", avatar: "" },
        },
        {
          id: "65f000000000000000000002",
          category: "security",
          type: "security_new_device",
          title: "New Device Login",
          body: "Logged in from Samsung Galaxy S23",
          data: { sessionId: "sess1" },
          isRead: false,
          createdAt: new Date(Date.now() - 3600000).toISOString(),
          sender: null,
        },
        {
          id: "65f000000000000000000003",
          category: "group",
          type: "group_member_added",
          title: "Added to Engineering Group",
          body: "Vikram added you",
          data: { groupId: "g1" },
          isRead: true,
          createdAt: new Date(Date.now() - 86400000).toISOString(),
          sender: null,
        },
      ],
    };
  });

  it("1-6. Fetches notifications & unread count, supports pagination + category filter + deduplication + error/retry + empty state", async () => {
    // Test concurrent deduplication
    const [a, b] = await Promise.all([
      notificationsApi.getNotifications({ page: 1 }),
      notificationsApi.getNotifications({ page: 1 }),
    ]);
    assert.equal(a.items.length, 3);
    assert.equal(b.items.length, 3);
    assert.equal(calls.filter((c) => c.path === "/api/v1/notifications").length, 1);

    const unreadRes = await notificationsApi.getUnreadNotificationCount();
    assert.equal(unreadRes.count, 2);
    assert.equal(unreadRes.categoryCounts.message, 1);
    assert.equal(unreadRes.categoryCounts.security, 1);
    assert.equal(notificationHelpers.formatUnreadBadge(0), "");
    assert.equal(notificationHelpers.formatUnreadBadge(5), "5");
    assert.equal(notificationHelpers.formatUnreadBadge(140), "99+");

    // Pagination page=1 limit=2 then loadMore page=2
    const p1 = await notificationsApi.getNotifications({ page: 1, limit: 2 });
    assert.equal(p1.items.length, 2);
    assert.equal(p1.totalPages, 2);
    const p2 = await notificationsApi.getNotifications({ page: 2, limit: 2 });
    assert.equal(p2.items.length, 1);

    // Error + Retry state in NotificationsScreen
    state.failList = true;
    hookHarness.render(NotificationsScreen, { triggerFocus: true });
    await waitTick();
    const errTree = hookHarness.render(NotificationsScreen);
    assert.ok(textContent(errTree).includes("Notifications service unavailable"));
    const retryBtn = collectNodes(
      errTree,
      (n) => n.type === "ActionButton" && n.props?.label === "Retry",
    )[0];
    assert.ok(retryBtn);

    state.failList = false;
    retryBtn.props.onPress();
    await waitTick();
    const loadedTree = hookHarness.render(NotificationsScreen);
    const loadedTxt = textContent(loadedTree);
    assert.ok(loadedTxt.includes("New message from Priya"));
    assert.ok(loadedTxt.includes("New Device Login"));
    assert.ok(loadedTxt.includes("2 unread"));

    // Filter by security category
    notificationStore.setCategory("security");
    await waitTick();
    const filteredTxt = textContent(hookHarness.render(NotificationsScreen));
    assert.ok(filteredTxt.includes("New Device Login"));
    assert.equal(filteredTxt.includes("New message from Priya"), false);
  });

  it("7-11. Read/Unread single + Mark all read (including category) keep unread count accurate and navigate safely", async () => {
    hookHarness.render(NotificationsScreen, { triggerFocus: true });
    await waitTick();

    // Tapping unread security notification marks read + navigates to /settings/sessions
    const secCard = collectNodes(
      hookHarness.render(NotificationsScreen),
      (n) =>
        n.type === "Pressable" &&
        String(n.props?.accessibilityLabel || "").includes("New Device Login"),
    )[0];
    assert.ok(secCard, "Security notification Pressable card should render");
    await secCard.props.onPress();
    await waitTick();

    assert.equal(notificationStore.getState().unreadCount, 1);
    assert.ok(
      routerCalls.push.some((r) => r?.pathname === "/settings/sessions"),
      "Security device login notification should navigate to /settings/sessions",
    );

    // Marking already-read notification again must NOT send duplicate PATCH /read
    const readCallsBefore = calls.filter((c) => c.path.endsWith("/read")).length;
    await notificationStore.markAsRead("65f000000000000000000002");
    const readCallsAfter = calls.filter((c) => c.path.endsWith("/read")).length;
    assert.equal(readCallsAfter, readCallsBefore);

    // Mark as unread restores unread status & increments unreadCount
    await notificationStore.markAsUnread("65f000000000000000000002");
    assert.equal(notificationStore.getState().unreadCount, 2);

    // Mark all read by category ("security") only marks security
    await notificationStore.markAllAsRead("security");
    assert.equal(notificationStore.getState().unreadCount, 1);
    assert.equal(state.notifications[0].isRead, false);
    assert.equal(state.notifications[1].isRead, true);

    // Mark all read globally
    await notificationStore.markAllAsRead("all");
    assert.equal(notificationStore.getState().unreadCount, 0);
  });

  it("12-17. Delete single (retains item on backend failure), Clear read, and Clear all with confirmation & empty state", async () => {
    hookHarness.render(NotificationsScreen, { triggerFocus: true });
    await waitTick();

    // Failed deletion must NOT remove item from store
    state.failDelete = true;
    const deletedFail = await notificationStore.deleteOne("65f000000000000000000001");
    assert.equal(deletedFail, false);
    assert.equal(notificationStore.getState().items.length, 3);
    assert.equal(notificationStore.getState().unreadCount, 2);
    assert.ok(notificationStore.getState().actionError);

    // Successful deletion removes item & decrements unread count
    state.failDelete = false;
    const deletedOk = await notificationStore.deleteOne("65f000000000000000000001");
    assert.equal(deletedOk, true);
    assert.equal(notificationStore.getState().items.length, 2);
    assert.equal(notificationStore.getState().unreadCount, 1);

    // Clear read removes only read item (group), preserves unread item (security)
    await notificationStore.clearRead("all");
    await waitTick();
    assert.equal(notificationStore.getState().items.length, 1);
    assert.equal(notificationStore.getState().items[0].id, "65f000000000000000000002");
    assert.equal(notificationStore.getState().unreadCount, 1);

    // Clear all empties inbox and renders "You're all caught up"
    await notificationStore.clearAll("all");
    const emptyTree = hookHarness.render(NotificationsScreen);
    assert.equal(notificationStore.getState().items.length, 0);
    assert.equal(notificationStore.getState().unreadCount, 0);
    assert.ok(textContent(emptyTree).includes("You're all caught up"));
  });

  it("18-23. Real-time Socket.IO events update list + badge count without duplicates and clean up on reset", async () => {
    notificationStore.startRealtime();
    await waitTick();
    assert.equal(notificationStore.getState().unreadCount, 2);

    const incoming = {
      id: "65f000000000000000000099",
      category: "call",
      type: "call_missed_voice",
      title: "Missed call from Neha",
      body: "2 minutes ago",
      data: { callerId: "u5" },
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    notificationSocket._dispatchTestEvent("notification:new", incoming);
    notificationSocket._dispatchTestEvent("notification:new", incoming); // duplicate ignored
    notificationSocket._dispatchTestEvent("notification:count:updated", {
      count: 3,
      categoryCounts: { message: 1, security: 1, call: 1 },
    });

    assert.equal(
      notificationStore.getState().items.filter((x) => x.id === incoming.id).length,
      1,
    );
    assert.equal(notificationStore.getState().unreadCount, 3);

    notificationSocket._dispatchTestEvent("notification:read", { id: incoming.id });
    assert.equal(
      notificationStore.getState().items.find((x) => x.id === incoming.id).isRead,
      true,
    );

    notificationSocket._dispatchTestEvent("notification:deleted", { id: incoming.id });
    assert.equal(
      notificationStore.getState().items.some((x) => x.id === incoming.id),
      false,
    );

    // Logout/reset clears state & disconnects listeners cleanly
    notificationStore.reset();
    assert.equal(notificationStore.getState().unreadCount, 0);
    assert.equal(notificationStore.getState().items.length, 0);
  });

  it("24. Socket reconnects with backoff after >= 5 handshake failures, recovers on server restart / AppState / token refresh, avoids duplicates, and cleans up on disconnect", async () => {
    const OrigWebSocket = globalThis.WebSocket;
    let serverUp = false;
    let socketsCreated = 0;
    const sentFrames = [];
    const createdSockets = [];

    class MockWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;

      constructor(url) {
        socketsCreated += 1;
        this.url = url;
        this.readyState = MockWebSocket.CONNECTING;
        createdSockets.push(this);

        queueMicrotask(() => {
          if (!serverUp) {
            this.readyState = MockWebSocket.CLOSED;
            this.onerror?.(new Error("Handshake rejected"));
            this.onclose?.();
            return;
          }
          this.readyState = MockWebSocket.OPEN;
          this.onopen?.();
          this.onmessage?.({ data: '0{"sid":"s-live"}' });
        });
      }

      send(frame) {
        sentFrames.push(frame);
      }

      close() {
        this.readyState = MockWebSocket.CLOSED;
      }
    }

    globalThis.WebSocket = MockWebSocket;
    try {
      await tokenStorage.set("tok-socket-1");

      // Fast-forward reconnect timers (>= 250ms -> 8ms) to verify natural exponential + 60s slow backoff
      const OrigSetTimeout = globalThis.setTimeout;
      const recordedDelays = [];
      let fastForward = true;
      globalThis.setTimeout = (fn, ms, ...args) => {
        if (fastForward && typeof ms === "number" && ms >= 250) {
          recordedDelays.push(ms);
          return OrigSetTimeout(fn, 8, ...args);
        }
        return OrigSetTimeout(fn, ms, ...args);
      };

      try {
        // Concurrent connect() calls must spawn only 1 WebSocket instance before reconnect timer fires
        notificationSocket.connect();
        notificationSocket.connect();
        notificationSocket.connect();
        await waitTick(2);
        assert.equal(socketsCreated, 1, "Repeated connect() calls must not spawn duplicate sockets");

        // Fast-forward through 6+ consecutive pre-open handshake failures while server is down
        for (let i = 0; i < 7; i++) {
          await waitTick(20);
        }
        const downState = notificationSocket._getDebugState();
        assert.ok(
          downState.consecutiveHandshakeFailures >= 5,
          `Expected >=5 failures, got ${downState.consecutiveHandshakeFailures}`,
        );
        assert.ok(
          recordedDelays.some((d) => d >= 45000),
          `Expected slow ~60s recovery interval after 5 failures; delays=${recordedDelays.join(",")}`,
        );
        assert.equal(
          downState.hasReconnectTimer || notificationSocket._getDebugState().shouldStayConnected,
          true,
          "Client must keep recovering instead of stopping permanently",
        );

        // Bring server back up WITHOUT AppState/manual calls -> next scheduled recovery timer reconnects automatically
        serverUp = true;
        await waitTick(35);
        const autoRecovered = notificationSocket._getDebugState();
        assert.equal(autoRecovered.hasSocket, true);
        assert.equal(autoRecovered.consecutiveHandshakeFailures, 0);
        assert.ok(sentFrames.includes('40{"token":"tok-socket-1"}'));
      } finally {
        fastForward = false;
        globalThis.setTimeout = OrigSetTimeout;
      }

      // Disconnect socket, keep server down briefly, bring up, and confirm AppState "active" recovers immediately
      serverUp = false;
      createdSockets.at(-1).readyState = MockWebSocket.CLOSED;
      createdSockets.at(-1).onclose?.();
      await waitTick(20);
      serverUp = true;
      emitAppState("active");
      await waitTick(25);
      assert.equal(notificationSocket._getDebugState().hasSocket, true);
      assert.equal(notificationSocket._getDebugState().consecutiveHandshakeFailures, 0);

      // Verify token refresh reconnects cleanly when disconnected
      createdSockets.at(-1).readyState = MockWebSocket.CLOSED;
      createdSockets.at(-1).onclose?.();
      await tokenStorage.set("tok-socket-refreshed");
      await waitTick(25);
      assert.ok(sentFrames.includes('40{"token":"tok-socket-refreshed"}'));

      // Verify logout / disconnect clears timers, socket, and AppState listeners without leaks
      notificationSocket.disconnect();
      const offState = notificationSocket._getDebugState();
      assert.equal(offState.shouldStayConnected, false);
      assert.equal(offState.hasSocket, false);
      assert.equal(offState.hasReconnectTimer, false);
      assert.equal(appStateListeners.length, 0, "AppState listener must be detached on disconnect");
    } finally {
      notificationSocket.disconnect();
      globalThis.WebSocket = OrigWebSocket;
    }
  });
});
