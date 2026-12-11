import React, { useCallback, useRef, useState } from "react";
import {
  BackHandler,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  IntroCard,
  NavRow,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  SUCCESS,
  ToggleRow,
  useSettingsStyles,
} from "../../components/settings/settings";
import { usePalette } from "../../components/ui";
import { SairaText } from "../../components/ui/SairaText";
import { AppLockRecoveryModal } from "../../components/security/AppLockRecoveryModal";
import { AppLockSkeleton } from "../../components/security/AppLockSkeleton";
import { PrivacyFootnote } from "../../components/privacy/PrivacyFootnote";
import { APP_LOCK_TIMEOUT_LABELS } from "../../components/privacy/privacyConfig";
import { useAppLock } from "../../hooks/useAppLock";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import { getBottomContentPadding } from "../../theme/layout";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/typography";

function StatusBadge({
  label,
  active,
  muted = false,
}: {
  label: string;
  active: boolean;
  muted?: boolean;
}) {
  const p = usePalette();
  const color = muted ? p.muted : active ? SUCCESS : p.muted;
  const bg = muted
    ? alpha(p.muted, p.isDarkBg ? 0.16 : 0.1)
    : active
      ? alpha(SUCCESS, p.isDarkBg ? 0.2 : 0.12)
      : alpha(p.muted, p.isDarkBg ? 0.16 : 0.1);
  return (
    <View
      style={[
        localStyles.statusPill,
        { backgroundColor: bg, borderColor: alpha(color, 0.28) },
      ]}
    >
      <SairaText style={[localStyles.statusText, { color }]}>
        {label}
      </SairaText>
    </View>
  );
}

export default function AppLockScreenPage() {
  const router = useRouter();
  const params = useLocalSearchParams<{ statusMessage?: string }>();
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const {
    isReady,
    isConfigured,
    autoLockDuration,
    biometricsEnabled,
    biometricsSupported,
    biometricError,
    lockNow,
    recoverWithPassword,
  } = useAppLock();
  const {
    loading: privacyLoading,
    refreshing: privacyRefreshing,
    isLoaded: privacyLoaded,
    error: privacyError,
  } = usePrivacyStore();

  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const navBusyRef = useRef(false);

  const rawParamNotice = Array.isArray(params.statusMessage)
    ? params.statusMessage[0]
    : params.statusMessage;
  const displayFeedback = feedback || rawParamNotice || null;
  const initialLoading = !isReady || (privacyLoading && !privacyLoaded);

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/privacy" as never);
    }
    return true;
  }, [router]);

  const pushRoute = useCallback(
    (href: string) => {
      if (navBusyRef.current) return;
      navBusyRef.current = true;
      router.push(href as never);
      setTimeout(() => {
        navBusyRef.current = false;
      }, 450);
    },
    [router],
  );

  useFocusEffect(
    useCallback(() => {
      void privacyStore.fetchPrivacy({ refresh: false });
      const sub = BackHandler.addEventListener("hardwareBackPress", handleBack);
      return () => sub.remove();
    }, [handleBack]),
  );

  const handleRefresh = useCallback(() => {
    void privacyStore.fetchPrivacy({ refresh: true });
  }, []);

  const handleLockNow = useCallback(() => {
    setFeedback(null);
    void lockNow();
  }, [lockNow]);

  const handleRecoverSubmit = useCallback(
    async (password: string) => {
      const ok = await recoverWithPassword(password);
      if (ok) {
        setFeedback("App Lock PIN was cleared using your account password.");
      }
      return ok;
    },
    [recoverWithPassword],
  );

  if (initialLoading) {
    return <AppLockSkeleton />;
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        title="App Lock & PIN"
        subtitle="Device passcode, biometrics & auto-lock"
        icon="lock-closed-outline"
        onBack={handleBack}
        sairaOnly
        right={
          <HeaderPill
            icon={isConfigured ? "shield-checkmark-outline" : "lock-open-outline"}
            label={isConfigured ? "Lock now" : "Set PIN"}
            onPress={
              isConfigured
                ? handleLockNow
                : () => pushRoute("/settings/app-lock-pin?mode=SETUP")
            }
          />
        }
      />

      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={privacyRefreshing}
            onRefresh={handleRefresh}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {privacyError ? (
          <>
            <Banner
              tone={privacyLoaded ? "warn" : "danger"}
              text={privacyError}
              sairaOnly
            />
            {!privacyLoaded ? (
              <View style={localStyles.retryWrap}>
                <ActionButton
                  label="Retry"
                  icon="refresh-outline"
                  variant="ghost"
                  onPress={handleRefresh}
                />
              </View>
            ) : null}
            <Gap size={16} />
          </>
        ) : null}

        {biometricError ? (
          <>
            <Banner tone="warn" text={biometricError} sairaOnly />
            <Gap size={16} />
          </>
        ) : displayFeedback ? (
          <>
            <Banner tone="success" text={displayFeedback} sairaOnly />
            <Gap size={16} />
          </>
        ) : null}

        <IntroCard
          icon={isConfigured ? "shield-checkmark-outline" : "lock-closed-outline"}
          title={
            isConfigured
              ? "App Lock is active on this device"
              : "Protect Chatty with a device PIN"
          }
          text={
            isConfigured
              ? "Your 4-digit PIN is hashed and verified in secure hardware-backed storage before unlocking messages."
              : "Set a 4-digit PIN so nobody else using your phone can open your chats without verification."
          }
        />

        <Gap size={20} />

        <SectionTitle
          icon="pulse-outline"
          title="Protection status"
          sairaOnly
        />
        <SettingsGroup compact>
          <Setting
            icon="shield-outline"
            label="App Lock protection"
            sub="Requires PIN or biometric unlock when returning to Chatty"
            sairaOnly
            right={
              <StatusBadge
                label={isConfigured ? "Active" : "Off"}
                active={isConfigured}
              />
            }
          />
          <Setting
            icon="key-outline"
            label="Security PIN"
            sub="Stored hashed in SecureStore with fail-closed verification"
            sairaOnly
            right={
              <StatusBadge
                label={isConfigured ? "Configured" : "Not set"}
                active={isConfigured}
              />
            }
          />
          <Setting
            icon="finger-print-outline"
            label="Biometric sensor"
            sub={
              biometricsSupported
                ? "Supported on this device"
                : "No enrolled biometrics available"
            }
            last
            sairaOnly
            right={
              <StatusBadge
                label={
                  !biometricsSupported
                    ? "Unavailable"
                    : biometricsEnabled
                      ? "Enabled"
                      : "Off"
                }
                active={biometricsSupported && biometricsEnabled}
                muted={!biometricsSupported}
              />
            }
          />
        </SettingsGroup>

        <Gap size={20} />

        <SectionTitle icon="key-outline" title="PIN & security" sairaOnly />
        <SettingsGroup compact>
          <ToggleRow
            icon="lock-closed-outline"
            label="Enable App Lock"
            sub={
              isConfigured
                ? "Verify your current PIN before disabling protection"
                : "Create a 4-digit PIN to secure Chatty"
            }
            value={isConfigured}
            onValueChange={(next) =>
              pushRoute(
                next
                  ? "/settings/app-lock-pin?mode=SETUP"
                  : "/settings/app-lock-pin?mode=DISABLE",
              )
            }
            last={!isConfigured}
          />
          {isConfigured ? (
            <>
              <NavRow
                icon="create-outline"
                label="Change PIN"
                sub="Verify current PIN and set a new 4-digit code"
                value="Update"
                onPress={() => pushRoute("/settings/app-lock-pin?mode=CHANGE")}
                sairaOnly
              />
              <NavRow
                icon="help-buoy-outline"
                label="Reset PIN with password"
                sub="Recover access using your Chatty account password"
                onPress={() => setRecoveryOpen(true)}
                last
                sairaOnly
              />
            </>
          ) : null}
        </SettingsGroup>

        {isConfigured ? (
          <>
            <Gap size={20} />

            <SectionTitle
              icon="options-outline"
              title="Unlock & timing"
              sairaOnly
            />
            <SettingsGroup compact>
              <NavRow
                icon="finger-print-outline"
                label="Biometric authentication"
                sub="Configure Face ID or fingerprint unlock fallback"
                value={
                  !biometricsSupported
                    ? "Unavailable"
                    : biometricsEnabled
                      ? "On"
                      : "Off"
                }
                onPress={() => pushRoute("/settings/app-lock-biometrics")}
                sairaOnly
              />
              <NavRow
                icon="timer-outline"
                label="Auto-lock preferences"
                sub="Decide how quickly Chatty locks when backgrounded"
                value={
                  APP_LOCK_TIMEOUT_LABELS[autoLockDuration] ?? "Immediately"
                }
                onPress={() => pushRoute("/settings/app-lock-auto-lock")}
                last
                sairaOnly
              />
            </SettingsGroup>

            <Gap size={20} />

            <SectionTitle
              icon="flash-outline"
              title="Quick action"
              sairaOnly
            />
            <SettingsGroup compact>
              <NavRow
                icon="lock-closed-outline"
                label="Lock Chatty now"
                sub="Immediately engage the PIN and biometric lock screen"
                value="Lock"
                onPress={handleLockNow}
                last
                sairaOnly
              />
            </SettingsGroup>
          </>
        ) : null}

        <PrivacyFootnote text="App Lock PINs never leave encrypted local storage in plaintext and lock automatically across app background transitions." />
      </ScrollView>

      <AppLockRecoveryModal
        visible={recoveryOpen}
        onClose={() => setRecoveryOpen(false)}
        onSubmit={handleRecoverSubmit}
      />
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  retryWrap: {
    marginTop: 10,
  },
  statusPill: {
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  statusText: {
    fontSize: 12,
    fontFamily: fonts.bold,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
});
