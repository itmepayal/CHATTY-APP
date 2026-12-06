import React, { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Circle, Path, Polygon } from "react-native-svg";
import type { BadgeItem } from "../../lib/api/badges.api";
import { BASE_URL } from "../../lib/api/client";
import { alpha } from "../../theme/theme";
import { RADIUS } from "../../theme/radius";
import { usePalette } from "../ui";

const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");

const resolveArtworkUrl = (raw?: string): string => {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) return `${ORIGIN}${trimmed}`;
  return "";
};

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  Award: "ribbon-outline",
  Trophy: "trophy-outline",
  Star: "star-outline",
  Shield: "shield-checkmark-outline",
  ShieldCheck: "shield-checkmark-outline",
  Sparkles: "sparkles-outline",
  Flame: "flame-outline",
  Zap: "flash-outline",
  MessageCircle: "chatbubble-outline",
  MessageSquare: "chatbox-ellipses-outline",
  Users: "people-outline",
  UserPlus: "person-add-outline",
  Building2: "business-outline",
  Gift: "gift-outline",
  Smile: "happy-outline",
  Compass: "compass-outline",
  Crown: "ribbon-outline",
};

// Native counterpart to the Web IllustratedBadge visual language: jewel-toned
// metal rim, dark inset, category emblem, and a ribbon. Artwork remains driven
// by the API's icon/color/imageUrl fields so admin-created badges render too.
const SHAPES: Record<string, "coin" | "shield" | "star"> = {
  first_message: "coin",
  chat_enthusiast: "shield",
  chat_master: "star",
  social_butterfly: "star",
  group_creator: "shield",
  community_builder: "shield",
  story_creator: "star",
  streak_master: "star",
  generous_heart: "coin",
  sticker_collector: "coin",
  early_adopter: "shield",
  verified_official: "shield",
  vip_member: "star",
};

export const BadgeArtwork = React.memo(function BadgeArtwork({
  badge,
  size = 56,
  muted = false,
}: {
  badge?: Partial<BadgeItem> | null;
  size?: number;
  muted?: boolean;
}) {
  const p = usePalette();
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const imageUrl = resolveArtworkUrl(badge?.imageUrl);
  const color = muted ? p.muted : badge?.color || p.primary;
  const icon = ICONS[String(badge?.icon || "Award")] || "ribbon-outline";
  const shape = SHAPES[String(badge?.slug || "").toLowerCase()] || "coin";

  return (
    <View
      style={[
        s.wrap,
        {
          width: size,
          height: size,
          borderRadius: RADIUS.global,
          backgroundColor: p.surface,
          borderColor: alpha(color, 0.72),
          opacity: muted ? 0.55 : 1,
          overflow: "hidden",
        },
      ]}
    >
      {imageUrl && failedImageUrl !== imageUrl ? (
        <Image
          source={{ uri: imageUrl }}
          style={{ width: size * 0.68, height: size * 0.68 }}
          resizeMode="contain"
          onError={() => setFailedImageUrl(imageUrl)}
        />
      ) : (
        <>
          <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
            <Circle cx="50" cy="47" r="43" fill={alpha(color, 0.24)} stroke={color} strokeWidth="4" />
            <Circle cx="50" cy="47" r="35" fill={p.card} stroke={alpha(color, 0.8)} strokeWidth="2" />
            {shape === "shield" ? (
              <Polygon points="50,16 77,29 74,61 50,78 26,61 23,29" fill="none" stroke={alpha(color, 0.6)} strokeWidth="2" />
            ) : shape === "star" ? (
              <Path d="M50 13 59 34 82 35 64 50 70 73 50 60 30 73 36 50 18 35 41 34Z" fill="none" stroke={alpha(color, 0.65)} strokeWidth="2" />
            ) : (
              <Circle cx="50" cy="47" r="28" fill="none" stroke={alpha(color, 0.55)} strokeWidth="2" strokeDasharray="3 3" />
            )}
            <Path d="M34 72 28 98 43 90 50 99 56 74M66 72 72 98 57 90 50 99" fill={alpha(color, 0.75)} stroke={color} strokeWidth="1.5" />
          </Svg>
          <Ionicons name={icon} size={size * 0.4} color={color} />
        </>
      )}
      {muted ? (
        <View style={[s.lockMark, { backgroundColor: p.text, borderColor: p.card }]}>
          <Ionicons name="lock-closed" size={Math.max(10, size * 0.18)} color={p.card} />
        </View>
      ) : null}
    </View>
  );
});

const s = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  lockMark: {
    position: "absolute",
    right: 1,
    bottom: 1,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
});
