import React, { useState } from "react";
import { Image } from "expo-image";
import type { ImageStyle, StyleProp, TextStyle } from "react-native";
import { SairaText } from "../ui/SairaText";

export function GiftArtwork({
  sourceUri,
  style,
  fallbackStyle,
  fallback = "🎁",
}: {
  sourceUri?: string;
  style: StyleProp<ImageStyle>;
  fallbackStyle?: StyleProp<TextStyle>;
  fallback?: string;
}) {
  const [failedUri, setFailedUri] = useState<string | null>(null);

  if (!sourceUri || failedUri === sourceUri) {
    return <SairaText style={fallbackStyle}>{fallback}</SairaText>;
  }

  return (
    <Image
      source={{ uri: sourceUri }}
      style={style}
      contentFit="contain"
      cachePolicy="memory-disk"
      accessibilityLabel="Gift artwork"
      onError={() => setFailedUri(sourceUri)}
    />
  );
}
