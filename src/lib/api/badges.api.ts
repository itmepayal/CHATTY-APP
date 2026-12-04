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
const requiredObject = (value: unknown, message: string): Record<string, unknown> => {
  const result = object(value);
  if (!Object.keys(result).length) throw new Error(message);
  return result;
};
const requiredRecords = <T>(
  value: unknown,
  isRecord: (item: unknown) => item is T,
  message: string,
): T[] => {
  if (!Array.isArray(value) || value.some((item) => !isRecord(item))) throw new Error(message);
  return value;
};
const isVisibility = (value: unknown): value is BadgeVisibility =>
  value === "public" || value === "contacts" || value === "private";
const isBadge = (value: unknown): value is BadgeItem => {
  const item = object(value);
  return typeof item._id === "string" || typeof item.slug === "string";
};
const isEarned = (value: unknown): value is EarnedBadge => value != null && typeof value === "object" && !Array.isArray(value);
const isAchievement = (value: unknown): value is AchievementProgress =>
  isBadge(value) && typeof object(value).isUnlocked === "boolean";
const normalizeBadge = (value: unknown): BadgeItem => {
  const badge = object(value);
  const id = typeof badge._id === "string" ? badge._id : String(badge.slug || "badge");
  const slug = typeof badge.slug === "string" ? badge.slug : id;
  const criteria = object(badge.criteria);
  const rewards = object(badge.rewards);
  return {
    ...badge,
    _id: id,
    slug,
    name: typeof badge.name === "string" ? badge.name : "Badge",
    description: typeof badge.description === "string" ? badge.description : "",
    icon: typeof badge.icon === "string" ? badge.icon : undefined,
    imageUrl: typeof badge.imageUrl === "string" ? badge.imageUrl : "",
    category: typeof badge.category === "string" ? badge.category : undefined,
    rarity: typeof badge.rarity === "string" ? badge.rarity : undefined,
    color: typeof badge.color === "string" && /^#[0-9a-f]{3,8}$/i.test(badge.color) ? badge.color : undefined,
    criteria: {
      type: typeof criteria.type === "string" ? criteria.type : undefined,
      threshold: typeof criteria.threshold === "number" && Number.isFinite(criteria.threshold) ? criteria.threshold : undefined,
      description: typeof criteria.description === "string" ? criteria.description : undefined,
    },
    rewards: {
      coins: typeof rewards.coins === "number" && Number.isFinite(rewards.coins) ? rewards.coins : undefined,
      title: typeof rewards.title === "string" ? rewards.title : undefined,
    },
  };
};
const normalizeAward = (value: EarnedBadge): EarnedBadge => ({
  ...value,
  badge: isBadge(value.badge) ? normalizeBadge(value.badge) : undefined,
  unlockedAt: typeof value.unlockedAt === "string" ? value.unlockedAt : undefined,
});
const normalizeAchievement = (value: AchievementProgress): AchievementProgress => {
  const item = object(value);
  const number = (field: unknown, name: string) => {
    if (typeof field !== "number" || !Number.isFinite(field)) {
      throw new Error(`The badges service returned an invalid ${name}.`);
    }
    return field;
  };
  if (item.unlockedAt !== null && typeof item.unlockedAt !== "string") {
    throw new Error("The badges service returned an invalid achievement date.");
  }
  return {
    ...normalizeBadge(value),
    isUnlocked: item.isUnlocked === true,
    unlockedAt: item.unlockedAt as string | null | undefined,
    currentProgress: number(item.currentProgress, "achievement progress"),
    targetProgress: number(item.targetProgress, "achievement target"),
    percentage: number(item.percentage, "achievement percentage"),
  };
};
const badgeError = (error: unknown): never => {
  const candidate = error as { isAxiosError?: boolean; response?: { status?: number; data?: { message?: unknown } }; code?: string };
  if (candidate?.code === "ERR_CANCELED" || candidate?.code === "CanceledError") throw error;
  if (error instanceof Error && !candidate?.isAxiosError && !candidate?.response) throw error;
  const status = candidate?.response?.status;
  if (status === 401) throw new Error("Your session has expired. Sign in again to view badges.");
  if (status === 403) throw new Error("You do not have permission to view these badges.");
  if (status === 404) throw new Error("The requested badge could not be found.");
  if (status === 500 || (typeof status === "number" && status >= 500)) throw new Error("The badges service is temporarily unavailable. Please try again.");
  if (!candidate?.response) throw new Error("Unable to connect. Check your internet connection and try again.");
  const message = candidate.response.data?.message;
  throw new Error(typeof message === "string" ? message : "Could not load badge information. Please try again.");
};

export const badgesApi = {
  async getBadgeCatalog(signal?: AbortSignal) {
    try {
      const data = requiredObject(unwrap<unknown>(await api.get("/badges", { signal })), "The badges catalog response was invalid.");
      const badges = requiredRecords(data.badges, isBadge, "The badges catalog response did not contain a valid badge list.");
      const categories = requiredRecords(data.categories, (item): item is string => typeof item === "string", "The badges catalog response did not contain valid categories.");
      return { badges: badges.map(normalizeBadge), categories };
    } catch (error) { return badgeError(error); }
  },
  async getMyBadges(signal?: AbortSignal) {
    try {
      const data = requiredObject(unwrap<unknown>(await api.get("/badges/my", { signal })), "The earned badges response was invalid.");
      const badges = requiredRecords(data.badges, isEarned, "The earned badges response did not contain a valid badge list.");
      if (data.featuredBadge !== null && !isBadge(data.featuredBadge)) {
        throw new Error("The featured badge response was invalid.");
      }
      if (!isVisibility(data.badgeVisibility)) throw new Error("The badge visibility response was invalid.");
      return {
        badges: badges.map(normalizeAward),
        featuredBadge: isBadge(data.featuredBadge) ? normalizeBadge(data.featuredBadge) : null,
        badgeVisibility: data.badgeVisibility,
      };
    } catch (error) { return badgeError(error); }
  },
  async getMyAchievements(signal?: AbortSignal) {
    try {
      const data = requiredObject(unwrap<unknown>(await api.get("/badges/achievements", { signal })), "The achievements response was invalid.");
      const achievements = requiredRecords(data.achievements, isAchievement, "The achievements response did not contain a valid achievement list.");
      const achieved = requiredRecords(data.achieved, isAchievement, "The achievements response did not contain a valid completed list.");
      const inProgress = requiredRecords(data.inProgress, isAchievement, "The achievements response did not contain a valid in-progress list.");
      const stats = requiredObject(data.stats, "The achievements response did not contain statistics.");
      const number = (value: unknown, name: string) => {
        if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`The achievements response contained invalid ${name}.`);
        return value;
      };
      return {
        achievements: achievements.map(normalizeAchievement),
        achieved: achieved.map(normalizeAchievement),
        inProgress: inProgress.map(normalizeAchievement),
        stats: {
          totalBadges: number(stats.totalBadges, "total badge count"),
          unlockedCount: number(stats.unlockedCount, "unlocked badge count"),
          inProgressCount: number(stats.inProgressCount, "in-progress badge count"),
          completionPercentage: number(stats.completionPercentage, "completion percentage"),
        },
      };
    } catch (error) { return badgeError(error); }
  },
  async getUserBadges(userId: string, signal?: AbortSignal) {
    try {
      const data = requiredObject(unwrap<unknown>(await api.get(`/badges/user/${encodeURIComponent(userId)}`, { signal })), "The user badges response was invalid.");
      const badges = requiredRecords(data.badges, isEarned, "The user badges response did not contain a valid badge list.");
      if (data.featuredBadge !== null && !isBadge(data.featuredBadge)) {
        throw new Error("The featured badge response was invalid.");
      }
      return { badges: badges.map(normalizeAward), featuredBadge: isBadge(data.featuredBadge) ? normalizeBadge(data.featuredBadge) : null };
    } catch (error) { return badgeError(error); }
  },
  async getBadgeDetails(badgeId: string, signal?: AbortSignal) {
    try {
      const data = unwrap<unknown>(await api.get(`/badges/${encodeURIComponent(badgeId)}`, { signal }));
      if (!isBadge(data)) throw new Error("The badge details response was invalid.");
      return normalizeBadge(data);
    } catch (error) { return badgeError(error); }
  },
  async setFeaturedBadge(badgeId: string | null, signal?: AbortSignal) {
    try {
      if (badgeId !== null && !badgeId.trim()) throw new Error("Select an earned badge to feature.");
      const data = requiredObject(unwrap<unknown>(await api.patch("/badges/featured", { badgeId: badgeId ?? "none" }, { signal })), "The featured badge response was invalid.");
      if (data.featuredBadge !== null && !isBadge(data.featuredBadge)) {
        throw new Error("The featured badge response was invalid.");
      }
      return { featuredBadge: isBadge(data.featuredBadge) ? normalizeBadge(data.featuredBadge) : null };
    } catch (error) { return badgeError(error); }
  },
  async clearFeaturedBadge(signal?: AbortSignal) { return badgesApi.setFeaturedBadge(null, signal); },
  async updateBadgeVisibility(visibility: BadgeVisibility, signal?: AbortSignal) {
    try {
      if (!isVisibility(visibility)) throw new Error("Choose a valid badge visibility setting.");
      const data = requiredObject(unwrap<unknown>(await api.patch("/badges/visibility", { visibility }, { signal })), "The badge visibility response was invalid.");
      if (!isVisibility(data.visibility)) throw new Error("The badge visibility response was invalid.");
      return { visibility: data.visibility };
    } catch (error) { return badgeError(error); }
  },
  // Compatibility methods used by the existing native profile and detail screens.
  getCatalog(signal?: AbortSignal) { return badgesApi.getBadgeCatalog(signal); },
  getMine(signal?: AbortSignal) { return badgesApi.getMyBadges(signal); },
  getAchievements(signal?: AbortSignal) { return badgesApi.getMyAchievements(signal); },
  getForUser(userId: string, signal?: AbortSignal) { return badgesApi.getUserBadges(userId, signal); },
  getDetail(badgeId: string, signal?: AbortSignal) { return badgesApi.getBadgeDetails(badgeId, signal); },
  setFeatured(badgeId: string | null, signal?: AbortSignal) { return badgesApi.setFeaturedBadge(badgeId, signal); },
  setVisibility(visibility: BadgeVisibility, signal?: AbortSignal) { return badgesApi.updateBadgeVisibility(visibility, signal); },
};
