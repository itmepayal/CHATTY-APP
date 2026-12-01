import { useState, useEffect } from "react";
import { AppState, AppStateStatus } from "react-native";
import {
  appLockStorage,
  AppLockConfig,
  AppLockTimeout,
} from "../lib/storage/appLockStorage";
import { authApi } from "../lib/api/auth.api";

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
  failedAttempts: 0,
  remainingCooldownSeconds: 0,
};

const listeners = new Set<(s: AppLockState) => void>();

function notify() {
  listeners.forEach((fn) => fn({ ...globalState }));
}

let lastBackgroundTimestamp = 0;
let lockoutTimer: any = null;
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
      clearInterval(lockoutTimer);
      lockoutTimer = null;
      globalState.remainingCooldownSeconds = 0;
      appLockStorage.setLockout({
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

async function initGlobalState() {
  if (initialized) return;
  initialized = true;

  const [cfg, lockout, bioSupported] = await Promise.all([
    appLockStorage.getConfig(),
    appLockStorage.getLockout(),
    appLockStorage.isBiometricsSupported(),
  ]);

  const isConfigured = Boolean(cfg?.enabled && cfg?.verifier);
  const now = Date.now();
  const remainingSecs = Math.max(0, Math.ceil((lockout.lockoutUntil - now) / 1000));

  globalState = {
    isLocked: isConfigured && !globalState.isUnlockedThisSession,
    isUnlockedThisSession: globalState.isUnlockedThisSession,
    isConfigured,
    autoLockDuration: cfg?.timeout || "immediately",
    biometricsEnabled: Boolean(cfg?.biometricsEnabled),
    biometricsSupported: bioSupported,
    failedAttempts: lockout.failedAttempts || 0,
    remainingCooldownSeconds: remainingSecs,
  };

  notify();

  if (remainingSecs > 0) {
    startCooldown(remainingSecs);
  }

  // AppState listener for auto-lock
  AppState.addEventListener("change", (nextState: AppStateStatus) => {
    if (nextState === "background" || nextState === "inactive") {
      lastBackgroundTimestamp = Date.now();
    } else if (nextState === "active") {
      if (!globalState.isConfigured || globalState.isLocked) return;

      const duration = globalState.autoLockDuration;
      const maxIdle = TIMEOUT_MS[duration] ?? 0;
      const elapsed = Date.now() - lastBackgroundTimestamp;

      if (lastBackgroundTimestamp > 0 && (duration === "immediately" || elapsed >= maxIdle)) {
        globalState.isLocked = true;
        globalState.isUnlockedThisSession = false;
        notify();
      }
    }
  });
}

// Call on startup
initGlobalState();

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

    const cfg = await appLockStorage.getConfig();
    if (!cfg?.verifier) {
      globalState.isLocked = false;
      globalState.isUnlockedThisSession = true;
      notify();
      return true;
    }

    const isValid = await appLockStorage.verifyPin(pin, cfg.verifier);
    if (isValid) {
      globalState.isLocked = false;
      globalState.isUnlockedThisSession = true;
      globalState.failedAttempts = 0;
      globalState.remainingCooldownSeconds = 0;
      await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });
      notify();
      return true;
    }

    // Handle failure
    const newAttempts = globalState.failedAttempts + 1;
    const cooldown = getLockoutSeconds(newAttempts);
    const lockoutUntil = cooldown > 0 ? Date.now() + cooldown * 1000 : 0;

    globalState.failedAttempts = newAttempts;
    await appLockStorage.setLockout({ failedAttempts: newAttempts, lockoutUntil });

    if (cooldown > 0) {
      startCooldown(cooldown);
    }
    notify();
    return false;
  };

  const unlockWithBiometrics = async (): Promise<boolean> => {
    if (globalState.remainingCooldownSeconds > 0 || !globalState.biometricsEnabled) {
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

  const setupPin = async (pin: string, timeout: AppLockTimeout = "immediately"): Promise<boolean> => {
    try {
      const { verifier } = await appLockStorage.hashPin(pin);
      const newConfig: AppLockConfig = {
        enabled: true,
        verifier,
        timeout,
        biometricsEnabled: globalState.biometricsEnabled,
      };
      await appLockStorage.setConfig(newConfig);

      globalState.isConfigured = true;
      globalState.isLocked = false;
      globalState.isUnlockedThisSession = true;
      globalState.autoLockDuration = timeout;
      notify();
      return true;
    } catch {
      return false;
    }
  };

  const changePin = async (currentPin: string, newPin: string): Promise<boolean> => {
    const cfg = await appLockStorage.getConfig();
    if (!cfg?.verifier) return false;

    const ok = await appLockStorage.verifyPin(currentPin, cfg.verifier);
    if (!ok) return false;

    const { verifier } = await appLockStorage.hashPin(newPin);
    cfg.verifier = verifier;
    await appLockStorage.setConfig(cfg);
    return true;
  };

  const disablePin = async (currentPin: string): Promise<boolean> => {
    const cfg = await appLockStorage.getConfig();
    if (cfg?.verifier) {
      const ok = await appLockStorage.verifyPin(currentPin, cfg.verifier);
      if (!ok) return false;
    }

    await appLockStorage.setConfig(null);
    globalState.isConfigured = false;
    globalState.isLocked = false;
    globalState.isUnlockedThisSession = false;
    notify();
    return true;
  };

  const updateTimeout = async (timeout: AppLockTimeout): Promise<void> => {
    const cfg = await appLockStorage.getConfig();
    if (cfg) {
      cfg.timeout = timeout;
      await appLockStorage.setConfig(cfg);
    }
    globalState.autoLockDuration = timeout;
    notify();
  };

  const toggleBiometrics = async (enable: boolean): Promise<boolean> => {
    const cfg = await appLockStorage.getConfig();
    if (!cfg) return false;

    if (enable) {
      const enrolled = await appLockStorage.isBiometricsSupported();
      if (!enrolled) return false;
      const authed = await appLockStorage.authenticateBiometrics("Enable biometric unlock");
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
      if (verified) {
        await appLockStorage.setConfig(null);
        await appLockStorage.setLockout({ failedAttempts: 0, lockoutUntil: 0 });

        if (lockoutTimer) {
          clearInterval(lockoutTimer);
          lockoutTimer = null;
        }

        globalState.isConfigured = false;
        globalState.isLocked = false;
        globalState.isUnlockedThisSession = false;
        globalState.failedAttempts = 0;
        globalState.remainingCooldownSeconds = 0;
        notify();
        return true;
      }
      return false;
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
