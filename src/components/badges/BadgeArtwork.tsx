import React, { useId, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import type { BadgeItem } from "../../lib/api/badges.api";
import { BASE_URL } from "../../lib/api/client";
import { alpha } from "../../theme/theme";
import { RADIUS } from "../../theme/radius";
import { usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { getBadgeArtwork } from "./badgeArtworkRegistry";

const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");

const LOCALHOST_ASSET_RE =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(\/.*)?$/i;

const resolveArtworkUrl = (raw?: string): string => {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const localMatch = trimmed.match(LOCALHOST_ASSET_RE);
  if (localMatch && ORIGIN) {
    const cleanPath = localMatch[1] || "/";
    return `${ORIGIN}${cleanPath.startsWith("/") ? "" : "/"}${cleanPath}`;
  }
  if (/^(https?:|file:|content:|data:)/i.test(trimmed)) return trimmed;
  return `${ORIGIN}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
};

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  Award: "ribbon-outline",
  Trophy: "trophy-outline",
  Star: "star-outline",
  Medal: "medal-outline",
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
  Heart: "heart-outline",
  Target: "locate-outline",
  Rocket: "rocket-outline",
  Camera: "camera-outline",
  Image: "image-outline",
  Gem: "diamond-outline",
  Phone: "call-outline",
  PhoneCall: "call-outline",
  Video: "videocam-outline",
  Headphones: "headset-outline",
  Moon: "moon-outline",
  KeyRound: "key-outline",
  BadgeCheck: "checkmark-done-circle-outline",
  Calendar: "calendar-outline",
  Eye: "eye-outline",
  Lock: "lock-closed-outline",
  UserCheck: "person-circle-outline",
  CheckCircle2: "checkmark-circle-outline",
  PartyPopper: "sparkles-outline",
};

export const BadgeArtwork = React.memo(function BadgeArtwork({
  badge,
  size = 56,
  muted = false,
  isFeatured = false,
  inProgress = false,
}: {
  badge?: Partial<BadgeItem> | null;
  size?: number;
  muted?: boolean;
  isFeatured?: boolean;
  inProgress?: boolean;
}) {
  const p = usePalette();
  const rawUid = useId();
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);

  const imageUrl = resolveArtworkUrl(badge?.imageUrl);
  const { spec, hasDedicated } = getBadgeArtwork(badge?.slug);
  const colors = spec.colors;
  const customIconName = !hasDedicated && badge?.icon ? badge.icon : null;
  const icon = ICONS[String(customIconName || "Award")] || "ribbon-outline";
  const accentColor = muted ? p.muted : badge?.color || colors.outer[0];
  const uidSafe = rawUid.replace(/[^a-zA-Z0-9_-]/g, "");
  const idPrefix = `rn-bdg-${spec.slug}-${uidSafe}`;
  const starSize = Math.max(16, Math.round(size * 0.34));

  return (
    <View style={[s.outerWrap, { width: size, height: size }]}>
      {imageUrl && failedImageUrl !== imageUrl ? (
        <View
          style={[
            s.customWrap,
            {
              width: size,
              height: size,
              borderRadius: RADIUS.global,
              backgroundColor: p.surface,
              borderColor: muted ? p.line : accentColor,
              opacity: muted ? 0.6 : 1,
            },
          ]}
        >
          <Image
            source={{ uri: imageUrl }}
            style={{ width: size * 0.78, height: size * 0.78 }}
            resizeMode="contain"
            onError={() => setFailedImageUrl(imageUrl)}
          />
        </View>
      ) : customIconName ? (
        <View
          style={[
            s.customWrap,
            {
              width: size,
              height: size,
              borderRadius: RADIUS.global,
              backgroundColor: muted ? p.surface : alpha(accentColor, 0.16),
              borderColor: muted ? p.line : accentColor,
              opacity: muted ? 0.65 : 1,
            },
          ]}
        >
          <Ionicons name={icon} size={Math.round(size * 0.48)} color={accentColor} />
        </View>
      ) : (
        <View
          style={[
            s.svgWrap,
            {
              width: size,
              height: size,
              opacity: muted ? 0.68 : inProgress ? 0.92 : 1,
            },
          ]}
        >
          <Svg width={size} height={size} viewBox="0 0 100 100">
            <Defs>
              <LinearGradient
                id={`${idPrefix}-outer`}
                x1="10"
                y1="6"
                x2="90"
                y2="94"
                gradientUnits="userSpaceOnUse"
              >
                <Stop offset="0%" stopColor={muted ? "#64748b" : colors.outer[0]} />
                <Stop offset="50%" stopColor={muted ? "#475569" : colors.outer[1]} />
                <Stop
                  offset="100%"
                  stopColor={muted ? "#334155" : colors.outer[2] || colors.outer[0]}
                />
              </LinearGradient>
              <RadialGradient
                id={`${idPrefix}-inner`}
                cx="50"
                cy="46"
                r="40"
                gradientUnits="userSpaceOnUse"
              >
                <Stop offset="0%" stopColor={muted ? "#1e293b" : colors.inner[0]} />
                <Stop offset="70%" stopColor={muted ? "#0f172a" : colors.inner[1]} />
                <Stop
                  offset="100%"
                  stopColor={muted ? "#020617" : colors.inner[2] || colors.inner[1]}
                />
              </RadialGradient>
              <LinearGradient
                id={`${idPrefix}-ribbon`}
                x1="30"
                y1="55"
                x2="70"
                y2="95"
                gradientUnits="userSpaceOnUse"
              >
                <Stop offset="0%" stopColor={muted ? "#475569" : colors.ribbon[0]} />
                <Stop
                  offset="100%"
                  stopColor={muted ? "#334155" : colors.ribbon[1] || colors.ribbon[0]}
                />
              </LinearGradient>
            </Defs>

            {spec.renderFrame({
              idPrefix,
              colors: muted
                ? { ...colors, accent: "#94a3b8", dark: "#0f172a" }
                : colors,
            })}

            {spec.renderTexture
              ? spec.renderTexture({
                  idPrefix,
                  colors: muted
                    ? { ...colors, accent: "#64748b", dark: "#0f172a" }
                    : colors,
                })
              : null}

            <G opacity={muted ? 0.35 : inProgress ? 0.9 : 1}>
              {spec.renderEmblem({
                idPrefix,
                colors: muted
                  ? { ...colors, accent: "#94a3b8", dark: "#0f172a" }
                  : colors,
              })}
            </G>

            {!muted ? (
              <Path
                d="M30 20 Q50 12, 70 20"
                stroke={colors.accent}
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeOpacity={0.75}
                fill="none"
              />
            ) : (
              <G x={36} y={31}>
                <Circle cx={14} cy={15} r={16} fill="#020617" fillOpacity={0.75} />
                <Path
                  d="M8 12 V8 C8 4.7 10.7 2 14 2 C17.3 2 20 4.7 20 8 V12"
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth={2.8}
                  strokeLinecap="round"
                />
                <Rect
                  x={5}
                  y={12}
                  width={18}
                  height={14}
                  rx={3.5}
                  fill="#1e293b"
                  stroke="#e2e8f0"
                  strokeWidth={2}
                />
                <Circle cx={14} cy={18} r={2} fill="#e2e8f0" />
                <Polygon points="13,18 15,18 16,22 12,22" fill="#e2e8f0" />
              </G>
            )}
          </Svg>
        </View>
      )}

      {isFeatured && !muted ? (
        <View
          style={[
            s.featuredStar,
            {
              width: starSize,
              height: starSize,
              borderRadius: starSize / 2,
              backgroundColor: "#f59e0b",
              borderColor: p.card,
            },
          ]}
        >
          <SairaText
            style={[
              s.featuredStarText,
              { fontSize: Math.max(9, Math.round(starSize * 0.56)) },
            ]}
          >
            ★
          </SairaText>
        </View>
      ) : null}
    </View>
  );
});

const s = StyleSheet.create({
  outerWrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  customWrap: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    overflow: "hidden",
  },
  svgWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  featuredStar: {
    position: "absolute",
    top: -3,
    right: -3,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
  },
  featuredStarText: {
    color: "#451a03",
    fontWeight: "900",
    lineHeight: 14,
  },
});
