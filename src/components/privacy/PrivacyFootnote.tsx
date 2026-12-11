import React from "react";
import { StyleSheet } from "react-native";
import { usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { fonts } from "../../theme/typography";

export function PrivacyFootnote({ text }: { text: string }) {
  const p = usePalette();
  return (
    <SairaText style={[st.note, { color: p.muted }]}>{text}</SairaText>
  );
}

const st = StyleSheet.create({
  note: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 12,
    paddingHorizontal: 4,
  },
});
