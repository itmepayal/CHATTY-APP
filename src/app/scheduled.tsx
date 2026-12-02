import React, { useCallback, useState } from "react";
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EmptyState, HeaderButton, Screen } from "../components/ui";
import { SchedulePickerSheet } from "../components/chat/SchedulePickerSheet";
import { useChatTokens } from "../components/chat/chatTokens";
import { useScheduledMessages } from "../hooks/useMessages";
import { useToast } from "../hooks/useToast";
import type { ScheduledMessageRecord } from "../lib/api/messages.api";
import { alpha } from "../theme/theme";
import { fonts, secondaryFonts } from "../theme/themes";

export default function ScheduledMessagesScreen() {
  const { userId } = useLocalSearchParams<{ userId?: string }>();
  const filterUserId = userId ? String(userId) : undefined;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const toast = useToast();

  const { scheduled, loading, refresh, update, cancel, sendNow } =
    useScheduledMessages(filterUserId);
  const [editing, setEditing] = useState<ScheduledMessageRecord | null>(null);

  const handleSendNow = useCallback(
    async (item: ScheduledMessageRecord) => {
      const id = String(item._id || item.id);
      try {
        await sendNow(id);
        toast.success("Scheduled message sent immediately");
      } catch (err: any) {
        toast.error(err?.message || "Failed to send scheduled message");
      }
    },
    [sendNow, toast],
  );

  const confirmCancel = useCallback(
    (item: ScheduledMessageRecord) => {
      const id = String(item._id || item.id);
      Alert.alert(
        "Cancel scheduled message",
        "This message will not be sent.",
        [
          { text: "Keep", style: "cancel" },
          {
            text: "Cancel message",
            style: "destructive",
            onPress: () => {
              void cancel(id)
                .then(() => toast.success("Scheduled message cancelled"))
                .catch((err: any) =>
                  toast.error(err?.message || "Failed to cancel"),
                );
            },
          },
        ],
      );
    },
    [cancel, toast],
  );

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
          icon="chevron-back"
          label="Back"
          onPress={() => router.back()}
        />
        <View style={s.headerBody}>
          <Text style={[s.title, { color: tokens.text }]}>
            Scheduled Messages
          </Text>
          <Text style={[s.sub, { color: tokens.muted }]}>
            {scheduled.length} pending
          </Text>
        </View>
      </View>

      <FlatList
        data={scheduled}
        keyExtractor={(item) => String(item._id || item.id)}
        contentContainerStyle={s.list}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => void refresh()}
            tintColor={tokens.primary}
          />
        }
        renderItem={({ item }) => (
          <View
            style={[
              s.card,
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <View style={s.cardTop}>
              <Ionicons name="time-outline" size={16} color={tokens.primary} />
              <Text style={[s.dateText, { color: tokens.primary }]}>
                {new Date(item.scheduledFor).toLocaleString()}
              </Text>
            </View>
            <Text style={[s.bodyText, { color: tokens.text }]}>
              {item.text || "(Attachment)"}
            </Text>
            <View style={s.actions}>
              <Pressable
                onPress={() => void handleSendNow(item)}
                accessibilityRole="button"
                style={[
                  s.chipBtn,
                  { backgroundColor: alpha(tokens.primary, 0.14) },
                ]}
              >
                <Text style={[s.chipText, { color: tokens.primary }]}>
                  Send now
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setEditing(item)}
                accessibilityRole="button"
                style={[s.chipBtn, { backgroundColor: tokens.inputBg }]}
              >
                <Text style={[s.chipText, { color: tokens.text }]}>Edit</Text>
              </Pressable>
              <Pressable
                onPress={() => confirmCancel(item)}
                accessibilityRole="button"
                style={[s.chipBtn, { backgroundColor: tokens.dangerBg }]}
              >
                <Text style={[s.chipText, { color: tokens.danger }]}>
                  Cancel
                </Text>
              </Pressable>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="calendar-outline"
            title="No scheduled messages"
            subtitle="Long-press the Send button in any chat to schedule a message."
          />
        }
      />

      <SchedulePickerSheet
        visible={Boolean(editing)}
        title="Edit Scheduled Message"
        submitLabel="Update Schedule"
        initialText={editing?.text || ""}
        initialScheduledFor={editing?.scheduledFor}
        onClose={() => setEditing(null)}
        onConfirm={async ({ text, scheduledFor }) => {
          if (!editing) return;
          await update(String(editing._id || editing.id), {
            text,
            scheduledFor,
          });
          toast.success("Scheduled message updated");
        }}
      />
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
  list: { padding: 14, gap: 12, flexGrow: 1 },
  card: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  dateText: { fontFamily: fonts.semiBold, fontSize: 12.5 },
  bodyText: { fontFamily: fonts.regular, fontSize: 14.5, lineHeight: 20 },
  actions: { flexDirection: "row", gap: 8, marginTop: 4 },
  chipBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    minHeight: 34,
    justifyContent: "center",
  },
  chipText: { fontFamily: fonts.semiBold, fontSize: 12.5 },
});
