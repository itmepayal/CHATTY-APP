import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, BackHandler, FlatList, Pressable, RefreshControl, SectionList, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { alpha } from "../theme/theme";
import {
  Avatar,
  EmptyState,
  HeaderButton,
  ListRow,
  PreviewText,
  PrimaryButton,
  Screen,
  ScreenTop,
  SearchBar,
  SectionHeader,
  Separator,
  TabPills,
  Text,
  Tint,
  UiPalette,
  fonts,
  listContentStyle,
  radius,
  space,
  usePalette,
  useReduceMotion,
  useScrolled,
  secondaryFonts,
} from "../components/ui";
import AppAlert from "../components/common/AppAlert";
import {
  MAX_BULK_CONTACTS,
  type BulkAddContactsResult,
  type ContactUser,
  type SearchedUser,
} from "../lib/api/contacts.api";
import {
  useAcceptRequest,
  useBulkAddContacts,
  useCancelRequest,
  useContactRequests,
  useContactSearch,
  useContactsList,
  useRejectRequest,
  useSendRequest,
} from "../hooks/useContacts";
import { useAppLock } from "../hooks/useAppLock";
import { useToast } from "../hooks/useToast";
import {
  getAvatarTint,
  getContactDisplayName,
} from "../lib/contacts/contactHelpers";
import { ChatListSkeletons } from "../components/contacts/ContactSkeletons";

const TABS = ["All", "Online"] as const;
type Tab = (typeof TABS)[number];

type BulkSummaryModalState = {
  result: BulkAddContactsResult;
  selectedUsers: SearchedUser[];
} | null;

const SearchResultRow = memo(function SearchResultRow({
  item,
  p,
  s,
  bulkMode,
  selected,
  sending,
  accepting,
  rejecting,
  cancelling,
  onToggleSelect,
  onOpenProfile,
  onOpenChat,
  onSendRequest,
  onAccept,
  onReject,
  onCancel,
}: {
  item: SearchedUser;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
  bulkMode: boolean;
  selected: boolean;
  sending: boolean;
  accepting: boolean;
  rejecting: boolean;
  cancelling: boolean;
  onToggleSelect: (user: SearchedUser) => void;
  onOpenProfile: (userId: string) => void;
  onOpenChat: (userId: string) => void;
  onSendRequest: (user: SearchedUser) => void;
  onAccept: (user: SearchedUser) => void;
  onReject: (user: SearchedUser) => void;
  onCancel: (user: SearchedUser) => void;
}) {
  const tint = getAvatarTint(item.id);
  const rel = item.relationship ?? (item.isContact ? "connected" : "none");
  const selectable = rel !== "connected" && rel !== "blocked";

  return (
    <Pressable
      onPress={() => {
        if (bulkMode) {
          if (selectable) onToggleSelect(item);
          return;
        }
        onOpenProfile(item.id);
      }}
      accessibilityRole="button"
      accessibilityState={bulkMode ? { selected } : undefined}
      accessibilityLabel={`${item.fullName}, @${item.username}`}
      style={({ pressed }) => [
        s.searchRow,
        selected && { backgroundColor: alpha(p.primary, 0.08) },
        pressed && { backgroundColor: p.pressed },
      ]}
    >
      {bulkMode && (
        <View
          style={[
            s.checkbox,
            {
              borderColor: selected ? p.primary : p.muted,
              backgroundColor: selected ? p.primary : "transparent",
              opacity: selectable ? 1 : 0.35,
            },
          ]}
        >
          {selected && <Ionicons name="checkmark" size={14} color={p.onPrimary} />}
        </View>
      )}

      <Avatar name={item.fullName} uri={item.avatar?.url} tint={tint} size={46} />
      <View style={s.searchInfo}>
        <SairaText style={s.searchName} numberOfLines={1}>
          {item.fullName}
        </SairaText>
        <SairaText style={s.searchSub} numberOfLines={1}>
          @{item.username}
          {typeof item.mutualCount === "number" && item.mutualCount > 0
            ? ` · ${item.mutualCount} mutual`
            : ""}
        </SairaText>
      </View>

      {bulkMode ? (
        !selectable ? (
          <View style={s.pillMuted}>
            <SairaText style={s.pillMutedText}>
              {rel === "connected" ? "In contacts" : "Blocked"}
            </SairaText>
          </View>
        ) : null
      ) : rel === "connected" ? (
        <Pressable
          onPress={() => onOpenChat(item.id)}
          accessibilityRole="button"
          accessibilityLabel={`In contacts, message ${item.fullName}`}
          style={s.pillSecondary}
        >
          <SairaText style={s.pillSecondaryText}>In Contacts</SairaText>
        </Pressable>
      ) : rel === "request_sent" ? (
        <Pressable
          onPress={() => onCancel(item)}
          disabled={cancelling}
          accessibilityRole="button"
          accessibilityLabel={`Cancel request to ${item.fullName}`}
          style={s.pillMuted}
        >
          {cancelling ? (
            <ActivityIndicator size="small" color={p.text2} />
          ) : (
            <SairaText style={s.pillMutedText}>Request Sent</SairaText>
          )}
        </Pressable>
      ) : rel === "incoming_request" ? (
        <View style={s.incomingActions}>
          <Pressable
            onPress={() => onReject(item)}
            disabled={accepting || rejecting}
            accessibilityRole="button"
            accessibilityLabel={`Reject request from ${item.fullName}`}
            style={[s.pillDanger, (accepting || rejecting) && { opacity: 0.6 }]}
          >
            {rejecting ? (
              <ActivityIndicator size="small" color={p.danger} />
            ) : (
              <SairaText style={[s.pillMutedText, { color: p.danger }]}>Reject</SairaText>
            )}
          </Pressable>
          <Pressable
            onPress={() => onAccept(item)}
            disabled={accepting || rejecting}
            accessibilityRole="button"
            accessibilityLabel={`Accept request from ${item.fullName}`}
            style={[s.pillPrimary, (accepting || rejecting) && { opacity: 0.6 }]}
          >
            {accepting ? (
              <ActivityIndicator size="small" color={p.onPrimary} />
            ) : (
              <SairaText style={s.pillPrimaryText}>Accept</SairaText>
            )}
          </Pressable>
        </View>
      ) : rel === "blocked" ? (
        <View style={s.pillMuted}>
          <SairaText style={[s.pillMutedText, { color: p.danger }]}>Blocked</SairaText>
        </View>
      ) : (
        <Pressable
          onPress={() => onSendRequest(item)}
          disabled={sending}
          accessibilityRole="button"
          accessibilityLabel={`Send contact request to ${item.fullName}`}
          style={s.pillPrimary}
        >
          {sending ? (
            <ActivityIndicator size="small" color={p.onPrimary} />
          ) : (
            <SairaText style={s.pillPrimaryText}>Add</SairaText>
          )}
        </Pressable>
      )}
    </Pressable>
  );
});

export default function NewChat() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const toast = useToast();
  const reduceMotion = useReduceMotion();
  const { scrolled, onScroll } = useScrolled();
  const { isLocked, isConfigured } = useAppLock();

  const {
    contacts,
    loading: loadingContacts,
    refresh: refreshContacts,
  } = useContactsList();
  const { incomingCount, outgoing } = useContactRequests();
  const { sendRequest, isSending } = useSendRequest();
  const { acceptRequest, isAccepting } = useAcceptRequest();
  const { rejectRequest, isRejecting } = useRejectRequest();
  const { cancelRequest, isCancelling } = useCancelRequest();
  const { bulkAddContacts, isPending: bulkPending } = useBulkAddContacts();

  const {
    query,
    setQuery,
    trimmedQuery,
    isSearchActive: isUserSearchActive,
    results: searchResults,
    loading: searching,
    error: searchError,
    retry: retrySearch,
    updateResultUser,
  } = useContactSearch({ debounceMs: 300 });

  const [tab, setTab] = useState<Tab>("All");
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Record<string, SearchedUser>>({});
  const [bulkSummary, setBulkSummary] = useState<BulkSummaryModalState>(null);

  const go = useCallback(
    (path: string) => router.push(path as never),
    [router],
  );

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/chats" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler?.addEventListener?.("hardwareBackPress", handleBack);
      return () => sub?.remove?.();
    }, [handleBack]),
  );

  useEffect(() => {
    if (!isUserSearchActive && bulkMode) {
      setBulkMode(false);
      setSelectedMap({});
    }
  }, [isUserSearchActive, bulkMode]);

  const selectedUsers = useMemo(() => Object.values(selectedMap), [selectedMap]);
  const selectedCount = selectedUsers.length;

  const toggleSelectUser = useCallback(
    (user: SearchedUser) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setSelectedMap((prev) => {
        if (prev[user.id]) {
          const next = { ...prev };
          delete next[user.id];
          return next;
        }
        if (Object.keys(prev).length >= MAX_BULK_CONTACTS) {
          toast.warning(`You can select up to ${MAX_BULK_CONTACTS} contacts at once.`);
          return prev;
        }
        return { ...prev, [user.id]: user };
      });
    },
    [toast],
  );

  const handleBulkAdd = useCallback(async () => {
    if (selectedCount === 0 || bulkPending) return;
    const snapshotUsers = [...selectedUsers];
    const ids = snapshotUsers.map((u) => u.id);
    try {
      const res = await bulkAddContacts(ids);
      setBulkMode(false);
      setSelectedMap({});
      retrySearch();
      setBulkSummary({ result: res, selectedUsers: snapshotUsers });

      if (res.addedCount > 0 && res.skippedCount === 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        toast.success(
          `Added ${res.addedCount} ${res.addedCount === 1 ? "contact" : "contacts"}.`,
        );
      } else if (res.addedCount > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        toast.info(
          `Added ${res.addedCount}, skipped ${res.skippedCount}.`,
        );
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        toast.warning("No new contacts were added.");
      }
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      toast.error(err?.message || "Bulk add failed.");
    }
  }, [selectedCount, bulkPending, selectedUsers, bulkAddContacts, retrySearch, toast]);

  const onlineCount = useMemo(
    () => contacts.filter((c) => c.isOnline).length,
    [contacts],
  );

  const sections = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    const filtered = contacts
      .filter((c) => {
        if (tab === "Online" && !c.isOnline) return false;
        if (!q) return true;
        return (
          c.fullName.toLowerCase().includes(q) ||
          (c.nickname || "").toLowerCase().includes(q) ||
          c.username.toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        getContactDisplayName(a, a.nickname).localeCompare(
          getContactDisplayName(b, b.nickname),
        ),
      );

    const groups = new Map<string, ContactUser[]>();
    for (const c of filtered) {
      const name = getContactDisplayName(c, c.nickname);
      const letter = (name.charAt(0) || "#").toUpperCase();
      const list = groups.get(letter);
      if (list) list.push(c);
      else groups.set(letter, [c]);
    }
    return Array.from(groups.entries()).map(([title, data]) => ({
      title,
      data,
    }));
  }, [contacts, tab, trimmedQuery]);

  const handleSendRequest = useCallback(
    async (user: SearchedUser) => {
      if (isSending(user.id)) return;
      try {
        const res = await sendRequest(user.id);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        updateResultUser(user.id, (u) => ({
          ...u,
          isContact: res.status === "accepted",
          relationship:
            res.status === "accepted" ? "connected" : "request_sent",
          requestId: res.requestId,
        }));
        toast.success(
          res.status === "accepted"
            ? `${user.fullName} added to your contacts!`
            : `Contact request sent to ${user.fullName}.`,
        );
      } catch (err: any) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        toast.error(err?.message || "Failed to send contact request.");
      }
    },
    [isSending, sendRequest, toast, updateResultUser],
  );

  const handleAcceptFromSearch = useCallback(
    async (user: SearchedUser) => {
      if (!user.requestId || isAccepting(user.requestId)) return;
      try {
        await acceptRequest(user.requestId);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        updateResultUser(user.id, (u) => ({
          ...u,
          isContact: true,
          relationship: "connected",
          requestId: null,
        }));
        toast.success(`${user.fullName} is now in your contacts.`);
      } catch (err: any) {
        toast.error(err?.message || "Failed to accept request.");
      }
    },
    [acceptRequest, isAccepting, toast, updateResultUser],
  );

  const handleRejectFromSearch = useCallback(
    async (user: SearchedUser) => {
      if (!user.requestId || isRejecting(user.requestId)) return;
      try {
        await rejectRequest(user.requestId);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        updateResultUser(user.id, (u) => ({
          ...u,
          isContact: false,
          relationship: "none",
          requestId: null,
        }));
        toast.info("Contact request declined.");
      } catch (err: any) {
        toast.error(err?.message || "Failed to reject request.");
      }
    },
    [rejectRequest, isRejecting, toast, updateResultUser],
  );

  const handleCancelFromSearch = useCallback(
    async (user: SearchedUser) => {
      const reqId =
        user.requestId ||
        outgoing.find((r) => r.recipient.id === user.id)?.requestId ||
        null;
      if (!reqId || isCancelling(reqId)) return;
      try {
        await cancelRequest(reqId);
        updateResultUser(user.id, (u) => ({
          ...u,
          relationship: "none",
          requestId: null,
        }));
        toast.info("Contact request cancelled.");
      } catch (err: any) {
        toast.error(err?.message || "Failed to cancel request.");
      }
    },
    [cancelRequest, isCancelling, outgoing, toast, updateResultUser],
  );

  const lockedOut = isLocked && isConfigured;

  const bulkSummaryMessage = useMemo(() => {
    if (!bulkSummary) return undefined;
    const { result, selectedUsers: picked } = bulkSummary;
    const lines = [
      `Selected: ${picked.length}`,
      `Added: ${result.addedCount}`,
    ];
    if (result.alreadyExistsCount > 0) {
      lines.push(`Already in contacts: ${result.alreadyExistsCount}`);
    }
    if (result.blockedCount > 0) {
      lines.push(`Blocked/unavailable: ${result.blockedCount}`);
    }
    if (result.invalidCount > 0) {
      lines.push(`Invalid or not found: ${result.invalidCount}`);
    }
    if (picked.length > 0 && picked.length <= 5) {
      lines.push(`Users: ${picked.map((u) => u.fullName).join(", ")}`);
    }
    return lines.join("\n");
  }, [bulkSummary]);

  return (
    <Screen>
      <ScreenTop
        title="New chat & People"
        subtitle={
          lockedOut
            ? "App Lock active"
            : `${contacts.length} contacts · ${onlineCount} online`
        }
        scrolled={scrolled}
        actions={
          <HeaderButton icon="close" label="Close" onPress={handleBack} />
        }
      >
        {!lockedOut && (
          <>
            <SearchBar
              value={query}
              onChangeText={setQuery}
              placeholder="Search people by name, @username, or email"
              label="Search people and contacts"
            />
            {!isUserSearchActive && (
              <TabPills tabs={TABS} active={tab} onChange={setTab} />
            )}
          </>
        )}
      </ScreenTop>

      {lockedOut ? (
        <View style={s.centerWrap}>
          <EmptyState
            icon="lock-closed-outline"
            title="Contacts Hidden"
            subtitle="Unlock Chatty to search people or start a new chat."
          />
        </View>
      ) : isUserSearchActive ? (
        searching && searchResults.length === 0 ? (
          <ChatListSkeletons count={5} />
        ) : searchError ? (
          <View style={s.centerWrap}>
            <EmptyState
              icon="alert-circle-outline"
              title="Search failed"
              subtitle={searchError}
              action={
                <PrimaryButton
                  label="Retry"
                  icon="refresh"
                  onPress={retrySearch}
                  style={s.retryBtn}
                />
              }
            />
          </View>
        ) : (
          <>
            <FlatList
              data={searchResults}
              keyExtractor={(u) => u.id}
              onScroll={onScroll}
              scrollEventThrottle={16}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                listContentStyle,
                bulkMode && { paddingBottom: 96 + insets.bottom },
              ]}
              ItemSeparatorComponent={Separator}
              ListHeaderComponent={
                <View style={s.discoverHeader}>
                  <SectionHeader
                    title="Discover People"
                    count={searchResults.length}
                  />
                  {searchResults.length > 0 && (
                    <Pressable
                      onPress={() => {
                        setBulkMode((v) => !v);
                        setSelectedMap({});
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={
                        bulkMode ? "Exit bulk select mode" : "Select multiple users"
                      }
                      style={s.bulkToggleBtn}
                    >
                      <SairaText style={[s.bulkToggleText, { color: p.primary }]}>
                        {bulkMode ? "Cancel" : "Select"}
                      </SairaText>
                    </Pressable>
                  )}
                </View>
              }
              renderItem={({ item }) => (
                <SearchResultRow
                  item={item}
                  p={p}
                  s={s}
                  bulkMode={bulkMode}
                  selected={Boolean(selectedMap[item.id])}
                  sending={isSending(item.id)}
                  accepting={item.requestId ? isAccepting(item.requestId) : false}
                  rejecting={item.requestId ? isRejecting(item.requestId) : false}
                  cancelling={item.requestId ? isCancelling(item.requestId) : false}
                  onToggleSelect={toggleSelectUser}
                  onOpenProfile={(uid) => go(`/contact/${encodeURIComponent(uid)}`)}
                  onOpenChat={(uid) => go(`/chat/${encodeURIComponent(uid)}`)}
                  onSendRequest={(u) => void handleSendRequest(u)}
                  onAccept={(u) => void handleAcceptFromSearch(u)}
                  onReject={(u) => void handleRejectFromSearch(u)}
                  onCancel={(u) => void handleCancelFromSearch(u)}
                />
              )}
              ListEmptyComponent={
                <EmptyState
                  icon="search"
                  title={`No users found for “${trimmedQuery}”`}
                  subtitle="Try searching by exact username, full name, or email."
                />
              }
            />

            {bulkMode && (
              <View
                style={[
                  s.bulkBar,
                  {
                    paddingBottom: Math.max(insets.bottom, 12),
                    backgroundColor: p.card,
                    borderTopColor: p.line,
                  },
                ]}
              >
                <View style={s.bulkMeta}>
                  <SairaText style={s.bulkCountText}>
                    {selectedCount} selected
                  </SairaText>
                  {selectedCount > 0 && (
                    <Pressable
                      onPress={() => setSelectedMap({})}
                      accessibilityRole="button"
                      accessibilityLabel="Clear selection"
                    >
                      <SairaText style={[s.bulkClearText, { color: p.primary }]}>
                        Clear
                      </SairaText>
                    </Pressable>
                  )}
                </View>

                <Pressable
                  onPress={() => void handleBulkAdd()}
                  disabled={selectedCount === 0 || bulkPending}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${selectedCount} contacts`}
                  style={({ pressed }) => [
                    s.bulkAddBtn,
                    (selectedCount === 0 || bulkPending) && { opacity: 0.45 },
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  {bulkPending ? (
                    <ActivityIndicator size="small" color={p.onPrimary} />
                  ) : (
                    <SairaText style={s.bulkAddBtnText}>
                      {selectedCount > 0
                        ? `Add ${selectedCount} contact${selectedCount === 1 ? "" : "s"}`
                        : "Select users"}
                    </SairaText>
                  )}
                </Pressable>
              </View>
            )}
          </>
        )
      ) : loadingContacts && contacts.length === 0 ? (
        <ChatListSkeletons count={6} />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(c) => c.id}
          stickySectionHeadersEnabled={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={listContentStyle}
          refreshControl={
            <RefreshControl
              refreshing={loadingContacts}
              onRefresh={() => void refreshContacts()}
              tintColor={p.primary}
              colors={[p.primary]}
            />
          }
          ListHeaderComponent={
            !trimmedQuery && tab === "All" ? (
              <View>
                <ListRow
                  index={0}
                  reduceMotion={reduceMotion}
                  avatar={
                    <Avatar
                      icon="people"
                      tint={["#EDE9FE", "#6D28D9"] as Tint}
                    />
                  }
                  title="New group"
                  titleStrong
                  onPress={() => go("/new-group")}
                  accessibilityLabel="New group. Chat with several people at once"
                >
                  <PreviewText>Chat with several people at once</PreviewText>
                </ListRow>
                <Separator />
                <ListRow
                  index={1}
                  reduceMotion={reduceMotion}
                  avatar={
                    <Avatar
                      icon="person-add"
                      tint={["#D1FAE5", "#047857"] as Tint}
                    />
                  }
                  title="Contact requests"
                  titleStrong
                  onPress={() => go("/contact-requests")}
                  accessibilityLabel={`Contact requests. ${incomingCount} incoming`}
                >
                  <PreviewText>
                    {incomingCount > 0
                      ? `${incomingCount} incoming request${incomingCount > 1 ? "s" : ""}`
                      : "View incoming, sent, and history"}
                  </PreviewText>
                </ListRow>
                <Separator />
              </View>
            ) : undefined
          }
          renderSectionHeader={({ section }) => (
            <SectionHeader title={section.title} />
          )}
          renderItem={({ item, index }) => {
            const display = getContactDisplayName(item, item.nickname);
            const avatarUri = !item.isPhotoRestricted
              ? item.avatar?.url
              : null;
            return (
              <ListRow
                index={index + 2}
                reduceMotion={reduceMotion}
                avatar={
                  <Avatar
                    name={display}
                    uri={avatarUri}
                    tint={getAvatarTint(item.id)}
                    online={item.isOnline}
                  />
                }
                title={display}
                onPress={() => go(`/contact/${encodeURIComponent(item.id)}`)}
                accessibilityHint="Opens contact profile"
                accessibilityLabel={`${display}. ${
                  item.isOnline ? "Online" : item.bio || `@${item.username}`
                }`}
              >
                <PreviewText accent={item.isOnline}>
                  {item.isOnline
                    ? "Online"
                    : item.bio || (item.username ? `@${item.username}` : "Contact")}
                </PreviewText>
              </ListRow>
            );
          }}
          ItemSeparatorComponent={Separator}
          ListEmptyComponent={
            <EmptyState
              icon="people-outline"
              title="No contacts yet"
              subtitle="Type at least 2 characters above to search for people and send contact requests."
            />
          }
        />
      )}

      <AppAlert
        visible={Boolean(bulkSummary)}
        type={
          bulkSummary?.result.addedCount === 0
            ? "warning"
            : (bulkSummary?.result.skippedCount ?? 0) > 0
              ? "info"
              : "success"
        }
        title={
          bulkSummary?.result.addedCount === 0
            ? "No contacts added"
            : (bulkSummary?.result.skippedCount ?? 0) > 0
              ? "Bulk add partially completed"
              : "Contacts added"
        }
        message={bulkSummaryMessage}
        onClose={() => setBulkSummary(null)}
        buttons={[{ text: "OK", variant: "primary" }]}
      />
    </Screen>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    centerWrap: {
      flex: 1,
      justifyContent: "center",
    },
    searchRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: space.screen,
      paddingVertical: 12,
      gap: 12,
    },
    searchInfo: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    searchName: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.text,
      includeFontPadding: false,
    },
    searchSub: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      color: p.muted,
      includeFontPadding: false,
    },
    pillPrimary: {
      minWidth: 74,
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: p.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    pillPrimaryText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: p.onPrimary,
      includeFontPadding: false,
    },
    pillSecondary: {
      minWidth: 74,
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: alpha(p.primary, 0.12),
      alignItems: "center",
      justifyContent: "center",
    },
    pillSecondaryText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: p.primary,
      includeFontPadding: false,
    },
    pillMuted: {
      minWidth: 74,
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
    },
    pillMutedText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: p.text2,
      includeFontPadding: false,
    },
    pillDanger: {
      minWidth: 66,
      minHeight: 44,
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      backgroundColor: p.dangerBg,
      alignItems: "center",
      justifyContent: "center",
    },
    incomingActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    retryBtn: {
      marginTop: 14,
    },
    discoverHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingRight: space.screen,
    },
    bulkToggleBtn: {
      minHeight: 44,
      minWidth: 56,
      paddingHorizontal: 10,
      justifyContent: "center",
      alignItems: "flex-end",
    },
    bulkToggleText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      includeFontPadding: false,
    },
    checkbox: {
      width: 24,
      height: 24,
      borderRadius: RADIUS.full,
      borderWidth: 2,
      alignItems: "center",
      justifyContent: "center",
    },
    bulkBar: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: space.screen,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      gap: 12,
    },
    bulkMeta: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    bulkCountText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.text,
      includeFontPadding: false,
    },
    bulkClearText: {
      fontFamily: fonts.medium,
      fontSize: 13,
      includeFontPadding: false,
    },
    bulkAddBtn: {
      minHeight: 46,
      paddingHorizontal: 18,
      borderRadius: radius.control,
      backgroundColor: p.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    bulkAddBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.onPrimary,
      includeFontPadding: false,
    },
  });
