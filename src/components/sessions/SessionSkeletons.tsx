import { RADIUS } from "../../theme/radius";
import React, { useEffect, useRef } from "react";
import { Animated, View } from "react-native";
import { UiPalette, usePalette } from "../ui";
import { alpha } from "../../theme/theme";

export function SkeletonCard({ p }: { p: UiPalette }) {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const bar = (w: number | string, h = 10) => (
    <View
      style={{
        width: w as any,
        height: h,
        borderRadius: RADIUS.full,
        backgroundColor: alpha(p.muted, 0.18),
      }}
    />
  );

  return (
    <Animated.View
      style={{
        opacity: pulse,
        padding: 15,
        gap: 12,
        borderRadius: RADIUS.global,
        borderWidth: 1,
        borderColor: p.line,
        backgroundColor: p.card,
      }}
    >
      <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
        <View
          style={{
            width: 46,
            height: 46,
            borderRadius: RADIUS.global,
            backgroundColor: alpha(p.muted, 0.18),
          }}
        />
        <View style={{ flex: 1, gap: 8 }}>
          {bar("58%", 13)}
          {bar("36%", 10)}
        </View>
      </View>
      <View style={{ gap: 8, paddingTop: 4 }}>
        {bar("72%", 10)}
        {bar("54%", 10)}
      </View>
    </Animated.View>
  );
}

export function SessionsSkeletonList() {
  const p = usePalette();
  return (
    <View style={{ gap: 12 }}>
      <SkeletonCard p={p} />
      <SkeletonCard p={p} />
      <SkeletonCard p={p} />
    </View>
  );
}
