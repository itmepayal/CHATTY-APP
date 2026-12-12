import type { Ionicons } from "@expo/vector-icons";
import type {
  NotificationCategory,
  NotificationFilterCategory,
  NotificationItem,
} from "../api/notifications.api";

export type NotificationIconName = keyof typeof Ionicons.glyphMap;

export type CategoryFilterOption = {
  key: NotificationFilterCategory;
  label: string;
};

export const NOTIFICATION_CATEGORY_FILTERS: readonly CategoryFilterOption[] = [
  { key: "all", label: "All" },
  { key: "message", label: "Messages" },
  { key: "group", label: "Groups" },
  { key: "call", label: "Calls" },
  { key: "contact", label: "Contacts" },
  { key: "security", label: "Security" },
  { key: "system", label: "System" },
  { key: "story", label: "Stories" },
  { key: "community", label: "Communities" },
] as const;

export const getCategoryLabel = (category: NotificationCategory): string => {
  switch (category) {
    case "message":
      return "Messages";
    case "group":
      return "Groups";
    case "call":
      return "Calls";
    case "contact":
      return "Contacts";
    case "security":
      return "Security";
    case "story":
      return "Stories";
    case "community":
      return "Communities";
    case "achievement":
      return "Achievements";
    case "sticker":
      return "Stickers";
    case "system":
    default:
      return "System";
  }
};

export const formatUnreadBadge = (count: number): string => {
  if (!Number.isFinite(count) || count <= 0) return "";
  if (count > 99) return "99+";
  return String(Math.floor(count));
};

export const formatNotificationTime = (
  value?: string | null,
  nowMs = Date.now(),
): string => {
  if (!value) return "";
  const ts = new Date(value).getTime();
  if (!Number.isFinite(ts)) return "";

  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  return new Date(ts).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
};

export type NotificationVisual = {
  icon: NotificationIconName;
  tone: "primary" | "success" | "warn" | "danger" | "info";
};

export const resolveNotificationVisual = (
  item: Pick<NotificationItem, "type" | "category">,
): NotificationVisual => {
  const t = item.type;
  if (t.startsWith("security_")) {
    if (
      t === "security_2fa_disabled" ||
      t === "security_account_restricted" ||
      t === "security_e2ee_alert"
    ) {
      return { icon: "warning-outline", tone: "danger" };
    }
    if (t === "security_new_device" || t === "security_device_linked") {
      return { icon: "phone-portrait-outline", tone: "warn" };
    }
    if (t === "security_2fa_enabled" || t === "security_password_changed") {
      return { icon: "shield-checkmark-outline", tone: "success" };
    }
    return { icon: "shield-checkmark-outline", tone: "warn" };
  }

  if (t.includes("missed") || t === "call_rejected") {
    return {
      icon: t.includes("video") ? "videocam-outline" : "call-outline",
      tone: "danger",
    };
  }
  if (t.startsWith("call_") || t.startsWith("group_call_")) {
    return {
      icon: t.includes("video") ? "videocam-outline" : "call-outline",
      tone: "success",
    };
  }

  switch (item.category) {
    case "message":
      return { icon: "chatbubble-ellipses-outline", tone: "primary" };
    case "group":
      return { icon: "people-outline", tone: "info" };
    case "call":
      return { icon: "call-outline", tone: "success" };
    case "contact":
      return { icon: "person-add-outline", tone: "primary" };
    case "security":
      return { icon: "shield-checkmark-outline", tone: "warn" };
    case "story":
      return { icon: "sparkles-outline", tone: "info" };
    case "community":
      return { icon: "globe-outline", tone: "info" };
    case "achievement":
      return { icon: "ribbon-outline", tone: "success" };
    case "sticker":
      return { icon: "happy-outline", tone: "primary" };
    case "system":
    default:
      return {
        icon:
          t === "system_alert" ? "alert-circle-outline" : "megaphone-outline",
        tone: t === "system_alert" ? "danger" : "info",
      };
  }
};

export type NotificationDestination =
  | { pathname: "/chat/[id]"; params: { id: string } }
  | { pathname: "/group/[id]"; params: { id: string } }
  | { pathname: "/call/[id]" | "/video-call/[id]"; params: { id: string; peerId?: string; peerName?: string; peerAvatar?: string; callType?: string } }
  | { pathname: "/contact/[userId]"; params: { userId: string } }
  | {
      pathname:
        | "/groups"
        | "/calls"
        | "/chats"
        | "/scheduled"
        | "/contact-requests"
        | "/settings/security"
        | "/settings/sessions";
    };

export const getNotificationDateGroupLabel = (value?: string | null): string => {
  if (!value) return "Earlier";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Earlier";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startTarget) / 86_400_000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays <= 7) return "This Week";
  return "Earlier";
};

export type GroupedNotificationRow =
  | { kind: "header"; key: string; label: string }
  | { kind: "item"; key: string; item: NotificationItem };

export const buildGroupedNotificationRows = (
  items: NotificationItem[],
): GroupedNotificationRow[] => {
  const rows: GroupedNotificationRow[] = [];
  let lastLabel = "";
  for (const item of items) {
    const label = getNotificationDateGroupLabel(item.createdAt);
    if (label !== lastLabel) {
      rows.push({ kind: "header", key: `hdr:${label}`, label });
      lastLabel = label;
    }
    rows.push({ kind: "item", key: item.id, item });
  }
  return rows;
};

/**
 * Resolves a notification to an existing screen inside Chatty only when
 * supported metadata/type is present. Returns null if non-navigable.
 */
export const resolveNotificationDestination = (
  item: NotificationItem,
): NotificationDestination | null => {
  const data = item.data ?? {};
  const str = (key: string) => {
    const v = data[key];
    return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
  };

  if (item.category === "security") {
    if (
      item.type === "security_new_device" ||
      item.type === "security_device_linked" ||
      item.type === "security_device_link_requested" ||
      item.type === "security_device_removed" ||
      item.type === "security_device_unlinked" ||
      item.type === "security_session_revoked"
    ) {
      return { pathname: "/settings/sessions" };
    }
    return { pathname: "/settings/security" };
  }

  if (item.category === "call") {
    if (
      (item.type === "call_incoming_video" || item.type === "call_incoming_voice") &&
      item.createdAt &&
      Date.now() - new Date(item.createdAt).getTime() < 60_000
    ) {
      const target = str("callerId") ?? str("senderId") ?? (item.sender?.id || null);
      const callId = str("callId");
      if (target && callId) {
        return item.type === "call_incoming_video"
          ? { pathname: "/video-call/[id]", params: { id: callId, peerId: target, peerName: str("callerName") ?? item.sender?.fullName ?? "User", peerAvatar: item.sender?.avatar ?? "", callType: "video" } }
          : { pathname: "/call/[id]", params: { id: callId, peerId: target, peerName: str("callerName") ?? item.sender?.fullName ?? "User", peerAvatar: item.sender?.avatar ?? "", callType: "audio" } };
      }
    }
    return { pathname: "/calls" };
  }

  if (item.category === "group") {
    const groupId = str("groupId");
    if (groupId) {
      return { pathname: "/group/[id]", params: { id: groupId } };
    }
    return { pathname: "/groups" };
  }

  if (item.category === "community") {
    return { pathname: "/groups" };
  }

  if (item.category === "story") {
    if (item.type === "story_reply") {
      const chatTarget =
        str("chatId") ?? str("senderId") ?? str("userId") ?? (item.sender?.id || null);
      if (chatTarget) {
        return { pathname: "/chat/[id]", params: { id: chatTarget } };
      }
    }
    return { pathname: "/chats" };
  }

  if (item.category === "message") {
    if (item.type === "scheduled_message_failed") {
      return { pathname: "/scheduled" };
    }
    const groupId = str("groupId");
    if (groupId) {
      return { pathname: "/group/[id]", params: { id: groupId } };
    }
    const chatTarget = str("chatId") ?? str("peerId") ?? str("conversationId") ?? str("senderId") ?? str("userId") ?? (item.sender?.id || null);
    if (chatTarget) {
      return { pathname: "/chat/[id]", params: { id: chatTarget } };
    }
    return { pathname: "/chats" };
  }

  if (item.category === "contact") {
    if (
      item.type === "contact_request_received" ||
      item.type === "contact_request_rejected" ||
      item.type === "contact_request_cancelled"
    ) {
      return { pathname: "/contact-requests" };
    }
    const peer = str("contactId") ?? str("senderId") ?? str("userId") ?? (item.sender?.id || null);
    if (peer) {
      return { pathname: "/contact/[userId]", params: { userId: peer } };
    }
    return { pathname: "/contact-requests" };
  }

  return null;
};

export const QUIET_HOURS_DAY_OPTIONS = [
  { key: "sunday", label: "Sun" },
  { key: "monday", label: "Mon" },
  { key: "tuesday", label: "Tue" },
  { key: "wednesday", label: "Wed" },
  { key: "thursday", label: "Thu" },
  { key: "friday", label: "Fri" },
  { key: "saturday", label: "Sat" },
] as const;

export type QuietHoursDayKey = (typeof QUIET_HOURS_DAY_OPTIONS)[number]["key"];

export const parseMinutesFromHHMM = (hhmm?: string): number => {
  const [hRaw, mRaw] = String(hhmm || "00:00").split(":");
  const h = Math.max(0, Math.min(23, Number(hRaw) || 0));
  const m = Math.max(0, Math.min(59, Number(mRaw) || 0));
  return h * 60 + m;
};

export const isOvernightQuietWindow = (
  startHHMM: string,
  endHHMM: string,
): boolean => {
  return parseMinutesFromHHMM(startHHMM) > parseMinutesFromHHMM(endHHMM);
};

export const formatScheduleTime = (
  hhmm?: string,
  use24Hour = false,
): string => {
  const mins = parseMinutesFromHHMM(hhmm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const mm = String(m).padStart(2, "0");
  if (use24Hour) {
    return `${String(h).padStart(2, "0")}:${mm}`;
  }
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mm} ${period}`;
};

export const expandQuietHoursDays = (days: string[] = []): QuietHoursDayKey[] => {
  const lower = days.map((d) => d.toLowerCase());
  if (lower.length === 0 || lower.includes("everyday")) {
    return QUIET_HOURS_DAY_OPTIONS.map((d) => d.key);
  }
  if (lower.includes("weekdays")) {
    return ["monday", "tuesday", "wednesday", "thursday", "friday"];
  }
  if (lower.includes("weekends")) {
    return ["sunday", "saturday"];
  }
  return QUIET_HOURS_DAY_OPTIONS.map((d) => d.key).filter((k) =>
    lower.includes(k),
  );
};

export const toggleQuietHoursDay = (
  currentDays: string[],
  dayKey: QuietHoursDayKey,
): { days: string[]; blockedReason?: string } => {
  const active = expandQuietHoursDays(currentDays);
  let next: QuietHoursDayKey[];
  if (active.includes(dayKey)) {
    if (active.length <= 1) {
      return {
        days: currentDays,
        blockedReason: "Quiet Hours schedule requires at least one active day.",
      };
    }
    next = active.filter((k) => k !== dayKey);
  } else {
    next = QUIET_HOURS_DAY_OPTIONS.map((d) => d.key).filter(
      (k) => active.includes(k) || k === dayKey,
    );
  }
  if (next.length === 7) {
    return { days: ["everyday"] };
  }
  return { days: next };
};
