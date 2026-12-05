import { useSyncExternalStore } from "react";
import {
  chatPreferencesApi,
  DEFAULT_CHAT_PREFERENCES,
  type ChatPreferences,
} from "../api/chatPreferences.api";

type State = {
  original: ChatPreferences;
  draft: ChatPreferences;
  loading: boolean;
  saving: boolean;
  loaded: boolean;
  error: string | null;
};

const initial: State = {
  original: { ...DEFAULT_CHAT_PREFERENCES },
  draft: { ...DEFAULT_CHAT_PREFERENCES },
  loading: false,
  saving: false,
  loaded: false,
  error: null,
};
let state = initial;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const setState = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  emit();
};
const isDirty = (draft: ChatPreferences, original: ChatPreferences) =>
  draft.enterToSend !== original.enterToSend ||
  draft.largeEmoji !== original.largeEmoji ||
  draft.autoScroll !== original.autoScroll;

export const chatPreferencesStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getState: () => state,
  async load() {
    if (state.loading || state.saving) return;
    setState({ loading: true, error: null });
    try {
      const prefs = await chatPreferencesApi.get();
      setState({ original: prefs, draft: prefs, loaded: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load chat preferences.";
      setState({ error: message });
    } finally {
      setState({ loading: false });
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
    const submitted = { ...state.draft };
    setState({ saving: true, error: null });
    try {
      const saved = await chatPreferencesApi.update(submitted);
      setState({ original: saved, draft: isDirty(state.draft, submitted) ? state.draft : saved, loaded: true });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save chat preferences.";
      setState({ error: message });
      return false;
    } finally {
      setState({ saving: false });
    }
  },
};

export function useChatPreferences() {
  return useSyncExternalStore(chatPreferencesStore.subscribe, chatPreferencesStore.getState, chatPreferencesStore.getState);
}
