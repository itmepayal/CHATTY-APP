import { useSyncExternalStore } from "react";
import { giftsApi } from "../api/gifts.api";
import {
  getPackId,
  getStickerId,
  stickersApi,
  type Sticker,
  type StickerCategory,
  type StickerPack,
  type StickerPagination,
} from "../api/stickers.api";
import { notificationSocket } from "../realtime/notificationSocket";

export type StickerDiscover = {
  featured: StickerPack[];
  trending: StickerPack[];
  popular: StickerPack[];
  newest: StickerPack[];
};

export type StickersStoreState = {
  discover: StickerDiscover;
  packs: StickerPack[];
  pagination: StickerPagination;
  categories: StickerCategory[];
  library: StickerPack[];
  favorites: Sticker[];
  recent: Sticker[];
  creatorPacks: StickerPack[];
  walletBalance: number | null;
  walletLoading: boolean;
  busyPackIds: Record<string, boolean>;
  initialized: boolean;
  initialLoading: boolean;
  revalidating: boolean;
  error: string;
  lastFetchedAt: number | null;
};

const STALE_TTL_MS = 30_000;

const EMPTY_DISCOVER: StickerDiscover = {
  featured: [],
  trending: [],
  popular: [],
  newest: [],
};

const EMPTY_PAGINATION: StickerPagination = {
  hasMore: false,
  page: 1,
  limit: 24,
  total: 0,
  totalPages: 1,
};

const initialState = (): StickersStoreState => ({
  discover: { ...EMPTY_DISCOVER },
  packs: [],
  pagination: { ...EMPTY_PAGINATION },
  categories: [],
  library: [],
  favorites: [],
  recent: [],
  creatorPacks: [],
  walletBalance: null,
  walletLoading: false,
  busyPackIds: {},
  initialized: false,
  initialLoading: false,
  revalidating: false,
  error: "",
  lastFetchedAt: null,
});

let state: StickersStoreState = initialState();
let storeEpoch = 0;
let basePromise: Promise<void> | null = null;
let socketUnsub: (() => void) | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of listeners) listener();
};

const setState = (
  updater:
    | Partial<StickersStoreState>
    | ((prev: StickersStoreState) => StickersStoreState),
) => {
  state =
    typeof updater === "function" ? updater(state) : { ...state, ...updater };
  emit();
};

const mapPackListFlag = (
  list: StickerPack[],
  packId: string,
  patch: Partial<StickerPack>,
) =>
  list.map((item) =>
    getPackId(item) === packId ? { ...item, ...patch } : item,
  );

const updatePackFlags = (packId: string, patch: Partial<StickerPack>) => {
  setState((prev) => ({
    ...prev,
    discover: {
      featured: mapPackListFlag(prev.discover.featured, packId, patch),
      trending: mapPackListFlag(prev.discover.trending, packId, patch),
      popular: mapPackListFlag(prev.discover.popular, packId, patch),
      newest: mapPackListFlag(prev.discover.newest, packId, patch),
    },
    packs: mapPackListFlag(prev.packs, packId, patch),
  }));
};

const setPackBusy = (packId: string, busy: boolean) => {
  setState((prev) => {
    const nextBusy = { ...prev.busyPackIds };
    if (busy) nextBusy[packId] = true;
    else delete nextBusy[packId];
    return { ...prev, busyPackIds: nextBusy };
  });
};

export const stickersStore = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  startRealtime() {
    if (socketUnsub || typeof notificationSocket?.subscribe !== "function") {
      return;
    }
    socketUnsub = notificationSocket.subscribe({
      onGiftWalletUpdated: (payload) => {
        if (
          typeof payload?.balance === "number" &&
          Number.isFinite(payload.balance)
        ) {
          setState({ walletBalance: payload.balance });
        }
      },
      onStickerPackPublished: () => {
        void stickersStore.loadDiscover().catch(() => {});
        void stickersStore.loadCategories().catch(() => {});
      },
      onStickerPackDisabled: ({ packId }) => {
        if (!packId) return;
        setState((prev) => ({
          ...prev,
          library: prev.library.filter((p) => getPackId(p) !== packId),
          packs: prev.packs.filter((p) => getPackId(p) !== packId),
          discover: {
            featured: prev.discover.featured.filter(
              (p) => getPackId(p) !== packId,
            ),
            trending: prev.discover.trending.filter(
              (p) => getPackId(p) !== packId,
            ),
            popular: prev.discover.popular.filter(
              (p) => getPackId(p) !== packId,
            ),
            newest: prev.discover.newest.filter(
              (p) => getPackId(p) !== packId,
            ),
          },
        }));
      },
    });
  },

  reset() {
    storeEpoch += 1;
    basePromise = null;
    if (socketUnsub) {
      socketUnsub();
      socketUnsub = null;
    }
    state = initialState();
    emit();
  },

  hasCachedMarketplace(): boolean {
    return (
      state.lastFetchedAt !== null &&
      (state.packs.length > 0 ||
        state.categories.length > 0 ||
        state.discover.featured.length > 0 ||
        state.library.length > 0)
    );
  },

  /**
   * Automatically loads initial marketplace + library data (showing skeletons only
   * when no cached data exists) and silently revalidates stale cache on return.
   */
  async ensureMarketplaceLoaded(opts?: {
    force?: boolean;
    packParams?: Record<string, string | number | undefined>;
  }): Promise<void> {
    const hasCache = stickersStore.hasCachedMarketplace();
    const isFresh =
      hasCache &&
      state.lastFetchedAt !== null &&
      Date.now() - state.lastFetchedAt < STALE_TTL_MS;

    if (!opts?.force && isFresh) {
      return;
    }
    if (basePromise && !opts?.force) {
      return basePromise;
    }

    const epoch = storeEpoch;
    setState({
      initialLoading: !hasCache,
      revalidating: hasCache,
      error: "",
    });

    basePromise = (async () => {
      try {
        const packParams = { limit: 24, page: 1, ...(opts?.packParams || {}) };
        const results = await Promise.allSettled([
          stickersStore.loadDiscover(),
          stickersStore.loadPacks(packParams),
          stickersStore.loadCategories(),
          stickersStore.loadLibrary(),
          stickersStore.loadFavorites(),
          stickersStore.loadRecent(),
          stickersStore.loadWallet(),
          stickersStore.loadCreatorPacks(),
        ]);
        if (epoch !== storeEpoch) return;

        const [discoverRes, packsRes] = results;
        if (
          discoverRes.status === "rejected" &&
          packsRes.status === "rejected"
        ) {
          const reason = packsRes.reason || discoverRes.reason;
          const msg =
            (reason as { response?: { data?: { message?: string } }; message?: string })
              ?.response?.data?.message ||
            (reason as { message?: string })?.message ||
            "Could not load Sticker Marketplace. Check your connection and try again.";
          setState({
            initialLoading: false,
            revalidating: false,
            error: msg,
          });
          return;
        }

        setState({
          initialLoading: false,
          revalidating: false,
          error: "",
          lastFetchedAt: Date.now(),
        });
      } finally {
        basePromise = null;
      }
    })();

    return basePromise;
  },

  setDiscover(discover: StickerDiscover) {
    setState({ discover, initialized: true });
  },

  setPacks(
    packs: StickerPack[],
    pagination?: StickerPagination,
    append = false,
  ) {
    setState((prev) => {
      if (!append) {
        return {
          ...prev,
          packs,
          pagination: pagination ?? prev.pagination,
          initialized: true,
        };
      }
      const seen = new Set(prev.packs.map((item) => getPackId(item)));
      const merged = [...prev.packs];
      for (const item of packs) {
        const id = getPackId(item);
        if (!id || !seen.has(id)) {
          if (id) seen.add(id);
          merged.push(item);
        }
      }
      return {
        ...prev,
        packs: merged,
        pagination: pagination ?? prev.pagination,
        initialized: true,
      };
    });
  },

  setCategories(categories: StickerCategory[]) {
    setState({ categories, initialized: true });
  },

  setLibrary(library: StickerPack[]) {
    setState({ library, initialized: true });
  },

  setFavorites(favorites: Sticker[]) {
    setState({ favorites, initialized: true });
  },

  setRecent(recent: Sticker[]) {
    setState({ recent, initialized: true });
  },

  setCreatorPacks(creatorPacks: StickerPack[]) {
    setState({ creatorPacks, initialized: true });
  },

  setWalletBalance(walletBalance: number | null) {
    setState({ walletBalance });
  },

  async loadDiscover(signal?: AbortSignal) {
    const epoch = storeEpoch;
    const discover = await stickersApi.discover(signal);
    if (epoch !== storeEpoch) return discover;
    setState({ discover, initialized: true });
    return discover;
  },

  async loadPacks(
    params: Record<string, string | number | undefined> = {},
    signal?: AbortSignal,
    options: { append?: boolean } = {},
  ) {
    const epoch = storeEpoch;
    const result = await stickersApi.packs(params, signal);
    if (epoch !== storeEpoch) return result;
    stickersStore.setPacks(
      result.packs,
      result.pagination,
      Boolean(options.append),
    );
    return result;
  },

  async loadCategories(signal?: AbortSignal) {
    const epoch = storeEpoch;
    const categories = await stickersApi.categories(signal);
    if (epoch !== storeEpoch) return categories;
    setState({ categories, initialized: true });
    return categories;
  },

  async loadLibrary(signal?: AbortSignal) {
    const epoch = storeEpoch;
    const library = await stickersApi.library(signal);
    if (epoch !== storeEpoch) return library;
    setState({ library, initialized: true });
    return library;
  },

  async loadFavorites(signal?: AbortSignal) {
    const epoch = storeEpoch;
    const favorites = await stickersApi.favorites(signal);
    if (epoch !== storeEpoch) return favorites;
    setState({ favorites, initialized: true });
    return favorites;
  },

  async loadRecent(signal?: AbortSignal) {
    const epoch = storeEpoch;
    const recent = await stickersApi.recent(signal);
    if (epoch !== storeEpoch) return recent;
    setState({ recent, initialized: true });
    return recent;
  },

  async loadCreatorPacks(signal?: AbortSignal) {
    const epoch = storeEpoch;
    const creatorPacks = await stickersApi.creatorPacks(signal);
    if (epoch !== storeEpoch) return creatorPacks;
    setState({ creatorPacks, initialized: true });
    return creatorPacks;
  },

  async loadWallet() {
    const epoch = storeEpoch;
    setState({ walletLoading: true });
    try {
      const wallet = await giftsApi.wallet();
      if (epoch !== storeEpoch) return state.walletBalance;
      const balance =
        typeof wallet?.balance === "number" && Number.isFinite(wallet.balance)
          ? wallet.balance
          : 0;
      setState({ walletBalance: balance, walletLoading: false });
      return balance;
    } catch {
      if (epoch === storeEpoch) setState({ walletLoading: false });
      return state.walletBalance;
    }
  },

  async installPack(packOrId: StickerPack | string) {
    const packId =
      typeof packOrId === "string" ? packOrId : getPackId(packOrId);
    if (!packId) throw new Error("A valid sticker pack ID is required.");
    if (state.busyPackIds[packId]) return;
    const epoch = storeEpoch;
    setPackBusy(packId, true);
    try {
      await stickersApi.install(packId);
      if (epoch !== storeEpoch) return;
      updatePackFlags(packId, { isInstalled: true });
      await stickersStore.loadLibrary().catch(() => {
        if (epoch !== storeEpoch || typeof packOrId === "string") return;
        setState((prev) => ({
          ...prev,
          library: prev.library.some((item) => getPackId(item) === packId)
            ? prev.library
            : [{ ...packOrId, isInstalled: true }, ...prev.library],
        }));
      });
    } finally {
      if (epoch === storeEpoch) setPackBusy(packId, false);
    }
  },

  async uninstallPack(packId: string) {
    if (!packId) throw new Error("A valid sticker pack ID is required.");
    if (state.busyPackIds[packId]) return;
    const epoch = storeEpoch;
    setPackBusy(packId, true);
    try {
      await stickersApi.uninstall(packId);
      if (epoch !== storeEpoch) return;
      updatePackFlags(packId, { isInstalled: false });
      setState((prev) => ({
        ...prev,
        library: prev.library.filter((item) => getPackId(item) !== packId),
      }));
    } finally {
      if (epoch === storeEpoch) setPackBusy(packId, false);
    }
  },

  async purchasePack(packOrId: StickerPack | string) {
    const packId =
      typeof packOrId === "string" ? packOrId : getPackId(packOrId);
    if (!packId) throw new Error("A valid sticker pack ID is required.");
    if (state.busyPackIds[packId]) return null;
    const epoch = storeEpoch;
    setPackBusy(packId, true);
    try {
      const result = await stickersApi.purchase(packId);
      if (epoch !== storeEpoch) return result;
      if (typeof result.newBalance === "number") {
        setState({ walletBalance: result.newBalance });
      } else {
        void stickersStore.loadWallet();
      }
      updatePackFlags(packId, { isInstalled: true, isOwned: true });
      await stickersStore.loadLibrary().catch(() => {});
      return result;
    } finally {
      if (epoch === storeEpoch) setPackBusy(packId, false);
    }
  },

  async toggleFavorite(sticker: Sticker) {
    const id = getStickerId(sticker);
    if (!id) return false;
    const epoch = storeEpoch;
    const wasFavorite = state.favorites.some((item) => getStickerId(item) === id);
    const optimisticList = wasFavorite
      ? state.favorites.filter((item) => getStickerId(item) !== id)
      : [sticker, ...state.favorites.filter((item) => getStickerId(item) !== id)];
    setState({ favorites: optimisticList });
    try {
      const result = await stickersApi.toggleFavorite(id);
      if (epoch !== storeEpoch) return Boolean(result.isFavorited ?? result.favorited);
      const nextFav = Boolean(result.isFavorited ?? result.favorited);
      if (nextFav === wasFavorite) {
        throw new Error("Favorite update was not confirmed by the server.");
      }
      return nextFav;
    } catch (error) {
      if (epoch === storeEpoch) {
        setState((prev) => ({
          ...prev,
          favorites: wasFavorite
            ? [sticker, ...prev.favorites.filter((item) => getStickerId(item) !== id)]
            : prev.favorites.filter((item) => getStickerId(item) !== id),
        }));
      }
      throw error;
    }
  },

  async reorderPacks(orderedPackIds: string[]) {
    if (!orderedPackIds.length) return;
    const epoch = storeEpoch;
    const previousLibrary = state.library;
    const byId = new Map(previousLibrary.map((pack) => [getPackId(pack), pack]));
    const reordered: StickerPack[] = [];
    for (const id of orderedPackIds) {
      const match = byId.get(id);
      if (match) {
        reordered.push(match);
        byId.delete(id);
      }
    }
    for (const rest of byId.values()) reordered.push(rest);
    setState({ library: reordered });
    try {
      await stickersApi.reorder(orderedPackIds);
    } catch (error) {
      if (epoch === storeEpoch) {
        setState({ library: previousLibrary });
      }
      throw error;
    }
  },

  async clearRecent() {
    const epoch = storeEpoch;
    await stickersApi.clearRecent();
    if (epoch === storeEpoch) setState({ recent: [] });
  },

  recordLocalStickerUsage(sticker: Sticker) {
    const id = getStickerId(sticker);
    if (!id) return;
    setState((prev) => ({
      ...prev,
      recent: [
        sticker,
        ...prev.recent.filter((item) => getStickerId(item) !== id),
      ].slice(0, 40),
    }));
  },
};

export function useStickersStore() {
  return useSyncExternalStore(
    stickersStore.subscribe,
    stickersStore.getState,
    stickersStore.getState,
  );
}
