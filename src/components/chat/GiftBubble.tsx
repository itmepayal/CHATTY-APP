import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useMemo } from "react";
import { View, StyleSheet, Pressable } from "react-native";
import { fonts, usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { BASE_URL } from "../../lib/api/client";
import { getRarityToken } from "../badges/badgeTokens";
import { GiftArtwork } from "../gifts/GiftArtwork";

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

export default function GiftBubble({
  gift,
  note,
  mine,
  onPress,
}: GiftBubbleProps) {
  const p = usePalette();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);
  const rarityKey = String(gift.rarity || "common").toLowerCase();
  const rarityToken = getRarityToken(rarityKey);
  const badgeColor = p.isDarkBg ? rarityToken.borderDark : rarityToken.borderLight;
  const surfaceBg = p.isDarkBg ? rarityToken.surfaceDark : rarityToken.surfaceLight;
  const borderCol = p.isDarkBg ? rarityToken.borderDark : rarityToken.borderLight;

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
          backgroundColor: mine ? alpha(p.onPrimary, 0.14) : surfaceBg,
          borderColor: mine ? alpha(p.onPrimary, 0.28) : borderCol,
        },
      ]}
    >
      <View style={styles.topRow}>
        <View style={[styles.rarityBadge, { backgroundColor: badgeColor }]}>
          <SairaText style={[styles.rarityText, { color: p.onPrimary }]}>
            {gift.badge ? `${gift.badge} ` : ""}
            {rarityKey.toUpperCase()}
          </SairaText>
        </View>

        <View
          style={[
            styles.coinBadge,
            { backgroundColor: alpha(mine ? p.onPrimary : p.text, 0.14) },
          ]}
        >
          <SairaText style={styles.coinIcon}>🪙</SairaText>
          <SairaText style={[styles.coinText, { color: colors.warning }]}>
            {gift.coinPrice}
          </SairaText>
        </View>
      </View>

      <View style={styles.imageWrapper}>
        <GiftArtwork
          sourceUri={gift.image ? imageUrl : undefined}
          style={styles.giftImage}
          fallbackStyle={styles.giftFallback}
          fallback="🎁"
        />
      </View>

      <SairaText
        style={[styles.giftName, { color: mine ? p.onPrimary : p.text }]}
        numberOfLines={1}
      >
        {gift.name}
      </SairaText>

      {!!note && (
        <View
          style={[
            styles.noteContainer,
            { backgroundColor: alpha(mine ? p.onPrimary : p.text, 0.08) },
          ]}
        >
          <SairaText
            style={[
              styles.noteText,
              { color: mine ? alpha(p.onPrimary, 0.9) : p.text2 },
            ]}
          >
            &ldquo;{note}&rdquo;
          </SairaText>
        </View>
      )}

      <View
        style={[
          styles.footerRow,
          { borderTopColor: alpha(mine ? p.onPrimary : p.line, 0.28) },
        ]}
      >
        <SairaText
          style={[
            styles.actionLabel,
            { color: mine ? alpha(p.onPrimary, 0.78) : p.muted },
          ]}
        >
          {mine ? "You sent a virtual gift" : "Sent you a virtual gift"}
        </SairaText>
      </View>
    </Pressable>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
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
      color: p.onPrimary,
      fontSize: 9,
      fontFamily: fonts.bold,
      letterSpacing: 0.5,
    },
    coinBadge: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: RADIUS.global,
      gap: 3,
    },
    coinIcon: {
      fontSize: 11,
    },
    coinText: {
      color: colors.warning,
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
    giftFallback: {
      fontSize: 54,
      lineHeight: 72,
      textAlign: "center",
    },
    giftName: {
      fontSize: 14,
      fontFamily: fonts.bold,
      textAlign: "center",
      marginTop: 4,
    },
    noteContainer: {
      marginTop: 6,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: RADIUS.global,
    },
    noteText: {
      fontSize: 12,
      fontFamily: fonts.regular,
      textAlign: "center",
    },
    footerRow: {
      marginTop: 8,
      alignItems: "center",
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingTop: 6,
    },
    actionLabel: {
      fontSize: 10,
      fontFamily: fonts.medium,
    },
  });
