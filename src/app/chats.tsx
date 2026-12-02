import React, { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
} from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { alpha } from "../theme/theme";
import {
  ActionSheet,
  Avatar,
  Badge,
  EmptyState,
  Fab,
  HeaderButton,
  ListRow,
  PreviewText,
  PrimaryButton,
  RowMeta,
  Screen,
  ScreenTop,
  SearchBar,
  SectionHeader,
  Separator,
  SheetAction,
  StripItem,
  StripSection,
  TabPills,
  Text,
  UiPalette,
  fonts,
  listContentStyle,
  radius,
  rowIconStyle,
  space,
  usePalette,
  useReduceMotion,
  useScrolled,
} from "../components/ui";
import AppAlert from "../components/common/AppAlert";
import { ChatListSkeletons } from "../components/contacts/ContactSkeletons";
import { ContactRequestsView } from "../components/contacts/ContactRequestsView";
import {
  EditNicknameSheet,
  type EditNicknameTarget,
} from "../components/contacts/EditNicknameSheet";
import {
  useContactChats,
  useContactRequests,
  useContactsCount,
  useContactsList,
  useContactsStore,
  useRemoveContact,
} from "../hooks/useContacts";
import {
  useChatSidebar,
  useMessagesStore,
  useScheduledMessages,
} from "../hooks/useMessages";
import { useAppLock } from "../hooks/useAppLock";
import { usePrivacyStore } from "../lib/privacy/privacyStore";
import { useNotificationUnreadCount } from "../lib/notifications/notificationStore";
import { useToast } from "../hooks/useToast";
import type { ContactUser } from "../lib/api/contacts.api";
import type { EnrichedChatListItem } from "../lib/contacts/contactsStore";
import {
  formatLastMessagePreview,
  formatRelativeTime,
  getAvatarTint,
  getContactDisplayName,
} from "../lib/contacts/contactHelpers";

type Segment = "chats" | "contacts" | "requests";
const FILTER_TABS = ["All", "Unread", "Online"] as const;
type FilterTab = (typeof FILTER_TABS)[number];
const CONTACT_FILTER_TABS = ["All", "Online"] as const;
type ContactFilterTab = (typeof CONTACT_FILTER_TABS)[number];

type ContactMenuTarget = {
  userId: string;
  fullName: string;
  username: string;
  nickname: string | null;
  avatarUrl: string | null;
  isOnline: boolean;
};

const ContactDirectoryRow = memo(function ContactDirectoryRow({
  item,
  index,
  reduceMotion,
  p,
  s,
  onOpenProfile,
  onOpenMenu,
  onEditNickname,
  onConfirmRemove,
  onSwipeStart,
}: {
  item: ContactUser;
  index: number;
  reduceMotion: boolean;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
  onOpenProfile: (userId: string) => void;
  onOpenMenu: (item: ContactUser) => void;
  onEditNickname: (item: ContactUser) => void;
  onConfirmRemove: (item: ContactUser) => void;
  onSwipeStart: (ref: SwipeableMethods | null) => void;
}) {
  const swipeRef = useRef<SwipeableMethods | null>(null);
  const displayName = getContactDisplayName(item, item.nickname);
  const tint = getAvatarTint(item.id);
  const avatarUri = !item.isPhotoRestricted ? item.avatar?.url : null;
  const subLabel = item.isOnline
    ? "Online"
    : item.nickname && item.nickname !== item.fullName
      ? `${item.fullName}${item.username ? ` · @${item.username}` : ""}`
      : !item.isAboutRestricted && item.bio
        ? item.bio
        : item.username
          ? `@${item.username}`
          : "Contact";

  const renderRightActions = () => (
    <View style={s.swipeActions}>
      <Pressable
        onPress={() => {
          swipeRef.current?.close();
          onEditNickname(item);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Edit nickname for ${displayName}`}
        style={({ pressed }) => [
          s.swipeBtn,
          { backgroundColor: p.primary },
          pressed && { opacity: 0.85 },
        ]}
      >
        <Ionicons name="create-outline" size={18} color={p.onPrimary} />
        <Text style={[s.swipeBtnText, { color: p.onPrimary }]}>Nickname</Text>
      </Pressable>
      <Pressable
        onPress={() => {
          swipeRef.current?.close();
          onConfirmRemove(item);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${displayName} from contacts`}
        style={({ pressed }) => [
          s.swipeBtn,
          { backgroundColor: p.danger },
          pressed && { opacity: 0.85 },
        ]}
      >
        <Ionicons name="trash-outline" size={18} color={p.onDanger} />
        <Text style={[s.swipeBtnText, { color: p.onDanger }]}>Remove</Text>
      </Pressable>
    </View>
  );

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      onSwipeableWillOpen={() => onSwipeStart(swipeRef.current)}
      renderRightActions={renderRightActions}
    >
      <View style={{ backgroundColor: p.bg }}>
        <ListRow
          index={index}
          reduceMotion={reduceMotion}
          avatar={
            <Avatar
              name={displayName}
              uri={avatarUri}
              tint={tint}
              online={item.isOnline}
            />
          }
          title={displayName}
          onPress={() => onOpenProfile(item.id)}
          onLongPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            onOpenMenu(item);
          }}
          accessibilityHint="Tap to view contact profile, swipe left for actions, or long press for menu"
          accessibilityLabel={`${displayName}. ${subLabel}`}
        >
          <PreviewText accent={Boolean(item.isOnline)}>{subLabel}</PreviewText>
        </ListRow>
      </View>
    </ReanimatedSwipeable>
  );
});

const ChatRow = memo(function ChatRow({
  item,
  index,
  currentUserId,
  isLockedChat,
  isArchived,
  isPinned,
  hasDisappearing,
  isTyping,
  reduceMotion,
  p,
  s,
  onOpenChat,
  onOpenMenu,
  onEditNickname,
  onToggleArchive,
  onConfirmRemove,
  onSwipeStart,
}: {
  item: EnrichedChatListItem;
  index: number;
  currentUserId: string | null;
  isLockedChat: boolean;
  isArchived: boolean;
  isPinned: boolean;
  hasDisappearing: boolean;
  isTyping: boolean;
  reduceMotion: boolean;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
  onOpenChat: (userId: string) => void;
  onOpenMenu: (item: EnrichedChatListItem) => void;
  onEditNickname: (item: EnrichedChatListItem) => void;
  onToggleArchive: (userId: string, archived: boolean) => void;
  onConfirmRemove: (item: EnrichedChatListItem) => void;
  onSwipeStart: (ref: SwipeableMethods | null) => void;
}) {
  const swipeRef = useRef<SwipeableMethods | null>(null);
  const displayName = getContactDisplayName(item.user, item.nickname);
  const tint = getAvatarTint(item.user.id);
  const avatarUri = !item.user.isPhotoRestricted
    ? item.user.avatar?.url
    : null;
  const unread = item.unread > 0;
  const preview = formatLastMessagePreview(item.lastMessage, currentUserId);
  const timeLabel = formatRelativeTime(item.lastMessage?.createdAt);

  const renderRightActions = () => (
    <View style={s.swipeActions}>
      <Pressable
        onPress={() => {
          swipeRef.current?.close();
          onToggleArchive(item.user.id, !isArchived);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${isArchived ? "Unarchive" : "Archive"} chat with ${displayName}`}
        style={({ pressed }) => [
          s.swipeBtn,
          { backgroundColor: "#6366F1" },
          pressed && { opacity: 0.85 },
        ]}
      >
        <Ionicons
          name={isArchived ? "arrow-up-circle-outline" : "archive-outline"}
          size={18}
          color="#FFFFFF"
        />
        <Text style={[s.swipeBtnText, { color: "#FFFFFF" }]}>
          {isArchived ? "Unarchive" : "Archive"}
        </Text>
      </Pressable>
      <Pressable
        onPress={() => {
          swipeRef.current?.close();
          onEditNickname(item);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Edit nickname for ${displayName}`}
        style={({ pressed }) => [
          s.swipeBtn,
          { backgroundColor: p.primary },
          pressed && { opacity: 0.85 },
        ]}
      >
        <Ionicons name="create-outline" size={18} color={p.onPrimary} />
        <Text style={[s.swipeBtnText, { color: p.onPrimary }]}>Nickname</Text>
      </Pressable>
      <Pressable
        onPress={() => {
          swipeRef.current?.close();
          onConfirmRemove(item);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${displayName} from contacts`}
        style={({ pressed }) => [
          s.swipeBtn,
          { backgroundColor: p.danger },
          pressed && { opacity: 0.85 },
        ]}
      >
        <Ionicons name="trash-outline" size={18} color={p.onDanger} />
        <Text style={[s.swipeBtnText, { color: p.onDanger }]}>Remove</Text>
      </Pressable>
    </View>
  );

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      onSwipeableWillOpen={() => onSwipeStart(swipeRef.current)}
      renderRightActions={renderRightActions}
    >
      <View style={{ backgroundColor: p.bg }}>
        <ListRow
          index={index}
          reduceMotion={reduceMotion}
          avatar={
            <Avatar
              name={displayName}
              uri={avatarUri}
              tint={tint}
              online={item.isOnline}
            />
          }
          title={displayName}
          titleStrong={unread}
          time={timeLabel}
          timeStrong={unread}
          onPress={() => onOpenChat(item.user.id)}
          onLongPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            onOpenMenu(item);
          }}
          accessibilityHint="Tap to open chat, swipe left for actions, or long press for menu"
          accessibilityLabel={`${displayName}. ${isTyping ? "Typing" : preview.text}. ${timeLabel}${
            unread ? `. ${item.unread} unread` : ""
          }`}
        >
          {!isTyping && preview.isOwn && !item.lastMessage?.isDeleted && (
            <Ionicons
              name="checkmark-done"
              size={15}
              color={preview.isSeen ? p.primary : p.muted}
              style={rowIconStyle}
            />
          )}
          {!isTyping && preview.icon && (
            <Ionicons
              name={preview.icon}
              size={13}
              color={preview.isEncrypted ? p.primary : p.muted}
              style={rowIconStyle}
            />
          )}
          <PreviewText strong={unread || isTyping} accent={preview.isEncrypted || isTyping}>
            {isTyping ? "typing..." : isLockedChat ? "Locked chat" : preview.text}
          </PreviewText>
          <RowMeta>
            {hasDisappearing && (
              <Ionicons name="timer-outline" size={13} color={p.muted} />
            )}
            {isPinned && (
              <Ionicons name="pin" size={13} color={p.primary} />
            )}
            {isLockedChat && (
              <Ionicons name="lock-closed" size={13} color={p.muted} />
            )}
            {unread && <Badge count={item.unread} />}
          </RowMeta>
        </ListRow>
      </View>
    </ReanimatedSwipeable>
  );
});

export default function Chats() {
  const router = useRouter();
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const toast = useToast();
  const reduceMotion = useReduceMotion();
  const { scrolled, onScroll } = useScrolled();
  const unreadNotifications = useNotificationUnreadCount();
  const { isLocked, isConfigured } = useAppLock();
  const { privacy } = usePrivacyStore();
  const { activeUserId } = useContactsStore();

  const {
    chats,
    totalContacts,
    totalUnread,
    loading,
    refreshing,
    offline,
    error,
    refresh,
  } = useContactChats();
  const {
    chats: messageSidebarChats,
    typingByUser,
    pinnedChatIds,
    refresh: refreshMessageSidebar,
    setArchive: setChatArchived,
  } = useChatSidebar();
  const msgStoreState = useMessagesStore();
  const { scheduled } = useScheduledMessages();
  const {
    contacts,
    hasMore: contactsHasMore,
    loading: loadingContacts,
    loadingMore: loadingMoreContacts,
    offline: contactsOffline,
    error: contactsError,
    refresh: refreshContacts,
    loadMore: loadMoreContacts,
  } = useContactsList();
  const {
    count: apiContactsCount,
    refresh: refreshContactsCount,
  } = useContactsCount();
  const { incomingCount, refresh: refreshRequests } = useContactRequests();
  const { removeContact } = useRemoveContact();

  const [segment, setSegment] = useState<Segment>("chats");
  const [tab, setTab] = useState<FilterTab>("All");
  const [contactTab, setContactTab] = useState<ContactFilterTab>("All");
  const [query, setQuery] = useState("");
  const [contactQuery, setContactQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [sheetItem, setSheetItem] = useState<ContactMenuTarget | null>(null);
  const [nicknameTarget, setNicknameTarget] =
    useState<EditNicknameTarget | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ContactMenuTarget | null>(
    null,
  );
  const openSwipeRef = useRef<SwipeableMethods | null>(null);

  const lockedSet = useMemo(
    () => new Set(privacy.lockedChats || []),
    [privacy.lockedChats],
  );

  const go = useCallback(
    (path: string) => router.push(path as never),
    [router],
  );

  const handleSwipeStart = useCallback((ref: SwipeableMethods | null) => {
    if (openSwipeRef.current && openSwipeRef.current !== ref) {
      openSwipeRef.current.close();
    }
    openSwipeRef.current = ref;
  }, []);

  const q = query.trim().toLowerCase();

  const mergedChats = useMemo<EnrichedChatListItem[]>(() => {
    const byId = new Map<string, EnrichedChatListItem>();
    for (const c of chats) {
      byId.set(String(c.user.id), c);
    }

    for (const sb of messageSidebarChats) {
      const id = String(sb.id);
      const existing = byId.get(id);
      if (existing) {
        // Prefer freshest lastMessage / unreadCount from /messages if missing or newer
        const existingTs = existing.lastMessage?.createdAt
          ? new Date(existing.lastMessage.createdAt).getTime()
          : 0;
        const sbTs = sb.lastMessage?.createdAt
          ? new Date(sb.lastMessage.createdAt).getTime()
          : 0;
        if ((!existing.lastMessage && sb.lastMessage) || sbTs > existingTs) {
          byId.set(id, {
            ...existing,
            lastMessage:
              (sb.lastMessage as EnrichedChatListItem["lastMessage"]) ??
              existing.lastMessage,
            unread: typeof sb.unreadCount === "number" ? sb.unreadCount : existing.unread,
          });
        }
        continue;
      }

      byId.set(id, {
        user: {
          _id: id,
          id,
          fullName: sb.fullName || "Chat User",
          username: "",
          avatar: sb.avatar ? { url: sb.avatar } : null,
          bio: sb.bio,
          lastSeen: sb.lastSeen ?? null,
          showOnlineStatus: sb.showOnlineStatus,
          isPhotoRestricted: sb.isPhotoRestricted,
          isLastSeenRestricted: sb.isLastSeenRestricted,
          isOnlineRestricted: sb.isOnlineRestricted,
          isAboutRestricted: sb.isAboutRestricted,
        },
        lastMessage: (sb.lastMessage as EnrichedChatListItem["lastMessage"]) ?? null,
        unread: typeof sb.unreadCount === "number" ? sb.unreadCount : 0,
        nickname: null,
        isOnline: false,
      });
    }

    return Array.from(byId.values()).sort((a, b) => {
      const ta = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
      const tb = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
  }, [chats, messageSidebarChats]);

  const unreadThreadCount = useMemo(
    () => mergedChats.filter((c) => c.unread > 0).length,
    [mergedChats],
  );

  const onlinePeople = useMemo(
    () => mergedChats.filter((c) => c.isOnline),
    [mergedChats],
  );

  const sidebarMetaById = useMemo(() => {
    const map = new Map<string, (typeof messageSidebarChats)[number]>();
    for (const entry of messageSidebarChats) {
      map.set(String(entry.id), entry);
    }
    return map;
  }, [messageSidebarChats]);

  const { visibleChats, archivedChats } = useMemo(() => {
    const filtered = mergedChats.filter((c) => {
      if (tab === "Unread" && c.unread === 0) return false;
      if (tab === "Online" && !c.isOnline) return false;
      if (!q) return true;
      const fullName = c.user.fullName.toLowerCase();
      const nick = (c.nickname || "").toLowerCase();
      const username = c.user.username.toLowerCase();
      const msgText = (c.lastMessage?.text || "").toLowerCase();
      return (
        fullName.includes(q) ||
        nick.includes(q) ||
        username.includes(q) ||
        msgText.includes(q)
      );
    });

    const active: EnrichedChatListItem[] = [];
    const archived: EnrichedChatListItem[] = [];
    for (const c of filtered) {
      const sb = sidebarMetaById.get(c.user.id);
      if (sb?.isArchived) archived.push(c);
      else active.push(c);
    }

    active.sort((a, b) => {
      const ap = pinnedChatIds[a.user.id] ? 1 : 0;
      const bp = pinnedChatIds[b.user.id] ? 1 : 0;
      return bp - ap;
    });

    return { visibleChats: active, archivedChats: archived };
  }, [mergedChats, tab, q, sidebarMetaById, pinnedChatIds]);

  const handleToggleArchive = useCallback(
    async (uid: string, archived: boolean) => {
      try {
        await setChatArchived(uid, archived);
        toast.info(archived ? "Chat archived" : "Chat unarchived");
      } catch (err: any) {
        toast.error(err?.message || "Failed to update archive");
      }
    },
    [setChatArchived, toast],
  );

  const handleRefreshAllChats = useCallback(async () => {
    await Promise.all([refresh(), refreshMessageSidebar()]);
  }, [refresh, refreshMessageSidebar]);

  const contactSections = useMemo(() => {
    const cq = contactQuery.trim().toLowerCase();
    const filtered = contacts
      .filter((c) => {
        if (contactTab === "Online" && !c.isOnline) return false;
        if (!cq) return true;
        return (
          c.fullName.toLowerCase().includes(cq) ||
          (c.nickname || "").toLowerCase().includes(cq) ||
          c.username.toLowerCase().includes(cq)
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
      const bucket = groups.get(letter);
      if (bucket) bucket.push(c);
      else groups.set(letter, [c]);
    }

    return Array.from(groups.entries()).map(([title, data]) => ({
      title,
      data,
    }));
  }, [contacts, contactTab, contactQuery]);

  const toMenuTargetFromChat = useCallback(
    (item: EnrichedChatListItem): ContactMenuTarget => ({
      userId: item.user.id,
      fullName: item.user.fullName,
      username: item.user.username,
      nickname: item.nickname,
      avatarUrl: !item.user.isPhotoRestricted ? item.user.avatar?.url ?? null : null,
      isOnline: item.isOnline,
    }),
    [],
  );

  const toMenuTargetFromContact = useCallback(
    (item: ContactUser): ContactMenuTarget => ({
      userId: item.id,
      fullName: item.fullName,
      username: item.username,
      nickname: item.nickname,
      avatarUrl: !item.isPhotoRestricted ? item.avatar?.url ?? null : null,
      isOnline: Boolean(item.isOnline),
    }),
    [],
  );

  const openEditNickname = useCallback((target: ContactMenuTarget) => {
    setSheetItem(null);
    setNicknameTarget({
      userId: target.userId,
      fullName: target.fullName,
      username: target.username,
      avatarUrl: target.avatarUrl,
      currentNickname: target.nickname,
      tint: getAvatarTint(target.userId),
    });
  }, []);

  const handleConfirmRemove = useCallback((target: ContactMenuTarget) => {
    setSheetItem(null);
    setRemoveTarget(target);
  }, []);

  const executeRemoveContact = useCallback(async () => {
    if (!removeTarget) return;
    const target = removeTarget;
    setRemoveTarget(null);
    const displayName = getContactDisplayName(
      { fullName: target.fullName, username: target.username },
      target.nickname,
    );
    try {
      await removeContact(target.userId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      toast.info(`${displayName} removed from contacts.`);
    } catch (err: any) {
      toast.error(err?.message || "Could not remove contact.");
    }
  }, [removeTarget, removeContact, toast]);

  const handleRefreshContacts = useCallback(async () => {
    await Promise.all([refreshContacts(), refreshContactsCount()]);
  }, [refreshContacts, refreshContactsCount]);

  const effectiveContactCount = apiContactsCount || totalContacts;

  const subtitle =
    segment === "requests"
      ? incomingCount > 0
        ? `${incomingCount} pending incoming`
        : "Manage requests and history"
      : segment === "contacts"
        ? `${effectiveContactCount} ${effectiveContactCount === 1 ? "contact" : "contacts"}`
        : totalUnread > 0
          ? `${totalUnread} unread · ${effectiveContactCount} contacts`
          : `${effectiveContactCount} ${effectiveContactCount === 1 ? "contact" : "contacts"}`;

  const lockedOut = isLocked && isConfigured;

  return (
    <Screen>
      <ScreenTop
        title="Chats"
        subtitle={lockedOut ? "App Lock active" : subtitle}
        scrolled={scrolled}
        actions={
          <>
            {scheduled.length > 0 && (
              <HeaderButton
                icon="calendar-outline"
                label="Scheduled messages"
                onPress={() => go("/scheduled")}
                badgeCount={scheduled.length}
              />
            )}
            <HeaderButton
              icon="people-outline"
              label="New group"
              onPress={() => go("/new-group")}
            />
            <HeaderButton
              icon="notifications-outline"
              label="Notifications"
              onPress={() => go("/notifications")}
              badgeCount={unreadNotifications}
            />
          </>
        }
      >
        {/* Segmented Header: Chats | Contacts | Requests */}
        <View style={s.segmentWrap}>
          <View style={s.segmentTrack}>
            <Pressable
              onPress={() => setSegment("chats")}
              accessibilityRole="tab"
              accessibilityState={{ selected: segment === "chats" }}
              accessibilityLabel="Chats"
              style={[s.segmentBtn, segment === "chats" && s.segmentBtnActive]}
            >
              <Text
                style={[
                  s.segmentText,
                  segment === "chats" && s.segmentTextActive,
                ]}
              >
                Chats
              </Text>
              {!lockedOut && totalUnread > 0 && (
                <View style={s.segmentBadge}>
                  <Text style={s.segmentBadgeText}>
                    {totalUnread > 99 ? "99+" : totalUnread}
                  </Text>
                </View>
              )}
            </Pressable>

            <Pressable
              onPress={() => {
                setSegment("contacts");
                void handleRefreshContacts();
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: segment === "contacts" }}
              accessibilityLabel={
                effectiveContactCount > 0
                  ? `Contacts, ${effectiveContactCount}`
                  : "Contacts"
              }
              style={[s.segmentBtn, segment === "contacts" && s.segmentBtnActive]}
            >
              <Text
                style={[
                  s.segmentText,
                  segment === "contacts" && s.segmentTextActive,
                ]}
              >
                Contacts
              </Text>
              {!lockedOut && effectiveContactCount > 0 && (
                <View
                  style={[
                    s.segmentBadge,
                    { backgroundColor: alpha(p.muted, 0.24) },
                  ]}
                >
                  <Text style={[s.segmentBadgeText, { color: p.text }]}>
                    {effectiveContactCount > 99 ? "99+" : effectiveContactCount}
                  </Text>
                </View>
              )}
            </Pressable>

            <Pressable
              onPress={() => {
                setSegment("requests");
                void refreshRequests();
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: segment === "requests" }}
              accessibilityLabel={
                incomingCount > 0
                  ? `Requests, ${incomingCount} pending`
                  : "Requests"
              }
              style={[s.segmentBtn, segment === "requests" && s.segmentBtnActive]}
            >
              <Text
                style={[
                  s.segmentText,
                  segment === "requests" && s.segmentTextActive,
                ]}
              >
                Requests
              </Text>
              {!lockedOut && incomingCount > 0 && (
                <View style={[s.segmentBadge, { backgroundColor: p.danger }]}>
                  <Text style={s.segmentBadgeText}>
                    {incomingCount > 99 ? "99+" : incomingCount}
                  </Text>
                </View>
              )}
            </Pressable>
          </View>
        </View>

        {segment === "chats" && !lockedOut && (
          <>
            <SearchBar
              value={query}
              onChangeText={setQuery}
              placeholder="Search contacts or messages"
              label="Search contacts and chats"
            />
            <TabPills
              tabs={FILTER_TABS}
              active={tab}
              onChange={setTab}
              badges={{
                Unread: unreadThreadCount,
                Online: onlinePeople.length,
              }}
            />
          </>
        )}

        {segment === "contacts" && !lockedOut && (
          <>
            <SearchBar
              value={contactQuery}
              onChangeText={setContactQuery}
              placeholder="Filter contacts by name, nickname, or @username"
              label="Filter contacts"
            />
            <TabPills
              tabs={CONTACT_FILTER_TABS}
              active={contactTab}
              onChange={setContactTab}
              badges={{
                Online: contacts.filter((c) => c.isOnline).length,
              }}
            />
          </>
        )}
      </ScreenTop>

      {lockedOut ? (
        <View style={s.lockedWrap}>
          <EmptyState
            icon="lock-closed-outline"
            title="Chats Hidden"
            subtitle="Unlock Chatty to view your contacts and conversations."
          />
        </View>
      ) : segment === "requests" ? (
        <ContactRequestsView onScroll={onScroll} />
      ) : segment === "contacts" ? (
        loadingContacts && contacts.length === 0 ? (
          <ChatListSkeletons count={7} />
        ) : contactsError && contacts.length === 0 ? (
          <View style={s.lockedWrap}>
            <EmptyState
              icon={contactsOffline ? "cloud-offline-outline" : "alert-circle-outline"}
              title={contactsOffline ? "You’re offline" : "Couldn’t load contacts"}
              subtitle={contactsError}
              action={
                <PrimaryButton
                  label="Retry"
                  icon="refresh"
                  onPress={() => void handleRefreshContacts()}
                  style={s.ctaBtn}
                />
              }
            />
          </View>
        ) : (
          <SectionList
            sections={contactSections}
            keyExtractor={(item) => item.id}
            stickySectionHeadersEnabled={false}
            onScroll={onScroll}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={listContentStyle}
            initialNumToRender={16}
            windowSize={7}
            onEndReachedThreshold={0.35}
            onEndReached={() => {
              if (contactsHasMore && !loadingMoreContacts) {
                void loadMoreContacts();
              }
            }}
            refreshControl={
              <RefreshControl
                refreshing={loadingContacts && contacts.length > 0}
                onRefresh={() => void handleRefreshContacts()}
                tintColor={p.primary}
                colors={[p.primary]}
              />
            }
            ListHeaderComponent={
              contactsOffline || contactsError ? (
                <View style={s.bannerWrap}>
                  <View
                    style={[
                      s.banner,
                      {
                        backgroundColor: contactsOffline
                          ? alpha("#F59E0B", 0.14)
                          : p.dangerBg,
                      },
                    ]}
                  >
                    <Ionicons
                      name={
                        contactsOffline
                          ? "cloud-offline-outline"
                          : "alert-circle-outline"
                      }
                      size={16}
                      color={contactsOffline ? "#D97706" : p.danger}
                    />
                    <Text
                      style={[
                        s.bannerText,
                        { color: contactsOffline ? p.text : p.danger },
                      ]}
                      numberOfLines={2}
                    >
                      {contactsOffline
                        ? "Offline — showing cached contacts."
                        : contactsError}
                    </Text>
                    <Pressable
                      onPress={() => void handleRefreshContacts()}
                      accessibilityRole="button"
                      accessibilityLabel="Retry refreshing contacts"
                      style={s.retryChip}
                    >
                      <Text style={[s.retryText, { color: p.primary }]}>
                        Retry
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : undefined
            }
            renderSectionHeader={({ section }) => (
              <SectionHeader title={section.title} count={section.data.length} />
            )}
            renderItem={({ item, index }) => (
              <ContactDirectoryRow
                item={item}
                index={index}
                reduceMotion={reduceMotion}
                p={p}
                s={s}
                onOpenProfile={(uid) => go(`/contact/${encodeURIComponent(uid)}`)}
                onOpenMenu={(c) => setSheetItem(toMenuTargetFromContact(c))}
                onEditNickname={(c) => openEditNickname(toMenuTargetFromContact(c))}
                onConfirmRemove={(c) => handleConfirmRemove(toMenuTargetFromContact(c))}
                onSwipeStart={handleSwipeStart}
              />
            )}
            ItemSeparatorComponent={Separator}
            ListFooterComponent={
              loadingMoreContacts ? (
                <View style={s.loadMoreWrap}>
                  <ActivityIndicator size="small" color={p.primary} />
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              <EmptyState
                icon={contactQuery.trim() ? "search" : "people-outline"}
                title={
                  contactQuery.trim()
                    ? `No contacts match “${contactQuery.trim()}”`
                    : contactTab === "Online"
                      ? "No contacts online"
                      : "No contacts yet"
                }
                subtitle={
                  contactQuery.trim()
                    ? "Try a different name, nickname, or @username."
                    : "Find people and send contact requests or add contacts."
                }
                action={
                  !contactQuery.trim() && contactTab === "All" ? (
                    <PrimaryButton
                      label="Find people"
                      icon="person-add"
                      onPress={() => go("/new-chat")}
                      style={s.ctaBtn}
                    />
                  ) : undefined
                }
              />
            }
          />
        )
      ) : loading && chats.length === 0 ? (
        <ChatListSkeletons count={7} />
      ) : error && chats.length === 0 ? (
        <View style={s.lockedWrap}>
          <EmptyState
            icon={offline ? "cloud-offline-outline" : "alert-circle-outline"}
            title={offline ? "You’re offline" : "Couldn’t load chats"}
            subtitle={error}
            action={
              <PrimaryButton
                label="Retry"
                icon="refresh"
                onPress={() => void refresh()}
                style={s.ctaBtn}
              />
            }
          />
        </View>
      ) : (
        <FlatList
          data={showArchived ? archivedChats : visibleChats}
          keyExtractor={(item) => item.user.id}
          onScroll={onScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={listContentStyle}
          removeClippedSubviews
          initialNumToRender={12}
          windowSize={7}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefreshAllChats()}
              tintColor={p.primary}
              colors={[p.primary]}
            />
          }
          ListHeaderComponent={
            <>
              {(offline || error) && (
                <View style={s.bannerWrap}>
                  <View
                    style={[
                      s.banner,
                      {
                        backgroundColor: offline
                          ? alpha("#F59E0B", 0.14)
                          : p.dangerBg,
                      },
                    ]}
                  >
                    <Ionicons
                      name={
                        offline
                          ? "cloud-offline-outline"
                          : "alert-circle-outline"
                      }
                      size={16}
                      color={offline ? "#D97706" : p.danger}
                    />
                    <Text
                      style={[
                        s.bannerText,
                        { color: offline ? p.text : p.danger },
                      ]}
                      numberOfLines={2}
                    >
                      {offline
                        ? "Offline — showing cached chats."
                        : error}
                    </Text>
                    <Pressable
                      onPress={() => void handleRefreshAllChats()}
                      accessibilityRole="button"
                      accessibilityLabel="Retry refreshing chats"
                      style={s.retryChip}
                    >
                      <Text style={[s.retryText, { color: p.primary }]}>
                        Retry
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {!q && tab === "All" && archivedChats.length > 0 && (
                <Pressable
                  onPress={() => setShowArchived((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showArchived
                      ? "Back to active chats"
                      : `View ${archivedChats.length} archived chats`
                  }
                  style={s.archivedBanner}
                >
                  <View style={[s.archivedIcon, { backgroundColor: alpha(p.primary, 0.12) }]}>
                    <Ionicons
                      name={showArchived ? "arrow-back" : "archive-outline"}
                      size={18}
                      color={p.primary}
                    />
                  </View>
                  <Text style={[s.archivedLabel, { color: p.text }]}>
                    {showArchived ? "Back to Chats" : "Archived"}
                  </Text>
                  <Text style={[s.archivedCount, { color: p.muted }]}>
                    {archivedChats.length}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={p.muted} />
                </Pressable>
              )}

              {!q && !showArchived && tab === "All" && onlinePeople.length > 0 && (
                <StripSection title="Active now">
                  {onlinePeople.map((c) => {
                    const display = getContactDisplayName(c.user, c.nickname);
                    const uri = !c.user.isPhotoRestricted
                      ? c.user.avatar?.url
                      : null;
                    return (
                      <StripItem
                        key={c.user.id}
                        label={display.split(" ")[0]}
                        accessibilityLabel={`${display}, online`}
                        onPress={() =>
                          go(`/chat/${encodeURIComponent(c.user.id)}`)
                        }
                        avatar={
                          <Avatar
                            name={display}
                            uri={uri}
                            tint={getAvatarTint(c.user.id)}
                            size={46}
                            online
                          />
                        }
                      />
                    );
                  })}
                </StripSection>
              )}
            </>
          }
          renderItem={({ item, index }) => {
            const sb = sidebarMetaById.get(item.user.id);
            const disSec = msgStoreState.disappearingByChat[item.user.id] ?? 0;
            return (
              <ChatRow
                item={item}
                index={index}
                currentUserId={activeUserId}
                isLockedChat={lockedSet.has(item.user.id) || Boolean(sb?.isLocked)}
                isArchived={Boolean(sb?.isArchived)}
                isPinned={Boolean(pinnedChatIds[item.user.id])}
                hasDisappearing={disSec > 0}
                isTyping={Boolean(typingByUser[item.user.id])}
                reduceMotion={reduceMotion}
                p={p}
                s={s}
                onOpenChat={(uid) => go(`/chat/${encodeURIComponent(uid)}`)}
                onOpenMenu={(it) => setSheetItem(toMenuTargetFromChat(it))}
                onEditNickname={(it) => openEditNickname(toMenuTargetFromChat(it))}
                onToggleArchive={(uid, next) => void handleToggleArchive(uid, next)}
                onConfirmRemove={(it) => handleConfirmRemove(toMenuTargetFromChat(it))}
                onSwipeStart={handleSwipeStart}
              />
            );
          }}
          ItemSeparatorComponent={Separator}
          ListEmptyComponent={
            <EmptyState
              icon={q ? "search" : "chatbubbles-outline"}
              title={
                q
                  ? `No results for “${query.trim()}”`
                  : tab === "Unread"
                    ? "No unread chats"
                    : tab === "Online"
                      ? "No contacts online"
                      : "No contacts yet"
              }
              subtitle={
                q
                  ? "Try a different name, nickname, or @username."
                  : tab === "All"
                    ? "Find people and add contacts to start messaging."
                    : "Switch tabs or pull down to refresh."
              }
              action={
                !q && tab === "All" ? (
                  <PrimaryButton
                    label="Find people"
                    icon="person-add"
                    onPress={() => go("/new-chat")}
                    style={s.ctaBtn}
                  />
                ) : undefined
              }
            />
          }
        />
      )}

      {!lockedOut && segment !== "requests" && (
        <Fab
          icon="create-outline"
          label="Start new chat or add contact"
          onPress={() => go("/new-chat")}
        />
      )}

      <ActionSheet
        visible={Boolean(sheetItem)}
        onClose={() => setSheetItem(null)}
        title={
          sheetItem
            ? getContactDisplayName(
                { fullName: sheetItem.fullName, username: sheetItem.username },
                sheetItem.nickname,
              )
            : undefined
        }
        subtitle={
          sheetItem
            ? `${sheetItem.fullName}${
                sheetItem.username ? ` · @${sheetItem.username}` : ""
              }`
            : undefined
        }
        avatar={
          sheetItem && (
            <Avatar
              name={getContactDisplayName(
                { fullName: sheetItem.fullName, username: sheetItem.username },
                sheetItem.nickname,
              )}
              uri={sheetItem.avatarUrl}
              tint={getAvatarTint(sheetItem.userId)}
              size={42}
              online={sheetItem.isOnline}
            />
          )
        }
      >
        {sheetItem && (
          <>
            <SheetAction
              icon="chatbubble-outline"
              label="Open chat"
              onPress={() => {
                const uid = sheetItem.userId;
                setSheetItem(null);
                go(`/chat/${encodeURIComponent(uid)}`);
              }}
            />
            <SheetAction
              icon="person-outline"
              label="View contact profile"
              onPress={() => {
                const uid = sheetItem.userId;
                setSheetItem(null);
                go(`/contact/${encodeURIComponent(uid)}`);
              }}
            />
            <SheetAction
              icon="create-outline"
              label="Edit nickname"
              onPress={() => openEditNickname(sheetItem)}
            />
            <SheetAction
              icon={
                sidebarMetaById.get(sheetItem.userId)?.isArchived
                  ? "arrow-up-circle-outline"
                  : "archive-outline"
              }
              label={
                sidebarMetaById.get(sheetItem.userId)?.isArchived
                  ? "Unarchive chat"
                  : "Archive chat"
              }
              onPress={() => {
                const uid = sheetItem.userId;
                const nextArchived = !sidebarMetaById.get(uid)?.isArchived;
                setSheetItem(null);
                void handleToggleArchive(uid, nextArchived);
              }}
            />
            <SheetAction
              icon="trash-outline"
              label="Remove contact"
              onPress={() => handleConfirmRemove(sheetItem)}
              danger
            />
          </>
        )}
      </ActionSheet>

      <EditNicknameSheet
        visible={Boolean(nicknameTarget)}
        target={nicknameTarget}
        onClose={() => setNicknameTarget(null)}
      />

      <AppAlert
        visible={Boolean(removeTarget)}
        type="warning"
        title="Remove contact?"
        message={
          removeTarget
            ? `Remove ${getContactDisplayName(
                { fullName: removeTarget.fullName, username: removeTarget.username },
                removeTarget.nickname,
              )} from your contacts?`
            : undefined
        }
        onClose={() => setRemoveTarget(null)}
        buttons={[
          { text: "Cancel", variant: "secondary" },
          {
            text: "Remove",
            variant: "primary",
            onPress: () => void executeRemoveContact(),
          },
        ]}
      />
    </Screen>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    segmentWrap: {
      paddingHorizontal: space.screen,
      paddingBottom: 10,
    },
    segmentTrack: {
      flexDirection: "row",
      padding: 4,
      borderRadius: radius.control + 2,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      gap: 4,
    },
    segmentBtn: {
      flex: 1,
      minHeight: 40,
      borderRadius: radius.control - 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    segmentBtnActive: {
      backgroundColor: p.card,
      shadowColor: "#000",
      shadowOpacity: 0.06,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
      elevation: 2,
    },
    segmentText: {
      fontFamily: fonts.medium,
      fontSize: 13,
      color: p.muted,
      includeFontPadding: false,
    },
    segmentTextActive: {
      fontFamily: fonts.semiBold,
      color: p.text,
    },
    segmentBadge: {
      minWidth: 18,
      height: 18,
      paddingHorizontal: 5,
      borderRadius: 9,
      backgroundColor: p.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    segmentBadgeText: {
      fontFamily: fonts.bold,
      fontSize: 10,
      color: "#FFFFFF",
      includeFontPadding: false,
    },
    swipeActions: {
      flexDirection: "row",
      alignItems: "stretch",
    },
    swipeBtn: {
      width: 78,
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      paddingHorizontal: 6,
    },
    swipeBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      includeFontPadding: false,
    },
    lockedWrap: {
      flex: 1,
      justifyContent: "center",
    },
    ctaBtn: {
      marginTop: 18,
    },
    bannerWrap: {
      paddingHorizontal: space.screen,
      paddingTop: 8,
    },
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.control,
    },
    bannerText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 17,
      includeFontPadding: false,
    },
    retryChip: {
      minHeight: 36,
      paddingHorizontal: 10,
      justifyContent: "center",
    },
    retryText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      includeFontPadding: false,
    },
    loadMoreWrap: {
      paddingVertical: 16,
      alignItems: "center",
      justifyContent: "center",
    },
    archivedBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: space.screen,
      paddingVertical: 12,
      minHeight: 52,
    },
    archivedIcon: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: "center",
      justifyContent: "center",
    },
    archivedLabel: {
      flex: 1,
      fontFamily: fonts.semiBold,
      fontSize: 14,
      includeFontPadding: false,
    },
    archivedCount: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      includeFontPadding: false,
    },
  });
