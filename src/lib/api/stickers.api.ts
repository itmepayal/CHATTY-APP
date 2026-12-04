import { api } from "./client";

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
  isPremium?: boolean;
  coinPrice?: number;
  stickersCount?: number;
  isInstalled?: boolean;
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
  count?: number;
  packCount?: number;
  packsCount?: number;
  publishedPacksCount?: number;
  icon?: string;
  previews?: string[];
};

type StickerResponse<T> = { data?: { data?: T } };
type PackQuery = Record<string, string | number | undefined>;

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const responseData = <T>(response: StickerResponse<T>): T => {
  if (response?.data?.data == null) {
    throw new Error("The stickers service returned an empty response.");
  }
  return response.data.data;
};

const requireArray = <T>(value: unknown, label: string): T[] => {
  if (!Array.isArray(value)) throw new Error(`The stickers service returned an invalid ${label}.`);
  return value as T[];
};

const requireObject = <T>(value: unknown, label: string): T => {
  if (!object(value)) throw new Error(`The stickers service returned an invalid ${label}.`);
  return value as T;
};

export const stickersApi = {
  async discover(signal?: AbortSignal) {
    const data = requireObject<{
      featured: StickerPack[];
      trending: StickerPack[];
      popular: StickerPack[];
      newest: StickerPack[];
    }>(responseData(await api.get("/stickers/discover", { signal })), "discover feed");
    return {
      featured: requireArray<StickerPack>(data.featured, "featured packs"),
      trending: requireArray<StickerPack>(data.trending, "trending packs"),
      popular: requireArray<StickerPack>(data.popular, "popular packs"),
      newest: requireArray<StickerPack>(data.newest, "new packs"),
    };
  },

  async packs(params: PackQuery = {}, signal?: AbortSignal) {
    const data = requireObject<{
      packs: StickerPack[];
      pagination: { hasMore: boolean; page: number; total: number };
    }>(responseData(await api.get("/stickers/packs", { params, signal })), "pack list");
    const pagination = requireObject<{ hasMore: boolean; page: number; total: number }>(data.pagination, "pack pagination");
    if (typeof pagination.hasMore !== "boolean" || typeof pagination.page !== "number" || typeof pagination.total !== "number") {
      throw new Error("The stickers service returned invalid pack pagination.");
    }
    return { packs: requireArray<StickerPack>(data.packs, "pack list"), pagination };
  },

  async categories(signal?: AbortSignal) {
    return requireArray<StickerCategory>(
      responseData(await api.get("/stickers/categories", { signal })),
      "categories",
    );
  },

  async details(id: string, signal?: AbortSignal) {
    return requireObject<StickerPack>(
      responseData(await api.get(`/stickers/packs/${encodeURIComponent(id)}`, { signal })),
      "pack details",
    );
  },

  async search(q: string, limit = 40, signal?: AbortSignal) {
    const data = requireObject<{ stickers: Sticker[]; packs: StickerPack[] }>(
      responseData(await api.get("/stickers/search", { params: { q, limit }, signal })),
      "search results",
    );
    return {
      stickers: requireArray<Sticker>(data.stickers, "search stickers"),
      packs: requireArray<StickerPack>(data.packs, "search packs"),
    };
  },

  async library(signal?: AbortSignal) {
    return requireArray<StickerPack>(
      responseData(await api.get("/stickers/library", { signal })),
      "sticker library",
    );
  },

  async favorites(signal?: AbortSignal) {
    return requireArray<Sticker>(
      responseData(await api.get("/stickers/favorites", { signal })),
      "favorite stickers",
    );
  },

  async recent(signal?: AbortSignal) {
    return requireArray<Sticker>(
      responseData(await api.get("/stickers/recent", { signal })),
      "recent stickers",
    );
  },

  async clearRecent(signal?: AbortSignal) {
    await api.delete("/stickers/recent", { signal });
  },

  async install(id: string, signal?: AbortSignal) {
    return api.post(`/stickers/packs/${encodeURIComponent(id)}/install`, undefined, { signal });
  },

  async uninstall(id: string, signal?: AbortSignal) {
    return api.delete(`/stickers/packs/${encodeURIComponent(id)}/install`, { signal });
  },

  async purchase(id: string, signal?: AbortSignal) {
    return api.post(`/stickers/packs/${encodeURIComponent(id)}/purchase`, undefined, { signal });
  },

  async toggleFavorite(id: string, signal?: AbortSignal) {
    const result = requireObject<{ favorited: boolean; isFavorited: boolean }>(
      responseData(await api.post(`/stickers/${encodeURIComponent(id)}/favorite`, undefined, { signal })),
      "favorite result",
    );
    if (typeof result.favorited !== "boolean" || typeof result.isFavorited !== "boolean") {
      throw new Error("The stickers service returned an invalid favorite result.");
    }
    return result;
  },

  async reorder(orderedPackIds: string[], signal?: AbortSignal) {
    await api.post("/stickers/packs/reorder", { orderedPackIds }, { signal });
  },

  async createPack(
    payload: { name: string; description?: string; category?: string; tags?: string[] | string; coverUrl?: string; isPremium?: boolean; coinPrice?: number },
    signal?: AbortSignal,
  ) {
    return requireObject<StickerPack>(
      responseData(await api.post("/stickers/creators/packs", payload, { signal })),
      "created pack",
    );
  },

  async creatorPacks(signal?: AbortSignal) {
    return requireArray<StickerPack>(
      responseData(await api.get("/stickers/creators/my-packs", { signal })),
      "creator packs",
    );
  },

  async upload(
    packId: string,
    files: { uri: string; name: string; type: string }[],
    onProgress?: (value: number) => void,
    signal?: AbortSignal,
  ) {
    const form = new FormData();
    files.forEach((file) => form.append("files", file as unknown as Blob));
    form.append("metadata", JSON.stringify(files.map((file, i) => ({
      name: file.name.replace(/\.[^.]+$/, "") || `Sticker ${i + 1}`,
    }))));
    return requireArray<Sticker>(
      responseData(await api.post(
        `/stickers/creators/packs/${encodeURIComponent(packId)}/stickers`,
        form,
        {
          headers: { "Content-Type": "multipart/form-data" },
          onUploadProgress: (event) => {
            if (event.total) onProgress?.(Math.round(event.loaded / event.total * 100));
          },
          signal,
        },
      )),
      "uploaded stickers",
    );
  },

  async submit(packId: string, signal?: AbortSignal) {
    return requireObject<StickerPack>(
      responseData(await api.post(
        `/stickers/creators/packs/${encodeURIComponent(packId)}/submit`,
        undefined,
        { signal },
      )),
      "submitted pack",
    );
  },
};
