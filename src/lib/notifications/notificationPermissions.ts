import { Linking, PermissionsAndroid, Platform } from "react-native";

export type NotificationPermissionState =
  | "granted"
  | "denied"
  | "blocked"
  | "prompt"
  | "system_managed"
  | "unsupported";

export function getExpoNotificationsModule(): typeof import("expo-notifications") | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-notifications");
  } catch {
    return null;
  }
}

export async function getNativeNotificationPermission(): Promise<NotificationPermissionState> {
  try {
    if (Platform.OS === "web") {
      if (typeof window === "undefined" || !("Notification" in window)) {
        return "unsupported";
      }
      const perm = window.Notification.permission;
      if (perm === "granted") return "granted";
      if (perm === "denied") return "blocked";
      return "prompt";
    }

    const Notifications = getExpoNotificationsModule();
    if (typeof Notifications?.getPermissionsAsync === "function") {
      const settings = await Notifications.getPermissionsAsync();
      if (settings.granted || settings.status === "granted") return "granted";
      if (settings.canAskAgain === false && settings.status === "denied") {
        return "blocked";
      }
      if (settings.status === "denied") return "denied";
      return "prompt";
    }

    if (Platform.OS === "android") {
      const apiLevel = Number(Platform.Version) || 0;
      if (apiLevel > 0 && apiLevel < 33) {
        return "granted";
      }
      const postNotif = PermissionsAndroid?.PERMISSIONS?.POST_NOTIFICATIONS;
      if (!postNotif || typeof PermissionsAndroid?.check !== "function") {
        return "granted";
      }
      const granted = await PermissionsAndroid.check(postNotif);
      return granted ? "granted" : "prompt";
    }

    return "system_managed";
  } catch {
    return "unsupported";
  }
}

export async function requestNativeNotificationPermission(): Promise<NotificationPermissionState> {
  try {
    if (Platform.OS === "web") {
      if (typeof window === "undefined" || !("Notification" in window)) {
        return "unsupported";
      }
      const res = await window.Notification.requestPermission();
      if (res === "granted") return "granted";
      if (res === "denied") return "blocked";
      return "prompt";
    }

    const Notifications = getExpoNotificationsModule();
    if (typeof Notifications?.requestPermissionsAsync === "function") {
      const res = await Notifications.requestPermissionsAsync();
      if (res.granted || res.status === "granted") {
        if (Platform.OS === "android" && typeof Notifications.setNotificationChannelAsync === "function") {
          await Notifications.setNotificationChannelAsync("default", {
            name: "Chatty Notifications",
            importance: Notifications.AndroidImportance?.HIGH ?? 4,
          }).catch(() => {});
        }
        return "granted";
      }
      if (res.canAskAgain === false) return "blocked";
      return "denied";
    }

    if (Platform.OS === "android") {
      const apiLevel = Number(Platform.Version) || 0;
      if (apiLevel > 0 && apiLevel < 33) {
        return "granted";
      }
      const postNotif = PermissionsAndroid?.PERMISSIONS?.POST_NOTIFICATIONS;
      if (!postNotif || typeof PermissionsAndroid?.request !== "function") {
        return "granted";
      }
      const res = await PermissionsAndroid.request(postNotif, {
        title: "Allow Chatty notifications",
        message:
          "Enable notifications so you receive alerts for new messages, group updates, and login approvals.",
        buttonPositive: "Allow",
        buttonNegative: "Not now",
      });
      if (res === PermissionsAndroid.RESULTS.GRANTED) return "granted";
      if (res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return "blocked";
      return "denied";
    }

    await openSystemNotificationSettings();
    return "system_managed";
  } catch {
    return "denied";
  }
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
