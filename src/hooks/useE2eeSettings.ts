import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { apiErrorMessage } from "../lib/api/auth.api";
import {
  type DeviceRecord,
  type E2EEStatusResponse,
  getRegisteredDevicesApi,
  getUserPublicKeyApi,
  renameDeviceApi,
  revokeDeviceApi,
} from "../lib/e2ee/e2ee.api";
import {
  type EcPublicJwk,
  computeKeyFingerprint,
  formatShortFingerprint,
  publicKeysMatch,
} from "../lib/e2ee/e2eeCrypto";
import { clearDeviceCache, getDeviceId } from "../lib/e2ee/e2eeDevice";
import {
  type CryptoProviderDiagnosticState,
  E2EE_LIFECYCLE_STATE,
  E2EE_STATUS,
  type E2EEGateState,
  type E2EEStatusTone,
  type LocalKeyDiagnosticState,
  type MobileE2EELifecycleState,
  type MobileE2EEStatus,
  type SecureStorageDiagnosticState,
  type ServerKeyDiagnosticState,
  getE2EEStatusDisplay,
  mobileE2EEManager,
} from "../lib/e2ee/e2eeManager";
import { messagesStore } from "../lib/messages/messagesStore";
import { notificationSocket } from "../lib/realtime/notificationSocket";

export type E2eeActionKey =
  | "init"
  | "refresh"
  | "loadDevices"
  | "setupIdentity"
  | "restoreIdentity"
  | "changePassphrase"
  | "verifyRecoveryPassword"
  | "getStoredRecoveryKey"
  | "resetIdentity"
  | "revokeDevice"
  | "renameDevice"
  | "resyncDeviceKey"
  | "initiateDeviceLink"
  | "pollDeviceLink"
  | "cancelDeviceLink"
  | "approveDeviceLink";

export interface E2eeActionState {
  loading: boolean;
  error: string | null;
}

export type E2eeActionStateMap = Record<E2eeActionKey, E2eeActionState>;

export interface E2eeDeviceItem extends DeviceRecord {
  isCurrentDevice: boolean;
  fingerprint: string;
  shortFingerprint: string;
}

export interface E2eeIncomingLinkRequest {
  linkSessionId?: string;
  linkingPin?: string;
  newDeviceId?: string;
  newDeviceName?: string;
  expiresAt?: string;
}

export interface E2eeLinkSessionSummary {
  linkSessionId: string;
  linkingPin: string;
  expiresAt: string;
}

export type E2eeLinkFlowStatus =
  | "idle"
  | "pending"
  | "connecting"
  | "approved"
  | "completed"
  | "cancelled";

export interface E2eeLinkState {
  session: E2eeLinkSessionSummary | null;
  status: E2eeLinkFlowStatus;
  completedDeviceId: string | null;
}

export interface UseE2eeSettingsOptions {
  userId?: string | null;
  autoFetchDevices?: boolean;
}

interface ManagerSnapshot {
  status: MobileE2EEStatus;
  gateState: E2EEGateState;
  lifecycleState: MobileE2EELifecycleState;
  cryptoProviderState: CryptoProviderDiagnosticState;
  secureStorageState: SecureStorageDiagnosticState;
  localKeyState: LocalKeyDiagnosticState;
  serverKeyState: ServerKeyDiagnosticState;
  lastSyncedAt: number | null;
  serverStatus: E2EEStatusResponse | null;
  isDeviceRevoked: boolean;
  lastError: string | null;
  lastErrorCode: string | null;
  retryable: boolean;
  localPublicKey: EcPublicJwk | null;
  keyVersion: number | null;
}

const ACTION_KEYS: readonly E2eeActionKey[] = [
  "init",
  "refresh",
  "loadDevices",
  "setupIdentity",
  "restoreIdentity",
  "changePassphrase",
  "verifyRecoveryPassword",
  "getStoredRecoveryKey",
  "resetIdentity",
  "revokeDevice",
  "renameDevice",
  "resyncDeviceKey",
  "initiateDeviceLink",
  "pollDeviceLink",
  "cancelDeviceLink",
  "approveDeviceLink",
] as const;

function createInitialActionState(): E2eeActionStateMap {
  const map = {} as E2eeActionStateMap;
  for (const key of ACTION_KEYS) {
    map[key] = { loading: false, error: null };
  }
  return map;
}

function readManagerSnapshot(): ManagerSnapshot {
  return {
    status: mobileE2EEManager.status,
    gateState: mobileE2EEManager.getGateState(),
    lifecycleState:
      mobileE2EEManager.lifecycleState || E2EE_LIFECYCLE_STATE.UNINITIALIZED,
    cryptoProviderState: mobileE2EEManager.cryptoProviderState,
    secureStorageState: mobileE2EEManager.secureStorageState,
    localKeyState: mobileE2EEManager.localKeyState,
    serverKeyState: mobileE2EEManager.serverKeyState,
    lastSyncedAt: mobileE2EEManager.lastSyncedAt,
    serverStatus: mobileE2EEManager.serverStatus,
    isDeviceRevoked: mobileE2EEManager.isDeviceRevoked,
    lastError: mobileE2EEManager.lastError,
    lastErrorCode: mobileE2EEManager.lastErrorCode,
    retryable: mobileE2EEManager.retryable,
    localPublicKey: mobileE2EEManager.me?.publicJwk ?? null,
    keyVersion:
      mobileE2EEManager.me?.version ??
      mobileE2EEManager.serverStatus?.backupVersion ??
      null,
  };
}

function snapshotsEqual(a: ManagerSnapshot, b: ManagerSnapshot): boolean {
  return (
    a.status === b.status &&
    a.gateState === b.gateState &&
    a.lifecycleState === b.lifecycleState &&
    a.cryptoProviderState === b.cryptoProviderState &&
    a.secureStorageState === b.secureStorageState &&
    a.localKeyState === b.localKeyState &&
    a.serverKeyState === b.serverKeyState &&
    a.lastSyncedAt === b.lastSyncedAt &&
    a.serverStatus === b.serverStatus &&
    a.isDeviceRevoked === b.isDeviceRevoked &&
    a.lastError === b.lastError &&
    a.lastErrorCode === b.lastErrorCode &&
    a.retryable === b.retryable &&
    a.localPublicKey === b.localPublicKey &&
    a.keyVersion === b.keyVersion
  );
}

function getActiveUserIdSnapshot(): string | null {
  return messagesStore.getState().activeUserId ?? null;
}

export const CURRENT_DEVICE_REVOKE_BLOCKED_MSG =
  "You can't remove the device you're using. Use Reset Encryption Identity or log out instead.";

export function useE2eeSettings(options: UseE2eeSettingsOptions = {}) {
  const { userId: explicitUserId, autoFetchDevices = true } = options;

  const storeUserId = useSyncExternalStore(
    messagesStore.subscribe,
    getActiveUserIdSnapshot,
    getActiveUserIdSnapshot,
  );
  const resolvedUserId =
    explicitUserId ?? storeUserId ?? mobileE2EEManager.currentUserId ?? null;

  const mountedRef = useRef(true);
  const resolvedUserIdRef = useRef<string | null>(resolvedUserId);
  resolvedUserIdRef.current = resolvedUserId;

  const [snapshot, setSnapshot] =
    useState<ManagerSnapshot>(readManagerSnapshot);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [devices, setDevices] = useState<E2eeDeviceItem[]>([]);
  const [serverPublicKey, setServerPublicKey] = useState<EcPublicJwk | null>(
    null,
  );
  const [incomingLinkRequest, setIncomingLinkRequest] =
    useState<E2eeIncomingLinkRequest | null>(null);
  const [linkState, setLinkState] = useState<E2eeLinkState>({
    session: null,
    status: "idle",
    completedDeviceId: null,
  });
  const [actionState, setActionState] = useState<E2eeActionStateMap>(
    createInitialActionState,
  );

  const setSingleActionState = useCallback(
    (key: E2eeActionKey, next: E2eeActionState) => {
      if (!mountedRef.current) return;
      setActionState((prev) => ({
        ...prev,
        [key]: next,
      }));
    },
    [],
  );

  const clearActionError = useCallback((action?: E2eeActionKey) => {
    if (!mountedRef.current) return;
    setActionState((prev) => {
      if (action) {
        return {
          ...prev,
          [action]: { ...prev[action], error: null },
        };
      }
      const cleared = {} as E2eeActionStateMap;
      for (const k of ACTION_KEYS) {
        cleared[k] = { ...prev[k], error: null };
      }
      return cleared;
    });
  }, []);

  const syncFromManager = useCallback(() => {
    if (!mountedRef.current) return;
    const next = readManagerSnapshot();
    setSnapshot((prev) => (snapshotsEqual(prev, next) ? prev : next));
  }, []);

  const loadDevices = useCallback(async (): Promise<{
    ok: boolean;
    devices: E2eeDeviceItem[];
    error?: string;
  }> => {
    const uid = resolvedUserIdRef.current || mobileE2EEManager.currentUserId;
    setSingleActionState("loadDevices", { loading: true, error: null });
    try {
      const myDevId = await getDeviceId();
      if (mountedRef.current) {
        setDeviceId(myDevId);
      }
      const [rawDevices, userPub] = await Promise.all([
        getRegisteredDevicesApi(),
        uid
          ? getUserPublicKeyApi(uid).catch(() => null)
          : Promise.resolve(null),
      ]);

      const validDevices = Array.isArray(rawDevices) ? rawDevices : [];
      const mapped: E2eeDeviceItem[] = validDevices.map((d) => ({
        ...d,
        isCurrentDevice: d.deviceId === myDevId,
        fingerprint: d.publicKey ? computeKeyFingerprint(d.publicKey) : "",
        shortFingerprint: d.publicKey
          ? formatShortFingerprint(d.publicKey)
          : "",
      }));

      const currentServerDevice = validDevices.find(
        (d) => d.deviceId === myDevId,
      );
      const nextServerPub =
        currentServerDevice?.publicKey || userPub?.publicKey || null;

      if (mountedRef.current) {
        setDevices(mapped);
        setServerPublicKey(nextServerPub);
        setActionState((prev) => ({
          ...prev,
          loadDevices: { loading: false, error: null },
        }));
      }
      return { ok: true, devices: mapped };
    } catch (err: unknown) {
      const msg = apiErrorMessage(err, "Failed to load connected devices.");
      setSingleActionState("loadDevices", { loading: false, error: msg });
      return { ok: false, devices: [], error: msg };
    }
  }, [setSingleActionState]);

  const loadDevicesRef = useRef(loadDevices);
  loadDevicesRef.current = loadDevices;

  // Keep unmount guard accurate
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Resolve current deviceId once on mount
  useEffect(() => {
    let active = true;
    void getDeviceId()
      .then((id) => {
        if (active && mountedRef.current) setDeviceId(id);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Sync with manager status transitions + socket E2EE events; clean up on unmount
  useEffect(() => {
    let prevStatus = mobileE2EEManager.status;
    syncFromManager();

    const unsubManager = mobileE2EEManager.subscribe((nextStatus) => {
      syncFromManager();
      const transitioned = nextStatus !== prevStatus;
      prevStatus = nextStatus;
      if (
        transitioned &&
        autoFetchDevices &&
        (nextStatus === E2EE_STATUS.READY ||
          nextStatus === E2EE_STATUS.RESTORE_REQUIRED ||
          nextStatus === E2EE_STATUS.ERROR)
      ) {
        void loadDevicesRef.current();
      }
    });

    const unsubSocket = notificationSocket.subscribe({
      onE2EEDeviceChanged: (payload) => {
        const activeUid =
          resolvedUserIdRef.current || mobileE2EEManager.currentUserId;
        if (
          payload?.userId &&
          activeUid &&
          String(payload.userId) !== String(activeUid)
        ) {
          return;
        }
        clearDeviceCache();
        void loadDevicesRef.current();
      },
      onE2EEDeviceLinkRequested: (payload) => {
        if (!mountedRef.current) return;
        setIncomingLinkRequest(payload ?? null);
      },
      onE2EEDeviceLinkConnecting: (payload) => {
        if (!mountedRef.current) return;
        setLinkState((prev) => {
          if (
            prev.session?.linkSessionId &&
            payload?.linkSessionId &&
            prev.session.linkSessionId !== payload.linkSessionId
          ) {
            return prev;
          }
          return { ...prev, status: "connecting" };
        });
      },
      onE2EEDeviceLinkApproved: () => {
        if (!mountedRef.current) return;
        setLinkState((prev) =>
          prev.session ? { ...prev, status: "approved" } : prev,
        );
      },
      onE2EEDeviceLinkCompleted: (payload) => {
        if (!mountedRef.current) return;
        setLinkState((prev) => ({
          session: null,
          status: "completed",
          completedDeviceId:
            payload?.deviceId ?? prev.completedDeviceId ?? null,
        }));
        setIncomingLinkRequest((prev) =>
          prev &&
          payload?.linkSessionId &&
          prev.linkSessionId === payload.linkSessionId
            ? null
            : prev,
        );
        clearDeviceCache();
        void loadDevicesRef.current();
      },
      onE2EEDeviceLinkCancelled: (payload) => {
        if (!mountedRef.current) return;
        setLinkState((prev) => {
          if (
            prev.session?.linkSessionId &&
            payload?.linkSessionId &&
            prev.session.linkSessionId !== payload.linkSessionId
          ) {
            return prev;
          }
          return {
            session: null,
            status: "cancelled",
            completedDeviceId: null,
          };
        });
        setIncomingLinkRequest((prev) =>
          prev &&
          payload?.linkSessionId &&
          prev.linkSessionId === payload.linkSessionId
            ? null
            : prev,
        );
      },
      onE2EEBackupUpdated: () => {
        void mobileE2EEManager.refreshServerStatus().then(() => {
          syncFromManager();
        });
      },
      onE2EEReset: () => {
        void mobileE2EEManager.handleRemoteReset().then(() => {
          if (!mountedRef.current) return;
          setDevices([]);
          setServerPublicKey(null);
          setIncomingLinkRequest(null);
          setLinkState({
            session: null,
            status: "idle",
            completedDeviceId: null,
          });
          syncFromManager();
        });
      },
    });

    return () => {
      unsubManager();
      unsubSocket();
    };
  }, [autoFetchDevices, syncFromManager]);

  // Trigger a single deduplicated init ONLY when IDLE or switching user (no init storm)
  useEffect(() => {
    if (!resolvedUserId) return;
    const uid = String(resolvedUserId);
    const shouldInit =
      mobileE2EEManager.status === E2EE_STATUS.IDLE ||
      mobileE2EEManager.currentUserId !== uid;

    if (shouldInit) {
      setSingleActionState("init", { loading: true, error: null });
      void mobileE2EEManager
        .init(uid)
        .then((nextStatus) => {
          syncFromManager();
          setSingleActionState("init", {
            loading: false,
            error:
              nextStatus === E2EE_STATUS.ERROR ||
              nextStatus === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE
                ? mobileE2EEManager.lastError
                : null,
          });
          if (
            autoFetchDevices &&
            (nextStatus === E2EE_STATUS.READY ||
              nextStatus === E2EE_STATUS.RESTORE_REQUIRED ||
              nextStatus === E2EE_STATUS.ERROR)
          ) {
            void loadDevicesRef.current();
          }
        })
        .catch((err: unknown) => {
          setSingleActionState("init", {
            loading: false,
            error: apiErrorMessage(err, "Failed to initialize encryption."),
          });
        });
    } else if (
      autoFetchDevices &&
      (mobileE2EEManager.status === E2EE_STATUS.READY ||
        mobileE2EEManager.status === E2EE_STATUS.RESTORE_REQUIRED ||
        mobileE2EEManager.status === E2EE_STATUS.ERROR)
    ) {
      void loadDevicesRef.current();
    }
  }, [resolvedUserId, autoFetchDevices, setSingleActionState, syncFromManager]);

  const setupIdentity = useCallback(
    async (
      passphrase: string,
      options?: { recoveryKey?: string },
    ): Promise<{ ok: boolean; status: MobileE2EEStatus; error?: string }> => {
      setSingleActionState("setupIdentity", { loading: true, error: null });
      try {
        const nextStatus = await mobileE2EEManager.setupIdentity(passphrase, options);
        syncFromManager();
        if (nextStatus === E2EE_STATUS.READY) {
          void messagesStore.redecryptFailed().catch(() => {});
        }
        await loadDevicesRef.current();
        setSingleActionState("setupIdentity", { loading: false, error: null });
        return { ok: true, status: nextStatus };
      } catch (err: unknown) {
        const msg = apiErrorMessage(
          err,
          "Failed to set up encryption identity.",
        );
        syncFromManager();
        setSingleActionState("setupIdentity", { loading: false, error: msg });
        return { ok: false, status: mobileE2EEManager.status, error: msg };
      }
    },
    [setSingleActionState, syncFromManager],
  );

  const restoreIdentity = useCallback(
    async (
      passphrase: string,
    ): Promise<{ ok: boolean; status: MobileE2EEStatus; error?: string }> => {
      setSingleActionState("restoreIdentity", { loading: true, error: null });
      try {
        const nextStatus = await mobileE2EEManager.restoreIdentity(passphrase);
        syncFromManager();
        if (nextStatus === E2EE_STATUS.READY) {
          void messagesStore.redecryptFailed().catch(() => {});
        }
        await loadDevicesRef.current();
        setSingleActionState("restoreIdentity", {
          loading: false,
          error: null,
        });
        return { ok: true, status: nextStatus };
      } catch (err: unknown) {
        const msg = apiErrorMessage(
          err,
          "Invalid recovery password or backup unavailable.",
        );
        syncFromManager();
        setSingleActionState("restoreIdentity", { loading: false, error: msg });
        return { ok: false, status: mobileE2EEManager.status, error: msg };
      }
    },
    [setSingleActionState, syncFromManager],
  );

  const changePassphrase = useCallback(
    async (
      currentPassphrase: string,
      newPassphrase: string,
    ): Promise<{
      ok: boolean;
      backupVersion?: number;
      backupUpdatedAt?: string;
      error?: string;
    }> => {
      setSingleActionState("changePassphrase", { loading: true, error: null });
      try {
        const res = await mobileE2EEManager.changePassphrase(
          currentPassphrase,
          newPassphrase,
        );
        syncFromManager();
        setSingleActionState("changePassphrase", {
          loading: false,
          error: null,
        });
        return {
          ok: true,
          backupVersion: res?.backupVersion,
          backupUpdatedAt: res?.backupUpdatedAt,
        };
      } catch (err: unknown) {
        const msg = apiErrorMessage(err, "Failed to change recovery password.");
        syncFromManager();
        setSingleActionState("changePassphrase", {
          loading: false,
          error: msg,
        });
        return { ok: false, error: msg };
      }
    },
    [setSingleActionState, syncFromManager],
  );

  const verifyRecoveryPassword = useCallback(
    async (
      passphrase: string,
    ): Promise<{ ok: boolean; valid: boolean; error?: string }> => {
      setSingleActionState("verifyRecoveryPassword", {
        loading: true,
        error: null,
      });
      try {
        const valid =
          await mobileE2EEManager.verifyRecoveryPassword(passphrase);
        setSingleActionState("verifyRecoveryPassword", {
          loading: false,
          error: null,
        });
        return { ok: true, valid };
      } catch (err: unknown) {
        const msg = apiErrorMessage(err, "Failed to verify recovery password.");
        setSingleActionState("verifyRecoveryPassword", {
          loading: false,
          error: msg,
        });
        return { ok: false, valid: false, error: msg };
      }
    },
    [setSingleActionState],
  );

  const getStoredRecoveryKey = useCallback(async (): Promise<{
    ok: boolean;
    recoveryKey: string | null;
    error?: string;
  }> => {
    setSingleActionState("getStoredRecoveryKey", {
      loading: true,
      error: null,
    });
    try {
      const recoveryKey = await mobileE2EEManager.getStoredRecoveryKey();
      setSingleActionState("getStoredRecoveryKey", {
        loading: false,
        error: null,
      });
      return { ok: true, recoveryKey };
    } catch (err: unknown) {
      const msg = apiErrorMessage(err, "Could not read stored recovery key.");
      setSingleActionState("getStoredRecoveryKey", {
        loading: false,
        error: msg,
      });
      return { ok: false, recoveryKey: null, error: msg };
    }
  }, [setSingleActionState]);

  const refreshServerStatus = useCallback(async (): Promise<{
    ok: boolean;
    serverStatus: E2EEStatusResponse | null;
    error?: string;
  }> => {
    setSingleActionState("refresh", { loading: true, error: null });
    try {
      const nextServerStatus = await mobileE2EEManager.refreshServerStatus();
      syncFromManager();
      const devResult = await loadDevicesRef.current();
      if (!devResult.ok && devResult.error) {
        setSingleActionState("refresh", {
          loading: false,
          error: devResult.error,
        });
        return {
          ok: false,
          serverStatus: nextServerStatus,
          error: devResult.error,
        };
      }
      setSingleActionState("refresh", { loading: false, error: null });
      return { ok: true, serverStatus: nextServerStatus };
    } catch (err: unknown) {
      const msg = apiErrorMessage(err, "Failed to refresh encryption status.");
      setSingleActionState("refresh", { loading: false, error: msg });
      return {
        ok: false,
        serverStatus: mobileE2EEManager.serverStatus,
        error: msg,
      };
    }
  }, [setSingleActionState, syncFromManager]);

  const resetIdentity = useCallback(
    async (
      password: string,
    ): Promise<{
      ok: boolean;
      reset: boolean;
      status: MobileE2EEStatus;
      warning?: string;
      error?: string;
    }> => {
      setSingleActionState("resetIdentity", { loading: true, error: null });
      try {
        const res = await mobileE2EEManager.resetIdentity(password);
        if (mountedRef.current) {
          setIncomingLinkRequest(null);
          setLinkState({
            session: null,
            status: "idle",
            completedDeviceId: null,
          });
        }
        syncFromManager();
        await loadDevicesRef.current();
        setSingleActionState("resetIdentity", { loading: false, error: null });
        return {
          ok: true,
          reset: Boolean(res?.reset),
          status: mobileE2EEManager.status,
          warning: res?.warning,
        };
      } catch (err: unknown) {
        const msg = apiErrorMessage(
          err,
          "Failed to reset encryption identity.",
        );
        syncFromManager();
        setSingleActionState("resetIdentity", { loading: false, error: msg });
        return {
          ok: false,
          reset: false,
          status: mobileE2EEManager.status,
          error: msg,
        };
      }
    },
    [setSingleActionState, syncFromManager],
  );

  const retryInit = useCallback(async (): Promise<{
    ok: boolean;
    status: MobileE2EEStatus;
    error?: string;
  }> => {
    setSingleActionState("init", { loading: true, error: null });
    try {
      const uid = resolvedUserIdRef.current || mobileE2EEManager.currentUserId;
      const nextStatus = await mobileE2EEManager.retryInit(uid);
      syncFromManager();
      if (nextStatus === E2EE_STATUS.READY) {
        void messagesStore.redecryptFailed().catch(() => {});
        await loadDevicesRef.current();
      }
      const errMsg =
        nextStatus === E2EE_STATUS.ERROR ||
        nextStatus === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE
          ? mobileE2EEManager.lastError || "Could not initialize encryption."
          : null;
      setSingleActionState("init", { loading: false, error: errMsg });
      return {
        ok: nextStatus === E2EE_STATUS.READY,
        status: nextStatus,
        ...(errMsg ? { error: errMsg } : {}),
      };
    } catch (err: unknown) {
      const msg = apiErrorMessage(err, "Failed to initialize encryption.");
      syncFromManager();
      setSingleActionState("init", { loading: false, error: msg });
      return { ok: false, status: mobileE2EEManager.status, error: msg };
    }
  }, [setSingleActionState, syncFromManager]);

  const revokeDevice = useCallback(
    async (
      targetDeviceId: string,
    ): Promise<{ ok: boolean; error?: string }> => {
      setSingleActionState("revokeDevice", { loading: true, error: null });
      try {
        const myDevId = deviceId || (await getDeviceId());
        if (targetDeviceId === myDevId) {
          setSingleActionState("revokeDevice", {
            loading: false,
            error: CURRENT_DEVICE_REVOKE_BLOCKED_MSG,
          });
          return { ok: false, error: CURRENT_DEVICE_REVOKE_BLOCKED_MSG };
        }
        await revokeDeviceApi(targetDeviceId);
        clearDeviceCache();
        await loadDevicesRef.current();
        setSingleActionState("revokeDevice", { loading: false, error: null });
        return { ok: true };
      } catch (err: unknown) {
        const msg = apiErrorMessage(err, "Failed to remove device.");
        setSingleActionState("revokeDevice", { loading: false, error: msg });
        return { ok: false, error: msg };
      }
    },
    [deviceId, setSingleActionState],
  );

  const renameDevice = useCallback(
    async (
      targetDeviceId: string,
      deviceName: string,
    ): Promise<{ ok: boolean; error?: string }> => {
      const cleanName = String(deviceName || "").trim();
      if (!cleanName) {
        const msg = "Device name cannot be empty.";
        setSingleActionState("renameDevice", { loading: false, error: msg });
        return { ok: false, error: msg };
      }
      setSingleActionState("renameDevice", { loading: true, error: null });
      try {
        await renameDeviceApi(targetDeviceId, cleanName);
        clearDeviceCache();
        await loadDevicesRef.current();
        setSingleActionState("renameDevice", { loading: false, error: null });
        return { ok: true };
      } catch (err: unknown) {
        const msg = apiErrorMessage(err, "Failed to rename device.");
        setSingleActionState("renameDevice", { loading: false, error: msg });
        return { ok: false, error: msg };
      }
    },
    [setSingleActionState],
  );

  const resyncDeviceKey = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    setSingleActionState("resyncDeviceKey", { loading: true, error: null });
    try {
      const res = await mobileE2EEManager.resyncDeviceKey();
      syncFromManager();
      if (res && "resyncFailed" in res && res.resyncFailed) {
        setSingleActionState("resyncDeviceKey", {
          loading: false,
          error: res.reason,
        });
        return { ok: false, error: res.reason };
      }
      if (res && "isRevoked" in res && res.isRevoked) {
        const msg = "This device was revoked and cannot be re-synced.";
        setSingleActionState("resyncDeviceKey", { loading: false, error: msg });
        return { ok: false, error: msg };
      }
      await loadDevicesRef.current();
      void messagesStore.redecryptFailed().catch(() => {});
      setSingleActionState("resyncDeviceKey", { loading: false, error: null });
      return { ok: true };
    } catch (err: unknown) {
      const msg = apiErrorMessage(err, "Failed to sync encryption keys.");
      syncFromManager();
      setSingleActionState("resyncDeviceKey", { loading: false, error: msg });
      return { ok: false, error: msg };
    }
  }, [setSingleActionState, syncFromManager]);

  const initiateDeviceLink = useCallback(async (): Promise<{
    ok: boolean;
    session: E2eeLinkSessionSummary | null;
    error?: string;
  }> => {
    setSingleActionState("initiateDeviceLink", { loading: true, error: null });
    try {
      const res = await mobileE2EEManager.initiateDeviceLink();
      const summary: E2eeLinkSessionSummary = {
        linkSessionId: res.linkSessionId,
        linkingPin: res.linkingPin,
        expiresAt: res.expiresAt,
      };
      if (mountedRef.current) {
        setLinkState({
          session: summary,
          status: "pending",
          completedDeviceId: null,
        });
      }
      setSingleActionState("initiateDeviceLink", {
        loading: false,
        error: null,
      });
      return { ok: true, session: summary };
    } catch (err: unknown) {
      const msg = apiErrorMessage(err, "Could not start device linking.");
      setSingleActionState("initiateDeviceLink", {
        loading: false,
        error: msg,
      });
      return { ok: false, session: null, error: msg };
    }
  }, [setSingleActionState]);

  const pollDeviceLinkStatus = useCallback(
    async (
      linkSessionId?: string,
    ): Promise<{
      ok: boolean;
      ready: boolean;
      status: string;
      error?: string;
    }> => {
      setSingleActionState("pollDeviceLink", { loading: true, error: null });
      try {
        const res = await mobileE2EEManager.pollDeviceLinkStatus(linkSessionId);
        if (res.ready) {
          if (mountedRef.current) {
            setLinkState({
              session: null,
              status: "completed",
              completedDeviceId: null,
            });
          }
          syncFromManager();
          void messagesStore.redecryptFailed().catch(() => {});
          await loadDevicesRef.current();
        } else if (mountedRef.current && res.status === "connecting") {
          setLinkState((prev) => ({ ...prev, status: "connecting" }));
        }
        setSingleActionState("pollDeviceLink", { loading: false, error: null });
        return { ok: true, ready: res.ready, status: res.status };
      } catch (err: unknown) {
        const msg = apiErrorMessage(err, "Failed to check link status.");
        setSingleActionState("pollDeviceLink", { loading: false, error: msg });
        return { ok: false, ready: false, status: "error", error: msg };
      }
    },
    [setSingleActionState, syncFromManager],
  );

  const cancelDeviceLink = useCallback(
    async (
      linkSessionId?: string,
    ): Promise<{ ok: boolean; error?: string }> => {
      setSingleActionState("cancelDeviceLink", { loading: true, error: null });
      try {
        await mobileE2EEManager.cancelDeviceLink(linkSessionId);
        if (mountedRef.current) {
          setLinkState({
            session: null,
            status: "cancelled",
            completedDeviceId: null,
          });
        }
        setSingleActionState("cancelDeviceLink", {
          loading: false,
          error: null,
        });
        return { ok: true };
      } catch (err: unknown) {
        const msg = apiErrorMessage(err, "Failed to cancel device linking.");
        setSingleActionState("cancelDeviceLink", {
          loading: false,
          error: msg,
        });
        return { ok: false, error: msg };
      }
    },
    [setSingleActionState],
  );

  const approveDeviceLink = useCallback(
    async (params: {
      linkSessionId?: string;
      linkingPin?: string;
      targetEphemeralPublicKey?: EcPublicJwk;
      passphrase?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      setSingleActionState("approveDeviceLink", { loading: true, error: null });
      try {
        await mobileE2EEManager.approveDeviceLink(params);
        if (mountedRef.current) {
          setIncomingLinkRequest((prev) => {
            if (!prev) return null;
            if (
              params.linkSessionId &&
              prev.linkSessionId === params.linkSessionId
            ) {
              return null;
            }
            if (params.linkingPin && prev.linkingPin === params.linkingPin) {
              return null;
            }
            return prev;
          });
        }
        await loadDevicesRef.current();
        setSingleActionState("approveDeviceLink", {
          loading: false,
          error: null,
        });
        return { ok: true };
      } catch (err: unknown) {
        const msg = apiErrorMessage(err, "Could not approve device link.");
        setSingleActionState("approveDeviceLink", {
          loading: false,
          error: msg,
        });
        return { ok: false, error: msg };
      }
    },
    [setSingleActionState],
  );

  const dismissIncomingLinkRequest = useCallback(() => {
    if (!mountedRef.current) return;
    setIncomingLinkRequest(null);
  }, []);

  const statusDisplay: { label: string; tone: E2EEStatusTone } = useMemo(
    () => getE2EEStatusDisplay(snapshot.status),
    [snapshot.status],
  );

  const localFingerprint = useMemo(
    () =>
      snapshot.localPublicKey
        ? computeKeyFingerprint(snapshot.localPublicKey)
        : "",
    [snapshot.localPublicKey],
  );

  const localShortFingerprint = useMemo(
    () =>
      snapshot.localPublicKey
        ? formatShortFingerprint(snapshot.localPublicKey)
        : "",
    [snapshot.localPublicKey],
  );

  const serverFingerprint = useMemo(
    () => (serverPublicKey ? computeKeyFingerprint(serverPublicKey) : ""),
    [serverPublicKey],
  );

  const serverShortFingerprint = useMemo(
    () => (serverPublicKey ? formatShortFingerprint(serverPublicKey) : ""),
    [serverPublicKey],
  );

  const keysMatch = useMemo(
    () =>
      Boolean(
        snapshot.localPublicKey &&
        serverPublicKey &&
        publicKeysMatch(snapshot.localPublicKey, serverPublicKey),
      ),
    [snapshot.localPublicKey, serverPublicKey],
  );

  return {
    userId: resolvedUserId,
    status: snapshot.status,
    gateState: snapshot.gateState,
    lifecycleState: snapshot.lifecycleState,
    cryptoProviderState: snapshot.cryptoProviderState,
    secureStorageState: snapshot.secureStorageState,
    localKeyState: snapshot.localKeyState,
    serverKeyState: snapshot.serverKeyState,
    statusDisplay,
    isReady: snapshot.status === E2EE_STATUS.READY,
    isRestoreRequired: snapshot.status === E2EE_STATUS.RESTORE_REQUIRED,
    isSetupRequired: snapshot.status === E2EE_STATUS.SETUP_REQUIRED,
    isNotConfigured:
      snapshot.status === E2EE_STATUS.NOT_CONFIGURED ||
      snapshot.status === E2EE_STATUS.SETUP_REQUIRED,
    isError:
      snapshot.status === E2EE_STATUS.ERROR ||
      snapshot.status === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE,
    isCryptoUnavailable:
      snapshot.status === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE,
    isInitializing:
      snapshot.status === E2EE_STATUS.IDLE ||
      snapshot.status === E2EE_STATUS.LOADING ||
      snapshot.status === E2EE_STATUS.SETTING_UP ||
      snapshot.status === E2EE_STATUS.RESTORING,
    isDeviceRevoked: snapshot.isDeviceRevoked,
    lastError: snapshot.lastError,
    lastErrorCode: snapshot.lastErrorCode,
    retryable: snapshot.retryable,
    lastSyncedAt: snapshot.lastSyncedAt,
    serverStatus: snapshot.serverStatus,
    keyVersion: snapshot.keyVersion,
    backupVersion: snapshot.serverStatus?.backupVersion ?? null,
    backupUpdatedAt: snapshot.serverStatus?.backupUpdatedAt ?? null,
    publicKeyUpdatedAt: snapshot.serverStatus?.publicKeyUpdatedAt ?? null,
    hasBackup: Boolean(snapshot.serverStatus?.hasBackup),
    deviceId,
    devices,
    localPublicKey: snapshot.localPublicKey,
    serverPublicKey,
    localFingerprint,
    localShortFingerprint,
    serverFingerprint,
    serverShortFingerprint,
    keysMatch,
    incomingLinkRequest,
    linkState,
    actionState,
    clearActionError,
    dismissIncomingLinkRequest,
    loadDevices,
    retryInit,
    setupIdentity,
    restoreIdentity,
    changePassphrase,
    verifyRecoveryPassword,
    getStoredRecoveryKey,
    refreshServerStatus,
    resetIdentity,
    revokeDevice,
    renameDevice,
    resyncDeviceKey,
    initiateDeviceLink,
    pollDeviceLinkStatus,
    cancelDeviceLink,
    approveDeviceLink,
  };
}

export default useE2eeSettings;
