import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { alpha } from "../../theme/theme";
import { Text, fonts, usePalette, secondaryFonts} from "../ui";
import { DANGER } from "../settings/settings";
import { useAppLock } from "../../hooks/useAppLock";
import { privacyApi } from "../../lib/api/privacy.api";
import { privacyStore } from "../../lib/privacy/privacyStore";

export type PinModalMode = "SETUP" | "CHAT_SETUP" | "CHANGE" | "DISABLE";

type Props = {
  mode: PinModalMode | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
};

export function AppLockSetupModal({ mode, onClose, onSuccess }: Props) {
  const p = usePalette();
  const { autoLockDuration, setupPin, changePin, disablePin, unlock } =
    useAppLock();

  const [step, setStep] = useState<"ENTER" | "CONFIRM" | "VERIFY_OLD">(
    mode === "CHANGE" || mode === "DISABLE" ? "VERIFY_OLD" : "ENTER",
  );
  const [pin, setPin] = useState("");
  const [firstPin, setFirstPin] = useState("");
  const [oldPin, setOldPin] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStep(mode === "CHANGE" || mode === "DISABLE" ? "VERIFY_OLD" : "ENTER");
    setPin("");
    setFirstPin("");
    setOldPin("");
    setErrorMsg(null);
    setBusy(false);
  }, [mode]);

  if (!mode) return null;

  const isDisable = mode === "DISABLE";
  const isChatSetup = mode === "CHAT_SETUP";
  const accent = isDisable ? DANGER : p.primary;
  const modeLabel =
    mode === "SETUP"
      ? "Set App Lock PIN"
      : isChatSetup
        ? "Lock Conversation"
      : mode === "CHANGE"
        ? "Change PIN"
        : "Turn Off App Lock";

  const handleDigit = async (d: string) => {
    if (busy || pin.length >= 4) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const next = pin + d;
    setPin(next);
    setErrorMsg(null);

    if (next.length === 4) {
      if (mode === "SETUP" || mode === "CHAT_SETUP") {
        if (step === "ENTER") {
          setFirstPin(next);
          setPin("");
          setStep("CONFIRM");
        } else if (step === "CONFIRM") {
          if (next !== firstPin) {
            setErrorMsg("PINs do not match. Try again.");
            setPin("");
            setStep("ENTER");
          } else {
            setBusy(true);
            const ok = mode === "CHAT_SETUP"
              ? await privacyApi
                  .setupLockPin({ pin: next, scope: "chat" })
                  .then(() => {
                    privacyStore.applyExternalPrivacyPatch({
                      chatLockEnabled: true,
                    });
                    return true;
                  })
                  .catch(() => false)
              : await setupPin(next, autoLockDuration);
            setBusy(false);
            if (ok) {
              onSuccess(
                mode === "CHAT_SETUP"
                  ? "Conversation PIN configured successfully."
                  : "App Lock PIN configured successfully.",
              );
            } else {
              setErrorMsg("Failed to save PIN.");
            }
          }
        }
      } else if (mode === "CHANGE") {
        if (step === "VERIFY_OLD") {
          setBusy(true);
          const ok = await unlock(next);
          setBusy(false);
          if (ok) {
            setOldPin(next);
            setPin("");
            setStep("ENTER");
          } else {
            setErrorMsg("Incorrect current PIN.");
            setPin("");
          }
        } else if (step === "ENTER") {
          setFirstPin(next);
          setPin("");
          setStep("CONFIRM");
        } else if (step === "CONFIRM") {
          if (next !== firstPin) {
            setErrorMsg("PINs do not match. Try again.");
            setPin("");
            setStep("ENTER");
          } else {
            setBusy(true);
            const ok = await changePin(oldPin, next);
            setBusy(false);
            if (ok) {
              onSuccess("PIN changed successfully.");
            } else {
              setErrorMsg("Failed to update PIN.");
            }
          }
        }
      } else if (mode === "DISABLE") {
        setBusy(true);
        const ok = await disablePin(next);
        setBusy(false);
        if (ok) {
          onSuccess("App Lock disabled.");
        } else {
          setErrorMsg("Incorrect PIN.");
          setPin("");
        }
      }
    }
  };

  const handleBackspace = () => {
    if (busy || pin.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setPin((prev) => prev.slice(0, -1));
  };

  const titleText =
    isDisable
      ? "Enter PIN to Disable"
      : isChatSetup
        ? step === "CONFIRM"
          ? "Confirm Conversation PIN"
          : "Enter a 4-Digit PIN"
      : step === "VERIFY_OLD"
        ? "Enter Current PIN"
        : step === "CONFIRM"
          ? "Confirm 4-Digit PIN"
          : "Enter a 4-Digit PIN";

  const subText =
    isDisable
      ? "Verify your PIN to turn off screen lock"
      : isChatSetup
        ? step === "CONFIRM"
          ? "Re-enter the PIN to confirm"
          : "Choose a PIN to protect this conversation"
      : step === "VERIFY_OLD"
        ? "Enter your current PIN to continue"
        : step === "CONFIRM"
          ? "Re-enter the PIN to confirm"
          : "Choose a 4-digit code you will remember";

  return (
    <Modal
      visible={true}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView
        edges={["top", "bottom"]}
        style={[styles.modalSafe, { backgroundColor: p.bg }]}
      >
        <View style={styles.modalTopBar}>
          <View
            style={[
              styles.modePill,
              {
                backgroundColor: alpha(accent, p.isDarkBg ? 0.2 : 0.12),
                borderColor: alpha(accent, 0.28),
              },
            ]}
          >
            <Ionicons
              name={isDisable ? "lock-open-outline" : "shield-checkmark-outline"}
              size={13}
              color={accent}
            />
            <SairaText style={[styles.modePillTxt, { color: accent }]}>
              {modeLabel}
            </SairaText>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Close PIN modal"
            style={({ pressed }) => [
              styles.closeBtn,
              { backgroundColor: p.surface },
              pressed && { opacity: 0.65 },
            ]}
          >
            <Ionicons name="close" size={18} color={p.text2} />
          </Pressable>
        </View>

        <View style={styles.modalCenter}>
          <View
            style={[
              styles.iconRing,
              { backgroundColor: alpha(accent, p.isDarkBg ? 0.18 : 0.1) },
            ]}
          >
            <View
              style={[
                styles.iconCore,
                { backgroundColor: alpha(accent, p.isDarkBg ? 0.26 : 0.16) },
              ]}
            >
              <Ionicons
                name={isDisable ? "lock-open" : "lock-closed"}
                size={26}
                color={accent}
              />
            </View>
          </View>

          <SairaText style={[styles.modalTitleText, { color: p.text }]}>
            {titleText}
          </SairaText>
          <SairaText style={[styles.modalSubText, { color: p.muted }]}>
            {subText}
          </SairaText>

          <View style={styles.modalDots}>
            {[0, 1, 2, 3].map((idx) => {
              const filled = pin.length > idx;
              const isCurrent = pin.length === idx && !busy;
              return (
                <View
                  key={idx}
                  style={[
                    styles.dotBox,
                    {
                      backgroundColor: filled
                        ? alpha(accent, 0.12)
                        : p.surface,
                      borderColor: errorMsg
                        ? DANGER
                        : filled || isCurrent
                          ? accent
                          : p.line,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor: filled ? accent : "transparent",
                      },
                    ]}
                  />
                </View>
              );
            })}
          </View>

          <View style={styles.statusSlot}>
            {errorMsg ? (
              <View
                style={[
                  styles.errorPill,
                  { backgroundColor: alpha(DANGER, 0.12) },
                ]}
              >
                <Ionicons name="alert-circle" size={14} color={DANGER} />
                <SairaText style={[styles.errorText, { color: DANGER }]}>
                  {errorMsg}
                </SairaText>
              </View>
            ) : busy ? (
              <ActivityIndicator size="small" color={accent} />
            ) : null}
          </View>
        </View>

        <View style={styles.modalKeypad}>
          {[
            ["1", "2", "3"],
            ["4", "5", "6"],
            ["7", "8", "9"],
          ].map((row, r) => (
            <View key={r} style={styles.keyRow}>
              {row.map((num) => (
                <Pressable
                  key={num}
                  onPress={() => handleDigit(num)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Digit ${num}`}
                  style={({ pressed }) => [
                    styles.modalKey,
                    {
                      backgroundColor: pressed
                        ? alpha(p.primary, 0.12)
                        : p.card,
                      borderColor: p.line,
                    },
                  ]}
                >
                  <SairaText style={[styles.modalKeyText, { color: p.text }]}>
                    {num}
                  </SairaText>
                </Pressable>
              ))}
            </View>
          ))}
          <View style={styles.keyRow}>
            <View style={styles.keyEmpty} />
            <Pressable
              onPress={() => handleDigit("0")}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Digit 0"
              style={({ pressed }) => [
                styles.modalKey,
                {
                  backgroundColor: pressed ? alpha(p.primary, 0.12) : p.card,
                  borderColor: p.line,
                },
              ]}
            >
              <SairaText style={[styles.modalKeyText, { color: p.text }]}>0</SairaText>
            </Pressable>
            <Pressable
              onPress={handleBackspace}
              disabled={busy || pin.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Delete digit"
              style={({ pressed }) => [
                styles.modalKey,
                {
                  backgroundColor: pressed ? p.surface : "transparent",
                  borderColor: "transparent",
                  opacity: pin.length === 0 ? 0.35 : 1,
                },
              ]}
            >
              <Ionicons name="backspace-outline" size={24} color={p.text} />
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalSafe: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 22,
  },
  modalTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
  },
  modePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  modePillTxt: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  modalCenter: {
    alignItems: "center",
    paddingHorizontal: 12,
  },
  iconRing: {
    width: 80,
    height: 80,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  iconCore: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitleText: {
    fontFamily: fonts.bold,
    fontSize: 20,
    marginTop: 14,
    letterSpacing: -0.3,
    includeFontPadding: false,
  },
  modalSubText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
    textAlign: "center",
  },
  modalDots: {
    flexDirection: "row",
    gap: 14,
    marginTop: 22,
    marginBottom: 14,
  },
  dotBox: {
    width: 46,
    height: 52,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: RADIUS.full,
  },
  statusSlot: {
    minHeight: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  errorPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },
  errorText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  modalKeypad: {
    gap: 12,
    maxWidth: 280,
    alignSelf: "center",
    width: "100%",
  },
  keyRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  modalKey: {
    width: 74,
    height: 64,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  keyEmpty: {
    width: 74,
    height: 64,
  },
  modalKeyText: {
    fontFamily: fonts.semiBold,
    fontSize: 23,
    includeFontPadding: false,
  },
});
