import { api } from "./client";

export type NotificationCategory =
  | "message"
  | "group"
  | "call"
  | "contact"
  | "security"
  | "system"
  | "achievement"
  | "sticker"
  | "story"
  | "community";

export type NotificationFilterCategory = "all" | NotificationCategory;

export type NotificationSender = {
  id: string;
  fullName: string;
  username: string;
  avatar: string;
};

export type NotificationItem = {
  id: string;
  category: NotificationCategory;
  type: string;
  priority?: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  isRead: boolean;
  deliveryStatus?: string;
  createdAt: string;
  sender: NotificationSender | null;
};

export type CategoryCounts = Partial<Record<NotificationCategory, number>>;

export type NotificationsListResponse = {
  items: NotificationItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  unreadCount: number;
  categoryCounts: CategoryCounts;
};

export type UnreadCountResponse = {
  count: number;
  categoryCounts: CategoryCounts;
};

export type NotificationMutationResponse = {
  id?: string;
  isRead?: boolean;
  deleted?: boolean;
  success?: boolean;
  unreadCount: number;
  categoryCounts: CategoryCounts;
};

export type PreviewPrivacy = "full" | "sender_only" | "hidden";

export type NotificationSettingsData = {
  masterEnabled: boolean;
  soundEnabled: boolean;
  soundVolume: number;
  desktopNotifications: boolean;
  showPreview: boolean;
  previewPrivacy: PreviewPrivacy;
  inAppNotifications: boolean;
  pushNotifications: boolean;
  vibrationEnabled: boolean;
  ringtone: string;
};

export type NotificationPreferencesData = {
  masterEnabled: boolean;
  inAppNotifications: boolean;
  pushNotifications: boolean;
  previewPrivacy: PreviewPrivacy;
  vibrationEnabled: boolean;
  messagesPersonal: boolean;
  messagesGroup: boolean;
  messageReplies: boolean;
  messageMentions: boolean;
  messageReactions: boolean;
  mediaNotifications: boolean;
  callsVoice: boolean;
  callsVideo: boolean;
  callsMissed: boolean;
  callsGroup: boolean;
  contactRequests: boolean;
  contactAcceptance: boolean;
  groupInvitations: boolean;
  groupMembershipEvents: boolean;
  storiesReplies: boolean;
  storiesReactions: boolean;
  storiesMentions: boolean;
  storiesFavorites: boolean;
  securityNewDevice: boolean;
  securityDeviceLinking: boolean;
  securityCredentialChanges: boolean;
  securityE2EEAlerts: boolean;
  systemAnnouncements: boolean;
  systemMaintenance: boolean;
  systemAlerts: boolean;
  dndEnabled: boolean;
  dndUntil: string | null;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  quietHoursDays: string[];
  quietHoursTimezone: string;
  mutedConversations: string[];
  mutedGroups: string[];
};

export type CoreNotificationSettingsPatch = Partial<
  Pick<
    NotificationSettingsData,
    "soundEnabled" | "soundVolume" | "desktopNotifications" | "showPreview"
  >
>;

export type NotificationPreferencesPatch = Partial<
  Omit<
    NotificationPreferencesData,
    | "inAppNotifications"
    | "pushNotifications"
    | "previewPrivacy"
    | "vibrationEnabled"
    | "mutedConversations"
    | "mutedGroups"
  >
>;

export type PushSubscriptionPayload = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
};

export type MutedTargetItem = {
  id: string;
  type: "user" | "group";
  name: string;
  subtitle?: string;
  avatar?: string;
};

export type NotificationSettingsBundle = {
  settings: NotificationSettingsData;
  preferences: NotificationPreferencesData;
};

export type GetNotificationsParams = {
  page?: number;
  limit?: number;
  category?: NotificationFilterCategory;
  unreadOnly?: boolean;
  isRead?: boolean;
  search?: string;
};

const VALID_CATEGORIES = new Set<string>([
  "message",
  "group",
  "call",
  "contact",
  "security",
  "system",
  "achievement",
  "sticker",
  "story",
]);

const sanitizeCategory = (raw: unknown): NotificationCategory => {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return VALID_CATEGORIES.has(s) ? (s as NotificationCategory) : "system";
};

const normalizeCategoryCounts = (raw: any): CategoryCounts => {
  if (!raw || typeof raw !== "object") return {};
  const out: CategoryCounts = {};
  for (const [k, v] of Object.entries(raw)) {
    if (VALID_CATEGORIES.has(k) && typeof v === "number" && Number.isFinite(v)) {
      out[k as NotificationCategory] = Math.max(0, v);
    }
  }
  return out;
};

export const normalizeNotificationItem = (
  raw: any,
): NotificationItem | null => {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id ?? raw._id ?? "").trim();
  if (!id) return null;

  const senderRaw = raw.sender ?? raw.senderId;
  let sender: NotificationSender | null = null;
  if (senderRaw && typeof senderRaw === "object") {
    const sid = String(senderRaw.id ?? senderRaw._id ?? "").trim();
    if (sid || senderRaw.fullName || senderRaw.username) {
      const avatarVal =
        typeof senderRaw.avatar === "string"
          ? senderRaw.avatar
          : typeof senderRaw.avatar?.url === "string"
            ? senderRaw.avatar.url
            : typeof senderRaw.profilePic === "string"
              ? senderRaw.profilePic
              : "";
      sender = {
        id: sid,
        fullName:
          typeof senderRaw.fullName === "string" ? senderRaw.fullName : "",
        username:
          typeof senderRaw.username === "string" ? senderRaw.username : "",
        avatar: avatarVal,
      };
    }
  }

  return {
    id,
    category: sanitizeCategory(raw.category),
    type: typeof raw.type === "string" ? raw.type : "system_announcement",
    priority: typeof raw.priority === "string" ? raw.priority : undefined,
    title:
      typeof raw.title === "string" && raw.title.trim()
        ? raw.title.trim()
        : "Notification",
    body: typeof raw.body === "string" ? raw.body.trim() : "",
    data:
      raw.data && typeof raw.data === "object" && !Array.isArray(raw.data)
        ? (raw.data as Record<string, unknown>)
        : {},
    isRead: Boolean(raw.isRead),
    deliveryStatus:
      typeof raw.deliveryStatus === "string" ? raw.deliveryStatus : undefined,
    createdAt:
      typeof raw.createdAt === "string"
        ? raw.createdAt
        : new Date().toISOString(),
    sender,
  };
};

const DAY_NAMES = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const getDetectedTimezone = (): string => {
  try {
    return (
      (typeof Intl !== "undefined" &&
        typeof Intl.DateTimeFormat === "function" &&
        Intl.DateTimeFormat().resolvedOptions().timeZone) ||
      "UTC"
    );
  } catch {
    return "UTC";
  }
};

export const normalizeQuietHoursDays = (raw: unknown): string[] => {
  if (!Array.isArray(raw) || raw.length === 0) {
    return ["everyday"];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === "number" && item >= 0 && item <= 6) {
      const name = DAY_NAMES[item];
      if (!seen.has(name)) {
        seen.add(name);
        out.push(name);
      }
      continue;
    }
    const clean = String(item ?? "").trim().toLowerCase();
    if (!clean) continue;
    if (clean === "everyday" || clean === "weekdays" || clean === "weekends") {
      return [clean];
    }
    if ((DAY_NAMES as readonly string[]).includes(clean) && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  if (out.length === 0 || out.length === 7) return ["everyday"];
  return out;
};

const normalizeIdList = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    const id = String(v ?? "").trim();
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
};

let socketIdProvider: (() => string | null) | null = null;

export const setNotificationsSocketIdProvider = (
  fn: (() => string | null) | null,
) => {
  socketIdProvider = fn;
};

const getSocketHeaders = () => {
  const sid = socketIdProvider?.()?.trim();
  return sid ? { "x-socket-id": sid } : undefined;
};

export const normalizeNotificationSettings = (
  raw: any,
): NotificationSettingsData => {
  const privacyRaw = raw?.previewPrivacy;
  const previewPrivacy: PreviewPrivacy =
    privacyRaw === "sender_only" || privacyRaw === "hidden" ? privacyRaw : "full";

  return {
    masterEnabled: raw?.masterEnabled !== false,
    soundEnabled: raw?.soundEnabled !== false,
    soundVolume:
      typeof raw?.soundVolume === "number" && Number.isFinite(raw.soundVolume)
        ? Math.max(0, Math.min(100, Math.round(raw.soundVolume)))
        : 60,
    desktopNotifications: Boolean(raw?.desktopNotifications),
    showPreview: raw?.showPreview !== false,
    previewPrivacy,
    inAppNotifications: raw?.inAppNotifications !== false,
    pushNotifications: raw?.pushNotifications !== false,
    vibrationEnabled: raw?.vibrationEnabled !== false,
    ringtone:
      typeof raw?.ringtone === "string" && raw.ringtone.trim()
        ? raw.ringtone.trim()
        : "default",
  };
};

export const normalizeNotificationPreferences = (
  raw: any,
): NotificationPreferencesData => {
  const privacyRaw = raw?.previewPrivacy;
  const previewPrivacy: PreviewPrivacy =
    privacyRaw === "sender_only" || privacyRaw === "hidden" ? privacyRaw : "full";

  return {
    masterEnabled: raw?.masterEnabled !== false,
    inAppNotifications: raw?.inAppNotifications !== false,
    pushNotifications: raw?.pushNotifications !== false,
    previewPrivacy,
    vibrationEnabled: raw?.vibrationEnabled !== false,
    messagesPersonal: raw?.messagesPersonal !== false,
    messagesGroup: raw?.messagesGroup !== false,
    messageReplies: raw?.messageReplies !== false,
    messageMentions: raw?.messageMentions !== false,
    messageReactions: raw?.messageReactions !== false,
    mediaNotifications: raw?.mediaNotifications !== false,
    callsVoice: raw?.callsVoice !== false,
    callsVideo: raw?.callsVideo !== false,
    callsMissed: raw?.callsMissed !== false,
    callsGroup: raw?.callsGroup !== false,
    contactRequests: raw?.contactRequests !== false,
    contactAcceptance: raw?.contactAcceptance !== false,
    groupInvitations: raw?.groupInvitations !== false,
    groupMembershipEvents: raw?.groupMembershipEvents !== false,
    storiesReplies: raw?.storiesReplies !== false,
    storiesReactions: raw?.storiesReactions !== false,
    storiesMentions: raw?.storiesMentions !== false,
    storiesFavorites: raw?.storiesFavorites !== false,
    securityNewDevice: raw?.securityNewDevice !== false,
    securityDeviceLinking: raw?.securityDeviceLinking !== false,
    securityCredentialChanges: raw?.securityCredentialChanges !== false,
    securityE2EEAlerts: raw?.securityE2EEAlerts !== false,
    systemAnnouncements: raw?.systemAnnouncements !== false,
    systemMaintenance: raw?.systemMaintenance !== false,
    systemAlerts: raw?.systemAlerts !== false,
    dndEnabled: Boolean(raw?.dndEnabled),
    dndUntil:
      typeof raw?.dndUntil === "string" && raw.dndUntil.trim()
        ? raw.dndUntil.trim()
        : null,
    quietHoursEnabled: Boolean(raw?.quietHoursEnabled),
    quietHoursStart:
      typeof raw?.quietHoursStart === "string" && raw.quietHoursStart
        ? raw.quietHoursStart
        : "22:00",
    quietHoursEnd:
      typeof raw?.quietHoursEnd === "string" && raw.quietHoursEnd
        ? raw.quietHoursEnd
        : "08:00",
    quietHoursDays: normalizeQuietHoursDays(raw?.quietHoursDays),
    quietHoursTimezone:
      typeof raw?.quietHoursTimezone === "string" && raw.quietHoursTimezone.trim()
        ? raw.quietHoursTimezone.trim()
        : getDetectedTimezone(),
    mutedConversations: normalizeIdList(raw?.mutedConversations),
    mutedGroups: normalizeIdList(raw?.mutedGroups),
  };
};

let inFlightListKey: string | null = null;
let inFlightListPromise: Promise<NotificationsListResponse> | null = null;
let inFlightUnreadPromise: Promise<UnreadCountResponse> | null = null;
let inFlightSettingsPromise: Promise<NotificationSettingsBundle> | null = null;

export const notificationsApi = {
  /** API 1: GET /notifications */
  async getNotifications(
    params: GetNotificationsParams = {},
  ): Promise<NotificationsListResponse> {
    const query: Record<string, string | number> = {};
    if (params.page && params.page > 0) query.page = params.page;
    if (params.limit && params.limit > 0) query.limit = Math.min(50, params.limit);
    if (params.category && params.category !== "all") {
      query.category = params.category;
    }
    if (params.unreadOnly === true) {
      query.unreadOnly = "true";
    } else if (typeof params.isRead === "boolean") {
      query.isRead = params.isRead ? "true" : "false";
    }
    if (params.search && params.search.trim()) {
      query.search = params.search.trim();
    }

    const requestKey = JSON.stringify(query);
    if (inFlightListPromise && inFlightListKey === requestKey) {
      return inFlightListPromise;
    }

    inFlightListKey = requestKey;
    inFlightListPromise = (async () => {
      try {
        const res = await api.get("/notifications", { params: query });
        const d = res.data?.data ?? res.data ?? {};
        const rawItems = Array.isArray(d.items) ? d.items : [];
        const items = rawItems
          .map(normalizeNotificationItem)
          .filter((x: NotificationItem | null): x is NotificationItem => x !== null);

        const total =
          typeof d.total === "number" && Number.isFinite(d.total)
            ? d.total
            : items.length;
        const page =
          typeof d.page === "number" && d.page > 0
            ? d.page
            : Number(query.page || 1);
        const limit =
          typeof d.limit === "number" && d.limit > 0
            ? d.limit
            : Number(query.limit || 20);
        const totalPages =
          typeof d.totalPages === "number" && d.totalPages >= 0
            ? d.totalPages
            : Math.ceil(total / Math.max(1, limit));
        const unreadCount =
          typeof d.unreadCount === "number" && Number.isFinite(d.unreadCount)
            ? Math.max(0, d.unreadCount)
            : 0;

        return {
          items,
          total,
          page,
          limit,
          totalPages,
          unreadCount,
          categoryCounts: normalizeCategoryCounts(d.categoryCounts),
        };
      } finally {
        if (inFlightListKey === requestKey) {
          inFlightListKey = null;
          inFlightListPromise = null;
        }
      }
    })();

    return inFlightListPromise;
  },

  /** API 2: GET /notifications/unread-count */
  async getUnreadNotificationCount(): Promise<UnreadCountResponse> {
    if (inFlightUnreadPromise) return inFlightUnreadPromise;

    inFlightUnreadPromise = (async () => {
      try {
        const res = await api.get("/notifications/unread-count");
        const d = res.data?.data ?? res.data ?? {};
        const count =
          typeof d.count === "number" && Number.isFinite(d.count)
            ? Math.max(0, d.count)
            : 0;
        return {
          count,
          categoryCounts: normalizeCategoryCounts(d.categoryCounts),
        };
      } finally {
        inFlightUnreadPromise = null;
      }
    })();

    return inFlightUnreadPromise;
  },

  /** API 3: PATCH /notifications/read-all */
  async markAllNotificationsAsRead(
    category?: NotificationFilterCategory,
  ): Promise<NotificationMutationResponse> {
    const cleanCategory =
      category && category !== "all" ? category : undefined;
    const res = await api.patch(
      "/notifications/read-all",
      cleanCategory ? { category: cleanCategory } : {},
      cleanCategory ? { params: { category: cleanCategory } } : undefined,
    );
    const d = res.data?.data ?? res.data ?? {};
    return {
      success: d.success !== false,
      unreadCount:
        typeof d.unreadCount === "number" ? Math.max(0, d.unreadCount) : 0,
      categoryCounts: normalizeCategoryCounts(d.categoryCounts),
    };
  },

  /** API 4: PATCH /notifications/{id}/read */
  async markNotificationAsRead(
    id: string,
  ): Promise<NotificationMutationResponse> {
    const cleanId = id.trim();
    if (!cleanId) throw new Error("Notification ID is required.");
    const res = await api.patch(
      `/notifications/${encodeURIComponent(cleanId)}/read`,
    );
    const d = res.data?.data ?? res.data ?? {};
    return {
      id: String(d.id ?? cleanId),
      isRead: d.isRead !== false,
      unreadCount:
        typeof d.unreadCount === "number" ? Math.max(0, d.unreadCount) : 0,
      categoryCounts: normalizeCategoryCounts(d.categoryCounts),
    };
  },

  /** API 5: PATCH /notifications/{id}/unread */
  async markNotificationAsUnread(
    id: string,
  ): Promise<NotificationMutationResponse> {
    const cleanId = id.trim();
    if (!cleanId) throw new Error("Notification ID is required.");
    const res = await api.patch(
      `/notifications/${encodeURIComponent(cleanId)}/unread`,
    );
    const d = res.data?.data ?? res.data ?? {};
    return {
      id: String(d.id ?? cleanId),
      isRead: Boolean(d.isRead),
      unreadCount:
        typeof d.unreadCount === "number" ? Math.max(0, d.unreadCount) : 0,
      categoryCounts: normalizeCategoryCounts(d.categoryCounts),
    };
  },

  /** API 6: DELETE /notifications/clear-all */
  async clearAllNotifications(
    category?: NotificationFilterCategory,
  ): Promise<NotificationMutationResponse> {
    const cleanCategory =
      category && category !== "all" ? category : undefined;
    const res = await api.delete("/notifications/clear-all", {
      params: cleanCategory ? { category: cleanCategory } : undefined,
    });
    const d = res.data?.data ?? res.data ?? {};
    return {
      success: d.success !== false,
      unreadCount:
        typeof d.unreadCount === "number" ? Math.max(0, d.unreadCount) : 0,
      categoryCounts: normalizeCategoryCounts(d.categoryCounts),
    };
  },

  /** API 7: DELETE /notifications/clear-read */
  async clearReadNotifications(
    category?: NotificationFilterCategory,
  ): Promise<NotificationMutationResponse> {
    const cleanCategory =
      category && category !== "all" ? category : undefined;
    const res = await api.delete("/notifications/clear-read", {
      params: cleanCategory ? { category: cleanCategory } : undefined,
    });
    const d = res.data?.data ?? res.data ?? {};
    return {
      success: d.success !== false,
      unreadCount:
        typeof d.unreadCount === "number" ? Math.max(0, d.unreadCount) : 0,
      categoryCounts: normalizeCategoryCounts(d.categoryCounts),
    };
  },

  /** API 8: DELETE /notifications/{id} */
  async deleteNotification(id: string): Promise<NotificationMutationResponse> {
    const cleanId = id.trim();
    if (!cleanId) throw new Error("Notification ID is required.");
    const res = await api.delete(
      `/notifications/${encodeURIComponent(cleanId)}`,
    );
    const d = res.data?.data ?? res.data ?? {};
    return {
      id: String(d.id ?? cleanId),
      deleted: d.deleted !== false,
      unreadCount:
        typeof d.unreadCount === "number" ? Math.max(0, d.unreadCount) : 0,
      categoryCounts: normalizeCategoryCounts(d.categoryCounts),
    };
  },

  /** API 9: GET /settings/notifications */
  async getNotificationSettings(): Promise<NotificationSettingsBundle> {
    if (inFlightSettingsPromise) return inFlightSettingsPromise;

    inFlightSettingsPromise = (async () => {
      try {
        const res = await api.get("/settings/notifications");
        const body = res.data ?? {};
        const rawSettings = body.settings ?? body.data ?? {};
        const rawPrefs = body.preferences ?? body.data?.preferences ?? {};
        return {
          settings: normalizeNotificationSettings(rawSettings),
          preferences: normalizeNotificationPreferences(rawPrefs),
        };
      } finally {
        inFlightSettingsPromise = null;
      }
    })();

    return inFlightSettingsPromise;
  },

  /** API 10: PATCH /settings/notifications (strictly sends backend-persisted core keys) */
  async updateNotificationSettings(
    patch: CoreNotificationSettingsPatch,
  ): Promise<NotificationSettingsData> {
    const cleanPatch: CoreNotificationSettingsPatch = {};
    if (typeof patch.soundEnabled === "boolean") {
      cleanPatch.soundEnabled = patch.soundEnabled;
    }
    if (
      typeof patch.soundVolume === "number" &&
      Number.isFinite(patch.soundVolume)
    ) {
      cleanPatch.soundVolume = Math.max(
        0,
        Math.min(100, Math.round(patch.soundVolume)),
      );
    }
    if (typeof patch.desktopNotifications === "boolean") {
      cleanPatch.desktopNotifications = patch.desktopNotifications;
    }
    if (typeof patch.showPreview === "boolean") {
      cleanPatch.showPreview = patch.showPreview;
    }

    const headers = getSocketHeaders();
    const res = await api.patch("/settings/notifications", cleanPatch, {
      ...(headers ? { headers } : {}),
    });
    const body = res.data ?? {};
    return normalizeNotificationSettings(
      body.settings ?? body.data ?? cleanPatch,
    );
  },

  /** API 11: PATCH /settings/notifications/preferences */
  async updateNotificationPreferences(
    patch: NotificationPreferencesPatch,
  ): Promise<NotificationPreferencesData> {
    const headers = getSocketHeaders();
    const res = await api.patch("/settings/notifications/preferences", patch, {
      ...(headers ? { headers } : {}),
    });
    const body = res.data ?? {};
    return normalizeNotificationPreferences(
      body.preferences ?? body.data ?? patch,
    );
  },

  /** API 12: POST /settings/notifications/mute */
  async muteTarget(
    targetId: string,
    type: "user" | "group" = "user",
  ): Promise<NotificationPreferencesData> {
    const cleanId = targetId.trim();
    if (!cleanId) throw new Error("Target ID is required.");
    const res = await api.post("/settings/notifications/mute", {
      targetId: cleanId,
      type,
    });
    const body = res.data ?? {};
    return normalizeNotificationPreferences(body.preferences ?? body.data ?? {});
  },

  /** API 13: DELETE /settings/notifications/mute */
  async unmuteTarget(
    targetId: string,
    type: "user" | "group" = "user",
  ): Promise<NotificationPreferencesData> {
    const cleanId = targetId.trim();
    if (!cleanId) throw new Error("Target ID is required.");
    const res = await api.delete("/settings/notifications/mute", {
      data: { targetId: cleanId, type },
    });
    const body = res.data ?? {};
    return normalizeNotificationPreferences(body.preferences ?? body.data ?? {});
  },

  /** API 14: POST /settings/notifications/push-subscription (Web Push VAPID) */
  async savePushSubscription(
    subscription: PushSubscriptionPayload,
  ): Promise<{ success: boolean }> {
    const res = await api.post(
      "/settings/notifications/push-subscription",
      subscription,
    );
    return { success: res.data?.success !== false };
  },

  /** API 15: DELETE /settings/notifications/push-subscription (Web Push VAPID) */
  async removePushSubscription(
    endpoint: string,
  ): Promise<{ success: boolean }> {
    const cleanEndpoint = endpoint.trim();
    if (!cleanEndpoint) throw new Error("Push endpoint is required.");
    const res = await api.delete("/settings/notifications/push-subscription", {
      data: { endpoint: cleanEndpoint },
    });
    return { success: res.data?.success !== false };
  },

  async getPushConfig(): Promise<{
    vapidPublicKey: string | null;
    webPushSupported: boolean;
    fcmConfigured: boolean;
  }> {
    const res = await api.get("/notifications/push/vapid-public-key");
    const d = res.data?.data ?? {};
    return {
      vapidPublicKey: d.vapidPublicKey ?? d.publicKey ?? null,
      webPushSupported: Boolean(d.webPushSupported),
      fcmConfigured: Boolean(d.fcmConfigured),
    };
  },

  async registerPushEndpoint(payload: {
    provider: "expo" | "fcm" | "web_push";
    platform: "android" | "ios" | "web" | "mobile_browser";
    deviceId?: string;
    deviceName?: string;
    userAgent?: string;
    appVersion?: string;
    token?: string;
    subscription?: PushSubscriptionPayload;
  }): Promise<{ success: boolean }> {
    const res = await api.post("/settings/notifications/push-endpoint", payload);
    return { success: res.data?.success !== false };
  },

  async removePushEndpoint(payload: {
    deviceId?: string;
    endpoint?: string;
    token?: string;
    reason?: string;
  }): Promise<{ removed: number }> {
    const res = await api.delete("/settings/notifications/push-endpoint", {
      data: payload,
    });
    return { removed: Number(res.data?.data?.removed ?? 0) };
  },

  async markNotificationOpened(notificationId: string): Promise<void> {
    const cleanId = String(notificationId || "").trim();
    if (!cleanId) throw new Error("Notification ID is required.");
    await api.post(`/notifications/${encodeURIComponent(cleanId)}/opened`);
  },

  async bulkMarkRead(ids: string[]): Promise<NotificationMutationResponse> {
    const cleanIds = ids
      .map((x) => String(x || "").trim())
      .filter(Boolean);
    if (cleanIds.length === 0) {
      throw new Error("At least one notification ID is required.");
    }
    const res = await api.patch("/notifications/mark-read-batch", { ids: cleanIds });
    const d = res.data?.data ?? res.data ?? {};
    return {
      success: d.success !== false,
      unreadCount:
        typeof d.unreadCount === "number" ? Math.max(0, d.unreadCount) : 0,
      categoryCounts: normalizeCategoryCounts(d.categoryCounts),
    };
  },

  async bulkDeleteNotifications(ids: string[]): Promise<NotificationMutationResponse> {
    const cleanIds = ids
      .map((x) => String(x || "").trim())
      .filter(Boolean);
    if (cleanIds.length === 0) {
      throw new Error("At least one notification ID is required.");
    }
    const res = await api.delete("/notifications/bulk-delete", {
      data: { ids: cleanIds },
    });
    const d = res.data?.data ?? res.data ?? {};
    return {
      success: d.success !== false,
      unreadCount:
        typeof d.unreadCount === "number" ? Math.max(0, d.unreadCount) : 0,
      categoryCounts: normalizeCategoryCounts(d.categoryCounts),
    };
  },

  /** Best-effort resolution of muted conversation & group names/avatars using existing endpoints */
  async resolveMutedTargets(
    conversationIds: string[],
    groupIds: string[],
  ): Promise<MutedTargetItem[]> {
    const userMap = new Map<
      string,
      { name: string; subtitle?: string; avatar?: string }
    >();
    const groupMap = new Map<
      string,
      { name: string; subtitle?: string; avatar?: string }
    >();

    const tasks: Promise<void>[] = [];

    if (conversationIds.length > 0) {
      tasks.push(
        api
          .get("/contacts/chats")
          .then((res) => {
            const list =
              res.data?.chats ??
              res.data?.data?.chats ??
              res.data?.data ??
              res.data ??
              [];
            if (!Array.isArray(list)) return;
            for (const entry of list) {
              const peer = entry?.user ?? entry?.participant ?? entry;
              const id = String(peer?._id ?? peer?.id ?? entry?._id ?? "").trim();
              if (!id) continue;
              const name =
                peer?.fullName?.trim() ||
                peer?.username?.trim() ||
                entry?.name?.trim() ||
                "";
              const username = peer?.username?.trim();
              const avatar =
                typeof peer?.avatar === "string"
                  ? peer.avatar
                  : typeof peer?.avatar?.url === "string"
                    ? peer.avatar.url
                    : undefined;
              if (name) {
                userMap.set(id, {
                  name,
                  subtitle: username ? `@${username}` : undefined,
                  avatar,
                });
              }
            }
          })
          .catch(() => {}),
      );
    }

    if (groupIds.length > 0) {
      tasks.push(
        api
          .get("/groups")
          .then((res) => {
            const list =
              res.data?.groups ??
              res.data?.data?.groups ??
              res.data?.data ??
              res.data ??
              [];
            if (!Array.isArray(list)) return;
            for (const g of list) {
              const id = String(g?._id ?? g?.id ?? "").trim();
              if (!id) continue;
              const name = typeof g?.name === "string" ? g.name.trim() : "";
              const membersCount = Array.isArray(g?.members)
                ? g.members.length
                : typeof g?.memberCount === "number"
                  ? g.memberCount
                  : undefined;
              const avatar =
                typeof g?.avatar === "string"
                  ? g.avatar
                  : typeof g?.avatar?.url === "string"
                    ? g.avatar.url
                    : undefined;
              if (name) {
                groupMap.set(id, {
                  name,
                  subtitle:
                    typeof membersCount === "number"
                      ? `${membersCount} member${membersCount === 1 ? "" : "s"}`
                      : "Group chat",
                  avatar,
                });
              }
            }
          })
          .catch(() => {}),
      );
    }

    await Promise.all(tasks);

    // Fallback lookup for any direct conversation IDs missing from /contacts/chats
    const missingUserIds = conversationIds.filter((id) => !userMap.has(id));
    if (missingUserIds.length > 0) {
      await Promise.all(
        missingUserIds.slice(0, 10).map((id) =>
          api
            .get(`/users/${encodeURIComponent(id)}/profile`)
            .then((res) => {
              const u = res.data?.user ?? res.data?.data?.user ?? res.data?.data;
              if (!u || typeof u !== "object") return;
              const name =
                u.fullName?.trim() || u.username?.trim() || "";
              const username = u.username?.trim();
              const avatar =
                typeof u.avatar === "string"
                  ? u.avatar
                  : typeof u.avatar?.url === "string"
                    ? u.avatar.url
                    : undefined;
              if (name) {
                userMap.set(id, {
                  name,
                  subtitle: username ? `@${username}` : undefined,
                  avatar,
                });
              }
            })
            .catch(() => {}),
        ),
      );
    }

    const out: MutedTargetItem[] = [];
    for (const id of conversationIds) {
      const info = userMap.get(id);
      out.push({
        id,
        type: "user",
        name: info?.name || `Direct chat (${id.slice(-6)})`,
        subtitle: info?.subtitle ?? `ID: ${id}`,
        avatar: info?.avatar,
      });
    }
    for (const id of groupIds) {
      const info = groupMap.get(id);
      out.push({
        id,
        type: "group",
        name: info?.name || `Group (${id.slice(-6)})`,
        subtitle: info?.subtitle ?? `ID: ${id}`,
        avatar: info?.avatar,
      });
    }
    return out;
  },
};
