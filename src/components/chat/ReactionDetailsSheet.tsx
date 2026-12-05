import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Avatar, BottomSheet } from "../ui";
import { groupsApi } from "../../lib/api/groups.api";
import {
  type ReactionDetailsResponse,
  messagesApi,
} from "../../lib/api/messages.api";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts} from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

type Props = {
  visible: boolean;
  messageId: string | null;
  groupId?: string | null;
  currentUserId?: string | null;
  initialEmoji?: string;
  onClose: () => void;
};

export function ReactionDetailsSheet({
  visible,
  messageId,
  groupId,
  currentUserId,
  initialEmoji,
  onClose,
}: Props) {
  const tokens = useChatTokens();
  const [data, setData] = useState<ReactionDetailsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedEmoji, setSelectedEmoji] = useState<string>("ALL");

  useEffect(() => {
    if (!visible || !messageId) return;
    setLoading(true);
    setSelectedEmoji(initialEmoji || "ALL");
    const req = groupId
      ? groupsApi.getGroupReactionDetails(groupId, messageId)
      : messagesApi.getReactionDetails(messageId);
    req
      .then((res) => {
        setData(res);
        if (
          initialEmoji &&
          !res.summary.some((item) => item.emoji === initialEmoji)
        ) {
          setSelectedEmoji("ALL");
        }
      })
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [visible, messageId, groupId, initialEmoji]);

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
      <SairaText style={[s.title, { color: tokens.text }]}>Reactions</SairaText>

      {loading ? (
        <View style={s.center}>
          <ActivityIndicator color={tokens.primary} />
        </View>
      ) : !data || data.summary.length === 0 ? (
        <SairaText style={[s.empty, { color: tokens.muted }]}>No reactions yet.</SairaText>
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
              <SairaText
                style={[
                  s.tabText,
                  { color: selectedEmoji === "ALL" ? tokens.primary : tokens.text },
                ]}
              >
                All {data.total}
              </SairaText>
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
                  <SairaText style={s.tabText}>
                    {item.emoji} {item.count}
                  </SairaText>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView style={{ maxHeight: 280 }}>
            {rows.map((r, i) => {
              const isMe = Boolean(
                currentUserId && String(r.user.id) === String(currentUserId),
              );
              const baseName = r.user.fullName || r.user.username || "User";
              const name = isMe ? `${baseName} (You)` : baseName;
              return (
                <View key={`${r.user.id}-${r.emoji}-${i}`} style={s.userRow}>
                  <Avatar
                    name={name}
                    uri={r.user.avatar || null}
                    tint={getAvatarTint(r.user.id)}
                    size={36}
                  />
                  <SairaText style={[s.userName, { color: tokens.text }]} numberOfLines={1}>
                    {name}
                  </SairaText>
                  <SairaText style={s.userEmoji}>{r.emoji}</SairaText>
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
    fontFamily: secondaryFonts.regular,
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
    borderRadius: RADIUS.full,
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
