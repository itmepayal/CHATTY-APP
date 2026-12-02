import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Avatar, BottomSheet } from "../ui";
import {
  type ReactionDetailsResponse,
  messagesApi,
} from "../../lib/api/messages.api";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

type Props = {
  visible: boolean;
  messageId: string | null;
  onClose: () => void;
};

export function ReactionDetailsSheet({ visible, messageId, onClose }: Props) {
  const tokens = useChatTokens();
  const [data, setData] = useState<ReactionDetailsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedEmoji, setSelectedEmoji] = useState<string>("ALL");

  useEffect(() => {
    if (!visible || !messageId) return;
    setLoading(true);
    setSelectedEmoji("ALL");
    messagesApi
      .getReactionDetails(messageId)
      .then((res) => setData(res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [visible, messageId]);

  const rows = useMemo(() => {
    if (!data?.summary) return [];
    if (selectedEmoji === "ALL") {
      return data.summary.flatMap((group) =>
        group.users.map((u) => ({ emoji: group.emoji, user: u })),
      );
    }
    const found = data.summary.find((g) => g.emoji === selectedEmoji);
    return found ? found.users.map((u) => ({ emoji: found.emoji, user: u })) : [];
  }, [data, selectedEmoji]);

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={[s.title, { color: tokens.text }]}>Reactions</Text>

      {loading ? (
        <View style={s.center}>
          <ActivityIndicator color={tokens.primary} />
        </View>
      ) : !data || data.summary.length === 0 ? (
        <Text style={[s.empty, { color: tokens.muted }]}>No reactions yet.</Text>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.tabs}
          >
            <Pressable
              onPress={() => setSelectedEmoji("ALL")}
              style={[
                s.tab,
                {
                  backgroundColor:
                    selectedEmoji === "ALL"
                      ? alpha(tokens.primary, 0.16)
                      : tokens.inputBg,
                },
              ]}
            >
              <Text
                style={[
                  s.tabText,
                  { color: selectedEmoji === "ALL" ? tokens.primary : tokens.text },
                ]}
              >
                All {data.total}
              </Text>
            </Pressable>
            {data.summary.map((item) => {
              const active = selectedEmoji === item.emoji;
              return (
                <Pressable
                  key={item.emoji}
                  onPress={() => setSelectedEmoji(item.emoji)}
                  style={[
                    s.tab,
                    {
                      backgroundColor: active
                        ? alpha(tokens.primary, 0.16)
                        : tokens.inputBg,
                    },
                  ]}
                >
                  <Text style={s.tabText}>
                    {item.emoji} {item.count}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView style={{ maxHeight: 280 }}>
            {rows.map((r, i) => {
              const name = r.user.fullName || r.user.username || "User";
              return (
                <View key={`${r.user.id}-${r.emoji}-${i}`} style={s.userRow}>
                  <Avatar
                    name={name}
                    uri={r.user.avatar || null}
                    tint={getAvatarTint(r.user.id)}
                    size={36}
                  />
                  <Text style={[s.userName, { color: tokens.text }]} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text style={s.userEmoji}>{r.emoji}</Text>
                </View>
              );
            })}
          </ScrollView>
        </>
      )}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  title: {
    fontFamily: fonts.bold,
    fontSize: 17,
    marginBottom: 10,
  },
  center: {
    paddingVertical: 28,
    alignItems: "center",
  },
  empty: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    paddingVertical: 18,
    textAlign: "center",
  },
  tabs: {
    flexDirection: "row",
    gap: 8,
    paddingBottom: 10,
  },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  tabText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
  },
  userName: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 14,
  },
  userEmoji: {
    fontSize: 18,
  },
});
