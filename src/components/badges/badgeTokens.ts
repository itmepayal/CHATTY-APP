import { alpha } from "../../theme/theme";

export type BadgeRarityKey =
  | "common"
  | "uncommon"
  | "rare"
  | "epic"
  | "legendary"
  | "mythic";

export type RarityToken = {
  key: BadgeRarityKey;
  label: string;
  accent: string;
  textLight: string;
  textDark: string;
  surfaceLight: string;
  surfaceDark: string;
  borderLight: string;
  borderDark: string;
};

export const RARITY_TOKENS: Record<BadgeRarityKey, RarityToken> = {
  common: {
    key: "common",
    label: "Common",
    accent: "#64748b",
    textLight: "#334155",
    textDark: "#cbd5e1",
    surfaceLight: alpha("#64748b", 0.14),
    surfaceDark: alpha("#334155", 0.36),
    borderLight: alpha("#94a3b8", 0.35),
    borderDark: alpha("#475569", 0.45),
  },
  uncommon: {
    key: "uncommon",
    label: "Uncommon",
    accent: "#10b981",
    textLight: "#047857",
    textDark: "#34d399",
    surfaceLight: alpha("#10b981", 0.15),
    surfaceDark: alpha("#064e3b", 0.45),
    borderLight: alpha("#10b981", 0.4),
    borderDark: alpha("#10b981", 0.32),
  },
  rare: {
    key: "rare",
    label: "Rare",
    accent: "#0ea5e9",
    textLight: "#0369a1",
    textDark: "#38bdf8",
    surfaceLight: alpha("#0ea5e9", 0.15),
    surfaceDark: alpha("#0c4a6e", 0.45),
    borderLight: alpha("#0ea5e9", 0.4),
    borderDark: alpha("#0ea5e9", 0.32),
  },
  epic: {
    key: "epic",
    label: "Epic",
    accent: "#a855f7",
    textLight: "#7e22ce",
    textDark: "#d8b4fe",
    surfaceLight: alpha("#a855f7", 0.15),
    surfaceDark: alpha("#581c87", 0.45),
    borderLight: alpha("#a855f7", 0.4),
    borderDark: alpha("#a855f7", 0.32),
  },
  legendary: {
    key: "legendary",
    label: "Legendary",
    accent: "#f59e0b",
    textLight: "#b45309",
    textDark: "#fbbf24",
    surfaceLight: alpha("#f59e0b", 0.16),
    surfaceDark: alpha("#78350f", 0.45),
    borderLight: alpha("#f59e0b", 0.5),
    borderDark: alpha("#f59e0b", 0.4),
  },
  mythic: {
    key: "mythic",
    label: "Mythic",
    accent: "#f43f5e",
    textLight: "#be123c",
    textDark: "#fda4af",
    surfaceLight: alpha("#f43f5e", 0.18),
    surfaceDark: alpha("#881337", 0.5),
    borderLight: alpha("#f43f5e", 0.5),
    borderDark: alpha("#fb7185", 0.42),
  },
};

export function getRarityToken(rarity?: string | null): RarityToken {
  const key = String(rarity || "common").trim().toLowerCase() as BadgeRarityKey;
  return RARITY_TOKENS[key] || RARITY_TOKENS.common;
}

export const RARITY_POINTS: Record<BadgeRarityKey, number> = {
  common: 10,
  uncommon: 25,
  rare: 50,
  epic: 100,
  legendary: 250,
  mythic: 500,
};

export function getBadgePoints(badge?: {
  points?: number | null;
  achievementPoints?: number | null;
  rarity?: string | null;
} | null): number {
  if (typeof badge?.points === "number" && Number.isFinite(badge.points) && badge.points >= 0) {
    return badge.points;
  }
  if (
    typeof badge?.achievementPoints === "number" &&
    Number.isFinite(badge.achievementPoints) &&
    badge.achievementPoints >= 0
  ) {
    return badge.achievementPoints;
  }
  const key = String(badge?.rarity || "common").trim().toLowerCase() as BadgeRarityKey;
  return RARITY_POINTS[key] ?? 10;
}

export const CATEGORY_LABELS: Record<string, string> = {
  all: "All Categories",
  messaging: "Messaging",
  social: "Social",
  group: "Groups",
  community: "Communities",
  creator: "Stories & Creator",
  engagement: "Engagement",
  activity: "Activity",
  calling: "Calling",
  profile: "Profile & Identity",
  security: "Security & Privacy",
  special_event: "Special Events",
  official: "Official",
  admin_awarded: "Admin Awarded",
};

export function formatCategoryLabel(category?: string | null): string {
  const key = String(category || "").trim().toLowerCase();
  if (!key) return "";
  return CATEGORY_LABELS[key] || key.replaceAll("_", " ");
}

export const BADGE_VISIBILITY_OPTIONS = [
  { value: "public", label: "Public (Everyone)", shortLabel: "Public" },
  { value: "contacts", label: "Contacts Only", shortLabel: "Contacts" },
  { value: "private", label: "Private (Only Me)", shortLabel: "Private" },
] as const;

export function formatVisibilityLabel(visibility?: string | null): string {
  const key = String(visibility || "").trim().toLowerCase();
  if (key === "contacts") return "Contacts Only";
  if (key === "private") return "Private (Only Me)";
  if (key === "hidden") return "Private (Only Me)";
  if (key === "visible") return "Visible on Profile";
  return "Public (Everyone)";
}
