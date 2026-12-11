import axios, { AxiosProgressEvent, AxiosRequestConfig } from "axios";
import { api, getErrorMessage } from "./client";

/**
 * Backend constants mirrored from `server/src/modules/messaging/constants/messages.constants.js`.
 */
export const MAX_TEXT_LENGTH = 4000;
export const MAX_CIPHERTEXT_LENGTH = 24000;
export const MAX_WRAPPED_KEY_LENGTH = 2048;
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const MAX_PINS = 3;
export const MAX_FORWARD_TARGETS = 5;
export const MAX_NORMAL_FILE_SIZE = 10 * 1024 * 1024;
export const MAX_MEDIA_FILE_SIZE = 50 * 1024 * 1024;
export const MAX_VOICE_SECONDS = 300;
export const MAX_VIDEO_SECONDS = 60;
export const SEARCH_MIN_LENGTH = 2;
export const DEFAULT_SEARCH_LIMIT = 30;
export const MAX_SEARCH_LIMIT = 50;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 10;
export const POLL_QUESTION_MAX_LENGTH = 500;
export const POLL_OPTION_MAX_LENGTH = 200;
export const REPORT_DETAILS_MAX_LENGTH = 500;
export const ATTACHMENT_FIELD = "image" as const;

export const ALLOWED_DISAPPEAR_TIMERS = [0, 86400, 604800, 7776000] as const;
export type DisappearingSeconds = (typeof ALLOWED_DISAPPEAR_TIMERS)[number] | number;

export const LIVE_DURATIONS_MIN = [15, 60, 480] as const;
export type LiveDurationMinutes = (typeof LIVE_DURATIONS_MIN)[number] | number;

export const REPORT_REASONS = [
  "spam",
  "harassment",
  "fake_account",
  "inappropriate",
  "inappropriate_profile",
  "inappropriate_content",
  "impersonation",
  "hate_speech",
  "other",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export type MessageType =
  | "text"
  | "image"
  | "file"
  | "audio"
  | "video"
  | "location"
  | "poll"
  | "gift"
  | "story_reply"
  | "sticker";

export type MessageStatus = "sent" | "delivered" | "seen";

export type MessageUserRef = {
  id: string;
  fullName: string;
  username?: string;
  avatar?: string;
};

export type MessageImage = {
  url: string;
  public_id?: string;
};

export type MessageFile = {
  url: string;
  name?: string;
  size?: number;
  mimeType?: string;
};

export type MessageAudio = {
  url: string;
  duration?: number;
  mimeType?: string;
};

export type MessageVideo = {
  url: string;
  duration?: number;
  mimeType?: string;
};

export type MessageLocation = {
  lat: number;
  lng: number;
  accuracy?: number;
  isLive?: boolean;
  shareId?: string | null;
};

export type MessageKeyEnvelope = {
  deviceId: string;
  userId: string;
  wrappedKey: string;
  encryptedKey?: string;
  iv: string;
  keyVersion?: number;
};

export type MessageReaction = {
  userId: string;
  emoji: string;
  createdAt?: string;
};

export type ReactionUserSummary = {
  id: string;
  fullName?: string;
  username?: string;
  avatar?: string;
};

export type ReactionSummaryItem = {
  emoji: string;
  count: number;
  users: ReactionUserSummary[];
};

export type ReactionDetailsResponse = {
  messageId: string;
  total: number;
  summary: ReactionSummaryItem[];
  reactions: MessageReaction[];
};

export type ToggleReactionPayload = {
  emoji: string;
  allowMultiple?: boolean;
  isGroup?: boolean;
  groupId?: string;
};

export type ToggleReactionResponse = {
  messageId: string;
  reactions: MessageReaction[];
  summary: ReactionSummaryItem[];
  total: number;
  reactionSummary: {
    total: number;
    summary: ReactionSummaryItem[];
  };
  action: "added" | "removed" | "replaced";
};

export type LegacyReactResponse = {
  messageId: string;
  reactions: Array<{
    userId: string;
    emoji: string;
  }>;
};

export type MessageGift = {
  id?: string;
  giftId?: string;
  slug?: string;
  name: string;
  icon?: string;
  image?: string;
  category?: string;
  coinPrice?: number;
  rarity?: string;
  badge?: string;
  isAnimated?: boolean;
  animation?: string;
  color?: string;
  message?: string;
  senderName?: string;
};

export type MessageSticker = {
  stickerId?: string;
  packId?: string;
  packName?: string;
  url: string;
  thumbnailUrl?: string;
  name?: string;
  altText?: string;
  isAnimated?: boolean;
  format?: string;
  width?: number;
  height?: number;
};

export type MessageStoryReply = {
  storyId: string;
  storyOwnerId?: string;
  storyMediaType?: "image" | "video" | "text";
  storyPreviewUrl?: string;
  storyCaption?: string;
  storyTextContent?: string;
};

export type MessageLinkPreview = {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
};

export type MessageReplyPreview = {
  id: string;
  senderId: string | null;
  text?: string;
  encrypted?: boolean;
  e2ee?: boolean;
  encryptedMedia?: boolean;
  encryptionVersion?: number;
  iv?: string | null;
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  keyEnvelopes?: MessageKeyEnvelope[];
  image?: MessageImage | null;
  file?: MessageFile | null;
  audio?: MessageAudio | null;
  video?: MessageVideo | null;
  gift?: { name?: string; icon?: string } | null;
  sticker?: { url?: string; name?: string } | null;
  isDeleted?: boolean;
  deletedBySender?: boolean;
};

export type PollVoter = {
  id: string;
  fullName?: string;
  username?: string;
  avatar?: string;
};

export type PollOption = {
  _id: string;
  id?: string;
  text: string;
  voteCount: number;
  percentage?: number;
  hasVoted?: boolean;
  votes?: string[];
  voters?: PollVoter[];
};

export type PollData = {
  question: string;
  type: "single" | "multiple";
  options: PollOption[];
  isAnonymous: boolean;
  allowMultipleAnswers: boolean;
  canChangeVote: boolean;
  isClosed: boolean;
  isEnded?: boolean;
  closedBy?: string | null;
  closedAt?: string | null;
  endedAt?: string | null;
  createdBy?: string | null;
  expiresAt?: string | null;
  totalVotes: number;
  totalVoters?: number;
};

export type CreatePollPayload = {
  receiverId?: string;
  groupId?: string;
  targetId?: string;
  isGroup?: boolean;
  question: string;
  options: string[];
  isAnonymous?: boolean;
  allowMultipleAnswers?: boolean;
  canChangeVote?: boolean;
  expiresAt?: string | null;
};

export type CreatePollResponse = {
  message: MessageView;
  poll: PollData;
};

export type PollActionResponse = {
  messageId: string;
  isGroup: boolean;
  groupId: string | null;
  poll: PollData;
};

export type MessageView = {
  id: string;
  _id?: string;
  senderId: string;
  receiverId: string;
  sender?: MessageUserRef;
  receiver?: MessageUserRef;
  text: string;
  encrypted: boolean;
  e2ee?: boolean;
  encryptedMedia?: boolean;
  encryptionVersion?: number;
  iv: string | null;
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  keyEnvelopes: MessageKeyEnvelope[];
  image: MessageImage | null;
  file: MessageFile | null;
  audio: MessageAudio | null;
  video: MessageVideo | null;
  location: MessageLocation | null;
  clientId?: string;
  reactions: MessageReaction[];
  parentMessageId: string | null;
  threadReplyCount: number;
  threadLastReplyAt: string | null;
  threadParticipants: string[];
  poll: PollData | null;
  gift: MessageGift | null;
  messageType: MessageType;
  storyReply: MessageStoryReply | null;
  sticker: MessageSticker | null;
  isViewOnce: boolean;
  viewOnceViewedBy: string[];
  viewOnceExpired: boolean;
  expiresAt: string | null;
  replyTo: MessageReplyPreview | null;
  isForwarded: boolean;
  isPinned: boolean;
  pinnedBy?: string | null;
  pinnedAt?: string | null;
  isStarred: boolean;
  starredBy: string[];
  isEdited: boolean;
  editedAt?: string | null;
  linkPreview: MessageLinkPreview | null;
  isDeleted: boolean;
  isLocked?: boolean;
  status: MessageStatus;
  deliveredAt?: string | null;
  seenAt?: string | null;
  createdAt: string | null;
  updatedAt?: string | null;
};

export type SidebarUser = {
  id: string;
  fullName: string;
  email?: string;
  avatar: string;
  bio?: string;
  customStatus?: string;
  lastSeen?: string | null;
  showOnlineStatus?: boolean;
  readReceipts?: boolean;
  typingIndicator?: boolean;
  isAboutRestricted?: boolean;
  isCustomStatusRestricted?: boolean;
  isPhotoRestricted?: boolean;
  isLastSeenRestricted?: boolean;
  isOnlineRestricted?: boolean;
  canAddToGroup?: boolean;
  isBlocked: boolean;
  isLocked: boolean;
  isArchived: boolean;
  hasPublicKey?: boolean;
  unreadCount: number;
  lastMessage: MessageView | null;
  lastMessageAt: string | null;
  ts: number;
};

export type GetSidebarParams = {
  search?: string;
  q?: string;
  page?: number;
  limit?: number;
};

export type GetConversationParams = {
  cursor?: string;
  limit?: number;
  before?: string;
  after?: string;
};

export type ReactNativeUploadFile = {
  uri: string;
  name?: string;
  type?: string;
  size?: number;
};

export type SendMessageAttachment = File | Blob | ReactNativeUploadFile;

export type SendMessagePayload = {
  text?: string;
  clientId?: string;
  attachment?: SendMessageAttachment | null;
  image?: SendMessageAttachment | null;
  isVoice?: boolean;
  isVideo?: boolean;
  duration?: number;
  iv?: string | null;
  replyTo?: string | null;
  encrypted?: boolean;
  e2ee?: boolean;
  encryptedMedia?: boolean;
  encryptionVersion?: number;
  keyEnvelopes?: MessageKeyEnvelope[];
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  isViewOnce?: boolean;
  expiresAt?: string | null;
  parentMessageId?: string | null;
  gift?: MessageGift | Record<string, unknown> | null;
  storyReply?: MessageStoryReply | Record<string, unknown> | null;
  sticker?: MessageSticker | Record<string, unknown> | null;
  messageType?: MessageType;
};

export type EditMessagePayload = {
  text: string;
  encrypted?: boolean;
  e2ee?: boolean;
  encryptedMedia?: boolean;
  encryptionVersion?: number;
  iv?: string;
  keyEnvelopes?: MessageKeyEnvelope[];
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
};

export type EditMessageResponse = {
  messageId: string;
  text?: string;
  isEdited?: boolean;
  editedAt?: string;
  encrypted?: boolean;
  encryptionVersion?: number;
  iv?: string;
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  keyEnvelopes?: MessageKeyEnvelope[];
};

export type ForwardEncryptedEntry = {
  text: string;
  iv: string;
  keyEnvelopes?: MessageKeyEnvelope[];
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  encryptionVersion?: number;
};

export type ForwardCiphertextEntry = ForwardEncryptedEntry & {
  userId: string;
};

export type ForwardMessagePayload = {
  userIds?: string[];
  receiverIds?: string[];
  encrypted?: boolean | Record<string, ForwardEncryptedEntry>;
  ciphertexts?: ForwardCiphertextEntry[];
};

export type MarkSeenResponse = {
  count: number;
  conversationId: string;
  unreadCount: number;
};

export type DeleteForMeResponse = {
  messageId: string;
};

export type DeleteForEveryoneResponse = {
  messageId: string;
};

export type TogglePinResponse = {
  messageId: string;
  isPinned: boolean;
  pinnedBy?: string;
};

export type SearchMessagesParams = {
  limit?: number;
  cursor?: string;
  page?: number;
};

export type SearchMessageResult = {
  id: string;
  senderId: string;
  text: string;
  createdAt: string;
};

export type GetThreadParams = {
  page?: number;
  limit?: number;
  isGroup?: boolean;
  groupId?: string;
};

export type ThreadResponse = {
  parentMessage: MessageView;
  replies: MessageView[];
  totalReplies: number;
  page: number;
  limit: number;
  totalPages: number;
  isGroup?: boolean;
  groupId?: string;
};

export type SendThreadReplyPayload = {
  text?: string;
  clientId?: string;
  e2ee?: boolean;
  encrypted?: boolean;
  encryptionVersion?: number;
  iv?: string;
  keyEnvelopes?: MessageKeyEnvelope[];
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  isGroup?: boolean;
  groupId?: string;
  sticker?: MessageSticker | Record<string, unknown> | null;
  gift?: MessageGift | Record<string, unknown> | null;
  messageType?: MessageType;
};

export type SendThreadReplyResponse = MessageView & {
  reply: MessageView;
  parentMessage: {
    id: string;
    threadReplyCount: number;
    threadLastReplyAt: string;
  };
};

export type DisappearingResponse = {
  seconds: DisappearingSeconds;
};

export type ViewOnceOpenResponse = {
  success: boolean;
  messageId: string;
  viewOnceExpired: boolean;
};

export type ArchiveChatResponse = {
  userId: string;
  archived: boolean;
};

export type ReportUserPayload = {
  reason: ReportReason;
  details?: string;
  description?: string;
  messageId?: string;
};

export type ReportUserResult = {
  report: {
    id: string;
    reason: ReportReason | string;
    status: string;
    createdAt: string;
  };
};

export type StartLocationSharePayload = {
  receiverId: string;
  mode: "current" | "live";
  lat: number;
  lng: number;
  accuracy?: number;
  durationMin?: LiveDurationMinutes;
};

export type LocationShareRecord = {
  _id: string;
  id?: string;
  sharerId: string;
  receiverId: string;
  status: "active" | "stopped" | "expired";
  expiresAt: string;
  messageId?: string | null;
  endedAt?: string | null;
  lastLocation?: {
    lat: number;
    lng: number;
    accuracy?: number | null;
    heading?: number | null;
    speed?: number | null;
    updatedAt?: string;
  };
};

export type StartLocationShareResponse =
  | MessageView
  | {
      message: MessageView;
      share: LocationShareRecord;
    };

export type StopShareResponse = {
  shareId: string;
};

export type ActiveSharesResponse = {
  mine: LocationShareRecord[];
  forMe: LocationShareRecord[];
};

export type ScheduledMessageStatus =
  | "pending"
  | "scheduled"
  | "processing"
  | "sent"
  | "failed"
  | "cancelled";

export type ScheduledRecurrence = {
  type?: "none" | "daily" | "weekly" | "monthly" | "custom";
  interval?: number;
  daysOfWeek?: number[];
  endDate?: string | null;
  maxOccurrences?: number | null;
  currentOccurrence?: number;
};

export type ScheduledMessageRecord = {
  _id: string;
  id?: string;
  senderId: string;
  messageType?: "direct" | "group";
  receiverId?: string;
  groupId?: string;
  text: string;
  image?: MessageImage | null;
  file?: MessageFile | null;
  audio?: MessageAudio | null;
  video?: MessageVideo | null;
  scheduledFor: string;
  status: ScheduledMessageStatus;
  timezone?: string;
  recurrence?: ScheduledRecurrence;
  encrypted?: boolean;
  e2ee?: boolean;
  iv?: string | null;
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  encryptionVersion?: number;
  keyEnvelopes?: MessageKeyEnvelope[];
  groupKeyVersion?: number | null;
  clientRequestId?: string;
  sentMessageId?: string | null;
  error?: string | null;
  decrypted?: boolean;
  decryptFailed?: boolean;
  _cipher?: string;
  createdAt: string;
  updatedAt?: string;
};

export type ScheduleMessagePayload = {
  text?: string;
  scheduledFor: string;
  timezone?: string;
  encrypted?: boolean;
  e2ee?: boolean;
  iv?: string | null;
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  encryptionVersion?: number;
  keyEnvelopes?: MessageKeyEnvelope[];
  clientRequestId?: string;
  recurrence?: ScheduledRecurrence;
};

export type GetScheduledParams = {
  to?: string;
  groupId?: string;
  type?: "direct" | "group";
};

export type UpdateScheduledPayload = {
  text?: string;
  scheduledFor?: string;
  encrypted?: boolean;
  e2ee?: boolean;
  iv?: string | null;
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  encryptionVersion?: number;
  keyEnvelopes?: MessageKeyEnvelope[];
  groupKeyVersion?: number | null;
};

export type CancelScheduledResponse = {
  id: string;
};

export type MessageRequestOptions = {
  signal?: AbortSignal;
  unlockToken?: string;
  skipUnlockRetry?: boolean;
  timeout?: number;
};

export type SendMessageOptions = MessageRequestOptions & {
  onUploadProgress?: (event: AxiosProgressEvent) => void;
  onProgress?: (percent: number) => void;
};

export type MessagesErrorCode =
  | "CHAT_LOCKED"
  | "CONTACT_NOT_ACCEPTED"
  | "INVALID_USER_ID"
  | "INVALID_MESSAGE_ID"
  | "INVALID_SCHEDULE_ID"
  | "INVALID_SHARE_ID"
  | "USER_NOT_FOUND"
  | "MESSAGE_NOT_FOUND"
  | "SCHEDULE_NOT_FOUND"
  | "SHARE_NOT_FOUND"
  | "POLL_NOT_FOUND"
  | "EDIT_WINDOW_EXPIRED"
  | "MAX_PINS_REACHED"
  | "FORWARD_LIMIT_EXCEEDED"
  | "ALREADY_REPORTED"
  | "VIEW_ONCE_EXPIRED"
  | "PAYLOAD_TOO_LARGE"
  | "FORBIDDEN"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "CANCELED"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "BAD_REQUEST"
  | "CONFLICT"
  | "SERVER_ERROR"
  | "UNKNOWN_ERROR";

export type NormalizedMessagesError = {
  code: MessagesErrorCode;
  message: string;
  status: number;
  originalMessage?: string;
  details?: unknown;
};

export class MessagesApiError extends Error {
  code: MessagesErrorCode;
  status: number;
  originalMessage?: string;
  details?: unknown;

  constructor(normalized: NormalizedMessagesError) {
    super(normalized.message);
    this.name = "MessagesApiError";
    this.code = normalized.code;
    this.status = normalized.status;
    this.originalMessage = normalized.originalMessage;
    this.details = normalized.details;
  }

  toJSON(): NormalizedMessagesError {
    return {
      code: this.code,
      message: this.message,
      status: this.status,
      ...(this.originalMessage
        ? { originalMessage: this.originalMessage }
        : {}),
      ...(this.details !== undefined ? { details: this.details } : {}),
    };
  }
}

const USER_FRIENDLY_MESSAGES: Record<MessagesErrorCode, string> = {
  CHAT_LOCKED: "This conversation is locked. Unlock it with your PIN to continue.",
  CONTACT_NOT_ACCEPTED: "You must become contacts before sending messages.",
  INVALID_USER_ID: "Invalid user ID.",
  INVALID_MESSAGE_ID: "Invalid message ID.",
  INVALID_SCHEDULE_ID: "Invalid scheduled message ID.",
  INVALID_SHARE_ID: "Invalid location share ID.",
  USER_NOT_FOUND: "This user could not be found.",
  MESSAGE_NOT_FOUND: "Message not found.",
  SCHEDULE_NOT_FOUND: "Scheduled message not found.",
  SHARE_NOT_FOUND: "Active live share not found.",
  POLL_NOT_FOUND: "Poll message not found.",
  EDIT_WINDOW_EXPIRED: "Edit time is over.",
  MAX_PINS_REACHED: `You can pin up to ${MAX_PINS} messages.`,
  FORWARD_LIMIT_EXCEEDED: `Choose 1 to ${MAX_FORWARD_TARGETS} recipients.`,
  ALREADY_REPORTED: "You already reported this user in the last 24 hours.",
  VIEW_ONCE_EXPIRED: "This view-once media has already been opened and expired.",
  PAYLOAD_TOO_LARGE: "File size exceeds the allowed limit.",
  FORBIDDEN: "You are not allowed to perform this action.",
  UNAUTHORIZED: "Your session expired. Please sign in again.",
  RATE_LIMITED: "Too many requests. Please wait a moment and try again.",
  CANCELED: "Request canceled.",
  NETWORK_ERROR: "You appear to be offline. Check your connection and try again.",
  TIMEOUT: "Request timed out. Please try again.",
  BAD_REQUEST: "Invalid request. Please check your input.",
  CONFLICT: "Action conflicts with current state. Please retry.",
  SERVER_ERROR: "Server error. Please try again in a moment.",
  UNKNOWN_ERROR: "Something went wrong. Please try again.",
};

function inferErrorCode(
  status: number,
  rawMessage: string,
  explicitCode?: string,
): MessagesErrorCode {
  const codeUpper = (explicitCode || "").toUpperCase();
  const msg = rawMessage.toLowerCase();

  if (status === 423 || codeUpper === "CHAT_LOCKED") return "CHAT_LOCKED";
  if (
    codeUpper === "CONTACT_NOT_ACCEPTED" ||
    msg.includes("become contacts before sending")
  ) {
    return "CONTACT_NOT_ACCEPTED";
  }
  if (status === 413 || msg.includes("file too large") || msg.includes("size")) {
    if (status === 413) return "PAYLOAD_TOO_LARGE";
  }
  if (msg.includes("edit time is over")) return "EDIT_WINDOW_EXPIRED";
  if (msg.includes("pin up to")) return "MAX_PINS_REACHED";
  if (msg.includes("recipients") && msg.includes("choose 1 to")) {
    return "FORWARD_LIMIT_EXCEEDED";
  }
  if (msg.includes("already reported this user")) return "ALREADY_REPORTED";
  if (msg.includes("view-once media has already been opened")) {
    return "VIEW_ONCE_EXPIRED";
  }
  if (msg.includes("scheduled message not found")) return "SCHEDULE_NOT_FOUND";
  if (msg.includes("active live share not found")) return "SHARE_NOT_FOUND";
  if (msg.includes("poll") && msg.includes("not found")) return "POLL_NOT_FOUND";
  if (msg.includes("message not found") || msg.includes("parent message not found")) {
    return "MESSAGE_NOT_FOUND";
  }
  if (msg.includes("user not found")) return "USER_NOT_FOUND";

  if (status === 401) return "UNAUTHORIZED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "MESSAGE_NOT_FOUND";
  if (status === 409) return "CONFLICT";
  if (status === 429) return "RATE_LIMITED";
  if (status === 400 || status === 422) return "BAD_REQUEST";
  if (status >= 500) return "SERVER_ERROR";
  return "UNKNOWN_ERROR";
}

export function isCanceledError(error: unknown): boolean {
  if (error instanceof MessagesApiError && error.code === "CANCELED") {
    return true;
  }
  if (axios.isCancel(error)) return true;
  const e = error as { code?: string; name?: string } | null;
  return (
    e?.code === "ERR_CANCELED" ||
    e?.name === "CanceledError" ||
    e?.name === "AbortError"
  );
}

export function normalizeMessagesError(error: unknown): MessagesApiError {
  if (error instanceof MessagesApiError) {
    return error;
  }

  if (isCanceledError(error)) {
    return new MessagesApiError({
      code: "CANCELED",
      message: USER_FRIENDLY_MESSAGES.CANCELED,
      status: 0,
    });
  }

  if (axios.isAxiosError(error)) {
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return new MessagesApiError({
        code: "TIMEOUT",
        message: USER_FRIENDLY_MESSAGES.TIMEOUT,
        status: 0,
        originalMessage: error.message,
      });
    }

    if (!error.response) {
      return new MessagesApiError({
        code: "NETWORK_ERROR",
        message: USER_FRIENDLY_MESSAGES.NETWORK_ERROR,
        status: 0,
        originalMessage: error.message,
      });
    }

    const status = error.response.status;
    const data = error.response.data as Record<string, any> | undefined;
    const rawMessage = String(
      data?.message ||
        data?.error ||
        data?.errors?.[0]?.message ||
        getErrorMessage(error),
    ).trim();
    const explicitCode =
      typeof data?.code === "string"
        ? data.code
        : typeof data?.errorCode === "string"
          ? data.errorCode
          : undefined;
    const code = inferErrorCode(status, rawMessage, explicitCode);
    const friendly =
      rawMessage && status >= 400 && status < 500 && code === "BAD_REQUEST"
        ? rawMessage
        : USER_FRIENDLY_MESSAGES[code] ||
          rawMessage ||
          USER_FRIENDLY_MESSAGES.UNKNOWN_ERROR;

    return new MessagesApiError({
      code,
      message: friendly,
      status,
      ...(rawMessage ? { originalMessage: rawMessage } : {}),
      ...(data !== undefined ? { details: data } : {}),
    });
  }

  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    const code: MessagesErrorCode = lower.includes("network")
      ? "NETWORK_ERROR"
      : lower.includes("timeout")
        ? "TIMEOUT"
        : "UNKNOWN_ERROR";
    return new MessagesApiError({
      code,
      message: error.message || USER_FRIENDLY_MESSAGES[code],
      status: 0,
      originalMessage: error.message,
    });
  }

  return new MessagesApiError({
    code: "UNKNOWN_ERROR",
    message: USER_FRIENDLY_MESSAGES.UNKNOWN_ERROR,
    status: 0,
  });
}

/**
 * Chat Lock integration registry for X-Chat-Unlock-Token + 423 CHAT_LOCKED retry-once flow.
 */
export type ChatUnlockHandlers = {
  getUnlockToken?: (
    chatId?: string | null,
  ) => string | null | undefined | Promise<string | null | undefined>;
  requestUnlock?: (
    chatId?: string | null,
  ) => Promise<string | null | undefined>;
  onChatLocked?: (chatId?: string | null) => void;
};

const cachedUnlockTokens = new Map<string, string>();
let registeredUnlockHandlers: ChatUnlockHandlers = {};

export function configureChatUnlock(handlers: ChatUnlockHandlers): void {
  registeredUnlockHandlers = { ...registeredUnlockHandlers, ...handlers };
}

export function setChatUnlockToken(
  chatId: string | null | undefined,
  token: string | null | undefined,
): void {
  const key = chatId ? String(chatId) : "app";
  const clean = typeof token === "string" ? token.trim() : "";
  if (clean) {
    cachedUnlockTokens.set(key, clean);
  } else {
    cachedUnlockTokens.delete(key);
  }
}

export function getChatUnlockToken(
  chatId?: string | null,
): string | null {
  if (chatId && cachedUnlockTokens.has(String(chatId))) {
    return cachedUnlockTokens.get(String(chatId)) || null;
  }
  return cachedUnlockTokens.get("app") || null;
}

export function clearChatUnlockTokens(): void {
  cachedUnlockTokens.clear();
}

async function resolveUnlockToken(
  chatId?: string | null,
  explicitToken?: string,
): Promise<string | null> {
  if (typeof explicitToken === "string" && explicitToken.trim()) {
    return explicitToken.trim();
  }
  const cached = getChatUnlockToken(chatId);
  if (cached) return cached;
  if (registeredUnlockHandlers.getUnlockToken) {
    try {
      const provided = await registeredUnlockHandlers.getUnlockToken(chatId);
      if (typeof provided === "string" && provided.trim()) {
        return provided.trim();
      }
    } catch {
      // ignore provider failure; server remains authoritative
    }
  }
  return null;
}

function isChatLockedAxiosError(error: unknown): boolean {
  if (!axios.isAxiosError(error) || !error.response) return false;
  const code = String((error.response.data as any)?.code || "").toUpperCase();
  return error.response.status === 423 || code === "CHAT_LOCKED";
}

export async function executeWithChatLock<T>(
  chatId: string | null | undefined,
  options: MessageRequestOptions | undefined,
  executor: (headers: Record<string, string>) => Promise<T>,
): Promise<T> {
  const initialToken = await resolveUnlockToken(chatId, options?.unlockToken);
  const baseHeaders: Record<string, string> = initialToken
    ? { "X-Chat-Unlock-Token": initialToken }
    : {};

  try {
    return await executor(baseHeaders);
  } catch (error) {
    if (!isChatLockedAxiosError(error)) {
      throw normalizeMessagesError(error);
    }

    if (registeredUnlockHandlers.onChatLocked) {
      try {
        registeredUnlockHandlers.onChatLocked(chatId ?? null);
      } catch {
        // ignore callback error
      }
    }

    if (!options?.skipUnlockRetry && registeredUnlockHandlers.requestUnlock) {
      let freshToken: string | null | undefined = null;
      try {
        freshToken = await registeredUnlockHandlers.requestUnlock(chatId ?? null);
      } catch (unlockErr) {
        throw normalizeMessagesError(unlockErr);
      }

      const cleanFresh = typeof freshToken === "string" ? freshToken.trim() : "";
      if (cleanFresh) {
        setChatUnlockToken(chatId ?? "app", cleanFresh);
        try {
          return await executor({ "X-Chat-Unlock-Token": cleanFresh });
        } catch (retryError) {
          throw normalizeMessagesError(retryError);
        }
      }
    }

    throw normalizeMessagesError(error);
  }
}

export type PathIdKind = "userId" | "messageId" | "scheduleId" | "shareId";

const INVALID_ID_MAP: Record<
  PathIdKind,
  { code: MessagesErrorCode; message: string }
> = {
  userId: {
    code: "INVALID_USER_ID",
    message: USER_FRIENDLY_MESSAGES.INVALID_USER_ID,
  },
  messageId: {
    code: "INVALID_MESSAGE_ID",
    message: USER_FRIENDLY_MESSAGES.INVALID_MESSAGE_ID,
  },
  scheduleId: {
    code: "INVALID_SCHEDULE_ID",
    message: USER_FRIENDLY_MESSAGES.INVALID_SCHEDULE_ID,
  },
  shareId: {
    code: "INVALID_SHARE_ID",
    message: USER_FRIENDLY_MESSAGES.INVALID_SHARE_ID,
  },
};

export function requirePathId(value: string, kind: PathIdKind): string {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean) {
    const info = INVALID_ID_MAP[kind];
    throw new MessagesApiError({
      code: info.code,
      message: info.message,
      status: 400,
    });
  }
  return encodeURIComponent(clean);
}

export function unwrapData<T>(responseData: any): T {
  if (
    responseData &&
    typeof responseData === "object" &&
    "data" in responseData
  ) {
    return responseData.data as T;
  }
  return responseData as T;
}

function isFormDataInstance(value: unknown): value is FormData {
  return typeof FormData !== "undefined" && value instanceof FormData;
}

export function buildSendMessageFormData(payload: SendMessagePayload): FormData {
  const formData = new FormData();

  if (payload.clientId) {
    formData.append("clientId", String(payload.clientId));
  }

  const wantsEncrypted = Boolean(payload.encrypted ?? payload.e2ee);
  if (payload.text !== undefined) {
    formData.append("text", String(payload.text));
  } else {
    formData.append("text", "");
  }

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

  if (payload.iv) {
    formData.append("iv", String(payload.iv));
  }

  if (payload.senderDeviceId) {
    formData.append("senderDeviceId", String(payload.senderDeviceId));
  }
  if (payload.keyVersion !== undefined) {
    formData.append("keyVersion", String(payload.keyVersion));
  }
  if (payload.algorithm) {
    formData.append("algorithm", String(payload.algorithm));
  }

  if (Array.isArray(payload.keyEnvelopes) && payload.keyEnvelopes.length > 0) {
    formData.append("keyEnvelopes", JSON.stringify(payload.keyEnvelopes));
  }

  const file = payload.attachment ?? payload.image;
  if (file) {
    // Backend multer uses upload.single("image") for all attachment types.
    formData.append(ATTACHMENT_FIELD, file as any);
  }

  if (payload.replyTo) {
    formData.append("replyTo", String(payload.replyTo));
  }
  if (payload.parentMessageId) {
    formData.append("parentMessageId", String(payload.parentMessageId));
  }
  if (payload.isVoice) {
    formData.append("isVoice", "true");
  }
  if (payload.isVideo) {
    formData.append("isVideo", "true");
  }
  if (payload.isVoice || payload.isVideo) {
    formData.append("duration", String(payload.duration ?? 0));
  } else if (payload.duration !== undefined) {
    formData.append("duration", String(payload.duration));
  }
  if (payload.isViewOnce) {
    formData.append("isViewOnce", "true");
  }
  if (payload.expiresAt) {
    formData.append("expiresAt", String(payload.expiresAt));
  }
  if (payload.gift) {
    formData.append("gift", JSON.stringify(payload.gift));
  }
  if (payload.sticker) {
    formData.append("sticker", JSON.stringify(payload.sticker));
  }
  if (payload.storyReply) {
    formData.append("storyReply", JSON.stringify(payload.storyReply));
  }
  if (payload.messageType) {
    formData.append("messageType", String(payload.messageType));
  }

  return formData;
}

function buildRequestConfig(
  headers: Record<string, string>,
  options?: MessageRequestOptions,
  extra?: Partial<AxiosRequestConfig>,
): AxiosRequestConfig {
  return {
    ...extra,
    headers: {
      ...(extra?.headers as Record<string, string> | undefined),
      ...headers,
    },
    ...(options?.signal ? { signal: options.signal } : {}),
    ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
  };
}

/* ============================================================================
 * Conversation Core
 * ============================================================================ */

/** GET /messages */
export async function getChatSidebar(
  params?: GetSidebarParams,
  options?: MessageRequestOptions,
): Promise<SidebarUser[]> {
  return executeWithChatLock(null, options, async (headers) => {
    const query: Record<string, string | number> = {};
    if (params?.search) query.search = params.search;
    if (params?.q) query.q = params.q;
    if (params?.page !== undefined) query.page = params.page;
    if (params?.limit !== undefined) query.limit = params.limit;

    const res = await api.get(
      "/messages",
      buildRequestConfig(headers, options, {
        params: Object.keys(query).length ? query : undefined,
      }),
    );
    const data = unwrapData<SidebarUser[]>(res.data);
    // DEBUG_MSG_AUDIT - REMOVE AFTER VERIFYING
    if (typeof __DEV__ === "undefined" || __DEV__) {
      console.log("[MSG_DEBUG] GET /messages", {
        url: `${api.defaults?.baseURL ?? ""}/messages`,
        status: res.status,
        count: Array.isArray(data) ? data.length : 0,
      });
    }
    return Array.isArray(data) ? data : [];
  });
}

/**
 * GET /messages/{userId}
 * Note: Backend currently returns the full non-deleted, non-expired conversation sorted oldest-first
 * and ignores cursor/limit query params, though optional params are forwarded if provided.
 */
export async function getConversation(
  userId: string,
  params?: GetConversationParams,
  options?: MessageRequestOptions,
): Promise<MessageView[]> {
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(userId, options, async (headers) => {
    const query: Record<string, string | number> = {};
    if (params?.cursor) query.cursor = params.cursor;
    if (params?.limit !== undefined) query.limit = params.limit;
    if (params?.before) query.before = params.before;
    if (params?.after) query.after = params.after;

    const res = await api.get(
      `/messages/${uid}`,
      buildRequestConfig(headers, options, {
        params: Object.keys(query).length ? query : undefined,
      }),
    );
    const data = unwrapData<MessageView[]>(res.data);
    // DEBUG_MSG_AUDIT - REMOVE AFTER VERIFYING
    if (typeof __DEV__ === "undefined" || __DEV__) {
      console.log(`[MSG_DEBUG] GET /messages/${uid}`, {
        url: `${api.defaults?.baseURL ?? ""}/messages/${uid}`,
        params: Object.keys(query).length ? query : undefined,
        status: res.status,
        count: Array.isArray(data) ? data.length : 0,
      });
    }
    return Array.isArray(data) ? data : [];
  });
}

/** POST /messages/send/{userId} */
export async function sendMessage(
  userId: string,
  payload: SendMessagePayload | FormData,
  options?: SendMessageOptions,
): Promise<MessageView> {
  const uid = requirePathId(userId, "userId");
  const formData = isFormDataInstance(payload)
    ? payload
    : buildSendMessageFormData(payload);

  return executeWithChatLock(userId, options, async (headers) => {
    const res = await api.post(
      `/messages/send/${uid}`,
      formData,
      buildRequestConfig(headers, options, {
        // This overrides the shared JSON default so Axios keeps FormData as
        // FormData. Its React Native resolver clears this bare header and lets
        // the native FormData implementation supply the multipart boundary.
        headers: { "Content-Type": "multipart/form-data" },
        timeout: options?.timeout ?? 120_000,
        onUploadProgress: (event) => {
          options?.onUploadProgress?.(event);
          if (options?.onProgress && event.total && event.total > 0) {
            options.onProgress(Math.round((event.loaded / event.total) * 100));
          }
        },
      }),
    );
    return unwrapData<MessageView>(res.data);
  });
}

/** PATCH /messages/seen/{userId} */
export async function markSeen(
  userId: string,
  options?: MessageRequestOptions,
): Promise<MarkSeenResponse> {
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(userId, options, async (headers) => {
    const res = await api.patch(
      `/messages/seen/${uid}`,
      undefined,
      buildRequestConfig(headers, options),
    );
    return unwrapData<MarkSeenResponse>(res.data);
  });
}

/** PATCH /messages/edit/{messageId} */
export async function editMessage(
  messageId: string,
  textOrPayload: string | EditMessagePayload,
  options?: MessageRequestOptions,
): Promise<EditMessageResponse> {
  const mid = requirePathId(messageId, "messageId");
  const body: EditMessagePayload =
    typeof textOrPayload === "string"
      ? { text: textOrPayload }
      : textOrPayload;

  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.patch(
      `/messages/edit/${mid}`,
      body,
      buildRequestConfig(headers, options),
    );
    return unwrapData<EditMessageResponse>(res.data);
  });
}

/** DELETE /messages/delete-for-me/{messageId} */
export async function deleteForMe(
  messageId: string,
  options?: MessageRequestOptions,
): Promise<DeleteForMeResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.delete(
      `/messages/delete-for-me/${mid}`,
      buildRequestConfig(headers, options),
    );
    return unwrapData<DeleteForMeResponse>(res.data);
  });
}

/** DELETE /messages/delete-for-everyone/{messageId} */
export async function deleteForEveryone(
  messageId: string,
  options?: MessageRequestOptions,
): Promise<DeleteForEveryoneResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.delete(
      `/messages/delete-for-everyone/${mid}`,
      buildRequestConfig(headers, options),
    );
    return unwrapData<DeleteForEveryoneResponse>(res.data);
  });
}

/** POST /messages/forward/{messageId} */
export async function forwardMessage(
  messageId: string,
  userIdsOrPayload: string[] | ForwardMessagePayload,
  options?: MessageRequestOptions,
): Promise<MessageView[]> {
  const mid = requirePathId(messageId, "messageId");
  const body: ForwardMessagePayload = Array.isArray(userIdsOrPayload)
    ? { userIds: userIdsOrPayload }
    : userIdsOrPayload;

  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.post(
      `/messages/forward/${mid}`,
      body,
      buildRequestConfig(headers, options),
    );
    const data = unwrapData<MessageView[]>(res.data);
    return Array.isArray(data) ? data : [];
  });
}

/** GET /messages/search/{userId} */
export async function searchMessages(
  userId: string,
  q: string,
  params?: SearchMessagesParams,
  options?: MessageRequestOptions,
): Promise<SearchMessageResult[]> {
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(userId, options, async (headers) => {
    const query: Record<string, string | number> = { q };
    if (params?.limit !== undefined) query.limit = params.limit;
    if (params?.cursor) query.cursor = params.cursor;
    if (params?.page !== undefined) query.page = params.page;

    const res = await api.get(
      `/messages/search/${uid}`,
      buildRequestConfig(headers, options, { params: query }),
    );
    const data = unwrapData<SearchMessageResult[]>(res.data);
    return Array.isArray(data) ? data : [];
  });
}

/* ============================================================================
 * Reactions
 * ============================================================================ */

/** POST /messages/{messageId}/reactions — primary reaction endpoint for UI */
export async function toggleReaction(
  messageId: string,
  emojiOrPayload: string | ToggleReactionPayload,
  options?: MessageRequestOptions,
): Promise<ToggleReactionResponse> {
  const mid = requirePathId(messageId, "messageId");
  const body: ToggleReactionPayload =
    typeof emojiOrPayload === "string"
      ? { emoji: emojiOrPayload }
      : emojiOrPayload;

  return executeWithChatLock(body.groupId ?? null, options, async (headers) => {
    const res = await api.post(
      `/messages/${mid}/reactions`,
      body,
      buildRequestConfig(headers, options),
    );
    return unwrapData<ToggleReactionResponse>(res.data);
  });
}

/** GET /messages/{messageId}/reactions */
export async function getReactionDetails(
  messageId: string,
  params?: { isGroup?: boolean; groupId?: string },
  options?: MessageRequestOptions,
): Promise<ReactionDetailsResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(params?.groupId ?? null, options, async (headers) => {
    const query: Record<string, string> = {};
    if (params?.isGroup !== undefined) query.isGroup = String(params.isGroup);
    if (params?.groupId) query.groupId = params.groupId;

    const res = await api.get(
      `/messages/${mid}/reactions`,
      buildRequestConfig(headers, options, {
        params: Object.keys(query).length ? query : undefined,
      }),
    );
    return unwrapData<ReactionDetailsResponse>(res.data);
  });
}

/**
 * PATCH /messages/react/{messageId}
 * @deprecated Legacy single-reaction endpoint. Unused by UI; use `toggleReaction`
 * (`POST /messages/{messageId}/reactions`) which supports multi-reactions, summary counts,
 * and group messages.
 */
export async function legacyReactMessage(
  messageId: string,
  emoji: string,
  options?: MessageRequestOptions,
): Promise<LegacyReactResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.patch(
      `/messages/react/${mid}`,
      { emoji },
      buildRequestConfig(headers, options),
    );
    return unwrapData<LegacyReactResponse>(res.data);
  });
}

/* ============================================================================
 * Pins
 * ============================================================================ */

/** PATCH /messages/pin/{messageId} */
export async function togglePin(
  messageId: string,
  options?: MessageRequestOptions,
): Promise<TogglePinResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.patch(
      `/messages/pin/${mid}`,
      undefined,
      buildRequestConfig(headers, options),
    );
    return unwrapData<TogglePinResponse>(res.data);
  });
}

/** GET /messages/pinned/{userId} */
export async function getPinned(
  userId: string,
  options?: MessageRequestOptions,
): Promise<MessageView[]> {
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(userId, options, async (headers) => {
    const res = await api.get(
      `/messages/pinned/${uid}`,
      buildRequestConfig(headers, options),
    );
    const data = unwrapData<MessageView[]>(res.data);
    return Array.isArray(data) ? data : [];
  });
}

/* ============================================================================
 * Threads
 * ============================================================================ */

/** GET /messages/{messageId}/thread */
export async function getThread(
  messageId: string,
  params?: GetThreadParams,
  options?: MessageRequestOptions,
): Promise<ThreadResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(params?.groupId ?? null, options, async (headers) => {
    const query: Record<string, string | number> = {};
    if (params?.page !== undefined) query.page = params.page;
    if (params?.limit !== undefined) query.limit = params.limit;
    if (params?.isGroup !== undefined) query.isGroup = String(params.isGroup);
    if (params?.groupId) query.groupId = params.groupId;

    const res = await api.get(
      `/messages/${mid}/thread`,
      buildRequestConfig(headers, options, {
        params: Object.keys(query).length ? query : undefined,
      }),
    );
    return unwrapData<ThreadResponse>(res.data);
  });
}

/** POST /messages/{messageId}/thread */
export async function sendThreadReply(
  messageId: string,
  textOrPayload: string | SendThreadReplyPayload,
  options?: MessageRequestOptions,
): Promise<SendThreadReplyResponse> {
  const mid = requirePathId(messageId, "messageId");
  const body: SendThreadReplyPayload =
    typeof textOrPayload === "string"
      ? { text: textOrPayload }
      : textOrPayload;

  return executeWithChatLock(body.groupId ?? null, options, async (headers) => {
    const res = await api.post(
      `/messages/${mid}/thread`,
      body,
      buildRequestConfig(headers, options),
    );
    return unwrapData<SendThreadReplyResponse>(res.data);
  });
}

/* ============================================================================
 * Polls
 * ============================================================================ */

/** POST /messages/polls */
export async function createPoll(
  payload: CreatePollPayload,
  options?: MessageRequestOptions,
): Promise<CreatePollResponse> {
  const chatScopeId = payload.groupId ?? payload.receiverId ?? payload.targetId ?? null;
  return executeWithChatLock(chatScopeId, options, async (headers) => {
    const res = await api.post(
      "/messages/polls",
      payload,
      buildRequestConfig(headers, options),
    );
    return unwrapData<CreatePollResponse>(res.data);
  });
}

/** GET /messages/{messageId}/poll */
export async function getPollDetails(
  messageId: string,
  params?: { isGroup?: boolean; groupId?: string },
  options?: MessageRequestOptions,
): Promise<PollActionResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(params?.groupId ?? null, options, async (headers) => {
    const query: Record<string, string> = {};
    if (params?.isGroup !== undefined) query.isGroup = String(params.isGroup);
    if (params?.groupId) query.groupId = params.groupId;

    const res = await api.get(
      `/messages/${mid}/poll`,
      buildRequestConfig(headers, options, {
        params: Object.keys(query).length ? query : undefined,
      }),
    );
    return unwrapData<PollActionResponse>(res.data);
  });
}

/** POST /messages/{messageId}/poll/vote */
export async function castVote(
  messageId: string,
  optionIds: string | string[],
  params?: { isGroup?: boolean; groupId?: string },
  options?: MessageRequestOptions,
): Promise<PollActionResponse> {
  const mid = requirePathId(messageId, "messageId");
  const normalizedOptionIds = Array.isArray(optionIds)
    ? optionIds
    : optionIds !== undefined && optionIds !== null
      ? [optionIds]
      : [];

  return executeWithChatLock(params?.groupId ?? null, options, async (headers) => {
    const res = await api.post(
      `/messages/${mid}/poll/vote`,
      {
        optionIds: normalizedOptionIds,
        ...(params?.isGroup !== undefined ? { isGroup: params.isGroup } : {}),
        ...(params?.groupId ? { groupId: params.groupId } : {}),
      },
      buildRequestConfig(headers, options),
    );
    return unwrapData<PollActionResponse>(res.data);
  });
}

/** POST /messages/{messageId}/poll/close */
export async function closePoll(
  messageId: string,
  params?: { isGroup?: boolean; groupId?: string },
  options?: MessageRequestOptions,
): Promise<PollActionResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(params?.groupId ?? null, options, async (headers) => {
    const body =
      params && (params.isGroup !== undefined || params.groupId)
        ? {
            ...(params.isGroup !== undefined ? { isGroup: params.isGroup } : {}),
            ...(params.groupId ? { groupId: params.groupId } : {}),
          }
        : undefined;

    const res = await api.post(
      `/messages/${mid}/poll/close`,
      body,
      buildRequestConfig(headers, options),
    );
    return unwrapData<PollActionResponse>(res.data);
  });
}

/**
 * POST /messages/{messageId}/poll/end
 * @deprecated Alias of `closePoll` (`POST /messages/{messageId}/poll/close`).
 * Intentionally unused by UI.
 */
export async function endPollAlias(
  messageId: string,
  params?: { isGroup?: boolean; groupId?: string },
  options?: MessageRequestOptions,
): Promise<PollActionResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(params?.groupId ?? null, options, async (headers) => {
    const body =
      params && (params.isGroup !== undefined || params.groupId)
        ? {
            ...(params.isGroup !== undefined ? { isGroup: params.isGroup } : {}),
            ...(params.groupId ? { groupId: params.groupId } : {}),
          }
        : undefined;

    const res = await api.post(
      `/messages/${mid}/poll/end`,
      body,
      buildRequestConfig(headers, options),
    );
    return unwrapData<PollActionResponse>(res.data);
  });
}

/* ============================================================================
 * Disappearing / View-Once / Settings / Report / Location
 * ============================================================================ */

/** GET /messages/disappearing/{userId} */
export async function getDisappearing(
  userId: string,
  options?: MessageRequestOptions,
): Promise<DisappearingResponse> {
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(userId, options, async (headers) => {
    const res = await api.get(
      `/messages/disappearing/${uid}`,
      buildRequestConfig(headers, options),
    );
    return unwrapData<DisappearingResponse>(res.data);
  });
}

/** PUT /messages/disappearing/{userId} */
export async function setDisappearing(
  userId: string,
  seconds: DisappearingSeconds,
  options?: MessageRequestOptions,
): Promise<DisappearingResponse> {
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(userId, options, async (headers) => {
    const res = await api.put(
      `/messages/disappearing/${uid}`,
      { seconds },
      buildRequestConfig(headers, options),
    );
    return unwrapData<DisappearingResponse>(res.data);
  });
}

/** POST /messages/{messageId}/view-once/open */
export async function markViewOnceOpened(
  messageId: string,
  params?: { isGroup?: boolean; groupId?: string },
  options?: MessageRequestOptions,
): Promise<ViewOnceOpenResponse> {
  const mid = requirePathId(messageId, "messageId");
  return executeWithChatLock(params?.groupId ?? null, options, async (headers) => {
    const body =
      params && (params.isGroup !== undefined || params.groupId)
        ? {
            ...(params.isGroup !== undefined ? { isGroup: params.isGroup } : {}),
            ...(params.groupId ? { groupId: params.groupId } : {}),
          }
        : undefined;

    const res = await api.post(
      `/messages/${mid}/view-once/open`,
      body,
      buildRequestConfig(headers, options),
    );
    return unwrapData<ViewOnceOpenResponse>(res.data);
  });
}

/** PATCH /messages/archive/{userId} */
export async function setArchive(
  userId: string,
  archived: boolean,
  options?: MessageRequestOptions,
): Promise<ArchiveChatResponse> {
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(userId, options, async (headers) => {
    const res = await api.patch(
      `/messages/archive/${uid}`,
      { archived: Boolean(archived) },
      buildRequestConfig(headers, options),
    );
    return unwrapData<ArchiveChatResponse>(res.data);
  });
}

/** POST /messages/report/{userId} */
export async function reportUser(
  userId: string,
  payload: ReportUserPayload,
  options?: MessageRequestOptions,
): Promise<ReportUserResult> {
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(userId, options, async (headers) => {
    const res = await api.post(
      `/messages/report/${uid}`,
      payload,
      buildRequestConfig(headers, options),
    );
    return unwrapData<ReportUserResult>(res.data);
  });
}

/** POST /messages/location/share */
export async function startShare(
  payload: StartLocationSharePayload,
  options?: MessageRequestOptions,
): Promise<StartLocationShareResponse> {
  return executeWithChatLock(payload.receiverId, options, async (headers) => {
    const res = await api.post(
      "/messages/location/share",
      payload,
      buildRequestConfig(headers, options),
    );
    return unwrapData<StartLocationShareResponse>(res.data);
  });
}

/** PATCH /messages/location/stop/{shareId} */
export async function stopShare(
  shareId: string,
  options?: MessageRequestOptions,
): Promise<StopShareResponse> {
  const sid = requirePathId(shareId, "shareId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.patch(
      `/messages/location/stop/${sid}`,
      undefined,
      buildRequestConfig(headers, options),
    );
    return unwrapData<StopShareResponse>(res.data);
  });
}

/** GET /messages/location/active */
export async function getActiveShares(
  options?: MessageRequestOptions,
): Promise<ActiveSharesResponse> {
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.get(
      "/messages/location/active",
      buildRequestConfig(headers, options),
    );
    return unwrapData<ActiveSharesResponse>(res.data);
  });
}

/* ============================================================================
 * Direct Scheduled Messages (/messages/schedule* aliases used by DM store)
 * ============================================================================ */

/** POST /messages/schedule/{userId} */
export async function scheduleMessage(
  userId: string,
  payload: ScheduleMessagePayload,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord> {
  const uid = requirePathId(userId, "userId");
  return executeWithChatLock(userId, options, async (headers) => {
    const res = await api.post(
      `/messages/schedule/${uid}`,
      payload,
      buildRequestConfig(headers, options),
    );
    return unwrapData<ScheduledMessageRecord>(res.data);
  });
}

/** GET /messages/scheduled */
export async function getScheduled(
  params?: GetScheduledParams | string,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord[]> {
  const resolvedParams: GetScheduledParams | undefined =
    typeof params === "string" ? { to: params } : params;

  return executeWithChatLock(
    resolvedParams?.to ?? resolvedParams?.groupId ?? null,
    options,
    async (headers) => {
      const query: Record<string, string> = {};
      if (resolvedParams?.to) query.to = resolvedParams.to;
      if (resolvedParams?.groupId) query.groupId = resolvedParams.groupId;
      if (resolvedParams?.type) query.type = resolvedParams.type;

      const res = await api.get(
        "/messages/scheduled",
        buildRequestConfig(headers, options, {
          params: Object.keys(query).length ? query : undefined,
        }),
      );
      const data = unwrapData<ScheduledMessageRecord[]>(res.data);
      return Array.isArray(data) ? data : [];
    },
  );
}

/** PATCH /messages/scheduled/{scheduleId} */
export async function updateScheduled(
  scheduleId: string,
  patch: UpdateScheduledPayload,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord> {
  const sid = requirePathId(scheduleId, "scheduleId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.patch(
      `/messages/scheduled/${sid}`,
      patch,
      buildRequestConfig(headers, options),
    );
    return unwrapData<ScheduledMessageRecord>(res.data);
  });
}

/** DELETE /messages/scheduled/{scheduleId} */
export async function cancelScheduled(
  scheduleId: string,
  options?: MessageRequestOptions,
): Promise<CancelScheduledResponse> {
  const sid = requirePathId(scheduleId, "scheduleId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.delete(
      `/messages/scheduled/${sid}`,
      buildRequestConfig(headers, options),
    );
    return unwrapData<CancelScheduledResponse>(res.data);
  });
}

/** POST /messages/scheduled/{scheduleId}/send-now */
export async function sendScheduledNow(
  scheduleId: string,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord> {
  const sid = requirePathId(scheduleId, "scheduleId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.post(
      `/messages/scheduled/${sid}/send-now`,
      undefined,
      buildRequestConfig(headers, options),
    );
    return unwrapData<ScheduledMessageRecord>(res.data);
  });
}

/** POST /messages/scheduled/{scheduleId}/send (alias for /send-now) */
export async function sendScheduledAlias(
  scheduleId: string,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord> {
  const sid = requirePathId(scheduleId, "scheduleId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.post(
      `/messages/scheduled/${sid}/send`,
      undefined,
      buildRequestConfig(headers, options),
    );
    return unwrapData<ScheduledMessageRecord>(res.data);
  });
}

export type TranslateMessagePayload = {
  text: string;
  targetLanguage?: string;
};

export type TranslateMessageResult = {
  original: string;
  translated: string;
  targetLanguage: string;
  mode?: string;
  note?: string;
};

/** POST /ai/translate */
export async function translateMessage(
  payload: TranslateMessagePayload,
  options?: MessageRequestOptions,
): Promise<TranslateMessageResult> {
  const text = String(payload?.text ?? "").trim();
  const targetLanguage = String(payload?.targetLanguage || "en").trim() || "en";
  if (!text) {
    return { original: "", translated: "", targetLanguage };
  }
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.post(
      "/ai/translate",
      { text, targetLanguage },
      buildRequestConfig(headers, options),
    );
    return unwrapData<TranslateMessageResult>(res.data);
  });
}

export const messagesApi = {
  getChatSidebar,
  getConversation,
  sendMessage,
  markSeen,
  editMessage,
  deleteForMe,
  deleteForEveryone,
  forwardMessage,
  searchMessages,
  toggleReaction,
  getReactionDetails,
  legacyReactMessage,
  togglePin,
  getPinned,
  getThread,
  sendThreadReply,
  createPoll,
  getPollDetails,
  castVote,
  closePoll,
  endPollAlias,
  getDisappearing,
  setDisappearing,
  markViewOnceOpened,
  setArchive,
  reportUser,
  startShare,
  stopShare,
  getActiveShares,
  scheduleMessage,
  getScheduled,
  updateScheduled,
  cancelScheduled,
  sendScheduledNow,
  sendScheduledAlias,
  translateMessage,
};

export default messagesApi;
