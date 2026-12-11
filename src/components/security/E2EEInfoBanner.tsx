import React from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { usePalette } from "../ui";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/themes";

/** A security notice that avoids promising encryption when a screen can contain mixed message types. */
export function E2EEInfoBanner() {
  const palette = usePalette();

  return (
    <View
      accessibilityRole="summary"
      style={[
        styles.container,
        {
          backgroundColor: alpha(palette.primary, 0.08),
          borderColor: alpha(palette.primary, 0.16),
        },
      ]}
    >
      <View
        style={[
          styles.iconContainer,
          { backgroundColor: alpha(palette.primary, 0.12) },
        ]}
      >
        <Ionicons name="lock-closed-outline" size={16} color={palette.primary} />
      </View>
      <View style={styles.copy}>
        <SairaText style={[styles.title, { color: palette.text }]}>
          Message security
        </SairaText>
        <SairaText style={[styles.description, { color: palette.text2 }]}>
          Your message security depends on the encryption status of the conversation.
        </SairaText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    gap: 10,
  },
  iconContainer: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.control,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, gap: 1 },
  title: { fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 16 },
  description: { fontSize: 11, lineHeight: 15 },
});
