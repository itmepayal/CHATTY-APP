import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { RADIUS } from "../../theme/radius";

function formatCountdown(expiresAt?: string | null, nowMs = Date.now()): string | null {
  if (!expiresAt) return null;
  const remainingMs = new Date(expiresAt).getTime() - nowMs;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "0:00";
  const totalSec = Math.ceil(remainingMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export interface DeviceLinkWaitingScreenProps {
  linkState: "idle" | "requesting" | "pending" | "approving";
  expiresAt?: string | null;
  hasTrustedDevices?: boolean | null;
  trustedDeviceCount?: number | null;
  cancelling?: boolean;
  onCancel: () => void;
}

export function DeviceLinkWaitingScreen({
  linkState,
  expiresAt,
  hasTrustedDevices,
  trustedDeviceCount,
  cancelling = false,
  onCancel,
}: DeviceLinkWaitingScreenProps) {
  const p = usePalette();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!expiresAt || linkState !== "pending") return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt, linkState]);

  const countdown = formatCountdown(expiresAt, nowMs);

  return (
    <View style={styles.wrap}>
      <View style={styles.heroWrap}>
        <View style={styles.heroOuter}>
          <View style={styles.heroInner}>
            <Ionicons name="phone-portrait-outline" size={32} color={p.primary} />
          </View>
        </View>
        <SairaText style={styles.title} accessibilityRole="header">
          Waiting for approval on your other device...
        </SairaText>
        <SairaText style={styles.subtitle}>
          This phone is not yet a trusted device. Approve this login from an existing trusted Chatty device to securely access your encrypted conversations.
        </SairaText>
      </View>

      <View style={styles.statusBanner}>
        <ActivityIndicator size="small" color={p.primary} />
        <SairaText style={styles.statusText}>
          {linkState === "approving"
            ? "Approved! Finishing setup on this phone..."
            : linkState === "requesting" || linkState === "idle"
              ? "Sending request to your other device..."
              : hasTrustedDevices === false || trustedDeviceCount === 0
                ? "No other active device found right now."
                : "Open Chatty on your other device and tap Yes, approve."}
        </SairaText>
        {linkState === "pending" && countdown ? (
          <View style={styles.countdownBadge}>
            <Ionicons name="time-outline" size={13} color={p.primary} />
            <SairaText style={styles.countdownText}>{countdown}</SairaText>
          </View>
        ) : null}
      </View>

      <Pressable
        onPress={onCancel}
        disabled={cancelling || linkState === "approving"}
        accessibilityRole="button"
        accessibilityLabel="Cancel"
        style={({ pressed }) => [
          styles.cancelBtn,
          pressed && styles.pressed,
          (cancelling || linkState === "approving") && styles.disabled,
        ]}
      >
        {cancelling ? (
          <ActivityIndicator size="small" color={p.text2} />
        ) : (
          <Ionicons name="close-outline" size={18} color={p.text2} />
        )}
        <SairaText style={styles.cancelText}>
          {cancelling ? "Cancelling..." : "Cancel"}
        </SairaText>
      </Pressable>
    </View>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
    wrap: {
      gap: 18,
    },
    heroWrap: {
      alignItems: "center",
      gap: 10,
    },
    heroOuter: {
      width: 72,
      height: 72,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.primary, 0.12),
      alignItems: "center",
      justifyContent: "center",
    },
    heroInner: {
      width: 54,
      height: 54,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.primary, 0.16),
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      fontFamily: fonts.bold,
      fontSize: 20,
      color: p.text,
      textAlign: "center",
      lineHeight: 26,
    },
    subtitle: {
      fontFamily: fonts.regular,
      fontSize: 13.5,
      color: p.text2,
      textAlign: "center",
      lineHeight: 20,
    },
    statusBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: alpha(p.primary, 0.25),
      backgroundColor: alpha(p.primary, 0.08),
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    statusText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 13,
      color: p.text,
      lineHeight: 18,
    },
    countdownBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      borderRadius: RADIUS.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: p.line,
      paddingHorizontal: 9,
      paddingVertical: 4,
    },
    countdownText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      color: p.primary,
    },
    cancelBtn: {
      minHeight: 44,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.card,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    cancelText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.text2,
    },
    pressed: {
      opacity: 0.85,
    },
    disabled: {
      opacity: 0.5,
    },
  });
