import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-badges-int-test-${process.pid}`);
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

describe("Badges API, Token Auth Refresh, Store Sync, and Navigation", () => {
  let server;
  let baseUrl;
  let originalLoad;

  let tokenStorage;
  let authState;
  let clientMod;
  let badgesApi;
  let normalizeEarnedBadgeCollection;
  let badgesStore;

  const secureMap = new Map();
  const asyncMap = new Map();
  let unauthorizedCount = 0;

  let state = {};
  const requests = [];

  const resetServerState = () => {
    requests.length = 0;
    const badge1 = {
      _id: "660000000000000000000001",
      slug: "first_message",
      name: "First Words",
      description: "Sent your first message",
      icon: "MessageSquare",
      category: "messaging",
      rarity: "common",
      color: "#94a3b8",
      criteria: { type: "messages_sent", threshold: 1, description: "Send 1 message" },
      rewards: { coins: 20, title: "New Voice" },
    };
    const badge2 = {
      _id: "660000000000000000000002",
      slug: "chat_enthusiast",
      name: "Chat Enthusiast",
      description: "Sent 100 messages",
      icon: "MessageCircle",
      category: "messaging",
      rarity: "uncommon",
      color: "#22c55e",
      criteria: { type: "messages_sent", threshold: 100, description: "Send 100 messages" },
      rewards: { coins: 50, title: "Chatterbox" },
    };
    const badge3 = {
      _id: "660000000000000000000003",
      slug: "streak_master",
      name: "Streak Master",
      description: "15 day streak",
      icon: "Flame",
      category: "activity",
      rarity: "legendary",
      color: "#f59e0b",
      criteria: { type: "streak_days", threshold: 15, description: "15 day streak" },
      rewards: { coins: 400, title: "Unstoppable" },
    };
    const badge4 = {
      _id: "660000000000000000000004",
      slug: "welcome_voice",
      name: "Welcome Voice",
      description: "Join the conversation",
      icon: "MessageSquare",
      category: "messaging",
      rarity: "common",
      criteria: { type: "messages_sent", threshold: 1 },
      rewards: { coins: 10 },
    };

    state = {
      validAccessToken: "access-token-v1",
      validRefreshToken: "refresh-token-v1",
      refreshCalls: 0,
      failRefreshWith401: false,
      failVisibilityWith500: false,
      failFeaturedWith500: false,
      failUserBadges: false,
      simulateErrorOnCatalog: null,
      featuredBadge: badge1,
      badgeVisibility: "public",
      catalog: [badge1, badge2, badge3, badge4],
      earned: [
        {
          _id: "ub-1",
          badgeId: badge1._id,
          badgeSlug: badge1.slug,
          name: badge1.name,
          description: badge1.description,
          icon: badge1.icon,
          category: badge1.category,
          rarity: badge1.rarity,
          color: badge1.color,
          rewards: badge1.rewards,
          unlockedAt: "2026-12-01T10:00:00.000Z",
          isFeatured: true,
          badge: badge1,
        },
        {
          _id: "ub-2",
          badgeId: badge2._id,
          badgeSlug: badge2.slug,
          name: badge2.name,
          description: badge2.description,
          icon: badge2.icon,
          category: badge2.category,
          rarity: badge2.rarity,
          color: badge2.color,
          rewards: badge2.rewards,
          unlockedAt: "2026-12-02T10:00:00.000Z",
          isFeatured: false,
          badge: badge2,
        },
      ],
      achievements: [
        {
          ...badge1,
          isUnlocked: true,
          unlockedAt: "2026-12-01T10:00:00.000Z",
          isFeatured: true,
          currentProgress: 1,
          targetProgress: 1,
          percentage: 100,
        },
        {
          ...badge2,
          isUnlocked: true,
          unlockedAt: "2026-12-02T10:00:00.000Z",
          isFeatured: false,
          currentProgress: 100,
          targetProgress: 100,
          percentage: 100,
        },
        {
          ...badge3,
          isUnlocked: false,
          unlockedAt: null,
          isFeatured: false,
          currentProgress: 4,
          targetProgress: 15,
          percentage: 27,
        },
        {
          ...badge4,
          isUnlocked: false,
          unlockedAt: null,
          isFeatured: false,
          currentProgress: 0,
          targetProgress: 1,
          percentage: 0,
        },
      ],
    };
  };

  before(async () => {
    resetServerState();
    server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const body = rawBody ? JSON.parse(rawBody) : {};
      const url = req.url || "/";
      const authHeader = req.headers.authorization || "";
      requests.push({ method: req.method, url, authHeader, body });

      const sendJson = (status, payload) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      if (req.method === "POST" && url === "/api/v1/auth/refresh") {
        state.refreshCalls += 1;
        if (state.failRefreshWith401) {
          return sendJson(401, { success: false, message: "Refresh expired" });
        }
        const incoming = body.refreshToken || req.headers["x-refresh-token"];
        if (incoming !== state.validRefreshToken) {
          return sendJson(401, { success: false, message: "Invalid refresh token" });
        }
        state.validAccessToken = `access-token-v${state.refreshCalls + 1}`;
        state.validRefreshToken = `refresh-token-v${state.refreshCalls + 1}`;
        return sendJson(200, {
          success: true,
          data: {
            token: {
              accessToken: state.validAccessToken,
              refreshToken: state.validRefreshToken,
            },
          },
        });
      }

      if (authHeader !== `Bearer ${state.validAccessToken}`) {
        return sendJson(401, { success: false, message: "Unauthorized" });
      }

      if (req.method === "GET" && url === "/api/v1/badges") {
        if (state.simulateErrorOnCatalog) {
          const code = state.simulateErrorOnCatalog;
          return sendJson(code, { success: false });
        }
        return sendJson(200, {
          success: true,
          data: {
            badges: state.catalog,
            categories: ["messaging", "activity"],
          },
        });
      }

      if (req.method === "GET" && url === "/api/v1/badges/my") {
        return sendJson(200, {
          success: true,
          data: {
            badges: state.earned,
            featuredBadge: state.featuredBadge,
            badgeVisibility: state.badgeVisibility,
          },
        });
      }

      if (req.method === "GET" && url === "/api/v1/badges/achievements") {
        return sendJson(200, {
          success: true,
          data: {
            achievements: state.achievements,
            achieved: state.achievements.filter((a) => a.isUnlocked),
            inProgress: state.achievements.filter((a) => !a.isUnlocked),
            stats: {
              totalBadges: state.catalog.length,
              unlockedCount: 2,
              inProgressCount: 1,
              completionPercentage: 67,
              streak: 5,
            },
          },
        });
      }

      if (req.method === "GET" && url.startsWith("/api/v1/badges/user/")) {
        const uid = decodeURIComponent(url.split("/").pop() || "");
        if (uid === "error-user" && state.failUserBadges) {
          return sendJson(500, { success: false, message: "Badge service unavailable" });
        }
        if (uid === "empty-user") {
          return sendJson(200, { success: true, data: { badges: [], featuredBadge: null, visibility: "visible" } });
        }
        if (uid === "private-user") {
          return sendJson(200, { success: true, data: { badges: [], featuredBadge: null, visibility: "hidden" } });
        }
        return sendJson(200, {
          success: true,
          data: { badges: [state.earned[0]], featuredBadge: state.catalog[0], visibility: "visible" },
        });
      }

      if (req.method === "PATCH" && url === "/api/v1/badges/featured") {
        if (state.failFeaturedWith500) {
          return sendJson(500, { success: false, message: "Server failure" });
        }
        if (body.badgeId === "none") {
          state.featuredBadge = null;
          state.earned = state.earned.map((e) => ({ ...e, isFeatured: false }));
          return sendJson(200, { success: true, data: { featuredBadge: null } });
        }
        const match = state.earned.find(
          (e) => e.badgeSlug === body.badgeId || e.badgeId === body.badgeId,
        );
        if (!match) {
          return sendJson(400, { success: false, message: "You have not unlocked this badge yet." });
        }
        state.featuredBadge = match.badge;
        state.earned = state.earned.map((e) => ({
          ...e,
          isFeatured: e.badgeSlug === match.badgeSlug,
        }));
        return sendJson(200, {
          success: true,
          data: { featuredBadge: state.featuredBadge },
        });
      }

      if (req.method === "PATCH" && url === "/api/v1/badges/visibility") {
        if (state.failVisibilityWith500) {
          return sendJson(500, { success: false, message: "Failed to update visibility" });
        }
        if (!["public", "contacts", "private"].includes(body.visibility)) {
          return sendJson(422, { success: false, message: "Invalid visibility" });
        }
        state.badgeVisibility = body.visibility;
        return sendJson(200, {
          success: true,
          data: { visibility: state.badgeVisibility },
        });
      }

      if (req.method === "GET" && url.startsWith("/api/v1/badges/")) {
        const badgeId = decodeURIComponent(url.split("/").pop() || "");
        const found = state.catalog.find(
          (b) => b.slug === badgeId || b._id === badgeId,
        );
        if (!found) {
          return sendJson(404, { success: false, message: "Badge not found" });
        }
        return sendJson(200, { success: true, data: found });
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
      "lib/api/badges.api.ts",
      "lib/badges/badgesStore.ts",
    ]) {
      transpile(rel);
    }

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "axios") {
        return axiosMod;
      }
      if (request === "react-native") {
        return { Platform: { OS: "ios" } };
      }
      if (request === "expo-constants") {
        return { expoConfig: {} };
      }
      if (request === "expo-device") {
        return { isDevice: true };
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
      if (
        request === "../realtime/notificationSocket" &&
        parent?.filename.startsWith(OUT_DIR)
      ) {
        return {
          notificationSocket: {
            subscribe: () => () => {},
          },
        };
      }
      if (request === "react") {
        return {
          useSyncExternalStore: (sub, getSnap) => getSnap(),
        };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    const req = createRequire(import.meta.url);
    tokenStorage = req(path.join(OUT_DIR, "lib/storage/tokenStorage.js")).tokenStorage;
    authState = req(path.join(OUT_DIR, "lib/storage/authState.js")).authState;
    clientMod = req(path.join(OUT_DIR, "lib/api/client.js"));
    badgesApi = req(path.join(OUT_DIR, "lib/api/badges.api.js")).badgesApi;
    normalizeEarnedBadgeCollection = req(
      path.join(OUT_DIR, "lib/api/badges.api.js"),
    ).normalizeEarnedBadgeCollection;
    badgesStore = req(path.join(OUT_DIR, "lib/badges/badgesStore.js")).badgesStore;

    clientMod.setUnauthorizedHandler(() => {
      unauthorizedCount += 1;
    });
  });

  after(async () => {
    Module._load = originalLoad;
    if (server) await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    resetServerState();
    unauthorizedCount = 0;
    badgesStore.reset();
    await tokenStorage.clear();
    await tokenStorage.setTokens({
      accessToken: "access-token-v1",
      refreshToken: "refresh-token-v1",
    });
    authState.set(true);
  });

  it("loads overview, sends Bearer token, updates/replaces/clears featured badge, and updates visibility with rollback", async () => {
    const ok = await badgesStore.loadOverview(true);
    assert.equal(ok, true);

    let snap = badgesStore.getState();
    const earnedRecords = normalizeEarnedBadgeCollection([
      ...snap.myBadges,
      snap.myBadges[0],
    ]);
    assert.equal(earnedRecords.length, 2, "duplicate awards should render once");
    assert.ok(
      earnedRecords.some(({ badge }) => badge.slug === "first_message"),
      "a featured earned badge remains in the earned collection",
    );
    assert.equal(snap.catalog.length, 4);
    assert.equal(snap.myBadges.length, 2);
    assert.equal(snap.achievements.length, 4);
    assert.equal(snap.stats.totalBadges, 4);
    assert.equal(snap.stats.unlockedCount, 2);
    assert.equal(snap.stats.inProgressCount, 1);
    assert.equal(snap.stats.lockedCount, 1);
    assert.equal(snap.stats.streak, 5);
    assert.equal(snap.featuredBadge?.slug, "first_message");
    assert.equal(snap.visibility, "public");

    // Verify Bearer header on requests
    assert.ok(
      requests.some(
        (r) =>
          r.url === "/api/v1/badges" &&
          r.authHeader === "Bearer access-token-v1",
      ),
    );

    // Replace featured badge
    await badgesStore.setFeatured("chat_enthusiast");
    snap = badgesStore.getState();
    assert.equal(snap.featuredBadge?.slug, "chat_enthusiast");

    // Reject unearned badge selection client-side before sending invalid request
    await assert.rejects(
      badgesStore.setFeatured("streak_master"),
      /not unlocked/i,
    );
    assert.equal(badgesStore.getState().featuredBadge?.slug, "chat_enthusiast");

    // Clear featured badge ("none")
    await badgesStore.setFeatured(null);
    assert.equal(badgesStore.getState().featuredBadge, null);

    // Update visibility
    await badgesStore.setVisibility("contacts");
    assert.equal(badgesStore.getState().visibility, "contacts");

    // Visibility failure rolls back UI state
    state.failVisibilityWith500 = true;
    await assert.rejects(badgesStore.setVisibility("private"));
    assert.equal(badgesStore.getState().visibility, "contacts");

    // User badges & single badge detail & 404
    const publicUser = await badgesStore.loadUser("u-public", true);
    assert.equal(publicUser?.badges.length, 1);
    assert.equal(publicUser?.visibility, "visible");
    assert.ok(requests.some((r) => r.url === "/api/v1/badges/user/u-public"));
    const privateUser = await badgesStore.loadUser("private-user", true);
    assert.equal(privateUser?.badges.length, 0);
    assert.equal(privateUser?.featuredBadge, null);
    assert.equal(privateUser?.visibility, "hidden");
    assert.equal(badgesStore.getState().users["u-public"].badges.length, 1);
    assert.equal(badgesStore.getState().users["private-user"].badges.length, 0);

    const emptyUser = await badgesStore.loadUser("empty-user", true);
    assert.equal(emptyUser?.badges.length, 0);
    assert.equal(emptyUser?.visibility, "visible");

    state.failUserBadges = true;
    await assert.rejects(badgesStore.loadUser("error-user", true), /temporarily unavailable/i);
    assert.equal(badgesStore.getState().loadingUsers["error-user"], false);
    assert.match(badgesStore.getState().userErrors["error-user"], /temporarily unavailable/i);
    state.failUserBadges = false;
    const retriedUser = await badgesStore.loadUser("error-user", true);
    assert.equal(retriedUser?.visibility, "visible");

    const detail = await badgesApi.getBadgeDetails("streak_master");
    assert.equal(detail.name, "Streak Master");
    await assert.rejects(badgesApi.getBadgeDetails("missing_badge"), /not found/i);
  });

  it("refreshes an expired access token with single-flight POST /auth/refresh across concurrent badge calls", async () => {
    // Store an expired access token while refresh token is valid
    await tokenStorage.setTokens({
      accessToken: "expired-access-token",
      refreshToken: "refresh-token-v1",
    });

    const ok = await badgesStore.loadOverview(true);
    assert.equal(ok, true);
    assert.equal(state.refreshCalls, 1, "Concurrent 401s must share a single refresh call");
    assert.equal(unauthorizedCount, 0);
    assert.equal(authState.get(), true);
    assert.equal(badgesStore.getState().catalog.length, 4);
    assert.equal(await tokenStorage.get(), "access-token-v2");
  });

  it("does not clear session on ordinary badge errors (422, 429, 500), and logs out only when refresh fails", async () => {
    state.simulateErrorOnCatalog = 429;
    await assert.rejects(badgesApi.getBadgeCatalog(), /Too many badge requests/i);
    assert.equal(unauthorizedCount, 0);
    assert.equal(authState.get(), true);

    state.simulateErrorOnCatalog = 500;
    await assert.rejects(badgesApi.getBadgeCatalog(), /temporarily unavailable/i);
    assert.equal(unauthorizedCount, 0);
    assert.equal(authState.get(), true);

    // Now simulate expired access token + failed refresh -> session expires cleanly
    state.failRefreshWith401 = true;
    await tokenStorage.setTokens({
      accessToken: "expired-access-token",
      refreshToken: "refresh-token-v1",
    });
    await assert.rejects(badgesApi.getBadgeCatalog());
    assert.equal(unauthorizedCount, 1);
    assert.equal(authState.get(), false);
  });

  it("ensures badges routes are registered without href: null, Settings navigates to /badges, and Badges UI follows Saira + theme tokens", () => {
    const layout = fs.readFileSync(path.join(APP_DIR, "src/app/_layout.tsx"), "utf8");
    const settings = fs.readFileSync(path.join(APP_DIR, "src/app/settings.tsx"), "utf8");
    const badgesUi = fs.readFileSync(path.join(APP_DIR, "src/app/badges.tsx"), "utf8");
    const contactUi = fs.readFileSync(path.join(APP_DIR, "src/app/contact/[userId].tsx"), "utf8");
    const sharedBadgeCard = fs.readFileSync(path.join(APP_DIR, "src/components/badges/BadgeCollectionCard.tsx"), "utf8");

    assert.doesNotMatch(layout, /<Tabs\.Screen[^>]*name="badges(?:\/[^"]*)?"[^>]*href:\s*null/);
    assert.doesNotMatch(layout, /<Tabs\.Screen[^>]*name="badge\/\[badgeId\]"[^>]*href:\s*null/);
    assert.match(layout, /badgesStore\.reset\(\)/);
    assert.match(settings, /route:\s*"\/badges"/);
    assert.doesNotMatch(badgesUi, /Poppins/i);
    assert.doesNotMatch(badgesUi, /rgba\(/i);
    assert.match(badgesUi, /SairaText/);
    assert.match(badgesUi, /usePalette/);
    assert.match(badgesUi, /<BadgeCollectionCard/);
    assert.match(contactUi, /<BadgeCollectionCard/);
    assert.match(contactUi, /params:\s*\{\s*badgeId(?::\s*id)?,\s*userId\s*\}/);
    assert.match(sharedBadgeCard, /SairaText/);
    assert.match(sharedBadgeCard, /BadgeArtwork/);
  });

  it("ensures web/mobile badge parity across artwork registry, rarity/category tokens, visibility controls, detail view, and store revocation", () => {
    const artworkRegistry = fs.readFileSync(path.join(APP_DIR, "src/components/badges/badgeArtworkRegistry.tsx"), "utf8");
    const badgeTokens = fs.readFileSync(path.join(APP_DIR, "src/components/badges/badgeTokens.ts"), "utf8");
    const badgeArtwork = fs.readFileSync(path.join(APP_DIR, "src/components/badges/BadgeArtwork.tsx"), "utf8");
    const badgesUi = fs.readFileSync(path.join(APP_DIR, "src/app/badges.tsx"), "utf8");
    const badgeDetail = fs.readFileSync(path.join(APP_DIR, "src/app/badge/[badgeId].tsx"), "utf8");
    const storeSrc = fs.readFileSync(path.join(APP_DIR, "src/lib/badges/badgesStore.ts"), "utf8");

    for (const slug of [
      "first_message",
      "chat_enthusiast",
      "chat_master",
      "social_butterfly",
      "group_creator",
      "community_builder",
      "story_creator",
      "streak_master",
      "generous_heart",
      "sticker_collector",
      "early_adopter",
      "verified_official",
      "vip_member",
      "friendly_face",
      "reply_champion",
      "group_leader",
      "story_star",
      "sticker_lover",
      "default",
    ]) {
      assert.ok(artworkRegistry.includes(`${slug}:`), `Missing SVG artwork entry: ${slug}`);
    }
    assert.ok(artworkRegistry.includes('"storyteller"'), "Missing storyteller alias");

    for (const rarity of ["common", "uncommon", "rare", "epic", "legendary", "mythic"]) {
      assert.ok(badgeTokens.includes(`${rarity}:`), `Missing rarity token: ${rarity}`);
    }
    for (const cat of [
      "messaging",
      "social",
      "group",
      "community",
      "creator",
      "engagement",
      "activity",
      "special_event",
      "official",
      "admin_awarded",
    ]) {
      assert.ok(badgeTokens.includes(`${cat}:`), `Missing category label: ${cat}`);
    }

    assert.doesNotMatch(artworkRegistry, /rgba\(/i);
    assert.doesNotMatch(badgeTokens, /rgba\(/i);
    assert.doesNotMatch(badgeArtwork, /rgba\(/i);
    assert.doesNotMatch(badgeDetail, /Poppins/i);
    assert.doesNotMatch(badgeDetail, /rgba\(/i);

    assert.match(badgeArtwork, /isFeatured/);
    assert.match(badgeArtwork, /inProgress/);
    assert.match(badgeArtwork, /muted/);
    assert.match(badgeArtwork, /onError/);

    const achievementsUi = fs.readFileSync(path.join(APP_DIR, "src/app/wallet/achievements.tsx"), "utf8");
    const badgeSkeletons = fs.readFileSync(path.join(APP_DIR, "src/components/badges/BadgeSkeletons.tsx"), "utf8");

    assert.match(badgesUi, /BADGE_VISIBILITY_OPTIONS/);
    assert.match(badgesUi, /getRarityToken/);
    assert.match(badgesUi, /formatCategoryLabel/);
    assert.match(badgesUi, /statsGrid/);
    assert.match(badgesUi, /BadgesOverviewSkeleton/);
    assert.match(badgesUi, /BadgeGridSkeleton/);
    assert.match(badgesUi, /FlatList/);
    assert.match(badgesUi, /useSafeAreaInsets/);
    assert.match(badgesUi, /\/wallet\/achievements/);
    assert.doesNotMatch(achievementsUi, /Poppins/i);
    assert.doesNotMatch(achievementsUi, /rgba\(/i);
    assert.doesNotMatch(badgeSkeletons, /Poppins/i);
    assert.doesNotMatch(badgeSkeletons, /rgba\(/i);
    assert.match(achievementsUi, /AchievementCardsSkeleton/);
    assert.match(achievementsUi, /FlatList/);
    assert.match(achievementsUi, /useSafeAreaInsets/);

    assert.match(badgeDetail, /getRarityToken/);
    assert.match(badgeDetail, /LinearGradient/);
    assert.match(badgeDetail, /How to earn it/);
    assert.match(badgeDetail, /Current progress/);
    assert.match(badgeDetail, /Remaining/);
    assert.match(badgeDetail, /Rewards/);
    assert.match(badgeDetail, /Showcase on profile/);
    assert.match(badgeDetail, /Visibility/);
    assert.match(badgeDetail, /Profile title/);
    assert.match(badgeDetail, /Coin reward/);
    assert.doesNotMatch(badgeDetail, /No requirement details were provided/);

    const badgesApiSrc = fs.readFileSync(path.join(APP_DIR, "src/lib/api/badges.api.ts"), "utf8");
    assert.match(badgesApiSrc, /requirementDescription/);
    assert.match(badgesApiSrc, /remainingProgress/);
    assert.match(badgesApiSrc, /unlockCondition/);
    assert.match(badgesApiSrc, /completionPercentage/);

    assert.match(storeSrc, /onBadgeRevoked\(payload\)/);
    assert.match(storeSrc, /applyExternalPrivacyPatch/);
    assert.match(storeSrc, /refreshUserIfTracked/);
  });

  it("ensures Trusted Devices route, Account & Security navigation, Saira/theme UI, and real-time viewer visibility sync are wired cleanly", () => {
    const layoutSrc = fs.readFileSync(path.join(APP_DIR, "src/app/_layout.tsx"), "utf8");
    const securitySrc = fs.readFileSync(path.join(APP_DIR, "src/app/settings/security.tsx"), "utf8");
    const trustedRouteSrc = fs.readFileSync(path.join(APP_DIR, "src/app/settings/trusted-devices.tsx"), "utf8");
    const trustedScreenSrc = fs.readFileSync(path.join(APP_DIR, "src/components/security/TrustedDevicesScreen.tsx"), "utf8");
    const trustedCardSrc = fs.readFileSync(path.join(APP_DIR, "src/components/security/TrustedDeviceCard.tsx"), "utf8");
    const socketSrc = fs.readFileSync(path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"), "utf8");
    const privacyStoreSrc = fs.readFileSync(path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"), "utf8");

    assert.match(layoutSrc, /name="settings\/trusted-devices"/);
    assert.doesNotMatch(
      layoutSrc,
      /<Tabs\.Screen[^>]*name="settings\/trusted-devices"[^>]*href:\s*null/s,
    );
    assert.match(securitySrc, /go\("\/settings\/trusted-devices"\)/);
    assert.match(trustedRouteSrc, /TrustedDevicesScreen/);
    assert.match(trustedScreenSrc, /listTrustedDevices/);
    assert.match(trustedScreenSrc, /revokeTrustedDevice/);
    assert.match(trustedScreenSrc, /renameDeviceApi/);
    assert.match(trustedScreenSrc, /SairaText/);
    assert.match(trustedScreenSrc, /usePalette/);
    assert.match(trustedScreenSrc, /Location unavailable/);
    assert.doesNotMatch(trustedScreenSrc, /rgba\(|#[0-9a-fA-F]{3,8}/);
    assert.doesNotMatch(trustedCardSrc, /rgba\(|#[0-9a-fA-F]{3,8}/);

    assert.match(socketSrc, /badge:visibility-updated/);
    assert.match(privacyStoreSrc, /badgeVisibility !== "public"/);
  });
});
