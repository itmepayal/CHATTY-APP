import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React from "react";
import { View, StyleSheet, Pressable } from "react-native";
import { Image } from "expo-image";
import { fonts, secondaryFonts} from "../ui";
import { BASE_URL } from "../../lib/api/client";

export type GiftData = {
  id?: string;
  slug?: string;
  name: string;
  image: string;
  coinPrice: number;
  rarity?: string;
  badge?: string;
  category?: string;
};

interface GiftBubbleProps {
  gift: GiftData;
  note?: string;
  mine: boolean;
  onPress?: () => void;
}

const SERVER_ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");

const RARITY_THEMES = {
  common: {
    bg: "rgba(148, 163, 184, 0.12)",
    border: "rgba(148, 163, 184, 0.3)",
    badgeBg: "#94a3b8",
    glow: "#cbd5e1",
  },
  rare: {
    bg: "rgba(59, 130, 246, 0.12)",
    border: "rgba(59, 130, 246, 0.4)",
    badgeBg: "#3b82f6",
    glow: "#93c5fd",
  },
  epic: {
    bg: "rgba(168, 85, 247, 0.15)",
    border: "rgba(168, 85, 247, 0.45)",
    badgeBg: "#a855f7",
    glow: "#d8b4fe",
  },
  legendary: {
    bg: "rgba(245, 158, 11, 0.18)",
    border: "rgba(245, 158, 11, 0.5)",
    badgeBg: "#f59e0b",
    glow: "#fde68a",
  },
};

export default function GiftBubble({
  gift,
  note,
  mine,
  onPress,
}: GiftBubbleProps) {
  const rarity = (
    gift.rarity || "common"
  ).toLowerCase() as keyof typeof RARITY_THEMES;
  const theme = RARITY_THEMES[rarity] || RARITY_THEMES.common;

  const imageUrl = gift.image?.startsWith("http")
    ? gift.image
    : `${SERVER_ORIGIN}${gift.image?.startsWith("/") ? "" : "/"}${gift.image || ""}`;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Gift: ${gift.name}, ${gift.coinPrice} coins`}
      style={[
        styles.container,
        {
          backgroundColor: theme.bg,
          borderColor: theme.border,
        },
      ]}
    >
      <View style={styles.topRow}>
        <View style={[styles.rarityBadge, { backgroundColor: theme.badgeBg }]}>
          <SairaText style={styles.rarityText}>
            {gift.badge ? `${gift.badge} ` : ""}
            {rarity.toUpperCase()}
          </SairaText>
        </View>

        <View style={styles.coinBadge}>
          <SairaText style={styles.coinIcon}>🪙</SairaText>
          <SairaText style={styles.coinText}>{gift.coinPrice}</SairaText>
        </View>
      </View>

      <View style={styles.imageWrapper}>
        <Image
          source={{ uri: imageUrl }}
          style={styles.giftImage}
          contentFit="contain"
          transition={300}
        />
      </View>

      <SairaText
        style={[styles.giftName, mine ? styles.mineText : styles.theirsText]}
        numberOfLines={1}
      >
        {gift.name}
      </SairaText>

      {!!note && (
        <View style={styles.noteContainer}>
          <SairaText
            style={[
              styles.noteText,
              mine ? styles.mineNoteText : styles.theirsNoteText,
            ]}
          >
            &ldquo;{note}&rdquo;
          </SairaText>
        </View>
      )}

      <View style={styles.footerRow}>
        <SairaText
          style={[
            styles.actionLabel,
            mine ? styles.mineSubText : styles.theirsSubText,
          ]}
        >
          {mine ? "You sent a virtual gift" : "Sent you a virtual gift"}
        </SairaText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    minWidth: 190,
    maxWidth: 240,
    borderRadius: RADIUS.global,
    padding: 12,
    borderWidth: 1.5,
    marginVertical: 4,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  rarityBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.global,
  },
  rarityText: {
    color: "#ffffff",
    fontSize: 9,
    fontFamily: fonts.bold,
    letterSpacing: 0.5,
  },
  coinBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.2)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.global,
    gap: 3,
  },
  coinIcon: {
    fontSize: 11,
  },
  coinText: {
    color: "#f59e0b",
    fontSize: 11,
    fontFamily: fonts.bold,
  },
  imageWrapper: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
  },
  giftImage: {
    width: 80,
    height: 80,
  },
  giftName: {
    fontSize: 14,
    fontFamily: fonts.bold,
    textAlign: "center",
    marginTop: 4,
  },
  mineText: {
    color: "#ffffff",
  },
  theirsText: {
    color: "#0f172a",
  },
  noteContainer: {
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "rgba(0, 0, 0, 0.08)",
    borderRadius: RADIUS.global,
  },
  noteText: {
    fontSize: 12,
    fontFamily: secondaryFonts.regular,
    fontStyle: "italic",
    textAlign: "center",
  },
  mineNoteText: {
    color: "rgba(255, 255, 255, 0.9)",
  },
  theirsNoteText: {
    color: "#334155",
  },
  footerRow: {
    marginTop: 8,
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.2)",
    paddingTop: 6,
  },
  actionLabel: {
    fontSize: 10,
    fontFamily: fonts.medium,
  },
  mineSubText: {
    color: "rgba(255, 255, 255, 0.75)",
  },
  theirsSubText: {
    color: "#64748b",
  },
});
