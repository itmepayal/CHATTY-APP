import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  type AcceptContactRequestResult,
  type AddContactResult,
  type BulkAddContactsResult,
  type CancelContactRequestResult,
  type ChatListItem,
  type ContactRelationship,
  type ContactRequestHistoryItem,
  type ContactRequestStatus,
  type ContactRequestsResponse,
  type ContactUser,
  ContactsApiError,
  type PublicUserProfile,
  type RejectContactRequestResult,
  type RemoveContactResult,
  type SendContactRequestResult,
  type UpdateNicknameResult,
  contactsApi,
  normalizeContactsError,
} from "../api/contacts.api";
import { notificationSocket } from "../realtime/notificationSocket";
import { authState } from "../storage/authState";
import { tokenStorage } from "../storage/tokenStorage";

const CACHE_KEY_PREFIX = "chatty.contacts.cache.v1.";
const HISTORY_PAGE_LIMIT = 20;

export type EnrichedChatListItem = ChatListItem & {
  nickname: string | null;
  isOnline: boolean;
};

export type ContactDetailEntry = {
  contact: ContactUser | null;
  profile: PublicUserProfile | null;
  mutualContacts: ContactUser[];
  isContact: boolean;
  loading: boolean;
  error?: string;
  fetchedAt: number;
};

export type ContactsStoreState = {
  activeUserId: string | null;
  chats: ChatListItem[];
  totalContacts: number;
  contactsCount: number;
  contactsCountLoaded: boolean;
  loadingCount: boolean;
  countError?: string;
  contacts: ContactUser[];
  contactsPage: number;
  contactsTotal: number;
  contactsHasMore: boolean;
  loadingMoreContacts: boolean;
  contactsLoaded: boolean;
  incomingRequests: ContactRequestsResponse["incoming"];
  outgoingRequests: ContactRequestsResponse["outgoing"];
  requestsLoaded: boolean;
  historyItems: ContactRequestHistoryItem[];
  historyTotal: number;
  historyPage: number;
  historyTotalPages: number;
  historyHasMore: boolean;
  historyLoaded: boolean;
  historyStatusFilter?: Exclude<ContactRequestStatus, "pending">;
  contactDetails: Record<string, ContactDetailEntry>;
  onlineUserIds: Record<string, boolean>;
  loadingChats: boolean;
  refreshingChats: boolean;
  loadingContacts: boolean;
  loadingRequests: boolean;
  refreshingRequests: boolean;
  loadingHistory: boolean;
  refreshingHistory: boolean;
  loadingMoreHistory: boolean;
  chatsLoaded: boolean;
  offline: boolean;
  chatsError?: string;
  contactsError?: string;
  requestsError?: string;
  historyError?: string;
  pendingMutations: Record<string, boolean>;
};

const createInitialState = (activeUserId: string | null = null): ContactsStoreState => ({
  activeUserId,
  chats: [],
  totalContacts: 0,
  contactsCount: 0,
  contactsCountLoaded: false,
  loadingCount: false,
  countError: undefined,
  contacts: [],
  contactsPage: 1,
  contactsTotal: 0,
  contactsHasMore: false,
  loadingMoreContacts: false,
  contactsLoaded: false,
  incomingRequests: [],
  outgoingRequests: [],
  requestsLoaded: false,
  historyItems: [],
  historyTotal: 0,
  historyPage: 1,
  historyTotalPages: 0,
  historyHasMore: false,
  historyLoaded: false,
  historyStatusFilter: undefined,
  contactDetails: {},
  onlineUserIds: {},
  loadingChats: false,
  refreshingChats: false,
  loadingContacts: false,
  loadingRequests: false,
  refreshingRequests: false,
  loadingHistory: false,
  refreshingHistory: false,
  loadingMoreHistory: false,
  chatsLoaded: false,
  offline: false,
  chatsError: undefined,
  contactsError: undefined,
  requestsError: undefined,
  historyError: undefined,
  pendingMutations: {},
});

let state: ContactsStoreState = createInitialState(null);
const listeners = new Set<() => void>();

let chatsSeq = 0;
let contactsSeq = 0;
let countSeq = 0;
let requestsSeq = 0;
let historySeq = 0;
const contactDetailSeq = new Map<string, number>();

let inFlightChats: Promise<ChatListItem[]> | null = null;
let inFlightContacts: Promise<ContactUser[]> | null = null;
let inFlightCount: Promise<number> | null = null;
let inFlightRequests: Promise<ContactRequestsResponse> | null = null;
let inFlightHistory: Promise<ContactRequestHistoryItem[]> | null = null;
const inFlightDetails = new Map<string, Promise<ContactDetailEntry>>();
let activeContactsSearch = "";

let socketUnsubscribe: (() => void) | null = null;
let authUnsubscribe: (() => void) | null = null;
let tokenUnsubscribe: (() => void) | null = null;

function decodeBase64UrlUtf8(input: string): string | null {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  if (typeof atob === "function") {
    return atob(padded);
  }
  const nodeBuffer = (globalThis as { Buffer?: any }).Buffer;
  if (nodeBuffer) {
    return nodeBuffer.from(padded, "base64").toString("utf8");
  }
  return null;
}

export function decodeUserIdFromToken(token: string | null | undefined): string | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const json = decodeBase64UrlUtf8(parts[1]);
    if (!json) return null;
    const payload = JSON.parse(json);
    const raw = payload?.userId ?? payload?.sub ?? payload?.id ?? payload?._id;
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

const emit = () => {
  for (const listener of listeners) {
    try {
      listener();
    } catch {}
  }
};

const setState = (
  updater:
    | Partial<ContactsStoreState>
    | ((prev: ContactsStoreState) => ContactsStoreState),
) => {
  state =
    typeof updater === "function" ? updater(state) : { ...state, ...updater };
  emit();
};

const isOfflineError = (err: ContactsApiError): boolean =>
  err.code === "NETWORK_ERROR" || err.code === "TIMEOUT" || err.status === 0;

function getCacheKey(userId: string | null): string | null {
  if (!userId) return null;
  return `${CACHE_KEY_PREFIX}${userId}`;
}

async function saveUserCache(targetUserId: string | null): Promise<void> {
  const key = getCacheKey(targetUserId);
  if (!key || state.activeUserId !== targetUserId) return;
  try {
    const payload = {
      chats: state.chats,
      totalContacts: state.totalContacts,
      contactsCount: state.contactsCount,
      contacts: state.contacts,
      incomingRequests: state.incomingRequests,
      outgoingRequests: state.outgoingRequests,
    };
    await AsyncStorage.setItem(key, JSON.stringify(payload));
  } catch {}
}

async function loadUserCache(targetUserId: string): Promise<void> {
  const key = getCacheKey(targetUserId);
  if (!key) return;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw || state.activeUserId !== targetUserId) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return;
    setState((prev) => {
      if (prev.activeUserId !== targetUserId) return prev;
      return {
        ...prev,
        chats: prev.chatsLoaded ? prev.chats : Array.isArray(parsed.chats) ? parsed.chats : prev.chats,
        totalContacts: prev.chatsLoaded
          ? prev.totalContacts
          : typeof parsed.totalContacts === "number"
            ? parsed.totalContacts
            : prev.totalContacts,
        contactsCount: prev.contactsCountLoaded
          ? prev.contactsCount
          : typeof parsed.contactsCount === "number"
            ? parsed.contactsCount
            : prev.contactsCount,
        contacts: prev.contactsLoaded
          ? prev.contacts
          : Array.isArray(parsed.contacts)
            ? parsed.contacts
            : prev.contacts,
        incomingRequests: prev.requestsLoaded
          ? prev.incomingRequests
          : Array.isArray(parsed.incomingRequests)
            ? parsed.incomingRequests
            : prev.incomingRequests,
        outgoingRequests: prev.requestsLoaded
          ? prev.outgoingRequests
          : Array.isArray(parsed.outgoingRequests)
            ? parsed.outgoingRequests
            : prev.outgoingRequests,
      };
    });
  } catch {}
}

async function clearUserCache(targetUserId: string | null): Promise<void> {
  const key = getCacheKey(targetUserId);
  if (!key) return;
  try {
    await AsyncStorage.removeItem(key);
  } catch {}
}

async function ensureActiveUserScope(): Promise<string | null> {
  const token = await tokenStorage.get().catch(() => null);
  const decoded = decodeUserIdFromToken(token);
  if (decoded && decoded !== state.activeUserId) {
    await contactsStore.switchUser(decoded);
  }
  return state.activeUserId;
}

const setPendingMutation = (key: string, value: boolean) => {
  setState((prev) => {
    const next = { ...prev.pendingMutations };
    if (value) next[key] = true;
    else delete next[key];
    return { ...prev, pendingMutations: next };
  });
};

const attachRealtimeListeners = () => {
  if (socketUnsubscribe) return;
  socketUnsubscribe = notificationSocket.subscribe({
    onConnected() {
      if (state.chatsLoaded) void contactsStore.fetchChats({ refresh: true });
      if (state.contactsLoaded) void contactsStore.fetchContacts({ refresh: true });
      if (state.contactsCountLoaded) void contactsStore.fetchContactsCount({ refresh: true });
      if (state.requestsLoaded) void contactsStore.fetchRequests({ refresh: true });
    },
    onOnlineUsers({ online }) {
      const next: Record<string, boolean> = {};
      for (const id of online) {
        if (id) next[id] = true;
      }
      setState({ onlineUserIds: next });
    },
    onPresenceUpdated({ userId, isOnline, lastSeen }) {
      if (!userId) return;
      setState((prev) => {
        const nextOnline = { ...prev.onlineUserIds };
        if (isOnline) nextOnline[userId] = true;
        else delete nextOnline[userId];

        const nextDetails = { ...prev.contactDetails };
        const entry = nextDetails[userId];
        if (entry) {
          nextDetails[userId] = {
            ...entry,
            contact: entry.contact
              ? { ...entry.contact, isOnline, ...(lastSeen !== undefined ? { lastSeen } : {}) }
              : entry.contact,
            profile: entry.profile
              ? { ...entry.profile, ...(lastSeen !== undefined ? { lastSeen } : {}) }
              : entry.profile,
          };
        }

        return {
          ...prev,
          onlineUserIds: nextOnline,
          contactDetails: nextDetails,
        };
      });
    },
    onUserProfileUpdated({ userId }) {
      if (!userId) return;
      if (state.chatsLoaded) void contactsStore.fetchChats({ refresh: true });
      if (state.contactsLoaded) void contactsStore.fetchContacts({ refresh: true });
      if (state.contactDetails[userId]) {
        void contactsStore.fetchContactDetail(userId, { refresh: true });
      }
    },
    onContactAdded({ contactId, nickname }) {
      if (contactId && nickname !== undefined) {
        setState((prev) => ({
          ...prev,
          contacts: prev.contacts.map((c) =>
            c.id === contactId ? { ...c, nickname: nickname ?? null } : c,
          ),
        }));
      }
      void contactsStore.fetchChats({ refresh: true });
      void contactsStore.fetchContacts({ refresh: true });
      void contactsStore.fetchContactsCount({ refresh: true });
      if (contactId && state.contactDetails[contactId]) {
        void contactsStore.fetchContactDetail(contactId, { refresh: true });
      }
    },
    onContactRemoved({ contactId }) {
      if (!contactId) return;
      contactsStore.purgeRelationshipCache(contactId, { isBlockedByMe: false });
      void contactsStore.fetchChats({ refresh: true });
      void contactsStore.fetchContactsCount({ refresh: true });
    },
    onContactUpdated({ contactId, nickname }) {
      if (!contactId) return;
      const cleanNick = typeof nickname === "string" && nickname.trim() ? nickname.trim() : null;
      setState((prev) => {
        const nextDetails = { ...prev.contactDetails };
        const existing = nextDetails[contactId];
        if (existing?.contact) {
          nextDetails[contactId] = {
            ...existing,
            contact: { ...existing.contact, nickname: cleanNick },
          };
        }
        return {
          ...prev,
          contacts: prev.contacts.map((c) =>
            c.id === contactId ? { ...c, nickname: cleanNick } : c,
          ),
          contactDetails: nextDetails,
        };
      });
      void saveUserCache(state.activeUserId);
    },
    onContactsBulkAdded() {
      void contactsStore.fetchChats({ refresh: true });
      void contactsStore.fetchContacts({ refresh: true });
      void contactsStore.fetchContactsCount({ refresh: true });
    },
    onContactBlocked({ userId }) {
      if (!userId) return;
      contactsStore.purgeRelationshipCache(userId, { isBlockedByMe: true });
      void contactsStore.fetchContactsCount({ refresh: true });
    },
    onRelationshipInvalidated({ userId }) {
      if (!userId) return;
      contactsStore.purgeRelationshipCache(userId, { isBlockedByMe: false });
      void contactsStore.fetchContactsCount({ refresh: true });
    },
    onRelationsUpdated({ blockedUsers }) {
      if (!Array.isArray(blockedUsers)) return;
      for (const uid of blockedUsers) {
        contactsStore.purgeRelationshipCache(uid, { isBlockedByMe: true });
      }
    },
    onContactUnblocked({ userId }) {
      if (!userId) return;
      if (state.contactDetails[userId]) {
        void contactsStore.fetchContactDetail(userId, { refresh: true });
      }
    },
    onContactRequestReceived(payload) {
      const reqId = String(payload?.requestId ?? payload?.id ?? payload?._id ?? "").trim();
      const senderRaw = payload?.sender;
      const senderId = String(senderRaw?._id ?? senderRaw?.id ?? "").trim();
      if (reqId && senderId) {
        setState((prev) => {
          if (prev.incomingRequests.some((r) => r.requestId === reqId)) return prev;
          const nextItem = {
            id: reqId,
            _id: reqId,
            requestId: reqId,
            sender: {
              id: senderId,
              _id: senderId,
              fullName: String(senderRaw?.fullName ?? "Unknown User"),
              username: String(senderRaw?.username ?? ""),
              avatar:
                typeof senderRaw?.avatar === "string"
                  ? { url: senderRaw.avatar }
                  : senderRaw?.avatar ?? null,
              bio: typeof senderRaw?.bio === "string" ? senderRaw.bio : undefined,
            },
            note: typeof payload?.note === "string" ? payload.note : "",
            mutualCount: typeof payload?.mutualCount === "number" ? payload.mutualCount : 0,
            createdAt: typeof payload?.createdAt === "string" ? payload.createdAt : new Date().toISOString(),
          };
          return {
            ...prev,
            incomingRequests: [nextItem, ...prev.incomingRequests],
          };
        });
      }
      void contactsStore.fetchRequests({ refresh: true });
    },
    onContactRequestSent() {
      void contactsStore.fetchRequests({ refresh: true });
    },
    onContactRequestAccepted({ requestId, acceptedBy }) {
      setState((prev) => ({
        ...prev,
        outgoingRequests: prev.outgoingRequests.filter((r) => r.requestId !== requestId),
      }));
      void contactsStore.fetchRequests({ refresh: true });
      void contactsStore.fetchChats({ refresh: true });
      void contactsStore.fetchContacts({ refresh: true });
      if (state.historyLoaded) {
        void contactsStore.fetchRequestHistory({ page: 1, refresh: true });
      }
      if (acceptedBy && state.contactDetails[acceptedBy]) {
        void contactsStore.fetchContactDetail(acceptedBy, { refresh: true });
      }
    },
    onContactRequestRejected({ requestId, rejectedBy }) {
      setState((prev) => ({
        ...prev,
        outgoingRequests: prev.outgoingRequests.filter((r) => r.requestId !== requestId),
      }));
      void contactsStore.fetchRequests({ refresh: true });
      if (state.historyLoaded) {
        void contactsStore.fetchRequestHistory({ page: 1, refresh: true });
      }
      if (rejectedBy && state.contactDetails[rejectedBy]) {
        void contactsStore.fetchContactDetail(rejectedBy, { refresh: true });
      }
    },
    onContactRequestCancelled({ requestId, cancelledBy }) {
      setState((prev) => ({
        ...prev,
        incomingRequests: prev.incomingRequests.filter((r) => r.requestId !== requestId),
      }));
      void contactsStore.fetchRequests({ refresh: true });
      if (state.historyLoaded) {
        void contactsStore.fetchRequestHistory({ page: 1, refresh: true });
      }
      if (cancelledBy && state.contactDetails[cancelledBy]) {
        void contactsStore.fetchContactDetail(cancelledBy, { refresh: true });
      }
    },
    onNewMessage(msg) {
      const senderId = String(msg?.senderId ?? "").trim();
      const receiverId = String(msg?.receiverId ?? "").trim();
      const peerId = senderId === state.activeUserId ? receiverId : senderId;
      if (!peerId) return;
      const msgId = String(msg?.id ?? msg?._id ?? "").trim();
      const existsInChats = state.chats.some((c) => c.user.id === peerId);
      if (existsInChats) {
        setState((prev) => {
          const updated = prev.chats.map((c) => {
            if (c.user.id !== peerId) return c;
            const prevMsgId = String(c.lastMessage?.id ?? (c.lastMessage as any)?._id ?? "").trim();
            if (msgId && prevMsgId && msgId === prevMsgId) {
              return c;
            }
            const isIncoming = senderId === peerId;
            return {
              ...c,
              lastMessage: msg,
              unread: isIncoming ? c.unread + 1 : c.unread,
            };
          });
          updated.sort((a, b) => {
            const tA = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
            const tB = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;
            return tB - tA;
          });
          return { ...prev, chats: updated };
        });
      } else if (state.chatsLoaded) {
        void contactsStore.fetchChats({ refresh: true });
      }
    },
    onConversationUpdated({ userId, unreadCount, lastMessage }) {
      if (!userId) return;
      const existsInChats = state.chats.some((c) => c.user.id === userId);
      if (!existsInChats) {
        if (state.chatsLoaded) {
          void contactsStore.fetchChats({ refresh: true });
        }
        return;
      }
      setState((prev) => {
        const updated = prev.chats.map((c) => {
          if (c.user.id !== userId) return c;
          return {
            ...c,
            unread: unreadCount,
            ...(lastMessage !== undefined ? { lastMessage } : {}),
          };
        });
        updated.sort((a, b) => {
          const tA = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
          const tB = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;
          return tB - tA;
        });
        return { ...prev, chats: updated };
      });
    },
    onMessagesSeen(payload) {
      const peerId = String(payload?.by ?? payload?.receiverId ?? payload?.userId ?? "").trim();
      const seenBy = String(payload?.seenBy ?? "").trim();
      if (peerId) {
        setState((prev) => ({
          ...prev,
          chats: prev.chats.map((c) =>
            c.user.id === peerId ? { ...c, unread: 0 } : c,
          ),
        }));
        return;
      }
      if (seenBy && seenBy !== state.activeUserId) {
        setState((prev) => ({
          ...prev,
          chats: prev.chats.map((c) =>
            c.user.id === seenBy && c.lastMessage
              ? { ...c, lastMessage: { ...c.lastMessage, status: "seen" } }
              : c,
          ),
        }));
      }
    },
  });
};

const detachRealtimeListeners = () => {
  if (socketUnsubscribe) {
    socketUnsubscribe();
    socketUnsubscribe = null;
  }
};

export function attachAuthLifecycleListeners() {
  if (!authUnsubscribe) {
    authUnsubscribe = authState.subscribe((authed) => {
      if (authed === false) {
        contactsStore.reset({ clearStorage: true });
      } else if (authed === true) {
        void contactsStore.startRealtime();
      }
    });
  }
  if (!tokenUnsubscribe && typeof tokenStorage?.subscribe === "function") {
    tokenUnsubscribe = tokenStorage.subscribe(() => {
      void tokenStorage.get().then((tok) => {
        const nextId = decodeUserIdFromToken(tok);
        if (nextId && state.activeUserId && nextId !== state.activeUserId) {
          void contactsStore.switchUser(nextId);
        }
      });
    });
  }
}

export const contactsStore = {
  getState(): ContactsStoreState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  async switchUser(userId: string | null): Promise<void> {
    const cleanId = typeof userId === "string" && userId.trim() ? userId.trim() : null;
    if (cleanId === state.activeUserId) return;

    chatsSeq += 1;
    contactsSeq += 1;
    countSeq += 1;
    requestsSeq += 1;
    historySeq += 1;
    contactDetailSeq.clear();
    inFlightChats = null;
    inFlightContacts = null;
    inFlightCount = null;
    inFlightRequests = null;
    inFlightHistory = null;
    inFlightDetails.clear();
    activeContactsSearch = "";

    state = createInitialState(cleanId);
    emit();

    if (cleanId) {
      await loadUserCache(cleanId);
    }
  },

  async startRealtime(explicitUserId?: string | null): Promise<void> {
    attachAuthLifecycleListeners();
    attachRealtimeListeners();
    let uid = explicitUserId ?? null;
    if (!uid) {
      const tok = await tokenStorage.get().catch(() => null);
      uid = decodeUserIdFromToken(tok);
    }
    if (uid && uid !== state.activeUserId) {
      await contactsStore.switchUser(uid);
    }
  },

  stopRealtime() {
    detachRealtimeListeners();
  },

  reset({ clearStorage = false }: { clearStorage?: boolean } = {}) {
    const prevUserId = state.activeUserId;
    chatsSeq += 1;
    contactsSeq += 1;
    countSeq += 1;
    requestsSeq += 1;
    historySeq += 1;
    contactDetailSeq.clear();
    inFlightChats = null;
    inFlightContacts = null;
    inFlightCount = null;
    inFlightRequests = null;
    inFlightHistory = null;
    inFlightDetails.clear();
    activeContactsSearch = "";
    detachRealtimeListeners();
    state = createInitialState(null);
    emit();
    if (clearStorage && prevUserId) {
      void clearUserCache(prevUserId);
    }
  },

  async fetchChats({ refresh = false }: { refresh?: boolean } = {}): Promise<ChatListItem[]> {
    if (!refresh && inFlightChats) return inFlightChats;

    const uid = await ensureActiveUserScope();
    if (uid && !state.chatsLoaded) {
      await loadUserCache(uid);
    }

    const seq = ++chatsSeq;
    const hasCached = state.chats.length > 0 || state.chatsLoaded;
    setState({
      loadingChats: !hasCached && !refresh,
      refreshingChats: refresh || hasCached,
      chatsError: undefined,
    });

    let promise: Promise<ChatListItem[]> | null = null;
    promise = (async () => {
      try {
        const [res] = await Promise.all([
          contactsApi.getChatList(),
          !state.contactsLoaded || refresh
            ? contactsStore.fetchContacts({ refresh: true }).catch(() => state.contacts)
            : Promise.resolve(state.contacts),
        ]);

        if (seq !== chatsSeq) return state.chats;

        setState({
          chats: res.chats,
          totalContacts: res.totalContacts,
          contactsCount: state.contactsCountLoaded ? state.contactsCount : res.totalContacts,
          chatsLoaded: true,
          loadingChats: false,
          refreshingChats: false,
          offline: false,
          chatsError: undefined,
        });
        await saveUserCache(state.activeUserId);
        return res.chats;
      } catch (err) {
        if (seq !== chatsSeq) return state.chats;
        const normalized = normalizeContactsError(err);
        setState({
          loadingChats: false,
          refreshingChats: false,
          offline: isOfflineError(normalized),
          chatsError: normalized.message,
        });
        return state.chats;
      } finally {
        if (inFlightChats === promise) {
          inFlightChats = null;
        }
      }
    })();

    inFlightChats = promise;
    return promise;
  },

  async fetchContacts({
    page = 1,
    limit = 50,
    search = "",
    refresh = false,
  }: {
    page?: number;
    limit?: number;
    search?: string;
    refresh?: boolean;
  } = {}): Promise<ContactUser[]> {
    const cleanSearch = search.trim();
    const isLoadMore = page > 1;
    if (!refresh && !isLoadMore && inFlightContacts && cleanSearch === activeContactsSearch) {
      return inFlightContacts;
    }

    const uid = await ensureActiveUserScope();
    if (uid && !state.contactsLoaded && !isLoadMore && !cleanSearch) {
      await loadUserCache(uid);
    }

    activeContactsSearch = cleanSearch;
    const seq = ++contactsSeq;
    setState({
      loadingContacts: !isLoadMore && !state.contactsLoaded,
      loadingMoreContacts: isLoadMore,
      contactsError: undefined,
    });

    let promise: Promise<ContactUser[]> | null = null;
    promise = (async () => {
      try {
        const res = await contactsApi.getContacts({
          page,
          limit,
          ...(cleanSearch ? { search: cleanSearch } : {}),
        });
        if (seq !== contactsSeq) return state.contacts;

        const merged = isLoadMore
          ? (() => {
              const seen = new Set(state.contacts.map((c) => c.id));
              const next = [...state.contacts];
              for (const item of res.contacts) {
                if (!seen.has(item.id)) {
                  seen.add(item.id);
                  next.push(item);
                }
              }
              return next;
            })()
          : res.contacts;

        const total = typeof res.total === "number" ? res.total : merged.length;
        const hasMore =
          typeof res.total === "number" ? merged.length < res.total : false;

        setState({
          contacts: merged,
          contactsPage: res.page ?? page,
          contactsTotal: total,
          contactsHasMore: hasMore,
          contactsLoaded: true,
          loadingContacts: false,
          loadingMoreContacts: false,
          offline: false,
          contactsError: undefined,
          ...(!cleanSearch && !state.contactsCountLoaded
            ? { contactsCount: total }
            : {}),
        });
        if (!cleanSearch) {
          await saveUserCache(state.activeUserId);
        }
        return merged;
      } catch (err) {
        if (seq !== contactsSeq) return state.contacts;
        const normalized = normalizeContactsError(err);
        setState({
          loadingContacts: false,
          loadingMoreContacts: false,
          offline: isOfflineError(normalized),
          contactsError: normalized.message,
        });
        return state.contacts;
      } finally {
        if (inFlightContacts === promise) {
          inFlightContacts = null;
        }
      }
    })();

    inFlightContacts = promise;
    return promise;
  },

  async loadMoreContacts(limit = 50): Promise<void> {
    if (
      state.loadingContacts ||
      state.loadingMoreContacts ||
      !state.contactsHasMore
    ) {
      return;
    }
    await contactsStore.fetchContacts({
      page: state.contactsPage + 1,
      limit,
      search: activeContactsSearch,
    });
  },

  async fetchContactsCount({
    refresh = false,
  }: { refresh?: boolean } = {}): Promise<number> {
    if (!refresh && inFlightCount) return inFlightCount;
    const uid = await ensureActiveUserScope();
    if (uid && !state.contactsCountLoaded) {
      await loadUserCache(uid);
    }

    const seq = ++countSeq;
    setState({
      loadingCount: !state.contactsCountLoaded,
      countError: undefined,
    });

    let promise: Promise<number> | null = null;
    promise = (async () => {
      try {
        const res = await contactsApi.getContactsCount();
        if (seq !== countSeq) return state.contactsCount;
        const count =
          typeof res.count === "number" ? res.count : res.totalContacts;
        setState({
          contactsCount: count,
          totalContacts: res.totalContacts ?? count,
          contactsCountLoaded: true,
          loadingCount: false,
          offline: false,
          countError: undefined,
        });
        await saveUserCache(state.activeUserId);
        return count;
      } catch (err) {
        if (seq !== countSeq) return state.contactsCount;
        const normalized = normalizeContactsError(err);
        setState({
          loadingCount: false,
          offline: isOfflineError(normalized),
          countError: normalized.message,
        });
        return state.contactsCount;
      } finally {
        if (inFlightCount === promise) {
          inFlightCount = null;
        }
      }
    })();

    inFlightCount = promise;
    return promise;
  },

  async fetchMutualContacts(otherUserId: string): Promise<ContactUser[]> {
    const cleanId = otherUserId.trim();
    if (!cleanId) return [];
    await ensureActiveUserScope();
    const list = await contactsApi.getMutualContacts(cleanId);
    setState((prev) => {
      const existing = prev.contactDetails[cleanId];
      if (!existing) return prev;
      return {
        ...prev,
        contactDetails: {
          ...prev.contactDetails,
          [cleanId]: { ...existing, mutualContacts: list },
        },
      };
    });
    return list;
  },

  async fetchRequests({
    refresh = false,
  }: { refresh?: boolean } = {}): Promise<ContactRequestsResponse> {
    if (!refresh && inFlightRequests) return inFlightRequests;

    const uid = await ensureActiveUserScope();
    if (uid && !state.requestsLoaded) {
      await loadUserCache(uid);
    }

    const seq = ++requestsSeq;
    const hasCached = state.requestsLoaded;
    setState({
      loadingRequests: !hasCached && !refresh,
      refreshingRequests: refresh || hasCached,
      requestsError: undefined,
    });

    let promise: Promise<ContactRequestsResponse> | null = null;
    promise = (async () => {
      try {
        const res = await contactsApi.getContactRequests();
        if (seq !== requestsSeq) {
          return {
            incoming: state.incomingRequests,
            outgoing: state.outgoingRequests,
          };
        }
        setState({
          incomingRequests: res.incoming,
          outgoingRequests: res.outgoing,
          requestsLoaded: true,
          loadingRequests: false,
          refreshingRequests: false,
          offline: false,
          requestsError: undefined,
        });
        await saveUserCache(state.activeUserId);
        return res;
      } catch (err) {
        if (seq !== requestsSeq) {
          return {
            incoming: state.incomingRequests,
            outgoing: state.outgoingRequests,
          };
        }
        const normalized = normalizeContactsError(err);
        setState({
          loadingRequests: false,
          refreshingRequests: false,
          offline: isOfflineError(normalized),
          requestsError: normalized.message,
        });
        return {
          incoming: state.incomingRequests,
          outgoing: state.outgoingRequests,
        };
      } finally {
        if (inFlightRequests === promise) {
          inFlightRequests = null;
        }
      }
    })();

    inFlightRequests = promise;
    return promise;
  },

  async fetchRequestHistory({
    page = 1,
    refresh = false,
    status,
  }: {
    page?: number;
    refresh?: boolean;
    status?: Exclude<ContactRequestStatus, "pending">;
  } = {}): Promise<ContactRequestHistoryItem[]> {
    const isLoadMore = page > 1;
    if (!refresh && !isLoadMore && inFlightHistory && status === state.historyStatusFilter) {
      return inFlightHistory;
    }

    await ensureActiveUserScope();
    const seq = ++historySeq;
    setState({
      historyStatusFilter: status,
      loadingHistory: !isLoadMore && !refresh && !state.historyLoaded,
      refreshingHistory: !isLoadMore && (refresh || state.historyLoaded),
      loadingMoreHistory: isLoadMore,
      historyError: undefined,
    });

    let promise: Promise<ContactRequestHistoryItem[]> | null = null;
    promise = (async () => {
      try {
        const res = await contactsApi.getContactRequestHistory({
          page,
          limit: HISTORY_PAGE_LIMIT,
          status,
        });
        if (seq !== historySeq) return state.historyItems;

        const merged = isLoadMore
          ? (() => {
              const seen = new Set(state.historyItems.map((i) => i.id));
              const next = [...state.historyItems];
              for (const item of res.items) {
                if (!seen.has(item.id)) {
                  seen.add(item.id);
                  next.push(item);
                }
              }
              return next;
            })()
          : res.items;

        setState({
          historyItems: merged,
          historyTotal: res.total,
          historyPage: res.page,
          historyTotalPages: res.totalPages,
          historyHasMore: res.page < res.totalPages,
          historyLoaded: true,
          loadingHistory: false,
          refreshingHistory: false,
          loadingMoreHistory: false,
          offline: false,
          historyError: undefined,
        });
        return merged;
      } catch (err) {
        if (seq !== historySeq) return state.historyItems;
        const normalized = normalizeContactsError(err);
        setState({
          loadingHistory: false,
          refreshingHistory: false,
          loadingMoreHistory: false,
          offline: isOfflineError(normalized),
          historyError: normalized.message,
        });
        return state.historyItems;
      } finally {
        if (inFlightHistory === promise) {
          inFlightHistory = null;
        }
      }
    })();

    inFlightHistory = promise;
    return promise;
  },

  async loadMoreHistory(): Promise<void> {
    if (
      state.loadingHistory ||
      state.refreshingHistory ||
      state.loadingMoreHistory ||
      !state.historyHasMore
    ) {
      return;
    }
    await contactsStore.fetchRequestHistory({
      page: state.historyPage + 1,
      status: state.historyStatusFilter,
    });
  },

  async fetchContactDetail(
    userId: string,
    { refresh = false }: { refresh?: boolean } = {},
  ): Promise<ContactDetailEntry> {
    const cleanId = userId.trim();
    const existing = state.contactDetails[cleanId];
    if (!refresh && inFlightDetails.has(cleanId)) {
      return inFlightDetails.get(cleanId)!;
    }

    await ensureActiveUserScope();
    const seq = (contactDetailSeq.get(cleanId) ?? 0) + 1;
    contactDetailSeq.set(cleanId, seq);

    setState((prev) => ({
      ...prev,
      contactDetails: {
        ...prev.contactDetails,
        [cleanId]: {
          contact: prev.contactDetails[cleanId]?.contact ?? null,
          profile: prev.contactDetails[cleanId]?.profile ?? null,
          mutualContacts: prev.contactDetails[cleanId]?.mutualContacts ?? [],
          isContact: prev.contactDetails[cleanId]?.isContact ?? false,
          loading: true,
          error: undefined,
          fetchedAt: prev.contactDetails[cleanId]?.fetchedAt ?? 0,
        },
      },
    }));

    const promise = (async (): Promise<ContactDetailEntry> => {
      try {
        let contact: ContactUser | null = null;
        let isContact = false;
        try {
          contact = await contactsApi.getContactById(cleanId);
          isContact = true;
        } catch (err) {
          const normalized = normalizeContactsError(err);
          if (normalized.status !== 404 && normalized.code !== "CONTACT_NOT_FOUND") {
            throw normalized;
          }
        }

        const [profileRes, mutualRes] = await Promise.allSettled([
          contactsApi.getUserPublicProfile(cleanId),
          contactsApi.getMutualContacts(cleanId),
        ]);

        const profile = profileRes.status === "fulfilled" ? profileRes.value : null;
        const mutualContacts = mutualRes.status === "fulfilled" ? mutualRes.value : [];

        if (!contact && !profile) {
          if (profileRes.status === "rejected") {
            throw normalizeContactsError(profileRes.reason);
          }
        }

        const entry: ContactDetailEntry = {
          contact,
          profile,
          mutualContacts,
          isContact,
          loading: false,
          error: undefined,
          fetchedAt: Date.now(),
        };

        if (contactDetailSeq.get(cleanId) === seq) {
          setState((prev) => ({
            ...prev,
            offline: false,
            contactDetails: {
              ...prev.contactDetails,
              [cleanId]: entry,
            },
          }));
        }
        return entry;
      } catch (err) {
        const normalized = normalizeContactsError(err);
        const entry: ContactDetailEntry = {
          contact: existing?.contact ?? null,
          profile: existing?.profile ?? null,
          mutualContacts: existing?.mutualContacts ?? [],
          isContact: existing?.isContact ?? false,
          loading: false,
          error: normalized.message,
          fetchedAt: existing?.fetchedAt ?? 0,
        };
        if (contactDetailSeq.get(cleanId) === seq) {
          setState((prev) => ({
            ...prev,
            offline: isOfflineError(normalized),
            contactDetails: {
              ...prev.contactDetails,
              [cleanId]: entry,
            },
          }));
        }
        return entry;
      } finally {
        inFlightDetails.delete(cleanId);
      }
    })();

    inFlightDetails.set(cleanId, promise);
    return promise;
  },

  deriveRelationship(userId: string, blockedIds: string[] = []): {
    relationship: ContactRelationship;
    requestId: string | null;
  } {
    const cleanId = userId.trim();
    if (!cleanId) return { relationship: "none", requestId: null };

    const detail = state.contactDetails[cleanId];
    if (blockedIds.includes(cleanId) || detail?.profile?.isBlocked) {
      return { relationship: "blocked", requestId: null };
    }

    const isSaved =
      Boolean(detail?.isContact) ||
      state.contacts.some((c) => c.id === cleanId);
    if (isSaved) {
      return { relationship: "connected", requestId: null };
    }

    const incoming = state.incomingRequests.find((r) => r.sender.id === cleanId);
    if (incoming) {
      return { relationship: "incoming_request", requestId: incoming.requestId };
    }

    const outgoing = state.outgoingRequests.find((r) => r.recipient.id === cleanId);
    if (outgoing) {
      return { relationship: "request_sent", requestId: outgoing.requestId };
    }

    return { relationship: "none", requestId: null };
  },

  async addContact(userId: string, nickname?: string | null): Promise<AddContactResult> {
    const cleanId = userId.trim();
    const mutKey = `add:${cleanId}`;
    if (state.pendingMutations[mutKey]) {
      throw new ContactsApiError({
        code: "BAD_REQUEST",
        message: "Action already in progress.",
        status: 409,
      });
    }

    const snapshot = {
      contacts: state.contacts,
      contactDetails: state.contactDetails,
    };

    setPendingMutation(mutKey, true);
    setState((prev) => {
      const entry = prev.contactDetails[cleanId];
      if (!entry) return prev;
      return {
        ...prev,
        contactDetails: {
          ...prev.contactDetails,
          [cleanId]: { ...entry, isContact: true },
        },
      };
    });

    try {
      const result = await contactsApi.addContact(cleanId, { nickname });
      await Promise.all([
        contactsStore.fetchChats({ refresh: true }),
        contactsStore.fetchContacts({ refresh: true }),
        contactsStore.fetchContactsCount({ refresh: true }),
        contactsStore.fetchContactDetail(cleanId, { refresh: true }),
      ]);
      return result;
    } catch (err) {
      const normalized = normalizeContactsError(err);
      setState((prev) => ({
        ...prev,
        contacts: snapshot.contacts,
        contactDetails: snapshot.contactDetails,
        offline: isOfflineError(normalized),
      }));
      throw normalized;
    } finally {
      setPendingMutation(mutKey, false);
    }
  },

  async bulkAddContacts(contactIds: string[]): Promise<BulkAddContactsResult> {
    const mutKey = "bulkAdd";
    if (state.pendingMutations[mutKey]) {
      throw new ContactsApiError({
        code: "BAD_REQUEST",
        message: "Bulk contact addition already in progress.",
        status: 409,
      });
    }

    setPendingMutation(mutKey, true);
    try {
      const result = await contactsApi.bulkAddContacts(contactIds);
      if (result.addedCount > 0) {
        await Promise.all([
          contactsStore.fetchChats({ refresh: true }),
          contactsStore.fetchContacts({ refresh: true }),
          contactsStore.fetchContactsCount({ refresh: true }),
        ]);
      }
      setState({ offline: false });
      return result;
    } catch (err) {
      const normalized = normalizeContactsError(err);
      setState({ offline: isOfflineError(normalized) });
      throw normalized;
    } finally {
      setPendingMutation(mutKey, false);
    }
  },

  async removeContact(userId: string): Promise<RemoveContactResult> {
    const cleanId = userId.trim();
    const mutKey = `remove:${cleanId}`;
    if (state.pendingMutations[mutKey]) {
      throw new ContactsApiError({
        code: "BAD_REQUEST",
        message: "Removal already in progress.",
        status: 409,
      });
    }

    const snapshot = {
      chats: state.chats,
      totalContacts: state.totalContacts,
      contactsCount: state.contactsCount,
      contacts: state.contacts,
      contactDetails: state.contactDetails,
    };

    setPendingMutation(mutKey, true);
    setState((prev) => {
      const nextDetails = { ...prev.contactDetails };
      if (nextDetails[cleanId]) {
        nextDetails[cleanId] = {
          ...nextDetails[cleanId],
          isContact: false,
          contact: null,
        };
      }
      return {
        ...prev,
        chats: prev.chats.filter((c) => c.user.id !== cleanId),
        totalContacts: Math.max(0, prev.totalContacts - 1),
        contactsCount: Math.max(0, prev.contactsCount - 1),
        contacts: prev.contacts.filter((c) => c.id !== cleanId),
        contactDetails: nextDetails,
      };
    });

    try {
      const result = await contactsApi.removeContact(cleanId);
      await saveUserCache(state.activeUserId);
      void contactsStore.fetchChats({ refresh: true });
      void contactsStore.fetchContacts({ refresh: true });
      void contactsStore.fetchContactsCount({ refresh: true });
      return result;
    } catch (err) {
      const normalized = normalizeContactsError(err);
      setState((prev) => ({
        ...prev,
        chats: snapshot.chats,
        totalContacts: snapshot.totalContacts,
        contactsCount: snapshot.contactsCount,
        contacts: snapshot.contacts,
        contactDetails: snapshot.contactDetails,
        offline: isOfflineError(normalized),
      }));
      throw normalized;
    } finally {
      setPendingMutation(mutKey, false);
    }
  },

  async updateNickname(
    userId: string,
    nickname?: string | null,
  ): Promise<UpdateNicknameResult> {
    const cleanId = userId.trim();
    const mutKey = `nickname:${cleanId}`;
    if (state.pendingMutations[mutKey]) {
      throw new ContactsApiError({
        code: "BAD_REQUEST",
        message: "Nickname update already in progress.",
        status: 409,
      });
    }

    const optimisticNick =
      typeof nickname === "string" && nickname.trim() ? nickname.trim() : null;

    const snapshot = {
      contacts: state.contacts,
      contactDetails: state.contactDetails,
    };

    setPendingMutation(mutKey, true);
    setState((prev) => {
      const nextDetails = { ...prev.contactDetails };
      if (nextDetails[cleanId]?.contact) {
        nextDetails[cleanId] = {
          ...nextDetails[cleanId],
          contact: { ...nextDetails[cleanId].contact!, nickname: optimisticNick },
        };
      }
      return {
        ...prev,
        contacts: prev.contacts.map((c) =>
          c.id === cleanId ? { ...c, nickname: optimisticNick } : c,
        ),
        contactDetails: nextDetails,
      };
    });

    try {
      const result = await contactsApi.updateContactNickname(cleanId, {
        nickname: optimisticNick,
      });
      setState((prev) => {
        const nextDetails = { ...prev.contactDetails };
        if (nextDetails[cleanId]?.contact) {
          nextDetails[cleanId] = {
            ...nextDetails[cleanId],
            contact: { ...nextDetails[cleanId].contact!, nickname: result.nickname },
          };
        }
        return {
          ...prev,
          contacts: prev.contacts.map((c) =>
            c.id === cleanId ? { ...c, nickname: result.nickname } : c,
          ),
          contactDetails: nextDetails,
          offline: false,
        };
      });
      await saveUserCache(state.activeUserId);
      return result;
    } catch (err) {
      const normalized = normalizeContactsError(err);
      setState((prev) => ({
        ...prev,
        contacts: snapshot.contacts,
        contactDetails: snapshot.contactDetails,
        offline: isOfflineError(normalized),
      }));
      throw normalized;
    } finally {
      setPendingMutation(mutKey, false);
    }
  },

  async sendRequest(
    userId: string,
    note?: string,
  ): Promise<SendContactRequestResult> {
    const cleanId = userId.trim();
    const mutKey = `sendReq:${cleanId}`;
    if (state.pendingMutations[mutKey]) {
      throw new ContactsApiError({
        code: "REQUEST_ALREADY_SENT",
        message: "Sending contact request...",
        status: 409,
      });
    }

    setPendingMutation(mutKey, true);
    try {
      const result = await contactsApi.sendContactRequest(cleanId, { note });
      if (result.status === "accepted") {
        await Promise.all([
          contactsStore.fetchRequests({ refresh: true }),
          contactsStore.fetchChats({ refresh: true }),
          contactsStore.fetchContacts({ refresh: true }),
          contactsStore.fetchContactsCount({ refresh: true }),
          contactsStore.fetchContactDetail(cleanId, { refresh: true }),
        ]);
      } else {
        await contactsStore.fetchRequests({ refresh: true });
      }
      if (state.historyLoaded) {
        void contactsStore.fetchRequestHistory({ page: 1, refresh: true });
      }
      return result;
    } catch (err) {
      const normalized = normalizeContactsError(err);
      setState({ offline: isOfflineError(normalized) });
      throw normalized;
    } finally {
      setPendingMutation(mutKey, false);
    }
  },

  async acceptRequest(requestId: string): Promise<AcceptContactRequestResult> {
    const cleanId = requestId.trim();
    const mutKey = `req:${cleanId}`;
    if (state.pendingMutations[mutKey]) {
      throw new ContactsApiError({
        code: "BAD_REQUEST",
        message: "Request action already in progress.",
        status: 409,
      });
    }

    const snapshot = {
      incomingRequests: state.incomingRequests,
    };

    setPendingMutation(mutKey, true);
    setState((prev) => ({
      ...prev,
      incomingRequests: prev.incomingRequests.filter((r) => r.requestId !== cleanId),
    }));

    try {
      const result = await contactsApi.acceptContactRequest(cleanId);
      await Promise.all([
        contactsStore.fetchRequests({ refresh: true }),
        contactsStore.fetchChats({ refresh: true }),
        contactsStore.fetchContacts({ refresh: true }),
        contactsStore.fetchContactsCount({ refresh: true }),
      ]);
      if (state.historyLoaded) {
        void contactsStore.fetchRequestHistory({ page: 1, refresh: true });
      }
      if (result.contactId && state.contactDetails[result.contactId]) {
        void contactsStore.fetchContactDetail(result.contactId, { refresh: true });
      }
      return result;
    } catch (err) {
      const normalized = normalizeContactsError(err);
      if (normalized.status === 404 || normalized.code === "REQUEST_NOT_FOUND") {
        void contactsStore.fetchRequests({ refresh: true });
      } else {
        setState({
          incomingRequests: snapshot.incomingRequests,
          offline: isOfflineError(normalized),
        });
      }
      throw normalized;
    } finally {
      setPendingMutation(mutKey, false);
    }
  },

  async rejectRequest(requestId: string): Promise<RejectContactRequestResult> {
    const cleanId = requestId.trim();
    const mutKey = `req:${cleanId}`;
    if (state.pendingMutations[mutKey]) {
      throw new ContactsApiError({
        code: "BAD_REQUEST",
        message: "Request action already in progress.",
        status: 409,
      });
    }

    const snapshot = {
      incomingRequests: state.incomingRequests,
    };

    setPendingMutation(mutKey, true);
    setState((prev) => ({
      ...prev,
      incomingRequests: prev.incomingRequests.filter((r) => r.requestId !== cleanId),
    }));

    try {
      const result = await contactsApi.rejectContactRequest(cleanId);
      await contactsStore.fetchRequests({ refresh: true });
      if (state.historyLoaded) {
        void contactsStore.fetchRequestHistory({ page: 1, refresh: true });
      }
      return result;
    } catch (err) {
      const normalized = normalizeContactsError(err);
      if (normalized.status === 404 || normalized.code === "REQUEST_NOT_FOUND") {
        void contactsStore.fetchRequests({ refresh: true });
      } else {
        setState({
          incomingRequests: snapshot.incomingRequests,
          offline: isOfflineError(normalized),
        });
      }
      throw normalized;
    } finally {
      setPendingMutation(mutKey, false);
    }
  },

  async cancelRequest(requestId: string): Promise<CancelContactRequestResult> {
    const cleanId = requestId.trim();
    const mutKey = `req:${cleanId}`;
    if (state.pendingMutations[mutKey]) {
      throw new ContactsApiError({
        code: "BAD_REQUEST",
        message: "Request cancellation already in progress.",
        status: 409,
      });
    }

    const snapshot = {
      outgoingRequests: state.outgoingRequests,
    };

    setPendingMutation(mutKey, true);
    setState((prev) => ({
      ...prev,
      outgoingRequests: prev.outgoingRequests.filter((r) => r.requestId !== cleanId),
    }));

    try {
      const result = await contactsApi.cancelContactRequest(cleanId);
      await contactsStore.fetchRequests({ refresh: true });
      if (state.historyLoaded) {
        void contactsStore.fetchRequestHistory({ page: 1, refresh: true });
      }
      return result;
    } catch (err) {
      const normalized = normalizeContactsError(err);
      if (normalized.status === 404 || normalized.code === "REQUEST_NOT_FOUND") {
        void contactsStore.fetchRequests({ refresh: true });
      } else {
        setState({
          outgoingRequests: snapshot.outgoingRequests,
          offline: isOfflineError(normalized),
        });
      }
      throw normalized;
    } finally {
      setPendingMutation(mutKey, false);
    }
  },

  purgeRelationshipCache(
    userId: string,
    { isBlockedByMe = false }: { isBlockedByMe?: boolean } = {},
  ) {
    const cleanId = String(userId || "").trim();
    if (!cleanId) return;
    setState((prev) => {
      const nextOnline = { ...prev.onlineUserIds };
      delete nextOnline[cleanId];
      const nextDetails = { ...prev.contactDetails };
      const existing = nextDetails[cleanId];
      if (existing) {
        nextDetails[cleanId] = {
          ...existing,
          isContact: false,
          contact: null,
          mutualContacts: [],
          profile: existing.profile
            ? {
                ...existing.profile,
                avatar: null,
                bio: "",
                customStatus: "",
                location: "",
                website: "",
                lastSeen: null,
                showOnlineStatus: false,
                isPhotoRestricted: true,
                isLastSeenRestricted: true,
                isOnlineRestricted: true,
                isAboutRestricted: true,
                isCustomStatusRestricted: true,
                canAddToGroup: false,
                ...(isBlockedByMe ? { isBlocked: true } : {}),
              }
            : null,
        };
      }
      const hadContact = prev.contacts.some((c) => c.id === cleanId);
      return {
        ...prev,
        onlineUserIds: nextOnline,
        chats: prev.chats.filter((c) => c.user.id !== cleanId),
        contacts: prev.contacts.filter((c) => c.id !== cleanId),
        incomingRequests: prev.incomingRequests.filter(
          (r) => r.sender.id !== cleanId,
        ),
        outgoingRequests: prev.outgoingRequests.filter(
          (r) => r.recipient.id !== cleanId,
        ),
        contactsCount: hadContact
          ? Math.max(0, prev.contactsCount - 1)
          : prev.contactsCount,
        totalContacts: hadContact
          ? Math.max(0, prev.totalContacts - 1)
          : prev.totalContacts,
        contactDetails: nextDetails,
      };
    });
    void saveUserCache(state.activeUserId);
  },
};
