import {
  probeNativeMlsReadiness,
  type ChattyMlsEngineStatus,
} from "../../../modules/chatty-crypto";
import { getDeviceId } from "./e2eeDevice";
import { getOrCreateMlsSealingKey } from "./mlsStateStore";
import { getMlsStatusApi, type MlsStatusResponse } from "./mlsApi";

export type MlsBootstrapPhase =
  | "idle"
  | "loading"
  | "ready"
  | "native_module_missing"
  | "storage_error"
  | "error";

export interface MlsBootstrapDiagnostics {
  mlsActive: boolean;
  phase: MlsBootstrapPhase;
  nativeEngineStatus: ChattyMlsEngineStatus;
  secureStorageReady: boolean;
  serverStatus: MlsStatusResponse | null;
  retryable: boolean;
  errorMessage: string | null;
}

/**
 * Preparation-only automatic MLS initialization probe for Expo Android.
 * Checks SecureStore sealing readiness and native Rust module presence without
 * replacing legacy-v1/legacy-v2 encryption or enforcing an uncompiled gate.
 */
export async function probeMobileMlsBootstrap(opts?: {
  userId?: string | null;
  checkRemote?: boolean;
}): Promise<MlsBootstrapDiagnostics> {
  const nativeProbe = probeNativeMlsReadiness();
  let secureStorageReady = false;

  if (opts?.userId) {
    try {
      const deviceId = await getDeviceId();
      const key = await getOrCreateMlsSealingKey(opts.userId, deviceId);
      key.fill(0);
      secureStorageReady = true;
    } catch (err: any) {
      return {
        mlsActive: false,
        phase: "storage_error",
        nativeEngineStatus: nativeProbe.status,
        secureStorageReady: false,
        serverStatus: null,
        retryable: true,
        errorMessage:
          err?.message ||
          "Secure messaging setup couldn't finish. Your messages are still protected. Please try again.",
      };
    }
  }

  if (!nativeProbe.available) {
    return {
      mlsActive: false,
      phase: "native_module_missing",
      nativeEngineStatus: nativeProbe.status,
      secureStorageReady,
      serverStatus: null,
      retryable: true,
      errorMessage: nativeProbe.reason,
    };
  }

  let serverStatus: MlsStatusResponse | null = null;
  if (opts?.checkRemote) {
    serverStatus = await getMlsStatusApi();
  }

  return {
    mlsActive: false, // Stays false until native Rust OpenMLS integration is compiled and verified
    phase: "ready",
    nativeEngineStatus: nativeProbe.status,
    secureStorageReady,
    serverStatus,
    retryable: true,
    errorMessage: null,
  };
}
