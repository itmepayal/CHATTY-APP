import React, { useEffect, useMemo, useState } from "react";
import {
  StyleSheet,
  View,
  type ImageStyle as RNImageStyle,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Image, type ImageStyle } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { RADIUS } from "../../theme/radius";
import { usePalette } from "../../theme/themes";
import { getStickerImageCandidates } from "../../lib/api/stickers.api";
import { SairaText } from "../ui/SairaText";

export interface StickerImageProps {
  uri?: string | null;
  fallbackUri?: string | null;
  alt?: string;
  size?: number;
  width?: number;
  height?: number;
  borderRadius?: number;
  showLoadingPlaceholder?: boolean;
  fallbackLabel?: string;
  transparentBackground?: boolean;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
}

export function StickerImage({
  uri,
  fallbackUri,
  alt = "Sticker",
  size,
  width,
  height,
  borderRadius = RADIUS.global,
  showLoadingPlaceholder = true,
  fallbackLabel,
  transparentBackground = false,
  style,
  imageStyle,
}: StickerImageProps) {
  const p = usePalette();
  const resolvedWidth = width ?? size;
  const resolvedHeight = height ?? size ?? resolvedWidth;

  const candidates = useMemo(
    () => getStickerImageCandidates(uri, fallbackUri),
    [uri, fallbackUri],
  );
  const candidatesKey = candidates.join("|");

  const [candidateIndex, setCandidateIndex] = useState(0);
  const [loading, setLoading] = useState(candidates.length > 0);
  const [failed, setFailed] = useState(candidates.length === 0);

  useEffect(() => {
    setCandidateIndex(0);
    setLoading(candidates.length > 0);
    setFailed(candidates.length === 0);
    // Reset when resolved candidate list changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatesKey]);

  const currentUri = candidates[candidateIndex] || "";

  const boxDimensionStyle: ViewStyle = {
    ...(resolvedWidth !== undefined ? { width: resolvedWidth } : {}),
    ...(resolvedHeight !== undefined ? { height: resolvedHeight } : {}),
    borderRadius,
  };

  const imgDimensionStyle: ImageStyle = {
    width: resolvedWidth ?? "100%",
    height: resolvedHeight ?? "100%",
  };

  if (!currentUri || failed) {
    const iconSize =
      typeof resolvedWidth === "number" && resolvedWidth > 0
        ? Math.max(16, Math.min(34, Math.round(resolvedWidth * 0.38)))
        : 24;
    const showLabel =
      Boolean(fallbackLabel) &&
      typeof resolvedWidth === "number" &&
      resolvedWidth >= 72;

    return (
      <View
        style={[
          s.fallbackWrap,
          boxDimensionStyle,
          { backgroundColor: p.surface, borderColor: p.line },
          style,
        ]}
        accessibilityLabel={alt}
      >
        <Ionicons name="happy-outline" size={iconSize} color={p.primary} />
        {showLabel ? (
          <SairaText
            numberOfLines={1}
            style={[s.fallbackText, { color: p.muted }]}
          >
            {fallbackLabel}
          </SairaText>
        ) : null}
      </View>
    );
  }

  return (
    <View
      style={[
        s.container,
        boxDimensionStyle,
        !transparentBackground && loading
          ? { backgroundColor: p.surface }
          : undefined,
        style,
      ]}
    >
      <Image
        source={{ uri: currentUri }}
        style={[
          s.image as RNImageStyle,
          imgDimensionStyle,
          imageStyle,
        ]}
        contentFit="contain"
        cachePolicy="memory-disk"
        transition={120}
        accessibilityLabel={alt}
        onLoadStart={() => {
          setLoading(true);
        }}
        onLoad={() => {
          setLoading(false);
          setFailed(false);
        }}
        onError={() => {
          if (candidateIndex + 1 < candidates.length) {
            setCandidateIndex((prev) => prev + 1);
            return;
          }
          setLoading(false);
          setFailed(true);
        }}
      />

      {showLoadingPlaceholder && loading ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFillObject,
            s.skeleton,
            { backgroundColor: p.surface, borderRadius },
          ]}
        >
          <Ionicons
            name="sparkles-outline"
            size={
              typeof resolvedWidth === "number" && resolvedWidth > 0
                ? Math.max(14, Math.min(24, Math.round(resolvedWidth * 0.28)))
                : 18
            }
            color={p.muted}
          />
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  image: {
    width: "100%",
    height: "100%",
  },
  skeleton: {
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackWrap: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
    gap: 4,
    overflow: "hidden",
  },
  fallbackText: {
    fontSize: 10.5,
    textAlign: "center",
  },
});

export default StickerImage;
