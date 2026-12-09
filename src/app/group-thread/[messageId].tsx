import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EmptyState, HeaderButton, PrimaryButton, Screen } from "../../components/ui";
import { chatLockManager, useChatLock } from "../../lib/messages/chatLockManager";
import { useScreenPrivacyProtection } from "../../lib/security/screenPrivacy";
import { Composer } from "../../components/chat/Composer";
import { MessageBubble } from "../../components/chat/MessageBubble";
import { ReactionDetailsSheet } from "../../components/chat/ReactionDetailsSheet";
import { useChatTokens } from "../../components/chat/chatTokens";
import { useGroupThread, useGroupsStore } from "../../hooks/useGroups";
import { useToast } from "../../hooks/useToast";
import type { GroupMessageView } from "../../lib/api/groups.api";
import { type GroupChatMessage, groupsStore } from "../../lib/groups/groupsStore";
import { fonts, secondaryFonts } from "../../theme/themes";

const NOOP = () => {};

export default function GroupThreadScreen() {
  const { messageId, groupId } = useLocalSearchParams<{
    messageId: string;
    groupId?: string;
  }>();
  const mid = decodeURIComponent(String(messageId || ""));
  const gid = decodeURIComponent(String(groupId || ""));
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const toast = useToast();
  const groupsState = useGroupsStore();
  const { activeThread, openThread, loadMoreReplies, closeThread, sendReply } =
    useGroupThread();
  const currentUserId = groupsState.activeUserId;
  const { unlockedInSession } = useChatLock();
  const threadLocked = Boolean(
    gid && !unlockedInSession[gid] && chatLockManager.isChatLocked(gid),
  );
  useScreenPrivacyProtection(chatLockManager.isChatLockConfigured(gid), `gthread-${gid}`);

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
  const [reactionDetailsId, setReactionDetailsId] = useState<string | null>(
    null,
  );

  const group = useMemo(
    () => groupsState.groups.find((g) => String(g.id) === gid) ?? null,
    [groupsState.groups, gid],
  );

  const resolveSenderName = useCallback(
    (msg: GroupChatMessage): string => {
      if (currentUserId && String(msg.senderId) === String(currentUserId)) {
        return "You";
      }
      if (msg.sender?.fullName) return msg.sender.fullName;
      if (msg.sender?.username) return msg.sender.username;
      const member = (group?.members || []).find(
        (m) => String(m.userId) === String(msg.senderId),
      );
      return member?.fullName || member?.username || "Member";
    },
    [currentUserId, group?.members],
  );

  const load = useCallback(async () => {
    if (!mid || !gid || threadLocked) return;
    setLoadError(null);
    const localList = groupsState.messagesByGroup[gid] || [];
    const existing =
      localList.find((m) => String(m.id) === mid) ||
      ({
        id: mid,
        groupId: gid,
        senderId: "",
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
        status: "sent",
        createdAt: null,
      } as GroupChatMessage);

    try {
      await openThread(gid, existing as unknown as GroupMessageView);
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load group thread.");
    }
  }, [mid, gid, openThread]);

  useEffect(() => {
    void load();
    return () => {
      closeThread();
    };
  }, [load, closeThread]);

  const handleSendReply = useCallback(
    async (text: string) => {
      if (!mid || !gid) return;
      try {
        await sendReply(gid, mid, { text });
      } catch (err: any) {
        toast.error(err?.message || "Failed to send reply");
      }
    },
    [gid, mid, sendReply, toast],
  );

  const handleToggleReaction = useCallback(
    async (replyId: string, emoji: string) => {
      if (!gid) return;
      try {
        await groupsStore.toggleReaction(gid, replyId, emoji);
      } catch (err: any) {
        toast.error(err?.message || "Failed to react");
      }
    },
    [gid, toast],
  );

  const replies: GroupChatMessage[] = activeThread?.replies || [];
  const parent = activeThread?.parentMessage;
  const hasMorePages = Boolean(
    activeThread && activeThread.page < activeThread.totalPages,
  );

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
            title="Group is Locked"
            subtitle="Enter your PIN to view group thread replies."
            action={
              <PrimaryButton
                label="Unlock Group"
                icon="lock-open-outline"
                onPress={() => chatLockManager.openUnlockModal(gid)}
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
          <SairaText style={[s.headerTitle, { color: tokens.text }]}>
            Group Thread
          </SairaText>
          <SairaText style={[s.headerSub, { color: tokens.muted }]}>
            {activeThread?.totalReplies ?? replies.length}{" "}
            {(activeThread?.totalReplies ?? replies.length) === 1
              ? "reply"
              : "replies"}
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
                <Ionicons
                  name="chatbox-ellipses-outline"
                  size={16}
                  color={tokens.primary}
                />
                <SairaText style={[s.parentLabel, { color: tokens.primary }]}>
                  {resolveSenderName(parent)}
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
            renderItem={({ item }) => {
              const isMine = Boolean(
                currentUserId &&
                  String(item.senderId) === String(currentUserId),
              );
              return (
                <MessageBubble<GroupChatMessage>
                  message={item}
                  isMine={isMine}
                  currentUserId={currentUserId}
                  senderName={isMine ? undefined : resolveSenderName(item)}
                  isGroup
                  groupedTop={false}
                  groupedBottom={false}
                  tokens={tokens}
                  onReplySwipe={NOOP}
                  onLongPress={NOOP}
                  onPressReplyQuote={NOOP}
                  onOpenThread={NOOP}
                  onToggleReaction={(id, emoji) =>
                    void handleToggleReaction(id, emoji)
                  }
                  onOpenReactionDetails={(msg) => setReactionDetailsId(msg.id)}
                  onVotePoll={NOOP}
                  onClosePoll={NOOP}
                  onOpenPollVoters={NOOP}
                  onOpenViewOnce={NOOP}
                  onOpenImagePreview={NOOP}
                  onRetrySend={NOOP}
                  onRetryDecrypt={
                    gid
                      ? () => void groupsStore.redecryptGroup(gid)
                      : undefined
                  }
                  onLinkOrRestoreKeys={() =>
                    router.push("/settings/security" as never)
                  }
                  expandedMessageIds={expandedMessageIds}
                  onToggleExpandedMessage={toggleExpandedMessage}
                />
              );
            }}
            ListFooterComponent={
              hasMorePages ? (
                <Pressable
                  onPress={() => void loadMoreReplies()}
                  disabled={activeThread?.loadingMore}
                  accessibilityRole="button"
                  style={[
                    s.loadMoreBtn,
                    {
                      backgroundColor: tokens.card,
                      borderColor: tokens.border,
                    },
                  ]}
                >
                  {activeThread?.loadingMore ? (
                    <ActivityIndicator size="small" color={tokens.primary} />
                  ) : (
                    <SairaText style={[s.loadMoreText, { color: tokens.primary }]}>
                      Load more replies
                    </SairaText>
                  )}
                </Pressable>
              ) : undefined
            }
            ListEmptyComponent={
              <EmptyState
                icon="chatbubbles-outline"
                title="No replies yet"
                subtitle="Reply below to start this thread."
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

      <ReactionDetailsSheet
        visible={Boolean(reactionDetailsId)}
        messageId={reactionDetailsId}
        groupId={gid}
        currentUserId={currentUserId}
        onClose={() => setReactionDetailsId(null)}
      />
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
  loadMoreBtn: {
    alignSelf: "center",
    marginVertical: 10,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  loadMoreText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
  },
});
