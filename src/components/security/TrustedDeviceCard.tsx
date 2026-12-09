import React, { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { RADIUS } from "../../theme/radius";
import type { TrustedDeviceItem } from "../../lib/e2ee/e2ee.api";

function formatLastActive(iso?: string | null): string {
  if (!iso) return "Active recently";
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "Active recently";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Active just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Active ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Active ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `Active ${days}d ago`;
  return `Last seen ${new Date(ts).toLocaleDateString()}`;
}

export function resolveDevicePlatformInfo(device: TrustedDeviceItem) {
  const plat = String(device.platform || "").toLowerCase();
  const ua = String(device.userAgent || device.deviceName || device.name || "").toLowerCase();

  let browser = "";
  if (ua.includes("edg")) browser = "Edge";
  else if (ua.includes("chrome")) browser = "Chrome";
  else if (ua.includes("firefox")) browser = "Firefox";
  else if (ua.includes("safari")) browser = "Safari";

  let osLabel = "Device";
  if (plat === "android" || ua.includes("android")) osLabel = "Android";
  else if (plat === "ios" || ua.includes("iphone") || ua.includes("ipad")) osLabel = "iOS";
  else if (ua.includes("linux")) osLabel = "Linux";
  else if (ua.includes("windows") || ua.includes("win")) osLabel = "Windows";
  else if (ua.includes("mac")) osLabel = "macOS";

  const isMobile = plat === "android" || plat === "ios";
  const typeLabel = isMobile ? "Mobile app" : plat === "desktop" ? "Desktop" : "Web";
  const icon: React.ComponentProps<typeof Ionicons>["name"] = isMobile
    ? "phone-portrait-outline"
    : "laptop-outline";

  return { typeLabel, osLabel, browser, icon };
}

export interface TrustedDeviceCardProps {
  device: TrustedDeviceItem;
  isCurrentDevice: boolean;
  onPressDetails?: (device: TrustedDeviceItem) => void;
  onPressRename?: (device: TrustedDeviceItem) => void;
  onPressRemove: (device: TrustedDeviceItem) => void;
  last?: boolean;
}

export function TrustedDeviceCard({
  device,
  isCurrentDevice,
  onPressDetails,
  onPressRename,
  onPressRemove,
  last = false,
}: TrustedDeviceCardProps) {
  const p = usePalette();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);
  const info = resolveDevicePlatformInfo(device);
  const envLabel = info.browser ? `${info.browser} on ${info.osLabel}` : info.osLabel;
  const locationLabel =
    device.location && String(device.location).trim()
      ? String(device.location).trim()
      : "Location unavailable";

  return (
    <View style={[styles.row, !last && styles.rowBorder]}>
      <Pressable
        onPress={() => onPressDetails?.(device)}
        disabled={!onPressDetails}
        accessibilityRole={onPressDetails ? "button" : undefined}
        accessibilityLabel={`View details for ${device.deviceName || device.name || envLabel}`}
        style={({ pressed }) => [styles.mainTouch, pressed && onPressDetails && styles.pressed]}
      >
        <View
          style={[
            styles.iconWrap,
            isCurrentDevice && { backgroundColor: alpha(p.primary, 0.14) },
          ]}
        >
          <Ionicons
            name={info.icon}
            size={20}
            color={isCurrentDevice ? p.primary : p.text2}
          />
        </View>

        <View style={styles.content}>
          <View style={styles.topLine}>
            <SairaText style={styles.name} numberOfLines={1}>
              {device.deviceName || device.name || `${info.typeLabel} (${envLabel})`}
            </SairaText>
            {isCurrentDevice ? (
              <View style={styles.selfPill}>
                <SairaText style={styles.selfPillText}>This device</SairaText>
              </View>
            ) : null}
            {device.trusted !== false ? (
              <View style={styles.trustedPill}>
                <SairaText style={styles.trustedPillText}>Trusted</SairaText>
              </View>
            ) : null}
          </View>
          <SairaText style={styles.sub} numberOfLines={1}>
            {info.typeLabel} · {envLabel} ·{" "}
            {formatLastActive(device.lastActive || device.lastActiveAt)}
          </SairaText>
          <SairaText style={styles.meta} numberOfLines={1}>
            {locationLabel}
          </SairaText>
        </View>
      </Pressable>

      <View style={styles.actions}>
        {onPressDetails ? (
          <Pressable
            onPress={() => onPressDetails(device)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="View device details"
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            <Ionicons name="information-circle-outline" size={18} color={p.text2} />
          </Pressable>
        ) : null}
        {onPressRename ? (
          <Pressable
            onPress={() => onPressRename(device)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Rename device"
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            <Ionicons name="create-outline" size={18} color={p.text2} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => onPressRemove(device)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={
            isCurrentDevice ? "Remove this device" : "Remove device"
          }
          style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}
        >
          <Ionicons name="trash-outline" size={18} color={p.danger} />
        </Pressable>
      </View>
    </View>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 14,
      paddingHorizontal: 14,
    },
    mainTouch: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    actions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      flexShrink: 0,
    },
    iconBtn: {
      width: 34,
      height: 34,
      borderRadius: RADIUS.md,
      backgroundColor: alpha(p.muted, 0.12),
      alignItems: "center",
      justifyContent: "center",
    },
    rowBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
    },
    iconWrap: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.md,
      backgroundColor: alpha(p.muted, 0.12),
      alignItems: "center",
      justifyContent: "center",
    },
    content: {
      flex: 1,
      minWidth: 0,
      gap: 4,
    },
    topLine: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 6,
    },
    name: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      color: p.text,
      flexShrink: 1,
    },
    selfPill: {
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.primary, 0.14),
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    selfPillText: {
      fontFamily: fonts.semiBold,
      fontSize: 10.5,
      color: p.primary,
    },
    trustedPill: {
      borderRadius: RADIUS.full,
      backgroundColor: alpha(colors.success, 0.14),
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    trustedPillText: {
      fontFamily: fonts.semiBold,
      fontSize: 10.5,
      color: colors.success,
    },
    sub: {
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.muted,
    },
    meta: {
      fontFamily: fonts.regular,
      fontSize: 11.5,
      color: p.text2,
    },
    removeBtn: {
      width: 36,
      height: 36,
      borderRadius: RADIUS.md,
      backgroundColor: alpha(p.danger, 0.1),
      alignItems: "center",
      justifyContent: "center",
    },
    pressed: {
      opacity: 0.75,
    },
  });
