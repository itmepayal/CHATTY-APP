import { AppState, type AppStateStatus } from "react-native";
import { BASE_URL } from "../api/client";
import type {
  CategoryCounts,
  NotificationItem,
} from "../api/notifications.api";
import { normalizeNotificationItem } from "../api/notifications.api";
import { tokenStorage } from "../storage/tokenStorage";
import { getDeviceId } from "../e2ee/e2eeDevice";

export type NotificationSocketHandlers = {
  onCallEvent?: (payload: { eventName: string; payload: any }) => void;
  onCallMissedCleared?: (payload: { remainingUnseen: number }) => void;
  onConnected?: () => void;
  onNew?: (notification: NotificationItem) => void;
  onCountUpdated?: (payload: {
    count: number;
    categoryCounts: CategoryCounts;
  }) => void;
  onRead?: (payload: { id: string; category?: string }) => void;
  onUnread?: (payload: { id: string; category?: string }) => void;
  onDeleted?: (payload: { id: string }) => void;
  onCleared?: (payload: { category?: string }) => void;
  onSettingsUpdated?: (payload: { settings?: unknown; updatedAt?: string }) => void;
  onPreferencesUpdated?: (payload: {
    preferences?: unknown;
    updatedAt?: string;
  }) => void;
  onPrivacyUpdated?: (privacy: unknown) => void;
  onBadgeVisibilityUpdated?: (payload: {
    userId?: string;
    badgeVisibility?: "public" | "contacts" | "private";
    version?: number;
    updatedAt?: string;
  }) => void;
  onAppearanceUpdated?: (payload: { userId?: string; appearance?: unknown; version?: number; updatedAt?: string }) => void;
  onChatPreferencesUpdated?: (payload: {
    userId?: string;
    preferences?: unknown;
    version?: number;
    updatedAt?: string | null;
  }) => void;
  onRelationsUpdated?: (payload: {
    blockedUsers?: string[];
    favorites?: string[];
  }) => void;
  onContactAdded?: (payload: { contactId: string; nickname?: string | null }) => void;
  onContactRemoved?: (payload: { contactId: string }) => void;
  onContactUpdated?: (payload: { contactId: string; nickname?: string | null }) => void;
  onContactsBulkAdded?: (payload: { contactIds: string[]; addedCount: number }) => void;
  onContactRequestReceived?: (payload: any) => void;
  onContactRequestSent?: (payload: any) => void;
  onContactRequestAccepted?: (payload: { requestId: string; acceptedBy?: string }) => void;
  onContactRequestRejected?: (payload: { requestId: string; rejectedBy?: string }) => void;
  onContactRequestCancelled?: (payload: { requestId: string; cancelledBy?: string }) => void;
  onContactBlocked?: (payload: { userId: string }) => void;
  onContactUnblocked?: (payload: { userId: string }) => void;
  onRelationshipInvalidated?: (payload: { userId: string }) => void;
  onOnlineUsers?: (payload: { online: string[]; hidden?: string[] }) => void;
  onPresenceUpdated?: (payload: { userId: string; isOnline: boolean; lastSeen: string | null }) => void;
  onUserProfileUpdated?: (payload: { userId: string }) => void;
  onNewMessage?: (payload: any) => void;
  onGiftWalletUpdated?: (payload: {
    balance?: number;
    availableBalance?: number;
    totalSpent?: number;
    totalReceived?: number;
    totalCredits?: number;
    totalDebits?: number;
    currency?: string;
  }) => void;
  onWalletTransactionCreated?: (payload: any) => void;
  onGiftSent?: (payload: any) => void;
  onGiftReceived?: (payload: any) => void;
  onBadgeUnlocked?: (payload: any) => void;
  onBadgeProgress?: (payload: { badgeSlug: string; currentProgress: number; targetProgress: number; percentage: number }) => void;
  onBadgeRevoked?: (payload: { badgeId?: string; badgeSlug?: string }) => void;
  onBadgeCatalogUpdated?: (payload: any) => void;
  onBadgeFeaturedUpdated?: (payload: {
    userId?: string;
    featuredBadge?: any;
    hasFeaturedBadge?: boolean;
  }) => void;
  onStickerPackPublished?: (payload: any) => void;
  onStickerPackDisabled?: (payload: { packId?: string }) => void;
  onMessagesDelivered?: (payload: any) => void;
  onMessagesSeen?: (payload: any) => void;
  onMessageEdited?: (payload: any) => void;
  onMessagePinned?: (payload: any) => void;
  onMessageStarred?: (payload: any) => void;
  onMessageReaction?: (payload: any) => void;
  onMessageDeleted?: (payload: { messageId: string }) => void;
  onMessageDeletedForMe?: (payload: { messageId: string }) => void;
  onMessageLinkPreview?: (payload: { messageId: string; linkPreview: any }) => void;
  onThreadReply?: (payload: { parentMessageId: string; reply: any }) => void;
  onThreadUpdated?: (payload: {
    groupId?: string;
    parentMessageId: string;
    threadReplyCount: number;
    threadLastReplyAt?: string;
  }) => void;
  onThreadReplyDeleted?: (payload: {
    parentMessageId: string;
    replyId: string;
  }) => void;
  onPollUpdated?: (payload: {
    messageId: string;
    isGroup?: boolean;
    groupId?: string | null;
    poll: any;
  }) => void;
  onViewOnceOpened?: (payload: {
    messageId: string;
    userId?: string;
    isGroup?: boolean;
    groupId?: string | null;
  }) => void;
  onDisappearingUpdated?: (payload: {
    userId: string;
    seconds: number;
    by?: string;
  }) => void;
  onGroupCreated?: (payload: any) => void;
  onGroupUpdated?: (payload: any) => void;
  onGroupDeleted?: (payload: { groupId: string }) => void;
  onGroupRemoved?: (payload: { groupId: string }) => void;
  onGroupJoined?: (payload: { groupId: string; name?: string }) => void;
  onGroupInviteReceived?: (payload: {
    inviteId: string;
    groupId: string;
    groupName?: string;
    groupAvatar?: string;
    inviterId?: string;
    expiresAt?: string;
  }) => void;
  onGroupKeysUpdated?: (payload: { groupId: string; latestVersion?: number }) => void;
  onGroupKeysNeeded?: (payload: { groupId: string; userIds?: string[] }) => void;
  onGroupKeyRotationRequired?: (payload: { groupId: string; reason?: string }) => void;
  onGroupArchiveChanged?: (payload: { groupId: string; archived: boolean }) => void;
  onGroupLocationUpdate?: (payload: {
    groupId: string;
    shareId: string;
    sharerId: string;
    lat: number;
    lng: number;
    accuracy?: number;
    heading?: number;
    speed?: number;
    updatedAt?: string;
  }) => void;
  onGroupLocationEnded?: (payload: {
    groupId: string;
    shareId: string;
    reason?: string;
  }) => void;
  onGroupNewMessage?: (payload: any) => void;
  onGroupConversationUpdated?: (payload: {
    groupId: string;
    unreadCount?: number;
    lastMessage?: any;
    lastMessageAt?: string | null;
    disappearAfter?: number;
  }) => void;
  onGroupMessagesSeen?: (payload: {
    groupId: string;
    seenBy: string;
    messageIds: string[];
  }) => void;
  onGroupMessageEdited?: (payload: any) => void;
  onGroupMessageDeleted?: (payload: { groupId: string; messageId: string }) => void;
  onGroupMessageDeletedForMe?: (payload: { groupId: string; messageId: string }) => void;
  onGroupMessagePinned?: (payload: any) => void;
  onGroupMessageStarred?: (payload: {
    groupId: string;
    messageId: string;
    isStarred: boolean;
    userId?: string;
  }) => void;
  onGroupMessageReaction?: (payload: any) => void;
  onGroupThreadReply?: (payload: {
    groupId: string;
    parentMessageId: string;
    reply: any;
  }) => void;
  onGroupThreadReplyDeleted?: (payload: {
    groupId: string;
    parentMessageId: string;
    replyId: string;
  }) => void;
  onGroupDisappearingUpdated?: (payload: {
    groupId: string;
    disappearAfter: number;
    updatedBy?: string;
  }) => void;
  onGroupTyping?: (payload: {
    groupId: string;
    userId: string;
    fullName?: string;
    isTyping: boolean;
  }) => void;
  onChatArchived?: (payload: { userId: string; archived: boolean }) => void;
  onChatPinned?: (payload: { userId: string; pinned: boolean }) => void;
  onChatMuted?: (payload: { userId: string; muted: boolean }) => void;
  onTyping?: (payload: { from: string; isTyping: boolean }) => void;
  onScheduledCreated?: (payload: any) => void;
  onScheduledUpdated?: (payload: any) => void;
  onScheduledCancelled?: (payload: {
    id: string;
    receiverId?: string;
    groupId?: string;
  }) => void;
  onScheduledSent?: (payload: {
    scheduleId: string;
    messageId: string;
    receiverId?: string;
    groupId?: string;
  }) => void;
  onScheduledFailed?: (payload: {
    scheduleId: string;
    error?: string;
    receiverId?: string;
    groupId?: string;
  }) => void;
  onLocationUpdate?: (payload: any) => void;
  onLocationEnded?: (payload: { shareId: string }) => void;
  onConversationUpdated?: (payload: {
    userId: string;
    unreadCount: number;
    lastMessage: any | null;
    lastMessageAt?: string | null;
    ts?: number;
  }) => void;
  onE2EEDeviceChanged?: (payload: {
    userId?: string;
    type: "registered" | "rotated" | "revoked";
    deviceId?: string;
    keyVersion?: number;
  }) => void;
  onE2EEDeviceLinkRequested?: (payload: {
    linkSessionId?: string;
    linkingPin?: string;
    newDeviceId?: string;
    newDeviceName?: string;
    expiresAt?: string;
  }) => void;
  onE2EEDeviceLinkConnecting?: (payload: { linkSessionId?: string }) => void;
  onE2EEDeviceLinkApproved?: (payload: any) => void;
  onE2EEDeviceLinkCompleted?: (payload: { deviceId?: string; linkSessionId?: string }) => void;
  onE2EEDeviceLinkCancelled?: (payload: { linkSessionId?: string }) => void;
  onDeviceLinkRequested?: (payload: any) => void;
  onDeviceLinkApproved?: (payload: any) => void;
  onDeviceLinkDenied?: (payload: any) => void;
  onDeviceLinkExpired?: (payload: any) => void;
  onDeviceLinkRequestResolved?: (payload: any) => void;
  onDeviceRevoked?: (payload: { deviceId?: string }) => void;
  onSessionRevoked?: (payload: { sessionId?: string }) => void;
  onE2EEBackupUpdated?: (payload: { backupVersion?: number; backupUpdatedAt?: string }) => void;
  onE2EEReset?: (payload: { resetAt?: string }) => void;
  onE2EEMlsProposal?: (payload: any) => void;
  onE2EEMlsCommit?: (payload: any) => void;
  onE2EEMlsWelcome?: (payload: any) => void;
  onE2EEMlsMessage?: (payload: any) => void;
  onStoryNew?: (payload: any) => void;
  onStoryViewed?: (payload: {
    storyId: string;
    viewer?: any;
    viewedAt?: string;
    viewCount?: number;
    uniqueViewers?: number;
  }) => void;
  onStoryReaction?: (payload: {
    storyId: string;
    viewer?: any;
    emoji: string;
    reactedAt?: string;
    viewCount?: number;
    uniqueViewers?: number;
  }) => void;
  onStoryDeleted?: (payload: {
    storyId: string;
    userId?: string;
    removedByAdmin?: boolean;
  }) => void;
};

const toSocketWsUrl = (): string => {
  const cleaned = BASE_URL.replace(/\/api\/v1\/?$/i, "").replace(/\/+$/, "");
  const wsOrigin = cleaned.replace(/^http/i, (m) =>
    m.toLowerCase() === "https" ? "wss" : "ws",
  );
  return `${wsOrigin}/socket.io/?EIO=4&transport=websocket`;
};

const BASE_BACKOFF_MS = 1500;
const MAX_BACKOFF_MS = 60000;
const SLOW_RECOVERY_INTERVAL_MS = 60000;
const MAX_FAST_HANDSHAKE_FAILURES = 5;

const subscribers = new Set<NotificationSocketHandlers>();
let ws: WebSocket | null = null;
let openPromise: Promise<void> | null = null;
let shouldStayConnected = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let consecutiveHandshakeFailures = 0;
let lastTokenSeen: string | null = null;
let lastDeviceIdSeen: string | null = null;
let activeSocketId: string | null = null;
let nextAckId = 0;
const pendingAcks = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (reason: Error) => void; timer: ReturnType<typeof setTimeout> }
>();

const rejectPendingAcks = (message: string) => {
  for (const [id, pending] of pendingAcks) {
    clearTimeout(pending.timer);
    pending.reject(new Error(message));
    pendingAcks.delete(id);
  }
};

let appStateSubscription: { remove?: () => void } | null = null;
let tokenUnsubscribe: (() => void) | null = null;
let webOnlineHandler: (() => void) | null = null;

const emitToSubscribers = (
  fn: (h: NotificationSocketHandlers) => void,
) => {
  for (const h of subscribers) {
    try {
      fn(h);
    } catch {}
  }
};

const handleSocketIoEvent = (eventName: string, payload: any) => {
  if (
    eventName.startsWith("call:") ||
    eventName.startsWith("calls:") ||
    eventName.startsWith("gcall:")
  ) {
    if (eventName === "call:missed:cleared") {
      emitToSubscribers((h) => h.onCallMissedCleared?.({ remainingUnseen: Number(payload?.remainingUnseen) || 0 }));
    }
    emitToSubscribers((h) => h.onCallEvent?.({ eventName, payload }));
  }
  switch (eventName) {
    case "gift:wallet:updated":
    case "wallet:balance-updated": {
      emitToSubscribers((h) => h.onGiftWalletUpdated?.({
        balance: Number.isFinite(payload?.balance) ? payload.balance : undefined,
        availableBalance: Number.isFinite(payload?.availableBalance)
          ? payload.availableBalance
          : undefined,
        totalSpent: Number.isFinite(payload?.totalSpent) ? payload.totalSpent : undefined,
        totalReceived: Number.isFinite(payload?.totalReceived) ? payload.totalReceived : undefined,
        totalCredits: Number.isFinite(payload?.totalCredits) ? payload.totalCredits : undefined,
        totalDebits: Number.isFinite(payload?.totalDebits) ? payload.totalDebits : undefined,
        currency: typeof payload?.currency === "string" ? payload.currency : undefined,
      }));
      break;
    }
    case "wallet:transaction-created": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onWalletTransactionCreated?.(payload));
      }
      break;
    }
    case "gift:sent": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onGiftSent?.(payload));
      }
      break;
    }
    case "message:gift:received":
    case "gift:received": {
      if (payload && typeof payload === "object") emitToSubscribers((h) => h.onGiftReceived?.(payload));
      break;
    }
    case "badge:unlocked":
    case "achievement:completed": {
      if (payload && typeof payload === "object") emitToSubscribers((h) => h.onBadgeUnlocked?.(payload));
      break;
    }
    case "badge:progress":
    case "achievement:progress": {
      if (payload && typeof payload === "object" && payload.badgeSlug) {
        emitToSubscribers((h) => h.onBadgeProgress?.({
          badgeSlug: String(payload.badgeSlug),
          currentProgress: Number(payload.currentProgress) || 0,
          targetProgress: Math.max(1, Number(payload.targetProgress) || 1),
          percentage: Math.max(0, Math.min(100, Number(payload.percentage) || 0)),
        }));
      }
      break;
    }
    case "badge:revoked": {
      if (payload && typeof payload === "object") emitToSubscribers((h) => h.onBadgeRevoked?.({ badgeId: payload.badgeId, badgeSlug: payload.badgeSlug }));
      break;
    }
    case "badge:catalog:updated": {
      if (payload && typeof payload === "object") emitToSubscribers((h) => h.onBadgeCatalogUpdated?.(payload));
      break;
    }
    case "badge:featured:updated": {
      if (payload && typeof payload === "object") {
        const hasFeaturedBadge = Object.prototype.hasOwnProperty.call(
          payload,
          "featuredBadge",
        );
        emitToSubscribers((h) => h.onBadgeFeaturedUpdated?.({
          userId: payload.userId ? String(payload.userId) : undefined,
          featuredBadge: hasFeaturedBadge ? payload.featuredBadge ?? null : undefined,
          hasFeaturedBadge,
        }));
      }
      break;
    }
    case "sticker:pack:published": {
      if (payload && typeof payload === "object") emitToSubscribers((h) => h.onStickerPackPublished?.(payload));
      break;
    }
    case "sticker:pack:disabled": {
      if (payload && typeof payload === "object") emitToSubscribers((h) => h.onStickerPackDisabled?.({ packId: payload.packId ? String(payload.packId) : undefined }));
      break;
    }
    case "notification:new": {
      const normalized = normalizeNotificationItem(payload);
      if (normalized) {
        emitToSubscribers((h) => h.onNew?.(normalized));
      }
      break;
    }
    case "notification:count:updated": {
      const count =
        typeof payload?.count === "number" && Number.isFinite(payload.count)
          ? Math.max(0, payload.count)
          : 0;
      const categoryCounts =
        payload?.categoryCounts && typeof payload.categoryCounts === "object"
          ? payload.categoryCounts
          : {};
      emitToSubscribers((h) => h.onCountUpdated?.({ count, categoryCounts }));
      break;
    }
    case "notification:read": {
      const id = String(payload?.id ?? "").trim();
      if (id) {
        emitToSubscribers((h) =>
          h.onRead?.({ id, category: payload?.category }),
        );
      }
      break;
    }
    case "notification:unread": {
      const id = String(payload?.id ?? "").trim();
      if (id) {
        emitToSubscribers((h) =>
          h.onUnread?.({ id, category: payload?.category }),
        );
      }
      break;
    }
    case "notification:deleted": {
      const id = String(payload?.id ?? "").trim();
      if (id) {
        emitToSubscribers((h) => h.onDeleted?.({ id }));
      }
      break;
    }
    case "notification:cleared": {
      emitToSubscribers((h) => h.onCleared?.({ category: payload?.category }));
      break;
    }
    case "settings:notifications:updated": {
      emitToSubscribers((h) =>
        h.onSettingsUpdated?.({
          settings: payload?.settings ?? payload,
          updatedAt: payload?.updatedAt,
        }),
      );
      break;
    }
    case "settings:notifications:preferences:updated": {
      emitToSubscribers((h) =>
        h.onPreferencesUpdated?.({
          preferences: payload?.preferences ?? payload,
          updatedAt: payload?.updatedAt,
        }),
      );
      break;
    }
    case "settings:appearance:updated": {
      emitToSubscribers((h) => h.onAppearanceUpdated?.({
        userId: payload?.userId ? String(payload.userId) : undefined,
        appearance: payload?.appearance ?? payload,
        version: Number.isFinite(Number(payload?.version)) ? Number(payload.version) : undefined,
        updatedAt: payload?.updatedAt,
      }));
      break;
    }
    case "chat-preferences:updated": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onChatPreferencesUpdated?.({
          userId: payload.userId ? String(payload.userId) : undefined,
          preferences: payload.preferences,
          version: Number.isFinite(Number(payload.version)) ? Number(payload.version) : 0,
          updatedAt: typeof payload.updatedAt === "string" ? payload.updatedAt : null,
        }));
      }
      break;
    }
    case "privacy:settings-updated":
    case "privacy:update":
    case "privacy:updated": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onPrivacyUpdated?.(payload));
      }
      break;
    }
    case "settings:updated":
    case "settings:sync": {
      if (
        payload &&
        typeof payload === "object" &&
        (payload.type === "privacy" || payload.settings)
      ) {
        emitToSubscribers((h) => h.onPrivacyUpdated?.(payload));
      }
      break;
    }
    case "security:updated": {
      if (
        payload &&
        typeof payload === "object" &&
        typeof payload?.security?.chatLockEnabled === "boolean"
      ) {
        emitToSubscribers((h) =>
          h.onPrivacyUpdated?.({
            version: payload.version,
            updatedAt: payload.updatedAt,
            settings: { chatLockEnabled: payload.security.chatLockEnabled },
          }),
        );
      }
      break;
    }
    case "badge:visibility:updated":
    case "badge:visibility-updated": {
      const rawVis = payload?.badgeVisibility ?? payload?.visibility;
      const badgeVisibility =
        rawVis === "public" || rawVis === "contacts" || rawVis === "private"
          ? rawVis
          : undefined;
      const userId = payload?.userId ? String(payload.userId) : undefined;
      if (badgeVisibility || userId) {
        emitToSubscribers((h) =>
          h.onBadgeVisibilityUpdated?.({
            userId,
            badgeVisibility,
            version: typeof payload?.version === "number" ? payload.version : undefined,
            updatedAt: typeof payload?.updatedAt === "string" ? payload.updatedAt : undefined,
          }),
        );
      }
      break;
    }
    case "relationsUpdated":
    case "blocked-contacts:updated": {
      emitToSubscribers((h) =>
        h.onRelationsUpdated?.({
          blockedUsers: Array.isArray(payload?.blockedUsers)
            ? payload.blockedUsers.map(String)
            : undefined,
          favorites: Array.isArray(payload?.favorites)
            ? payload.favorites.map(String)
            : undefined,
        }),
      );
      break;
    }
    case "contact:added": {
      const contactId = String(payload?.contactId ?? "").trim();
      if (contactId) {
        emitToSubscribers((h) =>
          h.onContactAdded?.({
            contactId,
            nickname: typeof payload?.nickname === "string" ? payload.nickname : null,
          }),
        );
      }
      break;
    }
    case "contact:removed": {
      const contactId = String(payload?.contactId ?? "").trim();
      if (contactId) {
        emitToSubscribers((h) => h.onContactRemoved?.({ contactId }));
      }
      break;
    }
    case "contact:updated": {
      const contactId = String(payload?.contactId ?? "").trim();
      if (contactId) {
        emitToSubscribers((h) =>
          h.onContactUpdated?.({
            contactId,
            nickname: typeof payload?.nickname === "string" ? payload.nickname : null,
          }),
        );
      }
      break;
    }
    case "contacts:bulk-added": {
      const contactIds = Array.isArray(payload?.contactIds)
        ? payload.contactIds.map(String)
        : [];
      emitToSubscribers((h) =>
        h.onContactsBulkAdded?.({
          contactIds,
          addedCount: typeof payload?.addedCount === "number" ? payload.addedCount : contactIds.length,
        }),
      );
      break;
    }
    case "contact:request:received": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onContactRequestReceived?.(payload));
      }
      break;
    }
    case "contact:request:sent": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onContactRequestSent?.(payload));
      }
      break;
    }
    case "contact:request:accepted": {
      const requestId = String(payload?.requestId ?? "").trim();
      if (requestId) {
        emitToSubscribers((h) =>
          h.onContactRequestAccepted?.({
            requestId,
            acceptedBy: payload?.acceptedBy ? String(payload.acceptedBy) : undefined,
          }),
        );
      }
      break;
    }
    case "contact:request:rejected": {
      const requestId = String(payload?.requestId ?? "").trim();
      if (requestId) {
        emitToSubscribers((h) =>
          h.onContactRequestRejected?.({
            requestId,
            rejectedBy: payload?.rejectedBy ? String(payload.rejectedBy) : undefined,
          }),
        );
      }
      break;
    }
    case "contact:request:cancelled": {
      const requestId = String(payload?.requestId ?? "").trim();
      if (requestId) {
        emitToSubscribers((h) =>
          h.onContactRequestCancelled?.({
            requestId,
            cancelledBy: payload?.cancelledBy ? String(payload.cancelledBy) : undefined,
          }),
        );
      }
      break;
    }
    case "contact:blocked": {
      const userId = String(payload?.userId ?? "").trim();
      if (userId) {
        emitToSubscribers((h) => h.onContactBlocked?.({ userId }));
      }
      break;
    }
    case "contact:unblocked": {
      const userId = String(payload?.userId ?? "").trim();
      if (userId) {
        emitToSubscribers((h) => h.onContactUnblocked?.({ userId }));
      }
      break;
    }
    case "contact:relationship-invalidated": {
      const userId = String(payload?.userId ?? "").trim();
      if (userId) {
        emitToSubscribers((h) => h.onRelationshipInvalidated?.({ userId }));
      }
      break;
    }
    case "getOnlineUsers": {
      const online = Array.isArray(payload?.online)
        ? payload.online.map(String)
        : Array.isArray(payload)
          ? payload.map(String)
          : [];
      const hidden = Array.isArray(payload?.hidden) ? payload.hidden.map(String) : undefined;
      emitToSubscribers((h) => h.onOnlineUsers?.({ online, hidden }));
      break;
    }
    case "presence:updated": {
      const userId = String(payload?.userId ?? "").trim();
      if (userId) {
        emitToSubscribers((h) =>
          h.onPresenceUpdated?.({
            userId,
            isOnline: Boolean(payload?.isOnline),
            lastSeen: typeof payload?.lastSeen === "string" ? payload.lastSeen : null,
          }),
        );
      }
      break;
    }
    case "user:profile-updated": {
      const userId = String(payload?.userId ?? "").trim();
      if (userId) {
        emitToSubscribers((h) => h.onUserProfileUpdated?.({ userId }));
      }
      break;
    }
    case "newMessage": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onNewMessage?.(payload));
      }
      break;
    }
    case "messagesDelivered": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onMessagesDelivered?.(payload));
      }
      break;
    }
    case "messagesSeen": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onMessagesSeen?.(payload));
      }
      break;
    }
    case "messageEdited": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onMessageEdited?.(payload));
      }
      break;
    }
    case "messagePinned": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onMessagePinned?.(payload));
      }
      break;
    }
    case "messageStarred": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onMessageStarred?.(payload));
      }
      break;
    }
    case "messageReaction":
    case "message:reaction:updated": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onMessageReaction?.(payload));
      }
      break;
    }
    case "messageDeleted": {
      const messageId = String(payload?.messageId ?? "").trim();
      if (messageId) {
        emitToSubscribers((h) => h.onMessageDeleted?.({ messageId }));
      }
      break;
    }
    case "messageDeletedForMe": {
      const messageId = String(payload?.messageId ?? "").trim();
      if (messageId) {
        emitToSubscribers((h) => h.onMessageDeletedForMe?.({ messageId }));
      }
      break;
    }
    case "messageLinkPreview": {
      const messageId = String(payload?.messageId ?? "").trim();
      if (messageId) {
        emitToSubscribers((h) =>
          h.onMessageLinkPreview?.({
            messageId,
            linkPreview: payload?.linkPreview ?? null,
          }),
        );
      }
      break;
    }
    case "threadReply": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onThreadReply?.(payload));
      }
      break;
    }
    case "threadUpdated": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onThreadUpdated?.(payload));
      }
      break;
    }
    case "threadReplyDeleted": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onThreadReplyDeleted?.(payload));
      }
      break;
    }
    case "pollUpdated": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onPollUpdated?.(payload));
      }
      break;
    }
    case "viewOnceOpened": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onViewOnceOpened?.(payload));
      }
      break;
    }
    case "disappearingUpdated": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onDisappearingUpdated?.(payload));
      }
      break;
    }
    case "group:created": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onGroupCreated?.(payload));
      }
      break;
    }
    case "group:updated": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onGroupUpdated?.(payload));
      }
      break;
    }
    case "group:deleted": {
      const groupId = String(payload?.groupId ?? payload?.id ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) => h.onGroupDeleted?.({ groupId }));
      }
      break;
    }
    case "group:removed": {
      const groupId = String(payload?.groupId ?? payload?.id ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) => h.onGroupRemoved?.({ groupId }));
      }
      break;
    }
    case "group:joined": {
      const groupId = String(payload?.groupId ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) =>
          h.onGroupJoined?.({
            groupId,
            name: typeof payload?.name === "string" ? payload.name : undefined,
          }),
        );
      }
      break;
    }
    case "group:invite-received": {
      const inviteId = String(payload?.inviteId ?? "").trim();
      const groupId = String(payload?.groupId ?? "").trim();
      if (inviteId && groupId) {
        emitToSubscribers((h) =>
          h.onGroupInviteReceived?.({
            inviteId,
            groupId,
            groupName: typeof payload?.groupName === "string" ? payload.groupName : undefined,
            groupAvatar: typeof payload?.groupAvatar === "string" ? payload.groupAvatar : undefined,
            inviterId: payload?.inviterId ? String(payload.inviterId) : undefined,
            expiresAt: typeof payload?.expiresAt === "string" ? payload.expiresAt : undefined,
          }),
        );
      }
      break;
    }
    case "group:keysUpdated": {
      const groupId = String(payload?.groupId ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) =>
          h.onGroupKeysUpdated?.({
            groupId,
            latestVersion:
              typeof payload?.latestVersion === "number"
                ? payload.latestVersion
                : undefined,
          }),
        );
      }
      break;
    }
    case "group:keysNeeded": {
      const groupId = String(payload?.groupId ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) =>
          h.onGroupKeysNeeded?.({
            groupId,
            userIds: Array.isArray(payload?.userIds)
              ? payload.userIds.map(String)
              : undefined,
          }),
        );
      }
      break;
    }
    case "group:keyRotationRequired": {
      const groupId = String(payload?.groupId ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) =>
          h.onGroupKeyRotationRequired?.({
            groupId,
            reason: payload?.reason,
          }),
        );
      }
      break;
    }
    case "group:archiveChanged": {
      const groupId = String(payload?.groupId ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) =>
          h.onGroupArchiveChanged?.({
            groupId,
            archived: Boolean(payload?.archived),
          }),
        );
      }
      break;
    }
    case "group:location:update": {
      const groupId = String(payload?.groupId ?? "").trim();
      const shareId = String(payload?.shareId ?? "").trim();
      if (groupId && shareId) {
        emitToSubscribers((h) =>
          h.onGroupLocationUpdate?.({
            groupId,
            shareId,
            sharerId: String(payload?.sharerId ?? ""),
            lat: Number(payload?.lat),
            lng: Number(payload?.lng),
            accuracy:
              typeof payload?.accuracy === "number" ? payload.accuracy : undefined,
            heading:
              typeof payload?.heading === "number" ? payload.heading : undefined,
            speed: typeof payload?.speed === "number" ? payload.speed : undefined,
            updatedAt:
              typeof payload?.updatedAt === "string"
                ? payload.updatedAt
                : undefined,
          }),
        );
      }
      break;
    }
    case "group:location:ended": {
      const groupId = String(payload?.groupId ?? "").trim();
      const shareId = String(payload?.shareId ?? "").trim();
      if (groupId && shareId) {
        emitToSubscribers((h) =>
          h.onGroupLocationEnded?.({
            groupId,
            shareId,
            reason:
              typeof payload?.reason === "string" ? payload.reason : undefined,
          }),
        );
      }
      break;
    }
    case "group:newMessage": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onGroupNewMessage?.(payload));
      }
      break;
    }
    case "group:conversationUpdated": {
      const groupId = String(payload?.groupId ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) =>
          h.onGroupConversationUpdated?.({
            groupId,
            unreadCount:
              typeof payload?.unreadCount === "number"
                ? payload.unreadCount
                : undefined,
            lastMessage: payload?.lastMessage,
            lastMessageAt: payload?.lastMessageAt,
            disappearAfter:
              typeof payload?.disappearAfter === "number"
                ? payload.disappearAfter
                : undefined,
          }),
        );
      }
      break;
    }
    case "group:messagesSeen": {
      const groupId = String(payload?.groupId ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) =>
          h.onGroupMessagesSeen?.({
            groupId,
            seenBy: String(payload?.seenBy ?? ""),
            messageIds: Array.isArray(payload?.messageIds)
              ? payload.messageIds.map(String)
              : [],
          }),
        );
      }
      break;
    }
    case "group:messageEdited": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onGroupMessageEdited?.(payload));
      }
      break;
    }
    case "group:messageDeleted": {
      const groupId = String(payload?.groupId ?? "").trim();
      const messageId = String(payload?.messageId ?? "").trim();
      if (groupId && messageId) {
        emitToSubscribers((h) =>
          h.onGroupMessageDeleted?.({ groupId, messageId }),
        );
      }
      break;
    }
    case "group:messageDeletedForMe": {
      const groupId = String(payload?.groupId ?? "").trim();
      const messageId = String(payload?.messageId ?? "").trim();
      if (groupId && messageId) {
        emitToSubscribers((h) =>
          h.onGroupMessageDeletedForMe?.({ groupId, messageId }),
        );
      }
      break;
    }
    case "group:messagePinned": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onGroupMessagePinned?.(payload));
      }
      break;
    }
    case "group:messageStarred": {
      const groupId = String(payload?.groupId ?? "").trim();
      const messageId = String(payload?.messageId ?? "").trim();
      if (groupId && messageId) {
        emitToSubscribers((h) =>
          h.onGroupMessageStarred?.({
            groupId,
            messageId,
            isStarred: Boolean(payload?.isStarred),
            userId: payload?.userId ? String(payload.userId) : undefined,
          }),
        );
      }
      break;
    }
    case "groupMessageReaction": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onGroupMessageReaction?.(payload));
      }
      break;
    }
    case "groupThreadReply": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onGroupThreadReply?.(payload));
      }
      break;
    }
    case "groupThreadReplyDeleted": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onGroupThreadReplyDeleted?.(payload));
      }
      break;
    }
    case "groupDisappearingUpdated": {
      const groupId = String(payload?.groupId ?? "").trim();
      if (groupId) {
        emitToSubscribers((h) =>
          h.onGroupDisappearingUpdated?.({
            groupId,
            disappearAfter: Number(payload?.disappearAfter) || 0,
            updatedBy: payload?.updatedBy ? String(payload.updatedBy) : undefined,
          }),
        );
      }
      break;
    }
    case "group:typing": {
      const groupId = String(payload?.groupId ?? "").trim();
      const userId = String(payload?.userId ?? "").trim();
      if (groupId && userId) {
        emitToSubscribers((h) =>
          h.onGroupTyping?.({
            groupId,
            userId,
            fullName:
              typeof payload?.fullName === "string"
                ? payload.fullName
                : undefined,
            isTyping: Boolean(payload?.isTyping),
          }),
        );
      }
      break;
    }
    case "chatArchived": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onChatArchived?.(payload));
      }
      break;
    }
    case "chatPinned": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onChatPinned?.(payload));
      }
      break;
    }
    case "chatMuted": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onChatMuted?.(payload));
      }
      break;
    }
    case "typing": {
      const from = String(payload?.from ?? "").trim();
      if (from) {
        emitToSubscribers((h) =>
          h.onTyping?.({ from, isTyping: Boolean(payload?.isTyping) }),
        );
      }
      break;
    }
    case "scheduled:created": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onScheduledCreated?.(payload));
      }
      break;
    }
    case "scheduled:updated": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onScheduledUpdated?.(payload));
      }
      break;
    }
    case "scheduled:cancelled": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onScheduledCancelled?.(payload));
      }
      break;
    }
    case "scheduled:sent": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onScheduledSent?.(payload));
      }
      break;
    }
    case "scheduled:failed": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onScheduledFailed?.(payload));
      }
      break;
    }
    case "location:update": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onLocationUpdate?.(payload));
      }
      break;
    }
    case "location:ended": {
      const shareId = String(payload?.shareId ?? "").trim();
      if (shareId) {
        emitToSubscribers((h) => h.onLocationEnded?.({ shareId }));
      }
      break;
    }
    case "conversationUpdated": {
      const userId = String(payload?.userId ?? "").trim();
      if (userId) {
        emitToSubscribers((h) =>
          h.onConversationUpdated?.({
            userId,
            unreadCount:
              typeof payload?.unreadCount === "number" &&
              Number.isFinite(payload.unreadCount)
                ? Math.max(0, payload.unreadCount)
                : 0,
            lastMessage: payload?.lastMessage ?? null,
            lastMessageAt:
              typeof payload?.lastMessageAt === "string"
                ? payload.lastMessageAt
                : null,
            ts: typeof payload?.ts === "number" ? payload.ts : undefined,
          }),
        );
      }
      break;
    }
    case "e2ee:device:changed": {
      emitToSubscribers((h) =>
        h.onE2EEDeviceChanged?.({
          userId: payload?.userId ? String(payload.userId) : undefined,
          type: payload?.type || "registered",
          deviceId: payload?.deviceId,
          keyVersion: payload?.keyVersion,
        }),
      );
      break;
    }
    case "e2ee:device:registered": {
      emitToSubscribers((h) =>
        h.onE2EEDeviceChanged?.({
          type: "registered",
          deviceId: payload?.deviceId,
        }),
      );
      break;
    }
    case "e2ee:device:rotated": {
      emitToSubscribers((h) =>
        h.onE2EEDeviceChanged?.({
          type: "rotated",
          deviceId: payload?.deviceId,
          keyVersion: payload?.keyVersion,
        }),
      );
      break;
    }
    case "e2ee:device:revoked": {
      emitToSubscribers((h) =>
        h.onE2EEDeviceChanged?.({
          type: "revoked",
          deviceId: payload?.deviceId,
        }),
      );
      break;
    }
    case "e2ee:device-link:requested": {
      emitToSubscribers((h) => h.onE2EEDeviceLinkRequested?.(payload));
      break;
    }
    case "e2ee:device-link:connecting": {
      emitToSubscribers((h) => h.onE2EEDeviceLinkConnecting?.(payload));
      break;
    }
    case "e2ee:device-link:approved": {
      emitToSubscribers((h) => h.onE2EEDeviceLinkApproved?.(payload));
      break;
    }
    case "e2ee:device-link:completed": {
      emitToSubscribers((h) => h.onE2EEDeviceLinkCompleted?.(payload));
      break;
    }
    case "e2ee:device-link:cancelled": {
      emitToSubscribers((h) => h.onE2EEDeviceLinkCancelled?.(payload));
      break;
    }
    case "device:link_requested": {
      emitToSubscribers((h) => h.onDeviceLinkRequested?.(payload));
      break;
    }
    case "device:link_approved": {
      emitToSubscribers((h) => h.onDeviceLinkApproved?.(payload));
      break;
    }
    case "device:link_denied": {
      emitToSubscribers((h) => h.onDeviceLinkDenied?.(payload));
      break;
    }
    case "device:link_expired": {
      emitToSubscribers((h) => h.onDeviceLinkExpired?.(payload));
      break;
    }
    case "device:link_request_resolved": {
      emitToSubscribers((h) => h.onDeviceLinkRequestResolved?.(payload));
      break;
    }
    case "device:revoked": {
      emitToSubscribers((h) =>
        h.onDeviceRevoked?.({ deviceId: payload?.deviceId }),
      );
      break;
    }
    case "session:revoked": {
      emitToSubscribers((h) =>
        h.onSessionRevoked?.({ sessionId: payload?.sessionId }),
      );
      break;
    }
    case "e2ee:backup:updated": {
      emitToSubscribers((h) => h.onE2EEBackupUpdated?.(payload));
      break;
    }
    case "e2ee:reset": {
      emitToSubscribers((h) => h.onE2EEReset?.(payload));
      break;
    }
    case "e2ee:mls:proposal": {
      emitToSubscribers((h) => h.onE2EEMlsProposal?.(payload));
      break;
    }
    case "e2ee:mls:commit": {
      emitToSubscribers((h) => h.onE2EEMlsCommit?.(payload));
      break;
    }
    case "e2ee:mls:welcome": {
      emitToSubscribers((h) => h.onE2EEMlsWelcome?.(payload));
      break;
    }
    case "e2ee:mls:message": {
      emitToSubscribers((h) => h.onE2EEMlsMessage?.(payload));
      break;
    }
    case "story:new": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onStoryNew?.(payload));
      }
      break;
    }
    case "story:viewed": {
      const storyId = String(payload?.storyId ?? "").trim();
      if (storyId) {
        emitToSubscribers((h) =>
          h.onStoryViewed?.({
            storyId,
            viewer: payload?.viewer,
            viewedAt:
              typeof payload?.viewedAt === "string"
                ? payload.viewedAt
                : undefined,
            viewCount:
              typeof payload?.viewCount === "number"
                ? payload.viewCount
                : undefined,
            uniqueViewers:
              typeof payload?.uniqueViewers === "number"
                ? payload.uniqueViewers
                : undefined,
          }),
        );
      }
      break;
    }
    case "story:reaction": {
      const storyId = String(payload?.storyId ?? "").trim();
      if (storyId) {
        emitToSubscribers((h) =>
          h.onStoryReaction?.({
            storyId,
            viewer: payload?.viewer,
            emoji: String(payload?.emoji ?? ""),
            reactedAt:
              typeof payload?.reactedAt === "string"
                ? payload.reactedAt
                : undefined,
            viewCount:
              typeof payload?.viewCount === "number"
                ? payload.viewCount
                : undefined,
            uniqueViewers:
              typeof payload?.uniqueViewers === "number"
                ? payload.uniqueViewers
                : undefined,
          }),
        );
      }
      break;
    }
    case "story:deleted": {
      const storyId = String(payload?.storyId ?? "").trim();
      if (storyId) {
        emitToSubscribers((h) =>
          h.onStoryDeleted?.({
            storyId,
            userId: payload?.userId ? String(payload.userId) : undefined,
            removedByAdmin: Boolean(payload?.removedByAdmin),
          }),
        );
      }
      break;
    }
    default:
      break;
  }
};

const clearReconnectTimer = () => {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
};

const withJitter = (ms: number): number => {
  const factor = 0.8 + Math.random() * 0.4; // +/- 20% jitter
  return Math.max(250, Math.round(ms * factor));
};

const computeNextDelay = (): number => {
  if (consecutiveHandshakeFailures >= MAX_FAST_HANDSHAKE_FAILURES) {
    // Exit tight retry loop into slow capped recovery while waiting for foreground/network/token triggers
    return withJitter(SLOW_RECOVERY_INTERVAL_MS);
  }
  const exp = BASE_BACKOFF_MS * Math.pow(2, reconnectAttempt);
  reconnectAttempt = Math.min(reconnectAttempt + 1, 6);
  return withJitter(Math.min(MAX_BACKOFF_MS, exp));
};

const scheduleReconnect = () => {
  clearReconnectTimer();
  if (!shouldStayConnected) return;
  const delay = computeNextDelay();
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void openSocket();
  }, delay);
};

const detachRecoveryTriggers = () => {
  if (appStateSubscription) {
    appStateSubscription.remove?.();
    appStateSubscription = null;
  }
  if (tokenUnsubscribe) {
    tokenUnsubscribe();
    tokenUnsubscribe = null;
  }
  if (webOnlineHandler && typeof window !== "undefined") {
    window.removeEventListener?.("online", webOnlineHandler);
    webOnlineHandler = null;
  }
};

const attachRecoveryTriggers = () => {
  if (!appStateSubscription && AppState?.addEventListener) {
    appStateSubscription = AppState.addEventListener(
      "change",
      (nextState: AppStateStatus) => {
        if (nextState === "active" && shouldStayConnected) {
          triggerImmediateReconnect();
        }
      },
    );
  }

  if (!tokenUnsubscribe && typeof tokenStorage?.subscribe === "function") {
    tokenUnsubscribe = tokenStorage.subscribe(() => {
      if (shouldStayConnected) {
        triggerImmediateReconnect();
      }
    });
  }

  if (
    !webOnlineHandler &&
    typeof window !== "undefined" &&
    typeof window.addEventListener === "function"
  ) {
    webOnlineHandler = () => {
      if (shouldStayConnected) {
        triggerImmediateReconnect();
      }
    };
    window.addEventListener("online", webOnlineHandler);
  }
};

function closeActiveSocket() {
  activeSocketId = null;
  if (!ws) return;
  const current = ws;
  ws = null;
  current.onopen = null;
  current.onmessage = null;
  current.onerror = null;
  current.onclose = null;
  try {
    current.close();
  } catch {}
}

function triggerImmediateReconnect() {
  if (!shouldStayConnected) return;
  if (
    ws &&
    (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }
  clearReconnectTimer();
  reconnectAttempt = 0;
  consecutiveHandshakeFailures = 0;
  void openSocket();
}

async function openSocket(): Promise<void> {
  if (!shouldStayConnected) return;
  if (typeof WebSocket !== "function") return;
  if (
    ws &&
    (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }
  if (openPromise) return openPromise;

  openPromise = (async () => {
    const [token, deviceId] = await Promise.all([
      tokenStorage.get().catch(() => null),
      getDeviceId().catch(() => null),
    ]);
    if (!token || !shouldStayConnected) return;
    if (
      ws &&
      (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    lastTokenSeen = token;
    lastDeviceIdSeen = deviceId && deviceId !== "device-session-fallback" ? deviceId : null;

    try {
      let didOpen = false;
      const socket = new WebSocket(toSocketWsUrl());
      ws = socket;

      socket.onopen = () => {
        if (ws !== socket) return;
        didOpen = true;
        consecutiveHandshakeFailures = 0;
        reconnectAttempt = 0;
      };

      socket.onmessage = (event) => {
        if (ws !== socket) return;
        didOpen = true;
        consecutiveHandshakeFailures = 0;
        const raw = typeof event?.data === "string" ? event.data : "";
        if (!raw) return;

        // Engine.IO ping -> pong
        if (raw === "2") {
          try {
            socket.send("3");
          } catch {}
          return;
        }

        // Engine.IO OPEN ("0{...}") -> send Socket.IO CONNECT ("40{lastTokenSeen}")
        if (raw.startsWith("0")) {
          try {
            socket.send(`40${JSON.stringify({ token: lastTokenSeen })}`);
          } catch {}
          return;
        }

        // Socket.IO CONNECT ACK ("40{...}")
        if (raw.startsWith("40")) {
          reconnectAttempt = 0;
          consecutiveHandshakeFailures = 0;
          try {
            const ack = JSON.parse(raw.slice(2));
            activeSocketId =
              typeof ack?.sid === "string" && ack.sid.trim()
                ? ack.sid.trim()
                : null;
          } catch {
            activeSocketId = null;
          }
          if (lastDeviceIdSeen) {
            try {
              socket.send(
                `42${JSON.stringify(["device:identify", { deviceId: lastDeviceIdSeen }])}`,
              );
            } catch {}
          }
          try {
            socket.send(`42${JSON.stringify(["settings:subscribe"])}`);
          } catch {}
          emitToSubscribers((h) => h.onConnected?.());
          return;
        }

        // Socket.IO EVENT ("42[\"event\", payload]")
        if (raw.startsWith("42")) {
          try {
            const parsed = JSON.parse(raw.slice(2));
            if (Array.isArray(parsed) && typeof parsed[0] === "string") {
              handleSocketIoEvent(parsed[0], parsed[1]);
            }
          } catch {}
        }

        // Socket.IO ACK ("43<id>[ack arguments]"). Event packets carrying
        // callbacks use packet type 2 (42); ACK packets are type 3 (43).
        if (raw.startsWith("43")) {
          const match = raw.slice(2).match(/^(\d+)(\[.*\])$/s);
          if (match) {
            const ackId = Number(match[1]);
            const pending = pendingAcks.get(ackId);
            if (pending) {
              clearTimeout(pending.timer);
              pendingAcks.delete(ackId);
              try {
                const args = JSON.parse(match[2]);
                pending.resolve(Array.isArray(args) ? args[0] : undefined);
              } catch {
                pending.reject(new Error("Invalid Socket.IO acknowledgement"));
              }
            }
          }
        }
      };

      socket.onerror = () => {
        // Handled via onclose backoff & recovery triggers without logging tokens
      };

      socket.onclose = () => {
        rejectPendingAcks("Socket disconnected before acknowledgement");
        if (ws === socket) {
          ws = null;
          activeSocketId = null;
        }
        if (!didOpen) {
          consecutiveHandshakeFailures += 1;
        }
        if (shouldStayConnected) {
          scheduleReconnect();
        }
      };
    } catch {
      consecutiveHandshakeFailures += 1;
      if (shouldStayConnected) {
        scheduleReconnect();
      }
    }
  })().finally(() => {
    openPromise = null;
  });

  return openPromise;
}

export const notificationSocket = {
  subscribe(handlers: NotificationSocketHandlers): () => void {
    subscribers.add(handlers);
    return () => {
      subscribers.delete(handlers);
    };
  },

  connect() {
    shouldStayConnected = true;
    attachRecoveryTriggers();
    void openSocket();
  },

  reconnect() {
    shouldStayConnected = true;
    attachRecoveryTriggers();
    triggerImmediateReconnect();
  },

  disconnect() {
    shouldStayConnected = false;
    reconnectAttempt = 0;
    consecutiveHandshakeFailures = 0;
    lastTokenSeen = null;
    lastDeviceIdSeen = null;
    activeSocketId = null;
    rejectPendingAcks("Socket disconnected");
    clearReconnectTimer();
    detachRecoveryTriggers();
    closeActiveSocket();
  },

  getSocketId(): string | null {
    return activeSocketId;
  },

  emitPrivacyUpdate(): boolean {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(`42${JSON.stringify(["privacy:update"])}`);
      return true;
    } catch {
      return false;
    }
  },

  emitEvent(eventName: string, payload?: unknown): boolean {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      const frame =
        payload === undefined ? [eventName] : [eventName, payload];
      ws.send(`42${JSON.stringify(frame)}`);
      return true;
    } catch {
      return false;
    }
  },

  emitWithAck<T = unknown>(
    eventName: string,
    payload?: unknown,
    timeoutMs = 10000,
  ): Promise<T> {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("Socket is disconnected"));
    }
    const id = nextAckId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingAcks.delete(id);
        reject(new Error(`Socket acknowledgement timed out: ${eventName}`));
      }, Math.max(1, timeoutMs));
      pendingAcks.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });
      try {
        const frame = payload === undefined ? [eventName] : [eventName, payload];
        ws?.send(`42${id}${JSON.stringify(frame)}`);
      } catch {
        clearTimeout(timer);
        pendingAcks.delete(id);
        reject(new Error("Could not send Socket.IO event"));
      }
    });
  },

  emitChatOpen(otherUserId: string): boolean {
    return this.emitEvent("chat:open", otherUserId);
  },

  emitChatClose(): boolean {
    return this.emitEvent("chat:close");
  },

  emitGroupOpen(groupId: string): boolean {
    return this.emitEvent("group:open", groupId);
  },

  emitGroupClose(): boolean {
    return this.emitEvent("group:close");
  },

  emitTyping(to: string, isTyping: boolean): boolean {
    return this.emitEvent("typing", { to, isTyping });
  },

  emitGroupTyping(groupId: string, isTyping: boolean): boolean {
    return this.emitEvent("group:typing", { groupId, isTyping });
  },

  emitLocationUpdate(payload: {
    shareId: string;
    lat: number;
    lng: number;
    accuracy?: number;
    heading?: number;
    speed?: number;
  }): boolean {
    return this.emitEvent("location:update", payload);
  },

  /** Exposed strictly for deterministic integration testing */
  _dispatchTestEvent(eventName: string, payload: unknown) {
    handleSocketIoEvent(eventName, payload);
  },

  /** Exposed strictly for deterministic integration testing of socket lifecycle & backoff */
  _getDebugState() {
    return {
      shouldStayConnected,
      hasSocket: ws !== null,
      hasReconnectTimer: reconnectTimer !== null,
      reconnectAttempt,
      consecutiveHandshakeFailures,
    };
  },
};
