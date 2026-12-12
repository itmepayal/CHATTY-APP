import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { RADIUS } from "../../theme/radius";
import { useChatTokens } from "./chatTokens";

export const CHAT_ICON_SIZE = { small: 14, medium: 19, large: 22 } as const;
export const CHAT_ICON_BUTTON_SIZE = { toolbar: 44, composer: 40, primary: 44 } as const;

type Props = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  delayLongPress?: number;
  size?: "toolbar" | "composer" | "primary";
  iconSize?: number;
  active?: boolean;
  disabled?: boolean;
  loading?: boolean;
  variant?: "neutral" | "primary" | "solid" | "danger" | "quiet";
  style?: ViewStyle;
};

export function ChatIconButton({
  icon,
  label,
  onPress,
  onLongPress,
  delayLongPress,
  size = "toolbar",
  iconSize = CHAT_ICON_SIZE.medium,
  active = false,
  disabled = false,
  loading = false,
  variant = "neutral",
  style,
}: Props) {
  const tokens = useChatTokens();
  const solid = variant === "solid";
  const quiet = variant === "quiet";
  const primary = variant === "primary" || solid || active;
  const color = disabled
    ? tokens.muted
    : variant === "danger"
      ? tokens.danger
      : solid
        ? tokens.onPrimary
        : primary
          ? tokens.primary
          : tokens.textSecondary;
  const background = quiet
    ? "transparent"
    : disabled && solid
    ? alpha(tokens.muted, 0.2)
    : solid
    ? tokens.primary
    : primary
    ? alpha(tokens.primary, 0.14)
    : variant === "danger"
      ? alpha(tokens.danger, 0.12)
      : tokens.composerInputBg;
  const border = quiet
    ? "transparent"
    : disabled && solid
    ? alpha(tokens.muted, 0.2)
    : solid
    ? tokens.primary
    : primary
    ? alpha(tokens.primary, 0.28)
    : variant === "danger"
      ? alpha(tokens.danger, 0.24)
      : tokens.divider;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={delayLongPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, selected: active, busy: loading }}
      hitSlop={2}
      style={({ pressed }) => [
        styles.button,
        { width: CHAT_ICON_BUTTON_SIZE[size], height: CHAT_ICON_BUTTON_SIZE[size], backgroundColor: background, borderColor: border },
        disabled && styles.disabled,
        pressed && !disabled && !loading && {
          backgroundColor: quiet ? alpha(tokens.text, 0.08) : solid ? alpha(tokens.primary, 0.82) : alpha(color, 0.14),
          transform: [{ scale: 0.96 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={solid ? tokens.onPrimary : color} />
      ) : (
        <Ionicons name={icon} size={iconSize} color={disabled ? tokens.muted : color} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexShrink: 0,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.56 },
});
