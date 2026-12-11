import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AppAlert from "../common/AppAlert";
import {
  ActionButton,
  Banner,
  DANGER,
  ScreenHeader,
  SectionTitle,
  SettingsFooter,
  SettingsGroup,
  useSettingsStyles,
} from "../settings/settings";
import { usePalette } from "../ui";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/typography";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import { ContactSelectionSkeleton } from "./PrivacySkeletons";

export type ExclusionMode = "exclude" | "include";

type Props = {
  title: string;
  description: string;
  initialSelectedIds: string[];
  mode?: ExclusionMode;
  onClose: () => void;
  onSave: (ids: string[]) => Promise<boolean | void>;
};

export function ContactSelectionView({
  title,
  description,
  initialSelectedIds,
  mode = "exclude",
  onClose,
  onSave,
}: Props) {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const { contacts, contactsLoaded, loadingContacts, contactsError } =
    usePrivacyStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set((initialSelectedIds || []).map(String)),
  );
  const [saving, setSaving] = useState(false);
  const [discardPrompt, setDiscardPrompt] = useState(false);

  const initialKey = useMemo(
    () => [...new Set((initialSelectedIds || []).map(String))].sort().join(","),
    [initialSelectedIds],
  );
  const prevInitialKeyRef = useRef(initialKey);

  useEffect(() => {
    if (prevInitialKeyRef.current !== initialKey) {
      prevInitialKeyRef.current = initialKey;
      setSelected(new Set((initialSelectedIds || []).map(String)));
    }
  }, [initialKey, initialSelectedIds]);

  useEffect(() => {
    if (!contactsLoaded) {
      void privacyStore.fetchContacts();
    }
  }, [contactsLoaded]);

  const currentKey = useMemo(
    () => Array.from(selected).sort().join(","),
    [selected],
  );
  const hasUnsavedChanges = currentKey !== initialKey;

  const requestClose = useCallback(() => {
    if (saving) return true;
    if (hasUnsavedChanges) {
      setDiscardPrompt(true);
      return true;
    }
    onClose();
    return true;
  }, [hasUnsavedChanges, onClose, saving]);

  useEffect(() => {
    const sub = BackHandler?.addEventListener?.(
      "hardwareBackPress",
      requestClose,
    );
    return () => sub?.remove?.();
  }, [requestClose]);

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
    if (saving) return;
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
    <SafeAreaView edges={["top"]} style={[s.safe, { backgroundColor: p.bg }]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        icon="people-outline"
        title={title}
        subtitle={description}
        sairaOnly
        onBack={() => {
          void requestClose();
        }}
      />

      <KeyboardAvoidingView
        style={st.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {loadingContacts && !contactsLoaded ? (
          <ContactSelectionSkeleton includeHeader={false} />
        ) : (
          <>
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
                    numberOfLines={1}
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
                  <Banner tone="danger" text={contactsError} sairaOnly />
                  <ActionButton
                    label="Retry"
                    icon="refresh-outline"
                    variant="ghost"
                    onPress={() => {
                      void privacyStore.fetchContacts(true);
                    }}
                  />
                </View>
              ) : filteredContacts.length === 0 ? (
                <View style={st.centerBox}>
                  <View style={[st.emptyIcon, { backgroundColor: p.surface }]}>
                    <Ionicons name="people-outline" size={26} color={p.muted} />
                  </View>
                  <SairaText style={[st.emptyTitle, { color: p.text }]}>
                    No contacts found
                  </SairaText>
                  <SairaText
                    style={[st.sub, { color: p.muted, textAlign: "center" }]}
                  >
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
                  ListHeaderComponent={
                    <SectionTitle
                      title="Contacts"
                      icon="people-outline"
                      hint={`${filteredContacts.length} total`}
                      sairaOnly
                    />
                  }
                  renderItem={({ item }) => {
                    const isSelected = selected.has(item.id);
                    return (
                      <SettingsGroup
                        compact
                        style={[
                          st.contactCard,
                          isSelected && {
                            borderColor: alpha(accentColor, 0.4),
                            backgroundColor: alpha(
                              accentColor,
                              p.isDarkBg ? 0.14 : 0.06,
                            ),
                          },
                        ]}
                      >
                        <Pressable
                          onPress={() => toggleUser(item.id)}
                          disabled={saving}
                          accessibilityRole="checkbox"
                          accessibilityState={{
                            checked: isSelected,
                            disabled: saving,
                          }}
                          accessibilityLabel={item.fullName}
                          style={({ pressed }) => [
                            st.contactRow,
                            pressed && { opacity: 0.72 },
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
                      </SettingsGroup>
                    );
                  }}
                />
              )}
            </View>

            <View style={{ paddingBottom: Math.max(insets.bottom, 0) }}>
              <SettingsFooter>
                <ActionButton
                  label="Cancel"
                  variant="ghost"
                  flex={1}
                  disabled={saving}
                  onPress={() => {
                    void requestClose();
                  }}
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
              </SettingsFooter>
            </View>
          </>
        )}
      </KeyboardAvoidingView>

      <AppAlert
        visible={discardPrompt}
        type="warning"
        title="Discard unsaved changes?"
        message="You have updated your contact selection without saving."
        sairaOnly
        onClose={() => setDiscardPrompt(false)}
        buttons={[
          { text: "Keep editing", variant: "secondary" },
          {
            text: "Discard",
            variant: "danger",
            onPress: () => {
              setDiscardPrompt(false);
              onClose();
            },
          },
        ]}
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  flex: { flex: 1 },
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
    height: 48,
    paddingHorizontal: 13,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 13.5,
    paddingVertical: 0,
    includeFontPadding: false,
  },
  actionMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.global,
  },
  countText: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    flexShrink: 1,
    includeFontPadding: false,
  },
  metaBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginLeft: "auto",
  },
  metaPill: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  metaAction: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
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
    padding: 16,
    gap: 8,
  },
  contactCard: {
    paddingHorizontal: 12,
  },
  contactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    minHeight: 62,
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
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 19,
    includeFontPadding: false,
  },
  rowHandle: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 16,
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
