import { AppState, type AppStateStatus } from "react-native";
import {
  GROUP_MAX_PINS,
  type CreateGroupPayload,
  type CreateGroupPollPayload,
  type GroupCallHistoryItem,
  type GroupInviteItem,
  type GroupLocationShare,
  type GroupMemberRole,
  type GroupMemberView,
  type GroupMessageView,
  type GroupPollActionResponse,
  type GroupSummary,
  type GroupThreadResponse,
  type PendingGroupKeysPayload,
  type ScheduleGroupMessagePayload,
  type SendGroupMessagePayload,
  type SendGroupThreadReplyPayload,
  type TogglePinGroupMessageResponse,
  type ToggleStarGroupMessageResponse,
  type UpdateGroupPayload,
  groupsApi,
  normalizeGroupSummary,
} from "../api/groups.api";
import {
  type DisappearingSeconds,
  type MessageReaction,
  type MessageStatus,
  type PollData,
  type ReactionDetailsResponse,
  type ScheduledMessageRecord,
  type ToggleReactionResponse,
  type UpdateScheduledPayload,
  normalizeMessagesError,
} from "../api/messages.api";
import { scheduledApi } from "../api/scheduled.api";
import {
  buildGroupKeyEntries,
  clearAllGroupKeyCache,
  decryptGroupEdit,
  decryptGroupList,
  decryptGroupMessage,
  decryptGroupPreview,
  decryptGroupText,
  encryptGroupText,
  forgetGroupKeys,
  getGroupLatestVersion,
  loadGroupKeys,
  prepareGroupKeys,
  rotateGroupKey,
  shareGroupKeyWith,
  syncPendingGroupKeys,
} from "../e2ee/e2eeGroup";
import { rekeyCachedPlaintext, setCachedPlaintext } from "../e2ee/e2eeKeyStore";
import { E2EE_STATUS, mobileE2EEManager } from "../e2ee/e2eeManager";
import type { MessageCryptoState } from "../e2ee/e2eeMessages";
import type { EncryptedMediaMetadata } from "../e2ee/e2eeCrypto";
import {
  applyMobileDecryptedMediaUrl,
  prepareEncryptedMobileUpload,
  type PreparedEncryptedMobileUpload,
} from "../e2ee/e2eeMedia";
import { chatLockManager } from "../messages/chatLockManager";
import { privacyStore } from "../privacy/privacyStore";
import { notificationSocket } from "../realtime/notificationSocket";
import { authState } from "../storage/authState";
import { tokenStorage } from "../storage/tokenStorage";

const DEFAULT_PAGE_SIZE = 30;
const DISAPPEARING_SWEEP_MS = 5000;
const TYPING_TTL_MS = 4500;

export type GroupClientMessageStatus = MessageStatus | "sending" | "failed";

export type GroupChatMessage = Omit<GroupMessageView, "status"> & {
  status: GroupClientMessageStatus;
  clientId?: string;
  _optimistic?: boolean;
  uploadProgress?: number;
  localPreviewUri?: string;
  sendError?: string | null;
  _pendingPayload?: SendGroupMessagePayload;
  decrypted?: boolean;
  decryptFailed?: boolean;
  decryptError?: string | null;
  legacyUndecryptable?: boolean;
  cryptoState?: MessageCryptoState;
  encryptedMediaMeta?: EncryptedMediaMetadata | null;
  _cipher?: string;
};

export type GroupConversationMeta = {
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  loaded: boolean;
  hasMore: boolean;
  pageSize: number;
  visibleCount: number;
  error?: string;
  fetchedAt: number;
  locked: boolean;
};

export type ActiveGroupThreadState = {
  parentId: string;
  groupId: string;
  parentMessage: GroupChatMessage;
  replies: GroupChatMessage[];
  totalReplies: number;
  page: number;
  limit: number;
  totalPages: number;
  loading: boolean;
  loadingMore: boolean;
  sending: boolean;
  error?: string;
};

export type GroupsStoreState = {
  activeUserId: string | null;
  groups: GroupSummary[];
  groupsLoaded: boolean;
  loadingGroups: boolean;
  refreshingGroups: boolean;
  groupsError?: string;
  offline: boolean;
  invites: GroupInviteItem[];
  loadingInvites: boolean;
  invitesLoaded: boolean;
  invitesError?: string;
  messagesByGroup: Record<string, GroupChatMessage[]>;
  metaByGroup: Record<string, GroupConversationMeta>;
  messageCountByGroup: Record<string, number>;
  pinnedByGroup: Record<string, GroupChatMessage[]>;
  typingByGroup: Record<string, Record<string, { fullName?: string }>>;
  scheduledByGroup: Record<string, ScheduledMessageRecord[]>;
  loadingScheduledByGroup: Record<string, boolean>;
  activeSharesByGroup: Record<
    string,
    { mine: GroupLocationShare[]; inGroup: GroupLocationShare[] }
  >;
  callHistoryByGroup: Record<string, GroupCallHistoryItem[]>;
  loadingCallHistoryByGroup: Record<string, boolean>;
  pendingKeysByGroup: Record<string, PendingGroupKeysPayload | null>;
  activeThread: ActiveGroupThreadState | null;
  activeGroupId: string | null;
  isScreenFocused: boolean;
  isAppForeground: boolean;
};

const createEmptyMeta = (): GroupConversationMeta => ({
  loading: false,
  refreshing: false,
  loadingMore: false,
  loaded: false,
  hasMore: false,
  pageSize: DEFAULT_PAGE_SIZE,
  visibleCount: DEFAULT_PAGE_SIZE,
  fetchedAt: 0,
  locked: false,
});

const createInitialState = (
  activeUserId: string | null = null,
): GroupsStoreState => ({
  activeUserId,
  groups: [],
  groupsLoaded: false,
  loadingGroups: false,
  refreshingGroups: false,
  groupsError: undefined,
  offline: false,
  invites: [],
  loadingInvites: false,
  invitesLoaded: false,
  invitesError: undefined,
  messagesByGroup: {},
  metaByGroup: {},
  messageCountByGroup: {},
  pinnedByGroup: {},
  typingByGroup: {},
  scheduledByGroup: {},
  loadingScheduledByGroup: {},
  activeSharesByGroup: {},
  callHistoryByGroup: {},
  loadingCallHistoryByGroup: {},
  pendingKeysByGroup: {},
  activeThread: null,
  activeGroupId: null,
  isScreenFocused: false,
  isAppForeground:
    typeof AppState?.currentState === "string"
      ? AppState.currentState === "active"
      : true,
});

let state: GroupsStoreState = createInitialState(null);
const listeners = new Set<() => void>();
const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const fetchSeq = new Map<string, number>();
const viewOnceInFlight = new Set<string>();
const starInFlight = new Set<string>();
const voteInFlight = new Set<string>();
const reactInFlight = new Set<string>();
const seenInFlight = new Set<string>();
const seenDirty = new Set<string>();

let lifecycleInitialized = false;
let socketUnsubscribe: (() => void) | null = null;
let tokenUnsubscribe: (() => void) | null = null;
let authUnsubscribe: (() => void) | null = null;
let e2eeUnsubscribe: (() => void) | null = null;
const activeGroupLocationFetches = new Map<string, ReturnType<typeof groupsApi.getActiveGroupLocationShares>>();
let appStateSub: { remove?: () => void } | null = null;
let disappearingInterval: ReturnType<typeof setInterval> | null = null;

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

function setState(
  updater:
    | Partial<GroupsStoreState>
    | ((prev: GroupsStoreState) => GroupsStoreState),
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
            const B = (globalThis as {
              Buffer?: {
                from: (v: string, enc: string) => { toString: (enc: string) => string };
              };
            }).Buffer;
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

function sortMessagesChronologically(
  list: GroupChatMessage[],
): GroupChatMessage[] {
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

function sortGroupsByActivity(groups: GroupSummary[]): GroupSummary[] {
  return [...groups].sort((a, b) => {
    const ta = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
    const tb = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
    return tb - ta;
  });
}

function normalizeIncomingMessage(
  raw: GroupMessageView,
  uid: string | null,
): GroupChatMessage {
  const viewedBy = Array.isArray(raw.viewOnceViewedBy)
    ? raw.viewOnceViewedBy.map(String)
    : [];
  const viewedByMe = Boolean(uid && viewedBy.includes(String(uid)));
  const viewOnceExpired = Boolean(raw.viewOnceExpired || (raw.isViewOnce && viewedByMe));
  return {
    ...(raw as GroupChatMessage),
    id: String(raw.id || raw._id || ""),
    status: (raw.status as GroupClientMessageStatus) || "sent",
    viewOnceExpired,
    ...(viewOnceExpired
      ? { image: null, video: null, file: null, audio: null }
      : {}),
  };
}

function mergeGroupMessages(
  serverMsgs: GroupMessageView[],
  existing: GroupChatMessage[],
  uid: string | null,
): GroupChatMessage[] {
  const byId = new Map<string, GroupChatMessage>();
  const seenClientIds = new Set<string>();

  for (const raw of serverMsgs) {
    const localExisting =
      existing.find(
        (m) =>
          sameId(m.id, raw.id || raw._id) ||
          (raw.clientId && m.clientId === raw.clientId),
      ) ?? null;
    const rawMsg = normalizeIncomingMessage(raw, uid);
    const useLocalPlaintext = Boolean(
      localExisting?.decrypted &&
        localExisting.text &&
        !localExisting.decryptFailed &&
        rawMsg.decryptFailed &&
        localExisting.editedAt === raw.editedAt,
    );
    const normalized: GroupChatMessage = {
      ...rawMsg,
      isForwarded: rawMsg.isForwarded ?? localExisting?.isForwarded ?? false,
      ...(localExisting?.viewOnceExpired
        ? {
            viewOnceExpired: true,
            image: null,
            video: null,
            file: null,
            audio: null,
          }
        : {}),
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
    if (local.clientId && seenClientIds.has(local.clientId)) continue;
    if (byId.has(String(local.id))) continue;
    if (local.status === "sending" || local.status === "failed" || local._optimistic) {
      byId.set(String(local.id), local);
    }
  }

  return sortMessagesChronologically(Array.from(byId.values()));
}

function upsertMessageInGroup(groupId: string, incoming: GroupChatMessage) {
  const gid = String(groupId);
  setState((prev) => {
    const list = prev.messagesByGroup[gid] || [];
    const idx = list.findIndex(
      (m) =>
        sameId(m.id, incoming.id) ||
        (incoming.clientId && m.clientId === incoming.clientId),
    );
    let nextList: GroupChatMessage[];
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
    const meta = prev.metaByGroup[gid] || createEmptyMeta();
    return {
      ...prev,
      messagesByGroup: {
        ...prev.messagesByGroup,
        [gid]: sortMessagesChronologically(nextList),
      },
      metaByGroup: {
        ...prev.metaByGroup,
        [gid]: {
          ...meta,
          visibleCount: Math.max(meta.visibleCount, meta.pageSize),
        },
      },
    };
  });
}

function patchMessageAcrossGroups(
  messageId: string,
  updater: (msg: GroupChatMessage) => GroupChatMessage | null,
) {
  setState((prev) => {
    let changed = false;
    const nextMsgs: Record<string, GroupChatMessage[]> = {};
    for (const [gid, list] of Object.entries(prev.messagesByGroup)) {
      let gChanged = false;
      const updatedList: GroupChatMessage[] = [];
      for (const m of list) {
        if (sameId(m.id, messageId)) {
          const res = updater(m);
          gChanged = true;
          changed = true;
          if (res !== null) updatedList.push(res);
        } else {
          updatedList.push(m);
        }
      }
      nextMsgs[gid] = gChanged ? updatedList : list;
    }

    let nextPinned = prev.pinnedByGroup;
    const nextPinnedCopy: Record<string, GroupChatMessage[]> = {};
    let pinnedChanged = false;
    for (const [gid, list] of Object.entries(prev.pinnedByGroup)) {
      let gChanged = false;
      const updatedList: GroupChatMessage[] = [];
      for (const m of list) {
        if (sameId(m.id, messageId)) {
          const res = updater(m);
          gChanged = true;
          pinnedChanged = true;
          if (res !== null && res.isPinned && !res.isDeleted) updatedList.push(res);
        } else {
          updatedList.push(m);
        }
      }
      nextPinnedCopy[gid] = gChanged ? updatedList : list;
    }
    if (pinnedChanged) nextPinned = nextPinnedCopy;

    let nextThread = prev.activeThread;
    if (nextThread) {
      if (sameId(nextThread.parentMessage.id, messageId)) {
        const res = updater(nextThread.parentMessage);
        if (res) {
          nextThread = { ...nextThread, parentMessage: res };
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
      messagesByGroup: changed ? nextMsgs : prev.messagesByGroup,
      pinnedByGroup: nextPinned,
      activeThread: nextThread,
    };
  });
}

function patchMessageInGroupState(
  groupId: string,
  clientId: string,
  patch: Partial<GroupChatMessage>,
) {
  const gid = String(groupId);
  setState((prev) => ({
    ...prev,
    messagesByGroup: {
      ...prev.messagesByGroup,
      [gid]: (prev.messagesByGroup[gid] || []).map((m) =>
        m.clientId === clientId ? { ...m, ...patch } : m,
      ),
    },
  }));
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

function isGroupEncrypted(groupId: string, extra?: Partial<GroupChatMessage>): boolean {
  const gid = String(groupId);
  const group = state.groups.find((g) => sameId(g.id, gid));
  return Boolean(
    group?.e2ee ||
      (group?.latestKeyVersion ?? 0) > 0 ||
      getGroupLatestVersion(gid) > 0 ||
      extra?.encrypted ||
      extra?.e2ee ||
      extra?.iv,
  );
}

async function decryptScheduledListForGroup(
  groupId: string,
  items: ScheduledMessageRecord[],
): Promise<ScheduledMessageRecord[]> {
  const gid = String(groupId);
  await loadGroupKeys(gid).catch(() => 0);
  return Promise.all(
    items.map(async (item) => {
      if (item.e2ee && item.iv && item.groupKeyVersion != null && item.text) {
        try {
          const plain = await decryptGroupText(
            gid,
            Number(item.groupKeyVersion),
            item.text,
            item.iv,
            {
              ...item,
              senderId: item.senderId ?? state.activeUserId,
            },
          );
          return { ...item, text: plain, decrypted: true };
        } catch {
          return { ...item, text: "(Encrypted message)", decrypted: false };
        }
      }
      return item;
    }),
  );
}

function clearAllTypingTimers() {
  for (const timer of typingTimers.values()) {
    clearTimeout(timer);
  }
  typingTimers.clear();
}

function startDisappearingTimerIfNeeded() {
  if (disappearingInterval || listeners.size === 0) return;
  disappearingInterval = setInterval(() => {
    groupsStore.purgeExpired();
  }, DISAPPEARING_SWEEP_MS);
}

function stopDisappearingTimerIfIdle() {
  if (listeners.size === 0 && disappearingInterval) {
    clearInterval(disappearingInterval);
    disappearingInterval = null;
  }
}

export function ensureGroupsLifecycleInitialized() {
  if (lifecycleInitialized) return;
  lifecycleInitialized = true;

  void resolveCurrentUserId().then((uid) => {
    if (uid && !state.activeUserId) {
      setState({ activeUserId: uid });
    }
  });

  tokenUnsubscribe = tokenStorage.subscribe(() => {
    void resolveCurrentUserId().then((nextUid) => {
      if (!nextUid) {
        groupsStore.reset();
      } else if (state.activeUserId && state.activeUserId !== nextUid) {
        groupsStore.reset();
        setState({ activeUserId: nextUid });
        void groupsStore.fetchGroups({ silent: true });
      } else if (!state.activeUserId && nextUid) {
        setState({ activeUserId: nextUid });
      }
    });
  });

  if (typeof authState?.subscribe === "function") {
    authUnsubscribe = authState.subscribe((isAuthed) => {
      if (!isAuthed) {
        groupsStore.reset();
      }
    });
  }

  e2eeUnsubscribe = mobileE2EEManager.subscribe((nextStatus) => {
    if (nextStatus === E2EE_STATUS.NOT_CONFIGURED) {
      clearAllGroupKeyCache();
      return;
    }
    if (nextStatus === E2EE_STATUS.READY && state.activeUserId) {
      void groupsStore.redecryptFailed();
    }
  });

  if (AppState?.addEventListener) {
    appStateSub = AppState.addEventListener("change", (next: AppStateStatus) => {
      const fg = next === "active";
      setState({ isAppForeground: fg });
      if (fg && state.activeUserId && state.activeGroupId) {
        void groupsStore.fetchGroupMessages(state.activeGroupId, { refresh: true }).catch(() => {});
      }
    });
  }

  socketUnsubscribe = notificationSocket.subscribe({
    onConnected: () => {
      if (state.activeUserId) {
        void groupsStore.fetchGroups({ silent: true }).catch(() => {});
        if (state.activeGroupId) {
          void groupsStore.fetchGroupMessages(state.activeGroupId, { refresh: true }).catch(() => {});
        }
      }
    },
    onGroupCreated: (payload) => {
      const gid = String(payload?.id || payload?._id || "");
      if (!gid) return;
      void groupsStore.fetchGroups({ silent: true }).catch(() => {});
    },
    onGroupUpdated: (payload) => {
      const gid = String(payload?.id || payload?._id || payload?.groupId || "");
      if (!gid) return;
      const normalized = normalizeGroupSummary(payload as Record<string, unknown>);
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          sameId(g.id, gid)
            ? {
                ...g,
                ...(payload.name !== undefined ? { name: normalized.name } : {}),
                ...(payload.avatar !== undefined ? { avatar: normalized.avatar } : {}),
                ...(payload.whoCanPin !== undefined
                  ? { whoCanPin: normalized.whoCanPin }
                  : {}),
                ...(payload.whoCanSendMessages !== undefined
                  ? { whoCanSendMessages: normalized.whoCanSendMessages }
                  : {}),
                ...(payload.mentionAllPermission !== undefined
                  ? { mentionAllPermission: normalized.mentionAllPermission }
                  : {}),
                ...(payload.latestKeyVersion !== undefined ||
                payload.keyVersion !== undefined
                  ? { latestKeyVersion: normalized.latestKeyVersion }
                  : {}),
                ...(payload.keyRotationPending !== undefined
                  ? { keyRotationPending: Boolean(payload.keyRotationPending) }
                  : {}),
                ...(payload.archived !== undefined || payload.isArchived !== undefined
                  ? { isArchived: normalized.isArchived }
                  : {}),
                ...(Array.isArray(payload.members)
                  ? {
                      members: normalized.members,
                      memberCount: normalized.members.length,
                    }
                  : {}),
                ...(payload.owner !== undefined && normalized.owner
                  ? { owner: normalized.owner }
                  : {}),
              }
            : g,
        ),
      }));
      if (state.activeGroupId === gid) {
        void syncPendingGroupKeys(gid).catch(() => {});
      }
    },
    onGroupJoined: ({ groupId }) => {
      if (!groupId) return;
      void groupsStore.fetchGroups({ silent: true }).catch(() => {});
      void groupsStore.fetchInvites({ silent: true }).catch(() => {});
      void prepareGroupKeys(groupId).catch(() => 0);
    },
    onGroupInviteReceived: () => {
      void groupsStore.fetchInvites({ silent: true }).catch(() => {});
    },
    onGroupDeleted: ({ groupId }) => {
      forgetGroupKeys(groupId);
      setState((prev) => {
        const nextMsgs = { ...prev.messagesByGroup };
        delete nextMsgs[groupId];
        return {
          ...prev,
          groups: prev.groups.filter((g) => !sameId(g.id, groupId)),
          messagesByGroup: nextMsgs,
          activeThread:
            prev.activeThread && sameId(prev.activeThread.groupId, groupId)
              ? null
              : prev.activeThread,
        };
      });
    },
    onGroupRemoved: ({ groupId }) => {
      forgetGroupKeys(groupId);
      setState((prev) => ({
        ...prev,
        groups: prev.groups.filter((g) => !sameId(g.id, groupId)),
        activeThread:
          prev.activeThread && sameId(prev.activeThread.groupId, groupId)
            ? null
            : prev.activeThread,
      }));
    },
    onGroupKeysUpdated: ({ groupId }) => {
      void (async () => {
        await loadGroupKeys(groupId, { force: true }).catch(() => 0);
        await groupsStore.redecryptGroup(groupId);
      })();
    },
    onGroupKeysNeeded: ({ groupId }) => {
      void syncPendingGroupKeys(groupId).catch(() => {});
    },
    onGroupKeyRotationRequired: ({ groupId }) => {
      const grp = state.groups.find((g) => sameId(g.id, groupId));
      const memberIds = (grp?.members || []).map((m) => m.userId);
      if (memberIds.length > 0) {
        void rotateGroupKey(groupId, memberIds).catch(() => {});
      }
    },
    onGroupArchiveChanged: ({ groupId, archived }) => {
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          sameId(g.id, groupId) ? { ...g, isArchived: Boolean(archived) } : g,
        ),
      }));
    },
    onGroupLocationUpdate: ({
      groupId,
      shareId,
      sharerId,
      lat,
      lng,
      accuracy,
      heading,
      speed,
      updatedAt,
    }) => {
      const gid = String(groupId || "");
      const sid = String(shareId || "");
      if (!gid || !sid) return;
      setState((prev) => {
        const cur = prev.activeSharesByGroup[gid] || { mine: [], inGroup: [] };
        const patchList = (list: GroupLocationShare[]) =>
          list.map((s) =>
            sameId(s._id || s.id, sid)
              ? {
                  ...s,
                  lastLocation: { lat, lng, accuracy, heading, speed, updatedAt },
                }
              : s,
          );
        const existingMsgs = prev.messagesByGroup[gid];
        const nextMsgs = existingMsgs
          ? {
              ...prev.messagesByGroup,
              [gid]: existingMsgs.map((m) =>
                m.location?.shareId && sameId(m.location.shareId, sid)
                  ? {
                      ...m,
                      location: {
                        ...m.location,
                        lat,
                        lng,
                        accuracy: accuracy ?? m.location.accuracy,
                      },
                    }
                  : m,
              ),
            }
          : prev.messagesByGroup;
        const known =
          cur.mine.some((s) => sameId(s._id || s.id, sid)) ||
          cur.inGroup.some((s) => sameId(s._id || s.id, sid));
        const nextInGroup = known
          ? patchList(cur.inGroup)
          : sameId(sharerId, prev.activeUserId)
            ? cur.inGroup
            : [
                ...cur.inGroup,
                {
                  id: sid,
                  _id: sid,
                  groupId: gid,
                  sharerId,
                  status: "active" as const,
                  expiresAt: null,
                  lastLocation: { lat, lng, accuracy, heading, speed, updatedAt },
                },
              ];
        return {
          ...prev,
          messagesByGroup: nextMsgs,
          activeSharesByGroup: {
            ...prev.activeSharesByGroup,
            [gid]: { mine: patchList(cur.mine), inGroup: nextInGroup },
          },
        };
      });
    },
    onGroupLocationEnded: ({ groupId, shareId }) => {
      const gid = String(groupId || "");
      const sid = String(shareId || "");
      if (!gid || !sid) return;
      setState((prev) => {
        const cur = prev.activeSharesByGroup[gid] || { mine: [], inGroup: [] };
        const existingMsgs = prev.messagesByGroup[gid];
        const nextMsgs = existingMsgs
          ? {
              ...prev.messagesByGroup,
              [gid]: existingMsgs.map((m) =>
                m.location?.shareId && sameId(m.location.shareId, sid) && m.location
                  ? { ...m, location: { ...m.location, isLive: false } }
                  : m,
              ),
            }
          : prev.messagesByGroup;
        return {
          ...prev,
          messagesByGroup: nextMsgs,
          activeSharesByGroup: {
            ...prev.activeSharesByGroup,
            [gid]: {
              mine: cur.mine.filter((s) => !sameId(s._id || s.id, sid)),
              inGroup: cur.inGroup.filter((s) => !sameId(s._id || s.id, sid)),
            },
          },
        };
      });
    },
    onGroupNewMessage: (payload) => {
      if (!payload || typeof payload !== "object") return;
      if (payload.parentMessageId) return;
      const gid = String(payload.groupId || "");
      if (!gid) return;
      if (chatLockManager.isChatLocked(gid) || payload.isLocked) return;

      const uid = state.activeUserId;
      const normalized = normalizeIncomingMessage(payload as GroupMessageView, uid);
      const isEnc = Boolean(
        (normalized.encrypted || normalized.e2ee || normalized.iv) &&
          !normalized.isDeleted &&
          normalized.text,
      );

      // Clear typing indicator for sender
      if (normalized.senderId) {
        setState((prev) => {
          const groupTyping = prev.typingByGroup[gid];
          if (!groupTyping || !groupTyping[String(normalized.senderId)]) return prev;
          const copy = { ...groupTyping };
          delete copy[String(normalized.senderId)];
          return {
            ...prev,
            typingByGroup: { ...prev.typingByGroup, [gid]: copy },
          };
        });
      }

      if (isEnc) {
        const placeholder: GroupChatMessage = {
          ...normalized,
          text: "",
          _cipher: normalized.text,
          decrypted: false,
          decryptFailed: false,
          cryptoState: "decrypting",
        };
        upsertMessageInGroup(gid, placeholder);
        void (async () => {
          if (uid && mobileE2EEManager.status !== E2EE_STATUS.READY) {
            await mobileE2EEManager.init(uid).catch(() => {});
          }
          let dec = await decryptGroupMessage(placeholder, gid, uid);
          if (dec.decryptFailed && mobileE2EEManager.status === E2EE_STATUS.READY) {
            await loadGroupKeys(gid, { force: true }).catch(() => 0);
            dec = await decryptGroupMessage(placeholder, gid, uid);
          }
          patchMessageAcrossGroups(normalized.id, (m) => ({ ...m, ...dec }));
        })();
      } else {
        upsertMessageInGroup(gid, normalized);
      }

      if (
        !sameId(normalized.senderId, uid) &&
        state.activeGroupId === gid &&
        state.isScreenFocused &&
        state.isAppForeground
      ) {
        void markGroupSeenCoalesced(gid);
      }
    },
    onGroupConversationUpdated: (payload) => {
      const gid = String(payload.groupId || "");
      if (!gid) return;
      void (async () => {
        const uid = state.activeUserId;
        const preview = payload.lastMessage
          ? await decryptGroupPreview(payload.lastMessage, gid, uid)
          : payload.lastMessage;
        setState((prev) => {
          const next = prev.groups.map((g) => {
            if (!sameId(g.id, gid)) return g;
            const isActiveVisible =
              prev.activeGroupId === gid &&
              prev.isScreenFocused &&
              prev.isAppForeground;
            return {
              ...g,
              unreadCount: isActiveVisible
                ? 0
                : payload.unreadCount ?? g.unreadCount ?? 0,
              ...(preview !== undefined ? { lastMessage: preview } : {}),
              ...(payload.lastMessageAt !== undefined
                ? { lastMessageAt: payload.lastMessageAt }
                : {}),
              ...(payload.disappearAfter !== undefined
                ? { disappearAfter: payload.disappearAfter }
                : {}),
            };
          });
          return { ...prev, groups: sortGroupsByActivity(next) };
        });
      })();
    },
    onGroupMessagesSeen: ({ groupId, seenBy, messageIds }) => {
      const gid = String(groupId || "");
      if (!gid || !seenBy) return;
      const idSet = new Set(messageIds.map(String));
      const nowIso = new Date().toISOString();
      setState((prev) => {
        const list = prev.messagesByGroup[gid];
        if (!list) return prev;
        let changed = false;
        const nextList = list.map((m) => {
          if (idSet.size > 0 && !idSet.has(String(m.id))) return m;
          const existingReadBy = Array.isArray(m.readBy) ? m.readBy : [];
          if (existingReadBy.some((r) => sameId(r.userId, seenBy))) return m;
          changed = true;
          return {
            ...m,
            status: "seen" as const,
            readBy: [...existingReadBy, { userId: seenBy, readAt: nowIso }],
          };
        });
        return changed
          ? { ...prev, messagesByGroup: { ...prev.messagesByGroup, [gid]: nextList } }
          : prev;
      });
    },
    onGroupMessageEdited: (payload) => {
      const gid = String(payload?.groupId || "");
      const messageId = String(payload?.messageId || "");
      if (!gid || !messageId) return;
      const isEnc = Boolean(payload?.encrypted || payload?.e2ee || payload?.iv);
      if (isEnc && payload.text) {
        const existingTarget = (state.messagesByGroup[gid] || []).find((m) =>
          sameId(m.id, messageId),
        );
        void decryptGroupEdit({
          groupId: gid,
          text: String(payload.text),
          iv: payload.iv,
          keyVersion: payload.keyVersion,
          encrypted: true,
          senderId: payload.senderId ?? existingTarget?.senderId,
          encryptionVersion:
            payload.encryptionVersion ?? existingTarget?.encryptionVersion,
          algorithm: payload.algorithm ?? existingTarget?.algorithm,
        }).then((dec) => {
          patchMessageAcrossGroups(messageId, (m) => ({
            ...m,
            text: dec.text,
            decrypted: dec.decrypted,
            decryptFailed: dec.decryptFailed,
            cryptoState: dec.decrypted ? "decrypted" : "decryption_failed",
            iv: payload.iv ?? m.iv,
            keyVersion: payload.keyVersion ?? m.keyVersion,
            encryptionVersion: payload.encryptionVersion ?? m.encryptionVersion,
            algorithm: payload.algorithm ?? m.algorithm,
            senderDeviceId: payload.senderDeviceId ?? m.senderDeviceId,
            isEdited: payload.isEdited ?? true,
            editedAt: payload.editedAt ?? new Date().toISOString(),
          }));
        });
        return;
      }
      patchMessageAcrossGroups(messageId, (m) => ({
        ...m,
        text: payload.text !== undefined ? payload.text : m.text,
        decrypted: true,
        decryptFailed: false,
        cryptoState: "plaintext",
        isEdited: payload.isEdited ?? true,
        editedAt: payload.editedAt ?? new Date().toISOString(),
      }));
    },
    onGroupMessageDeleted: ({ groupId, messageId }) => {
      if (!messageId) return;
      patchMessageAcrossGroups(messageId, (m) => ({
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
      if (groupId) {
        setState((prev) => ({
          ...prev,
          pinnedByGroup: {
            ...prev.pinnedByGroup,
            [groupId]: (prev.pinnedByGroup[groupId] || []).filter(
              (p) => !sameId(p.id, messageId),
            ),
          },
        }));
      }
    },
    onGroupMessageDeletedForMe: ({ messageId }) => {
      if (!messageId) return;
      patchMessageAcrossGroups(messageId, () => null);
    },
    onGroupMessagePinned: (payload) => {
      const gid = String(payload?.groupId || "");
      const messageId = String(payload?.messageId || "");
      if (!gid || !messageId) return;
      const isPinned = Boolean(payload.isPinned);
      patchMessageAcrossGroups(messageId, (m) => ({
        ...m,
        isPinned,
        pinnedBy: isPinned ? payload.pinnedBy ?? null : null,
        pinnedAt: isPinned ? payload.pinnedAt ?? new Date().toISOString() : null,
      }));
      void groupsStore.fetchPinned(gid).catch(() => {});
    },
    onGroupMessageStarred: ({ messageId, isStarred }) => {
      if (!messageId) return;
      patchMessageAcrossGroups(messageId, (m) => ({
        ...m,
        isStarred: Boolean(isStarred),
      }));
    },
    onGroupMessageReaction: (payload) => {
      const messageId = String(payload?.messageId || "");
      if (!messageId || !Array.isArray(payload?.reactions)) return;
      patchMessageAcrossGroups(messageId, (m) => ({
        ...m,
        reactions: payload.reactions,
      }));
    },
    onMessageReaction: (payload) => {
      if (!payload?.groupId) return;
      const messageId = String(payload.messageId || "");
      if (!messageId || !Array.isArray(payload.reactions)) return;
      patchMessageAcrossGroups(messageId, (m) => ({
        ...m,
        reactions: payload.reactions,
      }));
    },
    onGroupThreadReply: ({ groupId, parentMessageId, reply }) => {
      if (!groupId || !parentMessageId || !reply) return;
      const uid = state.activeUserId;
      const normalized = normalizeIncomingMessage(reply as GroupMessageView, uid);
      const isEnc = Boolean(
        (normalized.encrypted || normalized.e2ee || normalized.iv) &&
          !normalized.isDeleted &&
          normalized.text,
      );
      if (isEnc) {
        const placeholder: GroupChatMessage = {
          ...normalized,
          text: "",
          _cipher: normalized.text,
          decrypted: false,
          decryptFailed: false,
          cryptoState: "decrypting",
        };
        setState((prev) => {
          if (
            !prev.activeThread ||
            !sameId(prev.activeThread.parentId, parentMessageId)
          ) {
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
        void decryptGroupMessage(placeholder, groupId, uid).then((dec) => {
          setState((prev) => {
            if (
              !prev.activeThread ||
              !sameId(prev.activeThread.parentId, parentMessageId)
            ) {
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
        });
        return;
      }

      setState((prev) => {
        if (
          !prev.activeThread ||
          !sameId(prev.activeThread.parentId, parentMessageId)
        ) {
          return prev;
        }
        const exists = prev.activeThread.replies.some(
          (r) =>
            sameId(r.id, normalized.id) ||
            (reply.clientId && r.clientId === reply.clientId),
        );
        if (exists) return prev;
        return {
          ...prev,
          activeThread: {
            ...prev.activeThread,
            replies: [...prev.activeThread.replies, normalized],
            totalReplies: prev.activeThread.totalReplies + 1,
          },
        };
      });
    },
    onThreadUpdated: ({ groupId, parentMessageId, threadReplyCount, threadLastReplyAt }) => {
      if (!groupId || !parentMessageId) return;
      patchMessageAcrossGroups(parentMessageId, (m) => ({
        ...m,
        threadReplyCount,
        threadLastReplyAt: threadLastReplyAt ?? m.threadLastReplyAt,
      }));
    },
    onGroupThreadReplyDeleted: ({ parentMessageId, replyId }) => {
      if (!parentMessageId || !replyId) return;
      setState((prev) => {
        if (
          !prev.activeThread ||
          !sameId(prev.activeThread.parentId, parentMessageId)
        ) {
          return prev;
        }
        return {
          ...prev,
          activeThread: {
            ...prev.activeThread,
            replies: prev.activeThread.replies.filter(
              (r) => !sameId(r.id, replyId),
            ),
            totalReplies: Math.max(0, prev.activeThread.totalReplies - 1),
          },
        };
      });
    },
    onPollUpdated: ({ messageId, isGroup, groupId, poll }) => {
      if (!isGroup && !groupId) return;
      if (!messageId || !poll) return;
      patchMessageAcrossGroups(messageId, (m) => ({ ...m, poll }));
    },
    onViewOnceOpened: ({ messageId, userId, isGroup, groupId }) => {
      if (!isGroup && !groupId) return;
      if (!messageId) return;
      const uid = state.activeUserId;
      patchMessageAcrossGroups(messageId, (m) => {
        const nextViewedBy = userId
          ? Array.from(
              new Set([...(m.viewOnceViewedBy || []).map(String), String(userId)]),
            )
          : m.viewOnceViewedBy || [];
        const openedByMe = Boolean(uid && userId && sameId(uid, userId));
        return {
          ...m,
          viewOnceViewedBy: nextViewedBy,
          ...(openedByMe
            ? {
                viewOnceExpired: true,
                image: null,
                video: null,
                file: null,
                audio: null,
              }
            : {}),
        };
      });
    },
    onGroupDisappearingUpdated: ({ groupId, disappearAfter }) => {
      const gid = String(groupId || "");
      if (!gid) return;
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          sameId(g.id, gid) ? { ...g, disappearAfter } : g,
        ),
      }));
    },
    onGroupTyping: ({ groupId, userId, fullName, isTyping }) => {
      const gid = String(groupId || "");
      const uid = String(userId || "");
      if (!gid || !uid || sameId(uid, state.activeUserId)) return;
      const timerKey = `${gid}:${uid}`;
      const existing = typingTimers.get(timerKey);
      if (existing) clearTimeout(existing);

      setState((prev) => {
        const currentGroup = { ...(prev.typingByGroup[gid] || {}) };
        if (isTyping) {
          currentGroup[uid] = { fullName };
        } else {
          delete currentGroup[uid];
        }
        return {
          ...prev,
          typingByGroup: { ...prev.typingByGroup, [gid]: currentGroup },
        };
      });

      if (isTyping) {
        typingTimers.set(
          timerKey,
          setTimeout(() => {
            typingTimers.delete(timerKey);
            setState((prev) => {
              const currentGroup = { ...(prev.typingByGroup[gid] || {}) };
              delete currentGroup[uid];
              return {
                ...prev,
                typingByGroup: { ...prev.typingByGroup, [gid]: currentGroup },
              };
            });
          }, TYPING_TTL_MS),
        );
      } else {
        typingTimers.delete(timerKey);
      }
    },
    onScheduledCreated: (payload) => {
      if (payload?.messageType !== "group" || !payload?.groupId) return;
      const gid = String(payload.groupId);
      void (async () => {
        const [dec] = await decryptScheduledListForGroup(gid, [
          payload as ScheduledMessageRecord,
        ]);
        const id = String(dec._id || dec.id || "");
        setState((prev) => {
          const list = prev.scheduledByGroup[gid] || [];
          if (list.some((it) => sameId(it._id || it.id, id))) return prev;
          return {
            ...prev,
            scheduledByGroup: { ...prev.scheduledByGroup, [gid]: [...list, dec] },
          };
        });
      })();
    },
    onScheduledUpdated: (payload) => {
      if (payload?.messageType !== "group" || !payload?.groupId) return;
      const gid = String(payload.groupId);
      const id = String(payload._id || payload.id || "");
      if (!id) return;
      void (async () => {
        const [dec] = await decryptScheduledListForGroup(gid, [
          payload as ScheduledMessageRecord,
        ]);
        setState((prev) => ({
          ...prev,
          scheduledByGroup: {
            ...prev.scheduledByGroup,
            [gid]: (prev.scheduledByGroup[gid] || []).map((it) =>
              sameId(it._id || it.id, id) ? dec : it,
            ),
          },
        }));
      })();
    },
    onScheduledCancelled: ({ id, groupId }) => {
      if (!groupId || !id) return;
      const gid = String(groupId);
      setState((prev) => ({
        ...prev,
        scheduledByGroup: {
          ...prev.scheduledByGroup,
          [gid]: (prev.scheduledByGroup[gid] || []).filter(
            (it) => !sameId(it._id || it.id, id),
          ),
        },
      }));
    },
    onScheduledSent: ({ scheduleId, groupId }) => {
      if (!groupId || !scheduleId) return;
      const gid = String(groupId);
      setState((prev) => ({
        ...prev,
        scheduledByGroup: {
          ...prev.scheduledByGroup,
          [gid]: (prev.scheduledByGroup[gid] || []).filter(
            (it) => !sameId(it._id || it.id, scheduleId),
          ),
        },
      }));
    },
  });
}

export const groupsStore = {
  getState(): GroupsStoreState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    ensureGroupsLifecycleInitialized();
    listeners.add(listener);
    startDisappearingTimerIfNeeded();
    return () => {
      listeners.delete(listener);
      stopDisappearingTimerIfIdle();
    };
  },

  reset() {
    clearAllTypingTimers();
    clearAllGroupKeyCache();
    viewOnceInFlight.clear();
    starInFlight.clear();
    voteInFlight.clear();
    reactInFlight.clear();
    seenInFlight.clear();
    seenDirty.clear();
    state = createInitialState(null);
    notify();
  },

  purgeExpired() {
    const now = Date.now();
    let changed = false;
    const nextMsgs: Record<string, GroupChatMessage[]> = {};
    for (const [gid, list] of Object.entries(state.messagesByGroup)) {
      const filtered = list.filter((m) => {
        if (!m.expiresAt) return true;
        const exp = new Date(m.expiresAt).getTime();
        return !Number.isFinite(exp) || exp > now;
      });
      if (filtered.length !== list.length) {
        changed = true;
        nextMsgs[gid] = filtered;
      } else {
        nextMsgs[gid] = list;
      }
    }
    if (changed) {
      setState({ messagesByGroup: nextMsgs });
    }
  },

  setGroupScreenFocus(groupId: string | null, focused: boolean) {
    const gid = groupId ? String(groupId) : null;
    setState({ activeGroupId: focused ? gid : null, isScreenFocused: focused });
    if (focused && gid) {
      notificationSocket.emitGroupOpen(gid);
      void markGroupSeenCoalesced(gid);
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          sameId(g.id, gid) ? { ...g, unreadCount: 0 } : g,
        ),
      }));
    } else if (!focused) {
      notificationSocket.emitGroupClose();
    }
  },

  async fetchGroups(opts?: {
    refresh?: boolean;
    silent?: boolean;
  }): Promise<GroupSummary[]> {
    ensureGroupsLifecycleInitialized();
    const uid = state.activeUserId || (await resolveCurrentUserId());
    if (uid && !state.activeUserId) setState({ activeUserId: uid });

    if (!opts?.silent) {
      setState({
        loadingGroups: !state.groupsLoaded,
        refreshingGroups: Boolean(opts?.refresh),
        groupsError: undefined,
      });
    }

    try {
      const list = await groupsApi.getMyGroups();
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});

      const withPreviews = await Promise.all(
        list.map(async (g) => {
          if (!g.lastMessage) return g;
          if (g.e2ee || (g.latestKeyVersion ?? 0) > 0) {
            await loadGroupKeys(g.id).catch(() => 0);
          }
          const dec = await decryptGroupPreview(g.lastMessage, g.id, uid);
          return { ...g, lastMessage: dec };
        }),
      );

      const sorted = sortGroupsByActivity(withPreviews);
      setState({
        groups: sorted,
        groupsLoaded: true,
        loadingGroups: false,
        refreshingGroups: false,
        offline: false,
        groupsError: undefined,
      });
      return sorted;
    } catch (err) {
      const normalized = normalizeMessagesError(err);
      const offline =
        normalized.code === "NETWORK_ERROR" || normalized.code === "TIMEOUT";
      setState({
        loadingGroups: false,
        refreshingGroups: false,
        offline,
        groupsError: normalized.message,
      });
      throw normalized;
    }
  },

  async createGroup(payload: CreateGroupPayload): Promise<GroupSummary> {
    const uid = state.activeUserId || (await resolveCurrentUserId());
    if (uid) await mobileE2EEManager.init(uid).catch(() => {});

    let wirePayload: CreateGroupPayload = { ...payload };
    const wantInitialE2ee =
      payload.e2ee !== false && mobileE2EEManager.status === E2EE_STATUS.READY;
    if (wantInitialE2ee) {
      try {
        const expectedIds = Array.from(
          new Set([uid || "", ...payload.memberIds.map(String)].filter(Boolean)),
        );
        const { entries } = await buildGroupKeyEntries(payload.memberIds, 1);
        const allCovered =
          expectedIds.length > 0 &&
          expectedIds.every((id) => entries.some((e) => sameId(e.userId, id)));
        if (allCovered) {
          wirePayload = { ...wirePayload, e2ee: true, keys: entries };
        } else {
          wirePayload = { ...wirePayload, e2ee: false };
          delete wirePayload.keys;
        }
      } catch {
        wirePayload = { ...wirePayload, e2ee: false };
        delete wirePayload.keys;
      }
    } else if (payload.e2ee === false) {
      delete wirePayload.keys;
    }

    const created = await groupsApi.createGroup(wirePayload);
    setState((prev) => ({
      ...prev,
      groups: sortGroupsByActivity([
        created,
        ...prev.groups.filter((g) => !sameId(g.id, created.id)),
      ]),
    }));
    if (created.e2ee || (created.latestKeyVersion ?? 0) > 0) {
      void loadGroupKeys(created.id, { force: true }).catch(() => 0);
    }
    return created;
  },

  async fetchGroupDetails(groupId: string): Promise<GroupSummary> {
    const gid = String(groupId);
    const details = await groupsApi.getGroupDetails(gid);
    setState((prev) => {
      const exists = prev.groups.some((g) => sameId(g.id, gid));
      return {
        ...prev,
        groups: exists
          ? prev.groups.map((g) => (sameId(g.id, gid) ? { ...g, ...details } : g))
          : [details, ...prev.groups],
      };
    });
    return details;
  },

  async updateGroup(
    groupId: string,
    payload: UpdateGroupPayload,
  ): Promise<GroupSummary> {
    const gid = String(groupId);
    const updated = await groupsApi.updateGroup(gid, payload);
    setState((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => (sameId(g.id, gid) ? { ...g, ...updated } : g)),
    }));
    return updated;
  },

  async addMembers(groupId: string, memberIds: string[]): Promise<GroupSummary> {
    const gid = String(groupId);
    const updated = await groupsApi.addGroupMembers(gid, memberIds);
    setState((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => (sameId(g.id, gid) ? { ...g, ...updated } : g)),
    }));
    if (updated.e2ee || (updated.latestKeyVersion ?? 0) > 0) {
      void shareGroupKeyWith(gid, memberIds).catch(() => {});
    }
    return updated;
  },

  async removeMember(groupId: string, userId: string): Promise<GroupSummary> {
    const gid = String(groupId);
    const updated = await groupsApi.removeGroupMember(gid, userId);
    setState((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => (sameId(g.id, gid) ? { ...g, ...updated } : g)),
    }));
    if (updated.e2ee || (updated.latestKeyVersion ?? 0) > 0) {
      const remainingIds = updated.members.map((m: GroupMemberView) => m.userId);
      void rotateGroupKey(gid, remainingIds).catch(() => {});
    }
    return updated;
  },

  async changeMemberRole(
    groupId: string,
    userId: string,
    role: GroupMemberRole,
  ): Promise<GroupSummary> {
    const gid = String(groupId);
    const updated = await groupsApi.updateGroupMemberRole(gid, userId, role);
    setState((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => (sameId(g.id, gid) ? { ...g, ...updated } : g)),
    }));
    return updated;
  },

  async leaveGroup(groupId: string): Promise<void> {
    const gid = String(groupId);
    await groupsApi.leaveGroup(gid);
    forgetGroupKeys(gid);
    setState((prev) => ({
      ...prev,
      groups: prev.groups.filter((g) => !sameId(g.id, gid)),
    }));
  },

  async deleteGroup(groupId: string): Promise<void> {
    const gid = String(groupId);
    await groupsApi.deleteGroup(gid);
    forgetGroupKeys(gid);
    setState((prev) => {
      const nextMsgs = { ...prev.messagesByGroup };
      delete nextMsgs[gid];
      return {
        ...prev,
        groups: prev.groups.filter((g) => !sameId(g.id, gid)),
        messagesByGroup: nextMsgs,
      };
    });
  },

  async setArchive(groupId: string, archived: boolean): Promise<void> {
    const gid = String(groupId);
    const prevGroups = state.groups;
    setState((prev) => ({
      ...prev,
      groups: prev.groups.map((g) =>
        sameId(g.id, gid) ? { ...g, isArchived: Boolean(archived) } : g,
      ),
    }));
    try {
      await groupsApi.setGroupArchive(gid, archived);
    } catch (err) {
      setState({ groups: prevGroups });
      throw normalizeMessagesError(err);
    }
  },

  async fetchGroupMessages(
    groupId: string,
    opts?: { refresh?: boolean },
  ): Promise<GroupChatMessage[]> {
    const gid = String(groupId);
    const seq = (fetchSeq.get(gid) || 0) + 1;
    fetchSeq.set(gid, seq);
    const uid = state.activeUserId || (await resolveCurrentUserId());
    if (uid && !state.activeUserId) setState({ activeUserId: uid });

    const prevMeta = state.metaByGroup[gid] || createEmptyMeta();
    setState((prev) => ({
      ...prev,
      metaByGroup: {
        ...prev.metaByGroup,
        [gid]: {
          ...prevMeta,
          loading: !prevMeta.loaded,
          refreshing: Boolean(opts?.refresh),
          error: undefined,
          locked: false,
        },
      },
    }));

    try {
      const [details, rawMsgs] = await Promise.all([
        groupsApi.getGroupDetails(gid).catch(() => null),
        groupsApi.getGroupMessages(gid, { limit: 100 }),
      ]);
      if (fetchSeq.get(gid) !== seq) return state.messagesByGroup[gid] || [];

      if (details) {
        setState((prev) => {
          const exists = prev.groups.some((g) => sameId(g.id, gid));
          return {
            ...prev,
            groups: exists
              ? prev.groups.map((g) => (sameId(g.id, gid) ? { ...g, ...details } : g))
              : [details, ...prev.groups],
          };
        });
      }

      if (uid) await mobileE2EEManager.init(uid).catch(() => {});
      const memberIds = (details?.members || []).map((m) => m.userId);
      if (details?.e2ee || (details?.latestKeyVersion ?? 0) > 0) {
        await prepareGroupKeys(gid, memberIds).catch(() => 0);
      } else {
        await loadGroupKeys(gid).catch(() => 0);
      }

      const decrypted = await decryptGroupList(rawMsgs, gid, uid);
      if (fetchSeq.get(gid) !== seq) return state.messagesByGroup[gid] || [];

      const existing = state.messagesByGroup[gid] || [];
      const merged = mergeGroupMessages(
        decrypted as GroupMessageView[],
        existing,
        uid,
      );

      setState((prev) => ({
        ...prev,
        offline: false,
        messagesByGroup: { ...prev.messagesByGroup, [gid]: merged },
        metaByGroup: {
          ...prev.metaByGroup,
          [gid]: {
            ...prevMeta,
            loading: false,
            refreshing: false,
            loaded: true,
            hasMore: rawMsgs.length >= 100,
            visibleCount: Math.max(prevMeta.visibleCount, DEFAULT_PAGE_SIZE),
            fetchedAt: Date.now(),
            locked: false,
            error: undefined,
          },
        },
      }));

      if (
        state.activeGroupId === gid &&
        state.isScreenFocused &&
        state.isAppForeground
      ) {
        void markGroupSeenCoalesced(gid);
      }

      return merged;
    } catch (err) {
      const normalized = normalizeMessagesError(err);
      const isLocked = normalized.code === "CHAT_LOCKED";
      setState((prev) => ({
        ...prev,
        offline:
          normalized.code === "NETWORK_ERROR" || normalized.code === "TIMEOUT",
        metaByGroup: {
          ...prev.metaByGroup,
          [gid]: {
            ...(prev.metaByGroup[gid] || createEmptyMeta()),
            loading: false,
            refreshing: false,
            locked: isLocked,
            error: normalized.message,
          },
        },
      }));
      throw normalized;
    }
  },

  async loadMoreMessages(groupId: string): Promise<void> {
    const gid = String(groupId);
    const meta = state.metaByGroup[gid] || createEmptyMeta();
    const list = state.messagesByGroup[gid] || [];

    if (list.length > meta.visibleCount) {
      setState((prev) => ({
        ...prev,
        metaByGroup: {
          ...prev.metaByGroup,
          [gid]: { ...meta, visibleCount: meta.visibleCount + DEFAULT_PAGE_SIZE },
        },
      }));
      return;
    }

    if (!meta.hasMore || meta.loadingMore || list.length === 0) return;
    const oldest = list[0];
    if (!oldest?.createdAt) return;

    setState((prev) => ({
      ...prev,
      metaByGroup: {
        ...prev.metaByGroup,
        [gid]: { ...meta, loadingMore: true },
      },
    }));

    try {
      const uid = state.activeUserId || (await resolveCurrentUserId());
      const older = await groupsApi.getGroupMessages(gid, {
        limit: 50,
        before: oldest.createdAt,
      });
      const decrypted = await decryptGroupList(older, gid, uid);
      const current = state.messagesByGroup[gid] || [];
      const merged = mergeGroupMessages(
        decrypted as GroupMessageView[],
        current,
        uid,
      );
      setState((prev) => ({
        ...prev,
        messagesByGroup: { ...prev.messagesByGroup, [gid]: merged },
        metaByGroup: {
          ...prev.metaByGroup,
          [gid]: {
            ...(prev.metaByGroup[gid] || createEmptyMeta()),
            loadingMore: false,
            hasMore: older.length >= 50,
            visibleCount: merged.length,
          },
        },
      }));
    } catch {
      setState((prev) => ({
        ...prev,
        metaByGroup: {
          ...prev.metaByGroup,
          [gid]: {
            ...(prev.metaByGroup[gid] || createEmptyMeta()),
            loadingMore: false,
          },
        },
      }));
    }
  },

  async redecryptGroup(groupId: string): Promise<void> {
    const gid = String(groupId);
    const uid = state.activeUserId;
    const list = state.messagesByGroup[gid];
    if (!list?.length) return;

    await loadGroupKeys(gid, { force: true }).catch(() => 0);
    const redecrypted = await decryptGroupList(
      list.map((m) => ({
        ...m,
        decrypted: m.decryptFailed ? false : m.decrypted,
      })),
      gid,
      uid,
    );
    setState((prev) => ({
      ...prev,
      messagesByGroup: {
        ...prev.messagesByGroup,
        [gid]: redecrypted as GroupChatMessage[],
      },
    }));
  },

  async redecryptFailed(): Promise<void> {
    const uid = state.activeUserId;
    if (!uid) return;
    for (const gid of Object.keys(state.messagesByGroup)) {
      const hasFailed = (state.messagesByGroup[gid] || []).some(
        (m) => m.decryptFailed || m.cryptoState === "pending_keys",
      );
      if (hasFailed) {
        await groupsStore.redecryptGroup(gid).catch(() => {});
      }
    }
  },

  async sendMessage(
    groupId: string,
    payload: SendGroupMessagePayload,
    onUploadProgress?: (percent: number) => void,
  ): Promise<GroupChatMessage | null> {
    const gid = String(groupId);
    const uid = state.activeUserId || (await resolveCurrentUserId());
    if (uid && !state.activeUserId) setState({ activeUserId: uid });

    const clientId =
      payload.clientId ||
      `g-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const group = state.groups.find((g) => sameId(g.id, gid));
    const attachmentFile = payload.attachment ?? payload.image;
    const isEncryptedGroup = Boolean(
      group?.e2ee ||
        (group?.latestKeyVersion ?? 0) > 0 ||
        getGroupLatestVersion(gid) > 0,
    );
    const shouldEncrypt = Boolean(
      isEncryptedGroup && (payload.text || attachmentFile),
    );

    let wirePayload: SendGroupMessagePayload = { ...payload, clientId };
    let localPlaintext = payload.text || "";
    let preparedMedia: PreparedEncryptedMobileUpload | null = null;

    if (shouldEncrypt) {
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});
      if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
        throw new Error(
          mobileE2EEManager.lastError ||
            "End-to-end encryption keys are not ready on this device.",
        );
      }

      let plaintextToEncrypt = payload.text || "";
      if (attachmentFile) {
        preparedMedia = await prepareEncryptedMobileUpload({
          attachment: attachmentFile,
          duration: payload.duration,
          isVoice: payload.isVoice,
          isVideo: payload.isVideo,
          caption: payload.text || "",
        });
        plaintextToEncrypt = preparedMedia.metadataString;
      }

      let enc: Awaited<ReturnType<typeof encryptGroupText>>;
      try {
        enc = await encryptGroupText(gid, plaintextToEncrypt);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (msg === "group-not-encrypted" || msg === "no-group-key") {
          const memberIds = (group?.members || []).map((m) => m.userId);
          await prepareGroupKeys(gid, memberIds);
          enc = await encryptGroupText(gid, plaintextToEncrypt);
        } else {
          await preparedMedia?.cleanup().catch(() => {});
          throw err;
        }
      }

      wirePayload = {
        ...wirePayload,
        text: enc.text,
        iv: enc.iv,
        keyVersion: enc.keyVersion,
        senderDeviceId: enc.senderDeviceId,
        encryptionVersion: enc.encryptionVersion,
        algorithm: enc.algorithm,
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
      if (uid && localPlaintext) {
        await setCachedPlaintext(uid, clientId, localPlaintext);
      }
    }

    const localUri =
      attachmentFile &&
      typeof attachmentFile === "object" &&
      "uri" in attachmentFile
        ? attachmentFile.uri
        : undefined;

    const existingMsgs = state.messagesByGroup[gid] || [];
    const replyTarget = payload.replyTo
      ? existingMsgs.find((m) => sameId(m.id, payload.replyTo))
      : undefined;

    const optimistic: GroupChatMessage = {
      id: clientId,
      clientId,
      groupId: gid,
      senderId: uid || "",
      text: localPlaintext,
      encrypted: Boolean(wirePayload.encrypted),
      e2ee: Boolean(wirePayload.e2ee),
      iv: wirePayload.iv ?? null,
      keyVersion: wirePayload.keyVersion ?? undefined,
      keyEnvelopes: [],
      image:
        localUri && !payload.isVideo && !payload.isVoice
          ? { url: localUri }
          : null,
      file: null,
      audio: payload.isVoice && localUri ? { url: localUri, duration: payload.duration } : null,
      video: payload.isVideo && localUri ? { url: localUri, duration: payload.duration } : null,
      location: null,
      reactions: [],
      parentMessageId: payload.parentMessageId ?? null,
      threadReplyCount: 0,
      threadLastReplyAt: null,
      threadParticipants: [],
      poll: null,
      gift: (payload.gift as GroupChatMessage["gift"]) ?? null,
      messageType:
        payload.messageType ||
        (payload.isVoice
          ? "audio"
          : payload.isVideo
            ? "video"
            : localUri
              ? "image"
              : "text"),
      storyReply: null,
      sticker: (payload.sticker as GroupChatMessage["sticker"]) ?? null,
      isViewOnce: Boolean(payload.isViewOnce),
      viewOnceViewedBy: [],
      viewOnceExpired: false,
      expiresAt: payload.expiresAt ?? null,
      replyTo: replyTarget
        ? {
            id: replyTarget.id,
            senderId: replyTarget.senderId,
            text: replyTarget.text,
            image: replyTarget.image,
            video: replyTarget.video,
            audio: replyTarget.audio,
            file: replyTarget.file,
          }
        : null,
      isForwarded: Boolean(payload.isForwarded),
      isPinned: false,
      isStarred: false,
      starredBy: [],
      isEdited: false,
      linkPreview: null,
      isDeleted: false,
      status: "sending",
      _optimistic: true,
      _pendingPayload: wirePayload,
      localPreviewUri: localUri,
      createdAt: new Date().toISOString(),
      decrypted: true,
      cryptoState: wirePayload.encrypted ? "decrypted" : "plaintext",
    };

    const deferOptimisticUntilSent = Boolean(payload.isVoice || payload.isVideo);
    if (!deferOptimisticUntilSent) upsertMessageInGroup(gid, optimistic);
    try {
      const sent = await transmitGroupOptimistic(
        gid,
        clientId,
        wirePayload,
        localPlaintext,
        uid,
        deferOptimisticUntilSent ? onUploadProgress : undefined,
      );
      if (sent && preparedMedia && localUri) {
        const updated = applyMobileDecryptedMediaUrl(sent, localUri, preparedMedia.meta);
        patchMessageInGroupState(gid, clientId, {
          ...updated,
          encryptedMediaMeta: preparedMedia.meta,
        });
        return { ...updated, encryptedMediaMeta: preparedMedia.meta };
      }
      return sent;
    } finally {
      await preparedMedia?.cleanup().catch(() => {});
    }
  },

  async retryMessage(
    groupId: string,
    clientId: string,
  ): Promise<GroupChatMessage | null> {
    const gid = String(groupId);
    const target = (state.messagesByGroup[gid] || []).find(
      (m) => m.clientId === clientId,
    );
    if (!target || !target._pendingPayload) return null;

    patchMessageInGroupState(gid, clientId, {
      status: "sending",
      sendError: null,
      uploadProgress: 0,
    });
    const uid = state.activeUserId || (await resolveCurrentUserId());
    return transmitGroupOptimistic(
      gid,
      clientId,
      target._pendingPayload,
      target.text || "",
      uid,
    );
  },

  discardFailedMessage(groupId: string, clientId: string): void {
    const gid = String(groupId);
    setState((prev) => ({
      ...prev,
      messagesByGroup: {
        ...prev.messagesByGroup,
        [gid]: (prev.messagesByGroup[gid] || []).filter(
          (m) => m.clientId !== clientId,
        ),
      },
    }));
  },

  async editMessage(
    groupId: string,
    messageId: string,
    text: string,
  ): Promise<boolean> {
    const gid = String(groupId);
    const target = (state.messagesByGroup[gid] || []).find((m) =>
      sameId(m.id, messageId),
    );
    if (!target) return false;

    const uid = state.activeUserId || (await resolveCurrentUserId());
    const wasEncrypted = Boolean(target.encrypted || target.e2ee || target.iv);
    const snapshot = { ...target };

    patchMessageAcrossGroups(messageId, (m) => ({
      ...m,
      text,
      isEdited: true,
      editedAt: new Date().toISOString(),
      linkPreview: null,
    }));

    try {
      let body: import("../api/groups.api").EditGroupMessagePayload = { text };

      if (wasEncrypted) {
        if (uid) await mobileE2EEManager.init(uid).catch(() => {});
        const enc = await encryptGroupText(gid, text);
        body = {
          text: enc.text,
          encrypted: true,
          e2ee: true,
          iv: enc.iv,
          keyVersion: enc.keyVersion,
          encryptionVersion: enc.encryptionVersion,
          algorithm: enc.algorithm,
          senderDeviceId: enc.senderDeviceId,
        };
        if (uid) {
          await setCachedPlaintext(uid, messageId, text);
        }
      }

      const updated = await groupsApi.editGroupMessage(gid, messageId, body);
      patchMessageAcrossGroups(messageId, (m) => ({
        ...m,
        text: wasEncrypted ? text : updated.text ?? text,
        iv: updated.iv ?? m.iv,
        keyVersion: updated.keyVersion ?? m.keyVersion,
        encryptionVersion: updated.encryptionVersion ?? body.encryptionVersion ?? m.encryptionVersion,
        algorithm: updated.algorithm ?? body.algorithm ?? m.algorithm,
        senderDeviceId: updated.senderDeviceId ?? body.senderDeviceId ?? m.senderDeviceId,
        isEdited: updated.isEdited ?? true,
        editedAt: updated.editedAt ?? m.editedAt,
        decrypted: true,
        decryptFailed: false,
      }));
      return true;
    } catch (err) {
      patchMessageAcrossGroups(messageId, () => snapshot);
      throw normalizeMessagesError(err);
    }
  },

  async deleteMessage(groupId: string, messageId: string): Promise<void> {
    const gid = String(groupId);
    const target = (state.messagesByGroup[gid] || []).find((m) =>
      sameId(m.id, messageId),
    );
    if (!target) return;
    const snapshot = { ...target };

    patchMessageAcrossGroups(messageId, (m) => ({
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
      await groupsApi.deleteGroupMessage(gid, messageId);
    } catch (err) {
      patchMessageAcrossGroups(messageId, () => snapshot);
      throw normalizeMessagesError(err);
    }
  },

  /* ---------------- 1. DELETE FOR ME ---------------- */
  async deleteForMe(groupId: string, messageId: string): Promise<void> {
    const gid = String(groupId);
    const snapshotMsgs = state.messagesByGroup[gid] || [];
    const snapshotPinned = state.pinnedByGroup[gid] || [];
    const snapshotThread = state.activeThread;

    patchMessageAcrossGroups(messageId, () => null);

    try {
      await groupsApi.deleteGroupMessageForMe(gid, messageId);
    } catch (err) {
      setState((prev) => ({
        ...prev,
        messagesByGroup: { ...prev.messagesByGroup, [gid]: snapshotMsgs },
        pinnedByGroup: { ...prev.pinnedByGroup, [gid]: snapshotPinned },
        activeThread: snapshotThread,
      }));
      throw normalizeMessagesError(err);
    }
  },

  /* ---------------- 2. PIN / UNPIN ---------------- */
  async fetchPinned(groupId: string): Promise<GroupChatMessage[]> {
    const gid = String(groupId);
    const items = await groupsApi.getPinnedGroupMessages(gid);
    const uid = state.activeUserId || (await resolveCurrentUserId());
    if (uid) await mobileE2EEManager.init(uid).catch(() => {});
    const decrypted = await decryptGroupList(items, gid, uid);
    const normalized = decrypted.map((m) =>
      normalizeIncomingMessage(m as GroupMessageView, uid),
    );
    setState((prev) => ({
      ...prev,
      pinnedByGroup: { ...prev.pinnedByGroup, [gid]: normalized },
    }));
    return normalized;
  },

  async togglePin(
    groupId: string,
    messageId: string,
  ): Promise<TogglePinGroupMessageResponse> {
    const gid = String(groupId);
    const target = (state.messagesByGroup[gid] || []).find((m) =>
      sameId(m.id, messageId),
    );
    const currentPinned = state.pinnedByGroup[gid] || [];

    if (target && !target.isPinned && currentPinned.length >= GROUP_MAX_PINS) {
      throw new Error(`You can pin up to ${GROUP_MAX_PINS} messages in this group.`);
    }

    const prevPinned = Boolean(target?.isPinned);
    const prevPinnedBy = target?.pinnedBy ?? null;
    const prevPinnedAt = target?.pinnedAt ?? null;
    const prevPinnedList = [...currentPinned];

    if (target) {
      const nextPinnedState = !prevPinned;
      patchMessageAcrossGroups(messageId, (m) => ({
        ...m,
        isPinned: nextPinnedState,
        pinnedBy: nextPinnedState ? state.activeUserId : null,
        pinnedAt: nextPinnedState ? new Date().toISOString() : null,
      }));
    }

    try {
      const res = await groupsApi.togglePinGroupMessage(gid, messageId);
      patchMessageAcrossGroups(messageId, (m) => ({
        ...m,
        isPinned: res.isPinned,
        pinnedBy: res.isPinned ? res.pinnedBy ?? null : null,
        pinnedAt: res.isPinned ? res.pinnedAt ?? m.pinnedAt : null,
      }));
      void groupsStore.fetchPinned(gid).catch(() => {});
      return res;
    } catch (err) {
      if (target) {
        patchMessageAcrossGroups(messageId, (m) => ({
          ...m,
          isPinned: prevPinned,
          pinnedBy: prevPinnedBy,
          pinnedAt: prevPinnedAt,
        }));
      }
      setState((prev) => ({
        ...prev,
        pinnedByGroup: { ...prev.pinnedByGroup, [gid]: prevPinnedList },
      }));
      throw normalizeMessagesError(err);
    }
  },

  /* ---------------- 3. STAR / UNSTAR ---------------- */
  async toggleStar(
    groupId: string,
    messageId: string,
  ): Promise<ToggleStarGroupMessageResponse | null> {
    const gid = String(groupId);
    const mid = String(messageId);
    if (starInFlight.has(mid)) return null;

    const target = (state.messagesByGroup[gid] || []).find((m) =>
      sameId(m.id, mid),
    );
    const prevStarred = Boolean(target?.isStarred);

    starInFlight.add(mid);
    if (target) {
      patchMessageAcrossGroups(mid, (m) => ({ ...m, isStarred: !prevStarred }));
    }

    try {
      const res = await groupsApi.toggleStarGroupMessage(gid, mid);
      patchMessageAcrossGroups(mid, (m) => ({
        ...m,
        isStarred: Boolean(res.isStarred),
      }));
      return res;
    } catch (err) {
      if (target) {
        patchMessageAcrossGroups(mid, (m) => ({ ...m, isStarred: prevStarred }));
      }
      throw normalizeMessagesError(err);
    } finally {
      starInFlight.delete(mid);
    }
  },

  /* ---------------- 4 & 5. REACTIONS ---------------- */
  async toggleReaction(
    groupId: string,
    messageId: string,
    emoji: string,
    opts?: { allowMultiple?: boolean },
  ): Promise<ToggleReactionResponse | null> {
    const gid = String(groupId);
    const mid = String(messageId);
    const lockKey = `${mid}:${emoji}`;
    if (reactInFlight.has(lockKey)) return null;

    const uid = state.activeUserId || (await resolveCurrentUserId()) || "";
    const inChat = (state.messagesByGroup[gid] || []).find((m) => sameId(m.id, mid));
    const inThread =
      state.activeThread && sameId(state.activeThread.parentId, mid)
        ? state.activeThread.parentMessage
        : state.activeThread?.replies.find((r) => sameId(r.id, mid));
    const target = inChat || inThread;
    const prevReactions = target?.reactions ? [...target.reactions] : [];

    reactInFlight.add(lockKey);
    if (uid && target) {
      const nextReactions = applyOptimisticReaction(
        prevReactions,
        uid,
        emoji,
        Boolean(opts?.allowMultiple),
      );
      patchMessageAcrossGroups(mid, (m) => ({ ...m, reactions: nextReactions }));
    }

    try {
      const res = await groupsApi.toggleGroupReaction(gid, mid, {
        emoji,
        allowMultiple: opts?.allowMultiple,
      });
      if (Array.isArray(res.reactions)) {
        patchMessageAcrossGroups(mid, (m) => ({ ...m, reactions: res.reactions }));
      }
      return res;
    } catch (err) {
      if (target) {
        patchMessageAcrossGroups(mid, (m) => ({ ...m, reactions: prevReactions }));
      }
      throw normalizeMessagesError(err);
    } finally {
      reactInFlight.delete(lockKey);
    }
  },

  async getReactionDetails(
    groupId: string,
    messageId: string,
  ): Promise<ReactionDetailsResponse> {
    return groupsApi.getGroupReactionDetails(String(groupId), String(messageId));
  },

  /* ---------------- 6 & 7. THREADS ---------------- */
  async openThread(
    groupId: string,
    parentMessage: GroupMessageView | GroupChatMessage,
  ): Promise<GroupThreadResponse> {
    const gid = String(groupId);
    const parentId = String(parentMessage.id || parentMessage._id || "");
    const uid = state.activeUserId || (await resolveCurrentUserId());

    const initialParent = normalizeIncomingMessage(
      parentMessage as GroupMessageView,
      uid,
    );

    setState({
      activeThread: {
        parentId,
        groupId: gid,
        parentMessage: initialParent,
        replies: [],
        totalReplies: parentMessage.threadReplyCount || 0,
        page: 1,
        limit: 50,
        totalPages: 1,
        loading: true,
        loadingMore: false,
        sending: false,
      },
    });

    try {
      const data = await groupsApi.getGroupThread(gid, parentId, {
        page: 1,
        limit: 50,
      });
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});
      await loadGroupKeys(gid).catch(() => 0);

      const decParentRaw = data.parentMessage
        ? await decryptGroupMessage(data.parentMessage, gid, uid)
        : initialParent;
      const decRepliesRaw = await decryptGroupList(data.replies || [], gid, uid);

      const decParent = normalizeIncomingMessage(
        decParentRaw as GroupMessageView,
        uid,
      );
      const decReplies = decRepliesRaw.map((r) =>
        normalizeIncomingMessage(r as GroupMessageView, uid),
      );

      setState((prev) => {
        if (!prev.activeThread || prev.activeThread.parentId !== parentId) {
          return prev;
        }
        return {
          ...prev,
          activeThread: {
            ...prev.activeThread,
            parentMessage: decParent,
            replies: decReplies,
            totalReplies: data.totalReplies ?? decReplies.length,
            page: data.page ?? 1,
            limit: data.limit ?? 50,
            totalPages: data.totalPages ?? 1,
            loading: false,
            error: undefined,
          },
        };
      });
      return {
        ...data,
        parentMessage: decParentRaw as GroupMessageView,
        replies: decRepliesRaw as GroupMessageView[],
      };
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

  async loadMoreThreadReplies(): Promise<void> {
    const th = state.activeThread;
    if (!th || th.loading || th.loadingMore || th.page >= th.totalPages) return;
    const nextPage = th.page + 1;

    setState((prev) =>
      prev.activeThread && prev.activeThread.parentId === th.parentId
        ? { ...prev, activeThread: { ...prev.activeThread, loadingMore: true } }
        : prev,
    );

    try {
      const uid = state.activeUserId || (await resolveCurrentUserId());
      const data = await groupsApi.getGroupThread(th.groupId, th.parentId, {
        page: nextPage,
        limit: th.limit,
      });
      const decReplies = (
        await decryptGroupList(data.replies || [], th.groupId, uid)
      ).map((r) => normalizeIncomingMessage(r as GroupMessageView, uid));

      setState((prev) => {
        if (!prev.activeThread || prev.activeThread.parentId !== th.parentId) {
          return prev;
        }
        const existingIds = new Set(prev.activeThread.replies.map((r) => r.id));
        const appended = decReplies.filter((r) => !existingIds.has(r.id));
        return {
          ...prev,
          activeThread: {
            ...prev.activeThread,
            replies: [...prev.activeThread.replies, ...appended],
            page: data.page ?? nextPage,
            totalPages: data.totalPages ?? prev.activeThread.totalPages,
            totalReplies: data.totalReplies ?? prev.activeThread.totalReplies,
            loadingMore: false,
          },
        };
      });
    } catch {
      setState((prev) =>
        prev.activeThread && prev.activeThread.parentId === th.parentId
          ? { ...prev, activeThread: { ...prev.activeThread, loadingMore: false } }
          : prev,
      );
    }
  },

  closeThread() {
    setState({ activeThread: null });
  },

  async sendThreadReply(
    groupId: string,
    parentMessageId: string,
    payload: string | SendGroupThreadReplyPayload,
  ): Promise<GroupChatMessage> {
    const gid = String(groupId);
    const parentId = String(parentMessageId);
    const uid = state.activeUserId || (await resolveCurrentUserId());

    setState((prev) =>
      prev.activeThread && prev.activeThread.parentId === parentId
        ? { ...prev, activeThread: { ...prev.activeThread, sending: true } }
        : prev,
    );

    try {
      let wirePayload: SendGroupThreadReplyPayload =
        typeof payload === "string" ? { text: payload } : { ...payload };
      const parentMsg = state.activeThread?.parentMessage;
      const shouldEncrypt = Boolean(
        wirePayload.text &&
          !wirePayload.encrypted &&
          !wirePayload.e2ee &&
          isGroupEncrypted(gid, parentMsg),
      );
      const localPlaintext =
        wirePayload.encrypted || wirePayload.e2ee ? "" : wirePayload.text || "";

      if (shouldEncrypt && wirePayload.text) {
        if (uid) await mobileE2EEManager.init(uid).catch(() => {});
        if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
          throw new Error(
            mobileE2EEManager.lastError ||
              "End-to-end encryption keys are not ready on this device.",
          );
        }
        let enc: Awaited<ReturnType<typeof encryptGroupText>>;
        try {
          enc = await encryptGroupText(gid, wirePayload.text);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "";
          if (msg === "group-not-encrypted" || msg === "no-group-key") {
            const grp = state.groups.find((g) => sameId(g.id, gid));
            await prepareGroupKeys(
              gid,
              (grp?.members || []).map((m) => m.userId),
            );
            enc = await encryptGroupText(gid, wirePayload.text);
          } else {
            throw err;
          }
        }
        wirePayload = {
          ...wirePayload,
          text: enc.text,
          iv: enc.iv,
          keyVersion: enc.keyVersion,
          encryptionVersion: enc.encryptionVersion,
          algorithm: enc.algorithm,
          senderDeviceId: enc.senderDeviceId,
          encrypted: true,
          e2ee: true,
        };
      }

      const clientId =
        wirePayload.clientId ||
        `gth-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      wirePayload.clientId = clientId;
      if ((wirePayload.encrypted || wirePayload.e2ee) && localPlaintext && uid) {
        await setCachedPlaintext(uid, clientId, localPlaintext);
      }

      const res = await groupsApi.sendGroupThreadReply(gid, parentId, wirePayload);
      const replyObj = res.reply ?? res;
      const replyId = String(replyObj.id || replyObj._id || "");
      if ((replyObj.encrypted || replyObj.e2ee) && localPlaintext && uid && replyId) {
        await rekeyCachedPlaintext(uid, clientId, replyId, localPlaintext);
      }

      const normalizedReply: GroupChatMessage = {
        ...normalizeIncomingMessage(replyObj, uid),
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

      patchMessageAcrossGroups(parentId, (m) => ({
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

  /* ---------------- 8, 9, 10, 11. POLLS ---------------- */
  async createPoll(
    groupId: string,
    payload: CreateGroupPollPayload,
  ): Promise<GroupChatMessage | null> {
    const gid = String(groupId);
    const uid = state.activeUserId || (await resolveCurrentUserId());
    const res = await groupsApi.createGroupPoll(gid, payload);
    if (res.message) {
      const normalized = normalizeIncomingMessage(
        res.message as unknown as GroupMessageView,
        uid,
      );
      upsertMessageInGroup(gid, normalized);
      return normalized;
    }
    return null;
  },

  async votePoll(
    groupId: string,
    messageId: string,
    optionIds: string | string[],
  ): Promise<GroupPollActionResponse | null> {
    const gid = String(groupId);
    const mid = String(messageId);
    if (voteInFlight.has(mid)) return null;

    const uid = state.activeUserId || (await resolveCurrentUserId()) || "";
    const normalizedIds = Array.isArray(optionIds) ? optionIds : [optionIds];
    const target = (state.messagesByGroup[gid] || []).find((m) =>
      sameId(m.id, mid),
    );
    const prevPoll = target?.poll
      ? (JSON.parse(JSON.stringify(target.poll)) as PollData)
      : null;

    voteInFlight.add(mid);
    if (prevPoll && uid) {
      const optimisticPoll = applyOptimisticPollVote(prevPoll, uid, normalizedIds);
      patchMessageAcrossGroups(mid, (m) => ({ ...m, poll: optimisticPoll }));
    }

    try {
      const res = await groupsApi.voteGroupPoll(gid, mid, normalizedIds);
      if (res.poll) {
        patchMessageAcrossGroups(mid, (m) => ({ ...m, poll: res.poll }));
      }
      return res;
    } catch (err) {
      if (prevPoll) {
        patchMessageAcrossGroups(mid, (m) => ({ ...m, poll: prevPoll }));
      }
      throw normalizeMessagesError(err);
    } finally {
      voteInFlight.delete(mid);
    }
  },

  async closePoll(
    groupId: string,
    messageId: string,
  ): Promise<GroupPollActionResponse> {
    const gid = String(groupId);
    const mid = String(messageId);
    const res = await groupsApi.closeGroupPoll(gid, mid);
    if (res.poll) {
      patchMessageAcrossGroups(mid, (m) => ({ ...m, poll: res.poll }));
    }
    return res;
  },

  async getPollDetails(
    groupId: string,
    messageId: string,
  ): Promise<GroupPollActionResponse> {
    return groupsApi.getGroupPollDetails(String(groupId), String(messageId));
  },

  /* ---------------- 12. DISAPPEARING ---------------- */
  async setDisappearing(
    groupId: string,
    seconds: DisappearingSeconds,
  ): Promise<DisappearingSeconds> {
    const gid = String(groupId);
    const grp = state.groups.find((g) => sameId(g.id, gid));
    const prevVal = grp?.disappearAfter ?? 0;

    setState((prev) => ({
      ...prev,
      groups: prev.groups.map((g) =>
        sameId(g.id, gid) ? { ...g, disappearAfter: seconds } : g,
      ),
    }));

    try {
      const res = await groupsApi.setGroupDisappearing(gid, seconds);
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          sameId(g.id, gid) ? { ...g, disappearAfter: res.disappearAfter } : g,
        ),
      }));
      return res.disappearAfter;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          sameId(g.id, gid) ? { ...g, disappearAfter: prevVal } : g,
        ),
      }));
      throw normalizeMessagesError(err);
    }
  },

  /* ---------------- 13. VIEW-ONCE ---------------- */
  async openViewOnce(groupId: string, messageId: string): Promise<void> {
    const gid = String(groupId);
    const mid = String(messageId);
    const target = (state.messagesByGroup[gid] || []).find((m) =>
      sameId(m.id, mid),
    );
    if (!target || target.viewOnceExpired || viewOnceInFlight.has(mid)) {
      return;
    }
    const uid = state.activeUserId || (await resolveCurrentUserId());
    viewOnceInFlight.add(mid);
    try {
      await groupsApi.markGroupViewOnceOpened(gid, mid);
      patchMessageAcrossGroups(mid, (m) => ({
        ...m,
        viewOnceExpired: true,
        viewOnceViewedBy: uid
          ? Array.from(new Set([...(m.viewOnceViewedBy || []).map(String), uid]))
          : m.viewOnceViewedBy,
        image: null,
        video: null,
        file: null,
        audio: null,
      }));
    } finally {
      viewOnceInFlight.delete(mid);
    }
  },

  /* ---------------- 14. SCHEDULED GROUP MESSAGES ---------------- */
  async fetchScheduled(groupId: string): Promise<ScheduledMessageRecord[]> {
    const gid = String(groupId);
    setState((prev) => ({
      ...prev,
      loadingScheduledByGroup: { ...prev.loadingScheduledByGroup, [gid]: true },
    }));
    try {
      const list = await scheduledApi.listScheduledMessages({
        groupId: gid,
        type: "group",
      });
      const decrypted = await decryptScheduledListForGroup(gid, list);
      setState((prev) => ({
        ...prev,
        scheduledByGroup: { ...prev.scheduledByGroup, [gid]: decrypted },
        loadingScheduledByGroup: { ...prev.loadingScheduledByGroup, [gid]: false },
      }));
      return decrypted;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loadingScheduledByGroup: { ...prev.loadingScheduledByGroup, [gid]: false },
      }));
      throw normalizeMessagesError(err);
    }
  },

  async scheduleGroupMessage(
    groupId: string,
    payload: { text: string; scheduledFor: string },
  ): Promise<ScheduledMessageRecord> {
    const gid = String(groupId);
    const uid = state.activeUserId || (await resolveCurrentUserId());
    const cleanText = payload.text.trim();
    const clientRequestId = `gsched-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    let timezone = "UTC";
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {}
    let wirePayload: ScheduleGroupMessagePayload = {
      text: cleanText,
      scheduledFor: payload.scheduledFor,
      timezone,
      clientRequestId,
    };

    if (isGroupEncrypted(gid)) {
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});
      if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
        throw new Error(
          mobileE2EEManager.lastError ||
            "End-to-end encryption keys are not ready on this device.",
        );
      }
      let enc: Awaited<ReturnType<typeof encryptGroupText>>;
      try {
        enc = await encryptGroupText(gid, cleanText);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (msg === "group-not-encrypted" || msg === "no-group-key") {
          const grp = state.groups.find((g) => sameId(g.id, gid));
          await prepareGroupKeys(
            gid,
            (grp?.members || []).map((m) => m.userId),
          );
          enc = await encryptGroupText(gid, cleanText);
        } else {
          throw err;
        }
      }
      wirePayload = {
        ...wirePayload,
        text: enc.text,
        iv: enc.iv,
        groupKeyVersion: enc.keyVersion,
        encryptionVersion: enc.encryptionVersion,
        algorithm: enc.algorithm,
        senderDeviceId: enc.senderDeviceId,
        encrypted: true,
        e2ee: true,
      };
    }

    const created = await groupsApi.scheduleGroupMessage(gid, wirePayload);
    const localRecord: ScheduledMessageRecord = {
      ...created,
      text: cleanText,
    };
    setState((prev) => {
      const existing = prev.scheduledByGroup[gid] || [];
      const id = String(created._id || created.id || "");
      if (existing.some((s) => sameId(s._id || s.id, id))) return prev;
      return {
        ...prev,
        scheduledByGroup: {
          ...prev.scheduledByGroup,
          [gid]: [...existing, localRecord],
        },
      };
    });
    return localRecord;
  },

  async updateScheduled(
    groupId: string,
    scheduleId: string,
    patch: UpdateScheduledPayload,
  ): Promise<ScheduledMessageRecord> {
    const gid = String(groupId);
    const prevList = state.scheduledByGroup[gid] || [];
    const uid = state.activeUserId || (await resolveCurrentUserId());

    let wirePatch: UpdateScheduledPayload = { ...patch };
    if (patch.text !== undefined && isGroupEncrypted(gid)) {
      if (uid) await mobileE2EEManager.init(uid).catch(() => {});
      const enc = await encryptGroupText(gid, patch.text);
      wirePatch = {
        ...wirePatch,
        text: enc.text,
        iv: enc.iv,
        groupKeyVersion: enc.keyVersion,
        encryptionVersion: enc.encryptionVersion,
        algorithm: enc.algorithm,
        senderDeviceId: enc.senderDeviceId,
      };
    }

    setState((prev) => ({
      ...prev,
      scheduledByGroup: {
        ...prev.scheduledByGroup,
        [gid]: prevList.map((s) =>
          sameId(s._id || s.id, scheduleId)
            ? {
                ...s,
                ...(patch.text !== undefined ? { text: patch.text } : {}),
                ...(patch.scheduledFor ? { scheduledFor: patch.scheduledFor } : {}),
              }
            : s,
        ),
      },
    }));

    try {
      const updated = await scheduledApi.updateScheduledMessage(
        scheduleId,
        wirePatch,
      );
      const localUpdated = {
        ...updated,
        ...(patch.text !== undefined ? { text: patch.text } : {}),
      };
      setState((prev) => ({
        ...prev,
        scheduledByGroup: {
          ...prev.scheduledByGroup,
          [gid]: (prev.scheduledByGroup[gid] || []).map((s) =>
            sameId(s._id || s.id, scheduleId) ? localUpdated : s,
          ),
        },
      }));
      return localUpdated;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        scheduledByGroup: { ...prev.scheduledByGroup, [gid]: prevList },
      }));
      throw normalizeMessagesError(err);
    }
  },

  async cancelScheduled(groupId: string, scheduleId: string): Promise<void> {
    const gid = String(groupId);
    const prevList = state.scheduledByGroup[gid] || [];
    setState((prev) => ({
      ...prev,
      scheduledByGroup: {
        ...prev.scheduledByGroup,
        [gid]: prevList.filter((s) => !sameId(s._id || s.id, scheduleId)),
      },
    }));
    try {
      await scheduledApi.cancelScheduledMessage(scheduleId);
    } catch (err) {
      setState((prev) => ({
        ...prev,
        scheduledByGroup: { ...prev.scheduledByGroup, [gid]: prevList },
      }));
      throw normalizeMessagesError(err);
    }
  },

  async sendScheduledNow(groupId: string, scheduleId: string): Promise<void> {
    const gid = String(groupId);
    await scheduledApi.sendScheduledMessageNow(scheduleId);
    setState((prev) => ({
      ...prev,
      scheduledByGroup: {
        ...prev.scheduledByGroup,
        [gid]: (prev.scheduledByGroup[gid] || []).filter(
          (s) => !sameId(s._id || s.id, scheduleId),
        ),
      },
    }));
  },

  /* ---------------- 15. MESSAGE COUNT ---------------- */
  async fetchMessageCount(groupId: string): Promise<number> {
    const gid = String(groupId);
    const { count } = await groupsApi.getGroupMessageCount(gid);
    setState((prev) => ({
      ...prev,
      messageCountByGroup: { ...prev.messageCountByGroup, [gid]: count },
    }));
    return count;
  },

  /* ---------------- 16. GROUP INVITATIONS ---------------- */
  async fetchInvites(opts?: { silent?: boolean }): Promise<GroupInviteItem[]> {
    ensureGroupsLifecycleInitialized();
    if (!opts?.silent) {
      setState({ loadingInvites: true, invitesError: undefined });
    }
    try {
      const invites = await groupsApi.getMyGroupInvites();
      setState({
        invites,
        invitesLoaded: true,
        loadingInvites: false,
        invitesError: undefined,
      });
      return invites;
    } catch (err) {
      const normalized = normalizeMessagesError(err);
      setState({
        loadingInvites: false,
        invitesError: normalized.message,
      });
      throw normalized;
    }
  },

  async acceptInvite(
    inviteId: string,
  ): Promise<{ groupId: string; groupName: string }> {
    const iid = String(inviteId);
    const res = await groupsApi.acceptGroupInvite(iid);
    setState((prev) => ({
      ...prev,
      invites: prev.invites.filter((i) => !sameId(i.id, iid)),
    }));
    const gid = String(res.groupId || "");
    if (gid) {
      await groupsStore.fetchGroups({ silent: true }).catch(() => {});
      await groupsStore.fetchGroupDetails(gid).catch(() => null);
      await prepareGroupKeys(gid).catch(() => 0);
    }
    return { groupId: gid, groupName: res.groupName };
  },

  async declineInvite(inviteId: string): Promise<void> {
    const iid = String(inviteId);
    const prevInvites = state.invites;
    setState((prev) => ({
      ...prev,
      invites: prev.invites.filter((i) => !sameId(i.id, iid)),
    }));
    try {
      await groupsApi.declineGroupInvite(iid);
    } catch (err) {
      setState({ invites: prevInvites });
      throw normalizeMessagesError(err);
    }
  },

  async inviteUser(groupId: string, userId: string) {
    return groupsApi.inviteUserToGroup(String(groupId), String(userId));
  },

  /* ---------------- 17. GROUP LOCATION SHARING ---------------- */
  async fetchActiveLocationShares(groupId: string) {
    const gid = String(groupId);
    const existingFetch = activeGroupLocationFetches.get(gid);
    if (existingFetch) return existingFetch;
    const request = groupsApi.getActiveGroupLocationShares(gid).then((active) => {
      const byId = new Map([...active.mine, ...active.inGroup].map((share) => [String(share._id || share.id), share]));
      setState((prev) => ({
        ...prev,
        activeSharesByGroup: { ...prev.activeSharesByGroup, [gid]: active },
        messagesByGroup: prev.messagesByGroup[gid]
          ? {
              ...prev.messagesByGroup,
              [gid]: prev.messagesByGroup[gid].map((message) => {
                const shareId = String(message.location?.shareId || "");
                const share = byId.get(shareId);
                if (!shareId || !message.location) return message;
                if (!share) return message.location.isLive ? { ...message, location: { ...message.location, isLive: false } } : message;
                const location = share.lastLocation;
                return location
                  ? { ...message, location: { ...message.location, lat: location.lat, lng: location.lng, accuracy: location.accuracy ?? undefined, isLive: true } }
                  : message;
              }),
            }
          : prev.messagesByGroup,
      }));
      return active;
    }).finally(() => activeGroupLocationFetches.delete(gid));
    activeGroupLocationFetches.set(gid, request);
    return request;
  },

  async shareCurrentLocation(
    groupId: string,
    coords: { lat: number; lng: number; accuracy?: number },
  ): Promise<GroupChatMessage> {
    const gid = String(groupId);
    const uid = state.activeUserId || (await resolveCurrentUserId());
    const clientId = `gloc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const res = await groupsApi.startGroupLocationShare(gid, {
      mode: "current",
      ...coords,
      clientId,
    });
    const rawMsg =
      "message" in res ? res.message : (res as GroupMessageView);
    const normalized = normalizeIncomingMessage(rawMsg, uid);
    upsertMessageInGroup(gid, normalized);
    return normalized;
  },

  async startLiveLocation(
    groupId: string,
    coords: { lat: number; lng: number; accuracy?: number; heading?: number; speed?: number },
    durationMin: 15 | 60 | 480 = 60,
  ): Promise<{ message: GroupChatMessage; share: GroupLocationShare }> {
    const gid = String(groupId);
    const uid = state.activeUserId || (await resolveCurrentUserId());
    const clientId = `glive-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const res = await groupsApi.startGroupLocationShare(gid, {
      mode: "live",
      ...coords,
      durationMin,
      clientId,
    });
    if (!("share" in res)) {
      throw new Error("Unexpected response when starting live location.");
    }
    const normalized = normalizeIncomingMessage(res.message, uid);
    upsertMessageInGroup(gid, normalized);
    setState((prev) => {
      const cur = prev.activeSharesByGroup[gid] || { mine: [], inGroup: [] };
      const sid = String(res.share._id || res.share.id || "");
      return {
        ...prev,
        activeSharesByGroup: {
          ...prev.activeSharesByGroup,
          [gid]: {
            mine: [
              ...cur.mine.filter((s) => !sameId(s._id || s.id, sid)),
              res.share,
            ],
            inGroup: cur.inGroup,
          },
        },
      };
    });
    return { message: normalized, share: res.share };
  },

  async updateLiveLocation(
    groupId: string,
    shareId: string,
    coords: { lat: number; lng: number; accuracy?: number; heading?: number; speed?: number },
  ) {
    const gid = String(groupId);
    try {
      return await groupsApi.updateGroupLocationShare(gid, shareId, coords);
    } catch (err) {
      const norm = normalizeMessagesError(err);
      if (norm.status === 404 || norm.status === 410) {
        setState((prev) => {
          const cur = prev.activeSharesByGroup[gid] || { mine: [], inGroup: [] };
          return {
            ...prev,
            activeSharesByGroup: {
              ...prev.activeSharesByGroup,
              [gid]: {
                mine: cur.mine.filter((s) => !sameId(s._id || s.id, shareId)),
                inGroup: cur.inGroup,
              },
            },
          };
        });
      }
      throw norm;
    }
  },

  async stopLiveLocation(groupId: string, shareId: string): Promise<void> {
    const gid = String(groupId);
    await groupsApi.stopGroupLocationShare(gid, shareId);
    setState((prev) => {
      const cur = prev.activeSharesByGroup[gid] || { mine: [], inGroup: [] };
      return {
        ...prev,
        activeSharesByGroup: {
          ...prev.activeSharesByGroup,
          [gid]: {
            mine: cur.mine.filter((s) => !sameId(s._id || s.id, shareId)),
            inGroup: cur.inGroup.filter((s) => !sameId(s._id || s.id, shareId)),
          },
        },
        messagesByGroup: prev.messagesByGroup[gid]
          ? {
              ...prev.messagesByGroup,
              [gid]: prev.messagesByGroup[gid].map((m) =>
                m.location?.shareId && sameId(m.location.shareId, shareId) && m.location
                  ? { ...m, location: { ...m.location, isLive: false } }
                  : m,
              ),
            }
          : prev.messagesByGroup,
      };
    });
  },

  /* ---------------- 18. GROUP KEY STATUS, SYNC & ROTATION ---------------- */
  async fetchPendingKeys(groupId: string): Promise<PendingGroupKeysPayload | null> {
    const gid = String(groupId);
    try {
      const payload = await groupsApi.getPendingGroupKeys(gid);
      setState((prev) => ({
        ...prev,
        pendingKeysByGroup: { ...prev.pendingKeysByGroup, [gid]: payload },
      }));
      return payload;
    } catch {
      return null;
    }
  },

  async syncGroupKeys(groupId: string): Promise<PendingGroupKeysPayload | null> {
    const gid = String(groupId);
    await loadGroupKeys(gid, { force: true }).catch(() => 0);
    await syncPendingGroupKeys(gid);
    await groupsStore.redecryptGroup(gid).catch(() => {});
    return groupsStore.fetchPendingKeys(gid);
  },

  async rotateGroupKeys(groupId: string): Promise<number> {
    const gid = String(groupId);
    const grp =
      state.groups.find((g) => sameId(g.id, gid)) ??
      (await groupsStore.fetchGroupDetails(gid));
    const memberIds = (grp?.members || []).map((m) => m.userId);
    const version = await rotateGroupKey(gid, memberIds);
    await groupsStore.fetchGroupDetails(gid).catch(() => null);
    await groupsStore.fetchPendingKeys(gid).catch(() => null);
    await groupsStore.redecryptGroup(gid).catch(() => {});
    return version;
  },

  /* ---------------- 19. GROUP CALL HISTORY ---------------- */
  async fetchGroupCallHistory(groupId: string): Promise<GroupCallHistoryItem[]> {
    const gid = String(groupId);
    setState((prev) => ({
      ...prev,
      loadingCallHistoryByGroup: { ...prev.loadingCallHistoryByGroup, [gid]: true },
    }));
    try {
      const items = await groupsApi.getGroupCallHistory(gid, { limit: 50 });
      setState((prev) => ({
        ...prev,
        callHistoryByGroup: { ...prev.callHistoryByGroup, [gid]: items },
        loadingCallHistoryByGroup: {
          ...prev.loadingCallHistoryByGroup,
          [gid]: false,
        },
      }));
      return items;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loadingCallHistoryByGroup: {
          ...prev.loadingCallHistoryByGroup,
          [gid]: false,
        },
      }));
      throw normalizeMessagesError(err);
    }
  },

  emitTyping(groupId: string, isTyping: boolean) {
    if (isTyping && privacyStore.getState().privacy?.typingIndicator === false) {
      return;
    }
    notificationSocket.emitGroupTyping(String(groupId), isTyping);
  },

  purgeLockedGroups(groupIds: string[]) {
    const targets = new Set((groupIds || []).map(String).filter(Boolean));
    if (targets.size === 0) return;
    let changed = false;
    const nextMsgs = { ...state.messagesByGroup };
    for (const gid of targets) {
      if (nextMsgs[gid]) {
        delete nextMsgs[gid];
        changed = true;
      }
    }
    if (changed) {
      setState({ messagesByGroup: nextMsgs });
    }
  },

  _teardownForTests() {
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

async function markGroupSeenCoalesced(gid: string): Promise<void> {
  if (chatLockManager.isChatLocked(gid)) {
    return;
  }
  if (privacyStore.getState().privacy?.readReceipts === false) {
    return;
  }
  if (seenInFlight.has(gid)) {
    seenDirty.add(gid);
    return;
  }
  seenInFlight.add(gid);
  try {
    await groupsApi.markGroupSeen(gid);
  } catch {
    // ignore transient receipt failures
  } finally {
    seenInFlight.delete(gid);
    if (seenDirty.has(gid)) {
      seenDirty.delete(gid);
      void markGroupSeenCoalesced(gid);
    }
  }
}

async function transmitGroupOptimistic(
  groupId: string,
  clientId: string,
  wirePayload: SendGroupMessagePayload,
  localPlaintext: string,
  uid: string | null,
  onUploadProgress?: (percent: number) => void,
): Promise<GroupChatMessage | null> {
  try {
    const saved = await groupsApi.sendGroupMessage(groupId, wirePayload, {
      onProgress: (percent) => {
        patchMessageInGroupState(groupId, clientId, { uploadProgress: percent });
        onUploadProgress?.(percent);
      },
    });
    const savedId = String(saved.id || saved._id || "");
    if ((saved.encrypted || saved.e2ee) && localPlaintext && uid && savedId) {
      await rekeyCachedPlaintext(uid, clientId, savedId, localPlaintext);
    }
    const reconciled: GroupChatMessage = {
      ...normalizeIncomingMessage(saved, uid),
      clientId: saved.clientId || clientId,
      _optimistic: false,
      uploadProgress: undefined,
      sendError: null,
      _pendingPayload: undefined,
      ...(localPlaintext && (saved.encrypted || saved.e2ee)
        ? {
            text: localPlaintext,
            decrypted: true,
            decryptFailed: false,
            decryptError: null,
            cryptoState: "decrypted" as const,
          }
        : {}),
    };
    upsertMessageInGroup(groupId, reconciled);
    return reconciled;
  } catch (err) {
    const normalized = normalizeMessagesError(err);
    patchMessageInGroupState(groupId, clientId, {
      status: "failed",
      sendError: normalized.message,
      uploadProgress: undefined,
      _optimistic: true,
    });
    throw normalized;
  }
}

export default groupsStore;
