import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ActionSheet, SheetAction } from "../ui";
import { EDIT_WINDOW_MS } from "../../lib/api/messages.api";
import type { GroupChatMessage } from "../../lib/groups/groupsStore";
import type { ChatMessage } from "../../lib/messages/messagesStore";
import { QUICK_REACTION_EMOJIS, useChatTokens } from "./chatTokens";

type Props = {
  visible: boolean;
  message: ChatMessage | GroupChatMessage | null;
  currentUserId: string | null;
  canPin?: boolean;
  canDeleteForEveryone?: boolean;
  onClose: () => void;
  onReact: (emoji: string) => void;
  onMoreReactions: () => void;
  onViewReactions?: () => void;
  onReply: () => void;
  onOpenThread: () => void;
  onTranslate?: () => void;
  onCopy: () => void;
  onEdit: () => void;
  onForward?: () => void;
  onTogglePin: () => void;
  onToggleStar?: () => void;
  isSaved?: boolean;
  onSaveMessage?: () => void;
  onDeleteForMe: () => void;
  onDeleteForEveryone: () => void;
  onInfo: () => void;
};

export function MessageActionsSheet({
  visible,
  message,
  currentUserId,
  canPin = true,
  canDeleteForEveryone,
  onClose,
  onReact,
  onMoreReactions,
  onViewReactions,
  onReply,
  onOpenThread,
  onTranslate,
  onCopy,
  onEdit,
  onForward,
  onTogglePin,
  onToggleStar,
  isSaved = false,
  onSaveMessage,
  onDeleteForMe,
  onDeleteForEveryone,
  onInfo,
}: Props) {
  const tokens = useChatTokens();

  if (!message) {
    return (
      <ActionSheet visible={false} onClose={onClose}>
        <View />
      </ActionSheet>
    );
  }

  const isMine = Boolean(
    currentUserId && String(message.senderId) === String(currentUserId),
  );
  const createdMs = message.createdAt
    ? new Date(message.createdAt).getTime()
    : 0;
  const withinEditWindow = createdMs > 0 && Date.now() - createdMs <= EDIT_WINDOW_MS;
  const canEdit =
    isMine &&
    !message.isDeleted &&
    !message.audio?.url &&
    !message.video?.url &&
    !message.poll?.question &&
    withinEditWindow;

  return (
    <ActionSheet visible={visible} onClose={onClose}>
      {!message.isDeleted && (
        <View
          style={[
            s.quickBar,
            {
              backgroundColor: tokens.elevatedBg,
              borderColor: tokens.divider,
            },
          ]}
        >
          {QUICK_REACTION_EMOJIS.map((emoji) => (
            <Pressable
              key={emoji}
              onPress={() => {
                onClose();
                onReact(emoji);
              }}
              accessibilityRole="button"
              accessibilityLabel={`React with ${emoji}`}
              style={({ pressed }) => [
                s.emojiBtn,
                { backgroundColor: tokens.card },
                pressed && { transform: [{ scale: 0.9 }] },
              ]}
            >
              <SairaText style={s.emoji}>{emoji}</SairaText>
            </Pressable>
          ))}
          <Pressable
            onPress={() => {
              onClose();
              onMoreReactions();
            }}
            accessibilityRole="button"
            accessibilityLabel="More reactions"
            style={({ pressed }) => [
              s.emojiBtn,
              { backgroundColor: tokens.card },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Ionicons name="add" size={20} color={tokens.textSecondary} />
          </Pressable>
        </View>
      )}

      {!message.isDeleted && (
        <>
          <SheetAction
            icon="arrow-undo-outline"
            label="Reply"
            onPress={() => {
              onClose();
              onReply();
            }}
          />
          <SheetAction
            icon="chatbubbles-outline"
            label="Reply in thread"
            onPress={() => {
              onClose();
              onOpenThread();
            }}
          />
          {!!message.text && onTranslate && (
            <SheetAction
              icon="language-outline"
              label="Translate"
              onPress={() => {
                onClose();
                onTranslate();
              }}
            />
          )}
          {!!message.text && (
            <SheetAction
              icon="copy-outline"
              label="Copy text"
              onPress={() => {
                onClose();
                onCopy();
              }}
            />
          )}
          {canEdit && (
            <SheetAction
              icon="create-outline"
              label="Edit"
              onPress={() => {
                onClose();
                onEdit();
              }}
            />
          )}
          {onForward && (
            <SheetAction
              icon="arrow-redo-outline"
              label="Forward"
              onPress={() => {
                onClose();
                onForward();
              }}
            />
          )}
          {onToggleStar && (
            <SheetAction
              icon={message.isStarred ? "star" : "star-outline"}
              label={message.isStarred ? "Unstar message" : "Star message"}
              onPress={() => {
                onClose();
                onToggleStar();
              }}
            />
          )}
          {onSaveMessage && (
            <SheetAction
              icon={isSaved ? "bookmark" : "bookmark-outline"}
              label={isSaved ? "Saved · Update" : "Save Message"}
              onPress={() => {
                onClose();
                onSaveMessage();
              }}
            />
          )}
          {canPin && (
            <SheetAction
              icon="pin-outline"
              label={message.isPinned ? "Unpin message" : "Pin message"}
              onPress={() => {
                onClose();
                onTogglePin();
              }}
            />
          )}
          {onViewReactions && message.reactions?.length > 0 && (
            <SheetAction
              icon="happy-outline"
              label="View reactions"
              onPress={() => {
                onClose();
                onViewReactions();
              }}
            />
          )}
        </>
      )}

      <SheetAction
        icon="information-circle-outline"
        label="Info"
        onPress={() => {
          onClose();
          onInfo();
        }}
      />

      <SheetAction
        icon="trash-outline"
        label="Delete for me"
        danger
        onPress={() => {
          onClose();
          onDeleteForMe();
        }}
      />

      {(canDeleteForEveryone ?? isMine) && !message.isDeleted && (
        <SheetAction
          icon="trash"
          label="Delete for everyone"
          danger
          onPress={() => {
            onClose();
            onDeleteForEveryone();
          }}
        />
      )}
    </ActionSheet>
  );
}

const s = StyleSheet.create({
  quickBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
    gap: 6,
  },
  emojiBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  emoji: {
    fontSize: 21,
  },
});
