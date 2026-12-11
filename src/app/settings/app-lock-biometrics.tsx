import React, { useCallback, useState } from "react";
import { BackHandler, ScrollView, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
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
  useFlash,
  useSettingsStyles,
} from "../../components/settings/settings";
import { usePalette } from "../../components/ui";
import { SairaText } from "../../components/ui/SairaText";
import { PrivacyFootnote } from "../../components/privacy/PrivacyFootnote";
import { BiometricSettingsSkeleton } from "../../components/privacy/PrivacySkeletons";
import { useAppLock } from "../../hooks/useAppLock";
import { getBottomContentPadding } from "../../theme/layout";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/typography";

export default function AppLockBiometricsScreen() {
  const router = useRouter();
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const {
    isReady,
    isConfigured,
    biometricsEnabled,
    biometricsSupported,
    biometricError,
    toggleBiometrics,
  } = useAppLock();

  const [toggling, setToggling] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [savedFlash, flashSaved] = useFlash(1800);

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/app-lock" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", handleBack);
      return () => sub.remove();
    }, [handleBack]),
  );

  const handleToggle = useCallback(
    async (next: boolean) => {
      if (toggling || !isConfigured || !biometricsSupported) return;
      setToggling(true);
      setLocalError(null);
      try {
        const result = await toggleBiometrics(next);
        if (result === false) {
          setLocalError(
            "Biometric verification was cancelled or failed. Your preference was not changed.",
          );
        } else {
          flashSaved();
        }
      } catch (err) {
        setLocalError(
          err instanceof Error
            ? err.message
            : "Could not update biometric preference.",
        );
      } finally {
        setToggling(false);
      }
    },
    [biometricsSupported, flashSaved, isConfigured, toggleBiometrics, toggling],
  );

  if (!isReady) {
    return <BiometricSettingsSkeleton />;
  }

  const hardwareColor = biometricsSupported ? SUCCESS : p.muted;

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        title="Biometric unlock"
        subtitle="Fingerprint & Face ID authentication"
        icon="finger-print-outline"
        onBack={handleBack}
        sairaOnly
        right={
          savedFlash ? (
            <HeaderPill
              icon="checkmark-circle"
              label="Saved"
              color={SUCCESS}
            />
          ) : undefined
        }
      />

      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {localError || biometricError ? (
          <>
            <Banner
              tone="warn"
              text={localError || biometricError || "Biometric check failed."}
              sairaOnly
            />
            <Gap size={16} />
          </>
        ) : null}

        {!isConfigured ? (
          <>
            <Banner
              tone="info"
              text="Create a 4-digit App Lock PIN before enabling biometric unlock."
              sairaOnly
            />
            <Gap size={12} />
            <SettingsGroup compact>
              <NavRow
                icon="key-outline"
                label="Create App Lock PIN"
                sub="Set up your fallback 4-digit PIN first"
                value="Setup"
                onPress={() =>
                  router.push("/settings/app-lock-pin?mode=SETUP" as never)
                }
                last
                sairaOnly
              />
            </SettingsGroup>
            <Gap size={20} />
          </>
        ) : null}

        <IntroCard
          icon="finger-print-outline"
          title="Fast hardware-backed unlock"
          text="Biometric authentication relies on your operating system keystore and falls back to your 4-digit PIN if cancelled or unavailable."
        />

        <Gap size={20} />

        <SectionTitle
          icon="shield-checkmark-outline"
          title="Biometric authentication"
          sairaOnly
        />
        <SettingsGroup compact>
          <ToggleRow
            icon="finger-print-outline"
            label="Unlock with biometrics"
            sub={
              biometricsSupported
                ? "Prompt for Face ID or fingerprint when App Lock engages"
                : "No enrolled biometric sensor detected on this device"
            }
            value={biometricsEnabled}
            onValueChange={(val) => void handleToggle(val)}
            disabled={!isConfigured || !biometricsSupported || toggling}
          />
          <Setting
            icon="hardware-chip-outline"
            label="Hardware status"
            sub={
              biometricsSupported
                ? "Biometric hardware and system credentials are ready"
                : "Enroll a fingerprint or face profile in device Settings to enable"
            }
            last
            sairaOnly
            right={
              <View
                style={[
                  localStyles.badge,
                  {
                    backgroundColor: alpha(
                      hardwareColor,
                      p.isDarkBg ? 0.18 : 0.12,
                    ),
                    borderColor: alpha(hardwareColor, 0.28),
                  },
                ]}
              >
                <SairaText
                  style={[localStyles.badgeText, { color: hardwareColor }]}
                >
                  {biometricsSupported ? "Available" : "Unavailable"}
                </SairaText>
              </View>
            }
          />
        </SettingsGroup>

        <PrivacyFootnote text="Enabling or disabling biometrics requires a real biometric prompt verification on supported devices." />
      </ScrollView>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  badge: {
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: {
    fontSize: 12,
    fontFamily: fonts.bold,
    fontWeight: "700",
  },
});
