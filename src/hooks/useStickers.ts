import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../lib/api/client";
import { stickersApi, type Sticker, type StickerPack } from "../lib/api/stickers.api";
import { stickersStore, useStickersStore, type StickerDiscover } from "../lib/stickers/stickersStore";

export type { StickerDiscover };

const isCanceled = (error: unknown) =>
  Boolean(
    error &&
      typeof error === "object" &&
      ((error as { code?: string }).code === "ERR_CANCELED" ||
        (error as { code?: string }).code === "CanceledError"),
  );

const stickerErrorMessage = (error: unknown) => {
  const status =
    error && typeof error === "object"
      ? (error as { response?: { status?: number } }).response?.status
      : undefined;
  if (status === 401) return "Please sign in again to use stickers.";
  if (status === 403) return "You don't have access to this sticker action.";
  if (status === 404) return "This sticker pack is no longer available.";
  if (typeof status === "number" && status >= 500) {
    return "Sticker service is temporarily unavailable.";
  }
  return getErrorMessage(error);
};

export function useStickers() {
  const store = useStickersStore();
  const [searchStickers, setSearchStickers] = useState<Sticker[]>([]);
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const mounted = useRef(true);
  const requests = useRef(new Map<string, AbortController>());
  const latestPackRequest = useRef(0);
  const hasSearched = useRef(false);
  const lastPackParams = useRef<Record<string, string | number | undefined>>({
    limit: 24,
  });

  const cancelRequest = useCallback((key: string) => {
    const controller = requests.current.get(key);
    if (!controller) return;
    requests.current.delete(key);
    controller.abort();
    if (mounted.current) {
      setLoading((current) => ({ ...current, [key]: false }));
    }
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

  const run = useCallback(
    async <T,>(
      key: string,
      action: (signal: AbortSignal) => Promise<T>,
      save?: (value: T) => void,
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
        if (mounted.current && requests.current.get(key) === controller) {
          save?.(value);
        }
        return value;
      } catch (error) {
        if (
          mounted.current &&
          requests.current.get(key) === controller &&
          !controller.signal.aborted &&
          !isCanceled(error)
        ) {
          setErrors((current) => ({
            ...current,
            [key]: stickerErrorMessage(error),
          }));
        }
        throw error;
      } finally {
        if (requests.current.get(key) === controller) {
          requests.current.delete(key);
          if (mounted.current) {
            setLoading((current) => ({ ...current, [key]: false }));
          }
        }
      }
    },
    [],
  );

  const loadDiscover = useCallback(
    () => run("discover", (signal) => stickersStore.loadDiscover(signal)),
    [run],
  );

  const loadPacks = useCallback(
    (
      params: Record<string, string | number | undefined> = {},
      options: { append?: boolean } = {},
    ) => {
      const id = ++latestPackRequest.current;
      cancelRequest("search");
      const mergedParams = { limit: 24, ...params };
      if (!options.append) {
        lastPackParams.current = mergedParams;
      }
      return run(
        options.append ? "packsMore" : "packs",
        (signal) => stickersApi.packs(mergedParams, signal),
        (value) => {
          if (id === latestPackRequest.current) {
            stickersStore.setPacks(
              value.packs,
              value.pagination,
              Boolean(options.append),
            );
            setSearchStickers([]);
          }
        },
      );
    },
    [cancelRequest, run],
  );

  const loadMorePacks = useCallback(() => {
    const { pagination } = stickersStore.getState();
    if (loading.packs || loading.packsMore || !pagination.hasMore) {
      return Promise.resolve(null);
    }
    return loadPacks(
      { ...lastPackParams.current, page: pagination.page + 1 },
      { append: true },
    );
  }, [loadPacks, loading.packs, loading.packsMore]);

  const loadLibrary = useCallback(
    () => run("library", (signal) => stickersStore.loadLibrary(signal)),
    [run],
  );
  const loadFavorites = useCallback(
    () => run("favorites", (signal) => stickersStore.loadFavorites(signal)),
    [run],
  );
  const loadRecent = useCallback(
    () => run("recent", (signal) => stickersStore.loadRecent(signal)),
    [run],
  );
  const loadCategories = useCallback(
    () => run("categories", (signal) => stickersStore.loadCategories(signal)),
    [run],
  );
  const loadCreatorPacks = useCallback(
    () => run("creator", (signal) => stickersStore.loadCreatorPacks(signal)),
    [run],
  );
  const loadWallet = useCallback(() => stickersStore.loadWallet(), []);
  const ensureMarketplaceLoaded = useCallback(
    (opts?: { force?: boolean; packParams?: Record<string, string | number | undefined> }) =>
      stickersStore.ensureMarketplaceLoaded(opts),
    [],
  );

  const search = useCallback(
    (term: string) => {
      const id = ++latestPackRequest.current;
      cancelRequest("packs");
      return run(
        "search",
        (signal) => stickersApi.search(term, 40, signal),
        (value) => {
          if (id === latestPackRequest.current) {
            stickersStore.setPacks(value.packs, {
              hasMore: false,
              page: 1,
              limit: 40,
              total: value.packs.length,
              totalPages: 1,
            });
            setSearchStickers(value.stickers);
          }
        },
      );
    },
    [cancelRequest, run],
  );

  const refresh = useCallback(
    (packParams: Record<string, string | number | undefined> = {}) =>
      Promise.allSettled([
        loadDiscover(),
        loadPacks({ ...lastPackParams.current, ...packParams, page: 1 }),
        loadCategories(),
        loadLibrary(),
        loadFavorites(),
        loadRecent(),
        loadWallet(),
      ]),
    [
      loadDiscover,
      loadPacks,
      loadCategories,
      loadLibrary,
      loadFavorites,
      loadRecent,
      loadWallet,
    ],
  );

  const toggleFavorite = useCallback(
    (sticker: Sticker) => stickersStore.toggleFavorite(sticker),
    [],
  );

  const clearRecent = useCallback(() => stickersStore.clearRecent(), []);

  const installPack = useCallback(
    (pack: StickerPack | string) => stickersStore.installPack(pack),
    [],
  );

  const uninstallPack = useCallback(
    (packId: string) => stickersStore.uninstallPack(packId),
    [],
  );

  const purchasePack = useCallback(
    (pack: StickerPack | string) => stickersStore.purchasePack(pack),
    [],
  );

  const reorderPacks = useCallback(
    (orderedIds: string[]) => stickersStore.reorderPacks(orderedIds),
    [],
  );

  const setLibrary = useCallback(
    (updater: StickerPack[] | ((prev: StickerPack[]) => StickerPack[])) => {
      const next =
        typeof updater === "function"
          ? updater(stickersStore.getState().library)
          : updater;
      stickersStore.setLibrary(next);
    },
    [],
  );

  const setCreatorPacks = useCallback(
    (updater: StickerPack[] | ((prev: StickerPack[]) => StickerPack[])) => {
      const next =
        typeof updater === "function"
          ? updater(stickersStore.getState().creatorPacks)
          : updater;
      stickersStore.setCreatorPacks(next);
    },
    [],
  );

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
      else {
        setSearchStickers([]);
        void loadPacks({ ...lastPackParams.current, page: 1 }).catch(() => {});
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      cancelRequest("search");
      cancelRequest("packs");
    };
  }, [query, search, loadPacks, cancelRequest]);

  return {
    discover: store.discover,
    packs: store.packs,
    pagination: store.pagination,
    categories: store.categories,
    library: store.library,
    favorites: store.favorites,
    recent: store.recent,
    creatorPacks: store.creatorPacks,
    walletBalance: store.walletBalance,
    walletLoading: store.walletLoading,
    busyPackIds: store.busyPackIds,
    initialLoading: store.initialLoading,
    revalidating: store.revalidating,
    storeError: store.error,
    searchStickers,
    loading,
    errors,
    query,
    setQuery,
    ensureMarketplaceLoaded,
    loadDiscover,
    loadPacks,
    loadMorePacks,
    loadLibrary,
    loadFavorites,
    loadRecent,
    loadCategories,
    loadCreatorPacks,
    loadWallet,
    search,
    refresh,
    toggleFavorite,
    clearRecent,
    installPack,
    uninstallPack,
    purchasePack,
    reorderPacks,
    run,
    setLibrary,
    setCreatorPacks,
  };
}
