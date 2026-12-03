import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  SectionList,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  ActionSheet,
  Avatar,
  DANGER,
  EmptyState,
  Fab,
  HeaderButton,
  ListRow,
  ONLINE,
  PreviewText,
  RowMeta,
  Screen,
  ScreenTop,
  SearchBar,
  SectionHeader,
  Separator,
  SheetAction,
  StripItem,
  StripSection,
  TabPills,
  Tint,
  colors,
  listContentStyle,
  rowIconStyle,
  useReduceMotion,
  useScrolled,
} from "../components/ui";
import { useNotificationUnreadCount } from "../lib/notifications/notificationStore";
import { useCallHistory } from "../hooks/useCallHistory";
import { useToast } from "../hooks/useToast";
import { getAvatarTint } from "../lib/contacts/contactHelpers";
import type { CallHistoryItem } from "../lib/api/calls.api";
import { type GroupCallHistoryItem, groupsApi } from "../lib/api/groups.api";
import { useGroupsStore } from "../hooks/useGroups";

type Direction = "incoming" | "outgoing" | "missed";
type CallKind = "voice" | "video";
type CallRow = CallHistoryItem & {
  name: string;
  directionLabel: Direction;
  kind: CallKind;
  time: string;
  day: "Today" | "Yesterday" | "Earlier";
  tint: Tint;
  online?: boolean;
  isGroupCall?: boolean;
  groupId?: string;
  participantCount?: number;
};
const TABS = ["All", "Missed", "Incoming", "Outgoing", "Groups"] as const;
type Tab = (typeof TABS)[number];
const formatTime = (value: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  const day = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const targetDay = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
  const time = date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  return targetDay === day
    ? time
    : targetDay === day - 86400000
      ? `Yesterday, ${time}`
      : date.toLocaleString([], {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
};
const durationLabel = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const emptyCopy = (tab: Tab) =>
  tab === "Missed"
    ? { title: "No missed calls", sub: "You're all caught up." }
    : tab === "Incoming"
      ? { title: "No incoming calls", sub: "Calls you receive show up here." }
      : tab === "Outgoing"
        ? { title: "No outgoing calls", sub: "Start a call to see it here." }
        : tab === "Groups"
          ? { title: "No group calls", sub: "Group audio & video call history appears here." }
          : {
              title: "No calls here",
              sub: "Your voice and video calls will show up here.",
            };

export default function Calls() {
  const router = useRouter();
  const go = useCallback(
    (path: string) => router.push(path as never),
    [router],
  );
  const reduceMotion = useReduceMotion();
  const { scrolled, onScroll } = useScrolled();
  const unreadNotifications = useNotificationUnreadCount();
  const history = useCallHistory();
  const toast = useToast();
  useEffect(() => {
    void history
      .markMissedSeen()
      .catch((error) =>
        toast.error(
          error instanceof Error
            ? error.message
            : "Couldn't mark missed calls as seen.",
        ),
      );
  }, [history.markMissedSeen, toast]);
  const [tab, setTab] = useState<Tab>("All");
  const [query, setQuery] = useState("");
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const groupsState = useGroupsStore();
  const [groupCalls, setGroupCalls] = useState<GroupCallHistoryItem[]>([]);
  const [loadingGroupCalls, setLoadingGroupCalls] = useState(false);

  const loadGroupCalls = useCallback(async () => {
    setLoadingGroupCalls(true);
    try {
      const items = await groupsApi.getMyGroupCallHistory({ limit: 50 });
      setGroupCalls(items);
    } catch {
      // ignore background error; direct calls stay usable
    } finally {
      setLoadingGroupCalls(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "Groups") {
      void loadGroupCalls();
    }
  }, [tab, loadGroupCalls]);
  const calls = useMemo<CallRow[]>(
    () =>
      history.items.map((item) => {
        const date = item.endedAt || item.startedAt;
        const dateObj = date ? new Date(date) : new Date(0);
        const today = new Date();
        const day =
          dateObj.toDateString() === today.toDateString()
            ? "Today"
            : dateObj.toDateString() ===
                new Date(
                  today.getFullYear(),
                  today.getMonth(),
                  today.getDate() - 1,
                ).toDateString()
              ? "Yesterday"
              : "Earlier";
        const directionLabel =
          item.status === "missed" && item.direction === "incoming"
            ? "missed"
            : item.direction;
        return {
          ...item,
          name: item.user.fullName,
          directionLabel,
          kind: item.type === "video" ? "video" : "voice",
          time: formatTime(date),
          day,
          tint: getAvatarTint(item.user.id || item.id),
        };
      }),
    [history.items],
  );
  const missedCount = history.missedUnseenCount;
  const sheetCall = calls.find((item) => item.id === sheetId) ?? null;

  const groupCallRows = useMemo<CallRow[]>(
    () =>
      groupCalls.map((gc) => {
        const grp = groupsState.groups.find((g) => String(g.id) === String(gc.groupId));
        const date = gc.endedAt || gc.startedAt;
        const dateObj = date ? new Date(date) : new Date(0);
        const today = new Date();
        const day =
          dateObj.toDateString() === today.toDateString()
            ? "Today"
            : dateObj.toDateString() ===
                new Date(
                  today.getFullYear(),
                  today.getMonth(),
                  today.getDate() - 1,
                ).toDateString()
              ? "Yesterday"
              : "Earlier";
        const dir: Direction = gc.startedByMe ? "outgoing" : "incoming";
        return {
          id: gc.id,
          callId: gc.id,
          direction: dir,
          type: gc.type,
          status: gc.status as CallHistoryItem["status"],
          duration: gc.duration,
          activeDuration: gc.duration,
          holdDuration: 0,
          holdCycles: 0,
          holdOwnerId: null,
          holdStartedAt: null,
          holdStateVersion: 0,
          startedAt: gc.startedAt,
          answeredAt: null,
          endedAt: gc.endedAt ?? null,
          seen: true,
          seenAt: null,
          user: {
            id: gc.groupId,
            fullName: grp?.name || "Group Call",
            avatar: grp?.avatar || "",
          },
          name: grp?.name || "Group Call",
          directionLabel: dir,
          kind: gc.type === "video" ? "video" : "voice",
          time: formatTime(date),
          day,
          tint: getAvatarTint(gc.groupId || gc.id),
          isGroupCall: true,
          groupId: gc.groupId,
          participantCount: gc.participantCount,
        };
      }),
    [groupCalls, groupsState.groups],
  );

  const filtered = useMemo(() => {
    const cleanQ = query.trim().toLowerCase();
    if (tab === "Groups") {
      return groupCallRows.filter((item) =>
        item.name.toLowerCase().includes(cleanQ),
      );
    }
    return calls.filter((item) => {
      if (tab === "Missed" && item.directionLabel !== "missed") return false;
      if (tab === "Incoming" && item.direction !== "incoming") return false;
      if (tab === "Outgoing" && item.direction !== "outgoing") return false;
      return item.name.toLowerCase().includes(cleanQ);
    });
  }, [calls, groupCallRows, tab, query]);
  const sections = useMemo(
    () =>
      (["Today", "Yesterday", "Earlier"] as const)
        .map((day) => ({
          title: day,
          data: filtered.filter((item) => item.day === day),
        }))
        .filter((section) => section.data.length),
    [filtered],
  );
  const quickDial = useMemo(() => {
    const seen = new Set<string>();
    return calls.filter(
      (item) => !seen.has(item.user.id) && !!seen.add(item.user.id),
    );
  }, [calls]);
  const startCall = (item: CallRow, kind = item.kind) =>
    go(
      kind === "video"
        ? `/video-call/${item.user.id}`
        : `/call/${item.user.id}`,
    );
  const clearAll = () =>
    Alert.alert(
      "Clear call history?",
      "All calls will be removed from your history.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: () => {
            void history
              .clear()
              .then(() => toast.success("Call history cleared."))
              .catch((error) =>
                toast.error(
                  error instanceof Error
                    ? error.message
                    : "Couldn't clear call history.",
                ),
              );
          },
        },
      ],
    );
  const bulkDelete = () =>
    Alert.alert(
      "Delete selected calls?",
      `${selected.length} calls will be removed.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void history
              .bulkDelete(selected)
              .then(() => {
                setSelected([]);
                toast.success("Selected calls deleted.");
              })
              .catch((error) =>
                toast.error(
                  error instanceof Error
                    ? error.message
                    : "Couldn't delete calls.",
                ),
              );
          },
        },
      ],
    );
  const deleteOne = (id: string) =>
    Alert.alert(
      "Delete call?",
      "This call will be removed from your history.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void history
              .deleteOne(id)
              .then(() => toast.success("Call deleted."))
              .catch((error) =>
                toast.error(
                  error instanceof Error
                    ? error.message
                    : "Couldn't delete call.",
                ),
              );
          },
        },
      ],
    );
  const toggleSelected = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id],
    );
  const empty = emptyCopy(tab);

  return (
    <Screen>
      <ScreenTop
        title={selected.length ? `${selected.length} selected` : "Calls"}
        subtitle={`${missedCount} missed ${missedCount === 1 ? "call" : "calls"}`}
        scrolled={scrolled}
        actions={
          <>
            {history.error ? (
              <HeaderButton
                icon="refresh"
                label="Retry loading calls"
                onPress={() => {
                  void history.refresh().catch(() => {});
                }}
              />
            ) : null}
            {selected.length > 0 ? (
              <HeaderButton
                icon="trash-outline"
                label="Delete selected calls"
                onPress={bulkDelete}
              />
            ) : history.items.length > 0 ? (
              <HeaderButton
                icon="trash-outline"
                label="Clear call history"
                onPress={clearAll}
              />
            ) : null}
            <HeaderButton
              icon="notifications-outline"
              label="Notifications"
              onPress={() => go("/notifications")}
              badgeCount={unreadNotifications}
            />
          </>
        }
      >
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Search calls"
          label="Search calls"
        />
        <TabPills
          tabs={TABS}
          active={tab}
          onChange={setTab}
          badges={{ Missed: missedCount }}
          badgeTone="danger"
        />
      </ScreenTop>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        onScroll={onScroll}
        onEndReached={() => {
          void history.loadMore().catch(() => {});
        }}
        onEndReachedThreshold={0.35}
        refreshControl={
          <RefreshControl
            refreshing={tab === "Groups" ? loadingGroupCalls : history.refreshing}
            onRefresh={() => {
              if (tab === "Groups") {
                void loadGroupCalls();
              } else {
                void history.refresh().catch(() => {});
              }
            }}
          />
        }
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={listContentStyle}
        ListHeaderComponent={
          !query && tab === "All" && quickDial.length ? (
            <StripSection title="Quick dial">
              {quickDial.map((person) => (
                <StripItem
                  key={person.id}
                  label={person.name.split(" ")[0]}
                  accessibilityLabel={`Call ${person.name}`}
                  onPress={() => startCall(person)}
                  avatar={
                    <Avatar name={person.name} tint={person.tint} size={46} />
                  }
                />
              ))}
            </StripSection>
          ) : undefined
        }
        renderSectionHeader={({ section }) => (
          <SectionHeader title={section.title} count={section.data.length} />
        )}
        renderItem={({ item, index }) => {
          const missed = item.directionLabel === "missed";
          const incoming = item.direction === "incoming";
          return (
            <ListRow
              index={index}
              reduceMotion={reduceMotion}
              avatar={
                <Avatar
                  name={item.name}
                  tint={item.tint}
                  online={item.online}
                />
              }
              title={selected.includes(item.id) ? `✓ ${item.name}` : item.name}
              titleDanger={missed}
              time={item.time}
              onPress={() =>
                item.isGroupCall && item.groupId
                  ? go(`/group/${encodeURIComponent(item.groupId)}`)
                  : selected.length
                    ? toggleSelected(item.id)
                    : go(`/chat/${item.user.id}`)
              }
              onLongPress={() =>
                item.isGroupCall
                  ? item.groupId && go(`/group-info/${encodeURIComponent(item.groupId)}`)
                  : selected.length
                    ? toggleSelected(item.id)
                    : setSheetId(item.id)
              }
              accessibilityHint="Tap to open chat. Long press to select"
              accessibilityLabel={`${item.name}. ${item.directionLabel} ${item.kind} call. ${item.time}`}
            >
              <Ionicons
                name={incoming ? "arrow-down" : "arrow-up"}
                size={13}
                color={missed ? DANGER : ONLINE}
                style={[rowIconStyle, { transform: [{ rotate: "45deg" }] }]}
              />
              <PreviewText>
                {item.isGroupCall
                  ? `${item.kind === "video" ? "Group video" : "Group audio"} · ${item.participantCount ?? 0} participant(s) · ${durationLabel(item.duration)}`
                  : missed
                    ? `Missed ${item.kind} call`
                    : item.status === "completed"
                      ? `${incoming ? "Incoming" : "Outgoing"} ${item.kind} · ${durationLabel(item.duration)}`
                      : `${item.status[0]?.toUpperCase()}${item.status.slice(1)} ${item.kind} call`}
              </PreviewText>
              <RowMeta>
                <Ionicons
                  name={
                    item.kind === "video" ? "videocam-outline" : "call-outline"
                  }
                  size={17}
                  color={missed ? DANGER : colors.primary}
                />
              </RowMeta>
            </ListRow>
          );
        }}
        ItemSeparatorComponent={Separator}
        ListFooterComponent={
          history.loadingMore ? (
            <ActivityIndicator
              color={colors.primary}
              style={{ paddingVertical: 16 }}
            />
          ) : undefined
        }
        ListEmptyComponent={
          history.loading ? (
            <ActivityIndicator
              color={colors.primary}
              style={{ paddingVertical: 36 }}
            />
          ) : (
            <EmptyState
              icon={query ? "search" : "call-outline"}
              title={
                history.error
                  ? "Couldn't load calls"
                  : query
                    ? `No results for “${query.trim()}”`
                    : empty.title
              }
              subtitle={
                history.error ||
                (query
                  ? "Check the spelling or try a different name."
                  : empty.sub)
              }
            />
          )
        }
      />
      <Fab icon="call" label="Start new call" onPress={() => go("/new-chat")} />
      <ActionSheet
        visible={!!sheetCall}
        onClose={() => setSheetId(null)}
        title={sheetCall?.name}
        subtitle={sheetCall?.directionLabel}
        avatar={
          sheetCall ? (
            <Avatar name={sheetCall.name} tint={sheetCall.tint} size={42} />
          ) : undefined
        }
      >
        {sheetCall && (
          <>
            <SheetAction
              icon="call"
              label="Voice call"
              onPress={() => {
                startCall(sheetCall, "voice");
                setSheetId(null);
              }}
            />
            <SheetAction
              icon="videocam"
              label="Video call"
              onPress={() => {
                startCall(sheetCall, "video");
                setSheetId(null);
              }}
            />
            <SheetAction
              icon="checkmark-circle-outline"
              label={
                selected.includes(sheetCall.id)
                  ? "Deselect"
                  : "Select for bulk delete"
              }
              onPress={() => {
                toggleSelected(sheetCall.id);
                setSheetId(null);
              }}
            />
            <SheetAction
              icon="trash"
              label="Delete from history"
              danger
              onPress={() => {
                const id = sheetCall.id;
                setSheetId(null);
                deleteOne(id);
              }}
            />
          </>
        )}
      </ActionSheet>
    </Screen>
  );
}
