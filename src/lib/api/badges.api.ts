import { api } from "./client";

export type BadgeItem = {
  _id: string;
  slug: string;
  name: string;
  description: string;
  icon?: string;
  imageUrl?: string;
  category?: string;
  rarity?: string;
  color?: string;
  criteria?: { type?: string; threshold?: number; description?: string };
  rewards?: { coins?: number; title?: string };
  [key: string]: unknown;
};

export type EarnedBadge = {
  _id?: string;
  badgeId?: string;
  badgeSlug?: string;
  slug?: string;
  name?: string;
  unlockedAt?: string;
  isFeatured?: boolean;
  badge?: BadgeItem;
  [key: string]: unknown;
};

export type AchievementProgress = BadgeItem & {
  isUnlocked: boolean;
  unlockedAt?: string | null;
  currentProgress: number;
  targetProgress: number;
  percentage: number;
};

export type BadgeVisibility = "public" | "contacts" | "private";

const unwrap = <T>(response: { data?: { data?: T } }): T => {
  const data = response?.data?.data;
  if (data == null) throw new Error("The badges service returned an empty response.");
  return data;
};

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const records = <T>(value: unknown, isRecord: (item: unknown) => item is T): T[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];
const isBadge = (value: unknown): value is BadgeItem => {
  const item = object(value);
  return typeof item._id === "string" || typeof item.slug === "string" || typeof item.name === "string";
};
const isEarned = (value: unknown): value is EarnedBadge => value != null && typeof value === "object" && !Array.isArray(value);
const isAchievement = (value: unknown): value is AchievementProgress => isBadge(value);

export const badgesApi = {
  async getCatalog(signal?: AbortSignal) {
    const data = object(unwrap<unknown>(await api.get("/badges", { signal })));
    return { badges: records(data.badges, isBadge), categories: records(data.categories, (x): x is string => typeof x === "string") };
  },
  async getMine(signal?: AbortSignal) {
    const data = object(unwrap<unknown>(
      await api.get("/badges/my", { signal }),
    ));
    return {
      badges: records(data.badges, isEarned),
      featuredBadge: isBadge(data.featuredBadge) ? data.featuredBadge : null,
      badgeVisibility: ["public", "contacts", "private"].includes(String(data.badgeVisibility)) ? data.badgeVisibility as BadgeVisibility : "public",
    };
  },
  async getAchievements(signal?: AbortSignal) {
    const data = object(unwrap<unknown>(await api.get("/badges/achievements", { signal })));
    const stats = object(data.stats);
    const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
    return {
      achievements: records(data.achievements, isAchievement).map((item) => ({
        ...item,
        isUnlocked: item.isUnlocked === true,
        currentProgress: number(item.currentProgress),
        targetProgress: number(item.targetProgress),
        percentage: number(item.percentage),
      })),
      achieved: records(data.achieved, isAchievement),
      inProgress: records(data.inProgress, isAchievement),
      stats: {
        totalBadges: number(stats.totalBadges), unlockedCount: number(stats.unlockedCount),
        inProgressCount: number(stats.inProgressCount),
        completionPercentage: number(stats.completionPercentage ?? stats.totalCompletionPercent),
      },
    };
  },
  async getForUser(userId: string, signal?: AbortSignal) {
    return unwrap<{ badges: EarnedBadge[]; featuredBadge: BadgeItem | null }>(
      await api.get(`/badges/user/${encodeURIComponent(userId)}`, { signal }),
    );
  },
  async getDetail(badgeId: string, signal?: AbortSignal) {
    return unwrap<BadgeItem>(
      await api.get(`/badges/${encodeURIComponent(badgeId)}`, { signal }),
    );
  },
  async setFeatured(badgeId: string | null) {
    return unwrap<{ featuredBadge: BadgeItem | null }>(
      await api.patch("/badges/featured", { badgeId: badgeId || "none" }),
    );
  },
  async setVisibility(visibility: BadgeVisibility) {
    return unwrap<{ visibility: BadgeVisibility }>(
      await api.patch("/badges/visibility", { visibility }),
    );
  },
};
