import { useSyncExternalStore } from "react";
import { apiErrorMessage, authApi } from "../api/auth.api";
import {
  isAlreadyEnabledError,
  isPendingSetupMissingError,
  parseRecoveryCodesData,
  parseTwoFactorSetupData,
} from "./twoFactorHelpers";

/**
 * Explicit state machine matching the server Two-Factor lifecycle:
 * disabled -> setup_pending -> authenticator_ready -> verification_pending
 *   -> enabled -> recovery_codes_shown -> enabled (done)
 * plus disabling / error transitions.
 */
export type TwoFactorPhase =
  | "disabled"
  | "setup_pending"
  | "authenticator_ready"
  | "verification_pending"
  | "enabled"
  | "recovery_codes_shown"
  | "disabling"
  | "error";

export type TwoFactorState = {
  phase: TwoFactorPhase;
  twoFactorEnabled: boolean | null;
  accountType: "user" | "admin" | null;
  loginAlerts: boolean | null;
  loadingStatus: boolean;
  statusError: string | undefined;
  error: string | undefined;
  setupExpired: boolean;
  /** Ephemeral enrollment artifacts held strictly in memory for the current attempt */
  qrCodeUrl: string | undefined;
  otpauthUrl: string | undefined;
  manualKey: string;
  /** Single-use recovery codes displayed once after POST /auth/2fa/enable */
  recoveryCodes: string[];
  recoveryWarning: string | undefined;
};

const createInitialState = (): TwoFactorState => ({
  phase: "disabled",
  twoFactorEnabled: null,
  accountType: null,
  loginAlerts: null,
  loadingStatus: false,
  statusError: undefined,
  error: undefined,
  setupExpired: false,
  qrCodeUrl: undefined,
  otpauthUrl: undefined,
  manualKey: "",
  recoveryCodes: [],
  recoveryWarning: undefined,
});

let state: TwoFactorState = createInitialState();
const listeners = new Set<() => void>();
const profileInvalidationListeners = new Set<() => void>();

/** Monotonic token to discard stale async status/setup/enable/disable responses */
let opSeq = 0;
let activeStatusSeq = 0;
let inFlightStatusPromise: Promise<{
  twoFactorEnabled: boolean | null;
  failed: boolean;
}> | null = null;

const emit = () => {
  for (const l of listeners) l();
};

const notifyProfileChanged = () => {
  for (const fn of profileInvalidationListeners) fn();
};

const setState = (patch: Partial<TwoFactorState>) => {
  state = { ...state, ...patch };
  emit();
};

const isInActiveEnrollmentAttempt = (phase: TwoFactorPhase): boolean =>
  phase === "setup_pending" ||
  phase === "authenticator_ready" ||
  phase === "verification_pending" ||
  phase === "recovery_codes_shown";

export const twoFactorStore = {
  getState(): TwoFactorState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  onProfileSyncNeeded(listener: () => void): () => void {
    profileInvalidationListeners.add(listener);
    return () => profileInvalidationListeners.delete(listener);
  },

  /**
   * Fetches authoritative status from GET /auth/check.
   * Never trusts cached or route-param flags; rejects stale responses via opSeq.
   */
  async refreshStatus(): Promise<{
    twoFactorEnabled: boolean | null;
    accountType: "user" | "admin" | null;
    loginAlerts: boolean | null;
    failed: boolean;
  }> {
    if (inFlightStatusPromise && activeStatusSeq === opSeq) {
      const existing = await inFlightStatusPromise;
      return {
        ...existing,
        accountType: state.accountType,
        loginAlerts: state.loginAlerts,
      };
    }

    const reqSeq = ++opSeq;
    activeStatusSeq = reqSeq;
    setState({ loadingStatus: true, statusError: undefined });

    const promise = (async () => {
      try {
        const res = await authApi.getSecurityStatus();
        if (reqSeq !== opSeq) {
          return {
            twoFactorEnabled: state.twoFactorEnabled,
            failed: Boolean(res.failed),
          };
        }

        if (res.failed) {
          setState({
            loadingStatus: false,
            statusError:
              "Could not refresh your two-factor status from the server.",
            ...(res.accountType ? { accountType: res.accountType } : {}),
            ...(res.loginAlerts !== null
              ? { loginAlerts: res.loginAlerts }
              : {}),
          });
          return { twoFactorEnabled: res.twoFactorEnabled, failed: true };
        }

        const enabled = res.twoFactorEnabled;
        const patch: Partial<TwoFactorState> = {
          loadingStatus: false,
          statusError: undefined,
          twoFactorEnabled: enabled,
          ...(res.accountType ? { accountType: res.accountType } : {}),
          ...(res.loginAlerts !== null
            ? { loginAlerts: res.loginAlerts }
            : {}),
        };

        if (enabled === true) {
          // If backend confirms enabled and user is not viewing freshly issued Step 3 codes, normalize to "enabled"
          if (state.phase !== "recovery_codes_shown") {
            patch.phase = "enabled";
            patch.qrCodeUrl = undefined;
            patch.otpauthUrl = undefined;
            patch.manualKey = "";
            patch.setupExpired = false;
          }
        } else if (enabled === false) {
          // Backend confirms disabled -> never allow stale enabled or recovery_codes_shown state
          if (
            state.phase === "enabled" ||
            state.phase === "recovery_codes_shown" ||
            state.phase === "disabling"
          ) {
            patch.phase = "disabled";
            patch.recoveryCodes = [];
            patch.recoveryWarning = undefined;
            patch.qrCodeUrl = undefined;
            patch.otpauthUrl = undefined;
            patch.manualKey = "";
            patch.setupExpired = false;
          } else if (!isInActiveEnrollmentAttempt(state.phase)) {
            patch.phase = "disabled";
          }
        }

        setState(patch);
        return { twoFactorEnabled: enabled, failed: false };
      } catch (e: unknown) {
        if (reqSeq === opSeq) {
          setState({
            loadingStatus: false,
            statusError: apiErrorMessage(
              e,
              "Could not verify two-factor status from the server.",
            ),
          });
        }
        return { twoFactorEnabled: null, failed: true };
      } finally {
        if (activeStatusSeq === reqSeq) {
          inFlightStatusPromise = null;
        }
      }
    })();

    inFlightStatusPromise = promise;
    const out = await promise;
    return {
      ...out,
      accountType: state.accountType,
      loginAlerts: state.loginAlerts,
    };
  },

  /**
   * POST /auth/2fa/setup: prepares a fresh TOTP secret & QR code without enabling 2FA.
   * Guards against duplicate in-flight requests and always starts fresh when no unverified
   * enrollment key is already active for the current attempt.
   */
  async startSetup(): Promise<boolean> {
    if (
      state.phase === "setup_pending" ||
      state.phase === "verification_pending" ||
      state.phase === "disabling"
    ) {
      return false;
    }

    // Reusing prepared secret ONLY within the same paused Step 2 <-> Step 1 visit (never after disable/complete)
    if (
      state.twoFactorEnabled !== true &&
      !state.setupExpired &&
      (state.qrCodeUrl || state.otpauthUrl || state.manualKey) &&
      (state.phase === "authenticator_ready" || state.phase === "error")
    ) {
      setState({
        phase: "authenticator_ready",
        error: undefined,
      });
      return true;
    }

    const reqSeq = ++opSeq;
    setState({
      phase: "setup_pending",
      error: undefined,
      setupExpired: false,
      recoveryCodes: [],
      recoveryWarning: undefined,
      qrCodeUrl: undefined,
      otpauthUrl: undefined,
      manualKey: "",
    });

    try {
      const res = await authApi.setup2FA();
      if (reqSeq !== opSeq) return false;

      const parsed = parseTwoFactorSetupData(res);
      setState({
        phase: "authenticator_ready",
        twoFactorEnabled: false,
        qrCodeUrl: parsed.qrCodeUrl,
        otpauthUrl: parsed.otpauthUrl,
        manualKey: parsed.manualKey,
        recoveryCodes: [],
        recoveryWarning: undefined,
        error: undefined,
        setupExpired: false,
      });
      return true;
    } catch (e: unknown) {
      if (reqSeq !== opSeq) return false;

      const already = isAlreadyEnabledError(e);
      setState({
        phase: already ? "enabled" : "error",
        ...(already ? { twoFactorEnabled: true } : {}),
        error: apiErrorMessage(e, "Could not start two-factor setup."),
      });
      return false;
    }
  },

  /**
   * POST /auth/2fa/enable { code } -> verifies OTP, then refetches GET /auth/check
   * to confirm backend flipped twoFactorEnabled = true before showing recovery codes.
   */
  async confirmEnable(rawCode: string): Promise<boolean> {
    if (
      state.phase === "verification_pending" ||
      state.phase === "setup_pending" ||
      state.phase === "disabling"
    ) {
      return false;
    }

    const code = rawCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setState({ error: "Enter the 6-digit code" });
      return false;
    }

    const reqSeq = ++opSeq;
    setState({
      phase: "verification_pending",
      error: undefined,
      setupExpired: false,
    });

    try {
      const enableRes = await authApi.enable2FA({ code });
      if (reqSeq !== opSeq) return false;

      const parsedCodes = parseRecoveryCodesData(enableRes);

      // Confirm activation via authoritative status endpoint before marking enabled
      const status = await authApi.getSecurityStatus();
      if (reqSeq !== opSeq) return false;

      if (!status.failed && status.twoFactorEnabled !== true) {
        setState({
          phase: "authenticator_ready",
          twoFactorEnabled: status.twoFactorEnabled,
          error:
            "Verification succeeded, but server still reports two-factor as disabled. Please try again.",
        });
        return false;
      }

      setState({
        phase: "recovery_codes_shown",
        twoFactorEnabled: true,
        ...(status.accountType ? { accountType: status.accountType } : {}),
        qrCodeUrl: undefined,
        otpauthUrl: undefined,
        manualKey: "",
        recoveryCodes: parsedCodes.recoveryCodes,
        recoveryWarning: parsedCodes.warning,
        error: undefined,
        setupExpired: false,
      });
      notifyProfileChanged();
      return true;
    } catch (e: unknown) {
      if (reqSeq !== opSeq) return false;

      const missingSetup = isPendingSetupMissingError(e);
      setState({
        phase: "authenticator_ready",
        setupExpired: missingSetup,
        ...(missingSetup
          ? { qrCodeUrl: undefined, otpauthUrl: undefined, manualKey: "" }
          : {}),
        error: apiErrorMessage(e, "Invalid code. Please try again."),
      });
      return false;
    }
  },

  /**
   * Acknowledge step: strictly clears displayed codes in memory and returns to "enabled".
   * Never performs activation or regeneration side effects.
   */
  acknowledgeRecoveryCodes() {
    opSeq++;
    setState({
      phase: state.twoFactorEnabled === true ? "enabled" : "disabled",
      recoveryCodes: [],
      recoveryWarning: undefined,
      qrCodeUrl: undefined,
      otpauthUrl: undefined,
      manualKey: "",
      error: undefined,
      setupExpired: false,
    });
  },

  /**
   * POST /auth/2fa/disable { code } -> awaits backend disable -> refetches GET /auth/check
   * -> confirms disabled -> wipes all setup, enrollment & recovery-code artifacts.
   */
  async confirmDisable(rawCode: string): Promise<boolean> {
    if (
      state.phase === "disabling" ||
      state.phase === "setup_pending" ||
      state.phase === "verification_pending"
    ) {
      return false;
    }

    const code = rawCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setState({ error: "Enter the 6-digit code" });
      return false;
    }

    const reqSeq = ++opSeq;
    setState({
      phase: "disabling",
      error: undefined,
    });

    try {
      await authApi.disable2FA({ code });
      if (reqSeq !== opSeq) return false;

      const status = await authApi.getSecurityStatus();
      if (reqSeq !== opSeq) return false;

      if (!status.failed && status.twoFactorEnabled === true) {
        setState({
          phase: "enabled",
          twoFactorEnabled: true,
          error:
            "Disable request finished, but server still reports two-factor as active. Please retry.",
        });
        return false;
      }

      setState({
        phase: "disabled",
        twoFactorEnabled: false,
        ...(status.accountType ? { accountType: status.accountType } : {}),
        qrCodeUrl: undefined,
        otpauthUrl: undefined,
        manualKey: "",
        recoveryCodes: [],
        recoveryWarning: undefined,
        error: undefined,
        statusError: undefined,
        setupExpired: false,
      });
      notifyProfileChanged();
      return true;
    } catch (e: unknown) {
      if (reqSeq !== opSeq) return false;
      setState({
        phase: state.twoFactorEnabled === true ? "enabled" : "error",
        error: apiErrorMessage(e, "Could not turn off two-factor"),
      });
      return false;
    }
  },

  clearError() {
    if (state.error) setState({ error: undefined });
  },

  clearTransientSetup() {
    opSeq++;
    setState({
      phase: state.twoFactorEnabled === true ? "enabled" : "disabled",
      qrCodeUrl: undefined,
      otpauthUrl: undefined,
      manualKey: "",
      recoveryCodes: [],
      recoveryWarning: undefined,
      error: undefined,
      setupExpired: false,
    });
  },

  /** Resets all state (for logout / expired session cleanup) */
  reset() {
    opSeq++;
    inFlightStatusPromise = null;
    state = createInitialState();
    emit();
    notifyProfileChanged();
  },
};

export function useTwoFactorState(): TwoFactorState {
  return useSyncExternalStore(
    twoFactorStore.subscribe,
    twoFactorStore.getState,
    twoFactorStore.getState,
  );
}
