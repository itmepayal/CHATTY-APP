import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  BackHandler,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { alpha } from "../../theme/theme";
import { Text, fonts, usePalette } from "../../components/ui";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  Page,
  SUCCESS,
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
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";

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
  { value: "everyone", label: "Everyone" },
  { value: "contacts", label: "My contacts" },
  { value: "contacts_except", label: "My contacts, except…" },
  { value: "nobody", label: "Nobody" },
];

const ONLINE_OPTIONS: readonly (Option & { value: OnlineVisibilityLevel })[] = [
  { value: "everyone", label: "Everyone" },
  {
    value: "same_as_last_seen",
    label: "Same as last seen",
    hint: "Follows your last seen setting",
  },
];

const STATUS_OPTIONS: readonly (Option & { value: StatusVisibilityLevel })[] = [
  { value: "contacts", label: "My contacts" },
  { value: "contacts_except", label: "My contacts, except…" },
  { value: "only_share_with", label: "Only share with…" },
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

/* ───────────────────────── Building blocks ───────────────────────── */

function Section({
  title,
  footer,
  children,
}: {
  title: string;
  footer?: string;
  children: React.ReactNode;
}) {
  const p = usePalette();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={st.section}>
      <Text
        style={[st.sectionTitle, { color: p.text2 }]}
        accessibilityRole="header"
      >
        {title}
      </Text>
      <View style={[st.card, { backgroundColor: p.card, borderColor: p.line }]}>
        {items.map((child, i) => (
          <React.Fragment key={i}>
            {i > 0 ? (
              <View style={[st.divider, { backgroundColor: p.line }]} />
            ) : null}
            {child}
          </React.Fragment>
        ))}
      </View>
      {footer ? (
        <Text style={[st.sectionFooter, { color: p.muted }]}>{footer}</Text>
      ) : null}
    </View>
  );
}

function Row({
  icon,
  label,
  sub,
  value,
  onPress,
  right,
  danger,
  disabled,
}: {
  icon: IconName;
  label: string;
  sub?: string;
  value?: string;
  onPress?: () => void;
  right?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  const p = usePalette();
  const tint = danger ? DANGER : p.primary;

  const body = (
    <>
      <View style={[st.tile, { backgroundColor: alpha(tint, 0.12) }]}>
        <Ionicons name={icon} size={18} color={tint} />
      </View>
      <View style={st.rowBody}>
        <Text style={[st.rowLabel, { color: p.text }]} numberOfLines={1}>
          {label}
        </Text>
        {sub ? (
          <Text style={[st.rowSub, { color: p.muted }]}>{sub}</Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[st.rowValue, { color: p.muted }]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {right ??
        (onPress ? (
          <Ionicons name="chevron-forward" size={16} color={p.muted} />
        ) : null)}
    </>
  );

  if (!onPress) return <View style={st.row}>{body}</View>;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [
        st.row,
        pressed && { backgroundColor: alpha(p.primary, 0.06) },
        disabled && { opacity: 0.6 },
      ]}
    >
      {body}
    </Pressable>
  );
}

function ToggleRow({
  icon,
  label,
  sub,
  value,
  onChange,
  disabled,
}: {
  icon: IconName;
  label: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const p = usePalette();
  return (
    <Row
      icon={icon}
      label={label}
      sub={sub}
      right={
        <Switch
          value={value}
          disabled={disabled}
          onValueChange={onChange}
          trackColor={{ false: p.line, true: p.primary }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={p.line}
          accessibilityLabel={label}
        />
      }
    />
  );
}

function OptionSheet({
  visible,
  title,
  description,
  options,
  value,
  onSelect,
  onClose,
  extra,
}: {
  visible: boolean;
  title: string;
  description: string;
  options: readonly Option[];
  value: string;
  onSelect: (v: string) => void;
  onClose: () => void;
  extra?: { label: string; onPress: () => void } | null;
}) {
  const p = usePalette();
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
          accessibilityLabel="Close"
        />
        <View
          style={[st.sheet, { backgroundColor: p.card, borderColor: p.line }]}
        >
          <View style={[st.handle, { backgroundColor: p.line }]} />
          <Text style={[st.sheetTitle, { color: p.text }]}>{title}</Text>
          <Text style={[st.sheetDesc, { color: p.muted }]}>{description}</Text>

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
                      borderColor: selected ? alpha(p.primary, 0.45) : p.line,
                      backgroundColor: selected
                        ? alpha(p.primary, 0.08)
                        : pressed
                          ? alpha(p.primary, 0.04)
                          : "transparent",
                    },
                  ]}
                >
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={[st.optLabel, { color: p.text }]}>
                      {opt.label}
                    </Text>
                    {opt.hint ? (
                      <Text style={[st.optHint, { color: p.muted }]}>
                        {opt.hint}
                      </Text>
                    ) : null}
                  </View>
                  <Ionicons
                    name={selected ? "checkmark-circle" : "ellipse-outline"}
                    size={22}
                    color={selected ? p.primary : p.line}
                  />
                </Pressable>
              );
            })}
          </View>

          {extra ? (
            <Pressable
              onPress={extra.onPress}
              accessibilityRole="button"
              accessibilityLabel={extra.label}
              style={st.sheetExtra}
            >
              <Ionicons name="people-outline" size={16} color={p.primary} />
              <Text style={[st.sheetExtraTxt, { color: p.primary }]}>
                {extra.label}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

/* ───────────────────────── Screen ───────────────────────── */

export default function Privacy() {
  const router = useRouter();
  const p = usePalette();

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
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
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
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const showToastNotice = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setStatusMessage((cur) => (cur === msg ? null : cur));
    }, 3500);
  }, []);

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
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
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

  const summaryFor = (cfg: VisField): string => {
    const v = currentValue(cfg);
    if (v === "contacts_except" && cfg.exclude) {
      const n = (priv[cfg.exclude.field] || []).length;
      return n > 0 ? `Except ${n}` : "Except…";
    }
    if (v === "only_share_with" && cfg.include) {
      const n = (priv[cfg.include.field] || []).length;
      return n > 0 ? `${n} selected` : "Only share…";
    }
    return cfg.options.find((o) => o.value === v)?.label ?? "";
  };

  const listTargetFor = (cfg: VisField, v: string) =>
    v === "contacts_except"
      ? cfg.exclude
      : v === "only_share_with"
        ? cfg.include
        : undefined;

  const handlePick = async (cfg: VisField, v: string) => {
    setSheetKey(null);
    if (v === currentValue(cfg)) return;
    const ok = await privacyStore.setPrivacy(cfg.key as never, v as never);
    const target = listTargetFor(cfg, v);
    if (ok && target) {
      // let the sheet finish closing before opening the next modal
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

  const isAppLockActive = Boolean(appLockConfigured || privacy.appLockEnabled);
  const blockedCount = blockedUsers.length;

  const activeCfg = VIS_FIELDS.find((f) => f.key === sheetKey) ?? null;
  const activeValue = activeCfg ? currentValue(activeCfg) : "";
  const activeTarget = activeCfg ? listTargetFor(activeCfg, activeValue) : null;

  const lockSummary = isAppLockActive
    ? `PIN${biometricsEnabled ? " + biometrics" : ""} · locks ${
        autoLockDuration === "immediately"
          ? "immediately"
          : `after ${autoLockDuration}`
      }`
    : "Require a PIN to open Chatty on this device";

  const lockedChatsValue = isGroupsBusy
    ? "Loading…"
    : lockedTotal === 0
      ? "None"
      : `${lockedTotal} locked`;

  const lockedChatsSub = isGroupsBusy
    ? undefined
    : lockedTotal === 0
      ? "Lock a chat from its Contact Info or Group Info"
      : `${lockedIndividualCount} chat${lockedIndividualCount === 1 ? "" : "s"} · ${lockedGroupCount} group${lockedGroupCount === 1 ? "" : "s"}`;

  return (
    <Page
      icon="lock-closed-outline"
      title="Privacy"
      subtitle="Control who sees your info and how Chatty is secured"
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
          <ActivityIndicator size="small" color={p.primary} />
        ) : (
          <HeaderPill
            icon={
              saving
                ? "refresh-outline"
                : showSavedPill
                  ? "checkmark-circle"
                  : isAppLockActive
                    ? "shield-checkmark-outline"
                    : "lock-closed-outline"
            }
            label={
              saving
                ? "Saving…"
                : showSavedPill
                  ? "Saved"
                  : isAppLockActive
                    ? "Protected"
                    : "Standard"
            }
            color={showSavedPill || isAppLockActive ? SUCCESS : p.primary}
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
      {/* Loading / errors */}
      {initialLoading ? (
        <>
          <View
            style={[
              st.loadingCard,
              { backgroundColor: p.card, borderColor: p.line },
            ]}
          >
            <ActivityIndicator size="small" color={p.primary} />
            <Text style={[st.loadingText, { color: p.muted }]}>
              Loading privacy settings…
            </Text>
          </View>
          <Gap />
        </>
      ) : null}

      {error && !isLoaded ? (
        <>
          <Banner tone="danger" text={error} />
          <Gap />
          <ActionButton
            label="Retry"
            icon="refresh-outline"
            variant="ghost"
            onPress={() => {
              void privacyStore.loadAll({ refresh: true });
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

      {statusMessage ? (
        <>
          <Banner tone="success" text={statusMessage} />
          <Gap />
        </>
      ) : null}

      {/* Checkup hero */}
      <View style={[st.hero, { backgroundColor: p.primary }]}>
        <Ionicons
          name="shield-checkmark"
          size={150}
          color={alpha(p.onPrimary, 0.09)}
          style={st.heroWatermark}
        />
        <View style={st.heroTop}>
          <View
            style={[st.heroIcon, { backgroundColor: alpha(p.onPrimary, 0.16) }]}
          >
            <Ionicons
              name="shield-checkmark-outline"
              size={22}
              color={p.onPrimary}
            />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[st.heroTitle, { color: p.onPrimary }]}>
              Privacy checkup
            </Text>
            <Text style={[st.heroDesc, { color: alpha(p.onPrimary, 0.85) }]}>
              Review who sees your info, your read receipts, and your screen
              lock in a few quick steps.
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => setCheckupOpen(true)}
          disabled={initialLoading}
          accessibilityRole="button"
          accessibilityLabel="Start privacy checkup"
          style={({ pressed }) => [
            st.heroBtn,
            { backgroundColor: p.onPrimary },
            pressed && { opacity: 0.88 },
            initialLoading && { opacity: 0.6 },
          ]}
        >
          <Text style={[st.heroBtnTxt, { color: p.primary }]}>
            Start checkup
          </Text>
        </Pressable>
      </View>

      {/* Personal info */}
      <Section
        title="Who can see my personal info"
        footer="If you hide your last seen, you won't see other people's last seen or online status either."
      >
        {VIS_FIELDS.map((cfg) => (
          <Row
            key={cfg.key}
            icon={cfg.icon}
            label={cfg.label}
            sub={cfg.sub}
            value={summaryFor(cfg)}
            disabled={interactionDisabled}
            onPress={() => setSheetKey(cfg.key)}
          />
        ))}
      </Section>

      {/* Messaging */}
      <Section
        title="Messaging"
        footer="Read receipts are two-way: if you turn them off, you won't see them from others."
      >
        <ToggleRow
          icon="checkmark-done-outline"
          label="Read receipts"
          sub="Show blue ticks when you've read a message"
          value={Boolean(privacy.readReceipts)}
          disabled={interactionDisabled}
          onChange={(v) => {
            void privacyStore.setPrivacy("readReceipts", v);
          }}
        />
        <ToggleRow
          icon="ellipsis-horizontal-outline"
          label="Typing indicator"
          sub="Let others see when you're typing"
          value={Boolean(privacy.typingIndicator)}
          disabled={interactionDisabled}
          onChange={(v) => {
            void privacyStore.setPrivacy("typingIndicator", v);
          }}
        />
      </Section>

      {/* Security */}
      <Section title="Security">
        <Row
          icon="person-remove-outline"
          label="Blocked contacts"
          value={String(blockedCount)}
          danger
          onPress={() => setBlockedOpen(true)}
        />
        <ToggleRow
          icon="lock-closed-outline"
          label="App Lock"
          sub={lockSummary}
          value={isAppLockActive}
          disabled={initialLoading}
          onChange={(on) => setAppLockModalMode(on ? "SETUP" : "DISABLE")}
        />
        {isAppLockActive ? (
          <Row
            icon="settings-outline"
            label="Manage App Lock"
            sub="Auto-lock timing and biometrics"
            onPress={() => router.push("/settings/app-lock" as never)}
          />
        ) : null}
        {isAppLockActive ? (
          <Row
            icon="finger-print-outline"
            label="Change PIN"
            onPress={() => setAppLockModalMode("CHANGE")}
          />
        ) : null}
        {isAppLockActive ? (
          <Row
            icon="flash-outline"
            label="Lock now"
            onPress={() => lockNow()}
          />
        ) : null}
        <Row
          icon="chatbubble-ellipses-outline"
          label="Locked chats"
          sub={lockedChatsSub}
          value={lockedChatsValue}
        />
      </Section>

      <View style={st.bottomSpace} />

      {/* Option sheet */}
      <OptionSheet
        visible={Boolean(activeCfg)}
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
          showToastNotice(msg);
        }}
      />
    </Page>
  );
}

/* ───────────────────────── Styles ───────────────────────── */

const st = StyleSheet.create({
  loadingCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  loadingText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    includeFontPadding: false,
  },

  /* Hero */
  hero: {
    borderRadius: 24,
    padding: 18,
    gap: 16,
    overflow: "hidden",
  },
  heroWatermark: {
    position: "absolute",
    right: -28,
    bottom: -34,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: {
    fontFamily: fonts.bold,
    fontSize: 18,
    letterSpacing: -0.3,
    includeFontPadding: false,
  },
  heroDesc: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  heroBtn: {
    alignSelf: "flex-start",
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  heroBtnTxt: {
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
    includeFontPadding: false,
  },

  /* Sections */
  section: { marginTop: 26 },
  sectionTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
    paddingHorizontal: 6,
    marginBottom: 8,
  },
  sectionFooter: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    paddingHorizontal: 6,
    marginTop: 8,
  },
  card: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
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
    paddingVertical: 13,
    minHeight: 60,
  },
  tile: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 14.5,
    includeFontPadding: false,
  },
  rowSub: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  rowValue: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    maxWidth: 130,
  },

  /* Option sheet */
  sheetRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 32,
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: 16,
  },
  sheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 18,
    letterSpacing: -0.2,
    includeFontPadding: false,
  },
  sheetDesc: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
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
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  optLabel: {
    fontFamily: fonts.medium,
    fontSize: 14.5,
    includeFontPadding: false,
  },
  optHint: {
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  sheetExtra: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    marginTop: 8,
  },
  sheetExtraTxt: {
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
    includeFontPadding: false,
  },

  bottomSpace: {
    height: 28,
  },
});
