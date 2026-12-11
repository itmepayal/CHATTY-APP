import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import {
  Banner,
  DANGER,
  HeaderPill,
  Hero,
  ScreenHeader,
  useSettingsStyles,
} from "../settings/settings";
import { usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/typography";
import { getBottomContentPadding } from "../../theme/layout";
import { useAppLock } from "../../hooks/useAppLock";
import { privacyApi } from "../../lib/api/privacy.api";
import { privacyStore } from "../../lib/privacy/privacyStore";
import { PinSetupSkeleton } from "../privacy/PrivacySkeletons";
import { AppLockRecoveryModal } from "./AppLockRecoveryModal";

export type PinModalMode = "SETUP" | "CHAT_SETUP" | "CHANGE" | "DISABLE";

type Props = {
  mode: PinModalMode;
  onClose: () => void;
  onSuccess: (message: string) => void;
};

export function PinFlowView({ mode, onClose, onSuccess }: Props) {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const {
    isReady,
    autoLockDuration,
    setupPin,
    changePin,
    disablePin,
    unlock,
    recoverWithPassword,
  } = useAppLock();

  const [step, setStep] = useState<"ENTER" | "CONFIRM" | "VERIFY_OLD">(
    mode === "CHANGE" || mode === "DISABLE" ? "VERIFY_OLD" : "ENTER",
  );
  const [pin, setPin] = useState("");
  const [firstPin, setFirstPin] = useState("");
  const [oldPin, setOldPin] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);

  if (!isReady) {
    return <PinSetupSkeleton includeHeader />;
  }

  const isDisable = mode === "DISABLE";
  const isChatSetup = mode === "CHAT_SETUP";
  const accent = isDisable ? DANGER : p.primary;

  const headerTitle =
    mode === "SETUP"
      ? "Create PIN"
      : isChatSetup
        ? "Conversation PIN"
        : mode === "CHANGE"
          ? "Change PIN"
          : "Turn off App Lock";

  const headerSubtitle =
    mode === "SETUP"
      ? "Protect Chatty with a 4-digit PIN"
      : isChatSetup
        ? "Lock private conversations"
        : mode === "CHANGE"
          ? "Update your 4-digit device PIN"
          : "Verify your PIN to disable App Lock";

  const pillLabel =
    mode === "SETUP"
      ? step === "CONFIRM"
        ? "Step 2 of 2"
        : "Step 1 of 2"
      : mode === "CHANGE"
        ? step === "VERIFY_OLD"
          ? "Step 1 of 3"
          : step === "ENTER"
            ? "Step 2 of 3"
            : "Step 3 of 3"
        : "Verify PIN";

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
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
            setErrorMsg("PINs do not match. Try again.");
            setPin("");
            setFirstPin("");
            setStep("ENTER");
          } else {
            setBusy(true);
            const ok =
              mode === "CHAT_SETUP"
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
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              onSuccess(
                mode === "CHAT_SETUP"
                  ? "Conversation PIN configured successfully."
                  : "App Lock PIN configured successfully.",
              );
            } else {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
              setErrorMsg("Failed to save PIN. Ensure secure storage is available.");
              setPin("");
              setFirstPin("");
              setStep("ENTER");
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
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
            setErrorMsg("Incorrect current PIN.");
            setPin("");
          }
        } else if (step === "ENTER") {
          setFirstPin(next);
          setPin("");
          setStep("CONFIRM");
        } else if (step === "CONFIRM") {
          if (next !== firstPin) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
            setErrorMsg("PINs do not match. Try again.");
            setPin("");
            setFirstPin("");
            setStep("ENTER");
          } else {
            setBusy(true);
            const ok = await changePin(oldPin, next);
            setBusy(false);
            if (ok) {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              onSuccess("PIN changed successfully.");
            } else {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
              setErrorMsg("Failed to update PIN. Please verify and try again.");
              setPin("");
              setFirstPin("");
              setStep("ENTER");
            }
          }
        }
      } else if (mode === "DISABLE") {
        setBusy(true);
        const ok = await disablePin(next);
        setBusy(false);
        if (ok) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          onSuccess("App Lock disabled.");
        } else {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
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

  const titleText = isDisable
    ? "Enter PIN to disable"
    : isChatSetup
      ? step === "CONFIRM"
        ? "Confirm conversation PIN"
        : "Enter a 4-digit PIN"
      : step === "VERIFY_OLD"
        ? "Enter current PIN"
        : step === "CONFIRM"
          ? "Confirm 4-digit PIN"
          : "Enter a new 4-digit PIN";

  const subText = isDisable
    ? "Verify your current PIN to turn off App Lock"
    : isChatSetup
      ? step === "CONFIRM"
        ? "Re-enter the PIN to confirm"
        : "Choose a 4-digit PIN to protect locked chats"
      : step === "VERIFY_OLD"
        ? "Verify your current PIN to continue"
        : step === "CONFIRM"
          ? "Re-enter your new PIN to confirm"
          : "Choose a 4-digit code you will remember";

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        icon={isDisable ? "lock-open-outline" : "keypad-outline"}
        title={headerTitle}
        subtitle={headerSubtitle}
        onBack={busy ? undefined : onClose}
        sairaOnly
        right={
          <HeaderPill
            icon={busy ? "sync-outline" : "shield-checkmark-outline"}
            label={busy ? "Verifying" : pillLabel}
            color={accent}
          />
        }
      />

      <View
        style={[
          st.body,
          { paddingBottom: getBottomContentPadding(insets.bottom, 20, 24) },
        ]}
      >
        <View style={st.center}>
          <Hero
            icon={isDisable ? "lock-open" : "lock-closed"}
            title={titleText}
            text={subText}
            tone={isDisable ? "danger" : "primary"}
          />

          <View style={st.dotsRow}>
            {[0, 1, 2, 3].map((idx) => {
              const filled = pin.length > idx;
              const isCurrent = pin.length === idx && !busy;
              return (
                <View
                  key={idx}
                  style={[
                    st.dotBox,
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
                      st.dot,
                      { backgroundColor: filled ? accent : "transparent" },
                    ]}
                  />
                </View>
              );
            })}
          </View>

          <View style={st.statusSlot}>
            {errorMsg ? (
              <Banner tone="danger" text={errorMsg} sairaOnly />
            ) : busy ? (
              <HeaderPill
                icon="sync-outline"
                label="Verifying PIN…"
                color={accent}
              />
            ) : step === "VERIFY_OLD" && (mode === "CHANGE" || mode === "DISABLE") ? (
              <Pressable
                onPress={() => setRecoveryOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Forgot PIN"
                style={({ pressed }) => [st.recoveryBtn, pressed && { opacity: 0.7 }]}
              >
                <SairaText style={[st.recoveryText, { color: p.primary }]}>
                  Forgot PIN? Reset with password
                </SairaText>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={st.keypad}>
          {[
            ["1", "2", "3"],
            ["4", "5", "6"],
            ["7", "8", "9"],
          ].map((row, rIdx) => (
            <View key={rIdx} style={st.keyRow}>
              {row.map((num) => (
                <Pressable
                  key={num}
                  onPress={() => {
                    void handleDigit(num);
                  }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Digit ${num}`}
                  style={({ pressed }) => [
                    st.key,
                    {
                      backgroundColor: pressed
                        ? alpha(p.primary, 0.12)
                        : p.card,
                      borderColor: p.line,
                    },
                  ]}
                >
                  <SairaText style={[st.keyText, { color: p.text }]}>
                    {num}
                  </SairaText>
                </Pressable>
              ))}
            </View>
          ))}

          <View style={st.keyRow}>
            <View style={st.keyEmpty} />
            <Pressable
              onPress={() => {
                void handleDigit("0");
              }}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Digit 0"
              style={({ pressed }) => [
                st.key,
                {
                  backgroundColor: pressed ? alpha(p.primary, 0.12) : p.card,
                  borderColor: p.line,
                },
              ]}
            >
              <SairaText style={[st.keyText, { color: p.text }]}>0</SairaText>
            </Pressable>
            <Pressable
              onPress={handleBackspace}
              disabled={busy || pin.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Delete digit"
              style={({ pressed }) => [
                st.key,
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
      </View>

      <AppLockRecoveryModal
        visible={recoveryOpen}
        onClose={() => setRecoveryOpen(false)}
        onSubmit={async (password) => {
          const ok = await recoverWithPassword(password);
          if (ok) {
            onSuccess("App Lock PIN reset and turned off.");
          }
          return ok;
        }}
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  body: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  center: {
    alignItems: "center",
    paddingHorizontal: 4,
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
  statusSlot: {
    minHeight: 44,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  recoveryBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  recoveryText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
  keypad: {
    width: "100%",
    maxWidth: 320,
    alignSelf: "center",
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
});
