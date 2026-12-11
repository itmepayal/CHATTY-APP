import { useState, useEffect } from "react";
import { AppState, AppStateStatus } from "react-native";
import {
  appLockStorage,
  AppLockConfig,
  AppLockTimeout,
} from "../lib/storage/appLockStorage";
import { authApi } from "../lib/api/auth.api";
import { privacyApi, type PrivacySettings } from "../lib/api/privacy.api";
import { privacyStore } from "../lib/privacy/privacyStore";
import { chatLockManager } from "../lib/messages/chatLockManager";

const TIMEOUT_MS: Record<AppLockTimeout, number> = {
  immediately: 0,
  "30s": 30 * 1000,
  "1m": 60 * 1000,
  "5m": 5 * 60 * 1000,
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
};

type AppLockState = {
  isReady: boolean;
  isLocked: boolean;
  isUnlockedThisSession: boolean;
  isConfigured: boolean;
  inBackgroundShield: boolean;
  autoLockDuration: AppLockTimeout;
  biometricsEnabled: boolean;
  biometricsSupported: boolean;
  unlockToken: string | null;
  failedAttempts: number;
  remainingCooldownSeconds: number;
  biometricError: string | null;
};

let globalState: AppLockState = {
  isReady: false,
  isLocked: false,
  isUnlockedThisSession: false,
  isConfigured: false,
  inBackgroundShield: false,
  autoLockDuration: "immediately",
  biometricsEnabled: false,
  biometricsSupported: false,
  unlockToken: null,
  failedAttempts: 0,
  remainingCooldownSeconds: 0,
  biometricError: null,
};

const listeners = new Set<(s: AppLockState) => void>();

function notify() {
  listeners.forEach((fn) => fn({ ...globalState }));
}

let lastBackgroundTimestamp = 0;
let lastInteractionTimestamp = Date.now();
let lockoutTimer: ReturnType<typeof setInterval> | null = null;
let idleIntervalTimer: ReturnType<typeof setInterval> | null = null;
let appStateSubscription: { remove?: () => void } | null = null;
let initialized = false;

export function markAppLockInteraction(): void {
  lastInteractionTimestamp = Date.now();
}

function engageLockCascade() {
  globalState.isLocked = true;
  globalState.isUnlockedThisSession = false;
  globalState.unlockToken = null;
  globalState.biometricError = null;
  chatLockManager.lockAll();
  notify();
}

function normalizePinString(pin: unknown): string {
  return typeof pin === "string" ? pin : String(pin ?? "");
}

function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

function getLockoutSeconds(attempts: number): number {
  if (attempts >= 6) return 300;
  if (attempts === 5) return 60;
  if (attempts === 4) return 30;
  return 0;
}

function startCooldown(seconds: number) {
  if (lockoutTimer) clearInterval(lockoutTimer);
  globalState.remainingCooldownSeconds = seconds;
  notify();

  lockoutTimer = setInterval(() => {
    if (globalState.remainingCooldownSeconds <= 1) {
      if (lockoutTimer) {
        clearInterval(lockoutTimer);
        lockoutTimer = null;
      }
      globalState.remainingCooldownSeconds = 0;
      void appLockStorage.setLockout({
        failedAttempts: globalState.failedAttempts,
        lockoutUntil: 0,
      });
      notify();
    } else {
      globalState.remainingCooldownSeconds -= 1;
      notify();
    }
  }, 1000);
}

function ensureAppStateListener() {
  if (!idleIntervalTimer) {
    idleIntervalTimer = setInterval(() => {
      if (!globalState.isConfigured || globalState.isLocked) return;
      const maxIdle = TIMEOUT_MS[globalState.autoLockDuration] ?? 0;
      if (maxIdle > 0 && Date.now() - lastInteractionTimestamp >= maxIdle) {
        engageLockCascade();
      }
    }, 5000);
    (idleIntervalTimer as any)?.unref?.();
  }
  if (appStateSubscription) return;
  appStateSubscription =
    AppState?.addEventListener?.("change", (nextState: AppStateStatus) => {
      if (nextState === "background" || nextState === "inactive") {
        lastBackgroundTimestamp = Date.now();
        if (globalState.isConfigured) {
          globalState.inBackgroundShield = true;
          if (globalState.autoLockDuration === "immediately" && nextState === "background") {
            engageLockCascade();
          } else {
            notify();
          }
        }
      } else if (nextState === "active") {
        globalState.inBackgroundShield = false;
        if (!globalState.isConfigured) {
          notify();
          return;
        }
        if (globalState.isLocked) {
          notify();
          return;
        }

        const duration = globalState.autoLockDuration;
        const maxIdle = TIMEOUT_MS[duration] ?? 0;
        const elapsed =
          lastBackgroundTimestamp > 0
            ? Date.now() - lastBackgroundTimestamp
            : 0;

        if (
          lastBackgroundTimestamp > 0 &&
          (duration === "immediately" || elapsed >= maxIdle)
        ) {
          engageLockCascade();
        } else {
          lastInteractionTimestamp = Date.now();
          notify();
        }
      }
    }) ?? null;
}

async function hydrateFromLocalStorage(userId?: string | null): Promise<void> {
  if (userId !== undefined) {
    appLockStorage.setActiveUserId(userId);
  }

  const [cfg, lockout, bioSupported] = await Promise.all([
    appLockStorage.getConfig(),
    appLockStorage.getLockout(),
    appLockStorage.isBiometricsSupported(),
  ]);

  const isConfigured = Boolean(cfg?.enabled && cfg?.verifier);
  const now = Date.now();
  const remainingSecs = Math.max(
    0,
    Math.ceil((lockout.lockoutUntil - now) / 1000),
  );
  const shouldLock = isConfigured && !globalState.isUnlockedThisSession;

  globalState = {
    isReady: true,
    isLocked: shouldLock,
    isUnlockedThisSession: isConfigured ? globalState.isUnlockedThisSession : false,
    isConfigured,
    inBackgroundShield: false,
    autoLockDuration: cfg?.timeout || "immediately",
    biometricsEnabled: Boolean(cfg?.biometricsEnabled),
    biometricsSupported: bioSupported,
    unlockToken: shouldLock ? null : globalState.unlockToken,
    failedAttempts: lockout.failedAttempts || 0,
    remainingCooldownSeconds: remainingSecs,
    biometricError: null,
  };

  if (shouldLock) {
    chatLockManager.lockAll();
  }
  notify();

  if (remainingSecs > 0) {
    startCooldown(remainingSecs);
  }
}

export async function initAppLockForUser(userId?: string | null): Promise<void> {
  ensureAppStateListener();
  await hydrateFromLocalStorage(userId);
}

/**
 * Sync non-destructive settings after privacy fetch.
 * CRITICAL: Never enables App Lock from a remote/browser session if this device
 * has no local PIN verifier in SecureStore, and NEVER wipes local PIN config
 * simply because remote/other-device privacy reported appLockEnabled: false.
 */
export async function syncAppLockFromPrivacy(p: PrivacySettings): Promise<void> {
  const cfg = await appLockStorage.getConfig();
  const hasLocalConfig = Boolean(cfg?.enabled && cfg?.verifier);

  if (!hasLocalConfig) {
    globalState.isConfigured = false;
    globalState.isLocked = false;
    globalState.isUnlockedThisSession = false;
    globalState.unlockToken = null;
    globalState.autoLockDuration = p.appLockTimeout || "immediately";
    notify();
    return;
  }

  const wasConfigured = globalState.isConfigured;
  const timeout = cfg?.timeout || p.appLockTimeout || "immediately";
  globalState.isConfigured = true;
  globalState.autoLockDuration = timeout;
  globalState.biometricsEnabled = Boolean(cfg?.biometricsEnabled);

  if (!wasConfigured && !globalState.isUnlockedThisSession) {
    globalState.isLocked = true;
  }
  notify();
}

export async function resetAppLock({
  clearStorage = false,
}: { clearStorage?: boolean } = {}): Promise<void> {
  if (lockoutTimer) {
    clearInterval(lockoutTimer);
    lockoutTimer = null;
  }
  if (idleIntervalTimer) {
    clearInterval(idleIntervalTimer);
    idleIntervalTimer = null;
  }
  lastBackgroundTimestamp = 0;
  chatLockManager.lockAll();
  globalState = {
    ...globalState,
    isLocked: false,
    isUnlockedThisSession: false,
    isConfigured: false,
    inBackgroundShield: false,
    autoLockDuration: "immediately",
    biometricsEnabled: false,
    unlockToken: null,
    failedAttempts: 0,
    remainingCooldownSeconds: 0,
    biometricError: null,
  };
  notify();
  if (clearStorage) {
    await Promise.all([
      appLockStorage.setConfig(null),
      appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 }),
    ]);
    appLockStorage.setActiveUserId(null);
  }
}

async function initGlobalState() {
  if (initialized) return;
  initialized = true;

  privacyStore.onPrivacySync((p) => {
    void syncAppLockFromPrivacy(p);
  });

  ensureAppStateListener();
}

void initGlobalState();

export function useAppLock() {
  const [state, setState] = useState<AppLockState>({ ...globalState });

  useEffect(() => {
    listeners.add(setState);
    return () => {
      listeners.delete(setState);
    };
  }, []);

  const completeUnlock = async (
    cleanPin: string,
    unlockToken: string | null,
    existingCfg: AppLockConfig | null,
  ) => {
    if (!existingCfg?.verifier || appLockStorage.isLegacyVerifier(existingCfg.verifier)) {
      const { verifier } = await appLockStorage.hashPin(cleanPin);
      await appLockStorage.setConfig({
        enabled: true,
        verifier,
        timeout: existingCfg?.timeout || globalState.autoLockDuration,
        biometricsEnabled: Boolean(existingCfg?.biometricsEnabled),
      });
    }
    await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });

    globalState.isLocked = false;
    globalState.isUnlockedThisSession = true;
    globalState.inBackgroundShield = false;
    globalState.unlockToken = unlockToken;
    globalState.failedAttempts = 0;
    globalState.remainingCooldownSeconds = 0;
    globalState.biometricError = null;
    lastInteractionTimestamp = Date.now();
    lastBackgroundTimestamp = 0;
    notify();
  };

  const recordFailedAttempt = async () => {
    const newAttempts = globalState.failedAttempts + 1;
    const cooldown = getLockoutSeconds(newAttempts);
    const lockoutUntil = cooldown > 0 ? Date.now() + cooldown * 1000 : 0;

    globalState.failedAttempts = newAttempts;
    await appLockStorage.setLockout({
      failedAttempts: newAttempts,
      lockoutUntil,
    });

    if (cooldown > 0) {
      startCooldown(cooldown);
    }
    notify();
  };

  const unlock = async (pin: string): Promise<boolean> => {
    if (globalState.remainingCooldownSeconds > 0) return false;

    const cleanPin = normalizePinString(pin);
    if (!isValidPinFormat(cleanPin)) {
      return false;
    }

    const cfg = await appLockStorage.getConfig();
    const localMatch = cfg?.verifier
      ? await appLockStorage.verifyPin(cleanPin, cfg.verifier)
      : null;

    try {
      const verified = await privacyApi.verifyLockPin({
        pin: cleanPin,
        scope: "app",
      });

      // If this device has its own PBKDF2/local verifier and it disagrees with input,
      // never allow another device's PIN response to unlock this device.
      if (localMatch === false) {
        await recordFailedAttempt();
        return false;
      }

      await completeUnlock(cleanPin, verified.unlockToken || null, cfg);
      return true;
    } catch (err: any) {
      const status = err?.response?.status;

      if (status === 429) {
        const remaining = Number(err?.response?.data?.remainingSeconds) || 30;
        startCooldown(remaining);
        notify();
        return false;
      }

      // Offline, server error, or unseeded server device record (400):
      // trust verified local PBKDF2/legacy verifier in SecureStore
      if (localMatch === true && (!status || status >= 500 || status === 400)) {
        if (status === 400) {
          void privacyApi
            .setupLockPin({
              pin: cleanPin,
              timeout: cfg?.timeout || globalState.autoLockDuration,
            })
            .catch(() => {});
        }
        await completeUnlock(cleanPin, null, cfg);
        return true;
      }

      await recordFailedAttempt();
      return false;
    }
  };

  const unlockWithBiometrics = async (): Promise<boolean> => {
    if (
      globalState.remainingCooldownSeconds > 0 ||
      !globalState.biometricsEnabled
    ) {
      return false;
    }

    const res = await appLockStorage.authenticateBiometricsDetailed("Unlock Chatty");
    if (res.success) {
      globalState.isLocked = false;
      globalState.isUnlockedThisSession = true;
      globalState.inBackgroundShield = false;
      globalState.failedAttempts = 0;
      globalState.remainingCooldownSeconds = 0;
      globalState.biometricError = null;
      lastInteractionTimestamp = Date.now();
      lastBackgroundTimestamp = 0;
      await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });
      notify();
      return true;
    }
    if (res.status === "not_enrolled") {
      const cfg = await appLockStorage.getConfig();
      if (cfg) {
        cfg.biometricsEnabled = false;
        await appLockStorage.setConfig(cfg);
      }
      globalState.biometricsEnabled = false;
      globalState.biometricsSupported = false;
    }
    globalState.biometricError = res.message || null;
    notify();
    return false;
  };

  const lockNow = () => {
    if (globalState.isConfigured) {
      engageLockCascade();
    }
  };

  const setupPin = async (
    pin: string,
    timeout: AppLockTimeout = "immediately",
  ): Promise<boolean> => {
    const cleanPin = normalizePinString(pin);
    if (!isValidPinFormat(cleanPin)) {
      return false;
    }
    try {
      const serverRes = await privacyApi.setupLockPin({
        pin: cleanPin,
        timeout,
      });
      const { verifier } = await appLockStorage.hashPin(cleanPin);
      const nextTimeout = serverRes.appLockTimeout || timeout;
      const newConfig: AppLockConfig = {
        enabled: true,
        verifier,
        timeout: nextTimeout,
        biometricsEnabled: globalState.biometricsEnabled,
      };
      await appLockStorage.setConfig(newConfig);
      await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });

      globalState.isConfigured = true;
      globalState.isLocked = false;
      globalState.isUnlockedThisSession = true;
      globalState.unlockToken = serverRes.unlockToken || null;
      globalState.autoLockDuration = nextTimeout;
      globalState.failedAttempts = 0;
      globalState.remainingCooldownSeconds = 0;
      privacyStore.applyExternalPrivacyPatch({
        appLockEnabled: true,
        appLockTimeout: nextTimeout,
      });
      notify();
      return true;
    } catch {
      return false;
    }
  };

  const changePin = async (
    currentPin: string,
    newPin: string,
  ): Promise<boolean> => {
    const curPin = normalizePinString(currentPin);
    const nxtPin = normalizePinString(newPin);
    if (!isValidPinFormat(curPin) || !isValidPinFormat(nxtPin)) {
      return false;
    }

    try {
      const existingCfg = await appLockStorage.getConfig();
      if (existingCfg?.verifier) {
        const localOk = await appLockStorage.verifyPin(curPin, existingCfg.verifier);
        if (!localOk) return false;
      }

      try {
        await privacyApi.verifyLockPin({ pin: curPin, scope: "app" });
      } catch (verifyErr: any) {
        const st = verifyErr?.response?.status;
        if (!(st === 400 && existingCfg?.verifier)) {
          throw verifyErr;
        }
      }

      const serverRes = await privacyApi.setupLockPin({
        pin: nxtPin,
        timeout: existingCfg?.timeout || globalState.autoLockDuration,
      });
      const { verifier } = await appLockStorage.hashPin(nxtPin);
      const cfg: AppLockConfig = existingCfg || {
        enabled: true,
        verifier,
        timeout: globalState.autoLockDuration,
        biometricsEnabled: globalState.biometricsEnabled,
      };
      cfg.enabled = true;
      cfg.verifier = verifier;
      await appLockStorage.setConfig(cfg);
      globalState.unlockToken = serverRes.unlockToken || globalState.unlockToken;
      notify();
      return true;
    } catch {
      return false;
    }
  };

  const disablePin = async (currentPin: string): Promise<boolean> => {
    const cleanPin = normalizePinString(currentPin);
    if (!isValidPinFormat(cleanPin)) {
      return false;
    }

    try {
      const existingCfg = await appLockStorage.getConfig();
      if (existingCfg?.verifier) {
        const localOk = await appLockStorage.verifyPin(cleanPin, existingCfg.verifier);
        if (!localOk) return false;
      }

      try {
        await privacyApi.disableLockPin({
          pin: cleanPin,
          unlockToken: globalState.unlockToken ?? undefined,
        });
      } catch (disableErr: any) {
        const st = disableErr?.response?.status;
        if (!(st === 400 && existingCfg?.verifier)) {
          throw disableErr;
        }
      }

      await appLockStorage.setConfig(null);
      await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });
      globalState.isConfigured = false;
      globalState.isLocked = false;
      globalState.isUnlockedThisSession = false;
      globalState.inBackgroundShield = false;
      globalState.unlockToken = null;
      globalState.biometricError = null;
      chatLockManager.lockAll();
      privacyStore.applyExternalPrivacyPatch({
        appLockEnabled: false,
      });
      notify();
      return true;
    } catch {
      return false;
    }
  };

  const updateTimeout = async (timeout: AppLockTimeout): Promise<boolean> => {
    const cfg = await appLockStorage.getConfig();
    if (!cfg?.enabled || !cfg?.verifier) {
      return false;
    }

    const prev = globalState.autoLockDuration;
    globalState.autoLockDuration = timeout;
    notify();

    const ok = await privacyStore.setPrivacy("appLockTimeout", timeout);
    if (!ok) {
      globalState.autoLockDuration = prev;
      notify();
      return false;
    }

    cfg.timeout = timeout;
    await appLockStorage.setConfig(cfg);
    lastInteractionTimestamp = Date.now();
    return true;
  };

  const toggleBiometrics = async (enable: boolean): Promise<boolean> => {
    const cfg = await appLockStorage.getConfig();
    if (!cfg) return false;

    if (enable) {
      const enrolled = await appLockStorage.isBiometricsSupported();
      if (!enrolled) return false;
      const authed = await appLockStorage.authenticateBiometrics(
        "Enable biometric unlock",
      );
      if (!authed) return false;
    }

    cfg.biometricsEnabled = enable;
    await appLockStorage.setConfig(cfg);
    globalState.biometricsEnabled = enable;
    notify();
    return true;
  };

  const recoverWithPassword = async (password: string): Promise<boolean> => {
    try {
      const verified = await authApi.verifyPassword(password);
      if (!verified) return false;

      await privacyApi.disableLockPin({ password });
      await appLockStorage.setConfig(null);
      await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });

      if (lockoutTimer) {
        clearInterval(lockoutTimer);
        lockoutTimer = null;
      }

      globalState.isConfigured = false;
      globalState.isLocked = false;
      globalState.isUnlockedThisSession = false;
      globalState.inBackgroundShield = false;
      globalState.unlockToken = null;
      globalState.failedAttempts = 0;
      globalState.remainingCooldownSeconds = 0;
      globalState.biometricError = null;
      chatLockManager.lockAll();
      privacyStore.applyExternalPrivacyPatch({
        appLockEnabled: false,
      });
      notify();
      return true;
    } catch {
      return false;
    }
  };

  return {
    ...state,
    unlock,
    unlockWithBiometrics,
    lockNow,
    setupPin,
    changePin,
    disablePin,
    updateTimeout,
    toggleBiometrics,
    recoverWithPassword,
  };
}
