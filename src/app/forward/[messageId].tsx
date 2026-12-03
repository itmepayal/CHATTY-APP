import { SairaText } from "../../components/ui/SairaText";
import React, { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import {
  Avatar,
  EmptyState,
  HeaderButton,
  PrimaryButton,
  Screen,
  SearchBar,
} from "../../components/ui";
import { useChatTokens } from "../../components/chat/chatTokens";
import { useContactsList } from "../../hooks/useContacts";
import { useToast } from "../../hooks/useToast";
import { MAX_FORWARD_TARGETS } from "../../lib/api/messages.api";
import {
  getAvatarTint,
  getContactDisplayName,
} from "../../lib/contacts/contactHelpers";
import { messagesStore } from "../../lib/messages/messagesStore";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";

export default function ForwardMessageScreen() {
  const { messageId } = useLocalSearchParams<{ messageId: string }>();
  const mid = String(messageId || "");
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const toast = useToast();
  const { contacts, loading } = useContactsList();

  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        (c.nickname || "").toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q),
    );
  }, [contacts, query]);

  const toggleUser = useCallback(
    (uid: string) => {
      void Haptics.selectionAsync().catch(() => {});
      setSelectedIds((prev) => {
        if (prev.includes(uid)) return prev.filter((x) => x !== uid);
        if (prev.length >= MAX_FORWARD_TARGETS) {
          toast.info(`You can forward to at most ${MAX_FORWARD_TARGETS} recipients.`);
          return prev;
        }
        return [...prev, uid];
      });
    },
    [toast],
  );

  const handleForward = async () => {
    if (!mid || selectedIds.length === 0 || sending) return;
    setSending(true);
    try {
      const res = await messagesStore.forwardMessage(mid, selectedIds);
      void messagesStore.fetchSidebar({ silent: true });
      const sentCount = res.length;
      if (sentCount < selectedIds.length) {
        toast.info(
          `Forwarded to ${sentCount} of ${selectedIds.length} recipients.`,
        );
      } else {
        toast.success(
          sentCount === 1
            ? "Message forwarded"
            : `Forwarded to ${sentCount} recipients`,
        );
      }
      router.back();
    } catch (err: any) {
      toast.error(err?.message || "Failed to forward message");
    } finally {
      setSending(false);
    }
  };

  return (
    <Screen>
      <View
        style={[
          s.header,
          {
            paddingTop: insets.top + 4,
            backgroundColor: tokens.card,
            borderBottomColor: tokens.border,
          },
        ]}
      >
        <HeaderButton
          icon="close"
          label="Cancel"
          onPress={() => router.back()}
        />
        <View style={s.headerBody}>
          <SairaText style={[s.title, { color: tokens.text }]}>Forward To</SairaText>
          <SairaText style={[s.sub, { color: tokens.muted }]}>
            Select up to {MAX_FORWARD_TARGETS} contacts ({selectedIds.length}/{MAX_FORWARD_TARGETS})
          </SairaText>
        </View>
      </View>

      <View style={s.searchWrap}>
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Search contacts..."
          label="Search forward recipients"
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={s.list}
        renderItem={({ item }) => {
          const picked = selectedIds.includes(item.id);
          const display = getContactDisplayName(item, item.nickname);
          return (
            <Pressable
              onPress={() => toggleUser(item.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: picked }}
              style={[
                s.row,
                { borderBottomColor: tokens.border },
                picked && { backgroundColor: alpha(tokens.primary, 0.08) },
              ]}
            >
              <Avatar
                name={display}
                uri={!item.isPhotoRestricted ? item.avatar?.url : null}
                tint={getAvatarTint(item.id)}
                size={44}
                online={Boolean(item.isOnline)}
              />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <SairaText style={[s.name, { color: tokens.text }]} numberOfLines={1}>
                  {display}
                </SairaText>
                <SairaText style={[s.handle, { color: tokens.muted }]} numberOfLines={1}>
                  @{item.username}
                </SairaText>
              </View>
              <Ionicons
                name={picked ? "checkmark-circle" : "ellipse-outline"}
                size={24}
                color={picked ? tokens.primary : tokens.muted}
              />
            </Pressable>
          );
        }}
        ListEmptyComponent={
          loading ? undefined : (
            <EmptyState
              icon="people-outline"
              title="No contacts available"
              subtitle="Add contacts before forwarding messages."
            />
          )
        }
      />

      {selectedIds.length > 0 && (
        <View
          style={[
            s.footer,
            {
              backgroundColor: tokens.card,
              borderTopColor: tokens.border,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          <PrimaryButton
            label={
              sending
                ? "Forwarding..."
                : `Forward to ${selectedIds.length} ${selectedIds.length === 1 ? "person" : "people"}`
            }
            icon="arrow-redo"
            onPress={() => void handleForward()}
          />
        </View>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBody: { flex: 1, marginLeft: 8 },
  title: { fontFamily: fonts.bold, fontSize: 16 },
  sub: { fontFamily: secondaryFonts.regular, fontSize: 12 },
  searchWrap: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4 },
  list: { paddingBottom: 90, flexGrow: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 62,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  name: { fontFamily: fonts.semiBold, fontSize: 14.5 },
  handle: { fontFamily: secondaryFonts.regular, fontSize: 12 },
  footer: {
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
