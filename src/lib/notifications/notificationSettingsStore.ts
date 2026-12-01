import { useSyncExternalStore } from "react";
import { apiErrorMessage } from "../api/auth.api";
import {
  type CoreNotificationSettingsPatch,
  type MutedTargetItem,
  type NotificationPreferencesData,
  type NotificationPreferencesPatch,
  type NotificationSettingsBundle,
  type NotificationSettingsData,
  normalizeNotificationPreferences,
  normalizeNotificationSettings,
  notificationsApi,
  setNotificationsSocketIdProvider,
} from "../api/notifications.api";
import { notificationSocket } from "../realtime/notificationSocket";
import {
  clearNotificationSettingsCache,
  hasStoredPreviewPrivacy,
  loadCachedNotificationBundle,
  loadLocalNotificationPrefs,
  saveCachedNotificationBundle,
  saveLocalNotificationPrefs,
  LOCAL_NOTIFICATION_PREFS_DEFAULTS,
  type LocalNotificationPrefs,
} from "./notificationLocalPrefs";
import type { PreviewPrivacy } from "../api/notifications.api";

export type NotificationSettingsStoreState = {
  settings: NotificationSettingsData;
  preferences: NotificationPreferencesData;
  localPrefs: LocalNotificationPrefs;
  mutedItems: MutedTargetItem[];
  loading: boolean;
  refreshing: boolean;
  loadingMuted: boolean;
  savingCount: number;
  lastSavedAt: number | null;
  isLoaded: boolean;
  offline: boolean;
  error?: string;
  saveError?: string;
  mutedError?: string;
};

const DEFAULT_SETTINGS = normalizeNotificationSettings({});
const DEFAULT_PREFERENCES = normalizeNotificationPreferences({});

const INITIAL_STATE: NotificationSettingsStoreState = {
  settings: DEFAULT_SETTINGS,
  preferences: DEFAULT_PREFERENCES,
  localPrefs: { ...LOCAL_NOTIFICATION_PREFS_DEFAULTS },
  mutedItems: [],
  loading: false,
  refreshing: false,
  loadingMuted: false,
  savingCount: 0,
  lastSavedAt: null,
  isLoaded: false,
  offline: false,
  error: undefined,
  saveError: undefined,
  mutedError: undefined,
};

let state: NotificationSettingsStoreState = { ...INITIAL_STATE };
const listeners = new Set<() => void>();
let loadSeq = 0;
let mutedSeq = 0;
let volumeTimer: ReturnType<typeof setTimeout> | null = null;
let volumeAnchorValue: number | null = null;
let socketUnsubscribe: (() => void) | null = null;

const emit = () => {
  for (const listener of listeners) {
    listener();
  }
};

const setState = (
  updater:
    | Partial<NotificationSettingsStoreState>
    | ((
        prev: NotificationSettingsStoreState,
      ) => NotificationSettingsStoreState),
) => {
  state =
    typeof updater === "function" ? updater(state) : { ...state, ...updater };
  emit();
};

const isNetworkFailure = (err: unknown): boolean => {
  const e = err as { response?: unknown; code?: string; message?: string };
  if (e?.response) return false;
  const msg = String(e?.message || "").toLowerCase();
  return (
    e?.code === "ERR_NETWORK" ||
    e?.code === "ECONNABORTED" ||
    e?.code === "ETIMEDOUT" ||
    msg.includes("network") ||
    msg.includes("timeout") ||
    msg.includes("offline")
  );
};

const formatSettingsError = (err: unknown, fallback: string): string => {
  const e = err as {
    response?: { status?: number; data?: any };
    code?: string;
    message?: string;
  };
  const status = e?.response?.status;
  const data = e?.response?.data;
  const serverMsg =
    data?.message ||
    data?.error ||
    data?.errors?.[0]?.message ||
    data?.issues?.[0]?.message;

  if (status === 401) {
    return serverMsg || "Your session expired. Please sign in again.";
  }
  if (status === 403) {
    return (
      serverMsg ||
      "You do not have permission to update these notification settings."
    );
  }
  if (status === 422 || status === 400) {
    return serverMsg || "Invalid notification setting value provided.";
  }
  if (typeof status === "number" && status >= 500) {
    return serverMsg || "Server error while syncing notification settings.";
  }
  const msgLower = String(e?.message || "").toLowerCase();
  if (
    e?.code === "ECONNABORTED" ||
    e?.code === "ETIMEDOUT" ||
    msgLower.includes("timeout")
  ) {
    return "Request timed out. Your previous setting was restored.";
  }
  if (isNetworkFailure(err)) {
    return "Network error — check your connection and try again.";
  }
  return apiErrorMessage(err, fallback);
};

const attachRealtimeListeners = () => {
  setNotificationsSocketIdProvider(() => notificationSocket.getSocketId());
  if (socketUnsubscribe) return;
  socketUnsubscribe = notificationSocket.subscribe({
    onConnected() {
      if (state.isLoaded && state.savingCount === 0) {
        void notificationSettingsStore.loadSettings({ refresh: true });
      }
    },
    onSettingsUpdated({ settings }) {
      if (!settings || typeof settings !== "object") return;
      const incoming = settings as Partial<NotificationSettingsData>;
      setState((prev) => {
        const nextSettings = normalizeNotificationSettings({
          ...prev.settings,
          ...incoming,
        });
        void saveCachedNotificationBundle({
          settings: nextSettings,
          preferences: prev.preferences,
        });
        return { ...prev, settings: nextSettings };
      });
    },
    onPreferencesUpdated({ preferences }) {
      if (!preferences || typeof preferences !== "object") return;
      const incoming = preferences as Partial<NotificationPreferencesData>;
      setState((prev) => {
        const nextPrefs = normalizeNotificationPreferences({
          ...prev.preferences,
          ...incoming,
        });
        void saveCachedNotificationBundle({
          settings: prev.settings,
          preferences: nextPrefs,
        });
        return { ...prev, preferences: nextPrefs };
      });
      if (
        Array.isArray((preferences as any).mutedConversations) ||
        Array.isArray((preferences as any).mutedGroups)
      ) {
        void notificationSettingsStore.refreshMutedDetails();
      }
    },
  });
};

const detachRealtimeListeners = () => {
  if (socketUnsubscribe) {
    socketUnsubscribe();
    socketUnsubscribe = null;
  }
};

const mergeWithLocalPrefs = (
  bundle: NotificationSettingsBundle,
  localPrefs: LocalNotificationPrefs,
): NotificationSettingsBundle => ({
  settings: {
    ...bundle.settings,
    vibrationEnabled: localPrefs.vibrationEnabled,
    ringtone: localPrefs.ringtone,
    previewPrivacy: localPrefs.previewPrivacy,
    inAppNotifications: localPrefs.inAppNotifications,
    pushNotifications: localPrefs.pushNotifications,
  },
  preferences: {
    ...bundle.preferences,
    vibrationEnabled: localPrefs.vibrationEnabled,
    previewPrivacy: localPrefs.previewPrivacy,
    inAppNotifications: localPrefs.inAppNotifications,
    pushNotifications: localPrefs.pushNotifications,
  },
});

export const notificationSettingsStore = {
  getState(): NotificationSettingsStoreState {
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
  },

  stopRealtime() {
    detachRealtimeListeners();
  },

  async loadSettings({ refresh = false }: { refresh?: boolean } = {}) {
    attachRealtimeListeners();
    if (!refresh && state.savingCount > 0) return null;
    const seq = ++loadSeq;

    // Immediately show locally persisted/cached values if not yet loaded
    if (!state.isLoaded) {
      const [localPrefs, cachedBundle] = await Promise.all([
        loadLocalNotificationPrefs(),
        loadCachedNotificationBundle(),
      ]);
      if (seq !== loadSeq) return null;

      if (cachedBundle) {
        const merged = mergeWithLocalPrefs(cachedBundle, localPrefs);
        setState({
          settings: merged.settings,
          preferences: merged.preferences,
          localPrefs,
          isLoaded: true,
        });
      } else {
        setState({ localPrefs });
      }
    }

    setState({
      loading: !refresh && !state.isLoaded,
      refreshing: refresh || state.isLoaded,
      error: undefined,
      saveError: undefined,
    });

    try {
      const [serverBundle, loadedLocalPrefs, hasExplicitPrivacy] =
        await Promise.all([
          notificationsApi.getNotificationSettings(),
          loadLocalNotificationPrefs(),
          hasStoredPreviewPrivacy(),
        ]);
      if (seq !== loadSeq) return null;

      const localPrefs: LocalNotificationPrefs =
        !hasExplicitPrivacy && serverBundle.settings.showPreview === false
          ? { ...loadedLocalPrefs, previewPrivacy: "hidden" }
          : loadedLocalPrefs;

      const merged = mergeWithLocalPrefs(serverBundle, localPrefs);
      await saveCachedNotificationBundle(serverBundle);

      setState({
        settings: merged.settings,
        preferences: merged.preferences,
        localPrefs,
        loading: false,
        refreshing: false,
        isLoaded: true,
        offline: false,
        error: undefined,
      });

      void notificationSettingsStore.refreshMutedDetails();
      return merged;
    } catch (e: unknown) {
      if (seq !== loadSeq) return null;
      const offline = isNetworkFailure(e);
      const msg = offline
        ? "Offline — showing last saved preferences. Changes cannot sync until reconnected."
        : formatSettingsError(e, "Could not load notification preferences.");
      setState({
        loading: false,
        refreshing: false,
        offline,
        error: msg,
      });
      return null;
    }
  },

  async refreshMutedDetails() {
    const seq = ++mutedSeq;
    const convIds = state.preferences.mutedConversations ?? [];
    const groupIds = state.preferences.mutedGroups ?? [];

    if (convIds.length === 0 && groupIds.length === 0) {
      setState({ mutedItems: [], loadingMuted: false, mutedError: undefined });
      return [];
    }

    setState({ loadingMuted: true, mutedError: undefined });
    try {
      const items = await notificationsApi.resolveMutedTargets(
        convIds,
        groupIds,
      );
      if (seq !== mutedSeq) return items;
      setState({
        mutedItems: items,
        loadingMuted: false,
        mutedError: undefined,
      });
      return items;
    } catch (e: unknown) {
      if (seq !== mutedSeq) return [];
      setState({
        loadingMuted: false,
        mutedError: formatSettingsError(
          e,
          "Could not load muted conversation names.",
        ),
      });
      return [];
    }
  },

  async updateCoreSetting<K extends keyof CoreNotificationSettingsPatch>(
    key: K,
    value: NonNullable<CoreNotificationSettingsPatch[K]>,
  ): Promise<boolean> {
    if (key === "soundVolume" && typeof value === "number") {
      const clamped = Math.max(0, Math.min(100, Math.round(value)));
      if (volumeAnchorValue === null) {
        volumeAnchorValue = state.settings.soundVolume;
      }
      setState((prev) => ({
        ...prev,
        saveError: undefined,
        settings: { ...prev.settings, soundVolume: clamped },
      }));

      if (volumeTimer) clearTimeout(volumeTimer);
      return new Promise<boolean>((resolve) => {
        volumeTimer = setTimeout(async () => {
          const rollbackVal = volumeAnchorValue ?? clamped;
          volumeAnchorValue = null;
          volumeTimer = null;

          const ok = await notificationSettingsStore._persistCoreSetting(
            "soundVolume",
            clamped,
            rollbackVal,
          );
          resolve(ok);
        }, 400);
      });
    }

    const prevVal = state.settings[key];
    setState((prev) => ({
      ...prev,
      saveError: undefined,
      settings: { ...prev.settings, [key]: value },
    }));
    return notificationSettingsStore._persistCoreSetting(
      key,
      value,
      prevVal as NonNullable<CoreNotificationSettingsPatch[K]>,
    );
  },

  async _persistCoreSetting<K extends keyof CoreNotificationSettingsPatch>(
    key: K,
    value: NonNullable<CoreNotificationSettingsPatch[K]>,
    rollbackValue: NonNullable<CoreNotificationSettingsPatch[K]>,
  ): Promise<boolean> {
    loadSeq += 1; // prevent in-flight stale GET from overwriting newer save
    setState((prev) => ({ ...prev, savingCount: prev.savingCount + 1 }));

    try {
      const updated = await notificationsApi.updateNotificationSettings({
        [key]: value,
      });
      setState((prev) => {
        const nextSettings = {
          ...prev.settings,
          [key]: updated[key],
        };
        void saveCachedNotificationBundle({
          settings: nextSettings,
          preferences: prev.preferences,
        });
        return {
          ...prev,
          settings: nextSettings,
          savingCount: Math.max(0, prev.savingCount - 1),
          lastSavedAt: Date.now(),
          offline: false,
          saveError: undefined,
        };
      });
      return true;
    } catch (e: unknown) {
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, [key]: rollbackValue },
        savingCount: Math.max(0, prev.savingCount - 1),
        offline: isNetworkFailure(e),
        saveError: formatSettingsError(
          e,
          "Could not update notification setting.",
        ),
      }));
      return false;
    }
  },

  async updatePreference<K extends keyof NotificationPreferencesPatch>(
    key: K,
    value: NotificationPreferencesPatch[K],
  ): Promise<boolean> {
    return notificationSettingsStore.updatePreferences({
      [key]: value,
    } as NotificationPreferencesPatch);
  },

  async updatePreferences(
    patch: NotificationPreferencesPatch,
  ): Promise<boolean> {
    const keys = Object.keys(patch) as (keyof NotificationPreferencesPatch)[];
    if (keys.length === 0) return true;

    const rollbackSlice: Partial<NotificationPreferencesData> = {};
    for (const k of keys) {
      (rollbackSlice as any)[k] = state.preferences[k];
    }

    loadSeq += 1;
    setState((prev) => ({
      ...prev,
      saveError: undefined,
      savingCount: prev.savingCount + 1,
      preferences: { ...prev.preferences, ...patch },
      settings:
        patch.masterEnabled !== undefined
          ? { ...prev.settings, masterEnabled: patch.masterEnabled }
          : prev.settings,
    }));

    try {
      const updated =
        await notificationsApi.updateNotificationPreferences(patch);
      setState((prev) => {
        const nextPrefs = { ...prev.preferences };
        for (const k of keys) {
          (nextPrefs as any)[k] = (updated as any)[k];
        }
        const nextSettings =
          patch.masterEnabled !== undefined
            ? { ...prev.settings, masterEnabled: updated.masterEnabled }
            : prev.settings;
        void saveCachedNotificationBundle({
          settings: nextSettings,
          preferences: nextPrefs,
        });
        return {
          ...prev,
          settings: nextSettings,
          preferences: nextPrefs,
          savingCount: Math.max(0, prev.savingCount - 1),
          lastSavedAt: Date.now(),
          offline: false,
          saveError: undefined,
        };
      });
      return true;
    } catch (e: unknown) {
      setState((prev) => ({
        ...prev,
        preferences: { ...prev.preferences, ...rollbackSlice },
        settings:
          rollbackSlice.masterEnabled !== undefined
            ? { ...prev.settings, masterEnabled: rollbackSlice.masterEnabled }
            : prev.settings,
        savingCount: Math.max(0, prev.savingCount - 1),
        offline: isNetworkFailure(e),
        saveError: formatSettingsError(
          e,
          "Could not update notification preference.",
        ),
      }));
      return false;
    }
  },

  async toggleMasterNotifications(enabled: boolean): Promise<boolean> {
    return notificationSettingsStore.updatePreference("masterEnabled", enabled);
  },

  async enableAllNotifications(): Promise<boolean> {
    return notificationSettingsStore.toggleMasterNotifications(true);
  },

  async disableAllNotifications(): Promise<boolean> {
    return notificationSettingsStore.toggleMasterNotifications(false);
  },

  async setPreviewPrivacy(privacy: PreviewPrivacy): Promise<boolean> {
    await notificationSettingsStore.updateLocalPref("previewPrivacy", privacy);
    const desiredShowPreview = privacy !== "hidden";
    if (state.settings.showPreview !== desiredShowPreview) {
      return notificationSettingsStore.updateCoreSetting(
        "showPreview",
        desiredShowPreview,
      );
    }
    return true;
  },

  async updateLocalPref<K extends keyof LocalNotificationPrefs>(
    key: K,
    value: LocalNotificationPrefs[K],
  ): Promise<LocalNotificationPrefs> {
    setState((prev) => {
      const nextLocal = { ...prev.localPrefs, [key]: value };
      return {
        ...prev,
        localPrefs: nextLocal,
        lastSavedAt: Date.now(),
        settings: {
          ...prev.settings,
          ...(key in prev.settings ? { [key]: value } : {}),
        },
        preferences: {
          ...prev.preferences,
          ...(key in prev.preferences ? { [key]: value } : {}),
        },
      };
    });
    return saveLocalNotificationPrefs({ [key]: value });
  },

  async _mutateMuteTarget(
    targetId: string,
    type: "user" | "group",
    action: "mute" | "unmute",
  ): Promise<boolean> {
    const cleanId = targetId.trim();
    if (!cleanId) return false;

    const prevConv = state.preferences.mutedConversations;
    const prevGroups = state.preferences.mutedGroups;
    const prevItems = state.mutedItems;

    const addUnique = (arr: string[], val: string) =>
      arr.includes(val) ? arr : [...arr, val];

    setState((prev) => ({
      ...prev,
      mutedError: undefined,
      savingCount: prev.savingCount + 1,
      preferences: {
        ...prev.preferences,
        mutedConversations:
          type === "user"
            ? action === "mute"
              ? addUnique(prev.preferences.mutedConversations, cleanId)
              : prev.preferences.mutedConversations.filter((x) => x !== cleanId)
            : prev.preferences.mutedConversations,
        mutedGroups:
          type === "group"
            ? action === "mute"
              ? addUnique(prev.preferences.mutedGroups, cleanId)
              : prev.preferences.mutedGroups.filter((x) => x !== cleanId)
            : prev.preferences.mutedGroups,
      },
      mutedItems:
        action === "unmute"
          ? prev.mutedItems.filter((m) => !(m.id === cleanId && m.type === type))
          : prev.mutedItems,
    }));

    try {
      const updated =
        action === "mute"
          ? await notificationsApi.muteTarget(cleanId, type)
          : await notificationsApi.unmuteTarget(cleanId, type);

      setState((prev) => {
        const nextPrefs = {
          ...prev.preferences,
          mutedConversations: updated.mutedConversations,
          mutedGroups: updated.mutedGroups,
        };
        void saveCachedNotificationBundle({
          settings: prev.settings,
          preferences: nextPrefs,
        });
        return {
          ...prev,
          savingCount: Math.max(0, prev.savingCount - 1),
          lastSavedAt: Date.now(),
          preferences: nextPrefs,
        };
      });

      if (action === "mute") {
        void notificationSettingsStore.refreshMutedDetails();
      }
      return true;
    } catch (e: unknown) {
      setState((prev) => ({
        ...prev,
        savingCount: Math.max(0, prev.savingCount - 1),
        preferences: {
          ...prev.preferences,
          mutedConversations: prevConv,
          mutedGroups: prevGroups,
        },
        mutedItems: prevItems,
        mutedError: formatSettingsError(
          e,
          action === "mute"
            ? "Could not mute conversation."
            : "Could not unmute conversation.",
        ),
      }));
      return false;
    }
  },

  async muteTarget(
    targetId: string,
    type: "user" | "group" = "user",
  ): Promise<boolean> {
    return notificationSettingsStore._mutateMuteTarget(targetId, type, "mute");
  },

  async unmuteTarget(
    targetId: string,
    type: "user" | "group" = "user",
  ): Promise<boolean> {
    return notificationSettingsStore._mutateMuteTarget(
      targetId,
      type,
      "unmute",
    );
  },

  clearErrors() {
    if (state.error || state.saveError || state.mutedError) {
      setState({
        error: undefined,
        saveError: undefined,
        mutedError: undefined,
      });
    }
  },

  reset({ clearStorage = false }: { clearStorage?: boolean } = {}) {
    loadSeq += 1;
    mutedSeq += 1;
    if (volumeTimer) {
      clearTimeout(volumeTimer);
      volumeTimer = null;
    }
    volumeAnchorValue = null;
    detachRealtimeListeners();
    state = { ...INITIAL_STATE };
    emit();
    if (clearStorage) {
      void clearNotificationSettingsCache();
    }
  },
};

export function useNotificationSettingsStore(): NotificationSettingsStoreState {
  return useSyncExternalStore(
    notificationSettingsStore.subscribe,
    notificationSettingsStore.getState,
    notificationSettingsStore.getState,
  );
}
