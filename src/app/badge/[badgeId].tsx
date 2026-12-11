import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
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
import { Screen, fonts, usePalette } from "../../components/ui";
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
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

type IconName = keyof typeof Ionicons.glyphMap;

/* -------------------------------------------------------------------------- */
/*  Presentational pieces                                                      */
/* -------------------------------------------------------------------------- */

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
        },
      ]}
    >
      <SairaText style={[s.pillText, { color }]}>{text}</SairaText>
    </View>
  );
}

function RewardTile({
  icon,
  value,
  label,
}: {
  icon: IconName;
  value: string;
  label: string;
}) {
  const p = usePalette();
  return (
    <View
      style={[s.rewardTile, { backgroundColor: p.card, borderColor: p.line }]}
    >
      <View style={[s.rewardIcon, { backgroundColor: alpha(p.primary, 0.1) }]}>
        <Ionicons name={icon} size={18} color={p.primary} />
      </View>
      <SairaText
        style={[s.rewardValue, { color: p.text }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {value}
      </SairaText>
      <SairaText style={[s.rewardLabel, { color: p.muted }]} numberOfLines={1}>
        {label}
      </SairaText>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Screen                                                                     */
/* -------------------------------------------------------------------------- */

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

  const visibilityValue = isOwner
    ? formatVisibilityLabel(store.visibility)
    : store.users[userId]?.visibility
      ? formatVisibilityLabel(store.users[userId].visibility)
      : "Visible on Profile";

  /* -------------------------------- progress -------------------------------- */

  const target = Math.max(
    1,
    Number(
      (isOwner
        ? (achievement?.targetProgress ?? detail?.targetProgress)
        : undefined) ??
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
            Number(
              achievement?.currentProgress ?? detail?.currentProgress ?? 0,
            ) || 0,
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
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              Number(
                achievement?.percentage ??
                  detail?.completionPercentage ??
                  detail?.percentage ??
                  (current / target) * 100,
              ) || 0,
            ),
          ),
        )
      : 0;
  const inProgress = !isEarned && (current > 0 || percentage > 0);
  const statusLabel = isEarned
    ? "Earned"
    : inProgress
      ? "In Progress"
      : "Locked";
  const statusTone = isEarned ? p.online : inProgress ? p.primary : p.muted;
  const statusIcon: IconName = isEarned
    ? "checkmark-circle"
    : inProgress
      ? "trending-up-outline"
      : "lock-closed-outline";

  /* ---------------------------------- content ------------------------------- */

  const unlockedAtRaw = isOwner
    ? award?.unlockedAt || achievement?.unlockedAt || detail?.unlockedAt
    : award?.unlockedAt;
  const formattedEarnedDate =
    typeof unlockedAtRaw === "string" &&
    Number.isFinite(Date.parse(unlockedAtRaw))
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
  const hasRewards =
    coinReward > 0 || achievementPoints > 0 || Boolean(profileTitle);

  const rarityToken = getRarityToken(badge?.rarity ?? "common");
  const rarityText = p.isDarkBg ? rarityToken.textDark : rarityToken.textLight;
  const rarityBg = p.isDarkBg
    ? rarityToken.surfaceDark
    : rarityToken.surfaceLight;
  const rarityBorder = p.isDarkBg
    ? rarityToken.borderDark
    : rarityToken.borderLight;

  const detailRows: { title: string; value: string; icon: IconName }[] = [
    ...(badge?.category
      ? [
          {
            title: "Category",
            value: formatCategoryLabel(badge.category),
            icon: "folder-outline" as const,
          },
        ]
      : []),
    { title: "Rarity", value: rarityToken.label, icon: "diamond-outline" },
    ...(formattedEarnedDate
      ? [
          {
            title: "Earned on",
            value: formattedEarnedDate,
            icon: "calendar-outline" as const,
          },
        ]
      : []),
    { title: "Visibility", value: visibilityValue, icon: "eye-outline" },
  ];

  const canFeature = Boolean(badge && isOwner && award);

  /* --------------------------------- render --------------------------------- */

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
        style={{ flex: 1 }}
        contentContainerStyle={[
          s.content,
          {
            paddingBottom: canFeature ? 20 : Math.max(bottomInset + 28, 36),
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {loading && !badge ? (
          <AchievementDetailSkeleton p={p} />
        ) : badge ? (
          <>
            {error ? (
              <View
                style={[
                  s.notice,
                  {
                    backgroundColor: alpha(p.danger, 0.08),
                    borderColor: alpha(p.danger, 0.25),
                  },
                ]}
              >
                <Ionicons
                  name="cloud-offline-outline"
                  size={16}
                  color={p.danger}
                />
                <SairaText style={[s.noticeText, { color: p.text2 }]}>
                  {error}
                </SairaText>
                <Pressable
                  onPress={() => void load()}
                  hitSlop={12}
                  accessibilityRole="button"
                >
                  <SairaText style={[s.noticeAction, { color: p.primary }]}>
                    Retry
                  </SairaText>
                </Pressable>
              </View>
            ) : null}

            {/* HERO */}
            <View
              style={[
                s.hero,
                {
                  backgroundColor: p.card,
                  borderColor: isFeatured ? p.primary : rarityBorder,
                },
              ]}
            >
              <LinearGradient
                colors={[
                  alpha(rarityToken.accent, p.isDarkBg ? 0.28 : 0.18),
                  alpha(rarityToken.accent, 0),
                ]}
                style={StyleSheet.absoluteFill}
              />
              <View
                style={[
                  s.halo,
                  { borderColor: alpha(rarityToken.accent, 0.25) },
                ]}
              >
                <View
                  style={[
                    s.haloInner,
                    { backgroundColor: p.card, borderColor: rarityBorder },
                  ]}
                >
                  <BadgeArtwork
                    badge={badge}
                    size={92}
                    muted={!isEarned && !inProgress}
                    isFeatured={isFeatured}
                    inProgress={inProgress}
                  />
                </View>
              </View>

              <SairaText style={[s.name, { color: p.text }]}>
                {badge.name}
              </SairaText>
              {badge.description ? (
                <SairaText style={[s.description, { color: p.text2 }]}>
                  {badge.description}
                </SairaText>
              ) : null}

              <View style={s.pills}>
                <DetailPill
                  text={rarityToken.label}
                  tone={rarityText}
                  bgTone={rarityBg}
                  borderTone={rarityBorder}
                />
                {badge.category ? (
                  <DetailPill
                    text={formatCategoryLabel(badge.category)}
                    tone={p.text2}
                    bgTone={p.surface}
                    borderTone={p.line}
                  />
                ) : null}
                {isFeatured ? (
                  <DetailPill text="Featured" tone={p.primary} />
                ) : null}
              </View>
            </View>

            {/* PROGRESS */}
            <View
              style={[s.card, { backgroundColor: p.card, borderColor: p.line }]}
            >
              <View style={s.statusRow}>
                <View
                  style={[
                    s.statusIcon,
                    { backgroundColor: alpha(statusTone, 0.12) },
                  ]}
                >
                  <Ionicons name={statusIcon} size={20} color={statusTone} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <SairaText style={[s.statusTitle, { color: p.text }]}>
                    {statusLabel}
                  </SairaText>
                  <SairaText style={[s.statusSub, { color: p.muted }]}>
                    {isEarned
                      ? formattedEarnedDate
                        ? `Unlocked on ${formattedEarnedDate}`
                        : "Requirement completed"
                      : `${remaining.toLocaleString()} remaining to unlock`}
                  </SairaText>
                </View>
                <SairaText style={[s.percent, { color: statusTone }]}>
                  {percentage}%
                </SairaText>
              </View>

              <View style={[s.progressTrack, { backgroundColor: p.line }]}>
                <View
                  style={[
                    s.progressFill,
                    { backgroundColor: statusTone, width: `${percentage}%` },
                  ]}
                />
              </View>
              <SairaText style={[s.progressCount, { color: p.text2 }]}>
                {current.toLocaleString()} / {target.toLocaleString()} completed
              </SairaText>
            </View>

            {/* HOW TO EARN */}
            <SectionTitle
              sairaOnly
              title="How to earn it"
              icon="compass-outline"
            />
            <View
              style={[s.card, { backgroundColor: p.card, borderColor: p.line }]}
            >
              <SairaText style={[s.requirement, { color: p.text }]}>
                {requirementText}
              </SairaText>
              {unlockConditionText ? (
                <View
                  style={[
                    s.condition,
                    { backgroundColor: p.surface, borderColor: p.line },
                  ]}
                >
                  <Ionicons name="flag-outline" size={16} color={p.primary} />
                  <SairaText style={[s.conditionText, { color: p.text2 }]}>
                    {unlockConditionText}
                  </SairaText>
                </View>
              ) : null}
            </View>

            {/* REWARDS */}
            {hasRewards ? (
              <>
                <SectionTitle sairaOnly title="Rewards" icon="gift-outline" />
                <View style={s.rewards}>
                  {coinReward > 0 ? (
                    <RewardTile
                      icon="sparkles-outline"
                      value={`+${coinReward.toLocaleString()}`}
                      label="Bonus coins"
                    />
                  ) : null}
                  {achievementPoints > 0 ? (
                    <RewardTile
                      icon="star-outline"
                      value={achievementPoints.toLocaleString()}
                      label="Points"
                    />
                  ) : null}
                  {profileTitle ? (
                    <RewardTile
                      icon="ribbon-outline"
                      value={profileTitle}
                      label="Profile title"
                    />
                  ) : null}
                </View>
              </>
            ) : null}

            {/* DETAILS */}
            <SectionTitle
              sairaOnly
              title="Details"
              icon="information-circle-outline"
            />
            <SettingsGroup>
              {detailRows.map((row, index) => (
                <Setting
                  sairaOnly
                  key={row.title}
                  icon={row.icon}
                  label={row.title}
                  sub={row.value}
                  last={index === detailRows.length - 1}
                />
              ))}
            </SettingsGroup>
          </>
        ) : (
          <View
            style={[
              s.errorState,
              { backgroundColor: p.card, borderColor: p.line },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={32} color={p.danger} />
            <SairaText style={[s.errorText, { color: p.text2 }]}>
              {error || "This badge could not be found."}
            </SairaText>
            <Pressable
              onPress={() => void load()}
              accessibilityRole="button"
              style={[s.retryBtn, { backgroundColor: p.primary }]}
            >
              <SairaText style={[s.retryText, { color: p.onPrimary }]}>
                Try again
              </SairaText>
            </Pressable>
          </View>
        )}
      </ScrollView>

      {/* STICKY FEATURED ACTION */}
      {canFeature ? (
        <View
          style={[
            s.footer,
            {
              backgroundColor: p.bg,
              borderTopColor: p.line,
              paddingBottom: Math.max(bottomInset, 12),
            },
          ]}
        >
          <ActionButton
            label={isFeatured ? "Remove from featured" : "Showcase on profile"}
            icon={isFeatured ? "star" : "star-outline"}
            variant={isFeatured ? "ghost" : "primary"}
            loading={store.updatingFeatured}
            onPress={() => void toggleFeatured()}
          />
        </View>
      ) : null}
    </Screen>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                     */
/* -------------------------------------------------------------------------- */

const s = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 14, gap: 12 },

  /* hero */
  hero: {
    overflow: "hidden",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 24,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  halo: {
    width: 144,
    height: 144,
    borderWidth: 1,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  haloInner: {
    width: 122,
    height: 122,
    borderWidth: 1,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: 22,
    lineHeight: 28,
    textAlign: "center",
  },
  description: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
  },
  pills: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 7,
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
  },
  pillText: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    textTransform: "capitalize",
  },

  /* cards */
  card: { gap: 12, padding: 14, borderWidth: 1, borderRadius: RADIUS.global },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  statusIcon: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  statusTitle: { fontFamily: fonts.semiBold, fontSize: 15 },
  statusSub: { fontFamily: fonts.regular, fontSize: 12 },
  percent: { fontFamily: fonts.bold, fontSize: 20 },
  progressTrack: { height: 8, borderRadius: RADIUS.full, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: RADIUS.full },
  progressCount: { fontFamily: fonts.medium, fontSize: 12 },
  requirement: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 21 },
  condition: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
  },
  conditionText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
  },

  /* rewards */
  rewards: { flexDirection: "row", gap: 10 },
  rewardTile: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    gap: 5,
    padding: 12,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  rewardIcon: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  rewardValue: { fontFamily: fonts.bold, fontSize: 16 },
  rewardLabel: { fontFamily: fonts.medium, fontSize: 11 },

  /* states */
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  noticeText: { flex: 1, fontFamily: fonts.regular, fontSize: 12 },
  noticeAction: { fontFamily: fonts.semiBold, fontSize: 12.5 },
  errorState: {
    minHeight: 240,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  errorText: { fontFamily: fonts.regular, textAlign: "center" },
  retryBtn: {
    minHeight: 40,
    paddingHorizontal: 22,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.global,
  },
  retryText: { fontFamily: fonts.semiBold, fontSize: 13 },

  /* footer */
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
