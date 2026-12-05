import { RADIUS } from "../../theme/radius";
import React, { useEffect, useRef } from "react";
import { Animated, View } from "react-native";
import { UiPalette, radius, usePalette } from "../ui";
import { alpha } from "../../theme/theme";

function NotificationSkeletonCard({ p }: { p: UiPalette }) {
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
        flexDirection: "row",
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 14,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: p.line,
        backgroundColor: p.card,
      }}
    >
      <View
        style={{
          width: 42,
          height: 42,
          borderRadius: RADIUS.global,
          backgroundColor: alpha(p.muted, 0.18),
        }}
      />
      <View style={{ flex: 1, gap: 8 }}>
        {bar("65%", 13)}
        {bar("90%", 10)}
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 2 }}>
          {bar(62, 16)}
          {bar(48, 12)}
        </View>
      </View>
    </Animated.View>
  );
}

export function NotificationSkeletons() {
  const p = usePalette();
  return (
    <View style={{ gap: 10 }}>
      <NotificationSkeletonCard p={p} />
      <NotificationSkeletonCard p={p} />
      <NotificationSkeletonCard p={p} />
      <NotificationSkeletonCard p={p} />
    </View>
  );
}
