import { Platform } from "react-native";
import { E2EE_STATUS, mobileE2EEManager } from "../e2ee/e2eeManager";
import {
  ensureAndroidDefaultNotificationChannel,
  getExpoNotificationsModule,
  getNotificationAvailability,
} from "./notificationPermissions";

const handledNotificationResponseIds = new Set<string>();

export interface DeviceLinkPushBridgeStatus {
  attached: boolean;
  mode: "native_push" | "socket_fallback" | "unauthenticated" | "web_noop";
  reason: string;
  userId: string | null;
}

type ApprovalTapHandler = (data: Record<string, unknown>) => void;
type CallTapHandler = (
  data: Record<string, unknown>,
  actionIdentifier?: string,
) => void;

let activeSubscription: { remove?: () => void } | null = null;
let activeReceivedSubscription: { remove?: () => void } | null = null;
let activeTapHandler: ApprovalTapHandler | null = null;
let activeCallTapHandler: CallTapHandler | null = null;
let activeBridgeStatus: DeviceLinkPushBridgeStatus = {
  attached: false,
  mode: "unauthenticated",
  reason: "not_initialized",
  userId: null,
};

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

export function isCallNotificationData(
  data: Record<string, unknown> | null | undefined,
): boolean {
  if (!data || typeof data !== "object") return false;
  const type = String(data.type || data.event || "").toLowerCase();
  const category = String(data.category || "").toLowerCase();
  return (
    Boolean(data.callId) &&
    (type === "call_incoming_voice" ||
      type === "call_incoming_video" ||
      type === "call:incoming" ||
      category === "call")
  );
}

export function isCallEndedPushData(
  data: Record<string, unknown> | null | undefined,
): boolean {
  if (!data || typeof data !== "object") return false;
  const type = String(data.type || "").toLowerCase();
  return type === "call_ended" || type === "call_declined";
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

export function getDeviceLinkPushBridgeStatus(): DeviceLinkPushBridgeStatus {
  return { ...activeBridgeStatus };
}

export function resetDeviceLinkPushBridgeForTests(): void {
  activeSubscription?.remove?.();
  activeSubscription = null;
  activeReceivedSubscription?.remove?.();
  activeReceivedSubscription = null;
  activeTapHandler = null;
  activeCallTapHandler = null;
  handledNotificationResponseIds.clear();
  activeBridgeStatus = {
    attached: false,
    mode: "unauthenticated",
    reason: "not_initialized",
    userId: null,
  };
}

/**
 * Registers notification-tap listeners for both background resume and killed-app cold start
 * so tapping a device approval push alert opens DeviceLinkApprovalModal directly.
 *
 * Safe against missing native modules (falls back cleanly to Socket.IO link bridge),
 * duplicate invocations, and unauthenticated lifecycles.
 */
export function attachDeviceLinkPushHandlers(opts?: {
  isAuthenticated?: boolean;
  userId?: string | null;
  onApprovalNotificationTap?: ApprovalTapHandler;
  onCallNotificationTap?: CallTapHandler;
}): () => void {
  if (Platform.OS === "web") {
    activeBridgeStatus = {
      attached: false,
      mode: "web_noop",
      reason: "web_platform",
      userId: opts?.userId ?? null,
    };
    return () => {};
  }

  // Respect authentication gating when explicitly supplied; clean up if unauthenticated.
  if (opts?.isAuthenticated === false) {
    activeSubscription?.remove?.();
    activeSubscription = null;
    activeReceivedSubscription?.remove?.();
    activeReceivedSubscription = null;
    activeTapHandler = null;
    activeCallTapHandler = null;
    activeBridgeStatus = {
      attached: false,
      mode: "unauthenticated",
      reason: "not_authenticated",
      userId: null,
    };
    return () => {};
  }

  activeTapHandler = opts?.onApprovalNotificationTap ?? null;
  activeCallTapHandler = opts?.onCallNotificationTap ?? null;

  const availability = getNotificationAvailability();
  if (!availability.available) {
    activeBridgeStatus = {
      attached: false,
      mode: "socket_fallback",
      reason: availability.reason,
      userId: opts?.userId ?? null,
    };
    return () => {
      activeTapHandler = null;
      activeCallTapHandler = null;
    };
  }

  const Notifications = getExpoNotificationsModule();
  if (!Notifications) {
    activeBridgeStatus = {
      attached: false,
      mode: "socket_fallback",
      reason: "module_unavailable",
      userId: opts?.userId ?? null,
    };
    return () => {
      activeTapHandler = null;
      activeCallTapHandler = null;
    };
  }

  // Ensure Android default notification channel lazily after auth when native module is ready.
  void ensureAndroidDefaultNotificationChannel();

  let alive = true;
  const processResponse = (
    response: import("expo-notifications").NotificationResponse | null | undefined,
  ) => {
    if (!alive || !response) return;
    const identifier = response.notification?.request?.identifier;
    if (identifier) {
      if (handledNotificationResponseIds.has(identifier)) return;
      handledNotificationResponseIds.add(identifier);
    }
    const rawData =
      (response.notification?.request?.content?.data as Record<string, unknown> | undefined) ??
      undefined;
    if (handleDeviceLinkNotificationTap(rawData) && rawData) {
      activeTapHandler?.(rawData);
    } else if (isCallNotificationData(rawData) && rawData) {
      const actionId = response.actionIdentifier || "open";
      activeCallTapHandler?.(rawData, actionId);
      if (
        identifier &&
        typeof Notifications.dismissNotificationAsync === "function"
      ) {
        void Notifications.dismissNotificationAsync(identifier).catch(() => {});
      }
    }
  };

  if (
    !activeReceivedSubscription &&
    typeof Notifications.addNotificationReceivedListener === "function"
  ) {
    try {
      activeReceivedSubscription = Notifications.addNotificationReceivedListener(
        (notification) => {
          if (!alive) return;
          const rawData =
            (notification?.request?.content?.data as Record<string, unknown> | undefined) ??
            undefined;
          if (isCallEndedPushData(rawData)) {
            if (typeof Notifications.dismissAllNotificationsAsync === "function") {
              void Notifications.dismissAllNotificationsAsync().catch(() => {});
            }
          }
        },
      );
    } catch {
      activeReceivedSubscription = null;
    }
  }

  // Prevent duplicate native listener registration across StrictMode / re-mounts.
  if (!activeSubscription) {
    if (typeof Notifications.getLastNotificationResponseAsync === "function") {
      void Notifications.getLastNotificationResponseAsync()
        .then((last) => processResponse(last))
        .catch(() => {});
    }

    if (typeof Notifications.addNotificationResponseReceivedListener === "function") {
      try {
        activeSubscription = Notifications.addNotificationResponseReceivedListener(
          (response) => {
            processResponse(response);
          },
        );
      } catch {
        activeSubscription = null;
      }
    }
  }

  activeBridgeStatus = {
    attached: Boolean(activeSubscription),
    mode: activeSubscription ? "native_push" : "socket_fallback",
    reason: activeSubscription ? "ready" : "listener_registration_unavailable",
    userId: opts?.userId ?? null,
  };

  return () => {
    alive = false;
    activeSubscription?.remove?.();
    activeSubscription = null;
    activeReceivedSubscription?.remove?.();
    activeReceivedSubscription = null;
    activeTapHandler = null;
    activeCallTapHandler = null;
    activeBridgeStatus = {
      attached: false,
      mode: "unauthenticated",
      reason: "cleaned_up",
      userId: null,
    };
  };
}
