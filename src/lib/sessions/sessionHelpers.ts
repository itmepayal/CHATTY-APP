import type { SessionItem } from "../api/auth.api";

export type SessionPlatform = "android" | "ios" | "web" | "";

export type MappedSession = {
  id: string;
  title: string;
  subtitle: string;
  kind: string;
  model: string;
  manufacturer: string;
  osDisplay: string;
  browser: string;
  platform: SessionPlatform;
  ip: string;
  location: string;
  locationSource: "gps" | "browser" | "ip" | "unavailable";
  locationCapturedAt: string;
  hasApproximateLocation: boolean;
  last: string;
  signedIn: string;
  deviceType: string;
  appVersion: string;
  metadataAvailable: boolean;
  current: boolean;
  time: number;
};

export type SessionErrorKind = "unauthorized" | "network" | "server";

const UNKNOWN_VALUE_RE =
  /^(unknown(\s+(browser|os|device|location|platform))?|device information unavailable)$/i;

const cleanField = (value?: string | null): string => {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || UNKNOWN_VALUE_RE.test(trimmed)) return "";
  return trimmed;
};

const normalizePlatform = (
  platform?: string | null,
  os?: string | null,
  browser?: string | null,
  deviceType?: string | null,
): SessionPlatform => {
  const p = cleanField(platform).toLowerCase();
  if (p === "android" || p === "ios" || p === "web") return p;
  const osLower = cleanField(os).toLowerCase();
  if (osLower.includes("android")) return "android";
  if (
    osLower.includes("ios") ||
    osLower.includes("ipados") ||
    osLower.includes("iphone") ||
    osLower.includes("ipad")
  ) {
    return "ios";
  }
  if (cleanField(browser) || deviceType === "desktop") return "web";
  return "";
};

const formatPlatformLabel = (platform?: string | null): string => {
  const cleaned = cleanField(platform);
  if (!cleaned) return "";
  const lower = cleaned.toLowerCase();
  if (lower === "ios") return "iOS";
  if (lower === "android") return "Android";
  if (lower === "macos") return "macOS";
  if (lower === "windows") return "Windows";
  if (lower === "linux") return "Linux";
  if (lower === "web") return "Web";
  return cleaned;
};

const formatOsDisplay = (
  os?: string | null,
  osVersion?: string | null,
  platform?: string | null,
): string => {
  const cleanOs = cleanField(os);
  const cleanVer = cleanField(osVersion);
  const base = cleanOs || formatPlatformLabel(platform);
  if (!base) return "";
  if (cleanVer && !base.toLowerCase().includes(cleanVer.toLowerCase())) {
    return `${base} ${cleanVer}`;
  }
  return base;
};

const composeDeviceName = (x: SessionItem): string => {
  const explicit = cleanField(x.deviceName) || cleanField(x.device);
  if (explicit) return explicit;
  const manufacturer = cleanField(x.manufacturer);
  const model = cleanField(x.model);
  if (manufacturer && model) {
    return model.toLowerCase().startsWith(manufacturer.toLowerCase())
      ? model
      : `${manufacturer} ${model}`;
  }
  return model || manufacturer || "";
};

const formatLocationDisplay = (location?: string | null): string => {
  if (typeof location !== "string") return "Location unavailable";
  const trimmed = location.trim();
  if (!trimmed) return "Location unavailable";
  if (
    /^(?:unknown(?:\s+location)?|location\s+unavailable|null|undefined|n\/a)$/i.test(trimmed) ||
    /(?:open\s*street\s*map|nominatim|place\s+name\s+by|contributors|api\s+(?:description|response|metadata)|https?:\/\/|[<>])/i.test(trimmed) ||
    /^(?:\{|\[)/.test(trimmed)
  ) {
    return "Location unavailable";
  }
  return trimmed;
};

export const formatSessionDate = (value?: string | null): string => {
  if (!value) return "";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export const formatSessionDateTime = (value?: string | null): string => {
  if (!value) return "";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const toDeviceKind = (type?: string | null): string => {
  if (type === "desktop") return "Computer";
  if (type === "tablet") return "Tablet";
  if (type === "mobile") return "Phone";
  return "";
};

export const classifySessionError = (error: unknown): SessionErrorKind => {
  const err = error as {
    response?: { status?: number };
    code?: string;
    message?: string;
  } | null;
  const status = err?.response?.status;
  if (status === 401 || status === 403) return "unauthorized";
  if (
    !err?.response &&
    (err?.code === "ERR_NETWORK" ||
      err?.code === "ECONNABORTED" ||
      /network|timeout/i.test(String(err?.message ?? "")))
  ) {
    return "network";
  }
  return "server";
};

export const mapSessionItem = (x: SessionItem): MappedSession => {
  const browser = cleanField(x.browser);
  const osDisplay = formatOsDisplay(x.os, x.osVersion, x.platform);
  const manufacturer = cleanField(x.manufacturer);
  const model = cleanField(x.model);
  const deviceLabel = composeDeviceName(x);
  const appVersion = cleanField(x.appVersion);
  const deviceType = cleanField(x.deviceType);
  const platform = normalizePlatform(x.platform, x.os, x.browser, deviceType);

  const hasReadableMetadata = Boolean(deviceLabel || browser || osDisplay);
  const metadataAvailable =
    typeof x.metadataAvailable === "boolean"
      ? x.metadataAvailable && (hasReadableMetadata || Boolean(deviceType))
      : hasReadableMetadata || Boolean(deviceType);

  const appVersionLabel = appVersion
    ? appVersion.startsWith("v")
      ? appVersion
      : `v${appVersion}`
    : "";

  const subtitle = metadataAvailable
    ? [browser, osDisplay, appVersionLabel].filter(Boolean).join(" · ")
    : appVersionLabel;

  const title = metadataAvailable
    ? deviceLabel ||
      [browser, osDisplay].filter(Boolean).join(" on ") ||
      "Device information unavailable"
    : "Device information unavailable";

  const lastActivityTime = x.lastActivity ? new Date(x.lastActivity).getTime() : 0;
  const lastActive =
    typeof x.lastActiveLabel === "string" && x.lastActiveLabel.trim().length > 0
      ? x.lastActiveLabel.trim()
      : formatSessionDateTime(x.lastActivity);

  const location = formatLocationDisplay(x.location);
  const requestedLocationSource = x.locationSource;
  const locationSource =
    location === "Location unavailable"
      ? "unavailable"
      : requestedLocationSource === "gps" ||
          requestedLocationSource === "browser" ||
          requestedLocationSource === "ip"
        ? requestedLocationSource
        : "ip";
  const hasApproximateLocation =
    locationSource === "ip";

  return {
    id: String(x.id ?? "").trim(),
    title,
    subtitle,
    kind: metadataAvailable ? toDeviceKind(deviceType) : "",
    model: metadataAvailable ? model : "",
    manufacturer: metadataAvailable ? manufacturer : "",
    osDisplay: metadataAvailable ? osDisplay : "",
    browser: metadataAvailable ? browser : "",
    platform: metadataAvailable ? platform : "",
    ip: cleanField(x.ipAddress) || cleanField(x.ip),
    location,
    locationSource,
    locationCapturedAt: x.locationCapturedAt || "",
    hasApproximateLocation,
    last: lastActive,
    signedIn: formatSessionDate(x.createdAt),
    deviceType: metadataAvailable ? deviceType : "",
    appVersion,
    metadataAvailable,
    current: Boolean(x.current),
    time: Number.isFinite(lastActivityTime) ? lastActivityTime : 0,
  };
};

export const sortMappedSessions = <T extends MappedSession>(items: T[]): T[] =>
  [...items].sort((a, b) => {
    if (a.current && !b.current) return -1;
    if (!a.current && b.current) return 1;
    return b.time - a.time;
  });
