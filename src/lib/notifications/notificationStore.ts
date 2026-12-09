import { useSyncExternalStore } from "react";
import { apiErrorMessage } from "../api/auth.api";
import {
  CategoryCounts,
  NotificationFilterCategory,
  NotificationItem,
  notificationsApi,
} from "../api/notifications.api";
import { notificationSocket } from "../realtime/notificationSocket";

export type NotificationStoreState = {
  items: NotificationItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  unreadCount: number;
  categoryCounts: CategoryCounts;
  selectedCategory: NotificationFilterCategory;
  unreadOnly: boolean;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  mutatingBulk: boolean;
  pendingIds: Record<string, boolean>;
  error?: string;
  actionError?: string;
};

const PAGE_LIMIT = 20;

const INITIAL_STATE: NotificationStoreState = {
  items: [],
  total: 0,
  page: 1,
  limit: PAGE_LIMIT,
  totalPages: 0,
  hasMore: false,
  unreadCount: 0,
  categoryCounts: {},
  selectedCategory: "all",
  unreadOnly: false,
  loading: false,
  refreshing: false,
  loadingMore: false,
  mutatingBulk: false,
  pendingIds: {},
  error: undefined,
  actionError: undefined,
};

let state: NotificationStoreState = { ...INITIAL_STATE };
const listeners = new Set<() => void>();
let requestSeq = 0;
let socketUnsubscribe: (() => void) | null = null;

const emit = () => {
  for (const listener of listeners) {
    listener();
  }
};

const setState = (
  updater:
    | Partial<NotificationStoreState>
    | ((prev: NotificationStoreState) => NotificationStoreState),
) => {
  state =
    typeof updater === "function"
      ? updater(state)
      : { ...state, ...updater };
  emit();
};

const mergeDeduplicated = (
  existing: NotificationItem[],
  incoming: NotificationItem[],
  replace: boolean,
): NotificationItem[] => {
  if (replace) {
    const seen = new Set<string>();
    const next: NotificationItem[] = [];
    for (const item of incoming) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        next.push(item);
      }
    }
    return next;
  }

  const seen = new Set(existing.map((x) => x.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
};

const matchesActiveFilter = (
  item: NotificationItem,
  s: NotificationStoreState,
): boolean => {
  if (s.selectedCategory !== "all" && item.category !== s.selectedCategory) {
    return false;
  }
  if (s.unreadOnly && item.isRead) return false;
  return true;
};

const attachRealtimeListeners = () => {
  if (socketUnsubscribe) return;
  socketUnsubscribe = notificationSocket.subscribe({
    onNew(notification) {
      setState((prev) => {
        const exists = prev.items.some((x) => x.id === notification.id);
        if (exists) return prev;
        const shouldPrepend = matchesActiveFilter(notification, prev);
        return {
          ...prev,
          items: shouldPrepend ? [notification, ...prev.items] : prev.items,
          total: shouldPrepend ? prev.total + 1 : prev.total,
        };
      });
    },
    onCountUpdated({ count, categoryCounts }) {
      setState({ unreadCount: count, categoryCounts });
    },
    onRead({ id }) {
      setState((prev) => ({
        ...prev,
        items: prev.items
          .map((x) => (x.id === id ? { ...x, isRead: true } : x))
          .filter((x) => !(prev.unreadOnly && x.id === id)),
      }));
    },
    onUnread({ id }) {
      setState((prev) => ({
        ...prev,
        items: prev.items.map((x) =>
          x.id === id ? { ...x, isRead: false } : x,
        ),
      }));
    },
    onDeleted({ id }) {
      setState((prev) => {
        const existed = prev.items.some((x) => x.id === id);
        if (!existed) return prev;
        return {
          ...prev,
          items: prev.items.filter((x) => x.id !== id),
          total: Math.max(0, prev.total - 1),
        };
      });
    },
    onCleared({ category }) {
      if (!category || category === "all") {
        void notificationStore.fetchNotifications({ refresh: true });
      } else {
        setState((prev) => ({
          ...prev,
          items: prev.items.filter((x) => x.category !== category),
        }));
      }
    },
  });
};

export const notificationStore = {
  getState(): NotificationStoreState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  startRealtime() {
    attachRealtimeListeners();
    notificationSocket.connect();
    void notificationStore.refreshUnreadCount();
  },

  stopRealtime() {
    notificationSocket.disconnect();
    if (socketUnsubscribe) {
      socketUnsubscribe();
      socketUnsubscribe = null;
    }
  },

  reset() {
    requestSeq += 1;
    notificationStore.stopRealtime();
    state = { ...INITIAL_STATE };
    emit();
  },

  setCategory(category: NotificationFilterCategory) {
    if (state.selectedCategory === category) return;
    setState({ selectedCategory: category, error: undefined, actionError: undefined });
    void notificationStore.fetchNotifications({ page: 1, category });
  },

  setUnreadOnly(unreadOnly: boolean) {
    if (state.unreadOnly === unreadOnly) return;
    setState({ unreadOnly, error: undefined, actionError: undefined });
    void notificationStore.fetchNotifications({ page: 1, unreadOnly });
  },

  clearActionError() {
    if (state.actionError) {
      setState({ actionError: undefined });
    }
  },

  async refreshUnreadCount() {
    try {
      const res = await notificationsApi.getUnreadNotificationCount();
      setState({
        unreadCount: res.count,
        categoryCounts: res.categoryCounts,
      });
      return res;
    } catch {
      return null;
    }
  },

  async fetchNotifications({
    page = 1,
    refresh = false,
    category = state.selectedCategory,
    unreadOnly = state.unreadOnly,
  }: {
    page?: number;
    refresh?: boolean;
    category?: NotificationFilterCategory;
    unreadOnly?: boolean;
  } = {}) {
    const seq = ++requestSeq;
    const isLoadMore = page > 1;

    setState({
      loading: !isLoadMore && !refresh && state.items.length === 0,
      refreshing: refresh || (!isLoadMore && state.items.length > 0),
      loadingMore: isLoadMore,
      error: undefined,
    });

    try {
      const data = await notificationsApi.getNotifications({
        page,
        limit: state.limit,
        category,
        unreadOnly,
      });

      if (seq !== requestSeq) return null;

      const nextItems = mergeDeduplicated(state.items, data.items, page === 1);
      setState({
        items: nextItems,
        total: data.total,
        page: data.page,
        limit: data.limit,
        totalPages: data.totalPages,
        hasMore: data.page < data.totalPages,
        unreadCount: data.unreadCount,
        categoryCounts: data.categoryCounts,
        loading: false,
        refreshing: false,
        loadingMore: false,
        error: undefined,
      });
      return data;
    } catch (e: unknown) {
      if (seq !== requestSeq) return null;
      const msg = apiErrorMessage(e, "Could not load notifications.");
      setState({
        loading: false,
        refreshing: false,
        loadingMore: false,
        error: state.items.length === 0 ? msg : undefined,
        actionError: state.items.length > 0 ? msg : undefined,
      });
      return null;
    }
  },

  async loadMore() {
    if (state.loading || state.refreshing || state.loadingMore || !state.hasMore) {
      return;
    }
    await notificationStore.fetchNotifications({ page: state.page + 1 });
  },

  async markAsRead(id: string): Promise<boolean> {
    if (!id || state.pendingIds[id]) return false;
    const target = state.items.find((x) => x.id === id);
    if (target?.isRead) return true;

    setState((prev) => ({
      ...prev,
      pendingIds: { ...prev.pendingIds, [id]: true },
      actionError: undefined,
    }));

    try {
      const res = await notificationsApi.markNotificationAsRead(id);
      setState((prev) => {
        const nextPending = { ...prev.pendingIds };
        delete nextPending[id];
        return {
          ...prev,
          pendingIds: nextPending,
          unreadCount: res.unreadCount,
          categoryCounts: res.categoryCounts,
          items: prev.items
            .map((item) => (item.id === id ? { ...item, isRead: true } : item))
            .filter((item) => !(prev.unreadOnly && item.id === id)),
        };
      });
      return true;
    } catch (e: unknown) {
      setState((prev) => {
        const nextPending = { ...prev.pendingIds };
        delete nextPending[id];
        return {
          ...prev,
          pendingIds: nextPending,
          actionError: apiErrorMessage(e, "Could not mark notification as read."),
        };
      });
      return false;
    }
  },

  async markAsUnread(id: string): Promise<boolean> {
    if (!id || state.pendingIds[id]) return false;
    const target = state.items.find((x) => x.id === id);
    if (target && !target.isRead) return true;

    setState((prev) => ({
      ...prev,
      pendingIds: { ...prev.pendingIds, [id]: true },
      actionError: undefined,
    }));

    try {
      const res = await notificationsApi.markNotificationAsUnread(id);
      setState((prev) => {
        const nextPending = { ...prev.pendingIds };
        delete nextPending[id];
        return {
          ...prev,
          pendingIds: nextPending,
          unreadCount: res.unreadCount,
          categoryCounts: res.categoryCounts,
          items: prev.items.map((item) =>
            item.id === id ? { ...item, isRead: false } : item,
          ),
        };
      });
      return true;
    } catch (e: unknown) {
      setState((prev) => {
        const nextPending = { ...prev.pendingIds };
        delete nextPending[id];
        return {
          ...prev,
          pendingIds: nextPending,
          actionError: apiErrorMessage(e, "Could not mark notification as unread."),
        };
      });
      return false;
    }
  },

  async markAllAsRead(category = state.selectedCategory): Promise<boolean> {
    if (state.mutatingBulk) return false;
    setState({ mutatingBulk: true, actionError: undefined });

    try {
      const res = await notificationsApi.markAllNotificationsAsRead(category);
      const allCats = !category || category === "all";
      setState((prev) => ({
        ...prev,
        mutatingBulk: false,
        unreadCount: res.unreadCount,
        categoryCounts: res.categoryCounts,
        items: prev.items
          .map((item) =>
            allCats || item.category === category
              ? { ...item, isRead: true }
              : item,
          )
          .filter((item) => !prev.unreadOnly),
      }));
      return true;
    } catch (e: unknown) {
      setState({
        mutatingBulk: false,
        actionError: apiErrorMessage(e, "Could not mark all notifications as read."),
      });
      return false;
    }
  },

  async deleteOne(id: string): Promise<boolean> {
    if (!id || state.pendingIds[id]) return false;
    setState((prev) => ({
      ...prev,
      pendingIds: { ...prev.pendingIds, [id]: true },
      actionError: undefined,
    }));

    try {
      const res = await notificationsApi.deleteNotification(id);
      setState((prev) => {
        const nextPending = { ...prev.pendingIds };
        delete nextPending[id];
        return {
          ...prev,
          pendingIds: nextPending,
          unreadCount: res.unreadCount,
          categoryCounts: res.categoryCounts,
          items: prev.items.filter((item) => item.id !== id),
          total: Math.max(0, prev.total - 1),
        };
      });
      return true;
    } catch (e: unknown) {
      setState((prev) => {
        const nextPending = { ...prev.pendingIds };
        delete nextPending[id];
        return {
          ...prev,
          pendingIds: nextPending,
          actionError: apiErrorMessage(e, "Could not delete notification."),
        };
      });
      return false;
    }
  },

  async clearRead(category = state.selectedCategory): Promise<boolean> {
    if (state.mutatingBulk) return false;
    setState({ mutatingBulk: true, actionError: undefined });

    try {
      const res = await notificationsApi.clearReadNotifications(category);
      const allCats = !category || category === "all";
      setState((prev) => ({
        ...prev,
        mutatingBulk: false,
        unreadCount: res.unreadCount,
        categoryCounts: res.categoryCounts,
        items: prev.items.filter((item) => {
          if (!item.isRead) return true;
          return !(allCats || item.category === category);
        }),
      }));
      await notificationStore.fetchNotifications({ page: 1, refresh: true });
      return true;
    } catch (e: unknown) {
      setState({
        mutatingBulk: false,
        actionError: apiErrorMessage(e, "Could not clear read notifications."),
      });
      return false;
    }
  },

  async markOpened(id: string): Promise<void> {
    if (!id) return;
    void notificationStore.markAsRead(id);
    try {
      await notificationsApi.markNotificationOpened(id);
    } catch {
      // Analytics open tracking is best-effort
    }
  },

  async bulkMarkRead(ids: string[]): Promise<boolean> {
    if (state.mutatingBulk || ids.length === 0) return false;
    setState({ mutatingBulk: true, actionError: undefined });
    try {
      const res = await notificationsApi.bulkMarkRead(ids);
      setState((prev) => ({
        ...prev,
        mutatingBulk: false,
        unreadCount: res.unreadCount,
        categoryCounts: res.categoryCounts,
        items: prev.items
          .map((item) => (ids.includes(item.id) ? { ...item, isRead: true } : item))
          .filter((item) => !(prev.unreadOnly && ids.includes(item.id))),
      }));
      return true;
    } catch (e: unknown) {
      setState({
        mutatingBulk: false,
        actionError: apiErrorMessage(e, "Could not update selected notifications."),
      });
      return false;
    }
  },

  async bulkDelete(ids: string[]): Promise<boolean> {
    if (state.mutatingBulk || ids.length === 0) return false;
    setState({ mutatingBulk: true, actionError: undefined });
    try {
      const res = await notificationsApi.bulkDeleteNotifications(ids);
      setState((prev) => ({
        ...prev,
        mutatingBulk: false,
        unreadCount: res.unreadCount,
        categoryCounts: res.categoryCounts,
        items: prev.items.filter((item) => !ids.includes(item.id)),
        total: Math.max(0, prev.total - ids.length),
      }));
      return true;
    } catch (e: unknown) {
      setState({
        mutatingBulk: false,
        actionError: apiErrorMessage(e, "Could not delete selected notifications."),
      });
      return false;
    }
  },

  async clearAll(category = state.selectedCategory): Promise<boolean> {
    if (state.mutatingBulk) return false;
    setState({ mutatingBulk: true, actionError: undefined });

    try {
      const res = await notificationsApi.clearAllNotifications(category);
      const allCats = !category || category === "all";
      setState((prev) => ({
        ...prev,
        mutatingBulk: false,
        unreadCount: res.unreadCount,
        categoryCounts: res.categoryCounts,
        items: allCats
          ? []
          : prev.items.filter((item) => item.category !== category),
        total: allCats ? 0 : prev.total,
        page: 1,
        totalPages: allCats ? 0 : prev.totalPages,
        hasMore: false,
      }));
      if (!allCats) {
        await notificationStore.fetchNotifications({ page: 1, refresh: true });
      }
      return true;
    } catch (e: unknown) {
      setState({
        mutatingBulk: false,
        actionError: apiErrorMessage(e, "Could not clear notifications."),
      });
      return false;
    }
  },
};

export function useNotificationStore(): NotificationStoreState {
  return useSyncExternalStore(
    notificationStore.subscribe,
    notificationStore.getState,
    notificationStore.getState,
  );
}

export function useNotificationUnreadCount(): number {
  const s = useNotificationStore();
  return s.unreadCount;
}
