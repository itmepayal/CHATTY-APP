import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar, BottomSheet } from "../ui";
import { groupsApi } from "../../lib/api/groups.api";
import { type PollData, messagesApi } from "../../lib/api/messages.api";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts} from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

type Props = {
  visible: boolean;
  messageId: string | null;
  groupId?: string | null;
  onClose: () => void;
};

export function PollVotersSheet({ visible, messageId, groupId, onClose }: Props) {
  const tokens = useChatTokens();
  const [poll, setPoll] = useState<PollData | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    if (!messageId) return;
    setLoading(true);
    const req = groupId
      ? groupsApi.getGroupPollDetails(groupId, messageId)
      : messagesApi.getPollDetails(messageId);
    req
      .then((res) => setPoll(res.poll))
      .catch(() => setPoll(null))
      .finally(() => setLoading(false));
  }, [groupId, messageId]);

  useEffect(() => {
    if (!visible || !messageId) return;
    load();
  }, [visible, messageId, load]);

  const isClosed = Boolean(
    poll?.isClosed ||
      poll?.isEnded ||
      (poll?.expiresAt && new Date(poll.expiresAt).getTime() <= Date.now()),
  );

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <View style={s.headerRow}>
        <View style={{ flex: 1 }}>
          <SairaText style={[s.title, { color: tokens.text }]}>
            {poll?.question || "Poll Details"}
          </SairaText>
          {poll && (
            <View style={s.metaRow}>
              <View
                style={[
                  s.statusPill,
                  {
                    backgroundColor: isClosed
                      ? tokens.inputBg
                      : alpha(tokens.primary, 0.14),
                  },
                ]}
              >
                <SairaText
                  style={[
                    s.statusText,
                    { color: isClosed ? tokens.muted : tokens.primary },
                  ]}
                >
                  {isClosed ? "Closed" : "Active"}
                </SairaText>
              </View>
              <SairaText style={[s.metaText, { color: tokens.muted }]}>
                {poll.totalVotes || 0} {poll.totalVotes === 1 ? "vote" : "votes"}
                {poll.isAnonymous ? " · Anonymous" : ""}
              </SairaText>
            </View>
          )}
        </View>
        <Pressable
          onPress={load}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Refresh poll details"
          style={s.refreshBtn}
        >
          <Ionicons name="refresh" size={18} color={tokens.primary} />
        </Pressable>
      </View>
      {loading ? (
        <View style={s.center}>
          <ActivityIndicator color={tokens.primary} />
        </View>
      ) : !poll ? (
        <SairaText style={[s.empty, { color: tokens.muted }]}>
          Unable to load poll details.
        </SairaText>
      ) : poll.isAnonymous ? (
        <View>
          <SairaText style={[s.empty, { color: tokens.muted }]}>
            This poll is anonymous. Individual voters are hidden.
          </SairaText>
          <ScrollView style={{ maxHeight: 280 }}>
            {poll.options.map((opt) => {
              const pct =
                typeof opt.percentage === "number"
                  ? opt.percentage
                  : poll.totalVotes > 0
                    ? Math.round(((opt.voteCount || 0) / poll.totalVotes) * 100)
                    : 0;
              return (
                <View
                  key={String(opt._id || opt.id || opt.text)}
                  style={[s.optSection, { borderBottomColor: tokens.border }]}
                >
                  <View style={s.optHeader}>
                    <SairaText style={[s.optTitle, { color: tokens.text }]}>
                      {opt.text}
                    </SairaText>
                    <SairaText style={[s.optCount, { color: tokens.primary }]}>
                      {opt.voteCount} ({pct}%)
                    </SairaText>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </View>
      ) : (
        <ScrollView style={{ maxHeight: 360 }}>
          {poll.options.map((opt) => {
            const pct =
              typeof opt.percentage === "number"
                ? opt.percentage
                : poll.totalVotes > 0
                  ? Math.round(((opt.voteCount || 0) / poll.totalVotes) * 100)
                  : 0;
            return (
            <View
              key={String(opt._id || opt.id || opt.text)}
              style={[s.optSection, { borderBottomColor: tokens.border }]}
            >
              <View style={s.optHeader}>
                <SairaText style={[s.optTitle, { color: tokens.text }]}>
                  {opt.text}
                </SairaText>
                <SairaText style={[s.optCount, { color: tokens.primary }]}>
                  {opt.voteCount} ({pct}%)
                </SairaText>
              </View>
              {!opt.voters || opt.voters.length === 0 ? (
                <SairaText style={[s.noVotes, { color: tokens.muted }]}>No votes</SairaText>
              ) : (
                opt.voters.map((v) => {
                  const name = v.fullName || v.username || "User";
                  return (
                    <View key={v.id} style={s.voterRow}>
                      <Avatar
                        name={name}
                        uri={v.avatar || null}
                        tint={getAvatarTint(v.id)}
                        size={30}
                      />
                      <SairaText style={[s.voterName, { color: tokens.textSecondary }]}>
                        {name}
                      </SairaText>
                    </View>
                  );
                })
              )}
            </View>
          );
          })}
        </ScrollView>
      )}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 10,
  },
  title: { fontFamily: fonts.bold, fontSize: 17 },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  statusText: { fontFamily: fonts.semiBold, fontSize: 11 },
  metaText: { fontFamily: secondaryFonts.regular, fontSize: 12 },
  refreshBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  center: { paddingVertical: 28, alignItems: "center" },
  empty: { fontFamily: secondaryFonts.regular, fontSize: 13.5, paddingVertical: 16 },
  optSection: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  optHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  optTitle: { fontFamily: fonts.semiBold, fontSize: 14, flex: 1 },
  optCount: { fontFamily: fonts.bold, fontSize: 13 },
  noVotes: { fontFamily: secondaryFonts.regular, fontSize: 12 },
  voterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  voterName: { fontFamily: fonts.medium, fontSize: 13 },
});
