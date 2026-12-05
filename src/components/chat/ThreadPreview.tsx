import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/themes";
import type { ChatTokens } from "./chatTokens";

type Props = {
  replyCount: number;
  isMine: boolean;
  tokens: ChatTokens;
  onPress: () => void;
};

export const ThreadPreview = memo(function ThreadPreview({
  replyCount,
  isMine,
  tokens,
  onPress,
}: Props) {
  if (!replyCount || replyCount <= 0) return null;

  const fg = isMine ? tokens.onPrimary : tokens.primary;
  const bg = isMine
    ? alpha(tokens.onPrimary, 0.14)
    : alpha(tokens.primary, tokens.isDark ? 0.16 : 0.08);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Open thread with ${replyCount} ${replyCount === 1 ? "reply" : "replies"}`}
      style={({ pressed }) => [
        s.container,
        { backgroundColor: bg },
        pressed && { opacity: 0.78 },
      ]}
    >
      <Ionicons name="chatbubbles-outline" size={14} color={fg} />
      <SairaText style={[s.text, { color: fg }]} numberOfLines={1}>
        {replyCount} {replyCount === 1 ? "reply" : "replies"} in thread
      </SairaText>
      <Ionicons name="chevron-forward" size={14} color={fg} />
    </Pressable>
  );
});

const s = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "stretch",
    maxWidth: "100%",
    minWidth: 170,
    gap: 8,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADIUS.global,
    minHeight: 32,
  },
  text: {
    flexShrink: 0,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
});
