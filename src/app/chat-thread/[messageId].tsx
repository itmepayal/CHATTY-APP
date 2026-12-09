import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EmptyState, HeaderButton, PrimaryButton, Screen } from "../../components/ui";
import { chatLockManager, useChatLock } from "../../lib/messages/chatLockManager";
import { useScreenPrivacyProtection } from "../../lib/security/screenPrivacy";
import { Composer } from "../../components/chat/Composer";
import { MessageBubble } from "../../components/chat/MessageBubble";
import { useChatTokens } from "../../components/chat/chatTokens";
import { useThread } from "../../hooks/useMessages";
import { useToast } from "../../hooks/useToast";
import { type MessageView, messagesApi } from "../../lib/api/messages.api";
import { type ChatMessage, messagesStore } from "../../lib/messages/messagesStore";
import { fonts, secondaryFonts } from "../../theme/themes";

const NOOP = () => {};

export default function ChatThreadScreen() {
  const { messageId, chatId } = useLocalSearchParams<{
    messageId: string;
    chatId?: string;
  }>();
  const mid = String(messageId || "");
  const cid = String(chatId || "");
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const toast = useToast();
  const { activeThread, openThread, closeThread, sendReply } = useThread();
  const currentUserId = messagesStore.getState().activeUserId;
  const { unlockedInSession } = useChatLock();
  const threadLocked = Boolean(
    cid && !unlockedInSession[cid] && chatLockManager.isChatLocked(cid),
  );
  useScreenPrivacyProtection(chatLockManager.isChatLockConfigured(cid), `thread-${cid}`);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedMessageIds, setExpandedMessageIds] = useState<ReadonlySet<string>>(() => new Set());
  const toggleExpandedMessage = useCallback((id: string) => {
    setExpandedMessageIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    if (!mid || threadLocked) return;
    setLoadError(null);
    const localList = cid ? messagesStore.getState().conversations[cid] || [] : [];
    const existing = localList.find((m) => String(m.id) === mid) || {
      id: mid,
      senderId: "",
      receiverId: cid,
      text: "",
      encrypted: false,
      iv: null,
      keyEnvelopes: [],
      image: null,
      file: null,
      audio: null,
      video: null,
      location: null,
      reactions: [],
      parentMessageId: null,
      threadReplyCount: 0,
      threadLastReplyAt: null,
      threadParticipants: [],
      poll: null,
      gift: null,
      messageType: "text" as const,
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
      status: "sent" as const,
      createdAt: null,
    };
    try {
      await openThread(cid, {
        ...(existing as unknown as MessageView),
        status: existing.status === "failed" || existing.status === "sending" ? "sent" : existing.status,
      });
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load thread.");
    }
  }, [mid, cid, openThread]);

  useEffect(() => {
    void load();
    return () => {
      closeThread();
    };
  }, [load, closeThread]);

  const handleSendReply = useCallback(
    async (text: string) => {
      if (!mid) return;
      try {
        await sendReply(mid, { text });
      } catch (err: any) {
        toast.error(err?.message || "Failed to send reply");
      }
    },
    [mid, sendReply, toast],
  );

  const handleToggleReaction = useCallback(
    async (replyId: string, emoji: string) => {
      try {
        await messagesApi.toggleReaction(replyId, { emoji });
      } catch (err: any) {
        toast.error(err?.message || "Failed to react");
      }
    },
    [toast],
  );

  const replies: ChatMessage[] = activeThread?.replies || [];
  const parent = activeThread?.parentMessage;

  if (threadLocked) {
    return (
      <Screen>
        <View
          style={[
            s.header,
            {
              backgroundColor: tokens.card,
              borderBottomColor: tokens.border,
            },
          ]}
        >
          <HeaderButton
            icon="chevron-back"
            label="Back"
            onPress={() => router.back()}
          />
          <View style={s.headerBody}>
            <SairaText style={[s.headerTitle, { color: tokens.text }]}>Locked Thread</SairaText>
          </View>
          <View style={{ width: 40 }} />
        </View>
        <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 24 }}>
          <EmptyState
            icon="lock-closed"
            title="Conversation is Locked"
            subtitle="Enter your PIN to view thread messages."
            action={
              <PrimaryButton
                label="Unlock Conversation"
                icon="lock-open-outline"
                onPress={() => chatLockManager.openUnlockModal(cid)}
              />
            }
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View
        style={[
          s.header,
          {
            backgroundColor: tokens.card,
            borderBottomColor: tokens.border,
          },
        ]}
      >
        <HeaderButton
          icon="chevron-back"
          label="Back"
          onPress={() => router.back()}
        />
        <View style={s.headerBody}>
          <SairaText style={[s.headerTitle, { color: tokens.text }]}>Thread</SairaText>
          <SairaText style={[s.headerSub, { color: tokens.muted }]}>
            {activeThread?.totalReplies ?? replies.length}{" "}
            {(activeThread?.totalReplies ?? replies.length) === 1 ? "reply" : "replies"}
          </SairaText>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
      >
        {parent && (
          <View
            style={[
              s.parentCard,
              {
                backgroundColor: tokens.surface,
                borderBottomColor: tokens.border,
              },
            ]}
          >
            <View
              style={[s.parentAccent, { backgroundColor: tokens.primary }]}
            />
            <View style={s.parentContent}>
              <View style={s.parentRow}>
                <Ionicons name="chatbox-ellipses-outline" size={16} color={tokens.primary} />
                <SairaText style={[s.parentLabel, { color: tokens.primary }]}>
                  Original Message
                </SairaText>
              </View>
              <SairaText style={[s.parentText, { color: tokens.text }]} numberOfLines={3}>
                {parent.text || "Attachment"}
              </SairaText>
            </View>
          </View>
        )}

        {activeThread?.loading ? (
          <View style={s.center}>
            <ActivityIndicator color={tokens.primary} />
          </View>
        ) : loadError ? (
          <View style={s.center}>
            <EmptyState
              icon="alert-circle-outline"
              title="Couldn't load thread"
              subtitle={loadError}
              action={
                <PrimaryButton
                  label="Retry"
                  icon="refresh"
                  onPress={() => void load()}
                />
              }
            />
          </View>
        ) : (
          <FlatList
            data={replies}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={s.list}
            renderItem={({ item }) => (
              <MessageBubble
                message={item}
                isMine={Boolean(
                  currentUserId && String(item.senderId) === String(currentUserId),
                )}
                currentUserId={currentUserId}
                groupedTop={false}
                groupedBottom={false}
                tokens={tokens}
                onReplySwipe={NOOP}
                onLongPress={NOOP}
                onPressReplyQuote={NOOP}
                onOpenThread={NOOP}
                onToggleReaction={(id, emoji) => void handleToggleReaction(id, emoji)}
                onOpenReactionDetails={NOOP}
                onVotePoll={NOOP}
                onClosePoll={NOOP}
                onOpenPollVoters={NOOP}
                onOpenViewOnce={NOOP}
                onOpenImagePreview={NOOP}
                onRetrySend={NOOP}
                onRetryDecrypt={
                  cid
                    ? (replyId) => void messagesStore.retryDecrypt(cid, replyId)
                    : undefined
                }
                onLinkOrRestoreKeys={() =>
                  router.push("/settings/security" as never)
                }
                expandedMessageIds={expandedMessageIds}
                onToggleExpandedMessage={toggleExpandedMessage}
              />
            )}
            ListEmptyComponent={
              <EmptyState
                icon="chatbubbles-outline"
                title="No replies yet"
                subtitle="Reply below to start this message thread."
              />
            }
          />
        )}

        <Composer
          replyingTo={null}
          editingMessage={null}
          bottomInset={insets.bottom}
          onClearReply={NOOP}
          onCancelEdit={NOOP}
          onOpenAttachments={() => toast.info("Text replies only in thread view.")}
          onOpenScheduledList={NOOP}
          onSendText={(t) => void handleSendReply(t)}
          onLongPressSchedule={NOOP}
          onSaveEdit={NOOP}
        />
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    height: 56,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBody: {
    flex: 1,
    marginLeft: 8,
  },
  headerTitle: {
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  headerSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
  },
  parentCard: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  parentAccent: {
    width: 3,
    borderRadius: RADIUS.full,
  },
  parentContent: {
    flex: 1,
    gap: 4,
  },
  parentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  parentLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
  },
  parentText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  list: {
    paddingVertical: 12,
    flexGrow: 1,
  },
});
