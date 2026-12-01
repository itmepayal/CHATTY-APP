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
import type { BlockedUserItem } from "../../lib/api/privacy.api";
import {
  privacyStore,
  usePrivacyStore,
} from "../../lib/privacy/privacyStore";

type Props = {
  visible: boolean;
  onClose: () => void;
};

export function BlockedContactsModal({ visible, onClose }: Props) {
  const p = usePalette();
  const {
    blockedUsers,
    contacts,
    contactsLoaded,
    loadingBlocked,
    loadingContacts,
    savingCount,
    blockedError,
  } = usePrivacyStore();

  const [tab, setTab] = useState<"blocked" | "add">("blocked");
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmUnblock, setConfirmUnblock] = useState<BlockedUserItem | null>(
    null,
  );
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setTab("blocked");
    setSearchQuery("");
    setConfirmUnblock(null);
    void privacyStore.fetchBlockedUsers();
  }, [visible]);

  useEffect(() => {
    if (visible && tab === "add" && !contactsLoaded) {
      void privacyStore.fetchContacts();
    }
  }, [visible, tab, contactsLoaded]);

  const filteredBlocked = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return blockedUsers;
    return blockedUsers.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.email && u.email.toLowerCase().includes(q)),
    );
  }, [blockedUsers, searchQuery]);

  const blockedIdSet = useMemo(
    () => new Set(blockedUsers.map((u) => u.id)),
    [blockedUsers],
  );

  const blockableContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contacts.filter((c) => {
      if (blockedIdSet.has(c.id)) return false;
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q)
      );
    });
  }, [contacts, blockedIdSet, searchQuery]);

  if (!visible) return null;

  const handleUnblock = async (user: BlockedUserItem) => {
    setPendingId(user.id);
    const ok = await privacyStore.unblockUser(user.id);
    setPendingId(null);
    if (ok) {
      setConfirmUnblock(null);
    }
  };

  const handleBlock = async (user: {
    id: string;
    fullName: string;
    username: string;
    avatar: string;
  }) => {
    setPendingId(user.id);
    const ok = await privacyStore.blockUser(user.id, user);
    setPendingId(null);
    if (ok) {
      setTab("blocked");
      setSearchQuery("");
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
          <View style={[st.headerIcon, { backgroundColor: alpha(DANGER, 0.12) }]}>
            <Ionicons name="ban-outline" size={18} color={DANGER} />
          </View>
          <View style={st.headerText}>
            <Text style={[st.title, { color: p.text }]}>Blocked Contacts</Text>
            <Text style={[st.sub, { color: p.muted }]}>
              Blocked contacts cannot call or message you.
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close blocked contacts"
          >
            <Ionicons name="close-circle" size={24} color={p.muted} />
          </Pressable>
        </View>

        <View style={[st.controls, { borderBottomColor: p.line }]}>
          <View style={st.tabRow}>
            <Pressable
              onPress={() => {
                setTab("blocked");
                setSearchQuery("");
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === "blocked" }}
              style={[
                st.tabBtn,
                {
                  backgroundColor:
                    tab === "blocked" ? p.primary : p.surface,
                  borderColor: tab === "blocked" ? p.primary : p.line,
                },
              ]}
            >
              <Text
                style={[
                  st.tabText,
                  { color: tab === "blocked" ? p.onPrimary : p.text2 },
                ]}
              >
                Blocked ({blockedUsers.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setTab("add");
                setSearchQuery("");
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === "add" }}
              style={[
                st.tabBtn,
                {
                  backgroundColor: tab === "add" ? p.primary : p.surface,
                  borderColor: tab === "add" ? p.primary : p.line,
                },
              ]}
            >
              <Text
                style={[
                  st.tabText,
                  { color: tab === "add" ? p.onPrimary : p.text2 },
                ]}
              >
                Block a Contact
              </Text>
            </Pressable>
          </View>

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
              placeholder={
                tab === "blocked"
                  ? "Search blocked contacts..."
                  : "Search contacts to block..."
              }
              placeholderTextColor={p.muted}
              style={[st.searchInput, { color: p.text }]}
              autoCorrect={false}
              autoCapitalize="none"
              accessibilityLabel="Search blocked contacts"
            />
            {searchQuery.length > 0 ? (
              <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={p.muted} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={st.body}>
          {blockedError ? (
            <View style={{ padding: 14, gap: 10 }}>
              <Banner tone="danger" text={blockedError} />
              <ActionButton
                label="Retry"
                icon="refresh-outline"
                variant="ghost"
                onPress={() => {
                  void privacyStore.fetchBlockedUsers();
                }}
              />
            </View>
          ) : null}

          {tab === "blocked" ? (
            loadingBlocked && blockedUsers.length === 0 ? (
              <View style={st.centerBox}>
                <ActivityIndicator size="small" color={p.primary} />
                <Text style={[st.sub, { color: p.muted }]}>
                  Loading blocked contacts…
                </Text>
              </View>
            ) : filteredBlocked.length === 0 ? (
              <View style={st.centerBox}>
                <Ionicons name="person-remove-outline" size={32} color={p.muted} />
                <Text style={[st.emptyTitle, { color: p.text }]}>
                  No blocked contacts
                </Text>
                <Text style={[st.sub, { color: p.muted, textAlign: "center" }]}>
                  {searchQuery
                    ? "No matches found"
                    : "You haven't blocked anyone yet"}
                </Text>
              </View>
            ) : (
              <FlatList
                data={filteredBlocked}
                keyExtractor={(item) => item.id}
                contentContainerStyle={st.listContent}
                renderItem={({ item }) => (
                  <View
                    style={[
                      st.userRow,
                      { backgroundColor: p.card, borderColor: p.line },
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
                          { backgroundColor: alpha(DANGER, 0.12) },
                        ]}
                      >
                        <Text style={[st.avatarInitial, { color: DANGER }]}>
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

                    <Pressable
                      onPress={() => setConfirmUnblock(item)}
                      disabled={savingCount > 0 || pendingId === item.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Unblock ${item.fullName}`}
                      style={({ pressed }) => [
                        st.unblockBtn,
                        {
                          backgroundColor: p.surface,
                          borderColor: p.line,
                        },
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Text style={[st.unblockText, { color: p.text }]}>
                        Unblock
                      </Text>
                    </Pressable>
                  </View>
                )}
              />
            )
          ) : loadingContacts && !contactsLoaded ? (
            <View style={st.centerBox}>
              <ActivityIndicator size="small" color={p.primary} />
              <Text style={[st.sub, { color: p.muted }]}>
                Loading contacts…
              </Text>
            </View>
          ) : blockableContacts.length === 0 ? (
            <View style={st.centerBox}>
              <Ionicons name="people-outline" size={32} color={p.muted} />
              <Text style={[st.emptyTitle, { color: p.text }]}>
                No contacts available to block
              </Text>
              <Text style={[st.sub, { color: p.muted, textAlign: "center" }]}>
                {searchQuery
                  ? "No contacts match your search"
                  : "All your contacts are either blocked or none exist yet"}
              </Text>
            </View>
          ) : (
            <FlatList
              data={blockableContacts}
              keyExtractor={(item) => item.id}
              contentContainerStyle={st.listContent}
              renderItem={({ item }) => (
                <View
                  style={[
                    st.userRow,
                    { backgroundColor: p.card, borderColor: p.line },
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
                        { backgroundColor: alpha(p.primary, 0.12) },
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

                  <Pressable
                    onPress={() => {
                      void handleBlock(item);
                    }}
                    disabled={savingCount > 0 || pendingId === item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Block ${item.fullName}`}
                    style={({ pressed }) => [
                      st.blockBtn,
                      { backgroundColor: alpha(DANGER, 0.12) },
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Text style={[st.unblockText, { color: DANGER }]}>
                      Block
                    </Text>
                  </Pressable>
                </View>
              )}
            />
          )}

          {/* Confirmation Dialog for Unblock */}
          {confirmUnblock ? (
            <View style={st.confirmOverlay}>
              <View
                style={[
                  st.confirmCard,
                  { backgroundColor: p.card, borderColor: p.line },
                ]}
              >
                <View
                  style={[
                    st.confirmIcon,
                    { backgroundColor: alpha(DANGER, 0.12) },
                  ]}
                >
                  <Ionicons name="alert-circle-outline" size={24} color={DANGER} />
                </View>
                <Text style={[st.confirmTitle, { color: p.text }]}>
                  Unblock {confirmUnblock.fullName}?
                </Text>
                <Text style={[st.sub, { color: p.muted, textAlign: "center" }]}>
                  They will be able to send you messages and call you again.
                </Text>
                <View style={st.confirmBtns}>
                  <ActionButton
                    label="Cancel"
                    variant="ghost"
                    flex={1}
                    disabled={pendingId !== null}
                    onPress={() => setConfirmUnblock(null)}
                  />
                  <ActionButton
                    label="Unblock"
                    variant="danger"
                    flex={1}
                    loading={pendingId !== null}
                    onPress={() => {
                      void handleUnblock(confirmUnblock);
                    }}
                  />
                </View>
              </View>
            </View>
          ) : null}
        </View>

        <View
          style={[
            st.footer,
            { borderTopColor: p.line, backgroundColor: p.card },
          ]}
        >
          <Text style={[st.sub, { color: p.muted }]}>
            {blockedUsers.length} contact
            {blockedUsers.length === 1 ? "" : "s"} blocked
          </Text>
          <ActionButton label="Done" variant="ghost" onPress={onClose} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, minWidth: 0, gap: 2 },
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
  controls: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabRow: {
    flexDirection: "row",
    gap: 8,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
  },
  tabText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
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
  body: { flex: 1 },
  centerBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 8,
  },
  emptyTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  listContent: {
    padding: 14,
    gap: 8,
  },
  userRow: {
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
  unblockBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  blockBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  unblockText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  confirmOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  confirmCard: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    alignItems: "center",
    gap: 10,
  },
  confirmIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    textAlign: "center",
  },
  confirmBtns: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
    marginTop: 6,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
