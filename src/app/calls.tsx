import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  BackHandler,
  DimensionValue,
  Easing,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  StyleProp,
  View,
  ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  ActionSheet,
  Avatar,
  EmptyState,
  SheetAction,
  Tint,
  fonts,
  listContentStyle,
  usePalette,
} from "../components/ui";
import { SairaText } from "../components/ui/SairaText";
import { Banner, HeaderPill, Segmented } from "../components/settings/settings";
import { SettingsHeader } from "../components/settings/SettingHeader";
import { useNotificationUnreadCount } from "../lib/notifications/notificationStore";
import { useCallHistory } from "../hooks/useCallHistory";
import { useToast } from "../hooks/useToast";
import { getAvatarTint } from "../lib/contacts/contactHelpers";
import type { CallHistoryItem } from "../lib/api/calls.api";
import { callingStore } from "../lib/calls/callingStore";
import { alpha } from "../theme/theme";
import { RADIUS } from "../theme/radius";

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
};
type CallSectionGroup = { key: string; calls: CallRow[] };
type ConfirmRequest = {
  title: string;
  message: string;
  actionLabel: string;
  run: () => Promise<void>;
};
const TABS = ["All", "Missed", "Incoming", "Outgoing"] as const;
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
        : {
            title: "No calls here",
            sub: "Your voice and video calls will show up here.",
          };

function ConfirmDialog({
  request,
  busy,
  onCancel,
  onConfirm,
}: {
  request: ConfirmRequest | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const p = usePalette();
  return (
    <Modal
      visible={!!request}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.dialogOverlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Close dialog"
        />
        <View
          style={[
            styles.dialog,
            { backgroundColor: p.card, borderColor: p.line },
          ]}
          accessibilityViewIsModal
        >
          <View
            style={[
              styles.dialogIcon,
              { backgroundColor: alpha(p.danger, 0.14) },
            ]}
          >
            <Ionicons name="trash-outline" size={24} color={p.danger} />
          </View>
          <SairaText style={[styles.dialogTitle, { color: p.text }]}>
            {request?.title}
          </SairaText>
          <SairaText style={[styles.dialogMessage, { color: p.muted }]}>
            {request?.message}
          </SairaText>
          <View style={styles.dialogActions}>
            <Pressable
              onPress={onCancel}
              disabled={busy}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.dialogButton,
                {
                  borderColor: p.line,
                  backgroundColor: pressed ? p.pressed : "transparent",
                  opacity: busy ? 0.5 : 1,
                },
              ]}
            >
              <SairaText style={[styles.dialogButtonText, { color: p.text }]}>
                Cancel
              </SairaText>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ busy }}
              style={({ pressed }) => [
                styles.dialogButton,
                {
                  borderColor: p.danger,
                  backgroundColor: p.danger,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <SairaText
                  style={[styles.dialogButtonText, { color: "#FFFFFF" }]}
                >
                  {request?.actionLabel}
                </SairaText>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function CallScreenSkeleton() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { backgroundColor: p.bg }]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <View
        style={[
          styles.settingsHeader,
          {
            paddingTop: insets.top + 6,
            backgroundColor: p.bg,
            borderBottomColor: p.line,
          },
        ]}
        accessibilityLabel="Loading calls"
        accessibilityState={{ busy: true }}
      >
        <View style={styles.settingsHeaderRow}>
          <View style={styles.settingsHeaderTitle}>
            <SettingsBone width={84} height={21} radius={7} />
            <SettingsBone width={128} height={12} radius={5} />
          </View>
          <View style={styles.settingsHeaderActions}>
            {[0, 1].map((key) => (
              <View
                key={key}
                style={[
                  styles.settingsHeaderButton,
                  { backgroundColor: p.surface, borderColor: p.line },
                ]}
              >
                <SettingsBone width={19} height={19} radius={6} />
              </View>
            ))}
          </View>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={listContentStyle}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.filterSkeleton,
            { backgroundColor: p.surface, borderColor: p.line },
          ]}
        >
          {[0, 1, 2, 3].map((key) => (
            <SettingsBone
              key={key}
              width="22%"
              height={25}
              radius={RADIUS.global}
            />
          ))}
        </View>
        {[0, 1].map((section) => (
          <View key={section}>
            <SettingsBone
              width={72}
              height={11}
              radius={4}
              style={styles.skeletonSectionLabel}
            />
            <View
              style={[
                styles.settingsCard,
                { borderColor: p.line, backgroundColor: p.card },
              ]}
            >
              {[0, 1, 2].map((key) => (
                <CallSkeletonRow key={key} last={key === 2} />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function SettingsBone({
  width,
  height,
  radius = 6,
  style,
}: {
  width: DimensionValue;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  const [pulse] = useState(() => new Animated.Value(0));
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);
  const opacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.55, 1],
  });
  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: alpha(p.muted, 0.18),
          opacity: reduceMotion ? 0.75 : opacity,
        },
        style,
      ]}
    />
  );
}

function CallSkeletonRow({ last = false }: { last?: boolean }) {
  const p = usePalette();
  return (
    <View
      style={styles.mainSettingsRow}
      accessibilityLabel="Loading call history"
    >
      <SettingsBone width={46} height={46} radius={RADIUS.full} />
      <View style={styles.mainSettingsCopy}>
        <SettingsBone width="58%" height={14} radius={5} />
        <SettingsBone width="82%" height={11} radius={4} />
      </View>
      <SettingsBone width={24} height={24} radius={RADIUS.full} />
      {!last && (
        <View
          style={[styles.mainSettingsDivider, { backgroundColor: p.line }]}
        />
      )}
    </View>
  );
}

const CallHistoryCard = React.memo(function CallHistoryCard({
  item,
  selected,
  last,
  onPress,
  onLongPress,
  onCall,
}: {
  item: CallRow;
  selected: boolean;
  last: boolean;
  onPress: () => void;
  onLongPress: () => void;
  onCall: () => void;
}) {
  const p = usePalette();
  const isMissed = item.directionLabel === "missed";
  const isProblem = ["missed", "rejected", "busy", "failed"].includes(
    item.status,
  );
  const signalColor = isProblem
    ? p.danger
    : item.status === "cancelled"
      ? p.muted
      : p.online;
  const status =
    item.status === "completed"
      ? item.direction === "incoming"
        ? "Incoming"
        : "Outgoing"
      : `${item.status[0]?.toUpperCase()}${item.status.slice(1)}`;
  // Time already sits under a day header, so drop the repeated "Yesterday, ".
  const meta = [
    status,
    item.day === "Yesterday" ? item.time.replace("Yesterday, ", "") : item.time,
    item.status === "completed" ? durationLabel(item.duration) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}. ${item.kind} call. ${meta}`}
      accessibilityState={{ selected }}
      accessibilityHint="Tap to open the conversation. Long press for call actions."
      style={({ pressed }) => [
        styles.mainSettingsRow,
        selected && { backgroundColor: alpha(p.primary, 0.08) },
        pressed && { backgroundColor: p.pressed },
      ]}
    >
      <View style={styles.callAvatarWrap}>
        <Avatar
          name={item.name}
          uri={item.user.avatar}
          tint={item.tint}
          size={46}
          sairaOnly
        />
        {selected && (
          <View
            style={[
              styles.selectedBadge,
              { backgroundColor: p.primary, borderColor: p.card },
            ]}
          >
            <Ionicons name="checkmark" size={12} color="#FFFFFF" />
          </View>
        )}
      </View>
      <View style={styles.mainSettingsCopy}>
        <SairaText
          style={[
            styles.mainSettingsTitle,
            { color: isMissed ? p.danger : p.text },
          ]}
          numberOfLines={1}
        >
          {item.name}
        </SairaText>
        <View style={styles.metaRow}>
          <Ionicons
            name={
              item.status === "failed"
                ? "alert-circle-outline"
                : item.direction === "incoming"
                  ? "arrow-down"
                  : "arrow-up"
            }
            size={13}
            color={signalColor}
            style={item.status === "failed" ? undefined : styles.directionArrow}
          />
          <SairaText
            style={[styles.mainSettingsSubtitle, { color: p.muted }]}
            numberOfLines={1}
          >
            {meta}
          </SairaText>
        </View>
      </View>
      <Pressable
        onPress={onCall}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`${item.kind === "video" ? "Video" : "Voice"} call ${item.name}`}
        style={({ pressed }) => [
          styles.callButton,
          pressed && { backgroundColor: alpha(p.primary, 0.16) },
        ]}
      >
        <Ionicons
          name={item.kind === "video" ? "videocam-outline" : "call-outline"}
          size={22}
          color={p.primary}
        />
      </Pressable>
      {!last && (
        <View
          style={[styles.mainSettingsDivider, { backgroundColor: p.line }]}
        />
      )}
    </Pressable>
  );
});

export default function Calls() {
  const router = useRouter();
  const p = usePalette();
  const go = useCallback(
    (path: string) => router.push(path as never),
    [router],
  );
  const unreadNotifications = useNotificationUnreadCount();
  const history = useCallHistory();
  const toast = useToast();
  const markMissedSeen = history.markMissedSeen;
  useEffect(() => {
    void markMissedSeen().catch((error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : "Couldn't mark missed calls as seen.",
      ),
    );
  }, [markMissedSeen, toast]);
  const [tab, setTab] = useState<Tab>("All");
  const [query, setQuery] = useState("");
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const selecting = selected.length > 0;
  useEffect(() => {
    if (!selecting) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        setSelected([]);
        return true;
      },
    );
    return () => subscription.remove();
  }, [selecting]);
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

  const filtered = useMemo(() => {
    const cleanQ = query.trim().toLowerCase();
    return calls.filter((item) => {
      if (tab === "Missed" && item.directionLabel !== "missed") return false;
      if (tab === "Incoming" && item.direction !== "incoming") return false;
      if (tab === "Outgoing" && item.direction !== "outgoing") return false;
      return item.name.toLowerCase().includes(cleanQ);
    });
  }, [calls, tab, query]);
  const sections = useMemo(
    () =>
      (["Today", "Yesterday", "Earlier"] as const)
        .map((day) => {
          const dayCalls = filtered.filter((item) => item.day === day);
          return {
            title: day,
            data: dayCalls.length ? [{ key: day, calls: dayCalls }] : [],
          };
        })
        .filter((section) => section.data.length),
    [filtered],
  );
  const quickDial = useMemo(() => {
    const seen = new Set<string>();
    return calls
      .filter((item) => !seen.has(item.user.id) && !!seen.add(item.user.id))
      .slice(0, 10);
  }, [calls]);
  const startCall = (item: CallRow, kind = item.kind) => {
    void callingStore
      .startCall(
        {
          id: item.user.id,
          name: item.user.fullName,
          avatar: item.user.avatar,
        },
        kind === "video" ? "video" : "audio",
      )
      .catch((error) =>
        toast.error(
          error instanceof Error ? error.message : "Could not start call.",
        ),
      );
  };
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const closeConfirm = () => {
    if (!confirmBusy) setConfirm(null);
  };
  const runConfirm = async () => {
    if (!confirm || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirm.run();
    } finally {
      setConfirmBusy(false);
      setConfirm(null);
    }
  };
  const errorText = (error: unknown, fallback: string) =>
    error instanceof Error ? error.message : fallback;
  const clearAll = () =>
    setConfirm({
      title: "Clear call history?",
      message: "All calls will be removed from your history.",
      actionLabel: "Clear",
      run: async () => {
        try {
          await history.clear();
          setSelected([]);
          toast.success("Call history cleared.");
        } catch (error) {
          toast.error(errorText(error, "Couldn't clear call history."));
        }
      },
    });
  const bulkDelete = () =>
    setConfirm({
      title: "Delete selected calls?",
      message: `${selected.length} ${selected.length === 1 ? "call" : "calls"} will be removed.`,
      actionLabel: "Delete",
      run: async () => {
        try {
          await history.bulkDelete(selected);
          setSelected([]);
          toast.success("Selected calls deleted.");
        } catch (error) {
          toast.error(errorText(error, "Couldn't delete calls."));
        }
      },
    });
  const deleteOne = (id: string) =>
    setConfirm({
      title: "Delete call?",
      message: "This call will be removed from your history.",
      actionLabel: "Delete",
      run: async () => {
        try {
          await history.deleteOne(id);
          setSelected((prev) => prev.filter((value) => value !== id));
          toast.success("Call deleted.");
        } catch (error) {
          toast.error(errorText(error, "Couldn't delete call."));
        }
      },
    });
  const toggleSelected = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id],
    );
  const empty = emptyCopy(tab);

  const initialHistoryLoading = !history.loaded && !history.error;
  if (initialHistoryLoading) return <CallScreenSkeleton />;

  return (
    <View style={[styles.screen, { backgroundColor: p.bg }]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <SettingsHeader
        title="Calls"
        subtitle={
          missedCount > 0
            ? `${missedCount} missed ${missedCount === 1 ? "call" : "calls"}`
            : "Recent calls"
        }
        query={query}
        onChangeQuery={setQuery}
        onBell={() => go("/notifications")}
        bellDot={unreadNotifications > 0}
        bellCount={unreadNotifications}
        searchPlaceholder="Search calls"
        searchAccessibilityLabel="Search calls"
        sairaOnly
      />
      <SectionList
        sections={sections}
        keyExtractor={(item: CallSectionGroup) => item.key}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[listContentStyle, styles.listBottomSpace]}
        refreshControl={
          <RefreshControl
            refreshing={history.refreshing}
            onRefresh={() => void history.refresh().catch(() => {})}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
        ListHeaderComponent={
          <View>
            <View style={styles.filterWrap}>
              <Segmented
                value={tab}
                onChange={setTab}
                options={TABS.map((value) => ({
                  value,
                  label:
                    value === "Missed" && missedCount > 0
                      ? `Missed ${missedCount}`
                      : value,
                }))}
              />
            </View>
            {history.error && history.items.length > 0 ? (
              <View style={styles.errorRow}>
                <Banner
                  tone="danger"
                  text={history.error || "Couldn’t load call history."}
                  sairaOnly
                />
                <HeaderPill
                  icon="refresh-outline"
                  label="Retry"
                  onPress={() => void history.refresh().catch(() => {})}
                />
              </View>
            ) : null}
            {!query && tab === "All" && quickDial.length > 0 ? (
              <>
                <SairaText
                  style={[styles.settingsSectionLabel, { color: p.muted }]}
                >
                  Quick dial
                </SairaText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.quickDialContent}
                >
                  {quickDial.map((person) => (
                    <Pressable
                      key={person.id}
                      onPress={() => startCall(person)}
                      accessibilityRole="button"
                      accessibilityLabel={`Call ${person.name}`}
                      style={({ pressed }) => [
                        styles.quickDialItem,
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Avatar
                        name={person.name}
                        uri={person.user.avatar}
                        tint={person.tint}
                        size={46}
                        sairaOnly
                      />
                      <SairaText
                        style={[styles.quickDialName, { color: p.text }]}
                        numberOfLines={1}
                      >
                        {person.name.split(" ")[0]}
                      </SairaText>
                    </Pressable>
                  ))}
                </ScrollView>
              </>
            ) : null}
            {selecting ? (
              <View
                style={[
                  styles.selectionBar,
                  { backgroundColor: p.card, borderColor: p.line },
                ]}
              >
                <Pressable
                  onPress={() => setSelected([])}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel selection"
                >
                  <Ionicons name="close" size={22} color={p.text} />
                </Pressable>
                <SairaText style={[styles.selectionText, { color: p.text }]}>
                  {selected.length} selected
                </SairaText>
                <Pressable
                  onPress={bulkDelete}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Delete selected calls"
                >
                  <Ionicons name="trash" size={21} color={p.danger} />
                </Pressable>
              </View>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <SairaText style={[styles.sectionTitle, { color: p.muted }]}>
              {section.title}
            </SairaText>
            {!selecting && section.title === sections[0]?.title ? (
              <Pressable
                onPress={clearAll}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Clear call history"
                style={({ pressed }) => pressed && { opacity: 0.6 }}
              >
                <SairaText style={[styles.clearText, { color: p.primary }]}>
                  Clear history
                </SairaText>
              </Pressable>
            ) : null}
          </View>
        )}
        renderItem={({ item }: { item: CallSectionGroup }) => (
          <View
            style={[
              styles.settingsCard,
              { borderColor: p.line, backgroundColor: p.card },
            ]}
          >
            {item.calls.map((call, index) => (
              <CallHistoryCard
                key={call.id}
                item={call}
                selected={selected.includes(call.id)}
                last={index === item.calls.length - 1}
                onPress={() =>
                  selected.length
                    ? toggleSelected(call.id)
                    : go(`/chat/${call.user.id}`)
                }
                onLongPress={() =>
                  selected.length
                    ? toggleSelected(call.id)
                    : setSheetId(call.id)
                }
                onCall={() =>
                  selected.length ? toggleSelected(call.id) : startCall(call)
                }
              />
            ))}
          </View>
        )}
        ListEmptyComponent={
          history.loading ? (
            <View style={styles.loadingRows}>
              {[0, 1].map((section) => (
                <View key={section}>
                  <SettingsBone
                    width={72}
                    height={11}
                    radius={4}
                    style={styles.skeletonSectionLabel}
                  />
                  <View
                    style={[
                      styles.settingsCard,
                      { borderColor: p.line, backgroundColor: p.card },
                    ]}
                  >
                    {[0, 1, 2].map((key) => (
                      <CallSkeletonRow key={key} last={key === 2} />
                    ))}
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <>
              <EmptyState
                icon={query ? "search" : "call-outline"}
                title={
                  history.error
                    ? "Couldn’t load calls"
                    : query
                      ? `No results for “${query.trim()}”`
                      : empty.title
                }
                subtitle={
                  history.error
                    ? history.error
                    : query
                      ? "Check the spelling or try a different name."
                      : empty.sub
                }
              />
              {history.error ? (
                <View style={styles.emptyAction}>
                  <HeaderPill
                    icon="refresh-outline"
                    label="Try again"
                    onPress={() => void history.refresh().catch(() => {})}
                  />
                </View>
              ) : null}
            </>
          )
        }
        ListFooterComponent={
          history.loadingMore ? (
            <View
              style={[
                styles.settingsCard,
                { borderColor: p.line, backgroundColor: p.card, marginTop: 16 },
              ]}
            >
              {[0, 1].map((key) => (
                <CallSkeletonRow key={key} last={key === 1} />
              ))}
            </View>
          ) : undefined
        }
        onEndReached={() => void history.loadMore().catch(() => {})}
        onEndReachedThreshold={0.35}
      />
      {!selecting && (
        <Pressable
          onPress={() => go("/new-chat")}
          accessibilityRole="button"
          accessibilityLabel="New call"
          style={({ pressed }) => [
            styles.fab,
            {
              backgroundColor: p.primary,
              transform: [{ scale: pressed ? 0.95 : 1 }],
            },
          ]}
        >
          <Ionicons name="add" size={28} color="#FFFFFF" />
        </Pressable>
      )}
      <ActionSheet
        visible={!!sheetCall}
        onClose={() => setSheetId(null)}
        title={sheetCall?.name}
        subtitle={sheetCall?.directionLabel}
        avatar={
          sheetCall ? (
            <Avatar
              name={sheetCall.name}
              uri={sheetCall.user.avatar}
              tint={sheetCall.tint}
              size={42}
              sairaOnly
            />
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
      <ConfirmDialog
        request={confirm}
        busy={confirmBusy}
        onCancel={closeConfirm}
        onConfirm={() => void runConfirm()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  settingsHeader: {
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  settingsHeaderRow: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
  },
  settingsHeaderTitle: { flex: 1, minWidth: 0, marginRight: 12, gap: 5 },
  settingsHeaderActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  settingsHeaderButton: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  filterWrap: { marginTop: 16, marginHorizontal: 16 },
  filterSkeleton: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 5,
    marginTop: 16,
    marginHorizontal: 16,
    padding: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
  },
  listBottomSpace: { paddingBottom: 90 },
  selectionBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    height: 48,
    marginTop: 14,
    marginHorizontal: 16,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  selectionText: { flex: 1, fontFamily: fonts.semiBold, fontSize: 14 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 22,
    marginBottom: 8,
    paddingHorizontal: 22,
  },
  sectionTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    includeFontPadding: false,
  },
  clearText: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  fab: {
    position: "absolute",
    right: 18,
    bottom: 14,
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    elevation: 6,
    shadowColor: "#000000",
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  dialogOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  dialog: {
    width: "100%",
    maxWidth: 340,
    alignItems: "center",
    padding: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    elevation: 12,
  },
  dialogIcon: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 17,
    lineHeight: 23,
    textAlign: "center",
    marginTop: 14,
  },
  dialogMessage: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 6,
  },
  dialogActions: { flexDirection: "row", gap: 10, marginTop: 22 },
  dialogButton: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  dialogButtonText: { fontFamily: fonts.semiBold, fontSize: 14 },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
    marginHorizontal: 16,
  },
  quickDialContent: { gap: 14, paddingHorizontal: 22, paddingBottom: 4 },
  quickDialItem: { alignItems: "center", gap: 5, width: 54 },
  quickDialName: { fontFamily: fonts.medium, fontSize: 10.5, lineHeight: 15 },
  settingsSectionLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginTop: 24,
    marginBottom: 8,
    paddingHorizontal: 22,
    includeFontPadding: false,
  },
  settingsCard: {
    marginHorizontal: 16,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  mainSettingsRow: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    minHeight: 68,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  mainSettingsCopy: { flex: 1, minWidth: 0, marginLeft: 12, gap: 1 },
  mainSettingsTitle: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    includeFontPadding: false,
  },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  directionArrow: { transform: [{ rotate: "45deg" }] },
  mainSettingsSubtitle: {
    flexShrink: 1,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: false,
  },
  mainSettingsDivider: {
    position: "absolute",
    left: 72,
    right: 14,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  callAvatarWrap: { position: "relative", width: 46, height: 46 },
  selectedBadge: {
    position: "absolute",
    right: -3,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  callButton: {
    width: 42,
    height: 42,
    marginLeft: 8,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyAction: { alignItems: "flex-end", marginHorizontal: 16, marginTop: 8 },
  loadingRows: { gap: 0 },
  skeletonSectionLabel: { marginTop: 24, marginBottom: 8, marginLeft: 22 },
});
