import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { BadgeArtwork } from "../components/badges/BadgeArtwork";
import { BadgeCollectionCard } from "../components/badges/BadgeCollectionCard";
import {
  BadgesOverviewSkeleton,
  BadgeGridSkeleton,
  AchievementCardsSkeleton,
} from "../components/badges/BadgeSkeletons";
import {
  formatCategoryLabel,
  getBadgePoints,
  getRarityToken,
} from "../components/badges/badgeTokens";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  useSettingsStyles,
} from "../components/settings/settings";
import { fonts, usePalette, type UiPalette } from "../components/ui";
import { SairaText, SairaTextInput } from "../components/ui/SairaText";
import { useToast } from "../hooks/useToast";
import {
  normalizeEarnedBadgeCollection,
  type AchievementProgress,
  type BadgeItem,
  type EarnedBadge,
} from "../lib/api/badges.api";
import { badgesStore } from "../lib/badges/badgesStore";
import { useBadges } from "../lib/badges/useBadges";
import { RADIUS } from "../theme/radius";
import { alpha } from "../theme/theme";

/* -------------------------------------------------------------------------- */
/*  Types & constants                                                          */
/* -------------------------------------------------------------------------- */

type Tab =
  | "all"
  | "earned"
  | "in_progress"
  | "locked"
  | "featured"
  | "achievements";
type SortMode = "default" | "progress" | "rarity" | "recent";
type IconName = React.ComponentProps<typeof Ionicons>["name"];
type Styles = ReturnType<typeof makeStyles>;

type BadgeGridEntry = {
  badge: BadgeItem;
  award?: EarnedBadge;
};

type StatItem = { label: string; value: string; color: string };

type TabItem = { key: Tab; label: string; icon: IconName; count?: number };

const RARITY_RANK: Record<string, number> = {
  common: 1,
  uncommon: 2,
  rare: 3,
  epic: 4,
  legendary: 5,
  mythic: 6,
};

const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: "default", label: "Recommended" },
  { value: "progress", label: "Most progress" },
  { value: "rarity", label: "Rarity" },
  { value: "recent", label: "Recently earned" },
];

const RARITIES = [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
  "mythic",
] as const;

// Keep the overview focused; the dedicated achievements route owns the full list.
const MILESTONES_PER_SECTION = 1;

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const categoryIconName = (category: string): IconName => {
  switch (category.trim().toLowerCase()) {
    case "messaging":
      return "chatbubble-ellipses-outline";
    case "social":
      return "people-outline";
    case "group":
      return "albums-outline";
    case "community":
      return "earth-outline";
    case "creator":
      return "sparkles-outline";
    case "engagement":
    case "activity":
      return "flame-outline";
    case "calling":
      return "call-outline";
    case "profile":
      return "person-circle-outline";
    case "security":
      return "shield-checkmark-outline";
    case "special_event":
      return "star-outline";
    default:
      return "pricetag-outline";
  }
};

const isDisplayBadge = (badge: unknown): badge is BadgeItem =>
  Boolean(
    badge &&
    typeof badge === "object" &&
    (typeof (badge as BadgeItem).slug === "string" ||
      typeof (badge as BadgeItem)._id === "string"),
  );

const matchesBadge = (
  earned: EarnedBadge[],
  badge: { _id?: string; slug?: string },
) =>
  earned.some(
    (entry) =>
      (badge.slug &&
        (entry?.badge?.slug ?? entry?.badgeSlug ?? entry?.slug) ===
          badge.slug) ||
      (badge._id &&
        String(entry?.badge?._id ?? entry?.badgeId) === String(badge._id)),
  );

const findAwardForBadge = (
  earned: ReturnType<typeof normalizeEarnedBadgeCollection>,
  badge: { _id?: string; slug?: string },
) =>
  earned.find(
    ({ badge: earnedBadge }) =>
      (badge.slug && earnedBadge.slug === badge.slug) ||
      (badge._id && earnedBadge._id === badge._id),
  )?.award;

const formatEarnedDate = (raw?: string | null) => {
  if (typeof raw !== "string" || !Number.isFinite(Date.parse(raw))) return null;
  return new Date(raw).toLocaleDateString();
};

const clampPercent = (value: number) => Math.max(0, Math.min(100, value));

/* -------------------------------------------------------------------------- */
/*  Small presentational components                                            */
/* -------------------------------------------------------------------------- */

function ProgressBar({
  percent,
  color,
  track,
  s,
}: {
  percent: number;
  color: string;
  track: string;
  s: Styles;
}) {
  return (
    <View style={[s.progressTrack, { backgroundColor: track }]}>
      <View
        style={[
          s.progressFill,
          { width: `${clampPercent(percent)}%`, backgroundColor: color },
        ]}
      />
    </View>
  );
}

function InfoPill({
  icon,
  label,
  color,
  s,
}: {
  icon: IconName;
  label: string;
  color: string;
  s: Styles;
}) {
  return (
    <View
      style={[
        s.infoPill,
        {
          backgroundColor: alpha(color, 0.1),
          borderColor: alpha(color, 0.24),
        },
      ]}
    >
      <Ionicons name={icon} size={13} color={color} />
      <SairaText style={[s.infoPillText, { color }]} numberOfLines={1}>
        {label}
      </SairaText>
    </View>
  );
}

/**
 * Top summary card. Used on both the badge tabs and the achievements tab,
 * so the screen always opens with the same "how am I doing" answer.
 */
function OverviewCard({
  p,
  s,
  title,
  percent,
  caption,
  pointsLabel,
  streakLabel,
  stats,
}: {
  p: UiPalette;
  s: Styles;
  title: string;
  percent: number | null;
  caption: string;
  pointsLabel: string | null;
  streakLabel: string | null;
  stats: StatItem[];
}) {
  return (
    <View style={[s.card, { backgroundColor: p.card, borderColor: p.line }]}>
      <View style={s.overviewTop}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <SairaText style={[s.overviewTitle, { color: p.muted }]}>
            {title}
          </SairaText>
          <SairaText style={[s.overviewPercent, { color: p.text }]}>
            {percent === null ? "—" : `${Math.round(percent)}%`}
          </SairaText>
        </View>
        <View style={s.overviewPills}>
          {pointsLabel ? (
            <InfoPill
              icon="star-outline"
              label={pointsLabel}
              color={p.primary}
              s={s}
            />
          ) : null}
          {streakLabel ? (
            <InfoPill
              icon="flame-outline"
              label={streakLabel}
              color={p.primary}
              s={s}
            />
          ) : null}
        </View>
      </View>

      <ProgressBar
        percent={percent ?? 0}
        color={p.primary}
        track={p.line}
        s={s}
      />
      <SairaText style={[s.progressCaption, { color: p.muted }]}>
        {caption}
      </SairaText>

      <View style={[s.statsRow, { borderTopColor: p.line }]}>
        {stats.map((stat, index) => (
          <View
            key={stat.label}
            style={[
              s.statCell,
              index > 0 && {
                borderLeftWidth: StyleSheet.hairlineWidth,
                borderLeftColor: p.line,
              },
            ]}
          >
            <SairaText
              style={[s.statValue, { color: stat.color }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {stat.value}
            </SairaText>
            <SairaText
              style={[s.statLabel, { color: p.muted }]}
              numberOfLines={1}
            >
              {stat.label}
            </SairaText>
          </View>
        ))}
      </View>
    </View>
  );
}

function MilestonePreviewCard({
  achievement,
  onPress,
  p,
  s,
}: {
  achievement: AchievementProgress;
  onPress: () => void;
  p: UiPalette;
  s: Styles;
}) {
  const target = Math.max(1, achievement.targetProgress || 1);
  const current = achievement.isUnlocked
    ? target
    : Math.max(0, achievement.currentProgress || 0);
  const percent = clampPercent(
    achievement.isUnlocked
      ? 100
      : (achievement.percentage ?? Math.round((current / target) * 100)),
  );
  const state = achievement.isUnlocked
    ? "unlocked"
    : current > 0 || percent > 0
      ? "in_progress"
      : "locked";
  const coins = Number(achievement.rewards?.coins || 0);
  const points = getBadgePoints(achievement);
  const stateColor =
    state === "unlocked"
      ? p.online
      : state === "in_progress"
        ? p.primary
        : p.muted;
  const rt = getRarityToken(achievement.rarity);
  const rarityText = p.isDarkBg ? rt.textDark : rt.textLight;
  const rarityBg = p.isDarkBg ? rt.surfaceDark : rt.surfaceLight;
  const rarityBorder = p.isDarkBg ? rt.borderDark : rt.borderLight;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`View ${achievement.name} achievement`}
      style={({ pressed }) => [
        s.milestoneCard,
        {
          backgroundColor: p.card,
          borderColor: state === "unlocked" ? rarityBorder : p.line,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <View style={s.milestoneTop}>
        <BadgeArtwork
          badge={achievement}
          size={48}
          muted={state === "locked"}
          inProgress={state === "in_progress"}
          isFeatured={Boolean(achievement.isFeatured)}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={s.milestoneHeaderRow}>
            <SairaText
              style={[s.milestoneTitle, { color: p.text }]}
              numberOfLines={1}
            >
              {achievement.name}
            </SairaText>
            <View style={s.statusInline}>
              <Ionicons
                name={
                  state === "unlocked"
                    ? "checkmark-circle"
                    : state === "in_progress"
                      ? "trending-up-outline"
                      : "lock-closed-outline"
                }
                size={13}
                color={stateColor}
              />
              <SairaText style={[s.statusInlineText, { color: stateColor }]}>
                {state === "unlocked"
                  ? "Unlocked"
                  : state === "in_progress"
                    ? `${Math.round(percent)}%`
                    : "Locked"}
              </SairaText>
            </View>
          </View>
          <SairaText
            style={[s.milestoneDesc, { color: p.muted }]}
            numberOfLines={2}
          >
            {achievement.description ||
              achievement.requirementDescription ||
              "Complete the milestone to unlock this badge."}
          </SairaText>
        </View>
      </View>

      <View style={s.milestoneProgressRow}>
        <View style={{ flex: 1 }}>
          <ProgressBar
            percent={percent}
            color={stateColor}
            track={p.line}
            s={s}
          />
        </View>
        <SairaText style={[s.milestoneCount, { color: p.text2 }]}>
          {current} / {target}
        </SairaText>
      </View>

      <View style={s.milestoneChips}>
        <View
          style={[
            s.miniChip,
            { backgroundColor: rarityBg, borderColor: rarityBorder },
          ]}
        >
          <SairaText style={[s.miniChipText, { color: rarityText }]}>
            {rt.label}
          </SairaText>
        </View>
        {achievement.category ? (
          <View
            style={[
              s.miniChip,
              { backgroundColor: p.surface, borderColor: p.line },
            ]}
          >
            <SairaText style={[s.miniChipText, { color: p.text2 }]}>
              {formatCategoryLabel(achievement.category)}
            </SairaText>
          </View>
        ) : null}
        <View
          style={[
            s.miniChip,
            {
              backgroundColor: alpha(p.primary, 0.1),
              borderColor: alpha(p.primary, 0.24),
            },
          ]}
        >
          <SairaText style={[s.miniChipText, { color: p.primary }]}>
            {coins > 0 ? `+${coins} coins` : `+${points} pts`}
          </SairaText>
        </View>
      </View>
    </Pressable>
  );
}

/* -------------------------------------------------------------------------- */
/*  Screen                                                                     */
/* -------------------------------------------------------------------------- */

export default function BadgesScreen() {
  const p = usePalette();
  const settingsStyles = useSettingsStyles();
  const s = useMemo(() => makeStyles(p), [p]);
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const state = useBadges();

  const mountedRef = useRef(true);
  const refreshInFlightRef = useRef(false);
  const tabScrollRef = useRef<ScrollViewInstance | null>(null);
  const tabLayoutsRef = useRef<
    Partial<Record<Tab, { x: number; width: number }>>
  >({});
  const tabViewportWidthRef = useRef(0);

  const [tab, setTab] = useState<Tab>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [rarityFilter, setRarityFilter] = useState("all");
  const [sortBy, setSortBy] = useState<SortMode>("default");
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const cardGap = 10;
  const horizontalPad = 16;
  const cardWidth = Math.floor(
    (Math.min(windowWidth, 640) - horizontalPad * 2 - cardGap) / 2,
  );
  const contentBottomPad = Math.max(insets.bottom + 28, 40);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      void badgesStore.loadOverview();
    }, []),
  );

  const goBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings" as never);
    }
  }, [router]);

  /* ----------------------------- data derivation ---------------------------- */

  const catalog = useMemo(
    () =>
      state.catalog
        .filter(isDisplayBadge)
        .filter(
          (badge) => !badge.isSecret || matchesBadge(state.myBadges, badge),
        ),
    [state.catalog, state.myBadges],
  );

  const earnedList = useMemo(
    () => normalizeEarnedBadgeCollection(state.myBadges),
    [state.myBadges],
  );

  const achievementForBadge = useCallback(
    (badge: { _id?: string; slug?: string }) =>
      state.achievements.find(
        (achievement) =>
          (badge.slug && achievement.slug === badge.slug) ||
          (badge._id && achievement._id === badge._id),
      ),
    [state.achievements],
  );

  const hasProgress = useCallback(
    (badge: { _id?: string; slug?: string }) => {
      const achievement = achievementForBadge(badge);
      return Boolean(
        achievement &&
        !achievement.isUnlocked &&
        achievement.currentProgress > 0,
      );
    },
    [achievementForBadge],
  );

  const inProgressCatalog = useMemo(
    () =>
      catalog.filter(
        (badge) => !matchesBadge(state.myBadges, badge) && hasProgress(badge),
      ),
    [catalog, state.myBadges, hasProgress],
  );

  const lockedList = useMemo(
    () =>
      catalog.filter((badge) => {
        const achievement = achievementForBadge(badge);
        return (
          !matchesBadge(state.myBadges, badge) &&
          !achievement?.isUnlocked &&
          !hasProgress(badge)
        );
      }),
    [catalog, state.myBadges, hasProgress, achievementForBadge],
  );

  const categories = useMemo(() => {
    const records = tab === "achievements" ? state.achievements : catalog;
    const supported = [
      ...new Set(
        records
          .map((badge) => badge.category)
          .filter((category): category is string => Boolean(category?.trim())),
      ),
    ];
    return [
      { id: "all", label: "All" },
      ...supported.map((category) => ({
        id: category,
        label: formatCategoryLabel(category),
      })),
    ];
  }, [catalog, state.achievements, tab]);

  const matchesFilters = useCallback(
    (badge: BadgeItem) => {
      if (
        categoryFilter !== "all" &&
        (badge.category || "").toLowerCase() !== categoryFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        rarityFilter !== "all" &&
        (badge.rarity || "common").toLowerCase() !== rarityFilter.toLowerCase()
      ) {
        return false;
      }
      const q = searchQuery.trim().toLowerCase();
      if (q) {
        return (
          badge.name?.toLowerCase().includes(q) ||
          badge.description?.toLowerCase().includes(q) ||
          badge.category?.toLowerCase().includes(q)
        );
      }
      return true;
    },
    [categoryFilter, rarityFilter, searchQuery],
  );

  const sortBadges = useCallback(
    <T extends BadgeItem | { badge: BadgeItem; award?: EarnedBadge }>(
      list: T[],
    ): T[] => {
      if (sortBy === "default") return list;
      const unwrapItem = (
        item: T,
      ): { badge: BadgeItem; award?: EarnedBadge } => {
        if (
          "award" in item ||
          ("badge" in item &&
            item.badge &&
            typeof item.badge === "object" &&
            "slug" in item.badge)
        ) {
          return item as { badge: BadgeItem; award?: EarnedBadge };
        }
        return { badge: item as BadgeItem };
      };
      return [...list].sort((a, b) => {
        const { badge: badgeA, award: awardA } = unwrapItem(a);
        const { badge: badgeB, award: awardB } = unwrapItem(b);
        if (sortBy === "rarity") {
          return (
            (RARITY_RANK[String(badgeB.rarity || "common").toLowerCase()] ||
              0) -
            (RARITY_RANK[String(badgeA.rarity || "common").toLowerCase()] || 0)
          );
        }
        if (sortBy === "progress") {
          const achA = achievementForBadge(badgeA);
          const achB = achievementForBadge(badgeB);
          const pctA = achA?.isUnlocked
            ? 100
            : (achA?.percentage ?? badgeA.percentage ?? 0);
          const pctB = achB?.isUnlocked
            ? 100
            : (achB?.percentage ?? badgeB.percentage ?? 0);
          return pctB - pctA;
        }
        if (sortBy === "recent") {
          const rawA = awardA?.unlockedAt || badgeA.unlockedAt;
          const rawB = awardB?.unlockedAt || badgeB.unlockedAt;
          const timeA = rawA ? Date.parse(String(rawA)) : 0;
          const timeB = rawB ? Date.parse(String(rawB)) : 0;
          return (
            (Number.isFinite(timeB) ? timeB : 0) -
            (Number.isFinite(timeA) ? timeA : 0)
          );
        }
        return 0;
      });
    },
    [sortBy, achievementForBadge],
  );

  const filteredAll: BadgeGridEntry[] = useMemo(
    () =>
      sortBadges(catalog.filter(matchesFilters)).map((badge) => ({
        badge,
        award: findAwardForBadge(earnedList, badge),
      })),
    [catalog, earnedList, matchesFilters, sortBadges],
  );

  const filteredEarned: BadgeGridEntry[] = useMemo(
    () => sortBadges(earnedList.filter((item) => matchesFilters(item.badge))),
    [earnedList, matchesFilters, sortBadges],
  );

  const filteredInProgress: BadgeGridEntry[] = useMemo(
    () =>
      sortBadges(inProgressCatalog.filter(matchesFilters)).map((badge) => ({
        badge,
      })),
    [inProgressCatalog, matchesFilters, sortBadges],
  );

  const filteredLocked: BadgeGridEntry[] = useMemo(
    () =>
      sortBadges(lockedList.filter(matchesFilters)).map((badge) => ({
        badge,
      })),
    [lockedList, matchesFilters, sortBadges],
  );

  const filteredFeatured: BadgeGridEntry[] = useMemo(
    () =>
      sortBadges(
        earnedList.filter(
          (item) =>
            (item.award.isFeatured ||
              state.featuredBadge?.slug === item.badge.slug ||
              state.featuredBadge?._id === item.badge._id) &&
            matchesFilters(item.badge),
        ),
      ),
    [earnedList, matchesFilters, sortBadges, state.featuredBadge],
  );

  const inProgressAchievements = useMemo(
    () =>
      state.achievements
        .filter(
          (item) =>
            !item.isUnlocked &&
            item.currentProgress > 0 &&
            matchesFilters(item),
        )
        .sort((a, b) => (b.percentage || 0) - (a.percentage || 0)),
    [state.achievements, matchesFilters],
  );

  const completedAchievements = useMemo(
    () =>
      state.achievements.filter(
        (item) => item.isUnlocked && matchesFilters(item),
      ),
    [state.achievements, matchesFilters],
  );

  const lockedAchievements = useMemo(
    () =>
      state.achievements.filter(
        (item) =>
          !item.isUnlocked && item.currentProgress <= 0 && matchesFilters(item),
      ),
    [state.achievements, matchesFilters],
  );

  /* -------------------------------- statistics ------------------------------- */

  const total = state.stats.totalBadges || catalog.length;
  const earnedCount = earnedList.length;
  const inProgressCount =
    state.stats.inProgressCount || inProgressCatalog.length;
  const lockedCount = Math.max(
    0,
    state.stats.lockedCount ?? total - earnedCount - inProgressCount,
  );
  const streakDays = state.stats.streak;
  const achievementPoints = useMemo(
    () => earnedList.reduce((sum, { badge }) => sum + getBadgePoints(badge), 0),
    [earnedList],
  );
  const hasAchievementPoints = state.loadedAt.mine > 0 || earnedList.length > 0;
  const completion =
    state.loadedAt.achievements > 0
      ? Math.max(0, Math.min(100, state.stats.completionPercentage))
      : total > 0
        ? Math.min(100, Math.round((earnedCount / total) * 100))
        : null;

  const achievementsTotal = state.achievements.length;
  const achievementsDone = useMemo(
    () => state.achievements.filter((a) => a.isUnlocked).length,
    [state.achievements],
  );
  const achievementsActive = useMemo(
    () =>
      state.achievements.filter((a) => !a.isUnlocked && a.currentProgress > 0)
        .length,
    [state.achievements],
  );
  const achievementCompletion =
    achievementsTotal > 0
      ? Math.round((achievementsDone / achievementsTotal) * 100)
      : null;

  const pointsLabel = hasAchievementPoints
    ? `${achievementPoints.toLocaleString()} pts`
    : null;
  const streakLabel = streakDays == null ? null : `${streakDays}d streak`;

  /* ---------------------------------- tabs ---------------------------------- */

  const navigationTabs = useMemo(() => {
    const tabs: TabItem[] = [
      { key: "all", label: "All", icon: "apps-outline", count: total },
      {
        key: "earned",
        label: "Unlocked",
        icon: "checkmark-circle-outline",
        count: earnedCount,
      },
    ];
    if (state.achievements.length > 0 || inProgressCount > 0) {
      tabs.push({
        key: "in_progress",
        label: "In progress",
        icon: "trending-up-outline",
        count: inProgressCount,
      });
    }
    tabs.push({
      key: "locked",
      label: "Locked",
      icon: "lock-closed-outline",
      count: lockedCount,
    });
    if (
      state.featuredBadge ||
      earnedList.some(({ award }) => award.isFeatured)
    ) {
      tabs.push({ key: "featured", label: "Featured", icon: "star-outline" });
    }
    tabs.push({
      key: "achievements",
      label: "Achievements",
      icon: "trophy-outline",
      count: achievementsTotal,
    });
    return tabs;
  }, [
    total,
    earnedCount,
    inProgressCount,
    lockedCount,
    achievementsTotal,
    state.achievements.length,
    state.featuredBadge,
    earnedList,
  ]);

  const activeError =
    tab === "earned" || tab === "featured"
      ? state.errors.mine
      : tab === "achievements"
        ? state.errors.achievements
        : state.errors.catalog;

  const hasInitialData =
    state.catalog.length > 0 ||
    state.myBadges.length > 0 ||
    state.achievements.length > 0;

  const isInitialLoading =
    (state.loadingCatalog || state.loadingMine || state.loadingAchievements) &&
    !hasInitialData;

  /* --------------------------------- actions -------------------------------- */

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    try {
      const loaded = await state.refresh();
      if (!mountedRef.current) return;
      if (loaded) {
        toast.success("Badges updated.");
      } else {
        toast.error("Could not refresh badges. Please try again.");
      }
    } catch {
      if (mountedRef.current) {
        toast.error("Could not refresh badges. Check your connection.");
      }
    } finally {
      refreshInFlightRef.current = false;
    }
  }, [state, toast]);

  const selectTab = (nextTab: Tab) => {
    setTab(nextTab);
    setCategoryFilter("all");
    requestAnimationFrame(() => {
      const layout = tabLayoutsRef.current[nextTab];
      const viewportWidth = tabViewportWidthRef.current;
      if (!layout || !viewportWidth) return;
      const targetX = Math.max(
        0,
        layout.x + layout.width / 2 - viewportWidth / 2,
      );
      tabScrollRef.current?.scrollTo({ x: targetX, animated: true });
    });
  };

  const toggleFeatured = useCallback(
    async (badgeId: string, currentlyFeatured: boolean) => {
      try {
        await badgesStore.setFeatured(currentlyFeatured ? null : badgeId);
        if (!mountedRef.current) return;
        toast.success(
          currentlyFeatured
            ? "Featured badge removed."
            : "Featured badge updated.",
        );
      } catch (error) {
        if (mountedRef.current) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Could not update featured badge.",
          );
        }
      }
    },
    [toast],
  );

  const openBadgeDetail = useCallback(
    (badgeId: string) => {
      if (!badgeId) return;
      router.push({
        pathname: "/badge/[badgeId]",
        params: { badgeId },
      });
    },
    [router],
  );

  const resetFilters = useCallback(() => {
    setSortBy("default");
    setRarityFilter("all");
  }, []);

  const activeBadgeList = useMemo<BadgeGridEntry[]>(() => {
    switch (tab) {
      case "earned":
        return filteredEarned;
      case "in_progress":
        return filteredInProgress;
      case "locked":
        return filteredLocked;
      case "featured":
        return filteredFeatured;
      default:
        return filteredAll;
    }
  }, [
    tab,
    filteredAll,
    filteredEarned,
    filteredInProgress,
    filteredLocked,
    filteredFeatured,
  ]);

  const isTabLoading =
    tab === "earned" || tab === "featured"
      ? state.loadingMine && earnedList.length === 0
      : tab === "in_progress"
        ? state.loadingAchievements && state.achievements.length === 0
        : state.loadingCatalog && catalog.length === 0;

  const featuredOwned = Boolean(
    state.featuredBadge && matchesBadge(state.myBadges, state.featuredBadge),
  );
  const featuredRarity = state.featuredBadge
    ? getRarityToken(state.featuredBadge.rarity)
    : null;

  const activeFilterCount =
    (rarityFilter !== "all" ? 1 : 0) + (sortBy !== "default" ? 1 : 0);

  /* ------------------------------ render pieces ----------------------------- */

  const renderFeaturedCard = () => {
    const accent = featuredRarity?.accent || p.primary;
    return (
      <View style={[s.card, { backgroundColor: p.card, borderColor: p.line }]}>
        <Pressable
          onPress={() =>
            state.featuredBadge &&
            openBadgeDetail(
              state.featuredBadge.slug || state.featuredBadge._id || "",
            )
          }
          disabled={!state.featuredBadge}
          accessibilityRole={state.featuredBadge ? "button" : undefined}
          accessibilityLabel={
            state.featuredBadge
              ? `Featured badge ${state.featuredBadge.name}`
              : "No featured badge selected"
          }
          style={({ pressed }) => [
            s.featuredRow,
            pressed && state.featuredBadge && { opacity: 0.78 },
          ]}
        >
          <View
            style={[
              s.featuredArt,
              {
                backgroundColor: alpha(accent, 0.1),
                borderColor: alpha(accent, state.featuredBadge ? 0.3 : 0.18),
              },
            ]}
          >
            {state.featuredBadge ? (
              <BadgeArtwork
                badge={state.featuredBadge}
                size={50}
                isFeatured
                muted={!featuredOwned}
              />
            ) : (
              <Ionicons name="trophy-outline" size={26} color={p.primary} />
            )}
          </View>

          <View style={s.featuredTextCol}>
            <View style={s.featuredMetaRow}>
              <SairaText style={[s.featuredLabel, { color: p.primary }]}>
                Featured badge
              </SairaText>
              {featuredRarity ? (
                <View
                  style={[
                    s.miniChip,
                    {
                      backgroundColor: p.isDarkBg
                        ? featuredRarity.surfaceDark
                        : featuredRarity.surfaceLight,
                      borderColor: p.isDarkBg
                        ? featuredRarity.borderDark
                        : featuredRarity.borderLight,
                    },
                  ]}
                >
                  <SairaText
                    style={[
                      s.miniChipText,
                      {
                        color: p.isDarkBg
                          ? featuredRarity.textDark
                          : featuredRarity.textLight,
                      },
                    ]}
                  >
                    {featuredRarity.label}
                  </SairaText>
                </View>
              ) : null}
              {state.featuredBadge ? (
                <View
                  style={[
                    s.miniChip,
                    {
                      backgroundColor: alpha(
                        featuredOwned ? p.online : p.muted,
                        0.12,
                      ),
                      borderColor: alpha(
                        featuredOwned ? p.online : p.muted,
                        0.28,
                      ),
                    },
                  ]}
                >
                  <SairaText
                    style={[
                      s.miniChipText,
                      { color: featuredOwned ? p.online : p.muted },
                    ]}
                  >
                    {featuredOwned ? "Earned" : "Locked"}
                  </SairaText>
                </View>
              ) : null}
            </View>
            <SairaText
              style={[s.featuredName, { color: p.text }]}
              numberOfLines={1}
            >
              {state.featuredBadge?.name || "No featured badge yet"}
            </SairaText>
            <SairaText
              style={[s.featuredDesc, { color: p.muted }]}
              numberOfLines={2}
            >
              {state.featuredBadge?.description ||
                "Pick an earned badge to show on your profile and contact card."}
            </SairaText>
          </View>

          {state.featuredBadge ? (
            <Ionicons name="chevron-forward" size={16} color={p.muted} />
          ) : null}
        </Pressable>

        <Pressable
          onPress={() => router.push("/badges/featured")}
          accessibilityRole="button"
          accessibilityLabel={
            state.featuredBadge
              ? "Change featured badge"
              : "Choose featured badge"
          }
          style={({ pressed }) => [
            s.featuredFooter,
            { borderTopColor: p.line },
            pressed && { opacity: 0.72 },
          ]}
        >
          <View style={s.featuredFooterLeft}>
            <Ionicons name="star-outline" size={15} color={p.primary} />
            <SairaText
              style={[s.featuredFooterLabel, { color: p.primary }]}
              numberOfLines={1}
            >
              {state.featuredBadge
                ? "Change featured badge"
                : "Choose featured badge"}
            </SairaText>
          </View>
          <Ionicons name="chevron-forward" size={15} color={p.primary} />
        </Pressable>
      </View>
    );
  };

  const renderToolbar = (showSortAndRarity: boolean) => (
    <View style={{ gap: 10 }}>
      <View style={s.toolbarRow}>
        <View
          style={[
            s.searchBox,
            { backgroundColor: p.surface, borderColor: p.line },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={p.muted} />
          <SairaTextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by name or category"
            placeholderTextColor={p.muted}
            style={[s.searchInput, { color: p.text }]}
            returnKeyType="search"
            accessibilityLabel="Search badges"
          />
          {searchQuery ? (
            <Pressable
              onPress={() => setSearchQuery("")}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={p.muted} />
            </Pressable>
          ) : null}
        </View>

        {showSortAndRarity ? (
          <Pressable
            onPress={() => setShowFilters((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel="Sort and filter"
            accessibilityState={{ expanded: showFilters }}
            style={[
              s.filterButton,
              {
                backgroundColor: showFilters
                  ? alpha(p.primary, 0.12)
                  : p.surface,
                borderColor: showFilters ? alpha(p.primary, 0.4) : p.line,
              },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={19}
              color={showFilters || activeFilterCount ? p.primary : p.text2}
            />
            {activeFilterCount > 0 ? (
              <View style={[s.filterDot, { backgroundColor: p.primary }]}>
                <SairaText style={[s.filterDotText, { color: p.onPrimary }]}>
                  {activeFilterCount}
                </SairaText>
              </View>
            ) : null}
          </Pressable>
        ) : null}
      </View>

      {showSortAndRarity && showFilters ? (
        <View
          style={[
            s.filterPanel,
            { backgroundColor: p.card, borderColor: p.line },
          ]}
        >
          <View style={s.filterPanelHeader}>
            <SairaText style={[s.filterGroupLabel, { color: p.text }]}>
              Sort by
            </SairaText>
            {activeFilterCount > 0 ? (
              <Pressable
                onPress={resetFilters}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Reset sort and rarity"
              >
                <SairaText style={[s.resetText, { color: p.primary }]}>
                  Reset
                </SairaText>
              </Pressable>
            ) : null}
          </View>
          <View style={s.chipWrap}>
            {SORT_OPTIONS.map((opt) => {
              const active = sortBy === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => setSortBy(opt.value)}
                  style={[
                    s.chip,
                    {
                      backgroundColor: active
                        ? alpha(p.primary, 0.12)
                        : p.surface,
                      borderColor: active ? alpha(p.primary, 0.4) : p.line,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <SairaText
                    style={[
                      s.chipText,
                      { color: active ? p.primary : p.text2 },
                      active && { fontFamily: fonts.semiBold },
                    ]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </SairaText>
                </Pressable>
              );
            })}
          </View>

          <SairaText
            style={[s.filterGroupLabel, { color: p.text, marginTop: 4 }]}
          >
            Rarity
          </SairaText>
          <View style={s.chipWrap}>
            {RARITIES.map((rarity) => {
              const active = rarityFilter === rarity;
              const rt = getRarityToken(rarity);
              const bg = active
                ? p.isDarkBg
                  ? rt.surfaceDark
                  : rt.surfaceLight
                : p.surface;
              const border = active
                ? p.isDarkBg
                  ? rt.borderDark
                  : rt.borderLight
                : p.line;
              const textColor = active
                ? p.isDarkBg
                  ? rt.textDark
                  : rt.textLight
                : p.text2;
              return (
                <Pressable
                  key={rarity}
                  onPress={() => setRarityFilter(active ? "all" : rarity)}
                  style={[s.chip, { backgroundColor: bg, borderColor: border }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <SairaText
                    style={[
                      s.chipText,
                      { color: textColor },
                      active && { fontFamily: fonts.semiBold },
                    ]}
                    numberOfLines={1}
                  >
                    {rt.label}
                  </SairaText>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {categories.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.chipScrollRow}
          keyboardShouldPersistTaps="handled"
        >
          {categories.map(({ id: category, label }) => {
            const active = categoryFilter === category;
            return (
              <Pressable
                key={category}
                onPress={() => setCategoryFilter(category)}
                style={[
                  s.chip,
                  {
                    backgroundColor: active ? p.primary : p.card,
                    borderColor: active ? p.primary : p.line,
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Ionicons
                  name={
                    category === "all"
                      ? "apps-outline"
                      : categoryIconName(category)
                  }
                  size={14}
                  color={active ? p.onPrimary : p.primary}
                />
                <SairaText
                  style={[
                    s.chipText,
                    { color: active ? p.onPrimary : p.text2 },
                    active && { fontFamily: fonts.semiBold },
                  ]}
                  numberOfLines={1}
                >
                  {label}
                </SairaText>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );

  const renderErrorBlock = () =>
    activeError ? (
      <View style={{ gap: 8 }}>
        <Banner
          tone={hasInitialData ? "info" : "danger"}
          sairaOnly
          text={
            hasInitialData
              ? "Can't refresh right now. Showing your saved collection."
              : activeError
          }
        />
        <ActionButton
          label="Try again"
          icon="refresh-outline"
          variant="ghost"
          onPress={() => void refresh()}
        />
      </View>
    ) : null;

  const renderBadgeHeader = () => (
    <View style={s.listHeaderWrap}>
      {renderErrorBlock()}

      <OverviewCard
        p={p}
        s={s}
        title="Collection complete"
        percent={completion}
        caption={
          completion !== null
            ? `${earnedCount} of ${total} badges unlocked`
            : "Badge progress isn't available right now."
        }
        pointsLabel={pointsLabel}
        streakLabel={streakLabel}
        stats={[
          { label: "Total", value: String(total), color: p.text },
          { label: "Unlocked", value: String(earnedCount), color: p.online },
          {
            label: "In progress",
            value: String(inProgressCount),
            color: p.primary,
          },
          { label: "Locked", value: String(lockedCount), color: p.text2 },
        ]}
      />

      {renderFeaturedCard()}

      <SectionTitle
        sairaOnly
        title="Badge collection"
        icon="ribbon-outline"
        hint={`${activeBadgeList.length} ${activeBadgeList.length === 1 ? "badge" : "badges"}`}
      />

      {renderToolbar(true)}
    </View>
  );

  const renderAchievementSection = (
    title: string,
    icon: IconName,
    list: AchievementProgress[],
  ) => {
    if (list.length === 0) return null;
    const visible = list.slice(0, MILESTONES_PER_SECTION);
    return (
      <View style={{ gap: 10 }}>
        <SectionTitle
          sairaOnly
          title={title}
          icon={icon}
          hint={
            list.length > visible.length
              ? `${visible.length} of ${list.length}`
              : String(list.length)
          }
        />
        {visible.map((achievement) => (
          <MilestonePreviewCard
            key={achievement._id || achievement.slug}
            achievement={achievement}
            p={p}
            s={s}
            onPress={() => openBadgeDetail(achievement.slug || achievement._id)}
          />
        ))}
      </View>
    );
  };

  const emptyMessage =
    tab === "earned"
      ? earnedList.length
        ? "No unlocked badges match your filters."
        : "You haven't unlocked any badges yet."
      : tab === "in_progress"
        ? "No badges are in progress right now."
        : tab === "locked"
          ? lockedList.length === 0 && catalog.length > 0
            ? "You've unlocked every available badge."
            : "No locked badges match your filters."
          : tab === "featured"
            ? "Choose an earned badge to feature it here."
            : "No badges match your filters.";

  const noAchievementMatches =
    inProgressAchievements.length === 0 &&
    completedAchievements.length === 0 &&
    lockedAchievements.length === 0;

  /* --------------------------------- render --------------------------------- */

  return (
    <SafeAreaView style={settingsStyles.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />

      <ScreenHeader
        sairaOnly
        icon="ribbon-outline"
        title="Badges & achievements"
        subtitle="Your collection and milestones"
        onBack={goBack}
        right={
          <HeaderPill
            icon="star-outline"
            label={
              hasAchievementPoints
                ? `${achievementPoints.toLocaleString()} pts`
                : `${earnedCount}/${total}`
            }
            color={p.primary}
            onPress={() => selectTab("achievements")}
            accessibilityLabel={`${achievementPoints} achievement points`}
          />
        }
      />

      {/* TAB BAR */}
      <View
        style={[
          s.tabBarWrap,
          { backgroundColor: p.bg, borderBottomColor: p.line },
        ]}
      >
        <View
          style={s.tabViewport}
          onLayout={(event) => {
            tabViewportWidthRef.current = event.nativeEvent.layout.width;
          }}
        >
          <ScrollView
            ref={tabScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.tabBarRow}
          >
            {navigationTabs.map((item) => {
              const active = tab === item.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => selectTab(item.key)}
                  onLayout={(event) => {
                    tabLayoutsRef.current[item.key] = {
                      x: event.nativeEvent.layout.x,
                      width: event.nativeEvent.layout.width,
                    };
                  }}
                  style={[
                    s.tabItem,
                    {
                      backgroundColor: active
                        ? alpha(p.primary, 0.12)
                        : p.surface,
                      borderColor: active ? alpha(p.primary, 0.4) : p.line,
                    },
                  ]}
                  accessibilityRole="tab"
                  accessibilityLabel={item.label}
                  accessibilityState={{ selected: active }}
                >
                  <Ionicons
                    name={item.icon}
                    size={14}
                    color={active ? p.primary : p.muted}
                  />
                  <SairaText
                    style={[
                      s.tabItemText,
                      { color: active ? p.text : p.muted },
                      active && { fontFamily: fonts.semiBold },
                    ]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </SairaText>
                  {item.count != null ? (
                    <View
                      style={[
                        s.tabCount,
                        {
                          backgroundColor: active
                            ? alpha(p.primary, 0.18)
                            : p.line,
                        },
                      ]}
                    >
                      <SairaText
                        style={[
                          s.tabCountText,
                          { color: active ? p.primary : p.muted },
                        ]}
                      >
                        {item.count}
                      </SairaText>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>

      {isInitialLoading ? (
        <ScrollView
          contentContainerStyle={[
            settingsStyles.content,
            s.compactContent,
            { paddingBottom: contentBottomPad },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <BadgesOverviewSkeleton p={p} cardWidth={cardWidth} />
        </ScrollView>
      ) : tab === "achievements" ? (
        <ScrollView
          contentContainerStyle={[
            settingsStyles.content,
            s.compactContent,
            { paddingBottom: contentBottomPad },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {activeError ? (
            <View style={{ marginBottom: 14, gap: 8 }}>
              <Banner tone="danger" sairaOnly text={activeError} />
              <ActionButton
                label="Try again"
                icon="refresh-outline"
                variant="ghost"
                onPress={() => void refresh()}
              />
            </View>
          ) : null}

          {state.loadingAchievements && state.achievements.length === 0 ? (
            <View style={{ gap: 14 }}>
              <AchievementCardsSkeleton p={p} cardWidth={cardWidth} count={4} />
            </View>
          ) : state.achievements.length > 0 ? (
            <View style={{ gap: 16 }}>
              <OverviewCard
                p={p}
                s={s}
                title="Achievements complete"
                percent={achievementCompletion}
                caption={`${achievementsDone} of ${achievementsTotal} milestones completed`}
                pointsLabel={pointsLabel}
                streakLabel={null}
                stats={[
                  {
                    label: "Completed",
                    value: String(achievementsDone),
                    color: p.online,
                  },
                  {
                    label: "In progress",
                    value: String(achievementsActive),
                    color: p.primary,
                  },
                  {
                    label: "Not started",
                    value: String(
                      Math.max(
                        0,
                        achievementsTotal -
                          achievementsDone -
                          achievementsActive,
                      ),
                    ),
                    color: p.text2,
                  },
                ]}
              />

              {renderToolbar(false)}

              {noAchievementMatches ? (
                <SettingsGroup compact>
                  <Setting
                    sairaOnly
                    icon="search-outline"
                    label="No achievements found"
                    sub="Try a different search or category."
                    last
                  />
                </SettingsGroup>
              ) : (
                <>
                  {renderAchievementSection(
                    "In progress",
                    "trending-up-outline",
                    inProgressAchievements,
                  )}
                  {renderAchievementSection(
                    "Completed",
                    "checkmark-circle-outline",
                    completedAchievements,
                  )}
                  {renderAchievementSection(
                    "Not started",
                    "lock-closed-outline",
                    lockedAchievements,
                  )}
                </>
              )}

              <ActionButton
                label={`View all ${state.achievements.length} achievements`}
                icon="trophy-outline"
                onPress={() => router.push("/wallet/achievements" as never)}
              />
            </View>
          ) : (
            <SettingsGroup compact>
              <Setting
                sairaOnly
                icon="trophy-outline"
                label="Achievements unavailable"
                sub={
                  state.errors.achievements ||
                  "Achievement progress isn't available yet."
                }
                onPress={() => void refresh()}
                right={
                  <Ionicons
                    name="refresh-outline"
                    size={17}
                    color={p.primary}
                  />
                }
                last
              />
            </SettingsGroup>
          )}
        </ScrollView>
      ) : (
        <FlatList
          key="badges-grid-2col"
          data={isTabLoading ? [] : activeBadgeList}
          keyExtractor={(item, index) =>
            String(
              item.award?._id || item.badge._id || item.badge.slug || index,
            )
          }
          numColumns={2}
          columnWrapperStyle={s.gridRow}
          contentContainerStyle={[
            settingsStyles.content,
            s.compactContent,
            { paddingBottom: contentBottomPad },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderBadgeHeader()}
          renderItem={({ item }) => {
            const resolvedAward =
              item.award ?? findAwardForBadge(earnedList, item.badge);
            const ach = achievementForBadge(item.badge);
            const owned = Boolean(resolvedAward || ach?.isUnlocked);
            const earnedDate = formatEarnedDate(resolvedAward?.unlockedAt);
            const featured =
              Boolean(resolvedAward?.isFeatured) ||
              (Boolean(state.featuredBadge) &&
                (state.featuredBadge?._id === item.badge._id ||
                  state.featuredBadge?.slug === item.badge.slug));
            const progressText =
              !owned && ach && ach.targetProgress > 1
                ? `${ach.currentProgress}/${ach.targetProgress}`
                : null;

            return (
              <BadgeCollectionCard
                badge={item.badge}
                owned={owned}
                width={cardWidth}
                layout="grid"
                earnedDate={earnedDate}
                progressText={progressText}
                progressPercentage={ach?.percentage || 0}
                featured={featured}
                onPress={() =>
                  openBadgeDetail(
                    item.badge.slug || item.badge._id || "unknown",
                  )
                }
                onToggleFeatured={resolvedAward ? toggleFeatured : undefined}
                updatingFeatured={state.updatingFeatured}
              />
            );
          }}
          ListEmptyComponent={
            isTabLoading ? (
              <BadgeGridSkeleton p={p} cardWidth={cardWidth} count={4} />
            ) : (
              <SettingsGroup compact>
                <Setting
                  sairaOnly
                  icon="ribbon-outline"
                  label={
                    tab === "featured"
                      ? "No featured badge"
                      : "No badges to show"
                  }
                  sub={activeError || emptyMessage}
                  onPress={
                    tab === "featured"
                      ? () => router.push("/badges/featured")
                      : activeError
                        ? () => void refresh()
                        : undefined
                  }
                  right={
                    tab === "featured" ? (
                      <Ionicons
                        name="chevron-forward"
                        size={17}
                        color={p.primary}
                      />
                    ) : activeError ? (
                      <Ionicons
                        name="refresh-outline"
                        size={17}
                        color={p.primary}
                      />
                    ) : undefined
                  }
                  last
                />
              </SettingsGroup>
            )
          }
          ListFooterComponent={<Gap size={8} />}
        />
      )}
    </SafeAreaView>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                     */
/* -------------------------------------------------------------------------- */

function makeStyles(p: UiPalette) {
  return StyleSheet.create({
    compactContent: { paddingTop: 14 },
    listHeaderWrap: { gap: 14, marginBottom: 14 },

    /* tab bar */
    tabBarWrap: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingLeft: 16,
      paddingRight: 16,
      paddingTop: 10,
      paddingBottom: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    tabViewport: { flex: 1, minWidth: 0 },
    tabBarRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    tabItem: {
      flexShrink: 0,
      height: 38,
      borderRadius: RADIUS.full,
      borderWidth: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 13,
    },
    tabItemText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 16,
      includeFontPadding: false,
    },
    tabCount: {
      minWidth: 20,
      height: 18,
      borderRadius: RADIUS.full,
      paddingHorizontal: 6,
      alignItems: "center",
      justifyContent: "center",
    },
    tabCountText: {
      fontFamily: fonts.semiBold,
      fontSize: 10.5,
      lineHeight: 13,
      includeFontPadding: false,
    },

    /* generic card */
    card: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      padding: 14,
      gap: 12,
    },

    /* overview */
    overviewTop: {
      flexDirection: "row",
      alignItems: "flex-end",
      justifyContent: "space-between",
      gap: 10,
    },
    overviewTitle: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 16,
      includeFontPadding: false,
    },
    overviewPercent: {
      fontFamily: fonts.bold,
      fontSize: 34,
      lineHeight: 40,
      includeFontPadding: false,
    },
    overviewPills: {
      alignItems: "flex-end",
      gap: 6,
    },
    infoPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: RADIUS.full,
      borderWidth: StyleSheet.hairlineWidth,
    },
    infoPillText: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      lineHeight: 15,
      includeFontPadding: false,
    },
    progressTrack: {
      height: 7,
      borderRadius: RADIUS.full,
      overflow: "hidden",
    },
    progressFill: {
      height: "100%",
      borderRadius: RADIUS.full,
    },
    progressCaption: {
      fontFamily: fonts.regular,
      fontSize: 11.5,
      lineHeight: 15,
      includeFontPadding: false,
      marginTop: -4,
    },
    statsRow: {
      flexDirection: "row",
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingTop: 12,
    },
    statCell: {
      flex: 1,
      alignItems: "center",
      gap: 2,
      paddingHorizontal: 6,
    },
    statValue: {
      fontFamily: fonts.bold,
      fontSize: 19,
      lineHeight: 24,
      includeFontPadding: false,
    },
    statLabel: {
      fontFamily: fonts.medium,
      fontSize: 11,
      lineHeight: 14,
      includeFontPadding: false,
    },

    /* featured */
    featuredRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    featuredArt: {
      width: 64,
      height: 64,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    featuredTextCol: { flex: 1, minWidth: 0, gap: 2 },
    featuredMetaRow: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 5,
    },
    featuredLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      lineHeight: 15,
      includeFontPadding: false,
    },
    featuredName: {
      fontFamily: fonts.semiBold,
      fontSize: 16,
      lineHeight: 21,
      includeFontPadding: false,
    },
    featuredDesc: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 16,
      includeFontPadding: false,
    },
    featuredFooter: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      minHeight: 36,
    },
    featuredFooterLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    featuredFooterLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      includeFontPadding: false,
    },

    /* toolbar */
    toolbarRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    searchBox: {
      flex: 1,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
    },
    searchInput: {
      flex: 1,
      fontFamily: fonts.regular,
      fontSize: 13.5,
      paddingVertical: 8,
    },
    filterButton: {
      width: 44,
      height: 44,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    filterDot: {
      position: "absolute",
      top: -5,
      right: -5,
      minWidth: 18,
      height: 18,
      borderRadius: RADIUS.full,
      paddingHorizontal: 4,
      alignItems: "center",
      justifyContent: "center",
    },
    filterDotText: {
      fontFamily: fonts.bold,
      fontSize: 10,
      lineHeight: 13,
      includeFontPadding: false,
    },
    filterPanel: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      padding: 12,
      gap: 10,
    },
    filterPanelHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    filterGroupLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      lineHeight: 16,
      includeFontPadding: false,
    },
    resetText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      includeFontPadding: false,
    },
    chipWrap: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    chipScrollRow: {
      gap: 8,
      paddingVertical: 2,
    },
    chip: {
      minHeight: 34,
      paddingHorizontal: 12,
      borderRadius: RADIUS.full,
      borderWidth: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    chipText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 16,
      includeFontPadding: false,
    },

    /* grid */
    gridRow: {
      gap: 10,
      marginBottom: 10,
    },

    /* chips on cards */
    miniChip: {
      borderRadius: RADIUS.full,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    miniChipText: {
      fontFamily: fonts.semiBold,
      fontSize: 10,
      lineHeight: 13,
      includeFontPadding: false,
    },

    /* milestones */
    milestoneCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      padding: 14,
      gap: 11,
    },
    milestoneTop: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    milestoneHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    milestoneTitle: {
      flex: 1,
      minWidth: 0,
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 18,
      includeFontPadding: false,
    },
    milestoneDesc: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 16,
      includeFontPadding: false,
    },
    statusInline: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    statusInlineText: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      lineHeight: 14,
      includeFontPadding: false,
    },
    milestoneProgressRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    milestoneCount: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      lineHeight: 15,
      includeFontPadding: false,
    },
    milestoneChips: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
    },
  });
}
