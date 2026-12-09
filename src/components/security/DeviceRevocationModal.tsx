import React, { useMemo } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { RADIUS } from "../../theme/radius";
import type { TrustedDeviceItem } from "../../lib/e2ee/e2ee.api";

export interface DeviceRevocationModalProps {
  visible: boolean;
  device: TrustedDeviceItem | null;
  isCurrentDevice: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeviceRevocationModal({
  visible,
  device,
  isCurrentDevice,
  busy = false,
  onCancel,
  onConfirm,
}: DeviceRevocationModalProps) {
  const p = usePalette();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);

  if (!visible || !device) return null;

  const displayName = device.deviceName || device.name || "this device";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
    >
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <View style={styles.header}>
            <View style={styles.warnIcon}>
              <Ionicons name="warning-outline" size={24} color={p.danger} />
            </View>
            <View style={styles.headerText}>
              <SairaText style={styles.title} accessibilityRole="header">
                {isCurrentDevice ? "Remove this phone?" : "Remove this device?"}
              </SairaText>
              <SairaText style={styles.body}>
                {isCurrentDevice
                  ? "Removing your current phone will sign you out right away and revoke access on this device."
                  : `"${displayName}" will be signed out immediately and will require your approval before viewing chats again.`}
              </SairaText>
            </View>
          </View>

          <View style={styles.actions}>
            <Pressable
              onPress={onCancel}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              style={({ pressed }) => [
                styles.cancelBtn,
                pressed && styles.pressed,
                busy && styles.disabled,
              ]}
            >
              <SairaText style={styles.cancelText}>Cancel</SairaText>
            </Pressable>

            <Pressable
              onPress={onConfirm}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Yes, remove"
              style={({ pressed }) => [
                styles.confirmBtn,
                pressed && styles.pressed,
                busy && styles.disabled,
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.surface} />
              ) : null}
              <SairaText style={styles.confirmText}>
                {busy ? "Removing..." : "Yes, remove"}
              </SairaText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: alpha(colors.text, 0.58),
      justifyContent: "center",
      alignItems: "center",
      padding: 20,
    },
    dialog: {
      width: "100%",
      maxWidth: 390,
      borderRadius: RADIUS.xl,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.surface,
      padding: 20,
      gap: 18,
    },
    header: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
    },
    warnIcon: {
      width: 42,
      height: 42,
      borderRadius: RADIUS.md,
      backgroundColor: alpha(p.danger, 0.14),
      alignItems: "center",
      justifyContent: "center",
    },
    headerText: {
      flex: 1,
      gap: 6,
    },
    title: {
      fontFamily: fonts.bold,
      fontSize: 17,
      color: p.text,
    },
    body: {
      fontFamily: fonts.regular,
      fontSize: 13.5,
      color: p.text2,
      lineHeight: 19,
    },
    actions: {
      flexDirection: "row",
      gap: 10,
    },
    cancelBtn: {
      flex: 1,
      minHeight: 44,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.card,
      alignItems: "center",
      justifyContent: "center",
    },
    cancelText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.text,
    },
    confirmBtn: {
      flex: 1,
      minHeight: 44,
      borderRadius: RADIUS.md,
      backgroundColor: p.danger,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    confirmText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.surface,
    },
    pressed: {
      opacity: 0.85,
    },
    disabled: {
      opacity: 0.6,
    },
  });
