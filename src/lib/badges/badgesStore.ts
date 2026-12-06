import { useSyncExternalStore } from "react";
import { getErrorMessage } from "../api/client";
import { notificationSocket } from "../realtime/notificationSocket";
import {
  badgesApi,
  type AchievementProgress,
  type AchievementStats,
  type BadgeItem,
  type BadgeVisibility,
  type EarnedBadge,
} from "../api/badges.api";

const CACHE_MS = 45_000;

export type PublicUserBadges = {
  badges: EarnedBadge[];
  featuredBadge: BadgeItem | null;
  visibility: "visible" | "hidden";
};

export type BadgesState = {
  catalog: BadgeItem[];
  categories: string[];
  myBadges: EarnedBadge[];
  achievements: AchievementProgress[];
  achieved: AchievementProgress[];
  inProgress: AchievementProgress[];
  featuredBadge: BadgeItem | null;
  visibility: BadgeVisibility;
  stats: AchievementStats;
  users: Record<string, PublicUserBadges>;
  userLoadedAt: Record<string, number>;
  loadingUsers: Record<string, boolean>;
  userErrors: Record<string, string>;
  loadingCatalog: boolean;
  loadingMine: boolean;
  loadingAchievements: boolean;
  refreshing: boolean;
  updatingFeatured: boolean;
  updatingVisibility: boolean;
  errors: { catalog?: string; mine?: string; achievements?: string };
  error?: string;
  loadedAt: { catalog: number; mine: number; achievements: number };
};

const createInitialState = (): BadgesState => ({
  catalog: [],
  categories: [],
  myBadges: [],
  achievements: [],
  achieved: [],
  inProgress: [],
  featuredBadge: null,
  visibility: "public",
  stats: {
    totalBadges: 0,
    unlockedCount: 0,
    inProgressCount: 0,
    lockedCount: 0,
    completionPercentage: 0,
    streak: 1,
  },
  users: {},
  userLoadedAt: {},
  loadingUsers: {},
  userErrors: {},
  loadingCatalog: false,
  loadingMine: false,
  loadingAchievements: false,
  refreshing: false,
  updatingFeatured: false,
  updatingVisibility: false,
  errors: {},
  loadedAt: { catalog: 0, mine: 0, achievements: 0 },
});

let state: BadgesState = createInitialState();
let storeEpoch = 0;
const listeners = new Set<() => void>();
const inFlight = new Map<string, Promise<unknown>>();
let socketUnsubscribe: (() => void) | null = null;

const emit = () => listeners.forEach((listener) => listener());
const patchState = (patch: Partial<BadgesState>) => {
  state = { ...state, ...patch };
  emit();
};
const cacheFresh = (key: keyof BadgesState["loadedAt"]) =>
  state.loadedAt[key] > 0 && Date.now() - state.loadedAt[key] < CACHE_MS;

const matchesBadgeRef = (
  award: EarnedBadge,
  badgeRef: string,
): boolean => {
  const ref = badgeRef.trim();
  if (!ref) return false;
  return (
    award.badge?.slug === ref ||
    award.badge?._id === ref ||
    award.badgeSlug === ref ||
    award.slug === ref ||
    String(award.badgeId || "") === ref
  );
};

const syncFeaturedFlag = (
  myBadges: EarnedBadge[],
  featured: BadgeItem | null,
): EarnedBadge[] =>
  myBadges.map((entry) => {
    if (!featured) return { ...entry, isFeatured: false };
    const matched =
      matchesBadgeRef(entry, featured.slug) ||
      matchesBadgeRef(entry, featured._id);
    return { ...entry, isFeatured: matched };
  });

const attachBadgeRealtime = () => {
  if (socketUnsubscribe) return;
  socketUnsubscribe = notificationSocket.subscribe({
    onConnected() {
      if (state.loadedAt.mine > 0) {
        patchState({
          loadedAt: { ...state.loadedAt, mine: 0, achievements: 0 },
        });
        void badgesStore.loadMine(true, { background: true }).catch(() => {});
        void badgesStore
          .loadAchievements(true, { background: true })
          .catch(() => {});
      }
    },
    onBadgeUnlocked() {
      patchState({
        loadedAt: { ...state.loadedAt, mine: 0, achievements: 0 },
      });
      void badgesStore.loadMine(true, { background: true }).catch(() => {});
      void badgesStore
        .loadAchievements(true, { background: true })
        .catch(() => {});
    },
    onBadgeProgress(progress) {
      const completed = progress.currentProgress >= progress.targetProgress;
      const nextAchievements = state.achievements.map((achievement) =>
        achievement.slug === progress.badgeSlug
          ? {
              ...achievement,
              currentProgress: progress.currentProgress,
              targetProgress: progress.targetProgress,
              percentage: progress.percentage,
              isUnlocked: completed,
            }
          : achievement,
      );
      patchState({
        achievements: nextAchievements,
        achieved: nextAchievements.filter((a) => a.isUnlocked),
        inProgress: nextAchievements.filter((a) => !a.isUnlocked),
      });
    },
    onBadgeRevoked() {
      patchState({
        loadedAt: { ...state.loadedAt, mine: 0, achievements: 0 },
      });
      void badgesStore.loadMine(true, { background: true }).catch(() => {});
      void badgesStore
        .loadAchievements(true, { background: true })
        .catch(() => {});
    },
    onBadgeCatalogUpdated() {
      patchState({
        loadedAt: { ...state.loadedAt, catalog: 0, achievements: 0 },
      });
      void badgesStore.loadCatalog(true, { background: true }).catch(() => {});
      void badgesStore
        .loadAchievements(true, { background: true })
        .catch(() => {});
    },
  });
};

async function dedupe<T>(key: string, task: () => Promise<T>): Promise<T> {
  const current = inFlight.get(key) as Promise<T> | undefined;
  if (current) return current;
  const promise = task().finally(() => {
    if (inFlight.get(key) === promise) {
      inFlight.delete(key);
    }
  });
  inFlight.set(key, promise);
  return promise;
}

export const badgesStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getState: () => state,

  reset() {
    storeEpoch += 1;
    inFlight.clear();
    if (socketUnsubscribe) {
      socketUnsubscribe();
      socketUnsubscribe = null;
    }
    state = createInitialState();
    emit();
  },

  async loadCatalog(force = false, opts?: { background?: boolean }) {
    if (!force && cacheFresh("catalog")) return state.catalog;
    const epoch = storeEpoch;
    return dedupe("catalog", async () => {
      const showLoading = !opts?.background && state.catalog.length === 0;
      patchState({
        loadingCatalog: showLoading,
        errors: { ...state.errors, catalog: undefined },
      });
      try {
        const data = await badgesApi.getCatalog();
        if (epoch !== storeEpoch) return state.catalog;
        patchState({
          catalog: data.badges ?? [],
          categories: data.categories ?? [],
          errors: { ...state.errors, catalog: undefined },
          loadedAt: { ...state.loadedAt, catalog: Date.now() },
        });
        return state.catalog;
      } catch (error) {
        if (epoch !== storeEpoch) return state.catalog;
        const message = getErrorMessage(error);
        patchState({
          error: message,
          errors: { ...state.errors, catalog: message },
        });
        throw error;
      } finally {
        if (epoch === storeEpoch) {
          patchState({ loadingCatalog: false });
        }
      }
    });
  },

  async loadMine(force = false, opts?: { background?: boolean }) {
    if (!force && cacheFresh("mine")) return state.myBadges;
    const epoch = storeEpoch;
    return dedupe("mine", async () => {
      const showLoading = !opts?.background && state.myBadges.length === 0;
      patchState({
        loadingMine: showLoading,
        errors: { ...state.errors, mine: undefined },
      });
      try {
        const data = await badgesApi.getMine();
        if (epoch !== storeEpoch) return state.myBadges;
        const featuredBadge = data.featuredBadge ?? null;
        patchState({
          myBadges: syncFeaturedFlag(data.badges ?? [], featuredBadge),
          featuredBadge,
          visibility: data.badgeVisibility ?? "public",
          errors: { ...state.errors, mine: undefined },
          loadedAt: { ...state.loadedAt, mine: Date.now() },
        });
        return state.myBadges;
      } catch (error) {
        if (epoch !== storeEpoch) return state.myBadges;
        const message = getErrorMessage(error);
        patchState({
          error: message,
          errors: { ...state.errors, mine: message },
        });
        throw error;
      } finally {
        if (epoch === storeEpoch) {
          patchState({ loadingMine: false });
        }
      }
    });
  },

  async loadAchievements(force = false, opts?: { background?: boolean }) {
    if (!force && cacheFresh("achievements")) return state.achievements;
    const epoch = storeEpoch;
    return dedupe("achievements", async () => {
      const showLoading = !opts?.background && state.achievements.length === 0;
      patchState({
        loadingAchievements: showLoading,
        errors: { ...state.errors, achievements: undefined },
      });
      try {
        const data = await badgesApi.getAchievements();
        if (epoch !== storeEpoch) return state.achievements;
        const achievements = data.achievements ?? [];
        patchState({
          achievements,
          achieved:
            data.achieved ?? achievements.filter((item) => item.isUnlocked),
          inProgress:
            data.inProgress ?? achievements.filter((item) => !item.isUnlocked),
          stats: data.stats ?? state.stats,
          errors: { ...state.errors, achievements: undefined },
          loadedAt: { ...state.loadedAt, achievements: Date.now() },
        });
        return state.achievements;
      } catch (error) {
        if (epoch !== storeEpoch) return state.achievements;
        const message = getErrorMessage(error);
        patchState({
          error: message,
          errors: { ...state.errors, achievements: message },
        });
        throw error;
      } finally {
        if (epoch === storeEpoch) {
          patchState({ loadingAchievements: false });
        }
      }
    });
  },

  async loadOverview(force = false) {
    attachBadgeRealtime();
    const epoch = storeEpoch;
    if (force) {
      patchState({ refreshing: true });
    }
    try {
      const results = await Promise.allSettled([
        this.loadCatalog(force, { background: force }),
        this.loadMine(force, { background: force }),
        this.loadAchievements(force, { background: force }),
      ]);
      return results.some((result) => result.status === "fulfilled");
    } finally {
      if (epoch === storeEpoch && force) {
        patchState({ refreshing: false });
      }
    }
  },

  async loadUser(userId: string, force = false) {
    if (!userId) return null;
    if (
      !force &&
      state.users[userId] &&
      Date.now() - (state.userLoadedAt[userId] || 0) < CACHE_MS
    ) {
      return state.users[userId];
    }
    const epoch = storeEpoch;
    return dedupe(`user:${userId}`, async () => {
      patchState({
        loadingUsers: { ...state.loadingUsers, [userId]: true },
        userErrors: { ...state.userErrors, [userId]: "" },
      });
      try {
        const result = await badgesApi.getForUser(userId);
        if (epoch !== storeEpoch) return null;
        patchState({
          users: { ...state.users, [userId]: result },
          userLoadedAt: { ...state.userLoadedAt, [userId]: Date.now() },
          userErrors: { ...state.userErrors, [userId]: "" },
        });
        return result;
      } catch (error) {
        if (epoch === storeEpoch) {
          patchState({
            userErrors: {
              ...state.userErrors,
              [userId]: getErrorMessage(error),
            },
          });
        }
        throw error;
      } finally {
        if (epoch === storeEpoch) {
          patchState({
            loadingUsers: { ...state.loadingUsers, [userId]: false },
          });
        }
      }
    });
  },

  async setFeatured(badgeId: string | null) {
    const epoch = storeEpoch;
    return dedupe("featured", async () => {
      const normalizedId =
        badgeId === null || badgeId === "none" ? null : badgeId.trim();

      if (normalizedId !== null && !normalizedId) {
        throw new Error("Select an earned badge to feature.");
      }

      // Enforce backend rule client-side when earned badges are loaded:
      // only unlocked badges may be featured.
      if (
        normalizedId !== null &&
        state.loadedAt.mine > 0 &&
        !state.myBadges.some((entry) => matchesBadgeRef(entry, normalizedId))
      ) {
        throw new Error("You have not unlocked this badge yet.");
      }

      const previousFeatured = state.featuredBadge;
      const previousBadges = state.myBadges;
      const selected = normalizedId
        ? ((state.myBadges
            .map((entry) => entry.badge ?? entry)
            .find(
              (badge) =>
                (badge.slug === normalizedId || badge._id === normalizedId) &&
                "description" in badge,
            ) as BadgeItem | undefined) ?? null)
        : null;

      patchState({
        updatingFeatured: true,
        featuredBadge: selected,
        myBadges: state.myBadges.map((entry) => ({
          ...entry,
          isFeatured: normalizedId
            ? matchesBadgeRef(entry, normalizedId)
            : false,
        })),
      });

      try {
        const result = await badgesApi.setFeatured(normalizedId);
        if (epoch !== storeEpoch) return result.featuredBadge ?? null;
        const confirmed = result.featuredBadge ?? null;
        patchState({
          featuredBadge: confirmed,
          myBadges: syncFeaturedFlag(state.myBadges, confirmed),
          userLoadedAt: {},
        });
        // Background refresh to guarantee full synchronization with backend
        void Promise.allSettled([
          this.loadMine(true, { background: true }),
          this.loadAchievements(true, { background: true }),
        ]);
        return confirmed;
      } catch (error) {
        if (epoch === storeEpoch) {
          patchState({
            featuredBadge: previousFeatured,
            myBadges: previousBadges,
          });
        }
        throw error;
      } finally {
        if (epoch === storeEpoch) {
          patchState({ updatingFeatured: false });
        }
      }
    });
  },

  async setVisibility(visibility: BadgeVisibility) {
    const epoch = storeEpoch;
    return dedupe("visibility", async () => {
      const previous = state.visibility;
      patchState({ updatingVisibility: true, visibility });
      try {
        const result = await badgesApi.setVisibility(visibility);
        if (epoch !== storeEpoch) return result.visibility;
        patchState({
          visibility: result.visibility,
          userLoadedAt: {},
        });
        void this.loadMine(true, { background: true }).catch(() => {});
        return result.visibility;
      } catch (error) {
        if (epoch === storeEpoch) {
          patchState({ visibility: previous });
        }
        throw error;
      } finally {
        if (epoch === storeEpoch) {
          patchState({ updatingVisibility: false });
        }
      }
    });
  },
};

export function useBadgesStore(): BadgesState {
  return useSyncExternalStore(
    badgesStore.subscribe,
    badgesStore.getState,
    badgesStore.getState,
  );
}
