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
const OUT_DIR = path.join(os.tmpdir(), `chatty-app-2fa-test-${process.pid}`);
const requireFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = requireFromApp("axios");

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
  let focusCleanups = [];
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

  const runFocusCleanups = () => {
    const cleanups = focusCleanups;
    focusCleanups = [];
    for (const fn of cleanups) {
      if (typeof fn === "function") fn();
    }
  };

  return {
    reactStub,
    reset() {
      runFocusCleanups();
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
    triggerBlur(Component) {
      runFocusCleanups();
      if (Component) return this.render(Component);
      return null;
    },
    triggerFocus(Component) {
      runFocusCleanups();
      return this.render(Component, { triggerFocus: true });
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
  if (node.props?.right) collectNodes(node.props.right, pred, out);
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
      node.props?.sub,
      node.props?.hint,
      node.props?.title,
      node.props?.subtitle,
      node.props?.text,
      node.props?.message,
      node.props?.error,
      textContent(node.props?.children),
      textContent(node.props?.right),
      textContent(node.props?.footer),
    ]
      .filter(Boolean)
      .join(" ");
  }
  return "";
};

const waitTick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

describe("Two-Factor Authentication (All 6 APIs + UI Flows)", () => {
  let server;
  let state;
  let calls = [];
  let tokenStorage;
  let authState;
  let authApi;
  let authMod;
  let twoFactorHelpers;
  let twoFactorStore;
  let SecurityScreen;
  let TwoFactorSetupScreen;
  let TwoFactorLoginScreen;
  let AdminMfaEnrollScreen;
  let RecoveryCodesScreen;
  let TwoFactorDisableScreen;
  let hookHarness;
  let routerCalls;
  let routeParams = {};
  let clipboardCopied = [];
  let backListeners = [];

  const triggerHardwareBack = () => {
    for (let i = backListeners.length - 1; i >= 0; i--) {
      if (backListeners[i]?.() === true) return true;
    }
    return false;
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
        path.join(APP_DIR, "src/lib/security/twoFactorHelpers.ts"),
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/api/auth.api.ts"),
        path.join(APP_DIR, "src/lib/security/twoFactorStore.ts"),
        path.join(APP_DIR, "src/components/security/TwoFactorQrCard.tsx"),
        path.join(APP_DIR, "src/components/security/RecoveryCodesPanel.tsx"),
        path.join(APP_DIR, "src/app/settings/security.tsx"),
        path.join(APP_DIR, "src/app/settings/two-factor-setup.tsx"),
        path.join(APP_DIR, "src/app/settings/two-factor-login.tsx"),
        path.join(APP_DIR, "src/app/settings/admin-mfa-enroll.tsx"),
        path.join(APP_DIR, "src/app/settings/recovery-codes.tsx"),
        path.join(APP_DIR, "src/app/settings/two-factor-disable.tsx"),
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
      calls.push({ method: req.method, path: url.pathname, body });

      const send = (status, payload) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      const isAuthed = () => {
        const auth = req.headers.authorization || "";
        return (
          state.validAccessToken &&
          auth.replace(/^Bearer\s+/i, "") === state.validAccessToken
        );
      };

      if (url.pathname === "/api/v1/auth/login" && req.method === "POST") {
        if (state.loginMode === "admin_mfa_enroll") {
          state.pendingSetupSecret = "JBSWY3DPEHPK3PXP";
          state.enrollmentToken = "enroll-tok-1";
          return send(200, {
            statusCode: 200,
            success: true,
            data: {
              mfaEnrollmentRequired: true,
              enrollmentToken: state.enrollmentToken,
              qrCodeDataUrl: "data:image/png;base64,iVBORw0KGgoAAA==",
              secret: state.pendingSetupSecret,
              accountType: "admin",
              nextStep: "ENROLL_MFA",
            },
          });
        }
        if (state.loginMode === "2fa_required") {
          state.challengeToken = "chal-tok-1";
          return send(200, {
            statusCode: 200,
            success: true,
            data: {
              twoFactorRequired: true,
              challengeToken: state.challengeToken,
              accountType: state.accountType,
              nextStep: "VERIFY_MFA",
            },
          });
        }
        state.validAccessToken = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999 });
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            id: "u1",
            email: body.email,
            accountType: state.accountType,
            twoFactorEnabled: false,
            token: {
              accessToken: state.validAccessToken,
              refreshToken: "ref-direct-1",
            },
          },
        });
      }

      if (url.pathname === "/api/v1/auth/2fa/verify-login" && req.method === "POST") {
        if (body.challengeToken !== state.challengeToken) {
          return send(401, {
            success: false,
            message: "Challenge expired or invalid. Please log in again.",
          });
        }
        if (body.useRecoveryCode) {
          const norm = String(body.code || "")
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, "");
          const idx = state.recoveryCodes.findIndex(
            (rc) => rc.replace(/[^A-Z0-9]/g, "") === norm,
          );
          if (idx === -1) {
            return send(401, { success: false, message: "Invalid recovery code." });
          }
          state.recoveryCodes.splice(idx, 1);
        } else if (body.code !== state.validOtp) {
          return send(401, {
            success: false,
            message: "Invalid or expired authenticator code.",
          });
        }
        state.validAccessToken = makeJwt({ id: "u1", sessionId: "s2", exp: 9999999999 });
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            id: "u1",
            twoFactorEnabled: true,
            accountType: state.accountType,
            token: {
              accessToken: state.validAccessToken,
              refreshToken: "ref-2fa-1",
            },
          },
        });
      }

      if (url.pathname === "/api/v1/auth/2fa/enroll-admin-mfa" && req.method === "POST") {
        if (body.enrollmentToken !== state.enrollmentToken) {
          return send(401, {
            success: false,
            message: "MFA enrollment session expired or invalid. Please log in again.",
          });
        }
        if (!state.pendingSetupSecret) {
          return send(400, {
            success: false,
            message: "No pending MFA enrollment found. Please initiate login again.",
          });
        }
        if (body.code !== state.validOtp) {
          return send(401, {
            success: false,
            message: "Invalid authenticator code. Check your clock and try again.",
          });
        }
        state.twoFactorEnabled = true;
        state.accountType = "admin";
        state.pendingSetupSecret = null;
        state.validAccessToken = makeJwt({ id: "a1", sessionId: "sa1", exp: 9999999999 });
        state.recoveryCodes = ["AAAAA-11111", "BBBBB-22222"];
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            id: "a1",
            accountType: "admin",
            twoFactorEnabled: true,
            recoveryCodes: [...state.recoveryCodes],
            token: {
              accessToken: state.validAccessToken,
              refreshToken: "ref-admin-1",
            },
          },
        });
      }

      if (url.pathname === "/api/v1/auth/refresh" && req.method === "POST") {
        if (!state.validRefreshToken || body.refreshToken !== state.validRefreshToken) {
          return send(401, { success: false, message: "Refresh token expired." });
        }
        state.validAccessToken = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999 });
        state.validRefreshToken = `ref-${++state.refreshSeq}`;
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            token: {
              accessToken: state.validAccessToken,
              refreshToken: state.validRefreshToken,
            },
          },
        });
      }

      if (!isAuthed()) {
        return send(401, { success: false, message: "Not authenticated." });
      }

      if (url.pathname === "/api/v1/auth/check" && req.method === "GET") {
        if (state.checkError) {
          return send(500, { success: false, message: "Status check failed" });
        }
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            id: "u1",
            accountType: state.accountType,
            loginAlerts: true,
            // Mirrors real backend quirk in auth.service.js:328 while account reflects DB truth
            twoFactorEnabled: false,
            account: {
              id: "u1",
              accountType: state.accountType,
              twoFactorEnabled: state.twoFactorEnabled,
            },
          },
        });
      }

      if (url.pathname === "/api/v1/auth/sessions" && req.method === "GET") {
        return send(200, { statusCode: 200, success: true, data: { sessions: [{ id: "s1", current: true }] } });
      }

      if (url.pathname === "/api/v1/auth/2fa/setup" && req.method === "POST") {
        if (state.setupFail) {
          return send(500, { success: false, message: "Setup service down" });
        }
        if (state.twoFactorEnabled) {
          return send(409, {
            success: false,
            message: "Two-step verification is already enabled.",
          });
        }
        state.setupSeq++;
        const rawSecrets = ["JBSWY3DPEHPK3PXP", "KRSXG5CTMVRXEZLU", "NBSWY3DPORPWK4TZ"];
        const secret = rawSecrets[(state.setupSeq - 1) % rawSecrets.length];
        state.pendingSetupSecret = secret;
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            qrCodeUrl: `data:image/png;base64,qr${state.setupSeq}==`,
            manualKey: secret.replace(/(.{4})/g, "$1 ").trim(),
          },
        });
      }

      if (url.pathname === "/api/v1/auth/2fa/enable" && req.method === "POST") {
        if (!state.pendingSetupSecret) {
          return send(400, {
            success: false,
            message: "No pending 2FA setup found. Start setup first.",
          });
        }
        if (body.code !== state.validOtp) {
          return send(401, {
            success: false,
            message: "Invalid or expired verification code.",
          });
        }
        state.enableSeq++;
        state.twoFactorEnabled = true;
        state.pendingSetupSecret = null;
        state.recoveryCodes =
          state.enableSeq === 1
            ? ["11111-AAAAA", "22222-BBBBB"]
            : ["33333-CCCCC", "44444-DDDDD"];
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            recoveryCodes: [...state.recoveryCodes],
            warning: "Save these recovery codes somewhere safe. They will not be shown again.",
          },
        });
      }

      if (url.pathname === "/api/v1/auth/2fa/disable" && req.method === "POST") {
        if (state.accountType === "admin") {
          return send(403, {
            success: false,
            message: "Administrators cannot disable mandatory two-factor authentication.",
          });
        }
        if (!state.twoFactorEnabled) {
          return send(409, {
            success: false,
            message: "Two-step verification is not enabled.",
          });
        }
        if (body.code !== state.validOtp) {
          return send(401, { success: false, message: "Invalid authenticator code." });
        }
        state.twoFactorEnabled = false;
        state.recoveryCodes = [];
        return send(200, { statusCode: 200, success: true, data: null });
      }

      if (url.pathname === "/api/v1/auth/2fa/recovery-codes/regenerate" && req.method === "POST") {
        if (!state.twoFactorEnabled) {
          return send(409, {
            success: false,
            message: "Two-step verification is not enabled.",
          });
        }
        if (body.code !== state.validOtp) {
          return send(401, { success: false, message: "Invalid authenticator code." });
        }
        state.recoveryCodes = ["99999-ZZZZZ", "88888-YYYYY"];
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            recoveryCodes: [...state.recoveryCodes],
            warning: "Your previous recovery codes have been invalidated. Save these new ones.",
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
          Platform: { OS: "ios" },
          Keyboard: { dismiss: () => {} },
          Share: { share: async () => ({ action: "sharedAction" }) },
          BackHandler: {
            addEventListener: (_event, cb) => {
              backListeners.push(cb);
              return {
                remove: () => {
                  backListeners = backListeners.filter((fn) => fn !== cb);
                },
              };
            },
          },
          ScrollView: NamedBox("ScrollView"),
          ActivityIndicator: NamedBox("ActivityIndicator"),
          Pressable: NamedBox("Pressable"),
          Image: NamedBox("Image"),
          View: NamedBox("View"),
          Clipboard: {
            setString: (val) => {
              clipboardCopied.push(val);
            },
          },
          StyleSheet: { create: (s) => s, hairlineWidth: 1 },
        };
      }
      if (request === "expo-device") {
        return {
          manufacturer: "Apple",
          modelName: "iPhone 15",
          osName: "iOS",
          osVersion: "18.1",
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
          useLocalSearchParams: () => routeParams,
          useRouter: () => ({
            replace: (to) => routerCalls.replace.push(to),
            push: (to) => routerCalls.push.push(to),
            navigate: (to) => routerCalls.navigate.push(to),
            back: () => routerCalls.back++,
          }),
        };
      }
      if (request === "expo-status-bar") {
        return { StatusBar: NamedBox("StatusBar") };
      }
      if (request === "react-native-safe-area-context") {
        return { SafeAreaView: NamedBox("SafeAreaView") };
      }
      if (request === "react-native-qrcode-svg") {
        return { __esModule: true, default: NamedBox("QRCode") };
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
            isDarkBg: false,
          }),
        };
      }
      if (request.endsWith("components/forms/AuthInput")) {
        return { __esModule: true, default: NamedBox("AuthInput") };
      }
      if (request.endsWith("components/common/AppAlert")) {
        return { __esModule: true, default: NamedBox("AppAlert") };
      }
      if (
        request.endsWith("settings/settings") ||
        request.endsWith("components/settings/settings")
      ) {
        return {
          ActionButton: NamedBox("ActionButton"),
          Banner: NamedBox("Banner"),
          Card: NamedBox("Card"),
          Gap: NamedBox("Gap"),
          HeaderPill: NamedBox("HeaderPill"),
          Hero: NamedBox("Hero"),
          IntroCard: NamedBox("IntroCard"),
          NavRow: NamedBox("NavRow"),
          OtpInput: NamedBox("OtpInput"),
          Page: NamedBox("Page"),
          ScreenHeader: NamedBox("ScreenHeader"),
          SectionTitle: NamedBox("SectionTitle"),
          Setting: NamedBox("Setting"),
          SettingsGroup: NamedBox("SettingsGroup"),
          StepProgress: NamedBox("StepProgress"),
          ToggleRow: NamedBox("ToggleRow"),
          DANGER: "#DC2626",
          SUCCESS: "#16A34A",
          WARN: "#D97706",
          useSettingsStyles: () => ({ safe: {}, content: {} }),
        };
      }
      return originalLoad.apply(this, arguments);
    };

    const reqOut = createRequire(import.meta.url);
    tokenStorage = reqOut(path.join(OUT_DIR, "lib/storage/tokenStorage.js")).tokenStorage;
    authState = reqOut(path.join(OUT_DIR, "lib/storage/authState.js")).authState;
    authMod = reqOut(path.join(OUT_DIR, "lib/api/auth.api.js"));
    authApi = authMod.authApi;
    twoFactorHelpers = reqOut(path.join(OUT_DIR, "lib/security/twoFactorHelpers.js"));
    twoFactorStore = reqOut(path.join(OUT_DIR, "lib/security/twoFactorStore.js")).twoFactorStore;
    SecurityScreen = reqOut(path.join(OUT_DIR, "app/settings/security.js")).default;
    TwoFactorSetupScreen = reqOut(path.join(OUT_DIR, "app/settings/two-factor-setup.js")).default;
    TwoFactorLoginScreen = reqOut(path.join(OUT_DIR, "app/settings/two-factor-login.js")).default;
    AdminMfaEnrollScreen = reqOut(path.join(OUT_DIR, "app/settings/admin-mfa-enroll.js")).default;
    RecoveryCodesScreen = reqOut(path.join(OUT_DIR, "app/settings/recovery-codes.js")).default;
    TwoFactorDisableScreen = reqOut(path.join(OUT_DIR, "app/settings/two-factor-disable.js")).default;
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    hookHarness.reset();
    calls = [];
    clipboardCopied = [];
    backListeners = [];
    routeParams = {};
    routerCalls = { replace: [], push: [], navigate: [], back: 0 };
    authMod.clearPendingAdminMfa();
    twoFactorStore.reset();
    await tokenStorage.clear();
    authState.set(false);
    state = {
      loginMode: "direct",
      accountType: "user",
      twoFactorEnabled: false,
      pendingSetupSecret: null,
      challengeToken: "chal-tok-1",
      enrollmentToken: "enroll-tok-1",
      validOtp: "123456",
      validAccessToken: null,
      validRefreshToken: null,
      recoveryCodes: [],
      setupSeq: 0,
      enableSeq: 0,
      refreshSeq: 0,
      setupFail: false,
      checkError: false,
    };
  });

  it("1-2. Setup + Enable 2FA: setup does NOT enable prematurely, supports copy key, handles invalid/expired setup, enables on valid OTP and shows recovery codes", async () => {
    state.validAccessToken = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999 });
    await tokenStorage.setTokens({ accessToken: state.validAccessToken, refreshToken: "r1" });
    authState.set(true);

    // Failure case on setup
    state.setupFail = true;
    hookHarness.render(TwoFactorSetupScreen);
    let startBtn = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Start setup",
    )[0];
    await startBtn.props.onPress();
    await waitTick();
    assert.ok(textContent(hookHarness.render(TwoFactorSetupScreen)).includes("Setup service down"));
    assert.equal(state.twoFactorEnabled, false);

    // Success case on setup
    state.setupFail = false;
    startBtn = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Start setup",
    )[0];
    await startBtn.props.onPress();
    await waitTick();
    const step2Tree = hookHarness.render(TwoFactorSetupScreen);
    const step2Txt = textContent(step2Tree);
    assert.ok(step2Txt.includes("JBSW Y3DP EHPK 3PXP"));
    assert.equal(state.twoFactorEnabled, false, "Setup must not enable 2FA");

    // Copy manual setup key
    const copyKeyBtn = collectNodes(
      step2Tree,
      (n) => n.type === "Pressable" && n.props?.accessibilityLabel === "Copy setup key",
    )[0];
    assert.ok(copyKeyBtn);
    await copyKeyBtn.props.onPress();
    assert.equal(clipboardCopied.at(-1), "JBSWY3DPEHPK3PXP");

    // Invalid OTP on /auth/2fa/enable
    const otpInput = collectNodes(step2Tree, (n) => n.type === "OtpInput")[0];
    otpInput.props.onChange("000000");
    await waitTick();
    let enableBtn = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Enable two-factor",
    )[0];
    await enableBtn.props.onPress();
    await waitTick();
    assert.ok(textContent(hookHarness.render(TwoFactorSetupScreen)).includes("Invalid or expired verification code."));
    assert.equal(state.twoFactorEnabled, false);

    // Expired pending setup -> Restart setup button appears
    state.pendingSetupSecret = null;
    enableBtn = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Enable two-factor",
    )[0];
    await enableBtn.props.onPress();
    await waitTick();
    const expiredTree = hookHarness.render(TwoFactorSetupScreen);
    const restartBtn = collectNodes(
      expiredTree,
      (n) => n.type === "ActionButton" && n.props?.label === "Restart setup",
    )[0];
    assert.ok(restartBtn);
    await restartBtn.props.onPress();
    await waitTick();

    // Valid OTP enables 2FA and advances to Step 3 recovery codes
    const freshOtp = collectNodes(hookHarness.render(TwoFactorSetupScreen), (n) => n.type === "OtpInput")[0];
    freshOtp.props.onChange("123456");
    await waitTick();
    enableBtn = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Enable two-factor",
    )[0];
    await enableBtn.props.onPress();
    await waitTick();

    assert.equal(state.twoFactorEnabled, true);
    const step3Tree = hookHarness.render(TwoFactorSetupScreen);
    const step3Txt = textContent(step3Tree);
    assert.ok(step3Txt.includes("11111-AAAAA"));
    assert.ok(step3Txt.includes("22222-BBBBB"));

    // Copy recovery codes
    const copyCodesBtn = collectNodes(
      step3Tree,
      (n) => n.type === "Pressable" && n.props?.accessibilityLabel === "Copy all recovery codes",
    )[0];
    assert.ok(copyCodesBtn);
    await copyCodesBtn.props.onPress();
    assert.equal(clipboardCopied.at(-1), "11111-AAAAA\n22222-BBBBB");
  });

  it("3. Normal + 2FA login: direct login works; 2FA login does NOT authenticate early, supports invalid/valid OTP and single-use recovery code", async () => {
    // 1) Normal login without 2FA
    state.loginMode = "direct";
    await authApi.login({ email: "user@test.com", password: "Password123!" });
    assert.equal(authState.get(), true);
    assert.ok(await tokenStorage.get());

    // 2) Login requiring 2FA must NOT authenticate prematurely
    await tokenStorage.clear();
    authState.set(false);
    state.loginMode = "2fa_required";
    state.twoFactorEnabled = true;
    state.recoveryCodes = ["AAAAA-11111"];
    const challengeRes = await authApi.login({ email: "user@test.com", password: "Password123!" });
    const challengeToken = authMod.getChallengeToken(challengeRes);
    assert.equal(challengeToken, "chal-tok-1");
    assert.equal(authState.get(), false, "Must remain unauthenticated until 2FA code verified");
    assert.equal(await tokenStorage.get(), null);

    // Invalid OTP on TwoFactorLoginScreen
    routeParams = { challengeToken };
    let otp = collectNodes(hookHarness.render(TwoFactorLoginScreen), (n) => n.type === "OtpInput")[0];
    otp.props.onChange("999999");
    await waitTick();
    let verifyBtn = collectNodes(
      hookHarness.render(TwoFactorLoginScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Verify and sign in",
    )[0];
    await verifyBtn.props.onPress();
    await waitTick();
    assert.equal(authState.get(), false);
    assert.ok(textContent(hookHarness.render(TwoFactorLoginScreen)).includes("Invalid or expired authenticator code."));

    // Switch to recovery code mode and sign in with single-use recovery code
    const switchBtn = collectNodes(
      hookHarness.render(TwoFactorLoginScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Use a recovery code instead",
    )[0];
    switchBtn.props.onPress();
    await waitTick();
    const rcInput = collectNodes(hookHarness.render(TwoFactorLoginScreen), (n) => n.type === "AuthInput")[0];
    rcInput.props.onChangeText("aaaaa-11111");
    await waitTick();
    verifyBtn = collectNodes(
      hookHarness.render(TwoFactorLoginScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Verify and sign in",
    )[0];
    await verifyBtn.props.onPress();
    await waitTick();

    assert.equal(authState.get(), true);
    assert.ok(await tokenStorage.get());
    assert.ok(routerCalls.replace.includes("/chats"));
    assert.equal(state.recoveryCodes.length, 0, "Used recovery code consumed");

    // Attempting same recovery code again must fail 401
    await assert.rejects(
      () => authApi.verify2FALogin({ challengeToken, code: "AAAAA-11111", useRecoveryCode: true }),
      (err) => err?.response?.status === 401,
    );
  });

  it("4. Admin Mandatory MFA Enrollment: detects enrollment required without premature auth, shows QR + no skip option, completes enrollment cleanly", async () => {
    state.loginMode = "admin_mfa_enroll";
    state.accountType = "admin";
    const loginRes = await authApi.login({ email: "admin@test.com", password: "Password123!" });
    const enrollment = authMod.getAdminMfaEnrollment(loginRes);
    assert.equal(enrollment.enrollmentToken, "enroll-tok-1");
    assert.equal(authState.get(), false);

    // Simulate route navigation WITHOUT secret in params
    routeParams = { enrollmentToken: enrollment.enrollmentToken };
    const enrollTree = hookHarness.render(AdminMfaEnrollScreen);
    const enrollTxt = textContent(enrollTree);
    assert.ok(enrollTxt.includes("JBSW Y3DP EHPK 3PXP"), `enrollTxt was: ${enrollTxt}`);
    assert.equal(
      collectNodes(
        enrollTree,
        (n) =>
          (n.type === "ActionButton" || n.type === "Pressable") &&
          /skip/i.test(textContent(n)),
      ).length,
      0,
      "Mandatory enrollment must not have a Skip button",
    );

    const otp = collectNodes(enrollTree, (n) => n.type === "OtpInput")[0];
    otp.props.onChange("123456");
    await waitTick();

    const finishBtn = collectNodes(
      hookHarness.render(AdminMfaEnrollScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Verify & finish",
    )[0];
    await finishBtn.props.onPress();
    await waitTick();

    assert.equal(authState.get(), true);
    assert.equal(authMod.getPendingAdminMfa(), null);
    assert.ok(await tokenStorage.get());

    const step2Txt = textContent(hookHarness.render(AdminMfaEnrollScreen));
    assert.ok(step2Txt.includes("AAAAA-11111"));

    const contBtn = collectNodes(
      hookHarness.render(AdminMfaEnrollScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Continue",
    )[0];
    contBtn.props.onPress();
    await waitTick();
    const alert = collectNodes(hookHarness.render(AdminMfaEnrollScreen), (n) => n.type === "AppAlert")[0];
    assert.equal(alert.props.visible, true);
    alert.props.buttons[0].onPress();
    assert.ok(routerCalls.replace.includes("/chats"));
  });

  it("5-6. Disable 2FA & Regenerate Recovery Codes: both require confirmation dialog, reject invalid OTP, update state only after backend success", async () => {
    state.validAccessToken = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999 });
    state.twoFactorEnabled = true;
    state.recoveryCodes = ["11111-AAAAA"];
    await tokenStorage.setTokens({ accessToken: state.validAccessToken, refreshToken: "r1" });
    authState.set(true);

    // 1) Security screen shows real backend status
    hookHarness.render(SecurityScreen, { triggerFocus: true });
    await waitTick();
    assert.ok(textContent(hookHarness.render(SecurityScreen)).includes("2FA on"));

    // 2) Recovery codes screen requires confirmation before POST /auth/2fa/recovery-codes/regenerate
    hookHarness.reset();
    hookHarness.render(RecoveryCodesScreen, { triggerFocus: true });
    await waitTick();
    let rcOtp = collectNodes(hookHarness.render(RecoveryCodesScreen), (n) => n.type === "OtpInput")[0];
    rcOtp.props.onChange("000000");
    await waitTick();
    let regenBtn = collectNodes(
      hookHarness.render(RecoveryCodesScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Regenerate codes",
    )[0];
    regenBtn.props.onPress();
    await waitTick();

    let regenAlert = collectNodes(
      hookHarness.render(RecoveryCodesScreen),
      (n) => n.type === "AppAlert" && n.props?.title === "Invalidate old recovery codes?",
    )[0];
    assert.equal(regenAlert.props.visible, true);
    await regenAlert.props.buttons[0].onPress();
    await waitTick();
    assert.ok(textContent(hookHarness.render(RecoveryCodesScreen)).includes("Invalid authenticator code."));
    assert.deepEqual(state.recoveryCodes, ["11111-AAAAA"]);

    // Valid OTP regenerates codes
    rcOtp = collectNodes(hookHarness.render(RecoveryCodesScreen), (n) => n.type === "OtpInput")[0];
    rcOtp.props.onChange("123456");
    await waitTick();
    regenBtn = collectNodes(
      hookHarness.render(RecoveryCodesScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Regenerate codes",
    )[0];
    regenBtn.props.onPress();
    await waitTick();
    regenAlert = collectNodes(
      hookHarness.render(RecoveryCodesScreen),
      (n) => n.type === "AppAlert" && n.props?.title === "Invalidate old recovery codes?",
    )[0];
    await regenAlert.props.buttons[0].onPress();
    await waitTick();
    const newCodesTxt = textContent(hookHarness.render(RecoveryCodesScreen));
    assert.ok(newCodesTxt.includes("99999-ZZZZZ"));
    assert.ok(newCodesTxt.includes("88888-YYYYY"));
    assert.ok(!newCodesTxt.includes("11111-AAAAA"));

    // 3) Disable 2FA requires confirmation before POST /auth/2fa/disable & preserves login session
    hookHarness.reset();
    let disOtp = collectNodes(hookHarness.render(TwoFactorDisableScreen), (n) => n.type === "OtpInput")[0];
    disOtp.props.onChange("000000");
    await waitTick();
    let turnOffBtn = collectNodes(
      hookHarness.render(TwoFactorDisableScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Turn off",
    )[0];
    turnOffBtn.props.onPress();
    await waitTick();
    let disableConfirm = collectNodes(
      hookHarness.render(TwoFactorDisableScreen),
      (n) => n.type === "AppAlert" && n.props?.title === "Disable two-factor authentication?",
    )[0];
    assert.equal(disableConfirm.props.visible, true);
    await disableConfirm.props.buttons[0].onPress();
    await waitTick();
    assert.equal(state.twoFactorEnabled, true, "Invalid OTP must not disable 2FA");
    assert.ok(textContent(hookHarness.render(TwoFactorDisableScreen)).includes("Invalid authenticator code."));

    // Valid OTP disables 2FA cleanly
    disOtp = collectNodes(hookHarness.render(TwoFactorDisableScreen), (n) => n.type === "OtpInput")[0];
    disOtp.props.onChange("123456");
    await waitTick();
    turnOffBtn = collectNodes(
      hookHarness.render(TwoFactorDisableScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Turn off",
    )[0];
    turnOffBtn.props.onPress();
    await waitTick();
    disableConfirm = collectNodes(
      hookHarness.render(TwoFactorDisableScreen),
      (n) => n.type === "AppAlert" && n.props?.title === "Disable two-factor authentication?",
    )[0];
    await disableConfirm.props.buttons[0].onPress();
    await waitTick();
    assert.equal(state.twoFactorEnabled, false);
    assert.equal(authState.get(), true, "Session stays active after disabling 2FA");
  });

  it("7. Setup Navigation, Recovery Codes & Back Button Regression Suite (iOS + Android + <Tabs> persistence + Error/401)", async () => {
    state.validAccessToken = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999 });
    await tokenStorage.setTokens({ accessToken: state.validAccessToken, refreshToken: "r1" });
    authState.set(true);

    // 1. Open 2FA Settings when 2FA is disabled
    hookHarness.render(SecurityScreen, { triggerFocus: true });
    await waitTick();
    const secDisabledTxt = textContent(hookHarness.render(SecurityScreen));
    assert.ok(secDisabledTxt.includes("2FA off"));
    assert.ok(secDisabledTxt.includes("Turn on"));

    // Simulate navigating away from Security tab and opening TwoFactorSetup (disabled)
    hookHarness.reset();
    const step1Tree = hookHarness.render(TwoFactorSetupScreen, { triggerFocus: true });
    await waitTick();
    const step1Txt = textContent(step1Tree);
    assert.ok(step1Txt.includes("Step 1 of 3"), `Expected Step 1, got: ${step1Txt}`);
    assert.ok(!step1Txt.includes("Step 3 of 3"), "Must NOT open Step 3 on entry");
    assert.equal(
      collectNodes(step1Tree, (n) => n.type === "RecoveryCodesPanel").length,
      0,
      "Must NOT open Recovery Codes panel on entry",
    );

    // 2. Start setup -> lands on Step 2 (Scan & Verify), NOT Step 3 Recovery Codes
    const startBtn = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Start setup",
    )[0];
    await startBtn.props.onPress();
    await waitTick();

    const step2Tree = hookHarness.render(TwoFactorSetupScreen);
    const step2Txt = textContent(step2Tree);
    assert.ok(step2Txt.includes("Step 2 of 3"), `Expected Step 2, got: ${step2Txt}`);
    assert.ok(step2Txt.includes("JBSW Y3DP EHPK 3PXP"));
    assert.ok(!step2Txt.includes("11111-AAAAA"), "Recovery codes must NOT show before OTP verification");
    assert.equal(
      calls.filter((c) => c.path === "/api/v1/auth/2fa/setup").length,
      1,
      "Setup API called exactly once",
    );

    // 3. Android hardware Back from Step 2 -> returns cleanly to Step 1 without losing QR/key or leaving setup
    const handledStep2Back = triggerHardwareBack();
    assert.equal(handledStep2Back, true);
    await waitTick();
    assert.equal(routerCalls.replace.length, 0, "Back from Step 2 stays on Step 1");
    const backToStep1Txt = textContent(hookHarness.render(TwoFactorSetupScreen));
    assert.ok(backToStep1Txt.includes("Step 1 of 3"));
    assert.ok(backToStep1Txt.includes("Continue setup"), "Prepared QR/key preserved across Back to Step 1");

    // 4. Navigate forward again from Step 1 -> opens Step 2 WITHOUT repeating setup API
    const continueBtn = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Continue setup",
    )[0];
    await continueBtn.props.onPress();
    await waitTick();
    assert.equal(
      calls.filter((c) => c.path === "/api/v1/auth/2fa/setup").length,
      1,
      "Continuing setup must NOT repeat POST /auth/2fa/setup",
    );

    // Also test iOS / header onBack from Step 2 -> Step 1 -> forward again without extra setup API call
    const step2Page = collectNodes(hookHarness.render(TwoFactorSetupScreen), (n) => n.type === "Page")[0];
    step2Page.props.onBack();
    await waitTick();
    const contBtn2 = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Continue setup",
    )[0];
    await contBtn2.props.onPress();
    await waitTick();
    assert.equal(calls.filter((c) => c.path === "/api/v1/auth/2fa/setup").length, 1);

    // 5. Invalid OTP fails cleanly without enabling 2FA
    const otpInput = collectNodes(hookHarness.render(TwoFactorSetupScreen), (n) => n.type === "OtpInput")[0];
    otpInput.props.onChange("000000");
    await waitTick();
    let enableBtn = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Enable two-factor",
    )[0];
    await enableBtn.props.onPress();
    await waitTick();
    assert.equal(state.twoFactorEnabled, false);
    assert.ok(textContent(hookHarness.render(TwoFactorSetupScreen)).includes("Step 2 of 3"));

    // 6. Valid OTP -> Step 3 Recovery Codes (backend-generated codes displayed)
    const otpValid = collectNodes(hookHarness.render(TwoFactorSetupScreen), (n) => n.type === "OtpInput")[0];
    otpValid.props.onChange("123456");
    await waitTick();
    enableBtn = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Enable two-factor",
    )[0];
    await enableBtn.props.onPress();
    await waitTick();

    const step3Tree = hookHarness.render(TwoFactorSetupScreen);
    const step3Txt = textContent(step3Tree);
    assert.ok(step3Txt.includes("Step 3 of 3"));
    assert.ok(step3Txt.includes("11111-AAAAA"));
    assert.ok(step3Txt.includes("22222-BBBBB"));

    // 7. Press Back from Step 3 (iOS/header onBack & Android BackHandler) -> returns to /settings/security without calling setup or regenerate
    const regenBeforeBack = calls.filter((c) => c.path === "/api/v1/auth/2fa/recovery-codes/regenerate").length;
    assert.equal(regenBeforeBack, 0);
    const step3Page = collectNodes(step3Tree, (n) => n.type === "Page")[0];
    step3Page.props.onBack();
    await waitTick();
    assert.equal(routerCalls.replace.at(-1), "/settings/security");

    // 8. Simulate Expo Router <Tabs> keeping TwoFactorSetup mounted across blur -> focus reopen
    // Even if user leaves Step 3 via tab switch / navigation, re-focusing MUST NOT show stale Step 3 Recovery Codes!
    hookHarness.triggerBlur(TwoFactorSetupScreen);
    hookHarness.render(TwoFactorSetupScreen, { triggerFocus: true });
    await waitTick();
    const reopenedSetupTxt = textContent(hookHarness.render(TwoFactorSetupScreen));
    assert.ok(!reopenedSetupTxt.includes("Step 3 of 3"), "Blur cleanup must clear stale Step 3");
    assert.ok(!reopenedSetupTxt.includes("11111-AAAAA"), "Blur cleanup must scrub previous recovery codes");
    assert.ok(reopenedSetupTxt.includes("Two-step verification is already enabled."));

    // 9. Reopen Security screen -> confirms actual enabled status & clean Back to /settings
    hookHarness.reset();
    backListeners = [];
    routerCalls.replace = [];
    hookHarness.render(SecurityScreen, { triggerFocus: true });
    await waitTick();
    const secEnabledTxt = textContent(hookHarness.render(SecurityScreen));
    assert.ok(secEnabledTxt.includes("2FA on"));
    assert.ok(secEnabledTxt.includes("Recovery codes"));
    assert.ok(secEnabledTxt.includes("Turn off two-factor"));

    // Back from Security goes to /settings cleanly
    const secHeader = collectNodes(hookHarness.render(SecurityScreen), (n) => n.type === "ScreenHeader")[0];
    secHeader.props.onBack();
    assert.equal(routerCalls.replace.at(-1), "/settings");
    assert.equal(triggerHardwareBack(), true);
    assert.equal(routerCalls.replace.at(-1), "/settings");

    // 10. Open Recovery Codes screen when 2FA enabled -> does NOT auto-regenerate or call /auth/2fa/setup
    hookHarness.reset();
    backListeners = [];
    routerCalls.replace = [];
    const setupCallsBeforeRc = calls.filter((c) => c.path === "/api/v1/auth/2fa/setup").length;
    hookHarness.render(RecoveryCodesScreen, { triggerFocus: true });
    await waitTick();
    assert.equal(calls.filter((c) => c.path === "/api/v1/auth/2fa/recovery-codes/regenerate").length, 0);
    assert.equal(calls.filter((c) => c.path === "/api/v1/auth/2fa/setup").length, setupCallsBeforeRc);

    // Header iOS Back AND Android hardware Back from Recovery Codes return directly to /settings/security
    const rcPage = collectNodes(hookHarness.render(RecoveryCodesScreen), (n) => n.type === "Page")[0];
    rcPage.props.onBack();
    assert.equal(routerCalls.replace.at(-1), "/settings/security");

    // Re-focus Recovery Codes (navigate forward again without repeating setup) -> regenerate explicitly
    hookHarness.triggerFocus(RecoveryCodesScreen);
    await waitTick();
    const rcOtp = collectNodes(hookHarness.render(RecoveryCodesScreen), (n) => n.type === "OtpInput")[0];
    rcOtp.props.onChange("123456");
    await waitTick();
    const regenBtn = collectNodes(
      hookHarness.render(RecoveryCodesScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Regenerate codes",
    )[0];
    regenBtn.props.onPress();
    await waitTick();
    const regenAlert = collectNodes(
      hookHarness.render(RecoveryCodesScreen),
      (n) => n.type === "AppAlert" && n.props?.title === "Invalidate old recovery codes?",
    )[0];
    // Test Android Back dismisses confirmation modal first instead of navigating away unexpectedly
    assert.equal(regenAlert.props.visible, true);
    assert.equal(triggerHardwareBack(), true);
    await waitTick();
    assert.equal(
      collectNodes(hookHarness.render(RecoveryCodesScreen), (n) => n.type === "AppAlert")[0].props.visible,
      false,
    );

    // Explicit confirm -> regenerates codes, then Android Back returns cleanly to /settings/security
    regenBtn.props.onPress();
    await waitTick();
    await collectNodes(hookHarness.render(RecoveryCodesScreen), (n) => n.type === "AppAlert")[0].props.buttons[0].onPress();
    await waitTick();
    assert.ok(textContent(hookHarness.render(RecoveryCodesScreen)).includes("99999-ZZZZZ"));
    assert.equal(calls.filter((c) => c.path === "/api/v1/auth/2fa/recovery-codes/regenerate").length, 1);

    // Navigating away (blur) & returning scrubs previously displayed backup codes
    hookHarness.triggerBlur(RecoveryCodesScreen);
    hookHarness.triggerFocus(RecoveryCodesScreen);
    await waitTick();
    assert.ok(!textContent(hookHarness.render(RecoveryCodesScreen)).includes("99999-ZZZZZ"));

    // Android hardware Back from Recovery Codes goes directly to /settings/security
    routerCalls.replace = [];
    assert.equal(triggerHardwareBack(), true);
    assert.equal(routerCalls.replace.at(-1), "/settings/security");

    // 11. API failure & Retry + 401 expired session handling on RecoveryCodes
    hookHarness.reset();
    twoFactorStore.reset();
    state.checkError = true;
    hookHarness.render(RecoveryCodesScreen, { triggerFocus: true });
    await waitTick();
    const errTree = hookHarness.render(RecoveryCodesScreen);
    assert.ok(textContent(errTree).includes("Could not refresh your two-factor status from the server."));
    state.checkError = false;
    const retryBtn = collectNodes(errTree, (n) => n.type === "ActionButton" && n.props?.label === "Retry")[0];
    await retryBtn.props.onPress();
    await waitTick();
    assert.ok(textContent(hookHarness.render(RecoveryCodesScreen)).includes("Regenerate codes"));

    // Expired session -> /auth/2fa/setup returns 401 cleanly
    state.validAccessToken = "expired-token";
    state.twoFactorEnabled = false;
    await assert.rejects(
      () => authApi.setup2FA(),
      (err) => err?.response?.status === 401,
    );
  });

  it("8. Enable -> Disable -> Re-Enable full lifecycle: fresh QR on re-enable, status refetch confirmation, state cleanup, and silent refresh", async () => {
    state.validAccessToken = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999 });
    state.validRefreshToken = "ref-init";
    await tokenStorage.setTokens({
      accessToken: state.validAccessToken,
      refreshToken: state.validRefreshToken,
    });
    authState.set(true);

    // --- A. First Enrollment ---
    hookHarness.render(SecurityScreen, { triggerFocus: true });
    await waitTick();
    assert.equal(twoFactorStore.getState().twoFactorEnabled, false);
    assert.equal(twoFactorStore.getState().phase, "disabled");

    hookHarness.reset();
    hookHarness.render(TwoFactorSetupScreen, { triggerFocus: true });
    await waitTick();
    const start1 = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Start setup",
    )[0];
    await start1.props.onPress();
    await waitTick();

    const firstKey = twoFactorStore.getState().manualKey;
    const firstQr = twoFactorStore.getState().qrCodeUrl;
    assert.equal(firstKey, "JBSW Y3DP EHPK 3PXP");
    assert.equal(twoFactorStore.getState().phase, "authenticator_ready");
    assert.equal(twoFactorStore.getState().recoveryCodes.length, 0);

    // Enable with valid OTP -> must refetch GET /auth/check to confirm backend enabled
    const checksBeforeEnable = calls.filter((c) => c.path === "/api/v1/auth/check").length;
    const otp1 = collectNodes(hookHarness.render(TwoFactorSetupScreen), (n) => n.type === "OtpInput")[0];
    otp1.props.onChange("123456");
    await waitTick();
    const enableBtn1 = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Enable two-factor",
    )[0];
    await enableBtn1.props.onPress();
    await waitTick();

    const checksAfterEnable = calls.filter((c) => c.path === "/api/v1/auth/check").length;
    assert.equal(checksAfterEnable, checksBeforeEnable + 1, "confirmEnable must refetch /auth/check");
    assert.equal(twoFactorStore.getState().twoFactorEnabled, true);
    assert.equal(twoFactorStore.getState().phase, "recovery_codes_shown");
    assert.deepEqual(twoFactorStore.getState().recoveryCodes, ["11111-AAAAA", "22222-BBBBB"]);

    // Acknowledge clears recovery codes cleanly with zero enable side effects
    const saveBtn1 = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "I've saved them",
    )[0];
    saveBtn1.props.onPress();
    await waitTick();
    const doneAlert1 = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "AppAlert" && n.props?.title === "Two-factor enabled",
    )[0];
    doneAlert1.props.buttons[0].onPress();
    await waitTick();
    assert.equal(twoFactorStore.getState().recoveryCodes.length, 0);
    assert.equal(twoFactorStore.getState().phase, "enabled");

    // --- B. Disable 2FA ---
    hookHarness.reset();
    hookHarness.render(TwoFactorDisableScreen, { triggerFocus: true });
    await waitTick();
    const disOtp = collectNodes(hookHarness.render(TwoFactorDisableScreen), (n) => n.type === "OtpInput")[0];
    disOtp.props.onChange("123456");
    await waitTick();
    const turnOffBtn = collectNodes(
      hookHarness.render(TwoFactorDisableScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Turn off",
    )[0];
    turnOffBtn.props.onPress();
    await waitTick();
    const checksBeforeDisable = calls.filter((c) => c.path === "/api/v1/auth/check").length;
    await collectNodes(
      hookHarness.render(TwoFactorDisableScreen),
      (n) => n.type === "AppAlert" && n.props?.title === "Disable two-factor authentication?",
    )[0].props.buttons[0].onPress();
    await waitTick();

    const checksAfterDisable = calls.filter((c) => c.path === "/api/v1/auth/check").length;
    assert.equal(checksAfterDisable, checksBeforeDisable + 1, "confirmDisable must refetch /auth/check");
    assert.equal(state.twoFactorEnabled, false);
    assert.equal(twoFactorStore.getState().twoFactorEnabled, false);
    assert.equal(twoFactorStore.getState().phase, "disabled");
    assert.equal(twoFactorStore.getState().manualKey, "");
    assert.equal(twoFactorStore.getState().qrCodeUrl, undefined);
    assert.equal(twoFactorStore.getState().recoveryCodes.length, 0);
    assert.equal(authState.get(), true, "Disabling 2FA preserves logged-in session");

    // Finish disable alert -> return to Security showing disabled
    collectNodes(
      hookHarness.render(TwoFactorDisableScreen),
      (n) => n.type === "AppAlert" && n.props?.title === "Two-factor turned off",
    )[0].props.buttons[0].onPress();
    await waitTick();
    hookHarness.reset();
    hookHarness.render(SecurityScreen, { triggerFocus: true });
    await waitTick();
    assert.ok(textContent(hookHarness.render(SecurityScreen)).includes("2FA off"));

    // --- C. Re-Enable 2FA -> must NOT jump to Recovery Codes; must fetch FRESH QR + secret ---
    hookHarness.reset();
    const reSetupEntryTree = hookHarness.render(TwoFactorSetupScreen, { triggerFocus: true });
    await waitTick();
    const reEntryTxt = textContent(hookHarness.render(TwoFactorSetupScreen));
    assert.ok(reEntryTxt.includes("Step 1 of 3"), `Expected Step 1 on re-enable, got: ${reEntryTxt}`);
    assert.equal(collectNodes(reSetupEntryTree, (n) => n.type === "RecoveryCodesPanel").length, 0);

    // Also verify silent access-token refresh works on authenticated /auth/2fa/setup
    state.validAccessToken = makeJwt({ id: "u1", sessionId: "s1", exp: 9999999999, expired: true });
    await tokenStorage.setTokens({
      accessToken: "stale-access-tok",
      refreshToken: state.validRefreshToken,
    });

    const start2 = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Start setup",
    )[0];
    // Rapid duplicate start taps should only call /auth/2fa/setup once
    await Promise.all([start2.props.onPress(), start2.props.onPress()]);
    await waitTick();

    assert.ok(calls.some((c) => c.path === "/api/v1/auth/refresh"), "Expired token silently refreshed on /auth/2fa/setup");
    const step2ReTree = hookHarness.render(TwoFactorSetupScreen);
    const step2ReTxt = textContent(step2ReTree);
    assert.ok(step2ReTxt.includes("Step 2 of 3"), "Re-enable must open QR/OTP Step 2");
    assert.equal(collectNodes(step2ReTree, (n) => n.type === "RecoveryCodesPanel").length, 0);

    const secondKey = twoFactorStore.getState().manualKey;
    const secondQr = twoFactorStore.getState().qrCodeUrl;
    assert.equal(secondKey, "KRSX G5CT MVRX EZLU");
    assert.notEqual(secondKey, firstKey, "Re-enable must obtain a fresh TOTP secret");
    assert.notEqual(secondQr, firstQr, "Re-enable must obtain a fresh QR code");

    // Verify OTP -> backend confirms enabled -> shows brand-new 2nd-enrollment recovery codes
    const otp2 = collectNodes(step2ReTree, (n) => n.type === "OtpInput")[0];
    otp2.props.onChange("123456");
    await waitTick();
    const enableBtn2 = collectNodes(
      hookHarness.render(TwoFactorSetupScreen),
      (n) => n.type === "ActionButton" && n.props?.label === "Enable two-factor",
    )[0];
    await enableBtn2.props.onPress();
    await waitTick();

    assert.equal(twoFactorStore.getState().twoFactorEnabled, true);
    assert.equal(twoFactorStore.getState().phase, "recovery_codes_shown");
    assert.deepEqual(twoFactorStore.getState().recoveryCodes, ["33333-CCCCC", "44444-DDDDD"]);
    const step3ReTxt = textContent(hookHarness.render(TwoFactorSetupScreen));
    assert.ok(step3ReTxt.includes("33333-CCCCC"));
    assert.ok(!step3ReTxt.includes("11111-AAAAA"), "Old enrollment codes must never appear on re-enable");
  });
});
