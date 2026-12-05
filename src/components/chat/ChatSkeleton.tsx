import { RADIUS } from "../../theme/radius";
import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { useChatTokens } from "./chatTokens";

const SAMPLE_WIDTHS: Array<{ right: boolean; w: `${number}%`; h: number }> = [
  { right: true, w: "58%", h: 40 },
  { right: false, w: "68%", h: 52 },
  { right: false, w: "44%", h: 36 },
  { right: true, w: "72%", h: 56 },
  { right: true, w: "40%", h: 36 },
  { right: false, w: "62%", h: 48 },
];

export function ChatConversationSkeleton() {
  const tokens = useChatTokens();
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.9,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 750,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={s.wrap} accessibilityLabel="Loading conversation">
      {SAMPLE_WIDTHS.map((item, idx) => (
        <View
          key={idx}
          style={[s.row, item.right ? s.rowRight : s.rowLeft]}
        >
          <Animated.View
            style={[
              s.bubble,
              {
                width: item.w,
                height: item.h,
                opacity: pulse,
                backgroundColor: item.right
                  ? tokens.skeletonHighlight
                  : tokens.skeletonBase,
              },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 20,
    justifyContent: "flex-end",
    gap: 10,
  },
  row: {
    flexDirection: "row",
  },
  rowRight: {
    justifyContent: "flex-end",
  },
  rowLeft: {
    justifyContent: "flex-start",
  },
  bubble: {
    borderRadius: RADIUS.global,
  },
});
