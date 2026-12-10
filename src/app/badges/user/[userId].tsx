import { RADIUS } from "../../../theme/radius";
import React, { useCallback } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { BadgeArtwork } from "../../../components/badges/BadgeArtwork";
import { BadgeGridSkeleton } from "../../../components/badges/BadgeSkeletons";
import {
  fonts,
  usePalette,
} from "../../../components/ui";
import {
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  useSettingsStyles,
} from "../../../components/settings/settings";
import { SairaText } from "../../../components/ui/SairaText";
import { badgesStore, useBadgesStore } from "../../../lib/badges/badgesStore";

export default function PublicBadgesScreen() {
  const { userId: rawId } = useLocalSearchParams<{ userId: string }>();
  const userId = Array.isArray(rawId) ? rawId[0] : rawId || "";
  const p = usePalette();
  const settingsStyles = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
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

  const bottomSafePad = Math.max(insets.bottom + 28, 36);

  return (
    <SafeAreaView style={settingsStyles.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader sairaOnly icon="ribbon-outline" title="Badges" subtitle="Earned badges and achievements" onBack={goBack} />
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: bottomSafePad }]}
        showsVerticalScrollIndicator={false}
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
          <BadgeGridSkeleton p={p} count={4} />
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
        ) : data?.visibility === "hidden" ? (
          <View style={[s.message, { backgroundColor: p.card, borderColor: p.line }]}>
            <View style={[s.iconWrap, { backgroundColor: p.surface }]}>
              <Ionicons name="lock-closed-outline" size={20} color={p.muted} />
            </View>
            <SairaText style={{ color: p.text, fontFamily: fonts.semiBold, textAlign: "center" }}>
              This user keeps their badges private.
            </SairaText>
          </View>
        ) : awards.length ? (
          <>
            {featuredBadge ? (
              <SettingsGroup compact>
                <Setting
                  sairaOnly
                  leading={<BadgeArtwork badge={featuredBadge} size={44} isFeatured />}
                  label={featuredBadge.name || "Featured badge"}
                  sub={featuredBadge.description || "Featured badge"}
                  subNumberOfLines={2}
                  onPress={() => router.push({ pathname: "/badge/[badgeId]", params: { badgeId: String(featuredBadge.slug || featuredBadge._id || ""), userId } })}
                  accessibilityLabel={`View featured badge ${featuredBadge.name || "badge"}`}
                  last
                  right={<Ionicons name="star" size={16} color={p.primary} />}
                />
              </SettingsGroup>
            ) : null}
            <SectionTitle sairaOnly title="Earned badges" icon="ribbon-outline" hint={String(awards.length)} />
            <View style={s.list}>
              {awards.map((award, index) => {
                const badge = award.badge ?? award;
                const id =
                  badge.slug || badge._id || award.badgeSlug || award.badgeId;
                if (!id) return null;
                const featured = award.isFeatured || id === featuredId;
                return (
                  <SettingsGroup key={String(award._id || id || index)} compact style={featured ? { borderColor: p.primary } : undefined}>
                    <Setting
                      sairaOnly
                      leading={<BadgeArtwork badge={badge} size={42} isFeatured={featured} />}
                      label={badge.name || "Badge"}
                      sub={award.unlockedAt && Number.isFinite(Date.parse(award.unlockedAt)) ? `Earned ${new Date(award.unlockedAt).toLocaleDateString()}` : "Earned"}
                      onPress={() => router.push({ pathname: "/badge/[badgeId]", params: { badgeId: String(id), userId } })}
                      accessibilityLabel={`View ${badge.name || "badge"} details`}
                      last
                      right={featured ? <Ionicons name="star" size={16} color={p.primary} /> : null}
                    />
                  </SettingsGroup>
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
            No badges earned yet.
            </SairaText>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  iconWrap: { width: 42, height: 42, borderRadius: RADIUS.global, alignItems: "center", justifyContent: "center" },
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
  list: { gap: 8 },
});
