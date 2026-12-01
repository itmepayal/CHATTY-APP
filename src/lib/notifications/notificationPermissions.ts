import { Linking, PermissionsAndroid, Platform } from "react-native";

export type NotificationPermissionState =
  | "granted"
  | "denied"
  | "blocked"
  | "prompt"
  | "system_managed"
  | "unsupported";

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

    // iOS: expo-notifications is not installed in this project, so iOS notification
    // permission is managed directly in iOS Settings -> Chatty -> Notifications.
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
          "Enable notifications so you receive alerts for new messages, group updates, and incoming calls.",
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
