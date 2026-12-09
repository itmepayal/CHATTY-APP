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
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import {
  ActionButton,
  Banner,
  Field,
  Gap,
  Page,
  SectionTitle,
  SettingsGroup,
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
import {
  resolveDevicePlatformInfo,
  TrustedDeviceCard,
} from "./TrustedDeviceCard";
import { DeviceRevocationModal } from "./DeviceRevocationModal";

export function TrustedDevicesScreen() {
  const router = useRouter();
  const p = usePalette();
  const toast = useToast();
  const styles = useMemo(() => makeStyles(p), [p]);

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
    const info = resolveDevicePlatformInfo(target);
    setRenameTarget(target);
    setRenameValue(
      target.deviceName || target.name || `${info.typeLabel} (${info.osLabel})`,
    );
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
      setDetailTarget((prev) =>
        prev && prev.deviceId === renameTarget.deviceId
          ? { ...prev, deviceName: clean, name: clean }
          : prev,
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

  const detailInfo = detailTarget
    ? resolveDevicePlatformInfo(detailTarget)
    : null;
  const detailIsCurrent = Boolean(
    detailTarget &&
    (detailTarget.current || detailTarget.deviceId === currentDeviceId),
  );

  return (
    <Page
      icon="phone-portrait-outline"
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
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={p.primary} />
          <SairaText style={styles.mutedText}>
            Loading trusted devices...
          </SairaText>
        </View>
      ) : error ? (
        <View style={styles.stack}>
          <Banner tone="danger" text={error} />
          <ActionButton
            label="Try again"
            icon="refresh-outline"
            variant="ghost"
            onPress={() => void load()}
          />
        </View>
      ) : (
        <View style={styles.stack}>
          <SectionTitle
            title="Approved devices"
            icon="shield-checkmark-outline"
            hint={`${devices.length} active`}
          />

          {devices.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons
                name="phone-portrait-outline"
                size={28}
                color={p.muted}
              />
              <SairaText style={styles.emptyTitle}>
                No trusted devices found
              </SairaText>
              <SairaText style={styles.mutedText}>
                Pull down or tap refresh to check again.
              </SairaText>
            </View>
          ) : (
            <SettingsGroup compact>
              {devices.map((device, index) => (
                <TrustedDeviceCard
                  key={device.id || device.deviceId}
                  device={device}
                  isCurrentDevice={Boolean(
                    device.current || device.deviceId === currentDeviceId,
                  )}
                  onPressDetails={(target) => setDetailTarget(target)}
                  onPressRename={handleOpenRename}
                  onPressRemove={(target) => setConfirmTarget(target)}
                  last={index === devices.length - 1}
                />
              ))}
            </SettingsGroup>
          )}

          <Gap size={8} />
          <ActionButton
            label={refreshing ? "Refreshing..." : "Refresh devices"}
            icon="refresh-outline"
            variant="ghost"
            loading={refreshing}
            onPress={() => void load({ isRefresh: true })}
          />
        </View>
      )}

      <DeviceRevocationModal
        visible={Boolean(confirmTarget)}
        device={confirmTarget}
        isCurrentDevice={Boolean(
          confirmTarget &&
          (confirmTarget.current || confirmTarget.deviceId === currentDeviceId),
        )}
        busy={removing}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => void handleConfirmRevoke()}
      />

      <Modal
        visible={Boolean(detailTarget)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setDetailTarget(null)}
      >
        <View
          style={[
            styles.modalBackdrop,
            { backgroundColor: alpha(p.text, 0.58) },
          ]}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIcon}>
                <Ionicons
                  name={detailInfo?.icon || "phone-portrait-outline"}
                  size={22}
                  color={p.primary}
                />
              </View>
              <View style={styles.modalHeaderText}>
                <SairaText style={styles.modalTitle} numberOfLines={2}>
                  {detailTarget?.deviceName ||
                    detailTarget?.name ||
                    `${detailInfo?.typeLabel || "Device"} (${detailInfo?.osLabel || "Unknown"})`}
                </SairaText>
                <SairaText style={styles.modalSub}>
                  {detailIsCurrent ? "Current device · " : ""}
                  {detailTarget?.trusted !== false
                    ? "Trusted"
                    : "Pending verification"}
                </SairaText>
              </View>
              <Pressable
                onPress={() => setDetailTarget(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close details"
              >
                <Ionicons name="close" size={20} color={p.muted} />
              </Pressable>
            </View>

            <View style={styles.detailList}>
              <View style={styles.detailRow}>
                <SairaText style={styles.detailLabel}>Device type</SairaText>
                <SairaText style={styles.detailValue}>
                  {detailInfo?.typeLabel || "Unknown"}
                </SairaText>
              </View>
              <View style={styles.detailRow}>
                <SairaText style={styles.detailLabel}>OS / Browser</SairaText>
                <SairaText style={styles.detailValue}>
                  {detailInfo?.browser
                    ? `${detailInfo.browser} on ${detailInfo.osLabel}`
                    : detailInfo?.osLabel || "Unknown"}
                </SairaText>
              </View>
              <View style={styles.detailRow}>
                <SairaText style={styles.detailLabel}>Location</SairaText>
                <SairaText style={styles.detailValue}>
                  {detailTarget?.location &&
                  String(detailTarget.location).trim()
                    ? String(detailTarget.location).trim()
                    : "Location unavailable"}
                </SairaText>
              </View>
              <View style={styles.detailRow}>
                <SairaText style={styles.detailLabel}>Last active</SairaText>
                <SairaText style={styles.detailValue}>
                  {detailTarget?.lastActive || detailTarget?.lastActiveAt
                    ? new Date(
                        detailTarget.lastActive ||
                          detailTarget.lastActiveAt ||
                          "",
                      ).toLocaleString()
                    : "Active recently"}
                </SairaText>
              </View>
              {detailTarget?.createdAt ? (
                <View style={styles.detailRow}>
                  <SairaText style={styles.detailLabel}>Approved on</SairaText>
                  <SairaText style={styles.detailValue}>
                    {new Date(detailTarget.createdAt).toLocaleDateString()}
                  </SairaText>
                </View>
              ) : null}
            </View>

            <View style={styles.modalActions}>
              {detailTarget ? (
                <ActionButton
                  label="Rename"
                  icon="create-outline"
                  variant="ghost"
                  onPress={() => {
                    const t = detailTarget;
                    setDetailTarget(null);
                    handleOpenRename(t);
                  }}
                />
              ) : null}
              <ActionButton
                label="Close"
                onPress={() => setDetailTarget(null)}
              />
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(renameTarget)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!renaming) setRenameTarget(null);
        }}
      >
        <View
          style={[
            styles.modalBackdrop,
            { backgroundColor: alpha(p.text, 0.58) },
          ]}
        >
          <View style={styles.modalCard}>
            <SairaText style={styles.modalTitle}>Rename device</SairaText>
            <SairaText style={styles.modalSub}>
              Give this trusted device a recognizable name.
            </SairaText>
            <Field
              label="Device name"
              placeholder="e.g. Work Phone or Chrome Laptop"
              value={renameValue}
              onChangeText={setRenameValue}
              editable={!renaming}
            />
            <View style={styles.modalActions}>
              <ActionButton
                label="Cancel"
                variant="ghost"
                disabled={renaming}
                onPress={() => setRenameTarget(null)}
              />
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
      </Modal>
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    stack: {
      gap: 12,
    },
    centerBox: {
      paddingVertical: 48,
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    mutedText: {
      fontFamily: fonts.regular,
      fontSize: 13,
      color: p.muted,
      textAlign: "center",
    },
    emptyCard: {
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: p.line,
      padding: 24,
      alignItems: "center",
      gap: 8,
    },
    emptyTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      color: p.text,
    },
    modalBackdrop: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      padding: 20,
    },
    modalCard: {
      width: "100%",
      maxWidth: 400,
      borderRadius: RADIUS.xl,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      padding: 20,
      gap: 14,
    },
    modalHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    modalIcon: {
      width: 42,
      height: 42,
      borderRadius: RADIUS.md,
      backgroundColor: alpha(p.primary, 0.14),
      alignItems: "center",
      justifyContent: "center",
    },
    modalHeaderText: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    modalTitle: {
      fontFamily: fonts.bold,
      fontSize: 17,
      color: p.text,
    },
    modalSub: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      color: p.muted,
    },
    detailList: {
      gap: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
      paddingVertical: 12,
    },
    detailRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    detailLabel: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: p.muted,
    },
    detailValue: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: p.text,
      flexShrink: 1,
      textAlign: "right",
    },
    modalActions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      gap: 10,
    },
  });
