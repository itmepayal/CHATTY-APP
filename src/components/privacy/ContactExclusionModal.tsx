import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { Text, fonts, usePalette } from "../ui";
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
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setSelected(new Set((initialSelectedIds || []).map(String)));
    setSearchQuery("");
    if (!contactsLoaded) {
      void privacyStore.fetchContacts();
    }
  }, [visible, initialSelectedIds, contactsLoaded]);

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
          <View style={st.headerText}>
            <Text style={[st.title, { color: p.text }]} numberOfLines={1}>
              {title}
            </Text>
            <Text style={[st.sub, { color: p.muted }]} numberOfLines={2}>
              {description}
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            disabled={saving}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close contact exclusion picker"
            style={st.closeBtn}
          >
            <Ionicons name="close-circle" size={24} color={p.muted} />
          </Pressable>
        </View>

        <View style={[st.controls, { borderBottomColor: p.line }]}>
          <View
            style={[
              st.searchBox,
              { backgroundColor: p.surface, borderColor: p.line },
            ]}
          >
            <Ionicons name="search-outline" size={16} color={p.muted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search contacts..."
              placeholderTextColor={p.muted}
              style={[st.searchInput, { color: p.text }]}
              autoCorrect={false}
              autoCapitalize="none"
              accessibilityLabel="Search contacts"
            />
            {searchQuery.length > 0 ? (
              <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={p.muted} />
              </Pressable>
            ) : null}
          </View>

          <View style={st.actionMetaRow}>
            <Text style={[st.countText, { color: p.text2 }]}>
              {selected.size} {isExclude ? "excluded" : "included"} of{" "}
              {contacts.length}
            </Text>
            <View style={st.metaBtns}>
              <Pressable
                onPress={clearAll}
                disabled={selected.size === 0 || saving}
                accessibilityRole="button"
                accessibilityLabel="Clear all selected contacts"
              >
                <Text
                  style={[
                    st.metaAction,
                    { color: p.muted, opacity: selected.size === 0 ? 0.4 : 1 },
                  ]}
                >
                  Clear all
                </Text>
              </Pressable>
              <Text style={{ color: p.line }}>•</Text>
              <Pressable
                onPress={selectAll}
                disabled={contacts.length === 0 || saving}
                accessibilityRole="button"
                accessibilityLabel="Select all contacts"
              >
                <Text
                  style={[
                    st.metaAction,
                    { color: p.primary, opacity: contacts.length === 0 ? 0.4 : 1 },
                  ]}
                >
                  Select all
                </Text>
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
              <Text style={[st.sub, { color: p.muted }]}>
                Loading contacts…
              </Text>
            </View>
          ) : filteredContacts.length === 0 ? (
            <View style={st.centerBox}>
              <Ionicons name="people-outline" size={32} color={p.muted} />
              <Text style={[st.emptyTitle, { color: p.text }]}>
                No contacts found
              </Text>
              <Text style={[st.sub, { color: p.muted, textAlign: "center" }]}>
                {searchQuery
                  ? "Try a different search term"
                  : "Add contacts to customize privacy"}
              </Text>
            </View>
          ) : (
            <FlatList
              data={filteredContacts}
              keyExtractor={(c) => c.id}
              contentContainerStyle={st.listContent}
              renderItem={({ item }) => {
                const isSelected = selected.has(item.id);
                return (
                  <Pressable
                    onPress={() => toggleUser(item.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected }}
                    accessibilityLabel={item.fullName}
                    style={[
                      st.contactRow,
                      {
                        backgroundColor: isSelected
                          ? alpha(accentColor, 0.09)
                          : p.card,
                        borderColor: isSelected
                          ? alpha(accentColor, 0.35)
                          : p.line,
                      },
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
                          { backgroundColor: alpha(p.primary, 0.14) },
                        ]}
                      >
                        <Text style={[st.avatarInitial, { color: p.primary }]}>
                          {item.fullName.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                    )}

                    <View style={st.rowInfo}>
                      <Text
                        style={[st.rowName, { color: p.text }]}
                        numberOfLines={1}
                      >
                        {item.fullName}
                      </Text>
                      {item.username ? (
                        <Text
                          style={[st.rowHandle, { color: p.muted }]}
                          numberOfLines={1}
                        >
                          @{item.username}
                        </Text>
                      ) : null}
                    </View>

                    <View
                      style={[
                        st.checkCircle,
                        {
                          backgroundColor: isSelected ? accentColor : p.surface,
                          borderColor: isSelected ? accentColor : p.line,
                        },
                      ]}
                    >
                      {isSelected ? (
                        <Ionicons
                          name={isExclude ? "ban-outline" : "checkmark"}
                          size={14}
                          color="#FFFFFF"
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
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  headerText: { flex: 1, minWidth: 0, gap: 3 },
  title: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    includeFontPadding: false,
  },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  closeBtn: { paddingTop: 2 },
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
    height: 42,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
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
    alignItems: "center",
    justifyContent: "space-between",
  },
  countText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  metaBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  metaAction: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  body: { flex: 1 },
  centerBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 10,
  },
  emptyTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  listContent: {
    padding: 14,
    gap: 8,
  },
  contactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  avatarImg: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  avatarPlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  rowInfo: { flex: 1, minWidth: 0, gap: 2 },
  rowName: {
    fontFamily: fonts.medium,
    fontSize: 14,
    includeFontPadding: false,
  },
  rowHandle: {
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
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
