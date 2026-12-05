import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { memo, useMemo } from "react";
import { I18nManager, Pressable, StyleSheet, View } from "react-native";
import type { MessageReaction } from "../../lib/api/messages.api";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/themes";
import type { ChatTokens } from "./chatTokens";

type Props = {
  reactions: MessageReaction[];
  currentUserId: string | null;
  alignRight: boolean;
  tokens: ChatTokens;
  onToggleEmoji: (emoji: string) => void;
  onOpenDetails: () => void;
};

type GroupedReaction = {
  emoji: string;
  count: number;
  mine: boolean;
};

export const BubbleReactions = memo(function BubbleReactions({
  reactions,
  currentUserId,
  alignRight,
  tokens,
  onToggleEmoji,
  onOpenDetails,
}: Props) {
  const groups = useMemo<GroupedReaction[]>(() => {
    if (!reactions || reactions.length === 0) return [];
    const map = new Map<string, GroupedReaction>();
    for (const r of reactions) {
      const existing = map.get(r.emoji) || {
        emoji: r.emoji,
        count: 0,
        mine: false,
      };
      existing.count += 1;
      if (currentUserId && String(r.userId) === String(currentUserId)) {
        existing.mine = true;
      }
      map.set(r.emoji, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [reactions, currentUserId]);

  if (groups.length === 0) return null;

  return (
    <View
      style={[
        s.row,
        (alignRight !== I18nManager.isRTL) ? s.rowRight : s.rowLeft,
      ]}
    >
      {groups.map((g) => (
        <Pressable
          key={g.emoji}
          onPress={() => onToggleEmoji(g.emoji)}
          onLongPress={onOpenDetails}
          accessibilityRole="button"
          accessibilityLabel={`Reaction ${g.emoji}, count ${g.count}${g.mine ? ", selected" : ""}`}
          accessibilityHint="Tap to toggle reaction or hold to view reactions"
          style={({ pressed }) => [
            s.pill,
            {
              backgroundColor: g.mine
                ? alpha(tokens.primary, tokens.isDark ? 0.28 : 0.16)
                : tokens.card,
              borderColor: g.mine ? tokens.primary : tokens.border,
            },
            pressed && { opacity: 0.75 },
          ]}
        >
          <SairaText style={s.emoji}>{g.emoji}</SairaText>
          {g.count > 1 && (
            <SairaText
              style={[
                s.count,
                { color: g.mine ? tokens.primary : tokens.textSecondary },
              ]}
            >
              {g.count}
            </SairaText>
          )}
        </Pressable>
      ))}
    </View>
  );
});

const s = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    marginTop: 4,
  },
  rowRight: {
    justifyContent: "flex-end",
  },
  rowLeft: {
    justifyContent: "flex-start",
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 26,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    gap: 4,
  },
  emoji: {
    fontSize: 13,
  },
  count: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
});
