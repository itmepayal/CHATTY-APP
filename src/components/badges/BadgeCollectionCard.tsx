import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";
import type { BadgeItem } from "../../lib/api/badges.api";
import { usePalette, fonts } from "../ui";
import { SairaText } from "../ui/SairaText";
import { BadgeArtwork } from "./BadgeArtwork";
import { formatCategoryLabel, getBadgePoints, getRarityToken } from "./badgeTokens";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { SettingsGroup } from "../settings/settings";

type Props = {
  badge: Partial<BadgeItem>;
  owned: boolean;
  width?: number | `${number}%`;
  earnedDate?: string | null;
  progressText?: string | null;
  progressPercentage?: number;
  featured?: boolean;
  compact?: boolean;
  badgeId?: string;
  onPress: () => void;
  onToggleFeatured?: (badgeId: string, isFeatured: boolean) => void;
  updatingFeatured?: boolean;
};

/** Badge row using the shared Settings card and row treatment. */
export function BadgeCollectionCard({
  badge,
  owned,
  width,
  earnedDate,
  progressText,
  progressPercentage,
  featured = false,
  compact = false,
  badgeId = String(badge.slug || badge._id || ""),
  onPress,
  onToggleFeatured,
  updatingFeatured = false,
}: Props) {
  const p = usePalette();
  const name = badge.name || "Badge";
  const percent = owned ? 100 : Math.max(0, Math.min(100, progressPercentage || 0));
  const inProgress = !owned && (Boolean(progressText) || percent > 0);
  const rarityToken = getRarityToken(badge.rarity);
  const rarityBg = p.isDarkBg ? rarityToken.surfaceDark : rarityToken.surfaceLight;
  const rarityBorder = p.isDarkBg ? rarityToken.borderDark : rarityToken.borderLight;
  const rarityColor = p.isDarkBg ? rarityToken.textDark : rarityToken.textLight;
  const categoryLabel = badge.category ? formatCategoryLabel(badge.category) : null;
  const points = getBadgePoints(badge);
  const statusLabel = owned ? "Earned" : inProgress ? "In Progress" : "Locked";
  const statusColor = owned ? p.online : inProgress ? p.primary : p.muted;
  return (
    <SettingsGroup
      compact
      style={[
        width ? { width } : null,
        featured && { borderColor: p.primary },
        !owned && !inProgress && { opacity: 0.9 },
      ]}
    >
      <View style={s.row}>
        <Pressable
          onPress={onPress}
          style={({ pressed }) => [s.primaryAction, pressed && { opacity: 0.72 }]}
          accessibilityRole="button"
          accessibilityLabel={`View ${name} details${owned ? ", earned" : progressText ? `, progress ${progressText}` : ", locked"}`}
        >
          <BadgeArtwork
            badge={badge}
            size={compact ? 38 : 44}
            muted={!owned && !inProgress}
            isFeatured={featured}
            inProgress={inProgress}
          />
          <View style={s.labelWrap}>
            <SairaText style={[s.name, { color: p.text }]} numberOfLines={2}>{name}</SairaText>
            {badge.description ? <SairaText style={[s.description, { color: p.muted }]} numberOfLines={compact ? 1 : 2}>{badge.description}</SairaText> : null}
          </View>
        </Pressable>
        {onToggleFeatured ? (
          <Pressable
            onPress={() => onToggleFeatured(badgeId, featured)}
            disabled={updatingFeatured}
            hitSlop={8}
            style={({ pressed }) => [s.featureButton, pressed && { opacity: 0.7 }, updatingFeatured && { opacity: 0.5 }]}
            accessibilityRole="button"
            accessibilityLabel={featured ? "Remove featured badge" : "Feature this badge"}
            accessibilityState={{ disabled: updatingFeatured, selected: featured }}
          >
            <Ionicons name={featured ? "star" : "star-outline"} size={17} color={featured ? p.primary : p.muted} />
          </Pressable>
        ) : (
          <Ionicons
            name={featured ? "star" : owned ? "checkmark-circle" : "lock-closed-outline"}
            size={17}
            color={featured ? p.primary : owned ? p.online : p.muted}
            accessibilityLabel={featured ? "Featured badge" : owned ? "Earned" : "Locked"}
          />
        )}
      </View>
      {!compact ? (
        <View style={s.details}>
          <View style={s.metaRow}>
            <View style={[s.rarityChip, { backgroundColor: rarityBg, borderColor: rarityBorder }]}>
              <SairaText style={[s.chipText, { color: rarityColor }]} numberOfLines={1}>
                {rarityToken.label}
              </SairaText>
            </View>
            {categoryLabel ? (
              <SairaText style={[s.meta, { color: p.muted }]} numberOfLines={1}>
                {categoryLabel}
              </SairaText>
            ) : null}
            <View style={[s.rarityChip, { backgroundColor: alpha(statusColor, 0.12), borderColor: alpha(statusColor, 0.3) }]}>
              <SairaText style={[s.chipText, { color: statusColor }]} numberOfLines={1}>
                {statusLabel}
              </SairaText>
            </View>
            <SairaText style={[s.meta, { color: p.primary }]}>+{points} pts</SairaText>
            {badge.rewards?.coins ? <SairaText style={[s.meta, { color: p.primary }]}>+{badge.rewards.coins} coins</SairaText> : null}
            {badge.rewards?.title ? <SairaText style={[s.meta, { color: p.primary }]}>Title: {badge.rewards.title}</SairaText> : null}
          </View>
          {earnedDate ? <SairaText style={[s.meta, { color: p.muted }]}>Earned {earnedDate}</SairaText> : null}
          {progressText || owned ? (
            <View style={s.progressRow}>
              <View style={[s.progressTrack, { backgroundColor: p.line }]}>
                <View style={[s.progressFill, { width: `${percent}%`, backgroundColor: owned ? p.online : p.primary }]} />
              </View>
              <SairaText style={[s.meta, { color: p.text2 }]}>{owned ? "Complete" : `Progress ${progressText}`}</SairaText>
            </View>
          ) : null}
        </View>
      ) : null}
    </SettingsGroup>
  );
}

const s = StyleSheet.create({
  row: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  primaryAction: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  labelWrap: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  description: { fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 16 },
  featureButton: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  details: { gap: 6, paddingLeft: 56, paddingRight: 2, paddingBottom: 10 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  rarityChip: {
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  chipText: { fontFamily: fonts.semiBold, fontSize: 10, lineHeight: 13 },
  meta: { fontFamily: fonts.regular, fontSize: 11, lineHeight: 15 },
  progressRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  progressTrack: { flex: 1, height: 4, borderRadius: RADIUS.full, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: RADIUS.full },
});
