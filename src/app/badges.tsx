import { RADIUS } from "../theme/radius";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { BadgeArtwork } from "../components/badges/BadgeArtwork";
import {
  HeaderButton,
  Screen,
  ScreenTop,
  SearchBar,
  fonts,
  secondaryFonts,
  usePalette,
  useScrolled,
} from "../components/ui";
import { SairaText } from "../components/ui/SairaText";
import { useToast } from "../hooks/useToast";
import {
  type AchievementProgress,
  type BadgeItem,
  type BadgeVisibility,
  type EarnedBadge,
} from "../lib/api/badges.api";
import { badgesStore } from "../lib/badges/badgesStore";
import { useBadges } from "../lib/badges/useBadges";
import { alpha } from "../theme/theme";

type Tab = "all" | "earned" | "locked" | "achievements";

const RARITIES = [
  "all",
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
  "mythic",
] as const;

const VISIBILITY: {
  value: BadgeVisibility;
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    value: "public",
    label: "Everyone",
    description: "Anyone can view your earned badges.",
    icon: "globe-outline",
  },
  {
    value: "contacts",
    label: "Contacts",
    description: "Only people in your contacts can view them.",
    icon: "people-outline",
  },
  {
    value: "private",
    label: "Only me",
    description: "Your badges stay private.",
    icon: "lock-closed-outline",
  },
];

type BadgePalette = ReturnType<typeof usePalette>;

const badgeFromAward = (item: EarnedBadge): BadgeItem | EarnedBadge =>
  item.badge ?? item;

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
  earned: EarnedBadge[],
  badge: { _id?: string; slug?: string },
) =>
  earned.find(
    (entry) =>
      (badge.slug &&
        (entry?.badge?.slug ?? entry?.badgeSlug ?? entry?.slug) ===
          badge.slug) ||
      (badge._id &&
        String(entry?.badge?._id ?? entry?.badgeId) === String(badge._id)),
  );

const formatEarnedDate = (raw?: string | null) => {
  if (typeof raw !== "string" || !Number.isFinite(Date.parse(raw))) return null;
  return new Date(raw).toLocaleDateString();
};

function Stat({
  label,
  value,
  color,
  palette,
}: {
  label: string;
  value: number | string;
  color: string;
  palette: BadgePalette;
}) {
  return (
    <View style={s.statCol}>
      <SairaText style={[s.statValue, { color }]}>{value}</SairaText>
      <SairaText style={[s.statLabel, { color: palette.muted }]}>
        {label}
      </SairaText>
    </View>
  );
}

function MetaChip({
  label,
  tone,
}: {
  label: string;
  tone: string;
}) {
  return (
    <View style={[s.metaChip, { backgroundColor: alpha(tone, 0.14) }]}>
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
  const coins = achievement.rewards?.coins ?? 0;
  const earnedDate = formatEarnedDate(achievement.unlockedAt);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`View ${achievement.name} achievement`}
      style={[
        s.achievementCard,
        { backgroundColor: palette.card, borderColor: palette.line },
      ]}
    >
      <View style={s.achievementTop}>
        <BadgeArtwork
          badge={achievement}
          size={46}
          muted={!achievement.isUnlocked}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={s.achievementTitleRow}>
            <SairaText
              style={[s.achievementName, { color: palette.text }]}
              numberOfLines={1}
            >
              {achievement.name}
            </SairaText>
            <SairaText
              style={[
                s.achievementPercent,
                {
                  color: achievement.isUnlocked
                    ? palette.online
                    : palette.primary,
                },
              ]}
            >
              {achievement.isUnlocked ? "Done" : `${Math.round(percent)}%`}
            </SairaText>
          </View>
          <SairaText
            style={[s.achievementDesc, { color: palette.muted }]}
            numberOfLines={2}
          >
            {achievement.description}
          </SairaText>
          <View style={s.chipWrap}>
            {achievement.rarity ? (
              <MetaChip
                label={achievement.rarity}
                tone={achievement.isUnlocked ? palette.online : palette.primary}
              />
            ) : null}
            {coins > 0 ? (
              <MetaChip label={`+${coins} coins`} tone={palette.primary} />
            ) : null}
            {earnedDate ? (
              <SairaText style={[s.smallMeta, { color: palette.muted }]}>
                Earned {earnedDate}
              </SairaText>
            ) : null}
          </View>
        </View>
      </View>

      <View style={[s.progressTrack, { backgroundColor: palette.line }]}>
        <View
          style={[
            s.progressFill,
            {
              width: `${percent}%`,
              backgroundColor: achievement.isUnlocked
                ? palette.online
                : palette.primary,
            },
          ]}
        />
      </View>

      <View style={s.progressMetaRow}>
        <SairaText
          style={[s.smallMeta, { color: palette.muted, flex: 1 }]}
          numberOfLines={1}
        >
          {achievement.criteria?.description ||
            (achievement.isUnlocked
              ? "Achievement unlocked"
              : "Complete milestone to unlock badge")}
        </SairaText>
        <SairaText style={[s.smallMetaStrong, { color: palette.text2 }]}>
          {current} / {target}
        </SairaText>
      </View>
    </Pressable>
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
      <Ionicons name={icon} size={30} color={palette.muted} />
      <SairaText style={{ color: palette.muted, textAlign: "center" }}>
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
    <View style={{ gap: 14 }}>
      <View
        style={[
          s.skeletonHero,
          { backgroundColor: palette.card, borderColor: palette.line },
        ]}
      >
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <View style={[s.skeletonCircle, { backgroundColor: boneBg }]} />
          <View style={{ flex: 1, gap: 8 }}>
            <View
              style={[
                s.skeletonBar,
                { width: "42%", height: 10, backgroundColor: boneBg },
              ]}
            />
            <View
              style={[
                s.skeletonBar,
                { width: "70%", height: 16, backgroundColor: boneBg },
              ]}
            />
            <View
              style={[
                s.skeletonBar,
                { width: "88%", height: 11, backgroundColor: boneBg },
              ]}
            />
          </View>
        </View>
        <View
          style={[
            s.skeletonBar,
            { width: "100%", height: 7, backgroundColor: boneBg },
          ]}
        />
      </View>
      <View style={s.skeletonRow}>
        {[0, 1].map((i) => (
          <View
            key={i}
            style={[
              s.skeletonCard,
              { backgroundColor: palette.card, borderColor: palette.line },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

export default function BadgesScreen() {
  const p = usePalette();
  const router = useRouter();
  const toast = useToast();
  const { width } = useWindowDimensions();
  const { scrolled, onScroll } = useScrolled();
  const state = useBadges();
  const mountedRef = useRef(true);

  const [tab, setTab] = useState<Tab>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [rarityFilter, setRarityFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const cardWidth = Math.max(132, Math.floor((width - 44) / 2));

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
    () =>
      state.myBadges
        .filter((entry) => entry && typeof entry === "object")
        .map((entry) => ({
          award: entry,
          badge: badgeFromAward(entry),
        }))
        .filter((item): item is { award: EarnedBadge; badge: BadgeItem } =>
          isDisplayBadge(item.badge),
        ),
    [state.myBadges],
  );

  const lockedList = useMemo(
    () => catalog.filter((badge) => !matchesBadge(state.myBadges, badge)),
    [catalog, state.myBadges],
  );

  const categories = useMemo(
    () => [
      "all",
      ...(Array.from(
        new Set(catalog.map((badge) => badge.category).filter(Boolean)),
      ) as string[]),
    ],
    [catalog],
  );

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

  const filteredAll = useMemo(
    () => catalog.filter(matchesFilters),
    [catalog, matchesFilters],
  );

  const filteredEarned = useMemo(
    () => earnedList.filter((item) => matchesFilters(item.badge)),
    [earnedList, matchesFilters],
  );

  const filteredLocked = useMemo(
    () => lockedList.filter(matchesFilters),
    [lockedList, matchesFilters],
  );

  const inProgressAchievements = useMemo(
    () =>
      state.achievements
        .filter((item) => !item.isUnlocked && matchesFilters(item))
        .sort((a, b) => (b.percentage || 0) - (a.percentage || 0)),
    [state.achievements, matchesFilters],
  );

  const completedAchievements = useMemo(
    () => state.achievements.filter((item) => item.isUnlocked && matchesFilters(item)),
    [state.achievements, matchesFilters],
  );

  const total = state.stats.totalBadges || catalog.length;
  const earnedCount = earnedList.length;
  const lockedCount = Math.max(0, total - earnedCount);
  const inProgressCount =
    state.stats.inProgressCount ||
    state.achievements.filter((a) => !a.isUnlocked).length;
  const completion = Math.max(
    0,
    Math.min(
      100,
      Number.isFinite(state.stats.completionPercentage)
        ? state.stats.completionPercentage
        : total
          ? Math.round((earnedCount * 100) / total)
          : 0,
    ),
  );
  const streakDays = Math.max(1, state.stats.streak || 1);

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
    if (refreshing) return;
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
      if (mountedRef.current) setRefreshing(false);
    }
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

  const setVisibility = async (next: BadgeVisibility) => {
    if (next === state.visibility || state.updatingVisibility) return;
    try {
      await badgesStore.setVisibility(next);
      if (mountedRef.current) {
        toast.success("Badge visibility updated.");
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
      <View style={s.grid}>
        {items.map(({ badge, award }, index) => {
          const resolvedAward =
            award ?? findAwardForBadge(state.myBadges, badge);
          const owned = Boolean(resolvedAward);
          const earnedDate = formatEarnedDate(resolvedAward?.unlockedAt);
          const featured =
            Boolean(resolvedAward?.isFeatured) ||
            (Boolean(state.featuredBadge) &&
              (state.featuredBadge?._id === badge._id ||
                state.featuredBadge?.slug === badge.slug));
          const ach = state.achievements.find(
            (a) => a.slug === badge.slug || a._id === badge._id,
          );
          const progressText =
            !owned && ach && ach.targetProgress > 1
              ? `${ach.currentProgress}/${ach.targetProgress}`
              : null;

          return (
            <View
              key={String(resolvedAward?._id || badge._id || badge.slug || index)}
              style={[
                s.badgeCard,
                {
                  width: cardWidth,
                  backgroundColor: p.card,
                  borderColor: featured ? p.primary : p.line,
                  opacity: owned ? 1 : 0.78,
                },
              ]}
            >
              <Pressable
                onPress={() =>
                  openBadgeDetail(badge.slug || badge._id || "unknown")
                }
                style={s.badgeCardContent}
                accessibilityRole="button"
                accessibilityLabel={`View ${badge.name || "badge"} details`}
              >
                <BadgeArtwork badge={badge} size={58} muted={!owned} />
                <SairaText
                  style={[s.badgeName, { color: p.text }]}
                  numberOfLines={2}
                >
                  {badge.name || "Badge"}
                </SairaText>
                <View style={s.badgeMetaRow}>
                  <SairaText
                    style={{
                      color: owned ? p.primary : p.muted,
                      fontSize: 11,
                      textTransform: "capitalize",
                    }}
                  >
                    {badge.rarity || (owned ? "earned" : "locked")}
                  </SairaText>
                  {badge.rewards?.coins ? (
                    <SairaText style={{ color: p.muted, fontSize: 10 }}>
                      · +{badge.rewards.coins}
                    </SairaText>
                  ) : null}
                </View>
                {earnedDate ? (
                  <SairaText style={{ color: p.muted, fontSize: 10 }}>
                    Earned {earnedDate}
                  </SairaText>
                ) : progressText ? (
                  <SairaText style={{ color: p.muted, fontSize: 10 }}>
                    Progress {progressText}
                  </SairaText>
                ) : !owned ? (
                  <SairaText style={{ color: p.muted, fontSize: 10 }}>
                    Locked
                  </SairaText>
                ) : null}
                {featured ? (
                  <SairaText
                    style={{
                      color: p.primary,
                      fontSize: 10,
                      fontFamily: fonts.semiBold,
                    }}
                  >
                    FEATURED
                  </SairaText>
                ) : null}
              </Pressable>

              {owned ? (
                <Pressable
                  onPress={() =>
                    void toggleFeatured(
                      badge.slug || badge._id || "",
                      featured,
                    )
                  }
                  disabled={state.updatingFeatured}
                  hitSlop={10}
                  style={s.featureButton}
                  accessibilityRole="button"
                  accessibilityLabel={
                    featured ? "Remove featured badge" : "Feature this badge"
                  }
                >
                  <Ionicons
                    name={featured ? "star" : "star-outline"}
                    size={17}
                    color={featured ? p.primary : p.muted}
                  />
                </Pressable>
              ) : (
                <View style={s.lockIcon}>
                  <Ionicons name="lock-closed" size={12} color={p.muted} />
                </View>
              )}
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <Screen>
      <ScreenTop
        title="Badges & achievements"
        subtitle="Celebrate your Chatty milestones"
        scrolled={scrolled}
        actions={
          <HeaderButton icon="arrow-back" label="Go back" onPress={goBack} />
        }
      />
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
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

            {/* 1. MY FEATURED BADGE HERO */}
            <View
              style={[s.hero, { backgroundColor: p.card, borderColor: p.line }]}
            >
              <View style={s.heroTop}>
                <View
                  style={[
                    s.heroArtwork,
                    { backgroundColor: alpha(p.primary, 0.1) },
                  ]}
                >
                  {state.featuredBadge ? (
                    <BadgeArtwork badge={state.featuredBadge} size={62} />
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
                {state.featuredBadge ? (
                  <Pressable
                    onPress={() =>
                      void toggleFeatured(
                        state.featuredBadge?.slug ||
                          state.featuredBadge?._id ||
                          "",
                        true,
                      )
                    }
                    disabled={state.updatingFeatured}
                    accessibilityRole="button"
                    accessibilityLabel="Remove featured badge"
                  >
                    {state.updatingFeatured ? (
                      <ActivityIndicator size="small" color={p.primary} />
                    ) : (
                      <Ionicons
                        name="close-circle-outline"
                        size={22}
                        color={p.muted}
                      />
                    )}
                  </Pressable>
                ) : null}
              </View>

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
                {state.featuredBadge ? (
                  <Pressable
                    onPress={() =>
                      openBadgeDetail(
                        state.featuredBadge?.slug ||
                          state.featuredBadge?._id ||
                          "",
                      )
                    }
                    accessibilityRole="button"
                  >
                    <SairaText
                      style={{
                        color: p.muted,
                        fontFamily: fonts.medium,
                        fontSize: 12,
                      }}
                    >
                      View details
                    </SairaText>
                  </Pressable>
                ) : null}
              </View>

              <View style={[s.progressTrack, { backgroundColor: p.line }]}>
                <View
                  style={[
                    s.progressFill,
                    {
                      width: `${Math.max(0, Math.min(100, completion))}%`,
                      backgroundColor: p.primary,
                    },
                  ]}
                />
              </View>
              <SairaText style={{ color: p.muted, fontSize: 12 }}>
                {completion}% complete across {total} available badges
              </SairaText>
            </View>

            {/* STATS BAR */}
            <View
              style={[
                s.statsRow,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              <Stat
                label="Earned"
                value={earnedCount}
                color={p.primary}
                palette={p}
              />
              <Stat
                label="In Progress"
                value={inProgressCount}
                color={p.text}
                palette={p}
              />
              <Stat
                label="Locked"
                value={lockedCount}
                color={p.muted}
                palette={p}
              />
              <Stat
                label="Streak"
                value={`${streakDays}d`}
                color={p.online}
                palette={p}
              />
            </View>

            {/* 2. MY EARNED BADGES COLLECTION STRIP */}
            <View
              style={[
                s.earnedStripCard,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              <View style={s.sectionHeaderRow}>
                <View style={s.sectionTitleGroup}>
                  <Ionicons name="trophy-outline" size={17} color={p.primary} />
                  <SairaText style={[s.sectionTitle, { color: p.text }]}>
                    My Earned Badges
                  </SairaText>
                </View>
                <MetaChip label={String(earnedCount)} tone={p.primary} />
              </View>

              {earnedList.length === 0 ? (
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
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.earnedStripList}
                >
                  {earnedList.map(({ award, badge }, index) => {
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
                        style={[
                          s.stripBadgeCard,
                          {
                            backgroundColor: isFeatured
                              ? alpha(p.primary, 0.08)
                              : p.surface,
                            borderColor: isFeatured ? p.primary : p.line,
                          },
                        ]}
                      >
                        <BadgeArtwork badge={badge} size={46} />
                        <SairaText
                          style={[s.stripBadgeName, { color: p.text }]}
                          numberOfLines={1}
                        >
                          {badge.name}
                        </SairaText>
                        <SairaText
                          style={{
                            color: isFeatured ? p.primary : p.muted,
                            fontSize: 10,
                            textTransform: "capitalize",
                          }}
                          numberOfLines={1}
                        >
                          {isFeatured
                            ? "Featured"
                            : earnedDate || badge.rarity || "Earned"}
                        </SairaText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
            </View>

            {/* TABS & REFRESH */}
            <View style={[s.tabRow, { backgroundColor: p.surface }]}>
              {(
                [
                  ["all", "All"],
                  ["earned", "Earned"],
                  ["locked", "Locked"],
                  ["achievements", "Progress"],
                ] as [Tab, string][]
              ).map(([value, label]) => (
                <Pressable
                  key={value}
                  onPress={() => setTab(value)}
                  style={[
                    s.tabButton,
                    tab === value && { backgroundColor: p.card },
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === value }}
                >
                  <SairaText
                    style={{
                      color: tab === value ? p.primary : p.muted,
                      fontFamily: fonts.semiBold,
                      fontSize: 12,
                    }}
                    numberOfLines={1}
                  >
                    {label}
                  </SairaText>
                </Pressable>
              ))}
              <Pressable
                onPress={() => void refresh()}
                style={s.refreshButton}
                accessibilityRole="button"
                accessibilityLabel="Refresh badges"
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={p.primary} />
                ) : (
                  <Ionicons name="refresh-outline" size={18} color={p.muted} />
                )}
              </Pressable>
            </View>

            {/* SEARCH & FILTERS */}
            <SearchBar
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search badges & achievements..."
              label="Search badges and achievements"
              style={{ marginHorizontal: 0 }}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.filters}
            >
              {categories.map((category) => (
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
                      textTransform: "capitalize",
                    }}
                  >
                    {category.replaceAll("_", " ")}
                  </SairaText>
                </Pressable>
              ))}
            </ScrollView>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.filters}
            >
              {RARITIES.map((rarity) => (
                <Pressable
                  key={rarity}
                  onPress={() => setRarityFilter(rarity)}
                  style={[
                    s.rarityPill,
                    {
                      borderColor:
                        rarityFilter === rarity ? p.primary : p.line,
                      backgroundColor:
                        rarityFilter === rarity
                          ? alpha(p.primary, 0.14)
                          : p.card,
                    },
                  ]}
                >
                  <SairaText
                    style={{
                      color: rarityFilter === rarity ? p.primary : p.muted,
                      fontSize: 11,
                      fontFamily:
                        rarityFilter === rarity ? fonts.semiBold : fonts.medium,
                      textTransform: "capitalize",
                    }}
                  >
                    {rarity}
                  </SairaText>
                </Pressable>
              ))}
            </ScrollView>

            {/* TAB CONTENT: ALL / EARNED / LOCKED / ACHIEVEMENTS */}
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
                    award: findAwardForBadge(state.myBadges, badge),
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
                    <View style={s.sectionHeaderRow}>
                      <SairaText style={[s.sectionTitle, { color: p.text }]}>
                        Achievement Progress
                      </SairaText>
                      <MetaChip
                        label={String(inProgressAchievements.length)}
                        tone={p.primary}
                      />
                    </View>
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
                    <View style={s.sectionHeaderRow}>
                      <SairaText style={[s.sectionTitle, { color: p.text }]}>
                        Completed Achievements
                      </SairaText>
                      <MetaChip
                        label={String(completedAchievements.length)}
                        tone={p.online}
                      />
                    </View>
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

            {/* 7. BADGE VISIBILITY SETTINGS */}
            <View
              style={[
                s.visibilityCard,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              <View style={s.visibilityTitle}>
                <Ionicons name="eye-outline" size={19} color={p.primary} />
                <SairaText style={[s.sectionTitle, { color: p.text, flex: 1 }]}>
                  Badge visibility
                </SairaText>
                {state.updatingVisibility ? (
                  <ActivityIndicator size="small" color={p.primary} />
                ) : null}
              </View>
              {VISIBILITY.map((item) => {
                const selected = state.visibility === item.value;
                return (
                  <Pressable
                    key={item.value}
                    onPress={() => void setVisibility(item.value)}
                    disabled={state.updatingVisibility}
                    style={[
                      s.visibilityOption,
                      {
                        borderColor: selected
                          ? alpha(p.primary, 0.35)
                          : "transparent",
                        backgroundColor: selected
                          ? alpha(p.primary, 0.06)
                          : "transparent",
                      },
                    ]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                  >
                    <View
                      style={[
                        s.radio,
                        { borderColor: selected ? p.primary : p.line },
                      ]}
                    >
                      {selected ? (
                        <View
                          style={[s.radioDot, { backgroundColor: p.primary }]}
                        />
                      ) : null}
                    </View>
                    <Ionicons
                      name={item.icon}
                      size={17}
                      color={selected ? p.primary : p.muted}
                    />
                    <View style={{ flex: 1 }}>
                      <SairaText
                        style={{
                          color: p.text,
                          fontFamily: fonts.semiBold,
                        }}
                      >
                        {item.label}
                      </SairaText>
                      <SairaText
                        style={{
                          color: p.muted,
                          fontSize: 12,
                          fontFamily: secondaryFonts.regular,
                        }}
                      >
                        {item.description}
                      </SairaText>
                    </View>
                    {selected ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={18}
                        color={p.primary}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32, gap: 14 },
  hero: {
    borderRadius: RADIUS.global,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  heroArtwork: {
    width: 66,
    height: 66,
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
  progressTrack: { height: 7, borderRadius: RADIUS.full, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: RADIUS.full },
  statsRow: {
    flexDirection: "row",
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
  },
  statCol: { flex: 1, alignItems: "center", gap: 2 },
  statValue: { fontFamily: fonts.bold, fontSize: 18 },
  statLabel: { fontSize: 11 },
  earnedStripCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sectionTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  earnedStripList: { gap: 10, paddingVertical: 2 },
  stripEmpty: {
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderStyle: "dashed",
    padding: 18,
    alignItems: "center",
    gap: 6,
  },
  stripBadgeCard: {
    width: 106,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 10,
    alignItems: "center",
    gap: 5,
  },
  stripBadgeName: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    textAlign: "center",
  },
  tabRow: {
    flexDirection: "row",
    padding: 4,
    borderRadius: RADIUS.global,
    alignItems: "center",
  },
  tabButton: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: RADIUS.global,
  },
  refreshButton: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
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
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  badgeCard: {
    minHeight: 164,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  badgeCardContent: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  badgeName: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 17,
    textAlign: "center",
  },
  badgeMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  featureButton: {
    position: "absolute",
    zIndex: 1,
    right: 9,
    top: 9,
    padding: 3,
  },
  lockIcon: { position: "absolute", zIndex: 1, right: 10, top: 10 },
  achievementCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
    gap: 10,
  },
  achievementTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  achievementTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  achievementName: { fontFamily: fonts.semiBold, fontSize: 14, flex: 1 },
  achievementPercent: { fontFamily: fonts.semiBold, fontSize: 12 },
  achievementDesc: { fontSize: 12, lineHeight: 16 },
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
  visibilityCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    padding: 14,
    gap: 8,
  },
  visibilityTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingBottom: 4,
  },
  sectionTitle: { fontSize: 15, fontFamily: fonts.bold },
  visibilityOption: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  radio: {
    width: 19,
    height: 19,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: { width: 9, height: 9, borderRadius: RADIUS.full },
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
  retryPill: {
    borderRadius: RADIUS.global,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  retryText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  skeletonHero: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 14,
  },
  skeletonCircle: {
    width: 62,
    height: 62,
    borderRadius: RADIUS.global,
  },
  skeletonBar: {
    borderRadius: RADIUS.full,
  },
  skeletonRow: { flexDirection: "row", gap: 10 },
  skeletonCard: {
    flex: 1,
    height: 154,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
