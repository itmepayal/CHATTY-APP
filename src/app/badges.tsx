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
import { BadgeCollectionCard } from "../components/badges/BadgeCollectionCard";
import {
  Screen,
  SearchBar,
  fonts,
  usePalette,
} from "../components/ui";
import { ScreenHeader, SectionTitle, SettingsGroup, useSettingsStyles } from "../components/settings/settings";
import { SairaText } from "../components/ui/SairaText";
import { useToast } from "../hooks/useToast";
import {
  normalizeEarnedBadgeCollection,
  type AchievementProgress,
  type BadgeItem,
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
  const state = achievement.isUnlocked
    ? "unlocked"
    : current > 0 || percent > 0
      ? "in_progress"
      : "locked";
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
          muted={state === "locked"}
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
                color:
                  state === "unlocked"
                    ? palette.online
                    : state === "in_progress"
                      ? palette.primary
                      : palette.muted,
              },
            ]}
          >
              {state === "unlocked"
                ? "Done"
                : state === "in_progress"
                  ? `${Math.round(percent)}%`
                  : "Locked"}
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
                tone={state === "unlocked" ? palette.online : state === "in_progress" ? palette.primary : palette.muted}
              />
            ) : null}
            <MetaChip
              label={state === "unlocked" ? "Unlocked" : state === "in_progress" ? "In progress" : "Locked"}
              tone={state === "unlocked" ? palette.online : state === "in_progress" ? palette.primary : palette.muted}
            />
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
                : state === "in_progress"
                  ? palette.primary
                  : palette.muted,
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
              : state === "in_progress"
                ? "Complete milestone to unlock badge"
                : "Start this milestone to make progress")}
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
  const settingsStyles = useSettingsStyles();
  const router = useRouter();
  const toast = useToast();
  const { width } = useWindowDimensions();
  const state = useBadges();
  const mountedRef = useRef(true);

  const [tab, setTab] = useState<Tab>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [rarityFilter, setRarityFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const cardWidth = Math.floor((width - 44) / 2);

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
        (badge) =>
          !matchesBadge(state.myBadges, badge) && !hasProgress(badge),
      ),
    [catalog, state.myBadges, hasProgress],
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

  const total = state.stats.totalBadges || catalog.length;
  const earnedCount = earnedList.length;
  const completion = Math.max(
    0,
    Math.min(
      100,
      total ? Math.round((earnedCount * 100) / total) : 0,
    ),
  );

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
            award ?? findAwardForBadge(earnedList, badge);
          const owned = Boolean(resolvedAward);
          const earnedDate = formatEarnedDate(resolvedAward?.unlockedAt);
          const featured =
            Boolean(resolvedAward?.isFeatured) ||
            (Boolean(state.featuredBadge) &&
              (state.featuredBadge?._id === badge._id ||
                state.featuredBadge?.slug === badge.slug));
          const ach = achievementForBadge(badge);
          const progressText =
            !owned && ach && ach.targetProgress > 1
              ? `${ach.currentProgress}/${ach.targetProgress}`
              : null;

          return (
            <BadgeCollectionCard
              key={String(resolvedAward?._id || badge._id || badge.slug || index)}
              badge={badge}
              owned={owned}
              width={cardWidth}
              earnedDate={earnedDate}
              progressText={progressText}
              progressPercentage={ach?.percentage || 0}
              featured={featured}
              onPress={() => openBadgeDetail(badge.slug || badge._id || "unknown")}
              onToggleFeatured={owned ? toggleFeatured : undefined}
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
        icon="trophy"
        title="Badges & achievements"
        subtitle="Celebrate your Chatty milestones"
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

            {/* 1. MY FEATURED BADGE HERO */}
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
                    <BadgeArtwork badge={state.featuredBadge} size={48} />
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
              ) : earnedCollection.length === 0 && state.loadedAt.mine === 0 ? (
                <View style={[s.stripEmpty, { borderColor: p.line }]}>
                  <ActivityIndicator color={p.primary} />
                  <SairaText style={{ color: p.muted, fontSize: 12 }}>
                    Loading earned badges…
                  </SairaText>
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
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.earnedStripList}
                >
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
            </SettingsGroup>

            {/* TABS & REFRESH */}
            <View style={[s.tabRow, { backgroundColor: p.surface }]}>
              {(
                [
                  ["all", "All"],
                  ["earned", "Earned"],
                  ["locked", "Locked"],
                  ["achievements", "In Progress"],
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
  progressTrack: { height: 7, borderRadius: RADIUS.full, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: RADIUS.full },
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
  pressedCard: { opacity: 0.78, transform: [{ scale: 0.98 }] },
  cardProgressTrack: {
    width: "82%",
    height: 4,
    borderRadius: RADIUS.full,
    overflow: "hidden",
    marginTop: 1,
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
