import { SairaText } from "../ui/SairaText";
import React, { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ClientMessageStatus } from "../../lib/messages/messagesStore";
import { fonts } from "../../theme/themes";
import type { ChatTokens } from "./chatTokens";

type Props = {
  status: ClientMessageStatus;
  tokens: ChatTokens;
  onRetry?: () => void;
};

export const MessageStatusTicks = memo(function MessageStatusTicks({
  status,
  tokens,
  onRetry,
}: Props) {
  if (status === "failed") {
    return (
      <Pressable
        onPress={onRetry}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Message failed to send. Tap to retry"
        style={s.failedBtn}
      >
        <Ionicons name="alert-circle" size={14} color={tokens.tickFailed} />
        <SairaText style={[s.failedText, { color: tokens.tickFailed }]}>Retry</SairaText>
      </Pressable>
    );
  }

  if (status === "sending") {
    return (
      <View accessibilityLabel="Sending">
        <Ionicons name="time-outline" size={13} color={tokens.tickSent} />
      </View>
    );
  }

  if (status === "seen") {
    return (
      <View accessibilityLabel="Seen">
        <Ionicons name="checkmark-done" size={15} color={tokens.tickSeen} />
      </View>
    );
  }

  if (status === "delivered") {
    return (
      <View accessibilityLabel="Delivered">
        <Ionicons name="checkmark-done" size={15} color={tokens.tickDelivered} />
      </View>
    );
  }

  return (
    <View accessibilityLabel="Sent">
      <Ionicons name="checkmark" size={14} color={tokens.tickSent} />
    </View>
  );
});

const s = StyleSheet.create({
  failedBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  failedText: {
    fontFamily: fonts.semiBold,
    fontSize: 10.5,
    includeFontPadding: false,
  },
});
