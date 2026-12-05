import {
  useCallback,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import type {
  CreateGroupPayload,
  CreateGroupPollPayload,
  GroupMemberRole,
  SendGroupMessagePayload,
  SendGroupThreadReplyPayload,
  UpdateGroupPayload,
} from "../lib/api/groups.api";
import type {
  DisappearingSeconds,
  UpdateScheduledPayload,
} from "../lib/api/messages.api";
import {
  type GroupChatMessage,
  type GroupsStoreState,
  groupsStore,
} from "../lib/groups/groupsStore";

export function useGroupsStore(): GroupsStoreState {
  return useSyncExternalStore(
    groupsStore.subscribe,
    groupsStore.getState,
    groupsStore.getState,
  );
}

export function useGroupsList({ autoFetch = true }: { autoFetch?: boolean } = {}) {
  const s = useGroupsStore();

  useEffect(() => {
    if (autoFetch) {
      void groupsStore.fetchGroups({ refresh: s.groupsLoaded }).catch(() => {});
      void groupsStore.fetchInvites({ silent: s.invitesLoaded }).catch(() => {});
    }
  }, [autoFetch]);

  const activeGroups = useMemo(
    () => s.groups.filter((g) => !g.isArchived),
    [s.groups],
  );

  const archivedGroups = useMemo(
    () => s.groups.filter((g) => Boolean(g.isArchived)),
    [s.groups],
  );

  const totalUnread = useMemo(
    () => activeGroups.reduce((sum, g) => sum + (g.unreadCount || 0), 0),
    [activeGroups],
  );

  const refresh = useCallback(
    async () => {
      const [groups] = await Promise.all([
        groupsStore.fetchGroups({ refresh: true }),
        groupsStore.fetchInvites({ silent: true }).catch(() => []),
      ]);
      return groups;
    },
    [],
  );

  const acceptInvite = useCallback(
    (inviteId: string) => groupsStore.acceptInvite(inviteId),
    [],
  );

  const declineInvite = useCallback(
    (inviteId: string) => groupsStore.declineInvite(inviteId),
    [],
  );

  const createGroup = useCallback(
    (payload: CreateGroupPayload) => groupsStore.createGroup(payload),
    [],
  );

  const setArchive = useCallback(
    (groupId: string, archived: boolean) =>
      groupsStore.setArchive(groupId, archived),
    [],
  );

  return {
    groups: s.groups,
    activeGroups,
    archivedGroups,
    totalUnread,
    invites: s.invites,
    loadingInvites: s.loadingInvites,
    invitesError: s.invitesError,
    typingByGroup: s.typingByGroup,
    loading: s.loadingGroups,
    refreshing: s.refreshingGroups,
    loaded: s.groupsLoaded,
    offline: s.offline,
    error: s.groupsError,
    refresh,
    acceptInvite,
    declineInvite,
    createGroup,
    setArchive,
  };
}

export function useGroupConversation(
  groupId: string,
  { autoFetch = true }: { autoFetch?: boolean } = {},
) {
  const s = useGroupsStore();
  const gid = String(groupId || "").trim();

  useEffect(() => {
    if (autoFetch && gid) {
      void groupsStore
        .fetchGroupMessages(gid, { refresh: Boolean(s.metaByGroup[gid]?.loaded) })
        .catch(() => {});
      void groupsStore.fetchPinned(gid).catch(() => {});
      void groupsStore.fetchMessageCount(gid).catch(() => 0);
      void groupsStore.fetchActiveLocationShares(gid).catch(() => ({ mine: [], inGroup: [] }));
      void groupsStore.fetchPendingKeys(gid).catch(() => null);
    }
  }, [autoFetch, gid]);

  const group = useMemo(
    () => s.groups.find((g) => String(g.id) === gid) ?? null,
    [s.groups, gid],
  );

  const currentUserId = s.activeUserId;

  const isAdminOrOwner = useMemo(() => {
    if (!group || !currentUserId) return false;
    if (String(group.owner) === String(currentUserId)) return true;
    const me = group.members.find(
      (m) => String(m.userId) === String(currentUserId),
    );
    return me?.role === "admin";
  }, [group, currentUserId]);

  const canPin = useMemo(() => {
    if (!group) return false;
    return group.whoCanPin !== "admins" || isAdminOrOwner;
  }, [group, isAdminOrOwner]);

  const canSend = useMemo(() => {
    if (!group) return true;
    if (group.restrictMessaging) return false;
    if (
      currentUserId &&
      Array.isArray(group.suspendedMembers) &&
      group.suspendedMembers.some((id) => String(id) === String(currentUserId))
    ) {
      return false;
    }
    if (group.whoCanSendMessages === "admins" && !isAdminOrOwner) return false;
    return true;
  }, [group, currentUserId, isAdminOrOwner]);

  const allMessages: GroupChatMessage[] = useMemo(
    () => s.messagesByGroup[gid] || [],
    [s.messagesByGroup, gid],
  );

  const meta = s.metaByGroup[gid];
  const visibleCount = meta?.visibleCount ?? 30;

  const visibleChronological = useMemo(() => {
    if (allMessages.length <= visibleCount) return allMessages;
    return allMessages.slice(allMessages.length - visibleCount);
  }, [allMessages, visibleCount]);

  const invertedMessages = useMemo(
    () => [...visibleChronological].reverse(),
    [visibleChronological],
  );

  const undecryptedCount = useMemo(
    () =>
      allMessages.filter(
        (m) =>
          !m.isDeleted &&
          (m.decryptFailed || m.cryptoState === "decryption_failed"),
      ).length,
    [allMessages],
  );

  const typingMembers = useMemo(() => {
    const map = s.typingByGroup[gid] || {};
    return Object.entries(map).map(([userId, info]) => ({
      userId,
      fullName: info.fullName || "Someone",
    }));
  }, [s.typingByGroup, gid]);

  const refresh = useCallback(
    () => (gid ? groupsStore.fetchGroupMessages(gid, { refresh: true }) : Promise.resolve([])),
    [gid],
  );

  const loadMore = useCallback(
    () => (gid ? groupsStore.loadMoreMessages(gid) : Promise.resolve()),
    [gid],
  );

  const setScreenFocused = useCallback(
    (focused: boolean) => {
      if (gid) groupsStore.setGroupScreenFocus(gid, focused);
    },
    [gid],
  );

  const sendMessage = useCallback(
    (payload: SendGroupMessagePayload, onUploadProgress?: (percent: number) => void) =>
      groupsStore.sendMessage(gid, payload, onUploadProgress),
    [gid],
  );

  const retryMessage = useCallback(
    (clientId: string) => groupsStore.retryMessage(gid, clientId),
    [gid],
  );

  const discardMessage = useCallback(
    (clientId: string) => groupsStore.discardFailedMessage(gid, clientId),
    [gid],
  );

  const editMessage = useCallback(
    (messageId: string, text: string) =>
      groupsStore.editMessage(gid, messageId, text),
    [gid],
  );

  const deleteForMe = useCallback(
    (messageId: string) => groupsStore.deleteForMe(gid, messageId),
    [gid],
  );

  const deleteMessage = useCallback(
    (messageId: string) => groupsStore.deleteMessage(gid, messageId),
    [gid],
  );

  const toggleReaction = useCallback(
    (messageId: string, emoji: string, opts?: { allowMultiple?: boolean }) =>
      groupsStore.toggleReaction(gid, messageId, emoji, opts),
    [gid],
  );

  const togglePin = useCallback(
    (messageId: string) => groupsStore.togglePin(gid, messageId),
    [gid],
  );

  const toggleStar = useCallback(
    (messageId: string) => groupsStore.toggleStar(gid, messageId),
    [gid],
  );

  const createPoll = useCallback(
    (payload: CreateGroupPollPayload) => groupsStore.createPoll(gid, payload),
    [gid],
  );

  const votePoll = useCallback(
    (messageId: string, optionIds: string | string[]) =>
      groupsStore.votePoll(gid, messageId, optionIds),
    [gid],
  );

  const closePoll = useCallback(
    (messageId: string) => groupsStore.closePoll(gid, messageId),
    [gid],
  );

  const openViewOnce = useCallback(
    (messageId: string) => groupsStore.openViewOnce(gid, messageId),
    [gid],
  );

  const setDisappearing = useCallback(
    (seconds: DisappearingSeconds) => groupsStore.setDisappearing(gid, seconds),
    [gid],
  );

  const setArchive = useCallback(
    (archived: boolean) => groupsStore.setArchive(gid, archived),
    [gid],
  );

  const updateGroup = useCallback(
    (payload: UpdateGroupPayload) => groupsStore.updateGroup(gid, payload),
    [gid],
  );

  const addMembers = useCallback(
    (memberIds: string[]) => groupsStore.addMembers(gid, memberIds),
    [gid],
  );

  const removeMember = useCallback(
    (userId: string) => groupsStore.removeMember(gid, userId),
    [gid],
  );

  const changeMemberRole = useCallback(
    (userId: string, role: GroupMemberRole) =>
      groupsStore.changeMemberRole(gid, userId, role),
    [gid],
  );

  const inviteUser = useCallback(
    (userId: string) => groupsStore.inviteUser(gid, userId),
    [gid],
  );

  const leaveGroup = useCallback(() => groupsStore.leaveGroup(gid), [gid]);

  const deleteGroup = useCallback(() => groupsStore.deleteGroup(gid), [gid]);

  const redecrypt = useCallback(() => groupsStore.redecryptGroup(gid), [gid]);

  const syncKeys = useCallback(() => groupsStore.syncGroupKeys(gid), [gid]);

  const rotateKeys = useCallback(() => groupsStore.rotateGroupKeys(gid), [gid]);

  const refreshPendingKeys = useCallback(
    () => groupsStore.fetchPendingKeys(gid),
    [gid],
  );

  const fetchMessageCount = useCallback(
    () => groupsStore.fetchMessageCount(gid),
    [gid],
  );

  const fetchCallHistory = useCallback(
    () => groupsStore.fetchGroupCallHistory(gid),
    [gid],
  );

  const shareCurrentLocation = useCallback(
    (coords: { lat: number; lng: number; accuracy?: number }) =>
      groupsStore.shareCurrentLocation(gid, coords),
    [gid],
  );

  const startLiveLocation = useCallback(
    (
      coords: { lat: number; lng: number; accuracy?: number; heading?: number; speed?: number },
      durationMin: 15 | 60 | 480 = 60,
    ) => groupsStore.startLiveLocation(gid, coords, durationMin),
    [gid],
  );

  const updateLiveLocation = useCallback(
    (
      shareId: string,
      coords: { lat: number; lng: number; accuracy?: number; heading?: number; speed?: number },
    ) => groupsStore.updateLiveLocation(gid, shareId, coords),
    [gid],
  );

  const stopLiveLocation = useCallback(
    (shareId: string) => groupsStore.stopLiveLocation(gid, shareId),
    [gid],
  );

  const emitTyping = useCallback(
    (isTyping: boolean) => {
      if (gid) groupsStore.emitTyping(gid, isTyping);
    },
    [gid],
  );

  const activeShares = s.activeSharesByGroup[gid] || { mine: [], inGroup: [] };
  const myActiveLiveShare = activeShares.mine[0] ?? null;

  return {
    currentUserId,
    group,
    isAdminOrOwner,
    canPin,
    canSend,
    messages: visibleChronological,
    invertedMessages,
    allMessages,
    pinnedMessages: s.pinnedByGroup[gid] || [],
    messageCount: s.messageCountByGroup[gid],
    activeShares,
    myActiveLiveShare,
    callHistory: s.callHistoryByGroup[gid] || [],
    loadingCallHistory: Boolean(s.loadingCallHistoryByGroup[gid]),
    pendingKeys: s.pendingKeysByGroup[gid] ?? null,
    disappearAfter: group?.disappearAfter ?? 0,
    typingMembers,
    undecryptedCount,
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
    deleteMessage,
    toggleReaction,
    togglePin,
    toggleStar,
    createPoll,
    votePoll,
    closePoll,
    openViewOnce,
    setDisappearing,
    setArchive,
    updateGroup,
    addMembers,
    removeMember,
    changeMemberRole,
    inviteUser,
    leaveGroup,
    deleteGroup,
    redecrypt,
    syncKeys,
    rotateKeys,
    refreshPendingKeys,
    fetchMessageCount,
    fetchCallHistory,
    shareCurrentLocation,
    startLiveLocation,
    updateLiveLocation,
    stopLiveLocation,
    emitTyping,
  };
}

export function useGroupThread() {
  const s = useGroupsStore();

  const openThread = useCallback(
    (
      groupId: string,
      parentMessage: Parameters<typeof groupsStore.openThread>[1],
    ) => groupsStore.openThread(groupId, parentMessage),
    [],
  );

  const loadMoreReplies = useCallback(
    () => groupsStore.loadMoreThreadReplies(),
    [],
  );

  const closeThread = useCallback(() => {
    groupsStore.closeThread();
  }, []);

  const sendReply = useCallback(
    (
      groupId: string,
      parentMessageId: string,
      payload: string | SendGroupThreadReplyPayload,
    ) => groupsStore.sendThreadReply(groupId, parentMessageId, payload),
    [],
  );

  return {
    activeThread: s.activeThread,
    openThread,
    loadMoreReplies,
    closeThread,
    sendReply,
  };
}

export function useGroupScheduledMessages(
  groupId: string,
  { autoFetch = true }: { autoFetch?: boolean } = {},
) {
  const s = useGroupsStore();
  const gid = String(groupId || "").trim();

  useEffect(() => {
    if (autoFetch && gid) {
      void groupsStore.fetchScheduled(gid).catch(() => {});
    }
  }, [autoFetch, gid]);

  const scheduled = useMemo(
    () => s.scheduledByGroup[gid] || [],
    [s.scheduledByGroup, gid],
  );

  const schedule = useCallback(
    (payload: { text: string; scheduledFor: string }) =>
      groupsStore.scheduleGroupMessage(gid, payload),
    [gid],
  );

  const update = useCallback(
    (scheduleId: string, patch: UpdateScheduledPayload) =>
      groupsStore.updateScheduled(gid, scheduleId, patch),
    [gid],
  );

  const cancel = useCallback(
    (scheduleId: string) => groupsStore.cancelScheduled(gid, scheduleId),
    [gid],
  );

  const sendNow = useCallback(
    (scheduleId: string) => groupsStore.sendScheduledNow(gid, scheduleId),
    [gid],
  );

  const refresh = useCallback(() => groupsStore.fetchScheduled(gid), [gid]);

  return {
    scheduled,
    loading: Boolean(s.loadingScheduledByGroup[gid]),
    schedule,
    update,
    cancel,
    sendNow,
    refresh,
  };
}
