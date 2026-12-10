import { api, BASE_URL } from "./client";

export type Sticker = {
  _id?: string;
  id?: string;
  stickerId?: string;
  packId?: string;
  packName?: string;
  name?: string;
  url?: string;
  thumbnailUrl?: string;
  altText?: string;
  format?: "png" | "webp" | "gif" | "svg" | string;
  isAnimated?: boolean;
  keywords?: string[];
  usageCount?: number;
  favoriteCount?: number;
};

export type StickerPack = {
  _id?: string;
  id?: string;
  name?: string;
  slug?: string;
  description?: string;
  coverUrl?: string;
  creatorName?: string;
  category?: string;
  tags?: string[];
  isAnimated?: boolean;
  isPremium?: boolean;
  coinPrice?: number;
  stickersCount?: number;
  installedCount?: number;
  usageCount?: number;
  isInstalled?: boolean;
  isOwned?: boolean;
  isFeatured?: boolean;
  isTrending?: boolean;
  status?: "draft" | "pending" | "published" | "rejected" | "disabled" | string;
  rejectionReason?: string;
  stickers?: Sticker[];
  previewStickers?: Sticker[];
};

export type StickerCategory = {
  _id?: string;
  id?: string;
  slug?: string;
  name?: string;
  description?: string;
  count?: number;
  packCount?: number;
  packsCount?: number;
  publishedPacksCount?: number;
  icon?: string;
  previews?: string[];
};

export type StickerPagination = {
  hasMore: boolean;
  page: number;
  limit?: number;
  total: number;
  pages?: number;
  totalPages?: number;
};

export type StickerPurchaseResult = {
  purchased: boolean;
  newBalance?: number;
  alreadyOwned?: boolean;
};

export type UploadableStickerFile = {
  uri: string;
  name: string;
  type: string;
  size?: number;
};

type StickerResponse<T> = { data?: { data?: T; message?: string } };
type PackQuery = Record<string, string | number | undefined>;

const SERVER_ORIGIN =
  typeof BASE_URL === "string" ? BASE_URL.replace(/\/api\/v1\/?$/, "") : "";
const MAX_UPLOAD_FILES = 30;
const MAX_STICKER_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);
const ALLOWED_EXT_RE = /\.(png|webp|gif|svg)$/i;

const LOCALHOST_URL_RE =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(\/.*)?$/i;

export const resolveStickerUrl = (
  value?: string | null,
  serverOrigin: string = SERVER_ORIGIN,
): string => {
  if (typeof value !== "string" || !value.trim()) return "";
  const uri = value.trim();
  if (/^(file:|content:|data:)/i.test(uri)) return uri;

  const localhostMatch = uri.match(LOCALHOST_URL_RE);
  if (localhostMatch && serverOrigin) {
    const cleanPath = localhostMatch[1] || "/";
    return `${serverOrigin}${cleanPath.startsWith("/") ? "" : "/"}${cleanPath}`;
  }

  if (/^https?:\/\//i.test(uri)) return uri;
  const cleanPath = uri.startsWith("/") ? uri : `/${uri}`;
  const normalizedPath = cleanPath.startsWith("/public/assets/")
    ? cleanPath.replace(/^\/public/, "")
    : cleanPath;
  return `${serverOrigin}${normalizedPath}`;
};

function appendFormatFallbacks(uri: string, out: string[]): void {
  if (!uri || /^(file:|content:|data:)/i.test(uri)) return;
  if (/\.webp(\?.*)?$/i.test(uri)) {
    out.push(uri.replace(/\.webp(\?.*)?$/i, ".png$1"));
  } else if (/\.gif(\?.*)?$/i.test(uri)) {
    out.push(uri.replace(/\.gif(\?.*)?$/i, ".webp$1"));
  }
}

export const getStickerImageCandidates = (
  primaryUrl?: string | null,
  fallbackUrl?: string | null,
  serverOrigin: string = SERVER_ORIGIN,
): string[] => {
  const candidates: string[] = [];
  const primary = resolveStickerUrl(primaryUrl, serverOrigin);
  const secondary = resolveStickerUrl(fallbackUrl, serverOrigin);

  if (primary) {
    candidates.push(primary);
    appendFormatFallbacks(primary, candidates);
  }
  if (secondary && secondary !== primary) {
    candidates.push(secondary);
    appendFormatFallbacks(secondary, candidates);
  }

  return Array.from(new Set(candidates.filter(Boolean)));
};

export const getStickerId = (
  item?: Pick<Sticker, "_id" | "id" | "stickerId"> | null,
): string => {
  if (!item) return "";
  return String(item._id || item.id || item.stickerId || "");
};

export const getPackId = (
  pack?: Pick<StickerPack, "_id" | "id"> | null,
): string => {
  if (!pack) return "";
  return String(pack._id || pack.id || "");
};

export function validateStickerFiles(files: UploadableStickerFile[]): void {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("Select at least one sticker image to upload.");
  }
  if (files.length > MAX_UPLOAD_FILES) {
    throw new Error(`You can upload up to ${MAX_UPLOAD_FILES} stickers at a time.`);
  }
  for (const file of files) {
    if (!file || typeof file.uri !== "string" || !file.uri.trim()) {
      throw new Error("One of the selected sticker files is invalid.");
    }
    const mime = String(file.type || "").toLowerCase().trim();
    const name = String(file.name || file.uri || "").trim();
    if (!ALLOWED_MIME_TYPES.has(mime) && !ALLOWED_EXT_RE.test(name)) {
      throw new Error(
        `Unsupported sticker format${name ? ` (${name})` : ""}. Use PNG, WebP, GIF, or SVG.`,
      );
    }
    if (
      typeof file.size === "number" &&
      Number.isFinite(file.size) &&
      file.size > MAX_STICKER_FILE_BYTES
    ) {
      throw new Error(
        `Sticker "${name || "file"}" exceeds the 5 MB file size limit.`,
      );
    }
  }
}

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const responseData = <T>(response: StickerResponse<T>): T => {
  if (response?.data?.data == null) {
    throw new Error("The stickers service returned an empty response.");
  }
  return response.data.data;
};

const requireArray = <T>(value: unknown, label: string): T[] => {
  if (!Array.isArray(value)) {
    throw new Error(`The stickers service returned an invalid ${label}.`);
  }
  return value as T[];
};

const requireObject = <T>(value: unknown, label: string): T => {
  if (!object(value)) {
    throw new Error(`The stickers service returned an invalid ${label}.`);
  }
  return value as T;
};

const requireId = (id: string, label: string): string => {
  const trimmed = typeof id === "string" ? id.trim() : "";
  if (!trimmed) {
    throw new Error(`A valid ${label} is required.`);
  }
  return trimmed;
};

export const normalizeStickerApiError = (error: unknown): never => {
  const candidate = error as {
    isAxiosError?: boolean;
    response?: { status?: number; data?: { message?: unknown } };
    code?: string;
    message?: string;
  };
  if (
    candidate?.code === "ERR_CANCELED" ||
    candidate?.code === "CanceledError"
  ) {
    throw error;
  }
  if (
    error instanceof Error &&
    !candidate?.isAxiosError &&
    !candidate?.response
  ) {
    throw error;
  }

  const status = candidate?.response?.status;
  const serverMessage =
    typeof candidate?.response?.data?.message === "string" &&
    candidate.response.data.message.trim()
      ? candidate.response.data.message.trim()
      : null;

  if (status === 400) {
    throw new Error(
      serverMessage || "This sticker request could not be completed.",
    );
  }
  if (status === 401) {
    throw new Error("Please sign in again to access stickers.");
  }
  if (status === 403) {
    throw new Error(
      serverMessage || "You do not have permission for this sticker action.",
    );
  }
  if (status === 404) {
    throw new Error(
      serverMessage || "This sticker pack or sticker could not be found.",
    );
  }
  if (status === 422) {
    throw new Error(
      serverMessage || "The sticker request contained invalid data.",
    );
  }
  if (status === 429) {
    throw new Error(
      serverMessage || "Too many sticker requests. Please wait and try again.",
    );
  }
  if (typeof status === "number" && status >= 500) {
    throw new Error(
      "Sticker service is temporarily unavailable. Please try again.",
    );
  }
  if (!candidate?.response) {
    throw new Error(
      "Unable to connect. Check your internet connection and try again.",
    );
  }
  throw new Error(
    serverMessage || "Sticker request failed. Please try again.",
  );
};

export const stickersApi = {
  async discover(signal?: AbortSignal) {
    try {
      const data = requireObject<{
        featured: StickerPack[];
        trending: StickerPack[];
        popular: StickerPack[];
        newest: StickerPack[];
      }>(
        responseData(await api.get("/stickers/discover", { signal })),
        "discover feed",
      );
      return {
        featured: requireArray<StickerPack>(data.featured, "featured packs"),
        trending: requireArray<StickerPack>(data.trending, "trending packs"),
        popular: requireArray<StickerPack>(data.popular, "popular packs"),
        newest: requireArray<StickerPack>(data.newest, "new packs"),
      };
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async packs(params: PackQuery = {}, signal?: AbortSignal) {
    try {
      const data = requireObject<{
        packs: StickerPack[];
        pagination: StickerPagination;
      }>(
        responseData(await api.get("/stickers/packs", { params, signal })),
        "pack list",
      );
      const pagination = requireObject<StickerPagination>(
        data.pagination,
        "pack pagination",
      );
      if (
        typeof pagination.hasMore !== "boolean" ||
        typeof pagination.page !== "number" ||
        typeof pagination.total !== "number"
      ) {
        throw new Error(
          "The stickers service returned invalid pack pagination.",
        );
      }
      return {
        packs: requireArray<StickerPack>(data.packs, "pack list"),
        pagination,
      };
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async categories(signal?: AbortSignal) {
    try {
      return requireArray<StickerCategory>(
        responseData(await api.get("/stickers/categories", { signal })),
        "categories",
      );
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async details(id: string, signal?: AbortSignal) {
    try {
      const cleanId = requireId(id, "sticker pack ID");
      return requireObject<StickerPack>(
        responseData(
          await api.get(`/stickers/packs/${encodeURIComponent(cleanId)}`, {
            signal,
          }),
        ),
        "pack details",
      );
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async search(q: string, limit = 40, signal?: AbortSignal) {
    try {
      const data = requireObject<{ stickers: Sticker[]; packs: StickerPack[] }>(
        responseData(
          await api.get("/stickers/search", { params: { q, limit }, signal }),
        ),
        "search results",
      );
      return {
        stickers: requireArray<Sticker>(data.stickers, "search stickers"),
        packs: requireArray<StickerPack>(data.packs, "search packs"),
      };
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async library(signal?: AbortSignal) {
    try {
      return requireArray<StickerPack>(
        responseData(await api.get("/stickers/library", { signal })),
        "sticker library",
      );
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async favorites(signal?: AbortSignal) {
    try {
      return requireArray<Sticker>(
        responseData(await api.get("/stickers/favorites", { signal })),
        "favorite stickers",
      );
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async recent(signal?: AbortSignal) {
    try {
      return requireArray<Sticker>(
        responseData(await api.get("/stickers/recent", { signal })),
        "recent stickers",
      );
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async clearRecent(signal?: AbortSignal) {
    try {
      await api.delete("/stickers/recent", { signal });
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async install(id: string, signal?: AbortSignal) {
    try {
      const cleanId = requireId(id, "sticker pack ID");
      const res = await api.post(
        `/stickers/packs/${encodeURIComponent(cleanId)}/install`,
        undefined,
        { signal },
      );
      return res?.data?.data ?? res?.data ?? { installed: true };
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async uninstall(id: string, signal?: AbortSignal) {
    try {
      const cleanId = requireId(id, "sticker pack ID");
      const res = await api.delete(
        `/stickers/packs/${encodeURIComponent(cleanId)}/install`,
        { signal },
      );
      return res?.data?.data ?? res?.data ?? { uninstalled: true };
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async purchase(id: string, signal?: AbortSignal): Promise<StickerPurchaseResult> {
    try {
      const cleanId = requireId(id, "sticker pack ID");
      const res = await api.post(
        `/stickers/packs/${encodeURIComponent(cleanId)}/purchase`,
        undefined,
        { signal },
      );
      const raw = res?.data?.data;
      if (raw != null && !object(raw)) {
        throw new Error(
          "The stickers service returned an invalid purchase result.",
        );
      }
      const obj = (raw ?? {}) as Record<string, unknown>;
      return {
        purchased: typeof obj.purchased === "boolean" ? obj.purchased : true,
        newBalance:
          typeof obj.newBalance === "number" && Number.isFinite(obj.newBalance)
            ? obj.newBalance
            : undefined,
        alreadyOwned: Boolean(obj.alreadyOwned),
      };
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async toggleFavorite(id: string, signal?: AbortSignal) {
    try {
      const cleanId = requireId(id, "sticker ID");
      const result = requireObject<{
        favorited: boolean;
        isFavorited: boolean;
      }>(
        responseData(
          await api.post(
            `/stickers/${encodeURIComponent(cleanId)}/favorite`,
            undefined,
            { signal },
          ),
        ),
        "favorite result",
      );
      if (
        typeof result.favorited !== "boolean" ||
        typeof result.isFavorited !== "boolean"
      ) {
        throw new Error(
          "The stickers service returned an invalid favorite result.",
        );
      }
      return result;
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async reorder(orderedPackIds: string[], signal?: AbortSignal) {
    try {
      if (!Array.isArray(orderedPackIds) || orderedPackIds.length === 0) {
        throw new Error("A non-empty ordered list of pack IDs is required.");
      }
      await api.post("/stickers/packs/reorder", { orderedPackIds }, { signal });
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async createPack(
    payload: {
      name: string;
      description?: string;
      category?: string;
      tags?: string[] | string;
      coverUrl?: string;
      isPremium?: boolean;
      coinPrice?: number;
    },
    signal?: AbortSignal,
  ) {
    try {
      const name = typeof payload?.name === "string" ? payload.name.trim() : "";
      if (!name) {
        throw new Error("Sticker pack name is required.");
      }
      return requireObject<StickerPack>(
        responseData(
          await api.post(
            "/stickers/creators/packs",
            { ...payload, name },
            { signal },
          ),
        ),
        "created pack",
      );
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async creatorPacks(signal?: AbortSignal) {
    try {
      return requireArray<StickerPack>(
        responseData(await api.get("/stickers/creators/my-packs", { signal })),
        "creator packs",
      );
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async upload(
    packId: string,
    files: UploadableStickerFile[],
    onProgress?: (value: number) => void,
    signal?: AbortSignal,
  ) {
    try {
      const cleanId = requireId(packId, "sticker pack ID");
      validateStickerFiles(files);

      const form = new FormData();
      files.forEach((file) => form.append("files", file as unknown as Blob));
      form.append(
        "metadata",
        JSON.stringify(
          files.map((file, i) => ({
            name: file.name.replace(/\.[^.]+$/, "") || `Sticker ${i + 1}`,
          })),
        ),
      );
      return requireArray<Sticker>(
        responseData(
          await api.post(
            `/stickers/creators/packs/${encodeURIComponent(cleanId)}/stickers`,
            form,
            {
              headers: { "Content-Type": "multipart/form-data" },
              onUploadProgress: (event) => {
                if (event.total) {
                  onProgress?.(
                    Math.min(
                      100,
                      Math.max(0, Math.round((event.loaded / event.total) * 100)),
                    ),
                  );
                }
              },
              signal,
            },
          ),
        ),
        "uploaded stickers",
      );
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },

  async submit(packId: string, signal?: AbortSignal) {
    try {
      const cleanId = requireId(packId, "sticker pack ID");
      return requireObject<StickerPack>(
        responseData(
          await api.post(
            `/stickers/creators/packs/${encodeURIComponent(cleanId)}/submit`,
            undefined,
            { signal },
          ),
        ),
        "submitted pack",
      );
    } catch (error) {
      return normalizeStickerApiError(error);
    }
  },
};
