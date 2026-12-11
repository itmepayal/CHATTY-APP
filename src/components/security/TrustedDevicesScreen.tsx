import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BackHandler,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { usePalette, type UiPalette } from "../ui";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import {
  ActionButton,
  Banner,
  Field,
  Page,
  SectionTitle,
  useSettingsStyles,
} from "../settings/settings";
import { apiErrorMessage, performLogout } from "../../lib/api/auth.api";
import {
  renameDeviceApi,
  type TrustedDeviceItem,
} from "../../lib/e2ee/e2ee.api";
import {
  listTrustedDevices,
  revokeTrustedDevice,
} from "../../lib/e2ee/deviceTrustManager";
import { mobileE2EEManager } from "../../lib/e2ee/e2eeManager";
import { notificationSocket } from "../../lib/realtime/notificationSocket";
import { useToast } from "../../hooks/useToast";
import { resolveDevicePlatformInfo } from "./TrustedDeviceCard";
import { DeviceRevocationModal } from "./DeviceRevocationModal";
import { GiftSkeletonBlock } from "../gifts/GiftSkeletonBlock";

const SUCCESS = "#4ADE80";
const WARNING = "#F59E0B";
const DANGER = "#EF4444";

/* ----------------------------- helpers ----------------------------- */

function deviceTitle(d: TrustedDeviceItem): string {
  const info = resolveDevicePlatformInfo(d);
  return d.deviceName || d.name || `${info.typeLabel} (${info.osLabel})`;
}

function relativeTime(value?: string | null): string {
  if (!value) return "Active recently";
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return "Active recently";
  const diff = Date.now() - t;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} day${day > 1 ? "s" : ""} ago`;
  return new Date(t).toLocaleDateString();
}

function deviceSubtitle(d: TrustedDeviceItem, isCurrent: boolean): string {
  const info = resolveDevicePlatformInfo(d);
  const platform = info.browser
    ? `${info.browser} · ${info.osLabel}`
    : info.osLabel || info.typeLabel;
  const activity = isCurrent
    ? "Active now"
    : relativeTime(d.lastActive || d.lastActiveAt);
  const pending = d.trusted === false ? " · Pending verification" : "";
  return `${platform} · ${activity}${pending}`;
}

/* ------------------------- small components ------------------------ */

type Styles = ReturnType<typeof makeStyles>;
type IconName = keyof typeof Ionicons.glyphMap;

function SectionHeader({
  styles,
  p,
  icon,
  title,
  aside,
}: {
  styles: Styles;
  p: UiPalette;
  icon: IconName;
  title: string;
  aside?: string;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Ionicons name={icon} size={18} color={p.primary} />
      <SairaText style={styles.sectionTitle} numberOfLines={1}>
        {title}
      </SairaText>
      {aside ? (
        <SairaText style={styles.sectionAside}>{aside}</SairaText>
      ) : null}
    </View>
  );
}

/** Rounded card that puts a thin divider between its rows. */
function Group({
  styles,
  children,
}: {
  styles: Styles;
  children: React.ReactNode;
}) {
  const rows = React.Children.toArray(children);
  return (
    <View style={styles.group}>
      {rows.map((row, index) => (
        <React.Fragment key={index}>
          {index > 0 ? <View style={styles.divider} /> : null}
          {row}
        </React.Fragment>
      ))}
    </View>
  );
}

function Row({
  styles,
  p,
  icon,
  title,
  subtitle,
  right,
  onPress,
  danger,
}: {
  styles: Styles;
  p: UiPalette;
  icon: IconName;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  danger?: boolean;
}) {
  const tint = danger ? DANGER : p.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.65 }]}
      accessibilityRole={onPress ? "button" : undefined}
    >
      <View style={[styles.rowIcon, { backgroundColor: alpha(tint, 0.12) }]}>
        <Ionicons name={icon} size={18} color={tint} />
      </View>
      <View style={styles.rowBody}>
        <SairaText style={[styles.rowTitle, danger && { color: DANGER }]}>
          {title}
        </SairaText>
        {subtitle ? (
          <SairaText style={styles.rowSub}>{subtitle}</SairaText>
        ) : null}
      </View>
      {right}
      {onPress ? (
        <Ionicons
          name="chevron-forward"
          size={17}
          color={danger ? DANGER : p.muted}
        />
      ) : null}
    </Pressable>
  );
}

function StatusBadge({
  styles,
  icon,
  color,
}: {
  styles: Styles;
  icon: IconName;
  color: string;
}) {
  return (
    <View style={[styles.badge, { backgroundColor: alpha(color, 0.14) }]}>
      <Ionicons name={icon} size={15} color={color} />
    </View>
  );
}

function LoadingSkeleton({ styles, p }: { styles: Styles; p: UiPalette }) {
  const block = alpha(p.muted, 0.18);
  const shimmer = alpha(p.text, 0.08);
  return (
    <View style={styles.stack}>
      {[3, 3].map((count, section) => (
        <View key={section} style={styles.section}>
          <GiftSkeletonBlock
            style={{ height: 19, width: 150, borderRadius: 6 }}
            baseColor={block}
            shimmerColor={shimmer}
          />
          <Group styles={styles}>
            {Array.from({ length: count }, (_, i) => (
              <View key={i} style={styles.row}>
                <GiftSkeletonBlock
                  style={styles.rowIcon}
                  baseColor={block}
                  shimmerColor={shimmer}
                />
                <View style={[styles.rowBody, { gap: 8 }]}>
                  <GiftSkeletonBlock
                    style={{ height: 19, width: "58%", borderRadius: 6 }}
                    baseColor={block}
                    shimmerColor={shimmer}
                  />
                  <GiftSkeletonBlock
                    style={{ height: 16, width: "80%", borderRadius: 6 }}
                    baseColor={block}
                    shimmerColor={shimmer}
                  />
                </View>
              </View>
            ))}
          </Group>
        </View>
      ))}
    </View>
  );
}

/* ------------------------------ screen ----------------------------- */

export function TrustedDevicesScreen() {
  const router = useRouter();
  const p = usePalette();
  const settingsStyles = useSettingsStyles();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  // Keeps sheet content above the Android navigation bar / iOS home indicator.
  const sheetInset = { paddingBottom: insets.bottom + 16 };
  const styles = useMemo(
    () => makeStyles(p, settingsStyles),
    [p, settingsStyles],
  );

  const [devices, setDevices] = useState<TrustedDeviceItem[]>([]);
  const [currentDeviceId, setCurrentDeviceId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [confirmTarget, setConfirmTarget] = useState<TrustedDeviceItem | null>(
    null,
  );
  const [removing, setRemoving] = useState(false);
  const [detailTarget, setDetailTarget] = useState<TrustedDeviceItem | null>(
    null,
  );
  const [renameTarget, setRenameTarget] = useState<TrustedDeviceItem | null>(
    null,
  );
  const [renameValue, setRenameValue] = useState("");
  const [renaming, setRenaming] = useState(false);

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isCurrentDevice = useCallback(
    (d: TrustedDeviceItem) =>
      Boolean(d.current || d.deviceId === currentDeviceId),
    [currentDeviceId],
  );

  const load = useCallback(async ({ isRefresh = false } = {}) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(undefined);
    try {
      const res = await listTrustedDevices();
      if (!mountedRef.current) return;
      setDevices(res.devices);
      setCurrentDeviceId(res.currentDeviceId);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      setError(apiErrorMessage(err, "Could not load trusted devices."));
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/security" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      void load();
      const unsub = notificationSocket.subscribe({
        onE2EEDeviceChanged: () => void load({ isRefresh: true }),
        onDeviceRevoked: () => void load({ isRefresh: true }),
      });
      const backSub = BackHandler?.addEventListener?.(
        "hardwareBackPress",
        handleBack,
      );
      return () => {
        backSub?.remove?.();
        unsub();
      };
    }, [load, handleBack]),
  );

  const handleConfirmRevoke = async () => {
    if (!confirmTarget || removing) return;
    const target = confirmTarget;
    const isSelf = Boolean(
      target.current || target.deviceId === currentDeviceId,
    );
    setRemoving(true);
    try {
      await revokeTrustedDevice({ device: target, allowSelfRevoke: true });
      if (!mountedRef.current) return;
      setConfirmTarget(null);
      toast.success(isSelf ? "This device was removed." : "Device removed.");
      if (isSelf) {
        await mobileE2EEManager.handleDeviceRevocation(target.deviceId);
        await performLogout().catch(() => {});
        router.replace("/auth/login" as never);
        return;
      }
      setDevices((prev) =>
        prev.filter(
          (d) => d.deviceId !== target.deviceId && d.id !== target.id,
        ),
      );
      void load({ isRefresh: true });
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast.error(apiErrorMessage(err, "Could not remove this device."));
      }
    } finally {
      if (mountedRef.current) setRemoving(false);
    }
  };

  const handleOpenRename = (target: TrustedDeviceItem) => {
    setDetailTarget(null);
    setRenameTarget(target);
    setRenameValue(deviceTitle(target));
  };

  const handleOpenRemove = (target: TrustedDeviceItem) => {
    setDetailTarget(null);
    setConfirmTarget(target);
  };

  const handleSaveRename = async () => {
    if (!renameTarget || renaming) return;
    const clean = renameValue.trim();
    if (!clean) {
      toast.error("Enter a valid device name.");
      return;
    }
    setRenaming(true);
    try {
      await renameDeviceApi(renameTarget.deviceId, clean);
      if (!mountedRef.current) return;
      setDevices((prev) =>
        prev.map((d) =>
          d.deviceId === renameTarget.deviceId
            ? { ...d, deviceName: clean, name: clean }
            : d,
        ),
      );
      setRenameTarget(null);
      setRenameValue("");
      toast.success("Device renamed.");
      void load({ isRefresh: true });
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast.error(apiErrorMessage(err, "Could not rename this device."));
      }
    } finally {
      if (mountedRef.current) setRenaming(false);
    }
  };

  const currentDevices = devices.filter(isCurrentDevice);
  const otherDevices = devices.filter((d) => !isCurrentDevice(d));
  const pendingCount = devices.filter((d) => d.trusted === false).length;

  const detailInfo = detailTarget
    ? resolveDevicePlatformInfo(detailTarget)
    : null;
  const detailLastActive =
    detailTarget?.lastActive || detailTarget?.lastActiveAt;

  const renderDevice = (device: TrustedDeviceItem) => (
    <Row
      key={device.id || device.deviceId}
      styles={styles}
      p={p}
      icon={resolveDevicePlatformInfo(device).icon || "phone-portrait-outline"}
      title={deviceTitle(device)}
      subtitle={deviceSubtitle(device, isCurrentDevice(device))}
      right={
        device.trusted === false ? (
          <StatusBadge styles={styles} icon="alert" color={WARNING} />
        ) : isCurrentDevice(device) ? (
          <StatusBadge
            styles={styles}
            icon="shield-checkmark"
            color={SUCCESS}
          />
        ) : null
      }
      onPress={() => setDetailTarget(device)}
    />
  );

  return (
    <Page
      icon="shield-checkmark"
      title="Trusted Devices"
      subtitle="Phones and browsers approved for your account"
      onBack={handleBack}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void load({ isRefresh: true })}
          tintColor={p.primary}
          colors={[p.primary]}
        />
      }
    >
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />

      {loading ? (
        <LoadingSkeleton styles={styles} p={p} />
      ) : error ? (
        <View style={styles.errorCard}>
          <Ionicons name="cloud-offline-outline" size={32} color={DANGER} />
          <SairaText style={styles.rowTitle}>Something went wrong</SairaText>
          <Banner tone="danger" text={error} />
          <ActionButton
            label="Try again"
            icon="refresh-outline"
            onPress={() => void load()}
          />
        </View>
      ) : (
        <View style={styles.stack}>
          <View style={styles.section}>
            <SectionHeader
              styles={styles}
              p={p}
              icon="shield-checkmark-outline"
              title="Device overview"
            />
            <Group styles={styles}>
              <Row
                styles={styles}
                p={p}
                icon="phone-portrait-outline"
                title="Approved devices"
                subtitle="Phones and browsers on your account"
                right={
                  <View style={styles.countPill}>
                    <Ionicons
                      name="phone-portrait-outline"
                      size={14}
                      color={p.primary}
                    />
                    <SairaText style={styles.countText}>
                      {devices.length - pendingCount}
                    </SairaText>
                  </View>
                }
              />
              <Row
                styles={styles}
                p={p}
                icon="lock-closed-outline"
                title="Encrypted messaging"
                subtitle="Only approved devices can read your messages"
                right={
                  <StatusBadge
                    styles={styles}
                    icon="shield-checkmark"
                    color={SUCCESS}
                  />
                }
              />
              <Row
                styles={styles}
                p={p}
                icon="sparkles-outline"
                title="Security recommendation"
                subtitle={
                  pendingCount > 0
                    ? "Some devices are pending. Check them and remove any you don't recognise."
                    : "Remove any device you don't recognise right away."
                }
              />
            </Group>
          </View>

          {currentDevices.length > 0 ? (
            <View style={styles.section}>
              <SectionHeader
                styles={styles}
                p={p}
                icon="phone-portrait-outline"
                title="This device"
              />
              <Group styles={styles}>{currentDevices.map(renderDevice)}</Group>
            </View>
          ) : null}

          <View>
            <SectionTitle title="Devices" icon="phone-portrait-outline" />
            <Group styles={styles}>
              {otherDevices.length > 0 ? (
                otherDevices.map(renderDevice)
              ) : (
                <Row
                  styles={styles}
                  p={p}
                  icon="lock-closed-outline"
                  title="No other devices"
                  subtitle="Pull down to check again"
                />
              )}
            </Group>
          </View>
        </View>
      )}

      <DeviceRevocationModal
        visible={Boolean(confirmTarget)}
        device={confirmTarget}
        isCurrentDevice={Boolean(
          confirmTarget && isCurrentDevice(confirmTarget),
        )}
        busy={removing}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => void handleConfirmRevoke()}
      />

      {/* Details bottom sheet */}
      <Modal
        visible={Boolean(detailTarget)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setDetailTarget(null)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setDetailTarget(null)}
            accessibilityLabel="Close details"
          />
          <View style={[styles.sheet, sheetInset]}>
            <View style={styles.sheetHandle} />
            {detailTarget ? (
              <ScrollView
                style={{ flexShrink: 1 }}
                contentContainerStyle={styles.stack}
                showsVerticalScrollIndicator={false}
              >
                <SairaText style={styles.sheetTitle} numberOfLines={2}>
                  {deviceTitle(detailTarget)}
                </SairaText>

                <Group styles={styles}>
                  <Row
                    styles={styles}
                    p={p}
                    icon="globe-outline"
                    title="OS / Browser"
                    subtitle={
                      detailInfo?.browser
                        ? `${detailInfo.browser} on ${detailInfo.osLabel}`
                        : detailInfo?.osLabel || "Unknown"
                    }
                  />
                  <Row
                    styles={styles}
                    p={p}
                    icon="location-outline"
                    title="Location"
                    subtitle={
                      String(detailTarget.location || "").trim() ||
                      "Location unavailable"
                    }
                  />
                  <Row
                    styles={styles}
                    p={p}
                    icon="time-outline"
                    title="Last active"
                    subtitle={
                      detailLastActive
                        ? new Date(detailLastActive).toLocaleString()
                        : "Active recently"
                    }
                  />
                  {detailTarget.createdAt ? (
                    <Row
                      styles={styles}
                      p={p}
                      icon="calendar-outline"
                      title="Approved on"
                      subtitle={new Date(
                        detailTarget.createdAt,
                      ).toLocaleDateString()}
                    />
                  ) : null}
                  <Row
                    styles={styles}
                    p={p}
                    icon="hardware-chip-outline"
                    title="Device ID"
                    subtitle={detailTarget.deviceId}
                  />
                </Group>

                <Group styles={styles}>
                  <Row
                    styles={styles}
                    p={p}
                    icon="create-outline"
                    title="Rename device"
                    onPress={() => handleOpenRename(detailTarget)}
                  />
                  <Row
                    styles={styles}
                    p={p}
                    icon="trash-outline"
                    title="Remove device"
                    subtitle="It loses access to your encrypted chats"
                    danger
                    onPress={() => handleOpenRemove(detailTarget)}
                  />
                </Group>
              </ScrollView>
            ) : null}
            <ActionButton
              label="Close"
              variant="ghost"
              onPress={() => setDetailTarget(null)}
            />
          </View>
        </View>
      </Modal>

      {/* Rename bottom sheet */}
      <Modal
        visible={Boolean(renameTarget)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!renaming) setRenameTarget(null);
        }}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!renaming) setRenameTarget(null);
            }}
            accessibilityLabel="Dismiss"
          />
          <View style={[styles.sheet, sheetInset]}>
            <View style={styles.sheetHandle} />
            <SairaText style={styles.sheetTitle}>Rename device</SairaText>
            <Field
              label="Device name"
              placeholder="e.g. Work Phone or Chrome Laptop"
              value={renameValue}
              onChangeText={setRenameValue}
              editable={!renaming}
            />
            <View style={styles.sheetActions}>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="Cancel"
                  variant="ghost"
                  disabled={renaming}
                  onPress={() => setRenameTarget(null)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label={renaming ? "Saving..." : "Save name"}
                  icon="checkmark-outline"
                  loading={renaming}
                  disabled={renaming || !renameValue.trim()}
                  onPress={() => void handleSaveRename()}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </Page>
  );
}

/* ------------------------------ styles ----------------------------- */

const makeStyles = (
  p: UiPalette,
  typography: ReturnType<typeof useSettingsStyles>,
) =>
  StyleSheet.create({
    stack: { gap: 22 },
    section: { gap: 10 },

    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 2,
    },
    sectionTitle: {
      ...typography.sectionTitle,
      flex: 1,
    },
    sectionAside: typography.sectionHint,

    group: {
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      overflow: "hidden",
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      marginHorizontal: 14,
      backgroundColor: p.line,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    rowIcon: {
      width: 34,
      height: 34,
      borderRadius: RADIUS.md,
      alignItems: "center",
      justifyContent: "center",
    },
    rowBody: { flex: 1, minWidth: 0, gap: 1 },
    rowTitle: typography.settingLabel,
    rowSub: typography.settingSub,

    badge: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
    },
    countPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: RADIUS.md,
      backgroundColor: alpha(p.primary, 0.14),
    },
    countText: { ...typography.settingValue, color: p.primary },

    errorCard: {
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      padding: 22,
      alignItems: "center",
      gap: 12,
    },

    /* bottom sheet */
    sheetBackdrop: {
      flex: 1,
      justifyContent: "flex-end",
      backgroundColor: "rgba(0,0,0,0.6)",
    },
    sheet: {
      maxHeight: "88%",
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderBottomWidth: 0,
      borderColor: p.line,
      backgroundColor: p.card,
      paddingHorizontal: 16,
      paddingTop: 10,
      gap: 16,
    },
    sheetHandle: {
      alignSelf: "center",
      width: 42,
      height: 4,
      borderRadius: 2,
      backgroundColor: alpha(p.muted, 0.4),
    },
    sheetTitle: {
      ...typography.introTitle,
      textAlign: "center",
    },
    sheetActions: { flexDirection: "row", gap: 10 },
  });
