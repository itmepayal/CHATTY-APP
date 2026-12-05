import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { memo } from "react";
import { StyleSheet, View } from "react-native";
import { alpha } from "../../theme/theme";
import { secondaryFonts } from "../../theme/themes";
import type { ChatTokens } from "./chatTokens";

export const DateSeparator = memo(function DateSeparator({
  label,
  tokens,
}: {
  label: string;
  tokens: ChatTokens;
}) {
  return (
    <View style={s.wrap} pointerEvents="none">
      <View
        style={[
          s.pill,
          tokens.elevationSm,
          {
            backgroundColor: tokens.isDark
              ? alpha(tokens.card, 0.94)
              : alpha("#FFFFFF", 0.95),
            borderColor: tokens.divider,
          },
        ]}
      >
        <SairaText style={[s.text, { color: tokens.textSecondary }]}>{label}</SairaText>
      </View>
    </View>
  );
});

const s = StyleSheet.create({
  wrap: {
    alignItems: "center",
    marginVertical: 14,
  },
  pill: {
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  text: {
    fontFamily: secondaryFonts.medium,
    fontSize: 11,
    letterSpacing: 0.35,
    includeFontPadding: false,
  },
});
