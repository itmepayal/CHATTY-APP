import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useState } from "react";
import { ScrollView, View, Pressable, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts, usePalette } from "../../components/ui";
import {
  ScreenHeader,
  SectionTitle,
  SettingsGroup,
  ToggleRow,
  useSettingsStyles,
} from "../../components/settings/settings";
import { useAppLock } from "../../hooks/useAppLock";
import { useToast } from "../../hooks/useToast";
import { AppLockTimeout } from "../../lib/storage/appLockStorage";
import {
  AppLockSetupModal,
  PinModalMode,
} from "../../components/security/AppLockSetupModal";

const TIMEOUT_OPTIONS: { value: AppLockTimeout; label: string }[] = [
  { value: "immediately", label: "Immediately" },
  { value: "1m", label: "1 minute" },
  { value: "5m", label: "5 minutes" },
  { value: "15m", label: "15 minutes" },
  { value: "1h", label: "1 hour" },
];

export default function AppLockSettings() {
  const p = usePalette();
  const s = useSettingsStyles();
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

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        icon="lock-closed"
        title="App Lock & PIN"
        subtitle="Secure Chatty with a 4-digit device PIN"
      />

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        {/* Status card */}
        <View
          style={[
            styles.statusCard,
            { backgroundColor: p.surface, borderColor: p.line },
          ]}
        >
          <View
            style={[
              styles.statusIcon,
              { backgroundColor: isConfigured ? "#DCFCE7" : p.line },
            ]}
          >
            <Ionicons
              name={isConfigured ? "shield-checkmark" : "shield-outline"}
              size={24}
              color={isConfigured ? "#16A34A" : p.muted}
            />
          </View>
          <View style={{ flex: 1 }}>
            <SairaText style={[styles.statusTitle, { color: p.text }]}>
              {isConfigured ? "App Lock is Active" : "App Lock is Disabled"}
            </SairaText>
            <SairaText style={[styles.statusSub, { color: p.muted }]}>
              {isConfigured
                ? `Locks ${autoLockDuration === "immediately" ? "immediately" : `after ${autoLockDuration}`}`
                : "Protect your conversations when leaving device unattended"}
            </SairaText>
          </View>
          {isConfigured && (
            <Pressable
              onPress={() => lockNow()}
              style={[
                styles.lockNowBtn,
                { backgroundColor: alpha(p.primary, 0.14) },
              ]}
            >
              <Ionicons name="lock-closed" size={14} color={p.primary} />
              <SairaText style={[styles.lockNowText, { color: p.primary }]}>
                Lock Now
              </SairaText>
            </Pressable>
          )}
        </View>

        {/* Lock Controls */}
        <SectionTitle icon="keypad-outline" title="PIN & SECURITY" />
        <SettingsGroup>
          <ToggleRow
            icon="keypad-outline"
            label="Enable App Lock"
            sub="Require PIN to unlock Chatty on this device"
            value={isConfigured}
            onValueChange={(val) => {
              if (val) setModalMode("SETUP");
              else setModalMode("DISABLE");
            }}
          />
          {isConfigured && (
            <Pressable
              onPress={() => setModalMode("CHANGE")}
              style={[styles.row, { borderTopWidth: 1, borderColor: p.line }]}
            >
              <View style={styles.rowLeft}>
                <Ionicons name="create-outline" size={20} color={p.text} />
                <SairaText style={[styles.rowLabel, { color: p.text }]}>
                  Change 4-Digit PIN
                </SairaText>
              </View>
              <Ionicons name="chevron-forward" size={18} color={p.muted} />
            </Pressable>
          )}
        </SettingsGroup>

        {/* Biometrics */}
        {biometricsSupported && isConfigured && (
          <>
            <SectionTitle icon="finger-print-outline" title="BIOMETRIC UNLOCK" />
            <SettingsGroup>
              <ToggleRow
                icon="finger-print-outline"
                label="Unlock with Biometrics"
                sub="Use Touch ID / Face ID instead of PIN"
                value={biometricsEnabled}
                onValueChange={async (val) => {
                  const ok = await toggleBiometrics(val);
                  if (ok) {
                    toast.success(
                      val ? "Biometric unlock enabled" : "Biometric unlock disabled",
                    );
                  } else {
                    toast.warning("Biometric authentication could not be verified");
                  }
                }}
              />
            </SettingsGroup>
          </>
        )}

        {/* Timeout */}
        {isConfigured && (
          <>
            <SectionTitle icon="time-outline" title="AUTO-LOCK DURATION" />
            <SettingsGroup>
              {TIMEOUT_OPTIONS.map((opt, i) => {
                const selected = autoLockDuration === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={async () => {
                      const ok = await updateTimeout(opt.value);
                      if (ok) {
                        toast.success(`Auto-lock set to ${opt.label.toLowerCase()}`);
                      }
                    }}
                    style={[
                      styles.row,
                      i > 0 && { borderTopWidth: 1, borderColor: p.line },
                    ]}
                  >
                    <SairaText style={[styles.rowLabel, { color: p.text }]}>
                      {opt.label}
                    </SairaText>
                    {selected && (
                      <Ionicons
                        name="checkmark-circle"
                        size={20}
                        color={p.primary}
                      />
                    )}
                  </Pressable>
                );
              })}
            </SettingsGroup>
          </>
        )}
      </ScrollView>

      <AppLockSetupModal
        mode={modalMode}
        onClose={() => setModalMode(null)}
        onSuccess={(msg) => {
          setModalMode(null);
          toast.success(msg);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  statusCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    gap: 14,
  },
  statusIcon: {
    width: 46,
    height: 46,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  statusTitle: {
    fontFamily: fonts.bold,
    fontSize: 15,
    includeFontPadding: false,
  },
  statusSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    marginTop: 2,
    includeFontPadding: false,
  },
  lockNowBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.global,
  },
  lockNowText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    includeFontPadding: false,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  rowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowLabel: {
    fontFamily: fonts.medium,
    fontSize: 14,
    includeFontPadding: false,
  },
});
