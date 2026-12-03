import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type {
  CreateSavedNotePayload,
  GetSavedMessagesParams,
  SaveMessagePayload,
  UpdateSavedMessagePayload,
} from "../lib/api/savedMessages.api";
import {
  type SavedMessagesFilters,
  type SavedMessagesStoreState,
  savedMessagesStore,
} from "../lib/saved/savedMessagesStore";

export function useSavedMessagesStore(): SavedMessagesStoreState {
  return useSyncExternalStore(
    savedMessagesStore.subscribe,
    savedMessagesStore.getState,
    savedMessagesStore.getState,
  );
}

export function useSavedMessages({
  autoFetch = true,
}: {
  autoFetch?: boolean;
} = {}) {
  const s = useSavedMessagesStore();

  useEffect(() => {
    if (autoFetch) {
      void savedMessagesStore.fetchMeta().catch(() => {});
      void savedMessagesStore
        .fetchSavedMessages({}, { refresh: s.loaded })
        .catch(() => {});
    }
  }, [autoFetch]);

  const setFilter = useCallback(
    <K extends keyof SavedMessagesFilters>(
      key: K,
      value: SavedMessagesFilters[K],
      opts?: { refetch?: boolean },
    ) => savedMessagesStore.setFilter(key, value, opts),
    [],
  );

  const resetFilters = useCallback(
    (opts?: { refetch?: boolean }) => savedMessagesStore.resetFilters(opts),
    [],
  );

  const refresh = useCallback(
    async (overrides?: Partial<GetSavedMessagesParams>) => {
      await Promise.all([
        savedMessagesStore.fetchMeta().catch(() => null),
        savedMessagesStore.fetchSavedMessages(overrides, { refresh: true }),
      ]);
    },
    [],
  );

  const loadMore = useCallback(() => {
    if (s.loadingMore || s.page >= s.totalPages) return Promise.resolve(s.items);
    return savedMessagesStore.fetchSavedMessages({ page: s.page + 1 });
  }, [s.items, s.loadingMore, s.page, s.totalPages]);

  const saveMessage = useCallback(
    (payload: SaveMessagePayload, opts?: { localPlaintext?: string }) =>
      savedMessagesStore.saveMessage(payload, opts),
    [],
  );

  const createNote = useCallback(
    (payload: CreateSavedNotePayload) => savedMessagesStore.createNote(payload),
    [],
  );

  const updateItem = useCallback(
    (savedId: string, updates: UpdateSavedMessagePayload) =>
      savedMessagesStore.updateSavedItem(savedId, updates),
    [],
  );

  const removeItem = useCallback(
    (savedId: string) => savedMessagesStore.removeSavedItem(savedId),
    [],
  );

  const hasMore = useMemo(
    () => s.page < s.totalPages,
    [s.page, s.totalPages],
  );

  return {
    items: s.items,
    meta: s.meta,
    filters: s.filters,
    savedIdByMessageId: s.savedIdByMessageId,
    decryptedSnippetByMessageId: s.decryptedSnippetByMessageId,
    total: s.total,
    page: s.page,
    totalPages: s.totalPages,
    hasMore,
    loading: s.loading,
    refreshing: s.refreshing,
    loadingMore: s.loadingMore,
    saving: s.saving,
    metaLoading: s.metaLoading,
    loaded: s.loaded,
    error: s.error,
    inFlightById: s.inFlightById,
    setFilter,
    resetFilters,
    refresh,
    loadMore,
    saveMessage,
    createNote,
    updateItem,
    removeItem,
  };
}
