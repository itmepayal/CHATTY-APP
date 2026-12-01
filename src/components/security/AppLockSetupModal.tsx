import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  Pressable,
  Modal,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { usePalette } from "../ui";
import { useAppLock } from "../../hooks/useAppLock";

export type PinModalMode = "SETUP" | "CHANGE" | "DISABLE";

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

  const handleDigit = async (d: string) => {
    if (busy || pin.length >= 4) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const next = pin + d;
    setPin(next);
    setErrorMsg(null);

    if (next.length === 4) {
      if (mode === "SETUP") {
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
            const ok = await setupPin(next, autoLockDuration);
            setBusy(false);
            if (ok) {
              onSuccess("App Lock PIN configured successfully.");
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
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setPin((prev) => prev.slice(0, -1));
  };

  return (
    <Modal
      visible={true}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={[styles.modalSafe, { backgroundColor: p.bg }]}>
        <View style={styles.modalTopBar}>
          <Pressable onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color={p.text} />
          </Pressable>
        </View>

        <View style={styles.modalCenter}>
          <Ionicons name="lock-closed" size={36} color={p.primary} />
          <Text style={[styles.modalTitleText, { color: p.text }]}>
            {step === "VERIFY_OLD"
              ? "Enter Current PIN"
              : step === "CONFIRM"
                ? "Confirm Your 4-Digit PIN"
                : "Enter a 4-Digit PIN"}
          </Text>
          <Text style={[styles.modalSubText, { color: p.muted }]}>
            {step === "VERIFY_OLD"
              ? "Enter your current PIN to proceed"
              : step === "CONFIRM"
                ? "Re-enter the PIN to confirm"
                : "Choose a 4-digit code you will remember"}
          </Text>

          <View style={styles.modalDots}>
            {[0, 1, 2, 3].map((idx) => (
              <View
                key={idx}
                style={[
                  styles.dot,
                  pin.length > idx
                    ? { backgroundColor: p.primary, borderColor: p.primary }
                    : { borderColor: p.line },
                ]}
              />
            ))}
          </View>

          {errorMsg ? (
            <Text style={styles.errorText}>{errorMsg}</Text>
          ) : busy ? (
            <ActivityIndicator size="small" color={p.primary} />
          ) : (
            <View style={{ height: 20 }} />
          )}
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
                  style={({ pressed }) => [
                    styles.modalKey,
                    { backgroundColor: p.surface, borderColor: p.line },
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  <Text style={[styles.modalKeyText, { color: p.text }]}>
                    {num}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
          <View style={styles.keyRow}>
            <View style={styles.keyEmpty} />
            <Pressable
              onPress={() => handleDigit("0")}
              style={({ pressed }) => [
                styles.modalKey,
                { backgroundColor: p.surface, borderColor: p.line },
                pressed && { opacity: 0.6 },
              ]}
            >
              <Text style={[styles.modalKeyText, { color: p.text }]}>0</Text>
            </Pressable>
            <Pressable
              onPress={handleBackspace}
              style={({ pressed }) => [
                styles.modalKey,
                { backgroundColor: "transparent" },
                pressed && { opacity: 0.6 },
              ]}
            >
              <Ionicons name="backspace-outline" size={26} color={p.text} />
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
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  modalTopBar: {
    flexDirection: "row",
    justifyContent: "flex-end",
    paddingVertical: 8,
  },
  closeBtn: {
    padding: 6,
  },
  modalCenter: {
    alignItems: "center",
  },
  modalTitleText: {
    fontSize: 20,
    fontWeight: "700",
    marginTop: 12,
  },
  modalSubText: {
    fontSize: 13,
    marginTop: 4,
    textAlign: "center",
  },
  modalDots: {
    flexDirection: "row",
    gap: 16,
    marginVertical: 20,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  errorText: {
    color: "#EF4444",
    fontSize: 13,
    fontWeight: "600",
  },
  modalKeypad: {
    gap: 12,
    maxWidth: 290,
    alignSelf: "center",
    width: "100%",
  },
  keyRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  modalKey: {
    width: 72,
    height: 72,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  keyEmpty: {
    width: 72,
    height: 72,
  },
  modalKeyText: {
    fontSize: 24,
    fontWeight: "600",
  },
});
