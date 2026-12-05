import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet, PrimaryButton } from "../ui";
import {
  DEFAULT_SAVED_CATEGORIES,
  SAVED_FOLDER_MAX_LENGTH,
  SAVED_NOTE_MAX_LENGTH,
  type SavedMessageModel,
} from "../../lib/api/savedMessages.api";
import type { GroupChatMessage } from "../../lib/groups/groupsStore";
import type { ChatMessage } from "../../lib/messages/messagesStore";
import { useSavedMessages } from "../../hooks/useSavedMessages";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

type Props = {
  visible: boolean;
  message: ChatMessage | GroupChatMessage | null;
  messageModel: SavedMessageModel;
  conversationLabel?: string;
  onClose: () => void;
  onSaved?: (isUpdate: boolean) => void;
};

function describeAttachment(msg: ChatMessage | GroupChatMessage): string | null {
  if (msg.image?.url) return "Photo attachment";
  if (msg.video?.url) return "Video attachment";
  if (msg.audio?.url) return "Voice message";
  if (msg.file?.url) return msg.file.name ? `File: ${msg.file.name}` : "Document";
  if (msg.location) return "Shared location";
  if (msg.poll?.question) return `Poll: ${msg.poll.question}`;
  if (msg.gift?.name) return `Gift: ${msg.gift.name}`;
  return null;
}

export function SaveMessageSheet({
  visible,
  message,
  messageModel,
  conversationLabel,
  onClose,
  onSaved,
}: Props) {
  const tokens = useChatTokens();
  const {
    meta,
    items,
    savedIdByMessageId,
    saveMessage,
    updateItem,
  } = useSavedMessages({ autoFetch: visible });

  const messageId = message ? String(message.id || message._id || "") : "";
  const existingRecord = useMemo(() => {
    if (!messageId) return undefined;
    const knownId = savedIdByMessageId[messageId];
    return (
      items.find((it) => it._id === knownId || it.messageId === messageId) ||
      undefined
    );
  }, [items, messageId, savedIdByMessageId]);

  const [category, setCategory] = useState<string>("Important");
  const [folder, setFolder] = useState<string>("General");
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setTagDraft("");
    if (existingRecord) {
      setCategory(existingRecord.category || "Important");
      setFolder(existingRecord.folder || "General");
      setTags(existingRecord.tags || []);
      setNote(existingRecord.note || "");
    } else {
      setCategory("Important");
      setFolder("General");
      setTags([]);
      setNote("");
    }
  }, [visible, existingRecord]);

  const folderSuggestions = useMemo(() => {
    const base = new Set<string>(["General", "Work", "Important", "Notes"]);
    for (const f of meta.folders) {
      if (f && f.trim()) base.add(f.trim());
    }
    return Array.from(base).slice(0, 8);
  }, [meta.folders]);

  const tagSuggestions = useMemo(() => {
    return (meta.tags || []).filter((t) => !tags.includes(t)).slice(0, 8);
  }, [meta.tags, tags]);

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^#+/, "");
    if (!clean || tags.includes(clean) || tags.length >= 12) return;
    setTags((prev) => [...prev, clean]);
    setTagDraft("");
  };

  const handleSave = async () => {
    if (!message || !messageId || lockRef.current || submitting) return;
    const cleanNote = note.trim();
    if (cleanNote.length > SAVED_NOTE_MAX_LENGTH) {
      setError(`Note cannot exceed ${SAVED_NOTE_MAX_LENGTH} characters.`);
      return;
    }
    const cleanFolder = folder.trim() || "General";

    setError(null);
    setSubmitting(true);
    lockRef.current = true;
    try {
      const localPlaintext =
        message.text && !message.decryptFailed ? message.text : undefined;
      if (existingRecord) {
        await updateItem(existingRecord._id, {
          category,
          folder: cleanFolder,
          tags,
          note: cleanNote,
        });
        onSaved?.(true);
      } else {
        await saveMessage(
          {
            messageId,
            messageModel,
            category,
            folder: cleanFolder,
            tags,
            note: cleanNote,
          },
          { localPlaintext },
        );
        onSaved?.(false);
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to save message.");
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  if (!message) {
    return (
      <BottomSheet visible={false} onClose={onClose}>
        <View />
      </BottomSheet>
    );
  }

  const attachDesc = describeAttachment(message);
  const previewBody = message.decryptFailed
    ? "Encrypted message (key unavailable)"
    : message.text?.trim() || attachDesc || "Message";

  return (
    <BottomSheet
      visible={visible}
      onClose={() => {
        if (!submitting) onClose();
      }}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: 620 }}
      >
        <View style={s.content}>
          <View style={s.headerRow}>
            <View style={{ flex: 1 }}>
              <SairaText style={[s.title, { color: tokens.text }]}>
                {existingRecord ? "Update Saved Message" : "Save Message"}
              </SairaText>
              {!!conversationLabel && (
                <SairaText style={[s.sub, { color: tokens.muted }]} numberOfLines={1}>
                  From: {conversationLabel}
                </SairaText>
              )}
            </View>
            <Pressable
              onPress={() => {
                if (!submitting) onClose();
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close save sheet"
            >
              <Ionicons name="close" size={20} color={tokens.muted} />
            </Pressable>
          </View>

          {existingRecord && (
            <View
              style={[
                s.noticeBox,
                {
                  backgroundColor: alpha(tokens.primary, 0.1),
                  borderColor: alpha(tokens.primary, 0.25),
                },
              ]}
            >
              <Ionicons name="bookmark" size={14} color={tokens.primary} />
              <SairaText style={[s.noticeText, { color: tokens.primary }]}>
                Already in Saved Messages — changes update your saved copy.
              </SairaText>
            </View>
          )}

          <View
            style={[
              s.previewCard,
              { backgroundColor: tokens.inputBg, borderColor: tokens.border },
            ]}
          >
            <View style={s.previewMetaRow}>
              <Ionicons
                name={message.encrypted || message.e2ee ? "lock-closed-outline" : "chatbubble-outline"}
                size={12}
                color={tokens.primary}
              />
              <SairaText style={[s.previewMetaText, { color: tokens.textSecondary }]}>
                {messageModel === "GroupMessage" ? "Group message" : "Direct message"}
              </SairaText>
            </View>
            <SairaText style={[s.previewText, { color: tokens.text }]} numberOfLines={3}>
              {previewBody}
            </SairaText>
          </View>

          <SairaText style={[s.label, { color: tokens.textSecondary }]}>CATEGORY</SairaText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.chipsRow}
          >
            {DEFAULT_SAVED_CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <Pressable
                  key={cat}
                  onPress={() => setCategory(cat)}
                  style={[
                    s.chip,
                    {
                      backgroundColor: active
                        ? tokens.primary
                        : tokens.inputBg,
                      borderColor: active ? tokens.primary : tokens.border,
                    },
                  ]}
                >
                  <SairaText
                    style={[
                      s.chipText,
                      { color: active ? tokens.onPrimary : tokens.text },
                    ]}
                  >
                    {cat}
                  </SairaText>
                </Pressable>
              );
            })}
          </ScrollView>

          <SairaText style={[s.label, { color: tokens.textSecondary }]}>FOLDER</SairaText>
          <SairaTextInput
            value={folder}
            onChangeText={setFolder}
            placeholder="General"
            placeholderTextColor={tokens.muted}
            maxLength={SAVED_FOLDER_MAX_LENGTH}
            style={[
              s.input,
              {
                color: tokens.text,
                backgroundColor: tokens.inputBg,
                borderColor: tokens.border,
              },
            ]}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[s.chipsRow, { marginTop: 6 }]}
          >
            {folderSuggestions.map((f) => {
              const active = folder.trim().toLowerCase() === f.toLowerCase();
              return (
                <Pressable
                  key={f}
                  onPress={() => setFolder(f)}
                  style={[
                    s.miniChip,
                    {
                      backgroundColor: active
                        ? alpha(tokens.primary, 0.14)
                        : tokens.card,
                      borderColor: active ? tokens.primary : tokens.border,
                    },
                  ]}
                >
                  <Ionicons
                    name="folder-outline"
                    size={12}
                    color={active ? tokens.primary : tokens.muted}
                  />
                  <SairaText
                    style={[
                      s.miniChipText,
                      { color: active ? tokens.primary : tokens.textSecondary },
                    ]}
                  >
                    {f}
                  </SairaText>
                </Pressable>
              );
            })}
          </ScrollView>

          <SairaText style={[s.label, { color: tokens.textSecondary }]}>TAGS</SairaText>
          <View style={s.tagInputRow}>
            <SairaTextInput
              value={tagDraft}
              onChangeText={(t) => {
                if (t.endsWith(",")) {
                  addTag(t.slice(0, -1));
                } else {
                  setTagDraft(t);
                }
              }}
              onSubmitEditing={() => addTag(tagDraft)}
              placeholder="Add tag (e.g. urgent)"
              placeholderTextColor={tokens.muted}
              returnKeyType="done"
              maxLength={32}
              style={[
                s.tagInput,
                {
                  color: tokens.text,
                  backgroundColor: tokens.inputBg,
                  borderColor: tokens.border,
                },
              ]}
            />
            <Pressable
              onPress={() => addTag(tagDraft)}
              style={[s.addTagBtn, { backgroundColor: alpha(tokens.primary, 0.14) }]}
            >
              <SairaText style={[s.addTagText, { color: tokens.primary }]}>Add</SairaText>
            </Pressable>
          </View>

          {tags.length > 0 && (
            <View style={s.selectedTagsWrap}>
              {tags.map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setTags((prev) => prev.filter((x) => x !== t))}
                  style={[
                    s.selectedTag,
                    {
                      backgroundColor: alpha(tokens.primary, 0.14),
                      borderColor: alpha(tokens.primary, 0.3),
                    },
                  ]}
                >
                  <SairaText style={[s.selectedTagText, { color: tokens.primary }]}>
                    #{t}
                  </SairaText>
                  <Ionicons name="close" size={12} color={tokens.primary} />
                </Pressable>
              ))}
            </View>
          )}

          {tagSuggestions.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[s.chipsRow, { marginTop: 6 }]}
            >
              {tagSuggestions.map((t) => (
                <Pressable
                  key={t}
                  onPress={() => addTag(t)}
                  style={[
                    s.miniChip,
                    { backgroundColor: tokens.card, borderColor: tokens.border },
                  ]}
                >
                  <SairaText style={[s.miniChipText, { color: tokens.textSecondary }]}>
                    + #{t}
                  </SairaText>
                </Pressable>
              ))}
            </ScrollView>
          )}

          <View style={s.labelRow}>
            <SairaText style={[s.label, { color: tokens.textSecondary }]}>
              PERSONAL NOTE (OPTIONAL)
            </SairaText>
            <SairaText style={[s.countText, { color: tokens.muted }]}>
              {note.length}/{SAVED_NOTE_MAX_LENGTH}
            </SairaText>
          </View>
          <SairaTextInput
            value={note}
            onChangeText={setNote}
            placeholder="Add context or why you saved this..."
            placeholderTextColor={tokens.muted}
            multiline
            maxLength={SAVED_NOTE_MAX_LENGTH}
            style={[
              s.noteBox,
              {
                color: tokens.text,
                backgroundColor: tokens.inputBg,
                borderColor: tokens.border,
              },
            ]}
          />

          {!!error && (
            <SairaText style={[s.errorText, { color: tokens.danger }]}>{error}</SairaText>
          )}

          <View style={{ marginTop: 14 }}>
            <PrimaryButton
              label={
                submitting
                  ? "Saving..."
                  : existingRecord
                    ? "Save Updates"
                    : "Save to Vault"
              }
              icon="bookmark-outline"
              onPress={() => void handleSave()}
            />
          </View>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 10, paddingBottom: 8 },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  title: { fontFamily: fonts.bold, fontSize: 17, includeFontPadding: false },
  sub: { fontFamily: secondaryFonts.regular, fontSize: 12, marginTop: 2 },
  noticeBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    marginBottom: 8,
  },
  noticeText: {
    fontFamily: fonts.medium,
    fontSize: 12,
    flex: 1,
  },
  previewCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 4,
  },
  previewMetaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  previewMetaText: { fontFamily: fonts.semiBold, fontSize: 11 },
  previewText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 4,
  },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: 10.5,
    letterSpacing: 0.8,
    marginTop: 10,
    marginBottom: 6,
  },
  countText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 10.5,
    marginTop: 8,
  },
  chipsRow: { gap: 7, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  chipText: { fontFamily: fonts.medium, fontSize: 12 },
  input: {
    height: 42,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
  },
  miniChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
  },
  miniChipText: { fontFamily: fonts.medium, fontSize: 11.5 },
  tagInputRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  tagInput: {
    flex: 1,
    height: 42,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
  },
  addTagBtn: {
    height: 42,
    paddingHorizontal: 14,
    borderRadius: RADIUS.global,
    justifyContent: "center",
    alignItems: "center",
  },
  addTagText: { fontFamily: fonts.semiBold, fontSize: 12.5 },
  selectedTagsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  selectedTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  selectedTagText: { fontFamily: fonts.semiBold, fontSize: 11.5 },
  noteBox: {
    minHeight: 72,
    maxHeight: 120,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    textAlignVertical: "top",
  },
  errorText: { fontFamily: fonts.medium, fontSize: 12.5, marginTop: 8 },
});
