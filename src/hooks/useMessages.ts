import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type CreatePollPayload,
  type DisappearingSeconds,
  type ReportUserPayload,
  type ScheduleMessagePayload,
  type SearchMessageResult,
  type SendMessagePayload,
  type SendThreadReplyPayload,
  type UpdateScheduledPayload,
  SEARCH_MIN_LENGTH,
  isCanceledError,
  messagesApi,
  normalizeMessagesError,
} from "../lib/api/messages.api";
import {
  type ChatMessage,
  type MessagesStoreState,
  messagesStore,
} from "../lib/messages/messagesStore";

export function useMessagesStore(): MessagesStoreState {
  return useSyncExternalStore(
    messagesStore.subscribe,
    messagesStore.getState,
    messagesStore.getState,
  );
}

export function useChatSidebar({ autoFetch = true }: { autoFetch?: boolean } = {}) {
  const s = useMessagesStore();

  useEffect(() => {
    if (autoFetch) {
      void messagesStore.fetchSidebar({ refresh: s.sidebarLoaded });
    }
  }, [autoFetch]);

  const activeChats = useMemo(
    () => s.sidebar.filter((c) => !c.isArchived),
    [s.sidebar],
  );

  const archivedChats = useMemo(
    () => s.sidebar.filter((c) => Boolean(c.isArchived)),
    [s.sidebar],
  );

  const totalUnread = useMemo(
    () => activeChats.reduce((sum, item) => sum + (item.unreadCount || 0), 0),
    [activeChats],
  );

  const refresh = useCallback(() => messagesStore.fetchSidebar({ refresh: true }), []);
  const setArchive = useCallback(
    (userId: string, archived: boolean) => messagesStore.setArchive(userId, archived),
    [],
  );

  return {
    chats: s.sidebar,
    activeChats,
    archivedChats,
    totalUnread,
    pinnedChatIds: s.pinnedChatIds,
    mutedChatIds: s.mutedChatIds,
    typingByUser: s.typingByUser,
    loading: s.loadingSidebar,
    refreshing: s.refreshingSidebar,
    loaded: s.sidebarLoaded,
    offline: s.offline,
    error: s.sidebarError,
    refresh,
    setArchive,
  };
}

export function useConversation(
  userId: string,
  { autoFetch = true }: { autoFetch?: boolean } = {},
) {
  const s = useMessagesStore();
  const cid = String(userId || "").trim();

  useEffect(() => {
    if (autoFetch && cid) {
      void messagesStore.fetchConversation(cid, {
        refresh: Boolean(s.conversationMeta[cid]?.loaded),
      });
      void messagesStore.fetchPinned(cid).catch(() => {});
      void messagesStore.fetchDisappearing(cid).catch(() => {});
    }
  }, [autoFetch, cid]);

  const allMessages: ChatMessage[] = useMemo(
    () => s.conversations[cid] || [],
    [s.conversations, cid],
  );

  const meta = s.conversationMeta[cid];
  const visibleCount = meta?.visibleCount ?? 30;
  const visibleChronological = useMemo(() => {
    if (allMessages.length <= visibleCount) return allMessages;
    return allMessages.slice(allMessages.length - visibleCount);
  }, [allMessages, visibleCount]);

  // Inverted list expects newest first
  const invertedMessages = useMemo(
    () => [...visibleChronological].reverse(),
    [visibleChronological],
  );

  const refresh = useCallback(
    () => (cid ? messagesStore.fetchConversation(cid, { refresh: true }) : Promise.resolve([])),
    [cid],
  );

  const loadMore = useCallback(
    () => (cid ? messagesStore.loadMoreMessages(cid) : Promise.resolve()),
    [cid],
  );

  const setScreenFocused = useCallback(
    (focused: boolean) => {
      if (cid) messagesStore.setChatScreenFocus(cid, focused);
    },
    [cid],
  );

  const sendMessage = useCallback(
    (payload: SendMessagePayload, onUploadProgress?: (percent: number) => void) =>
      messagesStore.sendMessage(cid, payload, onUploadProgress),
    [cid],
  );

  const retryMessage = useCallback(
    (clientId: string) => messagesStore.retryMessage(cid, clientId),
    [cid],
  );

  const discardMessage = useCallback(
    (clientId: string) => messagesStore.discardFailedMessage(cid, clientId),
    [cid],
  );

  const editMessage = useCallback(
    (messageId: string, text: string) =>
      messagesStore.editMessage(cid, messageId, text),
    [cid],
  );

  const deleteForMe = useCallback(
    (messageId: string) => messagesStore.deleteForMe(cid, messageId),
    [cid],
  );

  const deleteForEveryone = useCallback(
    (messageId: string) => messagesStore.deleteForEveryone(cid, messageId),
    [cid],
  );

  const toggleReaction = useCallback(
    (messageId: string, emoji: string, opts?: { allowMultiple?: boolean }) =>
      messagesStore.toggleReaction(cid, messageId, emoji, opts),
    [cid],
  );

  const togglePin = useCallback(
    (messageId: string) => messagesStore.togglePin(cid, messageId),
    [cid],
  );

  const createPoll = useCallback(
    (payload: Omit<CreatePollPayload, "receiverId">) =>
      messagesStore.createPoll({ ...payload, receiverId: cid }),
    [cid],
  );

  const votePoll = useCallback(
    (messageId: string, optionIds: string | string[]) =>
      messagesStore.votePoll(cid, messageId, optionIds),
    [cid],
  );

  const closePoll = useCallback(
    (messageId: string) => messagesStore.closePoll(messageId),
    [],
  );

  const openViewOnce = useCallback(
    (messageId: string) => messagesStore.openViewOnce(cid, messageId),
    [cid],
  );

  const setDisappearing = useCallback(
    (seconds: DisappearingSeconds) => messagesStore.setDisappearing(cid, seconds),
    [cid],
  );

  const setArchive = useCallback(
    (archived: boolean) => messagesStore.setArchive(cid, archived),
    [cid],
  );

  const reportUser = useCallback(
    (payload: ReportUserPayload) => messagesStore.reportUser(cid, payload),
    [cid],
  );

  const emitTyping = useCallback(
    (isTyping: boolean) => {
      if (cid) messagesStore.emitTyping(cid, isTyping);
    },
    [cid],
  );

  return {
    currentUserId: s.activeUserId,
    activeLocationShares: s.activeLocationShares,
    messages: visibleChronological,
    invertedMessages,
    allMessages,
    pinnedMessages: s.pinnedByChat[cid] || [],
    disappearAfter: s.disappearingByChat[cid] ?? 0,
    isPeerTyping: Boolean(s.typingByUser[cid]),
    loading: meta?.loading ?? false,
    refreshing: meta?.refreshing ?? false,
    loadingMore: meta?.loadingMore ?? false,
    hasMore: allMessages.length > visibleCount || Boolean(meta?.hasMore),
    loaded: meta?.loaded ?? false,
    locked: meta?.locked ?? false,
    offline: s.offline,
    error: meta?.error,
    refresh,
    loadMore,
    setScreenFocused,
    sendMessage,
    retryMessage,
    discardMessage,
    editMessage,
    deleteForMe,
    deleteForEveryone,
    toggleReaction,
    togglePin,
    createPoll,
    votePoll,
    closePoll,
    openViewOnce,
    setDisappearing,
    setArchive,
    reportUser,
    emitTyping,
  };
}

export function useChatSearch(userId: string, { debounceMs = 250 }: { debounceMs?: number } = {}) {
  const s = useMessagesStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchMessageResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const activeUidRef = useRef<string | null>(s.activeUserId);

  const trimmed = query.trim();
  const isSearchActive = trimmed.length >= SEARCH_MIN_LENGTH;

  useEffect(() => {
    if (activeUidRef.current !== s.activeUserId) {
      activeUidRef.current = s.activeUserId;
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
    abortRef.current?.abort();
    if (!userId || !isSearchActive) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }

    const seq = ++seqRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);

    const timer = setTimeout(async () => {
      try {
        const res = await messagesApi.searchMessages(
          userId,
          trimmed,
          { limit: 50 },
          { signal: controller.signal },
        );
        if (seq !== seqRef.current || controller.signal.aborted) return;
        setResults(res);
        setLoading(false);
      } catch (err) {
        if (seq !== seqRef.current || isCanceledError(err)) return;
        setError(normalizeMessagesError(err).message);
        setLoading(false);
      }
    }, debounceMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [userId, trimmed, isSearchActive, debounceMs]);

  return {
    query,
    setQuery,
    results,
    loading,
    error,
    isSearchActive,
  };
}

export function useThread() {
  const s = useMessagesStore();

  const openThread = useCallback(
    (chatId: string, parentMessage: Parameters<typeof messagesStore.openThread>[1]) =>
      messagesStore.openThread(chatId, parentMessage),
    [],
  );

  const closeThread = useCallback(() => {
    messagesStore.closeThread();
  }, []);

  const sendReply = useCallback(
    (parentMessageId: string, payload: string | SendThreadReplyPayload) =>
      messagesStore.sendThreadReply(parentMessageId, payload),
    [],
  );

  return {
    activeThread: s.activeThread,
    openThread,
    closeThread,
    sendReply,
  };
}

export function useScheduledMessages(userId?: string, { autoFetch = true } = {}) {
  const s = useMessagesStore();

  useEffect(() => {
    if (autoFetch) {
      void messagesStore.fetchScheduled(userId).catch(() => {});
    }
  }, [autoFetch, userId]);

  const items = useMemo(
    () =>
      userId
        ? s.scheduled.filter((it) => String(it.receiverId || "") === String(userId))
        : s.scheduled,
    [s.scheduled, userId],
  );

  const schedule = useCallback(
    (targetUserId: string, payload: ScheduleMessagePayload) =>
      messagesStore.scheduleMessage(targetUserId, payload),
    [],
  );

  const update = useCallback(
    (scheduleId: string, patch: UpdateScheduledPayload) =>
      messagesStore.updateScheduled(scheduleId, patch),
    [],
  );

  const cancel = useCallback(
    (scheduleId: string) => messagesStore.cancelScheduled(scheduleId),
    [],
  );

  const sendNow = useCallback(
    (scheduleId: string) => messagesStore.sendScheduledNow(scheduleId),
    [],
  );

  const refresh = useCallback(
    () => messagesStore.fetchScheduled(userId),
    [userId],
  );

  return {
    scheduled: items,
    loading: s.loadingScheduled,
    loaded: s.scheduledLoaded,
    schedule,
    update,
    cancel,
    sendNow,
    refresh,
  };
}
