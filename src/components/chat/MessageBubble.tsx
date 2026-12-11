import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import { LocationMapPreview } from "./LocationMapPreview";
import React, { memo, useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  I18nManager,
  LayoutAnimation,
  Linking,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type TextLayoutEvent,
} from "react-native";
import { Image } from "expo-image";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import type { GroupChatMessage } from "../../lib/groups/groupsStore";
import type { ChatMessage } from "../../lib/messages/messagesStore";
import { alpha } from "../../theme/theme";
import { BASE_URL } from "../../lib/api/client";
import { fonts, secondaryFonts } from "../../theme/themes";
import { BubbleReactions } from "./BubbleReactions";
import { ForwardedLabel } from "./ForwardedLabel";
import GiftBubble from "./GiftBubble";
import { MessageStatusTicks } from "./MessageStatusTicks";
import { PollCard } from "./PollCard";
import { ThreadPreview } from "./ThreadPreview";
import { RecordedAudioMessage, RecordedVideoMessage } from "./RecordedMessageMedia";
import {
  type ChatTokens,
  formatFileSize,
  formatMessageTime,
} from "./chatTokens";

type BubbleMessage = ChatMessage | GroupChatMessage;

type Props<T extends BubbleMessage = ChatMessage> = {
  message: T;
  isMine: boolean;
  currentUserId: string | null;
  senderName?: string;
  isGroup?: boolean;
  isGroupAdminOrOwner?: boolean;
  groupedTop: boolean;
  groupedBottom: boolean;
  isHighlighted?: boolean;
  searchQuery?: string;
  contextLabel?: string;
  contextIcon?: keyof typeof Ionicons.glyphMap;
  annotationText?: string;
  footerMetaLabel?: string;
  statusIcon?: keyof typeof Ionicons.glyphMap;
  subtleAccentBorder?: boolean;
  disableSwipe?: boolean;
  onPressBubble?: (msg: T) => void;
  tokens: ChatTokens;
  onReplySwipe: (msg: T) => void;
  onLongPress: (msg: T) => void;
  onPressReplyQuote: (replyToId: string) => void;
  onOpenThread: (msg: T) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenReactionDetails: (msg: T) => void;
  onVotePoll: (messageId: string, optionIds: string[]) => void;
  onClosePoll: (messageId: string) => void;
  onOpenPollVoters: (msg: T) => void;
  onOpenViewOnce: (msg: T) => void;
  onOpenImagePreview: (uri: string) => void;
  onRetrySend: (clientId: string) => void;
  onRetryDecrypt?: (messageId: string) => void;
  onLinkOrRestoreKeys?: () => void;
  expandedMessageIds?: ReadonlySet<string>;
  onToggleExpandedMessage?: (messageId: string) => void;
  maxTextLines?: number;
};

const SERVER_ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");
const resolveStickerUri = (value?: string | null) => {
  if (typeof value !== "string" || !value.trim()) return "";
  const uri = value.trim();
  if (/^(https?:|file:|content:|data:)/i.test(uri)) return uri;
  return `${SERVER_ORIGIN}${uri.startsWith("/") ? "" : "/"}${uri}`;
};

function StickerMessageImage({ uri, name, color }: { uri: string; name?: string; color: string }) {
  const [failed, setFailed] = useState(false);
  if (!uri || failed) {
    return (
      <View style={[s.stickerImg, { alignItems: "center", justifyContent: "center", borderRadius: RADIUS.global, backgroundColor: "rgba(127,127,127,0.12)" }]}>
        <Ionicons name="image-outline" size={28} color={color} />
        {!!name && <SairaText numberOfLines={1} style={{ color, fontSize: 10, marginTop: 4 }}>{name}</SairaText>}
      </View>
    );
  }
  return <Image source={{ uri }} style={s.stickerImg} contentFit="contain" onError={() => setFailed(true)} accessibilityLabel={name || "Sticker"} />;
}

function AttachmentCard({
  icon,
  title,
  subtitle,
  trailingIcon,
  accessibilityLabel,
  onPress,
  isMine,
  tokens,
  textColor,
  subColor,
  surfaceBg,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  trailingIcon?: keyof typeof Ionicons.glyphMap;
  accessibilityLabel?: string;
  onPress?: () => void;
  isMine: boolean;
  tokens: ChatTokens;
  textColor: string;
  subColor: string;
  surfaceBg: string;
}) {
  const badgeBg = isMine
    ? alpha(tokens.bubbleOutText, 0.18)
    : alpha(tokens.primary, 0.16);
  const iconColor = isMine ? tokens.bubbleOutText : tokens.primary;
  const content = (
    <>
      <View style={[s.mediaIconBadge, { backgroundColor: badgeBg }]}>
        <Ionicons name={icon} size={18} color={iconColor} />
      </View>
      <View style={s.mediaTextCol}>
        <SairaText
          style={[s.mediaCardTitle, { color: textColor }]}
          numberOfLines={1}
          ellipsizeMode="middle"
        >
          {title}
        </SairaText>
        {!!subtitle && (
          <SairaText style={[s.mediaCardSub, { color: subColor }]} numberOfLines={1}>
            {subtitle}
          </SairaText>
        )}
      </View>
      {trailingIcon && <Ionicons name={trailingIcon} size={19} color={textColor} />}
    </>
  );

  if (!onPress) {
    return <View style={[s.mediaCard, { backgroundColor: surfaceBg }]}>{content}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      style={({ pressed }) => [
        s.mediaCard,
        { backgroundColor: surfaceBg },
        pressed && { opacity: 0.8 },
      ]}
    >
      {content}
    </Pressable>
  );
}

function getReplyPreviewText(replyTo: NonNullable<ChatMessage["replyTo"]>): string {
  if (replyTo.text?.trim()) return replyTo.text.trim();
  if (replyTo.image?.url) return "Photo";
  if (replyTo.video?.url) return "Video";
  if (replyTo.audio?.url) return "Voice message";
  if (replyTo.file?.url) return replyTo.file.name || "Document";
  if (replyTo.sticker?.url) return "Sticker";
  if (replyTo.gift?.name) return `Gift: ${replyTo.gift.name}`;
  return "Attachment";
}

const MAX_MESSAGE_LINES = 5;

function ExpandableMessageText({
  messageId,
  text,
  query,
  textColor,
  highlightBg,
  fontSize,
  expanded: controlledExpanded,
  onToggleExpanded,
  maxLines = MAX_MESSAGE_LINES,
}: {
  messageId: string;
  text: string;
  query?: string;
  textColor: string;
  highlightBg: string;
  fontSize: number;
  expanded?: boolean;
  onToggleExpanded?: () => void;
  maxLines?: number;
}) {
  const [localExpanded, setLocalExpanded] = useState(false);
  const expanded = controlledExpanded ?? localExpanded;
  const [needsExpansion, setNeedsExpansion] = useState(false);
  const measuredKey = useRef("");

  const handleTextLayout = useCallback(
    (event: TextLayoutEvent) => {
      const hasMoreThanMaxLines = event.nativeEvent.lines.length > maxLines;
      const nextKey = `${messageId}:${text.length}:${fontSize}:${maxLines}:${hasMoreThanMaxLines}`;
      if (measuredKey.current === nextKey) return;
      measuredKey.current = nextKey;
      setNeedsExpansion((current) =>
        current === hasMoreThanMaxLines ? current : hasMoreThanMaxLines,
      );
    },
    [fontSize, maxLines, messageId, text.length],
  );

  const cleanQ = query?.trim();
  const lower = text.toLocaleLowerCase();
  const needle = cleanQ?.toLocaleLowerCase();
  const idx = needle ? lower.indexOf(needle) : -1;
  const content = idx < 0 || !needle ? text : (
    <>
      {text.slice(0, idx)}
      <SairaText style={{ backgroundColor: highlightBg }}>
        {text.slice(idx, idx + cleanQ!.length)}
      </SairaText>
      {text.slice(idx + cleanQ!.length)}
    </>
  );

  return (
    <View style={s.expandableTextWrap}>
      <SairaText
        style={[s.bodyText, s.constrainedMessageText, { color: textColor, fontSize, lineHeight: fontSize + 6 }]}
        numberOfLines={needsExpansion && !expanded ? maxLines : undefined}
        ellipsizeMode="tail"
        textBreakStrategy="highQuality"
      >
        {content}
      </SairaText>

      {needsExpansion && (
        <Pressable
          onPress={(event: GestureResponderEvent) => {
            event.stopPropagation();
            LayoutAnimation.configureNext({
              duration: 180,
              update: { type: LayoutAnimation.Types.easeInEaseOut },
            });
            if (onToggleExpanded) onToggleExpanded();
            else setLocalExpanded((current) => !current);
          }}
          accessibilityRole="button"
          accessibilityLabel={expanded ? "Read less message" : "Read more message"}
          accessibilityHint={expanded ? "Collapses this message" : "Expands this message"}
          accessibilityState={{ expanded }}
          style={({ pressed }) => [s.readMoreButton, pressed && s.readMorePressed]}
        >
          <View style={s.readMoreContent} pointerEvents="none">
            <SairaText
              accessible={false}
              suppressHighlighting
              style={[s.readMoreText, { color: textColor }]}
            >
              {expanded ? "Read Less" : "Read More"}
            </SairaText>
            <Ionicons
              name={expanded ? "chevron-up" : "chevron-down"}
              size={15}
              color={textColor}
              accessible={false}
            />
          </View>
        </Pressable>
      )}

      <SairaText
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        numberOfLines={maxLines + 1}
        onTextLayout={handleTextLayout}
        textBreakStrategy="highQuality"
        style={[s.bodyText, s.constrainedMessageText, s.measureMessageText, { color: textColor, fontSize, lineHeight: fontSize + 6 }]}
      >
        {content}
      </SairaText>
    </View>
  );
}

function MessageBubbleInner<T extends BubbleMessage = ChatMessage>({
  message,
  isMine,
  currentUserId,
  senderName,
  isGroup = false,
  isGroupAdminOrOwner = false,
  groupedTop,
  groupedBottom,
  isHighlighted,
  searchQuery,
  contextLabel,
  contextIcon,
  annotationText,
  footerMetaLabel,
  statusIcon,
  subtleAccentBorder = false,
  disableSwipe = false,
  onPressBubble,
  tokens,
  onReplySwipe,
  onLongPress,
  onPressReplyQuote,
  onOpenThread,
  onToggleReaction,
  onOpenReactionDetails,
  onVotePoll,
  onClosePoll,
  onOpenPollVoters,
  onOpenViewOnce,
  onOpenImagePreview,
  onRetrySend,
  onRetryDecrypt,
  onLinkOrRestoreKeys,
  expandedMessageIds,
  onToggleExpandedMessage,
  maxTextLines,
}: Props<T>) {
  const router = useRouter();
  const swipeRef = useRef<SwipeableMethods | null>(null);

  const handleLongPress = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    onLongPress(message);
  }, [message, onLongPress]);

  const handleSwipeOpen = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    swipeRef.current?.close();
    onReplySwipe(message);
  }, [message, onReplySwipe]);

  const renderSwipeReplyTarget = useCallback(
    () => <View style={s.swipeTarget} />,
    [],
  );

  const bubbleBg = isMine ? tokens.bubbleOutBg : tokens.bubbleInBg;
  const bubbleBorder = isMine ? tokens.bubbleOutBorder : tokens.bubbleInBorder;
  const textColor = isMine ? tokens.bubbleOutText : tokens.bubbleInText;
  const subColor = isMine ? tokens.bubbleOutSubtext : tokens.bubbleInSubtext;
  const surfaceBg = isMine ? tokens.bubbleOutSurface : tokens.bubbleInSurface;

  if (
    (message as GroupChatMessage).isSystem ||
    (message.messageType as string) === "system"
  ) {
    return (
      <View style={s.systemWrap}>
        <View
          style={[
            s.systemPill,
            {
              backgroundColor: tokens.isDark
                ? alpha(tokens.card, 0.88)
                : tokens.surface,
              borderColor: tokens.divider,
            },
          ]}
        >
          <SairaText style={[s.systemText, { color: tokens.textSecondary }]}>
            {message.text || "System update"}
          </SairaText>
        </View>
      </View>
    );
  }

  const contourRadius = tokens.bubbleContourRadius;
  const messageFontSize = tokens.messageFontSize;
  const cornerRadii = isMine
    ? {
        borderTopLeftRadius: contourRadius,
        borderBottomLeftRadius: contourRadius,
        borderTopRightRadius: contourRadius,
        borderBottomRightRadius: contourRadius,
      }
    : {
        borderTopRightRadius: contourRadius,
        borderBottomRightRadius: contourRadius,
        borderTopLeftRadius: contourRadius,
        borderBottomLeftRadius: contourRadius,
      };

  const renderContent = () => {
    if (message.isDeleted) {
      return (
        <View style={s.deletedRow}>
          <Ionicons name="ban-outline" size={14} color={subColor} />
          <SairaText style={[s.deletedText, { color: subColor }]}>
            {isMine ? "You deleted this message" : "This message was deleted"}
          </SairaText>
        </View>
      );
    }

    if (
      message.decryptFailed ||
      message.cryptoState === "pending_keys" ||
      message.cryptoState === "decrypting" ||
      ((message.encrypted || message.e2ee || message.iv || message.keyEnvelopes?.length) &&
        !message.decrypted)
    ) {
      const cryptoState = message.cryptoState;
      const isPending =
        cryptoState === "pending_keys" || cryptoState === "decrypting";
      const isLegacy =
        cryptoState === "legacy" || Boolean(message.legacyUndecryptable);
      const isMissingEnvelope = cryptoState === "missing_device_envelope";

      if (isPending) {
        return (
          <View style={s.deletedRow}>
            <ActivityIndicator size="small" color={subColor} />
            <SairaText style={[s.deletedText, { color: subColor }]}>
              {message.decryptError || "Waiting for encryption keys..."}
            </SairaText>
          </View>
        );
      }

      if (isLegacy) {
        return (
          <View style={s.deletedRow}>
            <Ionicons name="lock-open-outline" size={14} color={subColor} />
            <SairaText style={[s.deletedText, { color: subColor }]}>
              {message.decryptError || "Sent before encryption was enabled"}
            </SairaText>
          </View>
        );
      }

      if (isMissingEnvelope) {
        return (
          <View style={s.cryptoErrorCol}>
            <View style={s.deletedRow}>
              <Ionicons name="phone-portrait-outline" size={14} color={subColor} />
              <SairaText style={[s.deletedText, { color: subColor }]}>
                {message.decryptError || "Sent to your other device(s)"}
              </SairaText>
            </View>
            {onLinkOrRestoreKeys && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Link device or restore keys"
                onPress={onLinkOrRestoreKeys}
              >
                <SairaText
                  style={[
                    s.cryptoActionText,
                    { color: isMine ? tokens.bubbleOutText : tokens.primary },
                  ]}
                >
                  Link device / restore keys
                </SairaText>
              </Pressable>
            )}
          </View>
        );
      }

      return (
        <View style={s.deletedRow}>
          <Ionicons name="alert-circle-outline" size={14} color={subColor} />
          <SairaText style={[s.deletedText, { color: subColor }]}>
            {message.decryptError || "Couldn't decrypt"}
          </SairaText>
          {onRetryDecrypt && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry decrypting message"
              onPress={() => onRetryDecrypt(message.id)}
            >
              <SairaText
                style={[
                  s.cryptoActionText,
                  { color: isMine ? tokens.bubbleOutText : tokens.primary },
                ]}
              >
                Retry
              </SairaText>
            </Pressable>
          )}
        </View>
      );
    }

    if (message.isViewOnce) {
      const opened = Boolean(message.viewOnceExpired);
      const canOpen = !opened && (isGroup || !isMine);
      return (
        <Pressable
          disabled={!canOpen}
          onPress={() => onOpenViewOnce(message)}
          accessibilityRole="button"
          accessibilityLabel={
            opened ? "View-once media already opened" : "View-once media, tap to open"
          }
          style={[s.viewOnceBox, { backgroundColor: surfaceBg }]}
        >
          <Ionicons
            name={opened ? "eye-off-outline" : "timer-outline"}
            size={18}
            color={textColor}
          />
          <View style={{ flex: 1 }}>
            <SairaText style={[s.viewOnceTitle, { color: textColor }]}>
              {opened ? "Opened" : "View-once media"}
            </SairaText>
            <SairaText style={[s.viewOnceSub, { color: subColor }]}>
              {opened
                ? "Media expired after viewing"
                : canOpen
                  ? "Tap to view once"
                  : "Sent as view-once"}
            </SairaText>
          </View>
        </Pressable>
      );
    }

    return (
      <>
        {!!contextLabel && !groupedTop ? (
          <View style={s.contextRow}>
            {!!contextIcon && (
              <Ionicons
                name={contextIcon}
                size={12}
                color={isMine ? tokens.bubbleOutSubtext : tokens.primary}
              />
            )}
            <SairaText
              style={[
                s.senderName,
                {
                  marginBottom: 0,
                  color: isMine ? tokens.bubbleOutSubtext : tokens.primary,
                },
              ]}
              numberOfLines={1}
            >
              {contextLabel}
            </SairaText>
          </View>
        ) : !isMine && !groupedTop && !!senderName ? (
          <SairaText style={[s.senderName, { color: tokens.primary }]} numberOfLines={1}>
            {senderName}
          </SairaText>
        ) : null}

        {message.replyTo && !message.replyTo.isDeleted && (
          <Pressable
            onPress={() => onPressReplyQuote(message.replyTo!.id)}
            accessibilityRole="button"
            accessibilityLabel="Jump to replied message"
            style={({ pressed }) => [
              s.replyQuote,
              {
                backgroundColor: surfaceBg,
                borderLeftColor: isMine ? tokens.bubbleOutText : tokens.primary,
              },
              pressed && { opacity: 0.8 },
            ]}
          >
            <SairaText
              style={[
                s.replyQuoteLabel,
                { color: isMine ? tokens.bubbleOutText : tokens.primary },
              ]}
            >
              Reply
            </SairaText>
            <SairaText style={[s.replyQuoteText, { color: textColor }]} numberOfLines={2}>
              {getReplyPreviewText(message.replyTo)}
            </SairaText>
          </Pressable>
        )}

        {message.poll?.question && (
          <PollCard
            poll={message.poll}
            isMine={isMine}
            currentUserId={currentUserId}
            isGroupAdminOrOwner={isGroupAdminOrOwner}
            tokens={tokens}
            onVote={(optionIds) => onVotePoll(message.id, optionIds)}
            onClosePoll={() => onClosePoll(message.id)}
            onViewVoters={() => onOpenPollVoters(message)}
          />
        )}

        {message.image?.url && (
          <Pressable
            onPress={() => onOpenImagePreview(message.image!.url)}
            accessibilityRole="button"
            accessibilityLabel="View photo full screen"
            style={s.mediaWrap}
          >
            <Image
              source={{ uri: message.image.url }}
              style={s.imagePreview}
              contentFit="cover"
              transition={150}
              cachePolicy="memory-disk"
            />
            {/\.gif(\?|$)/i.test(message.image.url) && (
              <View style={s.gifBadge}>
                <SairaText style={s.progressText}>GIF</SairaText>
              </View>
            )}
            {typeof message.uploadProgress === "number" &&
              message.status === "sending" && (
                <View style={s.progressPill}>
                  <SairaText style={s.progressText}>{message.uploadProgress}%</SairaText>
                </View>
              )}
          </Pressable>
        )}

        {message.video?.url && (
          <RecordedVideoMessage
            uri={message.video.url}
            duration={message.video.duration || 0}
            uploadProgress={message.status === "sending" ? message.uploadProgress ?? 0 : undefined}
          />
        )}

        {message.audio?.url && (
          <RecordedAudioMessage
            uri={message.audio.url}
            duration={message.audio.duration || 0}
            uploadProgress={message.status === "sending" ? message.uploadProgress ?? 0 : undefined}
          />
        )}

        {message.file?.url && (
          <AttachmentCard
            icon="document-text-outline"
            title={message.file.name || "Attachment"}
            subtitle={message.file.size ? formatFileSize(message.file.size) : "Document"}
            trailingIcon="download-outline"
            accessibilityLabel={`Open file ${message.file.name || "attachment"}`}
            onPress={() => void Linking.openURL(message.file!.url).catch(() => {})}
            isMine={isMine}
            tokens={tokens}
            textColor={textColor}
            subColor={subColor}
            surfaceBg={surfaceBg}
          />
        )}

        {message.location && Number.isFinite(message.location.lat) && (
          <View style={{ overflow: "hidden", borderRadius: RADIUS.global, marginBottom: 6 }}>
            <LocationMapPreview markers={[{
              id: String(message.location.shareId || message.id),
              lat: message.location.lat,
              lng: message.location.lng,
              name: isMine ? "You" : message.sender?.fullName,
            }]} />
            <AttachmentCard
              icon="location"
              title={message.location.shareId ? (message.location.isLive ? "Live Location" : "Live Location Ended") : "Shared Location"}
              subtitle={`${message.location.lat.toFixed(4)}, ${message.location.lng.toFixed(4)}`}
              trailingIcon="open-outline"
              accessibilityLabel="Open shared location in maps"
              onPress={() => {
                const { lat, lng } = message.location!;
                router.push({
                  pathname: "/location-map",
                  params: {
                    lat: String(lat),
                    lng: String(lng),
                    title: message.location?.isLive ? "Live shared location" : "Shared location",
                    ...(isGroup ? { groupId: String((message as GroupChatMessage).groupId || "") } : {}),
                  },
                } as never);
              }}
              isMine={isMine}
              tokens={tokens}
              textColor={textColor}
              subColor={subColor}
              surfaceBg={surfaceBg}
            />
          </View>
        )}

        {(message.sticker?.url || message.messageType === "sticker") && (
          <StickerMessageImage
            uri={resolveStickerUri(message.sticker?.url || message.sticker?.thumbnailUrl)}
            name={message.sticker?.name}
            color={subColor}
          />
        )}

        {message.gift?.name && (
          <GiftBubble
            gift={{ ...message.gift, image: message.gift.image || "", coinPrice: message.gift.coinPrice || 0 }}
            note={message.gift.message}
            mine={isMine}
          />
        )}

        {!!message.text && !message.poll?.question && !message.gift?.name && (
      <ExpandableMessageText
            key={String(message.id)}
            messageId={String(message.id)}
            text={message.text}
            query={searchQuery}
            textColor={textColor}
            highlightBg={tokens.highlightBg}
            fontSize={messageFontSize}
            expanded={expandedMessageIds?.has(String(message.id))}
            onToggleExpanded={onToggleExpandedMessage
              ? () => onToggleExpandedMessage(String(message.id))
              : undefined}
            maxLines={maxTextLines}
          />
        )}

        {message.storyReply && (
          <View style={[s.linkPreview, { backgroundColor: surfaceBg, flexDirection: "row", alignItems: "center", gap: 10 }]}>
            {Boolean(message.storyReply.storyPreviewUrl) && (
              <View style={{ width: 40, height: 40, borderRadius: RADIUS.full, overflow: "hidden", backgroundColor: "rgba(0,0,0,0.2)", alignItems: "center", justifyContent: "center" }}>
                <Image
                  source={{ uri: message.storyReply.storyPreviewUrl }}
                  style={{ width: 40, height: 40 }}
                  contentFit="cover"
                />
                {message.storyReply.storyMediaType === "video" && (
                  <View style={{ position: "absolute", width: 20, height: 20, borderRadius: RADIUS.full, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="play" size={11} color="#FFFFFF" />
                  </View>
                )}
              </View>
            )}
            <View style={{ flex: 1 }}>
              <SairaText style={[s.linkTitle, { color: textColor }]} numberOfLines={1}>
                {message.storyReply.storyMediaType === "video"
                  ? "Replied to video story"
                  : "Replied to story"}
              </SairaText>
              {!!(
                message.storyReply.storyCaption || message.storyReply.storyTextContent
              ) && (
                <SairaText style={[s.linkDesc, { color: subColor }]} numberOfLines={2}>
                  {message.storyReply.storyCaption ||
                    message.storyReply.storyTextContent}
                </SairaText>
              )}
            </View>
          </View>
        )}

        {!message.text &&
          !message.poll?.question &&
          !message.image?.url &&
          !message.video?.url &&
          !message.audio?.url &&
          !message.file?.url &&
          !(message.location && Number.isFinite(message.location.lat)) &&
          !message.sticker?.url &&
          message.messageType !== "sticker" &&
          !message.gift?.name &&
          !message.storyReply && (
            <SairaText style={[s.deletedText, { color: subColor }]}>
              {message.messageType
                ? `[${message.messageType} message]`
                : "Message content unavailable"}
            </SairaText>
          )}

        {message.linkPreview?.url && (
          <Pressable
            onPress={() =>
              void Linking.openURL(message.linkPreview!.url).catch(() => {})
            }
            accessibilityRole="link"
            style={[s.linkPreview, { backgroundColor: surfaceBg }]}
          >
            <SairaText style={[s.linkTitle, { color: textColor }]} numberOfLines={2}>
              {message.linkPreview.title || message.linkPreview.url}
            </SairaText>
            {!!message.linkPreview.description && (
              <SairaText style={[s.linkDesc, { color: subColor }]} numberOfLines={2}>
                {message.linkPreview.description}
              </SairaText>
            )}
          </Pressable>
        )}

        {!!annotationText && (
          <View
            style={[
              s.replyQuote,
              {
                marginTop: 6,
                marginBottom: 2,
                backgroundColor: surfaceBg,
                borderLeftColor: isMine ? tokens.bubbleOutText : tokens.primary,
              },
            ]}
          >
            <SairaText
              style={[
                s.replyQuoteLabel,
                { color: isMine ? tokens.bubbleOutText : tokens.primary },
              ]}
            >
              Note
            </SairaText>
            <SairaText style={[s.replyQuoteText, { color: textColor }]} numberOfLines={3}>
              {annotationText}
            </SairaText>
          </View>
        )}

        {message.threadReplyCount > 0 && (
          <ThreadPreview
            replyCount={message.threadReplyCount}
            isMine={isMine}
            tokens={tokens}
            onPress={() => onOpenThread(message)}
          />
        )}
      </>
    );
  };

  const rowNode = (
    <View
      style={[
        s.row,
        (isMine !== I18nManager.isRTL) ? s.rowRight : s.rowLeft,
        { marginTop: groupedTop ? 2 : tokens.messageGroupGap },
        isHighlighted && {
          backgroundColor: alpha(tokens.primary, 0.12),
          borderRadius: RADIUS.global,
        },
      ]}
    >
      <View
        style={[
          s.bubbleCol,
          (isMine !== I18nManager.isRTL) ? s.colRight : s.colLeft,
        ]}
      >
        <Pressable
          onPress={onPressBubble ? () => onPressBubble(message) : undefined}
          onLongPress={handleLongPress}
          delayLongPress={240}
          accessibilityRole="button"
          accessibilityLabel={
            message.text
              ? `${isMine ? "You" : "Peer"}: ${message.text}`
              : "Message bubble"
          }
          accessibilityHint="Long press for message actions"
          style={({ pressed }) => [
            s.bubble,
            {
              backgroundColor: bubbleBg,
              borderWidth: subtleAccentBorder
                ? 1.5
                : isMine
                  ? StyleSheet.hairlineWidth
                  : 1,
              borderColor: subtleAccentBorder
                ? alpha(tokens.bubbleOutText, 0.35)
                : bubbleBorder,
            },
            cornerRadii,
            tokens.elevationSm,
            pressed && { opacity: 0.92 },
          ]}
        >
          {message.isForwarded && !message.isDeleted && (
            <ForwardedLabel isMine={isMine} tokens={tokens} />
          )}
          {renderContent()}

          <View style={s.metaRow}>
            {message.isPinned && !message.isDeleted && (
              <Ionicons name="pin" size={11} color={subColor} />
            )}
            {message.isStarred && !message.isDeleted && (
              <Ionicons name="star" size={11} color="#F59E0B" />
            )}
            {message.isEdited && !message.isDeleted && (
            <SairaText style={[s.metaLabel, { color: subColor }]}>Edited</SairaText>
            )}
            {(footerMetaLabel || tokens.showTimestamps) && (
              <SairaText style={[s.metaLabel, { color: subColor }]}>
                {footerMetaLabel || formatMessageTime(message.createdAt, tokens.timeFormat)}
              </SairaText>
            )}
            {statusIcon ? (
              <Ionicons name={statusIcon} size={12.5} color={subColor} />
            ) : (
              isMine && (
                <MessageStatusTicks
                  status={message.status}
                  tokens={tokens}
                  onRetry={
                    message.clientId
                      ? () => onRetrySend(message.clientId!)
                      : undefined
                  }
                />
              )
            )}
          </View>
        </Pressable>

        {!message.isDeleted && message.reactions?.length > 0 && (
          <BubbleReactions
            reactions={message.reactions}
            currentUserId={currentUserId}
            alignRight={isMine}
            tokens={tokens}
            onToggleEmoji={(emoji) => onToggleReaction(message.id, emoji)}
            onOpenDetails={() => onOpenReactionDetails(message)}
          />
        )}
      </View>
    </View>
  );

  if (disableSwipe) {
    return rowNode;
  }

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      overshootLeft={false}
      overshootRight={false}
      leftThreshold={40}
      rightThreshold={40}
      // Keep an invisible swipe target on the same edge as each bubble so
      // swipe-to-reply works without rendering any icon behind message bubbles.
      renderLeftActions={
        !message.isDeleted && !isMine ? renderSwipeReplyTarget : undefined
      }
      renderRightActions={
        !message.isDeleted && isMine ? renderSwipeReplyTarget : undefined
      }
      onSwipeableOpen={handleSwipeOpen}
    >
      {rowNode}
    </ReanimatedSwipeable>
  );
}

export const MessageBubble = memo(MessageBubbleInner) as <
  T extends BubbleMessage = ChatMessage,
>(
  props: Props<T>,
) => React.ReactElement;

const s = StyleSheet.create({
  row: {
    flexDirection: "row",
    paddingHorizontal: 14,
    paddingVertical: 1.5,
  },
  rowRight: {
    justifyContent: "flex-end",
  },
  rowLeft: {
    justifyContent: "flex-start",
  },
  bubbleCol: {
    maxWidth: "84%",
  },
  colRight: {
    alignItems: "flex-end",
  },
  colLeft: {
    alignItems: "flex-start",
  },
  bubble: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 8,
    minWidth: 72,
  },
  systemWrap: {
    alignItems: "center",
    marginVertical: 8,
    paddingHorizontal: 20,
  },
  systemPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  systemText: {
    fontFamily: secondaryFonts.medium,
    fontSize: 11.5,
    textAlign: "center",
    includeFontPadding: false,
  },
  bodyText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 14.5,
    lineHeight: 20.5,
    includeFontPadding: false,
  },
  expandableTextWrap: {
    position: "relative",
    maxWidth: "100%",
    flexShrink: 1,
  },
  constrainedMessageText: {
    maxWidth: "100%",
    flexShrink: 1,
  },
  measureMessageText: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    opacity: 0,
  },
  readMoreButton: {
    alignSelf: "flex-start",
    minWidth: 44,
    minHeight: 44,
    paddingTop: 8,
  },
  readMoreContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  readMorePressed: {
    opacity: 0.72,
  },
  readMoreText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    lineHeight: 18,
    includeFontPadding: false,
  },
  senderName: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    marginBottom: 3,
    includeFontPadding: false,
  },
  contextRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 4,
  },
  deletedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 2,
  },
  deletedText: {
    fontFamily: secondaryFonts.regular,
    fontStyle: "italic",
    fontSize: 13.5,
    includeFontPadding: false,
  },
  cryptoErrorCol: {
    gap: 4,
    paddingVertical: 2,
  },
  cryptoActionText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  replyQuote: {
    borderLeftWidth: 3,
    borderRadius: RADIUS.global,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 7,
  },
  replyQuoteLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 10.5,
    marginBottom: 1,
    includeFontPadding: false,
  },
  replyQuoteText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
    lineHeight: 17,
    includeFontPadding: false,
  },
  mediaWrap: {
    position: "relative",
    marginBottom: 6,
    maxWidth: "100%",
  },
  imagePreview: {
    width: 236,
    maxWidth: "100%",
    aspectRatio: 1.25,
    borderRadius: RADIUS.global,
  },
  gifBadge: {
    position: "absolute",
    left: 8,
    top: 8,
    backgroundColor: "rgba(0,0,0,0.68)",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  progressPill: {
    position: "absolute",
    right: 8,
    bottom: 8,
    backgroundColor: "rgba(0,0,0,0.65)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  progressText: {
    color: "#FFFFFF",
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
  mediaCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: RADIUS.global,
    marginBottom: 6,
    minWidth: 185,
    maxWidth: "100%",
  },
  mediaTextCol: {
    flex: 1,
    minWidth: 0,
  },
  mediaIconBadge: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  giftCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: RADIUS.global,
    marginBottom: 6,
    minWidth: 185,
    maxWidth: "100%",
  },
  giftEmojiWrap: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  mediaCardTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
  mediaCardSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    marginTop: 2,
    includeFontPadding: false,
  },
  stickerImg: {
    width: 132,
    height: 132,
    marginBottom: 4,
  },
  viewOnceBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADIUS.global,
    minWidth: 180,
  },
  viewOnceTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
  viewOnceSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11,
    marginTop: 1,
    includeFontPadding: false,
  },
  linkPreview: {
    marginTop: 6,
    padding: 8,
    borderRadius: RADIUS.global,
    gap: 2,
  },
  linkTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  linkDesc: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    marginTop: 4,
  },
  metaLabel: {
    fontFamily: secondaryFonts.regular,
    fontSize: 10.5,
    includeFontPadding: false,
  },
  swipeTarget: {
    width: 52,
  },
});
