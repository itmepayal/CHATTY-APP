import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../lib/api/client";
import { stickersApi, type Sticker, type StickerCategory, type StickerPack } from "../lib/api/stickers.api";

export type StickerDiscover = {
  featured: StickerPack[];
  trending: StickerPack[];
  popular: StickerPack[];
  newest: StickerPack[];
};

const isCanceled = (error: unknown) =>
  Boolean(error && typeof error === "object" && (error as { code?: string }).code === "ERR_CANCELED");

const stickerErrorMessage = (error: unknown) => {
  const status = error && typeof error === "object"
    ? (error as { response?: { status?: number } }).response?.status
    : undefined;
  if (status === 401) return "Please sign in again to use stickers.";
  if (status === 403) return "You don't have access to this sticker action.";
  if (status === 404) return "This sticker pack is no longer available.";
  if (typeof status === "number" && status >= 500) return "Sticker service is temporarily unavailable.";
  return getErrorMessage(error);
};

export function useStickers() {
  const [discover, setDiscover] = useState<StickerDiscover>({ featured: [], trending: [], popular: [], newest: [] });
  const [packs, setPacks] = useState<StickerPack[]>([]);
  const [categories, setCategories] = useState<StickerCategory[]>([]);
  const [library, setLibrary] = useState<StickerPack[]>([]);
  const [favorites, setFavorites] = useState<Sticker[]>([]);
  const [recent, setRecent] = useState<Sticker[]>([]);
  const [creatorPacks, setCreatorPacks] = useState<StickerPack[]>([]);
  const [searchStickers, setSearchStickers] = useState<Sticker[]>([]);
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const mounted = useRef(true);
  const requests = useRef(new Map<string, AbortController>());
  const latestPackRequest = useRef(0);
  const hasSearched = useRef(false);

  const cancelRequest = useCallback((key: string) => {
    const controller = requests.current.get(key);
    if (!controller) return;
    requests.current.delete(key);
    controller.abort();
    if (mounted.current) setLoading((current) => ({ ...current, [key]: false }));
  }, []);

  useEffect(() => {
    mounted.current = true;
    const activeRequests = requests.current;
    return () => {
      mounted.current = false;
      activeRequests.forEach((controller) => controller.abort());
      activeRequests.clear();
    };
  }, []);

  const run = useCallback(async <T,>(
    key: string,
    action: (signal: AbortSignal) => Promise<T>,
    save: (value: T) => void,
  ) => {
    requests.current.get(key)?.abort();
    const controller = new AbortController();
    requests.current.set(key, controller);
    if (mounted.current) {
      setLoading((current) => ({ ...current, [key]: true }));
      setErrors((current) => ({ ...current, [key]: "" }));
    }
    try {
      const value = await action(controller.signal);
      if (mounted.current && requests.current.get(key) === controller) save(value);
      return value;
    } catch (error) {
      if (mounted.current && requests.current.get(key) === controller && !controller.signal.aborted && !isCanceled(error)) {
        setErrors((current) => ({ ...current, [key]: stickerErrorMessage(error) }));
      }
      throw error;
    } finally {
      if (requests.current.get(key) === controller) {
        requests.current.delete(key);
        if (mounted.current) setLoading((current) => ({ ...current, [key]: false }));
      }
    }
  }, []);

  const loadDiscover = useCallback(() => run(
    "discover",
    (signal) => stickersApi.discover(signal),
    setDiscover,
  ), [run]);

  const loadPacks = useCallback((params: Record<string, string | number | undefined> = {}) => {
    const id = ++latestPackRequest.current;
    cancelRequest("search");
    return run("packs", (signal) => stickersApi.packs(params, signal), (value) => {
      if (id === latestPackRequest.current) setPacks(value.packs);
    });
  }, [cancelRequest, run]);

  const loadLibrary = useCallback(() => run("library", (signal) => stickersApi.library(signal), setLibrary), [run]);
  const loadFavorites = useCallback(() => run("favorites", (signal) => stickersApi.favorites(signal), setFavorites), [run]);
  const loadRecent = useCallback(() => run("recent", (signal) => stickersApi.recent(signal), setRecent), [run]);
  const loadCategories = useCallback(() => run("categories", (signal) => stickersApi.categories(signal), setCategories), [run]);
  const loadCreatorPacks = useCallback(() => run("creator", (signal) => stickersApi.creatorPacks(signal), setCreatorPacks), [run]);

  const search = useCallback((term: string) => {
    const id = ++latestPackRequest.current;
    cancelRequest("packs");
    return run("search", (signal) => stickersApi.search(term, 40, signal), (value) => {
      if (id === latestPackRequest.current) {
        setPacks(value.packs);
        setSearchStickers(value.stickers);
      }
    });
  }, [cancelRequest, run]);

  const refresh = useCallback(() => Promise.allSettled([
    loadDiscover(),
    loadPacks({ limit: 30 }),
    loadCategories(),
    loadLibrary(),
    loadFavorites(),
    loadRecent(),
  ]), [loadDiscover, loadPacks, loadCategories, loadLibrary, loadFavorites, loadRecent]);

  const toggleFavorite = useCallback(async (sticker: Sticker) => {
    const id = String(sticker._id || sticker.id || sticker.stickerId || "");
    if (!id) return;
    const wasFavorite = favorites.some((item) => String(item._id || item.id || item.stickerId) === id);
    if (mounted.current) {
      setFavorites((current) => wasFavorite
        ? current.filter((item) => String(item._id || item.id || item.stickerId) !== id)
        : [sticker, ...current]);
    }
    try {
      const result = await stickersApi.toggleFavorite(id);
      if (Boolean(result.isFavorited ?? result.favorited) === wasFavorite) {
        throw new Error("Favorite update was not confirmed by the server.");
      }
    } catch (error) {
      if (mounted.current) {
        setFavorites((current) => wasFavorite
          ? [sticker, ...current.filter((item) => String(item._id || item.id || item.stickerId) !== id)]
          : current.filter((item) => String(item._id || item.id || item.stickerId) !== id));
      }
      throw error;
    }
  }, [favorites]);

  const clearRecent = useCallback(async () => {
    await stickersApi.clearRecent();
    if (mounted.current) setRecent([]);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (!term && !hasSearched.current) {
      return () => {
        cancelRequest("search");
        cancelRequest("packs");
      };
    }

    hasSearched.current = Boolean(term);
    const timer = setTimeout(() => {
      if (term) void search(term).catch(() => {});
      else void loadPacks({ limit: 30 }).catch(() => {});
    }, 300);
    return () => {
      clearTimeout(timer);
      cancelRequest("search");
      cancelRequest("packs");
    };
  }, [query, search, loadPacks, cancelRequest]);

  return {
    discover,
    packs,
    categories,
    library,
    favorites,
    recent,
    creatorPacks,
    searchStickers,
    loading,
    errors,
    query,
    setQuery,
    loadDiscover,
    loadPacks,
    loadLibrary,
    loadFavorites,
    loadRecent,
    loadCategories,
    loadCreatorPacks,
    search,
    refresh,
    toggleFavorite,
    clearRecent,
    run,
    setLibrary,
    setCreatorPacks,
  };
}
