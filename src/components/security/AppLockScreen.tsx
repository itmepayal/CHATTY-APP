import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import {
  Banner,
  DANGER,
  HeaderPill,
  Hero,
  useSettingsStyles,
} from "../settings/settings";
import { usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/typography";
import { getBottomContentPadding } from "../../theme/layout";
import { useAppLock } from "../../hooks/useAppLock";
import { PinVerificationSkeleton } from "../privacy/PrivacySkeletons";
import { AppLockRecoveryModal } from "./AppLockRecoveryModal";

export function AppLockScreen() {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const {
    isReady,
    isLocked,
    isConfigured,
    inBackgroundShield,
    unlock,
    unlockWithBiometrics,
    biometricsEnabled,
    biometricsSupported,
    remainingCooldownSeconds,
    biometricError,
    recoverWithPassword,
  } = useAppLock();

  const [pin, setPin] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const biometricAttemptedRef = useRef(false);

  const isLockedOut = remainingCooldownSeconds > 0;

  useEffect(() => {
    if (!isLocked) {
      biometricAttemptedRef.current = false;
      return;
    }
    if (
      isLocked &&
      !inBackgroundShield &&
      isConfigured &&
      biometricsEnabled &&
      biometricsSupported &&
      !isLockedOut &&
      !biometricAttemptedRef.current
    ) {
      biometricAttemptedRef.current = true;
      unlockWithBiometrics().catch(() => {});
    }
  }, [
    isLocked,
    inBackgroundShield,
    isConfigured,
    biometricsEnabled,
    biometricsSupported,
    isLockedOut,
    unlockWithBiometrics,
  ]);

  if (!isReady && isLocked) {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: p.bg, zIndex: 99999 }]}>
        <PinVerificationSkeleton />
      </View>
    );
  }

  if (!isConfigured || (!isLocked && !inBackgroundShield)) return null;

  if (inBackgroundShield && !isLocked) {
    return (
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: p.bg,
            zIndex: 99999,
            alignItems: "center",
            justifyContent: "center",
          },
        ]}
      >
        <View style={[s.heroRing, { backgroundColor: alpha(p.primary, 0.08) }]}>
          <View style={[s.heroCore, { backgroundColor: alpha(p.primary, 0.16) }]}>
            <Ionicons name="shield-checkmark" size={30} color={p.primary} />
          </View>
        </View>
      </View>
    );
  }

  const handleDigit = async (d: string) => {
    if (verifying || isLockedOut || pin.length >= 4) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    const nextPin = pin + d;
    setPin(nextPin);
    setErrorMsg(null);

    if (nextPin.length === 4) {
      setVerifying(true);
      const ok = await unlock(nextPin);
      setVerifying(false);
      if (!ok) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        setErrorMsg("Incorrect PIN. Please try again.");
        setPin("");
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setPin("");
      }
    }
  };

  const handleBackspace = () => {
    if (verifying || isLockedOut || pin.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setPin((prev) => prev.slice(0, -1));
  };

  const activeError = errorMsg || biometricError;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: p.bg, zIndex: 99999 }]}>
      <SafeAreaView
        edges={["top"]}
        style={[
          styles.container,
          { paddingBottom: getBottomContentPadding(insets.bottom, 20, 24) },
        ]}
      >
        <View style={styles.topRow}>
          <HeaderPill
            icon={isLockedOut ? "time-outline" : "lock-closed-outline"}
            label={isLockedOut ? `Wait ${remainingCooldownSeconds}s` : "App Lock"}
            color={isLockedOut ? DANGER : p.primary}
          />
        </View>

        <View style={styles.center}>
          <Hero
            icon="lock-closed"
            title="Chatty is locked"
            text={
              isLockedOut
                ? `Too many failed attempts. Try again in ${remainingCooldownSeconds}s.`
                : "Enter your 4-digit PIN to access your conversations."
            }
            tone={isLockedOut ? "danger" : "primary"}
          />

          <View style={styles.dotsRow}>
            {[0, 1, 2, 3].map((idx) => {
              const filled = pin.length > idx;
              const isCurrent = pin.length === idx && !verifying && !isLockedOut;
              return (
                <View
                  key={idx}
                  style={[
                    styles.dotBox,
                    {
                      backgroundColor: filled
                        ? alpha(p.primary, 0.12)
                        : p.surface,
                      borderColor: activeError
                        ? DANGER
                        : filled || isCurrent
                          ? p.primary
                          : p.line,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: filled ? p.primary : "transparent" },
                    ]}
                  />
                </View>
              );
            })}
          </View>

          <View style={styles.msgContainer}>
            {verifying ? (
              <HeaderPill
                icon="sync-outline"
                label="Verifying PIN…"
                color={p.primary}
              />
            ) : activeError ? (
              <Banner tone="danger" text={activeError} sairaOnly />
            ) : null}
          </View>
        </View>

        <View style={styles.keypad}>
          {[
            ["1", "2", "3"],
            ["4", "5", "6"],
            ["7", "8", "9"],
          ].map((row, rIdx) => (
            <View key={rIdx} style={styles.keyRow}>
              {row.map((d) => (
                <Pressable
                  key={d}
                  disabled={verifying || isLockedOut}
                  onPress={() => {
                    void handleDigit(d);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Digit ${d}`}
                  style={({ pressed }) => [
                    styles.key,
                    {
                      backgroundColor: pressed
                        ? alpha(p.primary, 0.12)
                        : p.card,
                      borderColor: p.line,
                    },
                    isLockedOut && { opacity: 0.4 },
                  ]}
                >
                  <SairaText style={[styles.keyText, { color: p.text }]}>
                    {d}
                  </SairaText>
                </Pressable>
              ))}
            </View>
          ))}

          <View style={styles.keyRow}>
            {biometricsEnabled && biometricsSupported ? (
              <Pressable
                disabled={verifying || isLockedOut}
                onPress={() => {
                  void unlockWithBiometrics();
                }}
                accessibilityRole="button"
                accessibilityLabel="Unlock with biometrics"
                style={({ pressed }) => [
                  styles.key,
                  {
                    backgroundColor: pressed
                      ? alpha(p.primary, 0.12)
                      : p.surface,
                    borderColor: p.line,
                  },
                ]}
              >
                <Ionicons
                  name="finger-print-outline"
                  size={26}
                  color={p.primary}
                />
              </Pressable>
            ) : (
              <View style={styles.keyEmpty} />
            )}

            <Pressable
              disabled={verifying || isLockedOut}
              onPress={() => {
                void handleDigit("0");
              }}
              accessibilityRole="button"
              accessibilityLabel="Digit 0"
              style={({ pressed }) => [
                styles.key,
                {
                  backgroundColor: pressed ? alpha(p.primary, 0.12) : p.card,
                  borderColor: p.line,
                },
                isLockedOut && { opacity: 0.4 },
              ]}
            >
              <SairaText style={[styles.keyText, { color: p.text }]}>0</SairaText>
            </Pressable>

            <Pressable
              disabled={verifying || isLockedOut || pin.length === 0}
              onPress={handleBackspace}
              accessibilityRole="button"
              accessibilityLabel="Delete digit"
              style={({ pressed }) => [
                styles.key,
                {
                  backgroundColor: pressed ? p.surface : "transparent",
                  borderColor: "transparent",
                },
                (pin.length === 0 || isLockedOut) && { opacity: 0.35 },
              ]}
            >
              <Ionicons name="backspace-outline" size={24} color={p.text} />
            </Pressable>
          </View>
        </View>

        <Pressable
          onPress={() => setRecoveryOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Forgot PIN"
          style={({ pressed }) => [styles.recoveryLink, pressed && { opacity: 0.7 }]}
        >
          <SairaText style={[styles.recoveryLinkText, { color: p.primary }]}>
            Forgot PIN? Reset with password
          </SairaText>
        </Pressable>
      </SafeAreaView>

      <AppLockRecoveryModal
        visible={recoveryOpen}
        onClose={() => setRecoveryOpen(false)}
        onSubmit={recoverWithPassword}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 12,
    paddingHorizontal: 16,
  },
  topRow: {
    width: "100%",
    alignItems: "center",
  },
  center: {
    width: "100%",
    alignItems: "center",
  },
  dotsRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 20,
    marginBottom: 14,
  },
  dotBox: {
    width: 52,
    height: 58,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: RADIUS.full,
  },
  msgContainer: {
    minHeight: 44,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  keypad: {
    width: "100%",
    maxWidth: 320,
    gap: 10,
  },
  keyRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
  },
  key: {
    flex: 1,
    height: 62,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  keyEmpty: {
    flex: 1,
    height: 62,
  },
  keyText: {
    fontFamily: fonts.semiBold,
    fontSize: 22,
    includeFontPadding: false,
  },
  recoveryLink: {
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  recoveryLinkText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
});
