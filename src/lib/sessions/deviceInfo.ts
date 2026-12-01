import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";

export type ClientDeviceMetadata = {
  manufacturer?: string;
  model?: string;
  deviceName?: string;
  osName?: string;
  osVersion?: string;
  appVersion?: string;
  deviceType?: "mobile" | "tablet" | "desktop";
  platform?: "android" | "ios" | "web";
  browser?: string;
};

export type RawDeviceSnapshot = {
  platformOs?: string;
  manufacturer?: string | null;
  modelName?: string | null;
  deviceName?: string | null;
  osName?: string | null;
  osVersion?: string | null;
  appVersion?: string | null;
  deviceTypeEnum?: number | null;
  isPad?: boolean;
  userAgent?: string | null;
};

const cleanStr = (v?: string | null, max = 80): string | undefined => {
  if (typeof v !== "string") return undefined;
  const trimmed = v.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === "unknown" || lower === "null" || lower === "undefined") {
    return undefined;
  }
  return trimmed.slice(0, max);
};

const mapExpoDeviceType = (
  deviceTypeEnum?: number | null,
  platformOs?: string,
  isPad?: boolean,
): "mobile" | "tablet" | "desktop" | undefined => {
  if (deviceTypeEnum === Device.DeviceType.PHONE) return "mobile";
  if (deviceTypeEnum === Device.DeviceType.TABLET) return "tablet";
  if (
    deviceTypeEnum === Device.DeviceType.DESKTOP ||
    deviceTypeEnum === Device.DeviceType.TV
  ) {
    return "desktop";
  }
  if (platformOs === "ios") return isPad ? "tablet" : "mobile";
  if (platformOs === "android") return "mobile";
  return undefined;
};

const detectWebBrowser = (ua?: string | null): string | undefined => {
  if (!ua) return undefined;
  if (/Edg\//i.test(ua)) return "Edge";
  if (/OPR\//i.test(ua)) return "Opera";
  if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) return "Chrome";
  if (/Firefox\//i.test(ua)) return "Firefox";
  if (/Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) return "Safari";
  return undefined;
};

export const buildClientDeviceMetadata = (
  raw: RawDeviceSnapshot,
): ClientDeviceMetadata | null => {
  const platformOs = cleanStr(raw.platformOs, 20)?.toLowerCase();
  const platform =
    platformOs === "android" || platformOs === "ios" || platformOs === "web"
      ? platformOs
      : undefined;

  const manufacturer =
    platform === "web" ? undefined : cleanStr(raw.manufacturer, 50);
  const model = platform === "web" ? undefined : cleanStr(raw.modelName, 60);

  // Avoid personal owner names like "Alice's iPhone" when model is already known
  const fallbackName =
    platform === "web" || model ? undefined : cleanStr(raw.deviceName, 80);

  const osName =
    cleanStr(raw.osName, 40) ??
    (platform === "android"
      ? "Android"
      : platform === "ios"
        ? "iOS"
        : undefined);
  const osVersion = cleanStr(raw.osVersion, 24);
  const appVersion = cleanStr(raw.appVersion, 24);
  const deviceType = mapExpoDeviceType(raw.deviceTypeEnum, platform, raw.isPad);
  const browser =
    platform === "web" ? detectWebBrowser(raw.userAgent) : undefined;

  const meta: ClientDeviceMetadata = {
    ...(manufacturer ? { manufacturer } : {}),
    ...(model ? { model } : {}),
    ...(fallbackName ? { deviceName: fallbackName } : {}),
    ...(osName ? { osName } : {}),
    ...(osVersion ? { osVersion } : {}),
    ...(appVersion ? { appVersion } : {}),
    ...(deviceType ? { deviceType } : {}),
    ...(platform ? { platform } : {}),
    ...(browser ? { browser } : {}),
  };

  return Object.keys(meta).length > 0 ? meta : null;
};

export const collectDeviceMetadata =
  async (): Promise<ClientDeviceMetadata | null> => {
    try {
      let deviceTypeEnum = Device.deviceType;
      if (
        (deviceTypeEnum === undefined ||
          deviceTypeEnum === null ||
          deviceTypeEnum === Device.DeviceType.UNKNOWN) &&
        typeof Device.getDeviceTypeAsync === "function"
      ) {
        deviceTypeEnum = await Device.getDeviceTypeAsync().catch(
          () => Device.deviceType,
        );
      }

      const appVersion =
        Constants.expoConfig?.version ??
        (Constants as { nativeAppVersion?: string | null }).nativeAppVersion ??
        null;

      const userAgent =
        Platform.OS === "web" && typeof navigator !== "undefined"
          ? navigator.userAgent
          : null;

      return buildClientDeviceMetadata({
        platformOs: Platform.OS,
        manufacturer: Device.manufacturer,
        modelName: Device.modelName,
        deviceName: Device.deviceName,
        osName: Device.osName,
        osVersion: Device.osVersion,
        appVersion,
        deviceTypeEnum,
        isPad: Platform.OS === "ios" && (Platform as { isPad?: boolean }).isPad,
        userAgent,
      });
    } catch {
      return buildClientDeviceMetadata({
        platformOs: Platform.OS,
      });
    }
  };
