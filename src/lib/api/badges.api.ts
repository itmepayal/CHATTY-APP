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
  status?: string;
  isActive?: boolean;
  isSecret?: boolean;
  isTemporary?: boolean;
  durationDays?: number | null;
  order?: number;
  criteria?: { type?: string; threshold?: number; description?: string };
  rewards?: { coins?: number; points?: number; title?: string };
  requirementDescription?: string;
  requirementType?: string;
  requirementLabel?: string;
  requirementTarget?: number;
  unlockCondition?: string;
  reward?: number;
  points?: number;
  achievementPoints?: number;
  profileTitle?: string;
  isUnlocked?: boolean;
  unlockedAt?: string | null;
  isFeatured?: boolean;
  currentProgress?: number;
  targetProgress?: number;
  remainingProgress?: number;
  completionPercentage?: number;
  percentage?: number;
  [key: string]: unknown;
};

export type EarnedBadge = {
  _id?: string;
  badgeId?: string;
  badgeSlug?: string;
  slug?: string;
  name?: string;
  description?: string;
  icon?: string;
  imageUrl?: string;
  category?: string;
  rarity?: string;
  color?: string;
  rewards?: { coins?: number; title?: string };
  awardSource?: string;
  unlockedAt?: string;
  isFeatured?: boolean;
  badge?: BadgeItem;
  [key: string]: unknown;
};

export type AchievementProgress = BadgeItem & {
  isUnlocked: boolean;
  isFeatured?: boolean;
  unlockedAt?: string | null;
  currentProgress: number;
  targetProgress: number;
  percentage: number;
};

export type EarnedBadgeRecord = { award: EarnedBadge; badge: BadgeItem };

/**
 * Produces the one UI collection for earned awards. Featured state is metadata
 * on an award and never changes whether that award belongs in this collection.
 */
export const normalizeEarnedBadgeCollection = (
  awards: EarnedBadge[],
): EarnedBadgeRecord[] => {
  const records: EarnedBadgeRecord[] = [];
  const seen = new Set<string>();

  for (const award of awards) {
    const flatId =
      typeof award.badgeId === "string" && award.badgeId.trim()
        ? award.badgeId.trim()
        : typeof award._id === "string" && award._id.trim()
          ? award._id.trim()
          : undefined;
    const flatSlug =
      typeof award.badgeSlug === "string" && award.badgeSlug.trim()
        ? award.badgeSlug.trim()
        : typeof award.slug === "string" && award.slug.trim()
          ? award.slug.trim()
          : undefined;
    const candidate =
      (isBadge(award.badge) && award.badge) ||
      (flatId || flatSlug
        ? {
            ...award,
            _id: flatId ?? flatSlug,
            slug: flatSlug ?? flatId,
          }
        : isBadge(award)
          ? award
          : null);
    if (!isBadge(candidate)) continue;
    const badge = normalizeBadge(candidate);
    const slugKey = badge.slug ? `slug:${badge.slug.toLowerCase()}` : "";
    const idKey = badge._id ? `id:${badge._id}` : "";
    if ((slugKey && seen.has(slugKey)) || (idKey && seen.has(idKey))) continue;
    if (slugKey) seen.add(slugKey);
    if (idKey) seen.add(idKey);
    records.push({ award, badge });
  }

  return records;
};

export type BadgeVisibility = "public" | "contacts" | "private";
export type UserBadgesVisibility = "visible" | "hidden";

export type AchievementStats = {
  totalBadges: number;
  unlockedCount: number;
  inProgressCount: number;
  lockedCount: number;
  completionPercentage: number;
  streak: number;
};

const unwrap = <T>(response: { data?: { data?: T } }): T => {
  const data = response?.data?.data;
  if (data == null) {
    throw new Error("The badges service returned an empty response.");
  }
  return data;
};

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const requiredObject = (
  value: unknown,
  message: string,
): Record<string, unknown> => {
  const result = object(value);
  if (!Object.keys(result).length) throw new Error(message);
  return result;
};

const requiredRecords = <T>(
  value: unknown,
  isRecord: (item: unknown) => item is T,
  message: string,
): T[] => {
  if (!Array.isArray(value) || value.some((item) => !isRecord(item))) {
    throw new Error(message);
  }
  return value;
};

const isVisibility = (value: unknown): value is BadgeVisibility =>
  value === "public" || value === "contacts" || value === "private";

const isBadge = (value: unknown): value is BadgeItem => {
  const item = object(value);
  return typeof item._id === "string" || typeof item.slug === "string";
};

const isEarned = (value: unknown): value is EarnedBadge =>
  value != null && typeof value === "object" && !Array.isArray(value);

const isAchievement = (value: unknown): value is AchievementProgress =>
  isBadge(value) && typeof object(value).isUnlocked === "boolean";

const normalizeBadge = (value: unknown): BadgeItem => {
  const badge = object(value);
  const id =
    typeof badge._id === "string"
      ? badge._id
      : String(badge.slug || "badge");
  const slug = typeof badge.slug === "string" ? badge.slug : id;
  const criteria = object(badge.criteria);
  const rewards = object(badge.rewards);
  return {
    ...badge,
    _id: id,
    slug,
    name: typeof badge.name === "string" ? badge.name : "Badge",
    description:
      typeof badge.description === "string" ? badge.description : "",
    icon: typeof badge.icon === "string" ? badge.icon : undefined,
    imageUrl: typeof badge.imageUrl === "string" ? badge.imageUrl : "",
    category: typeof badge.category === "string" ? badge.category : undefined,
    rarity: typeof badge.rarity === "string" ? badge.rarity : undefined,
    color:
      typeof badge.color === "string" &&
      /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(badge.color)
        ? badge.color
        : undefined,
    status: typeof badge.status === "string" ? badge.status : undefined,
    isActive: typeof badge.isActive === "boolean" ? badge.isActive : undefined,
    isSecret: typeof badge.isSecret === "boolean" ? badge.isSecret : undefined,
    isTemporary:
      typeof badge.isTemporary === "boolean" ? badge.isTemporary : undefined,
    durationDays:
      typeof badge.durationDays === "number" &&
      Number.isFinite(badge.durationDays)
        ? badge.durationDays
        : null,
    order:
      typeof badge.order === "number" && Number.isFinite(badge.order)
        ? badge.order
        : undefined,
    criteria: {
      type: typeof criteria.type === "string" ? criteria.type : undefined,
      threshold:
        typeof criteria.threshold === "number" &&
        Number.isFinite(criteria.threshold)
          ? criteria.threshold
          : undefined,
      description:
        typeof criteria.description === "string"
          ? criteria.description
          : undefined,
    },
    rewards: {
      coins:
        typeof rewards.coins === "number" && Number.isFinite(rewards.coins)
          ? rewards.coins
          : undefined,
      title: typeof rewards.title === "string" ? rewards.title : undefined,
    },
    requirementDescription:
      typeof badge.requirementDescription === "string" &&
      badge.requirementDescription.trim()
        ? badge.requirementDescription.trim()
        : typeof criteria.description === "string" && criteria.description.trim()
          ? criteria.description.trim()
          : undefined,
    requirementType:
      typeof badge.requirementType === "string"
        ? badge.requirementType
        : typeof criteria.type === "string"
          ? criteria.type
          : undefined,
    requirementLabel:
      typeof badge.requirementLabel === "string"
        ? badge.requirementLabel
        : undefined,
    requirementTarget:
      typeof badge.requirementTarget === "number" &&
      Number.isFinite(badge.requirementTarget)
        ? badge.requirementTarget
        : typeof criteria.threshold === "number" &&
            Number.isFinite(criteria.threshold)
          ? criteria.threshold
          : undefined,
    unlockCondition:
      typeof badge.unlockCondition === "string"
        ? badge.unlockCondition
        : undefined,
    reward:
      typeof badge.reward === "number" && Number.isFinite(badge.reward)
        ? badge.reward
        : typeof rewards.coins === "number" && Number.isFinite(rewards.coins)
          ? rewards.coins
          : undefined,
    points:
      typeof badge.points === "number" && Number.isFinite(badge.points)
        ? badge.points
        : typeof badge.achievementPoints === "number" &&
            Number.isFinite(badge.achievementPoints)
          ? badge.achievementPoints
          : undefined,
    achievementPoints:
      typeof badge.achievementPoints === "number" &&
      Number.isFinite(badge.achievementPoints)
        ? badge.achievementPoints
        : typeof badge.points === "number" && Number.isFinite(badge.points)
          ? badge.points
          : undefined,
    profileTitle:
      typeof badge.profileTitle === "string" && badge.profileTitle.trim()
        ? badge.profileTitle.trim()
        : typeof rewards.title === "string" && rewards.title.trim()
          ? rewards.title.trim()
          : undefined,
    isUnlocked:
      typeof badge.isUnlocked === "boolean" ? badge.isUnlocked : undefined,
    unlockedAt:
      typeof badge.unlockedAt === "string" ? badge.unlockedAt : undefined,
    isFeatured:
      typeof badge.isFeatured === "boolean" ? badge.isFeatured : undefined,
    currentProgress:
      typeof badge.currentProgress === "number" &&
      Number.isFinite(badge.currentProgress)
        ? Math.max(0, badge.currentProgress)
        : undefined,
    targetProgress:
      typeof badge.targetProgress === "number" &&
      Number.isFinite(badge.targetProgress)
        ? Math.max(1, badge.targetProgress)
        : undefined,
    remainingProgress:
      typeof badge.remainingProgress === "number" &&
      Number.isFinite(badge.remainingProgress)
        ? Math.max(0, badge.remainingProgress)
        : undefined,
    completionPercentage:
      typeof badge.completionPercentage === "number" &&
      Number.isFinite(badge.completionPercentage)
        ? Math.max(0, Math.min(100, badge.completionPercentage))
        : undefined,
    percentage:
      typeof badge.percentage === "number" && Number.isFinite(badge.percentage)
        ? Math.max(0, Math.min(100, badge.percentage))
        : undefined,
  };
};

const normalizeAward = (value: EarnedBadge): EarnedBadge => {
  const flatBadge = isBadge(value) ? normalizeBadge(value) : undefined;
  return {
    ...value,
    ...(flatBadge
      ? {
          name: flatBadge.name,
          description: flatBadge.description,
          icon: flatBadge.icon,
          imageUrl: flatBadge.imageUrl,
          category: flatBadge.category,
          rarity: flatBadge.rarity,
          color: flatBadge.color,
          rewards: flatBadge.rewards,
        }
      : {}),
    badge: isBadge(value.badge) ? normalizeBadge(value.badge) : undefined,
    unlockedAt:
      typeof value.unlockedAt === "string" ? value.unlockedAt : undefined,
    isFeatured: Boolean(value.isFeatured),
  };
};

const safeNonNegNumber = (value: unknown, fallback: number): number => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, value);
  }
  return fallback;
};

const normalizeAchievement = (
  value: AchievementProgress,
): AchievementProgress => {
  const item = object(value);
  const base = normalizeBadge(value);
  const isUnlocked = item.isUnlocked === true;

  if (
    item.unlockedAt !== undefined &&
    item.unlockedAt !== null &&
    typeof item.unlockedAt !== "string"
  ) {
    throw new Error("The badges service returned an invalid achievement date.");
  }

  const targetProgress = Math.max(
    1,
    safeNonNegNumber(
      item.targetProgress,
      base.criteria?.threshold && base.criteria.threshold >= 1
        ? base.criteria.threshold
        : 1,
    ),
  );
  const currentProgress = isUnlocked
    ? targetProgress
    : Math.min(targetProgress, safeNonNegNumber(item.currentProgress, 0));
  const computedPercent = isUnlocked
    ? 100
    : Math.min(100, Math.round((currentProgress / targetProgress) * 100));
  const percentage =
    typeof item.percentage === "number" && Number.isFinite(item.percentage)
      ? Math.max(0, Math.min(100, item.percentage))
      : computedPercent;

  const remainingProgress =
    typeof item.remainingProgress === "number" &&
    Number.isFinite(item.remainingProgress)
      ? Math.max(0, item.remainingProgress)
      : Math.max(0, targetProgress - currentProgress);

  return {
    ...base,
    isUnlocked,
    isFeatured: Boolean(item.isFeatured),
    unlockedAt:
      typeof item.unlockedAt === "string" ? item.unlockedAt : null,
    currentProgress,
    targetProgress,
    remainingProgress,
    completionPercentage: percentage,
    percentage,
  };
};

const badgeError = (error: unknown): never => {
  const candidate = error as {
    isAxiosError?: boolean;
    response?: { status?: number; data?: { message?: unknown } };
    code?: string;
  };
  if (candidate?.code === "ERR_CANCELED" || candidate?.code === "CanceledError") {
    throw error;
  }
  if (
    error instanceof Error &&
    !candidate?.isAxiosError &&
    !candidate?.response
  ) {
    throw error;
  }
  const status = candidate?.response?.status;
  const serverMessage =
    typeof candidate?.response?.data?.message === "string" &&
    candidate.response.data.message.trim()
      ? candidate.response.data.message.trim()
      : null;

  if (status === 401) {
    throw new Error(
      "Your session has expired. Sign in again to view badges.",
    );
  }
  if (status === 403) {
    throw new Error(
      serverMessage || "You do not have permission to view these badges.",
    );
  }
  if (status === 404) {
    throw new Error(
      serverMessage || "The requested badge could not be found.",
    );
  }
  if (status === 422) {
    throw new Error(
      serverMessage || "The badge request contained invalid data.",
    );
  }
  if (status === 429) {
    throw new Error(
      serverMessage ||
        "Too many badge requests. Please wait a moment and try again.",
    );
  }
  if (status === 500 || (typeof status === "number" && status >= 500)) {
    throw new Error(
      "The badges service is temporarily unavailable. Please try again.",
    );
  }
  if (!candidate?.response) {
    throw new Error(
      "Unable to connect. Check your internet connection and try again.",
    );
  }
  throw new Error(
    serverMessage || "Could not load badge information. Please try again.",
  );
};

export const badgesApi = {
  async getBadgeCatalog(signal?: AbortSignal) {
    try {
      const data = requiredObject(
        unwrap<unknown>(await api.get("/badges", { signal })),
        "The badges catalog response was invalid.",
      );
      const badges = requiredRecords(
        data.badges,
        isBadge,
        "The badges catalog response did not contain a valid badge list.",
      );
      const categories = requiredRecords(
        data.categories,
        (item): item is string => typeof item === "string",
        "The badges catalog response did not contain valid categories.",
      );
      return { badges: badges.map(normalizeBadge), categories };
    } catch (error) {
      return badgeError(error);
    }
  },

  async getMyBadges(signal?: AbortSignal) {
    try {
      const data = requiredObject(
        unwrap<unknown>(await api.get("/badges/my", { signal })),
        "The earned badges response was invalid.",
      );
      const badges = requiredRecords(
        data.badges,
        isEarned,
        "The earned badges response did not contain a valid badge list.",
      );
      if (
        data.featuredBadge !== null &&
        data.featuredBadge !== undefined &&
        !isBadge(data.featuredBadge)
      ) {
        throw new Error("The featured badge response was invalid.");
      }
      const visibility =
        data.badgeVisibility === undefined ? "public" : data.badgeVisibility;
      if (!isVisibility(visibility)) {
        throw new Error("The badge visibility response was invalid.");
      }
      return {
        badges: badges.map(normalizeAward),
        featuredBadge: isBadge(data.featuredBadge)
          ? normalizeBadge(data.featuredBadge)
          : null,
        badgeVisibility: visibility,
      };
    } catch (error) {
      return badgeError(error);
    }
  },

  async getMyAchievements(signal?: AbortSignal) {
    try {
      const data = requiredObject(
        unwrap<unknown>(await api.get("/badges/achievements", { signal })),
        "The achievements response was invalid.",
      );
      const rawAchievements = requiredRecords(
        data.achievements,
        isAchievement,
        "The achievements response did not contain a valid achievement list.",
      ).map(normalizeAchievement);
      const achievementsByKey = new Map<string, AchievementProgress>();
      for (const achievement of rawAchievements) {
        const key = achievement.slug
          ? `slug:${achievement.slug.toLowerCase()}`
          : `id:${achievement._id}`;
        if (!achievementsByKey.has(key)) achievementsByKey.set(key, achievement);
      }
      const achievements = [...achievementsByKey.values()];
      // Derive all badge statistics and lists from the same normalized records.
      // The backend's legacy inProgress array included zero-progress badges.
      const achieved = achievements.filter((item) => item.isUnlocked);
      const inProgress = achievements.filter(
        (item) => !item.isUnlocked && item.currentProgress > 0,
      );
      const totalBadges = achievements.length;
      const unlockedCount = achieved.length;
      const inProgressCount = inProgress.length;
      const lockedCount = Math.max(
        0,
        totalBadges - unlockedCount - inProgressCount,
      );
      const completionPercentage = totalBadges
        ? Math.round((unlockedCount / totalBadges) * 100)
        : 0;
      const rawStats = object(data.stats);
      const streak = Math.max(
        1,
        safeNonNegNumber(rawStats.streak ?? rawStats.activityStreak, 1),
      );

      return {
        achievements,
        achieved,
        inProgress,
        stats: {
          totalBadges,
          unlockedCount,
          inProgressCount,
          lockedCount,
          completionPercentage,
          streak,
        },
      };
    } catch (error) {
      return badgeError(error);
    }
  },

  async getUserBadges(userId: string, signal?: AbortSignal) {
    try {
      const trimmed = typeof userId === "string" ? userId.trim() : "";
      if (!trimmed) throw new Error("User ID is required.");
      const data = requiredObject(
        unwrap<unknown>(
          await api.get(`/badges/user/${encodeURIComponent(trimmed)}`, {
            signal,
          }),
        ),
        "The user badges response was invalid.",
      );
      const badges = requiredRecords(
        data.badges,
        isEarned,
        "The user badges response did not contain a valid badge list.",
      );
      if (
        data.featuredBadge !== null &&
        data.featuredBadge !== undefined &&
        !isBadge(data.featuredBadge)
      ) {
        throw new Error("The featured badge response was invalid.");
      }
      return {
        badges: badges.map(normalizeAward),
        featuredBadge: isBadge(data.featuredBadge)
          ? normalizeBadge(data.featuredBadge)
          : null,
        // Older servers omit this additive field; treat their filtered list as
        // visible to preserve compatibility while newer servers distinguish
        // an empty collection from one hidden by privacy rules.
        visibility: data.visibility === "hidden" ? ("hidden" as const) : ("visible" as const),
      };
    } catch (error) {
      return badgeError(error);
    }
  },

  async getBadgeDetails(badgeId: string, signal?: AbortSignal) {
    try {
      const trimmed = typeof badgeId === "string" ? badgeId.trim() : "";
      if (!trimmed) throw new Error("Badge ID is required.");
      const data = unwrap<unknown>(
        await api.get(`/badges/${encodeURIComponent(trimmed)}`, { signal }),
      );
      if (!isBadge(data)) {
        throw new Error("The badge details response was invalid.");
      }
      return normalizeBadge(data);
    } catch (error) {
      return badgeError(error);
    }
  },

  async setFeaturedBadge(badgeId: string | null, signal?: AbortSignal) {
    try {
      if (badgeId !== null && !badgeId.trim()) {
        throw new Error("Select an earned badge to feature.");
      }
      const data = requiredObject(
        unwrap<unknown>(
          await api.patch(
            "/badges/featured",
            { badgeId: badgeId ? badgeId.trim() : "none" },
            { signal },
          ),
        ),
        "The featured badge response was invalid.",
      );
      if (
        data.featuredBadge !== null &&
        data.featuredBadge !== undefined &&
        !isBadge(data.featuredBadge)
      ) {
        throw new Error("The featured badge response was invalid.");
      }
      return {
        featuredBadge: isBadge(data.featuredBadge)
          ? normalizeBadge(data.featuredBadge)
          : null,
      };
    } catch (error) {
      return badgeError(error);
    }
  },

  async clearFeaturedBadge(signal?: AbortSignal) {
    return badgesApi.setFeaturedBadge(null, signal);
  },

  async updateBadgeVisibility(
    visibility: BadgeVisibility,
    signal?: AbortSignal,
  ) {
    try {
      if (!isVisibility(visibility)) {
        throw new Error("Choose a valid badge visibility setting.");
      }
      const data = requiredObject(
        unwrap<unknown>(
          await api.patch("/badges/visibility", { visibility }, { signal }),
        ),
        "The badge visibility response was invalid.",
      );
      if (!isVisibility(data.visibility)) {
        throw new Error("The badge visibility response was invalid.");
      }
      return { visibility: data.visibility };
    } catch (error) {
      return badgeError(error);
    }
  },

  // Compatibility methods used by the existing native profile and detail screens.
  getCatalog(signal?: AbortSignal) {
    return badgesApi.getBadgeCatalog(signal);
  },
  getMine(signal?: AbortSignal) {
    return badgesApi.getMyBadges(signal);
  },
  getAchievements(signal?: AbortSignal) {
    return badgesApi.getMyAchievements(signal);
  },
  getForUser(userId: string, signal?: AbortSignal) {
    return badgesApi.getUserBadges(userId, signal);
  },
  getDetail(badgeId: string, signal?: AbortSignal) {
    return badgesApi.getBadgeDetails(badgeId, signal);
  },
  setFeatured(badgeId: string | null, signal?: AbortSignal) {
    return badgesApi.setFeaturedBadge(badgeId, signal);
  },
  setVisibility(visibility: BadgeVisibility, signal?: AbortSignal) {
    return badgesApi.updateBadgeVisibility(visibility, signal);
  },
};
