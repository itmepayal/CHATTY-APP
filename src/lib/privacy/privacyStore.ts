import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState, type AppStateStatus } from "react-native";
import { useSyncExternalStore } from "react";
import { apiErrorMessage } from "../api/auth.api";
import {
  type BlockedUserItem,
  type PrivacyContactItem,
  type PrivacyFavoriteItem,
  type PrivacyGroupSummary,
  type PrivacySettings,
  type PrivacyUpdatePatch,
  normalizePrivacySettings,
  privacyApi,
} from "../api/privacy.api";
import { notificationSocket } from "../realtime/notificationSocket";
import { toast } from "../../components/toast/toastService";
import { contactsStore } from "../contacts/contactsStore";
import { storiesStore } from "../stories/storiesStore";
import { badgesStore } from "../badges/badgesStore";

export type PrivacyStoreState = {
  privacy: PrivacySettings;
  privacyVersion: number;
  lastUpdatedAtMs: number;
  blockedUsers: BlockedUserItem[];
  favoriteUserIds: string[];
  favoriteContacts: PrivacyFavoriteItem[];
  loadingFavorites: boolean;
  favoritesLoaded: boolean;
  favoritesError?: string;
  savingFavoriteIds: string[];
  contacts: PrivacyContactItem[];
  groups: PrivacyGroupSummary[];
  loading: boolean;
  refreshing: boolean;
  loadingBlocked: boolean;
  loadingContacts: boolean;
  loadingGroups: boolean;
  savingCount: number;
  isLoaded: boolean;
  groupsLoaded: boolean;
  contactsLoaded: boolean;
  offline: boolean;
  lastSavedAt: number | null;
  error?: string;
  saveError?: string;
  blockedError?: string;
  contactsError?: string;
};

const PRIVACY_CACHE_KEY = "chatty.privacy.cache.v1";

const DEFAULT_PRIVACY = normalizePrivacySettings({});

const INITIAL_STATE: PrivacyStoreState = {
  privacy: DEFAULT_PRIVACY,
  privacyVersion: 0,
  lastUpdatedAtMs: 0,
  blockedUsers: [],
  favoriteUserIds: [],
  favoriteContacts: [],
  loadingFavorites: false,
  favoritesLoaded: false,
  favoritesError: undefined,
  savingFavoriteIds: [],
  contacts: [],
  groups: [],
  loading: false,
  refreshing: false,
  loadingBlocked: false,
  loadingContacts: false,
  loadingGroups: false,
  savingCount: 0,
  isLoaded: false,
  groupsLoaded: false,
  contactsLoaded: false,
  offline: false,
  lastSavedAt: null,
  error: undefined,
  saveError: undefined,
  blockedError: undefined,
  contactsError: undefined,
};

let state: PrivacyStoreState = { ...INITIAL_STATE };
const listeners = new Set<() => void>();
const privacySyncListeners = new Set<(p: PrivacySettings) => void>();

let loadSeq = 0;
let blockedSeq = 0;
let relationSeq = 0;
let contactsSeq = 0;
let groupsSeq = 0;
let favoritesSeq = 0;
let socketUnsubscribe: (() => void) | null = null;
let appStateSub: { remove?: () => void } | null = null;
let lastAppState: AppStateStatus =
  (AppState?.currentState as AppStateStatus) || "active";

const unwrapPrivacyPayload = (raw: unknown): {
  data: Record<string, unknown> | null;
  version: number;
  updatedAtMs: number;
} => {
  if (!raw || typeof raw !== "object") {
    return { data: null, version: 0, updatedAtMs: 0 };
  }
  const obj = raw as Record<string, unknown>;
  const data =
    obj.settings && typeof obj.settings === "object"
      ? (obj.settings as Record<string, unknown>)
      : obj;
  const version =
    Number(obj.version ?? data.version ?? data.privacyVersion ?? 0) || 0;
  const rawTs = obj.updatedAt ?? data.updatedAt ?? data.privacyUpdatedAt;
  const parsedTs = rawTs ? Date.parse(String(rawTs)) : 0;
  return {
    data,
    version,
    updatedAtMs: Number.isFinite(parsedTs) ? parsedTs : 0,
  };
};

const shouldAcceptVersion = (version: number, updatedAtMs: number): boolean => {
  const curVersion = state.privacyVersion || 0;
  const curTs = state.lastUpdatedAtMs || 0;
  if (version > 0 && curVersion > 0) {
    if (version < curVersion) return false;
    if (version === curVersion && updatedAtMs > 0 && curTs > 0 && updatedAtMs < curTs) {
      return false;
    }
    return true;
  }
  if (updatedAtMs > 0 && curTs > 0 && updatedAtMs < curTs) {
    return false;
  }
  return true;
};

const emit = () => {
  for (const listener of listeners) {
    listener();
  }
};

const emitPrivacySync = (p: PrivacySettings) => {
  for (const fn of privacySyncListeners) {
    try {
      fn(p);
    } catch {}
  }
};

const setState = (
  updater:
    | Partial<PrivacyStoreState>
    | ((prev: PrivacyStoreState) => PrivacyStoreState),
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

const formatPrivacyError = (err: unknown, fallback: string): string => {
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
      "Authentication or permission check failed for this privacy action."
    );
  }
  if (status === 422 || status === 400) {
    return serverMsg || "Invalid privacy setting value provided.";
  }
  if (typeof status === "number" && status >= 500) {
    return serverMsg || "Server error while updating privacy settings.";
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

async function loadPrivacyCache(): Promise<PrivacySettings | null> {
  try {
    const raw = await AsyncStorage.getItem(PRIVACY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return normalizePrivacySettings(parsed);
  } catch {
    return null;
  }
}

async function savePrivacyCache(privacy: PrivacySettings): Promise<void> {
  try {
    await AsyncStorage.setItem(PRIVACY_CACHE_KEY, JSON.stringify(privacy));
  } catch {}
}

async function clearPrivacyCache(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PRIVACY_CACHE_KEY);
  } catch {}
}

const attachRealtimeListeners = () => {
  if (!appStateSub && typeof AppState?.addEventListener === "function") {
    appStateSub = AppState.addEventListener("change", (nextState) => {
      const wasBg = lastAppState !== "active";
      lastAppState = nextState;
      if (wasBg && nextState === "active" && state.isLoaded && state.savingCount === 0) {
        void privacyStore.fetchPrivacy({ refresh: true });
        void privacyStore.fetchBlockedUsers();
      }
    });
  }
  if (socketUnsubscribe) return;
  socketUnsubscribe = notificationSocket.subscribe({
    onConnected() {
      if (state.isLoaded && state.savingCount === 0) {
        void privacyStore.fetchPrivacy({ refresh: true });
        void privacyStore.fetchBlockedUsers();
      }
    },
    onPrivacyUpdated(incoming) {
      const { data, version, updatedAtMs } = unwrapPrivacyPayload(incoming);
      if (!data || !shouldAcceptVersion(version, updatedAtMs)) return;

      // App Lock is strictly device-local; never allow remote socket broadcasts to overwrite it
      const normalized = normalizePrivacySettings({
        ...state.privacy,
        ...data,
        appLockEnabled: state.privacy.appLockEnabled,
        appLockTimeout: state.privacy.appLockTimeout,
      });
      setState({
        privacy: normalized,
        privacyVersion: Math.max(state.privacyVersion || 0, version),
        lastUpdatedAtMs: Math.max(state.lastUpdatedAtMs || 0, updatedAtMs),
      });
      void savePrivacyCache(normalized);
      emitPrivacySync(normalized);
    },
    onBadgeVisibilityUpdated({ badgeVisibility, version, updatedAt }) {
      if (
        badgeVisibility !== "public" &&
        badgeVisibility !== "contacts" &&
        badgeVisibility !== "private"
      ) {
        return;
      }
      const v = Number(version || 0) || 0;
      const ts = updatedAt ? Date.parse(updatedAt) || 0 : 0;
      if (!shouldAcceptVersion(v, ts)) return;
      const normalized = normalizePrivacySettings({
        ...state.privacy,
        badgeVisibility,
      });
      setState({
        privacy: normalized,
        privacyVersion: Math.max(state.privacyVersion || 0, v),
        lastUpdatedAtMs: Math.max(state.lastUpdatedAtMs || 0, ts),
      });
      void savePrivacyCache(normalized);
      emitPrivacySync(normalized);
    },
    onRelationsUpdated({ blockedUsers, favorites }) {
      relationSeq += 1;
      if (Array.isArray(blockedUsers)) {
        for (const uid of blockedUsers) {
          contactsStore.purgeRelationshipCache(uid, { isBlockedByMe: true });
          storiesStore.removeUserFromFeed(uid);
          badgesStore.clearUserBadges(uid);
        }
        void privacyStore.fetchBlockedUsers();
      }
      if (Array.isArray(favorites)) {
        setState({ favoriteUserIds: [...new Set(favorites.map(String))] });
        if (state.favoritesLoaded) void privacyStore.fetchFavorites(true);
      }
    },
  });
};

const detachRealtimeListeners = () => {
  if (socketUnsubscribe) {
    socketUnsubscribe();
    socketUnsubscribe = null;
  }
  if (appStateSub) {
    appStateSub.remove?.();
    appStateSub = null;
  }
};

export const privacyStore = {
  getState(): PrivacyStoreState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  onPrivacySync(listener: (p: PrivacySettings) => void): () => void {
    privacySyncListeners.add(listener);
    return () => {
      privacySyncListeners.delete(listener);
    };
  },

  startRealtime() {
    attachRealtimeListeners();
  },

  stopRealtime() {
    detachRealtimeListeners();
  },

  applyExternalPrivacyPatch(patch: Partial<PrivacySettings>) {
    const next = normalizePrivacySettings({ ...state.privacy, ...patch });
    setState({ privacy: next, lastSavedAt: Date.now() });
    void savePrivacyCache(next);
  },

  async fetchPrivacy({
    refresh = false,
  }: { refresh?: boolean } = {}): Promise<PrivacySettings | null> {
    attachRealtimeListeners();
    if (!refresh && state.savingCount > 0) return null;
    const seq = ++loadSeq;

    if (!state.isLoaded) {
      const cached = await loadPrivacyCache();
      if (seq !== loadSeq) return null;
      if (cached) {
        setState({ privacy: cached, isLoaded: true });
        emitPrivacySync(cached);
      }
    }

    setState({
      loading: !refresh && !state.isLoaded,
      refreshing: refresh || state.isLoaded,
      error: undefined,
      saveError: undefined,
    });

    try {
      const next = await privacyApi.getPrivacy();
      if (seq !== loadSeq) return null;
      const nextVersion = Number(next.version || 0) || 0;
      const nextTs = next.updatedAt ? Date.parse(next.updatedAt) || 0 : 0;
      if (nextVersion > 0 && state.privacyVersion > 0 && nextVersion < state.privacyVersion) {
        setState({ loading: false, refreshing: false, offline: false, error: undefined });
        return state.privacy;
      }

      await savePrivacyCache(next);
      setState({
        privacy: next,
        privacyVersion: Math.max(state.privacyVersion || 0, nextVersion),
        lastUpdatedAtMs: Math.max(state.lastUpdatedAtMs || 0, nextTs),
        loading: false,
        refreshing: false,
        isLoaded: true,
        offline: false,
        error: undefined,
      });
      emitPrivacySync(next);
      return next;
    } catch (e: unknown) {
      if (seq !== loadSeq) return null;
      const offline = isNetworkFailure(e);
      setState({
        loading: false,
        refreshing: false,
        offline,
        error: offline
          ? "Offline — showing last saved privacy settings."
          : formatPrivacyError(e, "Failed to load privacy settings."),
      });
      return null;
    }
  },

  async fetchBlockedUsers(): Promise<BlockedUserItem[]> {
    const seq = ++blockedSeq;
    setState({ loadingBlocked: true, blockedError: undefined });
    try {
      const list = await privacyApi.getBlockedUsers();
      if (seq !== blockedSeq) return list;
      setState({
        blockedUsers: list,
        loadingBlocked: false,
        blockedError: undefined,
      });
      return list;
    } catch (e: unknown) {
      if (seq !== blockedSeq) return state.blockedUsers;
      setState({
        loadingBlocked: false,
        blockedError: formatPrivacyError(e, "Failed to load blocked contacts."),
      });
      return state.blockedUsers;
    }
  },

  async fetchMyRelations(): Promise<void> {
    const seq = ++relationSeq;
    try {
      const relations = await privacyApi.getMyRelations();
      if (seq !== relationSeq) return;
      setState({ favoriteUserIds: relations.favorites });
    } catch (e: unknown) {
      // Keep the last known relationship state; actions surface their own errors.
      console.warn("[privacyStore] failed to refresh user relations:", e);
    }
  },

  async fetchFavorites(force = false): Promise<PrivacyFavoriteItem[]> {
    if (!force && state.favoritesLoaded) return state.favoriteContacts;
    const seq = ++favoritesSeq;
    setState({ loadingFavorites: true, favoritesError: undefined });
    try {
      const list = await privacyApi.getFavorites();
      if (seq !== favoritesSeq) return list;
      setState({
        favoriteContacts: list,
        favoriteUserIds: list.map((contact) => contact.id),
        loadingFavorites: false,
        favoritesLoaded: true,
        favoritesError: undefined,
      });
      return list;
    } catch (e: unknown) {
      if (seq !== favoritesSeq) return state.favoriteContacts;
      const message = formatPrivacyError(e, "Failed to load favorites.");
      setState({ loadingFavorites: false, favoritesLoaded: true, favoritesError: message });
      return state.favoriteContacts;
    }
  },

  async fetchMyGroups(): Promise<PrivacyGroupSummary[]> {
    const seq = ++groupsSeq;
    setState({ loadingGroups: true });
    try {
      const list = await privacyApi.getMyGroups();
      if (seq !== groupsSeq) return list;
      setState({
        groups: list,
        loadingGroups: false,
        groupsLoaded: true,
      });
      return list;
    } catch {
      if (seq !== groupsSeq) return state.groups;
      setState({ loadingGroups: false, groupsLoaded: true });
      return state.groups;
    }
  },

  async fetchContacts(force = false): Promise<PrivacyContactItem[]> {
    if (!force && state.contactsLoaded && state.contacts.length > 0) {
      return state.contacts;
    }
    const seq = ++contactsSeq;
    setState({ loadingContacts: true, contactsError: undefined });
    try {
      const list = await privacyApi.getContacts();
      if (seq !== contactsSeq) return list;
      setState({
        contacts: list,
        loadingContacts: false,
        contactsLoaded: true,
        contactsError: undefined,
      });
      return list;
    } catch (e: unknown) {
      if (seq !== contactsSeq) return state.contacts;
      setState({
        loadingContacts: false,
        contactsError: formatPrivacyError(e, "Failed to load contacts."),
      });
      return state.contacts;
    }
  },

  async loadAll({ refresh = false }: { refresh?: boolean } = {}) {
    await Promise.all([
      privacyStore.fetchPrivacy({ refresh }),
      privacyStore.fetchBlockedUsers(),
      privacyStore.fetchMyGroups(),
    ]);
  },

  async setPrivacy<K extends keyof PrivacyUpdatePatch>(
    keyOrPatch: K | PrivacyUpdatePatch,
    value?: PrivacyUpdatePatch[K],
  ): Promise<boolean> {
    const patch: PrivacyUpdatePatch =
      typeof keyOrPatch === "string"
        ? ({ [keyOrPatch]: value } as PrivacyUpdatePatch)
        : { ...keyOrPatch };

    const keys = Object.keys(patch) as (keyof PrivacyUpdatePatch)[];
    if (keys.length === 0) return true;

    const rollbackSlice: Partial<PrivacySettings> = {};
    for (const k of keys) {
      if (k in state.privacy) {
        (rollbackSlice as any)[k] = (state.privacy as any)[k];
      }
    }
    if (patch.onlineStatusVisibility !== undefined) {
      rollbackSlice.showOnlineStatus = state.privacy.showOnlineStatus;
    }

    const optimisticPatch: Partial<PrivacySettings> = {};
    for (const k of keys) {
      if (k in state.privacy) {
        (optimisticPatch as any)[k] = (patch as any)[k];
      }
    }
    if (patch.onlineStatusVisibility !== undefined) {
      optimisticPatch.showOnlineStatus =
        patch.onlineStatusVisibility !== "nobody";
    } else if (patch.showOnlineStatus !== undefined) {
      optimisticPatch.onlineStatusVisibility = patch.showOnlineStatus
        ? "everyone"
        : "nobody";
    }

    loadSeq += 1;
    setState((prev) => ({
      ...prev,
      saveError: undefined,
      savingCount: prev.savingCount + 1,
      privacy: normalizePrivacySettings({
        ...prev.privacy,
        ...optimisticPatch,
      }),
    }));

    try {
      const saved = await privacyApi.updatePrivacy(patch);
      setState((prev) => {
        const merged = { ...prev.privacy };
        for (const k of keys) {
          if (k in saved) {
            (merged as any)[k] = (saved as any)[k];
          }
        }
        if (
          patch.onlineStatusVisibility !== undefined ||
          patch.showOnlineStatus !== undefined
        ) {
          merged.showOnlineStatus = saved.showOnlineStatus;
          merged.onlineStatusVisibility = saved.onlineStatusVisibility;
        }
        const finalPrivacy = normalizePrivacySettings(merged);
        const savedVersion = Number(saved.version || 0) || 0;
        const savedTs = saved.updatedAt ? Date.parse(saved.updatedAt) || 0 : 0;
        void savePrivacyCache(finalPrivacy);
        emitPrivacySync(finalPrivacy);
        return {
          ...prev,
          privacy: finalPrivacy,
          privacyVersion: Math.max(prev.privacyVersion || 0, savedVersion),
          lastUpdatedAtMs: Math.max(prev.lastUpdatedAtMs || 0, savedTs),
          savingCount: Math.max(0, prev.savingCount - 1),
          lastSavedAt: Date.now(),
          offline: false,
          saveError: undefined,
        };
      });
      if (keys.length === 1 && keys[0] === "readReceipts") {
        toast.success(
          patch.readReceipts ? "Read receipts enabled" : "Read receipts turned off",
        );
      } else if (keys.length === 1 && keys[0] === "typingIndicator") {
        toast.success(
          patch.typingIndicator
            ? "Typing indicator enabled"
            : "Typing indicator turned off",
        );
      } else if (
        keys.some((k) => String(k).endsWith("Exceptions") || k === "statusIncluded")
      ) {
        toast.success("Contact exceptions updated");
      } else if (!("appLockTimeout" in patch)) {
        toast.success("Privacy settings updated");
      }
      return true;
    } catch (e: unknown) {
      const errMsg = formatPrivacyError(e, "Failed to save privacy setting.");
      setState((prev) => ({
        ...prev,
        privacy: normalizePrivacySettings({
          ...prev.privacy,
          ...rollbackSlice,
        }),
        savingCount: Math.max(0, prev.savingCount - 1),
        offline: isNetworkFailure(e),
        saveError: errMsg,
      }));
      toast.error(errMsg);
      return false;
    }
  },

  async updateExceptions(
    field:
      | "lastSeenExceptions"
      | "profilePhotoExceptions"
      | "aboutExceptions"
      | "statusExceptions"
      | "statusIncluded"
      | "groupAddExceptions"
      | "lockedChats",
    ids: string[],
  ): Promise<boolean> {
    return privacyStore.setPrivacy(field, ids);
  },

  async unlockLockedChat(
    chatId: string,
    pin: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const cleanId = chatId.trim();
    if (!cleanId) return { ok: false, error: "Invalid chat ID." };
    const nextLocked = state.privacy.lockedChats.filter((id) => id !== cleanId);
    const ok = await privacyStore.setPrivacy({
      lockedChats: nextLocked,
      pin,
    });
    if (!ok) {
      return {
        ok: false,
        error: state.saveError || "Failed to remove conversation lock.",
      };
    }
    return { ok: true };
  },

  async blockUser(
    userId: string,
    candidate?: Partial<BlockedUserItem>,
  ): Promise<boolean> {
    const cleanId = userId.trim();
    if (!cleanId) return false;
    relationSeq += 1;
    const prevBlocked = state.blockedUsers;
    const prevFavorites = state.favoriteUserIds;
    if (!prevBlocked.some((u) => u.id === cleanId)) {
      const optimisticUser: BlockedUserItem = {
        id: cleanId,
        _id: cleanId,
        fullName: candidate?.fullName || `User (${cleanId.slice(-6)})`,
        username: candidate?.username || "",
        avatar: candidate?.avatar || "",
        email: candidate?.email,
      };
      setState({
        blockedUsers: [optimisticUser, ...prevBlocked],
        favoriteUserIds: prevFavorites.filter((id) => id !== cleanId),
        blockedError: undefined,
        savingCount: state.savingCount + 1,
      });
    } else {
      setState({ blockedError: undefined, savingCount: state.savingCount + 1 });
    }

    try {
      const relations = await privacyApi.blockUser(cleanId);
      setState((prev) => ({
        ...prev,
        favoriteUserIds: relations.favorites,
        savingCount: Math.max(0, prev.savingCount - 1),
        lastSavedAt: Date.now(),
      }));
      void privacyStore.fetchBlockedUsers();
      void privacyStore.fetchContacts(true);
      contactsStore.purgeRelationshipCache(cleanId, { isBlockedByMe: true });
      storiesStore.removeUserFromFeed(cleanId);
      badgesStore.clearUserBadges(cleanId);
      toast.success(
        candidate?.fullName
          ? `${candidate.fullName} blocked`
          : "Contact blocked successfully",
      );
      return true;
    } catch (e: unknown) {
      const errMsg = formatPrivacyError(e, "Failed to block user.");
      setState((prev) => ({
        ...prev,
        blockedUsers: prevBlocked,
        favoriteUserIds: prevFavorites,
        savingCount: Math.max(0, prev.savingCount - 1),
        blockedError: errMsg,
      }));
      toast.error(errMsg);
      return false;
    }
  },

  async unblockUser(userId: string): Promise<boolean> {
    const cleanId = userId.trim();
    if (!cleanId) return false;
    relationSeq += 1;
    const prevBlocked = state.blockedUsers;

    setState((prev) => ({
      ...prev,
      blockedError: undefined,
      savingCount: prev.savingCount + 1,
      blockedUsers: prev.blockedUsers.filter((u) => u.id !== cleanId),
    }));

    try {
      const relations = await privacyApi.unblockUser(cleanId);
      setState((prev) => ({
        ...prev,
        favoriteUserIds: relations.favorites,
        savingCount: Math.max(0, prev.savingCount - 1),
        lastSavedAt: Date.now(),
      }));
      if (contactsStore.getState().contactDetails[cleanId]) {
        void contactsStore.fetchContactDetail(cleanId, { refresh: true });
      }
      void storiesStore.fetchFeed({ silent: true }).catch(() => {});
      toast.success("Contact unblocked successfully");
      return true;
    } catch (e: unknown) {
      const errMsg = formatPrivacyError(e, "Failed to unblock user.");
      setState((prev) => ({
        ...prev,
        blockedUsers: prevBlocked,
        savingCount: Math.max(0, prev.savingCount - 1),
        blockedError: errMsg,
      }));
      toast.error(errMsg);
      return false;
    }
  },

  async setUserFavorite(userId: string, favorite: boolean): Promise<boolean> {
    const cleanId = userId.trim();
    if (!cleanId || state.savingFavoriteIds.includes(cleanId)) return false;
    relationSeq += 1;
    setState((prev) => ({
      ...prev,
      savingFavoriteIds: [...new Set([...prev.savingFavoriteIds, cleanId])],
    }));
    try {
      const relations = await privacyApi.setFavorite(cleanId, favorite);
      setState((prev) => ({
        ...prev,
        favoriteUserIds: relations.favorites,
        favoriteContacts: favorite
          ? prev.favoriteContacts
          : prev.favoriteContacts.filter((contact) => contact.id !== cleanId),
        savingFavoriteIds: prev.savingFavoriteIds.filter((id) => id !== cleanId),
      }));
      void privacyStore.fetchFavorites(true);
      toast.success(favorite ? "Added to favorites" : "Removed from favorites");
      return true;
    } catch (e: unknown) {
      setState((prev) => ({
        ...prev,
        savingFavoriteIds: prev.savingFavoriteIds.filter((id) => id !== cleanId),
      }));
      toast.error(formatPrivacyError(e, "Could not update favorites."));
      return false;
    }
  },

  reset({ clearStorage = false }: { clearStorage?: boolean } = {}) {
    loadSeq += 1;
    blockedSeq += 1;
    relationSeq += 1;
    contactsSeq += 1;
    groupsSeq += 1;
    favoritesSeq += 1;
    detachRealtimeListeners();
    state = { ...INITIAL_STATE };
    emit();
    if (clearStorage) {
      void clearPrivacyCache();
    }
  },
};

export function usePrivacyStore(): PrivacyStoreState {
  return useSyncExternalStore(
    privacyStore.subscribe,
    privacyStore.getState,
    privacyStore.getState,
  );
}
