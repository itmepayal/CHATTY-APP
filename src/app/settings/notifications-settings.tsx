import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../../components/ui/SairaText";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, AppState, BackHandler, Image, Modal, Platform, Pressable, RefreshControl, StyleSheet, Switch, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { alpha } from "../../theme/theme";
import { Text, fonts, usePalette, secondaryFonts} from "../../components/ui";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  Page,
  SUCCESS,
  WARN,
  DANGER,
} from "../../components/settings/settings";
import { NotificationVolumeSlider } from "../../components/notifications/NotificationVolumeSlider";
import { QuietHoursTimePickerModal } from "../../components/notifications/QuietHoursTimePickerModal";
import type { PreviewPrivacy } from "../../lib/api/notifications.api";
import {
  QUIET_HOURS_DAY_OPTIONS,
  expandQuietHoursDays,
  formatScheduleTime,
  toggleQuietHoursDay,
} from "../../lib/notifications/notificationHelpers";
import {
  getNativeNotificationPermission,
  openSystemNotificationSettings,
  requestNativeNotificationPermission,
  type NotificationPermissionState,
} from "../../lib/notifications/notificationPermissions";
import {
  CALL_RINGTONES,
  MESSAGE_RINGTONES,
  formatNotificationPreview,
  playCallRingtonePreview,
  playMessagePreview,
  stopPreviewAudio,
  triggerNotificationHaptic,
} from "../../lib/notifications/notificationSoundService";
import type {
  CallRingtoneId,
  MessageRingtoneId,
} from "../../lib/notifications/notificationLocalPrefs";
import {
  notificationSettingsStore,
  useNotificationSettingsStore,
} from "../../lib/notifications/notificationSettingsStore";
import { useToast } from "../../hooks/useToast";

/* ───────────────────────────── Constants ───────────────────────────── */

const ACCENT = {
  blue: "#2563EB",
  green: "#059669",
  teal: "#0D9488",
  sky: "#0284C7",
  violet: "#7C3AED",
  amber: "#D97706",
  pink: "#DB2777",
  orange: "#EA580C",
  red: "#DC2626",
} as const;

const PREVIEW_OPTIONS: readonly {
  id: PreviewPrivacy;
  title: string;
  desc: string;
  sampleSender: string;
  sampleBody: string;
}[] = [
  {
    id: "full",
    title: "Full preview",
    desc: "Sender name, avatar, and message snippet are visible.",
    sampleSender: "Alex Rivera",
    sampleBody: "Hey, are you free for the design sync?",
  },
  {
    id: "sender_only",
    title: "Sender only",
    desc: "Sender name is shown; message content is redacted.",
    sampleSender: "Alex Rivera",
    sampleBody: "Hey, are you free for the design sync?",
  },
  {
    id: "hidden",
    title: "Hidden",
    desc: "All sender and message details are completely hidden.",
    sampleSender: "Alex Rivera",
    sampleBody: "Hey, are you free for the design sync?",
  },
];

const DND_DURATIONS: readonly { label: string; hours: number }[] = [
  { label: "1 hour", hours: 1 },
  { label: "8 hours", hours: 8 },
  { label: "24 hours", hours: 24 },
  { label: "Until turned off", hours: -1 },
];

const TIMELINE_LABELS = ["12 AM", "6 AM", "12 PM", "6 PM", "12 AM"] as const;
const MINUTES_IN_DAY = 24 * 60;

type Tone = "info" | "success" | "warn" | "danger";
type TonePickerState = null | { kind: "message" } | { kind: "call" };
type IconName = React.ComponentProps<typeof Ionicons>["name"];

/* ───────────────────────────── Helpers ───────────────────────────── */

function parseMinutes(hhmm: string | null | undefined, fallback: number) {
  if (!hhmm || typeof hhmm !== "string") return fallback;
  const [h, m] = hhmm.split(":").map((n) => Number.parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
  return Math.min(Math.max(h * 60 + m, 0), MINUTES_IN_DAY);
}

function pct(minutes: number) {
  return `${(minutes / MINUTES_IN_DAY) * 100}%` as `${number}%`;
}

/* ─────────────────────── Local UI building blocks ─────────────────────── */

function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  return (
    <View
      style={[st.card, { backgroundColor: p.card, borderColor: p.line }, style]}
    >
      {children}
    </View>
  );
}

function Divider({ inset = true }: { inset?: boolean }) {
  const p = usePalette();
  return (
    <View
      style={[
        st.divider,
        { backgroundColor: p.line, marginLeft: inset ? 64 : 0 },
      ]}
    />
  );
}

function IconTile({
  name,
  color,
  size = 36,
  muted = false,
}: {
  name: IconName;
  color: string;
  size?: number;
  muted?: boolean;
}) {
  const p = usePalette();
  return (
    <View
      style={[
        st.iconTile,
        {
          width: size,
          height: size,
          borderRadius: RADIUS.global,
          backgroundColor: muted ? p.surface : alpha(color, 0.13),
        },
      ]}
    >
      <Ionicons
        name={name}
        size={size * 0.52}
        color={muted ? p.muted : color}
      />
    </View>
  );
}

/** Section label sits outside the card (iOS-style grouped list). */
function Group({
  title,
  description,
  hint,
  hintTone = "muted",
  children,
}: {
  title: string;
  description?: string;
  hint?: string;
  hintTone?: "muted" | "warn" | "primary";
  children: React.ReactNode;
}) {
  const p = usePalette();
  const hintColor =
    hintTone === "warn" ? WARN : hintTone === "primary" ? p.primary : p.muted;
  return (
    <View style={st.group}>
      <View style={st.groupHeader}>
        <View style={st.groupHeaderTop}>
          <SairaText style={[st.groupTitle, { color: p.text }]}>{title}</SairaText>
          {hint ? (
            <View
              style={[st.hintPill, { backgroundColor: alpha(hintColor, 0.12) }]}
            >
              <SairaText style={[st.hintPillText, { color: hintColor }]}>
                {hint}
              </SairaText>
            </View>
          ) : null}
        </View>
        {description ? (
          <SairaText style={[st.groupDesc, { color: p.muted }]}>{description}</SairaText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function SwitchRow({
  icon,
  color,
  label,
  sub,
  value,
  onValueChange,
  disabled,
  mutedIcon,
}: {
  icon: IconName;
  color: string;
  label: string;
  sub?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
  mutedIcon?: boolean;
}) {
  const p = usePalette();
  return (
    <View style={[st.row, disabled && { opacity: 0.5 }]}>
      <IconTile name={icon} color={color} muted={mutedIcon} />
      <View style={st.rowBody}>
        <SairaText style={[st.rowLabel, { color: p.text }]}>{label}</SairaText>
        {sub ? (
          <SairaText style={[st.rowSub, { color: p.muted }]}>{sub}</SairaText>
        ) : null}
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        trackColor={{ false: p.line, true: p.primary }}
        thumbColor="#FFFFFF"
        ios_backgroundColor={p.line}
        accessibilityLabel={label}
      />
    </View>
  );
}

function SelectRow({
  icon,
  color,
  label,
  sub,
  value,
  onPress,
  disabled,
}: {
  icon: IconName;
  color: string;
  label: string;
  sub?: string;
  value: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      style={({ pressed }) => [
        st.row,
        disabled && { opacity: 0.5 },
        pressed && { backgroundColor: alpha(p.primary, 0.05) },
      ]}
    >
      <IconTile name={icon} color={color} />
      <View style={st.rowBody}>
        <SairaText style={[st.rowLabel, { color: p.text }]}>{label}</SairaText>
        {sub ? (
          <SairaText style={[st.rowSub, { color: p.muted }]}>{sub}</SairaText>
        ) : null}
      </View>
      <View style={st.selectValueWrap}>
        <SairaText style={[st.selectValue, { color: p.text2 }]} numberOfLines={1}>
          {value}
        </SairaText>
        <Ionicons name="chevron-forward" size={16} color={p.muted} />
      </View>
    </Pressable>
  );
}

function Chip({
  label,
  selected,
  onPress,
  disabled,
  accessibilityLabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        st.chip,
        {
          backgroundColor: selected ? p.primary : p.surface,
          borderColor: selected ? p.primary : p.line,
        },
        disabled && { opacity: 0.6 },
        pressed && { opacity: 0.8 },
      ]}
    >
      <SairaText style={[st.chipText, { color: selected ? p.onPrimary : p.text2 }]}>
        {label}
      </SairaText>
    </Pressable>
  );
}

/** Compact status tile used in the hero summary grid. */
function StatusTile({
  icon,
  label,
  value,
  active,
}: {
  icon: IconName;
  label: string;
  value: string;
  active: boolean;
}) {
  const p = usePalette();
  const color = active ? p.primary : p.muted;
  return (
    <View
      style={[
        st.statusTile,
        {
          backgroundColor: active ? alpha(p.primary, 0.08) : p.surface,
          borderColor: active ? alpha(p.primary, 0.22) : p.line,
        },
      ]}
    >
      <Ionicons name={icon} size={16} color={color} />
      <View style={st.flexShrink}>
        <SairaText
          style={[st.statusTileLabel, { color: p.muted }]}
          numberOfLines={1}
        >
          {label}
        </SairaText>
        <SairaText style={[st.statusTileValue, { color: p.text }]} numberOfLines={1}>
          {value}
        </SairaText>
      </View>
    </View>
  );
}

/** 24-hour bar that visualises the quiet-hours window (supports overnight). */
function QuietTimeline({
  start,
  end,
}: {
  start: string | null | undefined;
  end: string | null | undefined;
}) {
  const p = usePalette();
  const s = parseMinutes(start, 22 * 60);
  const e = parseMinutes(end, 8 * 60);

  const segments: { left: number; width: number }[] = [];
  if (s < e) {
    segments.push({ left: s, width: e - s });
  } else if (s > e) {
    segments.push({ left: s, width: MINUTES_IN_DAY - s });
    if (e > 0) segments.push({ left: 0, width: e });
  }

  return (
    <View
      style={st.tlWrap}
      accessible
      accessibilityLabel="Quiet hours timeline"
    >
      <View
        style={[
          st.tlTrack,
          { backgroundColor: p.surface, borderColor: p.line },
        ]}
      >
        {segments.map((seg, i) => (
          <View
            key={i}
            style={[
              st.tlSeg,
              {
                left: pct(seg.left),
                width: pct(seg.width),
                backgroundColor: alpha(p.primary, 0.85),
              },
            ]}
          />
        ))}
      </View>
      <View style={st.tlLabels}>
        {TIMELINE_LABELS.map((l, i) => (
          <SairaText key={`${l}-${i}`} style={[st.tlLabel, { color: p.muted }]}>
            {l}
          </SairaText>
        ))}
      </View>
    </View>
  );
}

/* ───────────────────────────── Screen ───────────────────────────── */

export default function NotificationsSettings() {
  const router = useRouter();
  const p = usePalette();
  const toast = useToast();

  const {
    settings,
    preferences,
    localPrefs,
    mutedItems,
    loading,
    refreshing,
    loadingMuted,
    savingCount,
    lastSavedAt,
    isLoaded,
    offline,
    error,
    saveError,
    mutedError,
  } = useNotificationSettingsStore();

  const saving = savingCount > 0;
  const masterActive =
    settings.masterEnabled !== false && preferences.masterEnabled !== false;

  const [permissionState, setPermissionState] =
    useState<NotificationPermissionState>("prompt");
  const [showSavedFeedback, setShowSavedFeedback] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testPreviewBanner, setTestPreviewBanner] = useState<{
    title: string;
    body: string;
    showAvatarInitial: boolean;
  } | null>(null);
  const [mutedSearch, setMutedSearch] = useState("");
  const [playingRingtonePreview, setPlayingRingtonePreview] = useState(false);
  const [tonePicker, setTonePicker] = useState<TonePickerState>(null);
  const [timePickerTarget, setTimePickerTarget] = useState<
    null | "start" | "end"
  >(null);

  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const testTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ringtoneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNotice = useCallback(
    (tone: Tone, text: string, durationMs = 3500) => {
      const mapped =
        tone === "danger" ? "error" : tone === "warn" ? "warning" : tone;
      toast.show({ type: mapped, message: text, duration: durationMs });
    },
    [toast],
  );

  // "Saved" indicator only after an actual save completes
  useEffect(() => {
    if (!lastSavedAt || saving) {
      if (saving) setShowSavedFeedback(false);
      return;
    }
    setShowSavedFeedback(true);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => {
      setShowSavedFeedback(false);
    }, 2000);
  }, [lastSavedAt, saving]);

  const syncPermission = useCallback(async () => {
    const next = await getNativeNotificationPermission();
    setPermissionState(next);
    return next;
  }, []);

  const handleBack = useCallback(() => {
    stopPreviewAudio();
    setPlayingRingtonePreview(false);
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings" as never);
    }
    return true;
  }, [router]);

  const handleBackRef = useRef(handleBack);
  handleBackRef.current = handleBack;

  useFocusEffect(
    useCallback(() => {
      void notificationSettingsStore.loadSettings({ refresh: false });
      void syncPermission();

      const appSub = AppState?.addEventListener?.("change", (nextState) => {
        if (nextState === "active") {
          void syncPermission();
        }
      });

      const backSub = BackHandler?.addEventListener?.("hardwareBackPress", () =>
        handleBackRef.current(),
      );

      return () => {
        stopPreviewAudio();
        setPlayingRingtonePreview(false);
        appSub?.remove?.();
        backSub?.remove?.();
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
        if (testTimerRef.current) clearTimeout(testTimerRef.current);
        if (ringtoneTimerRef.current) clearTimeout(ringtoneTimerRef.current);
      };
    }, [syncPermission]),
  );

  /* ───────────── Handlers (logic unchanged) ───────────── */

  const handleVolumePreview = async (
    vol: number,
    ringtoneOverride: MessageRingtoneId = localPrefs.ringtone,
  ) => {
    if (ringtoneTimerRef.current) clearTimeout(ringtoneTimerRef.current);
    setPlayingRingtonePreview(true);
    const ok = await playMessagePreview({
      ringtone: ringtoneOverride,
      volume: vol,
    });
    if (!ok && vol > 0) {
      showNotice("warn", "Audio preview could not be played on this device.");
      setPlayingRingtonePreview(false);
      return;
    }
    ringtoneTimerRef.current = setTimeout(() => {
      setPlayingRingtonePreview(false);
    }, 1200);
  };

  const handlePreviewCallRingtone = async (callTone: CallRingtoneId) => {
    if (ringtoneTimerRef.current) clearTimeout(ringtoneTimerRef.current);
    setPlayingRingtonePreview(true);
    const ok = await playCallRingtonePreview({
      callRingtone: callTone,
      volume: settings.soundVolume,
    });
    if (!ok && settings.soundVolume > 0) {
      showNotice("warn", "Call ringtone preview could not be played.");
      setPlayingRingtonePreview(false);
      return;
    }
    ringtoneTimerRef.current = setTimeout(() => {
      setPlayingRingtonePreview(false);
    }, 2500);
  };

  const handleStopAudioPreview = () => {
    stopPreviewAudio();
    if (ringtoneTimerRef.current) clearTimeout(ringtoneTimerRef.current);
    setPlayingRingtonePreview(false);
  };

  const handleSendTestNotification = async () => {
    setIsTesting(true);

    if (settings.soundEnabled && settings.soundVolume > 0) {
      await playMessagePreview({
        ringtone: localPrefs.ringtone,
        volume: settings.soundVolume,
      });
    }

    if (localPrefs.vibrationEnabled) {
      await triggerNotificationHaptic();
    }

    const preview = formatNotificationPreview({
      senderName: "Chatty Messenger",
      text: "Test notification: audio chime, vibration, and preview settings are functioning normally!",
      showPreview: localPrefs.previewPrivacy !== "hidden",
      previewPrivacy: localPrefs.previewPrivacy,
    });

    if (localPrefs.inAppNotifications) {
      setTestPreviewBanner(preview);
    }

    const perm = await syncPermission();
    if (
      Platform.OS === "web" &&
      settings.desktopNotifications &&
      perm === "granted"
    ) {
      try {
        new window.Notification(preview.title, {
          body: preview.body,
          silent: true,
        });
        showNotice("info", "Test notification dispatched!");
      } catch {
        showNotice(
          "info",
          "Audio chime played. Desktop notification could not be displayed.",
        );
      }
    } else if (Platform.OS === "web" && perm === "blocked") {
      showNotice(
        "warn",
        "Sound played. Desktop notifications could not be shown because browser permission is blocked.",
      );
    } else if (Platform.OS === "web" && !settings.desktopNotifications) {
      showNotice(
        "info",
        "Audio chime played. Enable desktop notifications to see system alerts.",
      );
    } else {
      showNotice(
        settings.soundEnabled ? "info" : "warn",
        settings.soundEnabled
          ? "Test chime, haptic feedback, and in-app preview triggered."
          : "Test preview triggered (notification sounds are currently muted).",
      );
    }

    if (testTimerRef.current) clearTimeout(testTimerRef.current);
    testTimerRef.current = setTimeout(() => {
      setIsTesting(false);
    }, 600);
  };

  const handleRequestPermission = async () => {
    const res = await requestNativeNotificationPermission();
    setPermissionState(res);
    if (res === "granted") {
      await notificationSettingsStore.updateLocalPref(
        "pushNotifications",
        true,
      );
      showNotice("info", "Notification permission granted.");
    } else if (res === "blocked" || res === "denied") {
      showNotice(
        "warn",
        "Notifications are blocked by your device. Open device settings to allow them.",
      );
    }
  };

  const handleToggleDesktopNotifications = async (enabled: boolean) => {
    if (Platform.OS !== "web") {
      return;
    }

    if (!enabled) {
      await notificationSettingsStore.updateCoreSetting(
        "desktopNotifications",
        false,
      );
      return;
    }

    const currentPerm = await syncPermission();
    if (currentPerm === "unsupported") {
      showNotice(
        "warn",
        "This browser does not support native desktop notifications.",
      );
      return;
    }

    if (currentPerm === "blocked") {
      showNotice(
        "danger",
        "Notifications are blocked in your browser settings. Please allow notifications for this site to enable this feature.",
        5000,
      );
      return;
    }

    if (currentPerm === "prompt") {
      const result = await requestNativeNotificationPermission();
      setPermissionState(result);
      if (result === "granted") {
        await notificationSettingsStore.updateCoreSetting(
          "desktopNotifications",
          true,
        );
      } else {
        showNotice(
          "warn",
          "Notification permission was denied. Please allow notifications in your browser settings.",
        );
      }
      return;
    }

    if (currentPerm === "granted") {
      await notificationSettingsStore.updateCoreSetting(
        "desktopNotifications",
        true,
      );
    }
  };

  const handleDndDurationChange = async (durationHours: number) => {
    if (durationHours === 0) {
      const ok = await notificationSettingsStore.updatePreferences({
        dndEnabled: false,
        dndUntil: null,
      });
      if (ok) showNotice("info", "Do Not Disturb disabled");
      return;
    }

    const untilIso =
      durationHours === -1
        ? null
        : new Date(Date.now() + durationHours * 3600 * 1000).toISOString();

    const ok = await notificationSettingsStore.updatePreferences({
      dndEnabled: true,
      dndUntil: untilIso,
    });
    if (ok) {
      showNotice(
        "success",
        durationHours === -1
          ? "Do Not Disturb enabled indefinitely"
          : `Do Not Disturb enabled for ${durationHours} hour${durationHours > 1 ? "s" : ""}`,
      );
    }
  };

  const handleToggleQuietHoursDay = async (
    dayKey: (typeof QUIET_HOURS_DAY_OPTIONS)[number]["key"],
  ) => {
    const res = toggleQuietHoursDay(preferences.quietHoursDays, dayKey);
    if (res.blockedReason) {
      showNotice("info", res.blockedReason);
      return;
    }
    await notificationSettingsStore.updatePreference(
      "quietHoursDays",
      res.days,
    );
  };

  /* ───────────── Derived state ───────────── */

  const activeQuietDays = useMemo(
    () => expandQuietHoursDays(preferences.quietHoursDays),
    [preferences.quietHoursDays],
  );

  const selectedMessageTone = useMemo(
    () =>
      MESSAGE_RINGTONES.find((r) => r.id === localPrefs.ringtone) ??
      MESSAGE_RINGTONES[0],
    [localPrefs.ringtone],
  );

  const selectedCallTone = useMemo(
    () =>
      CALL_RINGTONES.find((r) => r.id === localPrefs.callRingtone) ??
      CALL_RINGTONES[0],
    [localPrefs.callRingtone],
  );

  const filteredMutedItems = useMemo(() => {
    const q = mutedSearch.trim().toLowerCase();
    if (!q) return mutedItems;
    return mutedItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)),
    );
  }, [mutedItems, mutedSearch]);

  const totalMutedCount =
    preferences.mutedConversations.length + preferences.mutedGroups.length;

  const isWebPermissionRevoked =
    Platform.OS === "web" &&
    settings.desktopNotifications &&
    permissionState === "blocked";

  const initialLoading = loading && !isLoaded;
  const interactionDisabled = initialLoading || saving;
  const soundControlsDisabled = !settings.soundEnabled || initialLoading;

  const volumePercent = Math.round(
    (settings.soundVolume <= 1
      ? settings.soundVolume * 100
      : settings.soundVolume) || 0,
  );

  const heroColor = masterActive ? p.primary : WARN;

  /* ───────────── Render ───────────── */

  return (
    <Page
      icon="notifications-outline"
      title="Sounds & Notifications"
      subtitle="Manage sound alerts, desktop notifications, and message previews"
      onBack={handleBack}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void notificationSettingsStore.loadSettings({ refresh: true });
            void syncPermission();
          }}
          tintColor={p.primary}
          colors={[p.primary]}
        />
      }
      right={
        initialLoading ? (
          <ActivityIndicator size="small" color={p.primary} />
        ) : (
          <HeaderPill
            icon={
              saving
                ? "refresh-outline"
                : masterActive
                  ? "notifications"
                  : "notifications-off-outline"
            }
            label={
              saving
                ? "Saving…"
                : showSavedFeedback
                  ? "Saved"
                  : masterActive
                    ? "Active"
                    : "Paused"
            }
            color={masterActive ? SUCCESS : WARN}
            accessibilityLabel={
              masterActive ? "Notifications active" : "Notifications paused"
            }
          />
        )
      }
    >
      {/* Loading state */}
      {initialLoading ? (
        <>
          <Card style={st.loadingCard}>
            <ActivityIndicator size="small" color={p.primary} />
            <SairaText style={[st.loadingText, { color: p.muted }]}>
              Loading notification preferences…
            </SairaText>
          </Card>
          <Gap />
        </>
      ) : null}

      {/* Error / status banners */}
      {error && !isLoaded ? (
        <>
          <Banner tone="danger" text={error} />
          <Gap />
          <ActionButton
            label="Retry"
            icon="refresh-outline"
            variant="ghost"
            onPress={() => {
              void notificationSettingsStore.loadSettings({ refresh: true });
            }}
          />
          <Gap />
        </>
      ) : error ? (
        <>
          <Banner tone={offline ? "warn" : "danger"} text={error} />
          <Gap />
        </>
      ) : null}

      {saveError ? (
        <>
          <Banner tone="danger" text={saveError} />
          <Gap />
        </>
      ) : null}

      {testPreviewBanner ? (
        <>
          <View
            style={[
              st.toast,
              {
                backgroundColor: p.card,
                borderColor: alpha(p.primary, 0.35),
              },
            ]}
          >
            <View
              style={[
                st.toastAvatar,
                { backgroundColor: alpha(p.primary, 0.14) },
              ]}
            >
              {testPreviewBanner.showAvatarInitial ? (
                <SairaText style={[st.toastInitial, { color: p.primary }]}>
                  {testPreviewBanner.title.charAt(0).toUpperCase()}
                </SairaText>
              ) : (
                <Ionicons name="notifications" size={16} color={p.primary} />
              )}
            </View>
            <View style={st.flexShrink}>
              <SairaText
                style={[st.toastTitle, { color: p.text }]}
                numberOfLines={1}
              >
                {testPreviewBanner.title}
              </SairaText>
              <SairaText
                style={[st.toastBody, { color: p.text2 }]}
                numberOfLines={2}
              >
                {testPreviewBanner.body}
              </SairaText>
            </View>
            <Pressable
              onPress={() => setTestPreviewBanner(null)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Dismiss test notification preview"
            >
              <Ionicons name="close-circle" size={20} color={p.muted} />
            </Pressable>
          </View>
          <Gap />
        </>
      ) : null}

      {/* ═══════════ 1. MASTER CONTROL ═══════════ */}
      <Card
        style={{
          borderColor: masterActive ? alpha(p.primary, 0.3) : p.line,
        }}
      >
        <View style={[st.heroTop, { backgroundColor: alpha(heroColor, 0.07) }]}>
          <IconTile
            name={masterActive ? "notifications" : "notifications-off-outline"}
            color={heroColor}
            size={50}
          />
          <View style={st.rowBody}>
            <SairaText style={[st.heroTitle, { color: p.text }]}>
              {masterActive
                ? "Notifications are on"
                : "Notifications are paused"}
            </SairaText>
            <SairaText style={[st.rowSub, { color: p.muted }]}>
              Turn all incoming message alerts on or off across your devices.
            </SairaText>
          </View>
          <Switch
            value={masterActive}
            disabled={interactionDisabled}
            onValueChange={(v) => {
              void notificationSettingsStore.toggleMasterNotifications(v);
            }}
            trackColor={{ false: p.line, true: p.primary }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={p.line}
            accessibilityLabel="Master Notification Switch"
          />
        </View>

        <View style={st.heroBody}>
          <View style={st.statusGrid}>
            <StatusTile
              icon={
                settings.soundEnabled
                  ? "volume-high-outline"
                  : "volume-mute-outline"
              }
              label="Sound"
              value={settings.soundEnabled ? `On, ${volumePercent}%` : "Off"}
              active={settings.soundEnabled}
            />
            <StatusTile
              icon="phone-portrait-outline"
              label="Vibration"
              value={localPrefs.vibrationEnabled ? "On" : "Off"}
              active={localPrefs.vibrationEnabled}
            />
            <StatusTile
              icon="moon-outline"
              label="Do Not Disturb"
              value={preferences.dndEnabled ? "On" : "Off"}
              active={preferences.dndEnabled}
            />
            <StatusTile
              icon="calendar-outline"
              label="Quiet hours"
              value={preferences.quietHoursEnabled ? "Scheduled" : "Not set"}
              active={preferences.quietHoursEnabled}
            />
          </View>

          <View style={st.infoRow}>
            <Ionicons
              name="shield-checkmark-outline"
              size={15}
              color={p.primary}
            />
            <SairaText style={[st.infoText, { color: p.text2 }]}>
              {masterActive
                ? "Notifications are active across all channels."
                : "All notifications are paused. Critical security alerts are always delivered."}
            </SairaText>
          </View>

          <View style={st.buttonRow}>
            <ActionButton
              label="Enable all"
              variant="primary"
              flex={1}
              disabled={masterActive || saving}
              onPress={() => {
                void notificationSettingsStore.enableAllNotifications();
              }}
            />
            <ActionButton
              label="Disable all"
              variant="ghost"
              flex={1}
              disabled={!masterActive || saving}
              onPress={() => {
                void notificationSettingsStore.disableAllNotifications();
              }}
            />
          </View>
        </View>
      </Card>

      {/* ═══════════ 2. MESSAGE NOTIFICATIONS ═══════════ */}
      <Group
        title="Messages"
        description="Alerts for direct chats, groups, communities and mentions."
        hint={masterActive ? undefined : "Paused"}
        hintTone="warn"
      >
        <Card>
          <SwitchRow
            icon="chatbubble-outline"
            color={ACCENT.blue}
            label="Direct messages"
            sub="One-on-one personal conversations"
            value={preferences.messagesPersonal !== false}
            disabled={interactionDisabled}
            onValueChange={(v) =>
              void notificationSettingsStore.updatePreference(
                "messagesPersonal",
                v,
              )
            }
          />
          <Divider />
          <SwitchRow
            icon="people-outline"
            color={ACCENT.green}
            label="Group messages"
            sub="New messages in groups you've joined"
            value={preferences.messagesGroup !== false}
            disabled={interactionDisabled}
            onValueChange={(v) =>
              void notificationSettingsStore.updatePreference(
                "messagesGroup",
                v,
              )
            }
          />
          <Divider />
          <SwitchRow
            icon="globe-outline"
            color={ACCENT.teal}
            label="Community messages"
            sub="Announcements and chats in communities. Saved on this device."
            value={localPrefs.messagesCommunity}
            disabled={initialLoading}
            onValueChange={(v) =>
              void notificationSettingsStore.updateLocalPref(
                "messagesCommunity",
                v,
              )
            }
          />
          <Divider />
          <SwitchRow
            icon="information-circle-outline"
            color={ACCENT.sky}
            label="Broadcast announcements"
            sub="Important alerts from official community channels"
            value={preferences.systemAnnouncements !== false}
            disabled={interactionDisabled}
            onValueChange={(v) =>
              void notificationSettingsStore.updatePreference(
                "systemAnnouncements",
                v,
              )
            }
          />
          <Divider />
          <SwitchRow
            icon="return-up-back-outline"
            color={ACCENT.violet}
            label="Replies & quotes"
            sub="When someone replies directly to your message"
            value={preferences.messageReplies !== false}
            disabled={interactionDisabled}
            onValueChange={(v) =>
              void notificationSettingsStore.updatePreference(
                "messageReplies",
                v,
              )
            }
          />
          <Divider />
          <SwitchRow
            icon="at-outline"
            color={ACCENT.amber}
            label="Mentions & @all"
            sub="When you're mentioned by username or with @all"
            value={preferences.messageMentions !== false}
            disabled={interactionDisabled}
            onValueChange={(v) =>
              void notificationSettingsStore.updatePreference(
                "messageMentions",
                v,
              )
            }
          />
          <Divider />
          <SwitchRow
            icon="happy-outline"
            color={ACCENT.pink}
            label="Emoji reactions"
            sub="When members react to your messages"
            value={preferences.messageReactions !== false}
            disabled={interactionDisabled}
            onValueChange={(v) =>
              void notificationSettingsStore.updatePreference(
                "messageReactions",
                v,
              )
            }
          />
          <Divider />
          <SwitchRow
            icon="attach-outline"
            color={ACCENT.orange}
            label="Media & attachments"
            sub="Photos, videos, voice notes and documents"
            value={preferences.mediaNotifications !== false}
            disabled={interactionDisabled}
            onValueChange={(v) =>
              void notificationSettingsStore.updatePreference(
                "mediaNotifications",
                v,
              )
            }
          />
        </Card>
      </Group>

      {/* ═══════════ 3. SOUND & HAPTICS ═══════════ */}
      <Group
        title="Sound & haptics"
        description="Chimes, volume, call ringtones and vibration feedback."
      >
        <Card>
          <SwitchRow
            icon={
              settings.soundEnabled
                ? "volume-high-outline"
                : "volume-mute-outline"
            }
            color={ACCENT.blue}
            mutedIcon={!settings.soundEnabled}
            label="Notification sounds"
            sub="Play a chime when messages and alerts arrive"
            value={settings.soundEnabled}
            disabled={interactionDisabled}
            onValueChange={(v) =>
              void notificationSettingsStore.updateCoreSetting(
                "soundEnabled",
                v,
              )
            }
          />
          <Divider inset={false} />

          <View
            style={[st.block, { opacity: settings.soundEnabled ? 1 : 0.5 }]}
          >
            <View style={st.blockHeader}>
              <SairaText style={[st.rowLabel, { color: p.text }]}>Volume</SairaText>
              <View
                style={[
                  st.valuePill,
                  { backgroundColor: alpha(p.primary, 0.12) },
                ]}
              >
                <SairaText style={[st.valuePillText, { color: p.primary }]}>
                  {volumePercent}%
                </SairaText>
              </View>
            </View>

            <View style={st.sliderRow}>
              <Ionicons name="volume-low-outline" size={18} color={p.muted} />
              <View style={st.flexShrink}>
                <NotificationVolumeSlider
                  value={settings.soundVolume}
                  disabled={soundControlsDisabled}
                  onChange={(vol) => {
                    void notificationSettingsStore.updateCoreSetting(
                      "soundVolume",
                      vol,
                    );
                  }}
                  onChangeComplete={(vol) => {
                    if (settings.soundEnabled && vol > 0) {
                      void handleVolumePreview(vol);
                    }
                  }}
                />
              </View>
              <Ionicons name="volume-high-outline" size={18} color={p.muted} />
            </View>

            <View style={st.buttonRow}>
              <ActionButton
                label="Preview chime"
                icon="volume-medium-outline"
                variant="ghost"
                flex={1}
                disabled={soundControlsDisabled}
                onPress={() => {
                  void handleVolumePreview(settings.soundVolume);
                }}
              />
              {playingRingtonePreview ? (
                <ActionButton
                  label="Stop"
                  icon="stop-circle-outline"
                  variant="ghost"
                  onPress={handleStopAudioPreview}
                />
              ) : null}
            </View>
          </View>
          <Divider inset={false} />

          <SelectRow
            icon="musical-notes-outline"
            color={ACCENT.violet}
            label="Message sound"
            sub="Saved on this device"
            value={selectedMessageTone.name}
            disabled={soundControlsDisabled}
            onPress={() => setTonePicker({ kind: "message" })}
          />
          <Divider />
          <SelectRow
            icon="call-outline"
            color={ACCENT.green}
            label="Call ringtone"
            sub="Voice and video calls. Saved on this device."
            value={selectedCallTone.name}
            disabled={initialLoading}
            onPress={() => setTonePicker({ kind: "call" })}
          />
          <Divider />
          <SwitchRow
            icon="phone-portrait-outline"
            color={ACCENT.teal}
            label="Haptic vibration"
            sub="Vibrate when messages or calls arrive. Saved on this device."
            value={localPrefs.vibrationEnabled}
            disabled={initialLoading}
            onValueChange={(v) => {
              void notificationSettingsStore.updateLocalPref(
                "vibrationEnabled",
                v,
              );
              if (v) void triggerNotificationHaptic();
            }}
          />
          <Divider inset={false} />

          <View style={st.testRow}>
            <IconTile name="flask-outline" color={ACCENT.sky} />
            <View style={st.rowBody}>
              <SairaText style={[st.rowLabel, { color: p.text }]}>
                Sound & alert test
              </SairaText>
              <SairaText style={[st.rowSub, { color: p.muted }]}>
                Triggers a sample chime, vibration and in-app popup.
              </SairaText>
            </View>
          </View>
          <View style={st.testAction}>
            <ActionButton
              label="Send test notification"
              icon="send-outline"
              variant="primary"
              loading={isTesting}
              disabled={initialLoading}
              onPress={() => {
                void handleSendTestNotification();
              }}
            />
          </View>
        </Card>
      </Group>

      {/* ═══════════ 4. DELIVERY CHANNELS ═══════════ */}
      <Group
        title="Delivery channels"
        description="Operating system popups, browser permissions and in-app alerts."
      >
        <Card>
          {Platform.OS === "web" ? (
            <SwitchRow
              icon={
                settings.desktopNotifications
                  ? "notifications-outline"
                  : "notifications-off-outline"
              }
              color={ACCENT.blue}
              label="Desktop notifications"
              sub="Show system banners when Chatty is in the background"
              value={
                settings.desktopNotifications && permissionState !== "blocked"
              }
              disabled={
                interactionDisabled || permissionState === "unsupported"
              }
              onValueChange={(v) => void handleToggleDesktopNotifications(v)}
            />
          ) : (
            <SwitchRow
              icon="laptop-outline"
              color={ACCENT.blue}
              mutedIcon
              label="Desktop notifications"
              sub="Only available in web browsers. Use push notifications below on mobile."
              value={false}
              disabled
              onValueChange={() => {}}
            />
          )}

          {isWebPermissionRevoked ? (
            <View style={st.innerBanner}>
              <Banner
                tone="danger"
                text="Desktop notifications are blocked by your browser. Allow notifications for this site in your browser address bar settings."
              />
            </View>
          ) : null}

          {Platform.OS === "web" && permissionState === "unsupported" ? (
            <View style={st.innerBanner}>
              <Banner
                tone="warn"
                text="Your browser does not support the Web Notification API. Audio chimes and in-app banners will continue to work."
              />
            </View>
          ) : null}

          <Divider />
          <SwitchRow
            icon="albums-outline"
            color={ACCENT.violet}
            label="In-app banners"
            sub="Floating toasts and badge counts inside the app. Saved on this device."
            value={localPrefs.inAppNotifications}
            disabled={initialLoading}
            onValueChange={(v) => {
              void notificationSettingsStore.updateLocalPref(
                "inAppNotifications",
                v,
              );
            }}
          />
          <Divider />
          <SwitchRow
            icon="paper-plane-outline"
            color={ACCENT.orange}
            label="Push notifications"
            sub={
              Platform.OS === "web"
                ? "Deliver notifications to mobile devices when you are away from desktop (saved on device)"
                : permissionState === "granted"
                  ? "Device notifications allowed (local preference; remote push tokens not registered)"
                  : permissionState === "system_managed"
                    ? "Managed in iOS Settings → Chatty → Notifications (local preference saved)"
                    : "Allow OS notification permission below (local preference saved)"
            }
            value={localPrefs.pushNotifications}
            disabled={initialLoading}
            onValueChange={(v) => {
              void notificationSettingsStore.updateLocalPref(
                "pushNotifications",
                v,
              );
            }}
          />

          {Platform.OS !== "web" ? (
            <>
              <Divider inset={false} />
              <View style={st.block}>
                <View style={st.permBox}>
                  <Ionicons
                    name={
                      permissionState === "granted"
                        ? "checkmark-circle"
                        : "information-circle-outline"
                    }
                    size={18}
                    color={
                      permissionState === "granted"
                        ? SUCCESS
                        : permissionState === "blocked" ||
                            permissionState === "denied"
                          ? DANGER
                          : p.primary
                    }
                  />
                  <SairaText style={[st.rowSub, { color: p.text2, flex: 1 }]}>
                    {permissionState === "granted"
                      ? "Device notification permission is granted."
                      : permissionState === "blocked" ||
                          permissionState === "denied"
                        ? "Device notifications are blocked. Open system settings to allow them."
                        : permissionState === "system_managed"
                          ? "iOS manages notification authorization in Settings → Chatty → Notifications."
                          : "Android notification permission has not been granted yet."}
                  </SairaText>
                </View>
                <View style={st.buttonRow}>
                  {(permissionState === "prompt" ||
                    permissionState === "denied") &&
                  Platform.OS !== "ios" ? (
                    <ActionButton
                      label="Allow notifications"
                      icon="notifications-outline"
                      variant="primary"
                      flex={1}
                      onPress={() => {
                        void handleRequestPermission();
                      }}
                    />
                  ) : null}
                  <ActionButton
                    label="Open device settings"
                    icon="settings-outline"
                    variant="ghost"
                    flex={1}
                    onPress={() => {
                      void openSystemNotificationSettings();
                    }}
                  />
                </View>
              </View>
            </>
          ) : null}
        </Card>
      </Group>

      {/* ═══════════ 5. PREVIEW PRIVACY ═══════════ */}
      <Group
        title="Preview privacy"
        description="Choose what appears on lock screens and system banners."
      >
        <View style={st.privacyWrap}>
          {PREVIEW_OPTIONS.map((opt) => {
            const selected = localPrefs.previewPrivacy === opt.id;
            const previewSample = formatNotificationPreview({
              senderName: opt.sampleSender,
              text: opt.sampleBody,
              showPreview: opt.id !== "hidden",
              previewPrivacy: opt.id,
            });
            return (
              <Pressable
                key={opt.id}
                onPress={() => {
                  void notificationSettingsStore.setPreviewPrivacy(opt.id);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={opt.title}
                style={({ pressed }) => [
                  st.privacyCard,
                  {
                    backgroundColor: selected ? alpha(p.primary, 0.05) : p.card,
                    borderColor: selected ? p.primary : p.line,
                    borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                  },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View style={st.privacyHead}>
                  <View
                    style={[
                      st.radio,
                      {
                        borderColor: selected ? p.primary : p.muted,
                        backgroundColor: selected ? p.primary : "transparent",
                      },
                    ]}
                  >
                    {selected ? (
                      <Ionicons
                        name="checkmark"
                        size={12}
                        color={p.onPrimary}
                      />
                    ) : null}
                  </View>
                  <View style={st.rowBody}>
                    <SairaText style={[st.rowLabel, { color: p.text }]}>
                      {opt.title}
                    </SairaText>
                    <SairaText style={[st.rowSub, { color: p.muted }]}>
                      {opt.desc}
                    </SairaText>
                  </View>
                </View>

                {/* Lock-screen style sample */}
                <View
                  style={[
                    st.sampleBanner,
                    { backgroundColor: p.surface, borderColor: p.line },
                  ]}
                >
                  <View
                    style={[st.sampleAppIcon, { backgroundColor: p.primary }]}
                  >
                    <Ionicons
                      name="chatbubble-ellipses"
                      size={14}
                      color={p.onPrimary}
                    />
                  </View>
                  <View style={st.flexShrink}>
                    <View style={st.sampleTop}>
                      <SairaText
                        style={[st.sampleApp, { color: p.muted }]}
                        numberOfLines={1}
                      >
                        Chatty
                      </SairaText>
                      <SairaText style={[st.sampleNow, { color: p.muted }]}>
                        now
                      </SairaText>
                    </View>
                    <SairaText
                      style={[st.sampleSender, { color: p.text }]}
                      numberOfLines={1}
                    >
                      {previewSample.title}
                    </SairaText>
                    <SairaText
                      style={[st.sampleBody, { color: p.text2 }]}
                      numberOfLines={1}
                    >
                      {previewSample.body}
                    </SairaText>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      </Group>

      {/* ═══════════ 6. DND & QUIET HOURS ═══════════ */}
      <Group
        title="Do Not Disturb"
        description="Silence alerts temporarily or on a recurring schedule."
      >
        <Card>
          <SwitchRow
            icon="moon-outline"
            color={ACCENT.red}
            label="Do Not Disturb"
            sub="Temporarily silence alerts. Security alerts always bypass DND."
            value={preferences.dndEnabled}
            disabled={interactionDisabled}
            onValueChange={(v) => {
              void handleDndDurationChange(v ? -1 : 0);
            }}
          />

          {preferences.dndEnabled ? (
            <>
              <Divider inset={false} />
              <View style={st.block}>
                <View style={st.blockHeader}>
                  <View style={st.inlineRow}>
                    <Ionicons name="time-outline" size={15} color={p.primary} />
                    <SairaText style={[st.rowLabel, { color: p.text }]}>
                      Mute duration
                    </SairaText>
                  </View>
                  {preferences.dndUntil ? (
                    <View
                      style={[
                        st.valuePill,
                        { backgroundColor: alpha(p.primary, 0.12) },
                      ]}
                    >
                      <SairaText style={[st.valuePillText, { color: p.primary }]}>
                        Until{" "}
                        {new Date(preferences.dndUntil).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </SairaText>
                    </View>
                  ) : null}
                </View>
                <View style={st.chipGrid}>
                  {DND_DURATIONS.map((opt) => {
                    const selected =
                      opt.hours === -1
                        ? !preferences.dndUntil
                        : Boolean(
                            preferences.dndUntil &&
                            Math.abs(
                              new Date(preferences.dndUntil).getTime() -
                                Date.now() -
                                opt.hours * 3600 * 1000,
                            ) < 180000,
                          );
                    return (
                      <Chip
                        key={opt.label}
                        label={opt.label}
                        selected={selected}
                        disabled={saving}
                        onPress={() => void handleDndDurationChange(opt.hours)}
                      />
                    );
                  })}
                </View>
              </View>
            </>
          ) : null}

          <Divider />
          <SwitchRow
            icon="calendar-outline"
            color={ACCENT.amber}
            label="Scheduled quiet hours"
            sub="Silence non-critical alerts on a recurring schedule"
            value={preferences.quietHoursEnabled}
            disabled={interactionDisabled}
            onValueChange={(v) => {
              void notificationSettingsStore.updatePreference(
                "quietHoursEnabled",
                v,
              );
            }}
          />

          {preferences.quietHoursEnabled ? (
            <>
              <Divider inset={false} />
              <View style={st.block}>
                <View style={st.timeRow}>
                  <Pressable
                    onPress={() => setTimePickerTarget("start")}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel="Select quiet hours start time"
                    style={({ pressed }) => [
                      st.timeCard,
                      { backgroundColor: p.surface, borderColor: p.line },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <View style={st.inlineRow}>
                      <Ionicons
                        name="moon-outline"
                        size={13}
                        color={p.primary}
                      />
                      <SairaText style={[st.timeLabel, { color: p.muted }]}>
                        Starts
                      </SairaText>
                    </View>
                    <SairaText style={[st.timeValue, { color: p.text }]}>
                      {formatScheduleTime(preferences.quietHoursStart)}
                    </SairaText>
                  </Pressable>

                  <View style={st.timeArrow}>
                    <Ionicons name="arrow-forward" size={16} color={p.muted} />
                  </View>

                  <Pressable
                    onPress={() => setTimePickerTarget("end")}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel="Select quiet hours end time"
                    style={({ pressed }) => [
                      st.timeCard,
                      { backgroundColor: p.surface, borderColor: p.line },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <View style={st.inlineRow}>
                      <Ionicons
                        name="sunny-outline"
                        size={13}
                        color={p.primary}
                      />
                      <SairaText style={[st.timeLabel, { color: p.muted }]}>
                        Ends
                      </SairaText>
                    </View>
                    <SairaText style={[st.timeValue, { color: p.text }]}>
                      {formatScheduleTime(preferences.quietHoursEnd)}
                    </SairaText>
                  </Pressable>
                </View>

                <QuietTimeline
                  start={preferences.quietHoursStart}
                  end={preferences.quietHoursEnd}
                />

                <SairaText style={[st.rowSub, { color: p.muted }]}>
                  Overnight windows are supported, for example 10:00 PM to 8:00
                  AM.
                </SairaText>

                <View style={st.daySection}>
                  <SairaText style={[st.rowLabel, { color: p.text }]}>
                    Active days
                  </SairaText>
                  <View style={st.dayRow}>
                    {QUIET_HOURS_DAY_OPTIONS.map((d) => (
                      <Chip
                        key={d.key}
                        label={d.label}
                        selected={activeQuietDays.includes(d.key)}
                        disabled={saving}
                        accessibilityLabel={`${d.label} quiet hours`}
                        onPress={() => void handleToggleQuietHoursDay(d.key)}
                      />
                    ))}
                  </View>
                </View>

                <View style={[st.tzRow, { borderTopColor: p.line }]}>
                  <View style={st.inlineRow}>
                    <Ionicons name="globe-outline" size={13} color={p.muted} />
                    <SairaText style={[st.tzText, { color: p.muted }]}>
                      {preferences.quietHoursTimezone || "UTC"}
                    </SairaText>
                  </View>
                  <View style={st.inlineRow}>
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={13}
                      color={p.primary}
                    />
                    <SairaText style={[st.tzText, { color: p.primary }]}>
                      Security alerts always delivered
                    </SairaText>
                  </View>
                </View>
              </View>
            </>
          ) : null}
        </Card>
      </Group>

      {/* ═══════════ 7. MUTED CHATS ═══════════ */}
      <Group
        title="Muted chats"
        description="Conversations and groups you've silenced."
        hint={totalMutedCount > 0 ? `${totalMutedCount} muted` : undefined}
        hintTone="primary"
      >
        <Card>
          <View style={st.mutedWrap}>
            {totalMutedCount > 0 ? (
              <View
                style={[
                  st.searchBox,
                  { backgroundColor: p.surface, borderColor: p.line },
                ]}
              >
                <Ionicons name="search-outline" size={16} color={p.muted} />
                <SairaTextInput
                  value={mutedSearch}
                  onChangeText={setMutedSearch}
                  placeholder="Search by name or ID"
                  placeholderTextColor={p.muted}
                  style={[st.searchInput, { color: p.text }]}
                  autoCorrect={false}
                  autoCapitalize="none"
                  accessibilityLabel="Search muted chats"
                />
                {mutedSearch.length > 0 ? (
                  <Pressable
                    onPress={() => setMutedSearch("")}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Clear muted search"
                  >
                    <Ionicons name="close-circle" size={16} color={p.muted} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {mutedError ? (
              <View style={st.gap10}>
                <Banner tone="danger" text={mutedError} />
                <ActionButton
                  label="Retry"
                  icon="refresh-outline"
                  variant="ghost"
                  onPress={() => {
                    void notificationSettingsStore.refreshMutedDetails();
                  }}
                />
              </View>
            ) : null}

            {loadingMuted && mutedItems.length === 0 ? (
              <View style={st.emptyState}>
                <ActivityIndicator size="small" color={p.primary} />
                <SairaText style={[st.rowSub, { color: p.muted }]}>
                  Loading muted conversations…
                </SairaText>
              </View>
            ) : totalMutedCount === 0 ? (
              <View style={st.emptyState}>
                <IconTile
                  name="notifications-outline"
                  color={p.primary}
                  size={52}
                />
                <SairaText style={[st.rowLabel, { color: p.text }]}>
                  No muted conversations
                </SairaText>
                <SairaText
                  style={[st.rowSub, { color: p.muted, textAlign: "center" }]}
                >
                  Chats you mute from chat options will appear here so you can
                  unmute them any time.
                </SairaText>
              </View>
            ) : filteredMutedItems.length === 0 ? (
              <View style={st.emptyState}>
                <SairaText style={[st.rowLabel, { color: p.text }]}>
                  No matching muted chats
                </SairaText>
                <SairaText style={[st.rowSub, { color: p.muted }]}>
                  Try a different search term.
                </SairaText>
              </View>
            ) : (
              <View style={st.gap8}>
                {filteredMutedItems.map((item) => (
                  <View
                    key={`${item.type}-${item.id}`}
                    style={[
                      st.mutedRow,
                      { backgroundColor: p.surface, borderColor: p.line },
                    ]}
                  >
                    {item.avatar ? (
                      <Image
                        source={{ uri: item.avatar }}
                        style={st.mutedAvatar}
                      />
                    ) : (
                      <View
                        style={[
                          st.mutedAvatar,
                          st.center,
                          { backgroundColor: alpha(p.primary, 0.14) },
                        ]}
                      >
                        <Ionicons
                          name={
                            item.type === "group"
                              ? "people-outline"
                              : "chatbubble-outline"
                          }
                          size={17}
                          color={p.primary}
                        />
                      </View>
                    )}

                    <View style={st.flexShrink}>
                      <SairaText
                        style={[st.rowLabel, { color: p.text }]}
                        numberOfLines={1}
                      >
                        {item.name}
                      </SairaText>
                      <SairaText
                        style={[st.rowSub, { color: p.muted }]}
                        numberOfLines={1}
                      >
                        {item.type === "group" ? "Group chat" : "Direct chat"} •{" "}
                        {item.id}
                      </SairaText>
                    </View>

                    <Pressable
                      onPress={() => {
                        void notificationSettingsStore.unmuteTarget(
                          item.id,
                          item.type,
                        );
                      }}
                      disabled={saving}
                      accessibilityRole="button"
                      accessibilityLabel={`Unmute ${item.name}`}
                      style={({ pressed }) => [
                        st.unmuteBtn,
                        {
                          borderColor: p.primary,
                          backgroundColor: pressed
                            ? alpha(p.primary, 0.14)
                            : "transparent",
                        },
                      ]}
                    >
                      <SairaText style={[st.unmuteText, { color: p.primary }]}>
                        Unmute
                      </SairaText>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>
        </Card>
      </Group>

      <View style={st.bottomSpace} />

      {/* ═══════════ Tone picker (bottom sheet) ═══════════ */}
      <Modal
        visible={tonePicker !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setTonePicker(null)}
      >
        <Pressable style={st.modalBackdrop} onPress={() => setTonePicker(null)}>
          <Pressable
            style={[st.sheet, { backgroundColor: p.card, borderColor: p.line }]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={[st.sheetHandle, { backgroundColor: p.line }]} />
            <View style={st.sheetHeader}>
              <View style={st.flexShrink}>
                <SairaText style={[st.sheetTitle, { color: p.text }]}>
                  {tonePicker?.kind === "call"
                    ? "Call ringtone"
                    : "Message sound"}
                </SairaText>
                <SairaText style={[st.rowSub, { color: p.muted }]}>
                  Tap a tone to select and preview it.
                </SairaText>
              </View>
              <Pressable
                onPress={() => setTonePicker(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close sound picker"
              >
                <Ionicons name="close-circle" size={26} color={p.muted} />
              </Pressable>
            </View>

            <View style={st.gap8}>
              {(tonePicker?.kind === "call"
                ? CALL_RINGTONES
                : MESSAGE_RINGTONES
              ).map((tone) => {
                const selected =
                  tonePicker?.kind === "call"
                    ? localPrefs.callRingtone === tone.id
                    : localPrefs.ringtone === tone.id;

                return (
                  <Pressable
                    key={tone.id}
                    onPress={() => {
                      if (tonePicker?.kind === "call") {
                        const nextTone = tone.id as CallRingtoneId;
                        void notificationSettingsStore.updateLocalPref(
                          "callRingtone",
                          nextTone,
                        );
                        void handlePreviewCallRingtone(nextTone);
                      } else {
                        const nextTone = tone.id as MessageRingtoneId;
                        void notificationSettingsStore.updateLocalPref(
                          "ringtone",
                          nextTone,
                        );
                        if (settings.soundEnabled) {
                          void handleVolumePreview(
                            settings.soundVolume,
                            nextTone,
                          );
                        }
                      }
                      setTonePicker(null);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    style={({ pressed }) => [
                      st.modalOption,
                      {
                        backgroundColor: selected
                          ? alpha(p.primary, 0.08)
                          : p.surface,
                        borderColor: selected ? p.primary : p.line,
                      },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <IconTile
                      name={
                        tonePicker?.kind === "call"
                          ? "call-outline"
                          : "musical-note-outline"
                      }
                      color={p.primary}
                      size={36}
                    />
                    <View style={st.flexShrink}>
                      <SairaText
                        style={[
                          st.rowLabel,
                          { color: selected ? p.primary : p.text },
                        ]}
                      >
                        {tone.name}
                      </SairaText>
                      <SairaText style={[st.rowSub, { color: p.muted }]}>
                        {tone.desc}
                      </SairaText>
                    </View>
                    {selected ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={22}
                        color={p.primary}
                      />
                    ) : (
                      <Ionicons
                        name="play-circle-outline"
                        size={22}
                        color={p.muted}
                      />
                    )}
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Quiet hours time picker */}
      <QuietHoursTimePickerModal
        visible={timePickerTarget !== null}
        title={
          timePickerTarget === "start"
            ? "Quiet hours start time"
            : "Quiet hours end time"
        }
        initialTime={
          timePickerTarget === "start"
            ? preferences.quietHoursStart || "22:00"
            : preferences.quietHoursEnd || "08:00"
        }
        onCancel={() => setTimePickerTarget(null)}
        onConfirm={(nextHHMM) => {
          const target = timePickerTarget;
          setTimePickerTarget(null);
          if (!target) return;
          void notificationSettingsStore.updatePreference(
            target === "start" ? "quietHoursStart" : "quietHoursEnd",
            nextHHMM,
          );
        }}
      />
    </Page>
  );
}

/* ───────────────────────────── Styles ───────────────────────────── */

const st = StyleSheet.create({
  /* Primitives */
  card: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.05,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
      },
      android: { elevation: 1 },
      default: {},
    }),
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  iconTile: {
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  flexShrink: {
    flex: 1,
    minWidth: 0,
  },
  gap8: { gap: 8 },
  gap10: { gap: 10 },
  inlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  bottomSpace: {
    height: 28,
  },

  /* Group header */
  group: {
    marginTop: 26,
  },
  groupHeader: {
    paddingHorizontal: 6,
    marginBottom: 10,
    gap: 3,
  },
  groupHeaderTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  groupTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    letterSpacing: -0.3,
    includeFontPadding: false,
  },
  groupDesc: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
    lineHeight: 17,
  },
  hintPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  hintPillText: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },

  /* Rows */
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowLabel: {
    fontFamily: fonts.medium,
    fontSize: 14.5,
    includeFontPadding: false,
  },
  rowSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 16.5,
  },
  selectValueWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: 140,
  },
  selectValue: {
    fontFamily: fonts.medium,
    fontSize: 13,
    includeFontPadding: false,
    flexShrink: 1,
  },
  block: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 14,
  },
  blockHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  valuePill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  valuePillText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  sliderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  buttonRow: {
    flexDirection: "row",
    gap: 10,
  },
  innerBanner: {
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  testRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
  },
  testAction: {
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  permBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },

  /* Chips */
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  chipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },

  /* Loading + toast */
  loadingCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
  },
  loadingText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    includeFontPadding: false,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  toastAvatar: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  toastInitial: {
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  toastTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
  toastBody: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    includeFontPadding: false,
  },

  /* Hero */
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
  },
  heroTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    letterSpacing: -0.3,
    includeFontPadding: false,
  },
  heroBody: {
    padding: 16,
    gap: 14,
  },
  statusGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  statusTile: {
    flexBasis: "48%",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  statusTileLabel: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11,
    includeFontPadding: false,
  },
  statusTileValue: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  infoText: {
    flex: 1,
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },

  /* Privacy */
  privacyWrap: {
    gap: 10,
  },
  privacyCard: {
    borderRadius: RADIUS.global,
    padding: 14,
    gap: 12,
  },
  privacyHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  sampleBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sampleAppIcon: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  sampleTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sampleApp: {
    fontFamily: fonts.medium,
    fontSize: 10.5,
    includeFontPadding: false,
  },
  sampleNow: {
    fontFamily: secondaryFonts.regular,
    fontSize: 10,
  },
  sampleSender: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  sampleBody: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
  },

  /* Quiet hours */
  timeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  timeCard: {
    flex: 1,
    padding: 12,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    gap: 4,
  },
  timeArrow: {
    alignItems: "center",
    justifyContent: "center",
  },
  timeLabel: {
    fontFamily: fonts.medium,
    fontSize: 11,
    includeFontPadding: false,
  },
  timeValue: {
    fontFamily: fonts.bold,
    fontSize: 19,
    letterSpacing: -0.3,
    includeFontPadding: false,
  },
  tlWrap: {
    gap: 6,
  },
  tlTrack: {
    height: 14,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  tlSeg: {
    position: "absolute",
    top: 0,
    bottom: 0,
  },
  tlLabels: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  tlLabel: {
    fontFamily: secondaryFonts.regular,
    fontSize: 10,
    includeFontPadding: false,
  },
  daySection: {
    gap: 10,
  },
  dayRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  tzRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tzText: {
    fontFamily: fonts.medium,
    fontSize: 11,
    includeFontPadding: false,
  },

  /* Muted */
  mutedWrap: {
    padding: 14,
    gap: 12,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: {
    flex: 1,
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    paddingVertical: 0,
    includeFontPadding: false,
  },
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 22,
    paddingHorizontal: 12,
    gap: 8,
  },
  mutedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
  },
  mutedAvatar: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
  },
  unmuteBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  unmuteText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },

  /* Bottom sheet */
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: RADIUS.global,
    borderTopRightRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 34 : 20,
    gap: 14,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  sheetHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: RADIUS.full,
    marginBottom: 4,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  sheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 18,
    letterSpacing: -0.3,
    includeFontPadding: false,
  },
  modalOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
});
