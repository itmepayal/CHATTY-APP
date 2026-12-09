import { AxiosProgressEvent, AxiosRequestConfig } from "axios";
import { api } from "./client";
import {
  ATTACHMENT_FIELD,
  CreatePollResponse,
  DisappearingSeconds,
  MessageGift,
  MessageImage,
  MessageReaction,
  MessageSticker,
  MessageType,
  MessageUserRef,
  MessageView,
  MessagesApiError,
  PollData,
  ReactionDetailsResponse,
  ScheduledMessageRecord,
  ScheduledRecurrence,
  SendMessageAttachment,
  ToggleReactionResponse,
  executeWithChatLock,
  requirePathId,
  unwrapData,
} from "./messages.api";
import type { EcPublicJwk } from "../e2ee/e2eeCrypto";

export const GROUP_MAX_PINS = 5;

export type GroupMemberRole = "admin" | "member";
export type GroupWhoCanPin = "all" | "admins";
export type GroupWhoCanSend = "all" | "admins";
export type GroupMentionAllPermission = "everyone" | "admins_only" | "disabled";

export type GroupRequestOptions = {
  signal?: AbortSignal;
  unlockToken?: string;
  skipUnlockRetry?: boolean;
  timeout?: number;
  onProgress?: (percent: number) => void;
};

export type GroupMemberView = {
  userId: string;
  _id?: string;
  id?: string;
  fullName?: string;
  username?: string;
  avatar?: string | null;
  role: GroupMemberRole;
  joinedAt?: string;
  isOnline?: boolean;
  lastSeen?: string | null;
  hasPublicKey?: boolean;
};

export type GroupReadReceiptEntry = {
  userId: string;
  readAt?: string;
};

export type GroupMessageView = Omit<MessageView, "receiverId"> & {
  receiverId?: string;
  groupId: string;
  keyVersion?: number | null;
  readBy?: GroupReadReceiptEntry[];
  silentReadBy?: string[];
  mentions?: string[];
  mentionAll?: boolean;
  isSystem?: boolean;
  systemAction?: string;
};

export type GroupSummary = {
  id: string;
  _id?: string;
  name: string;
  description?: string;
  avatar?: string | null;
  owner: string;
  members: GroupMemberView[];
  memberCount?: number;
  whoCanPin?: GroupWhoCanPin;
  whoCanSendMessages?: GroupWhoCanSend;
  mentionAllPermission?: GroupMentionAllPermission;
  disappearAfter?: DisappearingSeconds;
  e2ee?: boolean;
  latestKeyVersion?: number;
  keyRotationPending?: boolean;
  restrictMessaging?: boolean;
  suspendedMembers?: string[];
  isArchived?: boolean;
  isLocked?: boolean;
  unreadCount?: number;
  lastMessage?: GroupMessageView | null;
  lastMessageAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type GroupKeyEntryInput = {
  userId: string;
  version: number;
  wrappedKey: string;
  iv: string;
};

export type GroupKeyRecord = {
  version: number;
  wrappedKey: string;
  iv: string;
  wrappedBy: string;
  wrapperPublicKey: EcPublicJwk | null;
  createdAt?: string;
};

export type GroupKeysPayload = {
  latestVersion: number;
  keys: GroupKeyRecord[];
};

export type PendingGroupKeyMember = {
  userId: string;
  missingVersions: number[];
  publicKey: EcPublicJwk | null;
};

export type PendingGroupKeysPayload = {
  notEncrypted: boolean;
  latestVersion: number;
  pending: PendingGroupKeyMember[];
};

export type CreateGroupPayload = {
  name: string;
  memberIds: string[];
  e2ee?: boolean;
  keys?: GroupKeyEntryInput[];
  avatar?: SendMessageAttachment | null;
};

export type UpdateGroupPayload = {
  name?: string;
  whoCanPin?: GroupWhoCanPin;
  whoCanSendMessages?: GroupWhoCanSend;
  mentionAllPermission?: GroupMentionAllPermission;
  avatar?: SendMessageAttachment | null;
};

export type GetGroupMessagesParams = {
  limit?: number;
  before?: string;
  after?: string;
};

export type SendGroupMessagePayload = {
  text?: string;
  clientId?: string;
  attachment?: SendMessageAttachment | null;
  image?: SendMessageAttachment | null;
  isVoice?: boolean;
  isVideo?: boolean;
  duration?: number;
  replyTo?: string | null;
  parentMessageId?: string | null;
  encrypted?: boolean;
  e2ee?: boolean;
  encryptedMedia?: boolean;
  encryptionVersion?: number;
  algorithm?: string;
  senderDeviceId?: string;
  iv?: string | null;
  keyVersion?: number | null;
  isForwarded?: boolean;
  isViewOnce?: boolean;
  expiresAt?: string | null;
  mentions?: string[];
  mentionAll?: boolean;
  gift?: MessageGift | Record<string, unknown> | null;
  sticker?: MessageSticker | Record<string, unknown> | null;
  messageType?: MessageType;
};

export type EditGroupMessagePayload = {
  text: string;
  encrypted?: boolean;
  e2ee?: boolean;
  iv?: string;
  keyVersion?: number;
  encryptionVersion?: number;
  algorithm?: string;
  senderDeviceId?: string;
  mentions?: string[];
  mentionAll?: boolean;
};

export type EditGroupMessageResponse = {
  groupId: string;
  messageId: string;
  text: string;
  isEdited?: boolean;
  editedAt?: string;
  encrypted?: boolean;
  e2ee?: boolean;
  iv?: string | null;
  keyVersion?: number | null;
  encryptionVersion?: number;
  algorithm?: string;
  senderDeviceId?: string;
  senderId?: unknown;
};

export type DeleteGroupMessageForMeResponse = {
  groupId: string;
  messageId: string;
  message?: string;
};

export type DeleteGroupMessageResponse = {
  groupId: string;
  messageId: string;
};

export type TogglePinGroupMessageResponse = {
  groupId: string;
  messageId: string;
  isPinned: boolean;
  pinnedBy: string | null;
  pinnedByUser?: MessageUserRef | null;
  pinnedAt?: string | null;
  message?: GroupMessageView;
};

export type ToggleStarGroupMessageResponse = {
  groupId: string;
  messageId: string;
  isStarred: boolean;
  userId: string;
};

export type GroupThreadResponse = {
  parentMessage: GroupMessageView;
  replies: GroupMessageView[];
  totalReplies: number;
  page: number;
  limit: number;
  totalPages: number;
  isGroup: true;
  groupId: string;
};

export type SendGroupThreadReplyPayload = {
  text?: string;
  clientId?: string;
  e2ee?: boolean;
  encrypted?: boolean;
  iv?: string;
  keyVersion?: number | null;
  encryptionVersion?: number;
  algorithm?: string;
  senderDeviceId?: string;
  image?: MessageImage | { url: string } | null;
  file?: { url: string; name?: string; size?: number; mimeType?: string } | null;
  audio?: { url: string; duration?: number; mimeType?: string } | null;
  video?: { url: string; duration?: number; mimeType?: string } | null;
  sticker?: MessageSticker | Record<string, unknown> | null;
  gift?: MessageGift | Record<string, unknown> | null;
  messageType?: MessageType;
};

export type SendGroupThreadReplyResponse = GroupMessageView & {
  reply: GroupMessageView;
  parentMessage: {
    id: string;
    threadReplyCount: number;
    threadLastReplyAt: string;
  };
};

export type CreateGroupPollPayload = {
  question: string;
  options: string[];
  isAnonymous?: boolean;
  allowMultipleAnswers?: boolean;
  canChangeVote?: boolean;
  expiresAt?: string | null;
};

export type GroupPollActionResponse = {
  messageId: string;
  isGroup: true;
  groupId: string;
  poll: PollData;
};

export type GroupDisappearingResponse = {
  groupId: string;
  disappearAfter: DisappearingSeconds;
  updatedBy: string;
};

export type GroupViewOnceOpenResponse = {
  success: boolean;
  messageId: string;
  viewOnceExpired: boolean;
};

export type ScheduleGroupMessagePayload = {
  text: string;
  scheduledFor: string;
  timezone?: string;
  encrypted?: boolean;
  e2ee?: boolean;
  iv?: string | null;
  groupKeyVersion?: number | null;
  encryptionVersion?: number;
  algorithm?: string;
  senderDeviceId?: string;
  clientRequestId?: string;
  recurrence?: ScheduledRecurrence;
};

export type MarkGroupSeenResponse = {
  groupId?: string;
  seenBy?: string;
  messageIds?: string[];
  count?: number;
};

export type GroupInviteItem = {
  id: string;
  _id?: string;
  groupId: string;
  groupName: string;
  groupAvatar?: string | null;
  memberCount: number;
  inviter: {
    id: string;
    fullName: string;
    username?: string;
    avatar?: string | null;
  };
  expiresAt: string;
  createdAt?: string;
};

export type AcceptGroupInviteResponse = {
  success: boolean;
  groupId: string;
  groupName: string;
};

export type DeclineGroupInviteResponse = {
  success: boolean;
  message?: string;
};

export type CreateGroupInviteResponse = {
  _id?: string;
  id?: string;
  groupId: string | { _id?: string; id?: string; name?: string; avatar?: unknown };
  inviteeId: string;
  inviterId: string;
  status: "pending" | "accepted" | "declined";
  expiresAt: string;
};

export type GroupMessageCountResponse = {
  count: number;
};

export type GroupLocationShare = {
  id?: string;
  _id?: string;
  groupId: string;
  sharerId: string;
  messageId?: string;
  status: "active" | "stopped" | "expired";
  expiresAt: string | null;
  lastLocation?: {
    lat: number;
    lng: number;
    accuracy?: number;
    heading?: number;
    speed?: number;
    updatedAt?: string;
  };
};

export type StartGroupLocationPayload = {
  mode: "current" | "live";
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
  durationMin?: 15 | 60 | 480;
  clientId?: string;
};

export type StartGroupLocationResponse =
  | GroupMessageView
  | { message: GroupMessageView; share: GroupLocationShare };

export type ActiveGroupSharesResponse = {
  mine: GroupLocationShare[];
  inGroup: GroupLocationShare[];
};

export type GroupCallHistoryItem = {
  id: string;
  groupId: string;
  type: "audio" | "video";
  status: string;
  duration: number;
  startedAt: string;
  endedAt?: string | null;
  participantCount: number;
  maxParticipants?: number;
  startedByMe: boolean;
  startedBy: { id: string; fullName?: string; avatar?: string };
  participants: Array<{ id: string; fullName?: string; avatar?: string }>;
};

function requireGroupId(groupId: string): string {
  const clean = typeof groupId === "string" ? groupId.trim() : "";
  if (!clean) {
    throw new MessagesApiError({
      code: "BAD_REQUEST",
      message: "Invalid group ID.",
      status: 400,
    });
  }
  return encodeURIComponent(clean);
}

function buildConfig(
  headers: Record<string, string>,
  options?: GroupRequestOptions,
  extra?: AxiosRequestConfig,
): AxiosRequestConfig {
  const config: AxiosRequestConfig = {
    ...(extra || {}),
    headers: {
      ...(extra?.headers || {}),
      ...headers,
    },
  };
  if (options?.signal) config.signal = options.signal;
  if (options?.timeout !== undefined) config.timeout = options.timeout;
  if (options?.onProgress) {
    const cb = options.onProgress;
    config.onUploadProgress = (evt: AxiosProgressEvent) => {
      if (evt.total && evt.total > 0) {
        cb(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
      }
    };
  }
  return config;
}

export function normalizeGroupSummary(raw: Record<string, unknown>): GroupSummary {
  const id = String(raw.id || raw._id || "");
  const membersRaw = Array.isArray(raw.members) ? raw.members : [];
  const members: GroupMemberView[] = membersRaw.map((m) => {
    const item = m as Record<string, unknown>;
    const userObj =
      item.userId && typeof item.userId === "object"
        ? (item.userId as Record<string, unknown>)
        : null;
    const uid = userObj
      ? String(userObj._id || userObj.id || "")
      : String(item.userId || item.id || item._id || "");
    return {
      userId: uid,
      id: uid,
      fullName: (userObj?.fullName ?? item.fullName) as string | undefined,
      username: (userObj?.username ?? item.username) as string | undefined,
      avatar: ((userObj?.avatar ?? item.avatar) as string | null | undefined) ?? null,
      role: item.role === "admin" ? "admin" : "member",
      joinedAt: item.joinedAt as string | undefined,
      isOnline: Boolean(userObj?.isOnline ?? item.isOnline),
      lastSeen: (userObj?.lastSeen ?? item.lastSeen ?? null) as string | null,
      hasPublicKey: Boolean(userObj?.hasPublicKey ?? item.hasPublicKey),
    };
  });

  const ownerVal = raw.owner;
  const owner =
    ownerVal && typeof ownerVal === "object"
      ? String(
          (ownerVal as Record<string, unknown>)._id ||
            (ownerVal as Record<string, unknown>).id ||
            "",
        )
      : String(ownerVal || "");

  const isArchived = Boolean(raw.isArchived ?? raw.archived);
  const latestKeyVersion =
    typeof raw.latestKeyVersion === "number"
      ? raw.latestKeyVersion
      : typeof raw.keyVersion === "number"
        ? raw.keyVersion
        : 0;

  return {
    ...(raw as unknown as GroupSummary),
    id,
    owner,
    members,
    isArchived,
    latestKeyVersion,
    memberCount:
      typeof raw.memberCount === "number" ? raw.memberCount : members.length,
    disappearAfter:
      typeof raw.disappearAfter === "number" ? raw.disappearAfter : 0,
  };
}

function buildGroupSendFormData(payload: SendGroupMessagePayload): FormData {
  const formData = new FormData();
  if (payload.clientId) formData.append("clientId", String(payload.clientId));
  formData.append("text", payload.text !== undefined ? String(payload.text) : "");

  const wantsEncrypted = Boolean(payload.encrypted ?? payload.e2ee);
  if (payload.encrypted !== undefined || payload.e2ee !== undefined) {
    formData.append("encrypted", wantsEncrypted ? "true" : "false");
    if (payload.e2ee !== undefined) {
      formData.append("e2ee", payload.e2ee ? "true" : "false");
    }
  }
  if (payload.encryptedMedia) {
    formData.append("encryptedMedia", "true");
  }
  if (payload.encryptionVersion !== undefined) {
    formData.append("encryptionVersion", String(payload.encryptionVersion));
  }
  if (payload.algorithm) {
    formData.append("algorithm", String(payload.algorithm));
  }
  if (payload.senderDeviceId) {
    formData.append("senderDeviceId", String(payload.senderDeviceId));
  }
  if (payload.iv) formData.append("iv", String(payload.iv));
  if (payload.keyVersion !== undefined && payload.keyVersion !== null) {
    formData.append("keyVersion", String(payload.keyVersion));
  }

  const file = payload.attachment ?? payload.image;
  if (file) {
    formData.append(ATTACHMENT_FIELD, file as unknown as Blob);
  }

  if (payload.replyTo) formData.append("replyTo", String(payload.replyTo));
  if (payload.parentMessageId) {
    formData.append("parentMessageId", String(payload.parentMessageId));
  }
  if (payload.isVoice) formData.append("isVoice", "true");
  if (payload.isVideo) formData.append("isVideo", "true");
  if (payload.isVoice || payload.isVideo) {
    formData.append("duration", String(payload.duration ?? 0));
  } else if (payload.duration !== undefined) {
    formData.append("duration", String(payload.duration));
  }
  if (payload.isForwarded) formData.append("isForwarded", "true");
  if (payload.isViewOnce) formData.append("isViewOnce", "true");
  if (payload.expiresAt) formData.append("expiresAt", String(payload.expiresAt));
  if (payload.mentionAll) formData.append("mentionAll", "true");
  if (Array.isArray(payload.mentions) && payload.mentions.length > 0) {
    formData.append("mentions", JSON.stringify(payload.mentions));
  }
  if (payload.gift) formData.append("gift", JSON.stringify(payload.gift));
  if (payload.sticker) {
    formData.append("sticker", JSON.stringify(payload.sticker));
  }
  if (payload.messageType) {
    formData.append("messageType", String(payload.messageType));
  }
  return formData;
}

/* ============================================================================
 * Group CRUD & Membership
 * ============================================================================ */

/** GET /groups */
export async function getMyGroups(
  options?: GroupRequestOptions,
): Promise<GroupSummary[]> {
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.get("/groups", buildConfig(headers, options));
    const data = unwrapData<Record<string, unknown>[] | { groups?: Record<string, unknown>[] }>(
      res.data,
    );
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.groups)
        ? data.groups
        : [];
    return list.map(normalizeGroupSummary);
  });
}

/** POST /groups */
export async function createGroup(
  payload: CreateGroupPayload,
  options?: GroupRequestOptions,
): Promise<GroupSummary> {
  return executeWithChatLock(null, options, async (headers) => {
    const body = payload.avatar
      ? (() => {
          const fd = new FormData();
          fd.append("name", payload.name.trim());
          fd.append("memberIds", JSON.stringify(payload.memberIds));
          if (payload.e2ee !== undefined) {
            fd.append("e2ee", payload.e2ee ? "true" : "false");
          }
          if (payload.keys) fd.append("keys", JSON.stringify(payload.keys));
          fd.append("avatar", payload.avatar as unknown as Blob);
          return fd;
        })()
      : {
          name: payload.name.trim(),
          memberIds: payload.memberIds,
          ...(payload.e2ee !== undefined ? { e2ee: payload.e2ee } : {}),
          ...(payload.keys ? { keys: payload.keys } : {}),
        };

    const res = await api.post(
      "/groups",
      body,
      buildConfig(
        headers,
        options,
        payload.avatar
          ? { headers: { "Content-Type": "multipart/form-data" } }
          : undefined,
      ),
    );
    return normalizeGroupSummary(unwrapData<Record<string, unknown>>(res.data));
  });
}

/** GET /groups/{id} */
export async function getGroupDetails(
  groupId: string,
  options?: GroupRequestOptions,
): Promise<GroupSummary> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.get(`/groups/${gid}`, buildConfig(headers, options));
    return normalizeGroupSummary(unwrapData<Record<string, unknown>>(res.data));
  });
}

/** PATCH /groups/{id} */
export async function updateGroup(
  groupId: string,
  payload: UpdateGroupPayload,
  options?: GroupRequestOptions,
): Promise<GroupSummary> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const body = payload.avatar
      ? (() => {
          const fd = new FormData();
          if (payload.name !== undefined) fd.append("name", payload.name.trim());
          if (payload.whoCanPin !== undefined) {
            fd.append("whoCanPin", payload.whoCanPin);
          }
          if (payload.whoCanSendMessages !== undefined) {
            fd.append("whoCanSendMessages", payload.whoCanSendMessages);
          }
          if (payload.mentionAllPermission !== undefined) {
            fd.append("mentionAllPermission", payload.mentionAllPermission);
          }
          fd.append("avatar", payload.avatar as unknown as Blob);
          return fd;
        })()
      : payload;

    const res = await api.patch(
      `/groups/${gid}`,
      body,
      buildConfig(
        headers,
        options,
        payload.avatar
          ? { headers: { "Content-Type": "multipart/form-data" } }
          : undefined,
      ),
    );
    return normalizeGroupSummary(unwrapData<Record<string, unknown>>(res.data));
  });
}

/** DELETE /groups/{id} */
export async function deleteGroup(
  groupId: string,
  options?: GroupRequestOptions,
): Promise<{ groupId: string }> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.delete(`/groups/${gid}`, buildConfig(headers, options));
    return unwrapData<{ groupId: string }>(res.data);
  });
}

/** POST /groups/{id}/members */
export async function addGroupMembers(
  groupId: string,
  memberIds: string[],
  options?: GroupRequestOptions,
): Promise<GroupSummary> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/members`,
      { memberIds },
      buildConfig(headers, options),
    );
    return normalizeGroupSummary(unwrapData<Record<string, unknown>>(res.data));
  });
}

/** DELETE /groups/{id}/members/{userId} */
export async function removeGroupMember(
  groupId: string,
  userId: string,
  options?: GroupRequestOptions,
): Promise<GroupSummary> {
  const gid = requireGroupId(groupId);
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.delete(
      `/groups/${gid}/members/${uid}`,
      buildConfig(headers, options),
    );
    return normalizeGroupSummary(unwrapData<Record<string, unknown>>(res.data));
  });
}

/** PATCH /groups/{id}/members/{userId}/role */
export async function updateGroupMemberRole(
  groupId: string,
  userId: string,
  role: GroupMemberRole,
  options?: GroupRequestOptions,
): Promise<GroupSummary> {
  const gid = requireGroupId(groupId);
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.patch(
      `/groups/${gid}/members/${uid}/role`,
      { role },
      buildConfig(headers, options),
    );
    return normalizeGroupSummary(unwrapData<Record<string, unknown>>(res.data));
  });
}

/** POST /groups/{id}/leave */
export async function leaveGroup(
  groupId: string,
  options?: GroupRequestOptions,
): Promise<{ groupId: string }> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/leave`,
      undefined,
      buildConfig(headers, options),
    );
    return unwrapData<{ groupId: string }>(res.data);
  });
}

/** PUT / DELETE /groups/{id}/archive */
export async function setGroupArchive(
  groupId: string,
  archived: boolean,
  options?: GroupRequestOptions,
): Promise<{ groupId: string; archived: boolean }> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    if (archived) {
      const res = await api.put(
        `/groups/${gid}/archive`,
        undefined,
        buildConfig(headers, options),
      );
      return unwrapData<{ groupId: string; archived: boolean }>(res.data);
    }
    const res = await api.delete(
      `/groups/${gid}/archive`,
      buildConfig(headers, options),
    );
    return unwrapData<{ groupId: string; archived: boolean }>(res.data);
  });
}

/* ============================================================================
 * Group E2EE Key Management
 * ============================================================================ */

/** GET /groups/{id}/keys */
export async function getGroupKeys(
  groupId: string,
  options?: GroupRequestOptions,
): Promise<GroupKeysPayload> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.get(`/groups/${gid}/keys`, buildConfig(headers, options));
    return unwrapData<GroupKeysPayload>(res.data);
  });
}

/** GET /groups/{id}/keys/pending */
export async function getPendingGroupKeys(
  groupId: string,
  options?: GroupRequestOptions,
): Promise<PendingGroupKeysPayload> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.get(
      `/groups/${gid}/keys/pending`,
      buildConfig(headers, options),
    );
    return unwrapData<PendingGroupKeysPayload>(res.data);
  });
}

/** POST /groups/{id}/keys */
export async function postGroupKeys(
  groupId: string,
  payload: { version?: number; keys: GroupKeyEntryInput[] },
  options?: GroupRequestOptions,
): Promise<{ latestVersion?: number; saved?: number }> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/keys`,
      {
        ...(payload.version !== undefined ? { version: payload.version } : {}),
        keys: payload.keys,
        entries: payload.keys,
      },
      buildConfig(headers, options),
    );
    return unwrapData<{ latestVersion?: number; saved?: number }>(res.data);
  });
}

/* ============================================================================
 * Group Messages (Core)
 * ============================================================================ */

/** GET /groups/{id}/messages */
export async function getGroupMessages(
  groupId: string,
  params?: GetGroupMessagesParams,
  options?: GroupRequestOptions,
): Promise<GroupMessageView[]> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const query: Record<string, string | number> = {};
    if (params?.limit !== undefined) query.limit = params.limit;
    if (params?.before) query.before = params.before;
    if (params?.after) query.after = params.after;

    const res = await api.get(
      `/groups/${gid}/messages`,
      buildConfig(headers, options, {
        params: Object.keys(query).length ? query : undefined,
      }),
    );
    const data = unwrapData<GroupMessageView[] | { messages?: GroupMessageView[] }>(
      res.data,
    );
    if (Array.isArray(data)) return data;
    return Array.isArray(data?.messages) ? data.messages : [];
  });
}

/** GET /groups/{id}/messages/pinned */
export async function getPinnedGroupMessages(
  groupId: string,
  options?: GroupRequestOptions,
): Promise<GroupMessageView[]> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.get(
      `/groups/${gid}/messages/pinned`,
      buildConfig(headers, options),
    );
    const data = unwrapData<GroupMessageView[]>(res.data);
    return Array.isArray(data) ? data : [];
  });
}

/** POST /groups/{id}/messages */
export async function sendGroupMessage(
  groupId: string,
  payload: SendGroupMessagePayload | FormData,
  options?: GroupRequestOptions,
): Promise<GroupMessageView> {
  const gid = requireGroupId(groupId);
  const body =
    typeof FormData !== "undefined" && payload instanceof FormData
      ? payload
      : buildGroupSendFormData(payload as SendGroupMessagePayload);

  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/messages`,
      body,
      buildConfig(headers, options, {
        headers: { "Content-Type": "multipart/form-data" },
      }),
    );
    return unwrapData<GroupMessageView>(res.data);
  });
}

/** PATCH /groups/{id}/messages/{messageId} */
export async function editGroupMessage(
  groupId: string,
  messageId: string,
  payload: EditGroupMessagePayload,
  options?: GroupRequestOptions,
): Promise<EditGroupMessageResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.patch(
      `/groups/${gid}/messages/${mid}`,
      payload,
      buildConfig(headers, options),
    );
    return unwrapData<EditGroupMessageResponse>(res.data);
  });
}

/** DELETE /groups/{id}/messages/{messageId} */
export async function deleteGroupMessage(
  groupId: string,
  messageId: string,
  options?: GroupRequestOptions,
): Promise<DeleteGroupMessageResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.delete(
      `/groups/${gid}/messages/${mid}`,
      buildConfig(headers, options),
    );
    return unwrapData<DeleteGroupMessageResponse>(res.data);
  });
}

/** POST /groups/{id}/seen */
export async function markGroupSeen(
  groupId: string,
  options?: GroupRequestOptions,
): Promise<MarkGroupSeenResponse> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/seen`,
      undefined,
      buildConfig(headers, options),
    );
    return unwrapData<MarkGroupSeenResponse>(res.data);
  });
}

/* ============================================================================
 * 14 Group Feature Endpoints
 * ============================================================================ */

/** 1. DELETE /groups/{id}/messages/{messageId}/me */
export async function deleteGroupMessageForMe(
  groupId: string,
  messageId: string,
  options?: GroupRequestOptions,
): Promise<DeleteGroupMessageForMeResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.delete(
      `/groups/${gid}/messages/${mid}/me`,
      buildConfig(headers, options),
    );
    return unwrapData<DeleteGroupMessageForMeResponse>(res.data);
  });
}

/** 2. PATCH /groups/{id}/messages/{messageId}/pin */
export async function togglePinGroupMessage(
  groupId: string,
  messageId: string,
  options?: GroupRequestOptions,
): Promise<TogglePinGroupMessageResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.patch(
      `/groups/${gid}/messages/${mid}/pin`,
      undefined,
      buildConfig(headers, options),
    );
    return unwrapData<TogglePinGroupMessageResponse>(res.data);
  });
}

/** 3. PATCH /groups/{id}/messages/{messageId}/star */
export async function toggleStarGroupMessage(
  groupId: string,
  messageId: string,
  options?: GroupRequestOptions,
): Promise<ToggleStarGroupMessageResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.patch(
      `/groups/${gid}/messages/${mid}/star`,
      undefined,
      buildConfig(headers, options),
    );
    return unwrapData<ToggleStarGroupMessageResponse>(res.data);
  });
}

/** 4. POST /groups/{id}/messages/{messageId}/reactions */
export async function toggleGroupReaction(
  groupId: string,
  messageId: string,
  payload: { emoji: string; allowMultiple?: boolean },
  options?: GroupRequestOptions,
): Promise<ToggleReactionResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/messages/${mid}/reactions`,
      payload,
      buildConfig(headers, options),
    );
    return unwrapData<ToggleReactionResponse>(res.data);
  });
}

/** 5. GET /groups/{id}/messages/{messageId}/reactions */
export async function getGroupReactionDetails(
  groupId: string,
  messageId: string,
  options?: GroupRequestOptions,
): Promise<ReactionDetailsResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.get(
      `/groups/${gid}/messages/${mid}/reactions`,
      buildConfig(headers, options),
    );
    return unwrapData<ReactionDetailsResponse>(res.data);
  });
}

/** 6. GET /groups/{id}/messages/{messageId}/thread */
export async function getGroupThread(
  groupId: string,
  messageId: string,
  params?: { page?: number; limit?: number },
  options?: GroupRequestOptions,
): Promise<GroupThreadResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const query: Record<string, number> = {};
    if (params?.page !== undefined) query.page = params.page;
    if (params?.limit !== undefined) query.limit = params.limit;

    const res = await api.get(
      `/groups/${gid}/messages/${mid}/thread`,
      buildConfig(headers, options, {
        params: Object.keys(query).length ? query : undefined,
      }),
    );
    return unwrapData<GroupThreadResponse>(res.data);
  });
}

/** 7. POST /groups/{id}/messages/{messageId}/thread */
export async function sendGroupThreadReply(
  groupId: string,
  messageId: string,
  payload: SendGroupThreadReplyPayload,
  options?: GroupRequestOptions,
): Promise<SendGroupThreadReplyResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/messages/${mid}/thread`,
      payload,
      buildConfig(headers, options),
    );
    return unwrapData<SendGroupThreadReplyResponse>(res.data);
  });
}

/** 8. POST /groups/{id}/polls */
export async function createGroupPoll(
  groupId: string,
  payload: CreateGroupPollPayload,
  options?: GroupRequestOptions,
): Promise<CreatePollResponse> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/polls`,
      payload,
      buildConfig(headers, options),
    );
    return unwrapData<CreatePollResponse>(res.data);
  });
}

/** 9. POST /groups/{id}/messages/{messageId}/poll/vote */
export async function voteGroupPoll(
  groupId: string,
  messageId: string,
  optionIds: string | string[],
  options?: GroupRequestOptions,
): Promise<GroupPollActionResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  const normalizedOptionIds = Array.isArray(optionIds)
    ? optionIds
    : optionIds !== undefined && optionIds !== null
      ? [optionIds]
      : [];
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/messages/${mid}/poll/vote`,
      { optionIds: normalizedOptionIds },
      buildConfig(headers, options),
    );
    return unwrapData<GroupPollActionResponse>(res.data);
  });
}

/** 10. POST /groups/{id}/messages/{messageId}/poll/close */
export async function closeGroupPoll(
  groupId: string,
  messageId: string,
  options?: GroupRequestOptions,
): Promise<GroupPollActionResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/messages/${mid}/poll/close`,
      undefined,
      buildConfig(headers, options),
    );
    return unwrapData<GroupPollActionResponse>(res.data);
  });
}

/** 11. GET /groups/{id}/messages/{messageId}/poll */
export async function getGroupPollDetails(
  groupId: string,
  messageId: string,
  options?: GroupRequestOptions,
): Promise<GroupPollActionResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.get(
      `/groups/${gid}/messages/${mid}/poll`,
      buildConfig(headers, options),
    );
    return unwrapData<GroupPollActionResponse>(res.data);
  });
}

/** 12. PATCH /groups/{id}/disappearing */
export async function setGroupDisappearing(
  groupId: string,
  seconds: DisappearingSeconds,
  options?: GroupRequestOptions,
): Promise<GroupDisappearingResponse> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.patch(
      `/groups/${gid}/disappearing`,
      { seconds },
      buildConfig(headers, options),
    );
    return unwrapData<GroupDisappearingResponse>(res.data);
  });
}

/** 13. POST /groups/{id}/messages/{messageId}/view-once/open */
export async function markGroupViewOnceOpened(
  groupId: string,
  messageId: string,
  options?: GroupRequestOptions,
): Promise<GroupViewOnceOpenResponse> {
  const gid = requireGroupId(groupId);
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/messages/${mid}/view-once/open`,
      undefined,
      buildConfig(headers, options),
    );
    return unwrapData<GroupViewOnceOpenResponse>(res.data);
  });
}

/** 14. POST /groups/{id}/schedule */
export async function scheduleGroupMessage(
  groupId: string,
  payload: ScheduleGroupMessagePayload,
  options?: GroupRequestOptions,
): Promise<ScheduledMessageRecord> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/schedule`,
      payload,
      buildConfig(headers, options),
    );
    return unwrapData<ScheduledMessageRecord>(res.data);
  });
}

/* ============================================================================
 * Group Invitations, Count, Location Sharing & Group Call History
 * ============================================================================ */

/** GET /groups/invites/my */
export async function getMyGroupInvites(
  options?: GroupRequestOptions,
): Promise<GroupInviteItem[]> {
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.get(
      "/groups/invites/my",
      buildConfig(headers, options),
    );
    const data = unwrapData<Record<string, unknown>[]>(res.data);
    if (!Array.isArray(data)) return [];
    return data.map((inv) => {
      const inviterObj =
        inv.inviter && typeof inv.inviter === "object"
          ? (inv.inviter as Record<string, unknown>)
          : {};
      return {
        id: String(inv.id || inv._id || ""),
        _id: inv._id ? String(inv._id) : undefined,
        groupId: String(inv.groupId || ""),
        groupName: String(inv.groupName || "Group"),
        groupAvatar: (inv.groupAvatar as string | null | undefined) || null,
        memberCount: Number(inv.memberCount || 0),
        inviter: {
          id: String(inviterObj.id || inviterObj._id || ""),
          fullName: String(inviterObj.fullName || "User"),
          username: inviterObj.username ? String(inviterObj.username) : undefined,
          avatar: (inviterObj.avatar as string | null | undefined) || null,
        },
        expiresAt: String(inv.expiresAt || ""),
        createdAt: inv.createdAt ? String(inv.createdAt) : undefined,
      };
    });
  });
}

function requireInviteId(inviteId: string): string {
  const clean = typeof inviteId === "string" ? inviteId.trim() : "";
  if (!clean) {
    throw new MessagesApiError({
      code: "BAD_REQUEST",
      message: "Invalid invitation ID.",
      status: 400,
    });
  }
  return encodeURIComponent(clean);
}

/** POST /groups/invites/{inviteId}/accept */
export async function acceptGroupInvite(
  inviteId: string,
  options?: GroupRequestOptions,
): Promise<AcceptGroupInviteResponse> {
  const iid = requireInviteId(inviteId);
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.post(
      `/groups/invites/${iid}/accept`,
      undefined,
      buildConfig(headers, options),
    );
    const data = unwrapData<AcceptGroupInviteResponse>(res.data);
    return {
      ...data,
      groupId: String(data?.groupId || ""),
    };
  });
}

/** POST /groups/invites/{inviteId}/decline */
export async function declineGroupInvite(
  inviteId: string,
  options?: GroupRequestOptions,
): Promise<DeclineGroupInviteResponse> {
  const iid = requireInviteId(inviteId);
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.post(
      `/groups/invites/${iid}/decline`,
      undefined,
      buildConfig(headers, options),
    );
    return unwrapData<DeclineGroupInviteResponse>(res.data);
  });
}

/** POST /groups/{id}/invites */
export async function inviteUserToGroup(
  groupId: string,
  userId: string,
  options?: GroupRequestOptions,
): Promise<CreateGroupInviteResponse> {
  const gid = requireGroupId(groupId);
  const uid = String(userId || "").trim();
  if (!uid) {
    throw new MessagesApiError({
      code: "BAD_REQUEST",
      message: "Invalid user ID.",
      status: 400,
    });
  }
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/invites`,
      { userId: uid },
      buildConfig(headers, options),
    );
    return unwrapData<CreateGroupInviteResponse>(res.data);
  });
}

/** GET /groups/{id}/messages/count */
export async function getGroupMessageCount(
  groupId: string,
  options?: GroupRequestOptions,
): Promise<GroupMessageCountResponse> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.get(
      `/groups/${gid}/messages/count`,
      buildConfig(headers, options),
    );
    const data = unwrapData<GroupMessageCountResponse>(res.data);
    return { count: Number(data?.count || 0) };
  });
}

/** POST /groups/{id}/location */
export async function startGroupLocationShare(
  groupId: string,
  payload: StartGroupLocationPayload,
  options?: GroupRequestOptions,
): Promise<StartGroupLocationResponse> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/location`,
      payload,
      buildConfig(headers, options),
    );
    return unwrapData<StartGroupLocationResponse>(res.data);
  });
}

/** GET /groups/{id}/location/active */
export async function getActiveGroupLocationShares(
  groupId: string,
  options?: GroupRequestOptions,
): Promise<ActiveGroupSharesResponse> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.get(
      `/groups/${gid}/location/active`,
      buildConfig(headers, options),
    );
    const data = unwrapData<ActiveGroupSharesResponse>(res.data);
    return {
      mine: Array.isArray(data?.mine) ? data.mine : [],
      inGroup: Array.isArray(data?.inGroup) ? data.inGroup : [],
    };
  });
}

/** PATCH /groups/{id}/location/{shareId} */
export async function updateGroupLocationShare(
  groupId: string,
  shareId: string,
  coords: {
    lat: number;
    lng: number;
    accuracy?: number;
    heading?: number;
    speed?: number;
  },
  options?: GroupRequestOptions,
): Promise<{ skipped?: boolean; shareId?: string; locationPayload?: unknown }> {
  const gid = requireGroupId(groupId);
  const sid = requirePathId(shareId, "shareId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.patch(
      `/groups/${gid}/location/${sid}`,
      coords,
      buildConfig(headers, options),
    );
    return unwrapData<{
      skipped?: boolean;
      shareId?: string;
      locationPayload?: unknown;
    }>(res.data);
  });
}

/** POST /groups/{id}/location/{shareId}/stop */
export async function stopGroupLocationShare(
  groupId: string,
  shareId: string,
  options?: GroupRequestOptions,
): Promise<{ shareId: string }> {
  const gid = requireGroupId(groupId);
  const sid = requirePathId(shareId, "shareId");
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.post(
      `/groups/${gid}/location/${sid}/stop`,
      undefined,
      buildConfig(headers, options),
    );
    return unwrapData<{ shareId: string }>(res.data);
  });
}

/** GET /group-calls/history */
export async function getMyGroupCallHistory(
  params?: { page?: number; limit?: number },
  options?: GroupRequestOptions,
): Promise<GroupCallHistoryItem[]> {
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.get(
      "/group-calls/history",
      buildConfig(headers, options, { params }),
    );
    const data = unwrapData<GroupCallHistoryItem[]>(res.data);
    return Array.isArray(data) ? data : [];
  });
}

/** GET /group-calls/group/{id} */
export async function getGroupCallHistory(
  groupId: string,
  params?: { page?: number; limit?: number },
  options?: GroupRequestOptions,
): Promise<GroupCallHistoryItem[]> {
  const gid = requireGroupId(groupId);
  return executeWithChatLock(groupId, options, async (headers) => {
    const res = await api.get(
      `/group-calls/group/${gid}`,
      buildConfig(headers, options, { params }),
    );
    const data = unwrapData<GroupCallHistoryItem[]>(res.data);
    return Array.isArray(data) ? data : [];
  });
}

export const groupsApi = {
  getMyGroups,
  createGroup,
  getGroupDetails,
  updateGroup,
  deleteGroup,
  addGroupMembers,
  removeGroupMember,
  updateGroupMemberRole,
  leaveGroup,
  setGroupArchive,
  getGroupKeys,
  getPendingGroupKeys,
  postGroupKeys,
  getGroupMessages,
  getGroupMessageCount,
  getPinnedGroupMessages,
  sendGroupMessage,
  editGroupMessage,
  deleteGroupMessage,
  markGroupSeen,
  deleteGroupMessageForMe,
  togglePinGroupMessage,
  toggleStarGroupMessage,
  toggleGroupReaction,
  getGroupReactionDetails,
  getGroupThread,
  sendGroupThreadReply,
  createGroupPoll,
  voteGroupPoll,
  closeGroupPoll,
  getGroupPollDetails,
  setGroupDisappearing,
  markGroupViewOnceOpened,
  scheduleGroupMessage,
  getMyGroupInvites,
  acceptGroupInvite,
  declineGroupInvite,
  inviteUserToGroup,
  startGroupLocationShare,
  getActiveGroupLocationShares,
  updateGroupLocationShare,
  stopGroupLocationShare,
  getMyGroupCallHistory,
  getGroupCallHistory,
};

export default groupsApi;
