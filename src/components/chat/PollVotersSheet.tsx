import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Avatar, BottomSheet } from "../ui";
import { type PollData, messagesApi } from "../../lib/api/messages.api";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";
import { fonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

type Props = {
  visible: boolean;
  messageId: string | null;
  onClose: () => void;
};

export function PollVotersSheet({ visible, messageId, onClose }: Props) {
  const tokens = useChatTokens();
  const [poll, setPoll] = useState<PollData | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !messageId) return;
    setLoading(true);
    messagesApi
      .getPollDetails(messageId)
      .then((res) => setPoll(res.poll))
      .catch(() => setPoll(null))
      .finally(() => setLoading(false));
  }, [visible, messageId]);

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={[s.title, { color: tokens.text }]}>
        {poll?.question || "Poll Votes"}
      </Text>
      {loading ? (
        <View style={s.center}>
          <ActivityIndicator color={tokens.primary} />
        </View>
      ) : !poll ? (
        <Text style={[s.empty, { color: tokens.muted }]}>
          Unable to load poll votes.
        </Text>
      ) : poll.isAnonymous ? (
        <Text style={[s.empty, { color: tokens.muted }]}>
          This poll is anonymous. Individual voters are hidden.
        </Text>
      ) : (
        <ScrollView style={{ maxHeight: 360 }}>
          {poll.options.map((opt) => (
            <View
              key={String(opt._id || opt.id || opt.text)}
              style={[s.optSection, { borderBottomColor: tokens.border }]}
            >
              <View style={s.optHeader}>
                <Text style={[s.optTitle, { color: tokens.text }]}>
                  {opt.text}
                </Text>
                <Text style={[s.optCount, { color: tokens.primary }]}>
                  {opt.voteCount}
                </Text>
              </View>
              {!opt.voters || opt.voters.length === 0 ? (
                <Text style={[s.noVotes, { color: tokens.muted }]}>No votes</Text>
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
                      <Text style={[s.voterName, { color: tokens.textSecondary }]}>
                        {name}
                      </Text>
                    </View>
                  );
                })
              )}
            </View>
          ))}
        </ScrollView>
      )}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  title: { fontFamily: fonts.bold, fontSize: 17, marginBottom: 10 },
  center: { paddingVertical: 28, alignItems: "center" },
  empty: { fontFamily: fonts.regular, fontSize: 13.5, paddingVertical: 16 },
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
  noVotes: { fontFamily: fonts.regular, fontSize: 12 },
  voterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  voterName: { fontFamily: fonts.medium, fontSize: 13 },
});
