import React, { useMemo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { RADIUS } from "../../theme/radius";
import type { DeviceLinkV2RequestPayload } from "../../lib/e2ee/e2ee.api";

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return "just now";
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "just now";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(ts).toLocaleDateString();
}

function formatPlatformLabel(platform?: string | null): string {
  const value = String(platform || "").toLowerCase();
  if (value === "android") return "Android";
  if (value === "ios") return "iOS";
  if (value === "web") return "Web browser";
  return platform || "Chatty device";
}

function formatCountdown(expiresAt?: string | null): string | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "Expired";
  const sec = Math.ceil(ms / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export interface DeviceLinkRequestCardProps {
  request: DeviceLinkV2RequestPayload;
  loadingAction?: "approve" | "deny" | null;
  error?: string | null;
  onApprove: (request: DeviceLinkV2RequestPayload) => void;
  onDeny: (request: DeviceLinkV2RequestPayload) => void;
}

export function DeviceLinkRequestCard({
  request,
  loadingAction = null,
  error = null,
  onApprove,
  onDeny,
}: DeviceLinkRequestCardProps) {
  const p = usePalette();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);

  const isMobile =
    request.platform === "android" || request.platform === "ios";
  const iconName = isMobile ? "phone-portrait-outline" : "laptop-outline";
  const deviceLabel =
    request.deviceName || formatPlatformLabel(request.platform);
  const locationLabel =
    request.location || "Approximate location unavailable";
  const timeLabel = formatRelativeTime(request.createdAt);
  const countdown = formatCountdown(request.expiresAt);
  const isBusy = Boolean(loadingAction);

  return (
    <View style={styles.wrap}>
      <View style={styles.infoCard}>
        <View style={styles.deviceRow}>
          <View style={styles.iconBox}>
            <Ionicons name={iconName} size={22} color={p.primary} />
          </View>
          <View style={styles.deviceTextWrap}>
            <SairaText style={styles.deviceName} numberOfLines={1}>
              {deviceLabel}
            </SairaText>
            <SairaText style={styles.platformText}>
              {formatPlatformLabel(request.platform)}
            </SairaText>
          </View>
          {countdown ? (
            <View style={styles.timerPill}>
              <Ionicons name="time-outline" size={12} color={p.muted} />
              <SairaText style={styles.timerText}>{countdown}</SairaText>
            </View>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Ionicons name="location-outline" size={14} color={p.muted} />
            <SairaText style={styles.metaText} numberOfLines={1}>
              {locationLabel}
            </SairaText>
          </View>
          <View style={styles.metaItem}>
            <Ionicons name="time-outline" size={14} color={p.muted} />
            <SairaText style={styles.metaText}>{timeLabel}</SairaText>
          </View>
        </View>
      </View>

      {error ? (
        <View style={styles.errorBox} accessibilityRole="alert">
          <Ionicons name="alert-circle" size={16} color={p.danger} />
          <SairaText style={styles.errorText}>{error}</SairaText>
        </View>
      ) : null}

      <View style={styles.btnRow}>
        <Pressable
          onPress={() => onDeny(request)}
          disabled={isBusy}
          accessibilityRole="button"
          accessibilityLabel="No, deny"
          style={({ pressed }) => [
            styles.btnBase,
            styles.denyBtn,
            pressed && styles.pressed,
            isBusy && styles.disabled,
          ]}
        >
          {loadingAction === "deny" ? (
            <ActivityIndicator size="small" color={p.danger} />
          ) : (
            <Ionicons name="close-outline" size={18} color={p.danger} />
          )}
          <SairaText style={styles.denyText}>
            {loadingAction === "deny" ? "Denying..." : "No, deny"}
          </SairaText>
        </Pressable>

        <Pressable
          onPress={() => onApprove(request)}
          disabled={isBusy}
          accessibilityRole="button"
          accessibilityLabel="Yes, approve"
          style={({ pressed }) => [
            styles.btnBase,
            styles.approveBtn,
            pressed && styles.pressed,
            isBusy && styles.disabled,
          ]}
        >
          {loadingAction === "approve" ? (
            <ActivityIndicator size="small" color={colors.surface} />
          ) : (
            <Ionicons
              name="checkmark-outline"
              size={18}
              color={colors.surface}
            />
          )}
          <SairaText style={styles.approveText}>
            {loadingAction === "approve" ? "Approving..." : "Yes, approve"}
          </SairaText>
        </Pressable>
      </View>
    </View>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
    wrap: {
      gap: 14,
    },
    infoCard: {
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.card,
      padding: 14,
      gap: 12,
    },
    deviceRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    iconBox: {
      width: 42,
      height: 42,
      borderRadius: RADIUS.md,
      backgroundColor: alpha(p.primary, 0.14),
      alignItems: "center",
      justifyContent: "center",
    },
    deviceTextWrap: {
      flex: 1,
      minWidth: 0,
    },
    deviceName: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      color: p.text,
    },
    platformText: {
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.muted,
    },
    timerPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.muted, 0.12),
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    timerText: {
      fontFamily: fonts.medium,
      fontSize: 11,
      color: p.muted,
    },
    metaRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.line,
      paddingTop: 10,
    },
    metaItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },
    metaText: {
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.text2,
    },
    errorBox: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      borderColor: alpha(p.danger, 0.35),
      backgroundColor: alpha(p.danger, 0.1),
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    errorText: {
      flex: 1,
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.danger,
      lineHeight: 17,
    },
    btnRow: {
      flexDirection: "row",
      gap: 10,
    },
    btnBase: {
      flex: 1,
      minHeight: 46,
      borderRadius: RADIUS.md,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 12,
    },
    denyBtn: {
      borderWidth: 1,
      borderColor: alpha(p.danger, 0.5),
      backgroundColor: alpha(p.danger, 0.08),
    },
    denyText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.danger,
    },
    approveBtn: {
      backgroundColor: p.primary,
    },
    approveText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.surface,
    },
    pressed: {
      opacity: 0.85,
    },
    disabled: {
      opacity: 0.55,
    },
  });
