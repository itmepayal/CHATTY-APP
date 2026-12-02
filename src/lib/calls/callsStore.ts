import { callsApi, type CallHistoryItem } from "../api/calls.api";
import { getErrorMessage } from "../api/client";
import { notificationSocket } from "../realtime/notificationSocket";
import { authState } from "../storage/authState";
import { tokenStorage } from "../storage/tokenStorage";

type State = {
  items: CallHistoryItem[];
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  loaded: boolean;
  hasMore: boolean;
  page: number;
  error: string | null;
  missedUnseenCount: number;
};

const initial: State = {
  items: [], loading: false, refreshing: false, loadingMore: false,
  loaded: false, hasMore: false, page: 0, error: null, missedUnseenCount: 0,
};
let state = initial;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => { try { listener(); } catch {} });
const setState = (next: Partial<State>) => { state = { ...state, ...next }; notify(); };
const recomputeMissed = (items: CallHistoryItem[]) => items.filter(
  (item) => item.direction === "incoming" && item.status === "missed" && !item.seen,
).length;
const PAGE_SIZE = 50;
let requestSequence = 0;
let inFlightHistory: { page: number; promise: Promise<CallHistoryItem[]> } | null = null;
let mutationInFlight = false;
let socketRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let missedCountGeneration = 0;
let missedCountRequest: Promise<void> | null = null;
let activeUserId: string | null = null;
let tokenUnsubscribe: (() => void) | null = null;
let authUnsubscribe: (() => void) | null = null;

function readJwtUserId(token: string | null): string | null {
  if (!token) return null;
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return null;
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const decode = typeof globalThis.atob === "function" ? globalThis.atob : (input: string) => {
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
      let bits = 0;
      let value = 0;
      let output = "";
      for (const char of input) {
        if (char === "=") break;
        const index = alphabet.indexOf(char);
        if (index < 0) continue;
        value = (value << 6) | index;
        bits += 6;
        if (bits >= 8) { bits -= 8; output += String.fromCharCode((value >>> bits) & 0xff); }
      }
      return output;
    };
    const payload = JSON.parse(decode(padded));
    const id = payload?.userId ?? payload?.id ?? payload?._id ?? payload?.sub;
    return id ? String(id).trim() || null : null;
  } catch { return null; }
}

function resetForUser(userId: string | null) {
  if (activeUserId === userId && userId !== null) return;
  activeUserId = userId;
  requestSequence += 1;
  inFlightHistory = null;
  missedCountGeneration += 1;
  missedCountRequest = null;
  if (socketRefreshTimer) clearTimeout(socketRefreshTimer);
  socketRefreshTimer = null;
  state = { ...initial };
  notify();
}

function refreshMissedUnseenCount(): Promise<void> {
  if (missedCountRequest) return missedCountRequest;
  const generation = missedCountGeneration;
  const promise = (async () => {
    let page = 1;
    let count = 0;
    while (true) {
      const result = await callsApi.getCallHistory({ page, limit: 100, status: "missed" });
      count += result.items.filter((item) => item.direction === "incoming" && !item.seen).length;
      if (!result.hasMore) break;
      page += 1;
    }
    if (generation === missedCountGeneration) setState({ missedUnseenCount: count });
  })().finally(() => {
    if (missedCountRequest === promise) missedCountRequest = null;
  });
  missedCountRequest = promise;
  return promise;
}

async function fetchPage(page: number, refreshing = false): Promise<CallHistoryItem[]> {
  if (inFlightHistory?.page === page) return inFlightHistory.promise;
  const sequence = ++requestSequence;
  if (page === 1) setState({ loading: !refreshing, refreshing, error: null });
  else setState({ loadingMore: true, error: null });
  const promise = (async () => {
    try {
      const result = await callsApi.getCallHistory({ page, limit: PAGE_SIZE });
      if (sequence !== requestSequence) return state.items;
      const items = page === 1
        ? result.items
        : [...state.items, ...result.items.filter((item) => !state.items.some((old) => old.id === item.id))];
      setState({ items, page, hasMore: result.hasMore, loaded: true, missedUnseenCount: recomputeMissed(items) });
      if (page === 1) void refreshMissedUnseenCount().catch(() => {});
      return items;
    } catch (error) {
      if (sequence === requestSequence) setState({ error: getErrorMessage(error), loaded: state.loaded });
      throw error;
    } finally {
      if (sequence === requestSequence) setState({ loading: false, refreshing: false, loadingMore: false });
      if (sequence === requestSequence && inFlightHistory?.page === page) inFlightHistory = null;
    }
  })();
  inFlightHistory = { page, promise };
  return promise;
}

function scheduleHistoryRefresh() {
  if (socketRefreshTimer) clearTimeout(socketRefreshTimer);
  socketRefreshTimer = setTimeout(() => {
    socketRefreshTimer = null;
    if (state.loaded) void callsStore.fetch({ refresh: true }).catch(() => {});
  }, 500);
}

let socketUnsubscribe: (() => void) | null = null;
function ensureSocket() {
  if (socketUnsubscribe) return;
  void tokenStorage.get().then((token) => {
    const userId = readJwtUserId(token);
    if (userId && !activeUserId) {
      activeUserId = userId;
      if (!state.loaded) void callsStore.fetch().catch(() => {});
    }
  });
  tokenUnsubscribe = tokenStorage.subscribe(() => {
    void tokenStorage.get().then((token) => {
      const userId = readJwtUserId(token);
      if (!userId) resetForUser(null);
      else if (activeUserId !== userId) {
        resetForUser(userId);
        void callsStore.fetch().catch(() => {});
      }
    });
  });
  authUnsubscribe = authState.subscribe((isAuthed) => {
    if (!isAuthed) resetForUser(null);
  });
  socketUnsubscribe = notificationSocket.subscribe({
    onConnected: () => { if (state.loaded) scheduleHistoryRefresh(); },
    onCallEvent: ({ eventName, payload }) => {
      if (eventName === "call:ended") {
        // End events omit the contact and call type, so refresh the authoritative history row.
        scheduleHistoryRefresh();
      } else if (eventName === "call:history:deleted") {
        const callId = String(payload?.callId ?? "");
        const items = state.items.filter((item) => item.id !== callId && item.callId !== callId);
        setState({ items, missedUnseenCount: recomputeMissed(items) });
        void refreshMissedUnseenCount().catch(() => {});
      } else if (eventName === "call:history:bulk-deleted") {
        const ids = new Set(Array.isArray(payload?.callIds) ? payload.callIds.map(String) : []);
        const items = state.items.filter((item) => !ids.has(item.id) && !ids.has(item.callId));
        setState({ items, missedUnseenCount: recomputeMissed(items) });
        void refreshMissedUnseenCount().catch(() => {});
      } else if (eventName === "call:history:cleared") {
        setState({ items: [], missedUnseenCount: 0, hasMore: false, page: 1 });
      }
    },
    onCallMissedCleared: ({ remainingUnseen }) => {
      missedCountGeneration += 1;
      const items = state.items.map((item) => item.status === "missed" && item.direction === "incoming" ? { ...item, seen: true } : item);
      setState({ missedUnseenCount: Math.max(0, Number(remainingUnseen) || 0), items });
    },
  });
}

async function runMutation<T>(operation: () => Promise<T>): Promise<T | undefined> {
  if (mutationInFlight) throw new Error("A call history change is already in progress.");
  mutationInFlight = true;
  try { return await operation(); }
  finally { mutationInFlight = false; }
}

export const callsStore = {
  subscribe(listener: () => void) { ensureSocket(); listeners.add(listener); return () => listeners.delete(listener); },
  getState() { ensureSocket(); return state; },
  fetch({ refresh = false } = {}) { return fetchPage(1, refresh); },
  loadMore() {
    if (state.loadingMore || state.loading || !state.hasMore) return Promise.resolve(state.items);
    return fetchPage(state.page + 1);
  },
  deleteOne(id: string) {
    return runMutation(async () => {
      const ownerUserId = activeUserId;
      const previous = state.items;
      const items = previous.filter((item) => item.id !== id && item.callId !== id);
      setState({ items, missedUnseenCount: recomputeMissed(items) });
      try { await callsApi.deleteCallHistoryItem(id); }
      catch (error) { if (activeUserId === ownerUserId) setState({ items: previous, missedUnseenCount: recomputeMissed(previous) }); throw error; }
    });
  },
  bulkDelete(ids: string[]) {
    return runMutation(async () => {
      const ownerUserId = activeUserId;
      const selected = new Set(ids);
      const previous = state.items;
      const items = previous.filter((item) => !selected.has(item.id) && !selected.has(item.callId));
      setState({ items, missedUnseenCount: recomputeMissed(items) });
      try { await callsApi.bulkDeleteCallHistory(ids); }
      catch (error) { if (activeUserId === ownerUserId) setState({ items: previous, missedUnseenCount: recomputeMissed(previous) }); throw error; }
    });
  },
  clear() {
    return runMutation(async () => {
      const ownerUserId = activeUserId;
      const previous = state.items;
      setState({ items: [], missedUnseenCount: 0, hasMore: false, page: 1 });
      try { await callsApi.clearCallHistory(); }
      catch (error) { if (activeUserId === ownerUserId) setState({ items: previous, missedUnseenCount: recomputeMissed(previous), hasMore: previous.length >= PAGE_SIZE }); throw error; }
    });
  },
  markMissedSeen() {
    return runMutation(async () => {
      const ownerUserId = activeUserId;
      missedCountGeneration += 1;
      const previous = state.items;
      setState({ missedUnseenCount: 0, items: previous.map((item) => item.status === "missed" && item.direction === "incoming" ? { ...item, seen: true } : item) });
      try {
        const response = await callsApi.markMissedCallsSeen();
        if (typeof response?.remainingUnseen === "number") setState({ missedUnseenCount: response.remainingUnseen });
      } catch (error) {
        if (activeUserId === ownerUserId) {
          setState({ items: previous, missedUnseenCount: recomputeMissed(previous) });
          void refreshMissedUnseenCount().catch(() => {});
        }
        throw error;
      }
    });
  },
};
