import React, { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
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

export function BadgeArtwork({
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

  return (
    <View
      style={[
        s.wrap,
        {
          width: size,
          height: size,
          borderRadius: RADIUS.global,
          backgroundColor: alpha(color, 0.12),
          borderColor: alpha(color, 0.32),
          opacity: muted ? 0.55 : 1,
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
        <Ionicons name={icon} size={size * 0.48} color={color} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
});
