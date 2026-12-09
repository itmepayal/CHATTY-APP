import { AppState, type AppStateStatus } from "react-native";
import type { DeviceLinkV2RequestPayload } from "./e2ee.api";
import { E2EE_STATUS, mobileE2EEManager } from "./e2eeManager";
import { notificationSocket } from "../realtime/notificationSocket";
import { performLogout } from "../api/auth.api";

export interface DeviceLinkSnapshot {
  e2eeStatus: string;
  state: typeof mobileE2EEManager.newDeviceLinkState;
  request: DeviceLinkV2RequestPayload | null;
  error: string | null;
  errorCode: string | null;
  hasTrustedDevices: boolean | null;
  pendingApprovalRequests: DeviceLinkV2RequestPayload[];
  deniedNotice: string | null;
}

export function getDeviceLinkSnapshot(): DeviceLinkSnapshot {
  return {
    e2eeStatus: mobileE2EEManager.status,
    state: mobileE2EEManager.newDeviceLinkState,
    request: mobileE2EEManager.newDeviceLinkRequest,
    error: mobileE2EEManager.newDeviceLinkError,
    errorCode: mobileE2EEManager.newDeviceLinkErrorCode,
    hasTrustedDevices: mobileE2EEManager.hasTrustedDevices,
    pendingApprovalRequests: [...mobileE2EEManager.pendingApprovalRequests],
    deniedNotice: mobileE2EEManager.linkDeniedNotice,
  };
}

let socketBridgeStarted = false;
let unsubSocketBridge: (() => void) | null = null;
let appStateBridgeSub: { remove?: () => void } | null = null;

/**
 * Attaches a single shared listener set bridging notificationSocket + AppState to mobileE2EEManager.
 * Safe to call multiple times (idempotent).
 */
export function startDeviceLinkRealtimeBridge(): () => void {
  if (socketBridgeStarted) {
    return () => {};
  }
  socketBridgeStarted = true;

  unsubSocketBridge = notificationSocket.subscribe({
    onConnected: () => {
      if (mobileE2EEManager.status === E2EE_STATUS.READY) {
        void mobileE2EEManager.refreshPendingApprovalRequests();
      } else if (
        mobileE2EEManager.status === E2EE_STATUS.RESTORE_REQUIRED &&
        mobileE2EEManager.newDeviceLinkState === "pending"
      ) {
        void mobileE2EEManager.pollNewDeviceLinkStatus().catch(() => {});
      }
    },
    onDeviceLinkRequested: (payload) => {
      mobileE2EEManager.enqueuePendingApprovalRequest(
        payload as DeviceLinkV2RequestPayload,
      );
    },
    onDeviceLinkApproved: (payload) => {
      const requestId = payload?.requestId || payload?.id;
      if (requestId) {
        void mobileE2EEManager
          .consumeNewDeviceApproval(
            requestId,
            payload?.encryptedPayload,
            payload?.challengeNonce || null,
          )
          .catch(() => {});
      }
    },
    onDeviceLinkDenied: (payload) => {
      void mobileE2EEManager
        .handleNewDeviceLinkDenied(payload?.message)
        .then(async () => {
          await performLogout().catch(() => {});
        });
    },
    onDeviceLinkExpired: () => {
      void mobileE2EEManager.handleNewDeviceLinkExpired();
    },
    onDeviceLinkRequestResolved: (payload) => {
      mobileE2EEManager.removePendingApprovalRequest(
        payload?.requestId || payload?.id,
      );
    },
    onDeviceRevoked: (payload) => {
      void mobileE2EEManager
        .handleDeviceRevocation(payload?.deviceId)
        .then(async (wasCurrentDevice) => {
          if (wasCurrentDevice) {
            await performLogout().catch(() => {});
          }
        });
    },
  });

  if (AppState?.addEventListener) {
    appStateBridgeSub = AppState.addEventListener(
      "change",
      (nextState: AppStateStatus) => {
        if (nextState !== "active") return;
        if (mobileE2EEManager.status === E2EE_STATUS.READY) {
          void mobileE2EEManager.refreshPendingApprovalRequests();
        } else if (
          mobileE2EEManager.status === E2EE_STATUS.RESTORE_REQUIRED &&
          mobileE2EEManager.newDeviceLinkState === "pending"
        ) {
          void mobileE2EEManager.pollNewDeviceLinkStatus().catch(() => {});
        }
      },
    );
  }

  return () => {
    unsubSocketBridge?.();
    unsubSocketBridge = null;
    appStateBridgeSub?.remove?.();
    appStateBridgeSub = null;
    socketBridgeStarted = false;
  };
}
