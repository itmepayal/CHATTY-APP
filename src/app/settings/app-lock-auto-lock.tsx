import React, { useCallback, useState } from "react";
import { BackHandler, ScrollView } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Banner,
  Gap,
  HeaderPill,
  IntroCard,
  OptionRow,
  ScreenHeader,
  SectionTitle,
  SettingsGroup,
  SUCCESS,
  useFlash,
  useSettingsStyles,
} from "../../components/settings/settings";
import { usePalette } from "../../components/ui";
import { PrivacyFootnote } from "../../components/privacy/PrivacyFootnote";
import { AutoLockSkeleton } from "../../components/privacy/PrivacySkeletons";
import { APP_LOCK_TIMEOUT_OPTIONS } from "../../components/privacy/privacyConfig";
import { useAppLock } from "../../hooks/useAppLock";
import type { AppLockTimeout } from "../../lib/storage/appLockStorage";
import { getBottomContentPadding } from "../../theme/layout";

export default function AppLockAutoLockScreen() {
  const router = useRouter();
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const { isReady, isConfigured, autoLockDuration, updateTimeout } =
    useAppLock();

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const handleSelect = useCallback(
    async (value: AppLockTimeout) => {
      if (saving || value === autoLockDuration) return;
      setSaving(true);
      setError(null);
      try {
        await updateTimeout(value);
        flashSaved();
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Could not save auto-lock timer.",
        );
      } finally {
        setSaving(false);
      }
    },
    [autoLockDuration, flashSaved, saving, updateTimeout],
  );

  if (!isReady) {
    return <AutoLockSkeleton />;
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        title="Auto-lock"
        subtitle="Control background and inactivity lock delay"
        icon="timer-outline"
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
        {error ? (
          <>
            <Banner tone="danger" text={error} sairaOnly />
            <Gap size={16} />
          </>
        ) : !isConfigured ? (
          <>
            <Banner
              tone="info"
              text="Enable App Lock with a 4-digit PIN so auto-lock timers take effect."
              sairaOnly
            />
            <Gap size={16} />
          </>
        ) : null}

        <IntroCard
          icon="time-outline"
          title="Background lock timer"
          text="When Chatty moves into the background or restarts after this delay elapses, your PIN or biometric prompt will appear."
        />

        <Gap size={20} />

        <SectionTitle
          icon="timer-outline"
          title="Lock automatically"
          sairaOnly
        />
        <SettingsGroup compact>
          {APP_LOCK_TIMEOUT_OPTIONS.map((opt, idx) => (
            <OptionRow
              key={opt.value}
              icon={
                opt.value === "immediately" ? "flash-outline" : "time-outline"
              }
              label={opt.label}
              sub={opt.hint}
              selected={autoLockDuration === opt.value}
              disabled={saving}
              onPress={() => void handleSelect(opt.value)}
              last={idx === APP_LOCK_TIMEOUT_OPTIONS.length - 1}
            />
          ))}
        </SettingsGroup>

        <PrivacyFootnote text="Choosing Immediately provides the strongest protection on shared devices." />
      </ScrollView>
    </SafeAreaView>
  );
}
