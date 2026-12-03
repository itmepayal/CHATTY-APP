import {
  type CreateSavedNotePayload,
  DEFAULT_SAVED_CATEGORIES,
  type GetSavedMessagesParams,
  type SaveMessagePayload,
  type SavedChatType,
  type SavedMessageRecord,
  type SavedMetaResponse,
  type UpdateSavedMessagePayload,
  normalizeSavedMessagesError,
  savedMessagesApi,
} from "../api/savedMessages.api";
import { getCachedPlaintext } from "../e2ee/e2eeKeyStore";
import { groupsStore } from "../groups/groupsStore";
import { messagesStore } from "../messages/messagesStore";
import { authState } from "../storage/authState";
import { tokenStorage } from "../storage/tokenStorage";

export type SavedFilterType = "all" | SavedChatType;

export type SavedMessagesFilters = {
  chatType: SavedFilterType;
  category: string;
  folder: string;
  tag: string | null;
  searchQuery: string;
  pinnedOnly: boolean;
};

export type SavedMessagesStoreState = {
  items: SavedMessageRecord[];
  meta: SavedMetaResponse;
  filters: SavedMessagesFilters;
  savedIdByMessageId: Record<string, string>;
  decryptedSnippetByMessageId: Record<string, string>;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  saving: boolean;
  metaLoading: boolean;
  loaded: boolean;
  error: string | null;
  inFlightById: Record<string, "save" | "update" | "delete" | undefined>;
};

const DEFAULT_META: SavedMetaResponse = {
  categories: DEFAULT_SAVED_CATEGORIES.map((name) => ({ name, count: 0 })),
  folders: [],
  tags: [],
};

const DEFAULT_FILTERS: SavedMessagesFilters = {
  chatType: "all",
  category: "All",
  folder: "All",
  tag: null,
  searchQuery: "",
  pinnedOnly: false,
};

const createInitialState = (): SavedMessagesStoreState => ({
  items: [],
  meta: DEFAULT_META,
  filters: { ...DEFAULT_FILTERS },
  savedIdByMessageId: {},
  decryptedSnippetByMessageId: {},
  total: 0,
  page: 1,
  limit: 50,
  totalPages: 0,
  loading: false,
  refreshing: false,
  loadingMore: false,
  saving: false,
  metaLoading: false,
  loaded: false,
  error: null,
  inFlightById: {},
});

let state: SavedMessagesStoreState = createInitialState();
const listeners = new Set<() => void>();
let lifecycleInitialized = false;
let listFetchSeq = 0;

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

function setState(
  updater:
    | Partial<SavedMessagesStoreState>
    | ((prev: SavedMessagesStoreState) => SavedMessagesStoreState),
) {
  state = typeof updater === "function" ? updater(state) : { ...state, ...updater };
  notify();
}

function extractUserIdFromJwt(token: string | null): string | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
    const atobFn =
      typeof globalThis.atob === "function"
        ? globalThis.atob
        : (s: string) => {
            const B = (
              globalThis as {
                Buffer?: { from: (v: string, enc: string) => { toString: (enc: string) => string } };
              }
            ).Buffer;
            return B ? B.from(s, "base64").toString("utf8") : "";
          };
    const parsed = JSON.parse(atobFn(padded));
    const uid = parsed?.userId ?? parsed?.id ?? parsed?._id ?? parsed?.sub;
    return uid ? String(uid) : null;
  } catch {
    return null;
  }
}

async function resolveCurrentUserId(): Promise<string | null> {
  const tok = await tokenStorage.get().catch(() => null);
  return extractUserIdFromJwt(tok);
}

function buildSavedIdIndex(
  items: SavedMessageRecord[],
  existing: Record<string, string>,
): Record<string, string> {
  const next = { ...existing };
  for (const item of items) {
    if (item && typeof item === "object" && item.messageId && item._id) {
      next[item.messageId] = item._id;
    }
  }
  return next;
}

function dedupeSavedItems(list: Array<SavedMessageRecord | null | undefined>): SavedMessageRecord[] {
  const map = new Map<string, SavedMessageRecord>();
  for (const item of list) {
    if (!item || typeof item !== "object" || !item._id) continue;
    map.set(item._id, item);
  }
  return Array.from(map.values());
}

/**
 * Resolves plaintext previews for E2EE/local messages via active stores or
 * device-local E2EE keyStore without sending unencrypted text to the server
 * or logging sensitive content.
 */
async function hydrateDecryptedSnippets(
  items: SavedMessageRecord[],
): Promise<Record<string, string>> {
  const uid = await resolveCurrentUserId();
  const next: Record<string, string> = {};
  const dmConvos = messagesStore.getState().conversations;
  const groupMsgs = groupsStore.getState().messagesByGroup;

  await Promise.all(
    items.map(async (item) => {
      if (!item || typeof item !== "object" || !item.messageId || item.chatType === "note") return;
      const mid = item.messageId;

      if (item.chatType === "group" && item.groupId) {
        const gid =
          typeof item.groupId === "object"
            ? String(item.groupId._id || item.groupId.id || "")
            : String(item.groupId);
        const found = (groupMsgs[gid] || []).find((m) => String(m.id) === mid);
        if (found?.text && !found.decryptFailed) {
          next[mid] = found.text;
          return;
        }
      } else if (item.chatType === "direct") {
        const peerObjId =
          item.peerId && typeof item.peerId === "object"
            ? String(item.peerId._id || item.peerId.id || "")
            : String(item.peerId || "");
        const directList = dmConvos[peerObjId] || [];
        const found =
          directList.find((m) => String(m.id) === mid) ||
          Object.values(dmConvos)
            .flat()
            .find((m) => String(m.id) === mid);
        if (found?.text && !found.decryptFailed) {
          next[mid] = found.text;
          return;
        }
      }

      if (uid) {
        const cached = await getCachedPlaintext(uid, mid).catch(() => null);
        if (cached) {
          next[mid] = cached;
        }
      }
    }),
  );

  return next;
}

function buildQueryParams(
  filters: SavedMessagesFilters,
  overrides?: Partial<GetSavedMessagesParams>,
): GetSavedMessagesParams {
  const params: GetSavedMessagesParams = {
    page: overrides?.page ?? 1,
    limit: overrides?.limit ?? 50,
  };
  if (filters.chatType !== "all") params.chatType = filters.chatType;
  if (filters.category !== "All") params.category = filters.category;
  if (filters.folder !== "All") params.folder = filters.folder;
  if (filters.tag) params.tag = filters.tag;
  if (filters.searchQuery.trim()) params.q = filters.searchQuery.trim();
  if (filters.pinnedOnly) params.isPinned = true;
  return { ...params, ...overrides };
}

function ensureLifecycle() {
  if (lifecycleInitialized) return;
  lifecycleInitialized = true;
  authState.subscribe((authed) => {
    if (authed === false) {
      savedMessagesStore.reset();
    }
  });
}

function setInFlight(id: string, action?: "save" | "update" | "delete") {
  setState((prev) => {
    const next = { ...prev.inFlightById };
    if (action) next[id] = action;
    else delete next[id];
    return { ...prev, inFlightById: next };
  });
}

export const savedMessagesStore = {
  getState(): SavedMessagesStoreState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    ensureLifecycle();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  reset(): void {
    listFetchSeq += 1;
    setState(createInitialState());
  },

  setFilter<K extends keyof SavedMessagesFilters>(
    key: K,
    value: SavedMessagesFilters[K],
    { refetch = true }: { refetch?: boolean } = {},
  ): void {
    ensureLifecycle();
    const nextFilters = { ...state.filters, [key]: value };
    setState({ filters: nextFilters });
    if (refetch) {
      void savedMessagesStore.fetchSavedMessages({}, { refresh: true }).catch(() => {});
    }
  },

  resetFilters({ refetch = true }: { refetch?: boolean } = {}): void {
    ensureLifecycle();
    setState({ filters: { ...DEFAULT_FILTERS } });
    if (refetch) {
      void savedMessagesStore.fetchSavedMessages({}, { refresh: true }).catch(() => {});
    }
  },

  async fetchMeta(): Promise<SavedMetaResponse> {
    ensureLifecycle();
    setState({ metaLoading: true });
    try {
      const meta = await savedMessagesApi.getSavedMeta();
      setState({ meta, metaLoading: false });
      return meta;
    } catch (err) {
      setState({ metaLoading: false });
      throw normalizeSavedMessagesError(err);
    }
  },

  async fetchSavedMessages(
    overrides?: Partial<GetSavedMessagesParams>,
    { refresh = false }: { refresh?: boolean } = {},
  ): Promise<SavedMessageRecord[]> {
    ensureLifecycle();
    const seq = ++listFetchSeq;
    const isLoadMore = Boolean(overrides?.page && overrides.page > 1);

    setState((prev) => ({
      ...prev,
      loading: !prev.loaded && !refresh && !isLoadMore,
      refreshing: (refresh || prev.loaded) && !isLoadMore,
      loadingMore: isLoadMore,
      error: null,
    }));

    try {
      const params = buildQueryParams(state.filters, overrides);
      const res = await savedMessagesApi.listSavedMessages(params);
      if (seq !== listFetchSeq) return state.items;

      const merged = isLoadMore
        ? dedupeSavedItems([...state.items, ...res.items])
        : dedupeSavedItems(res.items);
      const snippets = await hydrateDecryptedSnippets(merged);
      if (seq !== listFetchSeq) return state.items;

      setState((prev) => ({
        ...prev,
        items: merged,
        savedIdByMessageId: buildSavedIdIndex(merged, prev.savedIdByMessageId),
        decryptedSnippetByMessageId: {
          ...prev.decryptedSnippetByMessageId,
          ...snippets,
        },
        total: res.total,
        page: res.page,
        limit: res.limit,
        totalPages: res.totalPages,
        loading: false,
        refreshing: false,
        loadingMore: false,
        loaded: true,
        error: null,
      }));
      return merged;
    } catch (err) {
      if (seq !== listFetchSeq) return state.items;
      const normalized = normalizeSavedMessagesError(err);
      setState((prev) => ({
        ...prev,
        loading: false,
        refreshing: false,
        loadingMore: false,
        error: normalized.message,
      }));
      throw normalized;
    }
  },

  async saveMessage(
    payload: SaveMessagePayload,
    { localPlaintext }: { localPlaintext?: string } = {},
  ): Promise<SavedMessageRecord> {
    ensureLifecycle();
    const mid = String(payload.messageId || "");
    if (state.inFlightById[mid]) {
      throw new Error("Save is already in progress.");
    }
    setInFlight(mid, "save");
    setState({ saving: true });
    try {
      const saved = await savedMessagesApi.saveMessage(payload);
      setState((prev) => ({
        ...prev,
        saving: false,
        items: dedupeSavedItems([saved, ...prev.items]),
        savedIdByMessageId: {
          ...prev.savedIdByMessageId,
          ...(saved.messageId ? { [saved.messageId]: saved._id } : {}),
        },
        decryptedSnippetByMessageId: {
          ...prev.decryptedSnippetByMessageId,
          ...(localPlaintext && saved.messageId
            ? { [saved.messageId]: localPlaintext }
            : {}),
        },
      }));
      void savedMessagesStore.fetchMeta().catch(() => {});
      return saved;
    } catch (err) {
      setState({ saving: false });
      throw normalizeSavedMessagesError(err);
    } finally {
      setInFlight(mid, undefined);
    }
  },

  async createNote(payload: CreateSavedNotePayload): Promise<SavedMessageRecord> {
    ensureLifecycle();
    if (state.saving) {
      throw new Error("A save operation is already in progress.");
    }
    setState({ saving: true });
    try {
      const created = await savedMessagesApi.createSavedNote(payload);
      setState((prev) => ({
        ...prev,
        saving: false,
        items: dedupeSavedItems([created, ...prev.items]),
        total: prev.total + 1,
      }));
      void savedMessagesStore.fetchMeta().catch(() => {});
      return created;
    } catch (err) {
      setState({ saving: false });
      throw normalizeSavedMessagesError(err);
    }
  },

  async updateSavedItem(
    savedId: string,
    updates: UpdateSavedMessagePayload,
  ): Promise<SavedMessageRecord> {
    ensureLifecycle();
    const sid = String(savedId);
    if (state.inFlightById[sid]) {
      throw new Error("Update already in progress.");
    }
    setInFlight(sid, "update");
    const prevItems = state.items;

    setState((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it._id === sid ? { ...it, ...updates } : it)),
    }));

    try {
      const updated = await savedMessagesApi.updateSavedMessage(sid, updates);
      setState((prev) => ({
        ...prev,
        items: prev.items.map((it) => (it._id === sid ? { ...it, ...updated } : it)),
      }));
      void savedMessagesStore.fetchMeta().catch(() => {});
      return updated;
    } catch (err) {
      setState({ items: prevItems });
      throw normalizeSavedMessagesError(err);
    } finally {
      setInFlight(sid, undefined);
    }
  },

  async removeSavedItem(savedId: string): Promise<void> {
    ensureLifecycle();
    const sid = String(savedId);
    if (state.inFlightById[sid]) {
      throw new Error("Removal already in progress.");
    }
    setInFlight(sid, "delete");
    const prevItems = state.items;
    const target = prevItems.find((it) => it._id === sid);

    setState((prev) => {
      const nextMap = { ...prev.savedIdByMessageId };
      if (target?.messageId && nextMap[target.messageId] === sid) {
        delete nextMap[target.messageId];
      }
      return {
        ...prev,
        items: prev.items.filter((it) => it._id !== sid),
        savedIdByMessageId: nextMap,
        total: Math.max(0, prev.total - 1),
      };
    });

    try {
      await savedMessagesApi.deleteSavedMessage(sid);
      void savedMessagesStore.fetchMeta().catch(() => {});
    } catch (err) {
      const normalized = normalizeSavedMessagesError(err);
      if (normalized.status !== 404) {
        setState((prev) => ({
          ...prev,
          items: prevItems,
          savedIdByMessageId: buildSavedIdIndex(prevItems, prev.savedIdByMessageId),
          total: prevItems.length,
        }));
        throw normalized;
      }
    } finally {
      setInFlight(sid, undefined);
    }
  },
};

export default savedMessagesStore;
