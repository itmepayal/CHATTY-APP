import { Platform, Share } from "react-native";

export type TwoFactorSetupData = {
  qrCodeUrl?: string;
  otpauthUrl?: string;
  manualKey: string;
};

export type RecoveryCodesData = {
  recoveryCodes: string[];
  warning?: string;
};

export const normalizeManualKey = (value?: string | null): string => {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, "").toUpperCase();
};

export const groupManualKey = (value?: string | null): string => {
  const clean = normalizeManualKey(value);
  if (!clean) return "";
  return clean.replace(/(.{4})/g, "$1 ").trim();
};

export const normalizeRecoveryCodeInput = (value?: string | null): string => {
  if (typeof value !== "string") return "";
  return value.toUpperCase().replace(/[^A-Z0-9-]/g, "").trim();
};

export const isValidRecoveryCodeInput = (value?: string | null): boolean => {
  if (typeof value !== "string") return false;
  const compact = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return compact.length >= 8 && compact.length <= 16;
};

export const parseTwoFactorSetupData = (res: any): TwoFactorSetupData => {
  const d = res?.data ?? res ?? {};
  const rawQr: unknown = d?.qrCodeUrl ?? d?.qrCode ?? d?.qr ?? d?.qrCodeDataUrl;
  const qrStr = typeof rawQr === "string" ? rawQr.trim() : "";

  let qrCodeUrl: string | undefined;
  let otpauthUrl: string | undefined;

  if (qrStr.startsWith("otpauth://")) {
    otpauthUrl = qrStr;
  } else if (qrStr.length > 0) {
    qrCodeUrl = qrStr;
    if (typeof (d?.otpauthUrl ?? d?.otpauth_url) === "string") {
      otpauthUrl = (d?.otpauthUrl ?? d?.otpauth_url).trim();
    }
  } else if (typeof (d?.otpauthUrl ?? d?.otpauth_url) === "string") {
    otpauthUrl = (d?.otpauthUrl ?? d?.otpauth_url).trim();
  }

  const manualKey = groupManualKey(
    typeof (d?.manualKey ?? d?.secret ?? d?.base32) === "string"
      ? (d?.manualKey ?? d?.secret ?? d?.base32)
      : "",
  );

  return {
    ...(qrCodeUrl ? { qrCodeUrl } : {}),
    ...(otpauthUrl ? { otpauthUrl } : {}),
    manualKey,
  };
};

export const parseRecoveryCodesData = (res: any): RecoveryCodesData => {
  const d = res?.data ?? res ?? {};
  const raw = d?.recoveryCodes ?? d?.backupCodes ?? d?.codes;
  const recoveryCodes = Array.isArray(raw)
    ? raw
        .map((c) => (typeof c === "string" ? c.trim() : String(c ?? "").trim()))
        .filter(Boolean)
    : [];

  const warning =
    typeof d?.warning === "string" && d.warning.trim().length > 0
      ? d.warning.trim()
      : undefined;

  return {
    recoveryCodes,
    ...(warning ? { warning } : {}),
  };
};

export const extractErrorStatus = (error: unknown): number | undefined => {
  const status = (error as { response?: { status?: unknown } } | null)?.response
    ?.status;
  return typeof status === "number" ? status : undefined;
};

export const isPendingSetupMissingError = (error: unknown): boolean => {
  const status = extractErrorStatus(error);
  const msg = String(
    (error as { response?: { data?: { message?: unknown } } } | null)?.response
      ?.data?.message ?? "",
  ).toLowerCase();
  return status === 400 && (msg.includes("pending 2fa setup") || msg.includes("start setup"));
};

export const isExpiredChallengeError = (error: unknown): boolean => {
  const status = extractErrorStatus(error);
  const msg = String(
    (error as { response?: { data?: { message?: unknown } } } | null)?.response
      ?.data?.message ?? "",
  ).toLowerCase();
  return (
    status === 401 &&
    (msg.includes("challenge expired") ||
      msg.includes("enrollment session expired") ||
      msg.includes("log in again") ||
      msg.includes("initiate login again"))
  );
};

export const isAlreadyEnabledError = (error: unknown): boolean => {
  const status = extractErrorStatus(error);
  const msg = String(
    (error as { response?: { data?: { message?: unknown } } } | null)?.response
      ?.data?.message ?? "",
  ).toLowerCase();
  return status === 409 && msg.includes("already enabled");
};

export const copySensitiveText = async (
  value: string,
  shareTitle?: string,
): Promise<"copied" | "shared" | "unavailable"> => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "unavailable";

  if (
    Platform.OS === "web" &&
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return "copied";
    } catch {}
  }

  try {
    const rn = require("react-native") as {
      Clipboard?: { setString?: (val: string) => void };
      NativeModules?: { Clipboard?: { setString?: (val: string) => void } };
    };
    const setStr =
      rn?.Clipboard?.setString ?? rn?.NativeModules?.Clipboard?.setString;
    if (typeof setStr === "function") {
      setStr(text);
      return "copied";
    }
  } catch {}

  try {
    await Share.share({
      message: shareTitle ? `${shareTitle}\n\n${text}` : text,
    });
    return "shared";
  } catch {
    return "unavailable";
  }
};
