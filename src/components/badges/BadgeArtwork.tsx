import React, { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { BadgeItem } from "../../lib/api/badges.api";
import { usePalette } from "../ui";

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  Award: "ribbon-outline",
  Trophy: "trophy-outline",
  Star: "star-outline",
  Shield: "shield-checkmark-outline",
  Sparkles: "sparkles-outline",
  Flame: "flame-outline",
  Zap: "flash-outline",
  MessageCircle: "chatbubble-outline",
  Users: "people-outline",
  Gift: "gift-outline",
};

export function BadgeArtwork({ badge, size = 56, muted = false }: { badge?: Partial<BadgeItem> | null; size?: number; muted?: boolean }) {
  const p = usePalette();
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const imageUrl = typeof badge?.imageUrl === "string" ? badge.imageUrl : "";
  const color = muted ? p.muted : badge?.color || p.primary;
  const icon = ICONS[String(badge?.icon || "Award")] || "ribbon-outline";
  return (
    <View style={[s.wrap, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: `${color}18`, borderColor: `${color}44`, opacity: muted ? 0.55 : 1 }]}>
      {/^https?:\/\//i.test(imageUrl) && failedImageUrl !== imageUrl ? (
        <Image source={{ uri: imageUrl }} style={{ width: size * 0.68, height: size * 0.68 }} resizeMode="contain" onError={() => setFailedImageUrl(imageUrl)} />
      ) : (
        <Ionicons name={icon} size={size * 0.48} color={color} />
      )}
    </View>
  );
}

const s = StyleSheet.create({ wrap: { alignItems: "center", justifyContent: "center", borderWidth: 1 } });
