import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-stickers-int-test-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const ts = reqFromApp("typescript");
const axiosMod = reqFromApp("axios");

function transpile(relativePath) {
  const srcPath = path.join(APP_DIR, "src", relativePath);
  const outPath = path.join(OUT_DIR, relativePath.replace(/\.tsx?$/, ".js"));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const source = fs.readFileSync(srcPath, "utf8");
  const result = ts.transpileModule(source, {
    fileName: srcPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  fs.writeFileSync(outPath, result.outputText);
}

describe("Stickers Marketplace API, Wallet Purchase, Creator, Auth Refresh, and Navigation", () => {
  let server;
  let baseUrl;
  let originalLoad;
  let originalFormData;

  let tokenStorage;
  let authState;
  let setUnauthorizedHandler;
  let stickersApi;
  let validateStickerFiles;
  let stickersStore;

  const secureMap = new Map();
  const asyncMap = new Map();
  const requests = [];

  let state;
  let unauthorizedCalls = 0;
  let refreshCalls = 0;

  before(async () => {
    server = http.createServer(async (req, res) => {
      const fullUrl = new URL(req.url || "/", "http://127.0.0.1");
      const url = fullUrl.pathname;
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let body = {};
      if (rawBody && req.headers["content-type"]?.includes("application/json")) {
        try {
          body = JSON.parse(rawBody);
        } catch {
          body = {};
        }
      }

      requests.push({
        method: req.method,
        url,
        query: Object.fromEntries(fullUrl.searchParams.entries()),
        auth: req.headers.authorization || "",
        body,
      });

      const sendJson = (status, payload) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      if (req.method === "POST" && url === "/api/v1/auth/refresh") {
        refreshCalls += 1;
        if (state.failRefresh) {
          return sendJson(401, { success: false, message: "Refresh expired" });
        }
        return sendJson(200, {
          success: true,
          data: {
            accessToken: "access-token-v2",
            refreshToken: "refresh-token-v2",
          },
        });
      }

      const authHeader = req.headers.authorization || "";
      if (authHeader === "Bearer expired-access-token") {
        return sendJson(401, { success: false, message: "Access token expired" });
      }
      if (!authHeader.startsWith("Bearer access-token-v")) {
        return sendJson(401, { success: false, message: "Unauthorized" });
      }

      if (req.method === "GET" && url === "/api/v1/gifts/wallet/me") {
        return sendJson(200, {
          success: true,
          data: {
            balance: state.walletBalance,
            totalSpent: 0,
            totalReceived: 0,
            canClaimDailyBonus: false,
          },
        });
      }

      if (req.method === "GET" && url === "/api/v1/stickers/discover") {
        if (state.simulateDiscoverError) {
          return sendJson(state.simulateDiscoverError, { success: false });
        }
        return sendJson(200, {
          success: true,
          data: {
            featured: [state.packs[0]],
            trending: [state.packs[1]],
            popular: state.packs.slice(0, 2),
            newest: [state.packs[2]],
          },
        });
      }

      if (req.method === "GET" && url === "/api/v1/stickers/packs") {
        const page = Number(fullUrl.searchParams.get("page") || "1");
        const limit = Number(fullUrl.searchParams.get("limit") || "24");
        const slice = state.packs.slice((page - 1) * limit, page * limit);
        return sendJson(200, {
          success: true,
          data: {
            packs: slice,
            pagination: {
              page,
              limit,
              total: state.packs.length,
              totalPages: Math.ceil(state.packs.length / limit),
              hasMore: page * limit < state.packs.length,
            },
          },
        });
      }

      if (req.method === "GET" && url === "/api/v1/stickers/categories") {
        return sendJson(200, {
          success: true,
          data: [
            { _id: "cat-1", slug: "animals", name: "Animals", publishedPacksCount: 2 },
            { _id: "cat-2", slug: "premium", name: "Premium", publishedPacksCount: 1 },
          ],
        });
      }

      if (req.method === "GET" && url === "/api/v1/stickers/search") {
        const q = (fullUrl.searchParams.get("q") || "").toLowerCase();
        return sendJson(200, {
          success: true,
          data: {
            packs: state.packs.filter((p) => p.name.toLowerCase().includes(q)),
            stickers: state.stickers.filter((s) => s.name.toLowerCase().includes(q)),
          },
        });
      }

      if (req.method === "GET" && url === "/api/v1/stickers/library") {
        return sendJson(200, { success: true, data: state.library });
      }

      if (req.method === "GET" && url === "/api/v1/stickers/favorites") {
        return sendJson(200, { success: true, data: state.favorites });
      }

      if (req.method === "GET" && url === "/api/v1/stickers/recent") {
        return sendJson(200, { success: true, data: state.recent });
      }

      if (req.method === "DELETE" && url === "/api/v1/stickers/recent") {
        state.recent = [];
        return sendJson(200, { success: true, data: { cleared: true } });
      }

      if (req.method === "POST" && url === "/api/v1/stickers/packs/reorder") {
        if (state.failReorder) {
          return sendJson(500, { success: false, message: "Reorder failed" });
        }
        const byId = new Map(state.library.map((p) => [p._id, p]));
        state.library = body.orderedPackIds.map((id) => byId.get(id)).filter(Boolean);
        return sendJson(200, { success: true, data: state.library });
      }

      const packInstallMatch = url.match(/^\/api\/v1\/stickers\/packs\/([^/]+)\/install$/);
      if (packInstallMatch) {
        const packId = decodeURIComponent(packInstallMatch[1]);
        const found = state.packs.find((p) => p._id === packId);
        if (!found) return sendJson(404, { success: false, message: "Pack not found" });
        if (req.method === "POST") {
          found.isInstalled = true;
          if (!state.library.some((p) => p._id === packId)) {
            state.library.push({ ...found, isInstalled: true });
          }
          return sendJson(200, { success: true, data: { installed: true, pack: found } });
        }
        if (req.method === "DELETE") {
          found.isInstalled = false;
          state.library = state.library.filter((p) => p._id !== packId);
          return sendJson(200, { success: true, data: { uninstalled: true } });
        }
      }

      const packPurchaseMatch = url.match(/^\/api\/v1\/stickers\/packs\/([^/]+)\/purchase$/);
      if (req.method === "POST" && packPurchaseMatch) {
        const packId = decodeURIComponent(packPurchaseMatch[1]);
        const found = state.packs.find((p) => p._id === packId);
        if (!found) return sendJson(404, { success: false, message: "Pack not found" });
        const cost = Number(found.coinPrice || 0);
        if (state.walletBalance < cost) {
          return sendJson(400, { success: false, message: "Insufficient coin balance" });
        }
        state.walletBalance -= cost;
        found.isInstalled = true;
        found.isOwned = true;
        if (!state.library.some((p) => p._id === packId)) {
          state.library.push({ ...found });
        }
        return sendJson(200, {
          success: true,
          data: { purchased: true, newBalance: state.walletBalance },
        });
      }

      const packDetailsMatch = url.match(/^\/api\/v1\/stickers\/packs\/([^/]+)$/);
      if (req.method === "GET" && packDetailsMatch) {
        const packId = decodeURIComponent(packDetailsMatch[1]);
        const found = state.packs.find((p) => p._id === packId);
        if (!found) return sendJson(404, { success: false, message: "Pack not found" });
        return sendJson(200, { success: true, data: found });
      }

      const favMatch = url.match(/^\/api\/v1\/stickers\/([^/]+)\/favorite$/);
      if (req.method === "POST" && favMatch) {
        if (state.failFavorite) {
          return sendJson(500, { success: false, message: "Favorite failed" });
        }
        const sid = decodeURIComponent(favMatch[1]);
        const existing = state.favorites.some((s) => s._id === sid);
        if (existing) {
          state.favorites = state.favorites.filter((s) => s._id !== sid);
        } else {
          const stk = state.stickers.find((s) => s._id === sid);
          if (stk) state.favorites.unshift(stk);
        }
        const nowFav = !existing;
        return sendJson(200, {
          success: true,
          data: { favorited: nowFav, isFavorited: nowFav },
        });
      }

      if (req.method === "POST" && url === "/api/v1/stickers/creators/packs") {
        const created = {
          _id: "creator-1",
          name: body.name,
          description: body.description || "",
          category: body.category || "reactions",
          status: "draft",
          stickersCount: 0,
          stickers: [],
        };
        state.creatorPacks.push(created);
        return sendJson(201, { success: true, data: created });
      }

      if (req.method === "GET" && url === "/api/v1/stickers/creators/my-packs") {
        return sendJson(200, { success: true, data: state.creatorPacks });
      }

      if (req.method === "POST" && url === "/api/v1/stickers/creators/packs/creator-1/stickers") {
        const pack = state.creatorPacks.find((p) => p._id === "creator-1");
        const uploaded = [
          { _id: "cs-1", name: "one", url: "/upload/one.webp", format: "webp" },
          { _id: "cs-2", name: "two", url: "/upload/two.webp", format: "webp" },
          { _id: "cs-3", name: "three", url: "/upload/three.webp", format: "webp" },
        ];
        if (pack) {
          pack.stickers = uploaded;
          pack.stickersCount = uploaded.length;
        }
        return sendJson(200, { success: true, data: uploaded });
      }

      if (req.method === "POST" && url === "/api/v1/stickers/creators/packs/creator-1/submit") {
        const pack = state.creatorPacks.find((p) => p._id === "creator-1");
        if (!pack || (pack.stickersCount || 0) < 3) {
          return sendJson(400, { success: false, message: "Minimum 3 stickers required" });
        }
        pack.status = "pending";
        return sendJson(200, { success: true, data: pack });
      }

      return sendJson(404, { success: false, message: "Not found" });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
    process.env.EXPO_PUBLIC_API_URL = baseUrl;

    for (const rel of [
      "lib/storage/authState.ts",
      "lib/storage/tokenStorage.ts",
      "lib/storage/appLockStorage.ts",
      "lib/api/client.ts",
      "lib/api/gifts.api.ts",
      "lib/api/stickers.api.ts",
      "lib/realtime/notificationSocket.ts",
      "lib/stickers/stickersStore.ts",
    ]) {
      transpile(rel);
    }

    originalFormData = globalThis.FormData;
    globalThis.FormData = class MockFormData {
      entries = [];
      append(name, value) {
        this.entries.push([name, value]);
      }
    };

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "axios") return axiosMod;
      if (request === "react") {
        return { useSyncExternalStore: (sub, get) => get() };
      }
      if (request === "react-native") return { Platform: { OS: "ios" } };
      if (request === "expo-constants") return { expoConfig: {} };
      if (request === "expo-device") return { isDevice: true };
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
            multiGet: async (keys) => keys.map((k) => [k, asyncMap.get(k) ?? null]),
            multiRemove: async (keys) => {
              for (const k of keys) asyncMap.delete(k);
            },
          },
        };
      }
      if (request.endsWith("realtime/notificationSocket") || request === "../realtime/notificationSocket") {
        return { notificationSocket: { subscribe: () => () => {} } };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    ({ authState } = reqFromApp(path.join(OUT_DIR, "lib/storage/authState.js")));
    ({ tokenStorage } = reqFromApp(path.join(OUT_DIR, "lib/storage/tokenStorage.js")));
    ({ setUnauthorizedHandler } = reqFromApp(path.join(OUT_DIR, "lib/api/client.js")));
    ({ stickersApi, validateStickerFiles } = reqFromApp(
      path.join(OUT_DIR, "lib/api/stickers.api.js"),
    ));
    ({ stickersStore } = reqFromApp(path.join(OUT_DIR, "lib/stickers/stickersStore.js")));

    setUnauthorizedHandler(() => {
      unauthorizedCalls += 1;
      stickersStore.reset();
    });
  });

  after(async () => {
    Module._load = originalLoad;
    if (originalFormData) globalThis.FormData = originalFormData;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    requests.length = 0;
    unauthorizedCalls = 0;
    refreshCalls = 0;
    secureMap.clear();
    asyncMap.clear();
    stickersStore.reset();
    state = {
      walletBalance: 120,
      packs: [
        {
          _id: "pack-1",
          name: "Cat Moods",
          category: "animals",
          isPremium: false,
          coinPrice: 0,
          isInstalled: true,
          stickersCount: 1,
          stickers: [{ _id: "stk-1", name: "Cat Wave", url: "/cat.webp", packId: "pack-1" }],
        },
        {
          _id: "pack-2",
          name: "Pro Vibes",
          category: "premium",
          isPremium: true,
          coinPrice: 50,
          isInstalled: false,
          stickersCount: 1,
          stickers: [{ _id: "stk-2", name: "Vibe Gold", url: "/gold.webp", packId: "pack-2" }],
        },
        {
          _id: "pack-3",
          name: "Ultra Vault",
          category: "premium",
          isPremium: true,
          coinPrice: 500,
          isInstalled: false,
          stickersCount: 1,
          stickers: [{ _id: "stk-3", name: "Diamond", url: "/diamond.webp", packId: "pack-3" }],
        },
      ],
      stickers: [
        { _id: "stk-1", name: "Cat Wave", url: "/cat.webp", packId: "pack-1" },
        { _id: "stk-2", name: "Vibe Gold", url: "/gold.webp", packId: "pack-2" },
      ],
      library: [
        {
          _id: "pack-1",
          name: "Cat Moods",
          isInstalled: true,
          stickers: [{ _id: "stk-1", name: "Cat Wave", url: "/cat.webp" }],
        },
      ],
      favorites: [],
      recent: [{ _id: "stk-1", name: "Cat Wave", url: "/cat.webp" }],
      creatorPacks: [],
      failRefresh: false,
      failReorder: false,
      failFavorite: false,
      simulateDiscoverError: 0,
    };
    await tokenStorage.setTokens({
      accessToken: "access-token-v1",
      refreshToken: "refresh-token-v1",
    });
    authState.set(true);
  });

  it("loads discover, paginated marketplace, search, categories, details, wallet purchase, favorites & reorder with rollback", async () => {
    await stickersStore.loadDiscover();
    assert.equal(stickersStore.getState().discover.featured[0]._id, "pack-1");

    const p1 = await stickersStore.loadPacks({ page: 1, limit: 2 });
    assert.equal(p1.packs.length, 2);
    assert.equal(p1.pagination.hasMore, true);
    const p2 = await stickersStore.loadPacks({ page: 2, limit: 2 }, undefined, { append: true });
    assert.equal(p2.packs.length, 1);
    assert.equal(stickersStore.getState().packs.length, 3);

    const cats = await stickersStore.loadCategories();
    assert.equal(cats[0].slug, "animals");

    const detail = await stickersApi.details("pack-2");
    assert.equal(detail.name, "Pro Vibes");

    const found = await stickersApi.search("cat");
    assert.equal(found.packs[0]._id, "pack-1");
    assert.equal(found.stickers[0]._id, "stk-1");

    // Wallet & premium pack purchase
    assert.equal(await stickersStore.loadWallet(), 120);
    await stickersStore.purchasePack(state.packs[1]);
    assert.equal(stickersStore.getState().walletBalance, 70);
    assert.equal(stickersStore.getState().library.length, 2);

    // Insufficient coins error does not decrement balance
    await assert.rejects(stickersStore.purchasePack(state.packs[2]), /Insufficient coin balance/i);
    assert.equal(stickersStore.getState().walletBalance, 70);

    // Reorder succeeds, then rolls back cleanly on server 500
    await stickersStore.reorderPacks(["pack-2", "pack-1"]);
    assert.deepEqual(
      stickersStore.getState().library.map((p) => p._id),
      ["pack-2", "pack-1"],
    );
    state.failReorder = true;
    await assert.rejects(stickersStore.reorderPacks(["pack-1", "pack-2"]));
    assert.deepEqual(
      stickersStore.getState().library.map((p) => p._id),
      ["pack-2", "pack-1"],
    );

    // Favorite toggle + rollback
    const favState = await stickersStore.toggleFavorite(state.stickers[0]);
    assert.equal(favState, true);
    assert.equal(stickersStore.getState().favorites.length, 1);
    state.failFavorite = true;
    await assert.rejects(stickersStore.toggleFavorite(state.stickers[0]));
    assert.equal(stickersStore.getState().favorites.length, 1);

    // Uninstall & Recent clear
    await stickersStore.uninstallPack("pack-2");
    assert.deepEqual(
      stickersStore.getState().library.map((p) => p._id),
      ["pack-1"],
    );
    await stickersStore.loadRecent();
    stickersStore.recordLocalStickerUsage(state.stickers[1]);
    assert.equal(stickersStore.getState().recent.length, 2);
    await stickersStore.clearRecent();
    assert.equal(stickersStore.getState().recent.length, 0);
  });

  it("validates sticker upload files, creates creator draft, uploads stickers, and submits for review", async () => {
    assert.throws(
      () => validateStickerFiles([{ uri: "file://x.exe", name: "x.exe", type: "application/octet-stream" }]),
      /Unsupported sticker format/i,
    );
    assert.throws(
      () =>
        validateStickerFiles([
          { uri: "file://big.png", name: "big.png", type: "image/png", size: 6 * 1024 * 1024 },
        ]),
      /5 MB/i,
    );

    const created = await stickersApi.createPack({ name: "My Pack", category: "animals" });
    assert.equal(created._id, "creator-1");

    const uploaded = await stickersApi.upload("creator-1", [
      { uri: "file://one.webp", name: "one.webp", type: "image/webp" },
      { uri: "file://two.webp", name: "two.webp", type: "image/webp" },
      { uri: "file://three.webp", name: "three.webp", type: "image/webp" },
    ]);
    assert.equal(uploaded.length, 3);

    const submitted = await stickersApi.submit("creator-1");
    assert.equal(submitted.status, "pending");

    const mine = await stickersApi.creatorPacks();
    assert.equal(mine[0]._id, "creator-1");
    assert.equal(mine[0].status, "pending");
  });

  it("refreshes expired token via single-flight POST /auth/refresh across concurrent sticker calls & preserves session on 500", async () => {
    await tokenStorage.setTokens({
      accessToken: "expired-access-token",
      refreshToken: "refresh-token-v1",
    });

    const [disc, lib] = await Promise.all([
      stickersStore.loadDiscover(),
      stickersStore.loadLibrary(),
    ]);
    assert.equal(refreshCalls, 1);
    assert.equal(disc.featured.length, 1);
    assert.equal(lib.length, 1);
    assert.equal(await tokenStorage.get(), "access-token-v2");

    // Ordinary 500 error does not clear session
    state.simulateDiscoverError = 500;
    await assert.rejects(stickersStore.loadDiscover(), /temporarily unavailable/i);
    assert.equal(unauthorizedCalls, 0);
    assert.equal(authState.get(), true);

    // 401 + failed refresh clears session and resets store
    state.simulateDiscoverError = 0;
    state.failRefresh = true;
    await tokenStorage.setTokens({
      accessToken: "expired-access-token",
      refreshToken: "refresh-token-v1",
    });
    await assert.rejects(stickersStore.loadDiscover());
    assert.equal(unauthorizedCalls, 1);
    assert.equal(stickersStore.getState().library.length, 0);
  });

  it("registers /stickers without href: null, syncs StickerPickerSheet, and keeps Marketplace UI clean with Saira fonts", () => {
    const layout = fs.readFileSync(path.join(APP_DIR, "src/app/_layout.tsx"), "utf8");
    const picker = fs.readFileSync(
      path.join(APP_DIR, "src/components/chat/StickerPickerSheet.tsx"),
      "utf8",
    );
    const ui = fs.readFileSync(path.join(APP_DIR, "src/app/stickers.tsx"), "utf8");

    assert.match(layout, /name="stickers"/);
    assert.equal(/name="stickers"[\s\S]{0,80}href:\s*null/.test(layout), false);
    assert.match(layout, /stickersStore\.reset\(\)/);

    assert.match(picker, /router\.push\("\/stickers"\)/);
    assert.match(picker, /useStickersStore/);

    assert.equal(ui.includes("I am Sticker Marketplace"), false);
    assert.match(ui, /SairaText/);
    assert.match(ui, /fonts\./);
    assert.match(ui, /usePalette/);
    assert.match(ui, /alpha\(/);
    assert.equal(/poppins/i.test(ui), false);
  });
});
