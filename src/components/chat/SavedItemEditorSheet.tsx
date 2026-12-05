import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet, PrimaryButton } from "../ui";
import {
  DEFAULT_SAVED_CATEGORIES,
  SAVED_FOLDER_MAX_LENGTH,
  SAVED_NOTE_MAX_LENGTH,
  type SavedMessageRecord,
} from "../../lib/api/savedMessages.api";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

type Props = {
  visible: boolean;
  mode: "create-note" | "edit";
  item?: SavedMessageRecord | null;
  availableFolders: string[];
  availableTags: string[];
  onClose: () => void;
  onCreateNote: (payload: {
    note: string;
    category: string;
    folder: string;
    tags: string[];
  }) => Promise<void>;
  onUpdateItem: (
    savedId: string,
    updates: {
      note: string;
      category: string;
      folder: string;
      tags: string[];
      isPinned: boolean;
    },
  ) => Promise<void>;
};

export function SavedItemEditorSheet({
  visible,
  mode,
  item,
  availableFolders,
  availableTags,
  onClose,
  onCreateNote,
  onUpdateItem,
}: Props) {
  const tokens = useChatTokens();
  const isNote = mode === "create-note" || item?.chatType === "note";

  const initialCategory = useMemo(
    () =>
      mode === "edit" && item
        ? item.category || "Important"
        : "Personal",
    [mode, item],
  );
  const initialFolder = useMemo(
    () =>
      mode === "edit" && item
        ? item.folder || (item.chatType === "note" ? "Notes" : "General")
        : "Notes",
    [mode, item],
  );
  const initialTags = useMemo(
    () => (mode === "edit" && item ? item.tags || [] : []),
    [mode, item],
  );
  const initialNote = useMemo(
    () => (mode === "edit" && item ? item.note || "" : ""),
    [mode, item],
  );
  const initialPinned = useMemo(
    () => (mode === "edit" && item ? Boolean(item.isPinned) : false),
    [mode, item],
  );

  const [note, setNote] = useState(initialNote);
  const [category, setCategory] = useState(initialCategory);
  const [folder, setFolder] = useState(initialFolder);
  const [tags, setTags] = useState<string[]>(initialTags);
  const [tagDraft, setTagDraft] = useState("");
  const [isPinned, setIsPinned] = useState(initialPinned);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const lockRef = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setNote(initialNote);
    setCategory(initialCategory);
    setFolder(initialFolder);
    setTags(initialTags);
    setIsPinned(initialPinned);
    setTagDraft("");
    setError(null);
  }, [
    visible,
    initialNote,
    initialCategory,
    initialFolder,
    initialTags,
    initialPinned,
  ]);

  const isDirty =
    note !== initialNote ||
    category !== initialCategory ||
    folder !== initialFolder ||
    isPinned !== initialPinned ||
    JSON.stringify(tags) !== JSON.stringify(initialTags);

  const requestClose = () => {
    if (submitting) return;
    if (isDirty) {
      Alert.alert(
        "Discard unsaved changes?",
        "Your changes have not been saved yet.",
        [
          { text: "Keep editing", style: "cancel" },
          { text: "Discard", style: "destructive", onPress: onClose },
        ],
      );
      return;
    }
    onClose();
  };

  const folderSuggestions = useMemo(() => {
    const base = new Set<string>(
      isNote
        ? ["Notes", "Ideas", "Personal", "Work", "General"]
        : ["General", "Work", "Important", "Notes"],
    );
    for (const f of availableFolders) {
      if (f && f.trim()) base.add(f.trim());
    }
    return Array.from(base).slice(0, 8);
  }, [availableFolders, isNote]);

  const tagSuggestions = useMemo(
    () => availableTags.filter((t) => !tags.includes(t)).slice(0, 8),
    [availableTags, tags],
  );

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^#+/, "");
    if (!clean || tags.includes(clean) || tags.length >= 12) return;
    setTags((prev) => [...prev, clean]);
    setTagDraft("");
  };

  const handleSubmit = async () => {
    if (lockRef.current || submitting) return;
    const cleanNote = note.trim();
    if (isNote && !cleanNote) {
      setError("Note content is required.");
      return;
    }
    if (cleanNote.length > SAVED_NOTE_MAX_LENGTH) {
      setError(`Note cannot exceed ${SAVED_NOTE_MAX_LENGTH} characters.`);
      return;
    }
    const cleanFolder = folder.trim() || (isNote ? "Notes" : "General");

    setError(null);
    setSubmitting(true);
    lockRef.current = true;
    try {
      if (mode === "create-note") {
        await onCreateNote({
          note: cleanNote,
          category,
          folder: cleanFolder,
          tags,
        });
      } else if (item) {
        await onUpdateItem(item._id, {
          note: cleanNote,
          category,
          folder: cleanFolder,
          tags,
          isPinned,
        });
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || "Could not save changes.");
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={requestClose}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: 620 }}
      >
        <View style={s.content}>
          <View style={s.headerRow}>
            <View style={{ flex: 1 }}>
              <SairaText style={[s.title, { color: tokens.text }]}>
                {mode === "create-note"
                  ? "New Personal Note"
                  : isNote
                    ? "Edit Personal Note"
                    : "Edit Saved Metadata"}
              </SairaText>
              <SairaText style={[s.sub, { color: tokens.muted }]}>
                {mode === "create-note"
                  ? "Store private thoughts, links, and reminders"
                  : "Update organization, tags, or your note"}
              </SairaText>
            </View>
            <Pressable
              onPress={requestClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Ionicons name="close" size={20} color={tokens.muted} />
            </Pressable>
          </View>

          <View style={s.labelRow}>
            <SairaText style={[s.label, { color: tokens.textSecondary }]}>
              {isNote ? "NOTE CONTENT *" : "PERSONAL NOTE"}
            </SairaText>
            <SairaText style={[s.countText, { color: tokens.muted }]}>
              {note.length}/{SAVED_NOTE_MAX_LENGTH}
            </SairaText>
          </View>
          <SairaTextInput
            value={note}
            onChangeText={setNote}
            placeholder={
              isNote
                ? "Write your personal note..."
                : "Add an optional personal note..."
            }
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
            placeholder={isNote ? "Notes" : "General"}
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
              placeholder="Add tag..."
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

          {mode === "edit" && (
            <View
              style={[
                s.pinRow,
                { backgroundColor: tokens.inputBg, borderColor: tokens.border },
              ]}
            >
              <View style={{ flex: 1 }}>
                <SairaText style={[s.pinTitle, { color: tokens.text }]}>
                  Pin to top
                </SairaText>
                <SairaText style={[s.pinSub, { color: tokens.muted }]}>
                  Keep this item highlighted at the top of your vault
                </SairaText>
              </View>
              <Switch
                value={isPinned}
                onValueChange={setIsPinned}
                trackColor={{ false: tokens.border, true: tokens.primary }}
                thumbColor="#FFFFFF"
              />
            </View>
          )}

          {!!error && (
            <SairaText style={[s.errorText, { color: tokens.danger }]}>{error}</SairaText>
          )}

          <View style={s.footerActions}>
            <Pressable
              disabled={submitting}
              onPress={requestClose}
              style={[
                s.cancelBtn,
                {
                  backgroundColor: tokens.inputBg,
                  borderColor: tokens.border,
                },
              ]}
            >
              <SairaText style={[s.cancelBtnText, { color: tokens.text }]}>
                Cancel
              </SairaText>
            </Pressable>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                label={
                  submitting
                    ? "Saving..."
                    : mode === "create-note"
                      ? "Save Note"
                      : "Save Changes"
                }
                icon="checkmark-circle-outline"
                onPress={() => void handleSubmit()}
              />
            </View>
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
  noteBox: {
    minHeight: 96,
    maxHeight: 160,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    textAlignVertical: "top",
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
  pinRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 12,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  pinTitle: { fontFamily: fonts.semiBold, fontSize: 13.5 },
  pinSub: { fontFamily: secondaryFonts.regular, fontSize: 11.5, marginTop: 1 },
  errorText: { fontFamily: fonts.medium, fontSize: 12.5, marginTop: 8 },
  footerActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
    alignItems: "center",
  },
  cancelBtn: {
    height: 48,
    paddingHorizontal: 18,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: "center",
    alignItems: "center",
  },
  cancelBtnText: { fontFamily: fonts.semiBold, fontSize: 13 },
});
