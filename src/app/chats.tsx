import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { memo, useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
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
  Separator,
  SheetAction,
  StripItem,
  StripSection,
  TabPills,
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
import {
  EditNicknameSheet,
  type EditNicknameTarget,
} from "../components/contacts/EditNicknameSheet";
import {
  useContactChats,
  useContactsCount,
  useContactsList,
  useContactsStore,
  useRemoveContact,
} from "../hooks/useContacts";
import {
  useChatSidebar,
  useMessagesStore,
} from "../hooks/useMessages";
import { useAllScheduledMessages } from "../hooks/useScheduled";
import { useAppLock } from "../hooks/useAppLock";
import { chatLockManager } from "../lib/messages/chatLockManager";
import { usePrivacyStore } from "../lib/privacy/privacyStore";
import { useNotificationUnreadCount } from "../lib/notifications/notificationStore";
import { useToast } from "../hooks/useToast";
import type { EnrichedChatListItem } from "../lib/contacts/contactsStore";
import { useCallHistory } from "../hooks/useCallHistory";
import { useGroupsList, useGroupsStore } from "../hooks/useGroups";
import { formatMessageTime, formatSidebarMessagePreview } from "../components/chat/chatTokens";
import {
  formatLastMessagePreview,
  formatRelativeTime,
  getAvatarTint,
  getContactDisplayName,
} from "../lib/contacts/contactHelpers";
import { StoryTray } from "../components/stories/StoryTray";
import { StoryCreatorModal } from "../components/stories/StoryCreatorModal";
import { StoryViewerModal } from "../components/stories/StoryViewerModal";
import { StoryViewersSheet } from "../components/stories/StoryViewersSheet";
import { MyStoriesSheet } from "../components/stories/MyStoriesSheet";
import { storiesStore } from "../lib/stories/storiesStore";
import { useAppearancePreferences } from "../lib/appearance/appearancePreferencesStore";

/* -------------------------------------------------------------------------- */
/*  Types & constants                                                         */
/* -------------------------------------------------------------------------- */

type Segment = "chats" | "calls" | "groups";
const FILTER_TABS = ["All", "Unread", "Online"] as const;
type FilterTab = (typeof FILTER_TABS)[number];
const CALL_FILTER_TABS = ["All", "Missed"] as const;
type CallFilterTab = (typeof CALL_FILTER_TABS)[number];
const GROUP_FILTER_TABS = ["All", "Unread"] as const;
type GroupFilterTab = (typeof GROUP_FILTER_TABS)[number];

type ContactMenuTarget = {
  userId: string;
  fullName: string;
  username: string;
  nickname: string | null;
  avatarUrl: string | null;
  isOnline: boolean;
};

type BadgeTone = "primary" | "neutral" | "danger";

const ARCHIVE_COLOR = "#6366F1";
const WARNING_FG = "#D97706";
const WARNING_BG = alpha("#F59E0B", 0.14);
const SWIPE_BTN_WIDTH = 76;

const formatBadge = (n: number) => (n > 99 ? "99+" : String(n));

/* -------------------------------------------------------------------------- */
/*  Small shared building blocks                                              */
/* -------------------------------------------------------------------------- */

const SwipeAction = memo(function SwipeAction({
  icon,
  label,
  background,
  foreground,
  accessibilityLabel,
  onPress,
  s,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  background: string;
  foreground: string;
  accessibilityLabel: string;
  onPress: () => void;
  s: ReturnType<typeof makeStyles>;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        s.swipeBtn,
        { backgroundColor: background },
        pressed && s.swipeBtnPressed,
      ]}
    >
      <Ionicons name={icon} size={19} color={foreground} />
      <SairaText style={[s.swipeBtnText, { color: foreground }]} numberOfLines={1}>
        {label}
      </SairaText>
    </Pressable>
  );
});

const StatusBanner = memo(function StatusBanner({
  offline,
  message,
  retryLabel,
  onRetry,
  p,
  s,
}: {
  offline: boolean;
  message: string;
  retryLabel: string;
  onRetry: () => void;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
}) {
  const fg = offline ? WARNING_FG : p.danger;
  return (
    <View style={s.bannerWrap}>
      <View
        style={[
          s.banner,
          {
            backgroundColor: offline ? WARNING_BG : p.dangerBg,
            borderColor: alpha(fg, 0.28),
          },
        ]}
        accessibilityRole="alert"
      >
        <Ionicons
          name={offline ? "cloud-offline-outline" : "alert-circle-outline"}
          size={18}
          color={fg}
        />
        <SairaText
          style={[s.bannerText, { color: offline ? p.text : p.danger }]}
          numberOfLines={2}
        >
          {message}
        </SairaText>
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={retryLabel}
          hitSlop={8}
          style={s.retryChip}
        >
          <SairaText style={[s.retryText, { color: p.primary }]}>Retry</SairaText>
        </Pressable>
      </View>
    </View>
  );
});

const SegmentTab = memo(function SegmentTab({
  label,
  active,
  badge,
  tone = "primary",
  accessibilityLabel,
  onPress,
  p,
  s,
}: {
  label: string;
  active: boolean;
  badge?: number;
  tone?: BadgeTone;
  accessibilityLabel: string;
  onPress: () => void;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
}) {
  const badgeBg =
    tone === "danger"
      ? p.danger
      : tone === "neutral"
        ? alpha(p.muted, 0.24)
        : p.primary;
  const badgeFg = tone === "neutral" ? p.text : "#FFFFFF";

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={accessibilityLabel}
      style={[s.segmentBtn, active && s.segmentBtnActive]}
    >
      <SairaText style={[s.segmentText, active && s.segmentTextActive]}>
        {label}
      </SairaText>
      {typeof badge === "number" && badge > 0 && (
        <View style={[s.segmentBadge, { backgroundColor: badgeBg }]}>
          <SairaText style={[s.segmentBadgeText, { color: badgeFg }]}>
            {formatBadge(badge)}
          </SairaText>
        </View>
      )}
    </Pressable>
  );
});

const ArchivedBanner = memo(function ArchivedBanner({
  showArchived,
  count,
  onToggle,
  p,
  s,
}: {
  showArchived: boolean;
  count: number;
  onToggle: () => void;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
}) {
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={
        showArchived ? "Back to active chats" : `View ${count} archived chats`
      }
      style={({ pressed }) => [s.archivedBanner, pressed && s.archivedPressed]}
    >
      <View
        style={[s.archivedIcon, { backgroundColor: alpha(p.primary, 0.12) }]}
      >
        <Ionicons
          name={showArchived ? "arrow-back" : "archive-outline"}
          size={18}
          color={p.primary}
        />
      </View>
      <SairaText style={[s.archivedLabel, { color: p.text }]}>
        {showArchived ? "Back to chats" : "Archived chats"}
      </SairaText>
      <View
        style={[s.archivedCountPill, { backgroundColor: alpha(p.muted, 0.16) }]}
      >
        <SairaText style={[s.archivedCount, { color: p.muted }]}>{count}</SairaText>
      </View>
      <Ionicons name="chevron-forward" size={16} color={p.muted} />
    </Pressable>
  );
});

/* -------------------------------------------------------------------------- */
/*  Rows                                                                      */
/* -------------------------------------------------------------------------- */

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
  const appearance = useAppearancePreferences();
  const previewFontSize = appearance.fontSize === "small" ? 12.5 : appearance.fontSize === "large" ? 16.5 : 14;
  const swipeRef = useRef<SwipeableMethods | null>(null);
  const displayName = getContactDisplayName(item.user, item.nickname);
  const tint = getAvatarTint(item.user.id);
  const avatarUri = !item.user.isPhotoRestricted ? item.user.avatar?.url : null;
  const unread = item.unread > 0;
  const preview = formatLastMessagePreview(item.lastMessage, currentUserId);
  const timeLabel = formatRelativeTime(item.lastMessage?.createdAt);

  const renderRightActions = () => (
    <View style={s.swipeActions}>
      <SwipeAction
        s={s}
        icon={isArchived ? "arrow-up-circle-outline" : "archive-outline"}
        label={isArchived ? "Unarchive" : "Archive"}
        background={ARCHIVE_COLOR}
        foreground="#FFFFFF"
        accessibilityLabel={`${isArchived ? "Unarchive" : "Archive"} chat with ${displayName}`}
        onPress={() => {
          swipeRef.current?.close();
          onToggleArchive(item.user.id, !isArchived);
        }}
      />
      <SwipeAction
        s={s}
        icon="create-outline"
        label="Nickname"
        background={p.primary}
        foreground={p.onPrimary}
        accessibilityLabel={`Edit nickname for ${displayName}`}
        onPress={() => {
          swipeRef.current?.close();
          onEditNickname(item);
        }}
      />
      <SwipeAction
        s={s}
        icon="trash-outline"
        label="Remove"
        background={p.danger}
        foreground={p.onDanger}
        accessibilityLabel={`Remove ${displayName} from contacts`}
        onPress={() => {
          swipeRef.current?.close();
          onConfirmRemove(item);
        }}
      />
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
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
              () => {},
            );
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
          <PreviewText
            strong={unread || isTyping}
            accent={preview.isEncrypted || isTyping}
            fontSize={previewFontSize}
          >
            {isTyping ? "typing…" : isLockedChat ? "Locked chat" : preview.text}
          </PreviewText>
          <RowMeta>
            {hasDisappearing && (
              <Ionicons name="timer-outline" size={13} color={p.muted} />
            )}
            {isPinned && <Ionicons name="pin" size={13} color={p.primary} />}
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

/* -------------------------------------------------------------------------- */
/*  Screen                                                                    */
/* -------------------------------------------------------------------------- */

export default function Chats() {
  const router = useRouter();
  const p = usePalette();
  const appearance = useAppearancePreferences();
  const previewFontSize = appearance.fontSize === "small" ? 12.5 : appearance.fontSize === "large" ? 16.5 : 14;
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
  const { allScheduledCount } = useAllScheduledMessages();
  const callHistory = useCallHistory();
  const groups = useGroupsList();
  const groupsState = useGroupsStore();
  const {
    contacts,
    loaded: contactsLoaded,
    loading: loadingContacts,
    error: contactsError,
    refresh: refreshContacts,
  } = useContactsList();
  const { count: apiContactsCount } = useContactsCount();
  const { removeContact } = useRemoveContact();

  const [segment, setSegment] = useState<Segment>("chats");
  const [tab, setTab] = useState<FilterTab>("All");
  const [query, setQuery] = useState("");
  const [callsQuery, setCallsQuery] = useState("");
  const [groupsQuery, setGroupsQuery] = useState("");
  const [callFilter, setCallFilter] = useState<CallFilterTab>("All");
  const [groupFilter, setGroupFilter] = useState<GroupFilterTab>("All");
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

  useFocusEffect(
    useCallback(() => {
      chatLockManager.lockAll();
    }, []),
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

  /* ------------------------------ Data shaping ----------------------------- */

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
            unread:
              typeof sb.unreadCount === "number"
                ? sb.unreadCount
                : existing.unread,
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
          customStatus: (sb as any).customStatus,
          lastSeen: sb.lastSeen ?? null,
          showOnlineStatus: sb.showOnlineStatus,
          isPhotoRestricted: sb.isPhotoRestricted,
          isLastSeenRestricted: sb.isLastSeenRestricted,
          isOnlineRestricted: sb.isOnlineRestricted,
          isAboutRestricted: sb.isAboutRestricted,
          isCustomStatusRestricted: sb.isCustomStatusRestricted,
        },
        lastMessage:
          (sb.lastMessage as EnrichedChatListItem["lastMessage"]) ?? null,
        unread: typeof sb.unreadCount === "number" ? sb.unreadCount : 0,
        nickname: null,
        isOnline: false,
      });
    }

    return Array.from(byId.values()).sort((a, b) => {
      const ta = a.lastMessage?.createdAt
        ? new Date(a.lastMessage.createdAt).getTime()
        : 0;
      const tb = b.lastMessage?.createdAt
        ? new Date(b.lastMessage.createdAt).getTime()
        : 0;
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

  const activeNowContacts = useMemo(
    () => contacts.filter((c) => c.isOnline),
    [contacts],
  );
  const activeNowLoading = !contactsLoaded || (loadingContacts && contacts.length === 0);
  const activeNowError = Boolean(contactsError && contacts.length === 0);

  const visibleCalls = useMemo(() => {
    const callQuery = callsQuery.trim().toLowerCase();
    return callHistory.items.filter((item) => {
      const missed = item.direction === "incoming" && item.status === "missed";
      if (callFilter === "Missed" && !missed) return false;
      return item.user.fullName.toLowerCase().includes(callQuery);
    });
  }, [callHistory.items, callsQuery, callFilter]);

  const visibleGroups = useMemo(() => {
    const groupQuery = groupsQuery.trim().toLowerCase();
    return groups.activeGroups.filter((group) => {
      if (groupFilter === "Unread" && !(group.unreadCount ?? 0)) return false;
      const preview = formatSidebarMessagePreview(group.lastMessage, {
        isLocked: group.isLocked,
      });
      return `${group.name} ${preview} ${group.description ?? ""}`
        .toLowerCase()
        .includes(groupQuery);
    });
  }, [groups.activeGroups, groupsQuery, groupFilter]);

  const totalGroupUnread = groups.activeGroups.reduce(
    (count, group) => count + (group.unreadCount ?? 0),
    0,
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
      const msgText = lockedSet.has(c.user.id)
        ? ""
        : (c.lastMessage?.text || "").toLowerCase();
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

    // Stable sort keeps recency order inside pinned / unpinned groups.
    active.sort((a, b) => {
      const ap = pinnedChatIds[a.user.id] ? 1 : 0;
      const bp = pinnedChatIds[b.user.id] ? 1 : 0;
      return bp - ap;
    });

    return { visibleChats: active, archivedChats: archived };
  }, [mergedChats, tab, q, sidebarMetaById, pinnedChatIds]);

  /* -------------------------------- Handlers ------------------------------- */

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
    await Promise.all([
      refresh(),
      refreshMessageSidebar(),
      storiesStore.fetchFeed({ refresh: true }),
      storiesStore.fetchMyStories({ silent: true }),
    ]);
  }, [refresh, refreshMessageSidebar]);

  const toMenuTargetFromChat = useCallback(
    (item: EnrichedChatListItem): ContactMenuTarget => ({
      userId: item.user.id,
      fullName: item.user.fullName,
      username: item.user.username,
      nickname: item.nickname,
      avatarUrl: !item.user.isPhotoRestricted
        ? (item.user.avatar?.url ?? null)
        : null,
      isOnline: item.isOnline,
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
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      toast.info(`${displayName} removed from contacts.`);
    } catch (err: any) {
      toast.error(err?.message || "Could not remove contact.");
    }
  }, [removeTarget, removeContact, toast]);

  // Stable row callbacks so memoized rows are not re-rendered needlessly.
  const openChat = useCallback(
    (uid: string) => go(`/chat/${encodeURIComponent(uid)}`),
    [go],
  );
  const openContact = useCallback(
    (uid: string) => go(`/contact/${encodeURIComponent(uid)}`),
    [go],
  );
  const onChatMenu = useCallback(
    (it: EnrichedChatListItem) => setSheetItem(toMenuTargetFromChat(it)),
    [toMenuTargetFromChat],
  );
  const onChatNickname = useCallback(
    (it: EnrichedChatListItem) => openEditNickname(toMenuTargetFromChat(it)),
    [openEditNickname, toMenuTargetFromChat],
  );
  const onChatRemove = useCallback(
    (it: EnrichedChatListItem) => handleConfirmRemove(toMenuTargetFromChat(it)),
    [handleConfirmRemove, toMenuTargetFromChat],
  );
  const onChatArchive = useCallback(
    (uid: string, next: boolean) => void handleToggleArchive(uid, next),
    [handleToggleArchive],
  );
  const renderChatItem = useCallback(
    ({ item, index }: { item: EnrichedChatListItem; index: number }) => {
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
          onOpenChat={openChat}
          onOpenMenu={onChatMenu}
          onEditNickname={onChatNickname}
          onToggleArchive={onChatArchive}
          onConfirmRemove={onChatRemove}
          onSwipeStart={handleSwipeStart}
        />
      );
    },
    [
      sidebarMetaById,
      msgStoreState.disappearingByChat,
      activeUserId,
      lockedSet,
      pinnedChatIds,
      typingByUser,
      reduceMotion,
      p,
      s,
      openChat,
      onChatMenu,
      onChatNickname,
      onChatArchive,
      onChatRemove,
      handleSwipeStart,
    ],
  );

  /* -------------------------------- Derived UI ----------------------------- */

  const effectiveContactCount = apiContactsCount || totalContacts;
  const contactsLabel = `${effectiveContactCount} ${
    effectiveContactCount === 1 ? "contact" : "contacts"
  }`;

  const subtitle = segment === "chats"
    ? totalUnread > 0
      ? `${totalUnread} unread · ${contactsLabel}`
      : contactsLabel
    : segment === "calls"
      ? `${callHistory.items.length}${callHistory.hasMore ? "+" : ""} calls`
      : `${groups.activeGroups.length} groups`;

  const lockedOut = isLocked && isConfigured;

  const onSegmentChats = useCallback(() => setSegment("chats"), []);
  const onSegmentCalls = useCallback(() => setSegment("calls"), []);
  const onSegmentGroups = useCallback(() => setSegment("groups"), []);

  const toggleArchived = useCallback(() => setShowArchived((v) => !v), []);

  /* --------------------------------- Render -------------------------------- */

  const renderChatsBody = () => {
    return (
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
            {(offline || (error && chats.length > 0)) && (
              <StatusBanner
                p={p}
                s={s}
                offline={Boolean(offline)}
                message={
                  offline ? "Offline — showing cached chats." : String(error)
                }
                retryLabel="Retry refreshing chats"
                onRetry={() => void handleRefreshAllChats()}
              />
            )}

            {!q && !showArchived && <StoryTray />}

            {!q && tab === "All" && archivedChats.length > 0 && (
              <ArchivedBanner
                p={p}
                s={s}
                showArchived={showArchived}
                count={archivedChats.length}
                onToggle={toggleArchived}
              />
            )}

            {!q && !showArchived && tab === "All" && (
              <View style={s.activeNowDivider}>
                <StripSection title="Active now" sectionStyle={s.activeNowSection}>
                  {activeNowLoading && !activeNowError ? (
                    [0, 1, 2, 3, 4].map((index) => (
                      <View key={`active-skeleton-${index}`} style={s.activeSkeletonItem} accessibilityLabel="Loading active contacts">
                        <View style={[s.activeSkeletonAvatar, { backgroundColor: alpha(p.muted, 0.18) }]} />
                        <View style={[s.activeSkeletonLabel, { backgroundColor: alpha(p.muted, 0.14) }]} />
                      </View>
                    ))
                  ) : activeNowError ? (
                    <View style={s.activeNowMessage}>
                      <SairaText style={[s.activeNowMessageText, { color: p.muted }]}>Couldn’t load active contacts</SairaText>
                      <Pressable onPress={() => void refreshContacts()} accessibilityRole="button" accessibilityLabel="Retry loading active contacts" hitSlop={8}>
                        <SairaText style={[s.activeNowRetry, { color: p.primary }]}>Retry</SairaText>
                      </Pressable>
                    </View>
                  ) : activeNowContacts.length === 0 ? (
                    <View style={s.activeNowMessage}>
                      <SairaText style={[s.activeNowMessageText, { color: p.muted }]}>No contacts online</SairaText>
                    </View>
                  ) : (
                    activeNowContacts.map((contact) => {
                      const display = getContactDisplayName(contact, contact.nickname);
                      const uri = !contact.isPhotoRestricted ? contact.avatar?.url : null;
                      return (
                        <StripItem
                          key={contact.id}
                          label={display.split(" ")[0]}
                          labelStyle={s.activeNowName}
                          accessibilityLabel={`${display}, online`}
                          onPress={() => openChat(contact.id)}
                          avatar={<Avatar name={display} uri={uri} tint={getAvatarTint(contact.id)} size={38} online />}
                        />
                      );
                    })
                  )}
                </StripSection>
              </View>
            )}
          </>
        }
        renderItem={renderChatItem}
        ItemSeparatorComponent={Separator}
        ListEmptyComponent={
          loading && chats.length === 0 ? (
            <ChatListSkeletons count={5} />
          ) : error && chats.length === 0 ? (
            <View style={s.centerWrap}>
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
            <EmptyState
              icon={q ? "search" : "chatbubbles-outline"}
              title={
                q
                  ? `No results for “${query.trim()}”`
                  : showArchived
                    ? "No archived chats"
                    : tab === "Unread"
                      ? "No unread chats"
                      : tab === "Online"
                        ? "No contacts online"
                        : "No conversations yet"
              }
              subtitle={
                q
                  ? "Try a different name, nickname, or @username."
                  : tab === "All"
                    ? "Find people and add contacts to start messaging."
                    : "Switch tabs or pull down to refresh."
              }
              action={
                !q && tab === "All" && !showArchived ? (
                  <PrimaryButton
                    label="Find people"
                    icon="person-add"
                    onPress={() => go("/new-chat")}
                    style={s.ctaBtn}
                  />
                ) : undefined
              }
            />
          )
        }
      />
    );
  };

  const renderCallsBody = () => (
    <FlatList
      data={visibleCalls}
      keyExtractor={(item) => item.id}
      onScroll={onScroll}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={listContentStyle}
      refreshControl={
        <RefreshControl
          refreshing={callHistory.refreshing}
          onRefresh={() => void callHistory.refresh().catch(() => {})}
          tintColor={p.primary}
          colors={[p.primary]}
        />
      }
      onEndReached={() => void callHistory.loadMore().catch(() => {})}
      onEndReachedThreshold={0.4}
      renderItem={({ item, index }) => {
        const missed = item.direction === "incoming" && item.status === "missed";
        const callType = item.type === "video" ? "video" : "voice";
        const directionLabel = missed ? "Missed" : item.direction === "incoming" ? "Incoming" : "Outgoing";
        const time = formatRelativeTime(item.endedAt || item.startedAt);
        return (
          <View style={[s.utilityRow, index > 0 && s.utilityDivider]}>
            <Pressable
              onPress={() => openChat(item.user.id)}
              accessibilityRole="button"
              accessibilityLabel={`${item.user.fullName}, ${directionLabel.toLowerCase()} ${callType} call, ${time || "time unavailable"}. Open chat`}
              style={s.utilityIdentity}
            >
              <Avatar
                name={item.user.fullName}
                uri={item.user.avatar || null}
                tint={getAvatarTint(item.user.id || item.id)}
                size={45}
              />
              <View style={s.utilityText}>
                <SairaText numberOfLines={1} style={[s.utilityName, missed && { color: p.danger }]}>
                  {item.user.fullName}
                </SairaText>
                <View style={s.utilitySubRow}>
                  <Ionicons
                    name={item.direction === "incoming" ? "arrow-down" : "arrow-up"}
                    size={13}
                    color={missed ? p.danger : p.muted}
                  />
                  <SairaText numberOfLines={1} style={[s.utilitySubtitle, missed && { color: p.danger }]}>
                    {directionLabel} {callType} call
                  </SairaText>
                </View>
              </View>
            </Pressable>
            <View style={s.utilityCallActions}>
              {!!time && <SairaText style={s.utilityTime} numberOfLines={1}>{time}</SairaText>}
              <Pressable
                onPress={() => go(item.type === "video" ? `/video-call/${encodeURIComponent(item.user.id)}` : `/call/${encodeURIComponent(item.user.id)}`)}
                accessibilityRole="button"
                accessibilityLabel={`${item.type === "video" ? "Video call" : "Call"} ${item.user.fullName} back`}
                hitSlop={8}
                style={s.utilityAction}
              >
                <Ionicons name={item.type === "video" ? "videocam-outline" : "call-outline"} size={19} color={p.primary} />
              </Pressable>
            </View>
          </View>
        );
      }}
      ItemSeparatorComponent={Separator}
      ListFooterComponent={callHistory.loadingMore ? <ActivityIndicator color={p.primary} style={{ paddingVertical: 14 }} /> : undefined}
      ListEmptyComponent={
        callHistory.loading ? (
          <View style={s.utilitySkeletons}>
            {[0, 1, 2, 3, 4].map((n) => (
              <View key={n} style={s.utilitySkeletonRow}>
                <View style={s.utilitySkeletonAvatar} />
                <View style={s.utilitySkeletonInfo}>
                  <View style={[s.utilitySkeletonLine, { width: "56%" }]} />
                  <View style={[s.utilitySkeletonLine, { width: "36%", height: 8 }]} />
                </View>
                <View style={s.utilitySkeletonAction} />
              </View>
            ))}
          </View>
        ) : callHistory.error ? (
          <View style={s.utilityEmpty}>
            <Ionicons name="alert-circle-outline" size={26} color={p.muted} />
            <SairaText style={s.utilityEmptyTitle}>Couldn’t load calls</SairaText>
            <SairaText numberOfLines={1} style={s.utilityEmptySubtitle}>{callHistory.error}</SairaText>
            <Pressable onPress={() => void callHistory.refresh().catch(() => {})} accessibilityRole="button" accessibilityLabel="Retry loading calls" style={s.utilityEmptyAction}>
              <SairaText style={s.utilityEmptyActionText}>Try again</SairaText>
            </Pressable>
          </View>
        ) : (
          <View style={s.utilityEmpty}>
            <Ionicons name="call-outline" size={26} color={p.muted} />
            <SairaText style={s.utilityEmptyTitle}>{callsQuery.trim() || callFilter === "Missed" ? "No calls found" : "No calls yet"}</SairaText>
            <SairaText numberOfLines={1} style={s.utilityEmptySubtitle}>{callsQuery.trim() ? "Try another search." : callFilter === "Missed" ? "No missed calls to show." : "Your calls will appear here."}</SairaText>
          </View>
        )
      }
    />
  );

  const renderGroupsBody = () => (
    <FlatList
      data={visibleGroups}
      keyExtractor={(item) => String(item.id)}
      onScroll={onScroll}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={listContentStyle}
      refreshControl={
        <RefreshControl
          refreshing={groups.refreshing || groups.loading}
          onRefresh={() => void groups.refresh().catch(() => {})}
          tintColor={p.primary}
          colors={[p.primary]}
        />
      }
      renderItem={({ item, index }) => {
        const unread = (item.unreadCount ?? 0) > 0;
        const memberCount = item.memberCount ?? item.members.length;
        const preview = formatSidebarMessagePreview(item.lastMessage, {
          isLocked: item.isLocked,
          isMine: Boolean(groupsState.activeUserId && item.lastMessage?.senderId && String(item.lastMessage.senderId) === String(groupsState.activeUserId)),
        });
        const time = formatMessageTime(item.lastMessageAt || item.updatedAt || item.createdAt, appearance.timeFormat);
        return (
          <Pressable
            onPress={() => go(`/group/${encodeURIComponent(item.id)}`)}
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${memberCount} members. ${preview}${unread ? `, ${item.unreadCount} unread messages` : ""}`}
            style={s.utilityRow}
          >
            <Avatar name={item.name} uri={item.avatar ?? null} tint={getAvatarTint(item.id)} size={45} />
            <View style={s.utilityText}>
              <View style={s.utilityGroupTop}>
                <SairaText numberOfLines={1} style={[s.utilityName, unread && { fontFamily: fonts.bold }]}>{item.name}</SairaText>
                {!!time && <SairaText style={s.utilityTime} numberOfLines={1}>{time}</SairaText>}
              </View>
              <View style={s.utilitySubRow}>
                {item.e2ee && <Ionicons name="lock-closed" size={12} color={p.muted} />}
                <SairaText numberOfLines={1} style={[s.utilitySubtitle, { fontSize: previewFontSize }]}>{memberCount} members · {preview}</SairaText>
              </View>
            </View>
            {unread && <Badge count={item.unreadCount ?? 0} />}
          </Pressable>
        );
      }}
      ItemSeparatorComponent={Separator}
      ListEmptyComponent={
        groups.loading && !groups.loaded ? (
          <View style={s.utilitySkeletons}>
            {[0, 1, 2, 3, 4].map((n) => (
              <View key={n} style={s.utilitySkeletonRow}>
                <View style={s.utilitySkeletonAvatar} />
                <View style={s.utilitySkeletonInfo}>
                  <View style={[s.utilitySkeletonLine, { width: "56%" }]} />
                  <View style={[s.utilitySkeletonLine, { width: "36%", height: 8 }]} />
                </View>
                <View style={s.utilitySkeletonAction} />
              </View>
            ))}
          </View>
        ) : groups.error ? (
          <View style={s.utilityEmpty}>
            <Ionicons name="alert-circle-outline" size={26} color={p.muted} />
            <SairaText style={s.utilityEmptyTitle}>Couldn’t load groups</SairaText>
            <SairaText numberOfLines={1} style={s.utilityEmptySubtitle}>{groups.error}</SairaText>
            <Pressable onPress={() => void groups.refresh().catch(() => {})} accessibilityRole="button" accessibilityLabel="Retry loading groups" style={s.utilityEmptyAction}>
              <SairaText style={s.utilityEmptyActionText}>Try again</SairaText>
            </Pressable>
          </View>
        ) : (
          <View style={s.utilityEmpty}>
            <Ionicons name={groupsQuery.trim() ? "search" : "people-outline"} size={26} color={p.muted} />
            <SairaText style={s.utilityEmptyTitle}>{groupsQuery.trim() || groupFilter === "Unread" ? "No groups found" : "No groups yet"}</SairaText>
            <SairaText numberOfLines={1} style={s.utilityEmptySubtitle}>{groupsQuery.trim() ? "Try another search." : groupFilter === "Unread" ? "You have no unread group messages." : "Create a group to start chatting."}</SairaText>
            {!groupsQuery.trim() && groupFilter === "All" && (
              <Pressable onPress={() => go("/new-group")} accessibilityRole="button" accessibilityLabel="Create group" style={s.utilityEmptyAction}>
                <SairaText style={s.utilityEmptyActionText}>Create group</SairaText>
              </Pressable>
            )}
          </View>
        )
      }
    />
  );

  const sheetDisplayName = sheetItem
    ? getContactDisplayName(
        { fullName: sheetItem.fullName, username: sheetItem.username },
        sheetItem.nickname,
      )
    : undefined;
  const sheetIsArchived = sheetItem
    ? Boolean(sidebarMetaById.get(sheetItem.userId)?.isArchived)
    : false;

  return (
    <Screen>
      <ScreenTop
        title="Chats"
        subtitle={lockedOut ? "App Lock active" : subtitle}
        scrolled={scrolled}
        compact
        actions={
          <>
            <HeaderButton
              icon="bookmark-outline"
              label="Saved messages"
              onPress={() => go("/saved")}
            />
            <HeaderButton
              icon="calendar-outline"
              label="Scheduled messages"
              onPress={() => go("/scheduled")}
              badgeCount={allScheduledCount > 0 ? allScheduledCount : undefined}
            />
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
        {/* Segmented control: Chats | Calls | Groups */}
        <View style={s.segmentWrap}>
          <View style={s.segmentTrack} accessibilityRole="tablist">
            <SegmentTab
              p={p}
              s={s}
              label="Chats"
              active={segment === "chats"}
              badge={lockedOut ? 0 : totalUnread}
              tone="primary"
              accessibilityLabel={
                totalUnread > 0 ? `Chats, ${totalUnread} unread` : "Chats"
              }
              onPress={onSegmentChats}
            />
            <SegmentTab
              p={p}
              s={s}
              label="Calls"
              active={segment === "calls"}
              badge={lockedOut ? 0 : callHistory.missedUnseenCount}
              tone="danger"
              accessibilityLabel={
                callHistory.missedUnseenCount > 0
                  ? `Calls, ${callHistory.missedUnseenCount} missed`
                  : "Calls"
              }
              onPress={onSegmentCalls}
            />
            <SegmentTab
              p={p}
              s={s}
              label="Groups"
              active={segment === "groups"}
              badge={lockedOut ? 0 : totalGroupUnread}
              tone="primary"
              accessibilityLabel={
                totalGroupUnread > 0
                  ? `Groups, ${totalGroupUnread} unread messages`
                  : "Groups"
              }
              onPress={onSegmentGroups}
            />
          </View>
        </View>

        {segment === "chats" && !lockedOut && (
          <>
            <SearchBar
              value={query}
              onChangeText={setQuery}
              placeholder="Search contacts or messages"
              label="Search contacts and chats"
              style={{ height: 38, borderWidth: StyleSheet.hairlineWidth }}
            />
            <TabPills
              tabs={FILTER_TABS}
              active={tab}
              onChange={setTab}
              contentContainerStyle={{ paddingTop: 8 }}
              badges={{
                Unread: unreadThreadCount,
                Online: onlinePeople.length,
              }}
            />
          </>
        )}

        {segment === "calls" && !lockedOut && (
          <>
            <SearchBar
              value={callsQuery}
              onChangeText={setCallsQuery}
              placeholder="Search calls"
              label="Search calls"
              style={{ height: 38, borderWidth: StyleSheet.hairlineWidth }}
            />
            <TabPills
              tabs={CALL_FILTER_TABS}
              active={callFilter}
              onChange={setCallFilter}
              badges={{ Missed: callHistory.missedUnseenCount }}
              badgeTone="danger"
              contentContainerStyle={{ paddingTop: 8 }}
            />
          </>
        )}

        {segment === "groups" && !lockedOut && (
          <>
            <SearchBar
              value={groupsQuery}
              onChangeText={setGroupsQuery}
              placeholder="Search groups"
              label="Search groups"
              style={{ height: 38, borderWidth: StyleSheet.hairlineWidth }}
            />
            <TabPills
              tabs={GROUP_FILTER_TABS}
              active={groupFilter}
              onChange={setGroupFilter}
              badges={{ Unread: totalGroupUnread }}
              contentContainerStyle={{ paddingTop: 8 }}
            />
          </>
        )}
      </ScreenTop>

      {lockedOut ? (
        <View style={s.centerWrap}>
          <EmptyState
            icon="lock-closed-outline"
            title="Chats hidden"
            subtitle="Unlock Chatty to view your contacts and conversations."
          />
        </View>
      ) : (
        <>
          <View style={{ flex: 1, display: segment === "chats" ? "flex" : "none" }}>
            {renderChatsBody()}
          </View>
          <View style={{ flex: 1, display: segment === "calls" ? "flex" : "none" }}>
            {renderCallsBody()}
          </View>
          <View style={{ flex: 1, display: segment === "groups" ? "flex" : "none" }}>
            {renderGroupsBody()}
          </View>
        </>
      )}

      {!lockedOut && segment === "chats" && (
        <Fab
          icon="create-outline"
          label="Start new chat or add contact"
          onPress={() => go("/new-chat")}
        />
      )}

      <ActionSheet
        visible={Boolean(sheetItem)}
        onClose={() => setSheetItem(null)}
        title={sheetDisplayName}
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
              name={sheetDisplayName ?? sheetItem.fullName}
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
                openChat(uid);
              }}
            />
            <SheetAction
              icon="person-outline"
              label="View contact profile"
              onPress={() => {
                const uid = sheetItem.userId;
                setSheetItem(null);
                openContact(uid);
              }}
            />
            <SheetAction
              icon="create-outline"
              label="Edit nickname"
              onPress={() => openEditNickname(sheetItem)}
            />
            <SheetAction
              icon={
                sheetIsArchived ? "arrow-up-circle-outline" : "archive-outline"
              }
              label={sheetIsArchived ? "Unarchive chat" : "Archive chat"}
              onPress={() => {
                const uid = sheetItem.userId;
                setSheetItem(null);
                void handleToggleArchive(uid, !sheetIsArchived);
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
            ? `${getContactDisplayName(
                {
                  fullName: removeTarget.fullName,
                  username: removeTarget.username,
                },
                removeTarget.nickname,
              )} will be removed from your contacts. You can add them again later.`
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

      <StoryViewerModal />
      <StoryCreatorModal />
      <MyStoriesSheet />
      <StoryViewersSheet />
    </Screen>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                    */
/* -------------------------------------------------------------------------- */

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    activeNowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
      paddingBottom: 6,
    },
    activeNowSection: { paddingTop: 7, minHeight: 72 },
    activeNowName: { marginTop: 3, lineHeight: 14 },
    activeSkeletonItem: { width: 48, alignItems: "center", gap: 5 },
    activeSkeletonAvatar: { width: 38, height: 38, borderRadius: RADIUS.full },
    activeSkeletonLabel: { width: 32, height: 8, borderRadius: RADIUS.full },
    activeNowMessage: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 2 },
    activeNowMessageText: { fontFamily: fonts.medium, fontSize: 12, includeFontPadding: false },
    activeNowRetry: { fontFamily: fonts.semiBold, fontSize: 12, includeFontPadding: false },
    /* Segmented control */
    segmentWrap: {
      paddingHorizontal: space.screen,
      paddingBottom: 8,
    },
    segmentTrack: {
      flexDirection: "row",
      padding: 4,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
      gap: 4,
    },
    segmentBtn: {
      flex: 1,
      minHeight: 40,
      borderRadius: radius.control,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      borderWidth: 1,
      borderColor: "transparent",
    },
    segmentBtnActive: {
      backgroundColor: p.card,
      borderColor: p.line,
      shadowColor: "#000",
      shadowOpacity: 0.08,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 2,
    },
    segmentText: {
      fontFamily: fonts.medium,
      fontSize: 13,
      letterSpacing: 0.1,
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
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    segmentBadgeText: {
      fontFamily: fonts.bold,
      fontSize: 10,
      includeFontPadding: false,
    },
    utilityRow: {
      minHeight: 64,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
      paddingHorizontal: space.screen,
      paddingVertical: 7,
      backgroundColor: p.bg,
    },
    utilityDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.line,
    },
    utilityIdentity: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: 11,
    },
    utilityText: { flex: 1, minWidth: 0, gap: 3 },
    utilityGroupTop: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    utilityName: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 19,
      color: p.text,
      includeFontPadding: false,
    },
    utilitySubRow: { flexDirection: "row", alignItems: "center", gap: 4 },
    utilitySubtitle: {
      flexShrink: 1,
      fontFamily: fonts.regular,
      fontSize: 11.5,
      lineHeight: 15,
      color: p.muted,
      includeFontPadding: false,
    },
    utilityCallActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    utilityTime: {
      maxWidth: 66,
      fontFamily: fonts.regular,
      fontSize: 10.5,
      lineHeight: 14,
      color: p.muted,
      textAlign: "right",
      includeFontPadding: false,
    },
    utilityAction: {
      width: 36,
      height: 36,
      borderRadius: RADIUS.full,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: alpha(p.primary, 0.1),
    },
    utilitySkeletons: { paddingHorizontal: space.screen, paddingTop: 4 },
    utilitySkeletonRow: {
      minHeight: 64,
      flexDirection: "row",
      alignItems: "center",
      gap: 11,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
    },
    utilitySkeletonAvatar: { width: 44, height: 44, borderRadius: RADIUS.full, backgroundColor: alpha(p.muted, 0.18) },
    utilitySkeletonInfo: { flex: 1, gap: 8 },
    utilitySkeletonLine: { height: 11, borderRadius: RADIUS.full, backgroundColor: alpha(p.muted, 0.14) },
    utilitySkeletonAction: { width: 34, height: 34, borderRadius: RADIUS.full, backgroundColor: alpha(p.muted, 0.12) },
    utilityEmpty: {
      flexGrow: 1,
      minHeight: 180,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: space.screen,
      gap: 5,
    },
    utilityEmptyTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 19,
      color: p.text,
      includeFontPadding: false,
    },
    utilityEmptySubtitle: {
      maxWidth: "100%",
      fontFamily: fonts.regular,
      fontSize: 11.5,
      lineHeight: 15,
      color: p.muted,
      includeFontPadding: false,
    },
    utilityEmptyAction: {
      minHeight: 36,
      marginTop: 5,
      paddingHorizontal: 12,
      borderRadius: radius.control,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: alpha(p.primary, 0.12),
    },
    utilityEmptyActionText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      color: p.primary,
      includeFontPadding: false,
    },

    /* Swipe actions */
    swipeActions: {
      flexDirection: "row",
      alignItems: "stretch",
    },
    swipeBtn: {
      width: SWIPE_BTN_WIDTH,
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingHorizontal: 6,
    },
    swipeBtnPressed: {
      opacity: 0.85,
    },
    swipeBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      letterSpacing: 0.1,
      includeFontPadding: false,
    },

    /* Layout helpers */
    centerWrap: {
      flex: 1,
      justifyContent: "center",
    },
    ctaBtn: {
      marginTop: 20,
    },
    loadMoreWrap: {
      paddingVertical: 18,
      alignItems: "center",
      justifyContent: "center",
    },

    /* Status banner */
    bannerWrap: {
      paddingHorizontal: space.screen,
      paddingTop: 10,
      paddingBottom: 4,
    },
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingLeft: 14,
      paddingRight: 6,
      paddingVertical: 8,
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
    },
    bannerText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 18,
      includeFontPadding: false,
    },
    retryChip: {
      minHeight: 36,
      paddingHorizontal: 12,
      justifyContent: "center",
    },
    retryText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      includeFontPadding: false,
    },

    /* Archived banner */
    archivedBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: space.screen,
      paddingVertical: 12,
      minHeight: 56,
    },
    archivedPressed: {
      backgroundColor: alpha(p.muted, 0.08),
    },
    archivedIcon: {
      width: 38,
      height: 38,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    archivedLabel: {
      flex: 1,
      fontFamily: fonts.semiBold,
      fontSize: 14,
      includeFontPadding: false,
    },
    archivedCountPill: {
      minWidth: 24,
      height: 22,
      paddingHorizontal: 8,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    archivedCount: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      includeFontPadding: false,
    },
  });
