import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { RADIUS } from "../../theme/radius";
import {
  ActionButton,
  Banner,
  Gap,
  Page,
  SectionTitle,
  SettingsGroup,
} from "../settings/settings";
import { apiErrorMessage, performLogout } from "../../lib/api/auth.api";
import type { TrustedDeviceItem } from "../../lib/e2ee/e2ee.api";
import {
  listTrustedDevices,
  revokeTrustedDevice,
} from "../../lib/e2ee/deviceTrustManager";
import { mobileE2EEManager } from "../../lib/e2ee/e2eeManager";
import { notificationSocket } from "../../lib/realtime/notificationSocket";
import { useToast } from "../../hooks/useToast";
import { TrustedDeviceCard } from "./TrustedDeviceCard";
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

  useFocusEffect(
    useCallback(() => {
      void load();
      const unsub = notificationSocket.subscribe({
        onE2EEDeviceChanged: () => void load({ isRefresh: true }),
        onDeviceRevoked: () => void load({ isRefresh: true }),
      });
      return () => unsub();
    }, [load]),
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
        prev.filter((d) => d.deviceId !== target.deviceId && d.id !== target.id),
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

  return (
    <Page
      icon="phone-portrait-outline"
      title="Trusted Devices"
      subtitle="Phones and browsers approved for your account"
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
            (confirmTarget.current ||
              confirmTarget.deviceId === currentDeviceId),
        )}
        busy={removing}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => void handleConfirmRevoke()}
      />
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
  });
