import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, Modal, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { RADIUS } from "../../theme/radius";
import { E2EE_STATUS, mobileE2EEManager } from "../../lib/e2ee/e2eeManager";
import type { DeviceLinkV2RequestPayload } from "../../lib/e2ee/e2ee.api";
import { DeviceLinkRequestCard } from "./DeviceLinkRequestCard";

export interface DeviceLinkApprovalModalProps {
  enabled?: boolean;
}

export function DeviceLinkApprovalModal({
  enabled = true,
}: DeviceLinkApprovalModalProps) {
  const p = usePalette();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);

  const [requests, setRequests] = useState<DeviceLinkV2RequestPayload[]>(
    () => mobileE2EEManager.pendingApprovalRequests,
  );
  const [e2eeStatus, setE2eeStatus] = useState(mobileE2EEManager.status);
  const [loadingMap, setLoadingMap] = useState<
    Record<string, "approve" | "deny">
  >({});
  const [errorMap, setErrorMap] = useState<Record<string, string | null>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const syncFromManager = useCallback(() => {
    setE2eeStatus(mobileE2EEManager.status);
    setRequests([...mobileE2EEManager.pendingApprovalRequests]);
  }, []);

  useEffect(() => {
    const unsubStatus = mobileE2EEManager.subscribe(() => syncFromManager());
    const unsubLink = mobileE2EEManager.subscribeDeviceLink(() =>
      syncFromManager(),
    );
    return () => {
      unsubStatus();
      unsubLink();
    };
  }, [syncFromManager]);

  const isReady = enabled && e2eeStatus === E2EE_STATUS.READY;

  useEffect(() => {
    if (!isReady) return undefined;
    void mobileE2EEManager.refreshPendingApprovalRequests();
    const sub = AppState?.addEventListener?.("change", (next) => {
      if (next === "active") {
        void mobileE2EEManager.refreshPendingApprovalRequests();
      }
    });
    return () => sub?.remove?.();
  }, [isReady]);

  const activeRequests = requests.filter((req) => {
    if (!req?.expiresAt) return true;
    return new Date(req.expiresAt).getTime() > nowMs;
  });

  useEffect(() => {
    if (!activeRequests.length) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeRequests.length]);

  if (!isReady || activeRequests.length === 0) {
    return null;
  }

  const currentRequest = activeRequests[0];
  const reqId = currentRequest.requestId || currentRequest.id;
  const loadingAction = loadingMap[reqId] || null;
  const errorMessage = errorMap[reqId] || null;

  const deviceSummary = [
    currentRequest.deviceName || currentRequest.platform || "New device",
    currentRequest.location,
  ]
    .filter(Boolean)
    .join(", ");

  const handleApprove = async (req: DeviceLinkV2RequestPayload) => {
    const id = req.requestId || req.id;
    setErrorMap((prev) => ({ ...prev, [id]: null }));
    setLoadingMap((prev) => ({ ...prev, [id]: "approve" }));
    try {
      await mobileE2EEManager.approveNewDeviceRequest(req);
    } catch (err: any) {
      const status = err?.response?.status;
      let msg =
        err?.response?.data?.message ||
        err?.message ||
        "Could not approve right now. Please try again.";
      if (status === 410 || status === 409) {
        msg = "This request was already handled or expired.";
        void mobileE2EEManager.refreshPendingApprovalRequests();
      }
      setErrorMap((prev) => ({ ...prev, [id]: msg }));
    } finally {
      setLoadingMap((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    }
  };

  const handleDeny = async (req: DeviceLinkV2RequestPayload) => {
    const id = req.requestId || req.id;
    setErrorMap((prev) => ({ ...prev, [id]: null }));
    setLoadingMap((prev) => ({ ...prev, [id]: "deny" }));
    try {
      await mobileE2EEManager.denyNewDeviceRequest(req);
    } catch (err: any) {
      const status = err?.response?.status;
      let msg =
        err?.response?.data?.message ||
        err?.message ||
        "Could not deny right now. Please try again.";
      if (status === 410 || status === 409) {
        msg = "This request was already handled or expired.";
        void mobileE2EEManager.refreshPendingApprovalRequests();
      }
      setErrorMap((prev) => ({ ...prev, [id]: msg }));
    } finally {
      setLoadingMap((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        // Non-dismissable except by explicit Approve, Deny, or auto-expiry.
      }}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <View style={styles.shieldBox}>
              <Ionicons name="shield-checkmark" size={24} color={p.primary} />
            </View>
            <View style={styles.headerTextWrap}>
              <View style={styles.titleRow}>
                <SairaText style={styles.title} accessibilityRole="header">
                  Is this you?
                </SairaText>
                {activeRequests.length > 1 ? (
                  <View style={styles.countPill}>
                    <SairaText style={styles.countText}>
                      1 of {activeRequests.length}
                    </SairaText>
                  </View>
                ) : null}
              </View>
              <SairaText style={styles.subtitle}>
                {deviceSummary
                  ? `Someone signed in on ${deviceSummary}. Approve this login to open your chats there.`
                  : "A new device is asking to sign in to your account."}
              </SairaText>
            </View>
          </View>

          <DeviceLinkRequestCard
            request={currentRequest}
            loadingAction={loadingAction}
            error={errorMessage}
            onApprove={(r) => void handleApprove(r)}
            onDeny={(r) => void handleDeny(r)}
          />
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: alpha(colors.text, 0.58),
      justifyContent: "center",
      alignItems: "center",
      padding: 20,
    },
    sheet: {
      width: "100%",
      maxWidth: 420,
      borderRadius: RADIUS.xl,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.surface,
      padding: 20,
      gap: 18,
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
    },
    shieldBox: {
      width: 44,
      height: 44,
      borderRadius: RADIUS.md,
      backgroundColor: alpha(p.primary, 0.14),
      alignItems: "center",
      justifyContent: "center",
    },
    headerTextWrap: {
      flex: 1,
      gap: 4,
    },
    titleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    title: {
      fontFamily: fonts.bold,
      fontSize: 18,
      color: p.text,
    },
    countPill: {
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.primary, 0.14),
      paddingHorizontal: 9,
      paddingVertical: 2,
    },
    countText: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      color: p.primary,
    },
    subtitle: {
      fontFamily: fonts.regular,
      fontSize: 13.5,
      color: p.text2,
      lineHeight: 19,
    },
  });
