import { useSyncExternalStore } from "react";
import {
  chatPreferencesApi,
  DEFAULT_CHAT_PREFERENCES,
  type ChatPreferences,
  type ChatPreferencesSnapshot,
} from "../api/chatPreferences.api";
import { notificationSocket } from "../realtime/notificationSocket";
import { authState } from "../storage/authState";

type State = {
  original: ChatPreferences;
  draft: ChatPreferences;
  version: number;
  updatedAt: string | null;
  loading: boolean;
  saving: boolean;
  loaded: boolean;
  error: string | null;
};

const initial: State = {
  original: { ...DEFAULT_CHAT_PREFERENCES },
  draft: { ...DEFAULT_CHAT_PREFERENCES },
  version: 0,
  updatedAt: null,
  loading: false,
  saving: false,
  loaded: false,
  error: null,
};
let state = initial;
let loadSequence = 0;
let sessionEpoch = 0;
let socketUnsubscribe: (() => void) | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const setState = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  emit();
};
const preferenceKeys = Object.keys(DEFAULT_CHAT_PREFERENCES) as (keyof ChatPreferences)[];

const isDirty = (draft: ChatPreferences, original: ChatPreferences) =>
  preferenceKeys.some((key) => draft[key] !== original[key]);

function applySnapshot(snapshot: ChatPreferencesSnapshot) {
  if (snapshot.version < state.version) return false;

  const original: ChatPreferences = {
    enterToSend: snapshot.enterToSend,
    largeEmoji: snapshot.largeEmoji,
    autoScroll: snapshot.autoScroll,
  };
  const draft = { ...original };
  for (const key of preferenceKeys) {
    // Keep deliberate unsaved edits, but clear a dirty bit when the server
    // confirms that value (including the originating device's socket echo).
    if (state.draft[key] !== state.original[key] && state.draft[key] !== original[key]) {
      draft[key] = state.draft[key];
    }
  }
  setState({
    original,
    draft,
    version: snapshot.version,
    updatedAt: snapshot.updatedAt,
    loaded: true,
  });
  return true;
}

function attachRealtime() {
  if (socketUnsubscribe) return;
  socketUnsubscribe = notificationSocket.subscribe({
    onChatPreferencesUpdated(payload) {
      if (payload?.preferences && typeof payload.preferences === "object") {
        loadSequence += 1;
        setState({ loading: false });
        applySnapshot({
          ...(payload.preferences as ChatPreferences),
          version: Number(payload.version || 0),
          updatedAt: payload.updatedAt ?? null,
        });
      }
    },
    onConnected() {
      if (state.loaded && !state.saving) void chatPreferencesStore.load();
    },
  });
  authState.subscribe((authenticated) => {
    if (authenticated === false) chatPreferencesStore.reset();
  });
}

export const chatPreferencesStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getState: () => state,
  async load() {
    attachRealtime();
    if (state.loading) return;
    const sequence = ++loadSequence;
    setState({ loading: true, error: null });
    try {
      const snapshot = await chatPreferencesApi.get();
      if (sequence === loadSequence) applySnapshot(snapshot);
    } catch (error) {
      if (sequence === loadSequence) {
        const message = error instanceof Error ? error.message : "Could not load chat preferences.";
        setState({ error: message });
      }
    } finally {
      if (sequence === loadSequence) setState({ loading: false });
    }
  },
  set<K extends keyof ChatPreferences>(key: K, value: ChatPreferences[K]) {
    setState({ draft: { ...state.draft, [key]: value }, error: null });
  },
  resetDraft() {
    setState({ draft: { ...DEFAULT_CHAT_PREFERENCES }, error: null });
  },
  async save() {
    if (state.saving || !isDirty(state.draft, state.original)) return;
    const requestEpoch = sessionEpoch;
    const submitted = { ...state.draft };
    const patch = Object.fromEntries(
      preferenceKeys
        .filter((key) => submitted[key] !== state.original[key])
        .map((key) => [key, submitted[key]]),
    ) as Partial<ChatPreferences>;
    setState({ saving: true, error: null });
    try {
      const saved = await chatPreferencesApi.update(patch);
      if (requestEpoch !== sessionEpoch) return false;
      applySnapshot(saved);
      return true;
    } catch (error) {
      if (requestEpoch !== sessionEpoch) return false;
      const message = error instanceof Error ? error.message : "Could not save chat preferences.";
      setState({ error: message });
      return false;
    } finally {
      if (requestEpoch === sessionEpoch) setState({ saving: false });
    }
  },
  applyRemoteUpdate(snapshot: ChatPreferencesSnapshot) {
    applySnapshot(snapshot);
  },
  reset() {
    sessionEpoch += 1;
    loadSequence += 1;
    setState({ ...initial, original: { ...initial.original }, draft: { ...initial.draft } });
  },
};

export function useChatPreferences() {
  return useSyncExternalStore(chatPreferencesStore.subscribe, chatPreferencesStore.getState, chatPreferencesStore.getState);
}
