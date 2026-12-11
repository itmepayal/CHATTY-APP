import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { useCallback, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ActionSheet,
  Avatar,
  BottomSheet,
  EmptyState,
  HeaderButton,
  PrimaryButton,
  Screen,
  SearchBar,
  SheetAction,
  TabPills,
} from "../components/ui";
import { ChatConversationSkeleton } from "../components/chat/ChatSkeleton";
import { Composer } from "../components/chat/Composer";
import { DateSeparator } from "../components/chat/DateSeparator";
import type { ScheduleRecipientTarget } from "../components/chat/CreateScheduledSheet";
import {
  SchedulePickerSheet,
  formatScheduledDateLabel,
  formatScheduledTimeLabel,
} from "../components/chat/SchedulePickerSheet";
import { dateDayKey, useChatTokens } from "../components/chat/chatTokens";
import { useContactChats, useContactsList } from "../hooks/useContacts";
import { useGroupsList } from "../hooks/useGroups";
import { useAllScheduledMessages } from "../hooks/useScheduled";
import { useToast } from "../hooks/useToast";
import type { ScheduledMessageRecord } from "../lib/api/messages.api";
import {
  getAvatarTint,
  getContactDisplayName,
} from "../lib/contacts/contactHelpers";
import { messagesStore } from "../lib/messages/messagesStore";
import {
  buildScheduledTimelineEntry,
  formatScheduledDaySeparator,
  type ScheduledTimelineEntry,
} from "../lib/scheduled/scheduledBubbleAdapter";
import { alpha } from "../theme/theme";
import { fonts, secondaryFonts } from "../theme/themes";
import { ScreenHeader } from "../components/settings/settings";
import { E2EEInfoBanner } from "../components/security/E2EEInfoBanner";

type FilterKind = "All" | "Direct" | "Groups";

const noopVoid = () => {};

export default function ScheduledMessagesScreen() {
  const { userId, groupId } = useLocalSearchParams<{
    userId?: string;
    groupId?: string;
  }>();
  const filterUserId = userId ? String(userId) : undefined;
  const filterGroupId = groupId
    ? decodeURIComponent(String(groupId))
    : undefined;

  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const toast = useToast();

  const { chats } = useContactChats({ autoFetch: true });
  const { contacts } = useContactsList({ autoFetch: true });
  const { groups } = useGroupsList({ autoFetch: true });

  const {
    scheduled,
    loading,
    refreshing,
    loaded,
    error,
    inFlightById,
    refresh,
    create,
    update,
    sendNow,
    cancel,
  } = useAllScheduledMessages({
    filterUserId,
    filterGroupId,
    autoFetch: false,
  });

  useFocusEffect(
    useCallback(() => {
      void refresh().catch(() => {});
    }, [refresh]),
  );

  const currentUserId = useMemo(
    () => messagesStore.getState().activeUserId,
    [],
  );

  const [filterKind, setFilterKind] = useState<FilterKind>("All");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const [menuEntry, setMenuEntry] = useState<ScheduledTimelineEntry | null>(
    null,
  );
  const [editingRecord, setEditingRecord] =
    useState<ScheduledMessageRecord | null>(null);
  const [previewImageUri, setPreviewImageUri] = useState<string | null>(null);

  // Composer + Recipient + Schedule Picker sheet flow
  const [selectedTarget, setSelectedTarget] =
    useState<ScheduleRecipientTarget | null>(null);
  const [recipientPickerOpen, setRecipientPickerOpen] = useState(false);
  const [recipientTab, setRecipientTab] = useState<"direct" | "group">(
    "direct",
  );
  const [recipientSearch, setRecipientSearch] = useState("");
  const [draftText, setDraftText] = useState("");
  const [confirmScheduleOpen, setConfirmScheduleOpen] = useState(false);
  const [pendingAfterRecipient, setPendingAfterRecipient] = useState(false);
  const [draftResetKey, setDraftResetKey] = useState(0);

  const recipientLookup = useMemo(() => {
    const users = new Map<
      string,
      { name: string; avatarUrl?: string | null }
    >();
    for (const c of contacts) {
      users.set(String(c.id), {
        name: getContactDisplayName(c, c.nickname),
        avatarUrl: !c.isPhotoRestricted ? c.avatar?.url : null,
      });
    }
    for (const ch of chats) {
      if (!users.has(String(ch.user.id))) {
        users.set(String(ch.user.id), {
          name: getContactDisplayName(ch.user, ch.nickname),
          avatarUrl: !ch.user.isPhotoRestricted ? ch.user.avatar?.url : null,
        });
      }
    }
    const groupMap = new Map<
      string,
      { name: string; avatarUrl?: string | null }
    >();
    for (const g of groups) {
      groupMap.set(String(g._id || g.id), {
        name: g.name,
        avatarUrl: g.avatar || null,
      });
    }
    return { users, groupMap };
  }, [contacts, chats, groups]);

  const activeTarget = useMemo<ScheduleRecipientTarget | null>(() => {
    if (selectedTarget) return selectedTarget;
    if (filterGroupId) {
      const g = recipientLookup.groupMap.get(filterGroupId);
      return {
        messageType: "group",
        id: filterGroupId,
        name: g?.name || "Group chat",
        avatarUrl: g?.avatarUrl ?? null,
      };
    }
    if (filterUserId) {
      const u = recipientLookup.users.get(filterUserId);
      return {
        messageType: "direct",
        id: filterUserId,
        name: u?.name || "Contact",
        avatarUrl: u?.avatarUrl ?? null,
      };
    }
    return null;
  }, [filterGroupId, filterUserId, recipientLookup, selectedTarget]);

  const directRecipients = useMemo<ScheduleRecipientTarget[]>(() => {
    const q = recipientSearch.trim().toLowerCase();
    return contacts
      .map((c) => {
        const display = getContactDisplayName(c, c.nickname);
        return {
          messageType: "direct" as const,
          id: String(c.id),
          name: display,
          subtitle: c.username ? `@${c.username}` : undefined,
          avatarUrl: !c.isPhotoRestricted ? c.avatar?.url : null,
        };
      })
      .filter((item) => {
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          (item.subtitle || "").toLowerCase().includes(q)
        );
      });
  }, [contacts, recipientSearch]);

  const groupRecipients = useMemo<ScheduleRecipientTarget[]>(() => {
    const q = recipientSearch.trim().toLowerCase();
    return groups
      .map((g) => ({
        messageType: "group" as const,
        id: String(g._id || g.id),
        name: g.name,
        subtitle: `${g.members?.length ?? 0} members`,
        avatarUrl: g.avatar || null,
      }))
      .filter((item) => {
        if (!q) return true;
        return item.name.toLowerCase().includes(q);
      });
  }, [groups, recipientSearch]);

  const timelineEntries = useMemo(() => {
    const cleanQ = searchQuery.trim().toLowerCase();
    const list: ScheduledTimelineEntry[] = [];

    for (const item of scheduled) {
      const isGroup = item.messageType === "group" || Boolean(item.groupId);
      if (filterKind === "Direct" && isGroup) continue;
      if (filterKind === "Groups" && !isGroup) continue;

      const resolved = isGroup
        ? recipientLookup.groupMap.get(String(item.groupId || ""))
        : recipientLookup.users.get(String(item.receiverId || ""));
      const recipientName =
        resolved?.name || (isGroup ? "Group chat" : "Direct contact");

      const entry = buildScheduledTimelineEntry({
        item,
        currentUserId,
        recipientName,
        recipientAvatarUrl: resolved?.avatarUrl ?? null,
        isGroup,
      });

      if (cleanQ) {
        const haystack =
          `${entry.bubbleMessage.text} ${entry.recipientName} ${entry.footerMetaLabel}`.toLowerCase();
        if (!haystack.includes(cleanQ)) continue;
      }

      list.push(entry);
    }

    list.sort(
      (a, b) =>
        new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime(),
    );
    return list;
  }, [currentUserId, filterKind, recipientLookup, scheduled, searchQuery]);

  const headerSubtitle = useMemo(() => {
    if (filterKind !== "All") {
      return `${filterKind} · ${timelineEntries.length} upcoming`;
    }
    if (activeTarget && (filterUserId || filterGroupId)) {
      return `${activeTarget.name} · ${timelineEntries.length} upcoming`;
    }
    return "Manage your upcoming messages";
  }, [
    activeTarget,
    filterGroupId,
    filterKind,
    filterUserId,
    timelineEntries.length,
  ]);

  const confirmSendNow = useCallback(
    (entry: ScheduledTimelineEntry) => {
      if (inFlightById[entry.id]) return;
      Alert.alert(
        "Send Message Now?",
        `Send immediately to ${entry.recipientName}?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Send Now",
            onPress: () => {
              void sendNow(entry.id)
                .then(() => toast.success("Message sent"))
                .catch((err: any) =>
                  toast.error(
                    err?.message || "Could not send scheduled message",
                  ),
                );
            },
          },
        ],
      );
    },
    [inFlightById, sendNow, toast],
  );

  const confirmCancelSchedule = useCallback(
    (entry: ScheduledTimelineEntry) => {
      if (inFlightById[entry.id]) return;
      Alert.alert(
        "Cancel Scheduled Message?",
        `Cancel queued message for ${entry.recipientName}?`,
        [
          { text: "Keep", style: "cancel" },
          {
            text: "Cancel Schedule",
            style: "destructive",
            onPress: () => {
              void cancel(entry.id)
                .then(() => toast.success("Scheduled message cancelled"))
                .catch((err: any) =>
                  toast.error(err?.message || "Failed to cancel schedule"),
                );
            },
          },
        ],
      );
    },
    [cancel, inFlightById, toast],
  );

  const handleOpenOriginalTarget = useCallback(
    (entry: ScheduledTimelineEntry) => {
      if (!entry.recipientId) return;
      if (entry.isGroup) {
        router.push(`/group/${encodeURIComponent(entry.recipientId)}` as never);
      } else {
        router.push(`/chat/${encodeURIComponent(entry.recipientId)}` as never);
      }
    },
    [router],
  );

  const handleComposerScheduleTrigger = useCallback(
    (trimmedText: string) => {
      setDraftText(trimmedText);
      if (!activeTarget) {
        setPendingAfterRecipient(true);
        setRecipientPickerOpen(true);
        return;
      }
      setConfirmScheduleOpen(true);
    },
    [activeTarget],
  );

  const renderMessageRow = useCallback(
    ({
      item: entry,
      index,
    }: {
      item: ScheduledTimelineEntry;
      index: number;
    }) => {
      const showDateAbove =
        index === 0 ||
        dateDayKey(entry.scheduledFor) !==
          dateDayKey(timelineEntries[index - 1]?.scheduledFor);
      const deliveryStatus = entry.isPending
        ? "Upcoming"
        : entry.record.status
          ? entry.record.status.charAt(0).toUpperCase() +
            entry.record.status.slice(1)
          : "Completed";

      return (
        <View>
          {showDateAbove && (
            <DateSeparator
              label={formatScheduledDaySeparator(entry.scheduledFor)}
              tokens={tokens}
            />
          )}
          <Pressable
            onPress={() => setMenuEntry(entry)}
            onLongPress={() => setMenuEntry(entry)}
            accessibilityRole="button"
            accessibilityLabel={`${entry.isPending ? "Pending" : "Completed"} scheduled message for ${entry.recipientName}`}
            style={({ pressed }) => [
              s.scheduleCard,
              {
                backgroundColor: tokens.elevatedBg,
                borderColor: tokens.divider,
              },
              pressed && { opacity: 0.82 },
            ]}
          >
            <View style={s.cardRecipientRow}>
              <Avatar
                name={entry.recipientName}
                uri={entry.recipientAvatarUrl ?? null}
                tint={getAvatarTint(entry.recipientId)}
                size={42}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <SairaText
                  style={[s.cardRecipientName, { color: tokens.text }]}
                  numberOfLines={1}
                >
                  {entry.recipientName}
                </SairaText>
                <SairaText
                  style={[s.cardRecipientType, { color: tokens.muted }]}
                  numberOfLines={1}
                >
                  {entry.isGroup ? "Group conversation" : "Direct message"}
                </SairaText>
              </View>
              <View
                style={[
                  s.statusPill,
                  {
                    backgroundColor: alpha(
                      entry.isPending ? tokens.primary : tokens.textSecondary,
                      0.12,
                    ),
                  },
                ]}
              >
                <Ionicons
                  name={
                    entry.isPending
                      ? "time-outline"
                      : "checkmark-circle-outline"
                  }
                  size={13}
                  color={
                    entry.isPending ? tokens.primary : tokens.textSecondary
                  }
                />
                <SairaText
                  style={[
                    s.statusText,
                    {
                      color: entry.isPending
                        ? tokens.primary
                        : tokens.textSecondary,
                    },
                  ]}
                >
                  {deliveryStatus}
                </SairaText>
              </View>
            </View>
            <SairaText
              style={[s.cardMessage, { color: tokens.text }]}
              numberOfLines={3}
            >
              {entry.bubbleMessage.text}
            </SairaText>
            <View
              style={[s.cardScheduleRow, { borderTopColor: tokens.divider }]}
            >
              <Ionicons
                name="calendar-outline"
                size={15}
                color={tokens.primary}
              />
              <SairaText
                style={[s.cardScheduleText, { color: tokens.textSecondary }]}
                numberOfLines={1}
              >
                {formatScheduledDateLabel(entry.scheduledFor)} ·{" "}
                {formatScheduledTimeLabel(entry.scheduledFor)}
              </SairaText>
              <Ionicons
                name="ellipsis-horizontal"
                size={18}
                color={tokens.muted}
              />
            </View>
          </Pressable>
        </View>
      );
    },
    [timelineEntries, tokens],
  );

  const editRecipientLabel = useMemo(() => {
    if (!editingRecord) return undefined;
    const isGrp =
      editingRecord.messageType === "group" || Boolean(editingRecord.groupId);
    if (isGrp) {
      return (
        recipientLookup.groupMap.get(String(editingRecord.groupId || ""))
          ?.name || "Group chat"
      );
    }
    return (
      recipientLookup.users.get(String(editingRecord.receiverId || ""))?.name ||
      "Direct contact"
    );
  }, [editingRecord, recipientLookup]);

  return (
    <Screen>
      <ScreenHeader
        icon="time-outline"
        title="Scheduled Messages"
        subtitle={headerSubtitle}
        onBack={() => router.back()}
        right={
          <>
            <HeaderButton
              icon={searchOpen ? "close" : "search-outline"}
              label={searchOpen ? "Close search" : "Search scheduled messages"}
              onPress={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) setSearchQuery("");
              }}
            />
            <HeaderButton
              icon="options-outline"
              label="Filter scheduled messages"
              onPress={() => setFilterSheetOpen(true)}
            />
          </>
        }
      />

      <E2EEInfoBanner />

      {searchOpen && (
        <View
          style={[
            s.searchBarWrap,
            {
              backgroundColor: tokens.headerBg,
              borderBottomColor: tokens.headerBorder,
            },
          ]}
        >
          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search scheduled messages or recipients..."
            label="Search scheduled messages"
            autoFocus
          />
        </View>
      )}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={0}
      >
        {loading && !loaded && timelineEntries.length === 0 ? (
          <ChatConversationSkeleton />
        ) : error && timelineEntries.length === 0 ? (
          <View style={[s.centerFill, { backgroundColor: tokens.bg }]}>
            <EmptyState
              icon="alert-circle-outline"
              title="Couldn't load scheduled messages"
              subtitle={error}
              action={
                <PrimaryButton
                  label="Retry"
                  icon="refresh"
                  onPress={() => void refresh()}
                />
              }
            />
          </View>
        ) : (
          <View style={[{ flex: 1 }, { backgroundColor: tokens.bg }]}>
            <FlatList
              data={timelineEntries}
              keyExtractor={(entry) => entry.id}
              renderItem={renderMessageRow}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => void refresh()}
                  tintColor={tokens.primary}
                />
              }
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={s.listContent}
              ListEmptyComponent={
                <View style={s.emptyWrap}>
                  <EmptyState
                    icon="time-outline"
                    title={
                      searchQuery || filterKind !== "All"
                        ? "No matching schedules"
                        : "No scheduled messages yet"
                    }
                    subtitle={
                      searchQuery || filterKind !== "All"
                        ? "Try clearing search or changing your filter."
                        : "Pick a recipient below, type your message, and tap the clock icon to schedule delivery."
                    }
                    action={
                      searchQuery || filterKind !== "All" ? (
                        <PrimaryButton
                          label="Reset Filters"
                          icon="refresh"
                          onPress={() => {
                            setSearchQuery("");
                            setFilterKind("All");
                          }}
                        />
                      ) : undefined
                    }
                  />
                </View>
              }
            />
          </View>
        )}

        <Composer
          replyingTo={null}
          editingMessage={null}
          placeholder="Schedule a message..."
          attachIcon="people-outline"
          attachLabel="Choose recipient or group"
          sendIcon="time-outline"
          sendLabel="Pick date and time to schedule"
          clearOnSend={false}
          allowEmptySend={true}
          draftResetKey={draftResetKey}
          contextBanner={
            <Pressable
              onPress={() => {
                setPendingAfterRecipient(false);
                setRecipientPickerOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Select scheduled message recipient"
              style={[
                s.recipientBanner,
                {
                  backgroundColor: alpha(tokens.primary, 0.12),
                  borderColor: alpha(tokens.primary, 0.28),
                },
              ]}
            >
              <Ionicons
                name={
                  activeTarget?.messageType === "group"
                    ? "people-outline"
                    : "person-outline"
                }
                size={13.5}
                color={tokens.primary}
              />
              <SairaText
                style={[s.recipientBannerText, { color: tokens.primary }]}
                numberOfLines={1}
              >
                {activeTarget
                  ? `To: ${activeTarget.name}`
                  : "Select recipient or group"}
              </SairaText>
              <Ionicons
                name="chevron-forward"
                size={13.5}
                color={tokens.primary}
              />
            </Pressable>
          }
          bottomInset={insets.bottom}
          onClearReply={noopVoid}
          onCancelEdit={noopVoid}
          onOpenAttachments={() => {
            setPendingAfterRecipient(false);
            setRecipientPickerOpen(true);
          }}
          onOpenScheduledList={noopVoid}
          onSendText={handleComposerScheduleTrigger}
          onLongPressSchedule={handleComposerScheduleTrigger}
          onSaveEdit={noopVoid}
        />
      </KeyboardAvoidingView>

      {/* Scheduled Bubble Context Menu */}
      <ActionSheet
        visible={Boolean(menuEntry)}
        onClose={() => setMenuEntry(null)}
      >
        {menuEntry ? (
          <View>
            <View
              style={[
                s.sheetPreview,
                {
                  backgroundColor: tokens.elevatedBg,
                  borderColor: tokens.divider,
                },
              ]}
            >
              <SairaText
                style={[s.sheetPreviewContext, { color: tokens.primary }]}
                numberOfLines={1}
              >
                {menuEntry.contextLabel} ·{" "}
                {formatScheduledDateLabel(new Date(menuEntry.scheduledFor))}{" "}
                {formatScheduledTimeLabel(new Date(menuEntry.scheduledFor))}
              </SairaText>
              <SairaText
                style={[s.sheetPreviewBody, { color: tokens.text }]}
                numberOfLines={2}
              >
                {menuEntry.bubbleMessage.text}
              </SairaText>
            </View>

            {menuEntry.isPending && (
              <>
                <SheetAction
                  icon="create-outline"
                  label="Edit Schedule"
                  onPress={() => {
                    const target = menuEntry;
                    setMenuEntry(null);
                    setEditingRecord(target.record);
                  }}
                />
                <SheetAction
                  icon="send-outline"
                  label="Send Now"
                  onPress={() => {
                    const target = menuEntry;
                    setMenuEntry(null);
                    confirmSendNow(target);
                  }}
                />
              </>
            )}

            {Boolean(menuEntry.recipientId) && (
              <SheetAction
                icon="chatbubble-outline"
                label="Open Conversation"
                onPress={() => {
                  const target = menuEntry;
                  setMenuEntry(null);
                  handleOpenOriginalTarget(target);
                }}
              />
            )}

            <SheetAction
              icon="copy-outline"
              label="Copy Text"
              onPress={() => {
                const copyText = menuEntry.bubbleMessage.text || "";
                setMenuEntry(null);
                if (copyText) {
                  void Clipboard.setStringAsync(copyText)
                    .then(() => toast.success("Copied to clipboard"))
                    .catch(() => toast.error("Could not copy text"));
                }
              }}
            />

            {menuEntry.isPending && (
              <SheetAction
                icon="trash-outline"
                label="Cancel Schedule"
                danger
                onPress={() => {
                  const target = menuEntry;
                  setMenuEntry(null);
                  confirmCancelSchedule(target);
                }}
              />
            )}
          </View>
        ) : (
          <View />
        )}
      </ActionSheet>

      {/* Filter Sheet */}
      <BottomSheet
        visible={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Filter Scheduled Timeline
        </SairaText>
        <SairaText style={[s.sheetSub, { color: tokens.muted }]}>
          Show upcoming messages by conversation type
        </SairaText>
        <View style={{ marginTop: 12 }}>
          <TabPills
            tabs={["All", "Direct", "Groups"]}
            active={filterKind}
            onChange={(tab) => setFilterKind(tab as FilterKind)}
          />
        </View>
        <View style={{ marginTop: 14 }}>
          <PrimaryButton
            label="Done"
            onPress={() => setFilterSheetOpen(false)}
          />
        </View>
      </BottomSheet>

      {/* Recipient Picker BottomSheet */}
      <BottomSheet
        visible={recipientPickerOpen}
        onClose={() => {
          setRecipientPickerOpen(false);
          setPendingAfterRecipient(false);
        }}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Select Recipient
        </SairaText>
        <View style={{ marginTop: 8, marginBottom: 10 }}>
          <TabPills
            tabs={["Contacts", "Groups"]}
            active={recipientTab === "direct" ? "Contacts" : "Groups"}
            onChange={(t) =>
              setRecipientTab(t === "Groups" ? "group" : "direct")
            }
          />
        </View>
        <SearchBar
          value={recipientSearch}
          onChangeText={setRecipientSearch}
          placeholder={
            recipientTab === "direct"
              ? "Search contacts..."
              : "Search groups..."
          }
          label="Search recipient"
        />
        <ScrollView style={{ maxHeight: 280, marginTop: 10 }}>
          {(recipientTab === "direct" ? directRecipients : groupRecipients)
            .length === 0 ? (
            <SairaText style={[s.emptyRecipientText, { color: tokens.muted }]}>
              No matching {recipientTab === "direct" ? "contacts" : "groups"}.
            </SairaText>
          ) : (
            (recipientTab === "direct"
              ? directRecipients
              : groupRecipients
            ).map((item) => {
              const selected =
                activeTarget?.id === item.id &&
                activeTarget?.messageType === item.messageType;
              return (
                <Pressable
                  key={`${item.messageType}:${item.id}`}
                  onPress={() => {
                    setSelectedTarget(item);
                    setRecipientPickerOpen(false);
                    if (pendingAfterRecipient && draftText.trim()) {
                      setPendingAfterRecipient(false);
                      setConfirmScheduleOpen(true);
                    }
                  }}
                  style={({ pressed }) => [
                    s.recipientRow,
                    {
                      backgroundColor: selected
                        ? alpha(tokens.primary, 0.1)
                        : "transparent",
                    },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <Avatar
                    name={item.name}
                    uri={item.avatarUrl ?? null}
                    tint={getAvatarTint(item.id)}
                    size={38}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <SairaText
                      style={[s.recipientName, { color: tokens.text }]}
                      numberOfLines={1}
                    >
                      {item.name}
                    </SairaText>
                    {!!item.subtitle && (
                      <SairaText
                        style={[s.recipientSub, { color: tokens.muted }]}
                        numberOfLines={1}
                      >
                        {item.subtitle}
                      </SairaText>
                    )}
                  </View>
                  {selected && (
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color={tokens.primary}
                    />
                  )}
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </BottomSheet>

      {/* Confirm Schedule Creation Sheet */}
      <SchedulePickerSheet
        visible={confirmScheduleOpen}
        initialText={draftText}
        recipientLabel={activeTarget?.name}
        isGroup={activeTarget?.messageType === "group"}
        title="Schedule Message"
        submitLabel="Confirm Schedule"
        onClose={() => setConfirmScheduleOpen(false)}
        onConfirm={async ({ text, scheduledFor, timezone }) => {
          if (!activeTarget) {
            throw new Error("Please select a recipient or group.");
          }
          await create({
            messageType: activeTarget.messageType,
            ...(activeTarget.messageType === "group"
              ? { groupId: activeTarget.id }
              : { receiverId: activeTarget.id }),
            text,
            scheduledFor,
            timezone,
          });
          setDraftText("");
          setDraftResetKey((k) => k + 1);
          toast.success("Message scheduled");
        }}
      />

      {/* Edit Schedule Sheet */}
      <SchedulePickerSheet
        visible={Boolean(editingRecord)}
        initialText={editingRecord?.text || ""}
        initialScheduledFor={editingRecord?.scheduledFor}
        recipientLabel={editRecipientLabel}
        isGroup={Boolean(
          editingRecord?.messageType === "group" || editingRecord?.groupId,
        )}
        title="Edit Scheduled Message"
        submitLabel="Save Changes"
        onClose={() => setEditingRecord(null)}
        onConfirm={async ({ text, scheduledFor }) => {
          if (!editingRecord) return;
          const sid = String(editingRecord._id || editingRecord.id || "");
          await update(sid, { text, scheduledFor });
          toast.success("Scheduled message updated");
        }}
      />

      {/* Fullscreen Image Preview Modal */}
      <Modal
        visible={Boolean(previewImageUri)}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setPreviewImageUri(null)}
      >
        <View style={s.lightbox}>
          <Pressable
            onPress={() => setPreviewImageUri(null)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close photo preview"
            style={s.lightboxClose}
          >
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
          {previewImageUri && (
            <Image
              source={{ uri: previewImageUri }}
              style={s.lightboxImg}
              contentFit="contain"
            />
          )}
        </View>
      </Modal>
    </Screen>
  );
}

const s = StyleSheet.create({
  searchBarWrap: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  centerFill: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  listContent: {
    paddingTop: 14,
    paddingBottom: 18,
    paddingHorizontal: 16,
    flexGrow: 1,
    gap: 2,
  },
  scheduleCard: {
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 14,
    marginBottom: 10,
  },
  cardRecipientRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardRecipientName: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    includeFontPadding: false,
  },
  cardRecipientType: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    marginTop: 2,
    includeFontPadding: false,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: RADIUS.global,
  },
  statusText: {
    fontFamily: fonts.semiBold,
    fontSize: 10.5,
    includeFontPadding: false,
  },
  cardMessage: {
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 14,
  },
  cardScheduleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cardScheduleText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  recipientBanner: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: "100%",
  },
  recipientBannerText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    flexShrink: 1,
    includeFontPadding: false,
  },
  sheetPreview: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
    gap: 3,
  },
  sheetPreviewContext: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  sheetPreviewBody: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
  },
  sheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    includeFontPadding: false,
  },
  sheetSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
    marginTop: 2,
  },
  recipientRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderRadius: RADIUS.global,
  },
  recipientName: {
    fontFamily: fonts.semiBold,
    fontSize: 14.5,
    includeFontPadding: false,
  },
  recipientSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    marginTop: 1,
  },
  emptyRecipientText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 20,
  },
  lightbox: {
    flex: 1,
    backgroundColor: "#000000",
    justifyContent: "center",
  },
  lightboxClose: {
    position: "absolute",
    top: 48,
    right: 16,
    zIndex: 10,
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  lightboxImg: {
    width: "100%",
    height: "100%",
  },
});
