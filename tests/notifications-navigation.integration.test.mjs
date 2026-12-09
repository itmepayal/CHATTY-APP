import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const SRC_APP_DIR = path.join(APP_DIR, "src", "app");
const OUT_DIR = path.join(os.tmpdir(), `chatty-notif-nav-test-${process.pid}`);
const requireFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = requireFromApp("axios");
const preloadedModules = {
  "@noble/curves/nist.js": requireFromApp("@noble/curves/nist.js"),
  "@noble/ciphers/aes.js": requireFromApp("@noble/ciphers/aes.js"),
  "@noble/hashes/hkdf.js": requireFromApp("@noble/hashes/hkdf.js"),
  "@noble/hashes/pbkdf2.js": requireFromApp("@noble/hashes/pbkdf2.js"),
  "@noble/hashes/sha2.js": requireFromApp("@noble/hashes/sha2.js"),
};
const { getRoutes } = requireFromApp("expo-router/build/getRoutes");
const { getLinkingConfig } = requireFromApp(
  "expo-router/build/getLinkingConfig",
);
const TabRouterMod = requireFromApp(
  "expo-router/build/react-navigation/routers/TabRouter",
);
const TabRouter = TabRouterMod.TabRouter;
const { createInitialState } = requireFromApp(
  "expo-router/build/react-navigation/core/createInitialState",
);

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
  const focusCleanups = [];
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
      for (const cleanup of focusCleanups.splice(0)) {
        if (typeof cleanup === "function") cleanup();
      }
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
    triggerBlurCleanup() {
      for (const cleanup of focusCleanups.splice(0)) {
        if (typeof cleanup === "function") cleanup();
      }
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
  if (node === null || node === undefined || typeof node === "boolean")
    return "";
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

describe("Settings -> Notifications Navigation & Complete Notification Settings Module", () => {
  let server;
  let state;
  let apiCalls = [];
  let tokenStorage;
  let authState;
  let notificationsApi;
  let notificationSettingsStore;
  let notificationSoundService;
  let notificationPermissions;
  let notificationHelpers;
  let notificationSocket;
  let SettingsScreen;
  let NotificationsSettingsScreen;
  let hookHarness;
  let routerCalls;
  let canGoBackFlag = true;
  let backHandlers = [];
  let audioPlayersCreated = [];
  let hapticsCalls = 0;
  let permissionStateMock = "prompt";
  let requestPermissionResultMock = "granted";
  let openSettingsCalls = 0;
  let mockPlatformOS = "android";
  let mockPlatformVersion = 34;
  let asyncMap;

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
        path.join(APP_DIR, "src/lib/api/user.api.ts"),
        path.join(APP_DIR, "src/lib/api/notifications.api.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/notifications/notificationHelpers.ts"),
        path.join(APP_DIR, "src/lib/notifications/notificationLocalPrefs.ts"),
        path.join(APP_DIR, "src/lib/notifications/notificationSoundService.ts"),
        path.join(APP_DIR, "src/lib/notifications/notificationPermissions.ts"),
        path.join(
          APP_DIR,
          "src/lib/notifications/notificationSettingsStore.ts",
        ),
        path.join(APP_DIR, "src/lib/notifications/notificationStore.ts"),
        path.join(APP_DIR, "src/lib/security/twoFactorStore.ts"),
        path.join(
          APP_DIR,
          "src/components/notifications/NotificationVolumeSlider.tsx",
        ),
        path.join(
          APP_DIR,
          "src/components/notifications/QuietHoursTimePickerModal.tsx",
        ),
        path.join(APP_DIR, "src/app/settings.tsx"),
        path.join(APP_DIR, "src/app/settings/notifications-settings.tsx"),
      ],
      { stdio: "inherit" },
    );

    const PERSISTED_CORE_KEYS = new Set([
      "soundEnabled",
      "soundVolume",
      "desktopNotifications",
      "showPreview",
    ]);
    const PERSISTED_PREF_KEYS = new Set([
      "masterEnabled",
      "messagesPersonal",
      "messagesGroup",
      "messageReplies",
      "messageMentions",
      "messageReactions",
      "mediaNotifications",
      "callsVoice",
      "callsVideo",
      "callsMissed",
      "callsGroup",
      "contactRequests",
      "contactAcceptance",
      "groupInvitations",
      "groupMembershipEvents",
      "storiesReplies",
      "storiesReactions",
      "storiesMentions",
      "storiesFavorites",
      "securityNewDevice",
      "securityDeviceLinking",
      "securityCredentialChanges",
      "securityE2EEAlerts",
      "systemAnnouncements",
      "systemMaintenance",
      "systemAlerts",
      "quietHoursEnabled",
      "quietHoursStart",
      "quietHoursEnd",
      "quietHoursDays",
      "quietHoursTimezone",
      "dndEnabled",
      "dndUntil",
    ]);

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
        url.pathname === "/api/v1/notifications/unread-count" &&
        req.method === "GET"
      ) {
        return send(200, {
          success: true,
          data: { count: 4, categoryCounts: { message: 2, group: 1, call: 1 } },
        });
      }

      if (url.pathname === "/api/v1/contacts/chats" && req.method === "GET") {
        return send(200, {
          success: true,
          chats: [
            {
              _id: "user_priya",
              fullName: "Priya Sharma",
              username: "priya",
              avatar: "https://cdn.example.com/priya.jpg",
            },
          ],
        });
      }

      if (url.pathname === "/api/v1/groups" && req.method === "GET") {
        return send(200, {
          success: true,
          groups: [
            {
              _id: "grp_eng",
              name: "Engineering Core",
              members: ["u1", "u2", "u3"],
            },
          ],
        });
      }

      if (
        url.pathname === "/api/v1/settings/notifications" &&
        req.method === "GET"
      ) {
        if (state.failSettingsLoad) {
          return send(500, {
            success: false,
            message: "Notification settings service unavailable",
          });
        }
        return send(200, {
          success: true,
          data: state.settings,
          settings: state.settings,
          preferences: state.preferences,
        });
      }

      if (
        url.pathname === "/api/v1/settings/notifications" &&
        req.method === "PATCH"
      ) {
        if (state.failNextStatus) {
          const st = state.failNextStatus;
          state.failNextStatus = null;
          return send(st.code, st.body);
        }
        if (state.failNextPatch) {
          state.failNextPatch = false;
          return send(500, {
            success: false,
            message: "Could not save setting",
          });
        }
        const keys = Object.keys(body);
        const validKeys = keys.filter((k) => PERSISTED_CORE_KEYS.has(k));
        if (validKeys.length === 0 || validKeys.length !== keys.length) {
          return send(400, {
            success: false,
            message: "No valid notification fields provided.",
          });
        }
        for (const k of validKeys) {
          state.settings[k] = body[k];
        }
        return send(200, {
          success: true,
          data: state.settings,
          settings: state.settings,
        });
      }

      if (
        url.pathname === "/api/v1/settings/notifications/preferences" &&
        req.method === "PATCH"
      ) {
        if (state.failNextStatus) {
          const st = state.failNextStatus;
          state.failNextStatus = null;
          return send(st.code, st.body);
        }
        if (state.failNextPatch) {
          state.failNextPatch = false;
          return send(500, {
            success: false,
            message: "Could not save preference",
          });
        }
        const keys = Object.keys(body);
        const unknown = keys.filter((k) => !PERSISTED_PREF_KEYS.has(k));
        if (unknown.length > 0 || keys.length === 0) {
          return send(400, {
            success: false,
            message: `Unknown preference field(s): ${unknown.join(", ")}`,
          });
        }
        if (
          body.quietHoursDays !== undefined &&
          (!Array.isArray(body.quietHoursDays) ||
            body.quietHoursDays.some((d) => typeof d !== "string"))
        ) {
          return send(400, {
            success: false,
            message: "quietHoursDays must be string[]",
          });
        }
        for (const k of keys) {
          state.preferences[k] = body[k];
        }
        return send(200, {
          success: true,
          data: state.preferences,
          preferences: state.preferences,
        });
      }

      if (
        url.pathname === "/api/v1/settings/notifications/mute" &&
        req.method === "POST"
      ) {
        const { targetId, type = "user" } = body;
        if (type === "group") {
          if (!state.preferences.mutedGroups.includes(String(targetId))) {
            state.preferences.mutedGroups.push(String(targetId));
          }
        } else {
          if (
            !state.preferences.mutedConversations.includes(String(targetId))
          ) {
            state.preferences.mutedConversations.push(String(targetId));
          }
        }
        return send(200, {
          success: true,
          preferences: state.preferences,
        });
      }

      if (
        url.pathname === "/api/v1/settings/notifications/mute" &&
        req.method === "DELETE"
      ) {
        if (state.failNextUnmute) {
          state.failNextUnmute = false;
          return send(500, {
            success: false,
            message: "Failed to unmute chat",
          });
        }
        const { targetId, type = "user" } = body;
        if (type === "group") {
          state.preferences.mutedGroups = state.preferences.mutedGroups.filter(
            (x) => x !== String(targetId),
          );
        } else {
          state.preferences.mutedConversations =
            state.preferences.mutedConversations.filter(
              (x) => x !== String(targetId),
            );
        }
        return send(200, {
          success: true,
          preferences: state.preferences,
        });
      }

      if (url.pathname === "/api/v1/settings/notifications/push-subscription") {
        if (req.method === "POST") {
          if (!body?.endpoint || !body?.keys?.p256dh || !body?.keys?.auth) {
            return send(400, {
              success: false,
              message: "Invalid push subscription",
            });
          }
          state.pushSubscriptions = [...(state.pushSubscriptions || []), body];
          return send(200, { success: true });
        }
        if (req.method === "DELETE") {
          state.pushSubscriptions = (state.pushSubscriptions || []).filter(
            (s) => s.endpoint !== body?.endpoint,
          );
          return send(200, { success: true });
        }
      }

      return send(404, {
        success: false,
        message: `Unhandled ${url.pathname}`,
      });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    hookHarness = createHookHarness();
    const secureMap = new Map();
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
              return mockPlatformVersion;
            },
            select: (obj) =>
              obj?.[mockPlatformOS] ?? obj?.default ?? obj?.ios ?? obj?.android,
          },
          AppState: {
            addEventListener: () => ({ remove: () => {} }),
          },
          BackHandler: {
            addEventListener: (_evt, fn) => {
              backHandlers.push(fn);
              return {
                remove: () => {
                  backHandlers = backHandlers.filter((h) => h !== fn);
                },
              };
            },
          },
          PermissionsAndroid: {
            PERMISSIONS: {
              POST_NOTIFICATIONS: "android.permission.POST_NOTIFICATIONS",
            },
            RESULTS: {
              GRANTED: "granted",
              DENIED: "denied",
              NEVER_ASK_AGAIN: "never_ask_again",
            },
            check: async () => permissionStateMock === "granted",
            request: async () => requestPermissionResultMock,
          },
          Linking: {
            openSettings: async () => {
              openSettingsCalls += 1;
            },
          },
          PanResponder: {
            create: () => ({ panHandlers: {} }),
          },
          View: NamedBox("View"),
          ScrollView: NamedBox("ScrollView"),
          Modal: NamedBox("Modal"),
          Pressable: NamedBox("Pressable"),
          Switch: NamedBox("Switch"),
          TextInput: NamedBox("TextInput"),
          Image: NamedBox("Image"),
          RefreshControl: NamedBox("RefreshControl"),
          ActivityIndicator: NamedBox("ActivityIndicator"),
          Easing: { inOut: () => () => 0, ease: () => 0 },
          Animated: {
            Value: class {
              constructor(v) {
                this.v = v;
              }
              interpolate() {
                return 1;
              }
            },
            View: NamedBox("AnimatedView"),
            loop: () => ({ start: () => {}, stop: () => {} }),
            sequence: (x) => x,
            timing: () => ({}),
          },
          StyleSheet: { create: (s) => s, hairlineWidth: 1 },
        };
      }
      if (request === "expo-audio") {
        return {
          setAudioModeAsync: async () => {},
          createAudioPlayer: (source) => {
            const player = {
              source,
              volume: 1,
              loop: false,
              playbackRate: 1,
              played: false,
              paused: false,
              removed: false,
              play() {
                this.played = true;
              },
              pause() {
                this.paused = true;
              },
              remove() {
                this.removed = true;
              },
            };
            audioPlayersCreated.push(player);
            return player;
          },
        };
      }
      if (request === "expo-haptics") {
        return {
          NotificationFeedbackType: { Success: "success" },
          ImpactFeedbackStyle: { Medium: "medium" },
          notificationAsync: async () => {
            hapticsCalls += 1;
          },
          impactAsync: async () => {
            hapticsCalls += 1;
          },
        };
      }
      if (request.endsWith(".mp3") || request.endsWith(".wav")) {
        return 101;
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
        return {
          default: { expoConfig: { version: "1.0.0" } },
          __esModule: true,
        };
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
          __esModule: true,
          default: {
            getItem: async (k) => asyncMap.get(k) ?? null,
            setItem: async (k, v) => asyncMap.set(k, v),
            removeItem: async (k) => asyncMap.delete(k),
            multiRemove: async (keys) => {
              for (const k of keys) asyncMap.delete(k);
            },
          },
        };
      }
      if (request === "expo-router") {
        return {
          useFocusEffect: (cb) => hookHarness.registerFocusEffect(cb),
          useRouter: () => ({
            push: (to) => routerCalls.push.push(to),
            navigate: (to) => routerCalls.navigate.push(to),
            replace: (to) => routerCalls.replace.push(to),
            back: () => routerCalls.back++,
            canGoBack: () => canGoBackFlag,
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
        return {
          alpha: (c, a) => `${c}@${a}`,
          makeUseStyles: (factory) => () =>
            factory({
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
              primary: "#6D28D9",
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
          EmptyState: NamedBox("EmptyState"),
          Text: NamedBox("Text"),
          fonts: {
            regular: "reg",
            medium: "med",
            semiBold: "semi",
            bold: "bold",
          },
          secondaryFonts: {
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
      if (request.endsWith("components/ui/SairaText")) {
        return {
          SairaText: NamedBox("SairaText"),
          SairaTextInput: NamedBox("SairaTextInput"),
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
          IntroCard: NamedBox("IntroCard"),
          NavRow: NamedBox("NavRow"),
          Page: NamedBox("Page"),
          ScreenHeader: NamedBox("ScreenHeader"),
          SectionTitle: NamedBox("SectionTitle"),
          Setting: NamedBox("Setting"),
          SettingsGroup: NamedBox("SettingsGroup"),
          ToggleRow: NamedBox("ToggleRow"),
          DANGER: "#DC2626",
          INFO: "#3B82F6",
          SUCCESS: "#16A34A",
          WARN: "#D97706",
        };
      }
      return originalLoad.apply(this, arguments);
    };

    const reqOut = createRequire(import.meta.url);
    tokenStorage = reqOut(
      path.join(OUT_DIR, "lib/storage/tokenStorage.js"),
    ).tokenStorage;
    authState = reqOut(
      path.join(OUT_DIR, "lib/storage/authState.js"),
    ).authState;
    notificationsApi = reqOut(
      path.join(OUT_DIR, "lib/api/notifications.api.js"),
    ).notificationsApi;
    notificationSettingsStore = reqOut(
      path.join(OUT_DIR, "lib/notifications/notificationSettingsStore.js"),
    ).notificationSettingsStore;
    notificationSoundService = reqOut(
      path.join(OUT_DIR, "lib/notifications/notificationSoundService.js"),
    );
    notificationPermissions = reqOut(
      path.join(OUT_DIR, "lib/notifications/notificationPermissions.js"),
    );
    notificationHelpers = reqOut(
      path.join(OUT_DIR, "lib/notifications/notificationHelpers.js"),
    );
    notificationSocket = reqOut(
      path.join(OUT_DIR, "lib/realtime/notificationSocket.js"),
    ).notificationSocket;
    SettingsScreen = reqOut(path.join(OUT_DIR, "app/settings.js")).default;
    NotificationsSettingsScreen = reqOut(
      path.join(OUT_DIR, "app/settings/notifications-settings.js"),
    ).default;
  });

  after(async () => {
    notificationSettingsStore.reset({ clearStorage: true });
    if (server) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    hookHarness.reset();
    notificationSettingsStore.reset({ clearStorage: true });
    notificationSoundService.stopPreviewAudio();
    asyncMap.clear();
    apiCalls = [];
    backHandlers = [];
    audioPlayersCreated = [];
    hapticsCalls = 0;
    openSettingsCalls = 0;
    permissionStateMock = "prompt";
    requestPermissionResultMock = "granted";
    mockPlatformOS = "android";
    mockPlatformVersion = 34;
    canGoBackFlag = true;
    routerCalls = { push: [], navigate: [], replace: [], back: 0 };
    const token = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999 });
    await tokenStorage.setTokens({ accessToken: token, refreshToken: "r1" });
    authState.set(true);

    state = {
      failSettingsLoad: false,
      failNextPatch: false,
      failNextUnmute: false,
      settings: {
        masterEnabled: true,
        soundEnabled: true,
        soundVolume: 60,
        desktopNotifications: false,
        showPreview: true,
        previewPrivacy: "full",
        inAppNotifications: true,
        pushNotifications: true,
        vibrationEnabled: true,
        ringtone: "default",
      },
      preferences: {
        masterEnabled: true,
        messagesPersonal: true,
        messagesGroup: true,
        messageReplies: true,
        messageMentions: true,
        messageReactions: true,
        mediaNotifications: true,
        callsVoice: true,
        callsVideo: true,
        callsMissed: true,
        callsGroup: true,
        contactRequests: true,
        contactAcceptance: true,
        groupInvitations: true,
        groupMembershipEvents: true,
        storiesReplies: true,
        storiesReactions: true,
        storiesMentions: true,
        storiesFavorites: true,
        securityNewDevice: true,
        securityDeviceLinking: true,
        securityCredentialChanges: true,
        securityE2EEAlerts: true,
        systemAnnouncements: true,
        systemMaintenance: true,
        systemAlerts: true,
        dndEnabled: false,
        dndUntil: null,
        quietHoursEnabled: false,
        quietHoursStart: "22:00",
        quietHoursEnd: "08:00",
        quietHoursDays: ["everyday"],
        quietHoursTimezone: "UTC",
        mutedConversations: ["user_priya"],
        mutedGroups: ["grp_eng"],
      },
    };
  });

  it("1. Expo Router tree, _layout.tsx Tabs.Screen registrations, and linking paths resolve cleanly", () => {
    const files = [];
    const walk = (dir, prefix = "./") => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.isDirectory()) {
          walk(path.join(dir, ent.name), `${prefix}${ent.name}/`);
        } else if (/\.(tsx?|jsx?)$/.test(ent.name)) {
          files.push(`${prefix}${ent.name}`);
        }
      }
    };
    walk(SRC_APP_DIR);

    const ctx = Object.assign(() => ({ default: () => null }), {
      keys: () => files,
      resolve: (k) => k,
      id: SRC_APP_DIR,
    });
    const tree = getRoutes(ctx, { ignoreEntryPoints: true });
    const routeNames = new Set(tree.children.map((c) => c.route));

    const layoutSrc = fs.readFileSync(
      path.join(SRC_APP_DIR, "_layout.tsx"),
      "utf8",
    );
    const declaredScreens = [
      ...layoutSrc.matchAll(/<Tabs\.Screen\s+[^>]*name="([^"]+)"/g),
    ].map((m) => m[1]);
    assert.ok(declaredScreens.includes("settings/notifications-settings"));
    assert.ok(declaredScreens.includes("notifications"));
    for (const screenName of declaredScreens) {
      assert.equal(
        routeNames.has(screenName),
        true,
        `Declared <Tabs.Screen name="${screenName}" /> must match a real route file`,
      );
    }

    const linking = getLinkingConfig(tree, ctx, {});
    for (const targetPath of [
      "/settings",
      "/settings/notifications-settings",
      "/notifications",
      "/settings/security",
      "/settings/privacy",
      "/settings/appearance",
      "/settings/chat-settings",
      "/settings/help",
      "/settings/profile",
      "/settings/sessions",
    ]) {
      const resolved = linking.getStateFromPath(targetPath, linking.config);
      const innerRoute = resolved?.routes?.[0]?.state?.routes?.[0];
      assert.ok(innerRoute, `Path ${targetPath} must resolve`);
      assert.notEqual(innerRoute.name, "+not-found");
    }
  });

  it("2. TabRouter history navigation handles Settings -> Notifications -> Back -> Reopen -> Inbox -> Back", () => {
    const router = TabRouter({ backBehavior: "history" });
    const routeNames = [
      "chats",
      "calls",
      "groups",
      "settings",
      "settings/notifications-settings",
      "notifications",
    ];
    const opts = { routeNames, routeParamList: {}, routeGetIdList: {} };

    let navState = router.normalizeState(
      createInitialState({ routeNames, initialRouteName: "chats" }),
    );
    navState = router.getStateForAction(
      navState,
      { type: "JUMP_TO", payload: { name: "settings" } },
      opts,
    ).state;
    navState = router.getStateForAction(
      navState,
      { type: "PUSH", payload: { name: "settings/notifications-settings" } },
      opts,
    ).state;
    assert.equal(
      navState.routes[navState.index].name,
      "settings/notifications-settings",
    );

    navState = router.getStateForAction(
      navState,
      { type: "GO_BACK" },
      opts,
    ).state;
    assert.equal(navState.routes[navState.index].name, "settings");

    navState = router.getStateForAction(
      navState,
      { type: "PUSH", payload: { name: "settings/notifications-settings" } },
      opts,
    ).state;
    navState = router.getStateForAction(
      navState,
      { type: "PUSH", payload: { name: "notifications" } },
      opts,
    ).state;
    assert.equal(navState.routes[navState.index].name, "notifications");

    navState = router.getStateForAction(
      navState,
      { type: "GO_BACK" },
      opts,
    ).state;
    assert.equal(
      navState.routes[navState.index].name,
      "settings/notifications-settings",
    );
    navState = router.getStateForAction(
      navState,
      { type: "GO_BACK" },
      opts,
    ).state;
    assert.equal(navState.routes[navState.index].name, "settings");
  });

  it("3. Settings Preferences -> Notifications navigates to /settings/notifications-settings and preserves sibling routes", async () => {
    hookHarness.render(SettingsScreen, { triggerFocus: true });
    await waitTick();
    const tree = hookHarness.render(SettingsScreen);

    const buttons = collectNodes(
      tree,
      (n) => n.type === "Pressable" && typeof n.props?.onPress === "function",
    );

    const notifRow = buttons.find((b) =>
      String(b.props?.accessibilityLabel || "").includes(
        "Notifications & sounds. Messages, groups, calls",
      ),
    );
    assert.ok(notifRow);
    notifRow.props.onPress();
    assert.equal(routerCalls.push.at(-1), "/settings/notifications-settings");

    for (const [label, expected] of [
      ["Account & Security", "/settings/security"],
      ["Privacy", "/settings/privacy"],
      ["Appearance & themes", "/settings/appearance"],
      ["Chat preferences", "/settings/chat-settings"],
      ["Help & support", "/settings/help"],
    ]) {
      const row = buttons.find((b) =>
        String(b.props?.accessibilityLabel || "").startsWith(label),
      );
      assert.ok(row);
      row.props.onPress();
      assert.equal(routerCalls.push.at(-1), expected);
    }
  });

  it("4. Master switch, category toggles, error/retry, and rollback persist cleanly without overwriting sibling preferences", async () => {
    state.failSettingsLoad = true;
    hookHarness.render(NotificationsSettingsScreen, { triggerFocus: true });
    await waitFor(() =>
      textContent(hookHarness.render(NotificationsSettingsScreen)).includes(
        "Notification settings service unavailable",
      ),
    );

    const retryBtn = collectNodes(
      hookHarness.render(NotificationsSettingsScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Retry",
    )[0];
    assert.ok(retryBtn);

    state.failSettingsLoad = false;
    retryBtn.props.onPress();
    await waitFor(
      () =>
        textContent(hookHarness.render(NotificationsSettingsScreen)).includes(
          "Notifications are on",
        ) && notificationSettingsStore.getState().mutedItems.length === 2,
    );

    const tree = hookHarness.render(NotificationsSettingsScreen);
    const txt = textContent(tree);
    assert.ok(txt.includes("Active"));
    assert.ok(txt.includes("Sounds & Notifications"));
    assert.ok(txt.includes("Priya Sharma"));
    assert.ok(txt.includes("Engineering Core"));

    // Verify exact 1:1 parity: no extra unrelated sections beyond client reference
    assert.equal(txt.includes("Voice calls"), false);
    assert.equal(txt.includes("Notification inbox"), false);
    assert.equal(txt.includes("Encryption key alerts"), false);

    // Disable Master switch via Disable all -> persists masterEnabled=false without wiping individual toggles
    const disableAllBtn = collectNodes(
      tree,
      (n) => n.type === "ActionButton" && n.props?.label === "Disable all",
    )[0];
    assert.ok(disableAllBtn);
    await disableAllBtn.props.onPress();
    await waitFor(() => state.preferences.masterEnabled === false);
    assert.equal(state.preferences.messagesPersonal, true);

    // Re-enable via Enable all
    const treePaused = hookHarness.render(NotificationsSettingsScreen);
    assert.ok(textContent(treePaused).toLowerCase().includes("paused"));
    const enableAllBtn = collectNodes(
      treePaused,
      (n) => n.type === "ActionButton" && n.props?.label === "Enable all",
    )[0];
    await enableAllBtn.props.onPress();
    await waitFor(() => state.preferences.masterEnabled === true);

    // All 8 client Message Notifications controls must exist and persist cleanly
    const switches = collectNodes(
      hookHarness.render(NotificationsSettingsScreen),
      (n) => n.type === "Switch",
    );
    const expectedMessageLabels = [
      "Direct messages",
      "Group messages",
      "Community messages",
      "Broadcast announcements",
      "Replies & quotes",
      "Mentions & @all",
      "Emoji reactions",
      "Media & attachments",
    ];
    for (const label of expectedMessageLabels) {
      assert.ok(
        switches.some((t) => t.props?.accessibilityLabel === label),
        `Missing client parity switch: ${label}`,
      );
    }

    const mediaToggle = switches.find(
      (t) => t.props?.accessibilityLabel === "Media & attachments",
    );
    const broadcastToggle = switches.find(
      (t) => t.props?.accessibilityLabel === "Broadcast announcements",
    );
    const communityToggle = switches.find(
      (t) => t.props?.accessibilityLabel === "Community messages",
    );
    assert.ok(mediaToggle);
    assert.ok(broadcastToggle);
    assert.ok(communityToggle);

    mediaToggle.props.onValueChange(false);
    broadcastToggle.props.onValueChange(false);
    await communityToggle.props.onValueChange(false);
    await waitFor(
      () =>
        state.preferences.mediaNotifications === false &&
        state.preferences.systemAnnouncements === false &&
        notificationSettingsStore.getState().localPrefs.messagesCommunity ===
          false,
    );

    // Failure rolls back only the failed field
    state.failNextPatch = true;
    const mentionsToggle = collectNodes(
      hookHarness.render(NotificationsSettingsScreen),
      (n) =>
        n.type === "Switch" && n.props?.accessibilityLabel === "Mentions & @all",
    )[0];
    assert.ok(mentionsToggle);
    mentionsToggle.props.onValueChange(false);
    await waitFor(() =>
      Boolean(notificationSettingsStore.getState().saveError),
    );
    assert.equal(state.preferences.messageMentions, true);
    assert.equal(
      notificationSettingsStore.getState().preferences.messageMentions,
      true,
    );
    assert.ok(notificationSettingsStore.getState().saveError);
  });

  it("5. Sound preview prevents overlap, stops on screen exit, volume debounces, and haptics + preview privacy work", async () => {
    hookHarness.render(NotificationsSettingsScreen, { triggerFocus: true });
    await waitFor(() => notificationSettingsStore.getState().isLoaded);

    // Play first chime, then play second chime -> first player must be paused/removed (no overlap)
    await notificationSoundService.playMessagePreview({
      ringtone: "default",
      volume: 80,
    });
    assert.equal(audioPlayersCreated.length, 1);
    assert.equal(audioPlayersCreated[0].played, true);
    assert.equal(audioPlayersCreated[0].volume, 0.8);

    await notificationSoundService.playCallRingtonePreview({
      callRingtone: "modern_pulse",
      volume: 50,
    });
    assert.equal(audioPlayersCreated.length, 2);
    assert.equal(audioPlayersCreated[0].paused, true);
    assert.equal(audioPlayersCreated[0].removed, true);
    assert.equal(audioPlayersCreated[1].played, true);
    assert.equal(audioPlayersCreated[1].volume, 0.5);

    // Leaving screen (blur cleanup) stops active preview audio
    hookHarness.triggerBlurCleanup();
    assert.equal(audioPlayersCreated[1].paused, true);
    assert.equal(audioPlayersCreated[1].removed, true);

    // Re-focus and test debounced volume slider + device-local ringtone/haptics/previewPrivacy
    hookHarness.render(NotificationsSettingsScreen, { triggerFocus: true });
    await waitFor(() => notificationSettingsStore.getState().isLoaded);

    const volPromise = notificationSettingsStore.updateCoreSetting(
      "soundVolume",
      85,
    );
    assert.equal(notificationSettingsStore.getState().settings.soundVolume, 85);
    await volPromise;
    assert.equal(state.settings.soundVolume, 85);

    await notificationSettingsStore.updateLocalPref("ringtone", "soft_bell");
    await notificationSettingsStore.setPreviewPrivacy("sender_only");
    await notificationSettingsStore.updateLocalPref("vibrationEnabled", true);

    const senderOnlyPreview =
      notificationSoundService.formatNotificationPreview({
        senderName: "Alex Rivera",
        text: "Secret message text",
        showPreview: true,
        previewPrivacy: "sender_only",
      });
    assert.equal(senderOnlyPreview.title, "Alex Rivera");
    assert.equal(senderOnlyPreview.body, "New message");

    const hiddenPreview = notificationSoundService.formatNotificationPreview({
      senderName: "Alex Rivera",
      text: "Secret message text",
      showPreview: false,
      previewPrivacy: "hidden",
    });
    assert.equal(hiddenPreview.title, "Chatty");
    assert.equal(hiddenPreview.body, "New message");

    // Switching to "hidden" also syncs server showPreview=false cleanly
    await notificationSettingsStore.setPreviewPrivacy("hidden");
    await waitFor(() => state.settings.showPreview === false);
    await notificationSettingsStore.setPreviewPrivacy("sender_only");
    await waitFor(() => state.settings.showPreview === true);

    // Send test notification button triggers chime + haptic + live preview banner
    const tree = hookHarness.render(NotificationsSettingsScreen);
    const testBtn = collectNodes(
      tree,
      (n) =>
        n.type === "ActionButton" &&
        n.props?.label === "Send test notification",
    )[0];
    assert.ok(testBtn);
    testBtn.props.onPress();
    await waitFor(() => hapticsCalls >= 1);
    const afterTestTxt = textContent(
      hookHarness.render(NotificationsSettingsScreen),
    );
    assert.ok(afterTestTxt.includes("Chatty Messenger"));
    assert.ok(afterTestTxt.includes("New message"));

    // Verify local preferences survive reload from AsyncStorage
    notificationSettingsStore.reset({ clearStorage: false });
    await notificationSettingsStore.loadSettings();
    assert.equal(
      notificationSettingsStore.getState().localPrefs.ringtone,
      "soft_bell",
    );
    assert.equal(
      notificationSettingsStore.getState().localPrefs.previewPrivacy,
      "sender_only",
    );
  });

  it("6. Native permissions, DND duration, overnight Quiet Hours schedule, and Muted unmute + Back navigation work", async () => {
    // Android 13+ permission flow
    mockPlatformOS = "android";
    mockPlatformVersion = 34;
    permissionStateMock = "prompt";
    requestPermissionResultMock = "granted";
    assert.equal(
      await notificationPermissions.getNativeNotificationPermission(),
      "prompt",
    );
    assert.equal(
      await notificationPermissions.requestNativeNotificationPermission(),
      "granted",
    );

    requestPermissionResultMock = "never_ask_again";
    assert.equal(
      await notificationPermissions.requestNativeNotificationPermission(),
      "blocked",
    );

    // iOS system-managed flow opens system settings
    mockPlatformOS = "ios";
    assert.equal(
      await notificationPermissions.getNativeNotificationPermission(),
      "system_managed",
    );
    await notificationPermissions.openSystemNotificationSettings();
    assert.equal(openSettingsCalls, 1);
    mockPlatformOS = "android";

    // Overnight Quiet Hours helpers (22:00 -> 07:00) + string day toggling
    assert.equal(
      notificationHelpers.isOvernightQuietWindow("22:00", "07:00"),
      true,
    );
    assert.equal(
      notificationHelpers.isOvernightQuietWindow("09:00", "17:00"),
      false,
    );
    const toggledDays = notificationHelpers.toggleQuietHoursDay(
      ["everyday"],
      "sunday",
    );
    assert.equal(toggledDays.days.includes("sunday"), false);
    assert.equal(toggledDays.days.includes("monday"), true);
    const singleDayGuard = notificationHelpers.toggleQuietHoursDay(
      ["monday"],
      "monday",
    );
    assert.ok(singleDayGuard.blockedReason);

    // Load screen & test DND + Quiet Hours + Unmute + Back
    hookHarness.render(NotificationsSettingsScreen, { triggerFocus: true });
    await waitFor(
      () => notificationSettingsStore.getState().mutedItems.length === 2,
    );

    // Unmute user_priya via UI button
    const tree = hookHarness.render(NotificationsSettingsScreen);
    const unmutePriyaBtn = collectNodes(
      tree,
      (n) =>
        n.type === "Pressable" &&
        n.props?.accessibilityLabel === "Unmute Priya Sharma",
    )[0];
    assert.ok(unmutePriyaBtn);
    await unmutePriyaBtn.props.onPress();
    await waitFor(() => state.preferences.mutedConversations.length === 0);
    assert.equal(notificationSettingsStore.getState().mutedItems.length, 1);

    // Failed unmute rolls back muted item
    state.failNextUnmute = true;
    const unmuteEngBtn = collectNodes(
      hookHarness.render(NotificationsSettingsScreen),
      (n) =>
        n.type === "Pressable" &&
        n.props?.accessibilityLabel === "Unmute Engineering Core",
    )[0];
    unmuteEngBtn.props.onPress();
    await waitFor(() =>
      Boolean(notificationSettingsStore.getState().mutedError),
    );
    assert.equal(state.preferences.mutedGroups.length, 1);
    assert.equal(notificationSettingsStore.getState().mutedItems.length, 1);
    assert.ok(notificationSettingsStore.getState().mutedError);

    // Realtime Socket.IO preferences & settings sync
    notificationSocket._dispatchTestEvent("settings:notifications:updated", {
      settings: { soundEnabled: false },
    });
    notificationSocket._dispatchTestEvent(
      "settings:notifications:preferences:updated",
      { preferences: { dndEnabled: true } },
    );
    assert.equal(
      notificationSettingsStore.getState().settings.soundEnabled,
      false,
    );
    assert.equal(
      notificationSettingsStore.getState().preferences.dndEnabled,
      true,
    );

    // Save Quiet Hours overnight schedule via store
    const savedQuiet = await notificationSettingsStore.updatePreferences({
      quietHoursEnabled: true,
      quietHoursStart: "22:00",
      quietHoursEnd: "07:00",
      quietHoursDays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
      quietHoursTimezone: "Asia/Kolkata",
    });
    assert.equal(savedQuiet, true);
    assert.equal(state.preferences.quietHoursStart, "22:00");
    assert.equal(state.preferences.quietHoursEnd, "07:00");

    // Back navigation (stack + hardware back + direct reload fallback)
    const page = collectNodes(
      hookHarness.render(NotificationsSettingsScreen),
      (n) => n.type === "Page",
    )[0];
    canGoBackFlag = true;
    assert.equal(page.props.onBack(), true);
    assert.equal(routerCalls.back, 1);
    assert.equal(backHandlers[0](), true);
    assert.equal(routerCalls.back, 2);

    canGoBackFlag = false;
    assert.equal(page.props.onBack(), true);
    assert.equal(routerCalls.replace.at(-1), "/settings");

    // Native Android/iOS renders Desktop notifications visibly disabled (never a fake toggle)
    const desktopRow = collectNodes(
      hookHarness.render(NotificationsSettingsScreen),
      (n) =>
        n.type === "Switch" &&
        n.props?.accessibilityLabel === "Desktop notifications",
    )[0];
    assert.ok(desktopRow);
    assert.equal(desktopRow.props.disabled, true);
    assert.equal(desktopRow.props.value, false);
  });

  it("7. Enforces full API parity: push-subscription, mute/unmute, 403/422 errors, rapid concurrency, and logout -> login isolation", async () => {
    await notificationSettingsStore.loadSettings();

    // Mute and unmute a chat through the store (verifies POST & DELETE /settings/notifications/mute)
    assert.equal(
      await notificationSettingsStore.muteTarget("user_alex", "user"),
      true,
    );
    assert.ok(state.preferences.mutedConversations.includes("user_alex"));
    assert.ok(
      notificationSettingsStore
        .getState()
        .preferences.mutedConversations.includes("user_alex"),
    );

    assert.equal(
      await notificationSettingsStore.unmuteTarget("user_alex", "user"),
      true,
    );
    assert.equal(
      state.preferences.mutedConversations.includes("user_alex"),
      false,
    );

    // Web Push VAPID subscription lifecycle endpoints
    const subRes = await notificationsApi.savePushSubscription({
      endpoint: "https://push.example.com/sub/abc",
      keys: { p256dh: "key_p256dh", auth: "key_auth" },
      userAgent: "TestRunner",
    });
    assert.equal(subRes.success, true);
    assert.equal(state.pushSubscriptions.length, 1);

    const rmSubRes = await notificationsApi.removePushSubscription(
      "https://push.example.com/sub/abc",
    );
    assert.equal(rmSubRes.success, true);
    assert.equal(state.pushSubscriptions.length, 0);

    // HTTP 403 error rollback
    state.failNextStatus = {
      code: 403,
      body: { success: false, message: "Forbidden by policy" },
    };
    const ok403 = await notificationSettingsStore.updateCoreSetting(
      "soundEnabled",
      false,
    );
    assert.equal(ok403, false);
    assert.equal(
      notificationSettingsStore.getState().settings.soundEnabled,
      true,
    );
    assert.equal(
      notificationSettingsStore.getState().saveError,
      "Forbidden by policy",
    );

    // HTTP 422 validation error rollback
    state.failNextStatus = {
      code: 422,
      body: {
        success: false,
        errors: [{ message: "Invalid quiet hours window" }],
      },
    };
    const ok422 = await notificationSettingsStore.updatePreference(
      "quietHoursStart",
      "99:99",
    );
    assert.equal(ok422, false);
    assert.equal(
      notificationSettingsStore.getState().preferences.quietHoursStart,
      "22:00",
    );
    assert.equal(
      notificationSettingsStore.getState().saveError,
      "Invalid quiet hours window",
    );

    // Rapid concurrent toggles persist cleanly without overwriting sibling keys
    await Promise.all([
      notificationSettingsStore.updatePreference("messageReactions", false),
      notificationSettingsStore.updatePreference("messageReplies", false),
    ]);
    assert.equal(state.preferences.messageReactions, false);
    assert.equal(state.preferences.messageReplies, false);

    // Authenticated requests include Bearer token
    const patchCall = apiCalls.find(
      (c) =>
        c.method === "PATCH" &&
        c.path === "/api/v1/settings/notifications/preferences",
    );
    assert.ok(patchCall?.headers?.authorization?.startsWith("Bearer "));

    // Simulate user logout -> local/cached prefs wiped -> new user login loads clean server prefs
    await notificationSettingsStore.updateLocalPref("ringtone", "crisp_pulse");
    notificationSettingsStore.reset({ clearStorage: true });
    await waitTick(30);

    // New user session on server has different settings
    state.settings.soundEnabled = false;
    state.settings.soundVolume = 35;
    state.preferences.messagesGroup = false;
    await notificationSettingsStore.loadSettings();
    assert.equal(
      notificationSettingsStore.getState().settings.soundEnabled,
      false,
    );
    assert.equal(notificationSettingsStore.getState().settings.soundVolume, 35);
    assert.equal(
      notificationSettingsStore.getState().preferences.messagesGroup,
      false,
    );
    assert.equal(
      notificationSettingsStore.getState().localPrefs.ringtone,
      "default",
    );
  });
});
