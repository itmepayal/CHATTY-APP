import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { RADIUS } from "../../theme/radius";
import { apiErrorMessage, performLogout } from "../../lib/api/auth.api";
import { E2EE_STATUS, mobileE2EEManager } from "../../lib/e2ee/e2eeManager";
import { useToast } from "../../hooks/useToast";
import { DeviceLinkWaitingScreen } from "./DeviceLinkWaitingScreen";
import { DeviceLinkSuccessScreen } from "./DeviceLinkSuccessScreen";
import { DeviceLinkErrorState } from "./DeviceLinkErrorState";

const RESET_CONFIRM_KEYWORD = "RESET_E2EE_IDENTITY";

export interface DeviceLinkScreenProps {
  deniedNotice?: string | null;
  onClearDeniedNotice?: () => void;
}

export function DeviceLinkScreen({
  deniedNotice = null,
  onClearDeniedNotice,
}: DeviceLinkScreenProps = {}) {
  const p = usePalette();
  const { colors } = useTheme();
  const toast = useToast();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);

  const [e2eeStatus, setE2eeStatus] = useState(mobileE2EEManager.status);
  const [isDeviceRevoked, setIsDeviceRevoked] = useState(
    mobileE2EEManager.isDeviceRevoked,
  );
  const [linkState, setLinkState] = useState(mobileE2EEManager.newDeviceLinkState);
  const [linkRequest, setLinkRequest] = useState(
    mobileE2EEManager.newDeviceLinkRequest,
  );
  const [linkError, setLinkError] = useState(mobileE2EEManager.newDeviceLinkError);
  const [hasTrustedDevices, setHasTrustedDevices] = useState(
    mobileE2EEManager.hasTrustedDevices,
  );

  const [fallbackManualToggle, setFallbackManualToggle] = useState<
    boolean | null
  >(null);
  const fallbackExpanded =
    fallbackManualToggle !== null
      ? fallbackManualToggle
      : hasTrustedDevices === false;

  const [restoreInput, setRestoreInput] = useState("");
  const [showRestoreInput, setShowRestoreInput] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const [showResetPanel, setShowResetPanel] = useState(false);
  const [resetPassword, setResetPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const [cancelling, setCancelling] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const mountedRef = useRef(true);
  const autoInitiatedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const sync = () => {
      if (!mountedRef.current) return;
      setE2eeStatus(mobileE2EEManager.status);
      setIsDeviceRevoked(mobileE2EEManager.isDeviceRevoked);
      setLinkState(mobileE2EEManager.newDeviceLinkState);
      setLinkRequest(mobileE2EEManager.newDeviceLinkRequest);
      setLinkError(mobileE2EEManager.newDeviceLinkError);
      setHasTrustedDevices(mobileE2EEManager.hasTrustedDevices);
    };
    sync();
    const unsubStatus = mobileE2EEManager.subscribe(() => sync());
    const unsubLink = mobileE2EEManager.subscribeDeviceLink(() => sync());
    return () => {
      unsubStatus();
      unsubLink();
    };
  }, []);

  useEffect(() => {
    if (deniedNotice || isDeviceRevoked) return;
    if (e2eeStatus === E2EE_STATUS.READY) return;
    if (autoInitiatedRef.current) return;
    if (
      e2eeStatus === E2EE_STATUS.RESTORE_REQUIRED &&
      linkState === "idle"
    ) {
      autoInitiatedRef.current = true;
      void mobileE2EEManager.initiateNewDeviceLinkRequest().catch(() => {});
    }
  }, [deniedNotice, isDeviceRevoked, e2eeStatus, linkState]);

  // 4-second polling fallback alongside Socket.IO push events
  useEffect(() => {
    if (deniedNotice || isDeviceRevoked || linkState !== "pending") return undefined;
    const timer = setInterval(() => {
      void mobileE2EEManager.pollNewDeviceLinkStatus().catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [deniedNotice, isDeviceRevoked, linkState]);

  const effectiveState = deniedNotice
    ? "denied"
    : isDeviceRevoked
      ? "revoked"
      : e2eeStatus === E2EE_STATUS.READY
        ? "approved"
        : linkState;
  const effectiveError =
    deniedNotice ||
    (isDeviceRevoked
      ? "This device was removed from your trusted devices. Sign back in to continue."
      : linkError);

  const handleCancel = useCallback(async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await mobileE2EEManager.cancelNewDeviceLinkRequest().catch(() => {});
      await performLogout().catch(() => {});
    } finally {
      if (mountedRef.current) setCancelling(false);
    }
  }, [cancelling]);

  const handleRetry = useCallback(async () => {
    if (retrying) return;
    setRetrying(true);
    setRestoreError(null);
    try {
      await mobileE2EEManager.initiateNewDeviceLinkRequest({ force: true });
    } catch {
      // handled cleanly via linkError state
    } finally {
      if (mountedRef.current) setRetrying(false);
    }
  }, [retrying]);

  const handleBackToLogin = useCallback(async () => {
    onClearDeniedNotice?.();
    mobileE2EEManager.clearLinkDeniedNotice();
    await mobileE2EEManager.cancelNewDeviceLinkRequest().catch(() => {});
    await performLogout().catch(() => {});
  }, [onClearDeniedNotice]);

  const handleRestoreFromPhrase = useCallback(async () => {
    const clean = restoreInput.trim();
    if (!clean || restoreBusy) return;
    Keyboard.dismiss();
    setRestoreBusy(true);
    setRestoreError(null);
    try {
      const next = await mobileE2EEManager.restoreIdentity(clean);
      if (next === E2EE_STATUS.READY && mountedRef.current) {
        setRestoreInput("");
        toast.success("Device verified!");
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        setRestoreError(
          apiErrorMessage(
            err,
            "Invalid backup phrase. Please check and try again.",
          ),
        );
      }
    } finally {
      if (mountedRef.current) setRestoreBusy(false);
    }
  }, [restoreBusy, restoreInput, toast]);

  const handleResetAccountAccess = useCallback(async () => {
    if (resetBusy) return;
    Keyboard.dismiss();
    setResetError(null);
    if (!resetPassword) {
      setResetError("Account password is required.");
      return;
    }
    if (resetConfirmText.trim() !== RESET_CONFIRM_KEYWORD) {
      setResetError(`Type "${RESET_CONFIRM_KEYWORD}" to confirm.`);
      return;
    }
    setResetBusy(true);
    try {
      await mobileE2EEManager.resetIdentity(resetPassword);
      if (mountedRef.current) {
        setResetPassword("");
        setResetConfirmText("");
        setShowResetPanel(false);
        toast.success("Account setup refreshed.");
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        setResetError(apiErrorMessage(err, "Failed to reset setup."));
      }
    } finally {
      if (mountedRef.current) setResetBusy(false);
    }
  }, [resetBusy, resetConfirmText, resetPassword, toast]);

  return (
    <View style={styles.card}>
      {effectiveState === "approved" ? (
        <DeviceLinkSuccessScreen />
      ) : effectiveState === "denied" ||
        effectiveState === "revoked" ||
        effectiveState === "expired" ||
        effectiveState === "error" ? (
        <DeviceLinkErrorState
          variant={effectiveState}
          message={effectiveError}
          retrying={retrying}
          onRetry={
            effectiveState !== "denied" && effectiveState !== "revoked"
              ? handleRetry
              : undefined
          }
          onBackToLogin={() => void handleBackToLogin()}
        />
      ) : (
        <DeviceLinkWaitingScreen
          linkState={
            effectiveState === "approving" || effectiveState === "requesting"
              ? effectiveState
              : "pending"
          }
          expiresAt={linkRequest?.expiresAt}
          hasTrustedDevices={hasTrustedDevices}
          trustedDeviceCount={linkRequest?.trustedDeviceCount ?? null}
          cancelling={cancelling}
          onCancel={() => void handleCancel()}
        />
      )}

      {effectiveState !== "approved" &&
      effectiveState !== "denied" &&
      effectiveState !== "revoked" ? (
        <View style={styles.fallbackSection}>
          <Pressable
            onPress={() => {
              setFallbackManualToggle(!fallbackExpanded);
            }}
            accessibilityRole="button"
            accessibilityLabel="Can't access your other device?"
            style={styles.fallbackToggle}
          >
            <SairaText style={styles.fallbackToggleText}>
              Can&apos;t access your other device?
            </SairaText>
            <Ionicons
              name={fallbackExpanded ? "chevron-up" : "chevron-down"}
              size={17}
              color={p.muted}
            />
          </Pressable>

          {fallbackExpanded ? (
            <View style={styles.fallbackCard}>
              <SairaText style={styles.fallbackHint}>
                If your previous phone or browser is unavailable, enter your saved backup phrase to verify this phone.
              </SairaText>

              {restoreError ? (
                <View style={styles.inlineError} accessibilityRole="alert">
                  <Ionicons name="alert-circle" size={16} color={p.danger} />
                  <SairaText style={styles.inlineErrorText}>
                    {restoreError}
                  </SairaText>
                </View>
              ) : null}

              <View style={styles.inputBox}>
                <Ionicons
                  name="key-outline"
                  size={17}
                  color={p.muted}
                  style={styles.inputIcon}
                />
                <SairaTextInput
                  value={restoreInput}
                  onChangeText={(t) => {
                    setRestoreInput(t);
                    if (restoreError) setRestoreError(null);
                  }}
                  placeholder="Enter saved backup phrase"
                  placeholderTextColor={colors.mutedText}
                  secureTextEntry={!showRestoreInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!restoreBusy}
                  accessibilityLabel="Backup phrase"
                  style={styles.input}
                />
                <Pressable
                  onPress={() => setShowRestoreInput((v) => !v)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showRestoreInput ? "Hide phrase" : "Show phrase"
                  }
                >
                  <Ionicons
                    name={showRestoreInput ? "eye-outline" : "eye-off-outline"}
                    size={19}
                    color={p.muted}
                  />
                </Pressable>
              </View>

              <Pressable
                onPress={() => void handleRestoreFromPhrase()}
                disabled={!restoreInput.trim() || restoreBusy}
                accessibilityRole="button"
                accessibilityLabel="Verify with backup phrase"
                style={({ pressed }) => [
                  styles.verifyBtn,
                  pressed && styles.pressed,
                  (!restoreInput.trim() || restoreBusy) && styles.disabled,
                ]}
              >
                {restoreBusy ? (
                  <ActivityIndicator size="small" color={colors.surface} />
                ) : (
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={17}
                    color={colors.surface}
                  />
                )}
                <SairaText style={styles.verifyBtnText}>
                  {restoreBusy ? "Verifying..." : "Use backup phrase"}
                </SairaText>
              </Pressable>

              <Pressable
                onPress={() => setShowResetPanel((v) => !v)}
                style={styles.resetLinkRow}
              >
                <SairaText style={styles.resetLinkText}>
                  {showResetPanel
                    ? "Hide reset option"
                    : "Lost backup phrase too? Reset access"}
                </SairaText>
              </Pressable>

              {showResetPanel ? (
                <View style={styles.resetBox}>
                  <SairaText style={styles.resetWarnText}>
                    Resetting starts fresh on this phone. Older locked conversations cannot be opened without your previous backup.
                  </SairaText>
                  {resetError ? (
                    <SairaText style={styles.inlineErrorText}>
                      {resetError}
                    </SairaText>
                  ) : null}
                  <View style={styles.inputBox}>
                    <SairaTextInput
                      value={resetPassword}
                      onChangeText={setResetPassword}
                      placeholder="Account password"
                      placeholderTextColor={colors.mutedText}
                      secureTextEntry={!showResetPassword}
                      autoCapitalize="none"
                      editable={!resetBusy}
                      style={styles.input}
                    />
                    <Pressable
                      onPress={() => setShowResetPassword((v) => !v)}
                      hitSlop={10}
                    >
                      <Ionicons
                        name={
                          showResetPassword ? "eye-outline" : "eye-off-outline"
                        }
                        size={18}
                        color={p.muted}
                      />
                    </Pressable>
                  </View>
                  <View style={styles.inputBox}>
                    <SairaTextInput
                      value={resetConfirmText}
                      onChangeText={setResetConfirmText}
                      placeholder={`Type ${RESET_CONFIRM_KEYWORD}`}
                      placeholderTextColor={colors.mutedText}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      editable={!resetBusy}
                      style={styles.input}
                    />
                  </View>
                  <Pressable
                    onPress={() => void handleResetAccountAccess()}
                    disabled={resetBusy}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.dangerBtn,
                      pressed && styles.pressed,
                      resetBusy && styles.disabled,
                    ]}
                  >
                    {resetBusy ? (
                      <ActivityIndicator size="small" color={colors.surface} />
                    ) : null}
                    <SairaText style={styles.dangerBtnText}>
                      {resetBusy ? "Resetting..." : "Confirm reset"}
                    </SairaText>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
    card: {
      borderRadius: RADIUS.xl,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.surface,
      padding: 20,
      gap: 18,
    },
    fallbackSection: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.line,
      paddingTop: 14,
      gap: 12,
    },
    fallbackToggle: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 4,
    },
    fallbackToggleText: {
      fontFamily: fonts.medium,
      fontSize: 13,
      color: p.muted,
    },
    fallbackCard: {
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.card,
      padding: 14,
      gap: 12,
    },
    fallbackHint: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      color: p.text2,
      lineHeight: 18,
    },
    inlineError: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderRadius: RADIUS.md,
      backgroundColor: alpha(p.danger, 0.1),
      padding: 10,
    },
    inlineErrorText: {
      flex: 1,
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.danger,
    },
    inputBox: {
      flexDirection: "row",
      alignItems: "center",
      borderRadius: RADIUS.md,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.surface,
      paddingHorizontal: 12,
      minHeight: 44,
    },
    inputIcon: {
      marginRight: 8,
    },
    input: {
      flex: 1,
      fontFamily: fonts.regular,
      fontSize: 13.5,
      color: p.text,
      paddingVertical: 8,
    },
    verifyBtn: {
      minHeight: 44,
      borderRadius: RADIUS.md,
      backgroundColor: p.primary,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    verifyBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: colors.surface,
    },
    resetLinkRow: {
      alignSelf: "center",
      paddingVertical: 4,
    },
    resetLinkText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: p.muted,
    },
    resetBox: {
      gap: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.line,
      paddingTop: 10,
    },
    resetWarnText: {
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.danger,
      lineHeight: 17,
    },
    dangerBtn: {
      minHeight: 42,
      borderRadius: RADIUS.md,
      backgroundColor: p.danger,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    dangerBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: colors.surface,
    },
    pressed: {
      opacity: 0.85,
    },
    disabled: {
      opacity: 0.5,
    },
  });
