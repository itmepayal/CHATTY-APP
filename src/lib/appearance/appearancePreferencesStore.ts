import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  appearanceApi,
  type AppearancePreferences as ServerAppearance,
  type AppearanceUpdate,
} from "../api/appearance.api";
import { authState } from "../storage/authState";
import { notificationSocket } from "../realtime/notificationSocket";
import { toast } from "../../components/toast";

export type MobileAppearance = {
  fontSize: "small" | "medium" | "large";
  bubble: "round" | "soft" | "sharp";
  spacing: "cozy" | "compact";
  timestamps: boolean;
  timeFormat: "12h" | "24h";
};
export type MobileAppearanceKey = keyof MobileAppearance;

export const MOBILE_APPEARANCE_DEFAULTS: MobileAppearance = {
  fontSize: "medium",
  bubble: "round",
  spacing: "cozy",
  timestamps: true,
  timeFormat: "12h",
};

const STORAGE_KEY = "app-appearance";
type Listener = () => void;
let state = { ...MOBILE_APPEARANCE_DEFAULTS };
let confirmed = { ...MOBILE_APPEARANCE_DEFAULTS };
let version = 0;
let listeners = new Set<Listener>();
let started = false;
let remoteLoaded = false;
let requestSequence = 0;
let mutationClock = 0;
let revisions: Record<MobileAppearanceKey, number> = {
  fontSize: 0,
  bubble: 0,
  spacing: 0,
  timestamps: 0,
  timeFormat: 0,
};
const queues: Partial<Record<MobileAppearanceKey, Promise<unknown>>> = {};

const emit = () => listeners.forEach((listener) => listener());
const publish = (next: MobileAppearance) => {
  state = next;
  emit();
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
};

function fromServer(value: ServerAppearance): MobileAppearance {
  return {
    fontSize: value.fontSize === "sm" ? "small" : value.fontSize === "lg" ? "large" : "medium",
    bubble: value.bubbleStyle === "soft" ? "soft" : value.bubbleStyle === "sharp" ? "sharp" : "round",
    spacing: value.density === "compact" ? "compact" : "cozy",
    timestamps: value.showTimestamps,
    timeFormat: value.timeFormat,
  };
}

function toServer<K extends MobileAppearanceKey>(key: K, value: MobileAppearance[K]): AppearanceUpdate {
  switch (key) {
    case "fontSize":
      return { fontSize: value === "small" ? "sm" : value === "large" ? "lg" : "md" };
    case "bubble":
      return { bubbleStyle: value === "round" ? "rounded" : value as "soft" | "sharp" };
    case "spacing":
      return { density: value === "cozy" ? "comfortable" : "compact" };
    case "timestamps":
      return { showTimestamps: value as boolean };
    case "timeFormat":
      return { timeFormat: value as "12h" | "24h" };
  }
}

function applyServer(snapshot: ServerAppearance) {
  if (snapshot.version < version) return false;
  const next = fromServer(snapshot);
  version = snapshot.version;
  remoteLoaded = true;
  confirmed = next;
  mutationClock++;
  revisions = Object.fromEntries(Object.keys(revisions).map((key) => [key, mutationClock])) as Record<MobileAppearanceKey, number>;
  publish(next);
  return true;
}

async function load() {
  const sequence = ++requestSequence;
  try {
    const remote = await appearanceApi.get();
    if (sequence === requestSequence) applyServer(remote);
  } catch {
    // Keep the account's last cached settings available while offline.
  }
}

function start() {
  if (started) return;
  started = true;
  void AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
    if (raw && !remoteLoaded && version === 0) {
      try {
        const cached = { ...MOBILE_APPEARANCE_DEFAULTS, ...JSON.parse(raw) } as MobileAppearance;
        state = cached;
        confirmed = cached;
        emit();
      } catch {}
    }
  }).catch(() => {});
  notificationSocket.subscribe({
    onAppearanceUpdated(payload) {
      const raw = payload?.appearance;
      if (!raw || typeof raw !== "object") return;
      const candidate = raw as Partial<ServerAppearance>;
      if (
        !["sm", "md", "lg"].includes(candidate.fontSize ?? "") ||
        !["rounded", "soft", "sharp"].includes(candidate.bubbleStyle ?? "") ||
        !["comfortable", "compact"].includes(candidate.density ?? "") ||
        typeof candidate.showTimestamps !== "boolean" ||
        !["12h", "24h"].includes(candidate.timeFormat ?? "")
      ) return;
      requestSequence++;
      applyServer({ ...candidate, theme: "light", version: Number(payload.version ?? candidate.version ?? 0), updatedAt: payload.updatedAt ?? null } as ServerAppearance);
    },
    onConnected: () => void load(),
  });
  authState.subscribe((authenticated) => {
    if (authenticated === false) {
      requestSequence++;
      version = 0;
      remoteLoaded = false;
      confirmed = { ...MOBILE_APPEARANCE_DEFAULTS };
      revisions = { fontSize: 0, bubble: 0, spacing: 0, timestamps: 0, timeFormat: 0 };
      publish({ ...MOBILE_APPEARANCE_DEFAULTS });
    } else if (authenticated === true) void load();
  });
  AppState.addEventListener("change", (status) => {
    if (status === "active") void load();
  });
  void load();
}

export const appearancePreferencesStore = {
  startRealtime: start,
  subscribe(listener: Listener) {
    listeners.add(listener);
    start();
    return () => listeners.delete(listener);
  },
  getState: () => state,
  async update<K extends MobileAppearanceKey>(key: K, value: MobileAppearance[K]) {
    requestSequence++;
    const revision = (revisions[key] = ++mutationClock);
    publish({ ...state, [key]: value });
    const previous = queues[key] ?? Promise.resolve();
    const request = previous.catch(() => {}).then(async () => {
      const saved = await appearanceApi.update(toServer(key, value));
      if (saved.version >= version) {
        version = saved.version;
        confirmed = fromServer(saved);
        if (revisions[key] === revision) publish({ ...state, [key]: confirmed[key] });
      }
      return saved;
    }).catch((error) => {
      if (revisions[key] === revision) publish({ ...state, [key]: confirmed[key] });
      toast.error("Could not sync this appearance setting. Your previous value was restored.");
      throw error;
    });
    queues[key] = request;
    await request.catch(() => {});
  },
  async reset() {
    requestSequence++;
    const nextRevision = Object.fromEntries(Object.keys(revisions).map((key) => [key, (revisions[key as MobileAppearanceKey] = ++mutationClock)])) as Record<MobileAppearanceKey, number>;
    publish({ ...MOBILE_APPEARANCE_DEFAULTS });
    try {
      const saved = await appearanceApi.update({
        fontSize: "md",
        bubbleStyle: "rounded",
        density: "comfortable",
        showTimestamps: true,
        timeFormat: "12h",
      });
      if (saved.version >= version) {
        version = saved.version;
        confirmed = fromServer(saved);
        if (Object.keys(nextRevision).every((key) => revisions[key as MobileAppearanceKey] === nextRevision[key as MobileAppearanceKey])) publish(confirmed);
      }
    } catch {
      publish(confirmed);
      toast.error("Could not reset appearance settings. Your saved values were restored.");
    }
  },
};

export function useAppearancePreferences() {
  return useSyncExternalStore(appearancePreferencesStore.subscribe, appearancePreferencesStore.getState, appearancePreferencesStore.getState);
}
