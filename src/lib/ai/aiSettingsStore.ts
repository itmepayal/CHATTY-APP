import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

export type RewriteTone = "formal" | "casual" | "friendly" | "professional" | "persuasive" | "humorous" | "concise" | "shorter" | "expand";
export type AiSettings = { enabled: boolean; defaultTone: RewriteTone; highlightChanges: boolean; reduceMotion: boolean };
export const AI_SETTINGS_DEFAULTS: AiSettings = { enabled: true, defaultTone: "friendly", highlightChanges: true, reduceMotion: false };
const KEY = "chatty-ai-tools-settings-v1";
let state: AiSettings = AI_SETTINGS_DEFAULTS;
let loaded = false;
const listeners = new Set<() => void>();
let persistenceQueue: Promise<void> = Promise.resolve();
const emit = () => listeners.forEach((listener) => listener());

export const aiSettingsStore = {
  subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); },
  getState: () => state,
  isLoaded: () => loaded,
  async load() {
    if (loaded) return;
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) {
        const value = JSON.parse(raw) as Partial<AiSettings>;
        const tones: RewriteTone[] = ["formal", "casual", "friendly", "professional", "persuasive", "humorous", "concise", "shorter", "expand"];
        state = { ...AI_SETTINGS_DEFAULTS, ...value, defaultTone: tones.includes(value.defaultTone as RewriteTone) ? value.defaultTone as RewriteTone : AI_SETTINGS_DEFAULTS.defaultTone };
      }
    } catch { /* keep usable defaults; UI can still update local preferences */ }
    loaded = true; emit();
  },
  async set<K extends keyof AiSettings>(key: K, value: AiSettings[K]) {
    const previous = state;
    state = { ...state, [key]: value }; emit();
    const queued = persistenceQueue.then(async () => { await AsyncStorage.setItem(KEY, JSON.stringify(state)); });
    persistenceQueue = queued.catch(() => {});
    try { await queued; }
    catch (error) { if (state[key] === value) { state = { ...state, [key]: previous[key] }; emit(); } throw error; }
  },
  async reset() { state = AI_SETTINGS_DEFAULTS; emit(); const queued = persistenceQueue.then(async () => { await AsyncStorage.setItem(KEY, JSON.stringify(state)); }); persistenceQueue = queued.catch(() => {}); await queued; },
};

export function useAiSettings() {
  const settings = useSyncExternalStore(aiSettingsStore.subscribe, aiSettingsStore.getState, aiSettingsStore.getState);
  const loadedState = useSyncExternalStore(aiSettingsStore.subscribe, aiSettingsStore.isLoaded, aiSettingsStore.isLoaded);
  return { settings, loaded: loadedState };
}
