import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { fonts, usePalette, secondaryFonts} from "../ui";
import { ActionButton, Banner, DANGER } from "../settings/settings";
import {
  privacyStore,
  usePrivacyStore,
} from "../../lib/privacy/privacyStore";

export type ExclusionMode = "exclude" | "include";

type Props = {
  visible: boolean;
  title: string;
  description: string;
  initialSelectedIds: string[];
  mode?: ExclusionMode;
  onClose: () => void;
  onSave: (ids: string[]) => Promise<boolean | void>;
};

export function ContactExclusionModal({
  visible,
  title,
  description,
  initialSelectedIds,
  mode = "exclude",
  onClose,
  onSave,
}: Props) {
  const p = usePalette();
  const { contacts, contactsLoaded, loadingContacts, contactsError } =
    usePrivacyStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const wasVisibleRef = useRef(false);

  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      setSelected(new Set((initialSelectedIds || []).map(String)));
      setSearchQuery("");
    }
    wasVisibleRef.current = visible;
  }, [visible, initialSelectedIds]);

  useEffect(() => {
    if (visible && !contactsLoaded) {
      void privacyStore.fetchContacts();
    }
  }, [visible, contactsLoaded]);

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q) ||
        (c.nickname && c.nickname.toLowerCase().includes(q)),
    );
  }, [contacts, searchQuery]);

  if (!visible) return null;

  const isExclude = mode === "exclude";
  const accentColor = isExclude ? DANGER : p.primary;

  const toggleUser = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    setSelected(new Set(contacts.map((c) => c.id)));
  };

  const clearAll = () => {
    setSelected(new Set());
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await onSave(Array.from(selected));
      if (res !== false) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView
        edges={["top", "bottom"]}
        style={[st.safe, { backgroundColor: p.bg }]}
      >
        <View style={[st.header, { borderBottomColor: p.line }]}>
          <View
            style={[
              st.headerIcon,
              {
                backgroundColor: alpha(
                  accentColor,
                  p.isDarkBg ? 0.2 : 0.12,
                ),
              },
            ]}
          >
            <Ionicons name="people-outline" size={20} color={accentColor} />
          </View>
          <View style={st.headerText}>
            <SairaText style={[st.title, { color: p.text }]} numberOfLines={1}>
              {title}
            </SairaText>
            <SairaText style={[st.sub, { color: p.muted }]} numberOfLines={2}>
              {description}
            </SairaText>
          </View>
          <Pressable
            onPress={onClose}
            disabled={saving}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Close contact exclusion picker"
            style={({ pressed }) => [
              st.closeBtn,
              { backgroundColor: p.surface, borderColor: p.line },
              pressed && { opacity: 0.65 },
            ]}
          >
            <Ionicons name="chevron-back" size={20} color={p.text2} />
          </Pressable>
        </View>

        <KeyboardAvoidingView
          style={st.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={[st.controls, { borderBottomColor: p.line }]}>
            <View
              style={[
                st.searchBox,
                {
                  backgroundColor: searchFocused ? p.card : p.surface,
                  borderColor: searchFocused ? p.primary : p.line,
                },
              ]}
            >
              <Ionicons
                name="search-outline"
                size={16}
                color={searchFocused ? p.primary : p.muted}
              />
              <SairaTextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                placeholder="Search contacts…"
                placeholderTextColor={p.muted}
                style={[st.searchInput, { color: p.text }]}
                autoCorrect={false}
                autoCapitalize="none"
                accessibilityLabel="Search contacts"
              />
              {searchQuery.length > 0 ? (
                <Pressable
                  onPress={() => setSearchQuery("")}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                >
                  <Ionicons name="close-circle" size={17} color={p.muted} />
                </Pressable>
              ) : null}
            </View>

            <View style={st.actionMetaRow}>
              <View
                style={[
                  st.countPill,
                  {
                    backgroundColor: alpha(
                      selected.size > 0 ? accentColor : p.muted,
                      selected.size > 0 ? 0.12 : 0.08,
                    ),
                  },
                ]}
              >
                <SairaText
                  style={[
                    st.countText,
                    { color: selected.size > 0 ? accentColor : p.text2 },
                  ]}
                >
                  {selected.size} {isExclude ? "excluded" : "included"} of{" "}
                  {contacts.length}
                </SairaText>
              </View>

              <View style={st.metaBtns}>
                <Pressable
                  onPress={clearAll}
                  disabled={selected.size === 0 || saving}
                  accessibilityRole="button"
                  accessibilityLabel="Clear all selected contacts"
                  style={({ pressed }) => [
                    st.metaPill,
                    {
                      backgroundColor: p.surface,
                      borderColor: p.line,
                      opacity: selected.size === 0 || saving ? 0.45 : 1,
                    },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <SairaText style={[st.metaAction, { color: p.text2 }]}>
                    Clear all
                  </SairaText>
                </Pressable>
                <Pressable
                  onPress={selectAll}
                  disabled={contacts.length === 0 || saving}
                  accessibilityRole="button"
                  accessibilityLabel="Select all contacts"
                  style={({ pressed }) => [
                    st.metaPill,
                    {
                      backgroundColor: alpha(p.primary, 0.1),
                      borderColor: alpha(p.primary, 0.25),
                      opacity: contacts.length === 0 || saving ? 0.45 : 1,
                    },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <SairaText style={[st.metaAction, { color: p.primary }]}>
                    Select all
                  </SairaText>
                </Pressable>
              </View>
            </View>
          </View>

          <View style={st.body}>
            {contactsError ? (
              <View style={st.centerBox}>
                <Banner tone="danger" text={contactsError} />
                <ActionButton
                  label="Retry"
                  icon="refresh-outline"
                  variant="ghost"
                  onPress={() => {
                    void privacyStore.fetchContacts(true);
                  }}
                />
              </View>
            ) : loadingContacts && !contactsLoaded ? (
              <View style={st.centerBox}>
                <ActivityIndicator size="small" color={p.primary} />
                <SairaText style={[st.sub, { color: p.muted }]}>
                  Loading contacts…
                </SairaText>
              </View>
            ) : filteredContacts.length === 0 ? (
              <View style={st.centerBox}>
                <View style={[st.emptyIcon, { backgroundColor: p.surface }]}>
                  <Ionicons name="people-outline" size={26} color={p.muted} />
                </View>
                <SairaText style={[st.emptyTitle, { color: p.text }]}>
                  No contacts found
                </SairaText>
                <SairaText style={[st.sub, { color: p.muted, textAlign: "center" }]}>
                  {searchQuery
                    ? "Try a different search term"
                    : "Add contacts to customize privacy"}
                </SairaText>
              </View>
            ) : (
              <FlatList
                data={filteredContacts}
                keyExtractor={(c) => c.id}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={st.listContent}
                renderItem={({ item }) => {
                  const isSelected = selected.has(item.id);
                  return (
                    <Pressable
                      onPress={() => toggleUser(item.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: isSelected }}
                      accessibilityLabel={item.fullName}
                      style={({ pressed }) => [
                        st.contactRow,
                        {
                          backgroundColor: isSelected
                            ? alpha(accentColor, p.isDarkBg ? 0.16 : 0.08)
                            : p.card,
                          borderColor: isSelected
                            ? alpha(accentColor, 0.36)
                            : p.line,
                        },
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      {item.avatar ? (
                        <Image
                          source={{ uri: item.avatar }}
                          style={st.avatarImg}
                        />
                      ) : (
                        <View
                          style={[
                            st.avatarPlaceholder,
                            {
                              backgroundColor: alpha(
                                isSelected ? accentColor : p.primary,
                                0.14,
                              ),
                            },
                          ]}
                        >
                          <SairaText
                            style={[
                              st.avatarInitial,
                              { color: isSelected ? accentColor : p.primary },
                            ]}
                          >
                            {item.fullName.charAt(0).toUpperCase()}
                          </SairaText>
                        </View>
                      )}

                      <View style={st.rowInfo}>
                        <SairaText
                          style={[st.rowName, { color: p.text }]}
                          numberOfLines={1}
                        >
                          {item.fullName}
                        </SairaText>
                        {item.username ? (
                          <SairaText
                            style={[st.rowHandle, { color: p.muted }]}
                            numberOfLines={1}
                          >
                            @{item.username}
                          </SairaText>
                        ) : null}
                      </View>

                      <View
                        style={[
                          st.checkCircle,
                          {
                            backgroundColor: isSelected
                              ? accentColor
                              : p.surface,
                            borderColor: isSelected ? accentColor : p.line,
                          },
                        ]}
                      >
                        {isSelected ? (
                          <Ionicons
                            name={isExclude ? "ban-outline" : "checkmark"}
                            size={14}
                            color={isExclude ? p.onDanger : p.onPrimary}
                          />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                }}
              />
            )}
          </View>

          <View
            style={[
              st.footer,
              { borderTopColor: p.line, backgroundColor: p.card },
            ]}
          >
            <ActionButton
              label="Cancel"
              variant="ghost"
              flex={1}
              disabled={saving}
              onPress={onClose}
            />
            <ActionButton
              label="Save Changes"
              variant="primary"
              flex={1.4}
              loading={saving}
              onPress={() => {
                void handleSave();
              }}
            />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, minWidth: 0, gap: 2 },
  title: {
    fontFamily: fonts.bold,
    fontSize: 18,
    lineHeight: 23,
    includeFontPadding: false,
  },
  sub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderWidth: 1,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  controls: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    paddingHorizontal: 13,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    paddingVertical: 0,
    includeFontPadding: false,
  },
  actionMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  countText: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  metaBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  metaPill: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  metaAction: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  body: { flex: 1 },
  centerBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 10,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
  },
  listContent: {
    padding: 14,
    gap: 8,
  },
  contactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 62,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  avatarImg: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.global,
  },
  avatarPlaceholder: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    fontFamily: fonts.bold,
    fontSize: 15.5,
  },
  rowInfo: { flex: 1, minWidth: 0, gap: 2 },
  rowName: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    includeFontPadding: false,
  },
  rowHandle: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
