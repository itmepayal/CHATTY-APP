import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = reqFromApp("axios");
const SRC_APP_DIR = path.join(APP_DIR, "src/app");
const OUT_DIR = "/tmp/chatty-privacy-test-out";

const makeJwt = (payload) => {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

function createHookHarness() {
  let hooks = [];
  let hookIdx = 0;
  let focusCallbacks = [];
  let focusCleanups = [];
  let rerenderRequested = false;

  const reactStub = {
    Fragment: ({ children }) => children ?? null,
    Children: {
      toArray(children) {
        if (children === null || children === undefined || typeof children === "boolean") {
          return [];
        }
        return (Array.isArray(children) ? children.flat(Infinity) : [children]).filter(
          (x) => x !== null && x !== undefined && typeof x !== "boolean",
        );
      },
    },
    createElement(type, props, ...children) {
      const flat = children.length <= 1 ? children[0] : children;
      return { type, props: { ...(props || {}), children: flat } };
    },
    createContext(defaultValue) {
      const ctx = {
        _currentValue: defaultValue,
        Provider: ({ value, children }) => {
          ctx._currentValue = value;
          return children ?? null;
        },
      };
      return ctx;
    },
    useContext(ctx) {
      return ctx?._currentValue;
    },
    useState(initial) {
      const i = hookIdx++;
      if (!(i in hooks)) {
        hooks[i] = typeof initial === "function" ? initial() : initial;
      }
      const setState = (val) => {
        const next = typeof val === "function" ? val(hooks[i]) : val;
        if (!Object.is(hooks[i], next)) {
          hooks[i] = next;
          rerenderRequested = true;
        }
      };
      return [hooks[i], setState];
    },
    useRef(initial) {
      const i = hookIdx++;
      if (!(i in hooks)) hooks[i] = { current: initial };
      return hooks[i];
    },
    useMemo(factory, deps) {
      const i = hookIdx++;
      const prev = hooks[i];
      if (
        prev &&
        deps &&
        prev.deps &&
        deps.length === prev.deps.length &&
        deps.every((d, idx) => Object.is(d, prev.deps[idx]))
      ) {
        return prev.val;
      }
      const val = factory();
      hooks[i] = { val, deps };
      return val;
    },
    useCallback(fn) {
      return fn;
    },
    useEffect(effect, deps) {
      const i = hookIdx++;
      const prev = hooks[i];
      const changed =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.length !== prev.deps.length ||
        deps.some((d, idx) => !Object.is(d, prev.deps[idx]));
      if (changed) {
        const cleanup = effect();
        hooks[i] = { deps, cleanup };
      }
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const i = hookIdx++;
      const snap = getSnapshot();
      if (!hooks[i]?.subbed) {
        const unsub = subscribe(() => {
          rerenderRequested = true;
        });
        hooks[i] = { subbed: true, unsub };
      }
      return snap;
    },
  };

  return {
    reactStub,
    reset() {
      for (const c of focusCleanups.splice(0)) {
        if (typeof c === "function") c();
      }
      for (const h of hooks) {
        if (typeof h?.cleanup === "function") h.cleanup();
        if (typeof h?.unsub === "function") h.unsub();
      }
      hooks = [];
      focusCallbacks = [];
      hookIdx = 0;
      rerenderRequested = false;
    },
    registerFocus(cb) {
      focusCallbacks.push(cb);
    },
    render(Component, { triggerFocus = false, props = {} } = {}) {
      let tree;
      for (let pass = 0; pass < 4; pass++) {
        rerenderRequested = false;
        hookIdx = 0;
        focusCallbacks = [];
        tree = Component(props);
        if (triggerFocus && pass === 0) {
          for (const cleanup of focusCleanups.splice(0)) {
            if (typeof cleanup === "function") cleanup();
          }
          for (const fc of focusCallbacks) {
            const c = fc();
            if (typeof c === "function") focusCleanups.push(c);
          }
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
    node.type.name !== "Bone"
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
  if (node.props?.right) collectNodes(node.props.right, pred, out);
  if (node.props?.children) collectNodes(node.props.children, pred, out);
  return out;
}

const textContent = (rawNode) => {
  const node = expandNode(rawNode);
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  if (typeof node === "object") {
    return [
      node.props?.label,
      node.props?.title,
      node.props?.subtitle,
      node.props?.text,
      node.props?.sub,
      node.props?.value,
      textContent(node.props?.right),
      textContent(node.props?.children),
    ]
      .filter(Boolean)
      .join(" ");
  }
  return "";
};

const waitTick = (ms = 25) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, timeoutMs = 2000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await waitTick(15);
  }
  assert.ok(fn(), "Timed out waiting for condition");
};

describe("Privacy Settings Module -> Complete Backend API Integration", () => {
  let server;
  let state;
  let apiCalls = [];
  let tokenStorage;
  let authState;
  let privacyApi;
  let privacyStore;
  let useAppLockModule;
  let notificationSocket;
  let PrivacyScreen;
  let BlockedContactsModal;
  let ContactExclusionModal;
  let PrivacyCheckupModal;
  let SettingsScreen;
  let hookHarness;
  let routerCalls;
  let asyncMap;
  let secureMap;
  let mockPlatformOS = "android";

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
        path.join(APP_DIR, "src/lib/sessions/deviceInfo.ts"),
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/api/auth.api.ts"),
        path.join(APP_DIR, "src/lib/api/user.api.ts"),
        path.join(APP_DIR, "src/lib/api/privacy.api.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"),
        path.join(APP_DIR, "src/hooks/useAppLock.ts"),
        path.join(APP_DIR, "src/components/security/AppLockSetupModal.tsx"),
        path.join(APP_DIR, "src/components/privacy/ContactExclusionModal.tsx"),
        path.join(APP_DIR, "src/components/privacy/BlockedContactsModal.tsx"),
        path.join(APP_DIR, "src/components/privacy/PrivacyCheckupModal.tsx"),
        path.join(APP_DIR, "src/app/settings.tsx"),
        path.join(APP_DIR, "src/app/settings/privacy.tsx"),
      ],
      { cwd: APP_DIR },
    );

    const ALLOWED_VIS = new Set(["everyone", "contacts", "contacts_except", "nobody"]);
    const ALLOWED_ONLINE = new Set([
      "everyone",
      "same_as_last_seen",
      "contacts",
      "nobody",
    ]);
    const ALLOWED_STATUS = new Set(["contacts", "contacts_except", "only_share_with"]);

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let body = {};
      try {
        body = rawBody ? JSON.parse(rawBody) : {};
      } catch {}

      apiCalls.push({
        method: req.method,
        path: url.pathname,
        body,
        headers: req.headers,
      });

      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };

      if (
        (url.pathname === "/api/v1/users/me" ||
          url.pathname === "/api/v1/users/profile") &&
        req.method === "GET"
      ) {
        return send(200, {
          success: true,
          user: {
            _id: "u1",
            fullName: "Tejash",
            username: "tejash",
            email: "tejash@chatty.app",
            twoFactorEnabled: false,
            blockedUsers: state.blockedIds,
            favorites: state.favoriteIds,
          },
        });
      }

      if (url.pathname === "/api/v1/auth/2fa/status" && req.method === "GET") {
        return send(200, {
          success: true,
          data: { twoFactorEnabled: false, loginAlerts: true },
        });
      }

      if (
        url.pathname === "/api/v1/auth/verify-password" &&
        req.method === "POST"
      ) {
        return send(200, {
          success: true,
          data: { verified: body.password === state.accountPassword },
        });
      }

      if (url.pathname === "/api/v1/users/privacy" && req.method === "GET") {
        if (state.failPrivacyLoad) {
          return send(500, {
            success: false,
            message: "Privacy service unavailable",
          });
        }
        return send(200, { success: true, data: state.privacy });
      }

      if (
        url.pathname === "/api/v1/users/privacy" &&
        (req.method === "PATCH" || req.method === "PUT")
      ) {
        if (state.failNextStatus) {
          const err = state.failNextStatus;
          state.failNextStatus = null;
          return send(err.code, err.body);
        }

        const keys = Object.keys(body);
        if (keys.length === 0) {
          return send(400, {
            success: false,
            message: "No privacy fields provided.",
          });
        }

        if (
          body.lastSeenVisibility &&
          !ALLOWED_VIS.has(body.lastSeenVisibility)
        ) {
          return send(400, {
            success: false,
            message: "Invalid lastSeenVisibility",
          });
        }
        if (
          body.onlineStatusVisibility &&
          !ALLOWED_ONLINE.has(body.onlineStatusVisibility)
        ) {
          return send(400, {
            success: false,
            message: "Invalid onlineStatusVisibility",
          });
        }
        if (
          body.statusVisibility &&
          !ALLOWED_STATUS.has(body.statusVisibility)
        ) {
          return send(400, {
            success: false,
            message: "Invalid statusVisibility",
          });
        }

        if (body.lockedChats !== undefined) {
          const prevSet = new Set(state.privacy.lockedChats);
          const nextSet = new Set(body.lockedChats);
          const removing = [...prevSet].some((id) => !nextSet.has(id));
          if (removing && body.pin !== state.serverPin) {
            return send(403, {
              success: false,
              message:
                "Step-up authentication (valid PIN, password, or app unlock token) is required to modify lock settings.",
            });
          }
        }

        for (const [k, v] of Object.entries(body)) {
          if (k === "pin" || k === "password" || k === "unlockToken") continue;
          state.privacy[k] = v;
        }
        if (body.onlineStatusVisibility !== undefined) {
          state.privacy.showOnlineStatus =
            body.onlineStatusVisibility !== "nobody";
        }
        return send(200, { success: true, data: state.privacy });
      }

      if (url.pathname === "/api/v1/users/blocked" && req.method === "GET") {
        if (state.failBlockedLoad) {
          return send(500, {
            success: false,
            message: "Blocked list unavailable",
          });
        }
        const list = state.blockedIds
          .map((id) => state.usersDb.find((u) => u.id === id))
          .filter(Boolean);
        return send(200, { success: true, data: list });
      }

      const favoriteMatch = url.pathname.match(/^\/api\/v1\/users\/([^/]+)\/favorite$/);
      if (favoriteMatch) {
        const targetId = decodeURIComponent(favoriteMatch[1]);
        if (req.method === "POST") {
          if (!state.favoriteIds.includes(targetId)) state.favoriteIds.push(targetId);
        } else if (req.method === "DELETE") {
          state.favoriteIds = state.favoriteIds.filter((id) => id !== targetId);
        }
        return send(200, {
          success: true,
          data: { user: { _id: "u1", blockedUsers: state.blockedIds, favorites: state.favoriteIds } },
        });
      }

      const blockMatch = url.pathname.match(/^\/api\/v1\/users\/([^/]+)\/block$/);
      if (blockMatch) {
        const targetId = decodeURIComponent(blockMatch[1]);
        if (req.method === "POST") {
          if (!state.blockedIds.includes(targetId)) {
            state.blockedIds.push(targetId);
          }
          state.favoriteIds = state.favoriteIds.filter((id) => id !== targetId);
          return send(200, {
            success: true,
            data: { user: { _id: "u1", blockedUsers: state.blockedIds, favorites: state.favoriteIds } },
          });
        }
        if (req.method === "DELETE") {
          if (state.failNextUnblock) {
            state.failNextUnblock = false;
            return send(500, {
              success: false,
              message: "Could not unblock user",
            });
          }
          state.blockedIds = state.blockedIds.filter((id) => id !== targetId);
          return send(200, {
            success: true,
            data: { user: { _id: "u1", blockedUsers: state.blockedIds, favorites: state.favoriteIds } },
          });
        }
      }

      if (url.pathname === "/api/v1/contacts" && req.method === "GET") {
        return send(200, { success: true, data: { contacts: state.contacts } });
      }

      if (url.pathname === "/api/v1/groups" && req.method === "GET") {
        return send(200, { success: true, groups: state.groups });
      }

      if (url.pathname === "/api/v1/users/lock/setup" && req.method === "POST") {
        if (!/^\d{4}$/.test(String(body.pin || ""))) {
          return send(400, {
            success: false,
            message: "PIN must be exactly 4 digits.",
          });
        }
        state.serverPin = String(body.pin);
        state.privacy.appLockEnabled = true;
        state.privacy.appLockTimeout = body.timeout || "immediately";
        return send(200, {
          success: true,
          data: {
            unlockToken: "unlock_tok_1",
            scope: "app",
            expiresIn: 300,
            appLockEnabled: true,
            appLockTimeout: state.privacy.appLockTimeout,
          },
        });
      }

      if (url.pathname === "/api/v1/users/lock/verify" && req.method === "POST") {
        if (state.forceLockout429) {
          state.forceLockout429 = false;
          return send(429, {
            success: false,
            code: "LOCKED_OUT",
            remainingSeconds: 30,
            message: "Too many failed attempts. Locked for 30 seconds.",
          });
        }
        if (!state.serverPin || body.pin !== state.serverPin) {
          return send(401, { success: false, message: "Incorrect PIN." });
        }
        return send(200, {
          success: true,
          data: {
            unlockToken: "unlock_tok_verified",
            scope: body.scope || "app",
            expiresIn: 300,
          },
        });
      }

      if (url.pathname === "/api/v1/users/lock/disable" && req.method === "POST") {
        const ok =
          (state.serverPin && body.pin === state.serverPin) ||
          body.password === state.accountPassword ||
          body.unlockToken === "unlock_tok_1" ||
          body.unlockToken === "unlock_tok_verified";
        if (!ok) {
          return send(403, {
            success: false,
            message:
              "Valid PIN, account password, or app unlock token is required to disable App Lock.",
          });
        }
        state.serverPin = null;
        state.privacy.appLockEnabled = false;
        return send(200, {
          success: true,
          data: {
            message: "App Lock disabled successfully.",
            appLockEnabled: false,
          },
        });
      }

      return send(404, { success: false, message: `Unhandled ${url.pathname}` });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    hookHarness = createHookHarness();
    secureMap = new Map();
    asyncMap = new Map();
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
          Platform: {
            get OS() {
              return mockPlatformOS;
            },
            get Version() {
              return 34;
            },
            select: (obj) =>
              obj?.[mockPlatformOS] ?? obj?.default ?? obj?.ios ?? obj?.android,
          },
          AppState: { addEventListener: () => ({ remove: () => {} }) },
          BackHandler: { addEventListener: () => ({ remove: () => {} }) },
          Dimensions: { get: () => ({ width: 390, height: 844 }) },
          StyleSheet: {
            create: (obj) => obj,
            hairlineWidth: 0.5,
            absoluteFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
          },
          View: NamedBox("View"),
          Text: NamedBox("Text"),
          Pressable: NamedBox("Pressable"),
          Switch: NamedBox("Switch"),
          TextInput: NamedBox("TextInput"),
          FlatList: ({ data = [], renderItem }) =>
            data.map((item) => renderItem({ item })),
          ScrollView: NamedBox("ScrollView"),
          RefreshControl: NamedBox("RefreshControl"),
          Modal: ({ visible, children }) => (visible ? children : null),
          Image: NamedBox("Image"),
          ActivityIndicator: NamedBox("ActivityIndicator"),
          KeyboardAvoidingView: NamedBox("KeyboardAvoidingView"),
          Animated: {
            Value: function () {
              return { interpolate: () => 0, setValue: () => {} };
            },
            timing: () => ({ start: () => {} }),
            View: NamedBox("Animated.View"),
          },
          Easing: { out: () => () => {}, cubic: () => {} },
        };
      }
      if (request === "expo-router") {
        return {
          useRouter: () => ({
            push: (p) => routerCalls.push.push(p),
            replace: (p) => routerCalls.replace.push(p),
            back: () => {
              routerCalls.back += 1;
            },
            canGoBack: () => true,
          }),
          useFocusEffect: (cb) => {
            hookHarness.registerFocus(cb);
          },
        };
      }
      if (request === "expo-status-bar") {
        return { StatusBar: NamedBox("StatusBar") };
      }
      if (request === "@expo/vector-icons") {
        return { Ionicons: NamedBox("Ionicons") };
      }
      if (request === "expo-haptics") {
        return {
          ImpactFeedbackStyle: { Light: "Light" },
          impactAsync: async () => {},
        };
      }
      if (request === "expo-local-authentication") {
        return {
          hasHardwareAsync: async () => false,
          isEnrolledAsync: async () => false,
          authenticateAsync: async () => ({ success: false }),
        };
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
          __esModule: true,
        };
      }
      if (request === "react-native-safe-area-context") {
        return {
          SafeAreaView: NamedBox("SafeAreaView"),
          useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
        };
      }
      if (request === "expo-linear-gradient") {
        return { LinearGradient: NamedBox("LinearGradient") };
      }
      if (request.endsWith("theme/theme") || request.endsWith("../theme/theme")) {
        return {
          alpha: (hex, o) => `${hex}_${o}`,
          makeUseStyles: (fn) => () =>
            fn({
              colors: {
                card: "#FFFFFF",
                hairline: "#E2E8F0",
                primary: "#6D28D9",
                ink: "#0F172A",
                muted: "#64748B",
                border: "#CBD5E1",
                error: "#DC2626",
              },
            }),
          useTheme: () => ({
            name: "light",
            colors: {
              card: "#FFFFFF",
              hairline: "#E2E8F0",
              primary: "#6D28D9",
              ink: "#0F172A",
              muted: "#64748B",
              border: "#CBD5E1",
              error: "#DC2626",
            },
          }),
        };
      }
      if (request.endsWith("/ui") || request.endsWith("components/ui")) {
        return {
          Avatar: NamedBox("Avatar"),
          Bone: NamedBox("Bone"),
          EmptyState: NamedBox("EmptyState"),
          Text: NamedBox("Text"),
          fonts: {
            regular: "reg",
            medium: "med",
            semiBold: "semi",
            bold: "bold",
          },
          listContentStyle: {},
          space: { screen: 16 },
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
      if (request.endsWith("components/settings/SettingHeader")) {
        return { SettingsHeader: NamedBox("SettingsHeader") };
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
          Page: NamedBox("Page"),
          SectionTitle: NamedBox("SectionTitle"),
          SettingsGroup: NamedBox("SettingsGroup"),
          ToggleRow: NamedBox("ToggleRow"),
          DANGER: "#DC2626",
          INFO: "#3B82F6",
          SUCCESS: "#16A34A",
          WARN: "#D97706",
        };
      }
      if (request.endsWith("notificationStore")) {
        return {
          useNotificationUnreadCount: () => 0,
        };
      }
      if (request.endsWith("twoFactorStore")) {
        return {
          twoFactorStore: {
            onProfileSyncNeeded: () => () => {},
            refreshStatus: async () => {},
          },
          useTwoFactorState: () => ({ twoFactorEnabled: false }),
        };
      }
      if (request === "axios") return axiosMod;
      if (request === "expo-constants") {
        return {
          default: {
            expoConfig: { name: "Chatty", version: "1.0.0" },
            deviceName: "Test Device",
          },
          __esModule: true,
        };
      }
      if (request === "expo-device") {
        return {
          brand: "Google",
          modelName: "Pixel 8",
          deviceName: "Pixel 8",
          osName: "Android",
          osVersion: "14",
          deviceType: 1,
        };
      }
      if (request === "expo-application") {
        return {
          applicationName: "Chatty",
          nativeApplicationVersion: "1.0.0",
        };
      }
      return originalLoad.apply(this, arguments);
    };

    const reqOut = createRequire(import.meta.url);
    tokenStorage = reqOut(path.join(OUT_DIR, "lib/storage/tokenStorage.js")).tokenStorage;
    authState = reqOut(path.join(OUT_DIR, "lib/storage/authState.js")).authState;
    privacyApi = reqOut(path.join(OUT_DIR, "lib/api/privacy.api.js")).privacyApi;
    privacyStore = reqOut(path.join(OUT_DIR, "lib/privacy/privacyStore.js")).privacyStore;
    useAppLockModule = reqOut(path.join(OUT_DIR, "hooks/useAppLock.js"));
    notificationSocket = reqOut(
      path.join(OUT_DIR, "lib/realtime/notificationSocket.js"),
    ).notificationSocket;
    PrivacyScreen = reqOut(path.join(OUT_DIR, "app/settings/privacy.js")).default;
    BlockedContactsModal = reqOut(
      path.join(OUT_DIR, "components/privacy/BlockedContactsModal.js"),
    ).BlockedContactsModal;
    ContactExclusionModal = reqOut(
      path.join(OUT_DIR, "components/privacy/ContactExclusionModal.js"),
    ).ContactExclusionModal;
    PrivacyCheckupModal = reqOut(
      path.join(OUT_DIR, "components/privacy/PrivacyCheckupModal.js"),
    ).PrivacyCheckupModal;
    SettingsScreen = reqOut(path.join(OUT_DIR, "app/settings.js")).default;
  });

  after(async () => {
    privacyStore?.reset?.({ clearStorage: true });
    if (server) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    hookHarness.reset();
    privacyStore.reset({ clearStorage: true });
    await useAppLockModule.resetAppLock({ clearStorage: true });
    asyncMap.clear();
    secureMap.clear();
    apiCalls = [];
    mockPlatformOS = "android";
    routerCalls = { push: [], replace: [], back: 0 };

    const token = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999 });
    await tokenStorage.setTokens({ accessToken: token, refreshToken: "r1" });
    authState.set(true);

    const contacts = [
      { id: "c1", fullName: "Aarav Mehta", username: "aarav", avatar: "" },
      { id: "c2", fullName: "Diya Nair", username: "diya", avatar: "" },
      { id: "c3", fullName: "Kabir Gill", username: "kabir", avatar: "" },
    ];

    state = {
      accountPassword: "SecretPassword1!",
      serverPin: null,
      failPrivacyLoad: false,
      failBlockedLoad: false,
      failNextUnblock: false,
      failNextStatus: null,
      forceLockout429: false,
      blockedIds: ["u_blocked_1"],
      favoriteIds: ["c1"],
      contacts,
      groups: [
        { _id: "grp_lock_1", name: "Security Ops", members: ["u1", "c1"] },
        { _id: "grp_2", name: "Design Team", members: ["u1", "c2"] },
      ],
      usersDb: [
        {
          id: "u_blocked_1",
          fullName: "Rohan Verma",
          username: "rohan",
          avatar: "https://cdn.example.com/rohan.jpg",
          email: "rohan@chatty.app",
        },
        ...contacts,
      ],
      privacy: {
        showOnlineStatus: true,
        onlineStatusVisibility: "everyone",
        readReceipts: true,
        typingIndicator: true,
        silenceUnknownCallers: false,
        appLockEnabled: false,
        appLockTimeout: "immediately",
        lastSeenVisibility: "everyone",
        profilePhotoVisibility: "everyone",
        aboutVisibility: "everyone",
        statusVisibility: "contacts",
        groupAddPermission: "everyone",
        lastSeenExceptions: [],
        profilePhotoExceptions: [],
        aboutExceptions: [],
        statusExceptions: [],
        statusIncluded: [],
        groupAddExceptions: [],
        lockedChats: ["c1", "grp_lock_1"],
      },
    };
  });

  it("1. _layout.tsx registers settings/privacy & settings/app-lock and Settings navigates to /settings/privacy with synced Read Receipts", async () => {
    const layoutSrc = fs.readFileSync(
      path.join(APP_DIR, "src/app/_layout.tsx"),
      "utf8",
    );
    assert.ok(layoutSrc.includes('name="settings/privacy"'));
    assert.ok(layoutSrc.includes('name="settings/app-lock"'));

    hookHarness.render(SettingsScreen, { triggerFocus: true });
    await waitFor(() => privacyStore.getState().isLoaded);

    const tree = hookHarness.render(SettingsScreen);
    const privacyBtn = collectNodes(
      tree,
      (n) =>
        n.type === "Pressable" &&
        String(n.props?.accessibilityLabel || "").startsWith("Privacy"),
    )[0];
    assert.ok(privacyBtn);
    privacyBtn.props.onPress();
    assert.equal(routerCalls.push.at(-1), "/settings/privacy");

    // Toggle Read receipts quick toggle in main Settings -> persists to backend
    const receiptsSwitch = collectNodes(
      tree,
      (n) =>
        n.type === "Switch" &&
        typeof n.props?.onValueChange === "function" &&
        collectNodes(tree, (p) =>
          String(p.props?.accessibilityLabel || "").startsWith("Read receipts"),
        ).length > 0,
    ).at(-1);
    const receiptsPressable = collectNodes(
      tree,
      (n) =>
        n.type === "Pressable" &&
        String(n.props?.accessibilityLabel || "").startsWith("Read receipts"),
    )[0];
    assert.ok(receiptsPressable || receiptsSwitch);
    receiptsPressable.props.onPress();
    await waitFor(() => state.privacy.readReceipts === false);
    assert.equal(privacyStore.getState().privacy.readReceipts, false);
  });

  it("2. Fetches & persists all 5 Personal Info visibility settings + ContactExclusionModal + Activity toggles", async () => {
    hookHarness.render(PrivacyScreen, { triggerFocus: true });
    await waitFor(() => privacyStore.getState().isLoaded);

    const txt = textContent(hookHarness.render(PrivacyScreen));
    assert.ok(txt.includes("Privacy checkup"));
    assert.ok(txt.includes("Personal information"));
    assert.ok(txt.includes("1 blocked"));
    assert.ok(txt.includes("2 locked"));
    assert.ok(txt.includes("1 chat · 1 group"));

    // Change Last Seen -> My Contacts -> Except... -> Save ContactExclusionModal
    await privacyStore.setPrivacy("lastSeenVisibility", "contacts");
    assert.equal(state.privacy.lastSeenVisibility, "contacts");

    await privacyStore.setPrivacy("lastSeenVisibility", "contacts_except");
    await privacyStore.updateExceptions("lastSeenExceptions", ["c1", "c2"]);
    assert.deepEqual(state.privacy.lastSeenExceptions, ["c1", "c2"]);

    // Change Online Status -> Same as Last Seen
    await privacyStore.setPrivacy("onlineStatusVisibility", "same_as_last_seen");
    assert.equal(state.privacy.onlineStatusVisibility, "same_as_last_seen");

    // Change Profile Photo & About Bio -> Nobody / Contacts Except
    await privacyStore.setPrivacy("profilePhotoVisibility", "nobody");
    await privacyStore.setPrivacy("aboutVisibility", "contacts_except");
    await privacyStore.updateExceptions("aboutExceptions", ["c3"]);
    assert.equal(state.privacy.profilePhotoVisibility, "nobody");
    assert.deepEqual(state.privacy.aboutExceptions, ["c3"]);

    // Status privacy: Only Share... + statusIncluded
    await privacyStore.setPrivacy("statusVisibility", "only_share_with");
    await privacyStore.updateExceptions("statusIncluded", ["c1"]);
    assert.equal(state.privacy.statusVisibility, "only_share_with");
    assert.deepEqual(state.privacy.statusIncluded, ["c1"]);

    // Read receipts & Typing indicator toggles via Screen Switch controls
    const switches = collectNodes(
      hookHarness.render(PrivacyScreen),
      (n) => n.type === "Switch",
    );
    const rrSwitch = switches.find(
      (s) => s.props?.accessibilityLabel === "Read receipts",
    );
    const typingSwitch = switches.find(
      (s) => s.props?.accessibilityLabel === "Typing indicator",
    );
    assert.ok(rrSwitch && typingSwitch);

    rrSwitch.props.onValueChange(false);
    typingSwitch.props.onValueChange(false);
    await waitFor(
      () =>
        state.privacy.readReceipts === false &&
        state.privacy.typingIndicator === false,
    );

    // ContactExclusionModal search, Select all, Save Changes
    hookHarness.reset();
    let savedIds = null;
    hookHarness.render(ContactExclusionModal, {
      props: {
        visible: true,
        title: "Hide Profile Photo From...",
        description: "desc",
        initialSelectedIds: [],
        mode: "exclude",
        onClose: () => {},
        onSave: async (ids) => {
          savedIds = ids;
          await privacyStore.updateExceptions("profilePhotoExceptions", ids);
          return true;
        },
      },
    });
    await waitFor(() => privacyStore.getState().contactsLoaded);
    const modalTree = hookHarness.render(ContactExclusionModal, {
      props: {
        visible: true,
        title: "Hide Profile Photo From...",
        description: "desc",
        initialSelectedIds: [],
        mode: "exclude",
        onClose: () => {},
        onSave: async (ids) => {
          savedIds = ids;
          await privacyStore.updateExceptions("profilePhotoExceptions", ids);
          return true;
        },
      },
    });
    const selectAllBtn = collectNodes(
      modalTree,
      (n) => n.props?.accessibilityLabel === "Select all contacts",
    )[0];
    selectAllBtn.props.onPress();
    const saveBtn = collectNodes(
      hookHarness.render(ContactExclusionModal, {
        props: {
          visible: true,
          title: "Hide Profile Photo From...",
          description: "desc",
          initialSelectedIds: [],
          mode: "exclude",
          onClose: () => {},
          onSave: async (ids) => {
            savedIds = ids;
            await privacyStore.updateExceptions("profilePhotoExceptions", ids);
            return true;
          },
        },
      }),
      (n) => n.type === "ActionButton" && n.props?.label === "Save Changes",
    )[0];
    await saveBtn.props.onPress();
    await waitFor(() => savedIds !== null);
    assert.deepEqual(savedIds, ["c1", "c2", "c3"]);
    await waitFor(
      () => state.privacy.profilePhotoExceptions.length === 3,
    );
    assert.deepEqual(state.privacy.profilePhotoExceptions, ["c1", "c2", "c3"]);
  });

  it("3. PrivacyCheckupModal steps + BlockedContactsModal (block/unblock + failure rollback)", async () => {
    await privacyStore.loadAll();

    // Privacy Checkup 4-step modal
    hookHarness.render(PrivacyCheckupModal, {
      props: {
        visible: true,
        privacy: privacyStore.getState().privacy,
        blockedCount: 1,
        onClose: () => {},
        onUpdatePrivacy: (k, v) => privacyStore.setPrivacy(k, v),
        onOpenBlocked: () => {},
        onOpenAppLock: () => {},
      },
    });
    const renderCheckup = () =>
      hookHarness.render(PrivacyCheckupModal, {
        props: {
          visible: true,
          privacy: privacyStore.getState().privacy,
          blockedCount: privacyStore.getState().blockedUsers.length,
          onClose: () => {},
          onUpdatePrivacy: (k, v) => privacyStore.setPrivacy(k, v),
          onOpenBlocked: () => {},
          onOpenAppLock: () => {},
        },
      });
    assert.ok(textContent(renderCheckup()).includes("1 of 4"));
    collectNodes(
      renderCheckup(),
      (n) => n.type === "ActionButton" && n.props?.label === "Next",
    )[0].props.onPress();
    assert.ok(textContent(renderCheckup()).includes("2 of 4"));

    // Update Last Seen inside Checkup Step 2
    collectNodes(
      renderCheckup(),
      (n) => n.props?.accessibilityLabel === "Last Seen: Nobody",
    )[0].props.onPress();
    await waitFor(() => state.privacy.lastSeenVisibility === "nobody");

    // Step 3 Read Receipts inside Checkup
    collectNodes(
      renderCheckup(),
      (n) => n.type === "ActionButton" && n.props?.label === "Next",
    )[0].props.onPress();
    assert.ok(textContent(renderCheckup()).includes("3 of 4"));
    collectNodes(
      renderCheckup(),
      (n) =>
        n.type === "Switch" &&
        n.props?.accessibilityLabel === "Checkup Read receipts",
    )[0].props.onValueChange(false);
    await waitFor(() => state.privacy.readReceipts === false);

    // BlockedContactsModal: Unblock failure rolls back, then retry succeeds, plus Block a Contact
    state.failNextUnblock = true;
    assert.equal(await privacyStore.unblockUser("u_blocked_1"), false);
    assert.equal(privacyStore.getState().blockedUsers.length, 1);
    assert.ok(privacyStore.getState().blockedError);

    assert.equal(await privacyStore.unblockUser("u_blocked_1"), true);
    assert.equal(privacyStore.getState().blockedUsers.length, 0);
    assert.equal(state.blockedIds.length, 0);

    await privacyStore.fetchMyRelations();
    assert.deepEqual(privacyStore.getState().favoriteUserIds, ["c1"]);
    assert.equal(await privacyStore.setUserFavorite("c2", true), true);
    assert.ok(privacyStore.getState().favoriteUserIds.includes("c2"));
    assert.equal(await privacyStore.setUserFavorite("c2", false), true);
    assert.ok(!privacyStore.getState().favoriteUserIds.includes("c2"));
    assert.ok(apiCalls.some((call) => call.method === "POST" && call.path === "/api/v1/users/c2/favorite"));
    assert.ok(apiCalls.some((call) => call.method === "DELETE" && call.path === "/api/v1/users/c2/favorite"));

    // Re-favorite c2, then confirm the backend's block contract removes it.
    assert.equal(await privacyStore.setUserFavorite("c2", true), true);

    // Block contact c2 -> reflects in state & backend
    assert.equal(
      await privacyStore.blockUser("c2", {
        fullName: "Diya Nair",
        username: "diya",
      }),
      true,
    );
    await waitFor(() => state.blockedIds.includes("c2"));
    assert.equal(privacyStore.getState().blockedUsers[0].id, "c2");
    assert.ok(!state.favoriteIds.includes("c2"));
    assert.ok(!privacyStore.getState().favoriteUserIds.includes("c2"));
  });

  it("4. App Lock setup, verify, 429 lockout, timeout sync, password recovery, chat lock step-up, Socket sync, and logout/login", async () => {
    await privacyStore.loadAll();
    const appLock = hookHarness.render(useAppLockModule.useAppLock);

    // Invalid PIN rejected cleanly
    assert.equal(await appLock.setupPin("12", "immediately"), false);
    assert.equal(state.privacy.appLockEnabled, false);

    // Valid PIN setup -> persists on backend & updates privacyStore
    assert.equal(await appLock.setupPin("2580", "5m"), true);
    assert.equal(state.serverPin, "2580");
    assert.equal(state.privacy.appLockEnabled, true);
    assert.equal(state.privacy.appLockTimeout, "5m");
    assert.equal(privacyStore.getState().privacy.appLockEnabled, true);

    // Timeout update persists via PATCH /users/privacy
    assert.equal(await appLock.updateTimeout("15m"), true);
    assert.equal(state.privacy.appLockTimeout, "15m");

    // 429 lockout triggers cooldown cleanly
    state.forceLockout429 = true;
    assert.equal(await appLock.unlock("0000"), false);
    assert.ok(hookHarness.render(useAppLockModule.useAppLock).remainingCooldownSeconds > 0);

    // Reset lockout for verification & disable with password recovery
    await useAppLockModule.resetAppLock({ clearStorage: false });
    await privacyStore.fetchPrivacy({ refresh: true });
    assert.equal(
      await hookHarness.render(useAppLockModule.useAppLock).unlock("2580"),
      true,
    );

    // Individual/Group lockedChats step-up PIN verification
    const failUnlockChat = await privacyStore.unlockLockedChat("c1", "9999");
    assert.equal(failUnlockChat.ok, false);
    assert.ok(state.privacy.lockedChats.includes("c1"));

    const okUnlockChat = await privacyStore.unlockLockedChat("c1", "2580");
    assert.equal(okUnlockChat.ok, true);
    assert.equal(state.privacy.lockedChats.includes("c1"), false);
    assert.equal(state.privacy.lockedChats.includes("grp_lock_1"), true);

    // Disable with PIN
    assert.equal(
      await hookHarness.render(useAppLockModule.useAppLock).disablePin("2580"),
      true,
    );
    assert.equal(state.privacy.appLockEnabled, false);
    assert.equal(state.serverPin, null);

    // Recover with password after re-enabling
    assert.equal(
      await hookHarness.render(useAppLockModule.useAppLock).setupPin("1357", "immediately"),
      true,
    );
    assert.equal(
      await hookHarness.render(useAppLockModule.useAppLock).recoverWithPassword("SecretPassword1!"),
      true,
    );
    assert.equal(state.privacy.appLockEnabled, false);

    // Socket.IO realtime privacy update & HTTP 403/422 rollback
    notificationSocket._dispatchTestEvent("privacy:settings-updated", {
      typingIndicator: false,
      lastSeenVisibility: "contacts",
    });
    assert.equal(privacyStore.getState().privacy.typingIndicator, false);
    assert.equal(privacyStore.getState().privacy.lastSeenVisibility, "contacts");

    state.failNextStatus = {
      code: 422,
      body: { success: false, message: "Validation rejected" },
    };
    const ok422 = await privacyStore.setPrivacy("aboutVisibility", "nobody");
    assert.equal(ok422, false);
    assert.equal(privacyStore.getState().privacy.aboutVisibility, "everyone");
    assert.equal(privacyStore.getState().saveError, "Validation rejected");

    // Simulate close & reopen (cache intact) -> preserves settings across store reset & refresh
    await privacyStore.setPrivacy("lastSeenVisibility", "contacts");
    privacyStore.reset({ clearStorage: false });
    await privacyStore.fetchPrivacy();
    assert.equal(privacyStore.getState().privacy.lastSeenVisibility, "contacts");

    // Simulate logout -> clears cache -> new user login loads fresh server state
    privacyStore.reset({ clearStorage: true });
    await useAppLockModule.resetAppLock({ clearStorage: true });
    await waitTick(30);
    state.privacy.lastSeenVisibility = "nobody";
    state.privacy.readReceipts = false;
    await privacyStore.fetchPrivacy();
    assert.equal(privacyStore.getState().privacy.lastSeenVisibility, "nobody");
    assert.equal(privacyStore.getState().privacy.readReceipts, false);
  });
});
