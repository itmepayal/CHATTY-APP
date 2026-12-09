import React, { useMemo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { RADIUS } from "../../theme/radius";

export interface DeviceLinkErrorStateProps {
  variant: "denied" | "expired" | "revoked" | "error";
  message?: string | null;
  retrying?: boolean;
  onRetry?: () => void;
  onBackToLogin: () => void;
}

export function DeviceLinkErrorState({
  variant,
  message,
  retrying = false,
  onRetry,
  onBackToLogin,
}: DeviceLinkErrorStateProps) {
  const p = usePalette();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);

  const isDenied = variant === "denied";
  const isRevoked = variant === "revoked";
  const isExpired = variant === "expired";
  const accent = isExpired ? colors.warning : p.danger;
  const iconName = isDenied || isRevoked
    ? "shield-outline"
    : isExpired
      ? "time-outline"
      : "alert-circle-outline";

  const title = isRevoked
    ? "Device removed from trusted list"
    : isDenied
      ? "Request was denied"
      : isExpired
        ? "Approval timed out"
        : "Could not approve this device";

  const description =
    message ||
    (isRevoked
      ? "This device was removed from your trusted devices. Sign back in to continue."
      : isDenied
        ? "Your other device blocked this login attempt. Sign back in or check your trusted devices."
        : isExpired
          ? "No response arrived within 5 minutes. You can send a new approval request."
          : "Something went wrong while checking approval on this phone. Please try again.");

  return (
    <View style={styles.wrap} accessibilityRole="alert">
      <View
        style={[
          styles.iconRing,
          { backgroundColor: alpha(accent, 0.14) },
        ]}
      >
        <Ionicons name={iconName} size={34} color={accent} />
      </View>

      <View style={styles.textWrap}>
        <SairaText style={styles.title}>{title}</SairaText>
        <SairaText style={styles.subtitle}>{description}</SairaText>
      </View>

      <View style={styles.btnStack}>
        {!isDenied && !isRevoked && onRetry ? (
          <Pressable
            onPress={onRetry}
            disabled={retrying}
            accessibilityRole="button"
            accessibilityLabel="Try again"
            style={({ pressed }) => [
              styles.primaryBtn,
              pressed && styles.pressed,
              retrying && styles.disabled,
            ]}
          >
            {retrying ? (
              <ActivityIndicator size="small" color={colors.surface} />
            ) : (
              <Ionicons name="refresh-outline" size={18} color={colors.surface} />
            )}
            <SairaText style={styles.primaryBtnText}>
              {retrying ? "Sending..." : "Try again"}
            </SairaText>
          </Pressable>
        ) : null}

        <Pressable
          onPress={onBackToLogin}
          accessibilityRole="button"
          accessibilityLabel="Back to login"
          style={({ pressed }) => [
            isDenied || isRevoked ? styles.primaryBtn : styles.secondaryBtn,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name="log-out-outline"
            size={18}
            color={isDenied || isRevoked ? colors.surface : p.text}
          />
          <SairaText
            style={
              isDenied || isRevoked
                ? styles.primaryBtnText
                : styles.secondaryBtnText
            }
          >
            Back to login
          </SairaText>
        </Pressable>
      </View>
    </View>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
    wrap: {
      alignItems: "center",
      paddingVertical: 10,
      gap: 16,
    },
    iconRing: {
      width: 66,
      height: 66,
      borderRadius: RADIUS.full,
      alignItems: "center",
      justifyContent: "center",
    },
    textWrap: {
      alignItems: "center",
      gap: 6,
    },
    title: {
      fontFamily: fonts.bold,
      fontSize: 19,
      color: p.text,
      textAlign: "center",
    },
    subtitle: {
      fontFamily: fonts.regular,
      fontSize: 13.5,
      color: p.text2,
      textAlign: "center",
      lineHeight: 20,
    },
    btnStack: {
      width: "100%",
      gap: 10,
      paddingTop: 4,
    },
    primaryBtn: {
      minHeight: 46,
      borderRadius: RADIUS.md,
      backgroundColor: p.primary,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    primaryBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.surface,
    },
    secondaryBtn: {
      minHeight: 44,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.card,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    secondaryBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.text,
    },
    pressed: {
      opacity: 0.85,
    },
    disabled: {
      opacity: 0.6,
    },
  });
