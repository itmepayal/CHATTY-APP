import type { Ionicons } from "@expo/vector-icons";
import type { SavedMessageRecord } from "../api/savedMessages.api";
import type { GroupChatMessage } from "../groups/groupsStore";
import type { ChatMessage } from "../messages/messagesStore";

function formatShortClock(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export type SavedContactInfo = {
  id: string;
  name: string;
  avatarUrl?: string | null;
};

export type SavedGroupInfo = {
  id: string;
  name: string;
  avatarUrl?: string | null;
};

export type SavedTimelineEntry = {
  record: SavedMessageRecord;
  bubbleMessage: ChatMessage;
  isNote: boolean;
  isGroup: boolean;
  isMine: boolean;
  contextLabel: string;
  contextIcon?: keyof typeof Ionicons.glyphMap;
  annotationText?: string;
  footerMetaLabel: string;
  timelineIso: string;
  originalDateIso?: string;
  conversationName: string;
  senderName: string;
  avatarUrl: string | null;
  peerId: string;
  groupId: string;
  canOpenOriginal: boolean;
};

export function extractSavedRefId(ref: unknown): string {
  if (!ref) return "";
  if (typeof ref === "string") return ref;
  if (typeof ref === "object") {
    const o = ref as { _id?: unknown; id?: unknown };
    return String(o._id || o.id || "");
  }
  return "";
}

function extractSavedAvatarUrl(ref: unknown): string | null {
  if (!ref || typeof ref !== "object") return null;
  const o = ref as {
    avatar?: { url?: string } | string | null;
    profilePic?: string | null;
    groupPhoto?: string | null;
  };
  if (typeof o.avatar === "string" && o.avatar.trim()) return o.avatar;
  if (o.avatar && typeof o.avatar === "object" && o.avatar.url)
    return o.avatar.url;
  if (o.profilePic) return o.profilePic;
  if (o.groupPhoto) return o.groupPhoto;
  return null;
}

function formatShortOriginalDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = formatShortClock(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return time;
  const day = d.toLocaleDateString([], { month: "short", day: "numeric" });
  return time ? `${day}, ${time}` : day;
}

function resolveBaseChatMessage(
  item: SavedMessageRecord,
  isGroup: boolean,
  isNote: boolean,
  peerId: string,
  groupId: string,
  dmConversations: Record<string, ChatMessage[]>,
  groupMessagesByGroup: Record<string, GroupChatMessage[]>,
): ChatMessage | GroupChatMessage | undefined {
  if (!item.messageId || isNote) return undefined;
  if (isGroup && groupId) {
    return (groupMessagesByGroup[groupId] || []).find(
      (m) => String(m.id) === String(item.messageId),
    );
  }
  const directList = peerId ? dmConversations[peerId] : undefined;
  return (
    directList?.find((m) => String(m.id) === String(item.messageId)) ||
    Object.values(dmConversations)
      .flat()
      .find((m) => String(m.id) === String(item.messageId))
  );
}

export function buildSavedTimelineEntry(params: {
  item: SavedMessageRecord | null | undefined;
  currentUserId: string | null;
  contactById: Map<string, SavedContactInfo>;
  groupById: Map<string, SavedGroupInfo>;
  decryptedSnippetByMessageId: Record<string, string>;
  dmConversations: Record<string, ChatMessage[]>;
  groupMessagesByGroup: Record<string, GroupChatMessage[]>;
}): SavedTimelineEntry | null {
  const {
    item,
    currentUserId,
    contactById,
    groupById,
    decryptedSnippetByMessageId,
    dmConversations,
    groupMessagesByGroup,
  } = params;

  if (!item || typeof item !== "object" || !item._id) return null;

  const chatType =
    item.chatType === "note" ||
    item.chatType === "group" ||
    item.chatType === "direct"
      ? item.chatType
      : item.groupId
        ? "group"
        : item.messageId
          ? "direct"
          : "note";

  const isNote = chatType === "note";
  const isGroup = chatType === "group";
  const peerId = extractSavedRefId(item.peerId);
  const groupId = extractSavedRefId(item.groupId);
  const peerInfo = peerId ? contactById.get(peerId) : undefined;
  const groupInfo = groupId ? groupById.get(groupId) : undefined;

  const peerRefName =
    item.peerId && typeof item.peerId === "object"
      ? item.peerId.fullName || item.peerId.username
      : undefined;
  const groupRefName =
    item.groupId && typeof item.groupId === "object"
      ? item.groupId.name
      : undefined;

  const conversationName = isNote
    ? "Personal Note"
    : isGroup
      ? groupInfo?.name ||
        groupRefName ||
        (groupId ? "Group chat" : "Unavailable group")
      : peerInfo?.name ||
        peerRefName ||
        (peerId ? "Direct chat" : "Unavailable conversation");

  const cachedPreview =
    item.cachedPreview && typeof item.cachedPreview === "object"
      ? item.cachedPreview
      : undefined;

  const localMsg = resolveBaseChatMessage(
    item,
    isGroup,
    isNote,
    peerId,
    groupId,
    dmConversations,
    groupMessagesByGroup,
  );

  const senderName = isNote
    ? "Personal Note"
    : cachedPreview?.senderName ||
      (isGroup
        ? groupInfo?.name || groupRefName
        : peerInfo?.name || peerRefName) ||
      "Saved Contact";

  const avatarUrl = isNote
    ? null
    : isGroup
      ? (groupInfo?.avatarUrl ?? extractSavedAvatarUrl(item.groupId))
      : (peerInfo?.avatarUrl ?? extractSavedAvatarUrl(item.peerId));

  const localText =
    (item.messageId ? decryptedSnippetByMessageId[item.messageId] : undefined) ||
    localMsg?.text;

  const attachmentFallbackText =
    cachedPreview?.hasAttachment ||
    (cachedPreview?.mediaType && cachedPreview.mediaType !== "text")
      ? `[${cachedPreview.mediaType || "Media"} attachment]`
      : undefined;

  const bodyText = isNote
    ? item.note || cachedPreview?.textSnippet || "Personal note"
    : localText ||
      cachedPreview?.textSnippet ||
      cachedPreview?.text ||
      attachmentFallbackText ||
      (cachedPreview?.isE2EE || localMsg?.encrypted || localMsg?.e2ee
        ? "Encrypted message — open original chat to view"
        : peerId || groupId
          ? "Saved message — open original chat to view"
          : "Original message content unavailable");

  const localIsMine = Boolean(
    currentUserId &&
      localMsg?.senderId &&
      String(localMsg.senderId) === String(currentUserId),
  );
  const isMine = isNote ? true : localIsMine;

  const originalDateIso =
    localMsg?.createdAt || cachedPreview?.createdAt || undefined;
  const timelineIso =
    item.savedAt || item.createdAt || originalDateIso || new Date().toISOString();

  const metaPieces: string[] = [];
  if (isNote) {
    if (item.folder && item.folder !== "Notes") metaPieces.push(item.folder);
    metaPieces.push(formatShortClock(timelineIso) || "Saved");
  } else {
    const origTime = formatShortOriginalDate(originalDateIso);
    if (origTime) metaPieces.push(origTime);
    if (item.folder && item.folder !== "General") metaPieces.push(item.folder);
  }
  if (item.tags?.length) {
    metaPieces.push(`#${item.tags[0]}`);
  }

  const contextParts: string[] = [];
  if (isNote) {
    contextParts.push(item.category ? `Note · ${item.category}` : "Personal Note");
  } else if (isGroup) {
    contextParts.push(
      senderName && senderName !== conversationName
        ? `${conversationName} · ${senderName}`
        : conversationName,
    );
  } else {
    contextParts.push(localIsMine ? `Saved · You to ${conversationName}` : `From ${conversationName}`);
  }

  const resolvedSenderId =
    localMsg?.senderId ||
    (isMine ? currentUserId || "me" : peerId || "saved-peer");

  const bubbleMessage: ChatMessage = {
    id: item._id,
    _id: item._id,
    senderId: resolvedSenderId,
    receiverId: peerId || groupId || currentUserId || "saved",
    text: bodyText,
    encrypted: false,
    decrypted: true,
    iv: null,
    keyEnvelopes: [],
    image: localMsg?.image ?? null,
    file: localMsg?.file ?? null,
    audio: localMsg?.audio ?? null,
    video: localMsg?.video ?? null,
    location: localMsg?.location ?? null,
    reactions: [],
    parentMessageId: null,
    threadReplyCount: 0,
    threadLastReplyAt: null,
    threadParticipants: [],
    poll: localMsg?.poll ?? null,
    gift: localMsg?.gift ?? null,
    messageType: localMsg?.messageType || "text",
    storyReply: localMsg?.storyReply ?? null,
    sticker: localMsg?.sticker ?? null,
    isViewOnce: false,
    viewOnceViewedBy: [],
    viewOnceExpired: false,
    expiresAt: null,
    replyTo: null,
    isForwarded: false,
    isPinned: Boolean(item.isPinned),
    isStarred: false,
    starredBy: [],
    isEdited: false,
    linkPreview: localMsg?.linkPreview ?? null,
    isDeleted: false,
    status: "seen",
    createdAt: originalDateIso || timelineIso,
    updatedAt: item.updatedAt || timelineIso,
  };

  return {
    record: item,
    bubbleMessage,
    isNote,
    isGroup,
    isMine,
    contextLabel: contextParts[0],
    contextIcon: isNote
      ? "document-text-outline"
      : isGroup
        ? "people-outline"
        : "chatbubble-outline",
    annotationText: !isNote && item.note ? item.note : undefined,
    footerMetaLabel: metaPieces.filter(Boolean).join(" · "),
    timelineIso,
    originalDateIso,
    conversationName,
    senderName,
    avatarUrl,
    peerId,
    groupId,
    canOpenOriginal:
      (isGroup && Boolean(groupId)) || (!isNote && !isGroup && Boolean(peerId)),
  };
}
