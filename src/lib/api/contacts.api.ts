import axios from "axios";
import { api, getErrorMessage } from "./client";

export const MAX_NICKNAME_LENGTH = 50;
export const MAX_REQUEST_NOTE_LENGTH = 200;
export const MAX_BULK_CONTACTS = 100;
export const SEARCH_MIN_LENGTH = 2;

export type ContactAvatar = {
  url?: string;
  public_id?: string;
};

export type ContactRelationship =
  | "connected"
  | "request_sent"
  | "incoming_request"
  | "blocked"
  | "none";

export type ContactRequestStatus =
  | "pending"
  | "accepted"
  | "rejected"
  | "cancelled";

export type ContactUser = {
  _id: string;
  id: string;
  fullName: string;
  username: string;
  avatar: ContactAvatar | null;
  bio?: string;
  customStatus?: string;
  lastSeen?: string | null;
  showOnlineStatus?: boolean;
  isOnline?: boolean;
  nickname: string | null;
  createdAt?: string;
  isPhotoRestricted?: boolean;
  isLastSeenRestricted?: boolean;
  isOnlineRestricted?: boolean;
  isAboutRestricted?: boolean;
  isCustomStatusRestricted?: boolean;
  canAddToGroup?: boolean;
};

export type MessageAttachmentFile = {
  url: string;
  name?: string;
  size?: number;
  mimeType?: string;
};

export type MessageAttachmentAudio = {
  url: string;
  duration: number;
  mimeType?: string;
};

export type MessageAttachmentVideo = {
  url: string;
  duration: number;
  mimeType?: string;
};

export type MessageView = {
  id: string;
  senderId: string;
  receiverId: string;
  text?: string;
  encrypted?: boolean;
  e2ee?: boolean;
  image?: { url: string; public_id?: string } | null;
  file?: MessageAttachmentFile | null;
  audio?: MessageAttachmentAudio | null;
  video?: MessageAttachmentVideo | null;
  location?: {
    lat: number;
    lng: number;
    accuracy?: number;
    isLive?: boolean;
    shareId?: string | null;
  } | null;
  gift?: {
    id?: string;
    name?: string;
    icon?: string;
  } | null;
  poll?: {
    question?: string;
  } | null;
  messageType?: string;
  status?: "sent" | "delivered" | "seen" | string;
  isDeleted?: boolean;
  createdAt?: string;
  deliveredAt?: string | null;
  receiverReadAt?: string | null;
};

export type ChatListUser = {
  _id: string;
  id: string;
  fullName: string;
  username: string;
  avatar: ContactAvatar | null;
  bio?: string;
  customStatus?: string;
  lastSeen?: string | null;
  showOnlineStatus?: boolean;
  isOnline?: boolean;
  isPhotoRestricted?: boolean;
  isLastSeenRestricted?: boolean;
  isOnlineRestricted?: boolean;
  isAboutRestricted?: boolean;
  isCustomStatusRestricted?: boolean;
};

export type ChatListItem = {
  user: ChatListUser;
  lastMessage: MessageView | null;
  unread: number;
};

export type ChatListResponse = {
  chats: ChatListItem[];
  totalContacts: number;
};

export type AddContactPayload = {
  nickname?: string | null;
};

export type AddContactResult = {
  contactId: string;
  nickname: string | null;
  isContact: boolean;
};

export type UpdateNicknamePayload = {
  nickname?: string | null;
};

export type UpdateNicknameResult = {
  contactId: string;
  nickname: string | null;
};

export type RemoveContactResult = {
  contactId: string;
  isContact: boolean;
};

export type RequestPeerUser = {
  id: string;
  _id: string;
  fullName: string;
  username: string;
  avatar: ContactAvatar | null;
  bio?: string;
  customStatus?: string;
  lastSeen?: string | null;
  showOnlineStatus?: boolean;
  isPhotoRestricted?: boolean;
  isLastSeenRestricted?: boolean;
  isOnlineRestricted?: boolean;
  isAboutRestricted?: boolean;
  isCustomStatusRestricted?: boolean;
};

export type IncomingContactRequest = {
  id: string;
  _id: string;
  requestId: string;
  sender: RequestPeerUser;
  note: string;
  mutualCount: number;
  createdAt: string;
};

export type OutgoingContactRequest = {
  id: string;
  _id: string;
  requestId: string;
  recipient: RequestPeerUser;
  note: string;
  createdAt: string;
};

export type ContactRequestsResponse = {
  incoming: IncomingContactRequest[];
  outgoing: OutgoingContactRequest[];
};

export type ContactRequestHistoryItem = {
  id: string;
  _id: string;
  senderId: string;
  sender: RequestPeerUser | null;
  recipientId: string;
  recipient: RequestPeerUser | null;
  status: Exclude<ContactRequestStatus, "pending"> | ContactRequestStatus;
  note: string;
  createdAt: string;
  respondedAt: string | null;
};

export type GetRequestHistoryParams = {
  page?: number;
  limit?: number;
  status?: Exclude<ContactRequestStatus, "pending">;
};

export type ContactRequestHistoryResponse = {
  items: ContactRequestHistoryItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type SendContactRequestPayload = {
  note?: string;
};

export type SendContactRequestResult = {
  id: string;
  _id: string;
  requestId: string;
  recipientId?: string;
  contactId?: string;
  status: ContactRequestStatus;
  message: string;
};

export type AcceptContactRequestResult = {
  id: string;
  _id: string;
  requestId: string;
  contactId: string;
  status: "accepted";
};

export type RejectContactRequestResult = {
  id: string;
  _id: string;
  requestId: string;
  status: "rejected";
};

export type CancelContactRequestResult = {
  id: string;
  _id: string;
  requestId: string;
  status: "cancelled";
};

export type SearchedUser = {
  _id: string;
  id: string;
  fullName: string;
  username: string;
  avatar: ContactAvatar | null;
  bio?: string;
  isContact: boolean;
  isBlocked?: boolean;
  relationship?: ContactRelationship;
  requestId?: string | null;
  mutualCount?: number;
};

export type GetContactsParams = {
  page?: number;
  limit?: number;
  search?: string;
};

export type GetContactsResponse = {
  contacts: ContactUser[];
  total?: number;
  page?: number;
  limit?: number;
};

export type ContactCountResponse = {
  totalContacts: number;
  count: number;
};

export type BulkAddContactsResult = {
  addedCount: number;
  alreadyExistsCount: number;
  invalidCount: number;
  blockedCount: number;
  totalProcessed: number;
  skippedCount: number;
};

export type PublicUserProfile = {
  id: string;
  _id: string;
  fullName: string;
  username: string;
  avatar: ContactAvatar | null;
  bio?: string;
  customStatus?: string;
  lastSeen?: string | null;
  showOnlineStatus?: boolean;
  isBlocked?: boolean;
  location?: string;
  website?: string;
  isAboutRestricted?: boolean;
  isCustomStatusRestricted?: boolean;
  isPhotoRestricted?: boolean;
  isLastSeenRestricted?: boolean;
  isOnlineRestricted?: boolean;
  canAddToGroup?: boolean;
  createdAt?: string;
};

export type ContactsErrorCode =
  | "CANNOT_ADD_SELF"
  | "INVALID_USER_ID"
  | "INVALID_REQUEST_ID"
  | "INVALID_NICKNAME"
  | "INVALID_BULK_ARRAY"
  | "EXCEEDED_BULK_LIMIT"
  | "USER_NOT_FOUND"
  | "CONTACT_NOT_FOUND"
  | "REQUEST_NOT_FOUND"
  | "CANNOT_ADD_BLOCKED"
  | "ALREADY_CONTACTS"
  | "REQUEST_ALREADY_SENT"
  | "REQUEST_ALREADY_RESPONDED"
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

export type NormalizedContactsError = {
  code: ContactsErrorCode;
  message: string;
  status: number;
  originalMessage?: string;
  details?: unknown;
};

export class ContactsApiError extends Error {
  code: ContactsErrorCode;
  status: number;
  originalMessage?: string;
  details?: unknown;

  constructor(normalized: NormalizedContactsError) {
    super(normalized.message);
    this.name = "ContactsApiError";
    this.code = normalized.code;
    this.status = normalized.status;
    this.originalMessage = normalized.originalMessage;
    this.details = normalized.details;
  }

  toJSON(): NormalizedContactsError {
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

const isDevEnv = (): boolean =>
  typeof __DEV__ !== "undefined"
    ? Boolean(__DEV__)
    : typeof process !== "undefined" && process.env?.NODE_ENV !== "production";

const USER_FRIENDLY_ERROR_MESSAGES: Record<ContactsErrorCode, string> = {
  CANNOT_ADD_SELF: "You can't add yourself as a contact.",
  INVALID_USER_ID: "Invalid user ID.",
  INVALID_REQUEST_ID: "Invalid contact request ID.",
  INVALID_NICKNAME: `Nickname cannot exceed ${MAX_NICKNAME_LENGTH} characters.`,
  INVALID_BULK_ARRAY: "Select at least one valid user to add.",
  EXCEEDED_BULK_LIMIT: `Cannot add more than ${MAX_BULK_CONTACTS} contacts at once.`,
  USER_NOT_FOUND: "This user could not be found.",
  CONTACT_NOT_FOUND: "This user is not in your contacts.",
  REQUEST_NOT_FOUND:
    "This contact request was not found or was already removed.",
  CANNOT_ADD_BLOCKED: "You cannot connect with a blocked user.",
  ALREADY_CONTACTS: "This user is already in your contacts.",
  REQUEST_ALREADY_SENT: "You already have a pending request to this user.",
  REQUEST_ALREADY_RESPONDED: "This contact request has already been handled.",
  FORBIDDEN: "You don't have permission to perform this action.",
  UNAUTHORIZED: "Your session expired. Please sign in again.",
  RATE_LIMITED: "Too many requests. Please wait a moment and try again.",
  CANCELED: "Request canceled.",
  NETWORK_ERROR:
    "You appear to be offline. Check your connection and try again.",
  TIMEOUT: "Request timed out. Please try again.",
  BAD_REQUEST: "Invalid request. Please check your input.",
  CONFLICT: "This action conflicts with the current contact state.",
  SERVER_ERROR: "Server error. Please try again in a moment.",
  UNKNOWN_ERROR: "Something went wrong. Please try again.",
};

function inferErrorCode(
  status: number,
  rawMessage: string,
  explicitCode?: string,
): ContactsErrorCode {
  const msg = rawMessage.toLowerCase();
  const codeUpper = (explicitCode || "").toUpperCase();

  if (codeUpper === "CANNOT_ADD_SELF" || msg.includes("add yourself"))
    return "CANNOT_ADD_SELF";
  if (codeUpper === "INVALID_USER_ID" || msg.includes("invalid user id"))
    return "INVALID_USER_ID";
  if (codeUpper === "INVALID_REQUEST_ID" || msg.includes("invalid request id"))
    return "INVALID_REQUEST_ID";
  if (codeUpper === "INVALID_NICKNAME" || msg.includes("nickname"))
    return "INVALID_NICKNAME";
  if (msg.includes("non-empty array")) return "INVALID_BULK_ARRAY";
  if (msg.includes("more than") && msg.includes("contacts at once"))
    return "EXCEEDED_BULK_LIMIT";
  if (
    codeUpper === "REQUEST_ALREADY_SENT" ||
    msg.includes("request already sent")
  )
    return "REQUEST_ALREADY_SENT";
  if (
    codeUpper === "ALREADY_CONTACTS" ||
    msg.includes("already in your contacts")
  )
    return "ALREADY_CONTACTS";
  if (msg.includes("request is already")) return "REQUEST_ALREADY_RESPONDED";
  if (
    codeUpper === "CANNOT_ADD_BLOCKED" ||
    msg.includes("blocked") ||
    msg.includes("cannot add this user")
  )
    return "CANNOT_ADD_BLOCKED";
  if (codeUpper === "REQUEST_NOT_FOUND" || msg.includes("request not found"))
    return "REQUEST_NOT_FOUND";
  if (codeUpper === "CONTACT_NOT_FOUND" || msg.includes("contact not found"))
    return "CONTACT_NOT_FOUND";
  if (codeUpper === "USER_NOT_FOUND" || msg.includes("user not found"))
    return "USER_NOT_FOUND";

  if (status === 401) return "UNAUTHORIZED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "CONTACT_NOT_FOUND";
  if (status === 409) return "CONFLICT";
  if (status === 429) return "RATE_LIMITED";
  if (status === 400 || status === 422) return "BAD_REQUEST";
  if (status >= 500) return "SERVER_ERROR";
  return "UNKNOWN_ERROR";
}

export function isCanceledError(error: unknown): boolean {
  if (error instanceof ContactsApiError && error.code === "CANCELED") {
    return true;
  }
  if (axios.isCancel(error)) return true;
  const e = error as { code?: string; name?: string } | null;
  return e?.code === "ERR_CANCELED" || e?.name === "CanceledError" || e?.name === "AbortError";
}

export function normalizeContactsError(error: unknown): ContactsApiError {
  if (error instanceof ContactsApiError) {
    return error;
  }

  if (isCanceledError(error)) {
    return new ContactsApiError({
      code: "CANCELED",
      message: USER_FRIENDLY_ERROR_MESSAGES.CANCELED,
      status: 0,
    });
  }

  if (axios.isAxiosError(error)) {
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return new ContactsApiError({
        code: "TIMEOUT",
        message: USER_FRIENDLY_ERROR_MESSAGES.TIMEOUT,
        status: 0,
        originalMessage: error.message,
      });
    }

    if (!error.response) {
      return new ContactsApiError({
        code: "NETWORK_ERROR",
        message: USER_FRIENDLY_ERROR_MESSAGES.NETWORK_ERROR,
        status: 0,
        originalMessage: error.message,
      });
    }

    const status = error.response.status;
    const data = error.response.data as any;
    const rawMessage = String(
      data?.message ||
        data?.error ||
        data?.errors?.[0]?.message ||
        getErrorMessage(error),
    ).trim();
    const explicitCode =
      typeof data?.errorCode === "string"
        ? data.errorCode
        : typeof data?.code === "string"
          ? data.code
          : undefined;
    const code = inferErrorCode(status, rawMessage, explicitCode);
    const friendly =
      USER_FRIENDLY_ERROR_MESSAGES[code] ||
      rawMessage ||
      USER_FRIENDLY_ERROR_MESSAGES.UNKNOWN_ERROR;
    const devSuffix =
      isDevEnv() && rawMessage && rawMessage !== friendly
        ? ` (${rawMessage})`
        : "";

    return new ContactsApiError({
      code,
      message: `${friendly}${devSuffix}`,
      status,
      originalMessage: rawMessage || undefined,
      ...(isDevEnv() && data !== undefined ? { details: data } : {}),
    });
  }

  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    const code: ContactsErrorCode = lower.includes("network")
      ? "NETWORK_ERROR"
      : lower.includes("timeout")
        ? "TIMEOUT"
        : "UNKNOWN_ERROR";
    return new ContactsApiError({
      code,
      message: error.message || USER_FRIENDLY_ERROR_MESSAGES[code],
      status: 0,
      originalMessage: error.message,
    });
  }

  return new ContactsApiError({
    code: "UNKNOWN_ERROR",
    message: USER_FRIENDLY_ERROR_MESSAGES.UNKNOWN_ERROR,
    status: 0,
  });
}

function requirePathParam(value: string, kind: "userId" | "requestId"): string {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean) {
    throw new ContactsApiError({
      code: kind === "userId" ? "INVALID_USER_ID" : "INVALID_REQUEST_ID",
      message:
        kind === "userId"
          ? USER_FRIENDLY_ERROR_MESSAGES.INVALID_USER_ID
          : USER_FRIENDLY_ERROR_MESSAGES.INVALID_REQUEST_ID,
      status: 400,
    });
  }
  return encodeURIComponent(clean);
}

function normalizeAvatar(raw: any): ContactAvatar | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed ? { url: trimmed } : null;
  }
  if (typeof raw === "object") {
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    const public_id =
      typeof raw.public_id === "string" ? raw.public_id.trim() : undefined;
    if (!url && !public_id) return null;
    return { ...(url ? { url } : {}), ...(public_id ? { public_id } : {}) };
  }
  return null;
}

function normalizeUserId(raw: any): string {
  return String(raw?._id ?? raw?.id ?? "").trim();
}

export function normalizeContactUser(raw: any): ContactUser | null {
  if (!raw || typeof raw !== "object") return null;
  const id = normalizeUserId(raw);
  if (!id) return null;

  return {
    _id: id,
    id,
    fullName:
      typeof raw.fullName === "string" && raw.fullName.trim()
        ? raw.fullName.trim()
        : "Unknown User",
    username: typeof raw.username === "string" ? raw.username.trim() : "",
    avatar: normalizeAvatar(raw.avatar ?? raw.profilePic),
    bio: typeof raw.bio === "string" ? raw.bio : undefined,
    customStatus:
      typeof raw.customStatus === "string" ? raw.customStatus : undefined,
    lastSeen: raw.lastSeen ?? null,
    showOnlineStatus:
      typeof raw.showOnlineStatus === "boolean"
        ? raw.showOnlineStatus
        : undefined,
    isOnline: typeof raw.isOnline === "boolean" ? raw.isOnline : undefined,
    nickname:
      typeof raw.nickname === "string" && raw.nickname.trim()
        ? raw.nickname.trim()
        : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : undefined,
    isPhotoRestricted: Boolean(raw.isPhotoRestricted),
    isLastSeenRestricted: Boolean(raw.isLastSeenRestricted),
    isOnlineRestricted: Boolean(raw.isOnlineRestricted),
    isAboutRestricted: Boolean(raw.isAboutRestricted),
    isCustomStatusRestricted: Boolean(raw.isCustomStatusRestricted),
    canAddToGroup:
      typeof raw.canAddToGroup === "boolean" ? raw.canAddToGroup : undefined,
  };
}

function normalizePeerUser(raw: any): RequestPeerUser | null {
  if (!raw || typeof raw !== "object") return null;
  const id = normalizeUserId(raw);
  if (!id) return null;
  return {
    id,
    _id: id,
    fullName:
      typeof raw.fullName === "string" && raw.fullName.trim()
        ? raw.fullName.trim()
        : "Unknown User",
    username: typeof raw.username === "string" ? raw.username.trim() : "",
    avatar: normalizeAvatar(raw.avatar ?? raw.profilePic),
    bio: typeof raw.bio === "string" ? raw.bio : undefined,
    lastSeen: raw.lastSeen ?? null,
    showOnlineStatus:
      typeof raw.showOnlineStatus === "boolean"
        ? raw.showOnlineStatus
        : undefined,
    isPhotoRestricted: Boolean(raw.isPhotoRestricted),
    isLastSeenRestricted: Boolean(raw.isLastSeenRestricted),
    isOnlineRestricted: Boolean(raw.isOnlineRestricted),
    isAboutRestricted: Boolean(raw.isAboutRestricted),
    isCustomStatusRestricted: Boolean(raw.isCustomStatusRestricted),
  };
}

function normalizeChatItem(raw: any): ChatListItem | null {
  if (!raw || typeof raw !== "object" || !raw.user) return null;
  const id = normalizeUserId(raw.user);
  if (!id) return null;

  return {
    user: {
      _id: id,
      id,
      fullName:
        typeof raw.user.fullName === "string" && raw.user.fullName.trim()
          ? raw.user.fullName.trim()
          : "Unknown User",
      username:
        typeof raw.user.username === "string" ? raw.user.username.trim() : "",
      avatar: normalizeAvatar(raw.user.avatar ?? raw.user.profilePic),
      bio: typeof raw.user.bio === "string" ? raw.user.bio : undefined,
      customStatus:
        typeof raw.user.customStatus === "string"
          ? raw.user.customStatus
          : undefined,
      lastSeen: raw.user.lastSeen ?? null,
      showOnlineStatus:
        typeof raw.user.showOnlineStatus === "boolean"
          ? raw.user.showOnlineStatus
          : undefined,
      isOnline:
        typeof raw.user.isOnline === "boolean" ? raw.user.isOnline : undefined,
      isPhotoRestricted: Boolean(raw.user.isPhotoRestricted),
      isLastSeenRestricted: Boolean(raw.user.isLastSeenRestricted),
      isOnlineRestricted: Boolean(raw.user.isOnlineRestricted),
      isAboutRestricted: Boolean(raw.user.isAboutRestricted),
      isCustomStatusRestricted: Boolean(raw.user.isCustomStatusRestricted),
    },
    lastMessage:
      raw.lastMessage && typeof raw.lastMessage === "object"
        ? (raw.lastMessage as MessageView)
        : null,
    unread:
      typeof raw.unread === "number" && Number.isFinite(raw.unread)
        ? Math.max(0, raw.unread)
        : 0,
  };
}

const unwrapData = (res: any): any => res?.data?.data ?? res?.data ?? {};

async function wrapCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw normalizeContactsError(error);
  }
}

export const contactsApi = {
  /** 1. GET /contacts/chats */
  async getChatList(): Promise<ChatListResponse> {
    return wrapCall(async () => {
      const res = await api.get("/contacts/chats");
      const data = unwrapData(res);
      const rawChats: unknown[] = Array.isArray(data?.chats) ? data.chats : [];
      const chats = rawChats
        .map(normalizeChatItem)
        .filter((item: ChatListItem | null): item is ChatListItem => item !== null);
      const totalContacts =
        typeof data?.totalContacts === "number"
          ? data.totalContacts
          : chats.length;
      return { chats, totalContacts };
    });
  },

  /** 2. GET /contacts/{userId} */
  async getContactById(userId: string): Promise<ContactUser> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(userId, "userId");
      const res = await api.get(`/contacts/${encodedId}`);
      const data = unwrapData(res);
      const contact = normalizeContactUser(data);
      if (!contact) {
        throw new ContactsApiError({
          code: "CONTACT_NOT_FOUND",
          message: USER_FRIENDLY_ERROR_MESSAGES.CONTACT_NOT_FOUND,
          status: 404,
        });
      }
      return contact;
    });
  },

  /** 3. POST /contacts/{userId} */
  async addContact(
    userId: string,
    payload?: AddContactPayload | string | null,
  ): Promise<AddContactResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(userId, "userId");
      const rawNick =
        typeof payload === "string" || payload === null
          ? payload
          : payload?.nickname;
      const body: Record<string, unknown> = {};
      if (rawNick !== undefined && rawNick !== null) {
        const trimmed = String(rawNick).trim();
        if (trimmed) body.nickname = trimmed;
      }
      const res = await api.post(`/contacts/${encodedId}`, body);
      const data = unwrapData(res);
      return {
        contactId: String(data?.contactId ?? userId.trim()),
        nickname:
          typeof data?.nickname === "string" && data.nickname.trim()
            ? data.nickname.trim()
            : null,
        isContact: data?.isContact !== false,
      };
    });
  },

  /** 4. PATCH /contacts/{userId} */
  async updateContactNickname(
    userId: string,
    payload: UpdateNicknamePayload | string | null,
  ): Promise<UpdateNicknameResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(userId, "userId");
      const rawNick =
        typeof payload === "string" || payload === null
          ? payload
          : payload?.nickname;
      const cleanNickname =
        typeof rawNick === "string" ? rawNick.trim() : "";
      if (cleanNickname.length > MAX_NICKNAME_LENGTH) {
        throw new ContactsApiError({
          code: "INVALID_NICKNAME",
          message: USER_FRIENDLY_ERROR_MESSAGES.INVALID_NICKNAME,
          status: 400,
        });
      }
      const res = await api.patch(`/contacts/${encodedId}`, {
        nickname: cleanNickname || null,
      });
      const data = unwrapData(res);
      return {
        contactId: String(data?.contactId ?? userId.trim()),
        nickname:
          typeof data?.nickname === "string" && data.nickname.trim()
            ? data.nickname.trim()
            : null,
      };
    });
  },

  /** 5. PUT /contacts/{userId} (typed alias, unused in UI) */
  async putContact(
    userId: string,
    payload: UpdateNicknamePayload,
  ): Promise<UpdateNicknameResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(userId, "userId");
      const cleanNickname =
        typeof payload?.nickname === "string" ? payload.nickname.trim() : "";
      if (cleanNickname.length > MAX_NICKNAME_LENGTH) {
        throw new ContactsApiError({
          code: "INVALID_NICKNAME",
          message: USER_FRIENDLY_ERROR_MESSAGES.INVALID_NICKNAME,
          status: 400,
        });
      }
      const res = await api.put(`/contacts/${encodedId}`, {
        nickname: cleanNickname || null,
      });
      const data = unwrapData(res);
      return {
        contactId: String(data?.contactId ?? userId.trim()),
        nickname:
          typeof data?.nickname === "string" && data.nickname.trim()
            ? data.nickname.trim()
            : null,
      };
    });
  },

  /** 6. PATCH /contacts/{userId}/nickname (typed alias, unused in UI) */
  async patchContactNickname(
    userId: string,
    payload: UpdateNicknamePayload,
  ): Promise<UpdateNicknameResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(userId, "userId");
      const cleanNickname =
        typeof payload?.nickname === "string" ? payload.nickname.trim() : "";
      if (cleanNickname.length > MAX_NICKNAME_LENGTH) {
        throw new ContactsApiError({
          code: "INVALID_NICKNAME",
          message: USER_FRIENDLY_ERROR_MESSAGES.INVALID_NICKNAME,
          status: 400,
        });
      }
      const res = await api.patch(`/contacts/${encodedId}/nickname`, {
        nickname: cleanNickname || null,
      });
      const data = unwrapData(res);
      return {
        contactId: String(data?.contactId ?? userId.trim()),
        nickname:
          typeof data?.nickname === "string" && data.nickname.trim()
            ? data.nickname.trim()
            : null,
      };
    });
  },

  /** 7. DELETE /contacts/{userId} */
  async removeContact(userId: string): Promise<RemoveContactResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(userId, "userId");
      const res = await api.delete(`/contacts/${encodedId}`);
      const data = unwrapData(res);
      return {
        contactId: String(data?.contactId ?? userId.trim()),
        isContact: Boolean(data?.isContact ?? false),
      };
    });
  },

  /** 8. GET /contacts/requests */
  async getContactRequests(): Promise<ContactRequestsResponse> {
    return wrapCall(async () => {
      const res = await api.get("/contacts/requests");
      const data = unwrapData(res);
      const rawIncoming = Array.isArray(data?.incoming) ? data.incoming : [];
      const rawOutgoing = Array.isArray(data?.outgoing) ? data.outgoing : [];

      const incoming: IncomingContactRequest[] = [];
      for (const r of rawIncoming) {
        const id = String(r?.requestId ?? r?.id ?? r?._id ?? "").trim();
        const sender = normalizePeerUser(r?.sender);
        if (!id || !sender) continue;
        incoming.push({
          id,
          _id: id,
          requestId: id,
          sender,
          note: typeof r?.note === "string" ? r.note : "",
          mutualCount: typeof r?.mutualCount === "number" ? r.mutualCount : 0,
          createdAt: typeof r?.createdAt === "string" ? r.createdAt : "",
        });
      }

      const outgoing: OutgoingContactRequest[] = [];
      for (const r of rawOutgoing) {
        const id = String(r?.requestId ?? r?.id ?? r?._id ?? "").trim();
        const recipient = normalizePeerUser(r?.recipient);
        if (!id || !recipient) continue;
        outgoing.push({
          id,
          _id: id,
          requestId: id,
          recipient,
          note: typeof r?.note === "string" ? r.note : "",
          createdAt: typeof r?.createdAt === "string" ? r.createdAt : "",
        });
      }

      return { incoming, outgoing };
    });
  },

  /** 9. GET /contacts/requests/history */
  async getContactRequestHistory(
    params: GetRequestHistoryParams = {},
  ): Promise<ContactRequestHistoryResponse> {
    return wrapCall(async () => {
      const cleanParams: Record<string, unknown> = {};
      if (typeof params.page === "number" && params.page >= 1) {
        cleanParams.page = Math.floor(params.page);
      }
      if (typeof params.limit === "number" && params.limit >= 1) {
        cleanParams.limit = Math.min(50, Math.floor(params.limit));
      }
      if (params.status) {
        cleanParams.status = params.status;
      }
      const res = await api.get("/contacts/requests/history", {
        params: cleanParams,
      });
      const data = unwrapData(res);
      const rawItems = Array.isArray(data?.items) ? data.items : [];
      const items: ContactRequestHistoryItem[] = [];
      for (const r of rawItems) {
        const id = String(r?.id ?? r?._id ?? "").trim();
        if (!id) continue;
        const sender = normalizePeerUser(r?.sender);
        const recipient = normalizePeerUser(r?.recipient);
        const senderId = String(r?.senderId ?? sender?.id ?? "").trim();
        const recipientId = String(
          r?.recipientId ?? recipient?.id ?? "",
        ).trim();
        items.push({
          id,
          _id: id,
          senderId,
          sender,
          recipientId,
          recipient,
          status: r?.status ?? "cancelled",
          note: typeof r?.note === "string" ? r.note : "",
          createdAt: typeof r?.createdAt === "string" ? r.createdAt : "",
          respondedAt:
            typeof r?.respondedAt === "string" ? r.respondedAt : null,
        });
      }

      const page =
        typeof data?.page === "number" ? data.page : (params.page ?? 1);
      const limit =
        typeof data?.limit === "number" ? data.limit : (params.limit ?? 20);
      const total = typeof data?.total === "number" ? data.total : items.length;
      const totalPages =
        typeof data?.totalPages === "number"
          ? data.totalPages
          : Math.max(0, Math.ceil(total / Math.max(1, limit)));

      return { items, total, page, limit, totalPages };
    });
  },

  /** 10. POST /contacts/requests/{userId} */
  async sendContactRequest(
    userId: string,
    payload?: SendContactRequestPayload,
  ): Promise<SendContactRequestResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(userId, "userId");
      const note =
        typeof payload?.note === "string"
          ? payload.note.trim().slice(0, MAX_REQUEST_NOTE_LENGTH)
          : "";
      const body = note ? { note } : {};
      const res = await api.post(`/contacts/requests/${encodedId}`, body);
      const data = unwrapData(res);
      const id = String(data?.requestId ?? data?.id ?? data?._id ?? "").trim();
      return {
        id,
        _id: id,
        requestId: id,
        ...(data?.recipientId ? { recipientId: String(data.recipientId) } : {}),
        ...(data?.contactId ? { contactId: String(data.contactId) } : {}),
        status: data?.status ?? "pending",
        message: String(
          data?.message ?? res?.data?.message ?? "Contact request sent.",
        ),
      };
    });
  },

  /** 11. POST /contacts/requests/{requestId}/accept */
  async acceptContactRequest(
    requestId: string,
  ): Promise<AcceptContactRequestResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(requestId, "requestId");
      const res = await api.post(`/contacts/requests/${encodedId}/accept`);
      const data = unwrapData(res);
      const id = String(
        data?.requestId ?? data?.id ?? data?._id ?? requestId.trim(),
      );
      return {
        id,
        _id: id,
        requestId: id,
        contactId: String(data?.contactId ?? ""),
        status: "accepted",
      };
    });
  },

  /** 12. POST /contacts/requests/{requestId}/reject */
  async rejectContactRequest(
    requestId: string,
  ): Promise<RejectContactRequestResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(requestId, "requestId");
      const res = await api.post(`/contacts/requests/${encodedId}/reject`);
      const data = unwrapData(res);
      const id = String(
        data?.requestId ?? data?.id ?? data?._id ?? requestId.trim(),
      );
      return {
        id,
        _id: id,
        requestId: id,
        status: "rejected",
      };
    });
  },

  /** 13. POST /contacts/requests/{requestId}/cancel */
  async cancelContactRequest(
    requestId: string,
  ): Promise<CancelContactRequestResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(requestId, "requestId");
      const res = await api.post(`/contacts/requests/${encodedId}/cancel`);
      const data = unwrapData(res);
      const id = String(
        data?.requestId ?? data?.id ?? data?._id ?? requestId.trim(),
      );
      return {
        id,
        _id: id,
        requestId: id,
        status: "cancelled",
      };
    });
  },

  /** 14. DELETE /contacts/requests/{requestId} (typed alias, unused in UI) */
  async deleteContactRequest(
    requestId: string,
  ): Promise<CancelContactRequestResult> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(requestId, "requestId");
      const res = await api.delete(`/contacts/requests/${encodedId}`);
      const data = unwrapData(res);
      const id = String(
        data?.requestId ?? data?.id ?? data?._id ?? requestId.trim(),
      );
      return {
        id,
        _id: id,
        requestId: id,
        status: "cancelled",
      };
    });
  },

  /** Supporting Swagger endpoint: GET /contacts */
  async getContacts(
    params: GetContactsParams = {},
  ): Promise<GetContactsResponse> {
    return wrapCall(async () => {
      const cleanParams: Record<string, unknown> = {};
      if (typeof params.page === "number" && params.page >= 1) {
        cleanParams.page = Math.floor(params.page);
      }
      if (typeof params.limit === "number" && params.limit >= 1) {
        cleanParams.limit = Math.min(100, Math.floor(params.limit));
      }
      if (typeof params.search === "string" && params.search.trim()) {
        cleanParams.search = params.search.trim();
      }
      const res = await api.get("/contacts", {
        params: Object.keys(cleanParams).length ? cleanParams : undefined,
      });
      const data = unwrapData(res);
      const rawContacts: unknown[] = Array.isArray(data?.contacts) ? data.contacts : [];
      const contacts = rawContacts
        .map(normalizeContactUser)
        .filter((c: ContactUser | null): c is ContactUser => c !== null);
      return {
        contacts,
        ...(typeof data?.total === "number" ? { total: data.total } : {}),
        ...(typeof data?.page === "number" ? { page: data.page } : {}),
        ...(typeof data?.limit === "number" ? { limit: data.limit } : {}),
      };
    });
  },

  /** Supporting Swagger endpoint: GET /contacts/count */
  async getContactsCount(): Promise<ContactCountResponse> {
    return wrapCall(async () => {
      const res = await api.get("/contacts/count");
      const data = unwrapData(res);
      const count =
        typeof data?.count === "number"
          ? data.count
          : typeof data?.totalContacts === "number"
            ? data.totalContacts
            : 0;
      const totalContacts =
        typeof data?.totalContacts === "number" ? data.totalContacts : count;
      return { totalContacts, count };
    });
  },

  /** Supporting Swagger endpoint: POST /contacts/bulk */
  async bulkAddContacts(contactIds: string[]): Promise<BulkAddContactsResult> {
    return wrapCall(async () => {
      const cleanIds = Array.isArray(contactIds)
        ? contactIds.map((id) => String(id ?? "").trim()).filter(Boolean)
        : [];
      if (cleanIds.length === 0) {
        throw new ContactsApiError({
          code: "INVALID_BULK_ARRAY",
          message: USER_FRIENDLY_ERROR_MESSAGES.INVALID_BULK_ARRAY,
          status: 400,
        });
      }
      if (cleanIds.length > MAX_BULK_CONTACTS) {
        throw new ContactsApiError({
          code: "EXCEEDED_BULK_LIMIT",
          message: USER_FRIENDLY_ERROR_MESSAGES.EXCEEDED_BULK_LIMIT,
          status: 400,
        });
      }
      const res = await api.post("/contacts/bulk", { contactIds: cleanIds });
      const data = unwrapData(res);
      return {
        addedCount: typeof data?.addedCount === "number" ? data.addedCount : 0,
        alreadyExistsCount:
          typeof data?.alreadyExistsCount === "number"
            ? data.alreadyExistsCount
            : 0,
        invalidCount:
          typeof data?.invalidCount === "number" ? data.invalidCount : 0,
        blockedCount:
          typeof data?.blockedCount === "number" ? data.blockedCount : 0,
        totalProcessed:
          typeof data?.totalProcessed === "number" ? data.totalProcessed : 0,
        skippedCount:
          typeof data?.skippedCount === "number" ? data.skippedCount : 0,
      };
    });
  },

  /** Supporting Swagger endpoint: GET /contacts/search */
  async searchUsers(
    queryOrParams: string | { q: string; signal?: AbortSignal },
    opts?: { signal?: AbortSignal },
  ): Promise<SearchedUser[]> {
    return wrapCall(async () => {
      const rawQuery =
        typeof queryOrParams === "string" ? queryOrParams : queryOrParams?.q;
      const signal =
        opts?.signal ??
        (typeof queryOrParams === "object" ? queryOrParams?.signal : undefined);
      const q = typeof rawQuery === "string" ? rawQuery.trim() : "";
      if (q.length < SEARCH_MIN_LENGTH) return [];
      const res = await api.get("/contacts/search", {
        params: { q },
        ...(signal ? { signal } : {}),
      });
      const data = unwrapData(res);
      const rawUsers = Array.isArray(data?.users) ? data.users : [];
      const out: SearchedUser[] = [];
      for (const u of rawUsers) {
        const id = normalizeUserId(u);
        if (!id) continue;
        out.push({
          _id: id,
          id,
          fullName:
            typeof u.fullName === "string" && u.fullName.trim()
              ? u.fullName.trim()
              : "Unknown User",
          username: typeof u.username === "string" ? u.username.trim() : "",
          avatar: normalizeAvatar(u.avatar ?? u.profilePic),
          bio: typeof u.bio === "string" ? u.bio : undefined,
          isContact: Boolean(u.isContact),
          isBlocked: Boolean(u.isBlocked),
          relationship: u.relationship,
          requestId: typeof u.requestId === "string" ? u.requestId : null,
          mutualCount:
            typeof u.mutualCount === "number" ? u.mutualCount : undefined,
        });
      }
      return out;
    });
  },

  /** Supporting Swagger endpoint: GET /contacts/mutual/{otherUserId} */
  async getMutualContacts(otherUserId: string): Promise<ContactUser[]> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(otherUserId, "userId");
      const res = await api.get(`/contacts/mutual/${encodedId}`);
      const data = unwrapData(res);
      const list: unknown[] = Array.isArray(data?.mutualContacts)
        ? data.mutualContacts
        : [];
      return list
        .map(normalizeContactUser)
        .filter((c: ContactUser | null): c is ContactUser => c !== null);
    });
  },

  /** Supporting Swagger endpoint: GET /users/{id}/profile */
  async getUserPublicProfile(userId: string): Promise<PublicUserProfile> {
    return wrapCall(async () => {
      const encodedId = requirePathParam(userId, "userId");
      const res = await api.get(`/users/${encodedId}/profile`);
      const data = unwrapData(res);
      const u = data?.user ?? data;
      const id = normalizeUserId(u);
      if (!id) {
        throw new ContactsApiError({
          code: "USER_NOT_FOUND",
          message: USER_FRIENDLY_ERROR_MESSAGES.USER_NOT_FOUND,
          status: 404,
        });
      }
      return {
        id,
        _id: id,
        fullName:
          typeof u.fullName === "string" && u.fullName.trim()
            ? u.fullName.trim()
            : "Unknown User",
        username: typeof u.username === "string" ? u.username.trim() : "",
        avatar: normalizeAvatar(u.avatar ?? u.profilePic),
        bio: typeof u.bio === "string" ? u.bio : undefined,
        customStatus:
          typeof u.customStatus === "string" ? u.customStatus : undefined,
        lastSeen: u.lastSeen ?? null,
        showOnlineStatus:
          typeof u.showOnlineStatus === "boolean"
            ? u.showOnlineStatus
            : undefined,
        isBlocked: Boolean(u.isBlocked),
        location: typeof u.location === "string" ? u.location : undefined,
        website: typeof u.website === "string" ? u.website : undefined,
        isAboutRestricted: Boolean(u.isAboutRestricted),
        isCustomStatusRestricted: Boolean(u.isCustomStatusRestricted),
        isPhotoRestricted: Boolean(u.isPhotoRestricted),
        isLastSeenRestricted: Boolean(u.isLastSeenRestricted),
        isOnlineRestricted: Boolean(u.isOnlineRestricted),
        canAddToGroup:
          typeof u.canAddToGroup === "boolean" ? u.canAddToGroup : undefined,
        createdAt: typeof u.createdAt === "string" ? u.createdAt : undefined,
      };
    });
  },
};

export const {
  getChatList,
  getContactById,
  addContact,
  updateContactNickname,
  putContact,
  patchContactNickname,
  removeContact,
  getContactRequests,
  getContactRequestHistory,
  sendContactRequest,
  acceptContactRequest,
  rejectContactRequest,
  cancelContactRequest,
  deleteContactRequest,
  getContacts,
  getContactsCount,
  bulkAddContacts,
  searchUsers,
  getMutualContacts,
  getUserPublicProfile,
} = contactsApi;

export const getContactChats = getChatList;
export const replaceContact = putContact;
export const updateContactNicknameAlias = patchContactNickname;
