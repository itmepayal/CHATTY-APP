import React, { memo } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/typography";
import type { ChatTokens } from "./chatTokens";

type Props = {
  isMine: boolean;
  tokens: ChatTokens;
};

export const ForwardedLabel = memo(function ForwardedLabel({
  isMine,
  tokens,
}: Props) {
  const color = isMine
    ? alpha(tokens.bubbleOutText, 0.75)
    : tokens.bubbleInSubtext;

  return (
    <View
      accessible
      accessibilityLabel="Forwarded"
      style={styles.row}
    >
      <Ionicons name="arrow-redo-outline" size={13} color={color} />
      <SairaText
        numberOfLines={1}
        style={[styles.label, { color }]}
      >
        Forwarded
      </SairaText>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 4,
  },
  label: {
    flexShrink: 0,
    fontFamily: fonts.regular,
    fontSize: 12,
    fontStyle: "italic",
    includeFontPadding: false,
  },
});
