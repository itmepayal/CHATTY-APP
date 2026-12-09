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
  totalPoints: number;
  unlockedCelebration: { badge: BadgeItem; rewardCoins: number; points: number } | null;
};

const RARITY_POINTS_FALLBACK: Record<string, number> = {
  common: 10,
  uncommon: 25,
  rare: 50,
  epic: 100,
  legendary: 250,
  mythic: 500,
};

const computePointsFromAwards = (awards: EarnedBadge[]): number =>
  awards.reduce((sum, entry) => {
    const b = (entry.badge ?? entry) as Partial<BadgeItem>;
    const pts =
      typeof b.points === "number"
        ? b.points
        : typeof b.achievementPoints === "number"
          ? b.achievementPoints
          : RARITY_POINTS_FALLBACK[String(b.rarity || "common").toLowerCase()] ?? 10;
    return sum + (Number.isFinite(pts) ? pts : 0);
  }, 0);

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
  totalPoints: 0,
  unlockedCelebration: null,
});

let state: BadgesState = createInitialState();
let storeEpoch = 0;
let activeOwnerId: string | null = null;
const listeners = new Set<() => void>();
const inFlight = new Map<string, Promise<unknown>>();
let socketUnsubscribe: (() => void) | null = null;

const refreshUserIfTracked = (userId?: string | null) => {
  const cleanId = typeof userId === "string" ? userId.trim() : "";
  if (!cleanId) return;
  const isTracked =
    Boolean(state.users[cleanId]) ||
    Boolean(state.userLoadedAt[cleanId]) ||
    Boolean(state.loadingUsers[cleanId]);
  const nextLoadedAt = { ...state.userLoadedAt };
  delete nextLoadedAt[cleanId];
  patchState({ userLoadedAt: nextLoadedAt });
  if (isTracked) {
    void badgesStore.loadUser(cleanId, true).catch(() => {});
  } else {
    badgesStore.clearUserBadges(cleanId);
  }
};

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
      for (const uid of Object.keys(state.users)) {
        void badgesStore.loadUser(uid, true).catch(() => {});
      }
    },
    onBadgeUnlocked(payload) {
      const unlockedBadge = payload?.badge;
      const slug = unlockedBadge?.slug || payload?.badgeSlug;
      const unlockedAt = payload?.unlockedAt || new Date().toISOString();
      if (slug) {
        const existsInMine = state.myBadges.some((item) =>
          matchesBadgeRef(item, slug) ||
          (unlockedBadge?._id ? matchesBadgeRef(item, String(unlockedBadge._id)) : false),
        );
        const nextMyBadges =
          !existsInMine && unlockedBadge
            ? [
                {
                  _id: payload.userBadge?._id || `ub-${Date.now()}`,
                  badgeId: unlockedBadge._id,
                  badgeSlug: slug,
                  slug,
                  name: unlockedBadge.name,
                  description: unlockedBadge.description,
                  icon: unlockedBadge.icon,
                  imageUrl: unlockedBadge.imageUrl || "",
                  category: unlockedBadge.category,
                  rarity: unlockedBadge.rarity,
                  points: unlockedBadge.points,
                  achievementPoints: unlockedBadge.achievementPoints,
                  color: unlockedBadge.color,
                  rewards: unlockedBadge.rewards,
                  unlockedAt,
                  isFeatured: false,
                  badge: unlockedBadge,
                } as EarnedBadge,
                ...state.myBadges,
              ]
            : state.myBadges;
        const nextAchievements = state.achievements.map((a) =>
          a.slug === slug
            ? {
                ...a,
                isUnlocked: true,
                unlockedAt,
                percentage: 100,
                currentProgress: a.targetProgress || 1,
              }
            : a,
        );
        const achieved = nextAchievements.filter((a) => a.isUnlocked);
        const inProgress = nextAchievements.filter((a) => !a.isUnlocked);
        const total = state.stats.totalBadges || nextAchievements.length || state.catalog.length;
        const unlockedCount = Math.max(nextMyBadges.length, achieved.length, state.stats.unlockedCount);
        const celebrationPts =
          Number(payload?.points ?? unlockedBadge?.points ?? unlockedBadge?.achievementPoints) ||
          RARITY_POINTS_FALLBACK[String(unlockedBadge?.rarity || "common").toLowerCase()] ||
          10;
        patchState({
          myBadges: nextMyBadges,
          achievements: nextAchievements,
          achieved,
          inProgress,
          totalPoints: computePointsFromAwards(nextMyBadges),
          stats: {
            ...state.stats,
            unlockedCount,
            inProgressCount: inProgress.filter((a) => a.currentProgress > 0).length,
            completionPercentage:
              total > 0 ? Math.min(100, Math.round((unlockedCount / total) * 100)) : 0,
          },
          loadedAt: { ...state.loadedAt, mine: 0, achievements: 0 },
          ...(unlockedBadge && !existsInMine
            ? {
                unlockedCelebration: {
                  badge: unlockedBadge,
                  rewardCoins: Number(payload?.rewardCoins || 0),
                  points: celebrationPts,
                },
              }
            : {}),
        });
      } else {
        patchState({
          loadedAt: { ...state.loadedAt, mine: 0, achievements: 0 },
        });
      }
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
    onBadgeRevoked(payload) {
      const targetId = payload?.badgeId ? String(payload.badgeId) : null;
      const targetSlug = payload?.badgeSlug ? String(payload.badgeSlug) : null;
      const matchesBadge = (entry: { _id?: string; badgeId?: string; slug?: string; badgeSlug?: string; badge?: { _id?: string; slug?: string } }) =>
        (targetId &&
          (String(entry.badge?._id || "") === targetId ||
            String(entry.badgeId || "") === targetId ||
            String(entry._id || "") === targetId)) ||
        (targetSlug &&
          (entry.badge?.slug === targetSlug ||
            entry.badgeSlug === targetSlug ||
            entry.slug === targetSlug));

      const nextMyBadges =
        targetId || targetSlug
          ? state.myBadges.filter((item) => !matchesBadge(item))
          : state.myBadges;
      const nextFeatured =
        state.featuredBadge &&
        ((targetId && String(state.featuredBadge._id || "") === targetId) ||
          (targetSlug && state.featuredBadge.slug === targetSlug))
          ? null
          : state.featuredBadge;
      const nextAchievements = state.achievements.map((a) =>
        (targetId && String(a._id || "") === targetId) ||
        (targetSlug && a.slug === targetSlug)
          ? { ...a, isUnlocked: false, isFeatured: false, unlockedAt: null }
          : a,
      );
      const achieved = nextAchievements.filter((a) => a.isUnlocked);
      const inProgress = nextAchievements.filter((a) => !a.isUnlocked);
      const total = state.stats.totalBadges || nextAchievements.length;
      patchState({
        myBadges: nextMyBadges,
        featuredBadge: nextFeatured,
        achievements: nextAchievements,
        achieved,
        inProgress,
        stats: {
          ...state.stats,
          unlockedCount: nextMyBadges.length,
          inProgressCount: inProgress.filter((a) => a.currentProgress > 0).length,
          completionPercentage:
            total > 0 ? Math.min(100, Math.round((nextMyBadges.length / total) * 100)) : 0,
        },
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
    onBadgeVisibilityUpdated({ userId, badgeVisibility }) {
      const eventUserId = userId ? String(userId).trim() : "";
      const isSelf =
        !eventUserId ||
        (activeOwnerId ? eventUserId === activeOwnerId : Boolean(badgeVisibility));

      if (isSelf) {
        if (badgeVisibility && badgeVisibility !== state.visibility) {
          patchState({ visibility: badgeVisibility });
        }
        return;
      }

      refreshUserIfTracked(eventUserId);
    },
    onBadgeFeaturedUpdated({ userId, featuredBadge, hasFeaturedBadge }) {
      const eventUserId = userId ? String(userId).trim() : "";
      const isSelf =
        !eventUserId ||
        (activeOwnerId ? eventUserId === activeOwnerId : Boolean(hasFeaturedBadge));

      if (!isSelf) {
        refreshUserIfTracked(eventUserId);
        return;
      }

      const nextFeatured = featuredBadge ?? null;
      patchState({
        featuredBadge: nextFeatured,
        myBadges: syncFeaturedFlag(state.myBadges, nextFeatured),
      });
    },
    onUserProfileUpdated({ userId }) {
      if (userId && (!activeOwnerId || String(userId) !== activeOwnerId)) {
        const uid = String(userId).trim();
        if (state.users[uid]) {
          refreshUserIfTracked(uid);
        }
      }
    },
    onPrivacyUpdated(incoming) {
      if (!incoming || typeof incoming !== "object") return;
      const obj = incoming as Record<string, unknown>;
      const data =
        obj.settings && typeof obj.settings === "object"
          ? (obj.settings as Record<string, unknown>)
          : obj;
      const vis = data.badgeVisibility;
      if (
        (vis === "public" || vis === "contacts" || vis === "private") &&
        vis !== state.visibility
      ) {
        patchState({ visibility: vis });
      }
    },
    onContactBlocked({ userId }) {
      if (userId) badgesStore.clearUserBadges(userId);
    },
    onContactRemoved({ contactId }) {
      if (contactId) badgesStore.clearUserBadges(contactId);
    },
    onRelationshipInvalidated({ userId }) {
      if (userId) badgesStore.clearUserBadges(userId);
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

  startRealtime(userId?: string | null) {
    if (userId && String(userId).trim()) {
      activeOwnerId = String(userId).trim();
    }
    attachBadgeRealtime();
  },

  dismissCelebration() {
    if (state.unlockedCelebration) {
      patchState({ unlockedCelebration: null });
    }
  },

  reset() {
    storeEpoch += 1;
    activeOwnerId = null;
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
        const synced = syncFeaturedFlag(data.badges ?? [], featuredBadge);
        patchState({
          myBadges: synced,
          featuredBadge,
          visibility: data.badgeVisibility ?? "public",
          totalPoints: computePointsFromAwards(synced),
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

  clearUserBadges(userId: string) {
    const cleanId = userId.trim();
    if (!cleanId) return;
    const nextUsers = { ...state.users };
    const nextLoadedAt = { ...state.userLoadedAt };
    const nextErrors = { ...state.userErrors };
    delete nextUsers[cleanId];
    delete nextLoadedAt[cleanId];
    delete nextErrors[cleanId];
    patchState({
      users: nextUsers,
      userLoadedAt: nextLoadedAt,
      userErrors: nextErrors,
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
        import("../privacy/privacyStore")
          .then(({ privacyStore }) => {
            privacyStore.applyExternalPrivacyPatch({
              badgeVisibility: result.visibility,
            });
          })
          .catch(() => {});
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
