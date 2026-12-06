import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "../ui";
import { useChatLock } from "../../lib/messages/chatLockManager";
import { fonts, secondaryFonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

export function ChatUnlockModal() {
  const lock = useChatLock();
  return (
    <ChatUnlockContent key={lock.activeModalChatId ?? "closed"} {...lock} />
  );
}

type ChatUnlockContentProps = Pick<
  ReturnType<typeof useChatLock>,
  "activeModalChatId" | "verifying" | "error" | "verifyPin" | "cancelUnlock"
>;

function ChatUnlockContent({
  activeModalChatId,
  verifying,
  error,
  verifyPin,
  cancelUnlock,
}: ChatUnlockContentProps) {
  const tokens = useChatTokens();
  const isSecurityConfirmation = activeModalChatId === "app";
  const [pin, setPin] = useState("");
  const [focused, setFocused] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSubscription = Keyboard.addListener(showEvent, () =>
      setKeyboardVisible(true),
    );
    const hideSubscription = Keyboard.addListener(hideEvent, () =>
      setKeyboardVisible(false),
    );
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  const handleSubmit = async () => {
    const value = pin.trim();
    if (!value || verifying) return;
    await verifyPin(value, activeModalChatId);
  };

  const requestClose = () => {
    if (!verifying) cancelUnlock();
  };

  return (
    <BottomSheet
      visible={Boolean(activeModalChatId)}
      onClose={requestClose}
      sheetStyle={s.sheet}
      bottomInset={keyboardVisible ? 12 : undefined}
    >
      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <View style={s.header}>
          <View style={[s.iconCircle, { backgroundColor: tokens.primarySoft }]}>
            <Ionicons name="lock-closed" size={20} color={tokens.primary} />
          </View>
          <SairaText style={[s.title, { color: tokens.text }]}>
            {isSecurityConfirmation
              ? "Confirm Security PIN"
              : "Locked Conversation"}
          </SairaText>
          <SairaText style={[s.sub, { color: tokens.muted }]}>
            {isSecurityConfirmation
              ? "Verify your PIN to change this conversation's security settings."
              : "Enter your PIN to unlock this conversation."}
          </SairaText>
        </View>

        <SairaTextInput
          value={pin}
          onChangeText={setPin}
          placeholder="Enter PIN"
          placeholderTextColor={tokens.muted}
          secureTextEntry
          keyboardType="number-pad"
          maxLength={8}
          autoFocus
          autoCorrect={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={() => void handleSubmit()}
          style={[
            s.input,
            {
              color: tokens.text,
              backgroundColor: tokens.inputBg,
              borderColor: error
                ? tokens.danger
                : focused
                  ? tokens.primary
                  : tokens.border,
            },
          ]}
          accessibilityLabel={
            isSecurityConfirmation
              ? "Security confirmation PIN"
              : "Conversation unlock PIN"
          }
          accessibilityHint="PIN digits are hidden while you type."
        />

        {!!error && (
          <SairaText
            accessibilityRole="alert"
            style={[s.errorText, { color: tokens.danger }]}
          >
            {error}
          </SairaText>
        )}

        <View style={s.actions}>
          <Pressable
            onPress={requestClose}
            disabled={verifying}
            accessibilityRole="button"
            accessibilityState={{ disabled: verifying }}
            style={({ pressed }) => [
              s.cancelBtn,
              { backgroundColor: tokens.inputBg },
              pressed && !verifying && s.pressed,
              verifying && s.disabled,
            ]}
          >
            <SairaText style={[s.cancelText, { color: tokens.textSecondary }]}>
              Cancel
            </SairaText>
          </Pressable>
          <Pressable
            onPress={() => void handleSubmit()}
            disabled={verifying || !pin.trim()}
            accessibilityRole="button"
            accessibilityLabel={
              verifying
                ? "Verifying PIN"
                : isSecurityConfirmation
                  ? "Verify PIN"
                  : "Unlock conversation"
            }
            accessibilityState={{
              disabled: verifying || !pin.trim(),
              busy: verifying,
            }}
            style={({ pressed }) => [
              s.submitBtn,
              { backgroundColor: tokens.primary },
              pressed && !verifying && s.pressed,
              (verifying || !pin.trim()) && s.disabled,
            ]}
          >
            {verifying ? (
              <ActivityIndicator size="small" color={tokens.onPrimary} />
            ) : (
              <Ionicons
                name={
                  isSecurityConfirmation
                    ? "shield-checkmark-outline"
                    : "lock-open-outline"
                }
                size={17}
                color={tokens.onPrimary}
              />
            )}
            <SairaText style={[s.submitText, { color: tokens.onPrimary }]}>
              {verifying
                ? "Verifying…"
                : isSecurityConfirmation
                  ? "Verify"
                  : "Unlock"}
            </SairaText>
          </Pressable>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  sheet: { maxHeight: "88%", flexShrink: 1 },
  scroll: { flexShrink: 1 },
  content: { paddingBottom: 2 },
  header: {
    alignItems: "center",
    gap: 5,
    marginBottom: 12,
    paddingHorizontal: 14,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 1,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 16,
    lineHeight: 22,
    textAlign: "center",
  },
  sub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    maxWidth: 320,
  },
  input: {
    height: 46,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 0,
    fontFamily: fonts.semiBold,
    fontSize: 17,
    letterSpacing: 4,
    textAlign: "center",
    includeFontPadding: false,
  },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    marginTop: 6,
    paddingHorizontal: 8,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 12,
  },
  cancelBtn: {
    height: 44,
    minWidth: 92,
    paddingHorizontal: 18,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  submitBtn: {
    height: 44,
    flex: 1,
    flexDirection: "row",
    gap: 7,
    paddingHorizontal: 16,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: { fontFamily: fonts.semiBold, fontSize: 13 },
  submitText: { fontFamily: fonts.semiBold, fontSize: 13 },
  pressed: { opacity: 0.84 },
  disabled: { opacity: 0.55 },
});
