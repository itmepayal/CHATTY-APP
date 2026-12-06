import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";
import type { BadgeItem } from "../../lib/api/badges.api";
import { usePalette, fonts } from "../ui";
import { SairaText } from "../ui/SairaText";
import { BadgeArtwork } from "./BadgeArtwork";
import { RADIUS } from "../../theme/radius";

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

/** Shared native badge card used by the badge collection and contact profiles. */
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
  return (
    <View
      style={[
        s.card,
        compact && s.compactCard,
        {
          width,
          backgroundColor: p.card,
          borderColor: featured ? p.primary : p.line,
          opacity: owned ? 1 : 0.9,
        },
      ]}
    >
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [s.content, compact && s.compactContent, pressed && s.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`View ${name} details`}
      >
        <BadgeArtwork badge={badge} size={compact ? 36 : 50} muted={!owned} />
        <View style={compact && s.compactDetails}>
          <SairaText style={[s.name, compact && s.compactName, { color: p.text }]} numberOfLines={compact ? 1 : 2}>
            {name}
          </SairaText>
          {badge.description ? (
            <SairaText style={{ color: p.muted, fontSize: 11, textAlign: compact ? "left" : "center" }} numberOfLines={compact ? 1 : 2}>
              {badge.description}
            </SairaText>
          ) : null}
          {!compact && (
            <View style={s.meta}>
              {badge.category ? (
                <SairaText style={{ color: p.muted, fontSize: 10, textTransform: "capitalize" }} numberOfLines={1}>
                  {badge.category.replaceAll("_", " ")}
                </SairaText>
              ) : null}
              <SairaText style={{ color: owned ? p.primary : p.muted, fontSize: 11, textTransform: "capitalize" }}>
                {badge.rarity || (owned ? "earned" : "locked")}
              </SairaText>
            </View>
          )}
          {!compact && badge.rewards?.coins ? (
            <SairaText style={{ color: p.muted, fontSize: 10 }}>
              +{badge.rewards.coins} coins
            </SairaText>
          ) : null}
          {!compact && earnedDate ? (
            <SairaText style={{ color: p.muted, fontSize: 10 }}>Earned {earnedDate}</SairaText>
          ) : progressText && !compact ? (
            <SairaText style={{ color: p.muted, fontSize: 10 }}>Progress {progressText}</SairaText>
          ) : owned && !compact ? (
            <SairaText style={{ color: p.online, fontSize: 10 }}>Goal completed · 100%</SairaText>
          ) : !owned && !compact ? (
            <SairaText style={{ color: p.muted, fontSize: 10 }}>Locked</SairaText>
          ) : null}
          {!compact && (owned || progressText) ? (
            <View style={[s.progressTrack, { backgroundColor: p.line }]}>
              <View style={[s.progressFill, { width: `${owned ? 100 : Math.max(0, Math.min(100, progressPercentage || 0))}%`, backgroundColor: owned ? p.online : p.primary }]} />
            </View>
          ) : null}
          {featured ? (
            <SairaText style={{ color: p.primary, fontSize: 10, fontFamily: fonts.semiBold }}>
              FEATURED
            </SairaText>
          ) : null}
        </View>
      </Pressable>
      {onToggleFeatured ? (
        <Pressable
          onPress={() => onToggleFeatured(badgeId, featured)}
          disabled={updatingFeatured}
          hitSlop={10}
          style={s.featureButton}
          accessibilityRole="button"
          accessibilityLabel={featured ? "Remove featured badge" : "Feature this badge"}
        >
          <Ionicons name={featured ? "star" : "star-outline"} size={17} color={featured ? p.primary : p.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    minHeight: 148,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 10,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  compactCard: { minHeight: 82, padding: 8, alignItems: "stretch", justifyContent: "flex-start" },
  content: { flex: 1, width: "100%", alignItems: "center", justifyContent: "center", gap: 6 },
  compactContent: { flexDirection: "row", alignItems: "center", justifyContent: "flex-start", gap: 10 },
  compactDetails: { flex: 1, minWidth: 0, alignItems: "flex-start", gap: 3 },
  compactName: { fontSize: 12, lineHeight: 16, textAlign: "left" },
  pressed: { opacity: 0.78, transform: [{ scale: 0.98 }] },
  name: { fontFamily: fonts.semiBold, fontSize: 13, lineHeight: 17, textAlign: "center" },
  meta: { flexDirection: "row", alignItems: "center", gap: 5 },
  progressTrack: { width: "82%", height: 4, borderRadius: RADIUS.full, overflow: "hidden", marginTop: 1 },
  progressFill: { height: "100%", borderRadius: RADIUS.full },
  featureButton: { position: "absolute", zIndex: 1, right: 9, top: 9, padding: 3 },
});
