import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { Text, fonts, usePalette, secondaryFonts } from "../../components/ui";
import {
  ActionButton,
  Banner,
  DANGER,
  Field,
  Gap,
  HeaderPill,
  NavRow,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  SUCCESS,
  ToggleRow,
  useSettingsStyles,
  WARN,
} from "../../components/settings/settings";
import { alpha } from "../../theme/theme";
import { authApi, apiErrorMessage } from "../../lib/api/auth.api";
import {
  twoFactorStore,
  useTwoFactorState,
} from "../../lib/security/twoFactorStore";
import {
  getRegisteredDevicesApi,
  getUserPublicKeyApi,
} from "../../lib/e2ee/e2ee.api";
import {
  b64ToBytes,
  bytesToUtf8,
  formatShortFingerprint,
  publicKeysMatch,
} from "../../lib/e2ee/e2eeCrypto";
import { getDeviceId } from "../../lib/e2ee/e2eeDevice";
import {
  E2EE_STATUS,
  getE2EEStatusDisplay,
  mobileE2EEManager,
} from "../../lib/e2ee/e2eeManager";
import { messagesStore } from "../../lib/messages/messagesStore";
import { isInsecureDevFallbackActive } from "../../lib/polyfills/crypto";
import { notificationSocket } from "../../lib/realtime/notificationSocket";
import { tokenStorage } from "../../lib/storage/tokenStorage";

export default function Security() {
  const router = useRouter();
  const p = usePalette();
  const s = useSettingsStyles();
  const tfState = useTwoFactorState();
  const go = (path: string) => router.push(path as never);

  const [sessionCount, setSessionCount] = useState<number | null>(null);
  const [alerts, setAlerts] = useState<boolean>(tfState.loginAlerts ?? true);
  const [alertErr, setAlertErr] = useState<string | undefined>();
  const savingAlerts = useRef(false);
  const mountedRef = useRef(true);

  const [e2eeStatus, setE2eeStatus] = useState(mobileE2EEManager.status);
  const [e2eeDiag, setE2eeDiag] = useState<{
    deviceId: string;
    localFingerprint: string;
    serverFingerprint: string;
    keysMatch: boolean;
    revoked: boolean;
    lastError: string | null;
    lastErrorCode: string | null;
  } | null>(null);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [retryingInit, setRetryingInit] = useState(false);
  const [resyncingKeys, setResyncingKeys] = useState(false);
  const [e2eeFeedback, setE2eeFeedback] = useState<string | undefined>();
  const [e2eeError, setE2eeError] = useState<string | undefined>();
  const [linkPinDisplay, setLinkPinDisplay] = useState<string | null>(null);
  const [linkSessionId, setLinkSessionId] = useState<string | null>(null);
  const [approvePinInput, setApprovePinInput] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [e2eeBusy, setE2eeBusy] = useState(false);

  const isDevBuild = typeof __DEV__ !== "undefined" && __DEV__;

  const resolveActiveUserId = useCallback(async (): Promise<string | null> => {
    const existing =
      messagesStore.getState().activeUserId || mobileE2EEManager.currentUserId;
    if (existing) return String(existing);
    const token = await tokenStorage.get().catch(() => null);
    if (!token) return null;
    try {
      const payloadPart = token.split(".")[1];
      if (!payloadPart) return null;
      const decoded = JSON.parse(bytesToUtf8(b64ToBytes(payloadPart))) as {
        userId?: unknown;
        _id?: unknown;
        id?: unknown;
        sub?: unknown;
      };
      const uid = decoded.userId ?? decoded._id ?? decoded.id ?? decoded.sub;
      return uid ? String(uid) : null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    return mobileE2EEManager.subscribe((next) => {
      if (mountedRef.current) setE2eeStatus(next);
    });
  }, []);

  const loadE2eeDiagnostics = useCallback(async () => {
    const uid = await resolveActiveUserId();
    if (uid && mobileE2EEManager.status === E2EE_STATUS.IDLE) {
      await mobileE2EEManager.init(uid).catch(() => {});
    }
    if (!mountedRef.current) return;
    setE2eeStatus(mobileE2EEManager.status);

    try {
      const devId = await getDeviceId();
      const [devices, userPub] = await Promise.all([
        getRegisteredDevicesApi().catch(() => []),
        uid
          ? getUserPublicKeyApi(uid).catch(() => null)
          : Promise.resolve(null),
      ]);
      const serverDev = devices.find((d) => d.deviceId === devId);
      const serverPubJwk = serverDev?.publicKey || userPub?.publicKey || null;
      const localPubJwk = mobileE2EEManager.me?.publicJwk || null;
      if (!mountedRef.current) return;
      setE2eeDiag({
        deviceId: devId,
        localFingerprint: formatShortFingerprint(localPubJwk) || "Unavailable",
        serverFingerprint:
          formatShortFingerprint(serverPubJwk) || "Not registered",
        keysMatch: Boolean(
          localPubJwk &&
          serverPubJwk &&
          publicKeysMatch(localPubJwk, serverPubJwk),
        ),
        revoked: Boolean(
          mobileE2EEManager.isDeviceRevoked || serverDev?.isRevoked,
        ),
        lastError: mobileE2EEManager.lastError,
        lastErrorCode: mobileE2EEManager.lastErrorCode,
      });
    } catch {
      // ignore diagnostics load failures
    }
  }, []);

  const twoFA = tfState.twoFactorEnabled;
  const isAdminAccount = tfState.accountType === "admin";
  const loadingStatus = tfState.loadingStatus;
  const statusErr = tfState.statusError;

  const loadSecurity = useCallback(async () => {
    try {
      const [status, count] = await Promise.all([
        twoFactorStore.refreshStatus(),
        authApi
          .getSessions()
          .then((list) => list.length)
          .catch(() => null),
      ]);

      if (!mountedRef.current) return;

      if (status.loginAlerts !== null && !savingAlerts.current) {
        setAlerts(status.loginAlerts);
      }

      setSessionCount(count);
      await loadE2eeDiagnostics();
    } catch {
      // Errors surface via twoFactorStore.statusError
    }
  }, [loadE2eeDiagnostics]);

  const handleBack = useCallback(() => {
    router.replace("/settings" as never);
    return true;
  }, [router]);

  const loadSecurityRef = useRef(loadSecurity);
  loadSecurityRef.current = loadSecurity;
  const handleBackRef = useRef(handleBack);
  handleBackRef.current = handleBack;

  useFocusEffect(
    useCallback(() => {
      mountedRef.current = true;
      void loadSecurityRef.current();
      const sub = BackHandler?.addEventListener?.("hardwareBackPress", () =>
        handleBackRef.current(),
      );
      return () => {
        sub?.remove?.();
        mountedRef.current = false;
      };
    }, []),
  );

  const changeAlerts = async (next: boolean) => {
    if (savingAlerts.current) return;

    const prev = alerts;
    savingAlerts.current = true;
    setAlertErr(undefined);
    setAlerts(next);

    try {
      const saved = await authApi.setLoginAlerts(next);
      setAlerts(saved);
    } catch (e: unknown) {
      setAlerts(prev);
      setAlertErr(apiErrorMessage(e, "Could not update login alerts"));
    } finally {
      savingAlerts.current = false;
    }
  };

  const handleResyncKeys = async () => {
    if (resyncingKeys) return;
    setResyncingKeys(true);
    setE2eeError(undefined);
    setE2eeFeedback(undefined);
    try {
      const uid =
        messagesStore.getState().activeUserId ||
        mobileE2EEManager.currentUserId;
      if (uid) {
        await mobileE2EEManager.init(uid);
      }
      const res = await mobileE2EEManager.resyncDeviceKey();
      if (res && "resyncFailed" in res && res.resyncFailed) {
        setE2eeError(res.reason);
      } else if (res && "isRevoked" in res && res.isRevoked) {
        setE2eeError("This device was revoked and cannot be re-synced.");
      } else {
        await messagesStore.redecryptFailed();
        setE2eeFeedback("Encryption keys synced with server.");
      }
      await loadE2eeDiagnostics();
    } catch (e: unknown) {
      setE2eeError(apiErrorMessage(e, "Failed to re-sync encryption keys"));
    } finally {
      if (mountedRef.current) setResyncingKeys(false);
    }
  };

  useEffect(() => {
    if (!linkSessionId) return;

    const completeLinkUi = async () => {
      await messagesStore.redecryptFailed().catch(() => {});
      if (!mountedRef.current) return;
      setLinkPinDisplay(null);
      setLinkSessionId(null);
      setE2eeError(undefined);
      setE2eeFeedback("Device linked! Encryption keys are active.");
      await loadE2eeDiagnostics();
    };

    const unsubSocket = notificationSocket.subscribe({
      onE2EEDeviceLinkConnecting: (payload) => {
        if (payload?.linkSessionId && payload.linkSessionId !== linkSessionId)
          return;
        if (mountedRef.current) {
          setE2eeFeedback("Trusted device connected. Exchanging keys...");
        }
      },
      onE2EEDeviceLinkApproved: (payload) => {
        if (payload?.linkSessionId && payload.linkSessionId !== linkSessionId)
          return;
        if (!payload?.encryptedPayload) return;
        void mobileE2EEManager
          .consumeDeviceLinkPayload(payload.encryptedPayload)
          .then(() => completeLinkUi())
          .catch((e: unknown) => {
            if (mountedRef.current) {
              setE2eeError(
                apiErrorMessage(e, "Failed to import linked encryption keys."),
              );
            }
          });
      },
      onE2EEDeviceLinkCancelled: (payload) => {
        if (payload?.linkSessionId && payload.linkSessionId !== linkSessionId)
          return;
        if (mountedRef.current) {
          setLinkPinDisplay(null);
          setLinkSessionId(null);
          setE2eeError("Device linking session was cancelled.");
        }
      },
    });

    const pollTimer = setInterval(() => {
      void mobileE2EEManager
        .pollDeviceLinkStatus(linkSessionId)
        .then((res) => {
          if (res.ready) {
            void completeLinkUi();
          } else if (res.status === "expired" || res.status === "cancelled") {
            if (mountedRef.current) {
              setLinkPinDisplay(null);
              setLinkSessionId(null);
              setE2eeError(
                res.status === "expired"
                  ? "Linking PIN expired. Generate a new PIN to try again."
                  : "Device linking session was cancelled.",
              );
            }
          }
        })
        .catch(() => {});
    }, 2500);

    return () => {
      unsubSocket();
      clearInterval(pollTimer);
    };
  }, [linkSessionId, loadE2eeDiagnostics]);

  const handleStartDeviceLink = async () => {
    if (e2eeBusy) return;
    setE2eeBusy(true);
    setE2eeError(undefined);
    setE2eeFeedback(undefined);
    try {
      const uid = await resolveActiveUserId();
      if (uid && !mobileE2EEManager.currentUserId) {
        mobileE2EEManager.currentUserId = uid;
      }
      const session = await mobileE2EEManager.initiateDeviceLink();
      if (!mountedRef.current) return;
      setLinkSessionId(session.linkSessionId);
      setLinkPinDisplay(session.linkingPin);
      setE2eeFeedback(
        `Enter PIN ${session.linkingPin} on your existing trusted device.`,
      );
    } catch (e: unknown) {
      if (mountedRef.current) {
        setE2eeError(apiErrorMessage(e, "Could not start device linking"));
      }
    } finally {
      if (mountedRef.current) setE2eeBusy(false);
    }
  };

  const handleCancelDeviceLink = async () => {
    const activeId = linkSessionId;
    setLinkPinDisplay(null);
    setLinkSessionId(null);
    setE2eeFeedback(undefined);
    await mobileE2EEManager
      .cancelDeviceLink(activeId || undefined)
      .catch(() => {});
  };

  const handleRetryInit = async () => {
    if (retryingInit) return;
    setRetryingInit(true);
    setE2eeError(undefined);
    setE2eeFeedback(undefined);
    try {
      const uid = await resolveActiveUserId();
      const next = await mobileE2EEManager.retryInit(uid);
      await mobileE2EEManager.refreshServerStatus();
      if (next === E2EE_STATUS.READY) {
        await messagesStore.redecryptFailed();
        setE2eeFeedback("Encryption is active on this device.");
      } else if (next === E2EE_STATUS.RESTORE_REQUIRED) {
        setE2eeFeedback(
          "No local key found on this device. Link from another device or enter your recovery key.",
        );
      } else if (
        next === E2EE_STATUS.ERROR ||
        next === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE
      ) {
        setE2eeError(
          mobileE2EEManager.lastError ||
            "Could not initialize encryption. Check Details for more info.",
        );
      }
      await loadE2eeDiagnostics();
    } catch (e: unknown) {
      setE2eeError(apiErrorMessage(e, "Failed to initialize encryption."));
    } finally {
      if (mountedRef.current) setRetryingInit(false);
    }
  };

  const handlePollDeviceLink = async () => {
    if (e2eeBusy) return;
    setE2eeBusy(true);
    setE2eeError(undefined);
    try {
      const res = await mobileE2EEManager.pollDeviceLinkStatus(
        linkSessionId || undefined,
      );
      if (res.ready) {
        setLinkPinDisplay(null);
        setLinkSessionId(null);
        await messagesStore.redecryptFailed();
        setE2eeFeedback("Device linked! Encryption keys restored.");
        await loadE2eeDiagnostics();
      } else if (res.status === "expired" || res.status === "cancelled") {
        setLinkPinDisplay(null);
        setLinkSessionId(null);
        setE2eeError(
          res.status === "expired"
            ? "Linking PIN expired. Generate a new PIN to try again."
            : "Device linking session was cancelled.",
        );
      } else {
        setE2eeFeedback(`Link status: ${res.status}`);
      }
    } catch (e: unknown) {
      setE2eeError(apiErrorMessage(e, "Failed to check link status"));
    } finally {
      if (mountedRef.current) setE2eeBusy(false);
    }
  };

  const handleApproveDeviceLink = async () => {
    if (e2eeStatus !== E2EE_STATUS.READY) {
      setE2eeError(
        "Restore or link your encryption keys on this device before approving another device.",
      );
      return;
    }
    const cleanPin = approvePinInput.trim().replace(/[\s-]+/g, "");
    if (!cleanPin || e2eeBusy) return;
    setE2eeBusy(true);
    setE2eeError(undefined);
    setE2eeFeedback(undefined);
    try {
      await mobileE2EEManager.approveDeviceLink({ linkingPin: cleanPin });
      setApprovePinInput("");
      setE2eeFeedback("Approved new device link.");
    } catch (e: unknown) {
      setE2eeError(apiErrorMessage(e, "Could not approve linking PIN"));
    } finally {
      if (mountedRef.current) setE2eeBusy(false);
    }
  };

  const handleRestoreFromRecovery = async () => {
    const cleanKey = recoveryInput.trim();
    if (!cleanKey || e2eeBusy) return;
    setE2eeBusy(true);
    setE2eeError(undefined);
    setE2eeFeedback(undefined);
    try {
      const uid = await resolveActiveUserId();
      if (uid && !mobileE2EEManager.currentUserId) {
        mobileE2EEManager.currentUserId = uid;
      }
      await mobileE2EEManager.restoreIdentity(cleanKey);
      setRecoveryInput("");
      await messagesStore.redecryptFailed();
      setE2eeFeedback("Encryption keys restored from backup.");
      await loadE2eeDiagnostics();
    } catch (e: unknown) {
      setE2eeError(
        apiErrorMessage(e, "Invalid recovery key or backup unavailable"),
      );
    } finally {
      if (mountedRef.current) setE2eeBusy(false);
    }
  };

  const e2eeDisplay = getE2EEStatusDisplay(e2eeStatus);
  const isMissingSecureCrypto =
    e2eeStatus === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE ||
    isInsecureDevFallbackActive();
  const e2eeToneColor =
    e2eeDisplay.tone === "success"
      ? SUCCESS
      : e2eeDisplay.tone === "warn"
        ? WARN
        : e2eeDisplay.tone === "danger"
          ? DANGER
          : p.muted;
  const technicalError =
    e2eeError || mobileE2EEManager.lastError || e2eeDiag?.lastError || null;

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />

      <ScreenHeader
        icon="shield-checkmark"
        title="Account & security"
        subtitle="Password, two-factor and devices"
        onBack={handleBack}
        right={
          loadingStatus ? (
            <ActivityIndicator size="small" color={p.primary} />
          ) : twoFA !== null ? (
            <HeaderPill
              icon={twoFA ? "checkmark-circle" : "alert-circle"}
              label={twoFA ? "2FA on" : "2FA off"}
              color={twoFA ? SUCCESS : WARN}
              accessibilityLabel={
                twoFA ? "Two-factor is on" : "Two-factor is off"
              }
            />
          ) : null
        }
      />

      <ScrollView
        contentContainerStyle={[s.content, localStyles.compactContent]}
        showsVerticalScrollIndicator={false}
      >
        {loadingStatus && twoFA === null ? (
          <View
            style={[
              localStyles.skeletonCard,
              { borderColor: p.line, backgroundColor: p.card },
            ]}
          >
            <ActivityIndicator size="small" color={p.primary} />
            <SairaText style={[localStyles.skeletonText, { color: p.muted }]}>
              Checking two-factor protection status...
            </SairaText>
          </View>
        ) : null}

        <SectionTitle
          title="Security overview"
          icon="shield-checkmark-outline"
        />
        <SettingsGroup compact>
          <Setting
            icon="shield-checkmark-outline"
            label="Two-factor authentication"
            sub="Adds a verification step at sign-in"
            right={
              <HeaderPill
                icon={
                  twoFA === true
                    ? "checkmark-circle"
                    : twoFA === false
                      ? "alert-circle"
                      : "time-outline"
                }
                label={
                  twoFA === null
                    ? loadingStatus
                      ? "Checking"
                      : "Unavailable"
                    : twoFA
                      ? "Protected"
                      : "Recommended"
                }
                color={
                  twoFA === true ? SUCCESS : twoFA === false ? WARN : p.muted
                }
              />
            }
          />
          <Setting
            icon="lock-closed-outline"
            label="Encrypted messaging"
            sub="End-to-end encryption on this device"
            right={
              <HeaderPill
                icon={
                  e2eeStatus === E2EE_STATUS.READY
                    ? "checkmark-circle"
                    : e2eeToneColor === DANGER
                      ? "alert-circle"
                      : "time-outline"
                }
                label={e2eeDisplay.label}
                color={e2eeToneColor}
              />
            }
          />
          <Setting
            icon="phone-portrait-outline"
            label="Active sessions"
            sub="Devices currently signed in"
            right={
              <HeaderPill
                icon={
                  sessionCount === null
                    ? "time-outline"
                    : "phone-portrait-outline"
                }
                label={
                  sessionCount === null ? "Checking" : String(sessionCount)
                }
                color={sessionCount === null ? p.muted : p.primary}
              />
            }
            last={twoFA !== false}
          />
          {twoFA === false && (
            <Setting
              icon="sparkles-outline"
              label="Security recommendation"
              sub="Set up two-factor authentication to better protect your account."
              last
            />
          )}
        </SettingsGroup>

        {!!statusErr && (
          <>
            <Gap size={20} />
            <Banner tone="danger" text={statusErr} />
            <View style={localStyles.retryWrap}>
              <ActionButton
                label="Retry status check"
                icon="refresh-outline"
                variant="ghost"
                onPress={loadSecurity}
              />
            </View>
          </>
        )}

        {!!alertErr && (
          <>
            <Gap size={20} />
            <Banner tone="danger" text={alertErr} />
          </>
        )}

        <Gap size={20} />
        <SectionTitle title="Sign-in" icon="key-outline" />
        <SettingsGroup compact>
          <NavRow
            icon="key-outline"
            label="Change password"
            sub="Update your account password"
            onPress={() => go("/settings/change-password")}
          />
          <ToggleRow
            icon="mail-outline"
            label="New login alerts"
            sub="Email me when a new device signs in"
            value={alerts}
            onValueChange={changeAlerts}
            last
          />
        </SettingsGroup>

        <Gap size={20} />
        <SectionTitle
          title="Two-factor authentication"
          icon="shield-checkmark-outline"
          hint={
            loadingStatus && twoFA === null
              ? "Checking..."
              : twoFA === true
                ? "On"
                : twoFA === false
                  ? "Off"
                  : undefined
          }
        />
        <SettingsGroup compact>
          {loadingStatus && twoFA === null ? (
            <Setting
              icon="shield-checkmark-outline"
              label="Loading two-factor settings"
              sub="Fetching current status from server"
              right={<ActivityIndicator size="small" color={p.primary} />}
              last
            />
          ) : twoFA === true ? (
            <>
              <Setting
                icon="phone-portrait-outline"
                label="Authenticator app"
                sub="6-digit verification codes enabled"
                right={
                  <View
                    style={[
                      localStyles.activePill,
                      { backgroundColor: alpha(SUCCESS, 0.14) },
                    ]}
                  >
                    <SairaText
                      style={[localStyles.activeText, { color: SUCCESS }]}
                    >
                      Active
                    </SairaText>
                  </View>
                }
              />
              <NavRow
                icon="document-text-outline"
                label="Recovery codes"
                sub="Regenerate single-use backup codes"
                onPress={() => go("/settings/recovery-codes")}
                last={isAdminAccount}
              />
              {isAdminAccount ? (
                <Setting
                  icon="lock-closed-outline"
                  label="Mandatory admin policy"
                  sub="Two-factor authentication cannot be disabled for administrator accounts"
                  last
                />
              ) : (
                <NavRow
                  icon="shield-outline"
                  label="Turn off two-factor"
                  sub="Remove the extra layer of protection"
                  danger
                  onPress={() => go("/settings/two-factor-disable")}
                  last
                />
              )}
            </>
          ) : twoFA === false ? (
            <NavRow
              icon="shield-checkmark-outline"
              label="Set up two-factor"
              sub="Connect an authenticator app"
              onPress={() => go("/settings/two-factor-setup")}
              last
            />
          ) : (
            <NavRow
              icon="refresh-outline"
              label="Reload two-factor status"
              sub="Tap to check authentication status again"
              onPress={loadSecurity}
              last
            />
          )}
        </SettingsGroup>

        <Gap size={20} />
        <SectionTitle
          title="Encrypted messaging (E2EE)"
          icon="lock-closed-outline"
          hint={e2eeDisplay.label}
        />
        {isMissingSecureCrypto && (
          <>
            <Banner
              tone="danger"
              text="App build is missing secure crypto, rebuild required"
            />
            <Gap size={20} />
          </>
        )}
        {!!e2eeError && !isMissingSecureCrypto && (
          <>
            <Banner tone="danger" text={e2eeError} />
            <Gap size={20} />
          </>
        )}
        {!!e2eeFeedback && (
          <>
            <Banner tone="success" text={e2eeFeedback} />
            <Gap size={20} />
          </>
        )}
        <SettingsGroup compact>
          <Setting
            icon="shield-checkmark-outline"
            label="Key status"
            sub={
              isMissingSecureCrypto
                ? "App build is missing secure crypto, rebuild required"
                : e2eeStatus === E2EE_STATUS.READY
                  ? "Device keys are active and synced"
                  : e2eeStatus === E2EE_STATUS.RESTORE_REQUIRED
                    ? "Link from another device or enter your recovery key"
                    : e2eeStatus === E2EE_STATUS.ERROR
                      ? "Encryption encountered an error on this device"
                      : "Initializing encryption on this device"
            }
            right={
              <View
                style={[
                  localStyles.activePill,
                  { backgroundColor: alpha(e2eeToneColor, 0.14) },
                ]}
              >
                <SairaText
                  style={[localStyles.activeText, { color: e2eeToneColor }]}
                >
                  {e2eeDisplay.label}
                </SairaText>
              </View>
            }
          />
          {(e2eeStatus === E2EE_STATUS.ERROR ||
            e2eeStatus === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE ||
            e2eeStatus === E2EE_STATUS.RESTORE_REQUIRED) && (
            <View style={localStyles.e2eeFormWrap}>
              <ActionButton
                label={retryingInit ? "Trying again..." : "Try again"}
                icon="refresh-outline"
                loading={retryingInit}
                onPress={handleRetryInit}
              />
            </View>
          )}
          {!isMissingSecureCrypto && (
            <>
              {linkPinDisplay ? (
                <View style={localStyles.e2eeFormWrap}>
                  <Setting
                    icon="qr-code-outline"
                    label={`Linking PIN: ${linkPinDisplay}`}
                    sub="Approve this PIN on your trusted device (auto-updates automatically)"
                  />
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <ActionButton
                        label="Check status"
                        icon="refresh-outline"
                        variant="ghost"
                        onPress={handlePollDeviceLink}
                        loading={e2eeBusy}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <ActionButton
                        label="Cancel"
                        icon="close-circle-outline"
                        variant="ghost"
                        onPress={handleCancelDeviceLink}
                      />
                    </View>
                  </View>
                </View>
              ) : (
                <NavRow
                  icon="link-outline"
                  label="Link this device"
                  sub="Generate a 6-digit PIN to import keys from another device"
                  onPress={handleStartDeviceLink}
                />
              )}
              {e2eeStatus === E2EE_STATUS.READY ? (
                <View
                  style={[
                    localStyles.e2eeFormWrap,
                    {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: p.line,
                    },
                  ]}
                >
                  <Field
                    label="Approve another device"
                    placeholder="Enter 6-digit linking PIN"
                    value={approvePinInput}
                    onChangeText={setApprovePinInput}
                    keyboardType="number-pad"
                  />
                  <ActionButton
                    label="Approve PIN"
                    icon="checkmark-circle-outline"
                    variant="ghost"
                    disabled={!approvePinInput.trim() || e2eeBusy}
                    loading={e2eeBusy}
                    onPress={handleApproveDeviceLink}
                  />
                </View>
              ) : (
                <Setting
                  icon="lock-closed-outline"
                  label="Approve another device"
                  sub="Unavailable until this device's encryption keys are restored or linked and active."
                />
              )}
              <View
                style={[
                  localStyles.e2eeFormWrap,
                  {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: p.line,
                  },
                ]}
              >
                <Field
                  label="Restore from recovery key"
                  placeholder="Paste recovery key"
                  value={recoveryInput}
                  onChangeText={setRecoveryInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <ActionButton
                  label="Restore keys"
                  icon="key-outline"
                  variant="ghost"
                  disabled={!recoveryInput.trim() || e2eeBusy}
                  loading={e2eeBusy}
                  onPress={handleRestoreFromRecovery}
                />
              </View>
            </>
          )}
          <Pressable
            onPress={() => setDetailsExpanded((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel="Toggle encryption technical details"
            style={[
              localStyles.detailsToggleRow,
              {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: p.line,
              },
            ]}
          >
            <SairaText
              style={[localStyles.detailsToggleText, { color: p.muted }]}
            >
              Details
            </SairaText>
            <Ionicons
              name={detailsExpanded ? "chevron-up" : "chevron-down"}
              size={16}
              color={p.muted}
            />
          </Pressable>
          {detailsExpanded && (
            <View
              style={[
                localStyles.detailsBody,
                {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: p.line,
                },
              ]}
            >
              <SairaText style={[localStyles.detailsLine, { color: p.muted }]}>
                Status: {e2eeDisplay.label} ({e2eeStatus})
              </SairaText>
              {!!e2eeDiag && (
                <>
                  <SairaText
                    style={[localStyles.detailsLine, { color: p.muted }]}
                  >
                    Device ID: {e2eeDiag.deviceId.slice(0, 8)}…
                  </SairaText>
                  <SairaText
                    style={[localStyles.detailsLine, { color: p.muted }]}
                  >
                    Local key: {e2eeDiag.localFingerprint} · Server key:{" "}
                    {e2eeDiag.serverFingerprint} (
                    {e2eeDiag.keysMatch ? "Match" : "Mismatch"})
                  </SairaText>
                </>
              )}
              {!!technicalError && (
                <SairaText style={[localStyles.detailsLine, { color: DANGER }]}>
                  {e2eeDiag?.lastErrorCode
                    ? `[${e2eeDiag.lastErrorCode}] `
                    : ""}
                  {technicalError}
                </SairaText>
              )}
            </View>
          )}
        </SettingsGroup>

        {isDevBuild && (
          <>
            <Gap size={20} />
            <SectionTitle title="E2EE Diagnostics (Dev)" icon="bug-outline" />
            <SettingsGroup compact>
              <Setting
                icon="hardware-chip-outline"
                label="Device ID"
                sub={e2eeDiag?.deviceId || "Loading..."}
              />
              <Setting
                icon="key-outline"
                label="Local key fingerprint"
                sub={e2eeDiag?.localFingerprint || "Unavailable"}
              />
              <Setting
                icon="cloud-outline"
                label="Server key fingerprint"
                sub={e2eeDiag?.serverFingerprint || "Not registered"}
                right={
                  e2eeDiag ? (
                    <SairaText
                      style={[
                        localStyles.activeText,
                        { color: e2eeDiag.keysMatch ? SUCCESS : WARN },
                      ]}
                    >
                      {e2eeDiag.keysMatch ? "Match" : "Mismatch"}
                    </SairaText>
                  ) : undefined
                }
              />
              <Setting
                icon="pulse-outline"
                label="Manager status"
                sub={`${e2eeDisplay.label}${e2eeDiag?.revoked ? " · REVOKED" : ""}${e2eeDiag?.lastError ? ` · ${e2eeDiag.lastError}` : ""}`}
                last
              />
            </SettingsGroup>
            <View style={localStyles.retryWrap}>
              <ActionButton
                label={resyncingKeys ? "Re-syncing keys..." : "Re-sync keys"}
                icon="sync-outline"
                loading={resyncingKeys}
                onPress={handleResyncKeys}
              />
            </View>
          </>
        )}

        <Gap size={20} />
        <SectionTitle title="Devices" icon="phone-portrait-outline" />
        <SettingsGroup compact>
          <NavRow
            icon="phone-portrait-outline"
            label="Active sessions"
            sub="Manage devices signed in right now"
            value={sessionCount === null ? undefined : String(sessionCount)}
            onPress={() => go("/settings/sessions")}
            last
          />
        </SettingsGroup>

        <Gap size={20} />
        <SectionTitle title="Danger zone" icon="trash-outline" />
        <SettingsGroup compact>
          <NavRow
            icon="trash-outline"
            label="Delete account"
            sub="Permanently erase everything"
            danger
            onPress={() => go("/settings/delete-account")}
            last
          />
        </SettingsGroup>
      </ScrollView>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  compactContent: { paddingTop: 12, paddingBottom: 28 },
  skeletonCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
  },
  skeletonText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    includeFontPadding: false,
  },
  retryWrap: {
    marginTop: 8,
  },
  activePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  activeText: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  e2eeFormWrap: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  detailsToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  detailsToggleText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    includeFontPadding: false,
  },
  detailsBody: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 6,
  },
  detailsLine: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 17,
    includeFontPadding: false,
  },
});
