import { Platform } from "react-native";
import { api } from "./client";
import { appLockStorage } from "../storage/appLockStorage";

async function getDeviceContext(): Promise<{
  deviceId: string | undefined;
  platform: string;
  headers: Record<string, string>;
}> {
  const platform = Platform?.OS === "web" ? "web" : "mobile";
  let deviceId: string | undefined;
  try {
    deviceId = await appLockStorage.getOrCreateDeviceId();
  } catch {
    deviceId = undefined;
  }
  const headers: Record<string, string> = {
    "X-Client-Platform": platform,
  };
  if (deviceId) {
    headers["X-Device-Id"] = deviceId;
  }
  return { deviceId, platform, headers };
}

export type VisibilityLevel =
  | "everyone"
  | "contacts"
  | "contacts_except"
  | "nobody";

export type OnlineVisibilityLevel =
  | "everyone"
  | "same_as_last_seen"
  | "contacts"
  | "nobody";

export type StatusVisibilityLevel =
  | "contacts"
  | "contacts_except"
  | "only_share_with";

export type AppLockTimeout =
  | "immediately"
  | "30s"
  | "1m"
  | "5m"
  | "15m"
  | "1h";

export type PrivacySettings = {
  showOnlineStatus: boolean;
  onlineStatusVisibility: OnlineVisibilityLevel;
  readReceipts: boolean;
  typingIndicator: boolean;
  silenceUnknownCallers: boolean;
  appLockEnabled: boolean;
  /** Whether an account or device PIN is available for conversation locking. */
  chatLockEnabled: boolean;
  appLockTimeout: AppLockTimeout;
  lastSeenVisibility: VisibilityLevel;
  profilePhotoVisibility: VisibilityLevel;
  aboutVisibility: VisibilityLevel;
  statusVisibility: StatusVisibilityLevel;
  groupAddPermission: VisibilityLevel;
  badgeVisibility?: "public" | "contacts" | "private";
  version?: number;
  updatedAt?: string | null;
  lastSeenExceptions: string[];
  profilePhotoExceptions: string[];
  aboutExceptions: string[];
  statusExceptions: string[];
  statusIncluded: string[];
  groupAddExceptions: string[];
  lockedChats: string[];
};

export type PrivacyUpdatePatch = Partial<
  Omit<PrivacySettings, never> & {
    appLockPinHash?: string | null;
    pin?: string;
    currentPin?: string;
    password?: string;
    accountPassword?: string;
    unlockToken?: string;
    whoCanAddMeToGroups?: VisibilityLevel;
  }
>;

export type BlockedUserItem = {
  id: string;
  _id: string;
  fullName: string;
  username: string;
  avatar: string;
  email?: string;
};

export type PrivacyContactItem = {
  id: string;
  fullName: string;
  username: string;
  avatar: string;
  nickname?: string | null;
};

export type PrivacyFavoriteItem = {
  id: string;
  fullName: string;
  username: string;
  avatar: string;
  bio: string;
  lastSeen: string | null;
  showOnlineStatus: boolean;
  isOnlineRestricted: boolean;
  isLastSeenRestricted: boolean;
};

export type PrivacyGroupSummary = {
  id: string;
  name: string;
  avatar: string;
  memberCount?: number;
};

export type LockSetupResult = {
  unlockToken: string;
  scope: string;
  expiresIn: number;
  appLockEnabled: boolean;
  appLockTimeout: AppLockTimeout;
};

export type LockVerifyResult = {
  unlockToken: string;
  scope: string;
  expiresIn: number;
};

export type LockDisableResult = {
  appLockEnabled: false;
  message: string;
};

const VALID_VIS = new Set<VisibilityLevel>([
  "everyone",
  "contacts",
  "contacts_except",
  "nobody",
]);

const VALID_ONLINE = new Set<OnlineVisibilityLevel>([
  "everyone",
  "same_as_last_seen",
  "contacts",
  "nobody",
]);

const VALID_STATUS = new Set<StatusVisibilityLevel>([
  "contacts",
  "contacts_except",
  "only_share_with",
]);

const VALID_TIMEOUTS = new Set<AppLockTimeout>([
  "immediately",
  "30s",
  "1m",
  "5m",
  "15m",
  "1h",
]);

const toIdList = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const id = String(item ?? "").trim();
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
};

const pickAvatar = (raw: any): string => {
  if (typeof raw?.avatar === "string") return raw.avatar.trim();
  if (typeof raw?.avatar?.url === "string") return raw.avatar.url.trim();
  if (typeof raw?.avatarUrl === "string") return raw.avatarUrl.trim();
  if (typeof raw?.profilePic === "string") return raw.profilePic.trim();
  return "";
};

export const normalizePrivacySettings = (raw: any = {}): PrivacySettings => {
  const src = raw && typeof raw === "object" ? raw : {};

  let onlineStatusVisibility: OnlineVisibilityLevel = "everyone";
  if (VALID_ONLINE.has(src.onlineStatusVisibility)) {
    onlineStatusVisibility = src.onlineStatusVisibility;
  } else if (src.showOnlineStatus === false) {
    onlineStatusVisibility = "nobody";
  }

  return {
    showOnlineStatus: onlineStatusVisibility !== "nobody",
    onlineStatusVisibility,
    readReceipts: src.readReceipts !== false,
    typingIndicator: src.typingIndicator !== false,
    silenceUnknownCallers: Boolean(src.silenceUnknownCallers),
    appLockEnabled: Boolean(src.appLockEnabled),
    chatLockEnabled: Boolean(src.chatLockEnabled),
    appLockTimeout: VALID_TIMEOUTS.has(src.appLockTimeout)
      ? src.appLockTimeout
      : "immediately",
    lastSeenVisibility: VALID_VIS.has(src.lastSeenVisibility)
      ? src.lastSeenVisibility
      : "everyone",
    profilePhotoVisibility: VALID_VIS.has(src.profilePhotoVisibility)
      ? src.profilePhotoVisibility
      : "everyone",
    aboutVisibility: VALID_VIS.has(src.aboutVisibility)
      ? src.aboutVisibility
      : "everyone",
    statusVisibility: VALID_STATUS.has(src.statusVisibility)
      ? src.statusVisibility
      : "contacts",
    groupAddPermission: VALID_VIS.has(src.groupAddPermission)
      ? src.groupAddPermission
      : VALID_VIS.has(src.whoCanAddMeToGroups)
        ? src.whoCanAddMeToGroups
        : "everyone",
    badgeVisibility:
      src.badgeVisibility === "public" ||
      src.badgeVisibility === "contacts" ||
      src.badgeVisibility === "private"
        ? src.badgeVisibility
        : undefined,
    version:
      typeof src.version === "number"
        ? src.version
        : typeof src.privacyVersion === "number"
          ? src.privacyVersion
          : undefined,
    updatedAt:
      typeof src.updatedAt === "string"
        ? src.updatedAt
        : typeof src.privacyUpdatedAt === "string"
          ? src.privacyUpdatedAt
          : undefined,
    lastSeenExceptions: toIdList(src.lastSeenExceptions),
    profilePhotoExceptions: toIdList(src.profilePhotoExceptions),
    aboutExceptions: toIdList(src.aboutExceptions),
    statusExceptions: toIdList(src.statusExceptions),
    statusIncluded: toIdList(src.statusIncluded),
    groupAddExceptions: toIdList(src.groupAddExceptions),
    lockedChats: toIdList(src.lockedChats),
  };
};

let inFlightPrivacyPromise: Promise<PrivacySettings> | null = null;

export const privacyApi = {
  /** GET /users/privacy */
  async getPrivacy(): Promise<PrivacySettings> {
    if (inFlightPrivacyPromise) return inFlightPrivacyPromise;

    inFlightPrivacyPromise = (async () => {
      try {
        const { deviceId, headers } = await getDeviceContext();
        const res = await api.get("/users/privacy", {
          ...(deviceId ? { params: { deviceId } } : {}),
          headers,
        });
        const raw = res.data?.data ?? res.data?.privacy ?? res.data ?? {};
        return normalizePrivacySettings(raw);
      } finally {
        inFlightPrivacyPromise = null;
      }
    })();

    return inFlightPrivacyPromise;
  },

  /** PATCH /users/privacy */
  async updatePrivacy(patch: PrivacyUpdatePatch): Promise<PrivacySettings> {
    const cleanPatch: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(patch)) {
      if (val !== undefined) {
        cleanPatch[key] = val;
      }
    }
    const { deviceId, platform, headers: deviceHeaders } = await getDeviceContext();
    const headers: Record<string, string> = { ...deviceHeaders };
    if (typeof cleanPatch.unlockToken === "string" && cleanPatch.unlockToken) {
      headers["X-Chat-Unlock-Token"] = cleanPatch.unlockToken;
    }
    if (deviceId && cleanPatch.deviceId === undefined) {
      cleanPatch.deviceId = deviceId;
      cleanPatch.platform = platform;
    }
    const res = await api.patch("/users/privacy", cleanPatch, {
      headers,
    });
    const raw = res.data?.data ?? res.data?.privacy ?? res.data ?? cleanPatch;
    return normalizePrivacySettings(raw);
  },

  /** GET /users/blocked */
  async getBlockedUsers(): Promise<BlockedUserItem[]> {
    const res = await api.get("/users/blocked");
    const raw = res.data?.data ?? res.data?.blockedUsers ?? res.data ?? [];
    if (!Array.isArray(raw)) return [];
    const out: BlockedUserItem[] = [];
    for (const item of raw) {
      const id = String(item?.id ?? item?._id ?? "").trim();
      if (!id) continue;
      out.push({
        id,
        _id: id,
        fullName:
          typeof item?.fullName === "string" && item.fullName.trim()
            ? item.fullName.trim()
            : typeof item?.username === "string" && item.username.trim()
              ? item.username.trim()
              : `User (${id.slice(-6)})`,
        username:
          typeof item?.username === "string" ? item.username.trim() : "",
        avatar: pickAvatar(item),
        email: typeof item?.email === "string" ? item.email : undefined,
      });
    }
    return out;
  },

  /** GET /users/me returns the authoritative relation ID lists for the signed-in user. */
  async getMyRelations(): Promise<{ blockedUsers: string[]; favorites: string[] }> {
    const res = await api.get("/users/me");
    const user = res.data?.data?.user ?? res.data?.user ?? res.data?.data ?? res.data;
    return {
      blockedUsers: toIdList(user?.blockedUsers),
      favorites: toIdList(user?.favorites),
    };
  },

  /** GET /users/favorites returns only profile fields visible to the current user. */
  async getFavorites(): Promise<PrivacyFavoriteItem[]> {
    const res = await api.get("/users/favorites");
    const list = res.data?.data?.favorites ?? res.data?.favorites ?? [];
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    return list.flatMap((item): PrivacyFavoriteItem[] => {
      const id = String(item?.id ?? item?._id ?? "").trim();
      if (!id || seen.has(id)) return [];
      seen.add(id);
      return [{
        id,
        fullName: typeof item?.fullName === "string" && item.fullName.trim()
          ? item.fullName.trim()
          : typeof item?.username === "string" && item.username.trim()
            ? item.username.trim()
            : "Chatty user",
        username: typeof item?.username === "string" ? item.username.trim() : "",
        avatar: pickAvatar(item),
        bio: typeof item?.bio === "string" ? item.bio : "",
        lastSeen: typeof item?.lastSeen === "string" ? item.lastSeen : null,
        showOnlineStatus: item?.showOnlineStatus === true,
        isOnlineRestricted: item?.isOnlineRestricted === true,
        isLastSeenRestricted: item?.isLastSeenRestricted === true,
      }];
    });
  },

  /** POST /users/:id/block */
  async blockUser(userId: string): Promise<{ blockedUsers: string[]; favorites: string[] }> {
    const cleanId = userId.trim();
    if (!cleanId) throw new Error("User ID is required.");
    const res = await api.post(`/users/${encodeURIComponent(cleanId)}/block`);
    const u = res.data?.data?.user ?? res.data?.user ?? {};
    return {
      blockedUsers: toIdList(u.blockedUsers),
      favorites: toIdList(u.favorites),
    };
  },

  /** DELETE /users/:id/block */
  async unblockUser(userId: string): Promise<{ blockedUsers: string[]; favorites: string[] }> {
    const cleanId = userId.trim();
    if (!cleanId) throw new Error("User ID is required.");
    const res = await api.delete(`/users/${encodeURIComponent(cleanId)}/block`);
    const u = res.data?.data?.user ?? res.data?.user ?? {};
    return {
      blockedUsers: toIdList(u.blockedUsers),
      favorites: toIdList(u.favorites),
    };
  },

  /** POST/DELETE /users/:id/favorite */
  async setFavorite(userId: string, favorite: boolean): Promise<{ blockedUsers: string[]; favorites: string[] }> {
    const cleanId = userId.trim();
    if (!cleanId) throw new Error("User ID is required.");
    const path = `/users/${encodeURIComponent(cleanId)}/favorite`;
    const res = favorite ? await api.post(path) : await api.delete(path);
    const u = res.data?.data?.user ?? res.data?.user ?? {};
    return {
      blockedUsers: toIdList(u.blockedUsers),
      favorites: toIdList(u.favorites),
    };
  },

  /** GET /contacts (used by Contact Exclusion / Allowed-Recipients selector) */
  async getContacts(): Promise<PrivacyContactItem[]> {
    const res = await api.get("/contacts");
    const list =
      res.data?.data?.contacts ??
      res.data?.contacts ??
      res.data?.data ??
      res.data ??
      [];
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    const out: PrivacyContactItem[] = [];
    for (const c of list) {
      const id = String(c?.id ?? c?._id ?? "").trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        fullName:
          typeof c?.fullName === "string" && c.fullName.trim()
            ? c.fullName.trim()
            : typeof c?.nickname === "string" && c.nickname.trim()
              ? c.nickname.trim()
              : typeof c?.username === "string" && c.username.trim()
                ? c.username.trim()
                : `Contact (${id.slice(-6)})`,
        username: typeof c?.username === "string" ? c.username.trim() : "",
        avatar: pickAvatar(c),
        nickname: typeof c?.nickname === "string" ? c.nickname : null,
      });
    }
    return out;
  },

  /** GET /groups (used to distinguish locked individual chats vs locked group chats) */
  async getMyGroups(): Promise<PrivacyGroupSummary[]> {
    const res = await api.get("/groups");
    const list =
      res.data?.groups ??
      res.data?.data?.groups ??
      res.data?.data ??
      res.data ??
      [];
    if (!Array.isArray(list)) return [];
    const out: PrivacyGroupSummary[] = [];
    for (const g of list) {
      const id = String(g?._id ?? g?.id ?? "").trim();
      if (!id) continue;
      out.push({
        id,
        name:
          typeof g?.name === "string" && g.name.trim()
            ? g.name.trim()
            : `Group (${id.slice(-6)})`,
        avatar: pickAvatar(g),
        memberCount: Array.isArray(g?.members)
          ? g.members.length
          : typeof g?.memberCount === "number"
            ? g.memberCount
            : undefined,
      });
    }
    return out;
  },

  /** POST /users/lock/setup */
  async setupLockPin(payload: {
    pin: string;
    timeout?: AppLockTimeout;
    scope?: string;
  }): Promise<LockSetupResult> {
    const { deviceId, platform, headers } = await getDeviceContext();
    const pinStr = typeof payload.pin === "string" ? payload.pin : String(payload.pin ?? "");
    const res = await api.post(
      "/users/lock/setup",
      {
        ...payload,
        pin: pinStr,
        ...(deviceId ? { deviceId, platform } : {}),
      },
      { headers },
    );
    const d = res.data?.data ?? res.data ?? {};
    return {
      unlockToken: String(d.unlockToken ?? ""),
      scope: String(d.scope ?? "app"),
      expiresIn: typeof d.expiresIn === "number" ? d.expiresIn : 300,
      appLockEnabled: d.appLockEnabled !== false,
      appLockTimeout: VALID_TIMEOUTS.has(d.appLockTimeout)
        ? d.appLockTimeout
        : (payload.timeout ?? "immediately"),
    };
  },

  /** POST /users/lock/verify */
  async verifyLockPin(
    payload: {
    pin: string;
    chatId?: string;
    scope?: string;
    },
    options: { deviceScoped?: boolean } = {},
  ): Promise<LockVerifyResult> {
    const { deviceId, platform, headers } = options.deviceScoped === false
      ? { deviceId: undefined, platform: "mobile", headers: {} }
      : await getDeviceContext();
    const pinStr = typeof payload.pin === "string" ? payload.pin : String(payload.pin ?? "");
    const res = await api.post(
      "/users/lock/verify",
      {
        ...payload,
        pin: pinStr,
        ...(deviceId ? { deviceId, platform } : {}),
      },
      { headers },
    );
    const d = res.data?.data ?? res.data ?? {};
    return {
      unlockToken: String(d.unlockToken ?? ""),
      scope: String(d.scope ?? payload.scope ?? "app"),
      expiresIn: typeof d.expiresIn === "number" ? d.expiresIn : 300,
    };
  },

  /** POST /users/lock/disable */
  async disableLockPin(payload: {
    pin?: string;
    password?: string;
    unlockToken?: string;
  }): Promise<LockDisableResult> {
    const { deviceId, platform, headers: deviceHeaders } = await getDeviceContext();
    const headers: Record<string, string> = { ...deviceHeaders };
    if (payload.unlockToken) {
      headers["X-Chat-Unlock-Token"] = payload.unlockToken;
    }
    const body: Record<string, unknown> = {
      ...payload,
      ...(deviceId ? { deviceId, platform } : {}),
    };
    if (payload.pin !== undefined) {
      body.pin = typeof payload.pin === "string" ? payload.pin : String(payload.pin ?? "");
    }
    const res = await api.post("/users/lock/disable", body, {
      headers,
    });
    const d = res.data?.data ?? res.data ?? {};
    return {
      appLockEnabled: false,
      message: String(d.message ?? "App Lock disabled successfully."),
    };
  },
};
