import { useSyncExternalStore } from "react";
import {
  giftsApi,
  type GiftCategory,
  type GiftHistoryItem,
  type GiftRecord,
  type GiftTransaction,
} from "../api/gifts.api";
import { notificationSocket } from "../realtime/notificationSocket";

export type GiftWalletSummary = Awaited<ReturnType<typeof giftsApi.wallet>>;

export type GiftTxFilter =
  | "all"
  | "credits"
  | "debits"
  | "gift_sent"
  | "bonus"
  | "refund"
  | "refunds";

export interface GiftsStoreState {
  catalog: GiftRecord[];
  categories: GiftCategory[];
  featured: Record<string, GiftRecord[]>;
  wallet: GiftWalletSummary | null;
  favorites: GiftRecord[];
  transactions: GiftTransaction[];
  sentHistory: GiftHistoryItem[];
  receivedHistory: GiftHistoryItem[];
  page: number;
  hasMore: boolean;
  txPage: number;
  txHasMore: boolean;
  sentPage: number;
  sentHasMore: boolean;
  receivedPage: number;
  receivedHasMore: boolean;
  initialLoading: boolean;
  categoriesLoading: boolean;
  featuredLoading: boolean;
  walletLoading: boolean;
  catalogLoading: boolean;
  tabLoading: boolean;
  loadingMore: boolean;
  revalidating: boolean;
  error: string;
  lastFetchedAt: number | null;
  lastQueryKey: string;
}

const STALE_TTL_MS = 30_000;

const initialState = (): GiftsStoreState => ({
  catalog: [],
  categories: [],
  featured: {},
  wallet: null,
  favorites: [],
  transactions: [],
  sentHistory: [],
  receivedHistory: [],
  page: 1,
  hasMore: false,
  txPage: 1,
  txHasMore: false,
  sentPage: 1,
  sentHasMore: false,
  receivedPage: 1,
  receivedHasMore: false,
  initialLoading: false,
  categoriesLoading: false,
  featuredLoading: false,
  walletLoading: false,
  catalogLoading: false,
  tabLoading: false,
  loadingMore: false,
  revalidating: false,
  error: "",
  lastFetchedAt: null,
  lastQueryKey: "default||",
});

const giftKey = (gift: Pick<GiftRecord, "id" | "_id" | "slug">) =>
  String(gift.id || gift._id || gift.slug);

function extractErrorMessage(error: unknown, fallback: string): string {
  const err = error as {
    response?: { status?: number };
  };
  const status = err?.response?.status;
  if (!status) return "Unable to connect. Check your internet connection and try again.";
  if (status === 401 || status === 403) return "Please sign in again to continue.";
  if (status === 404) return "This gift information is no longer available.";
  if (status >= 500) return "The Gift Store is temporarily unavailable. Try again shortly.";
  return fallback;
}

class GiftsStore {
  private state: GiftsStoreState = initialState();
  private listeners = new Set<() => void>();
  private basePromise: Promise<void> | null = null;
  private catalogSeq = 0;
  private tabSeq = 0;
  private favoriteInFlight = new Set<string>();
  private socketUnsub: (() => void) | null = null;

  getState = (): GiftsStoreState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private setState(
    updater: Partial<GiftsStoreState> | ((prev: GiftsStoreState) => GiftsStoreState),
  ): void {
    this.state =
      typeof updater === "function"
        ? updater(this.state)
        : { ...this.state, ...updater };
    for (const listener of this.listeners) {
      listener();
    }
  }

  hasCachedBase(): boolean {
    return (
      this.state.lastFetchedAt !== null &&
      (this.state.catalog.length > 0 ||
        this.state.categories.length > 0 ||
        this.state.wallet !== null)
    );
  }

  /**
   * Automatically loads initial store data on first visit (showing skeletons) and
   * revalidates silently in the background when cached data becomes stale on revisit.
   */
  async ensureBaseLoaded(opts?: {
    force?: boolean;
    category?: string;
    search?: string;
    sortBy?: string;
  }): Promise<void> {
    const queryKey = `${opts?.sortBy || "default"}|${opts?.category || ""}|${(opts?.search || "").trim()}`;
    const hasCache = this.hasCachedBase();
    const isFresh =
      hasCache &&
      this.state.lastFetchedAt !== null &&
      Date.now() - this.state.lastFetchedAt < STALE_TTL_MS &&
      this.state.lastQueryKey === queryKey;

    if (!opts?.force && isFresh) {
      return;
    }

    if (this.basePromise && !opts?.force) {
      return this.basePromise;
    }

    const requestId = ++this.catalogSeq;
    const isDefaultQuery = !opts?.category && !opts?.search?.trim() && (!opts?.sortBy || opts.sortBy === "default");

    const catalogParams = {
      page: 1,
      limit: 30,
      ...(opts?.category ? { category: opts.category } : {}),
      ...(opts?.search?.trim() ? { search: opts.search.trim() } : {}),
      ...(opts?.sortBy && opts.sortBy !== "default" ? { sortBy: opts.sortBy } : {}),
    };
    this.setState({
      initialLoading: !hasCache,
      catalogLoading: !hasCache,
      categoriesLoading: !this.state.categories.length,
      featuredLoading: !Object.keys(this.state.featured).length,
      walletLoading: this.state.wallet === null,
      revalidating: hasCache,
      error: "",
    });

    this.basePromise = (async () => {
      const requests = [
        giftsApi.categories().then((categories) => {
          if (requestId === this.catalogSeq) this.setState({ categories: Array.isArray(categories) ? categories : [], categoriesLoading: false });
        }).catch(() => { if (requestId === this.catalogSeq) this.setState({ categoriesLoading: false }); }),
        giftsApi.featured().then((featured) => {
          if (requestId === this.catalogSeq) this.setState({ featured: featured || {}, featuredLoading: false });
        }).catch(() => { if (requestId === this.catalogSeq) this.setState({ featuredLoading: false }); }),
        giftsApi.wallet().then((wallet) => {
          if (requestId === this.catalogSeq) this.setState({ wallet: wallet || null, walletLoading: false });
        }).catch(() => { if (requestId === this.catalogSeq) this.setState({ walletLoading: false }); }),
        giftsApi.favorites().then((favorites) => {
          if (requestId === this.catalogSeq) this.setState({ favorites: Array.isArray(favorites) ? favorites : [] });
        }).catch(() => {}),
        giftsApi.catalog(catalogParams).then((catalogRes) => {
          if (requestId !== this.catalogSeq) return;
          const items = catalogRes.items || catalogRes.gifts || [];
          this.setState({
            catalog: items,
            page: catalogRes.pagination?.page || 1,
            hasMore: Boolean(catalogRes.pagination?.hasMore),
            lastFetchedAt: isDefaultQuery ? Date.now() : this.state.lastFetchedAt ?? Date.now(),
            lastQueryKey: queryKey,
            catalogLoading: false,
            initialLoading: false,
            revalidating: false,
          });
        }).catch((err) => {
          if (requestId !== this.catalogSeq) return;
          this.setState({ catalogLoading: false, initialLoading: false, revalidating: false, error: extractErrorMessage(err, "Could not load the Gift Store. Check your connection and try again.") });
        }),
      ];
      await Promise.all(requests);
      if (requestId === this.catalogSeq) this.setState({ initialLoading: false, revalidating: false });
      this.basePromise = null;
    })();

    return this.basePromise;
  }

  async queryCatalog(opts: {
    category?: string;
    search?: string;
    sortBy?: string;
    page?: number;
    append?: boolean;
  }): Promise<void> {
    const append = Boolean(opts.append);
    const nextPage = opts.page ?? 1;
    const requestId = ++this.catalogSeq;
    const queryKey = `${opts.sortBy || "default"}|${opts.category || ""}|${(opts.search || "").trim()}`;

    this.setState({
      catalogLoading: !append,
      loadingMore: append,
      error: "",
    });

    try {
      const result = await giftsApi.catalog({
        page: nextPage,
        limit: 30,
        ...(opts.category ? { category: opts.category } : {}),
        ...(opts.search?.trim() ? { search: opts.search.trim() } : {}),
        ...(opts.sortBy && opts.sortBy !== "default"
          ? { sortBy: opts.sortBy }
          : {}),
      });

      if (requestId !== this.catalogSeq) return;
      const incoming = result.items || result.gifts || [];
      this.setState((prev) => {
        const merged = append ? [...prev.catalog, ...incoming] : incoming;
        const seen = new Set<string>();
        const deduped = merged.filter((item) => {
          const k = giftKey(item);
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        return {
          ...prev,
          catalog: deduped,
          page: result.pagination?.page || nextPage,
          hasMore: Boolean(result.pagination?.hasMore),
          lastQueryKey: queryKey,
          catalogLoading: false,
          loadingMore: false,
        };
      });
    } catch (err) {
      if (requestId !== this.catalogSeq) return;
      this.setState({
        catalogLoading: false,
        loadingMore: false,
        error: extractErrorMessage(err, "Could not filter gifts."),
      });
    }
  }

  async fetchWalletOnly(): Promise<GiftWalletSummary | null> {
    try {
      const wallet = await giftsApi.wallet();
      this.setState({ wallet });
      return wallet;
    } catch {
      return this.state.wallet;
    }
  }

  async loadWalletTab(opts?: {
    txType?: GiftTxFilter;
    page?: number;
    append?: boolean;
  }): Promise<void> {
    const append = Boolean(opts?.append);
    const nextPage = opts?.page ?? 1;
    const requestId = ++this.tabSeq;

    this.setState({
      tabLoading: !append && this.state.transactions.length === 0,
      loadingMore: append,
      error: "",
    });

    try {
      const params: Record<string, string | number> = { page: nextPage, limit: 30 };
      if (opts?.txType && opts.txType !== "all") {
        params.type = opts.txType;
      }
      const [wallet, txPage] = await Promise.all([
        giftsApi.wallet(),
        giftsApi.transactions(params),
      ]);
      if (requestId !== this.tabSeq) return;
      const incoming = txPage.items || [];
      this.setState((prev) => ({
        ...prev,
        wallet,
        transactions: append ? [...prev.transactions, ...incoming] : incoming,
        txPage: txPage.pagination?.page || nextPage,
        txHasMore: Boolean(txPage.pagination?.hasMore),
        tabLoading: false,
        loadingMore: false,
      }));
    } catch (err) {
      if (requestId !== this.tabSeq) return;
      this.setState({
        tabLoading: false,
        loadingMore: false,
        error: extractErrorMessage(err, "Could not load wallet transactions."),
      });
    }
  }

  async loadHistoryTab(
    kind: "sent" | "received",
    opts?: { page?: number; append?: boolean },
  ): Promise<void> {
    const append = Boolean(opts?.append);
    const nextPage = opts?.page ?? 1;
    const requestId = ++this.tabSeq;
    const existing =
      kind === "sent" ? this.state.sentHistory : this.state.receivedHistory;

    this.setState({
      tabLoading: !append && existing.length === 0,
      loadingMore: append,
      error: "",
    });

    try {
      const res =
        kind === "sent"
          ? await giftsApi.sent({ page: nextPage, limit: 30 })
          : await giftsApi.received({ page: nextPage, limit: 30 });
      if (requestId !== this.tabSeq) return;
      const items = res.items || [];
      this.setState((prev) =>
        kind === "sent"
          ? {
              ...prev,
              sentHistory: append ? [...prev.sentHistory, ...items] : items,
              sentPage: res.pagination?.page || nextPage,
              sentHasMore: Boolean(res.pagination?.hasMore),
              tabLoading: false,
              loadingMore: false,
            }
          : {
              ...prev,
              receivedHistory: append
                ? [...prev.receivedHistory, ...items]
                : items,
              receivedPage: res.pagination?.page || nextPage,
              receivedHasMore: Boolean(res.pagination?.hasMore),
              tabLoading: false,
              loadingMore: false,
            },
      );
    } catch (err) {
      if (requestId !== this.tabSeq) return;
      this.setState({
        tabLoading: false,
        loadingMore: false,
        error: extractErrorMessage(err, `Could not load ${kind} gifts.`),
      });
    }
  }

  async loadFavorites(): Promise<void> {
    try {
      const favorites = await giftsApi.favorites();
      this.setState({ favorites: Array.isArray(favorites) ? favorites : [] });
    } catch (err) {
      this.setState({
        error: extractErrorMessage(err, "Could not load saved gifts."),
      });
    }
  }

  async toggleFavorite(gift: GiftRecord): Promise<boolean> {
    const key = giftKey(gift);
    if (this.favoriteInFlight.has(key)) {
      return Boolean(gift.isFavorited);
    }
    this.favoriteInFlight.add(key);

    const wasFav =
      this.state.favorites.some((item) => giftKey(item) === key) ||
      Boolean(gift.isFavorited);
    const applyFlag = (nextVal: boolean) => {
      this.setState((prev) => ({
        ...prev,
        favorites: nextVal
          ? prev.favorites.some((item) => giftKey(item) === key)
            ? prev.favorites
            : [{ ...gift, isFavorited: true }, ...prev.favorites]
          : prev.favorites.filter((item) => giftKey(item) !== key),
        catalog: prev.catalog.map((item) =>
          giftKey(item) === key ? { ...item, isFavorited: nextVal } : item,
        ),
      }));
    };

    applyFlag(!wasFav);
    try {
      const res = await giftsApi.toggleFavorite(gift.slug || key);
      const confirmed = Boolean(res?.isFavorited);
      applyFlag(confirmed);
      return confirmed;
    } catch (err) {
      applyFlag(wasFav);
      throw err;
    } finally {
      this.favoriteInFlight.delete(key);
    }
  }

  async claimDailyBonus() {
    const result = await giftsApi.claimDailyBonus();
    const wallet = await giftsApi.wallet();
    this.setState((prev) => ({
      ...prev,
      wallet,
      transactions: result.transaction
        ? [result.transaction, ...prev.transactions]
        : prev.transactions,
    }));
    return result;
  }

  async sendGift(payload: Parameters<typeof giftsApi.send>[0]) {
    const result = await giftsApi.send(payload);
    const freshWallet = await giftsApi.wallet().catch(() => null);
    this.setState((prev) => ({
      ...prev,
      wallet:
        freshWallet ||
        (prev.wallet ? { ...prev.wallet, ...result.wallet } : prev.wallet),
      transactions: result.transaction
        ? [
            result.transaction,
            ...prev.transactions.filter(
              (tx) =>
                String(tx.id || tx._id) !==
                String(result.transaction.id || result.transaction._id),
            ),
          ]
        : prev.transactions,
    }));
    return result;
  }

  startRealtime(): () => void {
    if (this.socketUnsub) {
      return this.socketUnsub;
    }
    this.socketUnsub = notificationSocket.subscribe({
      onConnected: () => {
        void this.fetchWalletOnly();
      },
      onGiftWalletUpdated: (payload) => {
        this.setState((prev) => ({
          ...prev,
          wallet: prev.wallet ? { ...prev.wallet, ...payload } : prev.wallet,
        }));
      },
      onWalletTransactionCreated: (payload) => {
        const tx = payload?.transaction;
        this.setState((prev) => {
          let nextTx = prev.transactions;
          if (tx?.id || tx?._id) {
            const txId = String(tx.id || tx._id);
            if (!prev.transactions.some((item) => String(item.id || item._id) === txId)) {
              nextTx = [tx, ...prev.transactions];
            }
          }
          return {
            ...prev,
            transactions: nextTx,
            wallet: payload?.wallet && prev.wallet ? { ...prev.wallet, ...payload.wallet } : prev.wallet,
          };
        });
      },
      onGiftSent: (payload) => {
        if (payload?.wallet) {
          this.setState((prev) => ({
            ...prev,
            wallet: prev.wallet ? { ...prev.wallet, ...payload.wallet } : prev.wallet,
          }));
        } else {
          void this.fetchWalletOnly();
        }
      },
      onGiftReceived: () => {
        void this.fetchWalletOnly();
      },
    });
    return () => {
      this.stopRealtime();
    };
  }

  stopRealtime(): void {
    this.socketUnsub?.();
    this.socketUnsub = null;
  }

  reset(): void {
    this.stopRealtime();
    this.catalogSeq += 1;
    this.tabSeq += 1;
    this.basePromise = null;
    this.favoriteInFlight.clear();
    this.setState(initialState());
  }
}

export const giftsStore = new GiftsStore();

export function useGiftsStore(): GiftsStoreState {
  return useSyncExternalStore(
    giftsStore.subscribe,
    giftsStore.getState,
    giftsStore.getState,
  );
}
