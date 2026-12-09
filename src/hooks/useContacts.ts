import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  type AcceptContactRequestResult,
  type AddContactResult,
  type BulkAddContactsResult,
  type CancelContactRequestResult,
  type ContactRequestStatus,
  type ContactUser,
  ContactsApiError,
  type RejectContactRequestResult,
  type RemoveContactResult,
  SEARCH_MIN_LENGTH,
  type SearchedUser,
  type SendContactRequestResult,
  type UpdateNicknameResult,
  contactsApi,
  isCanceledError,
  normalizeContactsError,
} from "../lib/api/contacts.api";
import {
  type ContactsStoreState,
  type EnrichedChatListItem,
  contactsStore,
} from "../lib/contacts/contactsStore";
import { usePrivacyStore } from "../lib/privacy/privacyStore";
import { notificationSocket } from "../lib/realtime/notificationSocket";

export function useContactsStore(): ContactsStoreState {
  return useSyncExternalStore(
    contactsStore.subscribe,
    contactsStore.getState,
    contactsStore.getState,
  );
}

export function useContactChats({ autoFetch = true }: { autoFetch?: boolean } = {}) {
  const s = useContactsStore();

  useEffect(() => {
    if (autoFetch) {
      void contactsStore.fetchChats({ refresh: s.chatsLoaded });
    }
  }, [autoFetch]);

  const nicknameById = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const c of s.contacts) {
      map.set(c.id, c.nickname);
    }
    return map;
  }, [s.contacts]);

  const chats: EnrichedChatListItem[] = useMemo(
    () =>
      s.chats.map((item) => {
        const uid = item.user.id;
        const nickname = nicknameById.get(uid) ?? null;
        const socketOnline = Boolean(s.onlineUserIds[uid]);
        const onlinePermitted =
          item.user.showOnlineStatus !== false && !item.user.isOnlineRestricted;
        const isOnline =
          onlinePermitted && (socketOnline || Boolean(item.user.isOnline));
        return {
          ...item,
          nickname,
          isOnline,
        };
      }),
    [s.chats, nicknameById, s.onlineUserIds],
  );

  const totalUnread = useMemo(
    () => chats.reduce((sum, item) => sum + item.unread, 0),
    [chats],
  );

  const refresh = useCallback(() => contactsStore.fetchChats({ refresh: true }), []);

  return {
    chats,
    totalContacts: s.totalContacts,
    totalUnread,
    onlineUserIds: s.onlineUserIds,
    loading: s.loadingChats,
    refreshing: s.refreshingChats,
    loaded: s.chatsLoaded,
    offline: s.offline,
    error: s.chatsError,
    refresh,
  };
}

export function useContactsList({
  autoFetch = true,
  pageSize = 50,
  search = "",
}: {
  autoFetch?: boolean;
  pageSize?: number;
  search?: string;
} = {}) {
  const s = useContactsStore();

  useEffect(() => {
    if (autoFetch && !s.contactsLoaded) {
      void contactsStore.fetchContacts({ page: 1, limit: pageSize, search });
    }
  }, [autoFetch, s.contactsLoaded, pageSize, search]);

  const contacts = useMemo(
    () =>
      s.contacts.map((c) => {
        const socketOnline = Boolean(s.onlineUserIds[c.id]);
        const onlinePermitted = c.showOnlineStatus !== false && !c.isOnlineRestricted;
        return {
          ...c,
          isOnline: onlinePermitted && (socketOnline || Boolean(c.isOnline)),
        };
      }),
    [s.contacts, s.onlineUserIds],
  );

  const refresh = useCallback(
    () => contactsStore.fetchContacts({ page: 1, limit: pageSize, search, refresh: true }),
    [pageSize, search],
  );

  const loadMore = useCallback(
    () => contactsStore.loadMoreContacts(pageSize),
    [pageSize],
  );

  return {
    contacts,
    count: s.contactsCountLoaded ? s.contactsCount : contacts.length,
    total: s.contactsTotal,
    hasMore: s.contactsHasMore,
    loading: s.loadingContacts,
    loadingMore: s.loadingMoreContacts,
    loaded: s.contactsLoaded,
    offline: s.offline,
    error: s.contactsError,
    refresh,
    loadMore,
  };
}

export const useContacts = useContactsList;

export function useContactsCount({ autoFetch = true }: { autoFetch?: boolean } = {}) {
  const s = useContactsStore();

  useEffect(() => {
    if (autoFetch && !s.contactsCountLoaded) {
      void contactsStore.fetchContactsCount();
    }
  }, [autoFetch, s.contactsCountLoaded]);

  const refresh = useCallback(
    () => contactsStore.fetchContactsCount({ refresh: true }),
    [],
  );

  return {
    count: s.contactsCount,
    totalContacts: s.totalContacts,
    loading: s.loadingCount,
    loaded: s.contactsCountLoaded,
    error: s.countError,
    refresh,
  };
}

export function useContactSearch({ debounceMs = 300 }: { debounceMs?: number } = {}) {
  const s = useContactsStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchedUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const activeUserIdRef = useRef<string | null>(s.activeUserId);

  const trimmedQuery = query.trim();
  const isSearchActive = trimmedQuery.length >= SEARCH_MIN_LENGTH;

  // Reset search results immediately when account switches or user logs out
  useEffect(() => {
    if (activeUserIdRef.current !== s.activeUserId) {
      activeUserIdRef.current = s.activeUserId;
      seqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      setQuery("");
      setResults([]);
      setLoading(false);
      setError(null);
    }
  }, [s.activeUserId]);

  useEffect(() => {
    if (!isSearchActive) {
      seqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }

    const seq = ++seqRef.current;
    const expectedUserId = s.activeUserId;
    setLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      abortRef.current?.abort();
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      abortRef.current = controller;

      contactsApi
        .searchUsers(trimmedQuery, controller ? { signal: controller.signal } : undefined)
        .then((users) => {
          if (seqRef.current !== seq || contactsStore.getState().activeUserId !== expectedUserId) {
            return;
          }
          setResults(users);
          setLoading(false);
          setError(null);
        })
        .catch((err) => {
          if (isCanceledError(err)) return;
          if (seqRef.current !== seq || contactsStore.getState().activeUserId !== expectedUserId) {
            return;
          }
          const normalized = normalizeContactsError(err);
          setError(normalized.message);
          setLoading(false);
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [trimmedQuery, isSearchActive, debounceMs, retryToken, s.activeUserId]);

  const retry = useCallback(() => {
    if (isSearchActive) {
      setRetryToken((t) => t + 1);
    }
  }, [isSearchActive]);

  const clear = useCallback(() => {
    seqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setQuery("");
    setResults([]);
    setLoading(false);
    setError(null);
  }, []);

  const updateResultUser = useCallback(
    (userId: string, updater: (prev: SearchedUser) => SearchedUser) => {
      setResults((prev) => prev.map((u) => (u.id === userId ? updater(u) : u)));
    },
    [],
  );

  useEffect(() => {
    const purgeResult = (targetId?: string) => {
      if (!targetId) return;
      setResults((prev) => prev.filter((u) => u.id !== targetId));
    };
    return notificationSocket.subscribe({
      onContactBlocked: ({ userId }) => purgeResult(userId),
      onContactRemoved: ({ contactId }) => purgeResult(contactId),
      onRelationshipInvalidated: ({ userId }) => purgeResult(userId),
    });
  }, []);

  return {
    query,
    setQuery,
    trimmedQuery,
    isSearchActive,
    results: isSearchActive ? results : [],
    loading,
    error,
    retry,
    clear,
    updateResultUser,
  };
}

export function useMutualContacts(
  userId?: string,
  { autoFetch = true }: { autoFetch?: boolean } = {},
) {
  const cleanId = typeof userId === "string" ? userId.trim() : "";
  const s = useContactsStore();
  const cached = cleanId ? s.contactDetails[cleanId]?.mutualContacts : undefined;
  const [mutualContacts, setMutualContacts] = useState<ContactUser[]>(cached ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeUserRef = useRef(s.activeUserId);

  useEffect(() => {
    if (activeUserRef.current !== s.activeUserId) {
      activeUserRef.current = s.activeUserId;
      setMutualContacts([]);
      setError(null);
    }
  }, [s.activeUserId]);

  const refresh = useCallback(async () => {
    if (!cleanId) return [] as ContactUser[];
    const expectedUid = contactsStore.getState().activeUserId;
    setLoading(true);
    setError(null);
    try {
      const list = await contactsStore.fetchMutualContacts(cleanId);
      if (contactsStore.getState().activeUserId === expectedUid) {
        setMutualContacts(list);
      }
      return list;
    } catch (err) {
      const normalized = normalizeContactsError(err);
      if (contactsStore.getState().activeUserId === expectedUid) {
        setError(normalized.message);
      }
      return [] as ContactUser[];
    } finally {
      setLoading(false);
    }
  }, [cleanId]);

  useEffect(() => {
    if (cached) {
      setMutualContacts(cached);
    }
  }, [cached]);

  useEffect(() => {
    if (autoFetch && cleanId && !cached) {
      void refresh();
    }
  }, [autoFetch, cleanId, cached, refresh]);

  return {
    mutualContacts,
    count: mutualContacts.length,
    loading,
    error,
    refresh,
  };
}

export function useContact(userId?: string) {
  const cleanId = typeof userId === "string" ? userId.trim() : "";
  const s = useContactsStore();
  const { blockedUsers } = usePrivacyStore();

  useEffect(() => {
    if (!cleanId) return;
    void contactsStore.fetchContactDetail(cleanId);
    if (!s.requestsLoaded) {
      void contactsStore.fetchRequests();
    }
  }, [cleanId]);

  const detail = cleanId ? s.contactDetails[cleanId] : undefined;
  const blockedIds = useMemo(() => blockedUsers.map((b) => b.id), [blockedUsers]);
  const { relationship, requestId } = useMemo(
    () => contactsStore.deriveRelationship(cleanId, blockedIds),
    [cleanId, blockedIds, s.contactDetails, s.contacts, s.incomingRequests, s.outgoingRequests],
  );

  const incomingRequest = useMemo(
    () => s.incomingRequests.find((r) => r.sender.id === cleanId) ?? null,
    [s.incomingRequests, cleanId],
  );

  const outgoingRequest = useMemo(
    () => s.outgoingRequests.find((r) => r.recipient.id === cleanId) ?? null,
    [s.outgoingRequests, cleanId],
  );

  const isOnline = useMemo(() => {
    if (!cleanId) return false;
    const contact = detail?.contact;
    const profile = detail?.profile;
    const show = contact?.showOnlineStatus ?? profile?.showOnlineStatus;
    const restricted = contact?.isOnlineRestricted ?? profile?.isOnlineRestricted;
    if (show === false || restricted) return false;
    return Boolean(s.onlineUserIds[cleanId] || contact?.isOnline);
  }, [cleanId, detail, s.onlineUserIds]);

  const refresh = useCallback(async () => {
    if (!cleanId) return null;
    await contactsStore.fetchRequests({ refresh: true });
    return contactsStore.fetchContactDetail(cleanId, { refresh: true });
  }, [cleanId]);

  return {
    contact: detail?.contact ?? null,
    profile: detail?.profile ?? null,
    mutualContacts: detail?.mutualContacts ?? [],
    isContact: relationship === "connected",
    relationship,
    requestId,
    incomingRequest,
    outgoingRequest,
    isOnline,
    loading: Boolean(detail?.loading),
    error: detail?.error,
    offline: s.offline,
    refresh,
  };
}

export function useContactRequests({ autoFetch = true }: { autoFetch?: boolean } = {}) {
  const s = useContactsStore();

  useEffect(() => {
    if (autoFetch) {
      void contactsStore.fetchRequests({ refresh: s.requestsLoaded });
    }
  }, [autoFetch]);

  const refresh = useCallback(() => contactsStore.fetchRequests({ refresh: true }), []);

  return {
    incoming: s.incomingRequests,
    outgoing: s.outgoingRequests,
    incomingCount: s.incomingRequests.length,
    outgoingCount: s.outgoingRequests.length,
    loading: s.loadingRequests,
    refreshing: s.refreshingRequests,
    loaded: s.requestsLoaded,
    offline: s.offline,
    error: s.requestsError,
    refresh,
  };
}

export function useContactRequestHistory({
  autoFetch = true,
  status,
}: {
  autoFetch?: boolean;
  status?: Exclude<ContactRequestStatus, "pending">;
} = {}) {
  const s = useContactsStore();

  useEffect(() => {
    if (autoFetch) {
      void contactsStore.fetchRequestHistory({
        page: 1,
        refresh: s.historyLoaded,
        status,
      });
    }
  }, [autoFetch, status]);

  const refresh = useCallback(
    () => contactsStore.fetchRequestHistory({ page: 1, refresh: true, status }),
    [status],
  );

  const loadMore = useCallback(() => contactsStore.loadMoreHistory(), []);

  return {
    items: s.historyItems,
    total: s.historyTotal,
    page: s.historyPage,
    totalPages: s.historyTotalPages,
    hasMore: s.historyHasMore,
    loading: s.loadingHistory,
    refreshing: s.refreshingHistory,
    loadingMore: s.loadingMoreHistory,
    loaded: s.historyLoaded,
    offline: s.offline,
    error: s.historyError,
    refresh,
    loadMore,
  };
}

export function useAddContact() {
  const s = useContactsStore();
  const [error, setError] = useState<ContactsApiError | null>(null);

  const addContact = useCallback(
    async (userId: string, nickname?: string | null): Promise<AddContactResult> => {
      setError(null);
      try {
        return await contactsStore.addContact(userId, nickname);
      } catch (err) {
        const normalized = normalizeContactsError(err);
        setError(normalized);
        throw normalized;
      }
    },
    [],
  );

  const isAdding = useCallback(
    (userId: string) => Boolean(s.pendingMutations[`add:${userId.trim()}`]),
    [s.pendingMutations],
  );

  const isPending = useMemo(
    () => Object.keys(s.pendingMutations).some((k) => k.startsWith("add:")),
    [s.pendingMutations],
  );

  return {
    addContact,
    isPending,
    isAdding,
    error,
    resetError: () => setError(null),
  };
}

export function useRemoveContact() {
  const s = useContactsStore();
  const [error, setError] = useState<ContactsApiError | null>(null);

  const removeContact = useCallback(async (userId: string): Promise<RemoveContactResult> => {
    setError(null);
    try {
      return await contactsStore.removeContact(userId);
    } catch (err) {
      const normalized = normalizeContactsError(err);
      setError(normalized);
      throw normalized;
    }
  }, []);

  const isRemoving = useCallback(
    (userId: string) => Boolean(s.pendingMutations[`remove:${userId.trim()}`]),
    [s.pendingMutations],
  );

  const isPending = useMemo(
    () => Object.keys(s.pendingMutations).some((k) => k.startsWith("remove:")),
    [s.pendingMutations],
  );

  return {
    removeContact,
    isPending,
    isRemoving,
    error,
    resetError: () => setError(null),
  };
}

export function useUpdateNickname() {
  const s = useContactsStore();
  const [error, setError] = useState<ContactsApiError | null>(null);

  const updateNickname = useCallback(
    async (userId: string, nickname?: string | null): Promise<UpdateNicknameResult> => {
      setError(null);
      try {
        return await contactsStore.updateNickname(userId, nickname);
      } catch (err) {
        const normalized = normalizeContactsError(err);
        setError(normalized);
        throw normalized;
      }
    },
    [],
  );

  const isUpdating = useCallback(
    (userId: string) => Boolean(s.pendingMutations[`nickname:${userId.trim()}`]),
    [s.pendingMutations],
  );

  const isPending = useMemo(
    () => Object.keys(s.pendingMutations).some((k) => k.startsWith("nickname:")),
    [s.pendingMutations],
  );

  return {
    updateNickname,
    isPending,
    isUpdating,
    error,
    resetError: () => setError(null),
  };
}

export function useSendRequest() {
  const s = useContactsStore();
  const [error, setError] = useState<ContactsApiError | null>(null);

  const sendRequest = useCallback(
    async (userId: string, note?: string): Promise<SendContactRequestResult> => {
      setError(null);
      try {
        return await contactsStore.sendRequest(userId, note);
      } catch (err) {
        const normalized = normalizeContactsError(err);
        setError(normalized);
        throw normalized;
      }
    },
    [],
  );

  const isSending = useCallback(
    (userId: string) => Boolean(s.pendingMutations[`sendReq:${userId.trim()}`]),
    [s.pendingMutations],
  );

  const isPending = useMemo(
    () => Object.keys(s.pendingMutations).some((k) => k.startsWith("sendReq:")),
    [s.pendingMutations],
  );

  return {
    sendRequest,
    isPending,
    isSending,
    error,
    resetError: () => setError(null),
  };
}

export function useAcceptRequest() {
  const s = useContactsStore();
  const [error, setError] = useState<ContactsApiError | null>(null);

  const acceptRequest = useCallback(
    async (requestId: string): Promise<AcceptContactRequestResult> => {
      setError(null);
      try {
        return await contactsStore.acceptRequest(requestId);
      } catch (err) {
        const normalized = normalizeContactsError(err);
        setError(normalized);
        throw normalized;
      }
    },
    [],
  );

  const isAccepting = useCallback(
    (requestId: string) => Boolean(s.pendingMutations[`req:${requestId.trim()}`]),
    [s.pendingMutations],
  );

  const isPending = useMemo(
    () => Object.keys(s.pendingMutations).some((k) => k.startsWith("req:")),
    [s.pendingMutations],
  );

  return {
    acceptRequest,
    isPending,
    isAccepting,
    error,
    resetError: () => setError(null),
  };
}

export function useRejectRequest() {
  const s = useContactsStore();
  const [error, setError] = useState<ContactsApiError | null>(null);

  const rejectRequest = useCallback(
    async (requestId: string): Promise<RejectContactRequestResult> => {
      setError(null);
      try {
        return await contactsStore.rejectRequest(requestId);
      } catch (err) {
        const normalized = normalizeContactsError(err);
        setError(normalized);
        throw normalized;
      }
    },
    [],
  );

  const isRejecting = useCallback(
    (requestId: string) => Boolean(s.pendingMutations[`req:${requestId.trim()}`]),
    [s.pendingMutations],
  );

  const isPending = useMemo(
    () => Object.keys(s.pendingMutations).some((k) => k.startsWith("req:")),
    [s.pendingMutations],
  );

  return {
    rejectRequest,
    isPending,
    isRejecting,
    error,
    resetError: () => setError(null),
  };
}

export function useCancelRequest() {
  const s = useContactsStore();
  const [error, setError] = useState<ContactsApiError | null>(null);

  const cancelRequest = useCallback(
    async (requestId: string): Promise<CancelContactRequestResult> => {
      setError(null);
      try {
        return await contactsStore.cancelRequest(requestId);
      } catch (err) {
        const normalized = normalizeContactsError(err);
        setError(normalized);
        throw normalized;
      }
    },
    [],
  );

  const isCancelling = useCallback(
    (requestId: string) => Boolean(s.pendingMutations[`req:${requestId.trim()}`]),
    [s.pendingMutations],
  );

  const isPending = useMemo(
    () => Object.keys(s.pendingMutations).some((k) => k.startsWith("req:")),
    [s.pendingMutations],
  );

  return {
    cancelRequest,
    isPending,
    isCancelling,
    error,
    resetError: () => setError(null),
  };
}

export function useBulkAddContacts() {
  const s = useContactsStore();
  const [error, setError] = useState<ContactsApiError | null>(null);
  const [result, setResult] = useState<BulkAddContactsResult | null>(null);

  const bulkAddContacts = useCallback(
    async (contactIds: string[]): Promise<BulkAddContactsResult> => {
      setError(null);
      try {
        const res = await contactsStore.bulkAddContacts(contactIds);
        setResult(res);
        return res;
      } catch (err) {
        const normalized = normalizeContactsError(err);
        setError(normalized);
        throw normalized;
      }
    },
    [],
  );

  return {
    bulkAddContacts,
    isPending: Boolean(s.pendingMutations["bulkAdd"]),
    result,
    error,
    reset: () => {
      setError(null);
      setResult(null);
    },
  };
}
