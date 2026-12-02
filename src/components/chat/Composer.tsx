import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { MAX_TEXT_LENGTH } from "../../lib/api/messages.api";
import type { ChatMessage } from "../../lib/messages/messagesStore";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

type Props = {
  replyingTo: ChatMessage | null;
  editingMessage: ChatMessage | null;
  scheduledCount?: number;
  disabled?: boolean;
  disabledReason?: string;
  bottomInset: number;
  onClearReply: () => void;
  onCancelEdit: () => void;
  onOpenAttachments: () => void;
  onOpenScheduledList: () => void;
  onTypingChange?: (typing: boolean) => void;
  onSendText: (text: string) => void;
  onLongPressSchedule: (text: string) => void;
  onSaveEdit: (messageId: string, text: string) => void;
};

export function Composer({
  replyingTo,
  editingMessage,
  scheduledCount = 0,
  disabled,
  disabledReason,
  bottomInset,
  onClearReply,
  onCancelEdit,
  onOpenAttachments,
  onOpenScheduledList,
  onTypingChange,
  onSendText,
  onLongPressSchedule,
  onSaveEdit,
}: Props) {
  const tokens = useChatTokens();
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef(0);

  useEffect(() => {
    if (editingMessage) {
      setText(editingMessage.text || "");
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [editingMessage]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, []);

  const handleChangeText = useCallback(
    (next: string) => {
      setText(next);
      if (!onTypingChange || editingMessage) return;
      const now = Date.now();
      if (next.trim().length > 0 && now - lastTypingSentRef.current > 1800) {
        lastTypingSentRef.current = now;
        onTypingChange(true);
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        onTypingChange(false);
      }, 2500);
    },
    [onTypingChange, editingMessage],
  );

  const handleSubmit = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    onTypingChange?.(false);

    if (editingMessage) {
      onSaveEdit(editingMessage.id, trimmed);
      setText("");
      return;
    }

    setText("");
    onSendText(trimmed);
  }, [text, editingMessage, onSaveEdit, onSendText, onTypingChange]);

  const handleScheduleLongPress = useCallback(() => {
    if (editingMessage) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    onLongPressSchedule(text.trim());
  }, [editingMessage, onLongPressSchedule, text]);

  const hasText = text.trim().length > 0;

  return (
    <View
      style={[
        s.container,
        {
          backgroundColor: tokens.composerBg,
          borderTopColor: tokens.headerBorder,
          paddingBottom: Math.max(bottomInset, 10),
        },
      ]}
    >
      {disabled && !!disabledReason ? (
        <View style={[s.disabledBar, { backgroundColor: tokens.composerInputBg }]}>
          <Ionicons name="lock-closed-outline" size={15} color={tokens.muted} />
          <Text style={[s.disabledText, { color: tokens.muted }]}>
            {disabledReason}
          </Text>
        </View>
      ) : (
        <>
          {(replyingTo || editingMessage) && (
            <View
              style={[
                s.banner,
                {
                  backgroundColor: tokens.composerInputBg,
                  borderLeftColor: tokens.primary,
                },
              ]}
            >
              <Ionicons
                name={editingMessage ? "create-outline" : "arrow-undo-outline"}
                size={15}
                color={tokens.primary}
                style={{ marginRight: 8 }}
              />
              <View style={s.bannerBody}>
                <Text style={[s.bannerTitle, { color: tokens.primary }]}>
                  {editingMessage ? "Editing message" : "Replying to message"}
                </Text>
                <Text
                  style={[s.bannerSub, { color: tokens.textSecondary }]}
                  numberOfLines={1}
                >
                  {editingMessage
                    ? editingMessage.text
                    : replyingTo?.text || "Attachment"}
                </Text>
              </View>
              <Pressable
                onPress={editingMessage ? onCancelEdit : onClearReply}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={
                  editingMessage ? "Cancel editing" : "Cancel reply"
                }
                style={s.bannerClose}
              >
                <Ionicons name="close" size={17} color={tokens.muted} />
              </Pressable>
            </View>
          )}

          {scheduledCount > 0 && (
            <Pressable
              onPress={onOpenScheduledList}
              accessibilityRole="button"
              accessibilityLabel={`${scheduledCount} scheduled messages`}
              style={[
                s.scheduledBadge,
                {
                  backgroundColor: alpha(tokens.primary, 0.14),
                  borderColor: alpha(tokens.primary, 0.28),
                },
              ]}
            >
              <Ionicons name="time-outline" size={13.5} color={tokens.primary} />
              <Text style={[s.scheduledText, { color: tokens.primary }]}>
                {scheduledCount} scheduled{" "}
                {scheduledCount === 1 ? "message" : "messages"}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={13.5}
                color={tokens.primary}
              />
            </Pressable>
          )}

          <View style={s.row}>
            {!editingMessage && (
              <Pressable
                onPress={onOpenAttachments}
                accessibilityRole="button"
                accessibilityLabel="Attach media, file, poll, or schedule"
                style={({ pressed }) => [
                  s.iconBtn,
                  {
                    backgroundColor: tokens.composerInputBg,
                    borderColor: tokens.divider,
                  },
                  pressed && { opacity: 0.72, transform: [{ scale: 0.95 }] },
                ]}
              >
                <Ionicons name="add" size={22} color={tokens.text} />
              </Pressable>
            )}

            <View
              style={[
                s.inputWrap,
                {
                  backgroundColor: tokens.composerInputBg,
                  borderColor: focused
                    ? tokens.composerBorderFocused
                    : tokens.divider,
                },
              ]}
            >
              <TextInput
                ref={inputRef}
                value={text}
                onChangeText={handleChangeText}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                placeholder={
                  editingMessage ? "Edit your message..." : "Write a message..."
                }
                placeholderTextColor={tokens.muted}
                multiline
                maxLength={MAX_TEXT_LENGTH}
                style={[s.input, { color: tokens.text }]}
                accessibilityLabel="Message input"
              />
            </View>

            <Pressable
              onPress={handleSubmit}
              onLongPress={handleScheduleLongPress}
              delayLongPress={350}
              disabled={!hasText}
              accessibilityRole="button"
              accessibilityLabel={
                editingMessage
                  ? "Save edited message"
                  : "Send message. Long press to schedule"
              }
              style={({ pressed }) => [
                s.sendBtn,
                {
                  backgroundColor: hasText
                    ? tokens.primary
                    : alpha(tokens.muted, 0.2),
                },
                pressed && hasText && { transform: [{ scale: 0.93 }] },
              ]}
            >
              <Ionicons
                name={editingMessage ? "checkmark" : "send"}
                size={17}
                color={hasText ? tokens.onPrimary : tokens.muted}
              />
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingTop: 9,
    gap: 8,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  inputWrap: {
    flex: 1,
    minHeight: 42,
    maxHeight: 124,
    borderRadius: 21,
    borderWidth: 1,
    paddingHorizontal: 15,
    paddingVertical: Platform.OS === "ios" ? 10 : 7,
    justifyContent: "center",
  },
  input: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 20,
    padding: 0,
    margin: 0,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    borderLeftWidth: 3,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  bannerBody: {
    flex: 1,
    minWidth: 0,
  },
  bannerTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  bannerSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    marginTop: 2,
    includeFontPadding: false,
  },
  bannerClose: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  scheduledBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  scheduledText: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  disabledBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  disabledText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    includeFontPadding: false,
  },
});
