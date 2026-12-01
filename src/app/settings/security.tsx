import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { Text, fonts, usePalette } from "../../components/ui";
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
  WARN,
} from "../../components/settings/settings";
import { alpha } from "../../theme/theme";
import { authApi, apiErrorMessage } from "../../lib/api/auth.api";
import {
  twoFactorStore,
  useTwoFactorState,
} from "../../lib/security/twoFactorStore";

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
    } catch {
      // Errors surface via twoFactorStore.statusError
    }
  }, []);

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
        contentContainerStyle={s.content}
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
            <Text style={[localStyles.skeletonText, { color: p.muted }]}>
              Checking two-factor protection status...
            </Text>
          </View>
        ) : twoFA !== null ? (
          <IntroCard
            icon={twoFA ? "shield-checkmark" : "shield-half-outline"}
            tone={twoFA ? "success" : "warn"}
            title={twoFA ? "Your account is protected" : "Action needed"}
            text={
              twoFA
                ? "Two-factor authentication is active on this account."
                : "Turn on two-factor authentication using an authenticator app to secure your account."
            }
          />
        ) : null}

        {!!statusErr && (
          <>
            <Gap />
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
            <Gap />
            <Banner tone="danger" text={alertErr} />
          </>
        )}

        <Gap />
        <SectionTitle title="Sign-in" icon="key-outline" />
        <SettingsGroup>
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

        <Gap />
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
        <SettingsGroup>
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
                    <Text style={[localStyles.activeText, { color: SUCCESS }]}>
                      Active
                    </Text>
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

        <Gap />
        <SectionTitle title="Devices" icon="phone-portrait-outline" />
        <SettingsGroup>
          <NavRow
            icon="phone-portrait-outline"
            label="Active sessions"
            sub="Manage devices signed in right now"
            value={sessionCount === null ? undefined : String(sessionCount)}
            onPress={() => go("/settings/sessions")}
            last
          />
        </SettingsGroup>

        <Gap />
        <SectionTitle
          title="Danger zone"
          icon="trash-outline"
        />
        <SettingsGroup>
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
  skeletonCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 16,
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
    borderRadius: 999,
  },
  activeText: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
});
