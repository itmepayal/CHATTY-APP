import React, { useMemo } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { RADIUS } from "../../theme/radius";

export function DeviceLinkSuccessScreen() {
  const p = usePalette();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);

  return (
    <View style={styles.wrap}>
      <View style={styles.iconRing}>
        <Ionicons name="checkmark-circle" size={44} color={colors.success} />
      </View>
      <View style={styles.textWrap}>
        <SairaText style={styles.title} accessibilityRole="header">
          Device approved
        </SairaText>
        <SairaText style={styles.subtitle}>
          This phone is now trusted and your conversations are opening automatically.
        </SairaText>
      </View>
      <View style={styles.loadingRow}>
        <ActivityIndicator size="small" color={p.primary} />
        <SairaText style={styles.loadingText}>Opening chats...</SairaText>
      </View>
    </View>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
    wrap: {
      alignItems: "center",
      paddingVertical: 16,
      gap: 14,
    },
    iconRing: {
      width: 72,
      height: 72,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(colors.success, 0.14),
      alignItems: "center",
      justifyContent: "center",
    },
    textWrap: {
      alignItems: "center",
      gap: 6,
    },
    title: {
      fontFamily: fonts.bold,
      fontSize: 20,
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
    loadingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    loadingText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: p.muted,
    },
  });
