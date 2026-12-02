import type { Tint } from "../../components/ui";
import type {
  ContactRequestHistoryItem,
  MessageView,
} from "../api/contacts.api";

const AVATAR_TINTS: readonly Tint[] = [
  ["#FFE8D6", "#C2410C"],
  ["#DBEAFE", "#1D4ED8"],
  ["#EDE9FE", "#6D28D9"],
  ["#FCE7F3", "#BE185D"],
  ["#D1FAE5", "#047857"],
  ["#FEF3C7", "#B45309"],
  ["#CFFAFE", "#0E7490"],
  ["#FFE4E6", "#BE123C"],
];

export function getAvatarTint(seed: string): Tint {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TINTS[hash % AVATAR_TINTS.length];
}

export function getContactDisplayName(
  user: { fullName?: string; username?: string } | null | undefined,
  nickname?: string | null,
): string {
  if (typeof nickname === "string" && nickname.trim()) {
    return nickname.trim();
  }
  if (typeof user?.fullName === "string" && user.fullName.trim()) {
    return user.fullName.trim();
  }
  if (typeof user?.username === "string" && user.username.trim()) {
    return `@${user.username.trim()}`;
  }
  return "Unknown User";
}

export function formatRelativeTime(
  value?: string | null,
  nowMs = Date.now(),
): string {
  if (!value) return "";
  const ts = new Date(value).getTime();
  if (!Number.isFinite(ts)) return "";

  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d`;

  return new Date(ts).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
}

export function formatLastSeenLabel(
  isOnline: boolean,
  lastSeen?: string | null,
  isRestricted?: boolean,
  nowMs = Date.now(),
): string {
  if (isOnline) return "Online";
  if (isRestricted || !lastSeen) return "";
  const ts = new Date(lastSeen).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffMin = Math.max(0, Math.floor((nowMs - ts) / 60000));
  if (diffMin < 1) return "Last seen just now";
  if (diffMin < 60) return `Last seen ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Last seen ${diffHr}h ago`;
  return `Last seen ${new Date(ts).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  })}`;
}

export type LastMessagePreview = {
  text: string;
  icon?: "lock-closed-outline" | "image-outline" | "videocam-outline" | "mic" | "document-outline" | "location-outline" | "gift-outline" | "bar-chart-outline";
  isOwn: boolean;
  isSeen: boolean;
  isEncrypted: boolean;
};

export function formatLastMessagePreview(
  msg?: MessageView | null,
  currentUserId?: string | null,
): LastMessagePreview {
  if (!msg) {
    return {
      text: "Tap to start chatting",
      isOwn: false,
      isSeen: false,
      isEncrypted: false,
    };
  }

  const isOwn = Boolean(currentUserId && msg.senderId === currentUserId);
  const isSeen = msg.status === "seen" || Boolean(msg.receiverReadAt);

  if (msg.isDeleted) {
    return {
      text: "Message deleted",
      isOwn,
      isSeen,
      isEncrypted: false,
    };
  }

  if ((msg as any).isViewOnce) {
    return {
      text: (msg as any).viewOnceExpired ? "Opened view-once" : "View-once media",
      icon: "image-outline",
      isOwn,
      isSeen,
      isEncrypted: false,
    };
  }

  if (msg.encrypted || msg.e2ee) {
    return {
      text: "Encrypted message",
      icon: "lock-closed-outline",
      isOwn,
      isSeen,
      isEncrypted: true,
    };
  }

  if (msg.gift?.name) {
    return {
      text: `Gift: ${msg.gift.name}`,
      icon: "gift-outline",
      isOwn,
      isSeen,
      isEncrypted: false,
    };
  }

  if (msg.poll?.question) {
    return {
      text: `Poll: ${msg.poll.question}`,
      icon: "bar-chart-outline",
      isOwn,
      isSeen,
      isEncrypted: false,
    };
  }

  if (msg.image?.url) {
    return {
      text: msg.text?.trim() || "Photo",
      icon: "image-outline",
      isOwn,
      isSeen,
      isEncrypted: false,
    };
  }

  if (msg.video?.url) {
    return {
      text: msg.text?.trim() || "Video",
      icon: "videocam-outline",
      isOwn,
      isSeen,
      isEncrypted: false,
    };
  }

  if (msg.audio?.url) {
    return {
      text: "Voice message",
      icon: "mic",
      isOwn,
      isSeen,
      isEncrypted: false,
    };
  }

  if (msg.file?.url) {
    return {
      text: msg.file.name || "Document",
      icon: "document-outline",
      isOwn,
      isSeen,
      isEncrypted: false,
    };
  }

  if (msg.location) {
    return {
      text: msg.location.isLive ? "Live location" : "Location",
      icon: "location-outline",
      isOwn,
      isSeen,
      isEncrypted: false,
    };
  }

  return {
    text: msg.text?.trim() || "New message",
    isOwn,
    isSeen,
    isEncrypted: false,
  };
}

export function groupHistoryByDate(
  items: ContactRequestHistoryItem[],
  nowMs = Date.now(),
): { title: string; data: ContactRequestHistoryItem[] }[] {
  const now = new Date(nowMs);
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const oneDay = 24 * 60 * 60 * 1000;

  const groups = new Map<string, ContactRequestHistoryItem[]>();

  for (const item of items) {
    const rawDate = item.respondedAt || item.createdAt;
    const d = rawDate ? new Date(rawDate) : null;
    const ts = d && Number.isFinite(d.getTime()) ? d.getTime() : 0;

    let label = "Earlier";
    if (ts >= startOfToday) {
      label = "Today";
    } else if (ts >= startOfToday - oneDay) {
      label = "Yesterday";
    } else if (d && ts > 0) {
      label = d.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
      });
    }

    const bucket = groups.get(label);
    if (bucket) bucket.push(item);
    else groups.set(label, [item]);
  }

  return Array.from(groups.entries()).map(([title, data]) => ({
    title,
    data,
  }));
}
