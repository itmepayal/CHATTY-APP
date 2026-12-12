import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  BottomSheet,
  EmptyState,
  FieldLabel,
  PrimaryButton,
  Screen,
  SearchBar,
} from "../../components/ui";
import { Segmented } from "../../components/settings/settings";
import { AttachmentSheet } from "../../components/chat/AttachmentSheet";
import { StickerPickerSheet } from "../../components/chat/StickerPickerSheet";
import GiftStoreModal from "../../components/chat/GiftStoreModal";
import { ChatConversationSkeleton } from "../../components/chat/ChatSkeleton";
import { ChatHeader } from "../../components/chat/ChatHeader";
import { E2EEInfoBanner } from "../../components/security/E2EEInfoBanner";
import { ChatIconButton } from "../../components/chat/ChatIconButton";
import { Composer } from "../../components/chat/Composer";
import VideoRecorderModal from "../../components/chat/VideoRecorderModal";
import { CreatePollSheet } from "../../components/chat/CreatePollSheet";
import { DateSeparator } from "../../components/chat/DateSeparator";
import EmojiPicker from "../../components/chat/EmojiPicker";
import { MessageActionsSheet } from "../../components/chat/MessageActionsSheet";
import { MessageBubble } from "../../components/chat/MessageBubble";
import { LocationMapPreview } from "../../components/chat/LocationMapPreview";
import { PollVotersSheet } from "../../components/chat/PollVotersSheet";
import { ReactionDetailsSheet } from "../../components/chat/ReactionDetailsSheet";
import { SaveMessageSheet } from "../../components/chat/SaveMessageSheet";
import { SchedulePickerSheet } from "../../components/chat/SchedulePickerSheet";
import { ViewOnceViewerModal } from "../../components/chat/ViewOnceViewerModal";
import {
  dateDayKey,
  formatDateLabel,
  isSameGroupCluster,
  useChatTokens,
} from "../../components/chat/chatTokens";
import {
  useGroupConversation,
  useGroupScheduledMessages,
} from "../../hooks/useGroups";
import { useSavedMessagesStore } from "../../hooks/useSavedMessages";
import { useToast } from "../../hooks/useToast";
import { groupCallingStore } from "../../lib/calls/groupCallingStore";
import { notificationSettingsStore, useNotificationSettingsStore } from "../../lib/notifications/notificationSettingsStore";
import { GROUP_MAX_PINS } from "../../lib/api/groups.api";
import { messagesApi, type ReactNativeUploadFile } from "../../lib/api/messages.api";
import { aiApi } from "../../lib/api/ai.api";
import { takeAiDraft } from "../../lib/ai/aiDraftBridge";
import { storeAiConversationContext } from "../../lib/ai/aiContextBridge";
import { getDeviceCoordinates } from "../../lib/location/deviceLocation";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";
import type { GroupChatMessage } from "../../lib/groups/groupsStore";
import { chatLockManager } from "../../lib/messages/chatLockManager";
import { useScreenPrivacyProtection } from "../../lib/security/screenPrivacy";
import { E2EE_STATUS, mobileE2EEManager } from "../../lib/e2ee/e2eeManager";
import { useMessageSecurityStatus } from "../../hooks/useMessageSecurityStatus";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";

export default function GroupConversationScreen() {
  const { id, jumpTo } = useLocalSearchParams<{ id: string; jumpTo?: string }>();
  const groupId = decodeURIComponent(String(id || ""));
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const toast = useToast();
  const notificationSettings = useNotificationSettingsStore();
  const isGroupMuted = notificationSettings.preferences.mutedGroups.includes(groupId);
  const [e2eeStatus, setE2eeStatus] = useState(mobileE2EEManager.status);
  useScreenPrivacyProtection(chatLockManager.isChatLockConfigured(groupId), `group-${groupId}`);

  useEffect(() => {
    void notificationSettingsStore.loadSettings({ refresh: false });
    setE2eeStatus(mobileE2EEManager.status);
    return mobileE2EEManager.subscribe((next) => setE2eeStatus(next));
  }, []);

  const isE2EEBlocked =
    e2eeStatus === E2EE_STATUS.LOADING ||
    e2eeStatus === E2EE_STATUS.SETTING_UP ||
    e2eeStatus === E2EE_STATUS.RESTORING ||
    e2eeStatus === E2EE_STATUS.RESTORE_REQUIRED ||
    e2eeStatus === E2EE_STATUS.ERROR ||
    e2eeStatus === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE;
  const e2eeBlockReason =
    e2eeStatus === E2EE_STATUS.RESTORE_REQUIRED
      ? "Restore your encryption key in Settings → Security"
      : e2eeStatus === E2EE_STATUS.ERROR ||
          e2eeStatus === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE
        ? "Encryption unavailable on this device"
        : "Initializing end-to-end encryption…";

  const {
    currentUserId,
    group,
    isAdminOrOwner,
    canPin,
    canSend,
    messages,
    invertedMessages,
    pinnedMessages,
    pendingKeys,
    activeShares,
    myActiveLiveShare,
    disappearAfter,
    typingMembers,
    undecryptedCount,
    loading,
    loadingMore,
    hasMore,
    locked,
    offline,
    error,
    refresh,
    loadMore,
    setScreenFocused,
    sendMessage,
    retryMessage,
    editMessage,
    deleteForMe,
    deleteMessage,
    toggleReaction,
    togglePin,
    toggleStar,
    createPoll,
    votePoll,
    closePoll,
    openViewOnce,
    redecrypt,
    shareCurrentLocation,
    startLiveLocation,
    stopLiveLocation,
    emitTyping,
  } = useGroupConversation(groupId);

  const messageSecurityStatus = useMessageSecurityStatus({
    kind: "group",
    conversationId: groupId,
    e2eeStatus,
    groupEnabled: group ? Boolean(group.e2ee) : null,
    latestGroupVersion: group?.latestKeyVersion ?? 0,
    groupRotationPending: Boolean(group?.keyRotationPending),
    groupHasPendingMembers: Boolean(pendingKeys && (pendingKeys.notEncrypted || pendingKeys.pending.length > 0)),
  });

  const { scheduled, schedule } = useGroupScheduledMessages(groupId);
  const savedStoreState = useSavedMessagesStore();

  const listRef = useRef<FlatList<GroupChatMessage>>(null);
  const scrollOffsetRef = useRef(0);
  const prevTotalRef = useRef(messages.length);

  const [showScrollFab, setShowScrollFab] = useState(false);
  const [expandedMessageIds, setExpandedMessageIds] = useState<ReadonlySet<string>>(() => new Set());
  const toggleExpandedMessage = useCallback((messageId: string) => {
    setExpandedMessageIds((current) => {
      const next = new Set(current);
      if (next.has(messageId)) next.delete(messageId);
      else next.add(messageId);
      return next;
    });
  }, []);
  const [newWhileScrolled, setNewWhileScrolled] = useState(0);
  const [replyingTo, setReplyingTo] = useState<GroupChatMessage | null>(null);
  const [editingMessage, setEditingMessage] =
    useState<GroupChatMessage | null>(null);
  const [actionTarget, setActionTarget] = useState<GroupChatMessage | null>(
    null,
  );
  const [saveTarget, setSaveTarget] = useState<GroupChatMessage | null>(null);
  const [emojiTarget, setEmojiTarget] = useState<GroupChatMessage | null>(null);
  const [recentEmojis, setRecentEmojis] = useState<string[]>([
    "👍",
    "❤️",
    "😂",
    "🔥",
    "👏",
  ]);
  const [reactionDetailsId, setReactionDetailsId] = useState<string | null>(
    null,
  );
  const [reactionInitialEmoji, setReactionInitialEmoji] = useState<
    string | undefined
  >(undefined);
  const [pollVotersId, setPollVotersId] = useState<string | null>(null);
  const [viewOnceMsg, setViewOnceMsg] = useState<GroupChatMessage | null>(null);
  const [previewImageUri, setPreviewImageUri] = useState<string | null>(null);
  const [attachmentSheetOpen, setAttachmentSheetOpen] = useState(false);
  const [videoRecorderOpen, setVideoRecorderOpen] = useState(false);
  const [smartReplySuggestions, setSmartReplySuggestions] = useState<string[]>([]);
  const [insertedAiDraft, setInsertedAiDraft] = useState<{ id: string; text: string } | null>(null);
  const smartReplyForRef = useRef("");
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false);

  useFocusEffect(useCallback(() => { const draft = takeAiDraft(groupId); if (draft) setInsertedAiDraft(draft); }, [groupId]));

  useEffect(() => {
    const latestIncoming = [...messages].reverse().find((message) => String(message.senderId) !== String(currentUserId) && typeof message.text === "string" && message.text.trim() && !message.decryptFailed);
    const key = latestIncoming ? String(latestIncoming.id) : "";
    if (!latestIncoming || !key || key === smartReplyForRef.current) return;
    smartReplyForRef.current = key;
    setSmartReplySuggestions([]);
    const controller = new AbortController();
    const context = messages.filter((message) => typeof message.text === "string" && message.text.trim()).slice(-8).map((message) => ({ role: String(message.senderId) === String(currentUserId) ? "user" : "assistant", content: message.text }));
    void aiApi.smartReplies(context, { role: "assistant", content: latestIncoming.text }, controller.signal).then((data) => {
      if (!controller.signal.aborted) setSmartReplySuggestions(Array.isArray(data?.suggestions) ? data.suggestions.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 4) : []);
    }).catch(() => { if (!controller.signal.aborted) setSmartReplySuggestions([]); });
    return () => controller.abort();
  }, [messages, currentUserId]);
  const [giftStoreOpen, setGiftStoreOpen] = useState(false);
  const [pollSheetOpen, setPollSheetOpen] = useState(false);
  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [scheduleInitialText, setScheduleInitialText] = useState("");
  const [pinnedSheetOpen, setPinnedSheetOpen] = useState(false);
  const [pinCycleIndex, setPinCycleIndex] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [translateTarget, setTranslateTarget] =
    useState<GroupChatMessage | null>(null);
  const [translateLang, setTranslateLang] = useState("en");
  const [translating, setTranslating] = useState(false);
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  const [locationMapOpen, setLocationMapOpen] = useState(false);
  const [liveDuration, setLiveDuration] = useState<15 | 60 | 480>(60);
  const [sharingLocation, setSharingLocation] = useState(false);
  const jumpedRef = useRef<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      setScreenFocused(true);
      return () => {
        setScreenFocused(false);
      };
    }, [setScreenFocused]),
  );

  useEffect(() => {
    if (
      messages.length > prevTotalRef.current &&
      scrollOffsetRef.current > 240
    ) {
      setNewWhileScrolled((c) => c + (messages.length - prevTotalRef.current));
    }
    prevTotalRef.current = messages.length;
  }, [messages.length]);

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of group?.members || []) {
      const name = m.fullName || m.username || "Member";
      map.set(String(m.userId), name);
    }
    return map;
  }, [group?.members]);

  const resolveSenderName = useCallback(
    (msg: GroupChatMessage): string => {
      if (currentUserId && String(msg.senderId) === String(currentUserId)) {
        return "You";
      }
      if (msg.sender?.fullName) return msg.sender.fullName;
      if (msg.sender?.username) return msg.sender.username;
      const sid = String(msg.senderId || "");
      return memberNameMap.get(sid) || "Member";
    },
    [currentUserId, memberNameMap],
  );

  const localSearchResults = useMemo(() => {
    const clean = searchQuery.trim().toLowerCase();
    if (clean.length < 2) return [];
    return messages
      .filter((m) => !m.isDeleted && m.text?.toLowerCase().includes(clean))
      .slice(-20)
      .reverse();
  }, [messages, searchQuery]);

  const runTranslate = useCallback(
    async (msg: GroupChatMessage, lang: string) => {
      const text = String(msg?.text ?? "").trim();
      if (!text) return;
      setTranslateTarget(msg);
      setTranslateLang(lang);
      setTranslating(true);
      setTranslateError(null);
      setTranslatedText(null);
      try {
        const res = await messagesApi.translateMessage({
          text,
          targetLanguage: lang,
        });
        setTranslatedText(res.translated || res.original || text);
      } catch (err: any) {
        setTranslateError(err?.message || "Could not translate message");
      } finally {
        setTranslating(false);
      }
    },
    [],
  );

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      scrollOffsetRef.current = y;
      const far = y > 280;
      setShowScrollFab(far);
      if (!far) setNewWhileScrolled(0);
    },
    [],
  );

  const scrollToBottom = useCallback(() => {
    setNewWhileScrolled(0);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  const jumpToMessageId = useCallback(
    (targetId: string) => {
      const idx = invertedMessages.findIndex(
        (m) => String(m.id) === String(targetId),
      );
      if (idx === -1) {
        toast.info("Message is in an older page or not loaded yet.");
        return;
      }
      setHighlightedId(String(targetId));
      listRef.current?.scrollToIndex({
        index: idx,
        animated: true,
        viewPosition: 0.5,
      });
      setTimeout(() => setHighlightedId(null), 1800);
    },
    [invertedMessages, toast],
  );

  useEffect(() => {
    const target = jumpTo ? decodeURIComponent(String(jumpTo)) : "";
    if (!target || jumpedRef.current === target || invertedMessages.length === 0) {
      return;
    }
    const idx = invertedMessages.findIndex((m) => String(m.id) === target);
    if (idx !== -1) {
      jumpedRef.current = target;
      setHighlightedId(target);
      setTimeout(() => {
        listRef.current?.scrollToIndex({
          index: idx,
          animated: true,
          viewPosition: 0.5,
        });
      }, 150);
      setTimeout(() => setHighlightedId(null), 2000);
    }
  }, [jumpTo, invertedMessages]);

  const openLocationSheet = useCallback(async () => {
    setLocationSheetOpen(true);
  }, []);

  const submitLocation = useCallback(
    async (mode: "current" | "live") => {
      if (sharingLocation) return;
      setSharingLocation(true);
      try {
        const coords = await getDeviceCoordinates();
        if (mode === "current") {
          await shareCurrentLocation(coords);
          toast.success("Location shared");
        } else {
          await startLiveLocation(coords, liveDuration);
          toast.success(`Live location started (${liveDuration}m)`);
        }
        setLocationSheetOpen(false);
        scrollToBottom();
      } catch (err: any) {
        toast.error(err?.message || "Failed to share location");
      } finally {
        setSharingLocation(false);
      }
    },
    [
      sharingLocation,
      liveDuration,
      shareCurrentLocation,
      startLiveLocation,
      toast,
      scrollToBottom,
    ],
  );

  const handleSendText = useCallback(
    async (text: string) => {
      const replyId = replyingTo?.id;
      setReplyingTo(null);
      try {
        await sendMessage({
          text,
          replyTo:
            replyId && !String(replyId).startsWith("g-") ? replyId : null,
        });
        scrollToBottom();
      } catch (err: any) {
        toast.error(err?.message || "Failed to send message");
      }
    },
    [replyingTo, sendMessage, scrollToBottom, toast],
  );

  const handleSendRecordedMedia = useCallback(
    async (kind: "audio" | "video", file: ReactNativeUploadFile, duration: number, clientId: string, onProgress: (percent: number) => void) => {
      const replyId = replyingTo?.id;
      try {
        const sent = await sendMessage({
          text: "",
          attachment: file,
          clientId,
          isVoice: kind === "audio",
          isVideo: kind === "video",
          duration,
          replyTo: replyId && !String(replyId).startsWith("g-") ? replyId : null,
        }, onProgress);
        if (!sent) throw new Error("The recording message could not be sent.");
        setReplyingTo(null);
        scrollToBottom();
      } catch (err: any) {
        toast.error(err?.message || `Failed to send ${kind} message`);
        throw err;
      }
    },
    [replyingTo, sendMessage, scrollToBottom, toast],
  );
  const handleSendRecordedAudio = useCallback(
    (file: ReactNativeUploadFile, duration: number, clientId: string, onProgress: (percent: number) => void) => handleSendRecordedMedia("audio", file, duration, clientId, onProgress),
    [handleSendRecordedMedia],
  );
  const handleSendRecordedVideo = useCallback(
    (file: ReactNativeUploadFile, duration: number, clientId: string, onProgress: (percent: number) => void) => handleSendRecordedMedia("video", file, duration, clientId, onProgress),
    [handleSendRecordedMedia],
  );

  const handleSendSticker = useCallback(async (sticker: import("../../lib/api/stickers.api").Sticker) => {
    try {
      await sendMessage({ text: "", messageType: "sticker", sticker: { stickerId: String(sticker._id || sticker.id || sticker.stickerId || ""), packId: sticker.packId, packName: sticker.packName, url: sticker.url || "", thumbnailUrl: sticker.thumbnailUrl, name: sticker.name, altText: sticker.altText, isAnimated: sticker.isAnimated, format: sticker.format } });
      setReplyingTo(null); scrollToBottom();
    } catch (err: any) { toast.error(err?.message || "Failed to send sticker"); }
  }, [sendMessage, scrollToBottom, toast]);

  const handleSaveEdit = useCallback(
    async (messageId: string, text: string) => {
      setEditingMessage(null);
      try {
        await editMessage(messageId, text);
        toast.success("Message updated");
      } catch (err: any) {
        toast.error(err?.message || "Failed to edit message");
      }
    },
    [editMessage, toast],
  );

  const pickMedia = useCallback(
    async (source: "library" | "camera", isViewOnce = false) => {
      try {
        const perm =
          source === "camera"
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          toast.error("Permission is required to access media.");
          return;
        }
        const res =
          source === "camera"
            ? await ImagePicker.launchCameraAsync({ quality: 0.85 })
            : await ImagePicker.launchImageLibraryAsync({
                mediaTypes: isViewOnce ? ["images"] : ["images", "videos"],
                quality: 0.85,
              });
        if (res.canceled || !res.assets?.length) return;
        const asset = res.assets[0];
        const isVideo = asset.type === "video";
        const fileName =
          asset.fileName ||
          `${isVideo ? "video" : "photo"}-${Date.now()}.${isVideo ? "mp4" : "jpg"}`;
        const mimeType =
          asset.mimeType || (isVideo ? "video/mp4" : "image/jpeg");

        await sendMessage({
          attachment: { uri: asset.uri, name: fileName, type: mimeType },
          isVideo,
          isViewOnce,
          duration: asset.duration
            ? Math.round(asset.duration / 1000)
            : undefined,
        });
        scrollToBottom();
      } catch (err: any) {
        toast.error(err?.message || "Failed to upload media");
      }
    },
    [sendMessage, scrollToBottom, toast],
  );

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      setRecentEmojis((prev) =>
        [emoji, ...prev.filter((e) => e !== emoji)].slice(0, 12),
      );
      try {
        await toggleReaction(messageId, emoji);
      } catch (err: any) {
        toast.error(err?.message || "Failed to update reaction");
      }
    },
    [toggleReaction, toast],
  );

  const handleTogglePin = useCallback(
    async (messageId: string) => {
      try {
        const res = await togglePin(messageId);
        toast.success(res.isPinned ? "Message pinned" : "Message unpinned");
      } catch (err: any) {
        toast.error(err?.message || "Failed to update pin");
      }
    },
    [togglePin, toast],
  );

  const handleToggleStar = useCallback(
    async (messageId: string) => {
      try {
        const res = await toggleStar(messageId);
        if (res) {
          toast.success(res.isStarred ? "Message starred" : "Message unstarred");
        }
      } catch (err: any) {
        toast.error(err?.message || "Failed to update star");
      }
    },
    [toggleStar, toast],
  );

  const confirmDeleteForMe = useCallback(
    (msg: GroupChatMessage) => {
      Alert.alert(
        "Delete for me?",
        "This message will be removed only from your view. Other group members can still see it.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete for me",
            style: "destructive",
            onPress: () => {
              void deleteForMe(msg.id)
                .then(() => toast.success("Message deleted for you"))
                .catch((err: any) =>
                  toast.error(err?.message || "Failed to delete message"),
                );
            },
          },
        ],
      );
    },
    [deleteForMe, toast],
  );

  const confirmDeleteForEveryone = useCallback(
    (msg: GroupChatMessage) => {
      Alert.alert(
        "Delete for everyone?",
        "This message will be permanently removed for all group members.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => {
              void deleteMessage(msg.id)
                .then(() => toast.success("Message deleted for everyone"))
                .catch((err: any) =>
                  toast.error(err?.message || "Failed to delete message"),
                );
            },
          },
        ],
      );
    },
    [deleteMessage, toast],
  );

  const renderMessageRow = useCallback(
    ({ item, index }: { item: GroupChatMessage; index: number }) => {
      const prevChrono = invertedMessages[index + 1];
      const nextChrono = invertedMessages[index - 1];
      const groupedTop = isSameGroupCluster(item, prevChrono);
      const groupedBottom = isSameGroupCluster(item, nextChrono);
      const showDateAbove =
        dateDayKey(item.createdAt) !== dateDayKey(prevChrono?.createdAt);
      const isMine = Boolean(
        currentUserId && String(item.senderId) === String(currentUserId),
      );

      return (
        <View>
          {showDateAbove && (
            <DateSeparator
              label={formatDateLabel(item.createdAt)}
              tokens={tokens}
            />
          )}
          <MessageBubble<GroupChatMessage>
            message={item}
            isMine={isMine}
            currentUserId={currentUserId}
            senderName={isMine ? undefined : resolveSenderName(item)}
            isGroup
            isGroupAdminOrOwner={isAdminOrOwner}
            groupedTop={groupedTop}
            groupedBottom={groupedBottom}
            isHighlighted={highlightedId === String(item.id)}
            searchQuery={searchOpen ? searchQuery : undefined}
            tokens={tokens}
            onReplySwipe={setReplyingTo}
            onLongPress={setActionTarget}
            onPressReplyQuote={jumpToMessageId}
            onOpenThread={(msg) =>
              router.push(
                `/group-thread/${encodeURIComponent(msg.id)}?groupId=${encodeURIComponent(groupId)}` as never,
              )
            }
            onToggleReaction={(mid, emoji) =>
              void handleToggleReaction(mid, emoji)
            }
            onOpenReactionDetails={(msg) => {
              setReactionInitialEmoji(undefined);
              setReactionDetailsId(msg.id);
            }}
            onVotePoll={(mid, optionIds) =>
              void votePoll(mid, optionIds).catch((err: any) =>
                toast.error(err?.message || "Failed to submit vote"),
              )
            }
            onClosePoll={(mid) =>
              void closePoll(mid)
                .then(() => toast.success("Poll closed"))
                .catch((err: any) =>
                  toast.error(err?.message || "Failed to close poll"),
                )
            }
            onOpenPollVoters={(msg) => setPollVotersId(msg.id)}
            onOpenViewOnce={(msg) => setViewOnceMsg(msg)}
            onOpenImagePreview={setPreviewImageUri}
            onRetrySend={(cid) =>
              void retryMessage(cid).catch((err: any) =>
                toast.error(err?.message || "Retry failed"),
              )
            }
            onRetryDecrypt={() => void redecrypt()}
            onLinkOrRestoreKeys={() =>
              router.push("/settings/security" as never)
            }
            expandedMessageIds={expandedMessageIds}
            onToggleExpandedMessage={toggleExpandedMessage}
          />
        </View>
      );
    },
    [
      invertedMessages,
      currentUserId,
      resolveSenderName,
      isAdminOrOwner,
      tokens,
      highlightedId,
      searchOpen,
      searchQuery,
      jumpToMessageId,
      router,
      groupId,
      handleToggleReaction,
      votePoll,
      closePoll,
      retryMessage,
      redecrypt,
      toast,
      expandedMessageIds,
      toggleExpandedMessage,
    ],
  );

  const currentPinned =
    pinnedMessages.length > 0
      ? pinnedMessages[pinCycleIndex % pinnedMessages.length]
      : null;

  const headerSubtitle = useMemo(() => {
    if (typingMembers.length > 0) {
      if (typingMembers.length === 1) {
        return `${typingMembers[0].fullName} is typing...`;
      }
      return `${typingMembers.length} people typing...`;
    }
    const count = group?.memberCount ?? group?.members?.length ?? 0;
    const online = (group?.members || []).filter((m) => m.isOnline).length;
    if (count > 0 && online > 0) return `${count} members · ${online} online`;
    if (count > 0) return `${count} ${count === 1 ? "member" : "members"}`;
    return "Group";
  }, [typingMembers, group]);

  const groupName = group?.name || "Group";

  return (
    <Screen>
      <ChatHeader
        mode="conversation"
        peerName={groupName}
        peerAvatar={group?.avatar ?? null}
        peerTint={getAvatarTint(groupId)}
        isOnline={false}
        subtitle={headerSubtitle}
        subtitleAccent={typingMembers.length > 0}
        disappearAfter={disappearAfter}
        onBack={() => router.back()}
        backLabel="Back to groups"
        onPressPeer={() =>
          router.push(`/group-info/${encodeURIComponent(groupId)}` as never)
        }
        rightActions={
          <>
            <ChatIconButton
              icon="call-outline"
              label="Start group voice call"
              variant="quiet"
              iconSize={22}
              onPress={() => {
                void groupCallingStore
                  .startCall(
                    { id: groupId, name: groupName, avatar: group?.avatar ?? "" },
                    "audio",
                  )
                  .catch((error) => toast.error(error?.message || "Could not start group call."));
              }}
            />
            <ChatIconButton
              icon="videocam-outline"
              label="Start group video call"
              variant="quiet"
              iconSize={22}
              onPress={() => {
                void groupCallingStore
                  .startCall(
                    { id: groupId, name: groupName, avatar: group?.avatar ?? "" },
                    "video",
                  )
                  .catch((error) => toast.error(error?.message || "Could not start group call."));
              }}
            />
          </>
        }
        menuActions={[
          {
            icon: "search-outline",
            label: "Search in group",
            onPress: () => setSearchOpen(true),
          },
          {
            icon: "people-outline",
            label: "Group information",
            onPress: () => router.push(`/group-info/${encodeURIComponent(groupId)}` as never),
          },
          {
            icon: isGroupMuted ? "notifications-outline" : "notifications-off-outline",
            label: isGroupMuted ? "Unmute notifications" : "Mute notifications",
            onPress: () => {
              const action = isGroupMuted
                ? notificationSettingsStore.unmuteTarget(groupId, "group")
                : notificationSettingsStore.muteTarget(groupId, "group");
              void action.then((ok) => {
                if (!ok) toast.error(notificationSettingsStore.getState().mutedError || "Could not update notification settings.");
                else toast.success(isGroupMuted ? "Group unmuted" : "Group muted");
              });
            },
          },
        ]}
      />

      <E2EEInfoBanner group status={messageSecurityStatus} onPress={() => router.push(`/group-info/${encodeURIComponent(groupId)}` as never)} />

      {searchOpen && (
        <View
          style={[
            s.searchBarWrap,
            {
              backgroundColor: tokens.headerBg,
              borderBottomColor: tokens.headerBorder,
            },
          ]}
        >
          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search loaded group messages..."
            label="Search group messages"
          />
          {searchQuery.trim().length >= 2 && (
            <View style={s.searchMetaRow}>
              {localSearchResults.length === 0 ? (
                <SairaText style={[s.searchMetaText, { color: tokens.muted }]}>
                  No matching messages
                </SairaText>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.searchChips}
                >
                  {localSearchResults.slice(0, 8).map((r) => (
                    <Pressable
                      key={r.id}
                      onPress={() => jumpToMessageId(r.id)}
                      style={({ pressed }) => [
                        s.searchChip,
                        {
                          backgroundColor: tokens.elevatedBg,
                          borderColor: tokens.divider,
                        },
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <SairaText
                        style={[s.searchChipText, { color: tokens.text }]}
                        numberOfLines={1}
                      >
                        {r.text}
                      </SairaText>
                    </Pressable>
                  ))}
                </ScrollView>
              )}
            </View>
          )}
        </View>
      )}

      {currentPinned && !locked && (
        <Pressable
          onPress={() => {
            jumpToMessageId(currentPinned.id);
            if (pinnedMessages.length > 1) {
              setPinCycleIndex((i) => (i + 1) % pinnedMessages.length);
            }
          }}
          accessibilityRole="button"
          accessibilityLabel="Jump to pinned message"
          style={({ pressed }) => [
            s.pinnedBar,
            {
              backgroundColor: tokens.headerBg,
              borderBottomColor: tokens.headerBorder,
              borderLeftColor: tokens.primary,
            },
            pressed && { opacity: 0.84 },
          ]}
        >
          <View
            style={[
              s.pinnedIconTile,
              { backgroundColor: alpha(tokens.primary, 0.14) },
            ]}
          >
            <Ionicons name="pin" size={14} color={tokens.primary} />
          </View>
          <View style={s.pinnedBody}>
            <SairaText style={[s.pinnedTitle, { color: tokens.primary }]}>
              Pinned Message
              {pinnedMessages.length > 1
                ? ` · ${(pinCycleIndex % pinnedMessages.length) + 1}/${pinnedMessages.length}`
                : ""}
            </SairaText>
            <SairaText
              style={[s.pinnedSub, { color: tokens.text }]}
              numberOfLines={1}
            >
              {currentPinned.text || "Attachment"}
            </SairaText>
          </View>
          <Pressable
            onPress={() => setPinnedSheetOpen(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="View all pinned messages"
            style={[
              s.allPinsPill,
              { backgroundColor: alpha(tokens.primary, 0.12) },
            ]}
          >
            <SairaText style={[s.allPinsText, { color: tokens.primary }]}>
              All ({pinnedMessages.length})
            </SairaText>
          </Pressable>
        </Pressable>
      )}

      {(myActiveLiveShare || activeShares.inGroup.length > 0) && !locked && (
        <Pressable
          onPress={() => setLocationMapOpen(true)}
          style={[
            s.offlineBar,
            {
              backgroundColor: alpha(tokens.primary, 0.08),
              borderBottomColor: alpha(tokens.primary, 0.25),
            },
          ]}
        >
          <Ionicons name="navigate" size={15} color={tokens.primary} />
          <SairaText style={[s.offlineText, { color: tokens.text }]}>
            {myActiveLiveShare
              ? "You are sharing live location"
              : `${activeShares.inGroup.length} live location share(s) active`}
          </SairaText>
          {myActiveLiveShare && (
            <Pressable
              onPress={() => {
                const sid = String(
                  myActiveLiveShare._id || myActiveLiveShare.id || "",
                );
                if (!sid) return;
                void stopLiveLocation(sid)
                  .then(() => toast.info("Live location stopped"))
                  .catch((err: any) =>
                    toast.error(err?.message || "Failed to stop live share"),
                  );
              }}
              hitSlop={8}
              style={[
                s.retryPill,
                { backgroundColor: alpha(tokens.danger, 0.14) },
              ]}
            >
              <SairaText style={[s.retryText, { color: tokens.danger }]}>Stop</SairaText>
            </Pressable>
          )}
        </Pressable>
      )}

      {undecryptedCount > 0 && !locked && (
        <View
          style={[
            s.offlineBar,
            {
              backgroundColor: tokens.warningBg,
              borderBottomColor: alpha(tokens.warning, 0.28),
            },
          ]}
        >
          <Ionicons
            name="lock-closed-outline"
            size={15}
            color={tokens.warning}
          />
          <SairaText style={[s.offlineText, { color: tokens.text }]}>
            {undecryptedCount} encrypted{" "}
            {undecryptedCount === 1 ? "message" : "messages"} waiting for group
            keys
          </SairaText>
          <Pressable
            onPress={() => void redecrypt()}
            hitSlop={8}
            style={[
              s.retryPill,
              { backgroundColor: alpha(tokens.primary, 0.16) },
            ]}
          >
            <SairaText style={[s.retryText, { color: tokens.primary }]}>
              Retry Keys
            </SairaText>
          </Pressable>
        </View>
      )}

      {offline && (
        <View
          style={[
            s.offlineBar,
            {
              backgroundColor: tokens.warningBg,
              borderBottomColor: alpha(tokens.warning, 0.28),
            },
          ]}
        >
          <Ionicons
            name="cloud-offline-outline"
            size={15}
            color={tokens.warning}
          />
          <SairaText style={[s.offlineText, { color: tokens.text }]}>
            Offline — check your connection
          </SairaText>
          <Pressable
            onPress={() => void refresh()}
            hitSlop={8}
            style={[
              s.retryPill,
              { backgroundColor: alpha(tokens.primary, 0.16) },
            ]}
          >
            <SairaText style={[s.retryText, { color: tokens.primary }]}>Retry</SairaText>
          </Pressable>
        </View>
      )}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        keyboardVerticalOffset={0}
      >
        {locked ? (
          <View style={s.centerFill}>
            <EmptyState
              icon="lock-closed"
              title="Group Locked"
              subtitle="Unlock with your PIN to view and send group messages."
              action={
                <PrimaryButton
                  label="Unlock Group"
                  icon="lock-open-outline"
                  onPress={() => chatLockManager.openUnlockModal(groupId)}
                />
              }
            />
          </View>
        ) : loading && messages.length === 0 ? (
          <ChatConversationSkeleton />
        ) : error && messages.length === 0 ? (
          <View style={s.centerFill}>
            <EmptyState
              icon="alert-circle-outline"
              title="Couldn't load group messages"
              subtitle={error}
              action={
                <PrimaryButton
                  label="Retry"
                  icon="refresh"
                  onPress={() => void refresh()}
                />
              }
            />
          </View>
        ) : (
          <View style={[{ flex: 1 }, { backgroundColor: tokens.bg }]}>
            <FlatList
              ref={listRef}
              data={invertedMessages}
              inverted={invertedMessages.length > 0}
              keyExtractor={(item) => String(item.clientId || item.id)}
              renderItem={renderMessageRow}
              onScroll={handleScroll}
              scrollEventThrottle={16}
              onEndReached={() => {
                if (hasMore) void loadMore();
              }}
              onEndReachedThreshold={0.4}
              ListFooterComponent={
                hasMore ? (
                  <Pressable
                    onPress={() => void loadMore()}
                    disabled={loadingMore}
                    accessibilityRole="button"
                    accessibilityLabel="Load older messages"
                    style={[
                      s.loadMoreBtn,
                      {
                        backgroundColor: tokens.card,
                        borderColor: tokens.border,
                      },
                    ]}
                  >
                    {loadingMore ? (
                      <ActivityIndicator size="small" color={tokens.primary} />
                    ) : (
                      <SairaText style={[s.loadMoreText, { color: tokens.primary }]}>
                        Load older messages
                      </SairaText>
                    )}
                  </Pressable>
                ) : undefined
              }
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={s.listContent}
              removeClippedSubviews
              initialNumToRender={20}
              maxToRenderPerBatch={12}
              windowSize={9}
              ListEmptyComponent={
                  <EmptyState
                    icon="people-outline"
                    title="No group messages yet"
                    subtitle={`Start the conversation in ${groupName}!`}
                  />
              }
            />

            {showScrollFab && (
              <Pressable
                onPress={scrollToBottom}
                accessibilityRole="button"
                accessibilityLabel="Scroll to latest message"
                style={[
                  s.scrollFab,
                  tokens.elevationSm,
                  {
                    backgroundColor: tokens.card,
                    borderColor: tokens.border,
                  },
                ]}
              >
                <Ionicons name="chevron-down" size={20} color={tokens.text} />
                {newWhileScrolled > 0 && (
                  <View
                    style={[s.fabBadge, { backgroundColor: tokens.primary }]}
                  >
                    <SairaText style={s.fabBadgeText}>{newWhileScrolled}</SairaText>
                  </View>
                )}
              </Pressable>
            )}
          </View>
        )}

        <Composer
          insertedDraft={insertedAiDraft}
          smartReplySuggestions={smartReplySuggestions}
          replyingTo={replyingTo}
          replySenderName={
            replyingTo ? resolveSenderName(replyingTo) : undefined
          }
          editingMessage={editingMessage}
          scheduledCount={scheduled.length}
          disabled={locked || !canSend || isE2EEBlocked}
          disabledReason={
            locked
              ? "Unlock group to send messages"
              : !canSend
                ? "Only admins can send messages in this group"
                : isE2EEBlocked
                  ? e2eeBlockReason
                  : undefined
          }
          bottomInset={insets.bottom}
          onClearReply={() => setReplyingTo(null)}
          onCancelEdit={() => setEditingMessage(null)}
          onOpenAttachments={() => setAttachmentSheetOpen(true)}
          onOpenScheduledList={() =>
            router.push(
              `/scheduled?groupId=${encodeURIComponent(groupId)}` as never,
            )
          }
          onTypingChange={emitTyping}
          onSendText={(t) => void handleSendText(t)}
          onSendAudioRecording={canSend ? handleSendRecordedAudio : undefined}
          onLongPressSchedule={(t) => {
            setScheduleInitialText(t);
            setScheduleSheetOpen(true);
          }}
          onSaveEdit={(mid, t) => void handleSaveEdit(mid, t)}
        />
      </KeyboardAvoidingView>

      <MessageActionsSheet
        visible={Boolean(actionTarget)}
        message={actionTarget}
        currentUserId={currentUserId}
        canPin={canPin}
        canDeleteForEveryone={
          actionTarget
            ? Boolean(
                isAdminOrOwner ||
                  (currentUserId &&
                    String(actionTarget.senderId) === String(currentUserId)),
              )
            : false
        }
        onClose={() => setActionTarget(null)}
        onReact={(emoji) => {
          if (actionTarget) void handleToggleReaction(actionTarget.id, emoji);
        }}
        onMoreReactions={() => setEmojiTarget(actionTarget)}
        onViewReactions={() => {
          if (actionTarget) {
            setReactionInitialEmoji(undefined);
            setReactionDetailsId(actionTarget.id);
          }
        }}
        onReply={() => setReplyingTo(actionTarget)}
        onOpenThread={() => {
          if (actionTarget) {
            router.push(
              `/group-thread/${encodeURIComponent(actionTarget.id)}?groupId=${encodeURIComponent(groupId)}` as never,
            );
          }
        }}
        onTranslate={() => {
          if (actionTarget?.text) {
            void runTranslate(actionTarget, translateLang);
          }
        }}
        onCopy={() => {
          if (actionTarget?.text) {
            void Clipboard.setStringAsync(actionTarget.text)
              .then(() => toast.success("Message copied"))
              .catch(() => toast.error("Could not copy message"));
            setActionTarget(null);
          }
        }}
        onEdit={() => setEditingMessage(actionTarget)}
        onTogglePin={() => {
          if (actionTarget) void handleTogglePin(actionTarget.id);
        }}
        onToggleStar={() => {
          if (actionTarget) void handleToggleStar(actionTarget.id);
        }}
        isSaved={Boolean(
          actionTarget &&
            savedStoreState.savedIdByMessageId[String(actionTarget.id)],
        )}
        onSaveMessage={() => {
          if (actionTarget) setSaveTarget(actionTarget);
        }}
        onDeleteForMe={() => {
          if (actionTarget) confirmDeleteForMe(actionTarget);
        }}
        onDeleteForEveryone={() => {
          if (actionTarget) confirmDeleteForEveryone(actionTarget);
        }}
        onInfo={() => {
          if (!actionTarget) return;
          const readCount = Array.isArray(actionTarget.readBy)
            ? actionTarget.readBy.length
            : 0;
          const lines = [
            `Sender: ${resolveSenderName(actionTarget)}`,
            `Status: ${actionTarget.status}`,
            actionTarget.createdAt
              ? `Sent: ${new Date(actionTarget.createdAt).toLocaleString()}`
              : null,
            actionTarget.editedAt
              ? `Edited: ${new Date(actionTarget.editedAt).toLocaleString()}`
              : null,
            `Read by: ${readCount} ${readCount === 1 ? "member" : "members"}`,
          ]
            .filter(Boolean)
            .join("\n");
          Alert.alert("Message Info", lines || "Details unavailable");
        }}
      />

      <BottomSheet
        visible={Boolean(emojiTarget)}
        onClose={() => setEmojiTarget(null)}
      >
        <EmojiPicker
          recent={recentEmojis}
          preview="Pick an emoji reaction"
          onPick={(emoji) => {
            if (emojiTarget) {
              void handleToggleReaction(emojiTarget.id, emoji);
            }
            setEmojiTarget(null);
          }}
          onBackspace={() => setEmojiTarget(null)}
        />
      </BottomSheet>

      <BottomSheet
        visible={Boolean(translateTarget)}
        onClose={() => {
          setTranslateTarget(null);
          setTranslatedText(null);
          setTranslateError(null);
        }}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Translate message
        </SairaText>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.translateLangRow}
        >
          {[
            { code: "en", label: "English" },
            { code: "hi", label: "Hindi" },
            { code: "es", label: "Spanish" },
            { code: "fr", label: "French" },
            { code: "de", label: "German" },
            { code: "ar", label: "Arabic" },
            { code: "ja", label: "Japanese" },
          ].map((lang) => {
            const active = translateLang === lang.code;
            return (
              <Pressable
                key={lang.code}
                onPress={() => {
                  if (translateTarget)
                    void runTranslate(translateTarget, lang.code);
                }}
                style={[
                  s.langPill,
                  {
                    backgroundColor: active ? tokens.primary : tokens.inputBg,
                    borderColor: active ? tokens.primary : tokens.border,
                  },
                ]}
              >
                <SairaText
                  style={[
                    s.langPillText,
                    { color: active ? tokens.onPrimary : tokens.text },
                  ]}
                >
                  {lang.label}
                </SairaText>
              </Pressable>
            );
          })}
        </ScrollView>

        <View
          style={[
            s.translateBox,
            { backgroundColor: tokens.inputBg, borderColor: tokens.border },
          ]}
        >
          {translating ? (
            <ActivityIndicator size="small" color={tokens.primary} />
          ) : translateError ? (
            <SairaText style={[s.translateErrorText, { color: tokens.danger }]}>
              {translateError}
            </SairaText>
          ) : (
            <SairaText style={[s.translateResultText, { color: tokens.text }]}>
              {translatedText || translateTarget?.text || ""}
            </SairaText>
          )}
        </View>

        {!!translatedText && (
          <View style={s.translateActions}>
            <PrimaryButton
              label="Share / Copy translation"
              icon="share-outline"
              onPress={() =>
                void Share.share({ message: translatedText }).catch(() => {})
              }
            />
          </View>
        )}
      </BottomSheet>

      <AttachmentSheet
        visible={attachmentSheetOpen}
        onClose={() => setAttachmentSheetOpen(false)}
        onPickGallery={(vo) => void pickMedia("library", vo)}
        onOpenCamera={(vo) => void pickMedia("camera", vo)}
        onRecordVideo={canSend ? () => setVideoRecorderOpen(true) : undefined}
        onCreatePoll={() => setPollSheetOpen(true)}
        onScheduleMessage={() => {
          setScheduleInitialText("");
          setScheduleSheetOpen(true);
        }}
        onSendGift={() => setGiftStoreOpen(true)}
        onPickSticker={() => setStickerPickerOpen(true)}
        onOpenAi={() => { const text = messages.filter((message) => typeof message.text === "string" && message.text.trim() && !message.decryptFailed).slice(-30).map((message) => `${String(message.senderId) === String(currentUserId) ? "You" : "Group member"}: ${message.text}`).join("\n"); storeAiConversationContext(groupId, { text, title: groupName }); router.push({ pathname: "/ai", params: { chatId: groupId, isGroup: "true" } }); }}
        onShareLocation={() => void openLocationSheet()}
      />

      <VideoRecorderModal
        visible={videoRecorderOpen}
        onClose={() => setVideoRecorderOpen(false)}
        onSend={handleSendRecordedVideo}
      />

      <StickerPickerSheet visible={stickerPickerOpen} onClose={() => setStickerPickerOpen(false)} onSelect={(sticker) => void handleSendSticker(sticker)} />

      <GiftStoreModal
        visible={giftStoreOpen}
        onClose={() => setGiftStoreOpen(false)}
        groupId={groupId}
        recipientName={groupName}
        isGroup
      />

      <BottomSheet
        visible={locationSheetOpen}
        onClose={() => setLocationSheetOpen(false)}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Share Group Location
        </SairaText>
        <View style={{ gap: 12 }}>
          <View>
            <FieldLabel>Live Share Duration</FieldLabel>
            <Segmented
              value={String(liveDuration)}
              onChange={(v) => setLiveDuration(Number(v) as 15 | 60 | 480)}
              options={[
                { value: "15", label: "15m" },
                { value: "60", label: "1h" },
                { value: "480", label: "8h" },
              ]}
            />
          </View>
          <PrimaryButton
            label={sharingLocation ? "Sharing..." : "Send Current Location"}
            icon="location"
            onPress={() => void submitLocation("current")}
          />
          <Pressable
            disabled={sharingLocation}
            onPress={() => void submitLocation("live")}
            style={[
              s.liveShareBtn,
              {
                backgroundColor: alpha(tokens.primary, 0.12),
                borderColor: alpha(tokens.primary, 0.35),
              },
            ]}
          >
            <Ionicons name="navigate-outline" size={16} color={tokens.primary} />
            <SairaText style={[s.liveShareBtnText, { color: tokens.primary }]}>
              Share Live Location ({liveDuration === 15 ? "15m" : liveDuration === 60 ? "1h" : "8h"})
            </SairaText>
          </Pressable>
        </View>
      </BottomSheet>

      <BottomSheet visible={locationMapOpen} onClose={() => setLocationMapOpen(false)}>
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>Active group locations</SairaText>
        <Pressable
          onPress={() => {
            setLocationMapOpen(false);
            router.push({ pathname: "/location-map", params: { groupId } } as never);
          }}
          style={[s.offlineBar, { backgroundColor: alpha(tokens.primary, 0.1), borderBottomColor: "transparent", borderRadius: RADIUS.global, marginBottom: 12 }]}
          accessibilityRole="button"
          accessibilityLabel="Open full group location map"
        >
          <Ionicons name="map-outline" size={16} color={tokens.primary} />
          <SairaText style={[s.offlineText, { color: tokens.primary }]}>Open full map</SairaText>
          <Ionicons name="chevron-forward" size={16} color={tokens.primary} />
        </Pressable>
        {(() => {
          const active = [...activeShares.mine, ...activeShares.inGroup].filter((share, index, all) =>
            all.findIndex((item) => String(item._id || item.id) === String(share._id || share.id)) === index,
          );
          const markers = active.flatMap((share) => {
            const loc = share.lastLocation;
            if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return [];
            const member = group?.members?.find((item) => String(item.userId || item.id) === String(share.sharerId));
            return [{ id: String(share._id || share.id), lat: loc.lat, lng: loc.lng, name: member?.fullName || member?.username || "Group member" }];
          });
          return (
            <>
              {markers.length ? <LocationMapPreview markers={markers} height={250} /> : (
                <SairaText style={{ color: tokens.muted }}>No active coordinates are available yet.</SairaText>
              )}
              <View style={{ gap: 10, marginTop: 12 }}>
                {active.map((share) => {
                  const member = group?.members?.find((item) => String(item.userId || item.id) === String(share.sharerId));
                  const isMine = String(share.sharerId) === String(currentUserId);
                  return (
                    <View key={String(share._id || share.id)} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      {member?.avatar ? <Image source={{ uri: member.avatar }} style={{ width: 34, height: 34, borderRadius: RADIUS.full }} /> : null}
                      <View style={{ flex: 1 }}>
                        <SairaText style={{ color: tokens.text }}>{isMine ? "You" : member?.fullName || member?.username || "Group member"}</SairaText>
                        {share.expiresAt ? <SairaText style={{ color: tokens.muted, fontSize: 11 }}>Ends {new Date(share.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</SairaText> : null}
                      </View>
                      {isMine && <Pressable onPress={() => void stopLiveLocation(String(share._id || share.id)).then(() => toast.info("Live location stopped")).catch((err: any) => toast.error(err?.message || "Failed to stop live share"))}>
                        <SairaText style={{ color: tokens.danger }}>Stop</SairaText>
                      </Pressable>}
                    </View>
                  );
                })}
              </View>
            </>
          );
        })()}
      </BottomSheet>

      <CreatePollSheet
        visible={pollSheetOpen}
        onClose={() => setPollSheetOpen(false)}
        onSubmit={async (payload) => {
          await createPoll(payload);
          toast.success("Poll created");
          scrollToBottom();
        }}
      />

      <SchedulePickerSheet
        visible={scheduleSheetOpen}
        recipientLabel={group?.name || "Group chat"}
        isGroup
        initialText={scheduleInitialText}
        onClose={() => setScheduleSheetOpen(false)}
        onConfirm={async ({ text, scheduledFor }) => {
          await schedule({ text, scheduledFor });
          toast.success("Group message scheduled");
        }}
      />

      <SaveMessageSheet
        visible={Boolean(saveTarget)}
        message={saveTarget}
        messageModel="GroupMessage"
        conversationLabel={group?.name || "Group chat"}
        onClose={() => setSaveTarget(null)}
        onSaved={(isUpdate) =>
          toast.success(
            isUpdate ? "Saved message updated" : "Group message saved to Vault",
          )
        }
      />

      <ReactionDetailsSheet
        visible={Boolean(reactionDetailsId)}
        messageId={reactionDetailsId}
        groupId={groupId}
        currentUserId={currentUserId}
        initialEmoji={reactionInitialEmoji}
        onClose={() => setReactionDetailsId(null)}
      />

      <PollVotersSheet
        visible={Boolean(pollVotersId)}
        messageId={pollVotersId}
        groupId={groupId}
        onClose={() => setPollVotersId(null)}
      />

      <ViewOnceViewerModal
        visible={Boolean(viewOnceMsg)}
        message={viewOnceMsg}
        onOpenedOnce={(mid) => void openViewOnce(mid)}
        onClose={() => setViewOnceMsg(null)}
      />

      <BottomSheet
        visible={pinnedSheetOpen}
        onClose={() => setPinnedSheetOpen(false)}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Pinned Messages ({pinnedMessages.length}/{GROUP_MAX_PINS})
        </SairaText>
        <ScrollView style={{ maxHeight: 300 }}>
          {pinnedMessages.map((pm) => (
            <Pressable
              key={pm.id}
              onPress={() => {
                setPinnedSheetOpen(false);
                jumpToMessageId(pm.id);
              }}
              style={[s.pinnedRow, { borderBottomColor: tokens.border }]}
            >
              <View style={{ flex: 1 }}>
                <SairaText
                  style={[s.pinnedRowSender, { color: tokens.primary }]}
                  numberOfLines={1}
                >
                  {resolveSenderName(pm)}
                </SairaText>
                <SairaText
                  style={[s.pinnedRowText, { color: tokens.text }]}
                  numberOfLines={2}
                >
                  {pm.text || "Attachment"}
                </SairaText>
              </View>
              {canPin && (
                <Pressable
                  onPress={() => void handleTogglePin(pm.id)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Unpin message"
                >
                  <SairaText
                    style={{
                      color: tokens.danger,
                      fontFamily: fonts.semiBold,
                      fontSize: 12.5,
                    }}
                  >
                    Unpin
                  </SairaText>
                </Pressable>
              )}
            </Pressable>
          ))}
        </ScrollView>
      </BottomSheet>

      <Modal
        visible={Boolean(previewImageUri)}
        transparent={false}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setPreviewImageUri(null)}
      >
        <View style={[s.lightbox, { paddingTop: insets.top + 8 }]}>
          <Pressable
            onPress={() => setPreviewImageUri(null)}
            accessibilityRole="button"
            accessibilityLabel="Close image preview"
            style={s.lightboxClose}
          >
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
          {previewImageUri && (
            <Image
              source={{ uri: previewImageUri }}
              style={s.lightboxImg}
              contentFit="contain"
              cachePolicy="memory-disk"
            />
          )}
        </View>
      </Modal>
    </Screen>
  );
}

const s = StyleSheet.create({
  searchBarWrap: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  searchMetaRow: {
    minHeight: 30,
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  searchMetaText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
  },
  searchChips: {
    gap: 8,
  },
  searchChip: {
    maxWidth: 190,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchChipText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  pinnedBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
  },
  pinnedIconTile: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  pinnedBody: {
    flex: 1,
    minWidth: 0,
  },
  pinnedTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  pinnedSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
    marginTop: 1,
    includeFontPadding: false,
  },
  allPinsPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  allPinsText: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  offlineBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  offlineText: {
    flex: 1,
    fontFamily: secondaryFonts.medium,
    fontSize: 12,
  },
  retryPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  retryText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  centerFill: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  listContent: {
    paddingTop: 16,
    paddingBottom: 18,
    paddingHorizontal: 2,
    flexGrow: 1,
  },
  scrollFab: {
    position: "absolute",
    right: 14,
    bottom: 14,
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  fabBadge: {
    position: "absolute",
    top: -6,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: RADIUS.global,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  fabBadgeText: {
    color: "#FFFFFF",
    fontFamily: fonts.bold,
    fontSize: 10,
  },
  sheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 16,
    marginBottom: 10,
  },
  pinnedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pinnedRowSender: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    marginBottom: 2,
  },
  pinnedRowText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
  },
  lightbox: {
    flex: 1,
    backgroundColor: "#000000",
    justifyContent: "center",
  },
  lightboxClose: {
    position: "absolute",
    top: 48,
    right: 16,
    zIndex: 10,
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  lightboxImg: {
    width: "100%",
    height: "100%",
  },
  loadMoreBtn: {
    alignSelf: "center",
    marginVertical: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  loadMoreText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
  },
  translateLangRow: {
    gap: 8,
    paddingBottom: 12,
  },
  langPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  langPillText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
  },
  translateBox: {
    minHeight: 72,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    justifyContent: "center",
  },
  translateResultText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 14.5,
    lineHeight: 20,
  },
  translateErrorText: {
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  translateActions: {
    marginTop: 12,
  },
  coordRow: {
    flexDirection: "row",
    gap: 10,
  },
  liveShareBtn: {
    height: 44,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  liveShareBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
  },
});
