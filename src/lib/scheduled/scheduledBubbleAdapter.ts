import type { Ionicons } from "@expo/vector-icons";
import type { ScheduledMessageRecord } from "../api/messages.api";
import type { ChatMessage } from "../messages/messagesStore";
import { getScheduleRecordId, isSchedulePending } from "./scheduledStore";

export type ScheduledTimelineEntry = {
  id: string;
  record: ScheduledMessageRecord;
  bubbleMessage: ChatMessage;
  recipientId: string;
  recipientName: string;
  recipientAvatarUrl?: string | null;
  isGroup: boolean;
  isPending: boolean;
  contextLabel: string;
  contextIcon: keyof typeof Ionicons.glyphMap;
  footerMetaLabel: string;
  scheduledFor: string;
};

/**
 * Formats future scheduled date dividers identically to messaging timelines:
 * "Today", "Tomorrow", or e.g. "5 December" / "5 December 2027".
 */
export function formatScheduledDaySeparator(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Upcoming";
  const now = new Date();
  const startToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startTarget = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
  ).getTime();
  const diffDays = Math.round((startTarget - startToday) / 86_400_000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays === -1) return "Yesterday";
  return d.toLocaleDateString([], {
    day: "numeric",
    month: "long",
    year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatStatusWord(status?: string | null): string {
  switch (status) {
    case "processing":
      return "Sending";
    case "sent":
      return "Sent";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    default:
      return "Pending";
  }
}

export function buildScheduledTimelineEntry(params: {
  item: ScheduledMessageRecord;
  currentUserId: string | null;
  recipientName: string;
  recipientAvatarUrl?: string | null;
  isGroup: boolean;
}): ScheduledTimelineEntry {
  const { item, currentUserId, recipientName, recipientAvatarUrl, isGroup } =
    params;
  const id = getScheduleRecordId(item);
  const pending = isSchedulePending(item.status);
  const targetId = isGroup
    ? String(item.groupId || "")
    : String(item.receiverId || "");

  const recType = item.recurrence?.type;
  const recurrenceLabel =
    recType && recType !== "none"
      ? recType.charAt(0).toUpperCase() + recType.slice(1)
      : null;

  const timeLabel = formatTimeShort(item.scheduledFor);
  const footerParts = [
    timeLabel,
    formatStatusWord(item.status),
    recurrenceLabel,
  ].filter(Boolean);

  const displayText =
    item.decryptFailed && !item.text
      ? "Encrypted scheduled message"
      : item.text || "(Empty message)";

  const bubbleMessage: ChatMessage = {
    id,
    _id: id,
    senderId: currentUserId || String(item.senderId || "me"),
    receiverId: targetId,
    text: displayText,
    encrypted: false,
    decrypted: true,
    iv: null,
    keyEnvelopes: [],
    image: item.image ?? null,
    file: item.file ?? null,
    audio: item.audio ?? null,
    video: item.video ?? null,
    location: null,
    reactions: [],
    parentMessageId: null,
    threadReplyCount: 0,
    threadLastReplyAt: null,
    threadParticipants: [],
    poll: null,
    gift: null,
    messageType: "text",
    storyReply: null,
    sticker: null,
    isViewOnce: false,
    viewOnceViewedBy: [],
    viewOnceExpired: false,
    expiresAt: null,
    replyTo: null,
    isForwarded: false,
    isPinned: false,
    isStarred: false,
    starredBy: [],
    isEdited: false,
    linkPreview: null,
    isDeleted: false,
    status: item.status === "sent" ? "seen" : "sent",
    createdAt: item.scheduledFor,
    updatedAt: item.updatedAt || item.scheduledFor,
  };

  return {
    id,
    record: item,
    bubbleMessage,
    recipientId: targetId,
    recipientName,
    recipientAvatarUrl,
    isGroup,
    isPending: pending,
    contextLabel: isGroup ? `To Group · ${recipientName}` : `To ${recipientName}`,
    contextIcon: isGroup ? "people-outline" : "person-outline",
    footerMetaLabel: footerParts.join(" · "),
    scheduledFor: item.scheduledFor,
  };
}
