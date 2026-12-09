import { AppState, type AppStateStatus } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  type ArchiveChatResponse,
  type CreatePollPayload,
  type DisappearingSeconds,
  type MessageReaction,
  type LocationShareRecord,
  type MessageStatus,
  type MessageView,
  type PollActionResponse,
  type PollData,
  type ReportUserPayload,
  type ReportUserResult,
  type ScheduleMessagePayload,
  type ScheduledMessageRecord,
  type SearchMessageResult,
  type SendMessagePayload,
  type SendThreadReplyPayload,
  type SidebarUser,
  type ThreadResponse,
  type TogglePinResponse,
  type ToggleReactionResponse,
  type UpdateScheduledPayload,
  MessagesApiError,
  messagesApi,
  normalizeMessagesError,
} from "../api/messages.api";
import { notificationSocket } from "../realtime/notificationSocket";
import { authState } from "../storage/authState";
import { tokenStorage } from "../storage/tokenStorage";
import { privacyStore } from "../privacy/privacyStore";
import { chatLockManager } from "./chatLockManager";
import {
  clearDeviceCache,
  startDeviceHeartbeat,
  stopDeviceHeartbeat,
} from "../e2ee/e2eeDevice";
import {
  getCachedPlaintext,
  rekeyCachedPlaintext,
  setCachedPlaintext,
} from "../e2ee/e2eeKeyStore";
import { E2EE_STATUS, mobileE2EEManager } from "../e2ee/e2eeManager";
import {
  type MessageCryptoState,
  clearFailedDecryptCache,
  decryptDmList,
  decryptDmMessage,
  decryptDmPreview,
  encryptForPeer,
} from "../e2ee/e2eeMessages";
import type { EncryptedMediaMetadata } from "../e2ee/e2eeCrypto";
import {
  applyMobileDecryptedMediaUrl,
  prepareEncryptedMobileUpload,
  type PreparedEncryptedMobileUpload,
} from "../e2ee/e2eeMedia";

const CACHE_KEY_PREFIX = "chatty.messages.cache.v1.";
const DEFAULT_CONVERSATION_PAGE_SIZE = 30;
const DISAPPEARING_SWEEP_MS = 5000;
const TYPING_TTL_MS = 5000;

export type ClientMessageStatus = MessageStatus | "sending" | "failed";

export type ChatMessage = Omit<MessageView, "status"> & {
  status: ClientMessageStatus;
  clientId?: string;
  _optimistic?: boolean;
  uploadProgress?: number;
  localPreviewUri?: string;
  sendError?: string | null;
  _pendingPayload?: SendMessagePayload;
  decrypted?: boolean;
  decryptFailed?: boolean;
  decryptError?: string | null;
  legacyUndecryptable?: boolean;
  cryptoState?: MessageCryptoState;
  _cipher?: string;
  encryptedMediaMeta?: EncryptedMediaMetadata | null;
};

export type ConversationMeta = {
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  loaded: boolean;
  hasMore: boolean;
  pageSize: number;
  visibleCount: number;
  cursor?: string;
  error?: string;
  fetchedAt: number;
  locked: boolean;
};

export type ActiveThreadState = {
  parentId: string;
  chatId: string;
  parentMessage: MessageView;
  replies: ChatMessage[];
  totalReplies: number;
  page: number;
  limit: number;
  totalPages: number;
  loading: boolean;
  sending: boolean;
  error?: string;
};

export type ChatFilter = {
  unreadOnly?: boolean;
  archived?: boolean;
};

export type MessagesStoreState = {
  activeUserId: string | null;
  sidebar: SidebarUser[];
  sidebarLoaded: boolean;
  loadingSidebar: boolean;
  refreshingSidebar: boolean;
  sidebarError?: string;
  offline: boolean;
  conversations: Record<string, ChatMessage[]>;
  conversationMeta: Record<string, ConversationMeta>;
  pinnedByChat: Record<string, ChatMessage[]>;
  disappearingByChat: Record<string, DisappearingSeconds>;
  typingByUser: Record<string, boolean>;
  searchResultsByChat: Record<string, SearchMessageResult[]>;
  searchLoadingByChat: Record<string, boolean>;
  scheduled: ScheduledMessageRecord[];
  scheduledLoaded: boolean;
  loadingScheduled: boolean;
  activeThread: ActiveThreadState | null;
  activeChatId: string | null;
  isScreenFocused: boolean;
  isAppForeground: boolean;
  pinnedChatIds: Record<string, boolean>;
  mutedChatIds: Record<string, boolean>;
  activeLocationShares: LocationShareRecord[];
};

const createEmptyMeta = (): ConversationMeta => ({
  loading: false,
  refreshing: false,
  loadingMore: false,
  loaded: false,
  hasMore: false,
  pageSize: DEFAULT_CONVERSATION_PAGE_SIZE,
  visibleCount: DEFAULT_CONVERSATION_PAGE_SIZE,
  fetchedAt: 0,
  locked: false,
});

const createInitialState = (
  activeUserId: string | null = null,
): MessagesStoreState => ({
  activeUserId,
  sidebar: [],
  sidebarLoaded: false,
  loadingSidebar: false,
  refreshingSidebar: false,
  sidebarError: undefined,
  offline: false,
  conversations: {},
  conversationMeta: {},
  pinnedByChat: {},
  disappearingByChat: {},
  typingByUser: {},
  searchResultsByChat: {},
  searchLoadingByChat: {},
  scheduled: [],
  scheduledLoaded: false,
  loadingScheduled: false,
  activeThread: null,
  activeChatId: null,
  isScreenFocused: false,
  isAppForeground:
    typeof AppState?.currentState === "string"
      ? AppState.currentState === "active"
      : true,
  pinnedChatIds: {},
  mutedChatIds: {},
  activeLocationShares: [],
});

let state: MessagesStoreState = createInitialState(null);
const listeners = new Set<() => void>();
const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const conversationFetchSeq = new Map<string, number>();
const viewOnceInFlight = new Set<string>();

let lifecycleInitialized = false;
let socketUnsubscribe: (() => void) | null = null;
let tokenUnsubscribe: (() => void) | null = null;
let authUnsubscribe: (() => void) | null = null;
let appStateSub: { remove?: () => void } | null = null;
let e2eeUnsubscribe: (() => void) | null = null;
let disappearingInterval: ReturnType<typeof setInterval> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let activeLocationFetch: Promise<LocationShareRecord[]> | null = null;

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

function setState(
  updater:
    | Partial<MessagesStoreState>
    | ((prev: MessagesStoreState) => MessagesStoreState),
) {
  state =
    typeof updater === "function" ? updater(state) : { ...state, ...updater };
  notify();
}

const sameId = (a: unknown, b: unknown): boolean =>
  Boolean(a && b && String(a) === String(b));

function extractUserIdFromJwt(token: string | null): string | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
    const atobFn =
      typeof globalThis.atob === "function"
        ? globalThis.atob
        : (s: string) => {
            const B = (globalThis as { Buffer?: { from: (v: string, enc: string) => { toString: (enc: string) => string } } }).Buffer;
            return B ? B.from(s, "base64").toString("utf8") : "";
          };
    const parsed = JSON.parse(atobFn(padded));
    const uid = parsed?.userId ?? parsed?.id ?? parsed?._id ?? parsed?.sub;
    return uid ? String(uid) : null;
  } catch {
    return null;
  }
}

async function resolveCurrentUserId(): Promise<string | null> {
  const tok = await tokenStorage.get().catch(() => null);
  return extractUserIdFromJwt(tok);
}

function resolveLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

async function decryptScheduledDmRecord(
  item: ScheduledMessageRecord,
  uid: string | null,
): Promise<ScheduledMessageRecord> {
  const id = String(item._id || item.id || "");
  if (item.messageType === "group" || item.groupId) {
    return item;
  }
  const isEncrypted = Boolean(
    item.e2ee || item.encrypted || item.iv || item.keyEnvelopes?.length,
  );
  if (!isEncrypted || !item.text) {
    return item;
  }
  try {
    if (uid && mobileE2EEManager.status !== E2EE_STATUS.READY) {
      await mobileE2EEManager.init(uid).catch(() => {});
    }
    const peerId = String(item.receiverId || "");
    const dec = await decryptDmMessage(
      {
        ...item,
        id,
        encrypted: true,
        e2ee: true,
        senderId: item.senderId || uid || "",
        receiverId: peerId,
      } as any,
      uid,
      peerId,
    );
    if (dec.text && !dec.decryptFailed) {
      return { ...item, text: dec.text, decrypted: true, decryptFailed: false };
    }
    if (uid && id) {
      const cached = await getCachedPlaintext(uid, id);
      if (cached) {
        return { ...item, text: cached, decrypted: true, decryptFailed: false };
      }
    }
    return {
      ...item,
      _cipher: item.text,
      text: "(Encrypted message)",
      decrypted: false,
      decryptFailed: true,
    };
  } catch {
    if (uid && id) {
      const cached = await getCachedPlaintext(uid, id);
      if (cached) {
        return { ...item, text: cached, decrypted: true, decryptFailed: false };
      }
    }
    return {
      ...item,
      _cipher: item.text,
      text: "(Encrypted message)",
      decrypted: false,
      decryptFailed: true,
    };
  }
}

function isOfflineError(err: unknown): boolean {
  if (err instanceof MessagesApiError) {
    return err.code === "NETWORK_ERROR" || err.code === "TIMEOUT";
  }
  return false;
}

function sanitizeMessageForDisk(msg: ChatMessage): ChatMessage | null {
  if (msg.status === "sending" && msg._optimistic) {
    return null;
  }
  const clean: ChatMessage = {
    ...msg,
    _pendingPayload: undefined,
  };
  // Never persist view-once media URLs to disk
  if (clean.isViewOnce) {
    clean.image = null;
    clean.video = null;
    clean.file = null;
    clean.audio = null;
    clean.localPreviewUri = undefined;
  }
  return clean;
}

function getAsyncStorage() {
  const m = AsyncStorage as unknown as {
    getItem?: (k: string) => Promise<string | null>;
    setItem?: (k: string, v: string) => Promise<void>;
    removeItem?: (k: string) => Promise<void>;
    default?: {
      getItem?: (k: string) => Promise<string | null>;
      setItem?: (k: string, v: string) => Promise<void>;
      removeItem?: (k: string) => Promise<void>;
    };
  };
  return typeof m?.getItem === "function" ? m : m?.default ?? null;
}

function schedulePersist() {
  if (!state.activeUserId) return;
  const uid = state.activeUserId;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const storage = getAsyncStorage();
    if (!storage?.setItem) return;
    const conversationsToSave: Record<string, ChatMessage[]> = {};
    for (const [peerId, list] of Object.entries(state.conversations)) {
      if (chatLockManager.isChatLocked(peerId)) continue;
      conversationsToSave[peerId] = list
        .slice(-100)
        .map(sanitizeMessageForDisk)
        .filter((x): x is ChatMessage => Boolean(x));
    }
    const payload = {
      sidebar: state.sidebar,
      conversations: conversationsToSave,
      disappearingByChat: state.disappearingByChat,
      pinnedChatIds: state.pinnedChatIds,
      mutedChatIds: state.mutedChatIds,
    };
    void storage
      .setItem(`${CACHE_KEY_PREFIX}${uid}`, JSON.stringify(payload))
      .catch(() => {});
  }, 150);
}

async function hydrateFromCache(uid: string): Promise<void> {
  try {
    const storage = getAsyncStorage();
    const raw = storage?.getItem
      ? await storage.getItem(`${CACHE_KEY_PREFIX}${uid}`)
      : null;
    if (!raw || state.activeUserId !== uid) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return;
    setState((prev) => {
      if (prev.activeUserId !== uid) return prev;
      const nextConvos: Record<string, ChatMessage[]> = { ...prev.conversations };
      if (parsed.conversations && typeof parsed.conversations === "object") {
        for (const [peerId, arr] of Object.entries(parsed.conversations)) {
          if (
            Array.isArray(arr) &&
            !nextConvos[peerId] &&
            !chatLockManager.isChatLocked(peerId)
          ) {
            nextConvos[peerId] = arr as ChatMessage[];
          }
        }
      }
      return {
        ...prev,
        sidebar:
          prev.sidebar.length > 0
            ? prev.sidebar
            : Array.isArray(parsed.sidebar)
              ? parsed.sidebar
              : [],
        sidebarLoaded: prev.sidebarLoaded || Array.isArray(parsed.sidebar),
        conversations: nextConvos,
        disappearingByChat: {
          ...(parsed.disappearingByChat || {}),
          ...prev.disappearingByChat,
        },
        pinnedChatIds: {
          ...(parsed.pinnedChatIds || {}),
          ...prev.pinnedChatIds,
        },
        mutedChatIds: {
          ...(parsed.mutedChatIds || {}),
          ...prev.mutedChatIds,
        },
      };
    });
  } catch {
    // ignore corrupt cache
  }
}

export function sortMessagesChronologically(list: ChatMessage[]): ChatMessage[] {
  const parseTime = (iso?: string | null): number => {
    if (!iso) return Number.MAX_SAFE_INTEGER;
    const ms = new Date(iso).getTime();
    return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER;
  };
  return [...list].sort((a, b) => {
    const ta = parseTime(a.createdAt);
    const tb = parseTime(b.createdAt);
    if (ta !== tb) return ta - tb;
    return String(a.id).localeCompare(String(b.id));
  });
}

function mergeConversationLists(
  serverMsgs: MessageView[],
  existing: ChatMessage[],
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  const seenClientIds = new Set<string>();

  for (const raw of serverMsgs) {
    const localExisting =
      existing.find(
        (m) =>
          sameId(m.id, raw.id || raw._id) ||
          (raw.clientId && m.clientId === raw.clientId),
      ) ?? null;
    const rawMsg = raw as ChatMessage;
    const useLocalPlaintext = Boolean(
      localExisting?.decrypted &&
        localExisting.text &&
        !localExisting.decryptFailed &&
        rawMsg.decryptFailed &&
        localExisting.editedAt === raw.editedAt,
    );
    const normalized: ChatMessage = {
      ...rawMsg,
      id: String(raw.id || raw._id || ""),
      isForwarded: rawMsg.isForwarded ?? localExisting?.isForwarded ?? false,
      status: (raw.status as ClientMessageStatus) || "sent",
      ...(useLocalPlaintext
        ? {
            text: localExisting!.text,
            decrypted: true,
            decryptFailed: false,
            decryptError: null,
            cryptoState: "decrypted",
          }
        : {}),
    };
    byId.set(normalized.id, normalized);
    if (normalized.clientId) seenClientIds.add(normalized.clientId);
  }

  for (const local of existing) {
    if (local.clientId && seenClientIds.has(local.clientId)) {
      continue;
    }
    if (byId.has(String(local.id))) {
      continue;
    }
    // Keep unsent/failed optimistic messages so user can see or retry them
    if (local.status === "sending" || local.status === "failed" || local._optimistic) {
      byId.set(String(local.id), local);
    }
  }

  return sortMessagesChronologically(Array.from(byId.values()));
}

function applyOptimisticReaction(
  reactions: MessageReaction[] = [],
  userId: string,
  emoji: string,
  allowMultiple = false,
): MessageReaction[] {
  const list = [...reactions];
  const sameIdx = list.findIndex(
    (r) => String(r.userId) === String(userId) && r.emoji === emoji,
  );
  if (sameIdx !== -1) {
    list.splice(sameIdx, 1);
    return list;
  }
  if (!allowMultiple) {
    const prevIdx = list.findIndex((r) => String(r.userId) === String(userId));
    if (prevIdx !== -1) {
      list[prevIdx] = { ...list[prevIdx], emoji };
      return list;
    }
  }
  list.push({ userId, emoji, createdAt: new Date().toISOString() });
  return list;
}

function applyOptimisticPollVote(
  poll: PollData,
  userId: string,
  optionIds: string[],
): PollData {
  const chosen = new Set(optionIds.map(String));
  const options = poll.options.map((opt) => {
    const optId = String(opt._id || opt.id || opt.text);
    const prevVotes = Array.isArray(opt.votes) ? opt.votes.map(String) : [];
    const withoutMe = prevVotes.filter((v) => v !== String(userId));
    const shouldVote = chosen.has(optId);
    const nextVotes = shouldVote ? [...withoutMe, String(userId)] : withoutMe;
    return {
      ...opt,
      votes: nextVotes,
      voteCount: nextVotes.length,
      hasVoted: shouldVote,
    };
  });
  const totalVotes = options.reduce((s, o) => s + o.voteCount, 0);
  const voterSet = new Set<string>();
  options.forEach((o) => (o.votes || []).forEach((v) => voterSet.add(v)));
  const totalVoters = voterSet.size;
  const denom = poll.allowMultipleAnswers ? totalVoters || totalVotes : totalVotes;
  return {
    ...poll,
    totalVotes,
    totalVoters,
    options: options.map((o) => ({
      ...o,
      percentage: denom > 0 ? Math.round((o.voteCount / denom) * 100) : 0,
    })),
  };
}

function peerOfMessage(msg: Partial<MessageView>, meId: string | null): string | null {
  if (!msg.senderId || !msg.receiverId) return null;
  if (meId && sameId(msg.senderId, meId)) return String(msg.receiverId);
  if (meId && sameId(msg.receiverId, meId)) return String(msg.senderId);
  return String(msg.senderId);
}

function upsertMessageInChat(chatId: string, incoming: ChatMessage) {
  setState((prev) => {
    const list = prev.conversations[chatId] || [];
    const idx = list.findIndex(
      (m) =>
        sameId(m.id, incoming.id) ||
        (incoming.clientId && m.clientId === incoming.clientId),
    );
    let nextList: ChatMessage[];
    if (idx !== -1) {
      nextList = list
        .filter(
          (m, i) =>
            i === idx ||
            (!sameId(m.id, incoming.id) &&
              !(incoming.clientId && m.clientId === incoming.clientId)),
        )
        .map((m) =>
          sameId(m.id, incoming.id) ||
          (incoming.clientId && m.clientId === incoming.clientId)
            ? {
                ...incoming,
                isForwarded: incoming.isForwarded ?? m.isForwarded ?? false,
                _optimistic: false,
                uploadProgress: undefined,
                sendError: null,
                _pendingPayload: undefined,
                clientId: incoming.clientId ?? m.clientId,
              }
            : m,
        );
    } else {
      nextList = [...list, incoming];
    }
    const meta = prev.conversationMeta[chatId] || createEmptyMeta();
    return {
      ...prev,
      conversations: {
        ...prev.conversations,
        [chatId]: sortMessagesChronologically(nextList),
      },
      conversationMeta: {
        ...prev.conversationMeta,
        [chatId]: {
          ...meta,
          visibleCount: Math.max(meta.visibleCount, meta.pageSize),
        },
      },
    };
  });
  schedulePersist();
}

function patchMessageAcrossChats(
  messageId: string,
  updater: (msg: ChatMessage) => ChatMessage | null,
) {
  setState((prev) => {
    let changed = false;
    const nextConvos: Record<string, ChatMessage[]> = {};
    for (const [cid, list] of Object.entries(prev.conversations)) {
      let chatChanged = false;
      const updatedList: ChatMessage[] = [];
      for (const m of list) {
        if (sameId(m.id, messageId)) {
          const res = updater(m);
          chatChanged = true;
          changed = true;
          if (res !== null) updatedList.push(res);
        } else {
          updatedList.push(m);
        }
      }
      nextConvos[cid] = chatChanged ? updatedList : list;
    }

    let nextPinned = prev.pinnedByChat;
    const nextPinnedCopy: Record<string, ChatMessage[]> = {};
    let pinnedChanged = false;
    for (const [cid, list] of Object.entries(prev.pinnedByChat)) {
      let cChanged = false;
      const updatedList: ChatMessage[] = [];
      for (const m of list) {
        if (sameId(m.id, messageId)) {
          const res = updater(m);
          cChanged = true;
          pinnedChanged = true;
          if (res !== null && res.isPinned && !res.isDeleted) updatedList.push(res);
        } else {
          updatedList.push(m);
        }
      }
      nextPinnedCopy[cid] = cChanged ? updatedList : list;
    }
    if (pinnedChanged) nextPinned = nextPinnedCopy;

    let nextThread = prev.activeThread;
    if (nextThread) {
      if (sameId(nextThread.parentMessage.id, messageId)) {
        const res = updater(nextThread.parentMessage as ChatMessage);
        if (res) {
          nextThread = { ...nextThread, parentMessage: res as MessageView };
          changed = true;
        }
      } else {
        const idx = nextThread.replies.findIndex((r) => sameId(r.id, messageId));
        if (idx !== -1) {
          const res = updater(nextThread.replies[idx]);
          const nextReplies = [...nextThread.replies];
          if (res === null) nextReplies.splice(idx, 1);
          else nextReplies[idx] = res;
          nextThread = { ...nextThread, replies: nextReplies };
          changed = true;
        }
      }
    }

    if (!changed && !pinnedChanged) return prev;
    return {
      ...prev,
      conversations: changed ? nextConvos : prev.conversations,
      pinnedByChat: nextPinned,
      activeThread: nextThread,
    };
  });
  schedulePersist();
}

function clearAllTypingTimers() {
  for (const timer of typingTimers.values()) {
    clearTimeout(timer);
  }
  typingTimers.clear();
}

function routeSocketNewMessage(payload: any, activeUserId: string | null) {
  if (!payload || typeof payload !== "object") return;
  if (payload.parentMessageId) return; // handled by threadReply
  const peerId = peerOfMessage(payload, activeUserId);
  if (!peerId) return;

  // DEBUG_MSG_AUDIT - REMOVE AFTER VERIFYING
  if (typeof __DEV__ === "undefined" || __DEV__) {
    console.log("[MSG_DEBUG] socket:newMessage", {
      id: payload.id || payload._id,
      senderId: payload.senderId,
      receiverId: payload.receiverId,
      peerId,
      activeUserId,
    });
  }

  if (chatLockManager.isChatLocked(peerId) || payload.isLocked) {
    // Do not leak locked chat plaintext or auto-mark seen while locked
    return;
  }

  const normalized: ChatMessage = {
    ...payload,
    id: String(payload.id || payload._id || ""),
    status: (payload.status as ClientMessageStatus) || "sent",
  };

  const isEncryptedPayload = Boolean(
    normalized.encrypted || normalized.e2ee || normalized.iv || normalized.keyEnvelopes?.length,
  );
  if (isEncryptedPayload && !normalized.isDeleted && normalized.text) {
    const rawCipher = normalized.text;
    const pendingPlaceholder: ChatMessage = {
      ...normalized,
      text: "",
      _cipher: rawCipher,
      decrypted: false,
      decryptFailed: false,
      cryptoState: "decrypting",
    };
    upsertMessageInChat(peerId, pendingPlaceholder);
    const uidForDecrypt = activeUserId || state.activeUserId;
    void (async () => {
      if (uidForDecrypt && mobileE2EEManager.status !== E2EE_STATUS.READY) {
        await mobileE2EEManager.init(uidForDecrypt).catch(() => {});
      }
      const dec = await decryptDmMessage(pendingPlaceholder as any, uidForDecrypt, peerId);
      patchMessageAcrossChats(normalized.id, (m) => ({
        ...m,
        ...dec,
      }));
    })();
  } else {
    upsertMessageInChat(peerId, normalized);
  }

  const fromPeer = sameId(normalized.senderId, peerId);
  if (
    fromPeer &&
    state.activeChatId === peerId &&
    state.isScreenFocused &&
    state.isAppForeground
  ) {
    void messagesStore.markSeenIfEligible(peerId);
  }
}

function handleSocketNewMessage(payload: any) {
  if (!payload || typeof payload !== "object") return;
  if (!state.activeUserId) {
    // Avoid misrouting outgoing/peer messages before activeUserId resolves from SecureStore
    void resolveCurrentUserId().then((uid) => {
      if (uid && !state.activeUserId) {
        setState({ activeUserId: uid });
        void hydrateFromCache(uid);
      }
      routeSocketNewMessage(payload, uid ?? state.activeUserId);
    });
    return;
  }
  routeSocketNewMessage(payload, state.activeUserId);
}

function handleSocketMessagesSeen(payload: any) {
  const ids = Array.isArray(payload?.messageIds)
    ? new Set(payload.messageIds.map(String))
    : null;
  const seenBy = payload?.seenBy ? String(payload.seenBy) : null;
  const seenAt = payload?.seenAt ? String(payload.seenAt) : new Date().toISOString();

  setState((prev) => {
    const nextConvos: Record<string, ChatMessage[]> = {};
    let changed = false;
    for (const [cid, list] of Object.entries(prev.conversations)) {
      if (seenBy && cid !== seenBy && !ids) {
        nextConvos[cid] = list;
        continue;
      }
      let chatChanged = false;
      const nextList = list.map((m) => {
        const match =
          (ids && ids.has(String(m.id))) ||
          (!ids && seenBy && cid === seenBy && sameId(m.senderId, prev.activeUserId));
        if (match && m.status !== "seen") {
          chatChanged = true;
          changed = true;
          return { ...m, status: "seen" as const, seenAt };
        }
        return m;
      });
      nextConvos[cid] = chatChanged ? nextList : list;
    }
    return changed ? { ...prev, conversations: nextConvos } : prev;
  });
  schedulePersist();
}

function handleSocketMessagesDelivered(payload: any) {
  const ids = Array.isArray(payload?.messageIds)
    ? new Set(payload.messageIds.map(String))
    : null;
  const deliveredAt = payload?.deliveredAt
    ? String(payload.deliveredAt)
    : new Date().toISOString();

  setState((prev) => {
    const nextConvos: Record<string, ChatMessage[]> = {};
    let changed = false;
    for (const [cid, list] of Object.entries(prev.conversations)) {
      let chatChanged = false;
      const nextList = list.map((m) => {
        const match = ids ? ids.has(String(m.id)) : m.status === "sent";
        if (match && m.status === "sent") {
          chatChanged = true;
          changed = true;
          return { ...m, status: "delivered" as const, deliveredAt };
        }
        return m;
      });
      nextConvos[cid] = chatChanged ? nextList : list;
    }
    return changed ? { ...prev, conversations: nextConvos } : prev;
  });
}

function startDisappearingTimerIfNeeded() {
  if (disappearingInterval || listeners.size === 0) return;
  disappearingInterval = setInterval(() => {
    messagesStore.purgeExpired();
  }, DISAPPEARING_SWEEP_MS);
}

function stopDisappearingTimerIfIdle() {
  if (listeners.size === 0 && disappearingInterval) {
    clearInterval(disappearingInterval);
    disappearingInterval = null;
  }
}

export function ensureMessagesLifecycleInitialized() {
  if (lifecycleInitialized) return;
  lifecycleInitialized = true;

  void resolveCurrentUserId().then((uid) => {
    if (uid && !state.activeUserId) {
      setState({ activeUserId: uid });
      void hydrateFromCache(uid);
    }
  });

  tokenUnsubscribe = tokenStorage.subscribe(() => {
    void resolveCurrentUserId().then((nextUid) => {
      if (!nextUid) {
        messagesStore.reset({ clearCacheForUser: false });
      } else if (state.activeUserId && state.activeUserId !== nextUid) {
        messagesStore.reset({ clearCacheForUser: false });
        setState({ activeUserId: nextUid });
        void hydrateFromCache(nextUid);
        void messagesStore.fetchSidebar({ silent: true });
      } else if (!state.activeUserId && nextUid) {
        setState({ activeUserId: nextUid });
        void hydrateFromCache(nextUid);
      }
    });
  });

  if (typeof authState?.subscribe === "function") {
    authUnsubscribe = authState.subscribe((isAuthed) => {
      if (!isAuthed) {
        messagesStore.reset({ clearCacheForUser: true });
        chatLockManager.reset();
      }
    });
  }

  e2eeUnsubscribe = mobileE2EEManager.subscribe((nextStatus) => {
    if (nextStatus === E2EE_STATUS.NOT_CONFIGURED) {
      clearFailedDecryptCache();
      return;
    }
    if (nextStatus === E2EE_STATUS.READY && state.activeUserId) {
      clearFailedDecryptCache();
      void messagesStore.redecryptFailed();
    }
  });

  if (AppState?.addEventListener) {
    appStateSub = AppState.addEventListener("change", (next: AppStateStatus) => {
      const fg = next === "active";
      setState({ isAppForeground: fg });
      if (fg && state.activeUserId) {
        startDeviceHeartbeat(undefined, () => {
          mobileE2EEManager.isDeviceRevoked = true;
        });
        void messagesStore.resyncActiveState();
      } else if (!fg) {
        stopDeviceHeartbeat();
      }
    });
  }

  socketUnsubscribe = notificationSocket.subscribe({
    onConnected: () => {
      if (state.activeUserId) {
        void messagesStore.resyncActiveState();
      }
    },
    onNewMessage: handleSocketNewMessage,
    onLocationUpdate: (payload) => {
      const shareId = String(payload?.shareId || "");
      if (!shareId || !Number.isFinite(payload?.lat) || !Number.isFinite(payload?.lng)) return;
      setState((prev) => ({
        ...prev,
        activeLocationShares: prev.activeLocationShares.map((share) =>
          String(share._id || share.id) === shareId
            ? { ...share, lastLocation: { lat: payload.lat, lng: payload.lng, accuracy: payload.accuracy, heading: payload.heading, speed: payload.speed, updatedAt: payload.updatedAt } }
            : share,
        ),
        conversations: Object.fromEntries(Object.entries(prev.conversations).map(([cid, messages]) => [cid, messages.map((message) =>
          String(message.location?.shareId || "") === shareId && message.location
            ? { ...message, location: { ...message.location, lat: payload.lat, lng: payload.lng, accuracy: payload.accuracy, isLive: true } }
            : message,
        )])),
      }));
      schedulePersist();
    },
    onLocationEnded: ({ shareId: endedId }) => {
      const shareId = String(endedId || "");
      setState((prev) => ({
        ...prev,
        activeLocationShares: prev.activeLocationShares.filter((share) => String(share._id || share.id) !== shareId),
        conversations: Object.fromEntries(Object.entries(prev.conversations).map(([cid, messages]) => [cid, messages.map((message) =>
          String(message.location?.shareId || "") === shareId && message.location
            ? { ...message, location: { ...message.location, isLive: false } }
            : message,
        )])),
      }));
      schedulePersist();
    },
    onMessagesDelivered: handleSocketMessagesDelivered,
    onMessagesSeen: handleSocketMessagesSeen,
    onConversationUpdated: (payload) => {
      setState((prev) => {
        const idx = prev.sidebar.findIndex((u) => sameId(u.id, payload.userId));
        if (idx === -1) return prev;
        const current = prev.sidebar[idx];
        const nextUnread =
          prev.activeChatId === String(payload.userId) &&
          prev.isScreenFocused &&
          prev.isAppForeground
            ? 0
            : payload.unreadCount;
        const updated: SidebarUser = {
          ...current,
          unreadCount: nextUnread,
          lastMessage:
            payload.lastMessage !== undefined
              ? payload.lastMessage
              : current.lastMessage,
          lastMessageAt:
            payload.lastMessageAt !== undefined
              ? payload.lastMessageAt
              : current.lastMessageAt,
          ts: payload.ts ?? Date.now(),
        };
        const nextSidebar = [...prev.sidebar];
        nextSidebar[idx] = updated;
        nextSidebar.sort((a, b) => {
          const ta = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
          const tb = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
          return tb - ta;
        });
        return { ...prev, sidebar: nextSidebar };
      });
    },
    onMessageEdited: (payload) => {
      const messageId = String(payload?.messageId ?? "");
      if (!messageId) return;
      const isEncryptedEdit = Boolean(
        payload?.encrypted ||
          payload?.e2ee ||
          payload?.iv ||
          (Array.isArray(payload?.keyEnvelopes) && payload.keyEnvelopes.length > 0),
      );
      if (isEncryptedEdit && payload.text) {
        let matchedPeerId: string | null | undefined;
        let snapshotForDecrypt: ChatMessage | null = null;
        patchMessageAcrossChats(messageId, (m) => {
          matchedPeerId = peerOfMessage(m as any, state.activeUserId);
          snapshotForDecrypt = {
            ...m,
            text: "",
            _cipher: payload.text,
            encrypted: true,
            e2ee: true,
            iv: payload.iv ?? m.iv,
            keyEnvelopes: payload.keyEnvelopes ?? m.keyEnvelopes,
            senderDeviceId: payload.senderDeviceId ?? m.senderDeviceId,
            keyVersion: payload.keyVersion ?? m.keyVersion,
            algorithm: payload.algorithm ?? m.algorithm,
            decrypted: false,
            decryptFailed: false,
            cryptoState: "decrypting",
            isEdited: payload.isEdited ?? true,
            editedAt: payload.editedAt ?? new Date().toISOString(),
            linkPreview: null,
          };
          return snapshotForDecrypt;
        });
        if (snapshotForDecrypt) {
          void decryptDmMessage(
            snapshotForDecrypt as any,
            state.activeUserId,
            matchedPeerId,
          ).then((dec) => {
            patchMessageAcrossChats(messageId, (m) => ({
              ...m,
              ...(dec as any),
            }));
          });
        }
        return;
      }
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        text: payload.text !== undefined ? payload.text : m.text,
        decrypted: payload.text !== undefined ? true : m.decrypted,
        decryptFailed: false,
        cryptoState: payload.text !== undefined ? "plaintext" : m.cryptoState,
        isEdited: payload.isEdited ?? true,
        editedAt: payload.editedAt ?? new Date().toISOString(),
        linkPreview: null,
      }));
    },
    onMessagePinned: (payload) => {
      const messageId = String(payload?.messageId ?? "");
      if (!messageId) return;
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        isPinned: Boolean(payload.isPinned),
        pinnedBy: payload.isPinned ? payload.pinnedBy ?? null : null,
        pinnedAt: payload.isPinned ? new Date().toISOString() : null,
      }));
    },
    onMessageStarred: (payload) => {
      const messageId = String(payload?.messageId ?? "");
      if (!messageId) return;
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        isStarred: Boolean(payload.isStarred),
      }));
    },
    onMessageReaction: (payload) => {
      const messageId = String(payload?.messageId ?? "");
      if (!messageId || !Array.isArray(payload.reactions)) return;
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        reactions: payload.reactions,
      }));
    },
    onMessageDeleted: ({ messageId }) => {
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        isDeleted: true,
        text: "",
        image: null,
        file: null,
        audio: null,
        video: null,
        poll: null,
        gift: null,
        sticker: null,
        linkPreview: null,
        reactions: [],
        isPinned: false,
      }));
    },
    onMessageDeletedForMe: ({ messageId }) => {
      patchMessageAcrossChats(messageId, () => null);
    },
    onMessageLinkPreview: ({ messageId, linkPreview }) => {
      patchMessageAcrossChats(messageId, (m) => ({ ...m, linkPreview }));
    },
    onThreadReply: ({ parentMessageId, reply }) => {
      if (!parentMessageId || !reply) return;
      const normalizedReply: ChatMessage = {
        ...reply,
        id: String(reply.id || reply._id || ""),
        status: (reply.status as ClientMessageStatus) || "sent",
      };
      const isEncReply = Boolean(
        (normalizedReply.encrypted ||
          normalizedReply.e2ee ||
          normalizedReply.iv ||
          normalizedReply.keyEnvelopes?.length) &&
          !normalizedReply.isDeleted &&
          normalizedReply.text,
      );
      if (isEncReply) {
        const rawCipher = normalizedReply.text;
        const placeholder: ChatMessage = {
          ...normalizedReply,
          text: "",
          _cipher: rawCipher,
          decrypted: false,
          decryptFailed: false,
          cryptoState: "decrypting",
        };
        setState((prev) => {
          if (!prev.activeThread || !sameId(prev.activeThread.parentId, parentMessageId)) {
            return prev;
          }
          const exists = prev.activeThread.replies.some(
            (r) =>
              sameId(r.id, placeholder.id) ||
              (reply.clientId && r.clientId === reply.clientId),
          );
          if (exists) return prev;
          return {
            ...prev,
            activeThread: {
              ...prev.activeThread,
              replies: [...prev.activeThread.replies, placeholder],
              totalReplies: prev.activeThread.totalReplies + 1,
            },
          };
        });
        const chatIdForThread = state.activeThread?.chatId;
        const uidForThread = state.activeUserId;
        void (async () => {
          if (uidForThread && mobileE2EEManager.status !== E2EE_STATUS.READY) {
            await mobileE2EEManager.init(uidForThread).catch(() => {});
          }
          const dec = await decryptDmMessage(
            placeholder as any,
            uidForThread,
            chatIdForThread,
          );
          setState((prev) => {
            if (!prev.activeThread || !sameId(prev.activeThread.parentId, parentMessageId)) {
              return prev;
            }
            return {
              ...prev,
              activeThread: {
                ...prev.activeThread,
                replies: prev.activeThread.replies.map((r) =>
                  sameId(r.id, placeholder.id) ? { ...r, ...dec } : r,
                ),
              },
            };
          });
        })();
        return;
      }
      setState((prev) => {
        if (!prev.activeThread || !sameId(prev.activeThread.parentId, parentMessageId)) {
          return prev;
        }
        const exists = prev.activeThread.replies.some(
          (r) =>
            sameId(r.id, normalizedReply.id) ||
            (reply.clientId && r.clientId === reply.clientId),
        );
        if (exists) return prev;
        return {
          ...prev,
          activeThread: {
            ...prev.activeThread,
            replies: [...prev.activeThread.replies, normalizedReply],
            totalReplies: prev.activeThread.totalReplies + 1,
          },
        };
      });
    },
    onThreadUpdated: ({ parentMessageId, threadReplyCount, threadLastReplyAt }) => {
      patchMessageAcrossChats(parentMessageId, (m) => ({
        ...m,
        threadReplyCount,
        threadLastReplyAt: threadLastReplyAt ?? m.threadLastReplyAt,
      }));
    },
    onThreadReplyDeleted: ({ parentMessageId, replyId }) => {
      setState((prev) => {
        if (!prev.activeThread || !sameId(prev.activeThread.parentId, parentMessageId)) {
          return prev;
        }
        return {
          ...prev,
          activeThread: {
            ...prev.activeThread,
            replies: prev.activeThread.replies.filter((r) => !sameId(r.id, replyId)),
          },
        };
      });
    },
    onPollUpdated: ({ messageId, poll }) => {
      if (!messageId || !poll) return;
      patchMessageAcrossChats(messageId, (m) => ({ ...m, poll }));
    },
    onViewOnceOpened: ({ messageId }) => {
      if (!messageId) return;
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        viewOnceExpired: true,
        image: null,
        video: null,
        file: null,
        audio: null,
      }));
    },
    onDisappearingUpdated: ({ userId, seconds }) => {
      if (!userId) return;
      setState((prev) => ({
        ...prev,
        disappearingByChat: {
          ...prev.disappearingByChat,
          [String(userId)]: seconds,
        },
      }));
      schedulePersist();
    },
    onChatArchived: ({ userId, archived }) => {
      if (!userId) return;
      setState((prev) => ({
        ...prev,
        sidebar: prev.sidebar.map((u) =>
          sameId(u.id, userId) ? { ...u, isArchived: Boolean(archived) } : u,
        ),
      }));
      schedulePersist();
    },
    onChatPinned: ({ userId, pinned }) => {
      if (!userId) return;
      setState((prev) => ({
        ...prev,
        pinnedChatIds: { ...prev.pinnedChatIds, [String(userId)]: Boolean(pinned) },
      }));
      schedulePersist();
    },
    onChatMuted: ({ userId, muted }) => {
      if (!userId) return;
      setState((prev) => ({
        ...prev,
        mutedChatIds: { ...prev.mutedChatIds, [String(userId)]: Boolean(muted) },
      }));
      schedulePersist();
    },
    onTyping: ({ from, isTyping }) => {
      if (!from) return;
      const existing = typingTimers.get(from);
      if (existing) clearTimeout(existing);
      if (isTyping) {
        const timer = setTimeout(() => {
          typingTimers.delete(from);
          setState((prev) => ({
            ...prev,
            typingByUser: { ...prev.typingByUser, [from]: false },
          }));
        }, TYPING_TTL_MS);
        typingTimers.set(from, timer);
      } else {
        typingTimers.delete(from);
      }
      setState((prev) => ({
        ...prev,
        typingByUser: { ...prev.typingByUser, [from]: isTyping },
      }));
    },
    onScheduledCreated: (doc) => {
      if (!doc) return;
      const id = String(doc._id || doc.id || "");
      const uid = state.activeUserId;
      void decryptScheduledDmRecord(doc as ScheduledMessageRecord, uid).then((dec) => {
        setState((prev) => {
          if (prev.scheduled.some((x) => sameId(x._id || x.id, id))) return prev;
          return { ...prev, scheduled: [...prev.scheduled, dec] };
        });
      });
    },
    onScheduledUpdated: (doc) => {
      if (!doc) return;
      const id = String(doc._id || doc.id || "");
      const uid = state.activeUserId;
      void decryptScheduledDmRecord(doc as ScheduledMessageRecord, uid).then((dec) => {
        setState((prev) => ({
          ...prev,
          scheduled: prev.scheduled.map((x) => (sameId(x._id || x.id, id) ? dec : x)),
        }));
      });
    },
    onScheduledCancelled: ({ id }) => {
      setState((prev) => ({
        ...prev,
        scheduled: prev.scheduled.filter((x) => !sameId(x._id || x.id, id)),
      }));
    },
    onScheduledSent: ({ scheduleId }) => {
      setState((prev) => ({
        ...prev,
        scheduled: prev.scheduled.filter((x) => !sameId(x._id || x.id, scheduleId)),
      }));
    },
    onScheduledFailed: ({ scheduleId, error }) => {
      setState((prev) => ({
        ...prev,
        scheduled: prev.scheduled.map((x) =>
          sameId(x._id || x.id, scheduleId)
            ? { ...x, status: "failed", error: error ?? x.error }
            : x,
        ),
      }));
    },
    onE2EEDeviceChanged: (payload) => {
      const targetUid = payload?.userId ? String(payload.userId) : undefined;
      if (targetUid && state.activeUserId && targetUid !== state.activeUserId) {
        clearDeviceCache(targetUid);
        return;
      }
      clearDeviceCache();
      clearFailedDecryptCache();
      const uid = state.activeUserId;
      if (uid) {
        void mobileE2EEManager
          .init(uid)
          .then(() => messagesStore.redecryptFailed())
          .catch(() => {});
      }
    },
    onE2EEDeviceLinkApproved: (payload) => {
      clearDeviceCache();
      clearFailedDecryptCache();
      if (payload?.encryptedPayload && mobileE2EEManager.hasActiveLinkSession()) {
        void mobileE2EEManager
          .consumeDeviceLinkPayload(payload.encryptedPayload)
          .then(() => messagesStore.redecryptFailed())
          .catch(() => {});
        return;
      }
      const uid = state.activeUserId;
      if (uid) {
        void mobileE2EEManager
          .init(uid)
          .then(() => messagesStore.redecryptFailed())
          .catch(() => {});
      }
    },
    onE2EEDeviceLinkCompleted: () => {
      clearDeviceCache();
    },
    onE2EEBackupUpdated: () => {
      void mobileE2EEManager.refreshServerStatus();
    },
    onE2EEReset: () => {
      clearDeviceCache();
      clearFailedDecryptCache();
      void mobileE2EEManager.handleRemoteReset();
    },
  });
}

export const messagesStore = {
  getState(): MessagesStoreState {
    return state;
  },

  async startRealtime(explicitUserId?: string | null): Promise<void> {
    ensureMessagesLifecycleInitialized();
    const uid = explicitUserId ?? (await resolveCurrentUserId());
    if (uid && state.activeUserId !== uid) {
      setState({ activeUserId: uid });
      await hydrateFromCache(uid);
    }
    if (uid) {
      if (state.isAppForeground) {
        startDeviceHeartbeat(undefined, () => {
          mobileE2EEManager.isDeviceRevoked = true;
        });
      }
      void mobileE2EEManager
        .init(uid)
        .then(() => messagesStore.redecryptFailed())
        .catch(() => {});
    }
    if (uid && !state.sidebarLoaded && !state.loadingSidebar) {
      void messagesStore.fetchSidebar({ silent: true });
    }
  },

  subscribe(listener: () => void): () => void {
    ensureMessagesLifecycleInitialized();
    listeners.add(listener);
    startDisappearingTimerIfNeeded();
    return () => {
      listeners.delete(listener);
      stopDisappearingTimerIfIdle();
    };
  },

  /** Resets store completely on logout or user switch. */
  reset(opts?: { clearCacheForUser?: boolean }) {
    const prevUid = state.activeUserId;
    clearAllTypingTimers();
    conversationFetchSeq.clear();
    viewOnceInFlight.clear();
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    stopDeviceHeartbeat();
    mobileE2EEManager.clear();
    clearDeviceCache();
    clearFailedDecryptCache();
    state = createInitialState(null);
    notify();
    if (opts?.clearCacheForUser && prevUid) {
      const storage = getAsyncStorage();
      void storage?.removeItem?.(`${CACHE_KEY_PREFIX}${prevUid}`)?.catch?.(() => {});
    }
  },

  /** Purges locally expired disappearing messages immediately. */
  purgeExpired(targetChatId?: string) {
    const now = Date.now();
    setState((prev) => {
      let anyChanged = false;
      const nextConvos: Record<string, ChatMessage[]> = {};
      for (const [cid, list] of Object.entries(prev.conversations)) {
        if (targetChatId && cid !== targetChatId) {
          nextConvos[cid] = list;
          continue;
        }
        const filtered = list.filter(
          (m) => !m.expiresAt || new Date(m.expiresAt).getTime() > now,
        );
        if (filtered.length !== list.length) {
          anyChanged = true;
        }
        nextConvos[cid] = filtered;
      }
      return anyChanged ? { ...prev, conversations: nextConvos } : prev;
    });
  },

  /* ---------------- SIDEBAR ---------------- */
  async fetchSidebar(opts?: { silent?: boolean; refresh?: boolean }): Promise<SidebarUser[]> {
    ensureMessagesLifecycleInitialized();
    const uid = await resolveCurrentUserId();
    if (uid && state.activeUserId !== uid) {
      setState({ activeUserId: uid });
      await hydrateFromCache(uid);
    }

    if (!opts?.silent) {
      setState({
        loadingSidebar: !state.sidebarLoaded && !opts?.refresh,
        refreshingSidebar: Boolean(opts?.refresh),
        sidebarError: undefined,
      });
    }

    try {
      const data = await messagesApi.getChatSidebar();
      const meId = state.activeUserId || uid;
      if (meId) {
        await mobileE2EEManager.init(meId).catch(() => {});
      }
      const decryptedSidebar = await Promise.all(
        data.map(async (u) => {
          if (!u.lastMessage) return u;
          const decLast = await decryptDmPreview(u.lastMessage, u.id, meId);
          return decLast ? { ...u, lastMessage: decLast } : u;
        }),
      );
      setState({
        sidebar: decryptedSidebar,
        sidebarLoaded: true,
        loadingSidebar: false,
        refreshingSidebar: false,
        sidebarError: undefined,
        offline: false,
      });
      schedulePersist();
      return decryptedSidebar;
    } catch (err) {
      const normalized = normalizeMessagesError(err);
      setState({
        loadingSidebar: false,
        refreshingSidebar: false,
        sidebarError: normalized.message,
        offline: isOfflineError(normalized),
      });
      return state.sidebar;
    }
  },

  /* ---------------- FOCUS & SEEN ---------------- */
  setChatScreenFocus(userId: string | null, focused: boolean) {
    ensureMessagesLifecycleInitialized();
    const cid = userId ? String(userId) : null;
    setState({
      activeChatId: focused ? cid : state.activeChatId === cid ? null : state.activeChatId,
      isScreenFocused: focused,
    });

    const isFgNow =
      typeof AppState?.currentState === "string"
        ? AppState.currentState === "active"
        : state.isAppForeground;

    if (focused && cid) {
      notificationSocket.emitChatOpen(cid);
      if (isFgNow) {
        void messagesStore.markSeenIfEligible(cid);
      }
    } else {
      notificationSocket.emitChatClose();
    }
  },

  async resyncActiveState() {
    await messagesStore.fetchSidebar({ silent: true });
    if (state.activeChatId && state.isScreenFocused) {
      notificationSocket.emitChatOpen(state.activeChatId);
      await messagesStore.fetchConversation(state.activeChatId, { silent: true });
      const isFgNow =
        typeof AppState?.currentState === "string"
          ? AppState.currentState === "active"
          : state.isAppForeground;
      if (isFgNow) {
        await messagesStore.markSeenIfEligible(state.activeChatId);
      }
    }
  },

  async markSeenIfEligible(userId: string): Promise<void> {
    if (!userId) return;
    const isFgNow =
      typeof AppState?.currentState === "string"
        ? AppState.currentState === "active"
        : state.isAppForeground;
    if (state.activeChatId !== userId || !state.isScreenFocused || !isFgNow) {
      return;
    }
    if (chatLockManager.isChatLocked(userId)) {
      return;
    }
    const privacy = privacyStore.getState().privacy;
    if (privacy.readReceipts === false) {
      return;
    }
    const sidebarEntry = state.sidebar.find((u) => sameId(u.id, userId));
    if (sidebarEntry && sidebarEntry.readReceipts === false) {
      return;
    }

    // Clear unread locally immediately when eligible
    setState((prev) => ({
      ...prev,
      sidebar: prev.sidebar.map((u) =>
        sameId(u.id, userId) ? { ...u, unreadCount: 0 } : u,
      ),
    }));

    try {
      await messagesApi.markSeen(userId);
    } catch {
      // ignore background markSeen error
    }
  },

  /* ---------------- CONVERSATION & PAGINATION ---------------- */
  async fetchConversation(
    userId: string,
    opts?: { silent?: boolean; refresh?: boolean },
  ): Promise<ChatMessage[]> {
    const cid = String(userId);
    if (!cid) return [];

    if (chatLockManager.isChatLocked(cid)) {
      const existingMeta = state.conversationMeta[cid] || createEmptyMeta();
      setState((prev) => ({
        ...prev,
        conversationMeta: {
          ...prev.conversationMeta,
          [cid]: { ...existingMeta, loading: false, locked: true },
        },
      }));
      const tok = await chatLockManager.requestUnlock(cid);
      if (!tok) return [];
    }

    const seq = (conversationFetchSeq.get(cid) || 0) + 1;
    conversationFetchSeq.set(cid, seq);
    const prevMeta = state.conversationMeta[cid] || createEmptyMeta();

    if (!opts?.silent) {
      setState((prev) => ({
        ...prev,
        conversationMeta: {
          ...prev.conversationMeta,
          [cid]: {
            ...prevMeta,
            loading: !prevMeta.loaded && !opts?.refresh,
            refreshing: Boolean(opts?.refresh),
            error: undefined,
            locked: false,
          },
        },
      }));
    }

    try {
      const serverMsgs = await messagesApi.getConversation(cid);
      if (conversationFetchSeq.get(cid) !== seq) {
        return state.conversations[cid] || [];
      }

      const activeUid = state.activeUserId || (await resolveCurrentUserId());
      if (activeUid) {
        await mobileE2EEManager.init(activeUid).catch(() => {});
      }
      const decryptedServerMsgs = await decryptDmList(serverMsgs, activeUid, cid);

      const existing = state.conversations[cid] || [];
      const merged = mergeConversationLists(decryptedServerMsgs, existing);
      const pageSize = prevMeta.pageSize || DEFAULT_CONVERSATION_PAGE_SIZE;
      // Backend returns all non-deleted messages; keep all merged messages visible instead of hiding >30 behind inverted scroll
      const visibleCount = Math.max(merged.length, prevMeta.visibleCount || pageSize, pageSize);

      // DEBUG_MSG_AUDIT - REMOVE AFTER VERIFYING
      if (typeof __DEV__ === "undefined" || __DEV__) {
        console.log(`[MSG_DEBUG] fetchConversation(${cid}) ok`, {
          serverCount: serverMsgs.length,
          mergedCount: merged.length,
          visibleCount,
        });
      }

      setState((prev) => ({
        ...prev,
        offline: false,
        conversations: { ...prev.conversations, [cid]: merged },
        conversationMeta: {
          ...prev.conversationMeta,
          [cid]: {
            ...prevMeta,
            loading: false,
            refreshing: false,
            loadingMore: false,
            loaded: true,
            locked: false,
            error: undefined,
            fetchedAt: Date.now(),
            visibleCount,
            hasMore: merged.length > visibleCount,
          },
        },
      }));
      schedulePersist();

      if (state.activeChatId === cid && state.isScreenFocused && state.isAppForeground) {
        void messagesStore.markSeenIfEligible(cid);
      }

      return merged;
    } catch (err) {
      if (conversationFetchSeq.get(cid) !== seq) {
        return state.conversations[cid] || [];
      }
      const normalized = normalizeMessagesError(err);
      const isLocked = normalized.code === "CHAT_LOCKED" || normalized.status === 423;

      // DEBUG_MSG_AUDIT - REMOVE AFTER VERIFYING
      if (typeof __DEV__ === "undefined" || __DEV__) {
        console.warn(`[MSG_DEBUG] fetchConversation(${cid}) error`, {
          code: normalized.code,
          status: normalized.status,
          message: normalized.message,
        });
      }

      setState((prev) => ({
        ...prev,
        offline: isOfflineError(normalized),
        conversationMeta: {
          ...prev.conversationMeta,
          [cid]: {
            ...prevMeta,
            loading: false,
            refreshing: false,
            loadingMore: false,
            locked: isLocked,
            error: normalized.message,
          },
        },
      }));
      return state.conversations[cid] || [];
    }
  },

  async fetchActiveLocationShares() {
    if (activeLocationFetch) return activeLocationFetch;
    activeLocationFetch = (async () => {
      const response = await messagesApi.getActiveShares();
      const shares = [...(response.mine || []), ...(response.forMe || [])];
      const unique = new Map(shares.map((share) => [String(share._id || share.id), share]));
      const active = [...unique.values()];
      const activeIds = new Set(active.map((share) => String(share._id || share.id)));
      const byId = new Map(active.map((share) => [String(share._id || share.id), share]));
      setState((prev) => ({
        ...prev,
        activeLocationShares: active,
        conversations: Object.fromEntries(Object.entries(prev.conversations).map(([cid, messages]) => [cid, messages.map((message) => {
          const shareId = String(message.location?.shareId || "");
          const session = byId.get(shareId);
          if (!shareId || !message.location) return message;
          if (!activeIds.has(shareId)) return message.location.isLive ? { ...message, location: { ...message.location, isLive: false } } : message;
          const last = session?.lastLocation;
          return last ? { ...message, location: { ...message.location, lat: last.lat, lng: last.lng, accuracy: last.accuracy ?? undefined, isLive: true } } : message;
        })])),
      }));
      schedulePersist();
      return active;
    })().finally(() => { activeLocationFetch = null; });
    return activeLocationFetch;
  },

  async stopDirectLocationShare(shareId: string) {
    const sid = String(shareId);
    await messagesApi.stopShare(sid);
    setState((prev) => ({
      ...prev,
      activeLocationShares: prev.activeLocationShares.filter((share) => String(share._id || share.id) !== sid),
      conversations: Object.fromEntries(Object.entries(prev.conversations).map(([cid, messages]) => [cid, messages.map((message) =>
        String(message.location?.shareId || "") === sid && message.location
          ? { ...message, location: { ...message.location, isLive: false } }
          : message,
      )])),
    }));
  },

  async loadMoreMessages(userId: string): Promise<void> {
    const cid = String(userId);
    const meta = state.conversationMeta[cid] || createEmptyMeta();
    const full = state.conversations[cid] || [];
    if (meta.loadingMore || full.length <= meta.visibleCount) return;

    const nextVisible = Math.min(full.length, meta.visibleCount + meta.pageSize);
    setState((prev) => ({
      ...prev,
      conversationMeta: {
        ...prev.conversationMeta,
        [cid]: {
          ...meta,
          visibleCount: nextVisible,
          hasMore: full.length > nextVisible,
        },
      },
    }));
  },

  /* ---------------- OPTIMISTIC SEND / RETRY ---------------- */
  async sendMessage(
    userId: string,
    payload: SendMessagePayload,
    onUploadProgress?: (percent: number) => void,
  ): Promise<ChatMessage | null> {
    const cid = String(userId);
    if (!cid) return null;

    const clientId =
      payload.clientId ||
      `cid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // E2EE is applied at the store boundary so every composer/send path uses the
    // same device envelope fan-out. Keep the original text only in the local bubble.
    let wirePayload = { ...payload, clientId };
    let localPlaintext = payload.encrypted || payload.e2ee ? "" : (payload.text ?? "");
    const rawAttachment = payload.attachment ?? payload.image ?? null;
    const hasAttachment = Boolean(rawAttachment);
    let preparedMedia: PreparedEncryptedMobileUpload | null = null;

    if (!payload.encrypted && !payload.e2ee && (payload.text || hasAttachment)) {
      const uid = state.activeUserId || (await resolveCurrentUserId());
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});
      if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
        throw new Error(
          mobileE2EEManager.lastError ||
            "End-to-end encryption is not ready on this device. Restore or re-sync keys before sending.",
        );
      }

      let plaintextForEnvelope = payload.text || "";
      if (rawAttachment) {
        preparedMedia = await prepareEncryptedMobileUpload({
          attachment: rawAttachment,
          duration: payload.duration,
          isVoice: payload.isVoice,
          isVideo: payload.isVideo,
          caption: payload.text || "",
        });
        plaintextForEnvelope = preparedMedia.metadataString;
      }
      if (plaintextForEnvelope) {
        const encrypted = await encryptForPeer(cid, plaintextForEnvelope);
        localPlaintext = payload.text || "";
        wirePayload = {
          ...wirePayload,
          text: encrypted.text,
          iv: encrypted.iv,
          keyEnvelopes: encrypted.keyEnvelopes,
          senderDeviceId: encrypted.senderDeviceId,
          keyVersion: encrypted.keyVersion,
          algorithm: encrypted.algorithm,
          encryptionVersion: encrypted.encryptionVersion,
          encrypted: true,
          e2ee: true,
          ...(preparedMedia
            ? {
                attachment: preparedMedia.uploadFile,
                image: undefined,
                encryptedMedia: true,
              }
            : {}),
        };
      }
    }
    const senderId = state.activeUserId || (await resolveCurrentUserId()) || "";
    const existingList = state.conversations[cid] || [];
    const replyTarget = payload.replyTo
      ? existingList.find((m) => sameId(m.id, payload.replyTo))
      : undefined;

    const att = payload.attachment ?? payload.image;
    const localUri =
      att && typeof att === "object" && "uri" in att ? String(att.uri) : undefined;

    const optimistic: ChatMessage = {
      id: `temp-${clientId}`,
      clientId,
      senderId,
      receiverId: cid,
      text: localPlaintext,
      encrypted: Boolean(wirePayload.encrypted ?? wirePayload.e2ee),
      iv: wirePayload.iv ?? null,
      keyEnvelopes: wirePayload.keyEnvelopes ?? [],
      image:
        localUri && !payload.isVoice && !payload.isVideo
          ? { url: localUri }
          : null,
      file: null,
      audio: payload.isVoice
        ? { url: localUri || "", duration: payload.duration ?? 0 }
        : null,
      video: payload.isVideo
        ? { url: localUri || "", duration: payload.duration ?? 0 }
        : null,
      location: null,
      reactions: [],
      parentMessageId: payload.parentMessageId ?? null,
      threadReplyCount: 0,
      threadLastReplyAt: null,
      threadParticipants: [],
      poll: null,
      gift: (payload.gift as any) ?? null,
      messageType:
        payload.messageType ||
        (payload.gift
          ? "gift"
          : payload.sticker
            ? "sticker"
            : payload.isVoice
              ? "audio"
              : payload.isVideo
                ? "video"
                : localUri
                  ? "image"
                  : "text"),
      storyReply: (payload.storyReply as any) ?? null,
      sticker: (payload.sticker as any) ?? null,
      isViewOnce: Boolean(payload.isViewOnce),
      viewOnceViewedBy: [],
      viewOnceExpired: false,
      expiresAt: payload.expiresAt ?? null,
      replyTo: replyTarget
        ? {
            id: String(replyTarget.id),
            senderId: replyTarget.senderId,
            text: replyTarget.text,
            encrypted: replyTarget.encrypted,
          }
        : null,
      isForwarded: false,
      isPinned: false,
      isStarred: false,
      starredBy: [],
      isEdited: false,
      linkPreview: null,
      isDeleted: false,
      status: "sending",
      createdAt: new Date().toISOString(),
      _optimistic: true,
      uploadProgress: 0,
      localPreviewUri: localUri,
      sendError: null,
      _pendingPayload: wirePayload,
    };

    // Optimistic text remains readable on the sending device; the server copy
    // is decrypted on reconciliation below.
    if (wirePayload.encrypted || wirePayload.e2ee) {
      optimistic.decrypted = Boolean(localPlaintext);
      optimistic.decryptFailed = !localPlaintext;
      optimistic.cryptoState = localPlaintext ? "decrypted" : "decrypting";
    }

    const deferOptimisticUntilSent = Boolean(payload.isVoice || payload.isVideo);
    if (!deferOptimisticUntilSent) upsertMessageInChat(cid, optimistic);
    if ((wirePayload.encrypted || wirePayload.e2ee) && localPlaintext && senderId) {
      await setCachedPlaintext(senderId, clientId, localPlaintext);
    }
    let saved: ChatMessage | null;
    try {
      saved = await transmitOptimistic(
        cid,
        clientId,
        wirePayload,
        deferOptimisticUntilSent ? onUploadProgress : undefined,
      );
    } finally {
      await preparedMedia?.cleanup().catch(() => {});
    }
    if (saved && (saved.encrypted || saved.e2ee)) {
      if (localPlaintext || preparedMedia) {
        const savedId = String(saved.id || saved._id || "");
        if (savedId && senderId && localPlaintext) {
          await rekeyCachedPlaintext(senderId, clientId, savedId, localPlaintext);
        }
        const mediaApplied =
          preparedMedia && localUri
            ? applyMobileDecryptedMediaUrl(saved, localUri, preparedMedia.meta)
            : saved;
        const localCopy: Partial<ChatMessage> = {
          ...mediaApplied,
          text: localPlaintext,
          encryptedMediaMeta: preparedMedia?.meta || null,
          decrypted: true,
          decryptFailed: false,
          decryptError: null,
          legacyUndecryptable: false,
          cryptoState: "decrypted",
          _cipher: undefined,
        };
        patchMessageInChat(cid, clientId, localCopy);
        return { ...saved, ...localCopy };
      }
      const decrypted = await decryptDmMessage(saved as any, senderId, cid);
      patchMessageInChat(cid, clientId, decrypted as Partial<ChatMessage>);
      return { ...saved, ...decrypted };
    }
    return saved;
  },

  async retryDecrypt(userId: string, messageId: string): Promise<void> {
    const cid = String(userId);
    const uid = state.activeUserId || (await resolveCurrentUserId());
    if (uid) await mobileE2EEManager.init(uid).catch(() => {});
    const message = (state.conversations[cid] || []).find((m) => sameId(m.id, messageId));
    if (!message) return;
    const decrypted = await decryptDmMessage(
      { ...message, decrypted: false } as any,
      uid,
      cid,
      { force: true },
    );
    patchMessageAcrossChats(messageId, (m) => ({ ...m, ...decrypted }));
    schedulePersist();
  },

  async redecryptFailed(): Promise<void> {
    const uid = state.activeUserId;
    if (!uid) return;
    const failed = Object.entries(state.conversations).flatMap(([cid, list]) =>
      list
        .filter(
          (m) =>
            Boolean(m.decryptFailed) ||
            m.cryptoState === "pending_keys" ||
            m.cryptoState === "decrypting" ||
            (Boolean(m.encrypted || m.e2ee || m.iv || m.keyEnvelopes?.length) &&
              !m.decrypted &&
              !m.isDeleted),
        )
        .map((m) => ({ cid, m })),
    );
    for (const { cid, m } of failed) {
      await messagesStore.retryDecrypt(cid, m.id).catch(() => {});
    }

    const previewNeedsDecrypt = (lm?: MessageView | null): boolean => {
      if (!lm) return false;
      const item = lm as Partial<ChatMessage>;
      return Boolean(
        item.decryptFailed ||
          item.cryptoState === "pending_keys" ||
          item.cryptoState === "decrypting" ||
          ((item.encrypted || item.e2ee) && !item.decrypted),
      );
    };

    // Re-decrypt sidebar lastMessage previews that failed/waited before keys became READY
    if (state.sidebar.some((u) => previewNeedsDecrypt(u.lastMessage))) {
      const updatedSidebar = await Promise.all(
        state.sidebar.map(async (u) => {
          if (!u.lastMessage || !previewNeedsDecrypt(u.lastMessage)) return u;
          const dec = await decryptDmPreview(
            { ...u.lastMessage, decrypted: false } as any,
            u.id,
            uid,
          );
          return dec ? { ...u, lastMessage: dec } : u;
        }),
      );
      setState({ sidebar: updatedSidebar });
    }

    // Re-decrypt open thread replies & parent if present
    const threadGroupId = (
      state.activeThread?.parentMessage as { groupId?: string } | undefined
    )?.groupId;
    if (state.activeThread && !threadGroupId) {
      const th = state.activeThread;
      const decParent = th.parentMessage
        ? await decryptDmMessage(
            { ...th.parentMessage, decrypted: false } as any,
            uid,
            th.chatId,
            { force: true },
          )
        : th.parentMessage;
      const decReplies = await decryptDmList(
        th.replies.map((r) => ({ ...r, decrypted: false })) as any[],
        uid,
        th.chatId,
      );
      setState((prev) =>
        prev.activeThread && prev.activeThread.parentId === th.parentId
          ? {
              ...prev,
              activeThread: {
                ...prev.activeThread,
                parentMessage: decParent,
                replies: decReplies as ChatMessage[],
              },
            }
          : prev,
      );
    }
  },

  async retryMessage(userId: string, clientId: string): Promise<ChatMessage | null> {
    const cid = String(userId);
    const list = state.conversations[cid] || [];
    const target = list.find((m) => m.clientId === clientId);
    if (!target || !target._pendingPayload) return null;

    patchMessageInChat(cid, clientId, {
      status: "sending",
      sendError: null,
      uploadProgress: 0,
    });
    return transmitOptimistic(cid, clientId, target._pendingPayload);
  },

  discardFailedMessage(userId: string, clientId: string): void {
    const cid = String(userId);
    setState((prev) => ({
      ...prev,
      conversations: {
        ...prev.conversations,
        [cid]: (prev.conversations[cid] || []).filter(
          (m) => m.clientId !== clientId,
        ),
      },
    }));
    schedulePersist();
  },

  /* ---------------- EDIT / DELETE / PIN / REACT (OPTIMISTIC + ROLLBACK) ---------------- */
  async editMessage(
    chatId: string,
    messageId: string,
    text: string,
  ): Promise<boolean> {
    const cid = String(chatId);
    const prevList = state.conversations[cid] || [];
    const target = prevList.find((m) => sameId(m.id, messageId));
    if (!target) return false;

    const isTargetEncrypted = Boolean(
      target.encrypted || target.e2ee || target.iv || target.keyEnvelopes?.length,
    );
    const uid = state.activeUserId || (await resolveCurrentUserId());
    const snapshot = { ...target };

    patchMessageAcrossChats(messageId, (m) => ({
      ...m,
      text,
      isEdited: true,
      editedAt: new Date().toISOString(),
      linkPreview: null,
    }));

    try {
      let editBody: string | import("../api/messages.api").EditMessagePayload = text;
      if (isTargetEncrypted) {
        if (uid) await mobileE2EEManager.init(uid).catch(() => {});
        if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
          throw new Error(
            mobileE2EEManager.lastError ||
              "End-to-end encryption keys are not ready on this device.",
          );
        }
        const encrypted = await encryptForPeer(cid, text);
        editBody = {
          text: encrypted.text,
          encrypted: true,
          e2ee: true,
          encryptionVersion: encrypted.encryptionVersion,
          iv: encrypted.iv,
          keyEnvelopes: encrypted.keyEnvelopes,
          senderDeviceId: encrypted.senderDeviceId,
          keyVersion: encrypted.keyVersion,
          algorithm: encrypted.algorithm,
        };
      }

      const updated = await messagesApi.editMessage(messageId, editBody);
      if (isTargetEncrypted && uid) {
        await setCachedPlaintext(uid, messageId, text);
      }
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        text: isTargetEncrypted ? text : (updated.text ?? text),
        ...(isTargetEncrypted
          ? {
              iv: updated.iv ?? (typeof editBody === "object" ? editBody.iv : m.iv),
              keyEnvelopes:
                updated.keyEnvelopes ??
                (typeof editBody === "object" ? editBody.keyEnvelopes : m.keyEnvelopes),
              senderDeviceId:
                updated.senderDeviceId ??
                (typeof editBody === "object" ? editBody.senderDeviceId : m.senderDeviceId),
              keyVersion:
                updated.keyVersion ??
                (typeof editBody === "object" ? editBody.keyVersion : m.keyVersion),
              algorithm:
                updated.algorithm ??
                (typeof editBody === "object" ? editBody.algorithm : m.algorithm),
              decrypted: true,
              decryptFailed: false,
              decryptError: null,
              cryptoState: "decrypted" as const,
            }
          : {}),
        isEdited: updated.isEdited ?? true,
        editedAt: updated.editedAt ?? m.editedAt,
      }));
      return true;
    } catch (err) {
      patchMessageAcrossChats(messageId, () => snapshot);
      throw normalizeMessagesError(err);
    }
  },

  async deleteForMe(chatId: string, messageId: string): Promise<void> {
    const cid = String(chatId);
    const snapshotList = state.conversations[cid] || [];
    patchMessageAcrossChats(messageId, () => null);

    try {
      await messagesApi.deleteForMe(messageId);
    } catch (err) {
      setState((prev) => ({
        ...prev,
        conversations: { ...prev.conversations, [cid]: snapshotList },
      }));
      throw normalizeMessagesError(err);
    }
  },

  async deleteForEveryone(chatId: string, messageId: string): Promise<void> {
    const cid = String(chatId);
    const prevList = state.conversations[cid] || [];
    const snapshot = prevList.find((m) => sameId(m.id, messageId));
    if (!snapshot) return;

    patchMessageAcrossChats(messageId, (m) => ({
      ...m,
      isDeleted: true,
      text: "",
      image: null,
      file: null,
      audio: null,
      video: null,
      poll: null,
      gift: null,
      sticker: null,
      linkPreview: null,
      reactions: [],
      isPinned: false,
    }));

    try {
      await messagesApi.deleteForEveryone(messageId);
    } catch (err) {
      patchMessageAcrossChats(messageId, () => snapshot);
      throw normalizeMessagesError(err);
    }
  },

  async toggleReaction(
    chatId: string,
    messageId: string,
    emoji: string,
    opts?: { allowMultiple?: boolean },
  ): Promise<ToggleReactionResponse | null> {
    const cid = String(chatId);
    const uid = state.activeUserId || (await resolveCurrentUserId()) || "";
    const target = (state.conversations[cid] || []).find((m) =>
      sameId(m.id, messageId),
    );
    const prevReactions = target?.reactions ? [...target.reactions] : [];

    if (uid && target) {
      const nextReactions = applyOptimisticReaction(
        prevReactions,
        uid,
        emoji,
        Boolean(opts?.allowMultiple),
      );
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        reactions: nextReactions,
      }));
    }

    try {
      const res = await messagesApi.toggleReaction(messageId, {
        emoji,
        allowMultiple: opts?.allowMultiple,
      });
      if (Array.isArray(res.reactions)) {
        patchMessageAcrossChats(messageId, (m) => ({
          ...m,
          reactions: res.reactions,
        }));
      }
      return res;
    } catch (err) {
      if (target) {
        patchMessageAcrossChats(messageId, (m) => ({
          ...m,
          reactions: prevReactions,
        }));
      }
      throw normalizeMessagesError(err);
    }
  },

  async togglePin(chatId: string, messageId: string): Promise<TogglePinResponse> {
    const cid = String(chatId);
    const target = (state.conversations[cid] || []).find((m) =>
      sameId(m.id, messageId),
    );
    const prevPinned = Boolean(target?.isPinned);
    const prevPinnedBy = target?.pinnedBy ?? null;
    const prevPinnedAt = target?.pinnedAt ?? null;

    if (target) {
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        isPinned: !prevPinned,
        pinnedBy: !prevPinned ? state.activeUserId : null,
        pinnedAt: !prevPinned ? new Date().toISOString() : null,
      }));
    }

    try {
      const res = await messagesApi.togglePin(messageId);
      patchMessageAcrossChats(messageId, (m) => ({
        ...m,
        isPinned: res.isPinned,
        pinnedBy: res.isPinned ? res.pinnedBy ?? null : null,
      }));
      void messagesStore.fetchPinned(cid);
      return res;
    } catch (err) {
      if (target) {
        patchMessageAcrossChats(messageId, (m) => ({
          ...m,
          isPinned: prevPinned,
          pinnedBy: prevPinnedBy,
          pinnedAt: prevPinnedAt,
        }));
      }
      throw normalizeMessagesError(err);
    }
  },

  async fetchPinned(userId: string): Promise<ChatMessage[]> {
    const cid = String(userId);
    const items = await messagesApi.getPinned(cid);
    const uid = state.activeUserId || (await resolveCurrentUserId());
    if (uid) await mobileE2EEManager.init(uid).catch(() => {});
    const decrypted = await decryptDmList(items, uid, cid);
    const normalized: ChatMessage[] = decrypted.map((m) => ({
      ...m,
      id: String(m.id || m._id || ""),
      status: (m.status as ClientMessageStatus) || "sent",
    }));
    setState((prev) => ({
      ...prev,
      pinnedByChat: { ...prev.pinnedByChat, [cid]: normalized },
    }));
    return normalized;
  },

  /* ---------------- FORWARD & SEARCH ---------------- */
  async forwardMessage(
    messageId: string,
    userIds: string[],
  ): Promise<MessageView[]> {
    const uid = state.activeUserId || (await resolveCurrentUserId());
    let sourceMsg: ChatMessage | undefined;
    for (const list of Object.values(state.conversations)) {
      const found = list.find((m) => sameId(m.id, messageId));
      if (found) {
        sourceMsg = found;
        break;
      }
    }

    const isEncryptedSource = Boolean(
      sourceMsg &&
        (sourceMsg.encrypted ||
          sourceMsg.e2ee ||
          sourceMsg.iv ||
          sourceMsg.keyEnvelopes?.length),
    );

    if (isEncryptedSource && sourceMsg) {
      if (sourceMsg.decryptFailed || !sourceMsg.text) {
        throw new Error("Cannot forward a message that hasn't been decrypted.");
      }
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});
      if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
        throw new Error(
          mobileE2EEManager.lastError ||
            "End-to-end encryption keys are not ready on this device.",
        );
      }

      const ciphertexts = [];
      for (const targetUid of userIds) {
        const enc = await encryptForPeer(String(targetUid), sourceMsg.text);
        ciphertexts.push({
          userId: String(targetUid),
          text: enc.text,
          iv: enc.iv,
          keyEnvelopes: enc.keyEnvelopes,
          senderDeviceId: enc.senderDeviceId,
          keyVersion: enc.keyVersion,
          algorithm: enc.algorithm,
          encryptionVersion: enc.encryptionVersion,
        });
      }

      const sent = await messagesApi.forwardMessage(messageId, {
        userIds,
        ciphertexts,
      });
      if (uid) {
        for (const item of sent) {
          const sentId = String(item.id || item._id || "");
          if (sentId) {
            await setCachedPlaintext(uid, sentId, sourceMsg.text);
          }
        }
      }
      void messagesStore.fetchSidebar({ silent: true });
      return sent;
    }

    const sent = await messagesApi.forwardMessage(messageId, userIds);
    void messagesStore.fetchSidebar({ silent: true });
    return sent;
  },

  async searchMessages(
    userId: string,
    q: string,
    limit?: number,
  ): Promise<SearchMessageResult[]> {
    const cid = String(userId);
    if (chatLockManager.isChatLocked(cid)) {
      const tok = await chatLockManager.requestUnlock(cid);
      if (!tok) return [];
    }
    const clean = q.trim();
    if (clean.length < 2) {
      setState((prev) => ({
        ...prev,
        searchResultsByChat: { ...prev.searchResultsByChat, [cid]: [] },
        searchLoadingByChat: { ...prev.searchLoadingByChat, [cid]: false },
      }));
      return [];
    }

    setState((prev) => ({
      ...prev,
      searchLoadingByChat: { ...prev.searchLoadingByChat, [cid]: true },
    }));
    try {
      const results = await messagesApi.searchMessages(cid, clean, { limit });
      setState((prev) => ({
        ...prev,
        searchResultsByChat: { ...prev.searchResultsByChat, [cid]: results },
        searchLoadingByChat: { ...prev.searchLoadingByChat, [cid]: false },
      }));
      return results;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        searchLoadingByChat: { ...prev.searchLoadingByChat, [cid]: false },
      }));
      throw normalizeMessagesError(err);
    }
  },

  /* ---------------- POLLS ---------------- */
  async createPoll(payload: CreatePollPayload): Promise<ChatMessage | null> {
    const res = await messagesApi.createPoll(payload);
    if (res.message) {
      const chatId = String(
        payload.receiverId ?? payload.targetId ?? res.message.receiverId ?? "",
      );
      const normalized: ChatMessage = {
        ...res.message,
        id: String(res.message.id || res.message._id || ""),
        status: (res.message.status as ClientMessageStatus) || "sent",
      };
      if (chatId) {
        upsertMessageInChat(chatId, normalized);
      }
      return normalized;
    }
    return null;
  },

  async votePoll(
    chatId: string,
    messageId: string,
    optionIds: string | string[],
  ): Promise<PollActionResponse> {
    const cid = String(chatId);
    const uid = state.activeUserId || (await resolveCurrentUserId()) || "";
    const normalizedIds = Array.isArray(optionIds) ? optionIds : [optionIds];
    const target = (state.conversations[cid] || []).find((m) =>
      sameId(m.id, messageId),
    );
    const prevPoll = target?.poll
      ? (JSON.parse(JSON.stringify(target.poll)) as PollData)
      : null;

    if (prevPoll && uid) {
      const optimisticPoll = applyOptimisticPollVote(prevPoll, uid, normalizedIds);
      patchMessageAcrossChats(messageId, (m) => ({ ...m, poll: optimisticPoll }));
    }

    try {
      const res = await messagesApi.castVote(messageId, normalizedIds);
      if (res.poll) {
        patchMessageAcrossChats(messageId, (m) => ({ ...m, poll: res.poll }));
      }
      return res;
    } catch (err) {
      if (prevPoll) {
        patchMessageAcrossChats(messageId, (m) => ({ ...m, poll: prevPoll }));
      }
      throw normalizeMessagesError(err);
    }
  },

  async closePoll(messageId: string): Promise<PollActionResponse> {
    const res = await messagesApi.closePoll(messageId);
    if (res.poll) {
      patchMessageAcrossChats(messageId, (m) => ({ ...m, poll: res.poll }));
    }
    return res;
  },

  /* ---------------- THREADS ---------------- */
  async openThread(chatId: string, parentMessage: MessageView): Promise<ThreadResponse> {
    const parentId = String(parentMessage.id || parentMessage._id || "");
    setState({
      activeThread: {
        parentId,
        chatId: String(chatId),
        parentMessage,
        replies: [],
        totalReplies: parentMessage.threadReplyCount || 0,
        page: 1,
        limit: 50,
        totalPages: 1,
        loading: true,
        sending: false,
      },
    });

    try {
      const data = await messagesApi.getThread(parentId, { page: 1, limit: 50 });
      const uid = state.activeUserId || (await resolveCurrentUserId());
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});

      const decParent = !data.isGroup && data.parentMessage
        ? await decryptDmMessage(data.parentMessage, uid, chatId)
        : data.parentMessage || parentMessage;
      const decReplies = !data.isGroup
        ? await decryptDmList(data.replies || [], uid, chatId)
        : data.replies || [];

      setState((prev) => {
        if (!prev.activeThread || prev.activeThread.parentId !== parentId) {
          return prev;
        }
        return {
          ...prev,
          activeThread: {
            ...prev.activeThread,
            parentMessage: decParent,
            replies: decReplies.map((r) => ({
              ...r,
              id: String(r.id || r._id || ""),
              status: (r.status as ClientMessageStatus) || "sent",
            })),
            totalReplies: data.totalReplies ?? data.replies?.length ?? 0,
            page: data.page ?? 1,
            limit: data.limit ?? 50,
            totalPages: data.totalPages ?? 1,
            loading: false,
            error: undefined,
          },
        };
      });
      return { ...data, parentMessage: decParent, replies: decReplies };
    } catch (err) {
      const normalized = normalizeMessagesError(err);
      setState((prev) =>
        prev.activeThread && prev.activeThread.parentId === parentId
          ? {
              ...prev,
              activeThread: {
                ...prev.activeThread,
                loading: false,
                error: normalized.message,
              },
            }
          : prev,
      );
      throw normalized;
    }
  },

  closeThread() {
    setState({ activeThread: null });
  },

  async sendThreadReply(
    parentMessageId: string,
    payload: string | SendThreadReplyPayload,
  ) {
    const parentId = String(parentMessageId);
    setState((prev) =>
      prev.activeThread && prev.activeThread.parentId === parentId
        ? { ...prev, activeThread: { ...prev.activeThread, sending: true } }
        : prev,
    );

    try {
      let wirePayload: SendThreadReplyPayload =
        typeof payload === "string" ? { text: payload } : { ...payload };
      const peerId = state.activeThread?.chatId;
      const uid = state.activeUserId || (await resolveCurrentUserId());
      let localPlaintext =
        wirePayload.encrypted || wirePayload.e2ee ? "" : (wirePayload.text ?? "");

      if (
        !wirePayload.isGroup &&
        !wirePayload.groupId &&
        peerId &&
        wirePayload.text &&
        !wirePayload.encrypted &&
        !wirePayload.e2ee
      ) {
        if (uid) await mobileE2EEManager.init(uid).catch(() => {});
        if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
          throw new Error(
            mobileE2EEManager.lastError ||
              "End-to-end encryption keys are not ready on this device.",
          );
        }
        const encrypted = await encryptForPeer(peerId, wirePayload.text);
        localPlaintext = wirePayload.text;
        wirePayload = {
          ...wirePayload,
          text: encrypted.text,
          encrypted: true,
          e2ee: true,
          encryptionVersion: encrypted.encryptionVersion,
          iv: encrypted.iv,
          keyEnvelopes: encrypted.keyEnvelopes,
          senderDeviceId: encrypted.senderDeviceId,
          keyVersion: encrypted.keyVersion,
          algorithm: encrypted.algorithm,
        };
      }

      const clientId =
        wirePayload.clientId ||
        `th-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      wirePayload.clientId = clientId;
      if ((wirePayload.encrypted || wirePayload.e2ee) && localPlaintext && uid) {
        await setCachedPlaintext(uid, clientId, localPlaintext);
      }

      const res = await messagesApi.sendThreadReply(parentId, wirePayload);
      const replyObj = res.reply ?? res;
      const replyId = String(replyObj.id || replyObj._id || "");
      if ((replyObj.encrypted || replyObj.e2ee) && localPlaintext && uid && replyId) {
        await rekeyCachedPlaintext(uid, clientId, replyId, localPlaintext);
      }
      const normalizedReply: ChatMessage = {
        ...replyObj,
        id: replyId,
        status: (replyObj.status as ClientMessageStatus) || "sent",
        ...(localPlaintext && (replyObj.encrypted || replyObj.e2ee)
          ? {
              text: localPlaintext,
              decrypted: true,
              decryptFailed: false,
              decryptError: null,
              cryptoState: "decrypted" as const,
            }
          : {}),
      };

      setState((prev) => {
        if (!prev.activeThread || prev.activeThread.parentId !== parentId) {
          return prev;
        }
        const exists = prev.activeThread.replies.some((r) =>
          sameId(r.id, normalizedReply.id),
        );
        const nextCount =
          res.parentMessage?.threadReplyCount ??
          prev.activeThread.totalReplies + (exists ? 0 : 1);
        return {
          ...prev,
          activeThread: {
            ...prev.activeThread,
            sending: false,
            replies: exists
              ? prev.activeThread.replies
              : [...prev.activeThread.replies, normalizedReply],
            totalReplies: nextCount,
          },
        };
      });

      patchMessageAcrossChats(parentId, (m) => ({
        ...m,
        threadReplyCount:
          res.parentMessage?.threadReplyCount ?? (m.threadReplyCount || 0) + 1,
        threadLastReplyAt:
          res.parentMessage?.threadLastReplyAt ?? new Date().toISOString(),
      }));

      return normalizedReply;
    } catch (err) {
      setState((prev) =>
        prev.activeThread && prev.activeThread.parentId === parentId
          ? { ...prev, activeThread: { ...prev.activeThread, sending: false } }
          : prev,
      );
      throw normalizeMessagesError(err);
    }
  },

  /* ---------------- VIEW-ONCE ---------------- */
  async openViewOnce(chatId: string, messageId: string): Promise<void> {
    const cid = String(chatId);
    const mid = String(messageId);
    const target = (state.conversations[cid] || []).find((m) => sameId(m.id, mid));
    if (!target || target.viewOnceExpired || viewOnceInFlight.has(mid)) {
      return;
    }

    viewOnceInFlight.add(mid);
    try {
      await messagesApi.markViewOnceOpened(mid);
      patchMessageAcrossChats(mid, (m) => ({
        ...m,
        viewOnceExpired: true,
        image: null,
        video: null,
        file: null,
        audio: null,
      }));
      schedulePersist();
    } finally {
      viewOnceInFlight.delete(mid);
    }
  },

  /* ---------------- DISAPPEARING / ARCHIVE / REPORT ---------------- */
  async fetchDisappearing(userId: string): Promise<DisappearingSeconds> {
    const cid = String(userId);
    const res = await messagesApi.getDisappearing(cid);
    setState((prev) => ({
      ...prev,
      disappearingByChat: { ...prev.disappearingByChat, [cid]: res.seconds },
    }));
    schedulePersist();
    return res.seconds;
  },

  async setDisappearing(
    userId: string,
    seconds: DisappearingSeconds,
  ): Promise<DisappearingSeconds> {
    const cid = String(userId);
    const previous = state.disappearingByChat[cid] ?? 0;
    setState((prev) => ({
      ...prev,
      disappearingByChat: { ...prev.disappearingByChat, [cid]: seconds },
    }));

    try {
      const res = await messagesApi.setDisappearing(cid, seconds);
      setState((prev) => ({
        ...prev,
        disappearingByChat: { ...prev.disappearingByChat, [cid]: res.seconds },
      }));
      schedulePersist();
      return res.seconds;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        disappearingByChat: { ...prev.disappearingByChat, [cid]: previous },
      }));
      throw normalizeMessagesError(err);
    }
  },

  async setArchive(userId: string, archived: boolean): Promise<ArchiveChatResponse> {
    const cid = String(userId);
    const prevSidebar = state.sidebar;
    setState((prev) => ({
      ...prev,
      sidebar: prev.sidebar.map((u) =>
        sameId(u.id, cid) ? { ...u, isArchived: Boolean(archived) } : u,
      ),
    }));

    try {
      const res = await messagesApi.setArchive(cid, archived);
      schedulePersist();
      return res;
    } catch (err) {
      setState({ sidebar: prevSidebar });
      throw normalizeMessagesError(err);
    }
  },

  async reportUser(
    userId: string,
    payload: ReportUserPayload,
  ): Promise<ReportUserResult> {
    return messagesApi.reportUser(userId, payload);
  },

  /* ---------------- SCHEDULED (DM `/messages/schedule*` parity with web) ---------------- */
  async fetchScheduled(userId?: string): Promise<ScheduledMessageRecord[]> {
    setState({ loadingScheduled: true });
    try {
      const list = await messagesApi.getScheduled(userId ? { to: userId } : undefined);
      const uid = state.activeUserId || (await resolveCurrentUserId());
      const decrypted = await Promise.all(
        list.map((item) => decryptScheduledDmRecord(item, uid)),
      );
      setState({ scheduled: decrypted, scheduledLoaded: true, loadingScheduled: false });
      return decrypted;
    } catch (err) {
      setState({ loadingScheduled: false });
      throw normalizeMessagesError(err);
    }
  },

  async scheduleMessage(
    userId: string,
    payload: ScheduleMessagePayload,
  ): Promise<ScheduledMessageRecord> {
    const cid = String(userId);
    const clientRequestId =
      payload.clientRequestId ||
      `sched-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const cleanText = payload.text?.trim() ?? "";
    let wirePayload: ScheduleMessagePayload = {
      ...payload,
      ...(cleanText ? { text: cleanText } : {}),
      timezone: payload.timezone || resolveLocalTimezone(),
      clientRequestId,
    };

    const uid = state.activeUserId || (await resolveCurrentUserId());
    if (!payload.encrypted && !payload.e2ee && cleanText) {
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});
      if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
        throw new Error(
          mobileE2EEManager.lastError ||
            "End-to-end encryption is not ready on this device. Restore or re-sync keys before scheduling.",
        );
      }
      const encrypted = await encryptForPeer(cid, cleanText);
      wirePayload = {
        ...wirePayload,
        text: encrypted.text,
        iv: encrypted.iv,
        keyEnvelopes: encrypted.keyEnvelopes,
        senderDeviceId: encrypted.senderDeviceId,
        keyVersion: encrypted.keyVersion,
        algorithm: encrypted.algorithm,
        encryptionVersion: encrypted.encryptionVersion,
        encrypted: true,
        e2ee: true,
      };
    }

    const created = await messagesApi.scheduleMessage(cid, wirePayload);
    const createdId = String(created._id || created.id || "");
    if ((wirePayload.encrypted || wirePayload.e2ee) && cleanText && uid && createdId) {
      await setCachedPlaintext(uid, createdId, cleanText);
    }
    const localRecord: ScheduledMessageRecord = {
      ...created,
      ...(cleanText ? { text: cleanText, decrypted: true } : {}),
    };
    setState((prev) => {
      if (prev.scheduled.some((s) => sameId(s._id || s.id, createdId))) return prev;
      return { ...prev, scheduled: [...prev.scheduled, localRecord] };
    });
    return localRecord;
  },

  async updateScheduled(
    scheduleId: string,
    patch: UpdateScheduledPayload,
  ): Promise<ScheduledMessageRecord> {
    const prevScheduled = state.scheduled;
    const existing = prevScheduled.find((s) => sameId(s._id || s.id, scheduleId));
    const uid = state.activeUserId || (await resolveCurrentUserId());
    let wirePatch: UpdateScheduledPayload = { ...patch };

    if (
      patch.text !== undefined &&
      !patch.encrypted &&
      !patch.e2ee &&
      existing &&
      existing.messageType !== "group" &&
      !existing.groupId &&
      existing.receiverId
    ) {
      const cleanText = patch.text.trim();
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});
      const wantsE2ee =
        Boolean(existing.e2ee || existing.encrypted) ||
        mobileE2EEManager.status === E2EE_STATUS.READY;
      if (wantsE2ee) {
        if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
          throw new Error(
            mobileE2EEManager.lastError ||
              "End-to-end encryption is not ready on this device.",
          );
        }
        const encrypted = await encryptForPeer(String(existing.receiverId), cleanText);
        wirePatch = {
          ...wirePatch,
          text: encrypted.text,
          iv: encrypted.iv,
          keyEnvelopes: encrypted.keyEnvelopes,
          senderDeviceId: encrypted.senderDeviceId,
          keyVersion: encrypted.keyVersion,
          algorithm: encrypted.algorithm,
          encryptionVersion: encrypted.encryptionVersion,
          encrypted: true,
          e2ee: true,
        };
      }
    }

    setState((prev) => ({
      ...prev,
      scheduled: prev.scheduled.map((s) =>
        sameId(s._id || s.id, scheduleId)
          ? {
              ...s,
              ...(patch.text !== undefined ? { text: patch.text } : {}),
              ...(patch.scheduledFor ? { scheduledFor: patch.scheduledFor } : {}),
            }
          : s,
      ),
    }));

    try {
      const updated = await messagesApi.updateScheduled(scheduleId, wirePatch);
      if ((wirePatch.encrypted || wirePatch.e2ee) && patch.text !== undefined && uid) {
        await setCachedPlaintext(uid, String(scheduleId), patch.text.trim());
      }
      const localUpdated: ScheduledMessageRecord = {
        ...updated,
        ...(patch.text !== undefined ? { text: patch.text, decrypted: true } : {}),
      };
      setState((prev) => ({
        ...prev,
        scheduled: prev.scheduled.map((s) =>
          sameId(s._id || s.id, scheduleId) ? localUpdated : s,
        ),
      }));
      return localUpdated;
    } catch (err) {
      setState({ scheduled: prevScheduled });
      throw normalizeMessagesError(err);
    }
  },

  async cancelScheduled(scheduleId: string): Promise<void> {
    const prevScheduled = state.scheduled;
    setState((prev) => ({
      ...prev,
      scheduled: prev.scheduled.filter((s) => !sameId(s._id || s.id, scheduleId)),
    }));

    try {
      await messagesApi.cancelScheduled(scheduleId);
    } catch (err) {
      setState({ scheduled: prevScheduled });
      throw normalizeMessagesError(err);
    }
  },

  async sendScheduledNow(scheduleId: string): Promise<void> {
    await messagesApi.sendScheduledNow(scheduleId);
    setState((prev) => ({
      ...prev,
      scheduled: prev.scheduled.filter((s) => !sameId(s._id || s.id, scheduleId)),
    }));
  },

  /* ---------------- TYPING ---------------- */
  emitTyping(toUserId: string, isTyping: boolean) {
    if (isTyping && privacyStore.getState().privacy?.typingIndicator === false) {
      return;
    }
    notificationSocket.emitTyping(toUserId, isTyping);
  },

  purgeLockedConversations(chatIds: string[]) {
    const targets = new Set((chatIds || []).map(String).filter(Boolean));
    if (targets.size === 0) return;
    let changed = false;
    const nextConvs = { ...state.conversations };
    for (const cid of targets) {
      if (nextConvs[cid]) {
        delete nextConvs[cid];
        changed = true;
      }
    }
    if (changed) {
      setState({ conversations: nextConvs });
    }
  },

  /** Exposed strictly for unit test deterministic cache/timer checks */
  _teardownForTests() {
    stopDeviceHeartbeat();
    clearAllTypingTimers();
    if (disappearingInterval) {
      clearInterval(disappearingInterval);
      disappearingInterval = null;
    }
    socketUnsubscribe?.();
    tokenUnsubscribe?.();
    authUnsubscribe?.();
    e2eeUnsubscribe?.();
    appStateSub?.remove?.();
    socketUnsubscribe = null;
    tokenUnsubscribe = null;
    authUnsubscribe = null;
    e2eeUnsubscribe = null;
    appStateSub = null;
    lifecycleInitialized = false;
  },
};

function patchMessageInChat(
  chatId: string,
  clientId: string,
  patch: Partial<ChatMessage>,
) {
  setState((prev) => ({
    ...prev,
    conversations: {
      ...prev.conversations,
      [chatId]: (prev.conversations[chatId] || []).map((m) =>
        m.clientId === clientId ? { ...m, ...patch } : m,
      ),
    },
  }));
}

async function transmitOptimistic(
  chatId: string,
  clientId: string,
  payload: SendMessagePayload,
  onUploadProgress?: (percent: number) => void,
): Promise<ChatMessage | null> {
  try {
    const saved = await messagesApi.sendMessage(chatId, payload, {
      onProgress: (percent) => {
        patchMessageInChat(chatId, clientId, { uploadProgress: percent });
        onUploadProgress?.(percent);
      },
    });
    const reconciled: ChatMessage = {
      ...saved,
      id: String(saved.id || saved._id || ""),
      clientId: saved.clientId || clientId,
      status: (saved.status as ClientMessageStatus) || "sent",
      _optimistic: false,
      uploadProgress: undefined,
      sendError: null,
      _pendingPayload: undefined,
    };
    upsertMessageInChat(chatId, reconciled);
    return reconciled;
  } catch (err) {
    const normalized = normalizeMessagesError(err);
    patchMessageInChat(chatId, clientId, {
      status: "failed",
      sendError: normalized.message,
      uploadProgress: undefined,
      _optimistic: true,
    });
    throw normalized;
  }
}

export default messagesStore;
