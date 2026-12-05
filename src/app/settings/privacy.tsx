import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Animated, BackHandler, Easing, Modal, Pressable, RefreshControl, StyleSheet, Switch, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { alpha, useTheme } from "../../theme/theme";
import { Text, fonts, usePalette, secondaryFonts} from "../../components/ui";
import {
  ActionButton,
  Banner,
  HeaderPill,
  Page,
  SUCCESS,
  WARN,
  DANGER,
} from "../../components/settings/settings";
import {
  AppLockSetupModal,
  type PinModalMode,
} from "../../components/security/AppLockSetupModal";
import {
  ContactExclusionModal,
  type ExclusionMode,
} from "../../components/privacy/ContactExclusionModal";
import { BlockedContactsModal } from "../../components/privacy/BlockedContactsModal";
import { PrivacyCheckupModal } from "../../components/privacy/PrivacyCheckupModal";
import { useAppLock } from "../../hooks/useAppLock";
import type {
  OnlineVisibilityLevel,
  StatusVisibilityLevel,
  VisibilityLevel,
} from "../../lib/api/privacy.api";
import {
  usePrivacyStore,
  privacyStore,
} from "../../lib/privacy/privacyStore";
import { useToast } from "../../hooks/useToast";

/* ───────────────────────── Types & config ───────────────────────── */

type IconName = React.ComponentProps<typeof Ionicons>["name"];

type ExclusionField =
  | "lastSeenExceptions"
  | "profilePhotoExceptions"
  | "aboutExceptions"
  | "statusExceptions"
  | "statusIncluded";

type ExclusionConfig = {
  visible: boolean;
  field: ExclusionField | "";
  title: string;
  description: string;
  mode: ExclusionMode;
  selectedIds: string[];
};

type Option = { value: string; label: string; hint?: string };

type ListTarget = { field: ExclusionField; title: string; desc: string };

type VisField = {
  key: string;
  label: string;
  sub: string;
  icon: IconName;
  options: readonly Option[];
  exclude?: ListTarget;
  include?: ListTarget;
  normalize?: (v: unknown) => string;
};

const VISIBILITY_OPTIONS: readonly (Option & { value: VisibilityLevel })[] = [
  {
    value: "everyone",
    label: "Everyone",
    hint: "Visible to all Chatty users",
  },
  {
    value: "contacts",
    label: "My contacts",
    hint: "Visible only to people in your contacts",
  },
  {
    value: "contacts_except",
    label: "My contacts, except…",
    hint: "Hide from specific people in your contacts",
  },
  {
    value: "nobody",
    label: "Nobody",
    hint: "Hidden from everyone",
  },
];

const ONLINE_OPTIONS: readonly (Option & { value: OnlineVisibilityLevel })[] = [
  {
    value: "everyone",
    label: "Everyone",
    hint: "Anyone can see when you are actively online",
  },
  {
    value: "same_as_last_seen",
    label: "Same as last seen",
    hint: "Mirrors your Last seen privacy setting",
  },
];

const STATUS_OPTIONS: readonly (Option & { value: StatusVisibilityLevel })[] = [
  {
    value: "contacts",
    label: "My contacts",
    hint: "Share status updates with all saved contacts",
  },
  {
    value: "contacts_except",
    label: "My contacts, except…",
    hint: "Share with contacts except selected people",
  },
  {
    value: "only_share_with",
    label: "Only share with…",
    hint: "Share exclusively with chosen contacts",
  },
];

const VIS_FIELDS: readonly VisField[] = [
  {
    key: "lastSeenVisibility",
    label: "Last seen",
    sub: "Who can see when you were last active",
    icon: "time-outline",
    options: VISIBILITY_OPTIONS,
    exclude: {
      field: "lastSeenExceptions",
      title: "Hide last seen from…",
      desc: "Selected contacts won't see your last seen time.",
    },
  },
  {
    key: "onlineStatusVisibility",
    label: "Online status",
    sub: "Who can see when you're online",
    icon: "radio-outline",
    options: ONLINE_OPTIONS,
    normalize: (v) => (v === "same_as_last_seen" ? v : "everyone"),
  },
  {
    key: "profilePhotoVisibility",
    label: "Profile photo",
    sub: "Who can see your photo in chats and groups",
    icon: "image-outline",
    options: VISIBILITY_OPTIONS,
    exclude: {
      field: "profilePhotoExceptions",
      title: "Hide profile photo from…",
      desc: "Selected contacts will see a default avatar instead.",
    },
  },
  {
    key: "aboutVisibility",
    label: "About",
    sub: "Who can read your bio and status message",
    icon: "document-text-outline",
    options: VISIBILITY_OPTIONS,
    exclude: {
      field: "aboutExceptions",
      title: "Hide About from…",
      desc: "Selected contacts won't see your bio.",
    },
  },
  {
    key: "statusVisibility",
    label: "Status updates",
    sub: "Who can see your status and stories",
    icon: "aperture-outline",
    options: STATUS_OPTIONS,
    normalize: (v) => (typeof v === "string" && v ? v : "contacts"),
    exclude: {
      field: "statusExceptions",
      title: "Hide status from…",
      desc: "Selected contacts won't see your status updates.",
    },
    include: {
      field: "statusIncluded",
      title: "Only share status with…",
      desc: "Only selected contacts can see your status updates.",
    },
  },
];

const TIMEOUT_LABELS: Record<string, string> = {
  immediately: "Immediately",
  "1m": "After 1 min",
  "5m": "After 5 min",
  "15m": "After 15 min",
  "1h": "After 1 hour",
};

/* ───────────────────────── Building blocks ───────────────────────── */

function SectionHeader({
  title,
  hint,
}: {
  title: string;
  hint?: string;
}) {
  const p = usePalette();
  return (
    <View style={st.sectionHeader}>
      <SairaText
        style={[st.sectionTitle, { color: p.text2 }]}
        accessibilityRole="header"
      >
        {title}
      </SairaText>
      {hint ? (
        <SairaText style={[st.sectionHint, { color: p.muted }]}>{hint}</SairaText>
      ) : null}
    </View>
  );
}

function CardGroup({ children }: { children: React.ReactNode }) {
  const p = usePalette();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[st.card, { backgroundColor: p.card, borderColor: p.line }]}>
      {items.map((child, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <View style={[st.divider, { backgroundColor: p.line }]} /> : null}
          {child}
        </React.Fragment>
      ))}
    </View>
  );
}

function Section({
  title,
  hint,
  footer,
  children,
}: {
  title: string;
  hint?: string;
  footer?: string;
  children: React.ReactNode;
}) {
  const p = usePalette();
  return (
    <View style={st.section}>
      <SectionHeader title={title} hint={hint} />
      <CardGroup>{children}</CardGroup>
      {footer ? (
        <SairaText style={[st.sectionFooter, { color: p.muted }]}>{footer}</SairaText>
      ) : null}
    </View>
  );
}

function BadgePill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "primary" | "success" | "warn" | "danger";
}) {
  const p = usePalette();
  const c =
    tone === "danger"
      ? DANGER
      : tone === "warn"
        ? WARN
        : tone === "success"
          ? SUCCESS
          : tone === "primary"
            ? p.primary
            : p.muted;
  const bg = tone === "neutral" ? p.surface : alpha(c, p.isDarkBg ? 0.2 : 0.12);
  const fg = tone === "neutral" ? p.text2 : c;

  return (
    <View
      style={[
        st.badgePill,
        {
          backgroundColor: bg,
          borderColor:
            tone === "neutral" ? p.line : alpha(c, p.isDarkBg ? 0.34 : 0.2),
        },
      ]}
    >
      <SairaText style={[st.badgePillTxt, { color: fg }]} numberOfLines={1}>
        {label}
      </SairaText>
    </View>
  );
}

function Row({
  icon,
  label,
  labelBadge,
  sub,
  subBadge,
  value,
  badge,
  onPress,
  right,
  tone = "primary",
  mutedIcon = false,
  disabled,
  accessibilityLabel,
}: {
  icon: IconName;
  label: string;
  labelBadge?: { label: string; tone?: "neutral" | "primary" | "success" | "warn" | "danger" };
  sub?: string;
  subBadge?: { label: string; tone?: "neutral" | "primary" | "success" | "warn" | "danger" };
  value?: string;
  badge?: { label: string; tone?: "neutral" | "primary" | "success" | "warn" | "danger" };
  onPress?: () => void;
  right?: React.ReactNode;
  tone?: "primary" | "danger" | "warn" | "success";
  mutedIcon?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const p = usePalette();
  const tint =
    tone === "danger"
      ? DANGER
      : tone === "warn"
        ? WARN
        : tone === "success"
          ? SUCCESS
          : p.primary;

  const iconBg = mutedIcon ? p.surface : alpha(tint, p.isDarkBg ? 0.18 : 0.11);
  const iconColor = mutedIcon ? p.muted : tint;
  const isDanger = tone === "danger";

  const body = (
    <>
      <View style={[st.tile, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={18} color={iconColor} />
      </View>

      <View style={st.rowBody}>
        <View style={st.rowLabelLine}>
          <SairaText
            style={[st.rowLabel, { color: isDanger ? DANGER : p.text }]}
            numberOfLines={1}
          >
            {label}
          </SairaText>
          {labelBadge ? (
            <BadgePill label={labelBadge.label} tone={labelBadge.tone} />
          ) : null}
        </View>
        {sub || subBadge ? (
          <View style={st.rowSubLine}>
            {sub ? (
              <SairaText style={[st.rowSub, { color: p.muted }]}>{sub}</SairaText>
            ) : null}
            {subBadge ? (
              <BadgePill label={subBadge.label} tone={subBadge.tone} />
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={st.rowRight}>
        {badge ? (
          <BadgePill label={badge.label} tone={badge.tone} />
        ) : value ? (
          <SairaText style={[st.rowValue, { color: p.text2 }]} numberOfLines={1}>
            {value}
          </SairaText>
        ) : null}
        {right ??
          (onPress ? (
            <Ionicons
              name="chevron-forward"
              size={16}
              color={isDanger ? alpha(DANGER, 0.7) : p.muted}
            />
          ) : null)}
      </View>
    </>
  );

  if (!onPress) {
    return (
      <View style={[st.row, disabled && { opacity: 0.56 }]}>{body}</View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      accessibilityLabel={
        accessibilityLabel ?? (value ? `${label}, ${value}` : label)
      }
      style={({ pressed }) => [
        st.row,
        pressed && !disabled && { backgroundColor: p.pressed },
        disabled && { opacity: 0.56 },
      ]}
    >
      {body}
    </Pressable>
  );
}

function ToggleRow({
  icon,
  label,
  labelBadge,
  sub,
  value,
  onChange,
  disabled,
  tone = "primary",
  showStateText = true,
}: {
  icon: IconName;
  label: string;
  labelBadge?: { label: string; tone?: "neutral" | "primary" | "success" | "warn" | "danger" };
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  tone?: "primary" | "danger" | "warn" | "success";
  showStateText?: boolean;
}) {
  const p = usePalette();
  return (
    <Row
      icon={icon}
      label={label}
      labelBadge={labelBadge}
      sub={sub}
      tone={tone}
      mutedIcon={!value}
      disabled={disabled}
      right={
        <View style={st.switchWrap}>
          {showStateText ? (
            <SairaText
              style={[
                st.switchStateTxt,
                { color: value ? p.primary : p.muted },
              ]}
            >
              {value ? "On" : "Off"}
            </SairaText>
          ) : null}
          <Switch
            value={value}
            disabled={disabled}
            onValueChange={onChange}
            trackColor={{ false: p.line, true: p.primary }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={p.line}
            accessibilityRole="switch"
            accessibilityLabel={label}
            accessibilityState={{ checked: value, disabled: !!disabled }}
          />
        </View>
      }
    />
  );
}

function OptionSheet({
  visible,
  icon,
  title,
  description,
  options,
  value,
  onSelect,
  onClose,
  extra,
}: {
  visible: boolean;
  icon: IconName;
  title: string;
  description: string;
  options: readonly Option[];
  value: string;
  onSelect: (v: string) => void;
  onClose: () => void;
  extra?: {
    label: string;
    count: number;
    mode: "exclude" | "include";
    onPress: () => void;
  } | null;
}) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const slideAnim = useRef(new Animated.Value(28)).current;

  useEffect(() => {
    if (!visible) return;
    slideAnim.setValue(28);
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 210,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, slideAnim]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={st.sheetRoot}>
        <Pressable
          style={st.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close options"
        />
        <Animated.View
          style={[
            st.sheet,
            {
              backgroundColor: p.card,
              borderColor: p.line,
              paddingBottom: Math.max(insets.bottom + 14, 28),
              transform: [{ translateY: slideAnim }],
            },
          ]}
        >
          <View style={[st.handle, { backgroundColor: p.line }]} />

          <View style={st.sheetHeader}>
            <View
              style={[
                st.sheetIcon,
                { backgroundColor: alpha(p.primary, p.isDarkBg ? 0.2 : 0.12) },
              ]}
            >
              <Ionicons name={icon} size={19} color={p.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <SairaText style={[st.sheetTitle, { color: p.text }]} numberOfLines={1}>
                {title}
              </SairaText>
              <SairaText style={[st.sheetDesc, { color: p.muted }]}>
                {description}
              </SairaText>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [
                st.sheetCloseBtn,
                { backgroundColor: p.surface },
                pressed && { opacity: 0.65 },
              ]}
            >
              <Ionicons name="close" size={18} color={p.text2} />
            </Pressable>
          </View>

          <View style={st.sheetOptions}>
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => onSelect(opt.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={opt.label}
                  style={({ pressed }) => [
                    st.optRow,
                    {
                      borderColor: selected
                        ? alpha(p.primary, p.isDarkBg ? 0.55 : 0.4)
                        : p.line,
                      backgroundColor: selected
                        ? alpha(p.primary, p.isDarkBg ? 0.16 : 0.08)
                        : pressed
                          ? p.pressed
                          : p.surface,
                    },
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <SairaText
                      style={[
                        st.optLabel,
                        { color: selected ? p.primary : p.text },
                      ]}
                    >
                      {opt.label}
                    </SairaText>
                    {opt.hint ? (
                      <SairaText style={[st.optHint, { color: p.muted }]}>
                        {opt.hint}
                      </SairaText>
                    ) : null}
                  </View>
                  <View
                    style={[
                      st.radioOuter,
                      {
                        borderColor: selected ? p.primary : p.line,
                        backgroundColor: selected ? p.primary : "transparent",
                      },
                    ]}
                  >
                    {selected ? (
                      <Ionicons name="checkmark" size={14} color={p.onPrimary} />
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          {extra ? (
            <Pressable
              onPress={extra.onPress}
              accessibilityRole="button"
              accessibilityLabel={extra.label}
              style={({ pressed }) => [
                st.sheetExtraCard,
                {
                  backgroundColor: alpha(
                    extra.mode === "exclude" ? DANGER : p.primary,
                    p.isDarkBg ? 0.14 : 0.08,
                  ),
                  borderColor: alpha(
                    extra.mode === "exclude" ? DANGER : p.primary,
                    0.24,
                  ),
                },
                pressed && { opacity: 0.78 },
              ]}
            >
              <Ionicons
                name="people-outline"
                size={17}
                color={extra.mode === "exclude" ? DANGER : p.primary}
              />
              <SairaText
                style={[
                  st.sheetExtraTxt,
                  { color: extra.mode === "exclude" ? DANGER : p.primary },
                ]}
              >
                {extra.label}
              </SairaText>
              <BadgePill
                label={
                  extra.count > 0
                    ? `${extra.count} ${extra.mode === "exclude" ? "excluded" : "included"}`
                    : "None"
                }
                tone={
                  extra.count > 0
                    ? extra.mode === "exclude"
                      ? "danger"
                      : "primary"
                    : "neutral"
                }
              />
              <Ionicons
                name="chevron-forward"
                size={15}
                color={extra.mode === "exclude" ? DANGER : p.primary}
              />
            </Pressable>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

/* ───────────────────────── Screen ───────────────────────── */

export default function Privacy() {
  const router = useRouter();
  const p = usePalette();
  const { colors } = useTheme();
  const toast = useToast();

  const {
    privacy,
    blockedUsers,
    groups,
    loading,
    refreshing,
    loadingGroups,
    savingCount,
    isLoaded,
    groupsLoaded,
    offline,
    lastSavedAt,
    error,
    saveError,
  } = usePrivacyStore();

  const {
    isConfigured: appLockConfigured,
    autoLockDuration,
    biometricsEnabled,
    lockNow,
  } = useAppLock();

  const priv = privacy as unknown as Record<string, any>;

  const saving = savingCount > 0;
  const initialLoading = loading && !isLoaded;
  const interactionDisabled = initialLoading || saving;

  const [showSavedPill, setShowSavedPill] = useState(false);
  const [checkupOpen, setCheckupOpen] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [sheetKey, setSheetKey] = useState<string | null>(null);
  const [appLockModalMode, setAppLockModalMode] = useState<PinModalMode | null>(
    null,
  );
  const [exclusionConfig, setExclusionConfig] = useState<ExclusionConfig>({
    visible: false,
    field: "",
    title: "",
    description: "",
    mode: "exclude",
    selectedIds: [],
  });

  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!lastSavedAt || saving) {
      if (saving) setShowSavedPill(false);
      return;
    }
    setShowSavedPill(true);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => {
      setShowSavedPill(false);
    }, 2000);
  }, [lastSavedAt, saving]);

  const handleBack = useCallback(() => {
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
      void privacyStore.loadAll({ refresh: false });

      const backSub = BackHandler?.addEventListener?.("hardwareBackPress", () =>
        handleBackRef.current(),
      );

      return () => {
        backSub?.remove?.();
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      };
    }, []),
  );

  const openExclusion = (
    field: ExclusionField,
    title: string,
    description: string,
    mode: ExclusionMode = "exclude",
  ) => {
    const currentList = (privacyStore.getState().privacy as any)[field] || [];
    setExclusionConfig({
      visible: true,
      field,
      title,
      description,
      mode,
      selectedIds: currentList,
    });
  };

  const currentValue = (cfg: VisField): string => {
    const raw = priv[cfg.key];
    return cfg.normalize ? cfg.normalize(raw) : String(raw ?? "");
  };

  const listTargetFor = (cfg: VisField, v: string) =>
    v === "contacts_except"
      ? cfg.exclude
      : v === "only_share_with"
        ? cfg.include
        : undefined;

  const displayMetaFor = (cfg: VisField) => {
    const v = currentValue(cfg);
    if (v === "contacts_except" && cfg.exclude) {
      const n = (priv[cfg.exclude.field] || []).length;
      return {
        value: "My contacts",
        badge: {
          label: n > 0 ? `Except ${n}` : "Choose…",
          tone: (n > 0 ? "warn" : "neutral") as "warn" | "neutral",
        },
        a11y: n > 0 ? `My contacts, except ${n}` : "My contacts, except",
      };
    }
    if (v === "only_share_with" && cfg.include) {
      const n = (priv[cfg.include.field] || []).length;
      return {
        value: "Custom",
        badge: {
          label: n > 0 ? `${n} selected` : "Choose…",
          tone: (n > 0 ? "primary" : "neutral") as "primary" | "neutral",
        },
        a11y: n > 0 ? `Only share with ${n} selected` : "Only share with",
      };
    }
    const label = cfg.options.find((o) => o.value === v)?.label ?? "";
    return {
      value: label,
      badge: undefined,
      a11y: label,
    };
  };

  const handlePick = async (cfg: VisField, v: string) => {
    setSheetKey(null);
    if (v === currentValue(cfg)) return;
    const ok = await privacyStore.setPrivacy(cfg.key as never, v as never);
    const target = listTargetFor(cfg, v);
    if (ok && target) {
      await new Promise((r) => setTimeout(r, 250));
      openExclusion(
        target.field,
        target.title,
        target.desc,
        v === "only_share_with" ? "include" : "exclude",
      );
    }
  };

  const groupIdSet = useMemo(
    () => new Set(groups.map((g) => String(g.id))),
    [groups],
  );

  const isGroupsBusy = loadingGroups && !groupsLoaded;
  const lockedList: string[] = privacy.lockedChats || [];
  const lockedGroupCount = lockedList.filter((id) => groupIdSet.has(id)).length;
  const lockedIndividualCount = lockedList.length - lockedGroupCount;
  const lockedTotal = lockedList.length;

  const isAppLockActive = Boolean(appLockConfigured);
  const blockedCount = blockedUsers.length;

  const activeCfg = VIS_FIELDS.find((f) => f.key === sheetKey) ?? null;
  const activeValue = activeCfg ? currentValue(activeCfg) : "";
  const activeTarget = activeCfg ? listTargetFor(activeCfg, activeValue) : null;
  const activeTargetCount = activeTarget
    ? ((priv[activeTarget.field] || []) as string[]).length
    : 0;

  const timeoutLabel = TIMEOUT_LABELS[autoLockDuration] ?? `After ${autoLockDuration}`;
  const lockSummary = isAppLockActive
    ? `${biometricsEnabled ? "PIN + Biometrics" : "PIN lock"} · ${timeoutLabel}`
    : "Require a 4-digit PIN to unlock Chatty";

  const lockedChatsSub = isGroupsBusy
    ? "Checking locked chats & groups…"
    : lockedTotal === 0
      ? "Lock a chat from Contact Info or Group Info"
      : `${lockedIndividualCount} chat${lockedIndividualCount === 1 ? "" : "s"} · ${lockedGroupCount} group${lockedGroupCount === 1 ? "" : "s"}`;

  const gradStart = alpha(p.primary, p.isDarkBg ? 0.24 : 0.11);
  const gradEnd = alpha(colors.gradientEnd ?? p.primary, p.isDarkBg ? 0.1 : 0.04);

  return (
    <Page
      icon="shield-checkmark-outline"
      title="Privacy"
      subtitle="Visibility, messaging receipts & screen lock"
      onBack={handleBack}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void privacyStore.loadAll({ refresh: true });
          }}
          tintColor={p.primary}
          colors={[p.primary]}
        />
      }
      right={
        initialLoading ? (
          <View style={st.headerStatusWrap}>
            <ActivityIndicator size="small" color={p.primary} />
          </View>
        ) : (
          <HeaderPill
            icon={
              saving
                ? "sync-outline"
                : showSavedPill
                  ? "checkmark-circle"
                  : isAppLockActive
                    ? "shield-checkmark-outline"
                    : "lock-closed-outline"
            }
            label={
              saving
                ? "Saving"
                : showSavedPill
                  ? "Saved"
                  : isAppLockActive
                    ? "Protected"
                    : "Standard"
            }
            color={
              saving
                ? p.primary
                : showSavedPill || isAppLockActive
                  ? SUCCESS
                  : p.muted
            }
            accessibilityLabel={
              saving
                ? "Saving privacy settings"
                : showSavedPill
                  ? "Privacy settings saved"
                  : isAppLockActive
                    ? "App Lock protected"
                    : "Standard privacy"
            }
          />
        )
      }
    >
      {/* Sync / Error / Save Banners */}
      {initialLoading ? (
        <View
          style={[
            st.syncRow,
            {
              backgroundColor: alpha(p.primary, p.isDarkBg ? 0.14 : 0.08),
              borderColor: alpha(p.primary, 0.24),
            },
          ]}
          accessibilityRole="progressbar"
        >
          <ActivityIndicator size="small" color={p.primary} />
          <SairaText style={[st.syncText, { color: p.text2 }]}>
            Syncing your privacy preferences…
          </SairaText>
        </View>
      ) : null}

      {error && !isLoaded ? (
        <View style={st.alertStack}>
          <Banner tone="danger" text={error} />
          <ActionButton
            label="Retry"
            icon="refresh-outline"
            variant="ghost"
            onPress={() => {
              void privacyStore.loadAll({ refresh: true });
            }}
          />
        </View>
      ) : error ? (
        <View style={st.alertStack}>
          <Banner tone={offline ? "warn" : "danger"} text={error} />
        </View>
      ) : null}

      {saveError ? (
        <View style={st.alertStack}>
          <Banner tone="danger" text={saveError} />
        </View>
      ) : null}

      {/* Privacy Checkup Card */}
      <View
        style={[
          st.checkupWrap,
          {
            backgroundColor: p.card,
            borderColor: alpha(p.primary, p.isDarkBg ? 0.34 : 0.22),
          },
        ]}
      >
        <LinearGradient
          colors={[gradStart, gradEnd]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={st.checkupCard}
        >
          <Ionicons
            name="shield-checkmark"
            size={108}
            color={alpha(p.primary, p.isDarkBg ? 0.08 : 0.06)}
            style={st.checkupWatermark}
          />

          <View style={st.checkupMain}>
            <View
              style={[
                st.shieldHalo,
                { backgroundColor: alpha(p.primary, p.isDarkBg ? 0.22 : 0.14) },
              ]}
            >
              <View style={[st.shieldCore, { backgroundColor: p.primary }]}>
                <Ionicons
                  name="shield-checkmark"
                  size={19}
                  color={p.onPrimary}
                />
              </View>
            </View>

            <View style={st.checkupBody}>
              <View style={st.checkupTitleRow}>
                <SairaText style={[st.checkupTitle, { color: p.text }]}>
                  Privacy checkup
                </SairaText>
                <BadgePill
                  label={isAppLockActive ? "Lock on" : "Quick audit"}
                  tone={isAppLockActive ? "success" : "primary"}
                />
              </View>
              <SairaText style={[st.checkupDesc, { color: p.text2 }]}>
                Review who can reach you, what info you share, and your screen
                lock in 4 guided steps.
              </SairaText>
            </View>
          </View>

          <View style={st.checkupFooter}>
            <Pressable
              onPress={() => setCheckupOpen(true)}
              disabled={initialLoading}
              accessibilityRole="button"
              accessibilityLabel="Start privacy checkup"
              accessibilityState={{ disabled: initialLoading }}
              style={({ pressed }) => [
                st.checkupCta,
                { backgroundColor: p.primary },
                pressed && !initialLoading && { opacity: 0.88 },
                initialLoading && { opacity: 0.55 },
              ]}
            >
              <SairaText style={[st.checkupCtaTxt, { color: p.onPrimary }]}>
                Start checkup
              </SairaText>
              <Ionicons name="arrow-forward" size={15} color={p.onPrimary} />
            </Pressable>
          </View>
        </LinearGradient>
      </View>

      {/* Personal Information */}
      <Section
        title="Personal information"
        hint="5 settings"
        footer="If you hide your Last seen, you also won't see other people's last seen or online status."
      >
        {VIS_FIELDS.map((cfg) => {
          const meta = displayMetaFor(cfg);
          return (
            <Row
              key={cfg.key}
              icon={cfg.icon}
              label={cfg.label}
              sub={cfg.sub}
              value={meta.value}
              badge={meta.badge}
              accessibilityLabel={`${cfg.label}, ${meta.a11y}`}
              disabled={interactionDisabled}
              onPress={() => setSheetKey(cfg.key)}
            />
          );
        })}
      </Section>

      {/* Messaging */}
      <Section
        title="Messaging"
        footer="Read receipts are mutual: turning them off also hides receipts from everyone else."
      >
        <ToggleRow
          icon="checkmark-done-outline"
          label="Read receipts"
          sub="Show blue checkmarks when you read messages"
          value={Boolean(privacy.readReceipts)}
          disabled={interactionDisabled}
          onChange={(v) => {
            void privacyStore.setPrivacy("readReceipts", v);
          }}
        />
        <ToggleRow
          icon="ellipsis-horizontal-outline"
          label="Typing indicator"
          sub="Show when you are actively typing in a chat"
          value={Boolean(privacy.typingIndicator)}
          disabled={interactionDisabled}
          onChange={(v) => {
            void privacyStore.setPrivacy("typingIndicator", v);
          }}
        />
      </Section>

      {/* Security */}
      <View style={st.section}>
        <SectionHeader
          title="Security"
          hint={isAppLockActive ? "PIN active" : undefined}
        />

        <CardGroup>
          <Row
            icon="ban-outline"
            label="Blocked contacts"
            sub="Blocked people can't message, call, or view updates"
            tone="danger"
            badge={{
              label: blockedCount > 0 ? `${blockedCount} blocked` : "None",
              tone: blockedCount > 0 ? "danger" : "neutral",
            }}
            accessibilityLabel={`Blocked contacts, ${blockedCount} blocked`}
            onPress={() => setBlockedOpen(true)}
          />
          <Row
            icon="chatbubbles-outline"
            label="Locked chats"
            sub={lockedChatsSub}
            badge={
              isGroupsBusy
                ? undefined
                : {
                    label: lockedTotal === 0 ? "None" : `${lockedTotal} locked`,
                    tone: lockedTotal > 0 ? "primary" : "neutral",
                  }
            }
            right={
              isGroupsBusy ? (
                <View style={st.loadingInline}>
                  <ActivityIndicator size="small" color={p.primary} />
                  <SairaText style={[st.rowValue, { color: p.muted }]}>
                    Loading…
                  </SairaText>
                </View>
              ) : undefined
            }
            accessibilityLabel={`Locked chats, ${isGroupsBusy ? "Loading" : lockedTotal === 0 ? "None" : `${lockedTotal} locked`}`}
          />
        </CardGroup>

        <View style={st.cardGap} />

        <CardGroup>
          <ToggleRow
            icon={isAppLockActive ? "shield-checkmark-outline" : "lock-closed-outline"}
            label="App Lock"
            labelBadge={{
              label: isAppLockActive ? "Enabled" : "Off",
              tone: isAppLockActive ? "success" : "neutral",
            }}
            sub={lockSummary}
            value={isAppLockActive}
            disabled={initialLoading}
            tone={isAppLockActive ? "success" : "primary"}
            showStateText={false}
            onChange={(on) => setAppLockModalMode(on ? "SETUP" : "DISABLE")}
          />

          {isAppLockActive ? (
            <Row
              icon="options-outline"
              label="Manage App Lock"
              sub="Auto-lock delay & biometric unlock"
              value={timeoutLabel}
              onPress={() => router.push("/settings/app-lock" as never)}
            />
          ) : null}

          {isAppLockActive ? (
            <Row
              icon="keypad-outline"
              label="Change PIN"
              sub="Update your 4-digit unlock code"
              onPress={() => setAppLockModalMode("CHANGE")}
            />
          ) : null}

          {isAppLockActive ? (
            <Row
              icon="lock-closed"
              label="Lock now"
              sub="Lock Chatty immediately on this device"
              tone="warn"
              onPress={() => lockNow()}
            />
          ) : null}

          {isAppLockActive ? (
            <Row
              icon="close-circle-outline"
              label="Turn off App Lock"
              sub="Verify your PIN to remove screen lock"
              tone="danger"
              onPress={() => setAppLockModalMode("DISABLE")}
            />
          ) : null}
        </CardGroup>

        <SairaText style={[st.sectionFooter, { color: p.muted }]}>
          App Lock protects this device with your account PIN and optional
          Face ID or fingerprint authentication.
        </SairaText>
      </View>

      <View style={st.bottomSpace} />

      {/* Option sheet */}
      <OptionSheet
        visible={Boolean(activeCfg)}
        icon={activeCfg?.icon ?? "eye-outline"}
        title={activeCfg?.label ?? ""}
        description={activeCfg?.sub ?? ""}
        options={activeCfg?.options ?? []}
        value={activeValue}
        onClose={() => setSheetKey(null)}
        onSelect={(v) => {
          if (activeCfg) void handlePick(activeCfg, v);
        }}
        extra={
          activeTarget
            ? {
                label:
                  activeValue === "only_share_with"
                    ? "Edit selected contacts"
                    : "Edit excluded contacts",
                count: activeTargetCount,
                mode: activeValue === "only_share_with" ? "include" : "exclude",
                onPress: () => {
                  setSheetKey(null);
                  setTimeout(
                    () =>
                      openExclusion(
                        activeTarget.field,
                        activeTarget.title,
                        activeTarget.desc,
                        activeValue === "only_share_with"
                          ? "include"
                          : "exclude",
                      ),
                    250,
                  );
                },
              }
            : null
        }
      />

      {/* Modals */}
      <ContactExclusionModal
        visible={exclusionConfig.visible}
        title={exclusionConfig.title}
        description={exclusionConfig.description}
        mode={exclusionConfig.mode}
        initialSelectedIds={exclusionConfig.selectedIds}
        onClose={() =>
          setExclusionConfig((prev) => ({ ...prev, visible: false }))
        }
        onSave={async (ids) => {
          if (exclusionConfig.field) {
            return privacyStore.updateExceptions(exclusionConfig.field, ids);
          }
          return true;
        }}
      />

      <BlockedContactsModal
        visible={blockedOpen}
        onClose={() => setBlockedOpen(false)}
      />

      <PrivacyCheckupModal
        visible={checkupOpen}
        privacy={privacy}
        appLockEnabled={isAppLockActive}
        blockedCount={blockedCount}
        saving={saving}
        onClose={() => setCheckupOpen(false)}
        onUpdatePrivacy={(k, v) => privacyStore.setPrivacy(k, v)}
        onOpenBlocked={() => {
          setCheckupOpen(false);
          setBlockedOpen(true);
        }}
        onOpenAppLock={() => {
          setCheckupOpen(false);
          setAppLockModalMode(isAppLockActive ? "CHANGE" : "SETUP");
        }}
      />

      <AppLockSetupModal
        mode={appLockModalMode}
        onClose={() => setAppLockModalMode(null)}
        onSuccess={(msg) => {
          setAppLockModalMode(null);
          toast.success(msg);
        }}
      />
    </Page>
  );
}

/* ───────────────────────── Styles ───────────────────────── */

const st = StyleSheet.create({
  headerStatusWrap: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  syncRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    marginBottom: 14,
  },
  syncText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  alertStack: {
    gap: 10,
    marginBottom: 14,
  },

  /* Checkup hero card */
  checkupWrap: {
    borderRadius: RADIUS.global,
    borderWidth: 1,
    overflow: "hidden",
  },
  checkupCard: {
    paddingHorizontal: 16,
    paddingVertical: 15,
    gap: 13,
    overflow: "hidden",
  },
  checkupWatermark: {
    position: "absolute",
    right: -18,
    bottom: -24,
  },
  checkupMain: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 13,
  },
  shieldHalo: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  shieldCore: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  checkupBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  checkupTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  checkupTitle: {
    fontFamily: fonts.bold,
    fontSize: 16.5,
    lineHeight: 21,
    letterSpacing: -0.25,
    includeFontPadding: false,
  },
  checkupDesc: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  checkupFooter: {
    flexDirection: "row",
    alignItems: "center",
  },
  checkupCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: RADIUS.full,
  },
  checkupCtaTxt: {
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
    includeFontPadding: false,
  },

  /* Sections & cards */
  section: {
    marginTop: 22,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
    marginBottom: 8,
  },
  sectionTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    includeFontPadding: false,
  },
  sectionHint: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  sectionFooter: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 17,
    paddingHorizontal: 6,
    marginTop: 8,
  },
  card: {
    borderRadius: RADIUS.global,
    borderWidth: 1,
    overflow: "hidden",
  },
  cardGap: {
    height: 12,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 64,
  },

  /* Rows */
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 58,
  },
  tile: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowLabelLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  rowLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 14.5,
    lineHeight: 19,
    includeFontPadding: false,
    flexShrink: 1,
  },
  rowSubLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  rowSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  rowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  rowValue: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    maxWidth: 120,
    includeFontPadding: false,
  },
  loadingInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  switchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  switchStateTxt: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    includeFontPadding: false,
  },

  /* Badges */
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  badgePillTxt: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    lineHeight: 14,
    includeFontPadding: false,
  },

  /* Option sheet */
  sheetRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.48)",
  },
  sheet: {
    borderTopLeftRadius: RADIUS.global,
    borderTopRightRadius: RADIUS.global,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  handle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: RADIUS.full,
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  sheetIcon: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 17.5,
    lineHeight: 22,
    letterSpacing: -0.2,
    includeFontPadding: false,
  },
  sheetDesc: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
    lineHeight: 17,
  },
  sheetCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetOptions: {
    marginTop: 16,
    gap: 8,
  },
  optRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    minHeight: 54,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  optLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 14.5,
    includeFontPadding: false,
  },
  optHint: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetExtraCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    minHeight: 48,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    marginTop: 12,
  },
  sheetExtraTxt: {
    flex: 1,
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
    includeFontPadding: false,
  },

  bottomSpace: {
    height: 24,
  },
});
