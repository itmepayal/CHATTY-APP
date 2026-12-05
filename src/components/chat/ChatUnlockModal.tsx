import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet, PrimaryButton } from "../ui";
import { useChatLock } from "../../lib/messages/chatLockManager";
import { fonts, secondaryFonts} from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

export function ChatUnlockModal() {
  const tokens = useChatTokens();
  const { activeModalChatId, verifying, error, verifyPin, cancelUnlock } =
    useChatLock();
  const [pin, setPin] = useState("");

  useEffect(() => {
    if (activeModalChatId) {
      setPin("");
    }
  }, [activeModalChatId]);

  const handleSubmit = async () => {
    if (!pin.trim()) return;
    await verifyPin(pin.trim(), activeModalChatId);
  };

  return (
    <BottomSheet visible={Boolean(activeModalChatId)} onClose={cancelUnlock}>
      <View style={s.header}>
        <View style={[s.iconCircle, { backgroundColor: tokens.primarySoft }]}>
          <Ionicons name="lock-closed" size={22} color={tokens.primary} />
        </View>
        <SairaText style={[s.title, { color: tokens.text }]}>Locked Conversation</SairaText>
        <SairaText style={[s.sub, { color: tokens.muted }]}>
          Enter your App Lock PIN to unlock this conversation.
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
        onSubmitEditing={() => void handleSubmit()}
        style={[
          s.input,
          {
            color: tokens.text,
            backgroundColor: tokens.inputBg,
            borderColor: error ? tokens.danger : tokens.border,
          },
        ]}
        accessibilityLabel="Conversation unlock PIN"
      />

      {!!error && (
        <SairaText style={[s.errorText, { color: tokens.danger }]}>{error}</SairaText>
      )}

      <View style={s.actions}>
        <Pressable
          onPress={cancelUnlock}
          accessibilityRole="button"
          style={[s.cancelBtn, { backgroundColor: tokens.inputBg }]}
        >
          <SairaText style={[s.cancelText, { color: tokens.textSecondary }]}>
            Cancel
          </SairaText>
        </Pressable>
        <View style={{ flex: 1 }}>
          <PrimaryButton
            label={verifying ? "Verifying..." : "Unlock"}
            icon="lock-open-outline"
            onPress={() => void handleSubmit()}
          />
        </View>
      </View>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  header: { alignItems: "center", gap: 6, marginBottom: 14 },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontFamily: fonts.bold, fontSize: 17 },
  sub: { fontFamily: secondaryFonts.regular, fontSize: 12.5, textAlign: "center" },
  input: {
    minHeight: 48,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontFamily: fonts.semiBold,
    fontSize: 18,
    letterSpacing: 4,
    textAlign: "center",
  },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    textAlign: "center",
    marginTop: 8,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
  },
  cancelBtn: {
    height: 48,
    paddingHorizontal: 18,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: { fontFamily: fonts.semiBold, fontSize: 14 },
});
