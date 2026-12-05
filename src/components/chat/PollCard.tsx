import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { memo, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import type { PollData, PollOption } from "../../lib/api/messages.api";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import type { ChatTokens } from "./chatTokens";

type Props = {
  poll: PollData;
  isMine: boolean;
  currentUserId: string | null;
  isGroupAdminOrOwner?: boolean;
  tokens: ChatTokens;
  onVote: (optionIds: string[]) => void;
  onClosePoll?: () => void;
  onViewVoters?: () => void;
};

export const PollCard = memo(function PollCard({
  poll,
  isMine,
  currentUserId,
  isGroupAdminOrOwner = false,
  tokens,
  onVote,
  onClosePoll,
  onViewVoters,
}: Props) {
  const [closing, setClosing] = useState(false);

  const isClosed = Boolean(
    poll.isClosed ||
      poll.isEnded ||
      (poll.expiresAt && new Date(poll.expiresAt).getTime() <= Date.now()),
  );
  const canClose =
    !isClosed &&
    Boolean(onClosePoll) &&
    (isGroupAdminOrOwner ||
      Boolean(
        currentUserId && String(poll.createdBy || "") === String(currentUserId),
      ));

  const fg = isMine ? tokens.bubbleOutText : tokens.bubbleInText;
  const subFg = isMine ? tokens.bubbleOutSubtext : tokens.bubbleInSubtext;
  const barTrack = isMine ? alpha(tokens.onPrimary, 0.16) : tokens.inputBg;
  const barFill = isMine
    ? alpha(tokens.onPrimary, 0.34)
    : alpha(tokens.primary, tokens.isDark ? 0.35 : 0.2);

  const selectedIds = poll.options
    .filter((o) => {
      if (o.hasVoted) return true;
      return Boolean(
        currentUserId &&
          Array.isArray(o.votes) &&
          o.votes.some((v) => String(v) === String(currentUserId)),
      );
    })
    .map((o) => String(o._id || o.id || o.text));

  const alreadyVoted = selectedIds.length > 0;
  const canVote = !isClosed && (poll.canChangeVote !== false || !alreadyVoted);

  const handleTapOption = (opt: PollOption) => {
    if (!canVote) return;
    void Haptics.selectionAsync().catch(() => {});
    const optId = String(opt._id || opt.id || opt.text);
    if (poll.allowMultipleAnswers) {
      const next = selectedIds.includes(optId)
        ? selectedIds.filter((x) => x !== optId)
        : [...selectedIds, optId];
      onVote(next);
    } else {
      const next = selectedIds.includes(optId) ? [] : [optId];
      onVote(next);
    }
  };

  const confirmClose = () => {
    if (!onClosePoll || closing) return;
    Alert.alert(
      "End poll",
      "No more votes will be accepted once this poll is closed.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Close poll",
          style: "destructive",
          onPress: () => {
            setClosing(true);
            Promise.resolve(onClosePoll()).finally(() => setClosing(false));
          },
        },
      ],
    );
  };

  return (
    <View style={s.card}>
      <View style={s.header}>
        <Ionicons
          name="stats-chart"
          size={15}
          color={isMine ? tokens.onPrimary : tokens.primary}
        />
        <SairaText style={[s.question, { color: fg }]}>{poll.question}</SairaText>
      </View>

      <SairaText style={[s.metaText, { color: subFg }]}>
        {poll.allowMultipleAnswers ? "Select one or more" : "Select one"}
        {poll.isAnonymous ? " · Anonymous" : ""}
        {isClosed ? " · Ended" : ""}
      </SairaText>

      <View style={s.optionsWrap}>
        {poll.options.map((opt) => {
          const optId = String(opt._id || opt.id || opt.text);
          const voted = selectedIds.includes(optId);
          const totalDenom = poll.allowMultipleAnswers
            ? poll.totalVoters || poll.totalVotes
            : poll.totalVotes;
          const pct =
            typeof opt.percentage === "number"
              ? opt.percentage
              : totalDenom > 0
                ? Math.round(((opt.voteCount || 0) / totalDenom) * 100)
                : 0;

          return (
            <Pressable
              key={optId}
              disabled={!canVote}
              onPress={() => handleTapOption(opt)}
              accessibilityRole="button"
              accessibilityState={{ selected: voted, disabled: !canVote }}
              accessibilityLabel={`${opt.text}, ${opt.voteCount} votes, ${pct}%`}
              style={({ pressed }) => [
                s.optionBtn,
                {
                  backgroundColor: barTrack,
                  borderColor: voted
                    ? isMine
                      ? tokens.onPrimary
                      : tokens.primary
                    : "transparent",
                },
                pressed && canVote && { opacity: 0.85 },
              ]}
            >
              <View
                style={[
                  s.fillBar,
                  {
                    width: `${Math.max(0, Math.min(100, pct))}%`,
                    backgroundColor: barFill,
                  },
                ]}
              />
              <View style={s.optionContent}>
                <Ionicons
                  name={
                    voted
                      ? poll.allowMultipleAnswers
                        ? "checkbox"
                        : "checkmark-circle"
                      : poll.allowMultipleAnswers
                        ? "square-outline"
                        : "ellipse-outline"
                  }
                  size={18}
                  color={
                    voted
                      ? isMine
                        ? tokens.onPrimary
                        : tokens.primary
                      : subFg
                  }
                />
                <SairaText style={[s.optionText, { color: fg }]} numberOfLines={2}>
                  {opt.text}
                </SairaText>
                <SairaText style={[s.optionPct, { color: subFg }]}>
                  {opt.voteCount || 0} ({pct}%)
                </SairaText>
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={s.footer}>
        <SairaText style={[s.footerVotes, { color: subFg }]}>
          {poll.totalVotes || 0} {poll.totalVotes === 1 ? "vote" : "votes"}
        </SairaText>
        <View style={s.footerActions}>
          {!poll.isAnonymous && onViewVoters && (
            <Pressable
              onPress={onViewVoters}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="View poll voters"
              style={s.footerBtn}
            >
              <SairaText
                style={[
                  s.footerLink,
                  { color: isMine ? tokens.onPrimary : tokens.primary },
                ]}
              >
                View votes
              </SairaText>
            </Pressable>
          )}
          {canClose && (
            <Pressable
              onPress={confirmClose}
              disabled={closing}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close poll"
              style={s.footerBtn}
            >
              <SairaText
                style={[
                  s.footerLink,
                  { color: isMine ? tokens.onPrimary : tokens.danger },
                ]}
              >
                {closing ? "Closing..." : "End poll"}
              </SairaText>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
});

const s = StyleSheet.create({
  card: {
    minWidth: 230,
    gap: 8,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  question: {
    flex: 1,
    fontFamily: fonts.semiBold,
    fontSize: 14,
    lineHeight: 20,
    includeFontPadding: false,
  },
  metaText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11,
    includeFontPadding: false,
  },
  optionsWrap: {
    gap: 6,
  },
  optionBtn: {
    minHeight: 42,
    borderRadius: RADIUS.global,
    overflow: "hidden",
    justifyContent: "center",
    borderWidth: 1.5,
  },
  fillBar: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
  },
  optionContent: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  optionText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    includeFontPadding: false,
  },
  optionPct: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  footerVotes: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11,
    includeFontPadding: false,
  },
  footerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  footerBtn: {
    minHeight: 28,
    justifyContent: "center",
  },
  footerLink: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
});
