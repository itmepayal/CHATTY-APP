import { RADIUS } from "../../theme/radius";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { BadgeArtwork } from "../../components/badges/BadgeArtwork";
import {
  HeaderButton,
  Screen,
  ScreenTop,
  fonts,
  usePalette,
  useScrolled,
} from "../../components/ui";
import { SairaText } from "../../components/ui/SairaText";
import { useToast } from "../../hooks/useToast";
import {
  badgesApi,
  type BadgeItem,
  type EarnedBadge,
} from "../../lib/api/badges.api";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";
import { alpha } from "../../theme/theme";

function DetailPill({ text, tone }: { text: string; tone?: string }) {
  const p = usePalette();
  const color = tone || p.primary;
  return (
    <View style={[s.pill, { backgroundColor: alpha(color, 0.12) }]}>
      <SairaText
        style={{ color, fontSize: 11, textTransform: "capitalize" }}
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
}: {
  title: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  const p = usePalette();
  return (
    <View style={s.infoRow}>
      <Ionicons name={icon} size={18} color={p.primary} />
      <View style={{ flex: 1 }}>
        <SairaText style={{ color: p.text, fontFamily: fonts.semiBold }}>
          {title}
        </SairaText>
        <SairaText style={{ color: p.muted, fontSize: 13 }}>
          {value}
        </SairaText>
      </View>
    </View>
  );
}

export default function BadgeDetailScreen() {
  const p = usePalette();
  const router = useRouter();
  const toast = useToast();
  const store = useBadgesStore();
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
  const { scrolled, onScroll } = useScrolled();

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

  const achievement = store.achievements.find(
    (item) =>
      item.slug === (detail?.slug || badgeId) ||
      item._id === (detail?._id || badgeId),
  );
  const badge = detail ?? knownBadge;
  const isFeatured = Boolean(
    award?.isFeatured ||
      (isOwner &&
        store.featuredBadge &&
        (store.featuredBadge.slug === badge?.slug ||
          store.featuredBadge._id === badge?._id)),
  );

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

  const showNonBlockingError = Boolean(error && !award);

  return (
    <Screen>
      <ScreenTop
        title="Badge details"
        subtitle={badge?.category?.replaceAll("_", " ") || "Achievement"}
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
      >
        {loading && !badge ? (
          <ActivityIndicator color={p.primary} style={{ marginTop: 44 }} />
        ) : badge ? (
          <>
            <View
              style={[
                s.hero,
                {
                  backgroundColor: p.card,
                  borderColor: isFeatured ? p.primary : p.line,
                },
              ]}
            >
              <BadgeArtwork badge={badge} size={112} muted={!award} />
              <SairaText style={[s.name, { color: p.text }]}>
                {badge.name}
              </SairaText>
              <SairaText style={{ color: p.muted, textAlign: "center" }}>
                {badge.description}
              </SairaText>
              <View style={s.chips}>
                {badge.category ? (
                  <DetailPill text={badge.category.replaceAll("_", " ")} />
                ) : null}
                {badge.rarity ? <DetailPill text={badge.rarity} /> : null}
                <DetailPill
                  text={award ? "Earned" : "Locked"}
                  tone={award ? p.online : p.muted}
                />
                {isFeatured ? (
                  <DetailPill text="Featured" tone={p.primary} />
                ) : null}
              </View>
            </View>

            <View
              style={[
                s.infoCard,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              <DetailInfoRow
                title="How to earn it"
                value={
                  badge.criteria?.description ||
                  "No requirement details were provided."
                }
                icon="checkmark-circle-outline"
              />
              {badge.criteria?.threshold != null ? (
                <DetailInfoRow
                  title="Target"
                  value={String(badge.criteria.threshold)}
                  icon="flag-outline"
                />
              ) : null}
              {award?.unlockedAt ? (
                <DetailInfoRow
                  title="Earned on"
                  value={new Date(award.unlockedAt).toLocaleDateString()}
                  icon="calendar-outline"
                />
              ) : null}
              {badge.rewards?.coins ? (
                <DetailInfoRow
                  title="Coin reward"
                  value={`${badge.rewards.coins} coins`}
                  icon="sparkles-outline"
                />
              ) : null}
              {badge.rewards?.title ? (
                <DetailInfoRow
                  title="Profile title"
                  value={badge.rewards.title}
                  icon="ribbon-outline"
                />
              ) : null}
              {!award && achievement ? (
                <>
                  <View style={[s.progressTrack, { backgroundColor: p.line }]}>
                    <View
                      style={[
                        s.progressFill,
                        {
                          backgroundColor: p.primary,
                          width: `${Math.max(0, Math.min(100, achievement.percentage))}%`,
                        },
                      ]}
                    />
                  </View>
                  <SairaText style={{ color: p.muted, fontSize: 12 }}>
                    {achievement.currentProgress} / {achievement.targetProgress}{" "}
                    progress · {achievement.percentage}%
                  </SairaText>
                </>
              ) : null}
            </View>

            {isOwner && award ? (
              <Pressable
                onPress={() => void toggleFeatured()}
                disabled={store.updatingFeatured}
                style={[
                  s.action,
                  {
                    backgroundColor: isFeatured ? p.surface : p.primary,
                    borderWidth: isFeatured ? 1 : 0,
                    borderColor: p.line,
                  },
                ]}
                accessibilityRole="button"
              >
                {store.updatingFeatured ? (
                  <ActivityIndicator
                    size="small"
                    color={isFeatured ? p.primary : p.onPrimary}
                  />
                ) : (
                  <Ionicons
                    name={isFeatured ? "star" : "star-outline"}
                    size={18}
                    color={isFeatured ? p.primary : p.onPrimary}
                  />
                )}
                <SairaText
                  style={{
                    color: isFeatured ? p.text : p.onPrimary,
                    fontFamily: fonts.semiBold,
                  }}
                >
                  {isFeatured
                    ? "Remove from featured"
                    : "Feature on my profile"}
                </SairaText>
              </Pressable>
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
    paddingTop: 16,
    paddingBottom: 32,
    gap: 14,
  },
  hero: {
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.global,
    padding: 24,
    gap: 10,
  },
  name: { fontFamily: fonts.bold, fontSize: 23, textAlign: "center" },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 7,
    marginTop: 3,
  },
  pill: { borderRadius: RADIUS.global, paddingHorizontal: 11, paddingVertical: 6 },
  infoCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    padding: 15,
    gap: 14,
  },
  infoRow: { flexDirection: "row", alignItems: "flex-start", gap: 11 },
  progressTrack: { height: 7, borderRadius: RADIUS.full, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: RADIUS.full },
  action: {
    minHeight: 48,
    borderRadius: RADIUS.global,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  errorState: {
    minHeight: 200,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  retryBtn: {
    borderRadius: RADIUS.global,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
});
