import React, { useCallback, useMemo, useState } from "react";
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
  usePalette,
  useScrolled,
} from "../components/ui";
import { SairaText } from "../components/ui/SairaText";
import { useToast } from "../hooks/useToast";
import {
  type AchievementProgress,
  type BadgeVisibility,
  type EarnedBadge,
} from "../lib/api/badges.api";
import { badgesStore } from "../lib/badges/badgesStore";
import { useBadges } from "../lib/badges/useBadges";

type Tab = "all" | "mine" | "achievements";
const VISIBILITY: {
  value: BadgeVisibility;
  label: string;
  description: string;
}[] = [
  {
    value: "public",
    label: "Everyone",
    description: "Anyone can view your earned badges.",
  },
  {
    value: "contacts",
    label: "Contacts",
    description: "Only people in your contacts can view them.",
  },
  {
    value: "private",
    label: "Only me",
    description: "Your badges stay private.",
  },
];

const badgeFromAward = (item: EarnedBadge) => item.badge ?? item;
const isDisplayBadge = (
  badge: unknown,
): badge is {
  _id?: string;
  slug?: string;
  name?: string;
  category?: string;
  rarity?: string;
  isSecret?: boolean;
} =>
  Boolean(
    badge &&
    typeof badge === "object" &&
    (typeof (badge as any).slug === "string" ||
      typeof (badge as any)._id === "string"),
  );
const isEarned = (
  earned: EarnedBadge[],
  badge: { _id?: string; slug?: string },
) =>
  earned.some(
    (entry) =>
      (entry?.badge?.slug ?? entry?.badgeSlug ?? entry?.slug) === badge.slug ||
      String(entry?.badge?._id ?? entry?.badgeId) === String(badge._id),
  );

type BadgePalette = ReturnType<typeof usePalette>;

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
    <View style={{ flex: 1, alignItems: "center", gap: 2 }}>
      <SairaText style={[s.statValue, { color }]}>{value}</SairaText>
      <SairaText style={{ color: palette.muted, fontSize: 11 }}>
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
  const percent = Math.max(
    0,
    Math.min(
      100,
      achievement.percentage ??
        (achievement.targetProgress
          ? (achievement.currentProgress / achievement.targetProgress) * 100
          : 0),
    ),
  );
  return (
    <Pressable
      onPress={onPress}
      style={[
        s.achievementCard,
        { backgroundColor: palette.card, borderColor: palette.line },
      ]}
    >
      <View style={s.achievementTop}>
        <BadgeArtwork
          badge={achievement}
          size={44}
          muted={!achievement.isUnlocked}
        />
        <View style={{ flex: 1 }}>
          <SairaText
            style={{ color: palette.text, fontFamily: "Saira_600SemiBold" }}
          >
            {achievement.name}
          </SairaText>
          <SairaText
            style={{ color: palette.muted, fontSize: 12 }}
            numberOfLines={2}
          >
            {achievement.description}
          </SairaText>
        </View>
        <SairaText
          style={{
            color: achievement.isUnlocked ? palette.online : palette.primary,
            fontFamily: "Saira_600SemiBold",
            fontSize: 12,
          }}
        >
          {achievement.isUnlocked ? "Done" : `${Math.round(percent)}%`}
        </SairaText>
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
      <SairaText style={{ color: palette.muted, fontSize: 11 }}>
        {achievement.criteria?.description ||
          `${achievement.currentProgress} / ${achievement.targetProgress} progress`}
      </SairaText>
    </Pressable>
  );
}

function EmptyState({
  text,
  onRetry,
  palette,
}: {
  text: string;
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
      <Ionicons name="ribbon-outline" size={30} color={palette.muted} />
      <SairaText style={{ color: palette.muted, textAlign: "center" }}>
        {text}
      </SairaText>
      {onRetry ? (
        <Pressable onPress={() => void onRetry()}>
          <SairaText
            style={{ color: palette.primary, fontFamily: "Saira_600SemiBold" }}
          >
            Retry
          </SairaText>
        </Pressable>
      ) : null}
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
  const [tab, setTab] = useState<Tab>("all");
  const [filter, setFilter] = useState("all");
  const [refreshing, setRefreshing] = useState(false);
  const cardWidth = Math.max(132, Math.floor((width - 44) / 2));
  const catalog = useMemo(
    () =>
      state.catalog
        .filter(isDisplayBadge)
        .filter((badge) => !badge.isSecret || isEarned(state.myBadges, badge)),
    [state.catalog, state.myBadges],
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
  const visibleBadges =
    filter === "all"
      ? catalog
      : catalog.filter((badge) => badge.category === filter);
  const total = state.stats.totalBadges || catalog.length;
  const earnedCount = state.myBadges.filter(
    (entry) => entry && typeof entry === "object",
  ).length;
  const lockedCount = Math.max(0, total - earnedCount);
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
  const activeError =
    tab === "all"
      ? state.errors.catalog
      : tab === "mine"
        ? state.errors.mine
        : state.errors.achievements;

  useFocusEffect(
    useCallback(() => {
      void badgesStore.loadOverview();
    }, []),
  );

  const refresh = async () => {
    setRefreshing(true);
    try {
      const loaded = await state.refresh();
      if (loaded) toast.success("Badge information refreshed.");
    } catch {
      toast.error("Could not refresh badges. Try again when you are online.");
    } finally {
      setRefreshing(false);
    }
  };

  const toggleFeatured = async (
    badgeId: string,
    currentlyFeatured: boolean,
  ) => {
    try {
      await badgesStore.setFeatured(currentlyFeatured ? null : badgeId);
      toast.success(
        currentlyFeatured
          ? "Featured badge removed."
          : "Featured badge updated.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not update your featured badge.",
      );
    }
  };

  const setVisibility = async (next: BadgeVisibility) => {
    if (next === state.visibility) return;
    try {
      await badgesStore.setVisibility(next);
      toast.success("Badge visibility updated.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not update badge visibility.",
      );
    }
  };

  return (
    <Screen>
      <ScreenTop
        title="Badges & achievements"
        subtitle="Celebrate your Chatty milestones"
        scrolled={scrolled}
        actions={
          <HeaderButton
            icon="arrow-back"
            label="Go back"
            onPress={() => router.back()}
          />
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
        {(state.loadingCatalog ||
          state.loadingMine ||
          state.loadingAchievements) &&
        !state.catalog.length &&
        !state.myBadges.length ? (
          <View style={s.skeletonRow}>
            {[0, 1].map((i) => (
              <View
                key={i}
                style={[
                  s.skeleton,
                  { backgroundColor: p.surface, borderColor: p.line },
                ]}
              />
            ))}
          </View>
        ) : (
          <>
            {activeError &&
            !(tab === "all"
              ? state.catalog.length
              : tab === "mine"
                ? state.myBadges.length
                : state.achievements.length) ? (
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
                    style={{
                      color: p.primary,
                      fontFamily: "Saira_600SemiBold",
                    }}
                  >
                    Retry
                  </SairaText>
                </Pressable>
              </View>
            ) : null}

            <View
              style={[s.hero, { backgroundColor: p.card, borderColor: p.line }]}
            >
              <View style={s.heroTop}>
                <View style={s.heroArtwork}>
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
                <View style={{ flex: 1, minWidth: 0 }}>
                  <SairaText style={[s.eyebrow, { color: p.primary }]}>
                    FEATURED BADGE
                  </SairaText>
                  <SairaText
                    style={[s.featuredName, { color: p.text }]}
                    numberOfLines={1}
                  >
                    {state.featuredBadge?.name || "Choose a badge to feature"}
                  </SairaText>
                  <SairaText
                    style={{ color: p.muted, fontSize: 12 }}
                    numberOfLines={2}
                  >
                    {state.featuredBadge?.description ||
                      "Show an earned achievement on your profile."}
                  </SairaText>
                </View>
                {state.featuredBadge ? (
                  <Pressable
                    onPress={() =>
                      void toggleFeatured(state.featuredBadge!._id, true)
                    }
                    accessibilityRole="button"
                    accessibilityLabel="Remove featured badge"
                  >
                    <Ionicons
                      name="close-circle-outline"
                      size={22}
                      color={p.muted}
                    />
                  </Pressable>
                ) : null}
              </View>
              <Pressable
                onPress={() => router.push("/badges/featured")}
                accessibilityRole="button"
                style={{
                  alignSelf: "flex-start",
                  minHeight: 36,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <SairaText
                  style={{
                    color: p.primary,
                    fontFamily: "Saira_600SemiBold",
                    fontSize: 12,
                  }}
                >
                  {state.featuredBadge
                    ? "Change featured badge"
                    : "Choose a featured badge"}
                </SairaText>
                <Ionicons name="chevron-forward" size={15} color={p.primary} />
              </Pressable>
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
                label="Locked"
                value={lockedCount}
                color={p.muted}
                palette={p}
              />
              <Stat
                label="Progress"
                value={`${completion}%`}
                color={p.online}
                palette={p}
              />
            </View>

            <View style={[s.tabRow, { backgroundColor: p.surface }]}>
              {(
                [
                  ["all", "All Badges"],
                  ["mine", "My Badges"],
                  ["achievements", "Achievements"],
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
                      fontFamily: "Saira_600SemiBold",
                      fontSize: 12,
                    }}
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

            {tab !== "achievements" ? (
              <>
                {tab === "all" ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={s.filters}
                  >
                    {categories.map((category) => (
                      <Pressable
                        key={category}
                        onPress={() => setFilter(category)}
                        style={[
                          s.filter,
                          {
                            borderColor:
                              filter === category ? p.primary : p.line,
                            backgroundColor:
                              filter === category ? p.primary : p.card,
                          },
                        ]}
                      >
                        <SairaText
                          style={{
                            color: filter === category ? p.onPrimary : p.text2,
                            fontSize: 12,
                            textTransform: "capitalize",
                          }}
                        >
                          {category.replaceAll("_", " ")}
                        </SairaText>
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}
                {tab === "all" &&
                state.loadingCatalog &&
                catalog.length === 0 ? (
                  <ActivityIndicator
                    color={p.primary}
                    style={{ marginTop: 24 }}
                  />
                ) : (tab === "all"
                    ? visibleBadges
                    : state.myBadges.map(badgeFromAward).filter(isDisplayBadge)
                  ).length ? (
                  <View style={s.grid}>
                    {(tab === "all"
                      ? visibleBadges
                      : state.myBadges
                          .map(badgeFromAward)
                          .filter(isDisplayBadge)
                    ).map((badge, index) => {
                      const earnedAward = state.myBadges.find(
                        (entry) =>
                          (entry?.badge?.slug ??
                            entry?.badgeSlug ??
                            entry?.slug) === badge.slug ||
                          String(entry?.badge?._id ?? entry?.badgeId) ===
                            String(badge._id),
                      );
                      const owned =
                        Boolean(earnedAward) || isEarned(state.myBadges, badge);
                      const earnedDate =
                        typeof earnedAward?.unlockedAt === "string" &&
                        Number.isFinite(Date.parse(earnedAward.unlockedAt))
                          ? new Date(
                              earnedAward.unlockedAt,
                            ).toLocaleDateString()
                          : null;
                      const featured =
                        state.featuredBadge?._id === badge._id ||
                        state.featuredBadge?.slug === badge.slug;
                      return (
                        <View
                          key={badge._id || badge.slug || `badge-${index}`}
                          style={[
                            s.badgeCard,
                            {
                              width: cardWidth,
                              backgroundColor: p.card,
                              borderColor: featured ? p.primary : p.line,
                              opacity: owned ? 1 : 0.72,
                            },
                          ]}
                        >
                          <Pressable
                            onPress={() =>
                              router.push({
                                pathname: "/badge/[badgeId]",
                                params: {
                                  badgeId: badge.slug || badge._id || "unknown",
                                },
                              })
                            }
                            style={s.badgeCardContent}
                            accessibilityRole="button"
                            accessibilityLabel={`View ${badge.name || "badge"} details`}
                          >
                            <BadgeArtwork
                              badge={badge}
                              size={60}
                              muted={!owned}
                            />
                            <SairaText
                              style={[s.badgeName, { color: p.text }]}
                              numberOfLines={2}
                            >
                              {typeof badge.name === "string"
                                ? badge.name
                                : "Badge"}
                            </SairaText>
                            <SairaText
                              style={{
                                color: p.muted,
                                fontSize: 11,
                                textTransform: "capitalize",
                              }}
                            >
                              {owned ? badge.rarity || "earned" : "Locked"}
                            </SairaText>
                            {tab === "mine" && earnedDate ? (
                              <SairaText
                                style={{ color: p.muted, fontSize: 10 }}
                              >
                                Earned {earnedDate}
                              </SairaText>
                            ) : null}
                            {featured ? (
                              <SairaText
                                style={{
                                  color: p.primary,
                                  fontSize: 10,
                                  fontFamily: "Saira_600SemiBold",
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
                              hitSlop={10}
                              style={s.featureButton}
                              accessibilityRole="button"
                              accessibilityLabel={
                                featured
                                  ? "Remove featured badge"
                                  : "Feature this badge"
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
                              <Ionicons
                                name="lock-closed"
                                size={12}
                                color={p.muted}
                              />
                            </View>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <EmptyState
                    palette={p}
                    text={
                      activeError ||
                      (tab === "mine"
                        ? "You have not earned any badges yet."
                        : "No badges in this category yet.")
                    }
                    onRetry={activeError ? refresh : undefined}
                  />
                )}
              </>
            ) : state.loadingAchievements && state.achievements.length === 0 ? (
              <ActivityIndicator color={p.primary} style={{ marginTop: 24 }} />
            ) : state.achievements.length ? (
              <View style={{ gap: 14 }}>
                {state.achievements.some((item) => !item.isUnlocked) ? (
                  <View style={{ gap: 9 }}>
                    <SairaText style={[s.sectionTitle, { color: p.text }]}>
                      In progress
                    </SairaText>
                    {state.achievements
                      .filter((item) => !item.isUnlocked)
                      .map((achievement) => (
                        <AchievementRow
                          key={achievement._id || achievement.slug}
                          achievement={achievement}
                          palette={p}
                          onPress={() =>
                            router.push({
                              pathname: "/badge/[badgeId]",
                              params: { badgeId: achievement.slug },
                            })
                          }
                        />
                      ))}
                  </View>
                ) : null}
                {state.achievements.some((item) => item.isUnlocked) ? (
                  <View style={{ gap: 9 }}>
                    <SairaText style={[s.sectionTitle, { color: p.text }]}>
                      Completed
                    </SairaText>
                    {state.achievements
                      .filter((item) => item.isUnlocked)
                      .map((achievement) => (
                        <AchievementRow
                          key={achievement._id || achievement.slug}
                          achievement={achievement}
                          palette={p}
                          onPress={() =>
                            router.push({
                              pathname: "/badge/[badgeId]",
                              params: { badgeId: achievement.slug },
                            })
                          }
                        />
                      ))}
                  </View>
                ) : null}
              </View>
            ) : (
              <EmptyState
                palette={p}
                text={
                  activeError || "Achievement progress is not available yet."
                }
                onRetry={activeError ? refresh : undefined}
              />
            )}

            <View
              style={[
                s.visibilityCard,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              <View style={s.visibilityTitle}>
                <Ionicons name="eye-outline" size={19} color={p.primary} />
                <SairaText style={[s.sectionTitle, { color: p.text }]}>
                  Badge visibility
                </SairaText>
              </View>
              {VISIBILITY.map((item) => (
                <Pressable
                  key={item.value}
                  onPress={() => void setVisibility(item.value)}
                  style={s.visibilityOption}
                  accessibilityRole="radio"
                  accessibilityState={{
                    checked: state.visibility === item.value,
                  }}
                >
                  <View
                    style={[
                      s.radio,
                      {
                        borderColor:
                          state.visibility === item.value ? p.primary : p.line,
                      },
                    ]}
                  >
                    {state.visibility === item.value ? (
                      <View
                        style={[s.radioDot, { backgroundColor: p.primary }]}
                      />
                    ) : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <SairaText
                      style={{ color: p.text, fontFamily: "Saira_600SemiBold" }}
                    >
                      {item.label}
                    </SairaText>
                    <SairaText style={{ color: p.muted, fontSize: 12 }}>
                      {item.description}
                    </SairaText>
                  </View>
                  {state.visibility === item.value ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={18}
                      color={p.primary}
                    />
                  ) : null}
                </Pressable>
              ))}
            </View>

            {state.myBadges.length > 0 ? (
              <View
                style={[
                  s.recentCard,
                  { backgroundColor: p.card, borderColor: p.line },
                ]}
              >
                <SairaText style={[s.sectionTitle, { color: p.text }]}>
                  Recently earned
                </SairaText>
                {state.myBadges.slice(0, 3).map((award) => {
                  const badge = badgeFromAward(award);
                  return (
                    <Pressable
                      key={String(award._id || badge._id || badge.slug)}
                      onPress={() =>
                        router.push({
                          pathname: "/badge/[badgeId]",
                          params: { badgeId: String(badge.slug || badge._id) },
                        })
                      }
                      style={s.recentRow}
                    >
                      <BadgeArtwork badge={badge} size={38} />
                      <View style={{ flex: 1 }}>
                        <SairaText
                          style={{
                            color: p.text,
                            fontFamily: "Saira_600SemiBold",
                          }}
                        >
                          {badge.name || "Achievement"}
                        </SairaText>
                        <SairaText style={{ color: p.muted, fontSize: 11 }}>
                          {award.unlockedAt
                            ? new Date(award.unlockedAt).toLocaleDateString()
                            : "Earned badge"}
                        </SairaText>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={p.muted}
                      />
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32, gap: 14 },
  hero: {
    borderRadius: 20,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  heroArtwork: {
    width: 66,
    height: 66,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(124,58,237,0.08)",
  },
  eyebrow: { fontSize: 10, letterSpacing: 1, fontFamily: "Saira_700Bold" },
  featuredName: { fontSize: 17, lineHeight: 22, fontFamily: "Saira_700Bold" },
  progressTrack: { height: 7, borderRadius: 4, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 4 },
  statsRow: {
    flexDirection: "row",
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
  },
  statValue: { fontFamily: "Saira_700Bold", fontSize: 19 },
  tabRow: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 14,
    alignItems: "center",
  },
  tabButton: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 11,
  },
  refreshButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  filters: { gap: 8, paddingVertical: 2 },
  filter: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  badgeCard: {
    minHeight: 154,
    borderRadius: 16,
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
    fontFamily: "Saira_600SemiBold",
    fontSize: 13,
    lineHeight: 17,
    textAlign: "center",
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
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
    gap: 10,
  },
  achievementTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  visibilityCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    padding: 14,
    gap: 8,
  },
  visibilityTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingBottom: 4,
  },
  sectionTitle: { fontSize: 15, fontFamily: "Saira_700Bold" },
  visibilityOption: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  radio: {
    width: 19,
    height: 19,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: { width: 9, height: 9, borderRadius: 5 },
  recentCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    padding: 14,
    gap: 11,
  },
  recentRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  errorCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  empty: {
    minHeight: 150,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  skeletonRow: { flexDirection: "row", gap: 10 },
  skeleton: {
    flex: 1,
    height: 154,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
