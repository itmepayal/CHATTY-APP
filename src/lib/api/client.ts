import { Platform } from "react-native";
import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";
import { tokenStorage } from "../storage/tokenStorage";
import { authState } from "../storage/authState";

export const BASE_URL =
  (typeof process !== "undefined"
    ? process.env?.EXPO_PUBLIC_API_URL
    : undefined) ?? "https://chatty-backend-2l2t.onrender.com/api/v1";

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
    msg.includes("recovery code")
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
    const url = originalRequest?.url ?? "";
    const excluded = isExcludedAuthPath(error, url);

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
