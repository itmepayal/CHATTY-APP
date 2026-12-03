import { api, getErrorMessage } from "./client";
import type { MessageRequestOptions } from "./messages.api";

export const SAVED_NOTE_MAX_LENGTH = 1000;
export const SAVED_FOLDER_MAX_LENGTH = 50;
export const DEFAULT_SAVED_CATEGORIES = [
  "Important",
  "Work",
  "Personal",
  "Ideas",
  "Links",
  "Documents",
  "Reminders",
  "Custom",
] as const;

export type SavedChatType = "direct" | "group" | "note";
export type SavedMessageModel = "Message" | "GroupMessage";

export type SavedUserRef = {
  _id?: string;
  id?: string;
  fullName?: string;
  username?: string;
  avatar?: { url?: string } | string | null;
  profilePic?: string | null;
};

export type SavedGroupRef = {
  _id?: string;
  id?: string;
  name?: string;
  avatar?: { url?: string } | null;
  groupPhoto?: string | null;
};

export type SavedCachedPreview = {
  text?: string;
  textSnippet?: string;
  senderName?: string;
  mediaType?: string;
  createdAt?: string;
  isE2EE?: boolean;
  hasAttachment?: boolean;
};

export type SavedMessageRecord = {
  _id: string;
  id?: string;
  userId: string;
  messageId: string | null;
  messageModel?: SavedMessageModel;
  chatType: SavedChatType;
  peerId?: SavedUserRef | string | null;
  groupId?: SavedGroupRef | string | null;
  category: string;
  folder: string;
  tags: string[];
  note: string;
  isPinned: boolean;
  cachedPreview?: SavedCachedPreview;
  savedAt?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type GetSavedMessagesParams = {
  category?: string;
  folder?: string;
  tag?: string;
  chatType?: SavedChatType;
  q?: string;
  isPinned?: boolean;
  page?: number;
  limit?: number;
};

export type SavedMessagesListResponse = {
  items: SavedMessageRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type SavedCategoryMeta = {
  name: string;
  count: number;
};

export type SavedMetaResponse = {
  categories: SavedCategoryMeta[];
  folders: string[];
  tags: string[];
};

export type SaveMessagePayload = {
  messageId: string;
  messageModel?: SavedMessageModel;
  category?: string;
  folder?: string;
  tags?: string[];
  note?: string;
};

export type CreateSavedNotePayload = {
  note: string;
  category?: string;
  folder?: string;
  tags?: string[];
};

export type UpdateSavedMessagePayload = {
  category?: string;
  folder?: string;
  tags?: string[];
  note?: string;
  isPinned?: boolean;
};

export type DeleteSavedMessageResponse = {
  success: boolean;
  savedMessageId: string;
  messageId: string | null;
};

export class SavedMessagesApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = "UNKNOWN_ERROR", status = 0) {
    super(message);
    this.name = "SavedMessagesApiError";
    this.code = code;
    this.status = status;
  }
}

export function normalizeSavedMessagesError(err: unknown): SavedMessagesApiError {
  if (err instanceof SavedMessagesApiError) return err;
  const anyErr = err as {
    response?: { status?: number; data?: { message?: string; code?: string } };
    code?: string;
    message?: string;
  };
  const status = anyErr?.response?.status ?? 0;
  const serverMsg = anyErr?.response?.data?.message;
  const serverCode = anyErr?.response?.data?.code;

  if (status === 409) {
    return new SavedMessagesApiError(
      serverMsg ||
        "Could not create another personal note due to a backend unique-index limit on saved notes.",
      "CONFLICT",
      409,
    );
  }
  if (status === 404) {
    return new SavedMessagesApiError(
      serverMsg || "Saved item or source message was not found.",
      serverCode || "NOT_FOUND",
      404,
    );
  }
  if (status === 400) {
    return new SavedMessagesApiError(
      serverMsg || "Invalid saved message request.",
      serverCode || "BAD_REQUEST",
      400,
    );
  }
  return new SavedMessagesApiError(
    serverMsg || getErrorMessage(err) || "Saved messages request failed.",
    serverCode || anyErr?.code || "UNKNOWN_ERROR",
    status,
  );
}

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

function assertSafeSavedId(id: string, label: string): string {
  const clean = String(id ?? "").trim();
  if (!clean || !OBJECT_ID_RE.test(clean)) {
    throw new SavedMessagesApiError(
      `Invalid ${label}.`,
      "BAD_REQUEST",
      400,
    );
  }
  return encodeURIComponent(clean);
}

// Escape regex metacharacters so literal search queries don't trigger backend RegExp 500s.
export function escapeSearchRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSavedChatType(rawType: unknown, rawGroupId: unknown, rawMessageId: unknown): SavedChatType {
  if (rawType === "direct" || rawType === "group" || rawType === "note") {
    return rawType;
  }
  if (rawGroupId) return "group";
  if (rawMessageId) return "direct";
  return "note";
}

function normalizeSavedRecord(raw: unknown): SavedMessageRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  const id = String(r._id || r.id || "").trim();
  if (!id) {
    return null;
  }
  const messageId = r.messageId ? String(r.messageId) : null;
  const peerId = (r.peerId as SavedUserRef | string | null | undefined) ?? null;
  const groupId = (r.groupId as SavedGroupRef | string | null | undefined) ?? null;

  return {
    ...(r as Partial<SavedMessageRecord>),
    _id: id,
    id,
    userId: String(r.userId || ""),
    messageId,
    messageModel:
      r.messageModel === "GroupMessage" || r.messageModel === "Message"
        ? r.messageModel
        : "Message",
    chatType: normalizeSavedChatType(r.chatType, groupId, messageId),
    peerId,
    groupId,
    category: String(r.category || "Important"),
    folder: String(r.folder || "General"),
    tags: Array.isArray(r.tags) ? r.tags.map(String).filter(Boolean) : [],
    note: typeof r.note === "string" ? r.note : "",
    isPinned: Boolean(r.isPinned),
    cachedPreview:
      r.cachedPreview && typeof r.cachedPreview === "object"
        ? (r.cachedPreview as SavedCachedPreview)
        : undefined,
    savedAt: r.savedAt
      ? String(r.savedAt)
      : r.createdAt
        ? String(r.createdAt)
        : undefined,
    createdAt: r.createdAt ? String(r.createdAt) : undefined,
    updatedAt: r.updatedAt ? String(r.updatedAt) : undefined,
  };
}

/** GET /saved-messages */
export async function listSavedMessages(
  params?: GetSavedMessagesParams,
  options?: MessageRequestOptions,
): Promise<SavedMessagesListResponse> {
  const query: Record<string, string | number> = {};
  if (params?.category && params.category !== "All") {
    query.category = params.category;
  }
  if (params?.folder && params.folder !== "All") {
    query.folder = params.folder;
  }
  if (params?.tag) {
    query.tag = params.tag;
  }
  if (params?.chatType) {
    query.chatType = params.chatType;
  }
  if (params?.q && params.q.trim()) {
    query.q = escapeSearchRegex(params.q.trim());
  }
  if (params?.isPinned !== undefined) {
    query.isPinned = String(Boolean(params.isPinned));
  }
  if (params?.page !== undefined) {
    query.page = params.page;
  }
  if (params?.limit !== undefined) {
    query.limit = params.limit;
  }

  try {
    const res = await api.get("/saved-messages", {
      params: Object.keys(query).length ? query : undefined,
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    const payload = res.data?.data ?? res.data ?? {};
    const items = Array.isArray(payload.items)
      ? payload.items
          .map((raw: unknown) => normalizeSavedRecord(raw))
          .filter((item: SavedMessageRecord | null): item is SavedMessageRecord => item !== null)
      : [];
    return {
      items,
      total: Number(payload.total ?? items.length) || 0,
      page: Number(payload.page ?? params?.page ?? 1) || 1,
      limit: Number(payload.limit ?? params?.limit ?? 50) || 50,
      totalPages: Number(payload.totalPages ?? (items.length ? 1 : 0)) || 0,
    };
  } catch (err) {
    throw normalizeSavedMessagesError(err);
  }
}

/** POST /saved-messages */
export async function saveMessage(
  payload: SaveMessagePayload,
  options?: MessageRequestOptions,
): Promise<SavedMessageRecord> {
  const mid = assertSafeSavedId(payload.messageId, "message ID");
  const note = typeof payload.note === "string" ? payload.note.trim() : "";
  if (note.length > SAVED_NOTE_MAX_LENGTH) {
    throw new SavedMessagesApiError(
      `Note cannot exceed ${SAVED_NOTE_MAX_LENGTH} characters.`,
      "BAD_REQUEST",
      400,
    );
  }
  const body = {
    messageId: decodeURIComponent(mid),
    messageModel: payload.messageModel || "Message",
    category: payload.category?.trim() || "Important",
    folder: payload.folder?.trim() || "General",
    tags: Array.isArray(payload.tags) ? payload.tags.map((t) => t.trim()).filter(Boolean) : [],
    note,
  };
  try {
    const res = await api.post("/saved-messages", body, {
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    const normalized = normalizeSavedRecord(res.data?.data ?? res.data);
    if (!normalized) {
      throw new SavedMessagesApiError(
        "Invalid saved message response from server.",
        "BAD_RESPONSE",
        502,
      );
    }
    return normalized;
  } catch (err) {
    throw normalizeSavedMessagesError(err);
  }
}

/** POST /saved-messages/notes */
export async function createSavedNote(
  payload: CreateSavedNotePayload,
  options?: MessageRequestOptions,
): Promise<SavedMessageRecord> {
  const note = String(payload.note ?? "").trim();
  if (!note) {
    throw new SavedMessagesApiError("Note text is required.", "BAD_REQUEST", 400);
  }
  if (note.length > SAVED_NOTE_MAX_LENGTH) {
    throw new SavedMessagesApiError(
      `Note cannot exceed ${SAVED_NOTE_MAX_LENGTH} characters.`,
      "BAD_REQUEST",
      400,
    );
  }
  const body = {
    note,
    category: payload.category?.trim() || "Personal",
    folder: payload.folder?.trim() || "Notes",
    tags: Array.isArray(payload.tags) ? payload.tags.map((t) => t.trim()).filter(Boolean) : [],
  };
  try {
    const res = await api.post("/saved-messages/notes", body, {
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    const normalized = normalizeSavedRecord(res.data?.data ?? res.data);
    if (!normalized) {
      throw new SavedMessagesApiError(
        "Invalid saved message response from server.",
        "BAD_RESPONSE",
        502,
      );
    }
    return normalized;
  } catch (err) {
    throw normalizeSavedMessagesError(err);
  }
}

/** GET /saved-messages/meta */
export async function getSavedMeta(
  options?: MessageRequestOptions,
): Promise<SavedMetaResponse> {
  try {
    const res = await api.get("/saved-messages/meta", {
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    const data = res.data?.data ?? res.data ?? {};
    const categories = Array.isArray(data.categories)
      ? data.categories.map((c: any) => ({
          name: String(c?.name || ""),
          count: Number(c?.count ?? 0) || 0,
        }))
      : DEFAULT_SAVED_CATEGORIES.map((name) => ({ name, count: 0 }));
    return {
      categories,
      folders: Array.isArray(data.folders) ? data.folders.map(String) : [],
      tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    };
  } catch (err) {
    throw normalizeSavedMessagesError(err);
  }
}

/** PATCH /saved-messages/{id} */
export async function updateSavedMessage(
  savedMessageId: string,
  updates: UpdateSavedMessagePayload,
  options?: MessageRequestOptions,
): Promise<SavedMessageRecord> {
  const sid = assertSafeSavedId(savedMessageId, "saved message ID");
  if (typeof updates.note === "string" && updates.note.trim().length > SAVED_NOTE_MAX_LENGTH) {
    throw new SavedMessagesApiError(
      `Note cannot exceed ${SAVED_NOTE_MAX_LENGTH} characters.`,
      "BAD_REQUEST",
      400,
    );
  }
  const body: UpdateSavedMessagePayload = {};
  if (updates.category !== undefined && updates.category.trim()) {
    body.category = updates.category.trim();
  }
  if (updates.folder !== undefined && updates.folder.trim()) {
    body.folder = updates.folder.trim();
  }
  if (Array.isArray(updates.tags)) {
    body.tags = updates.tags.map((t) => t.trim()).filter(Boolean);
  }
  if (typeof updates.note === "string") {
    body.note = updates.note.trim();
  }
  if (typeof updates.isPinned === "boolean") {
    body.isPinned = updates.isPinned;
  }

  try {
    const res = await api.patch(`/saved-messages/${sid}`, body, {
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    const normalized = normalizeSavedRecord(res.data?.data ?? res.data);
    if (!normalized) {
      throw new SavedMessagesApiError(
        "Invalid saved message response from server.",
        "BAD_RESPONSE",
        502,
      );
    }
    return normalized;
  } catch (err) {
    throw normalizeSavedMessagesError(err);
  }
}

/** DELETE /saved-messages/{id} */
export async function deleteSavedMessage(
  savedMessageId: string,
  options?: MessageRequestOptions,
): Promise<DeleteSavedMessageResponse> {
  const sid = assertSafeSavedId(savedMessageId, "saved message ID");
  try {
    const res = await api.delete(`/saved-messages/${sid}`, {
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    const data = res.data?.data ?? res.data ?? {};
    return {
      success: Boolean(data.success ?? true),
      savedMessageId: String(data.savedMessageId ?? decodeURIComponent(sid)),
      messageId: data.messageId ? String(data.messageId) : null,
    };
  } catch (err) {
    throw normalizeSavedMessagesError(err);
  }
}

export const savedMessagesApi = {
  listSavedMessages,
  saveMessage,
  createSavedNote,
  getSavedMeta,
  updateSavedMessage,
  deleteSavedMessage,
};

export default savedMessagesApi;
