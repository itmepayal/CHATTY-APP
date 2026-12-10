import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-badges-stickers-test-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const ts = reqFromApp("typescript");
const requests = [];
const routeData = new Map();
const api = {
  get: (url, config = {}) => send("GET", url, undefined, config),
  patch: (url, body, config = {}) => send("PATCH", url, body, config),
  post: (url, body, config = {}) => send("POST", url, body, config),
  delete: (url, config = {}) => send("DELETE", url, undefined, config),
};

function send(method, url, body, config) {
  requests.push({ method, url, body, config });
  return Promise.resolve({
    data: { success: true, data: routeData.get(url) ?? {} },
  });
}

let originalLoad;
let originalFormData;
let badgesApi;
let stickersApi;
let giftsStore;
let stickersStore;
let socketHandlers = null;

before(() => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const relative of [
    "lib/api/badges.api.ts",
    "lib/api/stickers.api.ts",
    "lib/api/gifts.api.ts",
    "lib/gifts/giftsStore.ts",
    "lib/stickers/stickersStore.ts",
  ]) {
    const sourcePath = path.join(APP_DIR, "src", relative);
    const outputPath = path.join(OUT_DIR, relative.replace(/\.ts$/, ".js"));
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const source = fs.readFileSync(sourcePath, "utf8");
    const output = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText;
    fs.writeFileSync(outputPath, output);
  }

  originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "react" && parent?.filename.startsWith(OUT_DIR)) {
      return { useSyncExternalStore: (_sub, getSnapshot) => getSnapshot() };
    }
    if (request === "./client" && parent?.filename.startsWith(OUT_DIR)) return { api };
    if (request === "../realtime/notificationSocket" && parent?.filename.startsWith(OUT_DIR)) {
      return {
        notificationSocket: {
          subscribe: (handlers) => {
            socketHandlers = handlers;
            return () => {
              socketHandlers = null;
            };
          },
        },
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  const reqOut = createRequire(path.join(OUT_DIR, "package.json"));
  badgesApi = reqOut("./lib/api/badges.api.js").badgesApi;
  stickersApi = reqOut("./lib/api/stickers.api.js").stickersApi;
  giftsStore = reqOut("./lib/gifts/giftsStore.js").giftsStore;
  stickersStore = reqOut("./lib/stickers/stickersStore.js").stickersStore;
});

after(() => {
  Module._load = originalLoad;
  if (originalFormData) globalThis.FormData = originalFormData;
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
});

it("uses the confirmed badge routes, request bodies, and response fields", async () => {
  requests.length = 0;
  const badge = {
    _id: "badge-1",
    slug: "first-chat",
    name: "First Chat",
    description: "Send your first message",
    criteria: { type: "messages_sent", threshold: 1, description: "Send a message" },
    rewards: { coins: 5 },
  };
  const achievement = {
    ...badge,
    isUnlocked: true,
    unlockedAt: "2026-12-01T00:00:00.000Z",
    currentProgress: 1,
    targetProgress: 1,
    percentage: 100,
  };
  routeData.set("/badges", { badges: [badge], categories: ["social"] });
  routeData.set("/badges/my", {
    badges: [{ _id: "award-1", badgeId: "badge-1", badgeSlug: badge.slug, badge, unlockedAt: achievement.unlockedAt }],
    featuredBadge: null,
    badgeVisibility: "contacts",
  });
  routeData.set("/badges/achievements", {
    achievements: [achievement],
    achieved: [achievement],
    inProgress: [],
    stats: { totalBadges: 1, unlockedCount: 1, inProgressCount: 0, completionPercentage: 100 },
  });
  routeData.set("/badges/user/user%2F1", { badges: [], featuredBadge: null });
  routeData.set("/badges/first-chat", badge);
  routeData.set("/badges/featured", { featuredBadge: null });
  routeData.set("/badges/visibility", { visibility: "contacts" });

  const controller = new AbortController();
  assert.equal((await badgesApi.getCatalog(controller.signal)).badges[0].slug, badge.slug);
  assert.equal((await badgesApi.getMine()).badgeVisibility, "contacts");
  assert.equal((await badgesApi.getAchievements()).achieved[0].percentage, 100);
  assert.equal((await badgesApi.getForUser("user/1")).badges.length, 0);
  assert.equal((await badgesApi.getDetail("first-chat")).name, badge.name);
  assert.equal((await badgesApi.setFeatured(null)).featuredBadge, null);
  assert.equal((await badgesApi.setVisibility("contacts")).visibility, "contacts");

  assert.deepEqual(requests.map(({ method, url }) => `${method} ${url}`), [
    "GET /badges",
    "GET /badges/my",
    "GET /badges/achievements",
    "GET /badges/user/user%2F1",
    "GET /badges/first-chat",
    "PATCH /badges/featured",
    "PATCH /badges/visibility",
  ]);
  assert.equal(requests[0].config.signal, controller.signal);
  assert.deepEqual(requests[5].body, { badgeId: "none" });
  assert.deepEqual(requests[6].body, { visibility: "contacts" });
});

it("uses only the confirmed user-facing sticker marketplace, library, and creator routes", async () => {
  requests.length = 0;
  const pack = { _id: "pack-1", name: "Animals", stickers: [] };
  const sticker = { _id: "sticker-1", name: "Cat", url: "/cat.webp", format: "webp" };
  routeData.set("/stickers/discover", { featured: [], trending: [], popular: [], newest: [] });
  routeData.set("/stickers/packs", { packs: [pack], pagination: { hasMore: false, page: 1, total: 1 } });
  routeData.set("/stickers/categories", []);
  routeData.set("/stickers/packs/pack%2F1", pack);
  routeData.set("/stickers/search", { stickers: [sticker], packs: [pack] });
  routeData.set("/stickers/library", [pack]);
  routeData.set("/stickers/favorites", [sticker]);
  routeData.set("/stickers/recent", [sticker]);
  routeData.set("/stickers/sticker-1/favorite", { favorited: true, isFavorited: true });
  routeData.set("/stickers/creators/packs", pack);
  routeData.set("/stickers/creators/my-packs", [pack]);
  routeData.set("/stickers/creators/packs/pack-1/stickers", [sticker]);
  routeData.set("/stickers/creators/packs/pack-1/submit", pack);
  originalFormData = globalThis.FormData;
  globalThis.FormData = class TestFormData {
    entries = [];
    append(name, value) { this.entries.push([name, value]); }
  };

  const controller = new AbortController();
  assert.deepEqual((await stickersApi.discover(controller.signal)).featured, []);
  assert.equal((await stickersApi.packs({ limit: 30 })).packs[0].name, pack.name);
  assert.deepEqual(await stickersApi.categories(), []);
  assert.equal((await stickersApi.details("pack/1")).name, pack.name);
  assert.equal((await stickersApi.search("cat")).stickers[0].name, sticker.name);
  assert.equal((await stickersApi.library())[0].name, pack.name);
  assert.equal((await stickersApi.favorites())[0].name, sticker.name);
  assert.equal((await stickersApi.recent())[0].name, sticker.name);
  await stickersApi.clearRecent();
  await stickersApi.install("pack-1");
  await stickersApi.uninstall("pack-1");
  await stickersApi.purchase("pack-1");
  assert.equal((await stickersApi.toggleFavorite("sticker-1")).isFavorited, true);
  await stickersApi.reorder(["pack-1"]);
  assert.equal((await stickersApi.createPack({ name: "Animals" })).name, pack.name);
  assert.equal((await stickersApi.creatorPacks())[0].name, pack.name);
  assert.equal((await stickersApi.upload("pack-1", [{ uri: "file://cat.webp", name: "cat.webp", type: "image/webp" }]))[0].name, sticker.name);
  assert.equal((await stickersApi.submit("pack-1")).name, pack.name);

  assert.deepEqual(requests.map(({ method, url }) => `${method} ${url}`), [
    "GET /stickers/discover",
    "GET /stickers/packs",
    "GET /stickers/categories",
    "GET /stickers/packs/pack%2F1",
    "GET /stickers/search",
    "GET /stickers/library",
    "GET /stickers/favorites",
    "GET /stickers/recent",
    "DELETE /stickers/recent",
    "POST /stickers/packs/pack-1/install",
    "DELETE /stickers/packs/pack-1/install",
    "POST /stickers/packs/pack-1/purchase",
    "POST /stickers/sticker-1/favorite",
    "POST /stickers/packs/reorder",
    "POST /stickers/creators/packs",
    "GET /stickers/creators/my-packs",
    "POST /stickers/creators/packs/pack-1/stickers",
    "POST /stickers/creators/packs/pack-1/submit",
  ]);
  assert.deepEqual(requests[13].body, { orderedPackIds: ["pack-1"] });
  assert.equal(requests[0].config.signal, controller.signal);
  assert.equal(requests[16].body.entries.find(([name]) => name === "files")[0], "files");
  assert.equal(requests[16].body.entries.find(([name]) => name === "metadata")[1], '[{"name":"cat"}]');
});

it("keeps the Badges route registered without href: null and makes the profile section navigate to it", () => {
  const layout = fs.readFileSync(path.join(APP_DIR, "src/app/_layout.tsx"), "utf8");
  const profileBadges = fs.readFileSync(path.join(APP_DIR, "src/components/badges/ProfileBadgesPreview.tsx"), "utf8");
  assert.match(layout, /<Tabs\.Screen name="badges" options=\{\{ title: "Badges" \}\} \/>/);
  assert.doesNotMatch(layout, /<Tabs\.Screen[^>]*name="badges(?:\/[^"]*)?"[^>]*href:\s*null/);
  assert.doesNotMatch(layout, /<Tabs\.Screen[^>]*name="badge\/\[badgeId\]"[^>]*href:\s*null/);
  assert.match(layout, /name="badges\/featured"/);
  assert.match(layout, /name="badges\/user\/\[userId\]"/);
  assert.match(layout, /name="badge\/\[badgeId\]"/);
  assert.match(profileBadges, /onPress=\{\(\) => router\.navigate\("\/badges"\)\}/);
  assert.match(profileBadges, /accessibilityLabel="Open badges and achievements"/);
});

it("rejects malformed catalog payloads instead of presenting them as an empty catalog", async () => {
  routeData.set("/badges", { badges: [] });
  await assert.rejects(badgesApi.getCatalog(), /valid categories/);
});

it("keeps Gift Store & Wallet mobile screens Saira-only, theme-safe, cached, and free of manual refresh controls", () => {
  const giftsScreen = fs.readFileSync(path.join(APP_DIR, "src/app/gifts.tsx"), "utf8");
  const giftsStoreSrc = fs.readFileSync(path.join(APP_DIR, "src/lib/gifts/giftsStore.ts"), "utf8");
  const giftCollection = fs.readFileSync(path.join(APP_DIR, "src/app/gift-collection/[userId].tsx"), "utf8");
  const giftBubble = fs.readFileSync(path.join(APP_DIR, "src/components/chat/GiftBubble.tsx"), "utf8");
  const giftModal = fs.readFileSync(path.join(APP_DIR, "src/components/chat/GiftStoreModal.tsx"), "utf8");
  const giftsApiSrc = fs.readFileSync(path.join(APP_DIR, "src/lib/api/gifts.api.ts"), "utf8");
  const socketSrc = fs.readFileSync(path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"), "utf8");

  assert.match(giftsScreen, /ScreenHeader/);
  assert.match(giftsScreen, /SettingsGroup/);
  assert.match(giftsScreen, /SectionTitle/);
  assert.match(giftsScreen, /useGiftsStore/);
  assert.match(giftsScreen, /Paid coin recharge is not enabled yet/);
  assert.doesNotMatch(giftsScreen, /RefreshControl|Refreshing…|Refresh gift store/);
  assert.doesNotMatch(giftsScreen, /secondaryFonts|rgba\(|#[0-9a-fA-F]{3,8}/);

  assert.match(giftCollection, /ScreenHeader/);
  assert.doesNotMatch(giftCollection, /secondaryFonts|rgba\(|#[0-9a-fA-F]{3,8}/);

  assert.match(giftsStoreSrc, /ensureBaseLoaded/);
  assert.match(giftsStoreSrc, /giftsApi\.send/);
  assert.match(giftsStoreSrc, /STALE_TTL_MS/);

  assert.doesNotMatch(giftBubble, /secondaryFonts|rgba\(|#[0-9a-fA-F]{3,8}/);
  assert.match(giftModal, /pendingIdempotencyKey/);
  assert.match(giftModal, /useGiftsStore/);
  assert.doesNotMatch(giftModal, /secondaryFonts|rgba\(|#[0-9a-fA-F]{3,8}/);
  assert.match(giftsApiSrc, /\/gifts\/wallet\/transactions\/\$\{encodeURIComponent/);
  assert.match(socketSrc, /wallet:balance-updated/);
  assert.match(socketSrc, /wallet:transaction-created/);
});

it("wires Gift Store, Store, and Wallets in RN Settings without href: null route blocks", () => {
  const layout = fs.readFileSync(path.join(APP_DIR, "src/app/_layout.tsx"), "utf8");
  const settings = fs.readFileSync(path.join(APP_DIR, "src/app/settings.tsx"), "utf8");
  const wallet = fs.readFileSync(path.join(APP_DIR, "src/app/wallet/index.tsx"), "utf8");
  const walletStack = fs.readFileSync(path.join(APP_DIR, "src/app/wallet/_layout.tsx"), "utf8");
  const walletAchievements = fs.readFileSync(path.join(APP_DIR, "src/app/wallet/achievements.tsx"), "utf8");
  const gifts = fs.readFileSync(path.join(APP_DIR, "src/app/gifts.tsx"), "utf8");

  assert.match(layout, /<Tabs\.Screen name="gifts" options=\{\{ title: "GiftStore" \}\} \/>/);
  assert.match(layout, /<Tabs\.Screen name="wallet" options=\{\{ title: "Wallets" \}\} \/>/);
  assert.doesNotMatch(layout, /<Tabs\.Screen[^>]*name="gifts"[^>]*href:\s*null/);
  assert.doesNotMatch(layout, /<Tabs\.Screen[^>]*name="wallet"[^>]*href:\s*null/);
  assert.doesNotMatch(layout, /<Tabs\.Screen[^>]*name="stickers"[^>]*href:\s*null/);

  assert.match(settings, /label:\s*"Gift Store"[\s\S]*?route:\s*"\/gifts"/);
  assert.match(settings, /label:\s*"Sticker Store"[\s\S]*?route:\s*"\/stickers"/);
  assert.match(settings, /label:\s*"Wallets"[\s\S]*?route:\s*"\/wallet"/);
  assert.match(settings, /lastNavRef/);

  assert.match(wallet, /title="Wallet"/);
  assert.doesNotMatch(wallet, /label="(?:Store|Send|Receive|Saved)"/);
  assert.match(wallet, /Show all \$\{achievements\.length\} achievements/);
  assert.match(wallet, /router\.push\("\/wallet\/achievements"/);
  assert.match(walletStack, /<Stack\.Screen name="achievements" \/>/);
  assert.match(walletAchievements, /badgesStore\.loadAchievements\(\)/);
  assert.match(walletAchievements, /"in_progress"/);
  assert.match(walletAchievements, /pathname: "\/badge\/\[badgeId\]"/);
  assert.match(gifts, /router\.canGoBack\(\)/);
});

it("auto-loads, caches, deduplicates, handles realtime wallet sync, and resets giftsStore cleanly", async () => {
  giftsStore.reset();
  requests.length = 0;

  routeData.set("/gifts/categories", [{ id: "popular", name: "Popular", itemCount: 1 }]);
  routeData.set("/gifts/featured", { popular: [{ id: "g1", slug: "rose", name: "Rose", coinPrice: 25 }] });
  routeData.set("/gifts", {
    items: [{ id: "g1", slug: "rose", name: "Rose", coinPrice: 25, rarity: "rare", isActive: true }],
    pagination: { page: 1, limit: 30, total: 1, totalPages: 1, hasMore: false },
  });
  routeData.set("/gifts/wallet/me", {
    balance: 200,
    availableBalance: 200,
    currency: "Coins",
    totalSpent: 0,
    totalDebits: 0,
    totalReceived: 0,
    totalCredits: 200,
    canClaimDailyBonus: true,
  });
  routeData.set("/gifts/favorites/me", []);

  await Promise.all([
    giftsStore.ensureBaseLoaded(),
    giftsStore.ensureBaseLoaded(),
  ]);
  const initialCallCount = requests.length;
  assert.equal(initialCallCount, 5);
  assert.equal(giftsStore.getState().catalog.length, 1);
  assert.equal(giftsStore.getState().categories.length, 1);
  assert.equal(giftsStore.getState().wallet?.balance, 200);

  // Returning within cache TTL uses cached data without firing redundant calls
  await giftsStore.ensureBaseLoaded();
  assert.equal(requests.length, initialCallCount);

  // Realtime wallet event updates store immediately
  giftsStore.startRealtime();
  socketHandlers?.onGiftWalletUpdated?.({ balance: 175, availableBalance: 175 });
  assert.equal(giftsStore.getState().wallet?.balance, 175);

  // Send gift updates wallet and transaction list
  routeData.set("/gifts/send", {
    gift: { id: "g1", slug: "rose", name: "Rose", coinPrice: 25 },
    wallet: { balance: 150, totalSpent: 25, totalReceived: 0 },
    transaction: { id: "tx-1", type: "gift_sent", amount: 25, balanceAfter: 150 },
  });
  routeData.set("/gifts/wallet/me", {
    balance: 150,
    availableBalance: 150,
    currency: "Coins",
    totalSpent: 25,
    totalDebits: 25,
    totalReceived: 0,
    totalCredits: 200,
    canClaimDailyBonus: true,
  });

  await giftsStore.sendGift({
    recipientId: "u2",
    giftId: "g1",
    chatType: "direct",
    idempotencyKey: "k1",
  });
  assert.equal(giftsStore.getState().wallet?.balance, 150);
  assert.equal(giftsStore.getState().transactions[0]?.id, "tx-1");

  // Logout reset clears cached data & disconnects realtime listener
  giftsStore.reset();
  assert.equal(giftsStore.getState().catalog.length, 0);
  assert.equal(giftsStore.getState().wallet, null);
  assert.equal(socketHandlers, null);
});

it("keeps Sticker Marketplace matched to Gift Store UI, Saira-only, cached, and live-synced with chat composer", async () => {
  const stickersScreen = fs.readFileSync(path.join(APP_DIR, "src/app/stickers.tsx"), "utf8");
  const pickerSheet = fs.readFileSync(path.join(APP_DIR, "src/components/chat/StickerPickerSheet.tsx"), "utf8");
  const stickersStoreSrc = fs.readFileSync(path.join(APP_DIR, "src/lib/stickers/stickersStore.ts"), "utf8");

  assert.match(stickersScreen, /ScreenHeader/);
  assert.match(stickersScreen, /SettingsGroup/);
  assert.match(stickersScreen, /SectionTitle/);
  assert.match(stickersScreen, /\bSetting\b/);
  assert.match(stickersScreen, /ActionButton/);
  assert.match(stickersScreen, /HeaderPill/);
  assert.match(stickersScreen, /ensureMarketplaceLoaded/);
  assert.doesNotMatch(stickersScreen, /RefreshControl|Refresh coin balance/);
  assert.doesNotMatch(stickersScreen, /secondaryFonts|rgba\(|#[0-9a-fA-F]{3,8}/);
  assert.match(pickerSheet, /useStickersStore/);
  assert.match(stickersStoreSrc, /ensureMarketplaceLoaded/);

  // Functional cache, install -> library/composer live sync, uninstall, and reset test
  stickersStore.reset();
  requests.length = 0;

  const samplePack = {
    _id: "pack-live-1",
    name: "Cats Pack",
    category: "reactions",
    stickersCount: 1,
    isPremium: false,
    isInstalled: false,
    stickers: [{ _id: "stk-1", name: "Wave", url: "/uploads/wave.webp" }],
  };
  routeData.set("/stickers/discover", { featured: [samplePack], trending: [], popular: [], newest: [] });
  routeData.set("/stickers/packs", {
    packs: [samplePack],
    pagination: { hasMore: false, page: 1, limit: 24, total: 1, totalPages: 1 },
  });
  routeData.set("/stickers/categories", [{ id: "reactions", slug: "reactions", name: "Reactions", count: 1 }]);
  routeData.set("/stickers/library", []);
  routeData.set("/stickers/favorites", []);
  routeData.set("/stickers/recent", []);
  routeData.set("/gifts/wallet/me", { balance: 120 });
  routeData.set("/stickers/creators/my-packs", []);

  await Promise.all([
    stickersStore.ensureMarketplaceLoaded(),
    stickersStore.ensureMarketplaceLoaded(),
  ]);
  const initialCalls = requests.length;
  assert.equal(initialCalls, 7);
  assert.equal(stickersStore.getState().packs.length, 1);
  assert.equal(stickersStore.getState().library.length, 0);

  // Return visit inside TTL uses cache without redundant API requests
  await stickersStore.ensureMarketplaceLoaded();
  assert.equal(requests.length, initialCalls);

  // Installing updates library immediately for Chat composer StickerPickerSheet
  routeData.set("/stickers/packs/pack-live-1/install", { installed: true });
  routeData.set("/stickers/library", [{ ...samplePack, isInstalled: true }]);
  await stickersStore.installPack(samplePack);
  assert.equal(stickersStore.getState().library.length, 1);
  assert.equal(stickersStore.getState().library[0].stickers?.[0]?.name, "Wave");
  assert.equal(stickersStore.getState().packs[0].isInstalled, true);

  // Uninstalling updates installed status & removes from library cleanly
  await stickersStore.uninstallPack("pack-live-1");
  assert.equal(stickersStore.getState().library.length, 0);
  assert.equal(stickersStore.getState().packs[0].isInstalled, false);

  stickersStore.reset();
  assert.equal(stickersStore.getState().packs.length, 0);
});
