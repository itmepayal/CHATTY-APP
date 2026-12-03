import { AxiosProgressEvent, AxiosRequestConfig } from "axios";
import { api } from "./client";
import {
  type MessageView,
  MessagesApiError,
  requirePathId,
  unwrapData,
} from "./messages.api";

const parseLimit = (raw: string | undefined, fallback: number): number => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

export const STORY_MEDIA_FIELD = "media";
export const MAX_STORY_IMAGE_BYTES = parseLimit(
  process.env.EXPO_PUBLIC_STORY_MAX_IMAGE_BYTES,
  10 * 1024 * 1024,
); // 10 MB default
export const MAX_STORY_VIDEO_BYTES = parseLimit(
  process.env.EXPO_PUBLIC_STORY_MAX_VIDEO_BYTES,
  50 * 1024 * 1024,
); // 50 MB default
export const MAX_STORY_VIDEO_DURATION_SECONDS = parseLimit(
  process.env.EXPO_PUBLIC_STORY_MAX_VIDEO_DURATION_SECONDS,
  60,
); // 60s default
export const MAX_STORY_TEXT_LENGTH = 500;
export const MAX_STORY_CAPTION_LENGTH = 300;
export const STORY_DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

export type StoryMediaType = "text" | "image" | "video";
export type StoryPrivacy = "everyone" | "contacts" | "custom" | "excluded";
export type StoryTextAlignment = "left" | "center" | "right";
export type StoryTextSize = "sm" | "md" | "lg" | "xl";
export type StoryFont = "sans" | "serif" | "mono" | "cursive" | "handwriting";

export type StoryBackground = {
  type: "color" | "gradient";
  value: string;
  textColor: string;
  font: StoryFont;
};

export type StoryOverlay = {
  id: string;
  type: "text" | "emoji";
  content: string;
  x: number;
  y: number;
  scale: number;
  color: string;
  font: string;
  rotation: number;
};

export type StoryUserRef = {
  _id: string;
  id?: string;
  fullName: string;
  username?: string;
  avatar?: string | null;
};

export type StoryItem = {
  _id: string;
  id: string;
  userId: string | StoryUserRef;
  mediaType: StoryMediaType;
  mediaUrl: string;
  thumbnailUrl?: string;
  mediaPublicId?: string;
  mimeType?: string;
  fileSize?: number;
  duration: number;
  textContent: string;
  caption: string;
  textAlignment: StoryTextAlignment;
  textSize: StoryTextSize;
  overlays: StoryOverlay[];
  background: StoryBackground;
  privacy: StoryPrivacy;
  allowedViewers?: string[];
  excludedViewers?: string[];
  expiresAt: string;
  createdAt?: string;
  updatedAt?: string;
  hasViewed?: boolean;
  viewCount?: number;
  uniqueViewers?: number;
  reactionCounts?: Record<string, number>;
  remainingMs?: number;
  remainingFormatted?: string;
};

export type StoryFeedGroup = {
  user: StoryUserRef;
  isSelf: boolean;
  stories: StoryItem[];
  hasUnseen: boolean;
  latestStoryAt?: string | null;
};

export type StoryViewerEntry = {
  user: StoryUserRef;
  viewedAt: string;
  reaction: string | null;
  reactedAt?: string | null;
};

export type StoryViewersResponse = {
  storyId: string;
  totalViews: number;
  uniqueViewers: number;
  page: number;
  limit: number;
  hasMore: boolean;
  viewers: StoryViewerEntry[];
};

export type StoryViewResponse = {
  success: boolean;
  alreadyViewed?: boolean;
  isOwner?: boolean;
  viewCount: number;
  uniqueViewers: number;
};

export type StoryReactResponse = {
  success: boolean;
  emoji: string;
  storyId: string;
};

export type StoryReplyResponse = {
  status?: number;
  payload: MessageView;
  message?: string;
};

export type DeleteStoryResponse = {
  success: boolean;
  message?: string;
};

export type StoryAttachmentFile = {
  uri: string;
  name: string;
  type: string;
  size?: number;
};

export type CreateStoryPayload = {
  mediaType: StoryMediaType;
  media?: StoryAttachmentFile | null;
  textContent?: string;
  caption?: string;
  textAlignment?: StoryTextAlignment;
  textSize?: StoryTextSize;
  overlays?: StoryOverlay[];
  background?: StoryBackground;
  privacy?: StoryPrivacy;
  allowedViewers?: string[];
  excludedViewers?: string[];
  duration?: number;
};

export type StoryRequestOptions = {
  signal?: AbortSignal;
  timeout?: number;
  onProgress?: (percent: number) => void;
};

const BLOCKED_MEDIA_EXT_RE =
  /\.(exe|bat|cmd|sh|msi|com|scr|js|vbs|jar|apk|dmg|php|pif|application|gadget)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|mkv|m4v)$/i;
const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif)$/i;

const DEFAULT_BACKGROUND: StoryBackground = {
  type: "gradient",
  value: "linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)",
  textColor: "#FFFFFF",
  font: "sans",
};

function requireStoryId(storyId: string): string {
  const clean = typeof storyId === "string" ? storyId.trim() : "";
  if (!clean) {
    throw new MessagesApiError({
      code: "BAD_REQUEST",
      message: "Invalid story ID.",
      status: 400,
    });
  }
  return encodeURIComponent(clean);
}

function buildConfig(
  options?: StoryRequestOptions,
  extra?: AxiosRequestConfig,
): AxiosRequestConfig {
  const config: AxiosRequestConfig = { ...(extra || {}) };
  if (options?.signal) config.signal = options.signal;
  if (options?.timeout !== undefined) config.timeout = options.timeout;
  if (options?.onProgress) {
    const cb = options.onProgress;
    config.onUploadProgress = (evt: AxiosProgressEvent) => {
      if (evt.total && evt.total > 0) {
        cb(Math.min(95, Math.max(5, Math.round((evt.loaded / evt.total) * 95))));
      }
    };
  }
  return config;
}

export function normalizeStoryUser(raw: unknown): StoryUserRef {
  const u =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const uid = String(u._id || u.id || "");
  const avatarVal = u.avatar;
  const avatarUrl =
    avatarVal && typeof avatarVal === "object"
      ? String((avatarVal as Record<string, unknown>).url || "")
      : typeof avatarVal === "string"
        ? avatarVal
        : "";
  return {
    _id: uid,
    id: uid,
    fullName: String(u.fullName || u.username || "User"),
    username: typeof u.username === "string" ? u.username : undefined,
    avatar: avatarUrl || null,
  };
}

export function normalizeStoryItem(raw: unknown): StoryItem {
  const s =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const id = String(s._id || s.id || "");
  const mediaType: StoryMediaType =
    s.mediaType === "video" || s.mediaType === "image" ? s.mediaType : "text";
  const userIdVal =
    s.userId && typeof s.userId === "object"
      ? normalizeStoryUser(s.userId)
      : String(s.userId || "");
  const bgRaw =
    s.background && typeof s.background === "object"
      ? (s.background as Record<string, unknown>)
      : {};
  return {
    ...(s as unknown as StoryItem),
    _id: id,
    id,
    userId: userIdVal,
    mediaType,
    mediaUrl: typeof s.mediaUrl === "string" ? s.mediaUrl : "",
    thumbnailUrl: typeof s.thumbnailUrl === "string" ? s.thumbnailUrl : "",
    mimeType: typeof s.mimeType === "string" ? s.mimeType : "",
    fileSize: typeof s.fileSize === "number" ? s.fileSize : 0,
    duration:
      typeof s.duration === "number" && s.duration > 0
        ? s.duration
        : mediaType === "video"
          ? 15
          : 5,
    textContent: typeof s.textContent === "string" ? s.textContent : "",
    caption: typeof s.caption === "string" ? s.caption : "",
    textAlignment:
      s.textAlignment === "left" || s.textAlignment === "right"
        ? s.textAlignment
        : "center",
    textSize:
      s.textSize === "sm" ||
      s.textSize === "md" ||
      s.textSize === "xl"
        ? s.textSize
        : "lg",
    overlays: Array.isArray(s.overlays) ? (s.overlays as StoryOverlay[]) : [],
    background: {
      type: bgRaw.type === "color" ? "color" : "gradient",
      value:
        typeof bgRaw.value === "string" && bgRaw.value
          ? bgRaw.value
          : DEFAULT_BACKGROUND.value,
      textColor:
        typeof bgRaw.textColor === "string" && bgRaw.textColor
          ? bgRaw.textColor
          : DEFAULT_BACKGROUND.textColor,
      font:
        bgRaw.font === "serif" ||
        bgRaw.font === "mono" ||
        bgRaw.font === "cursive" ||
        bgRaw.font === "handwriting"
          ? bgRaw.font
          : "sans",
    },
    privacy:
      s.privacy === "everyone" ||
      s.privacy === "custom" ||
      s.privacy === "excluded"
        ? s.privacy
        : "contacts",
    expiresAt:
      typeof s.expiresAt === "string"
        ? s.expiresAt
        : new Date(Date.now() + STORY_DEFAULT_TTL_MS).toISOString(),
    hasViewed: Boolean(s.hasViewed),
  };
}

export function validateStoryPayload(payload: CreateStoryPayload): void {
  if (payload.mediaType === "text") {
    const clean = (payload.textContent || "").trim();
    if (!clean && !payload.media) {
      throw new MessagesApiError({
        code: "BAD_REQUEST",
        message: "Text story content cannot be empty.",
        status: 400,
      });
    }
    if (clean.length > MAX_STORY_TEXT_LENGTH) {
      throw new MessagesApiError({
        code: "BAD_REQUEST",
        message: `Text stories support up to ${MAX_STORY_TEXT_LENGTH} characters.`,
        status: 400,
      });
    }
  } else {
    if (!payload.media?.uri) {
      throw new MessagesApiError({
        code: "BAD_REQUEST",
        message: "Media file is required for image or video stories.",
        status: 400,
      });
    }
    const name = payload.media.name || "";
    if (BLOCKED_MEDIA_EXT_RE.test(name)) {
      throw new MessagesApiError({
        code: "BAD_REQUEST",
        message: "Unsupported file type.",
        status: 400,
      });
    }
    const isVideo =
      payload.mediaType === "video" ||
      payload.media.type?.startsWith("video/") ||
      VIDEO_EXT_RE.test(name);

    const hasExt = /\.[a-z0-9]+$/i.test(name);
    if (isVideo && hasExt && !VIDEO_EXT_RE.test(name)) {
      throw new MessagesApiError({
        code: "BAD_REQUEST",
        message: "Unsupported video format. Allowed: MP4, MOV, M4V, WebM, MKV.",
        status: 400,
      });
    }
    if (!isVideo && hasExt && !IMAGE_EXT_RE.test(name)) {
      throw new MessagesApiError({
        code: "BAD_REQUEST",
        message: "Unsupported image format. Allowed: JPG, PNG, WebP, GIF.",
        status: 400,
      });
    }

    const limit = isVideo ? MAX_STORY_VIDEO_BYTES : MAX_STORY_IMAGE_BYTES;
    if (
      typeof payload.media.size === "number" &&
      payload.media.size > limit
    ) {
      throw new MessagesApiError({
        code: "PAYLOAD_TOO_LARGE",
        message: `File is too large. Maximum ${Math.round(limit / 1024 / 1024)}MB allowed.`,
        status: 413,
      });
    }

    if (isVideo && payload.duration !== undefined) {
      if (!Number.isFinite(payload.duration) || payload.duration <= 0) {
        throw new MessagesApiError({
          code: "BAD_REQUEST",
          message: "Video duration must be greater than 0 seconds.",
          status: 400,
        });
      }
      if (payload.duration > MAX_STORY_VIDEO_DURATION_SECONDS) {
        throw new MessagesApiError({
          code: "BAD_REQUEST",
          message: `Video duration cannot exceed ${MAX_STORY_VIDEO_DURATION_SECONDS} seconds.`,
          status: 400,
        });
      }
    }
  }
  if (payload.caption && payload.caption.length > MAX_STORY_CAPTION_LENGTH) {
    throw new MessagesApiError({
      code: "BAD_REQUEST",
      message: `Caption cannot exceed ${MAX_STORY_CAPTION_LENGTH} characters.`,
      status: 400,
    });
  }
}

export function buildCreateStoryFormData(payload: CreateStoryPayload): FormData {
  validateStoryPayload(payload);
  const fd = new FormData();
  fd.append("mediaType", payload.mediaType);
  fd.append("privacy", payload.privacy || "contacts");

  if (payload.allowedViewers && payload.allowedViewers.length > 0) {
    fd.append("allowedViewers", JSON.stringify(payload.allowedViewers));
  }
  if (payload.excludedViewers && payload.excludedViewers.length > 0) {
    fd.append("excludedViewers", JSON.stringify(payload.excludedViewers));
  }
  if (payload.overlays && payload.overlays.length > 0) {
    fd.append("overlays", JSON.stringify(payload.overlays));
  }

  if (payload.mediaType === "text") {
    fd.append("textContent", (payload.textContent || "").trim());
    fd.append("textAlignment", payload.textAlignment || "center");
    fd.append("textSize", payload.textSize || "lg");
    fd.append(
      "background",
      JSON.stringify(payload.background || DEFAULT_BACKGROUND),
    );
    if (payload.duration !== undefined) {
      fd.append("duration", String(payload.duration));
    }
  } else if (payload.media) {
    fd.append(
      STORY_MEDIA_FIELD,
      {
        uri: payload.media.uri,
        name: payload.media.name,
        type: payload.media.type,
      } as unknown as Blob,
    );
    if (payload.caption?.trim()) {
      fd.append("caption", payload.caption.trim());
    }
    if (payload.mediaType === "video" && payload.duration !== undefined) {
      fd.append("duration", String(Math.round(payload.duration)));
    }
  }

  return fd;
}

/* ============================================================================
 * 9 Stories REST Endpoints (Matching server/src/modules/stories/routes/story.routes.js)
 * ============================================================================ */

/** 1. GET /stories/feed */
export async function getStoryFeed(
  options?: StoryRequestOptions,
): Promise<StoryFeedGroup[]> {
  const res = await api.get("/stories/feed", buildConfig(options));
  const rawList = unwrapData<Record<string, unknown>[]>(res.data);
  if (!Array.isArray(rawList)) return [];
  return rawList.map((g) => {
    const storiesRaw = Array.isArray(g.stories) ? g.stories : [];
    const stories = storiesRaw.map(normalizeStoryItem);
    const hasUnseen =
      typeof g.hasUnseen === "boolean"
        ? g.hasUnseen
        : !g.isSelf && stories.some((s) => !s.hasViewed);
    return {
      user: normalizeStoryUser(g.user),
      isSelf: Boolean(g.isSelf),
      stories,
      hasUnseen,
      latestStoryAt:
        typeof g.latestStoryAt === "string"
          ? g.latestStoryAt
          : stories[stories.length - 1]?.createdAt ?? null,
    };
  });
}

/** 2. GET /stories/my */
export async function getMyStories(
  options?: StoryRequestOptions,
): Promise<StoryItem[]> {
  const res = await api.get("/stories/my", buildConfig(options));
  const rawList = unwrapData<unknown[]>(res.data);
  return Array.isArray(rawList) ? rawList.map(normalizeStoryItem) : [];
}

/** 3. GET /stories/user/{userId} */
export async function getUserStories(
  userId: string,
  options?: StoryRequestOptions,
): Promise<StoryItem[]> {
  const uid = requirePathId(userId, "userId");
  const res = await api.get(`/stories/user/${uid}`, buildConfig(options));
  const rawList = unwrapData<unknown[]>(res.data);
  return Array.isArray(rawList) ? rawList.map(normalizeStoryItem) : [];
}

/** 4. POST /stories */
export async function createStory(
  payload: CreateStoryPayload | FormData,
  options?: StoryRequestOptions,
): Promise<StoryItem> {
  const body =
    typeof FormData !== "undefined" && payload instanceof FormData
      ? payload
      : buildCreateStoryFormData(payload as CreateStoryPayload);

  const res = await api.post(
    "/stories",
    body,
    buildConfig(options, {
      headers: { "Content-Type": "multipart/form-data" },
      ...(options?.timeout === undefined ? { timeout: 120_000 } : {}),
    }),
  );
  return normalizeStoryItem(unwrapData<Record<string, unknown>>(res.data));
}

/** 5. POST /stories/{storyId}/view */
export async function recordStoryView(
  storyId: string,
  options?: StoryRequestOptions,
): Promise<StoryViewResponse> {
  const sid = requireStoryId(storyId);
  const res = await api.post(
    `/stories/${sid}/view`,
    undefined,
    buildConfig(options),
  );
  const data = unwrapData<StoryViewResponse>(res.data);
  return {
    success: Boolean(data?.success ?? true),
    alreadyViewed: data?.alreadyViewed,
    isOwner: data?.isOwner,
    viewCount: Number(data?.viewCount ?? 0),
    uniqueViewers: Number(data?.uniqueViewers ?? data?.viewCount ?? 0),
  };
}

/** 6. POST /stories/{storyId}/react */
export async function reactToStory(
  storyId: string,
  emoji: string,
  options?: StoryRequestOptions,
): Promise<StoryReactResponse> {
  const sid = requireStoryId(storyId);
  const cleanEmoji = String(emoji || "").trim();
  if (!cleanEmoji) {
    throw new MessagesApiError({
      code: "BAD_REQUEST",
      message: "Reaction emoji is required.",
      status: 400,
    });
  }
  const res = await api.post(
    `/stories/${sid}/react`,
    { emoji: cleanEmoji },
    buildConfig(options),
  );
  return unwrapData<StoryReactResponse>(res.data);
}

/** 7. POST /stories/{storyId}/reply */
export async function replyToStory(
  storyId: string,
  text: string,
  options?: StoryRequestOptions,
): Promise<StoryReplyResponse> {
  const sid = requireStoryId(storyId);
  const cleanText = String(text || "").trim();
  if (!cleanText) {
    throw new MessagesApiError({
      code: "BAD_REQUEST",
      message: "Reply message cannot be empty.",
      status: 400,
    });
  }
  const res = await api.post(
    `/stories/${sid}/reply`,
    { text: cleanText },
    buildConfig(options),
  );
  return unwrapData<StoryReplyResponse>(res.data);
}

/** 8. GET /stories/{storyId}/viewers */
export async function getStoryViewers(
  storyId: string,
  params?: { page?: number; limit?: number },
  options?: StoryRequestOptions,
): Promise<StoryViewersResponse> {
  const sid = requireStoryId(storyId);
  const page = params?.page ?? 1;
  const limit = params?.limit ?? 50;
  const res = await api.get(
    `/stories/${sid}/viewers`,
    buildConfig(options, { params: { page, limit } }),
  );
  const data = unwrapData<StoryViewersResponse>(res.data);
  const viewersRaw = Array.isArray(data?.viewers) ? data.viewers : [];
  return {
    storyId: String(data?.storyId || storyId),
    totalViews: Number(data?.totalViews ?? 0),
    uniqueViewers: Number(data?.uniqueViewers ?? data?.totalViews ?? 0),
    page: Number(data?.page ?? page),
    limit: Number(data?.limit ?? limit),
    hasMore: Boolean(data?.hasMore),
    viewers: viewersRaw.map((v) => ({
      user: normalizeStoryUser(v.user),
      viewedAt: String(v.viewedAt || ""),
      reaction: v.reaction ?? null,
      reactedAt: v.reactedAt ?? null,
    })),
  };
}

/** 9. DELETE /stories/{storyId} */
export async function deleteStory(
  storyId: string,
  options?: StoryRequestOptions,
): Promise<DeleteStoryResponse> {
  const sid = requireStoryId(storyId);
  const res = await api.delete(`/stories/${sid}`, buildConfig(options));
  return unwrapData<DeleteStoryResponse>(res.data);
}

export const storiesApi = {
  getStoryFeed,
  getMyStories,
  getUserStories,
  createStory,
  recordStoryView,
  reactToStory,
  replyToStory,
  getStoryViewers,
  deleteStory,
};

export default storiesApi;
