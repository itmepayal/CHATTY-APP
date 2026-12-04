import React, { useCallback, useMemo, useState } from "react";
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

export default function BadgeDetailScreen() {
  const p = usePalette();
  const router = useRouter();
  const toast = useToast();
  const store = useBadgesStore();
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
    (item) => item.slug === (detail?.slug || badgeId),
  );
  const badge = detail ?? knownBadge;
  const isFeatured = Boolean(
    award?.isFeatured ||
    (isOwner &&
      store.featuredBadge &&
      (store.featuredBadge.slug === badge?.slug ||
        store.featuredBadge._id === badge?._id)),
  );

  const load = useCallback(async (signal = new AbortController().signal) => {
    if (!badgeId) {
      setError("Badge ID is missing.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const requests = [
        badgesApi.getDetail(badgeId, signal).then((value) => {
          if (!signal.aborted) setDetail(value);
        }),
        isOwner ? badgesStore.loadOverview() : badgesStore.loadUser(userId),
      ];
      const [detailResult] = await Promise.allSettled(requests);
      if (detailResult.status === "rejected" && !signal.aborted) throw detailResult.reason;
    } catch (err) {
      if (!signal.aborted) {
        const message =
          err instanceof Error ? err.message : "Could not load this badge.";
        setError(message);
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [badgeId, isOwner, userId]);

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
      toast.success(
        isFeatured
          ? "Featured badge removed."
          : "Badge featured on your profile.",
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not update featured badge.",
      );
    }
  };

  return (
    <Screen>
      <ScreenTop
        title="Badge details"
        subtitle={badge?.category?.replaceAll("_", " ") || "Achievement"}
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
                  <Pill text={badge.category.replaceAll("_", " ")} />
                ) : null}
                {badge.rarity ? <Pill text={badge.rarity} /> : null}
                <Pill
                  text={award ? "Earned" : "Locked"}
                  tone={award ? p.online : p.muted}
                />
              </View>
            </View>

            <View
              style={[
                s.infoCard,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              <InfoRow
                title="How to earn it"
                value={
                  badge.criteria?.description ||
                  "No requirement details were provided."
                }
                icon="checkmark-circle-outline"
              />
              {badge.criteria?.threshold != null ? (
                <InfoRow
                  title="Target"
                  value={String(badge.criteria.threshold)}
                  icon="flag-outline"
                />
              ) : null}
              {award?.unlockedAt ? (
                <InfoRow
                  title="Earned on"
                  value={new Date(award.unlockedAt).toLocaleDateString()}
                  icon="calendar-outline"
                />
              ) : null}
              {badge.rewards?.coins ? (
                <InfoRow
                  title="Reward"
                  value={`${badge.rewards.coins} coins`}
                  icon="sparkles-outline"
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
                style={[s.action, { backgroundColor: p.primary }]}
                accessibilityRole="button"
              >
                <Ionicons
                  name={isFeatured ? "star" : "star-outline"}
                  size={18}
                  color={p.onPrimary}
                />
                <SairaText
                  style={{
                    color: p.onPrimary,
                    fontFamily: "Saira_600SemiBold",
                  }}
                >
                  {isFeatured
                    ? "Remove from featured"
                    : "Feature on my profile"}
                </SairaText>
              </Pressable>
            ) : null}
            {error ? (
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
            <Pressable onPress={() => void load()}>
              <SairaText
                style={{ color: p.primary, fontFamily: "Saira_600SemiBold" }}
              >
                Retry
              </SairaText>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </Screen>
  );

  function Pill({ text, tone = p.primary }: { text: string; tone?: string }) {
    return (
      <View style={[s.pill, { backgroundColor: `${tone}18` }]}>
        <SairaText
          style={{ color: tone, fontSize: 11, textTransform: "capitalize" }}
        >
          {text}
        </SairaText>
      </View>
    );
  }
  function InfoRow({
    title,
    value,
    icon,
  }: {
    title: string;
    value: string;
    icon: keyof typeof Ionicons.glyphMap;
  }) {
    return (
      <View style={s.infoRow}>
        <Ionicons name={icon} size={18} color={p.primary} />
        <View style={{ flex: 1 }}>
          <SairaText style={{ color: p.text, fontFamily: "Saira_600SemiBold" }}>
            {title}
          </SairaText>
          <SairaText style={{ color: p.muted, fontSize: 13 }}>
            {value}
          </SairaText>
        </View>
      </View>
    );
  }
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
    borderRadius: 22,
    padding: 24,
    gap: 10,
  },
  name: { fontFamily: "Saira_700Bold", fontSize: 23, textAlign: "center" },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 7,
    marginTop: 3,
  },
  pill: { borderRadius: 20, paddingHorizontal: 11, paddingVertical: 6 },
  infoCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    padding: 15,
    gap: 14,
  },
  infoRow: { flexDirection: "row", alignItems: "flex-start", gap: 11 },
  progressTrack: { height: 7, borderRadius: 4, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 4 },
  action: {
    minHeight: 48,
    borderRadius: 14,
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
});
