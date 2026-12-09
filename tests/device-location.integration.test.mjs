import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-app-device-loc-test-${process.pid}`);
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
          for (const fc of focusCallbacks) fc();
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

describe("Frontend Device Metadata & Session Location Rendering", () => {
  let server;
  let calls = [];
  let mockSessions = [];
  let tokenStorage;
  let authState;
  let authApi;
  let deviceInfoMod;
  let sessionHelpersMod;
  let sessionCardMod;
  let SessionsComponent;
  let hookHarness;
  let platformState;
  let expoDeviceState;
  let expoConstantsState;
  let validAccessToken;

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
        path.join(APP_DIR, "src/lib/sessions/sessionHelpers.ts"),
        path.join(APP_DIR, "src/components/sessions/SecurityOverviewCard.tsx"),
        path.join(APP_DIR, "src/components/sessions/SessionCard.tsx"),
        path.join(APP_DIR, "src/components/sessions/SessionSkeletons.tsx"),
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/api/auth.api.ts"),
        path.join(APP_DIR, "src/app/settings/sessions.tsx"),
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

      calls.push({ method: req.method, path: url.pathname, body, rawBody });

      const send = (status, payload) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      if (
        url.pathname === "/api/v1/auth/login" ||
        url.pathname === "/api/v1/auth/register" ||
        url.pathname === "/api/v1/auth/2fa/verify-login" ||
        url.pathname === "/api/v1/auth/2fa/enroll-admin-mfa"
      ) {
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            user: { id: "user1", email: "user@test.com" },
            token: {
              accessToken: validAccessToken,
              refreshToken: "refresh-1",
            },
          },
        });
      }

      if (url.pathname === "/api/v1/auth/sessions" && req.method === "GET") {
        return send(200, {
          statusCode: 200,
          success: true,
          data: { sessions: mockSessions },
        });
      }

      return send(404, { success: false, message: "Not found" });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${addr.port}/api/v1`;

    platformState = { OS: "android", isPad: false };
    expoDeviceState = {
      manufacturer: "Samsung",
      modelName: "Galaxy S23",
      deviceName: "Samsung Galaxy S23",
      osName: "Android",
      osVersion: "15",
      deviceType: 1,
      DeviceType: { UNKNOWN: 0, PHONE: 1, TABLET: 2, DESKTOP: 3, TV: 4 },
    };
    expoConstantsState = {
      expoConfig: { version: "1.2.3" },
    };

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
        class AnimatedValue {
          constructor(v) {
            this.v = v;
          }
        }
        return {
          Platform: platformState,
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
        return expoDeviceState;
      }
      if (request === "expo-constants") {
        return { default: expoConstantsState, __esModule: true };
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
          useRouter: () => ({ replace: () => {}, push: () => {}, back: () => {} }),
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
        return { __esModule: true, default: NamedBox("AppAlert") };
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
    deviceInfoMod = reqOut(path.join(OUT_DIR, "lib/sessions/deviceInfo.js"));
    sessionHelpersMod = reqOut(path.join(OUT_DIR, "lib/sessions/sessionHelpers.js"));
    sessionCardMod = reqOut(path.join(OUT_DIR, "components/sessions/SessionCard.js"));
    authApi = reqOut(path.join(OUT_DIR, "lib/api/auth.api.js")).authApi;
    SessionsComponent = reqOut(path.join(OUT_DIR, "app/settings/sessions.js")).default;
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    hookHarness.reset();
    calls = [];
    validAccessToken = makeJwt({
      id: "user1",
      sessionId: "507f1f77bcf86cd799439011",
      exp: 9999999999,
    });
    await tokenStorage.setTokens({
      accessToken: validAccessToken,
      refreshToken: "refresh-1",
    });
    authState.set(true);
  });

  it("collects Android & iOS metadata without fabricating missing fields or client IP/location", async () => {
    const androidMeta = await deviceInfoMod.collectDeviceMetadata();
    assert.deepEqual(androidMeta, {
      platform: "android",
      deviceType: "mobile",
      manufacturer: "Samsung",
      model: "Galaxy S23",
      osName: "Android",
      osVersion: "15",
      appVersion: "1.2.3",
    });
    assert.equal("ip" in androidMeta, false);
    assert.equal("location" in androidMeta, false);

    platformState.OS = "ios";
    platformState.isPad = true;
    Object.assign(expoDeviceState, {
      manufacturer: "Apple",
      modelName: "iPad Pro",
      deviceName: "iPad",
      osName: "iPadOS",
      osVersion: "18.1",
      deviceType: 2,
    });

    const ipadMeta = await deviceInfoMod.collectDeviceMetadata();
    assert.deepEqual(ipadMeta, {
      platform: "ios",
      deviceType: "tablet",
      manufacturer: "Apple",
      model: "iPad Pro",
      osName: "iPadOS",
      osVersion: "18.1",
      appVersion: "1.2.3",
    });

    // Falls back to deviceName only when modelName is unavailable
    const fallbackMeta = deviceInfoMod.buildClientDeviceMetadata({
      platformOs: "android",
      manufacturer: "Unknown",
      modelName: null,
      deviceName: "Fallback Android",
      osName: "Android",
      osVersion: "14",
    });
    assert.deepEqual(fallbackMeta, {
      platform: "android",
      deviceType: "mobile",
      deviceName: "Fallback Android",
      osName: "Android",
      osVersion: "14",
    });
  });

  it("attaches collected device metadata to login, register, 2FA, and admin MFA payloads", async () => {
    platformState.OS = "ios";
    platformState.isPad = false;
    Object.assign(expoDeviceState, {
      manufacturer: "Apple",
      modelName: "iPhone 15",
      deviceName: "iPhone 15",
      osName: "iOS",
      osVersion: "18.1",
      deviceType: 1,
    });

    await authApi.login({ email: "user@test.com", password: "Password123!" });
    await authApi.register({
      fullName: "Test User",
      username: "testuser",
      email: "user@test.com",
      password: "Password123!",
    });
    await authApi.verify2FALogin({ code: "123456", challengeToken: "ch-1" });
    await authApi.enrollAdminMfa({ code: "123456", enrollmentToken: "setup-1" });

    assert.equal(calls.length, 4);
    for (const c of calls) {
      if (c.path === "/api/v1/auth/register") {
        assert.ok(
          c.rawBody.includes('name="device"'),
          "register multipart form must include device field",
        );
        assert.ok(
          c.rawBody.includes('"platform":"ios"') &&
            c.rawBody.includes('"manufacturer":"Apple"') &&
            c.rawBody.includes('"model":"iPhone 15"'),
          "register multipart device JSON must contain iOS metadata",
        );
        assert.equal(c.rawBody.includes('name="ip"'), false);
        assert.equal(c.rawBody.includes('name="location"'), false);
      } else {
        assert.equal(c.body.device?.platform, "ios");
        assert.equal(c.body.device?.manufacturer, "Apple");
        assert.equal(c.body.device?.model, "iPhone 15");
        assert.equal(c.body.device?.osVersion, "18.1");
        assert.equal(c.body.ip, undefined);
        assert.equal(c.body.location, undefined);
      }
    }
  });

  it("renders Android, iOS, Web, and unavailable legacy sessions accurately without Unknown Device / Unknown Location", async () => {
    mockSessions = [
      {
        id: "507f1f77bcf86cd799439011",
        device: "Samsung Galaxy S23",
        deviceName: "Samsung Galaxy S23",
        manufacturer: "Samsung",
        model: "Galaxy S23",
        browser: null,
        os: "Android 15",
        osVersion: "15",
        platform: "android",
        appVersion: "1.2.3",
        deviceType: "mobile",
        metadataAvailable: true,
        ipAddress: "103.21.12.x",
        location: "Chandigarh, India",
        lastActivity: "2026-12-01T10:00:00.000Z",
        createdAt: "2026-11-30T10:00:00.000Z",
        lastActiveLabel: "Just now",
        current: true,
      },
      {
        id: "507f1f77bcf86cd799439012",
        device: "Apple iPhone 15",
        deviceName: "Apple iPhone 15",
        manufacturer: "Apple",
        model: "iPhone 15",
        browser: null,
        os: "iOS 18.1",
        osVersion: "18.1",
        platform: "ios",
        appVersion: "1.2.3",
        deviceType: "mobile",
        metadataAvailable: true,
        ipAddress: "localhost",
        location: "Location unavailable",
        lastActivity: "2026-12-01T09:00:00.000Z",
        createdAt: "2026-11-29T10:00:00.000Z",
        lastActiveLabel: "1 hour ago",
        current: false,
      },
      {
        id: "507f1f77bcf86cd799439013",
        device: null,
        deviceName: null,
        browser: "Unknown browser",
        os: "Unknown OS",
        deviceType: null,
        metadataAvailable: false,
        ip: "203.0.113.x",
        location: "Unknown Location",
        lastActivity: "2026-11-28T10:00:00.000Z",
        createdAt: "2026-11-27T10:00:00.000Z",
        current: false,
      },
    ];

    const mappedLegacy = sessionHelpersMod.mapSessionItem(mockSessions[2]);
    assert.equal(mappedLegacy.title, "Device information unavailable");
    assert.equal(mappedLegacy.location, "Location unavailable");
    assert.equal(mappedLegacy.locationSource, "unavailable");
    assert.equal(mappedLegacy.kind, "");

    const mappedApproximate = sessionHelpersMod.mapSessionItem(mockSessions[0]);
    assert.equal(mappedApproximate.locationSource, "ip");
    assert.equal(mappedApproximate.hasApproximateLocation, true);
    const mappedGps = sessionHelpersMod.mapSessionItem({
      ...mockSessions[0],
      location: "Vapi, Gujarat, India",
      locationSource: "gps",
      locationCapturedAt: "2026-12-01T10:00:00.000Z",
    });
    assert.equal(mappedGps.locationSource, "gps");
    assert.equal(mappedGps.location, "Vapi, Gujarat, India");
    assert.equal(mappedGps.hasApproximateLocation, false);
    const mappedAttributionOnly = sessionHelpersMod.mapSessionItem({
      ...mockSessions[0],
      location: "Place name by OpenStreetMap contributors",
      locationSource: "gps",
    });
    assert.equal(mappedAttributionOnly.location, "Location unavailable");
    assert.equal(mappedAttributionOnly.locationSource, "unavailable");
    assert.equal(
      sessionHelpersMod.mapSessionItem({ ...mockSessions[0], location: null }).location,
      "Location unavailable",
    );

    assert.equal(
      sessionCardMod.resolveSessionIcon(sessionHelpersMod.mapSessionItem(mockSessions[0])),
      "logo-android",
    );
    assert.equal(
      sessionCardMod.resolveSessionIcon(sessionHelpersMod.mapSessionItem(mockSessions[1])),
      "logo-apple",
    );
    assert.equal(
      sessionCardMod.resolveSessionIcon(
        sessionHelpersMod.mapSessionItem({
          id: "t1",
          deviceType: "tablet",
          platform: "ios",
          device: "iPad Pro",
        }),
      ),
      "tablet-portrait-outline",
    );
    assert.equal(
      sessionCardMod.resolveSessionIcon(
        sessionHelpersMod.mapSessionItem({
          id: "d1",
          deviceType: "desktop",
          browser: "Chrome",
          os: "Linux",
        }),
      ),
      "laptop-outline",
    );
    assert.equal(sessionCardMod.resolveSessionIcon(mappedLegacy), "hardware-chip-outline");

    assert.equal(
      sessionHelpersMod.classifySessionError({ code: "ERR_NETWORK", message: "Network Error" }),
      "network",
    );
    assert.equal(
      sessionHelpersMod.classifySessionError({ response: { status: 401 } }),
      "unauthorized",
    );
    assert.equal(
      sessionHelpersMod.classifySessionError({ response: { status: 500 } }),
      "server",
    );

    hookHarness.render(SessionsComponent, { triggerFocus: true });
    await waitTick();
    const tree = hookHarness.render(SessionsComponent);
    const txt = textContent(tree);

    assert.ok(txt.includes("Active Sessions"));
    assert.ok(txt.includes("Manage your devices and account security"));
    assert.ok(txt.includes("3 devices signed in"));
    assert.ok(txt.includes("Samsung Galaxy S23"));
    assert.ok(txt.includes("Android 15 · v1.2.3"));
    assert.ok(txt.includes("Chandigarh, India"));
    assert.ok(txt.includes("103.21.12.x"));
    assert.ok(!txt.includes("Place name by OpenStreetMap contributors"));

    assert.ok(txt.includes("Apple iPhone 15"));
    assert.ok(txt.includes("iOS 18.1 · v1.2.3"));
    assert.ok(txt.includes("Location unavailable"));

    assert.ok(txt.includes("Device information unavailable"));
    assert.ok(!/unknown\s+device/i.test(txt), "Must not display Unknown Device");
    assert.ok(!/unknown\s+location/i.test(txt), "Must not display Unknown Location");
    assert.ok(!/unknown\s+browser/i.test(txt), "Must not display Unknown browser");
    assert.ok(!/unknown\s+os/i.test(txt), "Must not display Unknown OS");

    mockSessions = [
      {
        ...mockSessions[0],
        location: "Vapi, Gujarat, India",
        locationSource: "gps",
        locationCapturedAt: "2026-12-01T10:00:00.000Z",
      },
      ...mockSessions.slice(1),
    ];
    hookHarness.reset();
    hookHarness.render(SessionsComponent, { triggerFocus: true });
    await waitTick();
    const gpsText = textContent(hookHarness.render(SessionsComponent));
    assert.ok(gpsText.includes("Vapi, Gujarat, India"));
    assert.ok(gpsText.includes("Map data © OpenStreetMap contributors"));
    assert.ok(!gpsText.includes("Place name by OpenStreetMap contributors"));

    // Single-session empty state for Other devices
    mockSessions = [mockSessions[0]];
    hookHarness.reset();
    hookHarness.render(SessionsComponent, { triggerFocus: true });
    await waitTick();
    const singleTree = hookHarness.render(SessionsComponent);
    const singleTxt = textContent(singleTree);
    assert.ok(singleTxt.includes("1 device signed in"));
    assert.ok(singleTxt.includes("You're signed in only on this device"));
  });
});
