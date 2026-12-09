import React from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { BadgeArtwork } from "./BadgeArtwork";
import { getBadgePoints, getRarityToken } from "./badgeTokens";
import { fonts, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

export function AchievementUnlockModal() {
  const p = usePalette();
  const router = useRouter();
  const state = useBadgesStore();
  const celebration = state.unlockedCelebration;

  if (!celebration?.badge) return null;

  const { badge, rewardCoins, points } = celebration;
  const rarityToken = getRarityToken(badge.rarity);
  const rarityText = p.isDarkBg ? rarityToken.textDark : rarityToken.textLight;
  const rarityBg = p.isDarkBg ? rarityToken.surfaceDark : rarityToken.surfaceLight;
  const rarityBorder = p.isDarkBg ? rarityToken.borderDark : rarityToken.borderLight;
  const displayPoints = points || getBadgePoints(badge);

  const handleViewBadge = () => {
    const id = badge.slug || badge._id;
    badgesStore.dismissCelebration();
    if (id) {
      router.push({
        pathname: "/badge/[badgeId]",
        params: { badgeId: String(id) },
      });
    } else {
      router.push("/badges" as never);
    }
  };

  const handleShowcase = async () => {
    const id = badge.slug || badge._id;
    badgesStore.dismissCelebration();
    if (id) {
      await badgesStore.setFeatured(String(id)).catch(() => {});
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => badgesStore.dismissCelebration()}
    >
      <View style={[s.backdrop, { backgroundColor: alpha(p.text, 0.65) }]}>
        <View
          style={[
            s.card,
            {
              backgroundColor: p.card,
              borderColor: rarityBorder,
            },
          ]}
        >
          <View
            style={[
              s.bannerPill,
              {
                backgroundColor: alpha(p.primary, 0.14),
                borderColor: alpha(p.primary, 0.28),
              },
            ]}
          >
            <Ionicons name="sparkles" size={14} color={p.primary} />
            <SairaText style={[s.bannerText, { color: p.primary }]}>
              ACHIEVEMENT UNLOCKED
            </SairaText>
          </View>

          <View style={s.artworkWrap}>
            <BadgeArtwork badge={badge} size={88} />
          </View>

          <SairaText style={[s.title, { color: p.text }]} numberOfLines={2}>
            {badge.name}
          </SairaText>

          <View style={s.chips}>
            <View
              style={[
                s.chip,
                { backgroundColor: rarityBg, borderColor: rarityBorder },
              ]}
            >
              <SairaText style={[s.chipText, { color: rarityText }]}>
                {rarityToken.label}
              </SairaText>
            </View>
            <View
              style={[
                s.chip,
                {
                  backgroundColor: alpha(p.primary, 0.12),
                  borderColor: alpha(p.primary, 0.28),
                },
              ]}
            >
              <SairaText style={[s.chipText, { color: p.primary }]}>
                +{displayPoints} pts
              </SairaText>
            </View>
          </View>

          {badge.description ? (
            <SairaText style={[s.description, { color: p.text2 }]}>
              {badge.description}
            </SairaText>
          ) : null}

          {rewardCoins > 0 ? (
            <View
              style={[
                s.rewardBox,
                {
                  backgroundColor: alpha("#f59e0b", 0.14),
                  borderColor: alpha("#f59e0b", 0.35),
                },
              ]}
            >
              <Ionicons name="gift-outline" size={16} color="#f59e0b" />
              <SairaText style={[s.rewardText, { color: "#f59e0b" }]}>
                +{rewardCoins} Bonus Coins Earned!
              </SairaText>
            </View>
          ) : null}

          <View style={s.actions}>
            <Pressable
              onPress={() => void handleShowcase()}
              accessibilityRole="button"
              style={({ pressed }) => [
                s.primaryBtn,
                { backgroundColor: p.primary },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="star" size={16} color={p.onPrimary} />
              <SairaText style={[s.primaryBtnText, { color: p.onPrimary }]}>
                Showcase on Profile
              </SairaText>
            </Pressable>

            <Pressable
              onPress={handleViewBadge}
              accessibilityRole="button"
              style={({ pressed }) => [
                s.secondaryBtn,
                { borderColor: p.line, backgroundColor: p.surface },
                pressed && { opacity: 0.8 },
              ]}
            >
              <SairaText style={[s.secondaryBtnText, { color: p.text }]}>
                View Badge
              </SairaText>
            </Pressable>

            <Pressable
              onPress={() => badgesStore.dismissCelebration()}
              accessibilityRole="button"
              style={s.ghostBtn}
            >
              <SairaText style={[s.ghostBtnText, { color: p.muted }]}>
                Continue
              </SairaText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 22,
    alignItems: "center",
    gap: 10,
  },
  bannerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  bannerText: {
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 0.9,
  },
  artworkWrap: {
    marginVertical: 8,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 20,
    lineHeight: 26,
    textAlign: "center",
  },
  chips: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipText: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
  description: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  rewardBox: {
    width: "100%",
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 4,
  },
  rewardText: {
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  actions: {
    width: "100%",
    gap: 8,
    marginTop: 8,
  },
  primaryBtn: {
    width: "100%",
    minHeight: 44,
    borderRadius: RADIUS.global,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnText: {
    fontFamily: fonts.bold,
    fontSize: 13.5,
  },
  secondaryBtn: {
    width: "100%",
    minHeight: 40,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  ghostBtn: {
    width: "100%",
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  ghostBtnText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
});
