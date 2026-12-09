import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";
import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";
import { tokenStorage } from "../storage/tokenStorage";
import { authState } from "../storage/authState";
import { appLockStorage } from "../storage/appLockStorage";

const PRODUCTION_API_URL = "https://chatty-backend-2l2t.onrender.com/api/v1";

function extractExpoHostIp(): string | null {
  try {
    const rawHost =
      Constants?.expoConfig?.hostUri ??
      (Constants as any)?.manifest2?.extra?.expoGo?.debuggerHost ??
      (Constants as any)?.manifest?.debuggerHost ??
      "";
    if (typeof rawHost !== "string" || !rawHost.trim()) return null;
    const host = rawHost.trim().split(":")[0];
    return host || null;
  } catch {
    return null;
  }
}

export function resolveApiBaseUrl(): string {
  const configured =
    typeof process !== "undefined"
      ? process.env?.EXPO_PUBLIC_API_URL?.trim()
      : "";
  const isDev =
    typeof __DEV__ !== "undefined"
      ? __DEV__
      : typeof process !== "undefined" && process.env?.NODE_ENV !== "production";

  if (configured) {
    const cleaned = configured.replace(/\/+$/, "");
    // On Android emulator, localhost:8080/127.0.0.1:8080 refers to the emulator itself;
    // route explicitly to host loopback 10.0.2.2:8080 (preserve custom ports e.g. test harnesses).
    if (isDev && Platform?.OS === "android" && Device?.isDevice === false) {
      return cleaned
        .replace("://localhost:8080", "://10.0.2.2:8080")
        .replace("://127.0.0.1:8080", "://10.0.2.2:8080");
    }
    return cleaned;
  }

  if (isDev) {
    if (Platform?.OS === "android" && Device?.isDevice === false) {
      return "http://10.0.2.2:8080/api/v1";
    }
    if (Platform?.OS === "web") {
      const host =
        typeof window !== "undefined" && window.location?.hostname
          ? window.location.hostname
          : "localhost";
      return `http://${host}:8080/api/v1`;
    }
    const lanHost = extractExpoHostIp();
    if (
      Device?.isDevice &&
      lanHost &&
      lanHost !== "localhost" &&
      lanHost !== "127.0.0.1"
    ) {
      return `http://${lanHost}:8080/api/v1`;
    }
    return "http://localhost:8080/api/v1";
  }

  return PRODUCTION_API_URL;
}

export const BASE_URL = resolveApiBaseUrl();

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 60000,
  withCredentials: Platform.OS === "web",
  headers: {
    Accept: "application/json",
    "Content-Type": "application/json",
  },
});

type RetryableRequestConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
};

const asToken = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v.replace(/^Bearer\s+/i, "") : null;

export const extractTokensFromResponse = (res: {
  data?: any;
  headers?: any;
}): { accessToken: string | null; refreshToken: string | null } => {
  const data = res?.data;
  const candidates = [
    data?.token,
    data?.accessToken,
    data?.access_token,
    data?.data?.token,
    data?.data?.accessToken,
    data?.data?.access_token,
    data?.tokens,
    data?.data?.tokens,
    data?.session,
    data?.data?.session,
  ];

  let accessToken: string | null = null;
  let refreshToken: string | null =
    asToken(data?.refreshToken) ??
    asToken(data?.refresh_token) ??
    asToken(data?.data?.refreshToken) ??
    asToken(data?.data?.refresh_token) ??
    null;

  for (const c of candidates) {
    if (!accessToken) {
      const direct = asToken(c);
      if (direct) accessToken = direct;
    }

    if (c && typeof c === "object") {
      if (!accessToken) {
        accessToken = asToken(c.accessToken ?? c.access_token ?? c.token);
      }
      if (!refreshToken) {
        refreshToken = asToken(c.refreshToken ?? c.refresh_token);
      }
    }
  }

  const h = res?.headers ?? {};
  if (!accessToken) {
    accessToken =
      asToken(h["authorization"]) ??
      asToken(h["x-access-token"]) ??
      asToken(h["x-auth-token"]);
  }
  if (!refreshToken) {
    refreshToken = asToken(h["x-refresh-token"]);
  }

  return { accessToken, refreshToken };
};

api.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    try {
      const token = await tokenStorage.get();

      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }

      try {
        const deviceId = await appLockStorage.getOrCreateDeviceId();
        if (deviceId && !config.headers["X-Device-Id"]) {
          config.headers["X-Device-Id"] = deviceId;
        }
      } catch {
        // Storage unavailable; continue without X-Device-Id
      }

      if (!config.headers["X-Client-Platform"]) {
        config.headers["X-Client-Platform"] =
          Platform?.OS === "web" ? "web" : "mobile";
      }

      return config;
    } catch (error) {
      return Promise.reject(error);
    }
  },
  (error) => Promise.reject(error),
);

let onUnauthorized: (() => void) | null = null;

export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

const NO_REFRESH_OR_LOGOUT_PATHS = [
  "/auth/login",
  "/auth/logout",
  "/auth/register",
  "/auth/refresh",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/open-app/",
  "/auth/change-password",
  "/auth/verify-password",
  "/auth/2fa/verify-login",
  "/auth/2fa/enroll-admin-mfa",
  "/auth/account",
];

const TWO_FA_OTP_PATHS = [
  "/auth/2fa/enable",
  "/auth/2fa/disable",
  "/auth/2fa/recovery-codes/regenerate",
  "/e2ee/reset",
];

const normalizeApiPath = (url = ""): string => {
  const withoutBase = url.startsWith(BASE_URL)
    ? url.slice(BASE_URL.length)
    : url;
  return withoutBase.split("?")[0];
};

const isOtpRejection401 = (error: AxiosError<any>, normalizedPath: string): boolean => {
  if (!TWO_FA_OTP_PATHS.some((p) => normalizedPath.startsWith(p))) {
    return false;
  }
  const msg = String(
    error.response?.data?.message || error.response?.data?.error || "",
  ).toLowerCase();
  if (!msg) return true;
  if (
    msg.includes("verification code") ||
    msg.includes("authenticator code") ||
    msg.includes("recovery code") ||
    msg.includes("password")
  ) {
    return true;
  }
  const looksLikeSessionOrTokenError =
    msg.includes("token") ||
    msg.includes("session") ||
    msg.includes("authenticated") ||
    msg.includes("authentication required") ||
    msg.includes("sign in");
  return !looksLikeSessionOrTokenError;
};

const isExcludedAuthPath = (error: AxiosError<any>, url = ""): boolean => {
  const normalized = normalizeApiPath(url);
  if (NO_REFRESH_OR_LOGOUT_PATHS.some((p) => normalized.startsWith(p))) {
    return true;
  }
  return isOtpRejection401(error, normalized);
};

export const clearSessionAndNotify = async () => {
  try {
    await tokenStorage.clear();
    authState.set(false);
    onUnauthorized?.();
  } catch (storageError) {
    console.error("Unauthorized handling error:", storageError);
  }
};

let activeRefreshPromise: Promise<{
  accessToken: string | null;
  refreshToken: string | null;
}> | null = null;

/**
 * Performs a single-flight POST /auth/refresh request and rotates stored tokens.
 * Concurrent callers share the in-flight request to avoid duplicate rotations.
 */
export const refreshAuthSession = async (): Promise<{
  accessToken: string | null;
  refreshToken: string | null;
}> => {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = (async () => {
    const refreshToken = await tokenStorage.getRefreshToken();
    const deviceId = await appLockStorage.getOrCreateDeviceId().catch(() => null);

    if (Platform.OS !== "web" && !refreshToken) {
      throw new Error("Refresh token is not available.");
    }

    const res = await axios.post(
      `${BASE_URL}/auth/refresh`,
      refreshToken ? { refreshToken } : {},
      {
        timeout: 60000,
        withCredentials: Platform.OS === "web",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(refreshToken ? { "X-Refresh-Token": refreshToken } : {}),
          ...(deviceId ? { "X-Device-Id": deviceId } : {}),
        },
      },
    );

    const tokens = extractTokensFromResponse(res);
    if (Platform.OS !== "web" && !tokens.accessToken) {
      throw new Error("Server did not return a rotated access token.");
    }

    await tokenStorage.setTokens(tokens);
    authState.set(true);
    return tokens;
  })().finally(() => {
    activeRefreshPromise = null;
  });

  return activeRefreshPromise;
};

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<any>) => {
    const originalRequest = error.config as RetryableRequestConfig | undefined;
    const status = error.response?.status;
    const errorCode =
      error.response?.data?.code || error.response?.data?.errorCode || "";
    const url = originalRequest?.url ?? "";
    const excluded = isExcludedAuthPath(error, url);

    if (errorCode === "DEVICE_REVOKED") {
      await clearSessionAndNotify();
      return Promise.reject(error);
    }

    if (
      status === 401 &&
      originalRequest &&
      !excluded &&
      !originalRequest._retry
    ) {
      if (Platform.OS !== "web" && !(await tokenStorage.getRefreshToken())) {
        await clearSessionAndNotify();
        return Promise.reject(error);
      }
      originalRequest._retry = true;
      try {
        const refreshed = await refreshAuthSession();
        if (refreshed.accessToken) {
          originalRequest.headers.Authorization = `Bearer ${refreshed.accessToken}`;
        }
        return api(originalRequest);
      } catch (refreshError: any) {
        if (
          axios.isAxiosError(refreshError) &&
          (refreshError.response?.status === 401 ||
            refreshError.response?.status === 403 ||
            refreshError.response?.status === 400)
        ) {
          await clearSessionAndNotify();
        } else if (!axios.isAxiosError(refreshError)) {
          await clearSessionAndNotify();
        }
        return Promise.reject(refreshError);
      }
    }

    if (status === 401 && !excluded) {
      await clearSessionAndNotify();
    }

    return Promise.reject(error);
  },
);

export const getErrorMessage = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    if (error.code === "ECONNABORTED") {
      return "The server is taking too long to respond. Please try again later.";
    }

    if (!error.response) {
      return "Unable to connect to the server. Please check your internet connection and try again.";
    }

    const data = error.response.data;

    return (
      data?.message ||
      data?.error ||
      data?.errors?.[0]?.message ||
      `Something went wrong. Please try again. (Error ${error.response.status})`
    );
  }

  if (error instanceof Error) {
    return error.message || "An unexpected error occurred. Please try again.";
  }

  return "An unexpected error occurred. Please try again.";
};
