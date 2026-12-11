import { RADIUS } from "../theme/radius";
import { getBottomSafeAreaPadding } from "../theme/layout";
import { SairaText } from "../components/ui/SairaText";
import React, { memo, useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as Haptics from "expo-haptics";
import { alpha } from "../theme/theme";
import {
  Avatar,
  type IconName,
  type Tint,
  UiPalette,
  fonts,
  listContentStyle,
  radius,
  space,
  usePalette,
  useScrolled,
} from "../components/ui";
import { SettingsHeader } from "../components/settings/SettingHeader";
import {
  ActionButton,
  Setting,
  SettingsGroup,
  Segmented,
  useSettingsStyles,
} from "../components/settings/settings";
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
import { getContactDisplayName } from "../lib/contacts/contactHelpers";
import { privacyStore, usePrivacyStore } from "../lib/privacy/privacyStore";

const TABS = ["All", "Online"] as const;
type Tab = (typeof TABS)[number];

/* ------------------------------------------------------------------ */
/* Small UI pieces                                                     */
/* ------------------------------------------------------------------ */

function ContactsEmptyState({
  icon,
  title,
  subtitle,
  action,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  const p = usePalette();
  return (
    <SettingsGroup style={emptyStyles.wrap}>
      <View
        style={[emptyStyles.icon, { backgroundColor: alpha(p.primary, 0.12) }]}
      >
        <Ionicons name={icon} size={28} color={p.primary} />
      </View>
      <SairaText style={[emptyStyles.title, { color: p.text }]}>
        {title}
      </SairaText>
      <SairaText style={[emptyStyles.subtitle, { color: p.muted }]}>
        {subtitle}
      </SairaText>
      {!!action && <View style={emptyStyles.action}>{action}</View>}
    </SettingsGroup>
  );
}

function ContactsLoading({ count }: { count: number }) {
  const p = usePalette();
  return (
    <View style={local.loadingList}>
      {Array.from({ length: count }, (_, i) => (
        <SettingsGroup key={i} compact style={local.loadingCard}>
          <View style={local.loadingRow}>
            <View
              style={[local.loadingAvatar, { backgroundColor: p.surface }]}
            />
            <View style={local.loadingText}>
              <View
                style={[local.loadingLine, { backgroundColor: p.surface }]}
              />
              <View
                style={[local.loadingLineShort, { backgroundColor: p.surface }]}
              />
            </View>
          </View>
        </SettingsGroup>
      ))}
    </View>
  );
}

const emptyStyles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    paddingVertical: 36,
    paddingHorizontal: 32,
  },
  icon: {
    width: 64,
    height: 64,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  title: { fontSize: 16, fontFamily: fonts.semiBold, textAlign: "center" },
  subtitle: {
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 6,
  },
  action: { marginTop: 16 },
});

function QuickAction({
  icon,
  color,
  title,
  subtitle,
  badge,
  last,
  onPress,
  accessibilityLabel,
}: {
  icon: IconName;
  color: string;
  title: string;
  subtitle: string;
  badge?: number;
  last?: boolean;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  const p = usePalette();
  return (
    <Setting
      icon={icon}
      tint={[alpha(color, 0.14), color]}
      label={title}
      sub={subtitle}
      sairaOnly
      last={last}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      right={
        <View style={local.rowActions}>
          {!!badge && badge > 0 && (
            <View
              style={[local.badge, { backgroundColor: alpha(p.primary, 0.14) }]}
            >
              <SairaText style={[local.badgeText, { color: p.primary }]}>
                {badge > 99 ? "99+" : badge}
              </SairaText>
            </View>
          )}
          <Ionicons name="chevron-forward" size={16} color={p.muted} />
        </View>
      }
    />
  );
}

const ContactRow = memo(function ContactRow({
  item,
  last,
  isFavorite,
  onOpenProfile,
  onOpenChat,
  onToggleFavorite,
}: {
  item: ContactUser;
  last: boolean;
  isFavorite: boolean;
  onOpenProfile: (id: string) => void;
  onOpenChat: (id: string) => void;
  onToggleFavorite: (id: string, favorite: boolean) => void;
}) {
  const p = usePalette();
  const display = getContactDisplayName(item, item.nickname);
  const avatarUri = !item.isPhotoRestricted ? item.avatar?.url : null;
  const sub = item.isOnline
    ? "Online"
    : item.bio || (item.username ? `@${item.username}` : "Contact");

  return (
    <SettingsGroup compact style={local.contactCard}>
      <Setting
        leading={
          <Avatar
            name={display}
            uri={avatarUri}
            tint={[alpha(p.primary, 0.14), p.primary] as Tint}
            size={40}
            online={item.isOnline}
            sairaOnly
          />
        }
        label={display}
        sub={sub}
        sairaOnly
        subStyle={item.isOnline ? { color: p.primary } : undefined}
        labelNumberOfLines={1}
        subNumberOfLines={1}
        right={
          <View style={local.rowActions}>
            <Pressable
              onPress={() => onToggleFavorite(item.id, !isFavorite)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={
                isFavorite
                  ? `Remove ${display} from Favorites`
                  : `Add ${display} to Favorites`
              }
              style={local.chatBtn}
            >
              <Ionicons
                name={isFavorite ? "star" : "star-outline"}
                size={17}
                color={isFavorite ? p.primary : p.muted}
              />
            </Pressable>
            <Pressable
              onPress={() => onOpenChat(item.id)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Message ${display}`}
              style={local.chatBtn}
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={18}
                color={p.primary}
              />
            </Pressable>
            <Ionicons name="chevron-forward" size={16} color={p.muted} />
          </View>
        }
        onPress={() => onOpenProfile(item.id)}
        accessibilityLabel={`${display}. ${sub}`}
        last
      />
    </SettingsGroup>
  );
});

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
  const tint = [alpha(p.primary, 0.14), p.primary] as Tint;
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
          {selected && (
            <Ionicons name="checkmark" size={14} color={p.onPrimary} />
          )}
        </View>
      )}

      <Avatar
        name={item.fullName}
        uri={item.avatar?.url}
        tint={tint}
        size={46}
        sairaOnly
      />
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
          <SairaText style={s.pillSecondaryText}>Message</SairaText>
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
            <SairaText style={s.pillMutedText}>Requested</SairaText>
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
              <SairaText style={[s.pillMutedText, { color: p.danger }]}>
                Reject
              </SairaText>
            )}
          </Pressable>
          <Pressable
            onPress={() => onAccept(item)}
            disabled={accepting || rejecting}
            accessibilityRole="button"
            accessibilityLabel={`Accept request from ${item.fullName}`}
            style={[
              s.pillPrimary,
              (accepting || rejecting) && { opacity: 0.6 },
            ]}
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
          <SairaText style={[s.pillMutedText, { color: p.danger }]}>
            Blocked
          </SairaText>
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

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function NewChat() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const p = usePalette();
  const settingsStyles = useSettingsStyles();
  const privacyState = usePrivacyStore();
  const s = useMemo(() => makeStyles(p), [p]);
  const toast = useToast();
  const { onScroll } = useScrolled();
  const { isLocked, isConfigured } = useAppLock();

  const {
    contacts,
    count: contactsCount,
    loading: loadingContacts,
    loadingMore: loadingMoreContacts,
    hasMore: hasMoreContacts,
    error: contactsError,
    refresh: refreshContacts,
    loadMore: loadMoreContacts,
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
  const [selectedMap, setSelectedMap] = useState<Record<string, SearchedUser>>(
    {},
  );
  const [bulkSummary, setBulkSummary] = useState<BulkSummaryModalState>(null);

  const go = useCallback(
    (path: string) => router.push(path as never),
    [router],
  );
  const openProfile = useCallback(
    (id: string) => go(`/contact/${encodeURIComponent(id)}`),
    [go],
  );
  const openChat = useCallback(
    (id: string) => go(`/chat/${encodeURIComponent(id)}`),
    [go],
  );

  const onSearchQueryChange = useCallback(
    (value: string) => {
      setQuery(value);
      if (value.trim().length < 2) {
        setBulkMode(false);
        setSelectedMap({});
      }
    },
    [setQuery],
  );

  const selectedUsers = useMemo(
    () => Object.values(selectedMap),
    [selectedMap],
  );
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
          toast.warning(
            `You can select up to ${MAX_BULK_CONTACTS} contacts at once.`,
          );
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
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
        toast.success(
          `Added ${res.addedCount} ${res.addedCount === 1 ? "contact" : "contacts"}.`,
        );
      } else if (res.addedCount > 0) {
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning,
        ).catch(() => {});
        toast.info(`Added ${res.addedCount}, skipped ${res.skippedCount}.`);
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
          () => {},
        );
        toast.warning("No new contacts were added.");
      }
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {},
      );
      toast.error(err?.message || "Bulk add failed.");
    }
  }, [
    selectedCount,
    bulkPending,
    selectedUsers,
    bulkAddContacts,
    retrySearch,
    toast,
  ]);

  const onlineCount = useMemo(
    () => contacts.filter((c) => c.isOnline).length,
    [contacts],
  );
  const favoriteCount = privacyState.favoriteUserIds.length;
  const toggleFavorite = useCallback((userId: string, favorite: boolean) => {
    void privacyStore.setUserFavorite(userId, favorite);
  }, []);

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
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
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
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
          () => {},
        );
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
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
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
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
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
    const lines = [`Selected: ${picked.length}`, `Added: ${result.addedCount}`];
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
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <SettingsHeader
        title="Contacts"
        subtitle="Manage and connect with your contacts."
        query={query}
        onChangeQuery={onSearchQueryChange}
        onBell={() => go("/notifications")}
        searchPlaceholder="Search by name, username, or email"
        searchAccessibilityLabel="Search people and contacts"
        sairaOnly
        showSearch={!lockedOut}
      />

      {/* Settings segmented filter */}
      {!lockedOut && !isUserSearchActive && (
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
          <Segmented
            value={tab}
            onChange={setTab}
            options={TABS.map((value) => ({
              value,
              label:
                value === "All"
                  ? `All (${contactsCount})`
                  : `Online (${onlineCount})`,
            }))}
          />
        </View>
      )}

      {lockedOut ? (
        <View style={s.centerWrap}>
          <ContactsEmptyState
            icon="lock-closed-outline"
            title="Contacts hidden"
            subtitle="Unlock Chatty to search people or start a new chat."
          />
        </View>
      ) : isUserSearchActive ? (
        searching && searchResults.length === 0 ? (
          <ContactsLoading count={5} />
        ) : searchError ? (
          <View style={s.centerWrap}>
            <ContactsEmptyState
              icon="alert-circle-outline"
              title="Search failed"
              subtitle={searchError}
              action={
                <ActionButton
                  label="Retry"
                  icon="refresh-outline"
                  variant="ghost"
                  onPress={retrySearch}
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
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                settingsStyles.content,
                listContentStyle,
                bulkMode && {
                  paddingBottom:
                    84 + getBottomSafeAreaPadding(insets.bottom),
                },
              ]}
              ItemSeparatorComponent={() => <View style={local.cardGap} />}
              ListHeaderComponent={
                <View style={s.discoverHeader}>
                  <View style={local.discoverTitleWrap}>
                    <SairaText style={settingsStyles.sectionLabel}>
                      DISCOVER PEOPLE
                    </SairaText>
                    <View
                      style={[
                        local.chipCount,
                        { backgroundColor: alpha(p.primary, 0.16) },
                      ]}
                    >
                      <SairaText
                        style={[local.chipCountText, { color: p.primary }]}
                      >
                        {searchResults.length}
                      </SairaText>
                    </View>
                  </View>
                  {searchResults.length > 0 && (
                    <Pressable
                      onPress={() => {
                        setBulkMode((v) => !v);
                        setSelectedMap({});
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={
                        bulkMode
                          ? "Exit bulk select mode"
                          : "Select multiple users"
                      }
                      style={s.bulkToggleBtn}
                    >
                      <SairaText
                        style={[s.bulkToggleText, { color: p.primary }]}
                      >
                        {bulkMode ? "Cancel" : "Select"}
                      </SairaText>
                    </Pressable>
                  )}
                </View>
              }
              renderItem={({ item }) => (
                <SettingsGroup compact style={local.searchCard}>
                  <SearchResultRow
                    item={item}
                    p={p}
                    s={s}
                    bulkMode={bulkMode}
                    selected={Boolean(selectedMap[item.id])}
                    sending={isSending(item.id)}
                    accepting={
                      item.requestId ? isAccepting(item.requestId) : false
                    }
                    rejecting={
                      item.requestId ? isRejecting(item.requestId) : false
                    }
                    cancelling={
                      item.requestId ? isCancelling(item.requestId) : false
                    }
                    onToggleSelect={toggleSelectUser}
                    onOpenProfile={openProfile}
                    onOpenChat={openChat}
                    onSendRequest={(u) => void handleSendRequest(u)}
                    onAccept={(u) => void handleAcceptFromSearch(u)}
                    onReject={(u) => void handleRejectFromSearch(u)}
                    onCancel={(u) => void handleCancelFromSearch(u)}
                  />
                </SettingsGroup>
              )}
              ListEmptyComponent={
                <ContactsEmptyState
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
                    paddingBottom: getBottomSafeAreaPadding(insets.bottom),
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
                      <SairaText
                        style={[s.bulkClearText, { color: p.primary }]}
                      >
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
        <ContactsLoading count={6} />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(c) => c.id}
          stickySectionHeadersEnabled
          onEndReached={() => {
            if (hasMoreContacts && !loadingMoreContacts) {
              void loadMoreContacts();
            }
          }}
          onEndReachedThreshold={0.5}
          onScroll={onScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[settingsStyles.content, listContentStyle]}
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
              <View style={local.headerBlocks}>
                <SairaText style={settingsStyles.sectionLabel}>
                  Contact overview
                </SairaText>
                <SettingsGroup compact style={local.overviewCard}>
                  <View style={local.overviewMetric}>
                    <SairaText style={[local.metricValue, { color: p.text }]}>
                      {contactsCount}
                    </SairaText>
                    <SairaText style={[local.metricLabel, { color: p.muted }]}>
                      Contacts
                    </SairaText>
                  </View>
                  <View
                    style={[local.metricDivider, { backgroundColor: p.line }]}
                  />
                  <View style={local.overviewMetric}>
                    <SairaText
                      style={[local.metricValue, { color: p.primary }]}
                    >
                      {onlineCount}
                    </SairaText>
                    <SairaText style={[local.metricLabel, { color: p.muted }]}>
                      Online
                    </SairaText>
                  </View>
                  <View
                    style={[local.metricDivider, { backgroundColor: p.line }]}
                  />
                  <View style={local.overviewMetric}>
                    <SairaText style={[local.metricValue, { color: p.text }]}>
                      {favoriteCount}
                    </SairaText>
                    <SairaText style={[local.metricLabel, { color: p.muted }]}>
                      Favorites
                    </SairaText>
                  </View>
                </SettingsGroup>
                <SairaText style={settingsStyles.sectionLabel}>
                  Quick links
                </SairaText>
                <SettingsGroup compact>
                  <QuickAction
                    icon="people"
                    color={p.primary}
                    title="New group"
                    subtitle="Chat with several people at once"
                    onPress={() => go("/new-group")}
                    accessibilityLabel="New group. Chat with several people at once"
                  />
                  <QuickAction
                    icon="person-add"
                    color={p.online}
                    title="Contact requests"
                    subtitle={
                      incomingCount > 0
                        ? `${incomingCount} incoming request${incomingCount > 1 ? "s" : ""}`
                        : "View incoming, sent, and history"
                    }
                    badge={incomingCount}
                    last
                    onPress={() => go("/contact-requests")}
                    accessibilityLabel={`Contact requests. ${incomingCount} incoming`}
                  />
                </SettingsGroup>
              </View>
            ) : undefined
          }
          renderSectionHeader={({ section }) => (
            <View style={[local.letterHeader, { backgroundColor: p.bg }]}>
              <SairaText style={settingsStyles.sectionLabel}>
                {section.title}
              </SairaText>
            </View>
          )}
          renderItem={({ item, index, section }) => (
            <ContactRow
              item={item}
              last={index === section.data.length - 1}
              isFavorite={privacyState.favoriteUserIds.includes(item.id)}
              onOpenProfile={openProfile}
              onOpenChat={openChat}
              onToggleFavorite={toggleFavorite}
            />
          )}
          ListFooterComponent={
            loadingMoreContacts ? (
              <View style={local.loadingMore}>
                <ActivityIndicator size="small" color={p.primary} />
                <SairaText style={{ color: p.muted, fontSize: 12 }}>
                  Loading more contacts
                </SairaText>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            contactsError ? (
              <ContactsEmptyState
                icon="alert-circle-outline"
                title="Could not load contacts"
                subtitle={contactsError}
                action={
                  <ActionButton
                    label="Try again"
                    icon="refresh-outline"
                    variant="ghost"
                    onPress={() => void refreshContacts()}
                  />
                }
              />
            ) : (
              <ContactsEmptyState
                icon="people-outline"
                title={
                  trimmedQuery
                    ? "No contacts found"
                    : tab === "Online"
                      ? "No one is online"
                      : "No contacts yet"
                }
                subtitle={
                  trimmedQuery
                    ? "Try another name or username."
                    : tab === "Online"
                      ? "Your online contacts will show up here."
                      : "Search for people by name or username to add them to your contacts."
                }
              />
            )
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
        sairaOnly
        buttons={[{ text: "OK", variant: "primary" }]}
      />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const local = StyleSheet.create({
  headerBlocks: { gap: 4 },
  overviewCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    marginBottom: 12,
  },
  overviewMetric: { flex: 1, alignItems: "center", gap: 2 },
  metricValue: {
    fontSize: 18,
    fontFamily: fonts.semiBold,
    includeFontPadding: false,
  },
  metricLabel: { fontSize: 11, includeFontPadding: false },
  metricDivider: { width: StyleSheet.hairlineWidth, height: 32 },
  contactCard: { marginBottom: 8 },
  searchCard: { marginBottom: 8 },
  cardGap: { height: 8 },
  loadingList: { paddingHorizontal: 16, paddingTop: 20, gap: 8 },
  loadingMore: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  loadingCard: { paddingVertical: 10 },
  loadingRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  loadingAvatar: { width: 40, height: 40, borderRadius: RADIUS.full },
  loadingText: { flex: 1, gap: 8 },
  loadingLine: { width: "56%", height: 12, borderRadius: RADIUS.full },
  loadingLineShort: { width: "34%", height: 9, borderRadius: RADIUS.full },
  rowActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  chipCount: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  chipCountText: {
    fontSize: 11,
    fontFamily: fonts.semiBold,
    includeFontPadding: false,
  },

  badge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontSize: 11,
    fontFamily: fonts.semiBold,
    includeFontPadding: false,
  },
  chatBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },

  letterHeader: {
    paddingHorizontal: 0,
    paddingTop: 12,
    paddingBottom: 6,
  },

  discoverTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});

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
      fontSize: 14.5,
      color: p.text,
      includeFontPadding: false,
    },
    searchSub: {
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.muted,
      includeFontPadding: false,
    },
    pillPrimary: {
      minWidth: 70,
      minHeight: 36,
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
      minWidth: 70,
      minHeight: 36,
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
      minWidth: 70,
      minHeight: 36,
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
      minWidth: 62,
      minHeight: 36,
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
    discoverHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingLeft: space.screen,
      paddingRight: space.screen,
      paddingTop: 12,
      paddingBottom: 4,
    },
    bulkToggleBtn: {
      minHeight: 40,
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
