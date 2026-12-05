import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { secondaryFonts } from "../../theme/typography";
import { Text, fonts, usePalette } from "../ui";
import { DANGER, SUCCESS, WARN } from "../settings/settings";
import type { ToastRecord, ToastType } from "./toast.types";

type Props = {
  item: ToastRecord;
  onDismiss: (id: string) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
};

type VariantVisual = {
  accent: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  accessibilityLiveRegion: "polite" | "assertive";
};

function getVariantVisual(
  type: ToastType,
  primary: string,
  isDarkBg: boolean,
): VariantVisual {
  switch (type) {
    case "success":
      return {
        accent: isDarkBg ? "#4ADE80" : SUCCESS,
        icon: "checkmark-circle",
        accessibilityLiveRegion: "polite",
      };
    case "error":
      return {
        accent: isDarkBg ? "#F87171" : DANGER,
        icon: "alert-circle",
        accessibilityLiveRegion: "assertive",
      };
    case "warning":
      return {
        accent: isDarkBg ? "#FBBF24" : WARN,
        icon: "warning",
        accessibilityLiveRegion: "polite",
      };
    case "loading":
      return {
        accent: primary,
        icon: "sync-outline",
        accessibilityLiveRegion: "polite",
      };
    case "info":
    default:
      return {
        accent: primary,
        icon: "information-circle",
        accessibilityLiveRegion: "polite",
      };
  }
}

export function ToastItem({ item, onDismiss, onPause, onResume }: Props) {
  const p = usePalette();
  const visual = getVariantVisual(item.type, p.primary, p.isDarkBg);
  const fromY = item.position === "bottom" ? 18 : -18;

  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(fromY)).current;
  const scale = useRef(new Animated.Value(0.96)).current;
  const progress = useRef(new Animated.Value(1)).current;
  const progressAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  // Smooth entrance / exit animation
  useEffect(() => {
    if (item.exiting) {
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: item.position === "bottom" ? 12 : -12,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 0.94,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
      return;
    }

    opacity.setValue(0);
    translateY.setValue(fromY);
    scale.setValue(0.96);

    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [item.exiting, item.position, fromY, opacity, translateY, scale]);

  // Countdown progress bar animation
  useEffect(() => {
    if (
      item.exiting ||
      !Number.isFinite(item.duration) ||
      item.duration <= 0
    ) {
      return;
    }

    if (item.pausedAt) {
      progressAnimRef.current?.stop();
      return;
    }

    const total = Math.max(item.duration, 1);
    const remaining = Math.max(0, Math.min(item.remainingTime, total));
    progress.setValue(remaining / total);

    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: remaining,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    progressAnimRef.current = anim;
    anim.start();

    return () => {
      anim.stop();
    };
  }, [
    item.id,
    item.updatedAt,
    item.duration,
    item.remainingTime,
    item.pausedAt,
    item.exiting,
    progress,
  ]);

  const actionsList = item.action
    ? Array.isArray(item.action)
      ? item.action
      : [item.action]
    : [];

  const showProgress =
    Number.isFinite(item.duration) && item.duration > 0 && !item.exiting;

  const progressWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  return (
    <Animated.View
      accessibilityRole={item.type === "error" || item.type === "warning" ? "alert" : undefined}
      accessibilityLiveRegion={visual.accessibilityLiveRegion}
      style={[
        st.card,
        {
          backgroundColor: p.card,
          borderColor: p.line,
          borderLeftColor: visual.accent,
          opacity,
          transform: [{ translateY }, { scale }],
        },
        cardShadow(p.isDarkBg),
      ]}
    >
      <Pressable
        onPressIn={() => onPause(item.id)}
        onPressOut={() => onResume(item.id)}
        style={st.inner}
      >
        <View
          style={[
            st.iconBox,
            {
              backgroundColor: alpha(visual.accent, p.isDarkBg ? 0.2 : 0.13),
              borderColor: alpha(visual.accent, p.isDarkBg ? 0.36 : 0.26),
            },
          ]}
        >
          {item.type === "loading" ? (
            <ActivityIndicator size="small" color={visual.accent} />
          ) : (
            <Ionicons name={visual.icon} size={18} color={visual.accent} />
          )}
        </View>

        <View style={st.body}>
          {item.title ? (
            <SairaText style={[st.title, { color: p.text }]} numberOfLines={1}>
              {item.title}
            </SairaText>
          ) : null}

          {item.message ? (
            <SairaText
              style={[
                st.message,
                {
                  color: item.title ? p.text2 : p.text,
                  fontFamily: item.title ? secondaryFonts.regular : secondaryFonts.medium,
                },
              ]}
              numberOfLines={3}
            >
              {item.message}
            </SairaText>
          ) : null}

          {actionsList.length > 0 ? (
            <View style={st.actionsRow}>
              {actionsList.map((act, idx) => {
                const isPrimary = act.primary !== false;
                return (
                  <Pressable
                    key={`${act.label}-${idx}`}
                    onPress={() => {
                      act.onPress();
                      if (act.autoDismiss !== false) {
                        onDismiss(item.id);
                      }
                    }}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={act.label}
                    style={({ pressed }) => [
                      st.actionBtn,
                      {
                        backgroundColor: isPrimary
                          ? p.primary
                          : p.surface,
                        borderColor: isPrimary ? p.primary : p.line,
                      },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <SairaText
                      style={[
                        st.actionTxt,
                        { color: isPrimary ? p.onPrimary : p.text },
                      ]}
                    >
                      {act.label}
                    </SairaText>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>

        {item.dismissible ? (
          <Pressable
            onPress={() => onDismiss(item.id)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Dismiss notification"
            style={({ pressed }) => [
              st.closeBtn,
              pressed && { backgroundColor: p.surface, opacity: 0.75 },
            ]}
          >
            <Ionicons name="close" size={16} color={p.muted} />
          </Pressable>
        ) : null}
      </Pressable>

      {showProgress ? (
        <View
          style={[st.progressTrack, { backgroundColor: alpha(p.line, 0.5) }]}
          pointerEvents="none"
        >
          <Animated.View
            style={[
              st.progressFill,
              {
                width: progressWidth,
                backgroundColor: alpha(visual.accent, 0.85),
              },
            ]}
          />
        </View>
      ) : null}
    </Animated.View>
  );
}

const cardShadow = (isDark: boolean) =>
  Platform.select({
    ios: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0.36 : 0.14,
      shadowRadius: 16,
    },
    default: {
      elevation: 8,
    },
  });

const st = StyleSheet.create({
  card: {
    width: "100%",
    maxWidth: 440,
    alignSelf: "center",
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderLeftWidth: 4,
    overflow: "hidden",
  },
  inner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingTop: 1,
  },
  title: {
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
    lineHeight: 18,
    includeFontPadding: false,
  },
  message: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  actionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 7,
  },
  actionBtn: {
    minHeight: 30,
    paddingHorizontal: 11,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionTxt: {
    fontFamily: fonts.medium,
    fontSize: 12,
    includeFontPadding: false,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    marginRight: -3,
    marginTop: -2,
  },
  progressTrack: {
    height: 2.5,
    width: "100%",
  },
  progressFill: {
    height: "100%",
  },
});
