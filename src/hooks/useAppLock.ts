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

const TIMEOUT_MS: Record<AppLockTimeout, number> = {
  immediately: 0,
  "1m": 60 * 1000,
  "5m": 5 * 60 * 1000,
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
};

type AppLockState = {
  isLocked: boolean;
  isUnlockedThisSession: boolean;
  isConfigured: boolean;
  autoLockDuration: AppLockTimeout;
  biometricsEnabled: boolean;
  biometricsSupported: boolean;
  unlockToken: string | null;
  failedAttempts: number;
  remainingCooldownSeconds: number;
};

let globalState: AppLockState = {
  isLocked: false,
  isUnlockedThisSession: false,
  isConfigured: false,
  autoLockDuration: "immediately",
  biometricsEnabled: false,
  biometricsSupported: false,
  unlockToken: null,
  failedAttempts: 0,
  remainingCooldownSeconds: 0,
};

const listeners = new Set<(s: AppLockState) => void>();

function notify() {
  listeners.forEach((fn) => fn({ ...globalState }));
}

let lastBackgroundTimestamp = 0;
let lockoutTimer: ReturnType<typeof setInterval> | null = null;
let initialized = false;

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

export async function syncAppLockFromPrivacy(p: PrivacySettings): Promise<void> {
  const cfg = await appLockStorage.getConfig();
  const serverEnabled = Boolean(p.appLockEnabled);
  const timeout = p.appLockTimeout || cfg?.timeout || "immediately";

  if (!serverEnabled) {
    if (cfg?.enabled) {
      await appLockStorage.setConfig(null);
    }
    globalState.isConfigured = false;
    globalState.isLocked = false;
    globalState.isUnlockedThisSession = false;
    globalState.unlockToken = null;
    globalState.autoLockDuration = timeout;
    notify();
    return;
  }

  const nextConfigured = Boolean(serverEnabled || (cfg?.enabled && cfg?.verifier));
  const wasConfigured = globalState.isConfigured;
  globalState.isConfigured = nextConfigured;
  globalState.autoLockDuration = timeout;
  if (cfg) {
    cfg.enabled = true;
    cfg.timeout = timeout;
    await appLockStorage.setConfig(cfg);
  }
  if (nextConfigured && !wasConfigured && !globalState.isUnlockedThisSession) {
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
  globalState = {
    ...globalState,
    isLocked: false,
    isUnlockedThisSession: false,
    isConfigured: false,
    autoLockDuration: "immediately",
    biometricsEnabled: false,
    unlockToken: null,
    failedAttempts: 0,
    remainingCooldownSeconds: 0,
  };
  notify();
  if (clearStorage) {
    await Promise.all([
      appLockStorage.setConfig(null),
      appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 }),
    ]);
  }
}

async function initGlobalState() {
  if (initialized) return;
  initialized = true;

  privacyStore.onPrivacySync((p) => {
    void syncAppLockFromPrivacy(p);
  });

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

  globalState = {
    isLocked: isConfigured && !globalState.isUnlockedThisSession,
    isUnlockedThisSession: globalState.isUnlockedThisSession,
    isConfigured,
    autoLockDuration: cfg?.timeout || "immediately",
    biometricsEnabled: Boolean(cfg?.biometricsEnabled),
    biometricsSupported: bioSupported,
    unlockToken: globalState.unlockToken,
    failedAttempts: lockout.failedAttempts || 0,
    remainingCooldownSeconds: remainingSecs,
  };

  notify();

  if (remainingSecs > 0) {
    startCooldown(remainingSecs);
  }

  AppState?.addEventListener?.("change", (nextState: AppStateStatus) => {
    if (nextState === "background" || nextState === "inactive") {
      lastBackgroundTimestamp = Date.now();
    } else if (nextState === "active") {
      if (!globalState.isConfigured || globalState.isLocked) return;

      const duration = globalState.autoLockDuration;
      const maxIdle = TIMEOUT_MS[duration] ?? 0;
      const elapsed = Date.now() - lastBackgroundTimestamp;

      if (
        lastBackgroundTimestamp > 0 &&
        (duration === "immediately" || elapsed >= maxIdle)
      ) {
        globalState.isLocked = true;
        globalState.isUnlockedThisSession = false;
        notify();
      }
    }
  });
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

  const unlock = async (pin: string): Promise<boolean> => {
    if (globalState.remainingCooldownSeconds > 0) return false;

    try {
      const verified = await privacyApi.verifyLockPin({ pin, scope: "app" });
      const { verifier } = await appLockStorage.hashPin(pin);
      const prevCfg = await appLockStorage.getConfig();
      await appLockStorage.setConfig({
        enabled: true,
        verifier,
        timeout: prevCfg?.timeout || globalState.autoLockDuration,
        biometricsEnabled: Boolean(prevCfg?.biometricsEnabled),
      });
      await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });

      globalState.isLocked = false;
      globalState.isUnlockedThisSession = true;
      globalState.unlockToken = verified.unlockToken || null;
      globalState.failedAttempts = 0;
      globalState.remainingCooldownSeconds = 0;
      notify();
      return true;
    } catch (err: any) {
      const status = err?.response?.status;

      if (status === 429) {
        const remaining = Number(err?.response?.data?.remainingSeconds) || 30;
        startCooldown(remaining);
        notify();
        return false;
      }

      // Offline / 5xx fallback using local PBKDF2/SHA-256 verifier
      if (!status || status >= 500) {
        const cfg = await appLockStorage.getConfig();
        if (cfg?.verifier) {
          const isValid = await appLockStorage.verifyPin(pin, cfg.verifier);
          if (isValid) {
            globalState.isLocked = false;
            globalState.isUnlockedThisSession = true;
            globalState.failedAttempts = 0;
            globalState.remainingCooldownSeconds = 0;
            await appLockStorage.setLockout({
              failedAttempts: 0,
              lockoutUntil: 0,
            });
            notify();
            return true;
          }
        }
      }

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

    const ok = await appLockStorage.authenticateBiometrics("Unlock Chatty");
    if (ok) {
      globalState.isLocked = false;
      globalState.isUnlockedThisSession = true;
      globalState.failedAttempts = 0;
      globalState.remainingCooldownSeconds = 0;
      await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });
      notify();
      return true;
    }
    return false;
  };

  const lockNow = () => {
    if (globalState.isConfigured) {
      globalState.isLocked = true;
      globalState.isUnlockedThisSession = false;
      notify();
    }
  };

  const setupPin = async (
    pin: string,
    timeout: AppLockTimeout = "immediately",
  ): Promise<boolean> => {
    try {
      const serverRes = await privacyApi.setupLockPin({ pin, timeout });
      const { verifier } = await appLockStorage.hashPin(pin);
      const nextTimeout = serverRes.appLockTimeout || timeout;
      const newConfig: AppLockConfig = {
        enabled: true,
        verifier,
        timeout: nextTimeout,
        biometricsEnabled: globalState.biometricsEnabled,
      };
      await appLockStorage.setConfig(newConfig);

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
    try {
      await privacyApi.verifyLockPin({ pin: currentPin, scope: "app" });
      const serverRes = await privacyApi.setupLockPin({
        pin: newPin,
        timeout: globalState.autoLockDuration,
      });
      const { verifier } = await appLockStorage.hashPin(newPin);
      const cfg = (await appLockStorage.getConfig()) || {
        enabled: true,
        verifier,
        timeout: globalState.autoLockDuration,
        biometricsEnabled: globalState.biometricsEnabled,
      };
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
    try {
      await privacyApi.disableLockPin({
        pin: currentPin,
        unlockToken: globalState.unlockToken ?? undefined,
      });
      await appLockStorage.setConfig(null);
      await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });
      globalState.isConfigured = false;
      globalState.isLocked = false;
      globalState.isUnlockedThisSession = false;
      globalState.unlockToken = null;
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
    const prev = globalState.autoLockDuration;
    globalState.autoLockDuration = timeout;
    notify();

    const ok = await privacyStore.setPrivacy("appLockTimeout", timeout);
    if (!ok) {
      globalState.autoLockDuration = prev;
      notify();
      return false;
    }

    const cfg = await appLockStorage.getConfig();
    if (cfg) {
      cfg.timeout = timeout;
      await appLockStorage.setConfig(cfg);
    }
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
      globalState.unlockToken = null;
      globalState.failedAttempts = 0;
      globalState.remainingCooldownSeconds = 0;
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
