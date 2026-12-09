import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { BrandedLoadingScreen } from "../ui/BrandedLoadingScreen";
import { usePalette, type UiPalette } from "../ui";
import { alpha, useTheme } from "../../theme/theme";
import type { AppColors } from "../../theme/themes";
import { fonts } from "../../theme/typography";
import { RADIUS } from "../../theme/radius";
import { apiErrorMessage, performLogout } from "../../lib/api/auth.api";
import {
  E2EE_GATE_STATES,
  E2EE_STATUS,
  SECURE_STORAGE_UNAVAILABLE_CODE,
  SECURE_STORAGE_UNAVAILABLE_UI_MSG,
  mobileE2EEManager,
  resolveE2EEGateState,
  type MobileE2EELifecycleState,
  type MobileE2EEStatus,
} from "../../lib/e2ee/e2eeManager";
import { useToast } from "../../hooks/useToast";
import { DeviceLinkScreen } from "./DeviceLinkScreen";

export interface E2EEGateScreenProps {
  userId: string | null;
  onResolveUserId?: () => Promise<string | null>;
  deniedNotice?: string | null;
  onClearDeniedNotice?: () => void;
}

export function E2EEGateScreen({
  userId,
  onResolveUserId,
  deniedNotice = null,
  onClearDeniedNotice,
}: E2EEGateScreenProps) {
  const p = usePalette();
  const { colors } = useTheme();
  const toast = useToast();
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);

  const [status, setStatus] = useState<MobileE2EEStatus>(mobileE2EEManager.status);
  const [lifecycleState, setLifecycleState] = useState<MobileE2EELifecycleState>(
    mobileE2EEManager.lifecycleState,
  );
  const [initStep, setInitStep] = useState(mobileE2EEManager.initStep);
  const [lastError, setLastError] = useState<string | null>(mobileE2EEManager.lastError);
  const [lastErrorCode, setLastErrorCode] = useState<string | null>(
    mobileE2EEManager.lastErrorCode,
  );
  const [retrying, setRetrying] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const mountedRef = useRef(true);
  const autoProvisionAttemptedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Subscribe to E2EE manager updates
  useEffect(() => {
    const sync = () => {
      if (!mountedRef.current) return;
      setStatus(mobileE2EEManager.status);
      setLifecycleState(mobileE2EEManager.lifecycleState);
      setInitStep(mobileE2EEManager.initStep);
      setLastError(mobileE2EEManager.lastError);
      setLastErrorCode(mobileE2EEManager.lastErrorCode);
    };
    sync();
    return mobileE2EEManager.subscribe(() => {
      sync();
    });
  }, []);

  const gateState = resolveE2EEGateState({
    status,
    lifecycleState,
    initStep,
  });

  // Automatically initialize E2EE if the manager ever lands in NOT_CONFIGURED / SETUP_REQUIRED
  // without an actionable error (e.g. after a remote reset while signed in). No manual setup UI.
  useEffect(() => {
    if (deniedNotice) return;
    const needsAutoInit =
      gateState === E2EE_GATE_STATES.NOT_CONFIGURED ||
      gateState === E2EE_GATE_STATES.SETUP_REQUIRED;
    if (!needsAutoInit) {
      autoProvisionAttemptedRef.current = false;
      return;
    }
    if (lastError || autoProvisionAttemptedRef.current) return;
    autoProvisionAttemptedRef.current = true;
    const uid = userId || mobileE2EEManager.currentUserId;
    if (uid) {
      void mobileE2EEManager.retryInit(uid);
    }
  }, [deniedNotice, gateState, lastError, userId]);

  const handleLogout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      onClearDeniedNotice?.();
      mobileE2EEManager.clearLinkDeniedNotice();
      await mobileE2EEManager.cancelNewDeviceLinkRequest().catch(() => {});
      await performLogout();
    } catch (err: unknown) {
      if (mountedRef.current) {
        toast.error(apiErrorMessage(err, "Could not log out."));
      }
    } finally {
      if (mountedRef.current) setLoggingOut(false);
    }
  }, [loggingOut, onClearDeniedNotice, toast]);

  const handleRetryInit = useCallback(async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      let uid = userId || mobileE2EEManager.currentUserId;
      if (!uid && onResolveUserId) {
        uid = await onResolveUserId();
      }
      if (!uid) {
        mobileE2EEManager.failSessionResolution();
        return;
      }
      await mobileE2EEManager.retryInit(uid);
    } catch {
      // handled cleanly via manager state
    } finally {
      if (mountedRef.current) setRetrying(false);
    }
  }, [onResolveUserId, retrying, userId]);

  if (!deniedNotice && gateState === E2EE_GATE_STATES.READY) {
    return null;
  }

  // LOADING / INITIALIZING / VERIFYING / auto-provisioning full-screen states
  const isUnconfiguredAutoInit =
    !deniedNotice &&
    (gateState === E2EE_GATE_STATES.NOT_CONFIGURED ||
      gateState === E2EE_GATE_STATES.SETUP_REQUIRED) &&
    !lastError;

  if (
    !deniedNotice &&
    (gateState === E2EE_GATE_STATES.LOADING ||
      gateState === E2EE_GATE_STATES.INITIALIZING ||
      gateState === E2EE_GATE_STATES.VERIFYING ||
      isUnconfiguredAutoInit)
  ) {
    const subtitle =
      gateState === E2EE_GATE_STATES.VERIFYING
        ? "Verifying this device…"
        : gateState === E2EE_GATE_STATES.INITIALIZING || isUnconfiguredAutoInit
          ? "Preparing your account…"
          : "Checking this device…";
    return <BrandedLoadingScreen subtitle={subtitle} />;
  }

  const isSecureStorageError = lastErrorCode === SECURE_STORAGE_UNAVAILABLE_CODE;
  const isCryptoMissing = status === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE;
  const isDeviceApprovalView =
    Boolean(deniedNotice) || gateState === E2EE_GATE_STATES.RECOVERY_REQUIRED;
  const isRecoverableSetupError =
    !isDeviceApprovalView &&
    (gateState === E2EE_GATE_STATES.ERROR ||
      gateState === E2EE_GATE_STATES.NOT_CONFIGURED ||
      gateState === E2EE_GATE_STATES.SETUP_REQUIRED);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.container}>
            {/* Top Bar with Logout */}
            <View style={styles.topRow}>
              <View style={styles.brandBadge}>
                <Ionicons name="shield-checkmark" size={13} color={p.primary} />
                <SairaText style={styles.brandBadgeText}>
                  Device Approval
                </SairaText>
              </View>
              <Pressable
                onPress={handleLogout}
                disabled={loggingOut}
                accessibilityRole="button"
                accessibilityLabel="Log out"
                hitSlop={8}
                style={({ pressed }) => [
                  styles.logoutChip,
                  pressed && styles.pressed,
                  loggingOut && styles.disabledOpacity,
                ]}
              >
                {loggingOut ? (
                  <ActivityIndicator size="small" color={p.danger} />
                ) : (
                  <Ionicons name="log-out-outline" size={16} color={p.danger} />
                )}
                <SairaText style={styles.logoutChipText}>
                  {loggingOut ? "Signing out…" : "Logout"}
                </SairaText>
              </Pressable>
            </View>

            {/* ---------------------------------------------------------- */}
            {/* RECOVERY_REQUIRED / DENIED: One-Tap Device Linking Flow     */}
            {/* ---------------------------------------------------------- */}
            {isDeviceApprovalView && (
              <DeviceLinkScreen
                deniedNotice={deniedNotice}
                onClearDeniedNotice={onClearDeniedNotice}
              />
            )}

            {/* ---------------------------------------------------------- */}
            {/* ERROR: Fail-closed error screen with Try again & Logout     */}
            {/* ---------------------------------------------------------- */}
            {isRecoverableSetupError && (
              <View style={styles.card}>
                <View style={styles.heroWrap}>
                  <View style={styles.heroRingError}>
                    <View style={styles.heroCoreError}>
                      <Ionicons
                        name="alert-circle"
                        size={32}
                        color={p.danger}
                      />
                    </View>
                  </View>
                  <SairaText style={styles.title} accessibilityRole="header">
                    {isSecureStorageError
                      ? "Secure Storage Unavailable"
                      : isCryptoMissing
                        ? "Encryption Unavailable"
                        : "Encryption Check Failed"}
                  </SairaText>
                  <SairaText style={styles.subtitle}>
                    {isSecureStorageError
                      ? SECURE_STORAGE_UNAVAILABLE_UI_MSG
                      : lastError ||
                        "Could not verify end-to-end encryption. Check your internet connection and try again."}
                  </SairaText>
                </View>

                <View style={styles.sectionStack}>
                  <Pressable
                    onPress={handleRetryInit}
                    disabled={retrying || loggingOut}
                    accessibilityRole="button"
                    accessibilityLabel="Try again"
                    style={({ pressed }) => [
                      styles.primaryBtn,
                      pressed && styles.pressed,
                      (retrying || loggingOut) && styles.disabledOpacity,
                    ]}
                  >
                    {retrying ? (
                      <ActivityIndicator size="small" color={p.onPrimary} />
                    ) : (
                      <Ionicons
                        name="refresh-outline"
                        size={18}
                        color={p.onPrimary}
                      />
                    )}
                    <SairaText style={styles.primaryBtnText}>
                      {retrying ? "Trying again…" : "Try again"}
                    </SairaText>
                  </Pressable>

                  <Pressable
                    onPress={handleLogout}
                    disabled={loggingOut || retrying}
                    accessibilityRole="button"
                    accessibilityLabel="Logout"
                    style={({ pressed }) => [
                      styles.dangerOutlineBtn,
                      pressed && styles.pressed,
                      (loggingOut || retrying) && styles.disabledOpacity,
                    ]}
                  >
                    {loggingOut ? (
                      <ActivityIndicator size="small" color={p.danger} />
                    ) : (
                      <Ionicons
                        name="log-out-outline"
                        size={17}
                        color={p.danger}
                      />
                    )}
                    <SairaText style={styles.dangerOutlineBtnText}>
                      {loggingOut ? "Signing out…" : "Logout"}
                    </SairaText>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (p: UiPalette, colors: AppColors) =>
  StyleSheet.create({
    flex: { flex: 1 },
    safe: { flex: 1, backgroundColor: p.bg },
    scrollContent: {
      flexGrow: 1,
      justifyContent: "center",
      paddingHorizontal: 16,
      paddingVertical: 20,
    },
    container: {
      width: "100%",
      maxWidth: 500,
      alignSelf: "center",
      gap: 14,
    },
    topRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    brandBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.primary, 0.12),
    },
    brandBadgeText: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      color: p.primary,
      includeFontPadding: false,
    },
    logoutChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: RADIUS.full,
      backgroundColor: p.dangerBg,
    },
    logoutChipText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      color: p.danger,
      includeFontPadding: false,
    },
    card: {
      backgroundColor: p.card,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      padding: 20,
      gap: 16,
    },
    heroWrap: {
      alignItems: "center",
      gap: 8,
    },
    heroRing: {
      width: 72,
      height: 72,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.primary, 0.1),
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    heroCore: {
      width: 54,
      height: 54,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.primary, 0.16),
      alignItems: "center",
      justifyContent: "center",
    },
    heroRingWarn: {
      width: 72,
      height: 72,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(colors.warning, 0.12),
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    heroCoreWarn: {
      width: 54,
      height: 54,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(colors.warning, 0.18),
      alignItems: "center",
      justifyContent: "center",
    },
    heroRingError: {
      width: 72,
      height: 72,
      borderRadius: RADIUS.full,
      backgroundColor: p.dangerBg,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    heroCoreError: {
      width: 54,
      height: 54,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.danger, 0.18),
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      fontFamily: fonts.bold,
      fontSize: 22,
      lineHeight: 28,
      color: p.text,
      textAlign: "center",
      includeFontPadding: false,
    },
    subtitle: {
      fontFamily: fonts.regular,
      fontSize: 13.5,
      lineHeight: 20,
      color: p.muted,
      textAlign: "center",
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    backIconBtn: {
      width: 36,
      height: 36,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    headerTextWrap: {
      flex: 1,
      minWidth: 0,
    },
    titleLeft: {
      fontFamily: fonts.bold,
      fontSize: 20,
      lineHeight: 26,
      color: p.text,
      includeFontPadding: false,
    },
    subtitleLeft: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 17,
      color: p.muted,
      marginTop: 2,
    },
    headerIconTile: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.12),
      alignItems: "center",
      justifyContent: "center",
    },
    featureList: {
      gap: 12,
      paddingVertical: 4,
    },
    featureItem: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
    },
    featureIcon: {
      width: 36,
      height: 36,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.12),
      alignItems: "center",
      justifyContent: "center",
    },
    featureBody: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    featureTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.text,
      includeFontPadding: false,
    },
    featureDesc: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.muted,
    },
    infoBox: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 10,
      padding: 12,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.08),
      borderWidth: 1,
      borderColor: alpha(p.primary, 0.2),
    },
    infoBoxText: {
      flex: 1,
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.text2,
    },
    topAlignedIcon: {
      marginTop: 2,
    },
    errorBanner: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      padding: 12,
      borderRadius: RADIUS.global,
      backgroundColor: p.dangerBg,
      borderWidth: 1,
      borderColor: alpha(p.danger, 0.35),
    },
    errorBannerText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.danger,
    },
    fieldGroup: {
      gap: 6,
    },
    label: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: p.text,
      includeFontPadding: false,
    },
    inputBox: {
      flexDirection: "row",
      alignItems: "center",
      height: 48,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: colors.input,
      paddingHorizontal: 12,
    },
    inputBoxError: {
      borderColor: p.danger,
      backgroundColor: p.dangerBg,
    },
    inputIcon: {
      marginRight: 9,
    },
    input: {
      flex: 1,
      minWidth: 0,
      fontFamily: fonts.regular,
      fontSize: 13.5,
      color: p.text,
      paddingVertical: 0,
      includeFontPadding: false,
    },
    fieldError: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      color: p.danger,
      includeFontPadding: false,
    },
    strengthWrap: {
      gap: 6,
    },
    strengthBars: {
      flexDirection: "row",
      gap: 6,
    },
    strengthBar: {
      flex: 1,
      height: 5,
      borderRadius: RADIUS.full,
    },
    strengthLabelRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    strengthLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      includeFontPadding: false,
    },
    strengthHint: {
      fontFamily: fonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
    },
    recoveryCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
      padding: 14,
      gap: 10,
    },
    recoveryHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    recoveryTitleRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    recoveryTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.text,
      includeFontPadding: false,
    },
    copyBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.primary, 0.12),
    },
    copyBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      color: p.primary,
      includeFontPadding: false,
    },
    recoveryKeyBox: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.bg,
      padding: 12,
    },
    recoveryKeyText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      lineHeight: 19,
      color: p.text,
      textAlign: "center",
      letterSpacing: 0.5,
    },
    warningBox: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      padding: 10,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(colors.warning, 0.12),
      borderWidth: 1,
      borderColor: alpha(colors.warning, 0.3),
    },
    warningText: {
      flex: 1,
      fontFamily: fonts.regular,
      fontSize: 11.5,
      lineHeight: 16.5,
      color: p.text,
    },
    checkboxRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 10,
      paddingVertical: 4,
    },
    checkboxBox: {
      width: 22,
      height: 22,
      borderRadius: RADIUS.global / 2,
      borderWidth: 1.5,
      borderColor: p.primary,
      backgroundColor: p.bg,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 1,
    },
    checkboxBoxChecked: {
      backgroundColor: p.primary,
    },
    checkboxLabel: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.text,
    },
    primaryBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      height: 50,
      borderRadius: RADIUS.global,
      backgroundColor: p.primary,
      paddingHorizontal: 16,
    },
    primaryBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      color: p.onPrimary,
      includeFontPadding: false,
    },
    secondaryBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      height: 46,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      paddingHorizontal: 14,
    },
    secondaryBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.primary,
      includeFontPadding: false,
    },
    dangerOutlineBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      height: 46,
      borderRadius: RADIUS.global,
      backgroundColor: p.dangerBg,
      borderWidth: 1,
      borderColor: alpha(p.danger, 0.35),
      paddingHorizontal: 14,
    },
    dangerOutlineBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.danger,
      includeFontPadding: false,
    },
    dangerBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      height: 46,
      borderRadius: RADIUS.global,
      backgroundColor: p.danger,
      paddingHorizontal: 14,
    },
    dangerBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.onDanger,
      includeFontPadding: false,
    },
    segmentWrap: {
      flexDirection: "row",
      backgroundColor: p.surface,
      borderRadius: RADIUS.global,
      padding: 4,
      gap: 4,
    },
    segmentBtn: {
      flex: 1,
      paddingVertical: 9,
      paddingHorizontal: 8,
      borderRadius: RADIUS.global - 2,
      alignItems: "center",
      justifyContent: "center",
    },
    segmentBtnActive: {
      backgroundColor: p.primary,
    },
    segmentText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      color: p.muted,
      textAlign: "center",
      includeFontPadding: false,
    },
    segmentTextActive: {
      color: p.onPrimary,
    },
    sectionStack: {
      gap: 12,
    },
    helperText: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 18.5,
      color: p.muted,
    },
    pinCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: alpha(p.primary, 0.3),
      backgroundColor: alpha(p.primary, 0.08),
      padding: 16,
      gap: 10,
      alignItems: "center",
    },
    pinLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      letterSpacing: 1,
      color: p.primary,
      includeFontPadding: false,
    },
    pinValue: {
      fontFamily: fonts.bold,
      fontSize: 28,
      letterSpacing: 5,
      color: p.text,
      includeFontPadding: false,
    },
    pinHint: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: p.text2,
      textAlign: "center",
    },
    divider: {
      height: 1,
      backgroundColor: p.line,
    },
    resetToggle: {
      alignItems: "center",
      paddingVertical: 4,
    },
    resetToggleText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: p.danger,
      textAlign: "center",
    },
    resetCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: alpha(p.danger, 0.35),
      backgroundColor: p.dangerBg,
      padding: 14,
      gap: 10,
    },
    resetWarning: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: p.danger,
    },
    pressed: {
      opacity: 0.8,
    },
    disabledOpacity: {
      opacity: 0.45,
    },
  });

export default E2EEGateScreen;
