import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { usePalette } from "../ui";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/themes";
import type { MessageSecurityStatus } from "../../hooks/useMessageSecurityStatus";

/** A security notice that avoids promising encryption when a screen can contain mixed message types. */
export function E2EEInfoBanner({
  status = "notice",
  group = false,
  onPress,
}: {
  status?: MessageSecurityStatus | "notice";
  group?: boolean;
  onPress?: () => void;
}) {
  const palette = usePalette();
  const accent = status === "encrypted" ? "#16A34A"
    : status === "verification_required" || status === "pending" || status === "loading" ? "#D97706"
      : status === "unavailable" || status === "unencrypted" || status === "error" ? palette.danger
        : palette.primary;
  const icon: keyof typeof Ionicons.glyphMap = status === "encrypted" ? "lock-closed"
    : status === "loading" || status === "pending" ? "time-outline"
      : status === "verification_required" || status === "error" ? "shield-checkmark-outline"
        : status === "unavailable" || status === "unencrypted" ? "lock-open-outline"
          : "lock-closed-outline";
  const title = group ? "Group message security" : "Message security";
  const description = status === "notice"
    ? "Your message security depends on the encryption status of the conversation."
    : status === "encrypted"
      ? group
        ? "End-to-end encryption is active for this group. Verify members individually in group info."
        : "End-to-end encryption is active and this contact identity is verified."
      : status === "verification_required"
        ? "End-to-end encryption is active, but this contact identity has not been verified. Compare the Safety Number before trusting it."
        : status === "pending"
          ? group ? "Group encryption keys are syncing or membership changes are pending. Group messages may not be protected yet." : "Encryption is being prepared. Message security is not confirmed yet."
          : status === "loading"
            ? "Checking this conversation’s encryption status…"
            : status === "unencrypted"
              ? "End-to-end encryption is not enabled for this group."
              : status === "error"
                ? "Could not confirm encryption status. Try again later."
                : "Encryption is unavailable on this device or a required identity key is missing.";

  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "summary"}
      accessibilityLabel={`${title}. ${description}`}
      onPress={onPress}
      disabled={!onPress}
      style={[
        styles.container,
        {
          backgroundColor: alpha(accent, 0.08),
          borderColor: alpha(accent, 0.18),
        },
      ]}
    >
      <View
        style={[
          styles.iconContainer,
          { backgroundColor: alpha(accent, 0.12) },
        ]}
      >
        <Ionicons name={icon} size={16} color={accent} />
      </View>
      <View style={styles.copy}>
        <SairaText style={[styles.title, { color: palette.text }]}>
          {title}
        </SairaText>
        <SairaText style={[styles.description, { color: palette.text2 }]}>
          {description}
        </SairaText>
      </View>
      {onPress ? <Ionicons name="chevron-forward" size={16} color={palette.muted} /> : null}
    </Pressable>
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
