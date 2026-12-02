import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-contacts-ui-test-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = reqFromApp("axios");

const makeJwt = (payload) => {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

function createUiHarness() {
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

  const reactStub = {
    Fragment: Symbol.for("react.fragment"),
    memo: (Comp) => Comp,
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

  function expandTree(node) {
    if (node === null || node === undefined || typeof node === "boolean") return null;
    if (typeof node === "string" || typeof node === "number") return node;
    if (Array.isArray(node)) return node.map(expandTree).filter((x) => x !== null);
    if (typeof node === "object" && typeof node.type === "function") {
      // Nested sub-component: run without clobbering parent hook indices for simple stateless components,
      // or pass through when needed.
      try {
        return node;
      } catch {
        return node;
      }
    }
    if (typeof node === "object" && node.props) {
      const nextProps = { ...node.props };
      if ("children" in nextProps) {
        nextProps.children = expandTree(nextProps.children);
      }
      return { ...node, props: nextProps };
    }
    return node;
  }

  return {
    reactStub,
    registerFocusEffect(cb) {
      focusCallbacks.push(cb);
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
      focusCallbacks.length = 0;
    },
    render(Component, props = {}) {
      idxState = 0;
      idxRef = 0;
      idxCb = 0;
      idxMemo = 0;
      idxEffect = 0;
      const tree = Component(props);
      for (const e of effects) {
        if (e?.pending) {
          e.pending = false;
          if (typeof e.cleanup === "function") e.cleanup();
          e.cleanup = e.fn();
        }
      }
      return expandTree(tree);
    },
  };
}

const typeName = (n) =>
  typeof n?.type === "string"
    ? n.type
    : n?.type?.displayName || n?.type?.name || "";

function findElements(node, predicate, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const child of node) findElements(child, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  if (node.props) {
    for (const k of Object.keys(node.props)) {
      if (
        k === "children" ||
        k.startsWith("List") ||
        k === "actions" ||
        k === "avatar" ||
        k === "right" ||
        k === "action"
      ) {
        findElements(node.props[k], predicate, out);
      }
    }
  }
  return out;
}

function collectText(node, buf = []) {
  if (node === null || node === undefined || typeof node === "boolean") return buf;
  if (typeof node === "string" || typeof node === "number") {
    buf.push(String(node));
    return buf;
  }
  if (Array.isArray(node)) {
    for (const x of node) collectText(x, buf);
    return buf;
  }
  if (typeof node === "object" && node.props) {
    for (const k of [
      "title",
      "subtitle",
      "label",
      "placeholder",
      "message",
      "children",
      "ListEmptyComponent",
      "ListHeaderComponent",
      "ListFooterComponent",
      "action",
    ]) {
      if (node.props[k] !== undefined) collectText(node.props[k], buf);
    }
  }
  return buf;
}

describe("Contacts UI Tests (Chats, Requests, Nickname Sheet, Profile, App Lock)", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  const routerCalls = [];
  const toastCalls = [];
  let routeParams = { userId: "u2" };
  let appLockMock = { isLocked: false, isConfigured: false };
  let routeHandler = null;

  let ChatsScreen;
  let NewChatScreen;
  let ContactProfileScreen;
  let ContactRequestsView;
  let EditNicknameSheet;
  let contactsStoreMod;
  let tokenStorageMod;
  let authStateMod;

  const harness = createUiHarness();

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
        path.join(APP_DIR, "src/lib/api/messages.api.ts"),
        path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
        path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"),
        path.join(APP_DIR, "src/lib/contacts/contactsStore.ts"),
        path.join(APP_DIR, "src/lib/messages/chatLockManager.ts"),
        path.join(APP_DIR, "src/lib/messages/messagesStore.ts"),
        path.join(APP_DIR, "src/lib/contacts/contactHelpers.ts"),
        path.join(APP_DIR, "src/hooks/useContacts.ts"),
        path.join(APP_DIR, "src/hooks/useMessages.ts"),
        path.join(APP_DIR, "src/components/contacts/ContactSkeletons.tsx"),
        path.join(APP_DIR, "src/components/contacts/EditNicknameSheet.tsx"),
        path.join(APP_DIR, "src/components/contacts/ContactRequestsView.tsx"),
        path.join(APP_DIR, "src/app/chats.tsx"),
        path.join(APP_DIR, "src/app/new-chat.tsx"),
        path.join(APP_DIR, "src/app/contact/[userId].tsx"),
      ],
      { cwd: APP_DIR },
    );

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = raw ? JSON.parse(raw) : undefined;
      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };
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

    const mkComp = (name) => {
      const C = (props) => ({ $$typeof: Symbol.for("react.element"), type: name, props });
      C.displayName = name;
      return C;
    };

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "react") return harness.reactStub;
      if (request === "axios") return axiosMod;
      if (request === "react-native") {
        return {
          Platform: { OS: "ios" },
          StyleSheet: {
            create: (obj) => obj,
            hairlineWidth: 1,
            absoluteFill: {},
          },
          AppState: { addEventListener: () => ({ remove() {} }) },
          BackHandler: { addEventListener: () => ({ remove() {} }) },
          Keyboard: { dismiss() {} },
          View: mkComp("View"),
          Text: mkComp("RNText"),
          TextInput: mkComp("RNTextInput"),
          Pressable: mkComp("Pressable"),
          ScrollView: mkComp("ScrollView"),
          FlatList: mkComp("FlatList"),
          SectionList: mkComp("SectionList"),
          RefreshControl: mkComp("RefreshControl"),
          ActivityIndicator: mkComp("ActivityIndicator"),
          Modal: mkComp("Modal"),
          KeyboardAvoidingView: mkComp("KeyboardAvoidingView"),
        };
      }
      if (request === "react-native-gesture-handler/ReanimatedSwipeable") {
        return { __esModule: true, default: mkComp("ReanimatedSwipeable") };
      }
      if (request === "react-native-safe-area-context") {
        return {
          SafeAreaView: mkComp("SafeAreaView"),
          useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
        };
      }
      if (request === "@expo/vector-icons") {
        return { Ionicons: mkComp("Ionicons") };
      }
      if (request === "expo-router") {
        return {
          useRouter: () => ({
            push: (p) => routerCalls.push(["push", p]),
            replace: (p) => routerCalls.push(["replace", p]),
            back: () => routerCalls.push(["back"]),
            canGoBack: () => true,
          }),
          useLocalSearchParams: () => routeParams,
          useFocusEffect: (cb) => harness.registerFocusEffect(cb),
        };
      }
      if (request === "expo-haptics") {
        return {
          impactAsync: async () => {},
          notificationAsync: async () => {},
          ImpactFeedbackStyle: { Light: "Light", Medium: "Medium" },
          NotificationFeedbackType: { Success: "Success", Error: "Error" },
        };
      }
      if (request === "expo-image") return { Image: mkComp("ExpoImage") };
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
      if (request.endsWith("/ui") || request.endsWith("components/ui")) {
        return {
          ActionSheet: mkComp("ActionSheet"),
          Avatar: mkComp("Avatar"),
          Badge: mkComp("Badge"),
          BottomSheet: mkComp("BottomSheet"),
          EmptyState: mkComp("EmptyState"),
          Fab: mkComp("Fab"),
          Field: mkComp("Field"),
          FieldLabel: mkComp("FieldLabel"),
          HeaderButton: mkComp("HeaderButton"),
          ListRow: mkComp("ListRow"),
          PreviewText: mkComp("PreviewText"),
          PrimaryButton: mkComp("PrimaryButton"),
          RowMeta: mkComp("RowMeta"),
          Screen: mkComp("Screen"),
          ScreenTop: mkComp("ScreenTop"),
          SearchBar: mkComp("SearchBar"),
          SectionHeader: mkComp("SectionHeader"),
          Separator: mkComp("Separator"),
          SheetAction: mkComp("SheetAction"),
          StripItem: mkComp("StripItem"),
          StripSection: mkComp("StripSection"),
          TabPills: mkComp("TabPills"),
          Text: mkComp("Text"),
          fonts: { regular: "R", medium: "M", semiBold: "SB", bold: "B" },
          listContentStyle: {},
          radius: { control: 12, pill: 10, card: 18, fab: 16, sheet: 24 },
          rowIconStyle: {},
          space: { screen: 16, row: 12, gap: 8 },
          useReduceMotion: () => true,
          useScrolled: () => ({ scrolled: false, onScroll: () => {} }),
          usePalette: () => ({
            bg: "#FFF",
            card: "#FFF",
            surface: "#F3F4F8",
            pressed: "#F7F8FB",
            line: "#ECEEF3",
            text: "#0F172A",
            text2: "#475569",
            muted: "#94A3B8",
            online: "#16A34A",
            danger: "#DC2626",
            dangerBg: "#FEE2E2",
            primary: "#6E56CF",
            onPrimary: "#FFF",
            onDanger: "#FFF",
            isDarkBg: false,
          }),
        };
      }
      if (request.endsWith("AppAlert")) {
        return { __esModule: true, default: mkComp("AppAlert") };
      }
      if (request.endsWith("useAppLock")) {
        return { useAppLock: () => appLockMock };
      }
      if (request.endsWith("useToast")) {
        return {
          useToast: () => ({
            success: (m) => toastCalls.push(["success", m]),
            error: (m) => toastCalls.push(["error", m]),
            info: (m) => toastCalls.push(["info", m]),
            warning: (m) => toastCalls.push(["warning", m]),
          }),
        };
      }
      if (request.endsWith("toastService")) {
        return { toast: { success() {}, error() {}, info() {}, warning() {} } };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    const reqOut = createRequire(path.join(OUT_DIR, "package.json"));
    tokenStorageMod = reqOut("./lib/storage/tokenStorage.js");
    authStateMod = reqOut("./lib/storage/authState.js");
    contactsStoreMod = reqOut("./lib/contacts/contactsStore.js");
    ChatsScreen = reqOut("./app/chats.js").default;
    NewChatScreen = reqOut("./app/new-chat.js").default;
    ContactProfileScreen = reqOut("./app/contact/[userId].js").default;
    ContactRequestsView = reqOut("./components/contacts/ContactRequestsView.js").ContactRequestsView;
    EditNicknameSheet = reqOut("./components/contacts/EditNicknameSheet.js").EditNicknameSheet;
  });

  beforeEach(async () => {
    harness.reset();
    routerCalls.length = 0;
    toastCalls.length = 0;
    appLockMock = { isLocked: false, isConfigured: false };
    routeParams = { userId: "u2" };
    routeHandler = null;
    asyncStoreMap.clear();
    secureStoreMap.clear();
    contactsStoreMod.contactsStore.reset({ clearStorage: true });
    await tokenStorageMod.tokenStorage.clear();
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: makeJwt({ userId: "user-a" }),
      refreshToken: "ref-a",
    });
    authStateMod.authState.set(true);
    await contactsStoreMod.contactsStore.startRealtime("user-a");
  });

  after(async () => {
    Module._load = originalLoad;
    process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    if (server) {
      await new Promise((r) => server.close(r));
    }
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  it("renders Chats empty state, request badge count, and removes contact via confirmation dialog", async () => {
    let removeCalled = false;
    routeHandler = async (req, url, _body, send) => {
      if (url.pathname === "/api/v1/contacts/chats") {
        return send(200, { success: true, data: { chats: [], totalContacts: 0 } });
      }
      if (url.pathname === "/api/v1/contacts" && req.method === "GET") {
        return send(200, { success: true, data: { contacts: [] } });
      }
      if (url.pathname === "/api/v1/contacts/requests") {
        return send(200, {
          success: true,
          data: {
            incoming: [
              { requestId: "r1", sender: { _id: "u9", fullName: "Req One", username: "req1" }, note: "Hi", mutualCount: 0, createdAt: "2026-12-01T10:00:00Z" },
              { requestId: "r2", sender: { _id: "u10", fullName: "Req Two", username: "req2" }, note: "", mutualCount: 0, createdAt: "2026-12-01T10:00:00Z" },
            ],
            outgoing: [],
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/u2" && req.method === "DELETE") {
        removeCalled = true;
        return send(200, { success: true, data: { contactId: "u2", isContact: false } });
      }
      return send(200, { success: true, data: {} });
    };

    harness.render(ChatsScreen);
    for (let i = 0; i < 20; i++) {
      const st = contactsStoreMod.contactsStore.getState();
      if (st.chatsLoaded && st.requestsLoaded) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const treeEmpty = harness.render(ChatsScreen);
    const textEmpty = collectText(treeEmpty).join(" | ");
    assert.ok(textEmpty.includes("No contacts yet"), `Should show empty state title, got: ${textEmpty}`);
    assert.ok(textEmpty.includes("Requests") && textEmpty.includes("2"), "Should show incoming request badge count 2");

    // Seed a chat item and test removal confirmation dialog
    routeHandler = async (req, url, _body, send) => {
      if (url.pathname === "/api/v1/contacts/chats") {
        return send(200, {
          success: true,
          data: {
            chats: [{ user: { _id: "u2", fullName: "Jane Doe", username: "jane" }, lastMessage: null, unread: 0 }],
            totalContacts: 1,
          },
        });
      }
      if (url.pathname === "/api/v1/contacts" && req.method === "GET") {
        return send(200, {
          success: true,
          data: { contacts: [{ _id: "u2", fullName: "Jane Doe", username: "jane", nickname: null }] },
        });
      }
      if (url.pathname === "/api/v1/contacts/u2" && req.method === "DELETE") {
        removeCalled = true;
        return send(200, { success: true, data: { contactId: "u2", isContact: false } });
      }
      return send(200, { success: true, data: { incoming: [], outgoing: [] } });
    };

    await contactsStoreMod.contactsStore.fetchChats({ refresh: true });
    const treeWithChat = harness.render(ChatsScreen);
    const flatLists = findElements(treeWithChat, (n) => typeName(n) === "FlatList");
    assert.equal(flatLists.length, 1);
    const rowEl = flatLists[0].props.renderItem({ item: flatLists[0].props.data[0], index: 0 });
    rowEl.props.onConfirmRemove(flatLists[0].props.data[0]);

    const treeConfirm = harness.render(ChatsScreen);
    const alerts = findElements(treeConfirm, (n) => typeName(n) === "AppAlert");
    assert.equal(alerts[0].props.visible, true);
    alerts[0].props.buttons[1].onPress();
    for (let i = 0; i < 40 && !removeCalled; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(removeCalled, true);
  });

  it("renders ContactRequestsView Incoming | Outgoing | History tabs and executes accept/reject/cancel", async () => {
    let accepted = false;
    let rejected = false;
    let cancelled = false;

    routeHandler = async (_req, url, _body, send) => {
      if (url.pathname === "/api/v1/contacts/requests") {
        return send(200, {
          success: true,
          data: {
            incoming: [{ requestId: "r-in", sender: { _id: "u3", fullName: "Bob In", username: "bob" }, note: "Connect?", mutualCount: 2, createdAt: "2026-12-01T10:00:00Z" }],
            outgoing: [{ requestId: "r-out", recipient: { _id: "u4", fullName: "Alice Out", username: "alice" }, note: "", createdAt: "2026-12-01T09:00:00Z" }],
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/requests/history") {
        return send(200, {
          success: true,
          data: {
            items: [{ _id: "h1", senderId: "user-a", recipientId: "u5", recipient: { _id: "u5", fullName: "Past User", username: "past" }, status: "accepted", createdAt: new Date().toISOString(), respondedAt: new Date().toISOString() }],
            total: 1,
            page: 1,
            limit: 20,
            totalPages: 1,
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/requests/r-in/accept") {
        accepted = true;
        return send(200, { success: true, data: { requestId: "r-in", contactId: "u3", status: "accepted" } });
      }
      if (url.pathname === "/api/v1/contacts/requests/r-in/reject") {
        rejected = true;
        return send(200, { success: true, data: { requestId: "r-in", status: "rejected" } });
      }
      if (url.pathname === "/api/v1/contacts/requests/r-out/cancel") {
        cancelled = true;
        return send(200, { success: true, data: { requestId: "r-out", status: "cancelled" } });
      }
      return send(200, { success: true, data: { chats: [], contacts: [], totalContacts: 0, count: 0 } });
    };

    harness.render(ContactRequestsView);
    for (let i = 0; i < 40; i++) {
      const st = contactsStoreMod.contactsStore.getState();
      if (st.requestsLoaded) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const treeIn = harness.render(ContactRequestsView);
    const flatIn = findElements(treeIn, (n) => typeName(n) === "FlatList")[0];
    assert.ok(flatIn, "FlatList should render for Incoming sub-tab");
    const inRow = flatIn.props.data.find((r) => r.kind === "incoming");
    assert.ok(inRow, "Incoming row should render");

    // Reject via confirmation dialog and wait for mutation to settle
    const renderedIn = flatIn.props.renderItem({ item: inRow });
    renderedIn.props.onReject(inRow.item);
    const treeRejectConfirm = harness.render(ContactRequestsView);
    const rejectAlert = findElements(treeRejectConfirm, (n) => typeName(n) === "AppAlert")[0];
    assert.equal(rejectAlert.props.visible, true);
    rejectAlert.props.buttons[1].onPress();
    for (let i = 0; i < 40; i++) {
      const busy = contactsStoreMod.contactsStore.getState().pendingMutations["req:r-in"];
      if (rejected && !busy) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(rejected, true);

    // Accept incoming request
    renderedIn.props.onAccept(inRow.item);
    for (let i = 0; i < 40; i++) {
      const busy = contactsStoreMod.contactsStore.getState().pendingMutations["req:r-in"];
      if (accepted && !busy) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(accepted, true);

    // Switch to Outgoing sub-tab and cancel outgoing request
    const outgoingTab = findElements(treeIn, (n) => n.props?.accessibilityRole === "tab" && String(n.props?.accessibilityLabel || "").startsWith("Outgoing"))[0];
    outgoingTab.props.onPress();
    const treeOut = harness.render(ContactRequestsView);
    const flatOut = findElements(treeOut, (n) => typeName(n) === "FlatList")[0];
    const outRow = flatOut.props.data.find((r) => r.kind === "outgoing");
    assert.ok(outRow, "Outgoing row should render");
    const renderedOut = flatOut.props.renderItem({ item: outRow });
    renderedOut.props.onCancel(outRow.item);
    const treeCancelConfirm = harness.render(ContactRequestsView);
    const cancelAlert = findElements(treeCancelConfirm, (n) => typeName(n) === "AppAlert")[0];
    assert.equal(cancelAlert.props.visible, true);
    cancelAlert.props.buttons[1].onPress();
    for (let i = 0; i < 40; i++) {
      const busy = contactsStoreMod.contactsStore.getState().pendingMutations["req:r-out"];
      if (cancelled && !busy) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(cancelled, true);

    // Switch to History sub-tab -> loads date-grouped history
    const historyTab = findElements(treeOut, (n) => n.props?.accessibilityRole === "tab" && n.props?.accessibilityLabel === "History")[0];
    historyTab.props.onPress();
    harness.render(ContactRequestsView);
    for (let i = 0; i < 40; i++) {
      if (contactsStoreMod.contactsStore.getState().historyLoaded) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const treeHist = harness.render(ContactRequestsView);
    const flatHist = findElements(treeHist, (n) => typeName(n) === "FlatList")[0];
    const histKinds = flatHist.props.data.map((r) => r.kind);
    assert.ok(histKinds.includes("historyDate"));
    assert.ok(histKinds.includes("history"));
  });

  it("renders Contacts segment in Chats and supports Bulk Add with partial success summary", async () => {
    let bulkCalledWith = null;
    routeHandler = async (req, url, body, send) => {
      if (url.pathname === "/api/v1/contacts/chats") {
        return send(200, { success: true, data: { chats: [], totalContacts: 2 } });
      }
      if (url.pathname === "/api/v1/contacts" && req.method === "GET") {
        return send(200, {
          success: true,
          data: {
            contacts: [
              { _id: "c1", fullName: "Alice Alpha", username: "alice", nickname: null },
              { _id: "c2", fullName: "Bob Beta", username: "bob", nickname: "Bobby" },
            ],
            total: 2,
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/count") {
        return send(200, { success: true, data: { totalContacts: 2, count: 2 } });
      }
      if (url.pathname === "/api/v1/contacts/search") {
        return send(200, {
          success: true,
          data: {
            users: [
              { _id: "u10", fullName: "Charlie New", username: "charlie", isContact: false, relationship: "none", mutualCount: 1 },
              { _id: "u11", fullName: "Dana Blocked", username: "dana", isContact: false, relationship: "none", mutualCount: 0 },
            ],
          },
        });
      }
      if (url.pathname === "/api/v1/contacts/bulk" && req.method === "POST") {
        bulkCalledWith = body.contactIds;
        return send(201, {
          success: true,
          data: {
            addedCount: 1,
            alreadyExistsCount: 0,
            invalidCount: 0,
            blockedCount: 1,
            totalProcessed: 1,
            skippedCount: 1,
          },
        });
      }
      return send(200, { success: true, data: { incoming: [], outgoing: [] } });
    };

    // Chats screen: switch to Contacts segment -> renders alphabetical SectionList and count
    harness.render(ChatsScreen);
    for (let i = 0; i < 30; i++) {
      const st = contactsStoreMod.contactsStore.getState();
      if (st.contactsLoaded && st.contactsCountLoaded) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const chatsTree = harness.render(ChatsScreen);
    const contactsTab = findElements(chatsTree, (n) => n.props?.accessibilityRole === "tab" && String(n.props?.accessibilityLabel || "").startsWith("Contacts"))[0];
    assert.ok(contactsTab, "Contacts segment tab must be rendered");
    contactsTab.props.onPress();
    const contactsTree = harness.render(ChatsScreen);
    const sectionLists = findElements(contactsTree, (n) => typeName(n) === "SectionList");
    assert.equal(sectionLists.length, 1);
    assert.deepEqual(
      sectionLists[0].props.sections.map((sec) => sec.title),
      ["A", "B"],
    );

    // NewChat screen: search + bulk select + partial success summary
    harness.reset();
    harness.render(NewChatScreen);
    let ncTree = harness.render(NewChatScreen);
    const searchBar = findElements(ncTree, (n) => typeName(n) === "SearchBar")[0];
    searchBar.props.onChangeText("ch");
    harness.render(NewChatScreen);
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 25));
      ncTree = harness.render(NewChatScreen);
      const list = findElements(ncTree, (n) => typeName(n) === "FlatList")[0];
      if (list && list.props.data.length === 2) break;
    }

    const selectBtn = findElements(ncTree, (n) => n.props?.accessibilityLabel === "Select multiple users")[0];
    assert.ok(selectBtn, "Bulk select toggle should render in search results");
    selectBtn.props.onPress();
    ncTree = harness.render(NewChatScreen);

    const searchList = findElements(ncTree, (n) => typeName(n) === "FlatList")[0];
    const r0 = searchList.props.renderItem({ item: searchList.props.data[0] });
    const r1 = searchList.props.renderItem({ item: searchList.props.data[1] });
    r0.props.onToggleSelect(searchList.props.data[0]);
    r1.props.onToggleSelect(searchList.props.data[1]);
    ncTree = harness.render(NewChatScreen);

    const addBulkBtn = findElements(ncTree, (n) => n.props?.accessibilityLabel === "Add 2 contacts")[0];
    assert.ok(addBulkBtn, "Add 2 contacts action should appear");
    addBulkBtn.props.onPress();
    let summaryAlert = null;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 25));
      ncTree = harness.render(NewChatScreen);
      summaryAlert = findElements(ncTree, (n) => typeName(n) === "AppAlert")[0];
      if (bulkCalledWith && summaryAlert?.props?.visible) break;
    }
    assert.deepEqual(bulkCalledWith, ["u10", "u11"]);

    assert.equal(summaryAlert.props.visible, true);
    assert.equal(summaryAlert.props.title, "Bulk add partially completed");
    assert.ok(String(summaryAlert.props.message).includes("Added: 1"));
    assert.ok(String(summaryAlert.props.message).includes("Blocked/unavailable: 1"));
  });

  it("validates nickname editing (>50 chars inline error, trimming, save & clear)", async () => {
    let savedNick = null;
    routeHandler = async (req, url, body, send) => {
      if (url.pathname === "/api/v1/contacts/u2" && req.method === "PATCH") {
        savedNick = body.nickname;
        return send(200, { success: true, data: { contactId: "u2", nickname: body.nickname } });
      }
      return send(200, { success: true, data: {} });
    };

    const target = {
      userId: "u2",
      fullName: "Jane Doe",
      username: "jane",
      currentNickname: "Old",
      tint: ["#DBEAFE", "#1D4ED8"],
    };

    let closed = false;
    harness.render(EditNicknameSheet, { visible: true, target, onClose: () => { closed = true; } });
    let tree = harness.render(EditNicknameSheet, { visible: true, target, onClose: () => { closed = true; } });

    // Simulate typing > 50 chars -> inline validation error & disabled Save
    const field = findElements(tree, (n) => typeName(n) === "Field")[0];
    field.props.onChangeText("x".repeat(55));
    tree = harness.render(EditNicknameSheet, { visible: true, target, onClose: () => { closed = true; } });
    const alertText = collectText(tree).join(" ");
    assert.ok(alertText.includes("50 characters or fewer"));

    // Valid trimmed nickname -> saves and closes
    const field2 = findElements(tree, (n) => typeName(n) === "Field")[0];
    field2.props.onChangeText("  Janey  ");
    tree = harness.render(EditNicknameSheet, { visible: true, target, onClose: () => { closed = true; } });
    const saveBtn = findElements(tree, (n) => n.props?.accessibilityLabel === "Save nickname")[0];
    saveBtn.props.onPress();
    for (let i = 0; i < 40 && (!closed || savedNick === null); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(savedNick, "Janey");
    assert.equal(closed, true);
  });

  it("derives ContactProfile actions from real backend relationship state", async () => {
    routeParams = { userId: "u55" };
    routeHandler = async (_req, url, _body, send) => {
      if (url.pathname === "/api/v1/contacts/u55") {
        return send(404, { success: false, message: "Contact not found." });
      }
      if (url.pathname === "/api/v1/users/u55/profile") {
        return send(200, {
          success: true,
          data: { user: { id: "u55", fullName: "Stranger Five", username: "stranger55", bio: "Hello!" } },
        });
      }
      if (url.pathname === "/api/v1/contacts/mutual/u55") {
        return send(200, { success: true, data: { mutualContacts: [] } });
      }
      if (url.pathname === "/api/v1/contacts/requests") {
        return send(200, { success: true, data: { incoming: [], outgoing: [] } });
      }
      return send(200, { success: true, data: {} });
    };

    harness.render(ContactProfileScreen);
    for (let i = 0; i < 20; i++) {
      const detail = contactsStoreMod.contactsStore.getState().contactDetails["u55"];
      if (detail && !detail.loading) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const noneTree = harness.render(ContactProfileScreen);
    const noneText = collectText(noneTree).join(" | ");
    assert.ok(noneText.includes("Not in contacts"));
    assert.ok(noneText.includes("Send request"));
    assert.ok(noneText.includes("Add contact"));
  });

  it("hides sensitive contact data across Chats, Requests, and Contact Profile when App Lock is active", async () => {
    await contactsStoreMod.contactsStore.switchUser("user-a");
    appLockMock = { isLocked: true, isConfigured: true };

    const chatsTree = harness.render(ChatsScreen);
    const chatsText = collectText(chatsTree).join(" | ");
    assert.ok(chatsText.includes("Chats Hidden"));
    assert.equal(findElements(chatsTree, (n) => typeName(n) === "FlatList").length, 0);

    harness.reset();
    const reqTree = harness.render(ContactRequestsView);
    assert.ok(collectText(reqTree).join(" | ").includes("Requests Hidden"));

    harness.reset();
    const profileTree = harness.render(ContactProfileScreen);
    assert.ok(collectText(profileTree).join(" | ").includes("Contact Hidden"));
  });
});
