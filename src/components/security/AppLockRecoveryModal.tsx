import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useState } from "react";
import { View, Pressable, Modal, TextInput, ActivityIndicator, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { fonts, secondaryFonts, usePalette } from "../ui";
import { DANGER } from "../settings/settings";

type Props = {
  visible: boolean;
  onClose: () => void;
  onSubmit: (password: string) => Promise<boolean>;
};

export function AppLockRecoveryModal({ visible, onClose, onSubmit }: Props) {
  const p = usePalette();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!password.trim() || recovering) return;
    setRecovering(true);
    setError(null);

    const ok = await onSubmit(password);
    setRecovering(false);

    if (ok) {
      setPassword("");
      onClose();
    } else {
      setError("Incorrect password. Please try again.");
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: p.surface, borderColor: p.line }]}>
          <View style={styles.modalHeader}>
            <SairaText style={[styles.modalTitle, { color: p.text }]}>Reset App Lock</SairaText>
            <Pressable onPress={onClose}>
              <Ionicons name="close" size={22} color={p.muted} />
            </Pressable>
          </View>

          <SairaText style={[styles.modalDesc, { color: p.muted }]}>
            Enter your account password to remove the App Lock PIN on this device.
          </SairaText>

          <View style={[styles.inputRow, { borderColor: p.line, backgroundColor: p.bg }]}>
            <SairaTextInput
              secureTextEntry={!showPassword}
              value={password}
              onChangeText={setPassword}
              placeholder="Account password"
              placeholderTextColor={p.muted}
              style={[styles.input, { color: p.text }]}
              autoCapitalize="none"
            />
            <Pressable onPress={() => setShowPassword(!showPassword)}>
              <Ionicons
                name={showPassword ? "eye-off-outline" : "eye-outline"}
                size={20}
                color={p.muted}
              />
            </Pressable>
          </View>

          {error && (
            <SairaText style={[styles.modalError, { color: DANGER }]}>
              {error}
            </SairaText>
          )}

          <View style={styles.modalActions}>
            <Pressable
              onPress={onClose}
              style={[styles.modalBtn, { backgroundColor: p.line }]}
            >
              <SairaText style={[styles.modalBtnText, { color: p.text }]}>Cancel</SairaText>
            </Pressable>
            <Pressable
              onPress={handleSubmit}
              disabled={recovering || !password.trim()}
              style={[
                styles.modalBtn,
                { backgroundColor: p.primary, opacity: recovering || !password.trim() ? 0.6 : 1 },
              ]}
            >
              {recovering ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <SairaText style={[styles.modalBtnText, { color: "#fff" }]}>Reset PIN</SairaText>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  modalContent: {
    width: "100%",
    maxWidth: 340,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 20,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  modalTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    includeFontPadding: false,
  },
  modalDesc: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 16,
    includeFontPadding: false,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.global,
    paddingHorizontal: 12,
    height: 48,
    marginBottom: 12,
  },
  input: {
    flex: 1,
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    marginRight: 8,
    includeFontPadding: false,
  },
  modalError: {
    color: "#EF4444",
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    marginBottom: 12,
    includeFontPadding: false,
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  modalBtn: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
});
