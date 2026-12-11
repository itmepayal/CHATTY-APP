import { useMemo } from "react";
import { Platform } from "react-native";
import { readableOn, usePalette } from "../ui";
import { alpha, radius, spacing, useTheme } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import type { ChatMessage } from "../../lib/messages/messagesStore";
import type { DisappearingSeconds, MessageView } from "../../lib/api/messages.api";
import { useAppearancePreferences } from "../../lib/appearance/appearancePreferencesStore";

export const QUICK_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

export const DISAPPEAR_OPTIONS: ReadonlyArray<{
  seconds: DisappearingSeconds;
  label: string;
  shortLabel: string;
}> = [
  { seconds: 0, label: "Off", shortLabel: "Off" },
  { seconds: 86400, label: "24 hours", shortLabel: "24h" },
  { seconds: 604800, label: "7 days", shortLabel: "7d" },
  { seconds: 7776000, label: "90 days", shortLabel: "90d" },
];

export function formatDisappearingShort(seconds: number): string {
  if (seconds === 86400) return "24h";
  if (seconds === 604800) return "7d";
  if (seconds === 7776000) return "90d";
  if (seconds > 0) return `${Math.round(seconds / 3600)}h`;
  return "Off";
}

export function useChatTokens() {
  const theme = useTheme();
  const p = usePalette();
  const appearance = useAppearancePreferences();
  const c = theme.colors;
  const isDark = p.isDarkBg;

  return useMemo(() => {
    const bubbleOutText = readableOn(c.messageSent || c.primary, c.ink, c.white);
    return ({
      isDark,
      fonts,
      secondaryFonts,
      spacing,
      radius,
      bg: c.background,
      surface: c.surface,
      card: c.card,
      elevatedBg: c.card,
      headerBg: c.surface,
      headerBorder: alpha(c.border, 0.9),
      divider: alpha(c.border, 0.85),
      inputBg: c.input,
      composerBg: c.surface,
      composerInputBg: c.input,
      composerBorderFocused: alpha(p.primary, 0.72),
      border: c.border,
      text: p.text,
      textSecondary: p.text2,
      muted: p.muted,
      primary: p.primary,
      onPrimary: p.onPrimary,
      primarySoft: c.primaryLight,
      danger: p.danger,
      dangerBg: p.dangerBg,
      warning: c.warning,
      warningBg: alpha(c.warning, 0.16),
      online: p.online,
      bubbleOutBg: c.messageSent || c.primary,
      bubbleOutText,
      bubbleOutSubtext: alpha(bubbleOutText, 0.8),
      bubbleOutSurface: alpha(bubbleOutText, 0.16),
      bubbleOutBorder: alpha(bubbleOutText, 0.12),
      bubbleInBg: c.messageReceived || c.surface,
      bubbleInText: p.text,
      bubbleInSubtext: p.muted,
      bubbleInSurface: c.input,
      bubbleInBorder: alpha(c.border, 0.7),
      tickSent: alpha(bubbleOutText, 0.74),
      tickDelivered: alpha(bubbleOutText, 0.86),
      tickSeen: c.info,
      tickFailed: p.danger,
      bannerBg: alpha(c.card, 0.96),
      highlightBg: alpha(c.warning, isDark ? 0.28 : 0.18),
      skeletonBase: alpha(c.text, 0.07),
      skeletonHighlight: alpha(c.text, 0.14),
      elevationSm: Platform.select({
        ios: {
          shadowColor: c.shadow,
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: isDark ? 0.28 : 0.08,
          shadowRadius: 4,
        },
        default: { elevation: 2 },
      }),
      messageFontSize: appearance.fontSize === "small" ? 12.5 : appearance.fontSize === "large" ? 16.5 : 14.5,
      bubbleContourRadius: appearance.bubble === "sharp" ? 3 : appearance.bubble === "soft" ? 10 : 18,
      messageGroupGap: appearance.spacing === "compact" ? 4 : 10,
      showTimestamps: appearance.timestamps,
      timeFormat: appearance.timeFormat,
    });
  }, [c, p, isDark, appearance]);
}

export type ChatTokens = ReturnType<typeof useChatTokens>;

export function formatLastSeenLabel(
  lastSeen?: string | null,
  isOnline?: boolean,
  isRestricted?: boolean,
): string {
  if (isOnline) return "Online";
  if (isRestricted || !lastSeen) return "Offline";
  const d = new Date(lastSeen);
  if (Number.isNaN(d.getTime())) return "Offline";

  const now = new Date();
  const diffMin = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (diffMin < 2) return "Last seen just now";
  if (diffMin < 60) return `Last seen ${diffMin}m ago`;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round(
    (today.getTime() - target.getTime()) / (24 * 60 * 60 * 1000),
  );
  const timeStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (diffDays === 0) return `Last seen today at ${timeStr}`;
  if (diffDays === 1) return `Last seen yesterday at ${timeStr}`;
  return `Last seen ${d.toLocaleDateString([], { month: "short", day: "numeric" })}`;
}

export function formatMessageTime(
  iso?: string | null,
  timeFormat?: "12h" | "24h",
): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleTimeString([], {
      hour: timeFormat ? "numeric" : "2-digit",
      minute: "2-digit",
      ...(timeFormat ? { hour12: timeFormat === "12h" } : {}),
    });
  } catch {
    const hour = d.getHours();
    const mm = String(d.getMinutes()).padStart(2, "0");
    if (timeFormat === "12h") {
      return `${hour % 12 || 12}:${mm} ${hour >= 12 ? "PM" : "AM"}`;
    }
    return `${String(hour).padStart(2, "0")}:${mm}`;
  }
}

export function dateDayKey(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatDateLabel(iso?: string | null): string {
  if (!iso) return "Today";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round(
    (today.getTime() - target.getTime()) / (24 * 60 * 60 * 1000),
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  try {
    return d.toLocaleDateString([], {
      month: "short",
      day: "numeric",
      year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
    });
  } catch {
    return dateDayKey(iso);
  }
}

export function formatSidebarMessagePreview(
  msg: Partial<MessageView> | null | undefined,
  options?: { isLocked?: boolean; isMine?: boolean },
): string {
  if (options?.isLocked || msg?.isLocked) {
    return "Locked conversation";
  }
  if (!msg) return "Start a conversation";
  if (msg.isDeleted) {
    return options?.isMine ? "You deleted this message" : "This message was deleted";
  }
  if (msg.isViewOnce) {
    return msg.viewOnceExpired ? "Opened view-once media" : "View-once media";
  }
  if (msg.poll?.question) {
    return `Poll: ${msg.poll.question}`;
  }
  if (msg.audio?.url || msg.messageType === "audio") {
    return msg.audio?.duration
      ? `Voice (${formatDuration(msg.audio.duration)})`
      : "Voice message";
  }
  if (msg.video?.url || msg.messageType === "video") {
    return msg.text?.trim() ? `Video: ${msg.text.trim()}` : "Video";
  }
  if (msg.image?.url || msg.messageType === "image") {
    return msg.text?.trim() ? `Photo: ${msg.text.trim()}` : "Photo";
  }
  if (msg.file?.url || msg.messageType === "file") {
    return msg.file?.name ? `File: ${msg.file.name}` : "Attachment";
  }
  if (msg.location && Number.isFinite(msg.location.lat)) {
    return msg.location.isLive ? "Live location" : "Location";
  }
  if (msg.gift?.name || msg.messageType === "gift") {
    return `Gift: ${msg.gift?.name || "Gift"}`;
  }
  if (msg.sticker?.url || msg.messageType === "sticker") {
    return "Sticker";
  }
  if ((msg.encrypted || msg.e2ee) && !msg.text) {
    return "Encrypted message";
  }
  if (msg.text?.trim()) {
    return msg.text.trim();
  }
  return "Message";
}

export function formatDuration(seconds: number): string {
  const clean = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(clean / 60);
  const s = clean % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Grouping logic for consecutive messages from the same sender within 2 minutes.
 */
export function isSameGroupCluster(
  a?: { senderId?: string | null; createdAt?: string | null } | null,
  b?: { senderId?: string | null; createdAt?: string | null } | null,
): boolean {
  if (!a || !b) return false;
  if (String(a.senderId) !== String(b.senderId)) return false;
  if (dateDayKey(a.createdAt) !== dateDayKey(b.createdAt)) return false;
  if (!a.createdAt || !b.createdAt) return false;
  const ta = new Date(a.createdAt).getTime();
  const tb = new Date(b.createdAt).getTime();
  return Math.abs(ta - tb) <= 2 * 60 * 1000;
}
