import { Linking, PermissionsAndroid, Platform } from "react-native";

export type NotificationPermissionState =
  | "granted"
  | "denied"
  | "blocked"
  | "prompt"
  | "system_managed"
  | "unsupported";

export type NotificationAvailabilityReason =
  | "ready"
  | "web_platform"
  | "expo_go_unsupported"
  | "missing_native_module"
  | "load_failed";

export interface NotificationAvailabilityResult {
  available: boolean;
  pushTokensAvailable: boolean;
  platform: string;
  isPhysicalDevice: boolean;
  isExpoGo: boolean;
  missingNativeModules: string[];
  reason: NotificationAvailabilityReason;
}

export interface StructuredNotificationPermissionResult {
  state: NotificationPermissionState;
  granted: boolean;
  canAskAgain: boolean;
  nativeAvailable: boolean;
  pushTokensAvailable: boolean;
  reason: string;
}

/**
 * Native Expo modules eagerly required when `expo-notifications` is imported.
 * Checking every one of them upfront via `requireOptionalNativeModule` ensures we
 * never invoke `requireNativeModule(...)` and crash if the installed binary was
 * built without `expo-notifications` (e.g. stale dev APK or Expo Go on Android).
 */
const REQUIRED_EXPO_NOTIFICATION_MODULES = [
  "ExpoPushTokenManager",
  "ExpoNotificationPermissionsModule",
  "ExpoNotificationsEmitter",
  "ExpoNotificationsHandlerModule",
  "ExpoNotificationChannelManager",
  "ExpoNotificationScheduler",
  "NotificationsServerRegistrationModule",
  "ExpoNotificationCategoriesModule",
  "ExpoNotificationPresenter",
  "ExpoBadgeModule",
] as const;

let cachedNotificationsModule: typeof import("expo-notifications") | null | undefined;
let cachedAvailability: NotificationAvailabilityResult | null = null;
let loggedMissingModulesOnce = false;

function loadExpoPackage(): {
  isRunningInExpoGo?: () => boolean;
  requireOptionalNativeModule?: (name: string) => unknown;
} | null {
  try {
    // Static string literal required by Metro bundler.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo");
  } catch {
    return null;
  }
}

function loadExpoConstants(): {
  default?: {
    appOwnership?: string | null;
    executionEnvironment?: string | null;
  };
} | null {
  try {
    // Static string literal required by Metro bundler.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-constants");
  } catch {
    return null;
  }
}

function loadExpoDevice(): { isDevice?: boolean } | null {
  try {
    // Static string literal required by Metro bundler.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-device");
  } catch {
    return null;
  }
}

function getExecutionContext(): { isExpoGo: boolean; isPhysicalDevice: boolean } {
  let isExpoGo = false;
  let isPhysicalDevice = true;

  try {
    const expoMod = loadExpoPackage();
    if (typeof expoMod?.isRunningInExpoGo === "function") {
      isExpoGo = Boolean(expoMod.isRunningInExpoGo());
    }
  } catch {
    // ignore
  }

  if (!isExpoGo) {
    try {
      const constantsMod = loadExpoConstants();
      const c = constantsMod?.default;
      if (
        c?.appOwnership === "expo" ||
        c?.executionEnvironment === "storeClient"
      ) {
        isExpoGo = true;
      }
    } catch {
      // ignore
    }
  }

  try {
    const deviceMod = loadExpoDevice();
    if (typeof deviceMod?.isDevice === "boolean") {
      isPhysicalDevice = deviceMod.isDevice;
    }
  } catch {
    // ignore
  }

  return { isExpoGo, isPhysicalDevice };
}

function hasNativeModuleSafely(moduleName: string): boolean {
  try {
    const g = globalThis as { expo?: { modules?: Record<string, unknown> } };
    if (g?.expo?.modules && moduleName in g.expo.modules && g.expo.modules[moduleName]) {
      return true;
    }

    const expoMod = loadExpoPackage();
    if (typeof expoMod?.requireOptionalNativeModule === "function") {
      return expoMod.requireOptionalNativeModule(moduleName) != null;
    }
  } catch {
    return false;
  }

  return false;
}

export function resetNotificationModuleCacheForTests(): void {
  cachedNotificationsModule = undefined;
  cachedAvailability = null;
  loggedMissingModulesOnce = false;
}

export function getNotificationAvailability(opts?: {
  forceRefresh?: boolean;
}): NotificationAvailabilityResult {
  const platform = Platform.OS;
  if (
    cachedAvailability &&
    cachedAvailability.platform === platform &&
    !opts?.forceRefresh
  ) {
    return cachedAvailability;
  }
  if (platform === "web") {
    cachedAvailability = {
      available: false,
      pushTokensAvailable: false,
      platform,
      isPhysicalDevice: true,
      isExpoGo: false,
      missingNativeModules: [],
      reason: "web_platform",
    };
    return cachedAvailability;
  }

  const { isExpoGo, isPhysicalDevice } = getExecutionContext();

  // Since Expo SDK 53+, remote push modules (ExpoPushTokenManager) are unsupported in Expo Go on Android.
  if (isExpoGo && platform === "android") {
    cachedAvailability = {
      available: false,
      pushTokensAvailable: false,
      platform,
      isPhysicalDevice,
      isExpoGo: true,
      missingNativeModules: ["ExpoPushTokenManager"],
      reason: "expo_go_unsupported",
    };
    return cachedAvailability;
  }

  const missingNativeModules = REQUIRED_EXPO_NOTIFICATION_MODULES.filter(
    (name) => !hasNativeModuleSafely(name),
  );

  if (missingNativeModules.length > 0) {
    if (!loggedMissingModulesOnce && typeof __DEV__ !== "undefined" && __DEV__) {
      loggedMissingModulesOnce = true;
      console.warn(
        `[notifications] Native notification module(s) unavailable (${missingNativeModules.join(", ")}). Rebuild Android dev client to enable native push; Socket.IO fallback remains active.`,
      );
    }
    cachedAvailability = {
      available: false,
      pushTokensAvailable: false,
      platform,
      isPhysicalDevice,
      isExpoGo,
      missingNativeModules,
      reason: "missing_native_module",
    };
    return cachedAvailability;
  }

  cachedAvailability = {
    available: true,
    pushTokensAvailable: isPhysicalDevice && !isExpoGo,
    platform,
    isPhysicalDevice,
    isExpoGo,
    missingNativeModules: [],
    reason: "ready",
  };
  return cachedAvailability;
}

export function isExpoNotificationsAvailable(): boolean {
  return getNotificationAvailability().available;
}

export function getExpoNotificationsModule(): typeof import("expo-notifications") | null {
  if (cachedNotificationsModule !== undefined) {
    return cachedNotificationsModule;
  }

  const availability = getNotificationAvailability();
  if (!availability.available) {
    cachedNotificationsModule = null;
    return null;
  }

  try {
    // Safe lazy require only after verifying all required native modules exist.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-notifications") as typeof import("expo-notifications");
    cachedNotificationsModule = mod;
    return mod;
  } catch {
    cachedNotificationsModule = null;
    cachedAvailability = {
      ...availability,
      available: false,
      pushTokensAvailable: false,
      reason: "load_failed",
    };
    return null;
  }
}

export async function ensureAndroidDefaultNotificationChannel(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  const Notifications = getExpoNotificationsModule();
  if (typeof Notifications?.setNotificationChannelAsync !== "function") {
    return false;
  }
  try {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Chatty Notifications",
      importance: Notifications.AndroidImportance?.HIGH ?? 4,
    });
    return true;
  } catch {
    return false;
  }
}

export async function getNativeNotificationPermissionDetails(): Promise<StructuredNotificationPermissionResult> {
  const availability = getNotificationAvailability();

  try {
    if (Platform.OS === "web") {
      if (typeof window === "undefined" || !("Notification" in window)) {
        return {
          state: "unsupported",
          granted: false,
          canAskAgain: false,
          nativeAvailable: false,
          pushTokensAvailable: false,
          reason: "browser_notifications_unsupported",
        };
      }
      const perm = window.Notification.permission;
      if (perm === "granted") {
        return {
          state: "granted",
          granted: true,
          canAskAgain: false,
          nativeAvailable: true,
          pushTokensAvailable: true,
          reason: "browser_granted",
        };
      }
      if (perm === "denied") {
        return {
          state: "blocked",
          granted: false,
          canAskAgain: false,
          nativeAvailable: true,
          pushTokensAvailable: false,
          reason: "browser_denied",
        };
      }
      return {
        state: "prompt",
        granted: false,
        canAskAgain: true,
        nativeAvailable: true,
        pushTokensAvailable: false,
        reason: "browser_default",
      };
    }

    const Notifications = getExpoNotificationsModule();
    if (typeof Notifications?.getPermissionsAsync === "function") {
      const settings = await Notifications.getPermissionsAsync();
      if (settings.granted || settings.status === "granted") {
        return {
          state: "granted",
          granted: true,
          canAskAgain: Boolean(settings.canAskAgain ?? true),
          nativeAvailable: true,
          pushTokensAvailable: availability.pushTokensAvailable,
          reason: "granted",
        };
      }
      if (settings.canAskAgain === false && settings.status === "denied") {
        return {
          state: "blocked",
          granted: false,
          canAskAgain: false,
          nativeAvailable: true,
          pushTokensAvailable: false,
          reason: "permission_blocked",
        };
      }
      if (settings.status === "denied") {
        return {
          state: "denied",
          granted: false,
          canAskAgain: Boolean(settings.canAskAgain ?? true),
          nativeAvailable: true,
          pushTokensAvailable: false,
          reason: "permission_denied",
        };
      }
      return {
        state: "prompt",
        granted: false,
        canAskAgain: Boolean(settings.canAskAgain ?? true),
        nativeAvailable: true,
        pushTokensAvailable: false,
        reason: "permission_undetermined",
      };
    }

    if (Platform.OS === "android") {
      const apiLevel = Number(Platform.Version) || 0;
      if (apiLevel > 0 && apiLevel < 33) {
        return {
          state: "granted",
          granted: true,
          canAskAgain: false,
          nativeAvailable: false,
          pushTokensAvailable: false,
          reason: availability.reason,
        };
      }
      const postNotif = PermissionsAndroid?.PERMISSIONS?.POST_NOTIFICATIONS;
      if (!postNotif || typeof PermissionsAndroid?.check !== "function") {
        return {
          state: "granted",
          granted: true,
          canAskAgain: false,
          nativeAvailable: false,
          pushTokensAvailable: false,
          reason: availability.reason,
        };
      }
      const granted = await PermissionsAndroid.check(postNotif);
      return {
        state: granted ? "granted" : "prompt",
        granted,
        canAskAgain: !granted,
        nativeAvailable: false,
        pushTokensAvailable: false,
        reason: granted ? "android_post_notifications_granted" : availability.reason,
      };
    }

    return {
      state: "system_managed",
      granted: false,
      canAskAgain: false,
      nativeAvailable: false,
      pushTokensAvailable: false,
      reason: availability.reason,
    };
  } catch {
    return {
      state: "unsupported",
      granted: false,
      canAskAgain: false,
      nativeAvailable: false,
      pushTokensAvailable: false,
      reason: "permission_check_failed",
    };
  }
}

export async function getNativeNotificationPermission(): Promise<NotificationPermissionState> {
  const details = await getNativeNotificationPermissionDetails();
  return details.state;
}

export async function requestNativeNotificationPermissionDetails(): Promise<StructuredNotificationPermissionResult> {
  const availability = getNotificationAvailability();

  try {
    if (Platform.OS === "web") {
      if (typeof window === "undefined" || !("Notification" in window)) {
        return {
          state: "unsupported",
          granted: false,
          canAskAgain: false,
          nativeAvailable: false,
          pushTokensAvailable: false,
          reason: "browser_notifications_unsupported",
        };
      }
      const res = await window.Notification.requestPermission();
      if (res === "granted") {
        return {
          state: "granted",
          granted: true,
          canAskAgain: false,
          nativeAvailable: true,
          pushTokensAvailable: true,
          reason: "browser_granted",
        };
      }
      if (res === "denied") {
        return {
          state: "blocked",
          granted: false,
          canAskAgain: false,
          nativeAvailable: true,
          pushTokensAvailable: false,
          reason: "browser_denied",
        };
      }
      return {
        state: "prompt",
        granted: false,
        canAskAgain: true,
        nativeAvailable: true,
        pushTokensAvailable: false,
        reason: "browser_default",
      };
    }

    const Notifications = getExpoNotificationsModule();
    if (typeof Notifications?.requestPermissionsAsync === "function") {
      const res = await Notifications.requestPermissionsAsync();
      if (res.granted || res.status === "granted") {
        await ensureAndroidDefaultNotificationChannel();
        return {
          state: "granted",
          granted: true,
          canAskAgain: Boolean(res.canAskAgain ?? true),
          nativeAvailable: true,
          pushTokensAvailable: availability.pushTokensAvailable,
          reason: "granted",
        };
      }
      if (res.canAskAgain === false) {
        return {
          state: "blocked",
          granted: false,
          canAskAgain: false,
          nativeAvailable: true,
          pushTokensAvailable: false,
          reason: "permission_blocked",
        };
      }
      return {
        state: "denied",
        granted: false,
        canAskAgain: Boolean(res.canAskAgain ?? true),
        nativeAvailable: true,
        pushTokensAvailable: false,
        reason: "permission_denied",
      };
    }

    if (Platform.OS === "android") {
      const apiLevel = Number(Platform.Version) || 0;
      if (apiLevel > 0 && apiLevel < 33) {
        return {
          state: "granted",
          granted: true,
          canAskAgain: false,
          nativeAvailable: false,
          pushTokensAvailable: false,
          reason: availability.reason,
        };
      }
      const postNotif = PermissionsAndroid?.PERMISSIONS?.POST_NOTIFICATIONS;
      if (!postNotif || typeof PermissionsAndroid?.request !== "function") {
        return {
          state: "granted",
          granted: true,
          canAskAgain: false,
          nativeAvailable: false,
          pushTokensAvailable: false,
          reason: availability.reason,
        };
      }
      const res = await PermissionsAndroid.request(postNotif, {
        title: "Allow Chatty notifications",
        message:
          "Enable notifications so you receive alerts for new messages, group updates, and login approvals.",
        buttonPositive: "Allow",
        buttonNegative: "Not now",
      });
      if (res === PermissionsAndroid.RESULTS.GRANTED) {
        return {
          state: "granted",
          granted: true,
          canAskAgain: false,
          nativeAvailable: false,
          pushTokensAvailable: false,
          reason: "android_post_notifications_granted",
        };
      }
      if (res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        return {
          state: "blocked",
          granted: false,
          canAskAgain: false,
          nativeAvailable: false,
          pushTokensAvailable: false,
          reason: "android_post_notifications_blocked",
        };
      }
      return {
        state: "denied",
        granted: false,
        canAskAgain: true,
        nativeAvailable: false,
        pushTokensAvailable: false,
        reason: "android_post_notifications_denied",
      };
    }

    await openSystemNotificationSettings();
    return {
      state: "system_managed",
      granted: false,
      canAskAgain: false,
      nativeAvailable: false,
      pushTokensAvailable: false,
      reason: availability.reason,
    };
  } catch {
    return {
      state: "denied",
      granted: false,
      canAskAgain: true,
      nativeAvailable: false,
      pushTokensAvailable: false,
      reason: "permission_request_failed",
    };
  }
}

export async function requestNativeNotificationPermission(): Promise<NotificationPermissionState> {
  const details = await requestNativeNotificationPermissionDetails();
  return details.state;
}

export async function openSystemNotificationSettings(): Promise<boolean> {
  try {
    if (Platform.OS === "web") return false;
    await Linking.openSettings();
    return true;
  } catch {
    return false;
  }
}
