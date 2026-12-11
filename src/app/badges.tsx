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
import {
  AchievementListSkeleton,
  BadgesOverviewSkeleton,
  BadgeGridSkeleton,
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

type BadgeGridEntry = {
  badge: BadgeItem;
  award?: EarnedBadge;
};

type TabItem = { key: Tab; label: string; icon: IconName };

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

const clampPercent = (value: number) => Math.max(0, Math.min(100, value));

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

  const numColumns = windowWidth < 340 ? 2 : 3;
  const cardGap = 10;
  const horizontalPad = 16;
  const cardWidth = Math.floor(
    (Math.min(windowWidth, 640) -
      horizontalPad * 2 -
      cardGap * (numColumns - 1)) /
      numColumns,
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
    return [
      ...new Set(
        records
          .map((badge) => badge.category)
          .filter((category): category is string => Boolean(category?.trim())),
      ),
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
        return Boolean(
          badge.name?.toLowerCase().includes(q) ||
          badge.description?.toLowerCase().includes(q) ||
          badge.category?.toLowerCase().includes(q),
        );
      }
      return true;
    },
    [categoryFilter, rarityFilter, searchQuery],
  );

  const sortEntries = useCallback(
    (list: BadgeGridEntry[]): BadgeGridEntry[] => {
      if (sortBy === "default") return list;
      return [...list].sort((a, b) => {
        if (sortBy === "rarity") {
          return (
            (RARITY_RANK[String(b.badge.rarity || "common").toLowerCase()] ||
              0) -
            (RARITY_RANK[String(a.badge.rarity || "common").toLowerCase()] || 0)
          );
        }
        if (sortBy === "progress") {
          const achA = achievementForBadge(a.badge);
          const achB = achievementForBadge(b.badge);
          const pctA = achA?.isUnlocked
            ? 100
            : (achA?.percentage ?? a.badge.percentage ?? 0);
          const pctB = achB?.isUnlocked
            ? 100
            : (achB?.percentage ?? b.badge.percentage ?? 0);
          return pctB - pctA;
        }
        const rawA = a.award?.unlockedAt || a.badge.unlockedAt;
        const rawB = b.award?.unlockedAt || b.badge.unlockedAt;
        const timeA = rawA ? Date.parse(String(rawA)) : 0;
        const timeB = rawB ? Date.parse(String(rawB)) : 0;
        return (
          (Number.isFinite(timeB) ? timeB : 0) -
          (Number.isFinite(timeA) ? timeA : 0)
        );
      });
    },
    [sortBy, achievementForBadge],
  );

  const activeBadgeList = useMemo<BadgeGridEntry[]>(() => {
    const toEntries = (list: BadgeItem[]): BadgeGridEntry[] =>
      list.map((badge) => ({
        badge,
        award: findAwardForBadge(earnedList, badge),
      }));

    let entries: BadgeGridEntry[];
    switch (tab) {
      case "earned":
        entries = earnedList;
        break;
      case "in_progress":
        entries = toEntries(inProgressCatalog);
        break;
      case "locked":
        entries = toEntries(lockedList);
        break;
      case "featured":
        entries = earnedList.filter(
          (item) =>
            item.award.isFeatured ||
            state.featuredBadge?.slug === item.badge.slug ||
            state.featuredBadge?._id === item.badge._id,
        );
        break;
      default:
        entries = toEntries(catalog);
    }
    return sortEntries(entries.filter((item) => matchesFilters(item.badge)));
  }, [
    tab,
    catalog,
    earnedList,
    inProgressCatalog,
    lockedList,
    state.featuredBadge,
    matchesFilters,
    sortEntries,
  ]);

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
      ? clampPercent(state.stats.completionPercentage)
      : total > 0
        ? Math.min(100, Math.round((earnedCount / total) * 100))
        : null;

  const achievementsTotal = state.achievements.length;
  const achievementsDone = state.achievements.filter(
    (a) => a.isUnlocked,
  ).length;
  const achievementsActive = state.achievements.filter(
    (a) => !a.isUnlocked && a.currentProgress > 0,
  ).length;
  const achievementCompletion =
    achievementsTotal > 0
      ? Math.round((achievementsDone / achievementsTotal) * 100)
      : null;

  /* ---------------------------------- tabs ---------------------------------- */

  const navigationTabs = useMemo(() => {
    const tabs: TabItem[] = [
      { key: "all", label: "All", icon: "apps-outline" },
      { key: "earned", label: "Unlocked", icon: "checkmark-circle-outline" },
    ];
    if (state.achievements.length > 0 || inProgressCount > 0) {
      tabs.push({
        key: "in_progress",
        label: "In progress",
        icon: "trending-up-outline",
      });
    }
    tabs.push({ key: "locked", label: "Locked", icon: "lock-closed-outline" });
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
    });
    return tabs;
  }, [
    inProgressCount,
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

  const isTabLoading =
    tab === "earned" || tab === "featured"
      ? state.loadingMine && earnedList.length === 0
      : tab === "in_progress"
        ? state.loadingAchievements && state.achievements.length === 0
        : state.loadingCatalog && catalog.length === 0;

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

  /* ------------------------------ render pieces ----------------------------- */

  const renderSkeletonGrid = () => (
    <BadgeGridSkeleton p={p} cardWidth={cardWidth} count={6} />
  );

  const renderError = () =>
    activeError ? (
      <>
        <Banner
          tone={hasInitialData ? "info" : "danger"}
          sairaOnly
          text={
            hasInitialData
              ? "Can't refresh right now. Showing your saved collection."
              : activeError
          }
        />
        <View style={s.retryWrap}>
          <ActionButton
            label="Try again"
            icon="refresh-outline"
            variant="ghost"
            onPress={() => void refresh()}
          />
        </View>
        <Gap size={16} />
      </>
    ) : null;

  const renderProgressBar = (percent: number, color: string) => (
    <View style={s.progressTrack}>
      <View
        style={[
          s.progressFill,
          { width: `${clampPercent(percent)}%`, backgroundColor: color },
        ]}
      />
    </View>
  );

  const renderOverview = () => (
    <>
      <SectionTitle
        sairaOnly
        title="Collection overview"
        icon="ribbon-outline"
        hint={`${total} badges`}
      />
      <SettingsGroup compact>
        <Setting
          sairaOnly
          icon="pie-chart-outline"
          label="Collection complete"
          sub={
            completion !== null
              ? `${earnedCount} of ${total} badges unlocked`
              : "Badge progress isn't available right now."
          }
          right={
            <HeaderPill
              icon="analytics-outline"
              label={completion === null ? "—" : `${Math.round(completion)}%`}
              color={p.primary}
            />
          }
        >
          {renderProgressBar(completion ?? 0, p.primary)}
        </Setting>
        <Setting
          sairaOnly
          icon="checkmark-circle-outline"
          label="Unlocked"
          sub="Badges you have earned"
          right={
            <HeaderPill
              icon="checkmark-outline"
              label={String(earnedCount)}
              color={p.online}
            />
          }
        />
        <Setting
          sairaOnly
          icon="trending-up-outline"
          label="In progress"
          sub="Badges you are working towards"
          right={
            <HeaderPill
              icon="time-outline"
              label={String(inProgressCount)}
              color={p.primary}
            />
          }
        />
        <Setting
          sairaOnly
          icon="lock-closed-outline"
          label="Locked"
          sub="Badges not started yet"
          right={
            <HeaderPill
              icon="remove-circle-outline"
              label={String(lockedCount)}
              color={p.muted}
            />
          }
        />
        <Setting
          sairaOnly
          icon="star-outline"
          label="Achievement points"
          sub="Earned from unlocked badges"
          right={
            <HeaderPill
              icon="sparkles-outline"
              label={
                hasAchievementPoints ? achievementPoints.toLocaleString() : "—"
              }
              color={p.primary}
            />
          }
          last={streakDays == null}
        />
        {streakDays != null ? (
          <Setting
            sairaOnly
            icon="flame-outline"
            label="Current streak"
            sub="Consecutive active days"
            right={
              <HeaderPill
                icon="flame-outline"
                label={`${streakDays}d`}
                color={p.primary}
              />
            }
            last
          />
        ) : null}
      </SettingsGroup>
    </>
  );

  const renderFeatured = () => {
    const featured = state.featuredBadge;
    const owned = Boolean(featured && matchesBadge(state.myBadges, featured));
    return (
      <>
        <SectionTitle sairaOnly title="Featured badge" icon="star-outline" />
        <SettingsGroup compact>
          <Setting
            sairaOnly
            leading={
              <View style={s.leadingBox}>
                {featured ? (
                  <BadgeArtwork
                    badge={featured}
                    size={32}
                    isFeatured
                    muted={!owned}
                  />
                ) : (
                  <Ionicons name="trophy-outline" size={20} color={p.primary} />
                )}
              </View>
            }
            label={featured?.name || "No featured badge yet"}
            sub={
              featured?.description ||
              "Pick an earned badge to show on your profile."
            }
            subNumberOfLines={2}
            onPress={
              featured
                ? () => openBadgeDetail(featured.slug || featured._id || "")
                : undefined
            }
            right={
              featured ? (
                <HeaderPill
                  icon="sparkles-outline"
                  label={getRarityToken(featured.rarity).label}
                  color={p.primary}
                />
              ) : undefined
            }
          />
          <Setting
            sairaOnly
            icon="swap-horizontal-outline"
            label={featured ? "Change featured badge" : "Choose featured badge"}
            onPress={() => router.push("/badges/featured")}
            right={
              <Ionicons name="chevron-forward" size={17} color={p.primary} />
            }
            last
          />
        </SettingsGroup>
      </>
    );
  };

  const renderChip = (
    key: string,
    label: string,
    active: boolean,
    onPress: () => void,
  ) => (
    <Pressable
      key={key}
      onPress={onPress}
      style={[s.sortChip, active && s.sortChipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <SairaText style={[s.sortChipText, active && s.sortChipTextActive]}>
        {label}
      </SairaText>
    </Pressable>
  );

  const renderCategories = () =>
    categories.length > 0 ? (
      <>
        <SectionTitle
          sairaOnly
          title="Categories"
          icon="pricetags-outline"
          hint={String(categories.length)}
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.chipScrollRow}
          keyboardShouldPersistTaps="handled"
        >
          {["all", ...categories].map((category) => {
            const active = categoryFilter === category;
            return (
              <Pressable
                key={category}
                onPress={() => setCategoryFilter(category)}
                style={[s.filterChip, active && s.filterChipActive]}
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
                  style={[s.filterChipText, active && s.filterChipTextActive]}
                >
                  {category === "all" ? "All" : formatCategoryLabel(category)}
                </SairaText>
              </Pressable>
            );
          })}
        </ScrollView>
        <Gap size={10} />
      </>
    ) : null;

  const renderSearchAndFilters = (showSort: boolean) => (
    <>
      <View style={s.searchBox}>
        <Ionicons name="search-outline" size={18} color={p.muted} />
        <SairaTextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search badges by name or category"
          placeholderTextColor={p.muted}
          style={s.searchInput}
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

      {showSort ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.chipScrollRow}
          keyboardShouldPersistTaps="handled"
        >
          {SORT_OPTIONS.map((option) =>
            renderChip(
              option.value,
              option.label,
              sortBy === option.value,
              () => setSortBy(option.value),
            ),
          )}
        </ScrollView>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.chipScrollRow}
        keyboardShouldPersistTaps="handled"
      >
        {renderChip("all", "All rarities", rarityFilter === "all", () =>
          setRarityFilter("all"),
        )}
        {RARITIES.map((rarity) =>
          renderChip(
            rarity,
            getRarityToken(rarity).label,
            rarityFilter === rarity,
            () => setRarityFilter(rarity),
          ),
        )}
      </ScrollView>
    </>
  );

  const renderBadgeHeader = () => (
    <View>
      {renderError()}
      {renderOverview()}
      <Gap size={20} />
      {renderFeatured()}
      <Gap size={20} />
      {renderCategories()}
      <SectionTitle
        sairaOnly
        title="Badge collection"
        icon="ribbon-outline"
        hint={`${activeBadgeList.length} ${activeBadgeList.length === 1 ? "badge" : "badges"}`}
      />
      {renderSearchAndFilters(true)}
    </View>
  );

  const renderBadgeCard = ({ badge, award }: BadgeGridEntry) => {
    const achievement = achievementForBadge(badge);
    const owned = Boolean(award || achievement?.isUnlocked);
    const inProgress = !owned && hasProgress(badge);
    const featured =
      Boolean(award?.isFeatured) ||
      Boolean(
        state.featuredBadge &&
        ((badge._id && state.featuredBadge._id === badge._id) ||
          (badge.slug && state.featuredBadge.slug === badge.slug)),
      );
    const rarity = getRarityToken(badge.rarity);
    const id = badge.slug || badge._id || "";

    return (
      <View
        style={[
          s.badgeCard,
          { width: cardWidth },
          featured && { borderColor: p.primary },
        ]}
      >
        <Pressable
          onPress={() => openBadgeDetail(id)}
          style={[s.badgeCardBody, !owned && !inProgress && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel={`${badge.name}, ${owned ? "unlocked" : inProgress ? "in progress" : "locked"}`}
        >
          <View style={s.badgeArtBox}>
            <BadgeArtwork
              badge={badge}
              size={48}
              muted={!owned && !inProgress}
              inProgress={inProgress}
              isFeatured={featured}
            />
          </View>

          <SairaText style={s.badgeName} numberOfLines={1}>
            {badge.name}
          </SairaText>

          <View style={s.metaRow}>
            <Ionicons
              name={
                owned
                  ? "star"
                  : inProgress
                    ? "trending-up-outline"
                    : "lock-closed-outline"
              }
              size={12}
              color={owned || inProgress ? p.primary : p.muted}
            />
            <SairaText style={s.metaText} numberOfLines={1}>
              {inProgress && achievement
                ? `${achievement.currentProgress}/${achievement.targetProgress}`
                : `${getBadgePoints(badge)} pts`}
            </SairaText>
          </View>

          <View
            style={[
              s.tagPill,
              {
                backgroundColor: p.isDarkBg
                  ? rarity.surfaceDark
                  : rarity.surfaceLight,
              },
            ]}
          >
            <SairaText
              style={[
                s.tagText,
                { color: p.isDarkBg ? rarity.textDark : rarity.textLight },
              ]}
              numberOfLines={1}
            >
              {rarity.label}
            </SairaText>
          </View>
        </Pressable>

        {award && id ? (
          <Pressable
            onPress={() => void toggleFeatured(id, featured)}
            disabled={Boolean(state.updatingFeatured)}
            hitSlop={8}
            style={s.featureBtn}
            accessibilityRole="button"
            accessibilityLabel={
              featured ? "Remove featured badge" : "Set as featured badge"
            }
          >
            <Ionicons
              name={featured ? "star" : "star-outline"}
              size={16}
              color={featured ? p.primary : p.muted}
            />
          </Pressable>
        ) : null}
      </View>
    );
  };

  const renderAchievementSection = (
    title: string,
    icon: IconName,
    list: AchievementProgress[],
  ) => {
    if (list.length === 0) return null;
    const visible = list.slice(0, MILESTONES_PER_SECTION);
    return (
      <>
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
        <SettingsGroup compact>
          {visible.map((achievement, index) => {
            const target = Math.max(1, achievement.targetProgress || 1);
            const current = achievement.isUnlocked
              ? target
              : Math.max(0, achievement.currentProgress || 0);
            const percent = clampPercent(
              achievement.isUnlocked
                ? 100
                : (achievement.percentage ??
                    Math.round((current / target) * 100)),
            );
            const coins = Number(achievement.rewards?.coins || 0);
            const color = achievement.isUnlocked
              ? p.online
              : current > 0
                ? p.primary
                : p.muted;
            return (
              <Setting
                key={achievement._id || achievement.slug}
                sairaOnly
                leading={
                  <View style={s.leadingBox}>
                    <BadgeArtwork
                      badge={achievement}
                      size={32}
                      muted={!achievement.isUnlocked && current <= 0}
                      inProgress={!achievement.isUnlocked && current > 0}
                      isFeatured={Boolean(achievement.isFeatured)}
                    />
                  </View>
                }
                label={achievement.name}
                sub={`${current}/${target} · ${coins > 0 ? `+${coins} coins` : `+${getBadgePoints(achievement)} pts`}`}
                onPress={() =>
                  openBadgeDetail(achievement.slug || achievement._id)
                }
                right={
                  <HeaderPill
                    icon={
                      achievement.isUnlocked
                        ? "checkmark-circle-outline"
                        : "analytics-outline"
                    }
                    label={`${Math.round(percent)}%`}
                    color={color}
                  />
                }
                last={index === visible.length - 1}
              >
                {renderProgressBar(percent, color)}
              </Setting>
            );
          })}
        </SettingsGroup>
        <Gap size={20} />
      </>
    );
  };

  const renderAchievements = () => {
    if (state.loadingAchievements && achievementsTotal === 0) {
      return <AchievementListSkeleton p={p} />;
    }
    if (achievementsTotal === 0) {
      return (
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
              <Ionicons name="refresh-outline" size={17} color={p.primary} />
            }
            last
          />
        </SettingsGroup>
      );
    }
    const noMatches =
      inProgressAchievements.length === 0 &&
      completedAchievements.length === 0 &&
      lockedAchievements.length === 0;

    return (
      <>
        <SectionTitle
          sairaOnly
          title="Achievements overview"
          icon="trophy-outline"
          hint={`${achievementsTotal} milestones`}
        />
        <SettingsGroup compact>
          <Setting
            sairaOnly
            icon="pie-chart-outline"
            label="Achievements complete"
            sub={`${achievementsDone} of ${achievementsTotal} milestones completed`}
            right={
              <HeaderPill
                icon="analytics-outline"
                label={`${achievementCompletion ?? 0}%`}
                color={p.primary}
              />
            }
          >
            {renderProgressBar(achievementCompletion ?? 0, p.primary)}
          </Setting>
          <Setting
            sairaOnly
            icon="trending-up-outline"
            label="In progress"
            right={
              <HeaderPill
                icon="time-outline"
                label={String(achievementsActive)}
                color={p.primary}
              />
            }
          />
          <Setting
            sairaOnly
            icon="lock-closed-outline"
            label="Not started"
            right={
              <HeaderPill
                icon="remove-circle-outline"
                label={String(
                  Math.max(
                    0,
                    achievementsTotal - achievementsDone - achievementsActive,
                  ),
                )}
                color={p.muted}
              />
            }
            last
          />
        </SettingsGroup>

        <Gap size={20} />
        {renderCategories()}
        {renderSearchAndFilters(false)}

        {noMatches ? (
          <>
            <SettingsGroup compact>
              <Setting
                sairaOnly
                icon="search-outline"
                label="No achievements found"
                sub="Try a different search, category or rarity."
                last
              />
            </SettingsGroup>
            <Gap size={20} />
          </>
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
          label={`View all ${achievementsTotal} achievements`}
          icon="trophy-outline"
          onPress={() => router.push("/wallet/achievements" as never)}
        />
      </>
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

  /* --------------------------------- render --------------------------------- */

  return (
    <SafeAreaView style={settingsStyles.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />

      <ScreenHeader
        sairaOnly
        icon="ribbon-outline"
        title="Badges & Achievements"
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

      <View
        style={s.tabBarWrap}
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
                style={[s.tabItem, active && s.tabItemActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Ionicons
                  name={item.icon}
                  size={15}
                  color={active ? p.text : p.muted}
                />
                <SairaText
                  style={[
                    s.tabItemText,
                    active && { color: p.text, fontFamily: fonts.semiBold },
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </SairaText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {isInitialLoading || tab === "achievements" ? (
        <ScrollView
          contentContainerStyle={[
            settingsStyles.content,
            s.compactContent,
            { paddingBottom: contentBottomPad },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {isInitialLoading ? (
            <BadgesOverviewSkeleton p={p} cardWidth={cardWidth} />
          ) : (
            <>
              {renderError()}
              {renderAchievements()}
            </>
          )}
        </ScrollView>
      ) : (
        <FlatList
          key={`badges-cols-${numColumns}`}
          data={isTabLoading ? [] : activeBadgeList}
          keyExtractor={(item, index) =>
            String(
              item.award?._id || item.badge._id || item.badge.slug || index,
            )
          }
          numColumns={numColumns}
          columnWrapperStyle={s.gridRow}
          contentContainerStyle={[
            settingsStyles.content,
            s.compactContent,
            { paddingBottom: contentBottomPad },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderBadgeHeader()}
          renderItem={({ item }) => renderBadgeCard(item)}
          ListEmptyComponent={
            isTabLoading ? (
              renderSkeletonGrid()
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
/*  Styles (mirrors the Gift Store)                                            */
/* -------------------------------------------------------------------------- */

function makeStyles(p: UiPalette) {
  return StyleSheet.create({
    compactContent: { paddingTop: 12 },
    tabBarWrap: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 6,
      backgroundColor: p.bg,
    },
    tabBarRow: {
      flexGrow: 1,
      flexDirection: "row",
      padding: 3,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      gap: 4,
    },
    tabItem: {
      flexGrow: 1,
      flexShrink: 0,
      minWidth: 68,
      height: 36,
      borderRadius: RADIUS.global,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingHorizontal: 10,
    },
    tabItemActive: {
      backgroundColor: p.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
    },
    tabItemText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },
    retryWrap: { marginTop: 8 },
    chipScrollRow: { gap: 8, paddingBottom: 10 },
    filterChip: {
      minHeight: 38,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    filterChipActive: {
      backgroundColor: p.primary,
      borderColor: p.primary,
    },
    filterChipText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: p.text2,
      includeFontPadding: false,
    },
    filterChipTextActive: {
      color: p.onPrimary,
      fontFamily: fonts.semiBold,
    },
    sortChip: {
      minHeight: 34,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
      justifyContent: "center",
    },
    sortChipActive: {
      backgroundColor: p.primary,
      borderColor: p.primary,
    },
    sortChipText: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      color: p.text2,
      includeFontPadding: false,
    },
    sortChipTextActive: {
      color: p.onPrimary,
      fontFamily: fonts.semiBold,
    },
    searchBox: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
      marginBottom: 10,
    },
    searchInput: {
      flex: 1,
      fontFamily: fonts.regular,
      fontSize: 13.5,
      color: p.text,
      paddingVertical: 8,
    },
    gridRow: { gap: 10, marginBottom: 10 },
    badgeCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      padding: 10,
      position: "relative",
    },
    badgeCardBody: { alignItems: "center", gap: 5 },
    badgeArtBox: {
      width: 60,
      height: 60,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 4,
    },
    badgeName: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      lineHeight: 17,
      color: p.text,
      textAlign: "center",
      width: "100%",
    },
    metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
    metaText: { fontFamily: fonts.bold, fontSize: 12, color: p.primary },
    tagPill: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: RADIUS.full,
    },
    tagText: { fontFamily: fonts.semiBold, fontSize: 10, lineHeight: 14 },
    featureBtn: {
      position: "absolute",
      top: 6,
      right: 6,
      padding: 4,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    leadingBox: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    progressTrack: {
      height: 6,
      marginTop: 10,
      borderRadius: RADIUS.full,
      backgroundColor: p.line,
      overflow: "hidden",
    },
    progressFill: { height: "100%", borderRadius: RADIUS.full },
  });
}
