import React, { useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  ActionButton,
  Banner,
  DANGER,
  HeaderPill,
  ScreenHeader,
  SectionTitle,
  SettingsGroup,
  useSettingsStyles,
} from "../settings/settings";
import { usePalette } from "../ui";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/typography";
import { getBottomContentPadding } from "../../theme/layout";
import type { BlockedUserItem } from "../../lib/api/privacy.api";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import { BlockedContactsSkeleton } from "./PrivacySkeletons";

type Props = {
  onBack: () => void;
};

export function BlockedContactsView({ onBack }: Props) {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const {
    blockedUsers,
    contacts,
    contactsLoaded,
    contactsError,
    loadingBlocked,
    loadingContacts,
    savingCount,
    blockedError,
  } = usePrivacyStore();

  const [tab, setTab] = useState<"blocked" | "add">("blocked");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [confirmUnblock, setConfirmUnblock] = useState<BlockedUserItem | null>(
    null,
  );
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [hasLoadedBlocked, setHasLoadedBlocked] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const initialBlockedLoading =
    tab === "blocked" &&
    blockedUsers.length === 0 &&
    (loadingBlocked || !hasLoadedBlocked) &&
    !blockedError;

  const initialContactsLoading =
    tab === "add" &&
    !contactsLoaded &&
    (loadingContacts || !contactsError);

  useEffect(() => {
    void privacyStore.fetchBlockedUsers().finally(() => {
      setHasLoadedBlocked(true);
    });
  }, []);

  useEffect(() => {
    if (tab === "add" && !contactsLoaded) {
      void privacyStore.fetchContacts();
    }
  }, [tab, contactsLoaded]);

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

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (tab === "blocked") {
        await privacyStore.fetchBlockedUsers();
      } else {
        await privacyStore.fetchContacts(true);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleUnblock = async (user: BlockedUserItem) => {
    if (pendingId !== null || savingCount > 0) return;
    setPendingId(user.id);
    try {
      const ok = await privacyStore.unblockUser(user.id);
      if (ok) setConfirmUnblock(null);
    } finally {
      setPendingId(null);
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

  if (initialBlockedLoading) {
    return <BlockedContactsSkeleton includeHeader includeControls />;
  }

  return (
    <SafeAreaView edges={["top"]} style={[s.safe, { backgroundColor: p.bg }]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        icon="ban-outline"
        title="Blocked contacts"
        subtitle="Manage accounts you have blocked"
        onBack={onBack}
        sairaOnly
        right={
          <HeaderPill
            icon={blockedUsers.length > 0 ? "ban-outline" : "checkmark-circle"}
            label={
              blockedUsers.length > 0
                ? `${blockedUsers.length} blocked`
                : "None"
            }
            color={blockedUsers.length > 0 ? DANGER : p.muted}
          />
        }
      />

      <KeyboardAvoidingView
        style={st.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={[st.controls, { borderBottomColor: p.line }]}>
          <SectionTitle
            title={tab === "blocked" ? "Blocked list" : "Available contacts"}
            icon="people-outline"
            sairaOnly
            hint={
              tab === "blocked"
                ? `${blockedUsers.length} blocked`
                : `${blockableContacts.length} available`
            }
          />

          <View
            style={[
              st.tabTrack,
              { backgroundColor: p.surface, borderColor: p.line },
            ]}
          >
            <Pressable
              onPress={() => {
                setTab("blocked");
                setSearchQuery("");
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === "blocked" }}
              style={({ pressed }) => [
                st.tabBtn,
                tab === "blocked" && {
                  backgroundColor: p.card,
                  borderColor: p.line,
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <SairaText
                style={[
                  st.tabText,
                  { color: tab === "blocked" ? p.text : p.muted },
                ]}
              >
                Blocked ({blockedUsers.length})
              </SairaText>
            </Pressable>

            <Pressable
              onPress={() => {
                setTab("add");
                setSearchQuery("");
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === "add" }}
              style={({ pressed }) => [
                st.tabBtn,
                tab === "add" && {
                  backgroundColor: p.card,
                  borderColor: p.line,
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <SairaText
                style={[
                  st.tabText,
                  { color: tab === "add" ? p.text : p.muted },
                ]}
              >
                Block a Contact
              </SairaText>
            </Pressable>
          </View>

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
              placeholder={
                tab === "blocked"
                  ? "Search blocked contacts…"
                  : "Search contacts to block…"
              }
              placeholderTextColor={p.muted}
              style={[st.searchInput, { color: p.text }]}
              autoCorrect={false}
              autoCapitalize="none"
              accessibilityLabel="Search blocked contacts"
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
        </View>

        <View style={st.body}>
          {tab === "blocked" ? (
            blockedError ? (
              <View style={st.centerBox}>
                <Banner tone="danger" text={blockedError} sairaOnly />
                <ActionButton
                  label="Retry"
                  icon="refresh-outline"
                  variant="ghost"
                  onPress={() => {
                    setHasLoadedBlocked(false);
                    void privacyStore.fetchBlockedUsers().finally(() => {
                      setHasLoadedBlocked(true);
                    });
                  }}
                />
              </View>
            ) : filteredBlocked.length === 0 ? (
              <View style={st.centerBox}>
                <View style={[st.emptyIcon, { backgroundColor: p.surface }]}>
                  <Ionicons
                    name="person-remove-outline"
                    size={26}
                    color={p.muted}
                  />
                </View>
                <SairaText style={[st.emptyTitle, { color: p.text }]}>
                  No blocked contacts
                </SairaText>
                <SairaText
                  style={[st.sub, { color: p.muted, textAlign: "center" }]}
                >
                  {searchQuery
                    ? "No matches found"
                    : "Contacts you block will appear here."}
                </SairaText>
              </View>
            ) : (
              <FlatList
                data={filteredBlocked}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => {
                      void handleRefresh();
                    }}
                    tintColor={p.primary}
                    colors={[p.primary]}
                  />
                }
                contentContainerStyle={[
                  st.listContent,
                  { paddingBottom: getBottomContentPadding(insets.bottom, 20, 24) },
                ]}
                renderItem={({ item }) => (
                  <SettingsGroup compact>
                    <View style={st.userRow}>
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
                          <SairaText
                            style={[st.avatarInitial, { color: DANGER }]}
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
                        ) : item.email ? (
                          <SairaText
                            style={[st.rowHandle, { color: p.muted }]}
                            numberOfLines={1}
                          >
                            {item.email}
                          </SairaText>
                        ) : null}
                      </View>

                      <ActionButton
                        label="Unblock"
                        variant="ghost"
                        onPress={() => setConfirmUnblock(item)}
                        disabled={savingCount > 0 || pendingId === item.id}
                        accessibilityLabel={`Unblock ${item.fullName}`}
                      />
                    </View>
                  </SettingsGroup>
                )}
              />
            )
          ) : initialContactsLoading ? (
            <BlockedContactsSkeleton
              includeHeader={false}
              includeControls={false}
              rowCount={5}
            />
          ) : contactsError ? (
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
          ) : blockableContacts.length === 0 ? (
            <View style={st.centerBox}>
              <View style={[st.emptyIcon, { backgroundColor: p.surface }]}>
                <Ionicons name="people-outline" size={26} color={p.muted} />
              </View>
              <SairaText style={[st.emptyTitle, { color: p.text }]}>
                No contacts available to block
              </SairaText>
              <SairaText
                style={[st.sub, { color: p.muted, textAlign: "center" }]}
              >
                {searchQuery
                  ? "No contacts match your search"
                  : "All your contacts are either blocked or none exist yet"}
              </SairaText>
            </View>
          ) : (
            <FlatList
              data={blockableContacts}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => {
                    void handleRefresh();
                  }}
                  tintColor={p.primary}
                  colors={[p.primary]}
                />
              }
              contentContainerStyle={[
                st.listContent,
                { paddingBottom: getBottomContentPadding(insets.bottom, 20, 24) },
              ]}
              renderItem={({ item }) => (
                <SettingsGroup compact>
                  <View style={st.userRow}>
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
                        <SairaText
                          style={[st.avatarInitial, { color: p.primary }]}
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

                    <Pressable
                      onPress={() => {
                        void handleBlock(item);
                      }}
                      disabled={savingCount > 0 || pendingId === item.id}
                      hitSlop={4}
                      accessibilityRole="button"
                      accessibilityLabel={`Block ${item.fullName}`}
                      style={({ pressed }) => [
                        st.blockBtn,
                        {
                          backgroundColor: alpha(DANGER, 0.12),
                          borderColor: alpha(DANGER, 0.25),
                          opacity: pendingId === item.id ? 0.5 : 1,
                        },
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <SairaText style={[st.unblockText, { color: DANGER }]}>
                        {pendingId === item.id ? "Blocking…" : "Block"}
                      </SairaText>
                    </Pressable>
                  </View>
                </SettingsGroup>
              )}
            />
          )}

          {confirmUnblock ? (
            <View style={[st.confirmOverlay, { backgroundColor: p.backdrop }]}>
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => {
                  if (pendingId === null) setConfirmUnblock(null);
                }}
              />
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
                  <Ionicons
                    name="alert-circle-outline"
                    size={24}
                    color={DANGER}
                  />
                </View>
                <SairaText style={[st.confirmTitle, { color: p.text }]}>
                  Unblock {confirmUnblock.fullName}?
                </SairaText>
                <SairaText
                  style={[st.sub, { color: p.muted, textAlign: "center" }]}
                >
                  They will be able to send you messages and call you again.
                </SairaText>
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
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  flex: { flex: 1 },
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
  tabTrack: {
    flexDirection: "row",
    padding: 3,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  tabText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    includeFontPadding: false,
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
  userRow: {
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
  blockBtn: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  unblockText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  confirmOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  confirmCard: {
    width: "100%",
    maxWidth: 340,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 20,
    alignItems: "center",
    gap: 10,
  },
  confirmIcon: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmTitle: {
    fontFamily: fonts.bold,
    fontSize: 16,
    textAlign: "center",
  },
  confirmBtns: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
    marginTop: 6,
  },
});
