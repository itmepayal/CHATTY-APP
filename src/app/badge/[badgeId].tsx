import { RADIUS } from "../../theme/radius";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { BadgeArtwork } from "../../components/badges/BadgeArtwork";
import { AchievementDetailSkeleton } from "../../components/badges/BadgeSkeletons";
import {
  formatCategoryLabel,
  formatVisibilityLabel,
  getBadgePoints,
  getRarityToken,
} from "../../components/badges/badgeTokens";
import {
  Screen,
  fonts,
  usePalette,
} from "../../components/ui";
import {
  ActionButton,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
} from "../../components/settings/settings";
import { SairaText } from "../../components/ui/SairaText";
import { useToast } from "../../hooks/useToast";
import {
  badgesApi,
  type BadgeItem,
  type EarnedBadge,
} from "../../lib/api/badges.api";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";
import { alpha } from "../../theme/theme";

function DetailPill({
  text,
  tone,
  bgTone,
  borderTone,
}: {
  text: string;
  tone?: string;
  bgTone?: string;
  borderTone?: string;
}) {
  const p = usePalette();
  const color = tone || p.primary;
  return (
    <View
      style={[
        s.pill,
        {
          backgroundColor: bgTone ?? alpha(color, 0.12),
          borderColor: borderTone ?? alpha(color, 0.25),
          borderWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <SairaText
        style={{ color, fontSize: 11, fontFamily: fonts.semiBold, textTransform: "capitalize" }}
      >
        {text}
      </SairaText>
    </View>
  );
}

function DetailInfoRow({
  title,
  value,
  icon,
  last,
}: {
  title: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
  last?: boolean;
}) {
  return <Setting sairaOnly icon={icon} label={title} sub={value} last={last} />;
}

export default function BadgeDetailScreen() {
  const p = usePalette();
  const router = useRouter();
  const toast = useToast();
  const store = useBadgesStore();
  const { bottom: bottomInset } = useSafeAreaInsets();
  const mountedRef = useRef(true);
  const retryAbortRef = useRef<AbortController | null>(null);

  const { badgeId: rawBadgeId, userId: rawUserId } = useLocalSearchParams<{
    badgeId: string;
    userId?: string;
  }>();
  const badgeId = Array.isArray(rawBadgeId) ? rawBadgeId[0] : rawBadgeId || "";
  const userId = Array.isArray(rawUserId) ? rawUserId[0] : rawUserId || "";
  const isOwner = !userId;

  const [detail, setDetail] = useState<BadgeItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      retryAbortRef.current?.abort();
    };
  }, []);

  const award = useMemo<EarnedBadge | undefined>(() => {
    const rows = isOwner ? store.myBadges : store.users[userId]?.badges || [];
    return rows.find(
      (item) =>
        (item.badge?.slug ?? item.badgeSlug ?? item.slug) === badgeId ||
        String(item.badge?._id ?? item.badgeId) === badgeId,
    );
  }, [badgeId, isOwner, store.myBadges, store.users, userId]);

  const knownBadge = useMemo(() => {
    const candidate = award?.badge ?? award;
    return candidate?.name
      ? (candidate as BadgeItem)
      : (store.catalog.find(
          (item) => item.slug === badgeId || item._id === badgeId,
        ) ?? null);
  }, [award, badgeId, store.catalog]);

  const achievement = isOwner
    ? store.achievements.find(
        (item) =>
          item.slug === (detail?.slug || badgeId) ||
          item._id === (detail?._id || badgeId),
      )
    : undefined;
  const badge = detail ?? knownBadge;
  const isEarned = isOwner
    ? Boolean(award || achievement?.isUnlocked || detail?.isUnlocked)
    : Boolean(award);
  const isFeatured = isOwner
    ? Boolean(
        award?.isFeatured ||
          detail?.isFeatured ||
          (store.featuredBadge &&
            (store.featuredBadge.slug === badge?.slug ||
              store.featuredBadge._id === badge?._id)),
      )
    : Boolean(award?.isFeatured);

  const goBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/badges" as never);
    }
  }, [router]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!badgeId) {
        if (mountedRef.current) {
          setError("Badge ID is missing.");
          setLoading(false);
        }
        return;
      }

      retryAbortRef.current?.abort();
      const controller = signal ? null : new AbortController();
      if (controller) retryAbortRef.current = controller;
      const activeSignal = signal ?? controller!.signal;

      if (mountedRef.current) {
        setLoading(true);
        setError("");
      }

      try {
        const [detailResult] = await Promise.allSettled([
          badgesApi.getDetail(badgeId, activeSignal).then((value) => {
            if (!activeSignal.aborted && mountedRef.current) {
              setDetail(value);
            }
          }),
          isOwner ? badgesStore.loadOverview() : badgesStore.loadUser(userId),
        ]);
        if (
          detailResult.status === "rejected" &&
          !activeSignal.aborted &&
          mountedRef.current
        ) {
          throw detailResult.reason;
        }
      } catch (err) {
        if (!activeSignal.aborted && mountedRef.current) {
          const message =
            err instanceof Error ? err.message : "Could not load this badge.";
          setError(message);
        }
      } finally {
        if (!activeSignal.aborted && mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [badgeId, isOwner, userId],
  );

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      void load(controller.signal);
      return () => controller.abort();
    }, [load]),
  );

  const toggleFeatured = async () => {
    try {
      await badgesStore.setFeatured(
        isFeatured ? null : String(badge?.slug || badge?._id || badgeId),
      );
      if (mountedRef.current) {
        toast.success(
          isFeatured
            ? "Featured badge removed."
            : "Badge featured on your profile.",
        );
      }
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Could not update featured badge.",
        );
      }
    }
  };

  const showNonBlockingError = Boolean(error && !award && !badge);
  const visibilityValue = isOwner
    ? formatVisibilityLabel(store.visibility)
    : store.users[userId]?.visibility
      ? formatVisibilityLabel(store.users[userId].visibility)
      : "Visible on Profile";

  const target = Math.max(
    1,
    Number(
      (isOwner ? achievement?.targetProgress ?? detail?.targetProgress : undefined) ??
        badge?.requirementTarget ??
        badge?.criteria?.threshold ??
        1,
    ) || 1,
  );
  const current = isEarned
    ? target
    : isOwner
      ? Math.min(
          target,
          Math.max(
            0,
            Number(achievement?.currentProgress ?? detail?.currentProgress ?? 0) || 0,
          ),
        )
      : 0;
  const remaining = isOwner
    ? Math.max(
        0,
        Number(
          achievement?.remainingProgress ??
            detail?.remainingProgress ??
            target - current,
        ),
      )
    : isEarned
      ? 0
      : target;
  const percentage = isEarned
    ? 100
    : isOwner
      ? Math.min(
          100,
          Math.round(
            Number(
              achievement?.percentage ??
                detail?.completionPercentage ??
                detail?.percentage ??
                (current / target) * 100,
            ) || 0,
          ),
        )
      : 0;
  const inProgress = !isEarned && (current > 0 || percentage > 0);
  const statusLabel = isEarned ? "Earned" : inProgress ? "In Progress" : "Locked";
  const statusTone = isEarned ? p.online : inProgress ? p.primary : p.muted;

  const unlockedAtRaw = isOwner
    ? award?.unlockedAt || achievement?.unlockedAt || detail?.unlockedAt
    : award?.unlockedAt;
  const formattedEarnedDate =
    typeof unlockedAtRaw === "string" && Number.isFinite(Date.parse(unlockedAtRaw))
      ? new Date(unlockedAtRaw).toLocaleDateString(undefined, {
          year: "numeric",
          month: "short",
          day: "numeric",
        })
      : null;

  const requirementText =
    detail?.requirementDescription ||
    detail?.criteria?.description ||
    badge?.requirementDescription ||
    badge?.criteria?.description ||
    achievement?.requirementDescription ||
    achievement?.criteria?.description ||
    badge?.description ||
    "Complete the badge requirement to unlock this award.";

  const unlockConditionText =
    detail?.unlockCondition ||
    badge?.unlockCondition ||
    achievement?.unlockCondition ||
    detail?.requirementLabel ||
    badge?.requirementLabel ||
    "";

  const coinReward = Number(badge?.rewards?.coins ?? detail?.reward ?? 0) || 0;
  const achievementPoints = getBadgePoints(badge ?? detail);
  const profileTitle =
    (typeof badge?.rewards?.title === "string" && badge.rewards.title.trim()) ||
    (typeof detail?.profileTitle === "string" && detail.profileTitle.trim()) ||
    "";

  const rarityToken = badge ? getRarityToken(badge.rarity) : getRarityToken("common");
  const rarityText = p.isDarkBg ? rarityToken.textDark : rarityToken.textLight;
  const rarityBg = p.isDarkBg ? rarityToken.surfaceDark : rarityToken.surfaceLight;
  const rarityBorder = p.isDarkBg ? rarityToken.borderDark : rarityToken.borderLight;

  const metadataRows = badge
    ? [
        ...(badge.category
          ? [
              {
                title: "Category",
                value: formatCategoryLabel(badge.category),
                icon: "folder-outline" as const,
              },
            ]
          : []),
        {
          title: "Rarity",
          value: rarityToken.label,
          icon: "diamond-outline" as const,
        },
        {
          title: "Status",
          value: isFeatured ? `${statusLabel} · Featured` : statusLabel,
          icon: isEarned
            ? ("checkmark-circle-outline" as const)
            : ("lock-closed-outline" as const),
        },
        ...(formattedEarnedDate
          ? [
              {
                title: "Earned on",
                value: formattedEarnedDate,
                icon: "calendar-outline" as const,
              },
            ]
          : []),
        ...(achievementPoints > 0
          ? [
              {
                title: "Achievement points",
                value: achievementPoints.toLocaleString(),
                icon: "star-outline" as const,
              },
            ]
          : []),
        {
          title: "Visibility",
          value: visibilityValue,
          icon: "eye-outline" as const,
        },
      ]
    : [];

  return (
    <Screen>
      <ScreenHeader
        sairaOnly
        icon="sparkles-outline"
        title="Achievement Details"
        subtitle={badge?.name || "View requirements and progress"}
        onBack={goBack}
      />
      <ScrollView
        contentContainerStyle={[
          s.content,
          { paddingBottom: Math.max(bottomInset + 28, 36) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {loading && !badge ? (
          <AchievementDetailSkeleton p={p} />
        ) : badge ? (
          <>
            {/* Achievement summary */}
            <SettingsGroup
              style={[
                s.heroCard,
                {
                  backgroundColor: p.card,
                  borderColor: isFeatured ? p.primary : rarityBorder,
                },
              ]}
            >
              <LinearGradient
                colors={[
                  alpha(rarityToken.accent, p.isDarkBg ? 0.24 : 0.14),
                  alpha(rarityToken.accent, p.isDarkBg ? 0.06 : 0.03),
                ]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[s.heroBanner, { borderBottomColor: p.line }]}
              >
                <View
                  style={[
                    s.heroHalo,
                    {
                      backgroundColor: p.card,
                      borderColor: rarityBorder,
                    },
                  ]}
                >
                  <BadgeArtwork
                    badge={badge}
                    size={76}
                    muted={!isEarned && !inProgress}
                    isFeatured={isFeatured}
                    inProgress={inProgress}
                  />
                </View>
              </LinearGradient>

              <View style={s.heroBody}>
                <SairaText style={[s.name, { color: p.text }]}>
                  {badge.name}
                </SairaText>

                <View style={s.chips}>
                  {badge.rarity ? (
                    <DetailPill
                      text={rarityToken.label}
                      tone={rarityText}
                      bgTone={rarityBg}
                      borderTone={rarityBorder}
                    />
                  ) : null}
                  {badge.category ? (
                    <DetailPill
                      text={formatCategoryLabel(badge.category)}
                      tone={p.text2}
                      bgTone={p.surface}
                      borderTone={p.line}
                    />
                  ) : null}
                  <DetailPill text={statusLabel} tone={statusTone} />
                  {isFeatured ? (
                    <DetailPill text="Featured" tone={p.primary} />
                  ) : null}
                </View>

                {formattedEarnedDate ? (
                  <SairaText style={[s.earnedBannerText, { color: p.online }]}>
                    Unlocked on {formattedEarnedDate}
                  </SairaText>
                ) : null}

                {badge.description ? (
                  <SairaText style={[s.description, { color: p.text2 }]}>
                    {badge.description}
                  </SairaText>
                ) : null}
              </View>
            </SettingsGroup>

            {/* HOW TO EARN IT + PROGRESS BREAKDOWN */}
            <SectionTitle sairaOnly title="How to earn it" icon="compass-outline" />
            <SettingsGroup
              style={[s.sectionCard, { backgroundColor: p.card, borderColor: p.line }]}
            >
              <View style={s.earnBody}>
                <SairaText style={[s.earnStatement, { color: p.text }]}>
                  {requirementText}
                </SairaText>

                <View style={[s.progressCard, { backgroundColor: p.surface, borderColor: p.line }]}>
                  <View style={s.progressHeaderRow}>
                    <SairaText style={[s.progressTitle, { color: p.text }]}>
                      {isEarned
                        ? `${target.toLocaleString()} / ${target.toLocaleString()} completed`
                        : `Progress: ${current.toLocaleString()} / ${target.toLocaleString()}`}
                    </SairaText>
                    <SairaText style={[s.progressPct, { color: statusTone }]}>
                      {percentage}%
                    </SairaText>
                  </View>
                  <View style={[s.progressTrack, { backgroundColor: p.line }]}>
                    <View
                      style={[
                        s.progressFill,
                        {
                          backgroundColor: statusTone,
                          width: `${percentage}%`,
                        },
                      ]}
                    />
                  </View>
                  <SairaText style={[s.progressSub, { color: p.muted }]}>
                    {isEarned
                      ? formattedEarnedDate
                        ? `Completed · Earned on ${formattedEarnedDate}`
                        : "Requirement completed"
                      : `${remaining.toLocaleString()} remaining to unlock`}
                  </SairaText>
                </View>

                <View style={s.metricsGrid}>
                  {unlockConditionText ? (
                    <View style={[s.metricFull, { borderColor: p.line, backgroundColor: p.surface }]}>
                      <SairaText style={[s.metricLabel, { color: p.muted }]}>
                        Requirement
                      </SairaText>
                      <SairaText style={[s.metricValue, { color: p.text }]}>
                        {unlockConditionText}
                      </SairaText>
                    </View>
                  ) : null}
                  <View style={[s.metricHalf, { borderColor: p.line, backgroundColor: p.surface }]}>
                    <SairaText style={[s.metricLabel, { color: p.muted }]}>
                      Target
                    </SairaText>
                    <SairaText style={[s.metricValue, { color: p.text }]}>
                      {target.toLocaleString()}
                    </SairaText>
                  </View>
                  <View style={[s.metricHalf, { borderColor: p.line, backgroundColor: p.surface }]}>
                    <SairaText style={[s.metricLabel, { color: p.muted }]}>
                      Current progress
                    </SairaText>
                    <SairaText style={[s.metricValue, { color: p.text }]}>
                      {current.toLocaleString()} / {target.toLocaleString()}
                    </SairaText>
                  </View>
                  <View style={[s.metricHalf, { borderColor: p.line, backgroundColor: p.surface }]}>
                    <SairaText style={[s.metricLabel, { color: p.muted }]}>
                      Remaining
                    </SairaText>
                    <SairaText style={[s.metricValue, { color: isEarned ? p.online : p.text }]}>
                      {isEarned ? "Completed" : `${remaining.toLocaleString()} left`}
                    </SairaText>
                  </View>
                  <View style={[s.metricHalf, { borderColor: p.line, backgroundColor: p.surface }]}>
                    <SairaText style={[s.metricLabel, { color: p.muted }]}>
                      Completion
                    </SairaText>
                    <SairaText style={[s.metricValue, { color: statusTone }]}>
                      {percentage}% · {statusLabel}
                    </SairaText>
                  </View>
                </View>
              </View>
            </SettingsGroup>

            {/* REWARDS */}
            {coinReward > 0 || achievementPoints > 0 || profileTitle ? (
              <>
                <SectionTitle sairaOnly title="Rewards" icon="gift-outline" />
                <SettingsGroup>
                  {coinReward > 0 ? (
                    <DetailInfoRow
                      title="Coin reward"
                      value={`+${coinReward.toLocaleString()} Bonus Coins`}
                      icon="sparkles-outline"
                      last={!profileTitle}
                    />
                  ) : null}
                  {achievementPoints > 0 ? (
                    <DetailInfoRow
                      title="Achievement points"
                      value={achievementPoints.toLocaleString()}
                      icon="star-outline"
                      last={!profileTitle}
                    />
                  ) : null}
                  {profileTitle ? (
                    <DetailInfoRow
                      title="Profile title"
                      value={profileTitle}
                      icon="ribbon-outline"
                      last
                    />
                  ) : null}
                </SettingsGroup>
              </>
            ) : null}

            {/* METADATA */}
            <SectionTitle sairaOnly title="Details" icon="information-circle-outline" />
            <SettingsGroup>
              {metadataRows.map((row, index) => (
                <DetailInfoRow
                  key={row.title}
                  {...row}
                  last={index === metadataRows.length - 1}
                />
              ))}
            </SettingsGroup>

            {/* FEATURED ACTION */}
            {isOwner && award ? (
              <View style={s.actionWrap}>
                <ActionButton
                  label={isFeatured ? "Remove from featured" : "Showcase on profile"}
                  icon={isFeatured ? "star" : "star-outline"}
                  variant={isFeatured ? "ghost" : "primary"}
                  loading={store.updatingFeatured}
                  onPress={() => void toggleFeatured()}
                />
              </View>
            ) : isOwner && !isEarned ? (
              <View
                style={[
                  s.lockedActionCard,
                  { backgroundColor: p.surface, borderColor: p.line },
                ]}
              >
                <Ionicons name="lock-closed-outline" size={16} color={p.muted} />
                <SairaText style={{ color: p.muted, fontSize: 12, fontFamily: fonts.medium }}>
                  Complete the requirement above to unlock and feature this badge.
                </SairaText>
              </View>
            ) : null}

            {showNonBlockingError ? (
              <SairaText style={{ color: p.danger, textAlign: "center" }}>
                {error}
              </SairaText>
            ) : null}
          </>
        ) : (
          <View style={s.errorState}>
            <Ionicons name="alert-circle-outline" size={30} color={p.danger} />
            <SairaText style={{ color: p.text2, textAlign: "center" }}>
              {error || "This badge could not be found."}
            </SairaText>
            <Pressable
              onPress={() => void load()}
              style={[s.retryBtn, { backgroundColor: alpha(p.primary, 0.12) }]}
            >
              <SairaText
                style={{ color: p.primary, fontFamily: fonts.semiBold }}
              >
                Retry
              </SairaText>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 36,
    gap: 10,
  },
  heroCard: {
    overflow: "hidden",
    padding: 0,
  },
  heroBanner: {
    width: "100%",
    paddingVertical: 20,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heroHalo: {
    width: 100,
    height: 100,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heroBody: {
    padding: 16,
    alignItems: "center",
    gap: 8,
  },
  name: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, textAlign: "center" },
  earnedBannerText: { fontFamily: fonts.semiBold, fontSize: 12, textAlign: "center" },
  description: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 2,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 7,
    marginTop: 2,
  },
  pill: { borderRadius: RADIUS.global, paddingHorizontal: 10, paddingVertical: 5 },
  sectionCard: {
    padding: 14,
  },
  earnBody: {
    gap: 12,
  },
  earnStatement: {
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
  },
  progressCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    padding: 12,
    gap: 7,
  },
  progressHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  progressTitle: { fontFamily: fonts.semiBold, fontSize: 12.5 },
  progressPct: { fontFamily: fonts.bold, fontSize: 12.5 },
  progressTrack: { height: 6, borderRadius: RADIUS.full, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: RADIUS.full },
  progressSub: { fontFamily: fonts.regular, fontSize: 11.5 },
  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  metricFull: {
    width: "100%",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    padding: 10,
    gap: 2,
  },
  metricHalf: {
    width: "48%",
    flexGrow: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    padding: 10,
    gap: 2,
  },
  metricLabel: { fontFamily: fonts.medium, fontSize: 11 },
  metricValue: { fontFamily: fonts.semiBold, fontSize: 13 },
  actionWrap: { marginTop: 6 },
  lockedActionCard: {
    marginTop: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  errorState: {
    minHeight: 200,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  loadingState: {
    minHeight: 100,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  detailArtwork: { width: 76, height: 76, borderRadius: RADIUS.full },
  detailTitle: { width: "58%", height: 18, borderRadius: 5 },
  detailChip: { height: 24, borderRadius: RADIUS.full },
  detailDescription: { width: "94%", height: 12, borderRadius: 5 },
  detailDescriptionShort: { width: "68%", height: 12, borderRadius: 5 },
  detailLine: { width: "100%", height: 12, borderRadius: 5 },
  detailLineShort: { width: "64%", height: 12, borderRadius: 5 },
  detailProgress: { width: "100%", height: 6, borderRadius: RADIUS.full },
  detailRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  detailRowIcon: { width: 34, height: 34, borderRadius: RADIUS.global },
  retryBtn: {
    borderRadius: RADIUS.global,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
});
