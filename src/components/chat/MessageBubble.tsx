import React, { memo, useCallback, useRef } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import type { ChatMessage } from "../../lib/messages/messagesStore";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import { BubbleReactions } from "./BubbleReactions";
import { MessageStatusTicks } from "./MessageStatusTicks";
import { PollCard } from "./PollCard";
import { ThreadPreview } from "./ThreadPreview";
import {
  type ChatTokens,
  formatDuration,
  formatFileSize,
  formatMessageTime,
} from "./chatTokens";

type Props = {
  message: ChatMessage;
  isMine: boolean;
  currentUserId: string | null;
  groupedTop: boolean;
  groupedBottom: boolean;
  isHighlighted?: boolean;
  searchQuery?: string;
  tokens: ChatTokens;
  onReplySwipe: (msg: ChatMessage) => void;
  onLongPress: (msg: ChatMessage) => void;
  onPressReplyQuote: (replyToId: string) => void;
  onOpenThread: (msg: ChatMessage) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenReactionDetails: (msg: ChatMessage) => void;
  onVotePoll: (messageId: string, optionIds: string[]) => void;
  onClosePoll: (messageId: string) => void;
  onOpenPollVoters: (msg: ChatMessage) => void;
  onOpenViewOnce: (msg: ChatMessage) => void;
  onOpenImagePreview: (uri: string) => void;
  onRetrySend: (clientId: string) => void;
  onRetryDecrypt?: (messageId: string) => void;
  onLinkOrRestoreKeys?: () => void;
};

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
    ? alpha(tokens.onPrimary, 0.18)
    : alpha(tokens.primary, 0.16);
  const iconColor = isMine ? tokens.onPrimary : tokens.primary;
  const content = (
    <>
      <View style={[s.mediaIconBadge, { backgroundColor: badgeBg }]}>
        <Ionicons name={icon} size={18} color={iconColor} />
      </View>
      <View style={s.mediaTextCol}>
        <Text
          style={[s.mediaCardTitle, { color: textColor }]}
          numberOfLines={1}
          ellipsizeMode="middle"
        >
          {title}
        </Text>
        {!!subtitle && (
          <Text style={[s.mediaCardSub, { color: subColor }]} numberOfLines={1}>
            {subtitle}
          </Text>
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

function HighlightedText({
  text,
  query,
  textColor,
  highlightBg,
}: {
  text: string;
  query?: string;
  textColor: string;
  highlightBg: string;
}) {
  const cleanQ = query?.trim();
  if (!cleanQ) {
    return <Text style={[s.bodyText, { color: textColor }]}>{text}</Text>;
  }
  const lower = text.toLowerCase();
  const needle = cleanQ.toLowerCase();
  const idx = lower.indexOf(needle);
  if (idx === -1) {
    return <Text style={[s.bodyText, { color: textColor }]}>{text}</Text>;
  }
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + cleanQ.length);
  const after = text.slice(idx + cleanQ.length);
  return (
    <Text style={[s.bodyText, { color: textColor }]}>
      {before}
      <Text style={{ backgroundColor: highlightBg }}>{match}</Text>
      {after}
    </Text>
  );
}

export const MessageBubble = memo(function MessageBubble({
  message,
  isMine,
  currentUserId,
  groupedTop,
  groupedBottom,
  isHighlighted,
  searchQuery,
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
}: Props) {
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

  const renderReplyAction = useCallback(
    () => (
      <View style={s.swipeAction}>
        <View
          style={[
            s.swipeIconWrap,
            { backgroundColor: alpha(tokens.primary, 0.16) },
          ]}
        >
          <Ionicons name="arrow-undo" size={16} color={tokens.primary} />
        </View>
      </View>
    ),
    [tokens.primary],
  );

  const bubbleBg = isMine ? tokens.bubbleOutBg : tokens.bubbleInBg;
  const bubbleBorder = isMine ? tokens.bubbleOutBorder : tokens.bubbleInBorder;
  const textColor = isMine ? tokens.bubbleOutText : tokens.bubbleInText;
  const subColor = isMine ? tokens.bubbleOutSubtext : tokens.bubbleInSubtext;
  const surfaceBg = isMine ? tokens.bubbleOutSurface : tokens.bubbleInSurface;

  if ((message.messageType as string) === "system") {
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
          <Text style={[s.systemText, { color: tokens.textSecondary }]}>
            {message.text || "System update"}
          </Text>
        </View>
      </View>
    );
  }

  const cornerRadii = isMine
    ? {
        borderTopLeftRadius: 18,
        borderBottomLeftRadius: 18,
        borderTopRightRadius: groupedTop ? 7 : 18,
        borderBottomRightRadius: groupedBottom ? 7 : 5,
      }
    : {
        borderTopRightRadius: 18,
        borderBottomRightRadius: 18,
        borderTopLeftRadius: groupedTop ? 7 : 18,
        borderBottomLeftRadius: groupedBottom ? 7 : 5,
      };

  const renderContent = () => {
    if (message.isDeleted) {
      return (
        <View style={s.deletedRow}>
          <Ionicons name="ban-outline" size={14} color={subColor} />
          <Text style={[s.deletedText, { color: subColor }]}>
            {isMine ? "You deleted this message" : "This message was deleted"}
          </Text>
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
            <Text style={[s.deletedText, { color: subColor }]}>
              {message.decryptError || "Waiting for encryption keys..."}
            </Text>
          </View>
        );
      }

      if (isLegacy) {
        return (
          <View style={s.deletedRow}>
            <Ionicons name="lock-open-outline" size={14} color={subColor} />
            <Text style={[s.deletedText, { color: subColor }]}>
              {message.decryptError || "Sent before encryption was enabled"}
            </Text>
          </View>
        );
      }

      if (isMissingEnvelope) {
        return (
          <View style={s.cryptoErrorCol}>
            <View style={s.deletedRow}>
              <Ionicons name="phone-portrait-outline" size={14} color={subColor} />
              <Text style={[s.deletedText, { color: subColor }]}>
                {message.decryptError || "Sent to your other device(s)"}
              </Text>
            </View>
            {onLinkOrRestoreKeys && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Link device or restore keys"
                onPress={onLinkOrRestoreKeys}
              >
                <Text
                  style={[
                    s.cryptoActionText,
                    { color: isMine ? tokens.onPrimary : tokens.primary },
                  ]}
                >
                  Link device / restore keys
                </Text>
              </Pressable>
            )}
          </View>
        );
      }

      return (
        <View style={s.deletedRow}>
          <Ionicons name="alert-circle-outline" size={14} color={subColor} />
          <Text style={[s.deletedText, { color: subColor }]}>
            {message.decryptError || "Couldn't decrypt"}
          </Text>
          {onRetryDecrypt && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry decrypting message"
              onPress={() => onRetryDecrypt(message.id)}
            >
              <Text
                style={[
                  s.cryptoActionText,
                  { color: isMine ? tokens.onPrimary : tokens.primary },
                ]}
              >
                Retry
              </Text>
            </Pressable>
          )}
        </View>
      );
    }

    if (message.isViewOnce) {
      const opened = Boolean(message.viewOnceExpired);
      const canOpen = !opened && !isMine;
      return (
        <Pressable
          disabled={opened}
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
            <Text style={[s.viewOnceTitle, { color: textColor }]}>
              {opened ? "Opened" : "View-once media"}
            </Text>
            <Text style={[s.viewOnceSub, { color: subColor }]}>
              {opened
                ? "Media expired after viewing"
                : canOpen
                  ? "Tap to view once"
                  : "Sent as view-once"}
            </Text>
          </View>
        </Pressable>
      );
    }

    return (
      <>
        {message.isForwarded && (
          <View style={s.tagRow}>
            <Ionicons name="arrow-redo-outline" size={12} color={subColor} />
            <Text style={[s.tagText, { color: subColor }]}>Forwarded</Text>
          </View>
        )}

        {message.replyTo && !message.replyTo.isDeleted && (
          <Pressable
            onPress={() => onPressReplyQuote(message.replyTo!.id)}
            accessibilityRole="button"
            accessibilityLabel="Jump to replied message"
            style={({ pressed }) => [
              s.replyQuote,
              {
                backgroundColor: surfaceBg,
                borderLeftColor: isMine ? tokens.onPrimary : tokens.primary,
              },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Text
              style={[
                s.replyQuoteLabel,
                { color: isMine ? tokens.onPrimary : tokens.primary },
              ]}
            >
              Reply
            </Text>
            <Text style={[s.replyQuoteText, { color: textColor }]} numberOfLines={2}>
              {getReplyPreviewText(message.replyTo)}
            </Text>
          </Pressable>
        )}

        {message.poll?.question && (
          <PollCard
            poll={message.poll}
            isMine={isMine}
            currentUserId={currentUserId}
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
                <Text style={s.progressText}>GIF</Text>
              </View>
            )}
            {typeof message.uploadProgress === "number" &&
              message.status === "sending" && (
                <View style={s.progressPill}>
                  <Text style={s.progressText}>{message.uploadProgress}%</Text>
                </View>
              )}
          </Pressable>
        )}

        {message.video?.url && (
          <AttachmentCard
            icon="videocam"
            title="Video"
            subtitle={formatDuration(message.video.duration || 0)}
            trailingIcon="play-circle"
            accessibilityLabel="Open video message"
            onPress={() => void Linking.openURL(message.video!.url).catch(() => {})}
            isMine={isMine}
            tokens={tokens}
            textColor={textColor}
            subColor={subColor}
            surfaceBg={surfaceBg}
          />
        )}

        {message.audio?.url && (
          <AttachmentCard
            icon="mic"
            title="Voice message"
            subtitle={formatDuration(message.audio.duration || 0)}
            trailingIcon="play"
            accessibilityLabel="Play voice message"
            onPress={() => void Linking.openURL(message.audio!.url).catch(() => {})}
            isMine={isMine}
            tokens={tokens}
            textColor={textColor}
            subColor={subColor}
            surfaceBg={surfaceBg}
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
          <AttachmentCard
            icon="location"
            title={message.location.isLive ? "Live Location" : "Shared Location"}
            subtitle={`${message.location.lat.toFixed(4)}, ${message.location.lng.toFixed(4)}`}
            trailingIcon="open-outline"
            accessibilityLabel="Open shared location in maps"
            onPress={() => {
              const { lat, lng } = message.location!;
              void Linking.openURL(`https://maps.google.com/?q=${lat},${lng}`).catch(() => {});
            }}
            isMine={isMine}
            tokens={tokens}
            textColor={textColor}
            subColor={subColor}
            surfaceBg={surfaceBg}
          />
        )}

        {message.sticker?.url && (
          <Image
            source={{ uri: message.sticker.url }}
            style={s.stickerImg}
            contentFit="contain"
          />
        )}

        {message.gift?.name && (
          <View style={[s.giftCard, { backgroundColor: surfaceBg }]}>
            <View
              style={[
                s.giftEmojiWrap,
                {
                  backgroundColor: isMine
                    ? alpha(tokens.onPrimary, 0.18)
                    : alpha(tokens.primary, 0.16),
                },
              ]}
            >
              <Text style={{ fontSize: 22 }}>{message.gift.icon || "🎁"}</Text>
            </View>
            <View style={s.mediaTextCol}>
              <Text style={[s.mediaCardTitle, { color: textColor }]} numberOfLines={1}>
                {message.gift.name}
              </Text>
              {!!message.gift.message && (
                <Text style={[s.mediaCardSub, { color: subColor }]} numberOfLines={2}>
                  {message.gift.message}
                </Text>
              )}
            </View>
          </View>
        )}

        {!!message.text && !message.poll?.question && (
          <HighlightedText
            text={message.text}
            query={searchQuery}
            textColor={textColor}
            highlightBg={tokens.highlightBg}
          />
        )}

        {message.storyReply && (
          <View style={[s.linkPreview, { backgroundColor: surfaceBg }]}>
            <Text style={[s.linkTitle, { color: textColor }]} numberOfLines={1}>
              Replied to story
            </Text>
            {!!(
              message.storyReply.storyCaption || message.storyReply.storyTextContent
            ) && (
              <Text style={[s.linkDesc, { color: subColor }]} numberOfLines={2}>
                {message.storyReply.storyCaption ||
                  message.storyReply.storyTextContent}
              </Text>
            )}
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
          !message.gift?.name &&
          !message.storyReply && (
            <Text style={[s.deletedText, { color: subColor }]}>
              {message.messageType
                ? `[${message.messageType} message]`
                : "Message content unavailable"}
            </Text>
          )}

        {message.linkPreview?.url && (
          <Pressable
            onPress={() =>
              void Linking.openURL(message.linkPreview!.url).catch(() => {})
            }
            accessibilityRole="link"
            style={[s.linkPreview, { backgroundColor: surfaceBg }]}
          >
            <Text style={[s.linkTitle, { color: textColor }]} numberOfLines={2}>
              {message.linkPreview.title || message.linkPreview.url}
            </Text>
            {!!message.linkPreview.description && (
              <Text style={[s.linkDesc, { color: subColor }]} numberOfLines={2}>
                {message.linkPreview.description}
              </Text>
            )}
          </Pressable>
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

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      overshootLeft={false}
      overshootRight={false}
      leftThreshold={40}
      renderLeftActions={!message.isDeleted ? renderReplyAction : undefined}
      onSwipeableOpen={handleSwipeOpen}
    >
      <View
        style={[
          s.row,
          isMine ? s.rowRight : s.rowLeft,
          { marginTop: groupedTop ? 2 : 8 },
          isHighlighted && {
            backgroundColor: alpha(tokens.primary, 0.12),
            borderRadius: 12,
          },
        ]}
      >
        <View style={[s.bubbleCol, isMine ? s.colRight : s.colLeft]}>
          <Pressable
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
                borderWidth: isMine ? StyleSheet.hairlineWidth : 1,
                borderColor: bubbleBorder,
              },
              cornerRadii,
              tokens.elevationSm,
              pressed && { opacity: 0.92 },
            ]}
          >
            {renderContent()}

            <View style={s.metaRow}>
              {message.isPinned && !message.isDeleted && (
                <Ionicons name="pin" size={11} color={subColor} />
              )}
              {message.isStarred && !message.isDeleted && (
                <Ionicons name="star" size={11} color="#F59E0B" />
              )}
              {message.isEdited && !message.isDeleted && (
                <Text style={[s.metaLabel, { color: subColor }]}>Edited</Text>
              )}
              <Text style={[s.metaLabel, { color: subColor }]}>
                {formatMessageTime(message.createdAt)}
              </Text>
              {isMine && (
                <MessageStatusTicks
                  status={message.status}
                  tokens={tokens}
                  onRetry={
                    message.clientId
                      ? () => onRetrySend(message.clientId!)
                      : undefined
                  }
                />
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
    </ReanimatedSwipeable>
  );
});

const s = StyleSheet.create({
  row: {
    flexDirection: "row",
    paddingHorizontal: 12,
    paddingVertical: 1,
  },
  rowRight: {
    justifyContent: "flex-end",
  },
  rowLeft: {
    justifyContent: "flex-start",
  },
  bubbleCol: {
    maxWidth: "81%",
  },
  colRight: {
    alignItems: "flex-end",
  },
  colLeft: {
    alignItems: "flex-start",
  },
  bubble: {
    paddingHorizontal: 13,
    paddingTop: 9,
    paddingBottom: 7,
    minWidth: 78,
  },
  systemWrap: {
    alignItems: "center",
    marginVertical: 8,
    paddingHorizontal: 20,
  },
  systemPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  systemText: {
    fontFamily: secondaryFonts.medium,
    fontSize: 11.5,
    textAlign: "center",
    includeFontPadding: false,
  },
  bodyText: {
    fontFamily: fonts.regular,
    fontSize: 14.5,
    lineHeight: 20.5,
    includeFontPadding: false,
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
  tagRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 4,
  },
  tagText: {
    fontFamily: secondaryFonts.medium,
    fontSize: 11,
    fontStyle: "italic",
    includeFontPadding: false,
  },
  replyQuote: {
    borderLeftWidth: 3,
    borderRadius: 10,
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
    borderRadius: 12,
  },
  gifBadge: {
    position: "absolute",
    left: 8,
    top: 8,
    backgroundColor: "rgba(0,0,0,0.68)",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  progressPill: {
    position: "absolute",
    right: 8,
    bottom: 8,
    backgroundColor: "rgba(0,0,0,0.65)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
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
    borderRadius: 12,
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
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  giftCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 12,
    marginBottom: 6,
    minWidth: 185,
    maxWidth: "100%",
  },
  giftEmojiWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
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
    borderRadius: 12,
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
    borderRadius: 10,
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
  swipeAction: {
    width: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  swipeIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
});
