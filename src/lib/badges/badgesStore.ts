import { useSyncExternalStore } from "react";
import { getErrorMessage } from "../api/client";
import { notificationSocket } from "../realtime/notificationSocket";
import {
  badgesApi,
  type AchievementProgress,
  type BadgeItem,
  type BadgeVisibility,
  type EarnedBadge,
} from "../api/badges.api";

const CACHE_MS = 45_000;

export type PublicUserBadges = {
  badges: EarnedBadge[];
  featuredBadge: BadgeItem | null;
};

export type BadgesState = {
  catalog: BadgeItem[];
  categories: string[];
  myBadges: EarnedBadge[];
  achievements: AchievementProgress[];
  featuredBadge: BadgeItem | null;
  visibility: BadgeVisibility;
  stats: {
    totalBadges: number;
    unlockedCount: number;
    inProgressCount: number;
    completionPercentage: number;
  };
  users: Record<string, PublicUserBadges>;
  userLoadedAt: Record<string, number>;
  loadingUsers: Record<string, boolean>;
  userErrors: Record<string, string>;
  loadingCatalog: boolean;
  loadingMine: boolean;
  loadingAchievements: boolean;
  errors: { catalog?: string; mine?: string; achievements?: string };
  error?: string;
  loadedAt: { catalog: number; mine: number; achievements: number };
};

const initial: BadgesState = {
  catalog: [],
  categories: [],
  myBadges: [],
  achievements: [],
  featuredBadge: null,
  visibility: "public",
  stats: { totalBadges: 0, unlockedCount: 0, inProgressCount: 0, completionPercentage: 0 },
  users: {},
  userLoadedAt: {},
  loadingUsers: {},
  userErrors: {},
  loadingCatalog: false,
  loadingMine: false,
  loadingAchievements: false,
  errors: {},
  loadedAt: { catalog: 0, mine: 0, achievements: 0 },
};

let state = initial;
const listeners = new Set<() => void>();
const inFlight = new Map<string, Promise<unknown>>();
let socketUnsubscribe: (() => void) | null = null;

const emit = () => listeners.forEach((listener) => listener());
const patchState = (patch: Partial<BadgesState>) => {
  state = { ...state, ...patch };
  emit();
};
const cacheFresh = (key: keyof BadgesState["loadedAt"]) =>
  Date.now() - state.loadedAt[key] < CACHE_MS;

const attachBadgeRealtime = () => {
  if (socketUnsubscribe) return;
  socketUnsubscribe = notificationSocket.subscribe({
    onConnected() {
      if (state.loadedAt.mine) {
        patchState({ loadedAt: { ...state.loadedAt, mine: 0, achievements: 0 } });
        void badgesStore.loadMine(true).catch(() => {});
        void badgesStore.loadAchievements(true).catch(() => {});
      }
    },
    onBadgeUnlocked() {
      patchState({ loadedAt: { ...state.loadedAt, mine: 0, achievements: 0 } });
      void badgesStore.loadMine(true).catch(() => {});
      void badgesStore.loadAchievements(true).catch(() => {});
    },
    onBadgeProgress(progress) {
      const completed = progress.currentProgress >= progress.targetProgress;
      patchState({
        achievements: state.achievements.map((achievement) => achievement.slug === progress.badgeSlug
          ? { ...achievement, currentProgress: progress.currentProgress, targetProgress: progress.targetProgress, percentage: progress.percentage, isUnlocked: completed }
          : achievement),
      });
    },
    onBadgeRevoked() {
      patchState({ loadedAt: { ...state.loadedAt, mine: 0, achievements: 0 } });
      void badgesStore.loadMine(true).catch(() => {});
      void badgesStore.loadAchievements(true).catch(() => {});
    },
    onBadgeCatalogUpdated() {
      patchState({ loadedAt: { ...state.loadedAt, catalog: 0, achievements: 0 } });
      void badgesStore.loadCatalog(true).catch(() => {});
      void badgesStore.loadAchievements(true).catch(() => {});
    },
  });
};

async function dedupe<T>(key: string, task: () => Promise<T>): Promise<T> {
  const current = inFlight.get(key) as Promise<T> | undefined;
  if (current) return current;
  const promise = task().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

export const badgesStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getState: () => state,

  async loadCatalog(force = false) {
    if (!force && cacheFresh("catalog")) return state.catalog;
    return dedupe("catalog", async () => {
      patchState({ loadingCatalog: true, errors: { ...state.errors, catalog: undefined } });
      try {
        const data = await badgesApi.getCatalog();
        patchState({ catalog: data.badges ?? [], categories: data.categories ?? [], errors: { ...state.errors, catalog: undefined }, loadedAt: { ...state.loadedAt, catalog: Date.now() } });
        return state.catalog;
      } catch (error) {
        const message = getErrorMessage(error);
        patchState({ error: message, errors: { ...state.errors, catalog: message } });
        throw error;
      } finally {
        patchState({ loadingCatalog: false });
      }
    });
  },

  async loadMine(force = false) {
    if (!force && cacheFresh("mine")) return state.myBadges;
    return dedupe("mine", async () => {
      patchState({ loadingMine: true, errors: { ...state.errors, mine: undefined } });
      try {
        const data = await badgesApi.getMine();
        patchState({ myBadges: data.badges ?? [], featuredBadge: data.featuredBadge ?? null, visibility: data.badgeVisibility ?? "public", errors: { ...state.errors, mine: undefined }, loadedAt: { ...state.loadedAt, mine: Date.now() } });
        return state.myBadges;
      } catch (error) {
        const message = getErrorMessage(error);
        patchState({ error: message, errors: { ...state.errors, mine: message } });
        throw error;
      } finally {
        patchState({ loadingMine: false });
      }
    });
  },

  async loadAchievements(force = false) {
    if (!force && cacheFresh("achievements")) return state.achievements;
    return dedupe("achievements", async () => {
      patchState({ loadingAchievements: true, errors: { ...state.errors, achievements: undefined } });
      try {
        const data = await badgesApi.getAchievements();
        patchState({ achievements: data.achievements ?? [], stats: data.stats ?? state.stats, errors: { ...state.errors, achievements: undefined }, loadedAt: { ...state.loadedAt, achievements: Date.now() } });
        return state.achievements;
      } catch (error) {
        const message = getErrorMessage(error);
        patchState({ error: message, errors: { ...state.errors, achievements: message } });
        throw error;
      } finally {
        patchState({ loadingAchievements: false });
      }
    });
  },

  async loadOverview(force = false) {
    attachBadgeRealtime();
    const results = await Promise.allSettled([
      this.loadCatalog(force),
      this.loadMine(force),
      this.loadAchievements(force),
    ]);
    return results.some((result) => result.status === "fulfilled");
  },

  async loadUser(userId: string, force = false) {
    if (!userId) return null;
    if (!force && state.users[userId] && Date.now() - (state.userLoadedAt[userId] || 0) < CACHE_MS) return state.users[userId];
    return dedupe(`user:${userId}`, async () => {
      patchState({ loadingUsers: { ...state.loadingUsers, [userId]: true }, userErrors: { ...state.userErrors, [userId]: "" } });
      try {
        const result = await badgesApi.getForUser(userId);
        patchState({ users: { ...state.users, [userId]: result }, userLoadedAt: { ...state.userLoadedAt, [userId]: Date.now() }, userErrors: { ...state.userErrors, [userId]: "" } });
        return result;
      } catch (error) {
        patchState({ userErrors: { ...state.userErrors, [userId]: getErrorMessage(error) } });
        throw error;
      } finally {
        patchState({ loadingUsers: { ...state.loadingUsers, [userId]: false } });
      }
    });
  },

  async setFeatured(badgeId: string | null) {
    return dedupe("featured", async () => {
      const previousFeatured = state.featuredBadge;
      const previousBadges = state.myBadges;
      const selected = badgeId
        ? state.myBadges
            .map((entry) => entry.badge ?? entry)
            .find((badge) => (badge.slug === badgeId || badge._id === badgeId) && "description" in badge) as BadgeItem | undefined ?? null
        : null;
      patchState({ featuredBadge: selected, myBadges: state.myBadges.map((entry) => ({ ...entry, isFeatured: badgeId ? (entry.badge?.slug ?? entry.badgeSlug ?? entry.slug) === badgeId || String(entry.badge?._id ?? entry.badgeId) === badgeId : false })) });
      try {
        const result = await badgesApi.setFeatured(badgeId);
        patchState({ featuredBadge: result.featuredBadge ?? null });
        return result.featuredBadge ?? null;
      } catch (error) {
        patchState({ featuredBadge: previousFeatured, myBadges: previousBadges });
        throw error;
      }
    });
  },

  async setVisibility(visibility: BadgeVisibility) {
    return dedupe("visibility", async () => {
      const previous = state.visibility;
      patchState({ visibility });
      try {
        const result = await badgesApi.setVisibility(visibility);
        patchState({ visibility: result.visibility });
        return result.visibility;
      } catch (error) {
        patchState({ visibility: previous });
        throw error;
      }
    });
  },
};

export function useBadgesStore(): BadgesState {
  return useSyncExternalStore(badgesStore.subscribe, badgesStore.getState, badgesStore.getState);
}
