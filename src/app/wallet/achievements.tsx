import React, { useCallback, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { BadgeArtwork } from "../../components/badges/BadgeArtwork";
import { AchievementsScreenSkeleton } from "../../components/badges/BadgeSkeletons";
import {
  formatCategoryLabel,
  getBadgePoints,
  getRarityToken,
} from "../../components/badges/badgeTokens";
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
} from "../../components/settings/settings";
import { fonts, usePalette, type UiPalette } from "../../components/ui";
import { SairaText, SairaTextInput } from "../../components/ui/SairaText";
import type { AchievementProgress } from "../../lib/api/badges.api";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

type Filter = "all" | "unlocked" | "in_progress" | "locked";
type IconName = React.ComponentProps<typeof Ionicons>["name"];

const FILTERS: { key: Filter; label: string; icon: IconName }[] = [
  { key: "all", label: "All", icon: "apps-outline" },
  { key: "unlocked", label: "Unlocked", icon: "checkmark-circle-outline" },
  { key: "in_progress", label: "In Progress", icon: "trending-up-outline" },
  { key: "locked", label: "Locked", icon: "lock-closed-outline" },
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

const progressFor = (achievement: AchievementProgress) => {
  const target = Math.max(1, Number(achievement.targetProgress) || 1);
  const current = achievement.isUnlocked
    ? target
    : Math.max(0, Number(achievement.currentProgress) || 0);
  const supplied = Number(achievement.percentage);
  const percent = achievement.isUnlocked
    ? 100
    : Math.max(
        0,
        Math.min(
          100,
          Number.isFinite(supplied) ? supplied : (current / target) * 100,
        ),
      );
  const status: Filter = achievement.isUnlocked
    ? "unlocked"
    : current > 0 || percent > 0
      ? "in_progress"
      : "locked";
  return { target, current, percent, status };
};

export default function WalletAchievementsScreen() {
  const router = useRouter();
  const p = usePalette();
  const s = useSettingsStyles();
  const ui = useMemo(() => makeStyles(p), [p]);
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const state = useBadgesStore();

  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState("all");
  const [rarity, setRarity] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const cardGap = 10;
  const horizontalPad = 16;
  const cardWidth = Math.floor(
    (Math.min(windowWidth, 640) - horizontalPad * 2 - cardGap) / 2,
  );
  const contentBottomPad = Math.max(insets.bottom + 28, 40);

  useFocusEffect(
    useCallback(() => {
      void badgesStore.loadAchievements().catch(() => {});
    }, []),
  );

  const all = state.achievements;
  const isInitialLoading =
    state.loadingAchievements &&
    all.length === 0 &&
    !state.errors.achievements;
  const unlocked = all.filter((item) => item.isUnlocked).length;
  const inProgress = all.filter(
    (item) => progressFor(item).status === "in_progress",
  ).length;
  const locked = Math.max(0, all.length - unlocked - inProgress);
  const completion = all.length ? Math.round((unlocked / all.length) * 100) : 0;
  const totalPoints = useMemo(
    () =>
      all
        .filter((item) => item.isUnlocked)
        .reduce((sum, item) => sum + getBadgePoints(item), 0),
    [all],
  );

  const categories = useMemo(
    () => [
      ...new Set(
        all
          .map((item) => item.category)
          .filter((value): value is string => Boolean(value?.trim())),
      ),
    ],
    [all],
  );

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return all.filter((item) => {
      const { status } = progressFor(item);
      if (filter !== "all" && status !== filter) return false;
      if (
        category !== "all" &&
        (item.category || "").toLowerCase() !== category.toLowerCase()
      ) {
        return false;
      }
      if (
        rarity !== "all" &&
        (item.rarity || "common").toLowerCase() !== rarity.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        return (
          item.name?.toLowerCase().includes(q) ||
          item.description?.toLowerCase().includes(q) ||
          item.category?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [all, filter, category, rarity, searchQuery]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await badgesStore.loadAchievements(true);
    } catch {
      // Errors are surfaced via state.errors.achievements
    } finally {
      setRefreshing(false);
    }
  };

  const openAchievement = (achievement: AchievementProgress) => {
    const badgeId = achievement.slug || achievement._id;
    if (!badgeId) return;
    router.push({ pathname: "/badge/[badgeId]", params: { badgeId } } as never);
  };

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/badges" as never);
    }
  };

  const renderAchievementHeader = () => (
    <View style={ui.headerSection}>
      {state.errors.achievements ? (
        <View style={{ gap: 8 }}>
          <Banner tone="danger" text={state.errors.achievements} sairaOnly />
          <ActionButton
            label="Try again"
            icon="refresh-outline"
            variant="ghost"
            onPress={() => void refresh()}
          />
        </View>
      ) : null}

      <SettingsGroup
        compact
        style={[
          ui.summaryCard,
          { backgroundColor: p.card, borderColor: p.line },
        ]}
      >
        <View style={ui.summaryTop}>
          <View style={ui.summaryTitleRow}>
            <Ionicons name="stats-chart-outline" size={16} color={p.primary} />
            <SairaText style={[ui.summaryTitle, { color: p.text }]}>
              Your progress
            </SairaText>
          </View>
          <HeaderPill
            icon="star-outline"
            label={`${totalPoints.toLocaleString()} pts`}
            color={p.primary}
          />
        </View>

        <View style={ui.statsGrid}>
          {[
            {
              label: "Total",
              value: String(all.length),
              color: p.text,
              icon: "ribbon-outline" as IconName,
            },
            {
              label: "Unlocked",
              value: String(unlocked),
              color: p.online,
              icon: "checkmark-circle-outline" as IconName,
            },
            {
              label: "In Progress",
              value: String(inProgress),
              color: p.primary,
              icon: "trending-up-outline" as IconName,
            },
            {
              label: "Locked",
              value: String(locked),
              color: p.muted,
              icon: "lock-closed-outline" as IconName,
            },
          ].map((metric) => (
            <View
              key={metric.label}
              style={[
                ui.statTile,
                { backgroundColor: p.surface, borderColor: p.line },
              ]}
            >
              <Ionicons name={metric.icon} size={14} color={metric.color} />
              <SairaText style={[ui.statValue, { color: metric.color }]}>
                {metric.value}
              </SairaText>
              <SairaText style={[ui.statLabel, { color: p.muted }]}>
                {metric.label}
              </SairaText>
            </View>
          ))}
        </View>

        <View style={[ui.progressTrack, { backgroundColor: p.line }]}>
          <View
            style={[
              ui.progressFill,
              { width: `${completion}%`, backgroundColor: p.primary },
            ]}
          />
        </View>
        <SairaText style={[ui.summaryCaption, { color: p.muted }]}>
          {unlocked} of {all.length} completed · {completion}%
        </SairaText>
      </SettingsGroup>

      <SectionTitle
        sairaOnly
        title="All achievements"
        icon="trophy-outline"
        hint={`${visible.length} shown`}
      />

      <View
        style={[
          ui.searchBox,
          { backgroundColor: p.surface, borderColor: p.line },
        ]}
      >
        <Ionicons name="search-outline" size={18} color={p.muted} />
        <SairaTextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search achievements..."
          placeholderTextColor={p.muted}
          style={[ui.searchInput, { color: p.text }]}
          returnKeyType="search"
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

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={ui.chipRow}
      >
        {FILTERS.map((item) => {
          const selected = filter === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setFilter(item.key)}
              style={[
                ui.chip,
                {
                  backgroundColor: selected ? p.primary : p.card,
                  borderColor: selected ? p.primary : p.line,
                },
              ]}
            >
              <Ionicons
                name={item.icon}
                size={14}
                color={selected ? p.onPrimary : p.primary}
              />
              <SairaText
                style={[
                  ui.chipText,
                  { color: selected ? p.onPrimary : p.text2 },
                  selected && { fontFamily: fonts.semiBold },
                ]}
              >
                {item.label}
              </SairaText>
            </Pressable>
          );
        })}
      </ScrollView>

      {categories.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={ui.chipRow}
        >
          {[
            { id: "all", label: "All Categories" },
            ...categories.map((value) => ({
              id: value,
              label: formatCategoryLabel(value),
            })),
          ].map((item) => {
            const selected = category === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setCategory(item.id)}
                style={[
                  ui.sortChip,
                  {
                    backgroundColor: selected ? p.primary : p.surface,
                    borderColor: selected ? p.primary : p.line,
                  },
                ]}
              >
                <SairaText
                  style={[
                    ui.sortChipText,
                    { color: selected ? p.onPrimary : p.text2 },
                    selected && { fontFamily: fonts.semiBold },
                  ]}
                >
                  {item.label}
                </SairaText>
              </Pressable>
            );
          })}
          {RARITIES.filter((r) => r !== "all").map((item) => {
            const active = rarity === item;
            const rt = getRarityToken(item);
            return (
              <Pressable
                key={item}
                onPress={() => setRarity(active ? "all" : item)}
                style={[
                  ui.sortChip,
                  {
                    backgroundColor: active
                      ? p.isDarkBg
                        ? rt.surfaceDark
                        : rt.surfaceLight
                      : p.card,
                    borderColor: active
                      ? p.isDarkBg
                        ? rt.borderDark
                        : rt.borderLight
                      : p.line,
                  },
                ]}
              >
                <SairaText
                  style={[
                    ui.sortChipText,
                    {
                      color: active
                        ? p.isDarkBg
                          ? rt.textDark
                          : rt.textLight
                        : p.muted,
                    },
                  ]}
                >
                  {rt.label}
                </SairaText>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );

  const renderAchievementCard = ({ item }: { item: AchievementProgress }) => {
    const { target, current, percent, status } = progressFor(item);
    const tint =
      status === "unlocked"
        ? p.online
        : status === "in_progress"
          ? p.primary
          : p.muted;
    const rt = getRarityToken(item.rarity);
    const rarityText = p.isDarkBg ? rt.textDark : rt.textLight;
    const rarityBg = p.isDarkBg ? rt.surfaceDark : rt.surfaceLight;
    const rarityBorder = p.isDarkBg ? rt.borderDark : rt.borderLight;
    const coins = Number(item.rewards?.coins || 0);
    const points = getBadgePoints(item);
    const earnedDate =
      item.unlockedAt && Number.isFinite(Date.parse(item.unlockedAt))
        ? new Date(item.unlockedAt).toLocaleDateString()
        : null;

    return (
      <Pressable
        onPress={() => openAchievement(item)}
        accessibilityRole="button"
        accessibilityLabel={`View ${item.name} achievement`}
        style={({ pressed }) => [
          ui.gridCard,
          {
            width: cardWidth,
            backgroundColor: p.card,
            borderColor: status === "unlocked" ? rarityBorder : p.line,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        <View style={ui.cardTopRow}>
          <BadgeArtwork
            badge={item}
            size={42}
            muted={status === "locked"}
            inProgress={status === "in_progress"}
            isFeatured={Boolean(item.isFeatured)}
          />
          <View
            style={[
              ui.statusPill,
              {
                backgroundColor: alpha(tint, 0.12),
                borderColor: alpha(tint, 0.28),
              },
            ]}
          >
            <SairaText style={[ui.statusPillText, { color: tint }]}>
              {status === "unlocked"
                ? "Unlocked"
                : status === "in_progress"
                  ? `${Math.round(percent)}%`
                  : "Locked"}
            </SairaText>
          </View>
        </View>

        <View style={ui.cardBody}>
          <SairaText style={[ui.cardTitle, { color: p.text }]} numberOfLines={2}>
            {item.name}
          </SairaText>
          <SairaText style={[ui.cardDesc, { color: p.muted }]} numberOfLines={2}>
            {item.requirementDescription ||
              item.description ||
              "Complete milestone criteria to unlock."}
          </SairaText>
        </View>

        <View style={ui.cardPills}>
          <View
            style={[
              ui.miniChip,
              { backgroundColor: rarityBg, borderColor: rarityBorder },
            ]}
          >
            <SairaText style={[ui.miniChipText, { color: rarityText }]}>
              {rt.label}
            </SairaText>
          </View>
          <View
            style={[
              ui.miniChip,
              {
                backgroundColor: alpha(p.primary, 0.1),
                borderColor: alpha(p.primary, 0.24),
              },
            ]}
          >
            <SairaText style={[ui.miniChipText, { color: p.primary }]}>
              {coins > 0 ? `+${coins} Coins` : `+${points} pts`}
            </SairaText>
          </View>
        </View>

        <View style={[ui.cardFooter, { borderTopColor: p.line }]}>
          <View style={[ui.progressTrack, { backgroundColor: p.line }]}>
            <View
              style={[
                ui.progressFill,
                { width: `${percent}%`, backgroundColor: tint },
              ]}
            />
          </View>
          <View style={ui.cardFooterMeta}>
            <SairaText style={[ui.footerMetaText, { color: p.text2 }]}>
              {earnedDate ? `Earned ${earnedDate}` : `${current} / ${target}`}
            </SairaText>
            <SairaText style={[ui.footerMetaText, { color: p.primary }]}>
              {points} pts
            </SairaText>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        sairaOnly
        icon="trophy-outline"
        title="Achievements"
        subtitle={`${unlocked} of ${all.length} unlocked`}
        onBack={goBack}
        right={
          <HeaderPill
            icon={refreshing ? "sync-outline" : "refresh-outline"}
            label={refreshing ? "Updating" : "Refresh"}
            color={p.primary}
            onPress={() => void refresh()}
          />
        }
      />

      {isInitialLoading ? (
        <ScrollView
          contentContainerStyle={[
            s.content,
            ui.content,
            { paddingBottom: contentBottomPad },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <AchievementsScreenSkeleton p={p} cardWidth={cardWidth} count={6} />
        </ScrollView>
      ) : (
        <FlatList
          key="achievements-grid-2col"
          data={visible}
          keyExtractor={(item, index) =>
            String(item._id || item.slug || index)
          }
          numColumns={2}
          columnWrapperStyle={ui.gridRow}
          contentContainerStyle={[
            s.content,
            ui.content,
            { paddingBottom: contentBottomPad },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={renderAchievementHeader()}
          renderItem={renderAchievementCard}
          ListEmptyComponent={
            <SettingsGroup compact>
              <Setting
                sairaOnly
                icon={
                  state.errors.achievements
                    ? "cloud-offline-outline"
                    : "trophy-outline"
                }
                label={
                  state.errors.achievements
                    ? "Achievements unavailable"
                    : "No achievements found"
                }
                sub={
                  state.errors.achievements
                    ? "We couldn’t load your achievement list. Tap to retry."
                    : "Adjust your search or category filter to view more milestones."
                }
                onPress={
                  state.errors.achievements ? () => void refresh() : undefined
                }
                right={
                  state.errors.achievements ? (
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
          }
          ListFooterComponent={<Gap size={8} />}
        />
      )}
    </SafeAreaView>
  );
}

function makeStyles(p: UiPalette) {
  return StyleSheet.create({
    content: { paddingTop: 12 },
    headerSection: { gap: 12, marginBottom: 12 },
    summaryCard: { padding: 12, gap: 10 },
    summaryTop: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    summaryTitleRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    summaryTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      includeFontPadding: false,
    },
    statsGrid: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 6,
    },
    statTile: {
      flex: 1,
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
      paddingVertical: 8,
      paddingHorizontal: 6,
      alignItems: "center",
      gap: 2,
    },
    statValue: {
      fontFamily: fonts.bold,
      fontSize: 14.5,
      lineHeight: 18,
      includeFontPadding: false,
    },
    statLabel: {
      fontFamily: fonts.medium,
      fontSize: 9.5,
      lineHeight: 12,
      includeFontPadding: false,
    },
    progressTrack: {
      height: 5,
      borderRadius: RADIUS.full,
      overflow: "hidden",
    },
    progressFill: { height: "100%", borderRadius: RADIUS.full },
    summaryCaption: {
      fontFamily: fonts.regular,
      fontSize: 11,
      lineHeight: 14,
      includeFontPadding: false,
    },
    searchBox: {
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
    chipRow: { gap: 8, paddingVertical: 2 },
    chip: {
      minHeight: 36,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    chipText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 16,
      includeFontPadding: false,
    },
    sortChip: {
      minHeight: 32,
      paddingHorizontal: 11,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      justifyContent: "center",
    },
    sortChipText: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      lineHeight: 15,
      includeFontPadding: false,
    },
    gridRow: { gap: 10, marginBottom: 10 },
    gridCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      padding: 11,
      gap: 8,
      justifyContent: "space-between",
    },
    cardTopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6,
    },
    statusPill: {
      borderRadius: RADIUS.full,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    statusPillText: {
      fontFamily: fonts.semiBold,
      fontSize: 9.5,
      lineHeight: 12,
      includeFontPadding: false,
    },
    cardBody: { gap: 3 },
    cardTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      lineHeight: 17,
      minHeight: 34,
      includeFontPadding: false,
    },
    cardDesc: {
      fontFamily: fonts.regular,
      fontSize: 10.5,
      lineHeight: 14,
      minHeight: 28,
      includeFontPadding: false,
    },
    cardPills: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 5,
    },
    miniChip: {
      borderRadius: RADIUS.full,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    miniChipText: {
      fontFamily: fonts.semiBold,
      fontSize: 9.5,
      lineHeight: 12,
      includeFontPadding: false,
    },
    cardFooter: {
      paddingTop: 7,
      borderTopWidth: StyleSheet.hairlineWidth,
      gap: 5,
    },
    cardFooterMeta: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6,
    },
    footerMetaText: {
      fontFamily: fonts.medium,
      fontSize: 10,
      lineHeight: 13,
      includeFontPadding: false,
    },
  });
}
