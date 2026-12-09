import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { usePalette, fonts, secondaryFonts } from "../../components/ui";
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
  renameDeviceApi,
  revokeDeviceApi,
  type DeviceRecord,
} from "../../lib/e2ee/e2ee.api";
import {
  b64ToBytes,
  bytesToUtf8,
  formatShortFingerprint,
  publicKeysMatch,
} from "../../lib/e2ee/e2eeCrypto";
import { clearDeviceCache, getDeviceId } from "../../lib/e2ee/e2eeDevice";
import {
  E2EE_STATUS,
  SECURE_STORAGE_UNAVAILABLE_CODE,
  SECURE_STORAGE_UNAVAILABLE_UI_MSG,
  getE2EEStatusDisplay,
  mobileE2EEManager,
} from "../../lib/e2ee/e2eeManager";
import { messagesStore } from "../../lib/messages/messagesStore";
import {
  getCryptoDiagnostics,
  isInsecureDevFallbackActive,
  type CryptoDiagnostics,
} from "../../lib/polyfills/crypto";
import { notificationSocket } from "../../lib/realtime/notificationSocket";
import { tokenStorage } from "../../lib/storage/tokenStorage";

function StatusIndicator({
  icon,
  color,
  label,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  color: string;
  label: string;
}) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{
        width: 28,
        height: 28,
        borderRadius: RADIUS.full,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: alpha(color, 0.12),
      }}
    >
      <Ionicons name={icon} size={16} color={color} />
    </View>
  );
}

export default function Security() {
  const { width: windowWidth } = useWindowDimensions();
  const stackTrustedDeviceActions = windowWidth < 360;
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
  const [cryptoDiag, setCryptoDiag] = useState<CryptoDiagnostics>(() =>
    getCryptoDiagnostics(),
  );
  const [e2eeDiag, setE2eeDiag] = useState<{
    deviceId: string;
    localFingerprint: string | null;
    localUnavailableReason: string | null;
    serverFingerprint: string | null;
    serverKeyStatusLabel: string;
    serverChecked: boolean;
    keysMatch: boolean;
    revoked: boolean;
    lifecycleState: string;
    cryptoProviderLabel: string;
    secureStorageLabel: string;
    localKeyLabel: string;
    overallLabel: string;
    lastError: string | null;
    lastErrorCode: string | null;
  } | null>(null);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [retryingInit, setRetryingInit] = useState(false);
  const [resyncingKeys, setResyncingKeys] = useState(false);
  const [e2eeFeedback, setE2eeFeedback] = useState<string | undefined>();
  const [e2eeError, setE2eeError] = useState<string | undefined>();
  const [recoveryInput, setRecoveryInput] = useState("");
  const [e2eeBusy, setE2eeBusy] = useState(false);
  const [registeredDevices, setRegisteredDevices] = useState<DeviceRecord[]>([]);
  const [renamingDeviceId, setRenamingDeviceId] = useState<string | null>(null);
  const [renameDeviceInput, setRenameDeviceInput] = useState("");
  const [deviceActionBusyId, setDeviceActionBusyId] = useState<string | null>(null);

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
    const latestCryptoDiag = getCryptoDiagnostics();
    setCryptoDiag(latestCryptoDiag);

    try {
      const devId = await getDeviceId();
      let devicesFetchErr: string | null = null;
      let userPubFetchErr: string | null = null;
      const [devices, userPub] = await Promise.all([
        getRegisteredDevicesApi().catch((err: unknown) => {
          devicesFetchErr = apiErrorMessage(err, "Device check failed");
          return null;
        }),
        uid
          ? getUserPublicKeyApi(uid).catch((err: unknown) => {
              userPubFetchErr = apiErrorMessage(err, "Public key check failed");
              return null;
            })
          : Promise.resolve(null),
      ]);
      const serverDev = Array.isArray(devices)
        ? devices.find((d) => d.deviceId === devId)
        : undefined;
      const serverPubJwk = serverDev?.publicKey || userPub?.publicKey || null;
      const localPubJwk = mobileE2EEManager.me?.publicJwk || null;
      const localFp = formatShortFingerprint(localPubJwk) || null;
      const serverFp = formatShortFingerprint(serverPubJwk) || null;
      const keysMatch = Boolean(
        localPubJwk && serverPubJwk && publicKeysMatch(localPubJwk, serverPubJwk),
      );
      const serverCheckFailed =
        mobileE2EEManager.serverKeyState === "verification_failed" ||
        Boolean(devicesFetchErr && userPubFetchErr) ||
        Boolean(localPubJwk && serverPubJwk && !keysMatch);
      const serverChecked =
        Boolean(serverPubJwk) ||
        mobileE2EEManager.serverKeyState === "registered" ||
        mobileE2EEManager.serverKeyState === "not_registered" ||
        (!devicesFetchErr && !userPubFetchErr && Boolean(uid));

      const cryptoProviderLabel = latestCryptoDiag.available
        ? "Available"
        : latestCryptoDiag.nativeModuleMissing ||
            mobileE2EEManager.cryptoProviderState === "unavailable"
          ? "Unavailable"
          : "Initialization failed";

      const secureStorageLabel =
        mobileE2EEManager.secureStorageState === "available"
          ? "Available"
          : mobileE2EEManager.secureStorageState === "verification_failed"
            ? "Verification failed"
            : "Unavailable";

      const localKeyLabel =
        mobileE2EEManager.localKeyState === "generated"
          ? "Generated"
          : mobileE2EEManager.localKeyState === "restored"
            ? "Restored"
            : mobileE2EEManager.localKeyState === "invalid"
              ? "Invalid"
              : "Missing";

      const localUnavailableReason = localFp
        ? null
        : mobileE2EEManager.cryptoProviderState !== "available"
          ? "crypto provider unavailable"
          : mobileE2EEManager.secureStorageState === "unavailable"
            ? "secure storage unavailable"
            : mobileE2EEManager.localKeyState === "invalid"
              ? "stored key invalid"
              : mobileE2EEManager.status === E2EE_STATUS.RESTORE_REQUIRED
                ? "restore or device link needed"
                : "key not generated";

      const serverKeyStatusLabel = !serverChecked
        ? "Checking..."
        : serverCheckFailed
          ? "Verification failed"
          : serverFp
            ? `Registered (${serverFp})`
            : "Not registered";

      const overallLabel =
        mobileE2EEManager.status === E2EE_STATUS.READY
          ? "Ready"
          : mobileE2EEManager.status === E2EE_STATUS.ERROR ||
              mobileE2EEManager.status === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE ||
              mobileE2EEManager.status === E2EE_STATUS.RESTORE_REQUIRED
            ? "Error"
            : "Initializing";

      if (!mountedRef.current) return;
      setRegisteredDevices(Array.isArray(devices) ? devices : []);
      setE2eeDiag({
        deviceId: devId,
        localFingerprint: localFp,
        localUnavailableReason,
        serverFingerprint: serverFp,
        serverKeyStatusLabel,
        serverChecked,
        keysMatch,
        revoked: Boolean(
          mobileE2EEManager.isDeviceRevoked || serverDev?.isRevoked,
        ),
        lifecycleState: mobileE2EEManager.lifecycleState,
        cryptoProviderLabel,
        secureStorageLabel,
        localKeyLabel,
        overallLabel,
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

  const handleRenameDevice = async (deviceId: string) => {
    const cleanName = renameDeviceInput.trim();
    if (!cleanName || deviceActionBusyId) return;
    setDeviceActionBusyId(deviceId);
    setE2eeError(undefined);
    setE2eeFeedback(undefined);
    try {
      await renameDeviceApi(deviceId, cleanName);
      clearDeviceCache();
      setRenamingDeviceId(null);
      setRenameDeviceInput("");
      setE2eeFeedback(`Device renamed to "${cleanName}".`);
      await loadE2eeDiagnostics();
    } catch (e: unknown) {
      setE2eeError(apiErrorMessage(e, "Failed to rename device."));
    } finally {
      if (mountedRef.current) setDeviceActionBusyId(null);
    }
  };

  const handleRevokeTrustedDevice = async (deviceId: string) => {
    if (deviceActionBusyId || deviceId === e2eeDiag?.deviceId) return;
    setDeviceActionBusyId(deviceId);
    setE2eeError(undefined);
    setE2eeFeedback(undefined);
    try {
      await revokeDeviceApi(deviceId);
      clearDeviceCache();
      setE2eeFeedback("Device access revoked. Future encrypted messages exclude it.");
      await loadE2eeDiagnostics();
    } catch (e: unknown) {
      setE2eeError(apiErrorMessage(e, "Failed to revoke device."));
    } finally {
      if (mountedRef.current) setDeviceActionBusyId(null);
    }
  };

  const e2eeDisplay = getE2EEStatusDisplay(e2eeStatus);
  const cryptoFallbackActive = isInsecureDevFallbackActive();
  const isMissingSecureCrypto =
    (e2eeStatus === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE &&
      (cryptoDiag.nativeModuleMissing || !cryptoDiag.available || cryptoFallbackActive)) ||
    (e2eeStatus !== E2EE_STATUS.READY && cryptoFallbackActive);
  const isSecureStorageUnavailable =
    mobileE2EEManager.lastErrorCode === SECURE_STORAGE_UNAVAILABLE_CODE ||
    e2eeDiag?.lastErrorCode === SECURE_STORAGE_UNAVAILABLE_CODE;
  const e2eeToneColor =
    e2eeDisplay.tone === "success"
      ? SUCCESS
      : e2eeDisplay.tone === "warn"
        ? WARN
        : e2eeDisplay.tone === "danger"
          ? DANGER
          : p.muted;
  const technicalError =
    e2eeError ||
    mobileE2EEManager.lastError ||
    e2eeDiag?.lastError ||
    cryptoDiag.failureReason ||
    null;

  const twoFactorStatusLabel =
    twoFA === true
      ? "Two-factor protection is enabled"
      : twoFA === false
        ? "Recommended"
        : loadingStatus
          ? "Checking two-factor status"
          : "Two-factor status unavailable";
  const twoFactorStatusIcon =
    twoFA === true
      ? "checkmark-circle"
      : twoFA === false
        ? "alert-circle"
        : "time-outline";
  const twoFactorStatusColor =
    twoFA === true ? p.online : twoFA === false ? WARN : p.muted;
  const e2eeStatusIcon =
    e2eeStatus === E2EE_STATUS.READY
      ? "shield-checkmark"
      : e2eeToneColor === DANGER
        ? "alert-circle"
        : e2eeToneColor === WARN
          ? "shield-outline"
          : "time-outline";
  const e2eeStatusColor =
    e2eeStatus === E2EE_STATUS.READY ? p.online : e2eeToneColor;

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
              <StatusIndicator
                icon={twoFactorStatusIcon}
                color={twoFactorStatusColor}
                label={twoFactorStatusLabel}
              />
            }
          />
          <Setting
            icon="lock-closed-outline"
            label="Encrypted messaging"
            sub="End-to-end encryption on this device"
            right={
              <StatusIndicator
                icon={e2eeStatusIcon}
                color={e2eeStatusColor}
                label={e2eeDisplay.label}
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
              text="Secure cryptography is unavailable in this app build. Install a compatible development build."
            />
            <Gap size={20} />
          </>
        )}
        {!isMissingSecureCrypto && isSecureStorageUnavailable && (
          <>
            <Banner
              tone="danger"
              text={SECURE_STORAGE_UNAVAILABLE_UI_MSG}
            />
            <Gap size={20} />
          </>
        )}
        {!!e2eeError && !isMissingSecureCrypto && !isSecureStorageUnavailable && (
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
                ? "Secure cryptography is unavailable in this app build. Install a compatible development build."
                : isSecureStorageUnavailable
                  ? SECURE_STORAGE_UNAVAILABLE_UI_MSG
                  : e2eeStatus === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE
                    ? technicalError || "Cryptographic self-test failed on this device"
                    : e2eeStatus === E2EE_STATUS.READY
                      ? e2eeDiag?.keysMatch
                        ? "Verified · Device keys are active and synced"
                        : "Device keys active (verifying server sync)"
                      : e2eeStatus === E2EE_STATUS.RESTORE_REQUIRED
                        ? "Link from another device or enter your recovery key"
                        : e2eeStatus === E2EE_STATUS.ERROR
                          ? technicalError || "Encryption encountered an error on this device"
                          : "Initializing encryption on this device"
            }
            right={
              <StatusIndicator
                icon={e2eeStatusIcon}
                color={e2eeStatusColor}
                label={e2eeDisplay.label}
              />
            }
          />
          {e2eeStatus === E2EE_STATUS.READY && !!e2eeDiag && (
            <>
              <Setting
                icon="key-outline"
                label="Local key fingerprint"
                sub={
                  e2eeDiag.localFingerprint ||
                  `Unavailable (${e2eeDiag.localUnavailableReason || "unknown"})`
                }
              />
              <Setting
                icon="cloud-done-outline"
                label="Server key"
                sub={e2eeDiag.serverKeyStatusLabel}
              />
              <Setting
                icon="hardware-chip-outline"
                label="Device ID"
                sub={e2eeDiag.deviceId}
              />
            </>
          )}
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
              <NavRow
                icon="phone-portrait-outline"
                label="Trusted devices"
                sub="View and manage approved phones and browsers"
                onPress={() => go("/settings/trusted-devices")}
              />
              {e2eeStatus === E2EE_STATUS.RESTORE_REQUIRED ? (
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
                    label="Use saved backup phrase"
                    placeholder="Enter backup phrase"
                    value={recoveryInput}
                    onChangeText={setRecoveryInput}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <ActionButton
                    label="Restore access"
                    icon="key-outline"
                    variant="ghost"
                    disabled={!recoveryInput.trim() || e2eeBusy}
                    loading={e2eeBusy}
                    onPress={handleRestoreFromRecovery}
                  />
                </View>
              ) : null}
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
                Overall E2EE: {e2eeDiag?.overallLabel || e2eeDisplay.label} ({e2eeStatus} / {e2eeDiag?.lifecycleState || mobileE2EEManager.lifecycleState})
              </SairaText>
              <SairaText style={[localStyles.detailsLine, { color: p.muted }]}>
                Crypto provider: {e2eeDiag?.cryptoProviderLabel || (cryptoDiag.available ? "Available" : cryptoDiag.nativeModuleMissing ? "Unavailable" : "Initialization failed")} ({cryptoDiag.csprngSource} · {cryptoDiag.runtimeEnvironment})
                {cryptoDiag.nativeModuleMissing ? " · native ExpoCrypto missing" : ""}
              </SairaText>
              <SairaText style={[localStyles.detailsLine, { color: p.muted }]}>
                Secure storage: {e2eeDiag?.secureStorageLabel || "Unavailable"} · Local key: {e2eeDiag?.localKeyLabel || "Missing"}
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
                    Local fingerprint:{" "}
                    {e2eeDiag.localFingerprint ||
                      `Unavailable (${e2eeDiag.localUnavailableReason || "uninitialized"})`}{" "}
                    · Server key: {e2eeDiag.serverKeyStatusLabel} (
                    {e2eeDiag.keysMatch ? "Match" : e2eeDiag.serverChecked ? "Mismatch" : "Pending"})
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
                icon="shield-outline"
                label="Crypto provider"
                sub={
                  e2eeDiag?.cryptoProviderLabel ||
                  (cryptoDiag.available
                    ? "Available"
                    : cryptoDiag.nativeModuleMissing
                      ? "Unavailable"
                      : "Initialization failed")
                }
              />
              <Setting
                icon="lock-closed-outline"
                label="Secure storage"
                sub={e2eeDiag?.secureStorageLabel || "Unavailable"}
              />
              <Setting
                icon="key-outline"
                label="Local key"
                sub={e2eeDiag?.localKeyLabel || "Missing"}
              />
              <Setting
                icon="finger-print-outline"
                label="Local key fingerprint"
                sub={
                  e2eeDiag?.localFingerprint ||
                  `Unavailable (${e2eeDiag?.localUnavailableReason || "initializing"})`
                }
              />
              <Setting
                icon="cloud-outline"
                label="Server key fingerprint"
                sub={e2eeDiag?.serverKeyStatusLabel || "Checking..."}
                right={
                  e2eeDiag ? (
                    <StatusIndicator
                      icon={
                        e2eeDiag.keysMatch
                          ? "checkmark-circle"
                          : "alert-circle"
                      }
                      color={e2eeDiag.keysMatch ? p.online : WARN}
                      label={
                        e2eeDiag.keysMatch
                          ? "Fingerprints match"
                          : "Fingerprints do not match"
                      }
                    />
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
        <SectionTitle
          title="Trusted encryption devices"
          icon="hardware-chip-outline"
          hint={
            registeredDevices.length > 0
              ? `${registeredDevices.length} active`
              : undefined
          }
        />
        <SettingsGroup compact>
          {registeredDevices.length === 0 ? (
            <Setting
              icon="phone-portrait-outline"
              label="No registered devices loaded"
              sub="Device registry refreshes automatically when encryption is active."
              last
            />
          ) : (
            registeredDevices.map((dev, index) => {
              const isCurrent = dev.deviceId === e2eeDiag?.deviceId;
              const isLast = index === registeredDevices.length - 1;
              const isEditing = renamingDeviceId === dev.deviceId;
              const isBusy = deviceActionBusyId === dev.deviceId;
              const lastActiveLabel = isCurrent
                ? "Active now"
                : dev.lastActiveAt
                  ? `Active ${new Date(dev.lastActiveAt).toLocaleDateString()}`
                  : "Previously active";
              const platformLabel = dev.platform
                ? String(dev.platform).toUpperCase()
                : "UNKNOWN";
              const subText = `${platformLabel} · ${dev.isRevoked ? "Revoked" : "Verified"} · ${lastActiveLabel}`;
              return (
                <View key={dev.deviceId}>
                  <Setting
                    icon={
                      dev.platform === "web"
                        ? "globe-outline"
                        : "phone-portrait-outline"
                    }
                    label={
                      isCurrent
                        ? `${dev.deviceName || "This Device"} (Current)`
                        : dev.deviceName || dev.deviceId
                    }
                    sub={subText}
                    right={
                      <HeaderPill
                        icon={
                          dev.isRevoked
                            ? "close-circle-outline"
                            : "checkmark-circle-outline"
                        }
                        label={dev.isRevoked ? "Revoked" : "Trusted"}
                        color={dev.isRevoked ? DANGER : SUCCESS}
                      />
                    }
                    last={isLast || !dev.isRevoked}
                  />
                  {!dev.isRevoked && (
                    <View
                      style={[
                        localStyles.e2eeFormWrap,
                        !isLast && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: p.line,
                        },
                      ]}
                    >
                      {isEditing ? (
                        <View style={{ gap: 8 }}>
                          <Field
                            label="Device name"
                            placeholder="Enter device display name"
                            value={renameDeviceInput}
                            onChangeText={setRenameDeviceInput}
                          />
                          <View style={{ flexDirection: "row", gap: 8 }}>
                            <View style={{ flex: 1 }}>
                              <ActionButton
                                label="Save name"
                                icon="checkmark-outline"
                                loading={isBusy}
                                disabled={!renameDeviceInput.trim() || isBusy}
                                onPress={() => handleRenameDevice(dev.deviceId)}
                              />
                            </View>
                            <View style={{ flex: 1 }}>
                              <ActionButton
                                label="Cancel"
                                icon="close-outline"
                                variant="ghost"
                                onPress={() => {
                                  setRenamingDeviceId(null);
                                  setRenameDeviceInput("");
                                }}
                              />
                            </View>
                          </View>
                        </View>
                      ) : (
                        <View
                          style={[
                            localStyles.trustedDeviceActionRow,
                            stackTrustedDeviceActions &&
                              localStyles.trustedDeviceActionColumn,
                          ]}
                        >
                          <View
                            style={
                              stackTrustedDeviceActions
                                ? localStyles.trustedDeviceActionFullWidth
                                : localStyles.trustedDeviceActionColumnItem
                            }
                          >
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ disabled: isBusy }}
                              disabled={isBusy}
                              onPress={() => {
                                setRenamingDeviceId(dev.deviceId);
                                setRenameDeviceInput(dev.deviceName || "");
                              }}
                              style={({ pressed }) => [
                                localStyles.trustedDeviceAction,
                                {
                                  backgroundColor: p.surface,
                                  borderColor: p.line,
                                  opacity: isBusy ? 0.5 : pressed ? 0.78 : 1,
                                },
                              ]}
                            >
                              <Ionicons
                                name="create-outline"
                                size={16}
                                color={p.text}
                              />
                              <SairaText
                                style={[
                                  localStyles.trustedDeviceActionLabel,
                                  { color: p.text },
                                ]}
                              >
                                Rename
                              </SairaText>
                            </Pressable>
                          </View>
                          {!isCurrent && (
                            <View
                              style={
                                stackTrustedDeviceActions
                                  ? localStyles.trustedDeviceActionFullWidth
                                  : localStyles.trustedDeviceActionColumnItem
                              }
                            >
                              <Pressable
                                accessibilityRole="button"
                                accessibilityState={{ disabled: isBusy, busy: isBusy }}
                                disabled={isBusy}
                                onPress={() => handleRevokeTrustedDevice(dev.deviceId)}
                                style={({ pressed }) => [
                                  localStyles.trustedDeviceAction,
                                  {
                                    backgroundColor: DANGER,
                                    borderColor: DANGER,
                                    opacity: isBusy ? 0.7 : pressed ? 0.86 : 1,
                                  },
                                ]}
                              >
                                {isBusy ? (
                                  <ActivityIndicator
                                    size="small"
                                    color={p.onDanger}
                                  />
                                ) : (
                                  <Ionicons
                                    name="trash-outline"
                                    size={16}
                                    color={p.onDanger}
                                  />
                                )}
                                <SairaText
                                  style={[
                                    localStyles.trustedDeviceActionLabel,
                                    { color: p.onDanger },
                                  ]}
                                >
                                  Revoke
                                </SairaText>
                              </Pressable>
                            </View>
                          )}
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })
          )}
        </SettingsGroup>

        <Gap size={20} />
        <SectionTitle title="Devices" icon="phone-portrait-outline" />
        <SettingsGroup compact>
          <NavRow
            icon="shield-checkmark-outline"
            label="Trusted devices"
            sub="View and manage approved phones and browsers"
            value={
              registeredDevices.length > 0
                ? String(registeredDevices.length)
                : undefined
            }
            onPress={() => go("/settings/trusted-devices")}
          />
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
  trustedDeviceActionRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "stretch",
  },
  trustedDeviceActionColumn: {
    flexDirection: "column",
  },
  trustedDeviceActionColumnItem: {
    flex: 1,
  },
  trustedDeviceActionFullWidth: {
    width: "100%",
  },
  trustedDeviceAction: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  trustedDeviceActionLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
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
