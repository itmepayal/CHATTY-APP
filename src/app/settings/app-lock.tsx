import React, { useState } from "react";
import { StatusBar } from "expo-status-bar";
import {
  Gap,
  IntroCard,
  NavRow,
  OptionRow,
  Page,
  SectionTitle,
  SettingsGroup,
  ToggleRow,
} from "../../components/settings/settings";
import { usePalette } from "../../components/ui";
import { AppLockSetupModal, PinModalMode } from "../../components/security/AppLockSetupModal";
import { useAppLock } from "../../hooks/useAppLock";
import { useToast } from "../../hooks/useToast";
import { AppLockTimeout } from "../../lib/storage/appLockStorage";

const TIMEOUT_OPTIONS: { value: AppLockTimeout; label: string }[] = [
  { value: "immediately", label: "Immediately" },
  { value: "30s", label: "30 seconds" },
  { value: "1m", label: "1 minute" },
  { value: "5m", label: "5 minutes" },
  { value: "15m", label: "15 minutes" },
  { value: "1h", label: "1 hour" },
];

export default function AppLockSettings() {
  const p = usePalette();
  const {
    isConfigured,
    autoLockDuration,
    biometricsEnabled,
    biometricsSupported,
    updateTimeout,
    toggleBiometrics,
    lockNow,
  } = useAppLock();
  const toast = useToast();
  const [modalMode, setModalMode] = useState<PinModalMode | null>(null);
  const selectedTimeout = TIMEOUT_OPTIONS.find((option) => option.value === autoLockDuration);

  return (
    <>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <Page
        icon="lock-closed"
        title="App Lock & PIN"
        subtitle="Secure Chatty with a 4-digit device PIN"
      >
        <IntroCard
          icon={isConfigured ? "shield-checkmark" : "shield-outline"}
          title={isConfigured ? "App Lock is Active" : "App Lock is Disabled"}
          text={isConfigured
            ? `Chatty locks ${autoLockDuration === "immediately" ? "immediately" : `after ${autoLockDuration}`} when it goes into the background.`
            : "Protect your conversations with a PIN when you leave Chatty."}
          tone={isConfigured ? "success" : "primary"}
        />

        <Gap size={20} />
        <SectionTitle icon="keypad-outline" title="PIN & SECURITY" />
        <SettingsGroup>
          <ToggleRow
            icon="keypad-outline"
            label="App Lock"
            sub="Require a PIN to unlock Chatty on this device"
            value={isConfigured}
            last={!isConfigured}
            onValueChange={(enabled) => setModalMode(enabled ? "SETUP" : "DISABLE")}
          />
          {isConfigured && (
            <NavRow
              icon="create-outline"
              label="Change PIN"
              sub="Update your 4-digit device PIN"
              last
              onPress={() => setModalMode("CHANGE")}
            />
          )}
        </SettingsGroup>

        {biometricsSupported && isConfigured && (
          <>
            <Gap size={20} />
            <SectionTitle icon="finger-print-outline" title="BIOMETRIC UNLOCK" />
            <SettingsGroup>
              <ToggleRow
                icon="finger-print-outline"
                label="Unlock with Biometrics"
                sub="Use the biometric authentication supported by this device"
                value={biometricsEnabled}
                onValueChange={async (enabled) => {
                  const ok = await toggleBiometrics(enabled);
                  if (ok) {
                    toast.success(enabled ? "Biometric unlock enabled" : "Biometric unlock disabled");
                  } else {
                    toast.warning("Biometric authentication could not be verified");
                  }
                }}
              />
            </SettingsGroup>
          </>
        )}

        {isConfigured && (
          <>
            <Gap size={20} />
            <SectionTitle
              icon="time-outline"
              title="AUTO-LOCK"
              hint={selectedTimeout?.label}
            />
            <SettingsGroup>
              {TIMEOUT_OPTIONS.map((option, index) => (
                <OptionRow
                  key={option.value}
                  label={option.label}
                  selected={autoLockDuration === option.value}
                  last={index === TIMEOUT_OPTIONS.length - 1}
                  onPress={async () => {
                    const ok = await updateTimeout(option.value);
                    if (ok) toast.success(`Auto-lock set to ${option.label.toLowerCase()}`);
                  }}
                />
              ))}
            </SettingsGroup>

            <Gap size={20} />
            <SectionTitle icon="shield-checkmark-outline" title="QUICK ACTION" />
            <SettingsGroup>
              <NavRow
                icon="lock-closed-outline"
                label="Lock Now"
                sub="Lock Chatty immediately and require your PIN"
                last
                onPress={() => lockNow()}
              />
            </SettingsGroup>
          </>
        )}
      </Page>

      <AppLockSetupModal
        mode={modalMode}
        onClose={() => setModalMode(null)}
        onSuccess={(message) => {
          setModalMode(null);
          toast.success(message);
        }}
      />
    </>
  );
}
