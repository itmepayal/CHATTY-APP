import React, { useMemo } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import type { GiftRecord } from "../../lib/api/gifts.api";
import { GiftArtwork } from "./GiftArtwork";

type Props = {
  gift: GiftRecord;
  width: number;
  imageSource?: string;
  isFavorite: boolean;
  onOpen: () => void;
  onToggleFavorite: () => void;
};

export function GiftCard({
  gift,
  width,
  imageSource,
  isFavorite,
  onOpen,
  onToggleFavorite,
}: Props) {
  const p = usePalette();
  const styles = useMemo(() => makeStyles(p), [p]);
  const badges = [
    gift.isLimitedEdition ? "Limited" : null,
    gift.isAnimated ? "Animated" : null,
    gift.isPremium && !gift.isLimitedEdition ? "Premium" : null,
  ].filter((value): value is string => Boolean(value));

  return (
    <View style={[styles.card, { width }]}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${gift.name}, ${gift.coinPrice} coins${gift.rarity ? `, ${gift.rarity} rarity` : ""}`}
        style={({ pressed }) => [styles.open, pressed && styles.openPressed]}
      >
        <View style={styles.artwork}>
          <GiftArtwork sourceUri={imageSource} style={styles.image} fallbackStyle={styles.emoji} fallback={gift.icon || "🎁"} />
        </View>
        <SairaText style={styles.name} numberOfLines={2} ellipsizeMode="tail">
          {gift.name}
        </SairaText>
        {gift.rarity ? (
          <View style={styles.rarityPill}>
            <SairaText style={styles.rarity} numberOfLines={1}>
              {gift.rarity}
            </SairaText>
          </View>
        ) : <View style={styles.rarityPlaceholder} />}
        <View style={styles.badgeRow}>
          {badges.slice(0, 2).map((badge) => (
            <View key={badge} style={styles.badge}>
              <SairaText style={styles.badgeText} numberOfLines={1}>{badge}</SairaText>
            </View>
          ))}
        </View>
        <View style={styles.priceRow}>
          <Ionicons name="ellipse" size={9} color={p.primary} />
          <SairaText style={styles.price}>{gift.coinPrice.toLocaleString()}</SairaText>
        </View>
      </Pressable>

      <Pressable
        onPress={onToggleFavorite}
        accessibilityRole="button"
        accessibilityLabel={isFavorite ? `Remove ${gift.name} from saved gifts` : `Save ${gift.name}`}
        accessibilityState={{ selected: isFavorite }}
        hitSlop={2}
        style={({ pressed }) => [styles.favorite, pressed && { opacity: 0.65 }]}
      >
        <Ionicons name={isFavorite ? "heart" : "heart-outline"} color={isFavorite ? p.danger : p.muted} size={18} />
      </Pressable>
    </View>
  );
}

const makeStyles = (p: ReturnType<typeof usePalette>) => StyleSheet.create({
  card: {
    minHeight: 180,
    position: "relative",
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderColor: p.line,
    backgroundColor: p.card,
    padding: 9,
  },
  open: { alignItems: "center", width: "100%", paddingTop: 3 },
  openPressed: { opacity: 0.82, transform: [{ scale: 0.98 }] },
  artwork: {
    width: "100%",
    height: 72,
    marginBottom: 5,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.global,
    backgroundColor: alpha(p.primary, 0.06),
  },
  image: { width: "100%", height: "100%" },
  emoji: { fontSize: 38, textAlign: "center" },
  name: {
    width: "100%",
    minHeight: 34,
    lineHeight: 17,
    fontSize: 12,
    color: p.text,
    fontFamily: fonts.semiBold,
    textAlign: "center",
  },
  rarityPill: {
    minHeight: 18,
    maxWidth: "100%",
    paddingHorizontal: 7,
    justifyContent: "center",
    borderRadius: RADIUS.full,
    backgroundColor: alpha(p.primary, 0.1),
  },
  rarityPlaceholder: { height: 18 },
  rarity: { color: p.primary, fontSize: 9, lineHeight: 12, fontFamily: fonts.semiBold, textTransform: "capitalize" },
  badgeRow: { minHeight: 20, width: "100%", flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 3 },
  badge: { maxWidth: "48%", borderRadius: RADIUS.full, paddingHorizontal: 5, paddingVertical: 2, backgroundColor: alpha(p.muted, 0.12) },
  badgeText: { color: p.muted, fontSize: 8, lineHeight: 10, fontFamily: fonts.medium },
  priceRow: { minHeight: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  price: { color: p.text, fontFamily: fonts.semiBold, fontSize: 11 },
  favorite: {
    position: "absolute",
    right: 2,
    top: 2,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.global,
    backgroundColor: p.card,
  },
});
