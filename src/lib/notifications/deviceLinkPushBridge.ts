import { Platform } from "react-native";
import { E2EE_STATUS, mobileE2EEManager } from "../e2ee/e2eeManager";
import { getExpoNotificationsModule } from "./notificationPermissions";

const handledNotificationResponseIds = new Set<string>();

export function isDeviceLinkNotificationData(
  data: Record<string, unknown> | null | undefined,
): boolean {
  if (!data || typeof data !== "object") return false;
  const type = String(data.type || data.event || "").toLowerCase();
  const action = String(data.action || "").toLowerCase();
  return (
    type === "device_link_request" ||
    type === "security_device_link_requested" ||
    type === "device:link_requested" ||
    action === "approve_device_link" ||
    Boolean(data.requestId && !data.chatId && !data.groupId)
  );
}

export function handleDeviceLinkNotificationTap(
  data: Record<string, unknown> | null | undefined,
): boolean {
  if (!isDeviceLinkNotificationData(data)) {
    return false;
  }
  if (
    mobileE2EEManager.status === E2EE_STATUS.READY &&
    mobileE2EEManager.me?.privateJwk?.d
  ) {
    void mobileE2EEManager.refreshPendingApprovalRequests();
  }
  return true;
}

/**
 * Registers notification-tap listeners for both background resume and killed-app cold start
 * so tapping a device approval push alert opens DeviceLinkApprovalModal directly.
 */
export function attachDeviceLinkPushHandlers(opts?: {
  onApprovalNotificationTap?: (data: Record<string, unknown>) => void;
}): () => void {
  if (Platform.OS === "web") return () => {};
  const Notifications = getExpoNotificationsModule();
  if (!Notifications) return () => {};

  const processResponse = (
    response: import("expo-notifications").NotificationResponse | null | undefined,
  ) => {
    if (!response) return;
    const identifier = response.notification?.request?.identifier;
    if (identifier) {
      if (handledNotificationResponseIds.has(identifier)) return;
      handledNotificationResponseIds.add(identifier);
    }
    const rawData =
      (response.notification?.request?.content?.data as Record<string, unknown> | undefined) ??
      undefined;
    if (handleDeviceLinkNotificationTap(rawData) && rawData) {
      opts?.onApprovalNotificationTap?.(rawData);
    }
  };

  if (typeof Notifications.getLastNotificationResponseAsync === "function") {
    void Notifications.getLastNotificationResponseAsync()
      .then((last) => processResponse(last))
      .catch(() => {});
  }

  let sub: { remove: () => void } | null = null;
  if (typeof Notifications.addNotificationResponseReceivedListener === "function") {
    sub = Notifications.addNotificationResponseReceivedListener((response) => {
      processResponse(response);
    });
  }

  return () => {
    sub?.remove?.();
    sub = null;
  };
}
