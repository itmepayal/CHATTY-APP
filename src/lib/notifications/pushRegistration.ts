import { Platform } from "react-native";
import * as Device from "expo-device";
import { notificationsApi } from "../api/notifications.api";
import { getDeviceId } from "../e2ee/e2eeDevice";
import {
  ensureAndroidDefaultNotificationChannel,
  getExpoNotificationsModule,
  getNativeNotificationPermission,
  getNotificationAvailability,
} from "./notificationPermissions";

function getExpoConfigMeta(): { appVersion?: string; projectId?: string } {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Constants = require("expo-constants")?.default;
    const appVersion = Constants?.expoConfig?.version
      ? String(Constants.expoConfig.version)
      : undefined;
    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ??
      Constants?.easConfig?.projectId ??
      undefined;
    return {
      appVersion,
      projectId: projectId ? String(projectId) : undefined,
    };
  } catch {
    return {};
  }
}

let handlerConfigured = false;
export function configureNotificationPresentationHandler(): void {
  if (handlerConfigured || Platform.OS === "web") return;
  const Notifications = getExpoNotificationsModule();
  if (typeof Notifications?.setNotificationHandler !== "function") return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => ({
      shouldShowBanner: true,
      shouldShowList: true,
      // Android's channel remains the authority when the payload omits sound;
      // iOS must not add a sound presentation option to an explicitly silent push.
      shouldPlaySound: Platform.OS === "android"
        ? notification.request.content.sound !== null
        : typeof notification.request.content.sound === "string",
      shouldSetBadge: false,
    }),
  });
}

export type NativePushTokenProvider = () => Promise<string | null>;

let nativeTokenProvider: NativePushTokenProvider | null = null;
let lastRegisteredKey: string | null = null;

/**
 * Registers an optional native FCM token bridge when provided directly.
 */
export function setNativeFcmTokenProvider(provider: NativePushTokenProvider | null): void {
  nativeTokenProvider = provider;
}

export async function registerDevicePushIfPermitted(
  userId?: string | null,
): Promise<{
  registered: boolean;
  provider?: "expo" | "fcm" | "web_push";
  reason?: string;
}> {
  if (!userId) return { registered: false, reason: "not_authenticated" };

  try {
    configureNotificationPresentationHandler();
    const perm = await getNativeNotificationPermission();
    if (perm !== "granted" && perm !== "system_managed") {
      return { registered: false, reason: `permission_${perm}` };
    }

    const deviceId = await getDeviceId().catch(() => null);
    const deviceName = Device.modelName || Device.deviceName || Platform.OS;
    const { appVersion, projectId } = getExpoConfigMeta();

    if (Platform.OS === "web") {
      if (
        typeof window === "undefined" ||
        typeof navigator === "undefined" ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window)
      ) {
        return { registered: false, reason: "web_push_unsupported" };
      }

      const cfg = await notificationsApi.getPushConfig().catch(() => null);
      const vapidKey = cfg?.vapidPublicKey;
      if (!vapidKey) {
        return { registered: false, reason: "vapid_not_configured" };
      }

      const reg = await navigator.serviceWorker.ready;
      const existing = await reg?.pushManager?.getSubscription();
      if (!existing) {
        return { registered: false, reason: "no_browser_subscription" };
      }
      const subJson = (
        typeof existing.toJSON === "function" ? existing.toJSON() : existing
      ) as {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
      if (!subJson?.endpoint || !subJson?.keys?.p256dh || !subJson?.keys?.auth) {
        return { registered: false, reason: "invalid_subscription" };
      }

      const cacheKey = `${userId}:web:${subJson.endpoint}`;
      if (lastRegisteredKey === cacheKey) {
        return { registered: true, provider: "web_push" };
      }

      await notificationsApi.registerPushEndpoint({
        provider: "web_push",
        platform: /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || "")
          ? "mobile_browser"
          : "web",
        deviceId: deviceId || undefined,
        deviceName,
        userAgent: navigator.userAgent || "",
        appVersion,
        subscription: {
          endpoint: subJson.endpoint,
          keys: subJson.keys as { p256dh: string; auth: string },
        },
      });
      lastRegisteredKey = cacheKey;
      return { registered: true, provider: "web_push" };
    }

    if (nativeTokenProvider) {
      const fcmToken = await nativeTokenProvider();
      if (fcmToken && fcmToken.trim()) {
        const cleanToken = fcmToken.trim();
        const cacheKey = `${userId}:fcm:${deviceId || ""}:${cleanToken}`;
        if (lastRegisteredKey === cacheKey) {
          return { registered: true, provider: "fcm" };
        }
        await notificationsApi.registerPushEndpoint({
          provider: "fcm",
          platform: Platform.OS === "ios" ? "ios" : "android",
          deviceId: deviceId || undefined,
          deviceName,
          appVersion,
          token: cleanToken,
        });
        lastRegisteredKey = cacheKey;
        return { registered: true, provider: "fcm" };
      }
    }

    const availability = getNotificationAvailability();
    if (!availability.available) {
      return { registered: false, reason: availability.reason };
    }
    if (!availability.isPhysicalDevice) {
      return { registered: false, reason: "physical_device_required" };
    }

    const Notifications = getExpoNotificationsModule();
    if (typeof Notifications?.getExpoPushTokenAsync !== "function") {
      return { registered: false, reason: "expo_notifications_unavailable" };
    }

    await ensureAndroidDefaultNotificationChannel();

    const tokenResp = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    const expoToken = tokenResp?.data ? String(tokenResp.data).trim() : "";
    if (!expoToken) {
      return { registered: false, reason: "empty_expo_push_token" };
    }

    const cacheKey = `${userId}:expo:${deviceId || ""}:${expoToken}`;
    if (lastRegisteredKey === cacheKey) {
      return { registered: true, provider: "expo" };
    }

    await notificationsApi.registerPushEndpoint({
      provider: "expo",
      platform: Platform.OS === "ios" ? "ios" : "android",
      deviceId: deviceId || undefined,
      deviceName,
      appVersion,
      token: expoToken,
    });
    lastRegisteredKey = cacheKey;
    return { registered: true, provider: "expo" };
  } catch (err) {
    return {
      registered: false,
      reason: err instanceof Error ? err.message : "push_registration_failed",
    };
  }
}

export async function unregisterDevicePushOnLogout(): Promise<void> {
  lastRegisteredKey = null;
  try {
    const deviceId = await getDeviceId().catch(() => null);
    if (deviceId) {
      await notificationsApi
        .removePushEndpoint({ deviceId, reason: "user_logout" })
        .catch(() => {});
    }
  } catch {
    // Non-blocking on logout
  }
}
