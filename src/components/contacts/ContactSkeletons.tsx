import { RADIUS } from "../../theme/radius";
import React, { useEffect, useMemo } from "react";
import { Animated, View } from "react-native";
import { alpha } from "../../theme/theme";
import { UiPalette, usePalette } from "../ui";
import { SettingsGroup } from "../settings/settings";

function ContactSkeletonRow({
  p,
  compact = false,
}: {
  p: UiPalette;
  compact?: boolean;
}) {
  const pulse = useMemo(() => new Animated.Value(0.45), []);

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

  const bar = (w: number | string, h = 11) => (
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
        alignItems: "center",
        paddingHorizontal: compact ? 0 : 16,
        paddingVertical: 12,
        gap: 12,
      }}
    >
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: RADIUS.global,
          backgroundColor: alpha(p.muted, 0.2),
        }}
      />
      <View style={{ flex: 1, gap: 8 }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          {bar("48%", 13)}
          {bar(36, 10)}
        </View>
        {bar("76%", 11)}
      </View>
    </Animated.View>
  );
}

export function ChatListSkeletons({ count = 6 }: { count?: number }) {
  const p = usePalette();
  return (
    <View style={{ paddingTop: 6 }}>
      {Array.from({ length: count }).map((_, idx) => (
        <ContactSkeletonRow key={idx} p={p} />
      ))}
    </View>
  );
}

export function RequestCardSkeletons({ count = 4 }: { count?: number }) {
  const p = usePalette();
  return (
    <View style={{ gap: 10 }}>
      {Array.from({ length: count }).map((_, idx) => (
        <SettingsGroup key={idx} compact>
          <ContactSkeletonRow p={p} compact />
        </SettingsGroup>
      ))}
    </View>
  );
}
