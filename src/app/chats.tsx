import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { memo, useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, SectionList, StyleSheet, View } from "react-native";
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
} from "../hooks/useMessages";
import { useAllScheduledMessages } from "../hooks/useScheduled";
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
import { StoryTray } from "../components/stories/StoryTray";
import { StoryCreatorModal } from "../components/stories/StoryCreatorModal";
import { StoryViewerModal } from "../components/stories/StoryViewerModal";
import { StoryViewersSheet } from "../components/stories/StoryViewersSheet";
import { MyStoriesSheet } from "../components/stories/MyStoriesSheet";
import { storiesStore } from "../lib/stories/storiesStore";

/* -------------------------------------------------------------------------- */
/*  Types & constants                                                         */
/* -------------------------------------------------------------------------- */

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
          onPress={() => onOpenProfile(item.id)}
          onLongPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
              () => {},
            );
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
  const {
    contacts,
    loaded: contactsLoaded,
    hasMore: contactsHasMore,
    loading: loadingContacts,
    loadingMore: loadingMoreContacts,
    offline: contactsOffline,
    error: contactsError,
    refresh: refreshContacts,
    loadMore: loadMoreContacts,
  } = useContactsList();
  const { count: apiContactsCount, refresh: refreshContactsCount } =
    useContactsCount();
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
  const trimmedContactQuery = contactQuery.trim();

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
          lastSeen: sb.lastSeen ?? null,
          showOnlineStatus: sb.showOnlineStatus,
          isPhotoRestricted: sb.isPhotoRestricted,
          isLastSeenRestricted: sb.isLastSeenRestricted,
          isOnlineRestricted: sb.isOnlineRestricted,
          isAboutRestricted: sb.isAboutRestricted,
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

  const onlineContactsCount = useMemo(
    () => contacts.filter((c) => c.isOnline).length,
    [contacts],
  );
  const activeNowContacts = useMemo(
    () => contacts.filter((c) => c.isOnline),
    [contacts],
  );
  const activeNowLoading = !contactsLoaded || (loadingContacts && contacts.length === 0);
  const activeNowError = Boolean(contactsError && contacts.length === 0);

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

    // Stable sort keeps recency order inside pinned / unpinned groups.
    active.sort((a, b) => {
      const ap = pinnedChatIds[a.user.id] ? 1 : 0;
      const bp = pinnedChatIds[b.user.id] ? 1 : 0;
      return bp - ap;
    });

    return { visibleChats: active, archivedChats: archived };
  }, [mergedChats, tab, q, sidebarMetaById, pinnedChatIds]);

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

  const handleRefreshContacts = useCallback(async () => {
    await Promise.all([refreshContacts(), refreshContactsCount()]);
  }, [refreshContacts, refreshContactsCount]);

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

  const toMenuTargetFromContact = useCallback(
    (item: ContactUser): ContactMenuTarget => ({
      userId: item.id,
      fullName: item.fullName,
      username: item.username,
      nickname: item.nickname,
      avatarUrl: !item.isPhotoRestricted ? (item.avatar?.url ?? null) : null,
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
  const onContactMenu = useCallback(
    (c: ContactUser) => setSheetItem(toMenuTargetFromContact(c)),
    [toMenuTargetFromContact],
  );
  const onContactNickname = useCallback(
    (c: ContactUser) => openEditNickname(toMenuTargetFromContact(c)),
    [openEditNickname, toMenuTargetFromContact],
  );
  const onContactRemove = useCallback(
    (c: ContactUser) => handleConfirmRemove(toMenuTargetFromContact(c)),
    [handleConfirmRemove, toMenuTargetFromContact],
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

  const renderContactItem = useCallback(
    ({ item, index }: { item: ContactUser; index: number }) => (
      <ContactDirectoryRow
        item={item}
        index={index}
        reduceMotion={reduceMotion}
        p={p}
        s={s}
        onOpenProfile={openContact}
        onOpenMenu={onContactMenu}
        onEditNickname={onContactNickname}
        onConfirmRemove={onContactRemove}
        onSwipeStart={handleSwipeStart}
      />
    ),
    [
      reduceMotion,
      p,
      s,
      openContact,
      onContactMenu,
      onContactNickname,
      onContactRemove,
      handleSwipeStart,
    ],
  );

  /* -------------------------------- Derived UI ----------------------------- */

  const effectiveContactCount = apiContactsCount || totalContacts;
  const contactsLabel = `${effectiveContactCount} ${
    effectiveContactCount === 1 ? "contact" : "contacts"
  }`;

  const subtitle =
    segment === "requests"
      ? incomingCount > 0
        ? `${incomingCount} pending incoming`
        : "Manage requests and history"
      : segment === "contacts"
        ? contactsLabel
        : totalUnread > 0
          ? `${totalUnread} unread · ${contactsLabel}`
          : contactsLabel;

  const lockedOut = isLocked && isConfigured;

  const onSegmentChats = useCallback(() => setSegment("chats"), []);
  const onSegmentContacts = useCallback(() => {
    setSegment("contacts");
    void handleRefreshContacts();
  }, [handleRefreshContacts]);
  const onSegmentRequests = useCallback(() => {
    setSegment("requests");
    void refreshRequests();
  }, [refreshRequests]);

  const toggleArchived = useCallback(() => setShowArchived((v) => !v), []);

  /* --------------------------------- Render -------------------------------- */

  const renderContactsBody = () => {
    if (loadingContacts && contacts.length === 0) {
      return <ChatListSkeletons count={7} />;
    }
    if (contactsError && contacts.length === 0) {
      return (
        <View style={s.centerWrap}>
          <EmptyState
            icon={
              contactsOffline ? "cloud-offline-outline" : "alert-circle-outline"
            }
            title={
              contactsOffline ? "You’re offline" : "Couldn’t load contacts"
            }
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
      );
    }
    return (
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
            <StatusBanner
              p={p}
              s={s}
              offline={Boolean(contactsOffline)}
              message={
                contactsOffline
                  ? "Offline — showing cached contacts."
                  : String(contactsError)
              }
              retryLabel="Retry refreshing contacts"
              onRetry={() => void handleRefreshContacts()}
            />
          ) : undefined
        }
        renderSectionHeader={({ section }) => (
          <SectionHeader title={section.title} count={section.data.length} />
        )}
        renderItem={renderContactItem}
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
            icon={trimmedContactQuery ? "search" : "people-outline"}
            title={
              trimmedContactQuery
                ? `No contacts match “${trimmedContactQuery}”`
                : contactTab === "Online"
                  ? "No contacts online"
                  : "No contacts yet"
            }
            subtitle={
              trimmedContactQuery
                ? "Try a different name, nickname, or @username."
                : "Find people and send contact requests or add contacts."
            }
            action={
              !trimmedContactQuery && contactTab === "All" ? (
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
    );
  };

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
        {/* Segmented control: Chats | Contacts | Requests */}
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
              label="Contacts"
              active={segment === "contacts"}
              badge={lockedOut ? 0 : effectiveContactCount}
              tone="neutral"
              accessibilityLabel={
                effectiveContactCount > 0
                  ? `Contacts, ${effectiveContactCount}`
                  : "Contacts"
              }
              onPress={onSegmentContacts}
            />
            <SegmentTab
              p={p}
              s={s}
              label="Requests"
              active={segment === "requests"}
              badge={lockedOut ? 0 : incomingCount}
              tone="danger"
              accessibilityLabel={
                incomingCount > 0
                  ? `Requests, ${incomingCount} pending`
                  : "Requests"
              }
              onPress={onSegmentRequests}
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

        {segment === "contacts" && !lockedOut && (
          <>
            <SearchBar
              value={contactQuery}
              onChangeText={setContactQuery}
              placeholder="Filter by name, nickname, or @username"
              label="Filter contacts"
              style={{ height: 38, borderWidth: StyleSheet.hairlineWidth }}
            />
            <TabPills
              tabs={CONTACT_FILTER_TABS}
              active={contactTab}
              onChange={setContactTab}
              badges={{ Online: onlineContactsCount }}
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
      ) : segment === "requests" ? (
        <ContactRequestsView onScroll={onScroll} />
      ) : segment === "contacts" ? (
        renderContactsBody()
      ) : (
        renderChatsBody()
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
