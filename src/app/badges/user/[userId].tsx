import { RADIUS } from "../../../theme/radius";
import React, { useCallback } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { BadgeArtwork } from "../../../components/badges/BadgeArtwork";
import {
  HeaderButton,
  Screen,
  ScreenTop,
  fonts,
  usePalette,
  useScrolled,
} from "../../../components/ui";
import { SairaText } from "../../../components/ui/SairaText";
import { badgesStore, useBadgesStore } from "../../../lib/badges/badgesStore";

export default function PublicBadgesScreen() {
  const { userId: rawId } = useLocalSearchParams<{ userId: string }>();
  const userId = Array.isArray(rawId) ? rawId[0] : rawId || "";
  const p = usePalette();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { scrolled, onScroll } = useScrolled();
  const state = useBadgesStore();
  const data = state.users[userId];
  const awards = Array.isArray(data?.badges)
    ? data.badges.filter((item) => item && typeof item === "object")
    : [];
  const refresh = useCallback(
    () => badgesStore.loadUser(userId, true),
    [userId],
  );

  useFocusEffect(
    useCallback(() => {
      if (userId) void badgesStore.loadUser(userId).catch(() => {});
    }, [userId]),
  );

  const goBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/chats" as never);
    }
  }, [router]);

  const featuredBadge = data?.featuredBadge || null;
  const featuredId = featuredBadge?._id || featuredBadge?.slug;
  const cardWidth = Math.max(132, Math.floor((width - 44) / 2));

  return (
    <Screen>
      <ScreenTop
        title="Badges"
        subtitle="Earned achievements"
        scrolled={scrolled}
        actions={
          <HeaderButton icon="arrow-back" label="Go back" onPress={goBack} />
        }
      />
      <ScrollView
        contentContainerStyle={s.content}
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={Boolean(state.loadingUsers[userId])}
            onRefresh={() => void refresh()}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {state.loadingUsers[userId] && !data ? (
          <View style={s.loading}>
            <ActivityIndicator color={p.primary} />
            <SairaText style={{ color: p.muted }}>Loading badges…</SairaText>
          </View>
        ) : state.userErrors[userId] && !data ? (
          <View
            style={[
              s.message,
              { backgroundColor: p.card, borderColor: p.line },
            ]}
          >
            <Ionicons name="cloud-offline-outline" size={24} color={p.danger} />
            <SairaText style={{ color: p.text2, textAlign: "center" }}>
              {state.userErrors[userId]}
            </SairaText>
            <Pressable onPress={() => void refresh()}>
              <SairaText
                style={{ color: p.primary, fontFamily: fonts.semiBold }}
              >
                Retry
              </SairaText>
            </Pressable>
          </View>
        ) : awards.length ? (
          <>
            {featuredBadge ? (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/badge/[badgeId]",
                    params: {
                      badgeId: String(
                        featuredBadge.slug || featuredBadge._id || "",
                      ),
                      userId,
                    },
                  })
                }
                style={[
                  s.featured,
                  { backgroundColor: p.card, borderColor: p.primary },
                ]}
              >
                <BadgeArtwork badge={featuredBadge} size={54} />
                <View style={{ flex: 1 }}>
                  <SairaText
                    style={{
                      color: p.primary,
                      fontSize: 10,
                      fontFamily: fonts.bold,
                    }}
                  >
                    FEATURED BADGE
                  </SairaText>
                  <SairaText
                    style={{ color: p.text, fontFamily: fonts.semiBold }}
                  >
                    {featuredBadge.name || "Featured badge"}
                  </SairaText>
                  <SairaText
                    style={{ color: p.muted, fontSize: 12 }}
                    numberOfLines={2}
                  >
                    {featuredBadge.description || ""}
                  </SairaText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={p.muted} />
              </Pressable>
            ) : null}
            <SairaText style={{ color: p.muted, fontSize: 12 }}>
              {awards.length} earned {awards.length === 1 ? "badge" : "badges"}
            </SairaText>
            <View style={s.grid}>
              {awards.map((award, index) => {
                const badge = award.badge ?? award;
                const id =
                  badge.slug || badge._id || award.badgeSlug || award.badgeId;
                if (!id) return null;
                const featured = award.isFeatured || id === featuredId;
                return (
                  <Pressable
                    key={String(award._id || id || index)}
                    onPress={() =>
                      router.push({
                        pathname: "/badge/[badgeId]",
                        params: { badgeId: String(id), userId },
                      })
                    }
                    style={[
                      s.card,
                      {
                        width: cardWidth,
                        backgroundColor: p.card,
                        borderColor: featured ? p.primary : p.line,
                      },
                    ]}
                  >
                    {featured ? (
                      <View style={s.star}>
                        <Ionicons name="star" size={15} color={p.primary} />
                      </View>
                    ) : null}
                    <BadgeArtwork badge={badge} size={58} />
                    <SairaText
                      style={{
                        color: p.text,
                        textAlign: "center",
                        fontFamily: fonts.semiBold,
                      }}
                      numberOfLines={2}
                    >
                      {badge.name || "Badge"}
                    </SairaText>
                    <SairaText style={{ color: p.muted, fontSize: 11 }}>
                      {award.unlockedAt &&
                      Number.isFinite(Date.parse(award.unlockedAt))
                        ? new Date(award.unlockedAt).toLocaleDateString()
                        : "Earned"}
                    </SairaText>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : (
          <View
            style={[
              s.message,
              { backgroundColor: p.card, borderColor: p.line },
            ]}
          >
            <Ionicons name="ribbon-outline" size={30} color={p.muted} />
            <SairaText style={{ color: p.muted, textAlign: "center" }}>
              No public badges to show.
            </SairaText>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  loading: {
    minHeight: 200,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  message: {
    minHeight: 190,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    padding: 20,
  },
  featured: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 13,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  card: {
    minHeight: 142,
    position: "relative",
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  star: { position: "absolute", top: 9, right: 9 },
});
