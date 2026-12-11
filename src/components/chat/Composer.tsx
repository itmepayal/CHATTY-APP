import { RADIUS } from "../../theme/radius";
import { getBottomSafeAreaPadding } from "../../theme/layout";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { BottomSheet } from "../ui";
import EmojiPicker from "./EmojiPicker";
import { MAX_TEXT_LENGTH } from "../../lib/api/messages.api";
import type { GroupChatMessage } from "../../lib/groups/groupsStore";
import type { ChatMessage } from "../../lib/messages/messagesStore";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";
import { getTextDirection } from "../ui/textDirection";
import { AudioRecordingPanel } from "./AudioRecordingPanel";
import type { ReactNativeUploadFile } from "../../lib/api/messages.api";

type Props = {
  replyingTo: ChatMessage | GroupChatMessage | null;
  replySenderName?: string;
  editingMessage: ChatMessage | GroupChatMessage | null;
  scheduledCount?: number;
  disabled?: boolean;
  disabledReason?: string;
  bottomInset: number;
  placeholder?: string;
  editTitle?: string;
  hideAttachButton?: boolean;
  attachIcon?: keyof typeof Ionicons.glyphMap;
  attachLabel?: string;
  sendIcon?: keyof typeof Ionicons.glyphMap;
  sendLabel?: string;
  clearOnSend?: boolean;
  allowEmptySend?: boolean;
  draftResetKey?: number;
  contextBanner?: React.ReactNode;
  onClearReply: () => void;
  onCancelEdit: () => void;
  onOpenAttachments: () => void;
  smartReplySuggestions?: string[];
  onSelectSmartReply?: (text: string) => void;
  insertedDraft?: { id: string; text: string } | null;
  onOpenScheduledList: () => void;
  onTypingChange?: (typing: boolean) => void;
  onSendText: (text: string) => void;
  onSendAudioRecording?: (file: ReactNativeUploadFile, duration: number, clientId: string, onProgress: (percent: number) => void) => Promise<void>;
  onLongPressSchedule: (text: string) => void;
  onSaveEdit: (messageId: string, text: string) => void;
};

export function Composer({
  replyingTo,
  replySenderName,
  editingMessage,
  scheduledCount = 0,
  disabled,
  disabledReason,
  bottomInset,
  placeholder,
  editTitle,
  hideAttachButton = false,
  attachIcon = "add",
  attachLabel,
  sendIcon = "send",
  sendLabel,
  clearOnSend = true,
  allowEmptySend = false,
  draftResetKey,
  contextBanner,
  onClearReply,
  onCancelEdit,
  onOpenAttachments,
  smartReplySuggestions = [],
  onSelectSmartReply,
  insertedDraft,
  onOpenScheduledList,
  onTypingChange,
  onSendText,
  onSendAudioRecording,
  onLongPressSchedule,
  onSaveEdit,
}: Props) {
  const tokens = useChatTokens();
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [inputContentHeight, setInputContentHeight] = useState(24);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [audioRecordingOpen, setAudioRecordingOpen] = useState(false);
  const closeAudioRecording = useCallback(() => setAudioRecordingOpen(false), []);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [recentEmojis, setRecentEmojis] = useState([
    "👍",
    "❤️",
    "😂",
    "🔥",
    "👏",
  ]);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef(0);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    if (editingMessage) {
      const initialText = editingMessage.text || "";
      setText(initialText);
      setSelection({ start: initialText.length, end: initialText.length });
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [editingMessage]);

  useEffect(() => {
    if (!insertedDraft) return;
    setText(insertedDraft.text);
    setSelection({ start: insertedDraft.text.length, end: insertedDraft.text.length });
    inputRef.current?.focus();
  }, [insertedDraft?.id]);

  useEffect(() => {
    if (draftResetKey !== undefined && draftResetKey > 0) {
      setText("");
      setSelection({ start: 0, end: 0 });
    }
  }, [draftResetKey]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (lastTypingSentRef.current > 0) {
        lastTypingSentRef.current = 0;
        onTypingChange?.(false);
      }
    };
  }, [onTypingChange]);

  const handleChangeText = useCallback(
    (next: string) => {
      setText(next);
      if (!next) setInputContentHeight(24);
      if (!onTypingChange || editingMessage) return;
      const now = Date.now();
      if (next.trim().length > 0 && now - lastTypingSentRef.current > 1800) {
        lastTypingSentRef.current = now;
        onTypingChange(true);
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        lastTypingSentRef.current = 0;
        onTypingChange(false);
      }, 2500);
    },
    [onTypingChange, editingMessage],
  );

  const handleSubmit = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed && (!allowEmptySend || Boolean(editingMessage))) return;
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    lastTypingSentRef.current = 0;
    onTypingChange?.(false);

    if (editingMessage) {
      onSaveEdit(editingMessage.id, trimmed);
      if (clearOnSend) {
        setText("");
        setSelection({ start: 0, end: 0 });
      }
      return;
    }

    if (clearOnSend) {
      setText("");
      setSelection({ start: 0, end: 0 });
    }
    onSendText(trimmed);
  }, [text, editingMessage, allowEmptySend, onSaveEdit, onSendText, onTypingChange, clearOnSend]);

  const handleScheduleLongPress = useCallback(() => {
    if (editingMessage) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    onLongPressSchedule(text.trim());
  }, [editingMessage, onLongPressSchedule, text]);

  const hasText = text.trim().length > 0;
  const canSubmit = hasText || (allowEmptySend && !editingMessage);
  const canRecordAudio = !hasText && !editingMessage && !disabled && Boolean(onSendAudioRecording);

  const insertEmoji = useCallback((emoji: string) => {
    const start = Math.min(selection.start, text.length);
    const end = Math.min(selection.end, text.length);
    const next = `${text.slice(0, start)}${emoji}${text.slice(end)}`;
    const caret = start + emoji.length;
    setText(next);
    setSelection({ start: caret, end: caret });
    setRecentEmojis((prev) =>
      [emoji, ...prev.filter((item) => item !== emoji)].slice(0, 12),
    );
    setEmojiOpen(false);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [selection, text]);

  const removePreviousCharacter = useCallback(() => {
    if (!text) return;
    const start = Math.min(selection.start, text.length);
    const end = Math.min(selection.end, text.length);
    const prefix = Array.from(text.slice(0, start));
    const removeFrom =
      start === end && prefix.length > 0
        ? start - prefix[prefix.length - 1].length
        : start;
    const next = `${text.slice(0, removeFrom)}${text.slice(end)}`;
    setText(next);
    setSelection({ start: removeFrom, end: removeFrom });
  }, [selection, text]);

  return (
    <>
    <View
      style={[
        s.container,
        {
          backgroundColor: tokens.composerBg,
          borderTopColor: tokens.headerBorder,
          paddingBottom: keyboardVisible
            ? 10
            : getBottomSafeAreaPadding(bottomInset),
        },
      ]}
    >
      {disabled && !!disabledReason ? (
        <View style={[s.disabledBar, { backgroundColor: tokens.composerInputBg }]}>
          <Ionicons name="lock-closed-outline" size={15} color={tokens.muted} />
          <SairaText style={[s.disabledText, { color: tokens.muted }]}>
            {disabledReason}
          </SairaText>
        </View>
      ) : audioRecordingOpen && onSendAudioRecording ? (
        <AudioRecordingPanel
          onCancel={closeAudioRecording}
          onSend={onSendAudioRecording}
        />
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
                <SairaText style={[s.bannerTitle, { color: tokens.primary }]}>
                  {editingMessage
                    ? editTitle || "Editing message"
                    : `Replying to ${replySenderName || "message"}`}
                </SairaText>
                <SairaText
                  style={[s.bannerSub, { color: tokens.textSecondary }]}
                  numberOfLines={1}
                >
                  {editingMessage
                    ? editingMessage.text
                    : replyingTo?.text || "Attachment"}
                </SairaText>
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
              <SairaText style={[s.scheduledText, { color: tokens.primary }]}>
                {scheduledCount} scheduled{" "}
                {scheduledCount === 1 ? "message" : "messages"}
              </SairaText>
              <Ionicons
                name="chevron-forward"
                size={13.5}
                color={tokens.primary}
              />
            </Pressable>
          )}

          {contextBanner}

          {smartReplySuggestions.length > 0 && !text.trim() && !editingMessage && (
            <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={s.smartReplies}>
              {smartReplySuggestions.map((suggestion, index) => (
                <Pressable key={`${index}-${suggestion}`} onPress={() => { handleChangeText(suggestion); onSelectSmartReply?.(suggestion); }} style={[s.smartReply, { backgroundColor: tokens.composerInputBg, borderColor: tokens.divider }]} accessibilityRole="button">
                  <SairaText numberOfLines={1} style={{ color: tokens.text, fontSize: 12 }}>{suggestion}</SairaText>
                </Pressable>
              ))}
            </ScrollView>
          )}

          <View style={s.row}>
            {!editingMessage && !hideAttachButton && (
              <Pressable
                onPress={onOpenAttachments}
                accessibilityRole="button"
                accessibilityLabel={attachLabel || "Attach media, file, poll, or schedule"}
                hitSlop={2}
                style={({ pressed }) => [
                  s.iconBtn,
                  {
                    backgroundColor: alpha(tokens.primary, 0.1),
                    borderColor: alpha(tokens.primary, 0.24),
                  },
                  pressed && { opacity: 0.72, transform: [{ scale: 0.95 }] },
                ]}
              >
                <Ionicons name={attachIcon} size={20} color={tokens.primary} />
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
              <SairaTextInput
                ref={inputRef}
                value={text}
                onChangeText={handleChangeText}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onSelectionChange={(event) =>
                  setSelection(event.nativeEvent.selection)
                }
                onContentSizeChange={(event) => {
                  const nextHeight = Math.min(
                    104,
                    Math.max(24, event.nativeEvent.contentSize.height),
                  );
                  setInputContentHeight((current) =>
                    Math.abs(current - nextHeight) < 1 ? current : nextHeight,
                  );
                }}
                selection={selection}
                placeholder={
                  editingMessage
                    ? "Edit your message..."
                    : placeholder || "Write a message..."
                }
                placeholderTextColor={tokens.muted}
                multiline
                maxLength={MAX_TEXT_LENGTH}
                style={[
                  s.input,
                  {
                    color: tokens.text,
                    height: inputContentHeight,
                    textAlign: getTextDirection(text) === "rtl" ? "right" : "left",
                    writingDirection: getTextDirection(text),
                    textAlignVertical:
                      inputContentHeight > 24 ? "top" : "center",
                  },
                ]}
                accessibilityLabel="Message input"
              />
              <Pressable
                onPress={() => {
                  Keyboard.dismiss();
                  setEmojiOpen(true);
                }}
                disabled={disabled || Boolean(editingMessage)}
                accessibilityRole="button"
                accessibilityLabel="Insert emoji"
                hitSlop={2}
                style={({ pressed }) => [
                  s.emojiButton,
                  pressed && { opacity: 0.68 },
                ]}
              >
                <Ionicons name="happy-outline" size={20} color={tokens.muted} />
              </Pressable>
            </View>

            <Pressable
              onPress={() => {
                if (canRecordAudio) {
                  Keyboard.dismiss();
                  setAudioRecordingOpen(true);
                } else {
                  handleSubmit();
                }
              }}
              onLongPress={handleScheduleLongPress}
              delayLongPress={350}
              disabled={!canSubmit && !canRecordAudio}
              hitSlop={2}
              accessibilityRole="button"
              accessibilityLabel={
                editingMessage
                  ? "Save edited message"
                  : canRecordAudio
                    ? "Record voice message"
                    : sendLabel || "Send message. Long press to schedule"
              }
              style={({ pressed }) => [
                s.sendBtn,
                {
                  backgroundColor: canSubmit || canRecordAudio
                    ? tokens.primary
                    : alpha(tokens.muted, 0.2),
                },
                pressed && (canSubmit || canRecordAudio) && { transform: [{ scale: 0.93 }] },
              ]}
            >
              <Ionicons
                name={editingMessage ? "checkmark" : canRecordAudio ? "mic" : sendIcon}
                size={20}
                color={canSubmit || canRecordAudio ? tokens.onPrimary : tokens.muted}
              />
            </Pressable>
          </View>
        </>
      )}
    </View>
      <BottomSheet visible={emojiOpen} onClose={() => { Keyboard.dismiss(); setEmojiOpen(false); }}>
        <EmojiPicker
          recent={recentEmojis}
          preview={text}
          onPick={insertEmoji}
          onBackspace={removePreviousCharacter}
        />
      </BottomSheet>
    </>
  );
}

const s = StyleSheet.create({
  container: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingTop: 6,
    gap: 6,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  smartReplies: { gap: 8, paddingVertical: 2 },
  smartReply: { maxWidth: 220, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.global, paddingHorizontal: 12, paddingVertical: 7 },
  iconBtn: {
    width: 44,
    height: 44,
    flexShrink: 0,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  inputWrap: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    maxHeight: 124,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontFamily: secondaryFonts.regular,
    fontSize: 15,
    lineHeight: 20,
    padding: 0,
    margin: 0,
    includeFontPadding: false,
  },
  emojiButton: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  sendBtn: {
    width: 44,
    height: 44,
    flexShrink: 0,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    borderLeftWidth: 3,
    borderRadius: RADIUS.global,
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
    borderRadius: RADIUS.full,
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
    borderRadius: RADIUS.global,
    paddingHorizontal: 14,
  },
  disabledText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    includeFontPadding: false,
  },
});
