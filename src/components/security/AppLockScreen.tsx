import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useState, useEffect, useRef } from "react";
import { View, Pressable, ActivityIndicator, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts, usePalette } from "../ui";
import { DANGER } from "../settings/settings";
import { useAppLock } from "../../hooks/useAppLock";
import { AppLockRecoveryModal } from "./AppLockRecoveryModal";

export function AppLockScreen() {
  const p = usePalette();
  const {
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
  ]);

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
        <View
          style={[
            styles.iconWrap,
            { backgroundColor: alpha(p.primary, p.isDarkBg ? 0.18 : 0.12) },
          ]}
        >
          <Ionicons name="shield-checkmark" size={32} color={p.primary} />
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
        setErrorMsg("Incorrect PIN");
        setPin("");
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setPin("");
      }
    }
  };

  const handleBackspace = () => {
    if (verifying || isLockedOut) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setPin((prev) => prev.slice(0, -1));
  };

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: p.bg, zIndex: 99999 }]}>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <View
            style={[
              styles.iconWrap,
              { backgroundColor: alpha(p.primary, p.isDarkBg ? 0.18 : 0.12) },
            ]}
          >
            <Ionicons name="lock-closed" size={32} color={p.primary} />
          </View>
          <SairaText style={[styles.title, { color: p.text }]}>Chatty is Locked</SairaText>
          <SairaText style={[styles.subtitle, { color: p.muted }]}>
            {isLockedOut
              ? `Too many failed attempts. Try again in ${remainingCooldownSeconds}s`
              : "Enter your 4-digit PIN to access your conversations"}
          </SairaText>
        </View>

        {/* Dots */}
        <View style={styles.dotsRow}>
          {[0, 1, 2, 3].map((idx) => {
            const filled = pin.length > idx;
            return (
              <View
                key={idx}
                style={[
                  styles.dot,
                  filled
                    ? { backgroundColor: p.primary, borderColor: p.primary }
                    : { backgroundColor: "transparent", borderColor: p.line },
                ]}
              />
            );
          })}
        </View>

        {/* Error or Verifying notice */}
        <View style={styles.msgContainer}>
          {verifying ? (
            <ActivityIndicator size="small" color={p.primary} />
          ) : errorMsg || biometricError ? (
            <SairaText style={[styles.errorText, { color: DANGER }]}>
              {errorMsg || biometricError}
            </SairaText>
          ) : null}
        </View>

        {/* Keypad */}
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
                  onPress={() => handleDigit(d)}
                  style={({ pressed }) => [
                    styles.key,
                    { backgroundColor: p.surface, borderColor: p.line },
                    pressed && { opacity: 0.7 },
                    isLockedOut && { opacity: 0.4 },
                  ]}
                >
                  <SairaText style={[styles.keyText, { color: p.text }]}>{d}</SairaText>
                </Pressable>
              ))}
            </View>
          ))}

          {/* Bottom row: Biometrics / Empty, 0, Backspace */}
          <View style={styles.keyRow}>
            {biometricsEnabled && biometricsSupported ? (
              <Pressable
                disabled={verifying || isLockedOut}
                onPress={() => unlockWithBiometrics()}
                style={({ pressed }) => [
                  styles.key,
                  { backgroundColor: "transparent" },
                  pressed && { opacity: 0.7 },
                ]}
              >
                <Ionicons name="finger-print-outline" size={30} color={p.primary} />
              </Pressable>
            ) : (
              <View style={styles.keyEmpty} />
            )}

            <Pressable
              disabled={verifying || isLockedOut}
              onPress={() => handleDigit("0")}
              style={({ pressed }) => [
                styles.key,
                { backgroundColor: p.surface, borderColor: p.line },
                pressed && { opacity: 0.7 },
                isLockedOut && { opacity: 0.4 },
              ]}
            >
              <SairaText style={[styles.keyText, { color: p.text }]}>0</SairaText>
            </Pressable>

            <Pressable
              disabled={verifying || isLockedOut || pin.length === 0}
              onPress={handleBackspace}
              style={({ pressed }) => [
                styles.key,
                { backgroundColor: "transparent" },
                pressed && { opacity: 0.7 },
                (pin.length === 0 || isLockedOut) && { opacity: 0.3 },
              ]}
            >
              <Ionicons name="backspace-outline" size={26} color={p.text} />
            </Pressable>
          </View>
        </View>

        {/* Forgot PIN / Recovery link */}
        <Pressable
          onPress={() => setRecoveryOpen(true)}
          style={styles.recoveryLink}
        >
          <SairaText style={[styles.recoveryLinkText, { color: p.primary }]}>
            Forgot PIN?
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
    paddingVertical: 24,
    paddingHorizontal: 20,
  },
  header: {
    alignItems: "center",
    marginTop: 20,
  },
  iconWrap: {
    width: 68,
    height: 68,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 22,
    marginBottom: 8,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13,
    textAlign: "center",
    paddingHorizontal: 20,
    lineHeight: 18,
    includeFontPadding: false,
  },
  dotsRow: {
    flexDirection: "row",
    gap: 16,
    marginVertical: 16,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: RADIUS.full,
    borderWidth: 2,
  },
  msgContainer: {
    minHeight: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  errorText: {
    color: "#EF4444",
    fontFamily: secondaryFonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
  keypad: {
    width: "100%",
    maxWidth: 290,
    gap: 12,
  },
  keyRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  key: {
    width: 72,
    height: 72,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  keyEmpty: {
    width: 72,
    height: 72,
  },
  keyText: {
    fontFamily: fonts.semiBold,
    fontSize: 24,
    includeFontPadding: false,
  },
  recoveryLink: {
    paddingVertical: 12,
  },
  recoveryLinkText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
});
