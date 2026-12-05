import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useMemo, useRef, useState } from "react";
import { LayoutChangeEvent, PanResponder, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { Text, fonts, usePalette } from "../ui";

type Props = {
  value: number;
  disabled?: boolean;
  onChange: (next: number) => void;
  onChangeComplete?: (finalValue: number) => void;
};

const clampVol = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

export function NotificationVolumeSlider({
  value,
  disabled = false,
  onChange,
  onChangeComplete,
}: Props) {
  const p = usePalette();
  const [trackWidth, setTrackWidth] = useState(0);
  const trackWidthRef = useRef(0);
  const startValueRef = useRef(value);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  const pct = clampVol(value);

  const valueFromDelta = (dx: number) => {
    const w = trackWidthRef.current;
    if (w <= 0) return latestValueRef.current;
    return clampVol(startValueRef.current + (dx / w) * 100);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabled,
        onMoveShouldSetPanResponder: () => !disabled,
        onPanResponderGrant: () => {
          startValueRef.current = latestValueRef.current;
        },
        onPanResponderMove: (_evt, gestureState) => {
          if (disabled) return;
          const next = valueFromDelta(gestureState.dx);
          onChange(next);
        },
        onPanResponderRelease: (_evt, gestureState) => {
          if (disabled) return;
          const next = valueFromDelta(gestureState.dx);
          onChange(next);
          onChangeComplete?.(next);
        },
        onPanResponderTerminate: () => {
          if (disabled) return;
          onChangeComplete?.(latestValueRef.current);
        },
      }),
    [disabled, onChange, onChangeComplete],
  );

  const onTrackLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    trackWidthRef.current = w;
    setTrackWidth(w);
  };

  const stepBy = (delta: number) => {
    if (disabled) return;
    const next = clampVol(pct + delta);
    onChange(next);
    onChangeComplete?.(next);
  };

  const thumbSize = 22;
  const thumbLeft =
    trackWidth > 0
      ? Math.max(
          0,
          Math.min(trackWidth - thumbSize, (pct / 100) * (trackWidth - thumbSize)),
        )
      : 0;

  return (
    <View style={[st.wrap, disabled && { opacity: 0.45 }]}>
      <View style={st.headerRow}>
        <SairaText style={[st.label, { color: p.text2 }]}>Volume level</SairaText>
        <View
          style={[
            st.badge,
            { backgroundColor: alpha(p.primary, 0.12) },
          ]}
        >
          <SairaText style={[st.badgeText, { color: p.primary }]}>{pct}%</SairaText>
        </View>
      </View>

      <View style={st.controlRow}>
        <Pressable
          onPress={() => stepBy(-10)}
          disabled={disabled || pct <= 0}
          accessibilityRole="button"
          accessibilityLabel="Decrease volume by 10 percent"
          hitSlop={8}
          style={({ pressed }) => [
            st.stepBtn,
            {
              backgroundColor: p.surface,
              borderColor: p.line,
            },
            pressed && { opacity: 0.7 },
          ]}
        >
          <Ionicons name="remove" size={16} color={p.text} />
        </Pressable>

        <Pressable
          onLayout={onTrackLayout}
          onPress={(e) => {
            if (disabled || trackWidthRef.current <= 0) return;
            const x = e.nativeEvent?.locationX ?? 0;
            const next = clampVol((x / trackWidthRef.current) * 100);
            onChange(next);
            onChangeComplete?.(next);
          }}
          disabled={disabled}
          accessibilityRole="adjustable"
          accessibilityLabel="Notification sound volume"
          accessibilityValue={{ min: 0, max: 100, now: pct }}
          style={st.trackHit}
          {...panResponder.panHandlers}
        >
          <View style={[st.trackBg, { backgroundColor: p.line }]}>
            <View
              style={[
                st.trackFill,
                { width: `${pct}%`, backgroundColor: p.primary },
              ]}
            />
          </View>
          <View
            style={[
              st.thumb,
              {
                left: thumbLeft,
                backgroundColor: p.primary,
                borderColor: p.card,
              },
            ]}
          />
        </Pressable>

        <Pressable
          onPress={() => stepBy(10)}
          disabled={disabled || pct >= 100}
          accessibilityRole="button"
          accessibilityLabel="Increase volume by 10 percent"
          hitSlop={8}
          style={({ pressed }) => [
            st.stepBtn,
            {
              backgroundColor: p.surface,
              borderColor: p.line,
            },
            pressed && { opacity: 0.7 },
          ]}
        >
          <Ionicons name="add" size={16} color={p.text} />
        </Pressable>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: {
    gap: 10,
    paddingTop: 2,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 12,
    includeFontPadding: false,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  badgeText: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  controlRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  trackHit: {
    flex: 1,
    height: 36,
    justifyContent: "center",
  },
  trackBg: {
    height: 6,
    borderRadius: RADIUS.full,
    overflow: "hidden",
  },
  trackFill: {
    height: 6,
    borderRadius: RADIUS.full,
  },
  thumb: {
    position: "absolute",
    width: 22,
    height: 22,
    borderRadius: RADIUS.global,
    borderWidth: 2.5,
    elevation: 3,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
});
