import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { alpha } from "../theme/theme";
import { StatusBar } from "expo-status-bar";
import {
  ActionSheet,
  Avatar,
  EmptyState,
  PrimaryButton,
  SheetAction,
  UiPalette,
  fonts,
  listContentStyle,
  usePalette,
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
  useContactsStore,
  useRemoveContact,
} from "../hooks/useContacts";
import { useChatSidebar, useMessagesStore } from "../hooks/useMessages";
import { useAppLock } from "../hooks/useAppLock";
import { chatLockManager } from "../lib/messages/chatLockManager";
import { usePrivacyStore } from "../lib/privacy/privacyStore";
import { useNotificationUnreadCount } from "../lib/notifications/notificationStore";
import { useToast } from "../hooks/useToast";
import type { EnrichedChatListItem } from "../lib/contacts/contactsStore";
import {
  formatLastMessagePreview,
  formatRelativeTime,
  getAvatarTint,
  getContactDisplayName,
} from "../lib/contacts/contactHelpers";
import { useAppearancePreferences } from "../lib/appearance/appearancePreferencesStore";

/* -------------------------------------------------------------------------- */
/*  Types & constants                                                         */
/* -------------------------------------------------------------------------- */

const FILTER_TABS = ["All", "Unread", "Pinned"] as const;
type FilterTab = (typeof FILTER_TABS)[number];

type ContactMenuTarget = {
  userId: string;
  fullName: string;
  username: string;
  nickname: string | null;
  avatarUrl: string | null;
  isOnline: boolean;
};

const SWIPE_BTN_WIDTH = 76;
const AVATAR_SIZE = 56;
const ONLINE_AVATAR_SIZE = 54;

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
      <SairaText
        style={[s.swipeBtnText, { color: foreground }]}
        numberOfLines={1}
      >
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
  const fg = offline ? p.primary : p.danger;
  return (
    <View style={s.bannerWrap}>
      <View
        style={[
          s.banner,
          {
            backgroundColor: offline ? alpha(p.primary, 0.14) : p.dangerBg,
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
          <SairaText style={[s.retryText, { color: p.primary }]}>
            Retry
          </SairaText>
        </Pressable>
      </View>
    </View>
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
        <SairaText style={[s.archivedCount, { color: p.muted }]}>
          {count}
        </SairaText>
      </View>
      <Ionicons name="chevron-forward" size={16} color={p.muted} />
    </Pressable>
  );
});

/* Online-now story style item */
const OnlineItem = memo(function OnlineItem({
  item,
  p,
  s,
  onPress,
}: {
  item: EnrichedChatListItem;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
  onPress: (userId: string) => void;
}) {
  const displayName = getContactDisplayName(item.user, item.nickname);
  const firstName = displayName.split(" ")[0];
  const avatarUri = !item.user.isPhotoRestricted ? item.user.avatar?.url : null;
  return (
    <Pressable
      onPress={() => onPress(item.user.id)}
      accessibilityRole="button"
      accessibilityLabel={`${displayName} is online. Open chat`}
      style={({ pressed }) => [s.onlineItem, pressed && { opacity: 0.8 }]}
    >
      <View style={[s.onlineRing, { borderColor: p.primary }]}>
        <Avatar
          name={displayName}
          uri={avatarUri}
          tint={getAvatarTint(item.user.id)}
          online={false}
          size={ONLINE_AVATAR_SIZE}
        />
        <View
          style={[
            s.onlineDot,
            { backgroundColor: p.primary, borderColor: p.bg },
          ]}
        />
      </View>
      <SairaText style={[s.onlineName, { color: p.text }]} numberOfLines={1}>
        {firstName}
      </SairaText>
    </Pressable>
  );
});

/* -------------------------------------------------------------------------- */
/*  Rows                                                                      */
/* -------------------------------------------------------------------------- */

const ChatRow = memo(function ChatRow({
  item,
  last,
  currentUserId,
  isLockedChat,
  isArchived,
  isPinned,
  hasDisappearing,
  isTyping,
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
  last: boolean;
  currentUserId: string | null;
  isLockedChat: boolean;
  isArchived: boolean;
  isPinned: boolean;
  hasDisappearing: boolean;
  isTyping: boolean;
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
  const previewFontSize =
    appearance.fontSize === "small"
      ? 12
      : appearance.fontSize === "large"
        ? 15.5
        : 13.5;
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
        background={p.primary}
        foreground={p.onPrimary}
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

  const previewColor =
    isTyping || preview.isEncrypted ? p.primary : unread ? p.text : p.muted;

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      onSwipeableWillOpen={() => onSwipeStart(swipeRef.current)}
      renderRightActions={renderRightActions}
    >
      <Pressable
        onPress={() => onOpenChat(item.user.id)}
        onLongPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
            () => {},
          );
          onOpenMenu(item);
        }}
        accessibilityRole="button"
        accessibilityHint="Tap to open chat, swipe left for actions, or long press for menu"
        accessibilityLabel={`${displayName}. ${isTyping ? "Typing" : isLockedChat ? "Locked chat" : preview.text}. ${timeLabel}${
          unread ? `. ${item.unread} unread` : ""
        }`}
        style={({ pressed }) => [
          s.row,
          {
            backgroundColor: pressed
              ? p.pressed
              : unread
                ? alpha(p.primary, 0.05)
                : p.bg,
          },
        ]}
      >
        <Avatar
          name={displayName}
          uri={avatarUri}
          tint={tint}
          online={item.isOnline}
          size={AVATAR_SIZE}
        />
        <View style={s.copy}>
          <View style={s.line}>
            <SairaText
              style={[
                s.name,
                {
                  color: p.text,
                  fontFamily: unread ? fonts.semiBold : fonts.medium,
                },
              ]}
              numberOfLines={1}
            >
              {displayName}
            </SairaText>
            {isPinned && <Ionicons name="pin" size={12} color={p.muted} />}
            <SairaText
              style={[
                s.time,
                {
                  color: unread ? p.primary : p.muted,
                  fontFamily: unread ? fonts.semiBold : fonts.regular,
                },
              ]}
            >
              {timeLabel}
            </SairaText>
          </View>
          <View style={s.line}>
            {!isTyping &&
              !isLockedChat &&
              preview.isOwn &&
              !item.lastMessage?.isDeleted && (
                <Ionicons
                  name="checkmark-done"
                  size={16}
                  color={preview.isSeen ? p.primary : p.muted}
                />
              )}
            {!isTyping && !isLockedChat && preview.icon && (
              <Ionicons
                name={preview.icon}
                size={13}
                color={preview.isEncrypted ? p.primary : p.muted}
              />
            )}
            <SairaText
              numberOfLines={1}
              style={[
                s.preview,
                {
                  color: previewColor,
                  fontSize: previewFontSize,
                  lineHeight: previewFontSize + 5,
                  fontFamily:
                    unread || isTyping ? fonts.semiBold : fonts.regular,
                },
              ]}
            >
              {isTyping
                ? "typing…"
                : isLockedChat
                  ? "Locked chat"
                  : preview.text}
            </SairaText>
            {hasDisappearing && (
              <Ionicons name="timer-outline" size={13} color={p.muted} />
            )}
            {isLockedChat && (
              <Ionicons name="lock-closed" size={13} color={p.muted} />
            )}
            {unread && (
              <View style={[s.unreadBadge, { backgroundColor: p.primary }]}>
                <SairaText style={[s.unreadText, { color: p.onPrimary }]}>
                  {item.unread > 99 ? "99+" : item.unread}
                </SairaText>
              </View>
            )}
          </View>
        </View>
        {!last && <View style={[s.divider, { backgroundColor: p.line }]} />}
      </Pressable>
    </ReanimatedSwipeable>
  );
});

/* -------------------------------------------------------------------------- */
/*  Screen                                                                    */
/* -------------------------------------------------------------------------- */

export default function Chats() {
  const router = useRouter();
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const insets = useSafeAreaInsets();
  const toast = useToast();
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
  const { count: apiContactsCount } = useContactsCount();
  const { removeContact } = useRemoveContact();

  const [tab, setTab] = useState<FilterTab>("All");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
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
      if (tab === "Pinned" && !pinnedChatIds[c.user.id]) return false;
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
  }, [mergedChats, tab, q, sidebarMetaById, pinnedChatIds, lockedSet]);

  // Contacts that are online right now (for the "Online now" strip)
  const onlineChats = useMemo(
    () =>
      mergedChats
        .filter(
          (c) =>
            c.isOnline &&
            !sidebarMetaById.get(c.user.id)?.isArchived &&
            !lockedSet.has(c.user.id),
        )
        .slice(0, 15),
    [mergedChats, sidebarMetaById, lockedSet],
  );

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
    await Promise.all([refresh(), refreshMessageSidebar()]);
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

  const toggleSearch = useCallback(() => {
    setSearchOpen((open) => {
      if (open) setQuery("");
      return !open;
    });
  }, []);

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
  const listData = showArchived ? archivedChats : visibleChats;

  const renderChatItem = useCallback(
    ({ item, index }: { item: EnrichedChatListItem; index: number }) => {
      const sb = sidebarMetaById.get(item.user.id);
      const disSec = msgStoreState.disappearingByChat[item.user.id] ?? 0;
      return (
        <ChatRow
          item={item}
          last={index === listData.length - 1}
          currentUserId={activeUserId}
          isLockedChat={lockedSet.has(item.user.id) || Boolean(sb?.isLocked)}
          isArchived={Boolean(sb?.isArchived)}
          isPinned={Boolean(pinnedChatIds[item.user.id])}
          hasDisappearing={disSec > 0}
          isTyping={Boolean(typingByUser[item.user.id])}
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
      listData.length,
      sidebarMetaById,
      msgStoreState.disappearingByChat,
      activeUserId,
      lockedSet,
      pinnedChatIds,
      typingByUser,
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

  const lockedOut = isLocked && isConfigured;

  const toggleArchived = useCallback(() => setShowArchived((v) => !v), []);

  const showOnlineStrip =
    !showArchived && !q && tab === "All" && onlineChats.length > 0;

  /* --------------------------------- Render -------------------------------- */

  const renderChatsBody = () => {
    return (
      <FlatList
        data={listData}
        keyExtractor={(item) => item.user.id}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[listContentStyle, s.listBottomSpace]}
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
          <View style={s.listHeader}>
            {showOnlineStrip && (
              <View style={s.onlineSection}>
                <SairaText style={[s.sectionLabel, { color: p.muted }]}>
                  ONLINE NOW
                </SairaText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={s.onlineRow}
                >
                  {onlineChats.map((c) => (
                    <OnlineItem
                      key={c.user.id}
                      item={c}
                      p={p}
                      s={s}
                      onPress={openChat}
                    />
                  ))}
                </ScrollView>
              </View>
            )}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={s.chips}
            >
              {FILTER_TABS.map((value) => {
                const active = tab === value;
                const count = value === "Unread" ? unreadThreadCount : 0;
                return (
                  <Pressable
                    key={value}
                    onPress={() => setTab(value)}
                    hitSlop={6}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    style={[
                      s.chip,
                      {
                        backgroundColor: active
                          ? alpha(p.primary, 0.18)
                          : p.card,
                        borderColor: active ? alpha(p.primary, 0.4) : p.line,
                      },
                    ]}
                  >
                    <SairaText
                      style={[
                        s.chipText,
                        { color: active ? p.primary : p.muted },
                      ]}
                    >
                      {count > 0 ? `${value} ${count}` : value}
                    </SairaText>
                  </Pressable>
                );
              })}
            </ScrollView>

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

            {(showArchived ||
              (!q && tab === "All" && archivedChats.length > 0)) && (
              <ArchivedBanner
                p={p}
                s={s}
                showArchived={showArchived}
                count={archivedChats.length}
                onToggle={toggleArchived}
              />
            )}

            {listData.length > 0 && (
              <SairaText
                style={[s.sectionLabel, s.messagesLabel, { color: p.muted }]}
              >
                {showArchived ? "ARCHIVED" : "MESSAGES"}
              </SairaText>
            )}
          </View>
        }
        renderItem={renderChatItem}
        ListEmptyComponent={
          loading && chats.length === 0 ? (
            <ChatListSkeletons count={5} />
          ) : error && chats.length === 0 ? (
            <View style={s.centerWrap}>
              <EmptyState
                icon={
                  offline ? "cloud-offline-outline" : "alert-circle-outline"
                }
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
                      : tab === "Pinned"
                        ? "No pinned chats"
                        : "No conversations yet"
              }
              subtitle={
                q
                  ? "Try a different name, nickname, or @username."
                  : tab === "All"
                    ? "Start a conversation with the compose button."
                    : "Switch tabs or pull down to refresh."
              }
            />
          )
        }
      />
    );
  };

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
    <View style={[s.screen, { backgroundColor: p.bg }]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <View style={s.headerRow}>
          <View style={s.headerCopy}>
            <SairaText style={[s.headerTitle, { color: p.text }]}>
              Chats
            </SairaText>
            <SairaText style={[s.headerSubtitle, { color: p.muted }]}>
              {lockedOut
                ? "App Lock active"
                : `${totalUnread > 0 ? `${totalUnread} unread · ` : ""}${contactsLabel}`}
            </SairaText>
          </View>

          {!lockedOut && (
            <Pressable
              onPress={toggleSearch}
              accessibilityRole="button"
              accessibilityLabel={searchOpen ? "Close search" : "Open search"}
              style={({ pressed }) => [
                s.iconBtn,
                {
                  backgroundColor: pressed
                    ? p.pressed
                    : searchOpen
                      ? alpha(p.primary, 0.16)
                      : p.card,
                  borderColor: searchOpen ? alpha(p.primary, 0.4) : p.line,
                },
              ]}
            >
              <Ionicons
                name={searchOpen ? "close" : "search"}
                size={20}
                color={searchOpen ? p.primary : p.text}
              />
            </Pressable>
          )}

          <Pressable
            onPress={() => go("/notifications")}
            accessibilityRole="button"
            accessibilityLabel={
              unreadNotifications > 0
                ? `Notifications, ${unreadNotifications} unread`
                : "Notifications"
            }
            style={({ pressed }) => [
              s.iconBtn,
              {
                backgroundColor: pressed ? p.pressed : p.card,
                borderColor: p.line,
              },
            ]}
          >
            <Ionicons name="notifications-outline" size={21} color={p.text} />
            {unreadNotifications > 0 && (
              <View style={[s.bellBadge, { backgroundColor: p.primary }]}>
                <SairaText style={[s.unreadText, { color: p.onPrimary }]}>
                  {unreadNotifications > 99 ? "99+" : unreadNotifications}
                </SairaText>
              </View>
            )}
          </Pressable>
        </View>

        {!lockedOut && (searchOpen || query.length > 0) && (
          <View style={[s.search, { backgroundColor: p.card }]}>
            <Ionicons name="search" size={18} color={p.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              autoFocus={searchOpen}
              placeholder="Search contacts or messages"
              placeholderTextColor={p.muted}
              selectionColor={p.primary}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search contacts and chats"
              style={[s.searchInput, { color: p.text }]}
            />
            {query ? (
              <Pressable
                onPress={() => setQuery("")}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={18} color={p.muted} />
              </Pressable>
            ) : null}
          </View>
        )}
      </View>

      {lockedOut ? (
        <View style={s.centerWrap}>
          <EmptyState
            icon="lock-closed-outline"
            title="Chats hidden"
            subtitle="Unlock Chatty to view your conversations."
          />
        </View>
      ) : (
        <View style={s.screen}>{renderChatsBody()}</View>
      )}

      {!lockedOut && (
        <Pressable
          onPress={() => go("/new-chat")}
          accessibilityRole="button"
          accessibilityLabel="Start new chat or add contact"
          style={({ pressed }) => [
            s.fab,
            {
              backgroundColor: p.primary,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            },
          ]}
        >
          <Ionicons name="chatbubble-ellipses" size={24} color={p.onPrimary} />
        </Pressable>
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
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                    */
/* -------------------------------------------------------------------------- */

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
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
    screen: { flex: 1 },
    listBottomSpace: { paddingBottom: 100 },
    listHeader: { paddingBottom: 4 },

    /* Header */
    header: { paddingHorizontal: 16, paddingBottom: 8 },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    headerCopy: { flex: 1, minWidth: 0 },
    headerTitle: {
      fontFamily: fonts.bold,
      fontSize: 26,
      lineHeight: 34,
      includeFontPadding: false,
    },
    headerSubtitle: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 16,
      includeFontPadding: false,
    },
    iconBtn: {
      width: 42,
      height: 42,
      borderRadius: RADIUS.full,
      borderWidth: StyleSheet.hairlineWidth,
      alignItems: "center",
      justifyContent: "center",
    },
    bellBadge: {
      position: "absolute",
      top: -4,
      right: -4,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: RADIUS.full,
      alignItems: "center",
      justifyContent: "center",
    },
    search: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      height: 46,
      marginTop: 14,
      paddingHorizontal: 16,
      borderRadius: RADIUS.full,
    },
    searchInput: {
      flex: 1,
      height: "100%",
      paddingVertical: 0,
      fontFamily: fonts.regular,
      fontSize: 14,
    },

    /* Section labels */
    sectionLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      letterSpacing: 1,
      paddingHorizontal: 16,
      includeFontPadding: false,
    },
    messagesLabel: {
      marginTop: 8,
      marginBottom: 4,
    },

    /* Online now strip */
    onlineSection: { paddingTop: 6, paddingBottom: 4, gap: 10 },
    onlineRow: { paddingHorizontal: 16, gap: 16 },
    onlineItem: { alignItems: "center", width: 64, gap: 6 },
    onlineRing: {
      padding: 2,
      borderRadius: RADIUS.full,
      borderWidth: 2,
    },
    onlineDot: {
      position: "absolute",
      right: 2,
      bottom: 2,
      width: 14,
      height: 14,
      borderRadius: 7,
      borderWidth: 2,
    },
    onlineName: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      includeFontPadding: false,
      maxWidth: 64,
    },

    /* Filter chips */
    chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
    chip: {
      height: 34,
      paddingHorizontal: 18,
      borderRadius: RADIUS.full,
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    chipText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      includeFontPadding: false,
    },

    /* Chat rows */
    row: {
      position: "relative",
      flexDirection: "row",
      alignItems: "center",
      minHeight: 80,
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    copy: { flex: 1, minWidth: 0, marginLeft: 14, gap: 5 },
    line: { flexDirection: "row", alignItems: "center", gap: 5 },
    name: {
      flex: 1,
      fontSize: 16,
      lineHeight: 21,
      includeFontPadding: false,
    },
    time: { fontSize: 11, lineHeight: 14 },
    preview: { flex: 1, includeFontPadding: false },
    unreadBadge: {
      minWidth: 22,
      height: 22,
      paddingHorizontal: 6,
      borderRadius: RADIUS.full,
      alignItems: "center",
      justifyContent: "center",
    },
    unreadText: { fontFamily: fonts.semiBold, fontSize: 10.5 },
    divider: {
      position: "absolute",
      left: 86,
      right: 0,
      bottom: 0,
      height: StyleSheet.hairlineWidth,
    },
    fab: {
      position: "absolute",
      right: 18,
      bottom: 16,
      width: 58,
      height: 58,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 29,
      elevation: 6,
      shadowColor: "#000000",
      shadowOpacity: 0.25,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
    },
    centerWrap: {
      flex: 1,
      justifyContent: "center",
    },
    ctaBtn: {
      marginTop: 20,
    },

    /* Status banner */
    bannerWrap: {
      paddingHorizontal: 16,
      paddingTop: 4,
      paddingBottom: 6,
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
      gap: 14,
      paddingHorizontal: 16,
      minHeight: 52,
    },
    archivedPressed: {
      backgroundColor: alpha(p.muted, 0.08),
    },
    archivedIcon: {
      width: AVATAR_SIZE,
      height: 36,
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
