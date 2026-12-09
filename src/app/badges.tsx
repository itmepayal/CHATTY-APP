import { RADIUS } from "../theme/radius";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { BadgeArtwork } from "../components/badges/BadgeArtwork";
import { BadgeCollectionCard } from "../components/badges/BadgeCollectionCard";
import {
  BADGE_VISIBILITY_OPTIONS,
  formatCategoryLabel,
  formatVisibilityLabel,
  getBadgePoints,
  getRarityToken,
} from "../components/badges/badgeTokens";
import {
  Screen,
  SearchBar,
  fonts,
  usePalette,
} from "../components/ui";
import { ScreenHeader, SectionTitle, SettingsGroup, Setting, useSettingsStyles } from "../components/settings/settings";
import { SairaText } from "../components/ui/SairaText";
import { useToast } from "../hooks/useToast";
import {
  normalizeEarnedBadgeCollection,
  type AchievementProgress,
  type BadgeItem,
  type BadgeVisibility,
  type EarnedBadge,
} from "../lib/api/badges.api";
import { badgesStore } from "../lib/badges/badgesStore";
import { useBadges } from "../lib/badges/useBadges";
import { alpha } from "../theme/theme";

type Tab = "all" | "earned" | "locked" | "achievements";
type SortMode = "default" | "progress" | "rarity" | "recent";

const RARITY_RANK: Record<string, number> = {
  common: 1,
  uncommon: 2,
  rare: 3,
  epic: 4,
  legendary: 5,
  mythic: 6,
};

const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "progress", label: "Progress" },
  { value: "rarity", label: "Rarity" },
  { value: "recent", label: "Recently Earned" },
];

const RARITIES = [
  "all",
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
  "mythic",
] as const;

const CATEGORY_OPTIONS = [
  ["all", "All Categories"],
  ["messaging", "Messaging"],
  ["social", "Social"],
  ["group", "Groups"],
  ["community", "Communities"],
  ["creator", "Stories & Creator"],
  ["engagement", "Engagement"],
  ["activity", "Activity"],
  ["calling", "Calling"],
  ["security", "Security"],
  ["special_event", "Special Events"],
] as const;

type BadgePalette = ReturnType<typeof usePalette>;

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

function MetaChip({
  label,
  tone,
  bgColor,
  borderColor,
}: {
  label: string;
  tone: string;
  bgColor?: string;
  borderColor?: string;
}) {
  return (
    <View
      style={[
        s.metaChip,
        {
          backgroundColor: bgColor ?? alpha(tone, 0.14),
          borderColor: borderColor ?? alpha(tone, 0.3),
          borderWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <SairaText style={[s.metaChipText, { color: tone }]} numberOfLines={1}>
        {label}
      </SairaText>
    </View>
  );
}

function AchievementRow({
  achievement,
  onPress,
  palette,
}: {
  achievement: AchievementProgress;
  onPress: () => void;
  palette: BadgePalette;
}) {
  const target = Math.max(1, achievement.targetProgress || 1);
  const current = achievement.isUnlocked
    ? target
    : Math.max(0, achievement.currentProgress || 0);
  const percent = Math.max(
    0,
    Math.min(
      100,
      achievement.isUnlocked
        ? 100
        : (achievement.percentage ?? Math.round((current / target) * 100)),
    ),
  );
  const state = achievement.isUnlocked
    ? "unlocked"
    : current > 0 || percent > 0
      ? "in_progress"
      : "locked";
  const coins = achievement.rewards?.coins ?? 0;
  const points = getBadgePoints(achievement);
  const earnedDate = formatEarnedDate(achievement.unlockedAt);

  const stateColor = state === "unlocked"
    ? palette.online
    : state === "in_progress"
      ? palette.primary
      : palette.muted;
  const rarityToken = getRarityToken(achievement.rarity);
  const rarityText = palette.isDarkBg ? rarityToken.textDark : rarityToken.textLight;
  const rarityBg = palette.isDarkBg ? rarityToken.surfaceDark : rarityToken.surfaceLight;
  const rarityBorder = palette.isDarkBg ? rarityToken.borderDark : rarityToken.borderLight;

  return (
    <SettingsGroup compact>
      <Setting
        leading={
          <BadgeArtwork
            badge={achievement}
            size={42}
            muted={state === "locked"}
            inProgress={state === "in_progress"}
            isFeatured={Boolean(achievement.isFeatured)}
          />
        }
        label={achievement.name}
        sub={achievement.description}
        subNumberOfLines={2}
        onPress={onPress}
        accessibilityLabel={`View ${achievement.name} achievement, ${state === "unlocked" ? "completed" : state === "in_progress" ? "in progress" : "locked"}`}
        last
        right={(
          <SairaText style={[s.achievementPercent, { color: stateColor }]}>
            {state === "unlocked" ? "Done" : state === "in_progress" ? `${Math.round(percent)}%` : "Locked"}
          </SairaText>
        )}
      >
        <View style={s.achievementDetails}>
          <View style={[s.progressTrack, { backgroundColor: palette.line }]}>
            <View style={[s.progressFill, { width: `${percent}%`, backgroundColor: stateColor }]} />
          </View>
          <View style={s.progressMetaRow}>
            <SairaText style={[s.smallMeta, { color: palette.muted, flex: 1 }]} numberOfLines={2}>
              {achievement.requirementDescription ||
                achievement.criteria?.description ||
                (achievement.isUnlocked
                  ? "Achievement unlocked"
                  : "Complete this milestone to earn the badge.")}
            </SairaText>
            <SairaText style={[s.smallMetaStrong, { color: palette.text2 }]}>
              {current} / {target}
            </SairaText>
          </View>
          <View style={s.chipWrap}>
            {achievement.category ? (
              <MetaChip
                label={formatCategoryLabel(achievement.category)}
                tone={palette.text2}
                bgColor={palette.surface}
                borderColor={palette.line}
              />
            ) : null}
            {achievement.rarity ? (
              <MetaChip
                label={rarityToken.label}
                tone={rarityText}
                bgColor={rarityBg}
                borderColor={rarityBorder}
              />
            ) : null}
            {coins > 0 ? <MetaChip label={`+${coins} coins`} tone={palette.primary} /> : null}
            {typeof points === "number" ? <MetaChip label={`${points} points`} tone={palette.primary} /> : null}
            {achievement.rewards?.title ? (
              <MetaChip label={`Title: ${achievement.rewards.title}`} tone={palette.primary} />
            ) : null}
            {earnedDate ? <SairaText style={[s.smallMeta, { color: palette.muted }]}>Earned {earnedDate}</SairaText> : null}
          </View>
        </View>
      </Setting>
    </SettingsGroup>
  );
}

function EmptyState({
  text,
  icon = "ribbon-outline",
  onRetry,
  palette,
}: {
  text: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onRetry?: () => void;
  palette: BadgePalette;
}) {
  return (
    <View
      style={[
        s.empty,
        { backgroundColor: palette.card, borderColor: palette.line },
      ]}
    >
      <View style={[s.emptyIcon, { backgroundColor: alpha(palette.primary, 0.12) }]}>
        <Ionicons name={icon} size={20} color={palette.primary} />
      </View>
      <SairaText style={[s.emptyTitle, { color: palette.text }]}>
        {text}
      </SairaText>
      {onRetry ? (
        <Pressable
          onPress={() => void onRetry()}
          accessibilityRole="button"
          style={[s.retryPill, { backgroundColor: alpha(palette.primary, 0.12) }]}
        >
          <SairaText style={[s.retryText, { color: palette.primary }]}>
            Retry
          </SairaText>
        </Pressable>
      ) : null}
    </View>
  );
}

function LoadingSkeleton({ palette }: { palette: BadgePalette }) {
  const boneBg = alpha(palette.muted, 0.14);
  return (
    <View style={{ gap: 8 }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={[s.skeletonRow, { backgroundColor: palette.card, borderColor: palette.line }]}>
          <View style={[s.skeletonCircle, { backgroundColor: boneBg }]} />
          <View style={{ flex: 1, gap: 8 }}>
            <View style={[s.skeletonBar, { width: "48%", height: 12, backgroundColor: boneBg }]} />
            <View style={[s.skeletonBar, { width: "78%", height: 9, backgroundColor: boneBg }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function BadgesScreen() {
  const p = usePalette();
  const settingsStyles = useSettingsStyles();
  const router = useRouter();
  const toast = useToast();
  const state = useBadges();
  const mountedRef = useRef(true);
  const refreshInFlightRef = useRef(false);
  const tabScrollRef = useRef<ScrollViewInstance | null>(null);
  const tabLayoutsRef = useRef<Partial<Record<Tab, { x: number; width: number }>>>({});
  const tabViewportWidthRef = useRef(0);

  const [tab, setTab] = useState<Tab>("all");
  const [tabViewportWidth, setTabViewportWidth] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [rarityFilter, setRarityFilter] = useState("all");
  const [sortBy, setSortBy] = useState<SortMode>("default");
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshSpin] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!refreshing) {
      refreshSpin.setValue(0);
      return;
    }

    const animation = Animated.loop(
      Animated.timing(refreshSpin, {
        toValue: 1,
        duration: 850,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [refreshing, refreshSpin]);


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

  const catalog = useMemo(
    () =>
      state.catalog
        .filter(isDisplayBadge)
        .filter((badge) => !badge.isSecret || matchesBadge(state.myBadges, badge)),
    [state.catalog, state.myBadges],
  );

  const earnedList = useMemo(
    () => normalizeEarnedBadgeCollection(state.myBadges),
    [state.myBadges],
  );
  // Featured is only a presentation choice. It remains part of the earned set.
  const earnedCollection = earnedList;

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

  const lockedList = useMemo(
    () =>
      catalog.filter(
        (badge) => {
          const achievement = achievementForBadge(badge);
          return !matchesBadge(state.myBadges, badge) && !achievement?.isUnlocked && !hasProgress(badge);
        },
      ),
    [catalog, state.myBadges, hasProgress, achievementForBadge],
  );

  const categories = CATEGORY_OPTIONS;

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
    <T extends BadgeItem | { badge: BadgeItem; award?: EarnedBadge }>(list: T[]): T[] => {
      if (sortBy === "default") return list;
      const unwrapItem = (item: T): { badge: BadgeItem; award?: EarnedBadge } => {
        if ("award" in item || ("badge" in item && item.badge && typeof item.badge === "object" && "slug" in item.badge)) {
          return item as { badge: BadgeItem; award?: EarnedBadge };
        }
        return { badge: item as BadgeItem };
      };
      return [...list].sort((a, b) => {
        const { badge: badgeA, award: awardA } = unwrapItem(a);
        const { badge: badgeB, award: awardB } = unwrapItem(b);
        if (sortBy === "rarity") {
          return (
            (RARITY_RANK[String(badgeB.rarity || "common").toLowerCase()] || 0) -
            (RARITY_RANK[String(badgeA.rarity || "common").toLowerCase()] || 0)
          );
        }
        if (sortBy === "progress") {
          const achA = achievementForBadge(badgeA);
          const achB = achievementForBadge(badgeB);
          const pctA = achA?.isUnlocked ? 100 : (achA?.percentage ?? badgeA.percentage ?? 0);
          const pctB = achB?.isUnlocked ? 100 : (achB?.percentage ?? badgeB.percentage ?? 0);
          return pctB - pctA;
        }
        if (sortBy === "recent") {
          const rawA = awardA?.unlockedAt || badgeA.unlockedAt;
          const rawB = awardB?.unlockedAt || badgeB.unlockedAt;
          const timeA = rawA ? Date.parse(String(rawA)) : 0;
          const timeB = rawB ? Date.parse(String(rawB)) : 0;
          return (Number.isFinite(timeB) ? timeB : 0) - (Number.isFinite(timeA) ? timeA : 0);
        }
        return 0;
      });
    },
    [sortBy, achievementForBadge],
  );

  const filteredAll = useMemo(
    () => sortBadges(catalog.filter(matchesFilters)),
    [catalog, matchesFilters, sortBadges],
  );

  const filteredEarned = useMemo(
    () => sortBadges(earnedList.filter((item) => matchesFilters(item.badge))),
    [earnedList, matchesFilters, sortBadges],
  );

  const filteredLocked = useMemo(
    () => sortBadges(lockedList.filter(matchesFilters)),
    [lockedList, matchesFilters, sortBadges],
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
    () => state.achievements.filter((item) => item.isUnlocked && matchesFilters(item)),
    [state.achievements, matchesFilters],
  );
  const lockedAchievements = useMemo(
    () =>
      state.achievements.filter(
        (item) =>
          !item.isUnlocked &&
          item.currentProgress <= 0 &&
          matchesFilters(item),
      ),
    [state.achievements, matchesFilters],
  );

  const total = state.stats.totalBadges || catalog.length;
  const earnedCount = earnedList.length;
  const lockedCount = Math.max(
    0,
    state.stats.lockedCount ?? total - earnedCount - state.stats.inProgressCount,
  );
  const inProgressCount =
    state.stats.inProgressCount ||
    state.achievements.filter((a) => !a.isUnlocked && a.currentProgress > 0).length;
  const streakDays = state.stats.streak;
  const achievementPoints = earnedList.reduce(
    (sum, { badge }) => sum + getBadgePoints(badge),
    0,
  );
  const hasAchievementPoints = state.loadedAt.mine > 0 || earnedList.length > 0;
  const completion = state.loadedAt.achievements > 0
    ? Math.max(0, Math.min(100, state.stats.completionPercentage))
    : null;

  const updateVisibility = async (nextVis: BadgeVisibility) => {
    if (nextVis === state.visibility || state.updatingVisibility) return;
    try {
      await badgesStore.setVisibility(nextVis);
      if (mountedRef.current) {
        toast.success(`Badge visibility: ${formatVisibilityLabel(nextVis)}`);
      }
    } catch (error) {
      if (mountedRef.current) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not update badge visibility.",
        );
      }
    }
  };

  const activeError =
    tab === "earned"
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

  const refresh = async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    setRefreshing(true);
    try {
      const loaded = await state.refresh();
      if (!mountedRef.current) return;
      if (loaded) {
        toast.success("Badge information refreshed.");
      } else {
        toast.error("Could not refresh badges. Please try again.");
      }
    } catch {
      if (mountedRef.current) {
        toast.error("Could not refresh badges. Try again when you are online.");
      }
    } finally {
      refreshInFlightRef.current = false;
      if (mountedRef.current) setRefreshing(false);
    }
  };

  const selectTab = (nextTab: Tab) => {
    setTab(nextTab);
    requestAnimationFrame(() => {
      const layout = tabLayoutsRef.current[nextTab];
      const viewportWidth = tabViewportWidthRef.current;
      if (!layout || !viewportWidth) return;
      const targetX =
        layout.x + layout.width > viewportWidth
          ? layout.x + layout.width - viewportWidth
          : Math.max(0, layout.x);
      tabScrollRef.current?.scrollTo({ x: targetX, animated: true });
    });
  };

  const toggleFeatured = async (
    badgeId: string,
    currentlyFeatured: boolean,
  ) => {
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
            : "Could not update your featured badge.",
        );
      }
    }
  };

  const openBadgeDetail = (badgeId: string) => {
    if (!badgeId) return;
    router.push({
      pathname: "/badge/[badgeId]",
      params: { badgeId },
    });
  };

  const renderBadgeGrid = (
    items: { badge: BadgeItem; award?: EarnedBadge }[],
    emptyText: string,
    showEmptyRetry?: boolean,
  ) => {
    if (items.length === 0) {
      return (
        <EmptyState
          palette={p}
          text={emptyText}
          onRetry={showEmptyRetry ? refresh : undefined}
        />
      );
    }

    return (
      <View style={s.list}>
        {items.map(({ badge, award }, index) => {
          const resolvedAward =
            award ?? findAwardForBadge(earnedList, badge);
          const ach = achievementForBadge(badge);
          const owned = Boolean(resolvedAward || ach?.isUnlocked);
          const earnedDate = formatEarnedDate(resolvedAward?.unlockedAt);
          const featured =
            Boolean(resolvedAward?.isFeatured) ||
            (Boolean(state.featuredBadge) &&
              (state.featuredBadge?._id === badge._id ||
                state.featuredBadge?.slug === badge.slug));
          const progressText =
            !owned && ach && ach.targetProgress > 1
              ? `${ach.currentProgress}/${ach.targetProgress}`
              : null;

          return (
            <BadgeCollectionCard
              key={String(resolvedAward?._id || badge._id || badge.slug || index)}
              badge={badge}
              owned={owned}
              width="100%"
              earnedDate={earnedDate}
              progressText={progressText}
              progressPercentage={ach?.percentage || 0}
              featured={featured}
              onPress={() => openBadgeDetail(badge.slug || badge._id || "unknown")}
              onToggleFeatured={resolvedAward ? toggleFeatured : undefined}
              updatingFeatured={state.updatingFeatured}
            />
          );
        })}
      </View>
    );
  };

  return (
    <Screen>
      <ScreenHeader
        icon="sparkles-outline"
        title="Achievements"
        subtitle="Track your progress and milestones"
        onBack={goBack}
      />
      <ScrollView
        contentContainerStyle={[settingsStyles.content, s.content]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {isInitialLoading ? (
          <LoadingSkeleton palette={p} />
        ) : (
          <>
            {activeError && hasInitialData ? (
              <View style={[s.errorCard, { backgroundColor: p.card, borderColor: p.line }]}>
                <Ionicons name="cloud-offline-outline" size={17} color={p.muted} />
                <SairaText style={{ color: p.muted, flex: 1 }} numberOfLines={2}>
                  Unable to refresh; showing previously loaded badge information.
                </SairaText>
                <Pressable onPress={() => void refresh()} accessibilityRole="button">
                  <SairaText style={{ color: p.primary, fontFamily: fonts.semiBold }}>Retry</SairaText>
                </Pressable>
              </View>
            ) : null}
            {activeError &&
            !(tab === "earned"
              ? state.myBadges.length
              : tab === "achievements"
                ? state.achievements.length
                : state.catalog.length) ? (
              <View
                style={[
                  s.errorCard,
                  { backgroundColor: p.card, borderColor: p.line },
                ]}
              >
                <Ionicons
                  name="cloud-offline-outline"
                  size={22}
                  color={p.danger}
                />
                <SairaText style={{ color: p.text2, flex: 1 }}>
                  {activeError}
                </SairaText>
                <Pressable onPress={() => void refresh()}>
                  <SairaText
                    style={{ color: p.primary, fontFamily: fonts.semiBold }}
                  >
                    Retry
                  </SairaText>
                </Pressable>
              </View>
            ) : null}

            <View style={s.tabNavigation}>
              <View
                style={s.tabViewport}
                onLayout={(event) => {
                  const width = event.nativeEvent.layout.width;
                  tabViewportWidthRef.current = width;
                  setTabViewportWidth(width);
                }}
              >
                <ScrollView
                  ref={tabScrollRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={[
                    s.tabRow,
                    {
                      backgroundColor: p.surface,
                      borderColor: p.line,
                      minWidth: tabViewportWidth,
                    },
                  ]}
                >
                  {(
                    [
                      ["all", "All"],
                      ["earned", "Earned"],
                      ["locked", "Locked"],
                      ["achievements", "Achievements"],
                    ] as [Tab, string][]
                  ).map(([value, label]) => (
                    <Pressable
                      key={value}
                      onPress={() => selectTab(value)}
                      onLayout={(event) => {
                        tabLayoutsRef.current[value] = {
                          x: event.nativeEvent.layout.x,
                          width: event.nativeEvent.layout.width,
                        };
                      }}
                      style={[
                        s.tabButton,
                        tab === value && { backgroundColor: p.card },
                      ]}
                      accessibilityRole="tab"
                      accessibilityLabel={label}
                      accessibilityState={{ selected: tab === value }}
                    >
                      <SairaText
                        style={{
                          color: tab === value ? p.primary : p.muted,
                          fontFamily: fonts.semiBold,
                          fontSize: 12,
                          textAlign: "center",
                        }}
                      >
                        {label}
                      </SairaText>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
              <Pressable
                onPress={() => void refresh()}
                style={[
                  s.refreshButton,
                  { backgroundColor: p.surface, borderColor: p.line },
                ]}
                disabled={refreshing}
                accessibilityRole="button"
                accessibilityLabel="Refresh badges"
                accessibilityState={{ disabled: refreshing, busy: refreshing }}
              >
                <Animated.View
                  style={{
                    transform: [
                      {
                        rotate: refreshSpin.interpolate({
                          inputRange: [0, 1],
                          outputRange: ["0deg", "360deg"],
                        }),
                      },
                    ],
                  }}
                >
                  <Ionicons
                    name="refresh-outline"
                    size={18}
                    color={refreshing ? p.primary : p.muted}
                  />
                </Animated.View>
              </Pressable>
            </View>

            {tab !== "achievements" ? <>
            {/* FEATURED BADGE */}
            <SettingsGroup
              style={[s.hero, { backgroundColor: p.card, borderColor: p.line }]}
            >
              <Pressable
                style={s.heroTop}
                onPress={() => state.featuredBadge && openBadgeDetail(state.featuredBadge.slug || state.featuredBadge._id || "")}
                disabled={!state.featuredBadge}
                accessibilityRole={state.featuredBadge ? "button" : undefined}
                accessibilityLabel={state.featuredBadge ? "View featured badge details" : undefined}
              >
                <View
                  style={[
                    s.heroArtwork,
                    { backgroundColor: alpha(p.primary, 0.1) },
                  ]}
                >
                  {state.featuredBadge ? (
                    <BadgeArtwork badge={state.featuredBadge} size={48} isFeatured />
                  ) : (
                    <Ionicons
                      name="trophy-outline"
                      size={28}
                      color={p.primary}
                    />
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <SairaText style={[s.eyebrow, { color: p.primary }]}>
                    FEATURED BADGE
                  </SairaText>
                  <SairaText
                    style={[s.featuredName, { color: p.text }]}
                    numberOfLines={1}
                  >
                    {state.featuredBadge?.name || "No featured badge selected"}
                  </SairaText>
                  <SairaText
                    style={{ color: p.muted, fontSize: 12 }}
                    numberOfLines={2}
                  >
                    {state.featuredBadge?.description ||
                      "Choose an earned badge to showcase on your profile."}
                  </SairaText>
                </View>
                {state.featuredBadge ? <Ionicons name="chevron-forward" size={16} color={p.muted} /> : null}
              </Pressable>

              <View style={s.heroActionRow}>
                <Pressable
                  onPress={() => router.push("/badges/featured")}
                  accessibilityRole="button"
                  style={s.heroActionButton}
                >
                  <SairaText
                    style={{
                      color: p.primary,
                      fontFamily: fonts.semiBold,
                      fontSize: 12,
                    }}
                  >
                    {state.featuredBadge
                      ? "Change featured badge"
                      : "Choose a featured badge"}
                  </SairaText>
                  <Ionicons
                    name="chevron-forward"
                    size={15}
                    color={p.primary}
                  />
                </Pressable>
              </View>

              {/* BADGE VISIBILITY CONTROLS */}
              <View style={[s.visibilityRow, { borderColor: p.line }]}>
                <View style={s.visibilityLabelRow}>
                  <Ionicons name="eye-outline" size={14} color={p.muted} />
                  <SairaText style={{ color: p.text2, fontSize: 11.5, fontFamily: fonts.semiBold }}>
                    Profile visibility
                  </SairaText>
                </View>
                <View style={s.visibilityPills}>
                  {BADGE_VISIBILITY_OPTIONS.map((opt) => {
                    const active = state.visibility === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        disabled={state.updatingVisibility}
                        onPress={() => void updateVisibility(opt.value)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active, disabled: state.updatingVisibility }}
                        style={[
                          s.visibilityPill,
                          {
                            borderColor: active ? p.primary : p.line,
                            backgroundColor: active ? alpha(p.primary, 0.14) : p.surface,
                          },
                        ]}
                      >
                        <SairaText
                          style={{
                            color: active ? p.primary : p.muted,
                            fontSize: 10.5,
                            fontFamily: active ? fonts.semiBold : fonts.medium,
                          }}
                          numberOfLines={1}
                        >
                          {opt.shortLabel}
                        </SairaText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Achievement overview */}
              <View style={[s.heroStatsGrid, { borderColor: p.line }]}>
                {[
                  { label: "Total Achievements", value: String(total), icon: "ribbon-outline" as const, color: p.text },
                  { label: "Earned", value: String(earnedCount), icon: "checkmark-circle-outline" as const, color: p.online },
                  { label: "In Progress", value: String(inProgressCount), icon: "trending-up-outline" as const, color: p.primary },
                  { label: "Locked", value: String(lockedCount), icon: "lock-closed-outline" as const, color: p.muted },
                  { label: "Completion", value: completion === null ? "—" : `${completion}%`, icon: "pie-chart-outline" as const, color: p.primary },
                  { label: "Achievement Points", value: hasAchievementPoints ? achievementPoints.toLocaleString() : "—", icon: "star-outline" as const, color: p.primary },
                  { label: "Daily Streak", value: streakDays == null ? "—" : `${streakDays}d`, icon: "flame-outline" as const, color: p.primary },
                ].map((metric) => (
                  <View key={metric.label} style={s.heroStatCell}>
                    <Ionicons name={metric.icon} size={14} color={metric.color} />
                    <SairaText
                      style={[s.heroStatValue, { color: metric.color }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {metric.value}
                    </SairaText>
                    <SairaText style={[s.heroStatLabel, { color: p.muted }]} numberOfLines={2}>
                      {metric.label}
                    </SairaText>
                  </View>
                ))}
              </View>

              {completion !== null ? (
                <>
                  <View style={[s.progressTrack, { backgroundColor: p.line }]}>
                    <View style={[s.progressFill, { width: `${completion}%`, backgroundColor: p.primary }]} />
                  </View>
                  <SairaText style={{ color: p.muted, fontSize: 12 }}>
                    {completion}% complete across {total} available badges
                  </SairaText>
                </>
              ) : (
                <SairaText style={{ color: p.muted, fontSize: 12 }}>
                  Badge progress is unavailable.
                </SairaText>
              )}
            </SettingsGroup>

            {/* EARNED SUMMARY */}
            <SectionTitle title="Earned badges" icon="ribbon-outline" hint={String(earnedCount)} />
            {/* RECENTLY EARNED BADGES */}
            <SettingsGroup style={[s.earnedStripCard, { padding: 12 }]}>

              {earnedCollection.length === 0 &&
              (state.loadingMine || state.refreshing) ? (
                <View style={[s.stripEmpty, { borderColor: p.line }]}>
                  <ActivityIndicator color={p.primary} />
                  <SairaText style={{ color: p.muted, fontSize: 12 }}>
                    Loading earned badges…
                  </SairaText>
                </View>
              ) : earnedCollection.length === 0 && state.errors.mine ? (
                <View style={{ gap: 8 }}>
                  <SairaText style={{ color: p.danger, fontSize: 12 }}>
                    {state.errors.mine}
                  </SairaText>
                  <Pressable
                    onPress={() => void refresh()}
                    accessibilityRole="button"
                  >
                    <SairaText
                      style={{ color: p.primary, fontFamily: fonts.semiBold }}
                    >
                      Retry
                    </SairaText>
                  </Pressable>
                </View>
              ) : earnedCollection.length === 0 ? (
                <View
                  style={[
                    s.stripEmpty,
                    {
                      borderColor: p.line,
                      backgroundColor: alpha(p.surface, 0.7),
                    },
                  ]}
                >
                  <Ionicons name="ribbon-outline" size={24} color={p.muted} />
                  <SairaText
                    style={{
                      color: p.text,
                      fontFamily: fonts.semiBold,
                      fontSize: 13,
                    }}
                  >
                    No badges earned yet
                  </SairaText>
                  <SairaText
                    style={{
                      color: p.muted,
                      fontSize: 11.5,
                      textAlign: "center",
                    }}
                  >
                    Start chatting and completing milestones to unlock your first
                    badge.
                  </SairaText>
                </View>
              ) : (
                <View style={s.earnedGrid}>
                  {earnedCollection.map(({ award, badge }, index) => {
                    const isFeatured =
                      Boolean(award.isFeatured) ||
                      state.featuredBadge?._id === badge._id ||
                      state.featuredBadge?.slug === badge.slug;
                    const earnedDate = formatEarnedDate(award.unlockedAt);
                    return (
                      <Pressable
                        key={String(award._id || badge.slug || index)}
                        onPress={() =>
                          openBadgeDetail(badge.slug || badge._id || "")
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`View earned ${badge.name} badge${earnedDate ? `, earned ${earnedDate}` : ""}`}
                        style={({ pressed }) => [
                          s.stripBadgeCard,
                          {
                            backgroundColor: isFeatured
                              ? alpha(p.primary, 0.08)
                              : p.surface,
                            borderColor: isFeatured ? p.primary : p.line,
                            opacity: pressed ? 0.75 : 1,
                          },
                        ]}
                      >
                        <BadgeArtwork badge={badge} size={46} isFeatured={isFeatured} />
                        <SairaText
                          style={[s.stripBadgeName, { color: p.text }]}
                          numberOfLines={1}
                        >
                          {badge.name}
                        </SairaText>
                        <SairaText
                          style={{
                            color: p.muted,
                            fontSize: 10,
                            textTransform: "capitalize",
                          }}
                          numberOfLines={1}
                        >
                          {getRarityToken(badge.rarity).label}
                        </SairaText>
                        {earnedDate ? (
                          <SairaText style={[s.earnedDate, { color: p.online }]} numberOfLines={1}>
                            Earned {earnedDate}
                          </SairaText>
                        ) : null}
                        <SairaText style={[s.earnedDate, { color: p.primary }]} numberOfLines={1}>
                          +{getBadgePoints(badge)} pts
                        </SairaText>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </SettingsGroup>

            </> : null}

            {/* SEARCH & FILTERS */}
            <SearchBar
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search achievements..."
              label="Search badges and achievements"
              style={{ marginHorizontal: 0 }}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.filters}
            >
              {categories.map(([category, label]) => (
                <Pressable
                  key={category}
                  onPress={() => setCategoryFilter(category)}
                  style={[
                    s.filter,
                    {
                      borderColor:
                        categoryFilter === category ? p.primary : p.line,
                      backgroundColor:
                        categoryFilter === category ? p.primary : p.card,
                    },
                  ]}
                >
                  <SairaText
                    style={{
                      color: categoryFilter === category ? p.onPrimary : p.text2,
                      fontSize: 12,
                    }}
                  >
                    {label}
                  </SairaText>
                </Pressable>
              ))}
            </ScrollView>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.filters}
            >
              {RARITIES.map((rarity) => {
                const active = rarityFilter === rarity;
                const rt = rarity === "all" ? null : getRarityToken(rarity);
                const activeBg = rt
                  ? p.isDarkBg
                    ? rt.surfaceDark
                    : rt.surfaceLight
                  : alpha(p.primary, 0.14);
                const activeBorder = rt
                  ? p.isDarkBg
                    ? rt.borderDark
                    : rt.borderLight
                  : p.primary;
                const activeText = rt
                  ? p.isDarkBg
                    ? rt.textDark
                    : rt.textLight
                  : p.primary;
                return (
                  <Pressable
                    key={rarity}
                    onPress={() => setRarityFilter(rarity)}
                    style={[
                      s.rarityPill,
                      {
                        borderColor: active ? activeBorder : p.line,
                        backgroundColor: active ? activeBg : p.card,
                      },
                    ]}
                  >
                    <SairaText
                      style={{
                        color: active ? activeText : p.muted,
                        fontSize: 11,
                        fontFamily: active ? fonts.semiBold : fonts.medium,
                        textTransform: "capitalize",
                      }}
                    >
                      {rarity === "all" ? "All Rarities" : rt?.label || rarity}
                    </SairaText>
                  </Pressable>
                );
              })}
            </ScrollView>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.filters}
            >
              {SORT_OPTIONS.map((opt) => {
                const active = sortBy === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => setSortBy(opt.value)}
                    style={[
                      s.rarityPill,
                      {
                        borderColor: active ? p.primary : p.line,
                        backgroundColor: active ? alpha(p.primary, 0.14) : p.card,
                      },
                    ]}
                  >
                    <SairaText
                      style={{
                        color: active ? p.primary : p.muted,
                        fontSize: 11,
                        fontFamily: active ? fonts.semiBold : fonts.medium,
                      }}
                    >
                      Sort: {opt.label}
                    </SairaText>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* BADGE AND ACHIEVEMENT CONTENT */}
            {tab === "all" &&
              (state.loadingCatalog && catalog.length === 0 ? (
                <ActivityIndicator
                  color={p.primary}
                  style={{ marginVertical: 24 }}
                />
              ) : (
                renderBadgeGrid(
                  filteredAll.map((badge) => ({
                    badge,
                    award: findAwardForBadge(earnedList, badge),
                  })),
                  state.errors.catalog ||
                    "No badges match your current filters.",
                  Boolean(state.errors.catalog),
                )
              ))}

            {tab === "earned" &&
              (state.loadingMine && earnedList.length === 0 ? (
                <ActivityIndicator
                  color={p.primary}
                  style={{ marginVertical: 24 }}
                />
              ) : (
                renderBadgeGrid(
                  filteredEarned,
                  state.errors.mine ||
                    (earnedList.length
                      ? "No earned badges match your current filters."
                      : "You have not earned any badges yet."),
                  Boolean(state.errors.mine),
                )
              ))}

            {tab === "locked" &&
              (state.loadingCatalog && catalog.length === 0 ? (
                <ActivityIndicator
                  color={p.primary}
                  style={{ marginVertical: 24 }}
                />
              ) : (
                renderBadgeGrid(
                  filteredLocked.map((badge) => ({ badge })),
                  state.errors.catalog ||
                    (lockedList.length === 0 && catalog.length > 0
                      ? "You have unlocked every available badge!"
                      : "No locked badges match your current filters."),
                  Boolean(state.errors.catalog),
                )
              ))}

            {tab === "achievements" &&
              (state.loadingAchievements && state.achievements.length === 0 ? (
                <ActivityIndicator
                  color={p.primary}
                  style={{ marginVertical: 24 }}
                />
              ) : state.achievements.length ? (
                <View style={{ gap: 16 }}>
                  <View style={{ gap: 9 }}>
                    <SectionTitle title="Achievement Progress" icon="trending-up-outline" hint={String(inProgressAchievements.length)} />
                    {inProgressAchievements.length ? (
                      inProgressAchievements.map((achievement) => (
                        <AchievementRow
                          key={achievement._id || achievement.slug}
                          achievement={achievement}
                          palette={p}
                          onPress={() => openBadgeDetail(achievement.slug)}
                        />
                      ))
                    ) : (
                      <EmptyState
                        palette={p}
                        icon="sparkles-outline"
                        text="No in-progress achievements match your filters."
                      />
                    )}
                  </View>

                  <View style={{ gap: 9 }}>
                    <SectionTitle title="Completed Achievements" icon="checkmark-circle-outline" hint={String(completedAchievements.length)} />
                    {completedAchievements.length ? (
                      completedAchievements.map((achievement) => (
                        <AchievementRow
                          key={achievement._id || achievement.slug}
                          achievement={achievement}
                          palette={p}
                          onPress={() => openBadgeDetail(achievement.slug)}
                        />
                      ))
                    ) : (
                      <EmptyState
                        palette={p}
                        icon="checkmark-circle-outline"
                        text="No completed achievements match your filters yet."
                      />
                    )}
                  </View>

                  <View style={{ gap: 9 }}>
                    <SectionTitle title="Locked Achievements" icon="lock-closed-outline" hint={String(lockedAchievements.length)} />
                    {lockedAchievements.length ? (
                      lockedAchievements.map((achievement) => (
                        <AchievementRow
                          key={achievement._id || achievement.slug}
                          achievement={achievement}
                          palette={p}
                          onPress={() => openBadgeDetail(achievement.slug)}
                        />
                      ))
                    ) : (
                      <EmptyState
                        palette={p}
                        icon="lock-open-outline"
                        text="No locked achievements match your filters."
                      />
                    )}
                  </View>
                </View>
              ) : (
                <EmptyState
                  palette={p}
                  text={
                    state.errors.achievements ||
                    "Achievement progress is not available yet."
                  }
                  onRetry={state.errors.achievements ? refresh : undefined}
                />
              ))}

          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { paddingTop: 20, paddingBottom: 48, gap: 14 },
  hero: {
    borderRadius: RADIUS.global,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  heroArtwork: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  heroActionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  heroActionButton: {
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  eyebrow: { fontSize: 10, letterSpacing: 1, fontFamily: fonts.bold },
  featuredName: { fontSize: 17, lineHeight: 22, fontFamily: fonts.bold },
  visibilityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  visibilityLabelRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  visibilityPills: { flexDirection: "row", alignItems: "center", gap: 5 },
  visibilityPill: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  heroStatsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "stretch",
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    rowGap: 4,
  },
  heroStatCell: {
    width: "33.333%",
    minHeight: 68,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
    gap: 2,
  },
  heroStatValue: { fontFamily: fonts.bold, fontSize: 15, lineHeight: 19 },
  heroStatLabel: { fontFamily: fonts.medium, fontSize: 9.5, lineHeight: 12, textAlign: "center" },
  progressTrack: { height: 7, borderRadius: RADIUS.full, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: RADIUS.full },
  earnedStripCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
  },
  earnedGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 8,
  },
  stripEmpty: {
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderStyle: "dashed",
    padding: 18,
    alignItems: "center",
    gap: 6,
  },
  stripBadgeCard: {
    width: "48%",
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 12,
    alignItems: "center",
    gap: 6,
    minHeight: 144,
    justifyContent: "center",
  },
  stripBadgeName: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    lineHeight: 16,
    textAlign: "center",
  },
  earnedDate: { fontFamily: fonts.medium, fontSize: 10, lineHeight: 13, textAlign: "center" },
  tabNavigation: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    width: "100%",
  },
  tabViewport: { flex: 1, minWidth: 0 },
  tabRow: {
    flexDirection: "row",
    padding: 4,
    borderRadius: RADIUS.global,
    alignItems: "center",
    gap: 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabButton: {
    flexGrow: 1,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADIUS.global,
  },
  refreshButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  filters: { gap: 8, paddingVertical: 2 },
  filter: {
    borderWidth: 1,
    borderRadius: RADIUS.global,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  rarityPill: {
    borderWidth: 1,
    borderRadius: RADIUS.global,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  list: { gap: 8 },
  achievementDetails: { gap: 7, paddingLeft: 52, paddingRight: 2, paddingBottom: 2 },
  achievementPercent: { fontFamily: fonts.semiBold, fontSize: 12 },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  metaChip: {
    borderRadius: RADIUS.global,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  metaChipText: {
    fontSize: 10,
    fontFamily: fonts.semiBold,
    textTransform: "capitalize",
  },
  progressMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  smallMeta: { fontSize: 11 },
  smallMetaStrong: { fontSize: 11, fontFamily: fonts.semiBold },
  sectionTitle: { fontSize: 15, fontFamily: fonts.bold },
  errorCard: {
    borderWidth: 1,
    borderRadius: RADIUS.global,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  empty: {
    minHeight: 150,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  emptyIcon: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { fontFamily: fonts.medium, fontSize: 13, textAlign: "center" },
  retryPill: {
    borderRadius: RADIUS.global,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  retryText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  skeletonCircle: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.global,
  },
  skeletonBar: {
    borderRadius: RADIUS.full,
  },
  skeletonRow: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
