import AsyncStorage from "@react-native-async-storage/async-storage";
import type {
  NotificationSettingsBundle,
  PreviewPrivacy,
} from "../api/notifications.api";

export type MessageRingtoneId =
  | "default"
  | "soft_bell"
  | "crisp_pulse"
  | "subtle_ding";

export type CallRingtoneId =
  | "classic_ring"
  | "modern_pulse"
  | "gentle_melody";

export type LocalNotificationPrefs = {
  messagesCommunity: boolean;
  vibrationEnabled: boolean;
  ringtone: MessageRingtoneId;
  callRingtone: CallRingtoneId;
  previewPrivacy: PreviewPrivacy;
  inAppNotifications: boolean;
  pushNotifications: boolean;
};

export const LOCAL_NOTIFICATION_PREFS_DEFAULTS: LocalNotificationPrefs = {
  messagesCommunity: true,
  vibrationEnabled: true,
  ringtone: "default",
  callRingtone: "classic_ring",
  previewPrivacy: "full",
  inAppNotifications: true,
  pushNotifications: true,
};

const LOCAL_PREFS_KEY = "chatty.notification.local_prefs.v1";
const CACHED_BUNDLE_KEY = "chatty.notification.server_cache.v1";

const VALID_RINGTONES = new Set<MessageRingtoneId>([
  "default",
  "soft_bell",
  "crisp_pulse",
  "subtle_ding",
]);

const VALID_CALL_RINGTONES = new Set<CallRingtoneId>([
  "classic_ring",
  "modern_pulse",
  "gentle_melody",
]);

const VALID_PRIVACY = new Set<PreviewPrivacy>([
  "full",
  "sender_only",
  "hidden",
]);

export const normalizeLocalPrefs = (
  raw: unknown,
): LocalNotificationPrefs => {
  const src = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  return {
    messagesCommunity:
      typeof src.messagesCommunity === "boolean"
        ? src.messagesCommunity
        : LOCAL_NOTIFICATION_PREFS_DEFAULTS.messagesCommunity,
    vibrationEnabled:
      typeof src.vibrationEnabled === "boolean"
        ? src.vibrationEnabled
        : LOCAL_NOTIFICATION_PREFS_DEFAULTS.vibrationEnabled,
    ringtone: VALID_RINGTONES.has(src.ringtone)
      ? (src.ringtone as MessageRingtoneId)
      : LOCAL_NOTIFICATION_PREFS_DEFAULTS.ringtone,
    callRingtone: VALID_CALL_RINGTONES.has(src.callRingtone)
      ? (src.callRingtone as CallRingtoneId)
      : LOCAL_NOTIFICATION_PREFS_DEFAULTS.callRingtone,
    previewPrivacy: VALID_PRIVACY.has(src.previewPrivacy)
      ? (src.previewPrivacy as PreviewPrivacy)
      : LOCAL_NOTIFICATION_PREFS_DEFAULTS.previewPrivacy,
    inAppNotifications:
      typeof src.inAppNotifications === "boolean"
        ? src.inAppNotifications
        : LOCAL_NOTIFICATION_PREFS_DEFAULTS.inAppNotifications,
    pushNotifications:
      typeof src.pushNotifications === "boolean"
        ? src.pushNotifications
        : LOCAL_NOTIFICATION_PREFS_DEFAULTS.pushNotifications,
  };
};

export async function loadLocalNotificationPrefs(): Promise<LocalNotificationPrefs> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return { ...LOCAL_NOTIFICATION_PREFS_DEFAULTS };
    return normalizeLocalPrefs(JSON.parse(raw));
  } catch {
    return { ...LOCAL_NOTIFICATION_PREFS_DEFAULTS };
  }
}

export async function hasStoredPreviewPrivacy(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(parsed && typeof parsed === "object" && VALID_PRIVACY.has(parsed.previewPrivacy));
  } catch {
    return false;
  }
}

export async function saveLocalNotificationPrefs(
  patch: Partial<LocalNotificationPrefs>,
): Promise<LocalNotificationPrefs> {
  const current = await loadLocalNotificationPrefs();
  const next = normalizeLocalPrefs({ ...current, ...patch });
  try {
    await AsyncStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export async function loadCachedNotificationBundle(): Promise<NotificationSettingsBundle | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHED_BUNDLE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.settings &&
      parsed.preferences
    ) {
      return parsed as NotificationSettingsBundle;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveCachedNotificationBundle(
  bundle: NotificationSettingsBundle,
): Promise<void> {
  try {
    await AsyncStorage.setItem(CACHED_BUNDLE_KEY, JSON.stringify(bundle));
  } catch {}
}

export async function clearNotificationSettingsCache(): Promise<void> {
  try {
    await AsyncStorage.multiRemove([LOCAL_PREFS_KEY, CACHED_BUNDLE_KEY]);
  } catch {}
}
