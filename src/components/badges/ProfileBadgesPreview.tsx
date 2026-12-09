import { RADIUS } from "../../theme/radius";
import React, { memo, useCallback, useMemo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { BadgeArtwork } from "./BadgeArtwork";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette } from "../ui";
import { badgesStore } from "../../lib/badges/badgesStore";
import { useBadges } from "../../lib/badges/useBadges";
import { alpha } from "../../theme/theme";
import {
  normalizeEarnedBadgeCollection,
  type BadgeItem,
  type EarnedBadge,
} from "../../lib/api/badges.api";

const VISIBILITY_LABEL: Record<string, string> = {
  public: "Public",
  contacts: "Contacts",
  private: "Private",
};

const badgeFromAward = (award: EarnedBadge): Partial<BadgeItem> =>
  award.badge ?? award;

const badgeKeys = (badge: Partial<BadgeItem> | EarnedBadge): string[] => {
  const award = badge as EarnedBadge;
  const row: Partial<BadgeItem> = award.badge ?? (badge as Partial<BadgeItem>);
  const keys = [row?._id, row?.slug];
  keys.push(award.badgeId, award.badgeSlug);
  return keys
    .filter((key): key is string => typeof key === "string" && key.length > 0)
    .map((key) => key.trim().toLowerCase());
};

const formatEarnedDate = (raw?: string): string | null => {
  if (!raw || !Number.isFinite(Date.parse(raw))) return null;
  return new Date(raw).toLocaleDateString();
};

const BadgeTile = memo(function BadgeTile({
  badge,
}: {
  badge: Partial<BadgeItem>;
}) {
  const p = usePalette();
  const router = useRouter();
  const badgeId = badge.slug || badge._id;
  const onPress = useCallback(() => {
    if (!badgeId) return;
    router.push({
      pathname: "/badge/[badgeId]",
      params: { badgeId: String(badgeId) },
    });
  }, [badgeId, router]);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Open ${badge.name || "earned badge"}`}
      style={({ pressed }) => [styles.badgeTile, pressed && { opacity: 0.72 }]}
    >
      <BadgeArtwork badge={badge} size={46} />
      <SairaText
        style={[styles.badgeName, { color: p.text2 }]}
        numberOfLines={2}
        ellipsizeMode="tail"
      >
        {badge.name || "Badge"}
      </SairaText>
    </Pressable>
  );
});

export function ProfileBadgesPreview() {
  const p = usePalette();
  const router = useRouter();
  const state = useBadges();

  useFocusEffect(
    useCallback(() => {
      void badgesStore.loadOverview();
    }, []),
  );

  const featured = state.featuredBadge;
  const earnedBadges = useMemo(
    () =>
      normalizeEarnedBadgeCollection(state.myBadges)
        .map(({ award }) => award),
    [state.myBadges],
  );
  const visibleEarnedBadges = earnedBadges.slice(0, 6);

  const featuredAward = useMemo(() => {
    if (!featured) return undefined;
    const featuredKeys = new Set(badgeKeys(featured));
    return state.myBadges.find((award) =>
      badgeKeys(award).some((key) => featuredKeys.has(key)),
    );
  }, [featured, state.myBadges]);

  const statsLoaded = state.loadedAt.achievements > 0;
  const earnedLoaded = state.loadedAt.mine > 0;
  const visibilityText = state.loadedAt.mine > 0
    ? VISIBILITY_LABEL[state.visibility] || "Public"
    : "—";
  const featuredDate = formatEarnedDate(featuredAward?.unlockedAt);
  const openBadge = useCallback(
    (badge: Partial<BadgeItem>) => {
      const id = badge.slug || badge._id;
      if (!id) return;
      router.push({
        pathname: "/badge/[badgeId]",
        params: { badgeId: String(id) },
      });
    },
    [router],
  );
  const stats = [
    { label: "Earned", value: earnedLoaded ? earnedBadges.length : "—" },
    { label: "Total", value: statsLoaded ? state.stats.totalBadges : "—" },
    {
      label: "Progress",
      value: statsLoaded
        ? `${Math.max(0, Math.min(100, state.stats.completionPercentage))}%`
        : "—",
    },
    { label: "Streak", value: statsLoaded ? `${state.stats.streak}d` : "—" },
    { label: "Points", value: earnedLoaded ? state.totalPoints.toLocaleString() : "—" },
  ];

  return (
    <View
      style={[
        styles.section,
        { backgroundColor: p.card, borderColor: p.line },
      ]}
    >
      <View style={styles.header}>
        <View style={[styles.trophyWrap, { backgroundColor: alpha(p.primary, 0.12) }]}>
          <Ionicons name="trophy-outline" size={17} color={p.primary} />
        </View>
        <View style={styles.headerTitle}>
          <SairaText
            style={[styles.title, { color: p.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
          >
            Badges & Achievements
          </SairaText>
          <SairaText style={[styles.subtitle, { color: p.muted }]} numberOfLines={1}>
            {earnedLoaded ? `${earnedBadges.length} earned` : "Achievements"}
          </SairaText>
        </View>
        <View style={styles.headerActions}>
          <View
            accessible
            accessibilityLabel={`Badge visibility: ${visibilityText}`}
            style={[styles.visibility, { backgroundColor: alpha(p.primary, 0.1) }]}
          >
            <Ionicons
              name={state.loadedAt.mine === 0 ? "eye-outline" : state.visibility === "private" ? "lock-closed-outline" : state.visibility === "contacts" ? "people-outline" : "globe-outline"}
              size={12}
              color={p.primary}
            />
            <SairaText style={[styles.visibilityText, { color: p.primary }]} numberOfLines={1}>
              {visibilityText}
            </SairaText>
          </View>
          <Pressable
            onPress={() => router.navigate("/badges")}
            accessibilityRole="button"
            accessibilityLabel="Open badges and achievements"
            hitSlop={8}
            style={styles.viewAll}
          >
            <SairaText style={[styles.viewAllText, { color: p.primary }]}>View all</SairaText>
            <Ionicons name="chevron-forward" size={14} color={p.primary} />
          </Pressable>
        </View>
      </View>

      <View style={[styles.statsRow, { borderColor: p.line }]}>
        {stats.map((item, index) => (
          <View
            key={item.label}
            style={[
              styles.stat,
              index > 0 && { borderLeftColor: p.line, borderLeftWidth: StyleSheet.hairlineWidth },
            ]}
          >
            <SairaText
              style={[styles.statValue, { color: p.text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {item.value}
            </SairaText>
            <SairaText style={[styles.statLabel, { color: p.muted }]} numberOfLines={1}>
              {item.label}
            </SairaText>
          </View>
        ))}
      </View>

      {featured ? (
        <Pressable
          onPress={() => openBadge(featured)}
          accessibilityRole="button"
          accessibilityLabel={`Open featured badge ${featured.name || "badge"}`}
          style={({ pressed }) => [
            styles.featured,
            { backgroundColor: p.surface },
            pressed && { opacity: 0.75 },
          ]}
        >
          <BadgeArtwork badge={featured} size={54} isFeatured />
          <View style={styles.featuredContent}>
            <SairaText style={[styles.eyebrow, { color: p.primary }]}>FEATURED</SairaText>
            <SairaText style={[styles.featuredName, { color: p.text }]} numberOfLines={1}>
              {featured.name || "Featured badge"}
            </SairaText>
            {featured.description ? (
              <SairaText style={[styles.description, { color: p.muted }]} numberOfLines={2}>
                {featured.description}
              </SairaText>
            ) : null}
            {featuredDate ? (
              <SairaText style={[styles.description, { color: p.muted }]} numberOfLines={1}>
                Earned {featuredDate}
              </SairaText>
            ) : null}
          </View>
        </Pressable>
      ) : null}

      <View style={styles.collectionHeader}>
        <SairaText style={[styles.collectionTitle, { color: p.text }]}>Your badges</SairaText>
        {earnedBadges.length > 0 && earnedLoaded ? (
          <SairaText style={[styles.collectionCount, { color: p.muted }]}>
            {earnedBadges.length} total
          </SairaText>
        ) : null}
      </View>

      {(state.loadingMine || state.refreshing) && !earnedBadges.length ? (
        <View style={styles.stateRow}>
          <ActivityIndicator size="small" color={p.primary} />
          <SairaText style={[styles.stateText, { color: p.muted }]}>Loading badges…</SairaText>
        </View>
      ) : earnedBadges.length ? (
        <View style={styles.grid}>
          {visibleEarnedBadges.map((award) => {
            const badge = badgeFromAward(award);
            const id = badge.slug || badge._id;
            if (!id) return null;
            return <BadgeTile key={String(id)} badge={badge} />;
          })}
        </View>
      ) : state.errors.mine ? (
        <View style={styles.stateRow}>
          <SairaText style={[styles.stateText, { color: p.muted }]}>
            {state.errors.mine}
          </SairaText>
          <Pressable
            onPress={() => void state.refresh()}
            accessibilityRole="button"
            hitSlop={8}
          >
            <SairaText style={[styles.retry, { color: p.primary }]}>Retry</SairaText>
          </Pressable>
        </View>
      ) : (
        <SairaText style={[styles.stateText, { color: p.muted }]}>
          Your earned badges will appear here.
        </SairaText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 38 },
  trophyWrap: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 18 },
  subtitle: { fontSize: 10, lineHeight: 13 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 7 },
  visibility: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    minHeight: 25,
    borderRadius: RADIUS.global,
  },
  visibilityText: { fontFamily: fonts.medium, fontSize: 9, lineHeight: 12 },
  viewAll: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 1 },
  viewAllText: { fontFamily: fonts.semiBold, fontSize: 11 },
  statsRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
  },
  stat: { flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center", gap: 1 },
  statValue: { fontFamily: fonts.semiBold, fontSize: 15, lineHeight: 18 },
  statLabel: { fontSize: 9, lineHeight: 12 },
  featured: {
    minHeight: 76,
    borderRadius: 14,
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  featuredContent: { flex: 1, minWidth: 0, gap: 1 },
  eyebrow: { fontFamily: fonts.semiBold, fontSize: 9, letterSpacing: 0.8, lineHeight: 12 },
  featuredName: { fontFamily: fonts.semiBold, fontSize: 14, lineHeight: 19 },
  description: { fontSize: 10, lineHeight: 14 },
  collectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  collectionTitle: { fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 16 },
  collectionCount: { fontSize: 10, lineHeight: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 12 },
  badgeTile: { width: "33.3333%", alignItems: "center", gap: 4, paddingHorizontal: 3 },
  badgeName: { fontSize: 10, lineHeight: 13, textAlign: "center", minHeight: 26 },
  stateRow: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  stateText: { fontSize: 11, lineHeight: 16, textAlign: "center" },
  retry: { fontFamily: fonts.semiBold, fontSize: 11 },
});
