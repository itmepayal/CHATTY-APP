import type { SessionItem } from "../api/auth.api";

export type MappedSession = {
  id: string;
  title: string;
  subtitle: string;
  kind: string;
  ip: string;
  location: string;
  last: string;
  signedIn: string;
  deviceType: string;
  current: boolean;
  time: number;
};

export const formatSessionDate = (value?: string): string => {
  if (!value) return "";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export const toDeviceKind = (type?: string): string => {
  if (type === "desktop") return "Computer";
  if (type === "tablet") return "Tablet";
  if (type === "mobile") return "Phone";
  return "";
};

export const mapSessionItem = (x: SessionItem): MappedSession => {
  const browser = typeof x.browser === "string" ? x.browser.trim() : "";
  const os = typeof x.os === "string" ? x.os.trim() : "";
  const device = typeof x.device === "string" ? x.device.trim() : "";
  const subtitle = [browser, os].filter(Boolean).join(" · ");
  const title = device || [browser, os].filter(Boolean).join(" on ") || "Unknown device";

  const lastActivityTime = x.lastActivity ? new Date(x.lastActivity).getTime() : 0;
  const lastActive =
    typeof x.lastActiveLabel === "string" && x.lastActiveLabel.trim().length > 0
      ? x.lastActiveLabel.trim()
      : formatSessionDate(x.lastActivity);

  return {
    id: String(x.id ?? "").trim(),
    title,
    subtitle,
    kind: toDeviceKind(x.deviceType),
    ip: typeof x.ip === "string" ? x.ip.trim() : "",
    location: typeof x.location === "string" ? x.location.trim() : "",
    last: lastActive,
    signedIn: formatSessionDate(x.createdAt),
    deviceType: typeof x.deviceType === "string" ? x.deviceType : "",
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
