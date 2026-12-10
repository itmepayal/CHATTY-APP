import { Platform } from "react-native";
import {
  api,
  clearSessionAndNotify,
  extractTokensFromResponse,
  refreshAuthSession,
} from "./client";
import { collectDeviceMetadata } from "../sessions/deviceInfo";
import { tokenStorage } from "../storage/tokenStorage";
import { authState } from "../storage/authState";

export type RegisterPayload = {
  fullName: string;
  email: string;
  username: string;
  password: string;
  avatar?: string;
  referralCode?: string;
};

export type LoginPayload = {
  email: string;
  password: string;
};

export type ChangePasswordPayload = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

export type ForgotPasswordPayload = {
  email: string;
};

export type ResetPasswordPayload = {
  token: string;
  password: string;
  confirmPassword: string;
};

export type TwoFactorEnablePayload = {
  code: string;
};

export type TwoFactorVerifyLoginPayload = {
  challengeToken: string;
  code: string;
  useRecoveryCode?: boolean;
};

export type TwoFactorDisablePayload = {
  code: string;
};

export type AdminMfaEnrollPayload = {
  enrollmentToken: string;
  code: string;
};

export type AdminMfaChallenge = {
  enrollmentToken: string;
  qrCodeDataUrl?: string;
  secret?: string;
  accountType?: "admin";
};

export type DeleteAccountPayload = {
  confirmation: string;
  password?: string;
  code?: string;
  useRecoveryCode?: boolean;
};

export type SessionItem = {
  id: string;
  device?: string | null;
  deviceName?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  browser?: string | null;
  os?: string | null;
  osVersion?: string | null;
  platform?: string | null;
  appVersion?: string | null;
  deviceType?: "desktop" | "mobile" | "tablet" | string | null;
  metadataAvailable?: boolean;
  ip?: string | null;
  ipAddress?: string | null;
  location?: string | null;
  locationSource?: "gps" | "browser" | "ip" | "unavailable" | null;
  locationAccuracy?: number | null;
  locationCapturedAt?: string | null;
  locationPermissionStatus?: "granted" | null;
  lastActivity?: string;
  createdAt?: string;
  lastActiveLabel?: string;
  current?: boolean;
};

export type SecurityStatus = {
  twoFactorEnabled: boolean | null;
  loginAlerts: boolean | null;
  accountType?: "admin" | "user" | null;
  failed?: boolean;
};

export type CurrentSessionLocationPayload = {
  latitude: number;
  longitude: number;
  accuracy?: number;
  capturedAt: string;
  source: "gps" | "browser";
  permissionStatus: "granted";
};

let pendingAdminMfa: AdminMfaChallenge | null = null;

export const getPendingAdminMfa = (): AdminMfaChallenge | null =>
  pendingAdminMfa;

export const clearPendingAdminMfa = () => {
  pendingAdminMfa = null;
};

export const getChallengeToken = (res: any): string | null => {
  const t =
    res?.data?.data?.challengeToken ??
    res?.data?.challengeToken ??
    res?.challengeToken ??
    null;
  return typeof t === "string" && t.length > 0 ? t : null;
};

export const getLoginAccountType = (res: any): "admin" | "user" | null => {
  const d = res?.data?.data ?? res?.data ?? res;
  const raw = d?.accountType ?? d?.account?.accountType ?? d?.role;
  if (raw === "admin" || raw === "user") return raw;
  return null;
};

export const getAdminMfaEnrollment = (res: any): AdminMfaChallenge | null => {
  const d = res?.data?.data ?? res?.data ?? res;
  const required = Boolean(d?.mfaEnrollmentRequired);
  const enrollmentToken =
    typeof d?.enrollmentToken === "string" && d.enrollmentToken.length > 0
      ? d.enrollmentToken
      : null;

  if (!required && !enrollmentToken) return null;
  if (!enrollmentToken) return null;

  return {
    enrollmentToken,
    qrCodeDataUrl:
      typeof d?.qrCodeDataUrl === "string" ? d.qrCodeDataUrl : undefined,
    secret: typeof d?.secret === "string" ? d.secret : undefined,
    accountType: "admin",
  };
};

export type AuthResponse = {
  token?: any;
  accessToken?: any;
  data?: any;
  user?: any;
  message?: string;
  requires2FA?: boolean;
  [key: string]: any;
};

export const apiErrorMessage = (
  error: any,
  fallback = "Something went wrong",
) =>
  error?.response?.data?.message ||
  error?.response?.data?.error ||
  (error?.code === "ERR_NETWORK"
    ? "Network error. Check your connection."
    : "") ||
  error?.message ||
  fallback;

const saveTokens = async (res: { data?: any; headers?: any }) => {
  const { accessToken, refreshToken } = extractTokensFromResponse(res);

  if (!accessToken) {
    if (refreshToken) {
      await tokenStorage.setRefreshToken(refreshToken);
    }
    return false;
  }

  await tokenStorage.setTokens({ accessToken, refreshToken });
  return true;
};

const finishAuth = async (res: { data?: any; headers?: any }) => {
  const saved = await saveTokens(res);

  if (Platform.OS === "web") {
    authState.set(true);
    return;
  }

  if (!saved) {
    authState.set(false);
    throw new Error(
      "Signed in, but the server did not send an access token. Backend must return it in the response body.",
    );
  }

  authState.set(true);
};

const logError = (label: string, error: any) => {
  console.log(
    `${label}:`,
    error?.code,
    error?.message,
    error?.response?.status,
    error?.response?.data?.message ?? error?.response?.data?.error,
  );
};

const pickPayload = (d: any) => d?.data ?? d;

let activeSessionsPromise: Promise<SessionItem[]> | null = null;

export const decodeSessionIdFromToken = (
  token: string | null | undefined,
): string | null => {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;

  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const nodeBuffer = (globalThis as { Buffer?: any }).Buffer;
    const json =
      typeof atob === "function"
        ? atob(padded)
        : nodeBuffer
          ? nodeBuffer.from(padded, "base64").toString("utf8")
          : "";
    if (!json) return null;
    const payload = JSON.parse(json);
    return typeof payload?.sessionId === "string" &&
      payload.sessionId.length > 0
      ? payload.sessionId
      : null;
  } catch {
    return null;
  }
};

const normalizeOptionalStr = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const normalizeSessionItem = (raw: any): SessionItem | null => {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id ?? raw._id ?? "").trim();
  if (!id) return null;

  const device = normalizeOptionalStr(raw.device);
  const deviceName = normalizeOptionalStr(raw.deviceName);
  const manufacturer = normalizeOptionalStr(raw.manufacturer);
  const model = normalizeOptionalStr(raw.model);
  const browser = normalizeOptionalStr(raw.browser);
  const os = normalizeOptionalStr(raw.os);
  const osVersion = normalizeOptionalStr(raw.osVersion);
  const platform = normalizeOptionalStr(raw.platform);
  const appVersion = normalizeOptionalStr(raw.appVersion);
  const deviceType = normalizeOptionalStr(raw.deviceType);
  const ip = normalizeOptionalStr(raw.ipAddress ?? raw.ip);
  const location = normalizeOptionalStr(raw.location);
  const locationSource = normalizeOptionalStr(raw.locationSource);
  const locationCapturedAt = normalizeOptionalStr(raw.locationCapturedAt);
  const lastActivity = normalizeOptionalStr(raw.lastActivity);
  const createdAt = normalizeOptionalStr(raw.createdAt);
  const lastActiveLabel = normalizeOptionalStr(raw.lastActiveLabel);

  return {
    id,
    device: device ?? null,
    deviceName: deviceName ?? null,
    manufacturer: manufacturer ?? null,
    model: model ?? null,
    browser: browser ?? null,
    os: os ?? null,
    osVersion: osVersion ?? null,
    platform: platform ?? null,
    appVersion: appVersion ?? null,
    deviceType: deviceType ?? null,
    ...(typeof raw.metadataAvailable === "boolean"
      ? { metadataAvailable: raw.metadataAvailable }
      : {}),
    ip: ip ?? null,
    ipAddress: ip ?? null,
    location: location ?? null,
    locationSource:
      locationSource === "gps" ||
      locationSource === "browser" ||
      locationSource === "ip" ||
      locationSource === "unavailable"
        ? locationSource
        : null,
    locationAccuracy:
      typeof raw.locationAccuracy === "number" &&
      Number.isFinite(raw.locationAccuracy)
        ? raw.locationAccuracy
        : null,
    locationCapturedAt: locationCapturedAt ?? null,
    locationPermissionStatus:
      raw.locationPermissionStatus === "granted" ? "granted" : null,
    ...(lastActivity ? { lastActivity } : {}),
    ...(createdAt ? { createdAt } : {}),
    ...(lastActiveLabel ? { lastActiveLabel } : {}),
    current: Boolean(raw.current),
  };
};

export const authApi = {
  async register({
    fullName,
    email,
    username,
    password,
    avatar,
    referralCode,
  }: RegisterPayload) {
    try {
      const form = new FormData();

      form.append("fullName", fullName.trim());
      form.append("email", email.trim().toLowerCase());
      form.append("username", username.trim());
      form.append("password", password);
      if (referralCode) form.append("referralCode", referralCode.trim());

      if (avatar) {
        if (Platform.OS === "web") {
          const blob = await (await fetch(avatar)).blob();
          const wext = (blob.type.split("/")[1] || "jpg").split("+")[0];

          form.append("avatar", blob, `avatar.${wext}`);
        } else {
          const ext = (
            avatar.split("?")[0].split(".").pop() || "jpg"
          ).toLowerCase();

          const mime =
            ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;

          form.append("avatar", {
            uri: avatar,
            name: `avatar.${ext}`,
            type: mime,
          } as any);
        }
      }

      const deviceMeta = await collectDeviceMetadata().catch(() => null);
      if (deviceMeta) {
        form.append("device", JSON.stringify(deviceMeta));
      }

      const res = await api.post<AuthResponse>("/auth/register", form, {
        headers:
          Platform.OS === "web"
            ? undefined
            : { "Content-Type": "multipart/form-data" },
      });

      await finishAuth(res);

      return res.data;
    } catch (error: any) {
      logError("Register error", error);
      throw error;
    }
  },

  async login(payload: LoginPayload) {
    try {
      const deviceMeta = await collectDeviceMetadata().catch(() => null);
      const res = await api.post<AuthResponse>("/auth/login", {
        email: payload.email.trim().toLowerCase(),
        password: payload.password,
        ...(deviceMeta ? { device: deviceMeta } : {}),
      });

      const adminEnrollment = getAdminMfaEnrollment(res);
      if (adminEnrollment) {
        pendingAdminMfa = adminEnrollment;
        return res;
      }

      if (
        res.data?.requires2FA ||
        res.data?.data?.requires2FA ||
        res.data?.twoFactorRequired ||
        res.data?.data?.twoFactorRequired ||
        getChallengeToken(res)
      ) {
        return res;
      }

      await finishAuth(res);

      return res;
    } catch (error: any) {
      logError("Login error", error);
      throw error;
    }
  },

  async refreshTokens() {
    return refreshAuthSession();
  },

  async logout() {
    try {
      const refreshToken = await tokenStorage.getRefreshToken();
      await api.post(
        "/auth/logout",
        refreshToken ? { refreshToken } : undefined,
        refreshToken
          ? { headers: { "X-Refresh-Token": refreshToken } }
          : undefined,
      );
    } catch (error: any) {
      logError("Logout error", error);
    } finally {
      await tokenStorage.clear();
      authState.set(false);
    }
  },

  async check(force = false): Promise<boolean> {
    if (Platform.OS !== "web") {
      const [access, refresh] = await Promise.all([
        tokenStorage.get(),
        tokenStorage.getRefreshToken(),
      ]);
      if (!access && !refresh) {
        authState.set(false);
        return false;
      }
    }

    if (!force) {
      const cached = authState.get();
      if (cached !== null) return cached;
    }

    try {
      const res = await api.get("/auth/check");
      const d = res.data;

      const ok =
        res.status === 200 &&
        d?.authenticated !== false &&
        d?.isAuthenticated !== false;

      authState.set(ok);
      return ok;
    } catch (error: any) {
      if (error?.response) {
        await tokenStorage.clear();
        authState.set(false);
        return false;
      }
      const [access, refresh] = await Promise.all([
        tokenStorage.get(),
        tokenStorage.getRefreshToken(),
      ]);
      return !!(access || refresh);
    }
  },

  async verifyPassword(password: string): Promise<boolean> {
    try {
      const { data } = await api.post<AuthResponse>("/auth/verify-password", {
        password,
      });
      return Boolean(data?.data?.verified ?? data?.verified ?? true);
    } catch (error: any) {
      logError("Verify password error", error);
      throw error;
    }
  },

  async changePassword({
    currentPassword,
    newPassword,
    confirmPassword,
  }: ChangePasswordPayload) {
    try {
      const res = await api.patch<AuthResponse>("/auth/change-password", {
        currentPassword,
        newPassword,
        confirmPassword,
      });

      const { accessToken, refreshToken } = extractTokensFromResponse(res);

      if (accessToken || refreshToken) {
        await tokenStorage.setTokens({ accessToken, refreshToken });
        authState.set(true);
        return {
          ...(res.data && typeof res.data === "object" ? res.data : {}),
          reauthRequired: false,
        };
      }

      if (Platform.OS === "web") {
        authState.set(true);
        return {
          ...(res.data && typeof res.data === "object" ? res.data : {}),
          reauthRequired: false,
        };
      }

      await tokenStorage.clear();
      authState.set(false);
      return {
        ...(res.data && typeof res.data === "object" ? res.data : {}),
        reauthRequired: true,
      };
    } catch (error: any) {
      logError("Change password error", error);
      throw error;
    }
  },

  async forgotPassword({ email }: ForgotPasswordPayload) {
    try {
      const { data } = await api.post<AuthResponse>("/auth/forgot-password", {
        email: email.trim().toLowerCase(),
        platform: Platform.OS === "web" ? "web" : "mobile",
      });

      return data;
    } catch (error: any) {
      logError("Forgot password error", error);
      throw error;
    }
  },

  async resetPassword({
    token,
    password,
    confirmPassword,
  }: ResetPasswordPayload) {
    try {
      const { data } = await api.post<AuthResponse>(
        `/auth/reset-password/${encodeURIComponent(token)}`,
        { password, confirmPassword },
      );

      return data;
    } catch (error: any) {
      logError("Reset password error", error);
      throw error;
    }
  },

  async setup2FA() {
    try {
      const { data } = await api.post<AuthResponse>("/auth/2fa/setup");

      return data;
    } catch (error: any) {
      logError("2FA setup error", error);
      throw error;
    }
  },

  async enable2FA({ code }: TwoFactorEnablePayload) {
    try {
      const { data } = await api.post<AuthResponse>("/auth/2fa/enable", {
        code: code.trim(),
      });

      return data;
    } catch (error: any) {
      logError("2FA enable error", error);
      throw error;
    }
  },

  async verify2FALogin(payload: TwoFactorVerifyLoginPayload) {
    try {
      const deviceMeta = await collectDeviceMetadata().catch(() => null);
      const body = {
        challengeToken: payload.challengeToken,
        code: payload.code.trim(),
        useRecoveryCode: !!payload.useRecoveryCode,
        ...(deviceMeta ? { device: deviceMeta } : {}),
      };

      const res = await api.post<AuthResponse>("/auth/2fa/verify-login", body);

      await finishAuth(res);

      return res.data;
    } catch (error: any) {
      logError("2FA login verification error", error);
      throw error;
    }
  },

  async enrollAdminMfa(payload: AdminMfaEnrollPayload) {
    try {
      const deviceMeta = await collectDeviceMetadata().catch(() => null);
      const res = await api.post<AuthResponse>("/auth/2fa/enroll-admin-mfa", {
        enrollmentToken: payload.enrollmentToken,
        code: payload.code.trim(),
        ...(deviceMeta ? { device: deviceMeta } : {}),
      });

      await finishAuth(res);
      clearPendingAdminMfa();

      return res.data;
    } catch (error: any) {
      logError("Admin MFA enrollment error", error);
      throw error;
    }
  },

  async disable2FA({ code }: TwoFactorDisablePayload) {
    try {
      const { data } = await api.post<AuthResponse>("/auth/2fa/disable", {
        code: code.trim(),
      });

      return data;
    } catch (error: any) {
      logError("2FA disable error", error);
      throw error;
    }
  },

  async regenerateRecoveryCodes({ code }: TwoFactorEnablePayload) {
    try {
      const { data } = await api.post<AuthResponse>(
        "/auth/2fa/recovery-codes/regenerate",
        { code: code.trim() },
      );

      return data;
    } catch (error: any) {
      logError("Recovery codes regeneration error", error);
      throw error;
    }
  },

  async getSecurityStatus(): Promise<SecurityStatus> {
    try {
      const res = await api.get("/auth/check");
      const payload = pickPayload(res.data);
      const user = payload?.user ?? payload;

      const tf =
        payload?.account?.twoFactorEnabled ??
        payload?.twoFactorEnabled ??
        payload?.twoFactor?.enabled ??
        user?.twoFactorEnabled ??
        user?.isTwoFactorEnabled ??
        user?.is2FAEnabled ??
        user?.twoFactor?.enabled ??
        null;

      const la = payload?.loginAlerts ?? user?.loginAlerts ?? null;
      const acctRaw =
        payload?.accountType ??
        payload?.account?.accountType ??
        user?.accountType ??
        payload?.role ??
        user?.role;
      const accountType =
        acctRaw === "admin" || acctRaw === "user" ? acctRaw : null;

      return {
        twoFactorEnabled: typeof tf === "boolean" ? tf : null,
        loginAlerts: typeof la === "boolean" ? la : null,
        accountType,
        failed: false,
      };
    } catch (error: any) {
      logError("Security status error", error);
      return {
        twoFactorEnabled: null,
        loginAlerts: null,
        accountType: null,
        failed: true,
      };
    }
  },

  async get2FAStatus(): Promise<boolean | null> {
    return (await authApi.getSecurityStatus()).twoFactorEnabled;
  },

  async getLoginAlerts(): Promise<boolean | null> {
    return (await authApi.getSecurityStatus()).loginAlerts;
  },

  async setLoginAlerts(enabled: boolean): Promise<boolean> {
    try {
      const { data } = await api.patch<AuthResponse>(
        "/auth/security/login-alerts",
        { enabled },
      );

      const value = data?.data?.loginAlerts ?? data?.loginAlerts;
      return typeof value === "boolean" ? value : enabled;
    } catch (error: any) {
      logError("Login alerts error", error);
      throw error;
    }
  },

  async getSessions(): Promise<SessionItem[]> {
    if (activeSessionsPromise) {
      return activeSessionsPromise;
    }

    activeSessionsPromise = (async () => {
      try {
        const res = await api.get("/auth/sessions");
        const list = res.data?.data?.sessions ?? res.data?.sessions ?? [];
        if (!Array.isArray(list)) return [];
        return list
          .map(normalizeSessionItem)
          .filter((item): item is SessionItem => item !== null);
      } catch (error: any) {
        logError("Get sessions error", error);
        throw error;
      } finally {
        activeSessionsPromise = null;
      }
    })();

    return activeSessionsPromise;
  },

  async updateCurrentSessionLocation(
    payload: CurrentSessionLocationPayload,
  ): Promise<void> {
    try {
      await api.post("/auth/sessions/location", payload);
    } catch (error: any) {
      logError("Update session location error", error);
      throw error;
    }
  },

  async revokeSession(sessionId: string, opts?: { isCurrent?: boolean }) {
    const trimmedId = typeof sessionId === "string" ? sessionId.trim() : "";
    if (!trimmedId) {
      throw new Error("Invalid session ID.");
    }

    try {
      const currentToken = await tokenStorage.get();
      const tokenSessionId = decodeSessionIdFromToken(currentToken);
      const isCurrentSession =
        Boolean(opts?.isCurrent) ||
        (tokenSessionId !== null && tokenSessionId === trimmedId);

      const { data } = await api.delete<AuthResponse>(
        `/auth/sessions/${encodeURIComponent(trimmedId)}`,
      );

      if (isCurrentSession) {
        await clearSessionAndNotify();
      }

      return {
        ...(data && typeof data === "object" ? data : {}),
        currentRevoked: isCurrentSession,
      };
    } catch (error: any) {
      logError("Revoke session error", error);
      throw error;
    }
  },

  async revokeOtherSessions(): Promise<number> {
    try {
      const { data } = await api.post<AuthResponse>(
        "/auth/sessions/revoke-others",
      );
      return Number(data?.data?.revokedCount ?? data?.revokedCount ?? 0);
    } catch (error: any) {
      logError("Revoke other sessions error", error);
      throw error;
    }
  },

  async deleteAccount({
    confirmation,
    password,
    code,
    useRecoveryCode,
  }: DeleteAccountPayload) {
    try {
      const body: Record<string, unknown> = {
        confirmation: confirmation.trim(),
      };

      if (password) body.password = password;
      if (code?.trim()) {
        body.code = code.trim();
        body.useRecoveryCode = !!useRecoveryCode;
      }

      const { data } = await api.delete<AuthResponse>("/auth/account", {
        data: body,
      });

      await tokenStorage.clear();
      authState.set(false);

      return data;
    } catch (error: any) {
      logError("Delete account error", error);
      throw error;
    }
  },
};

export const performLogout = async (opts?: { everywhere?: boolean }) => {
  if (opts?.everywhere) {
    try {
      await authApi.revokeOtherSessions();
    } catch (error: any) {
      logError("Logout everywhere error", error);
    }
  }

  await authApi.logout();
};
