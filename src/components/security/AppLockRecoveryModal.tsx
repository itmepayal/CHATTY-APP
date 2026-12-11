import React, { useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  ActionButton,
  Banner,
  Field,
  SectionTitle,
  SettingsGroup,
} from "../settings/settings";
import { usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { RADIUS } from "../../theme/radius";
import { fonts } from "../../theme/typography";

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

  const handleClose = () => {
    if (recovering) return;
    setError(null);
    setPassword("");
    onClose();
  };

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
      onRequestClose={handleClose}
    >
      <View style={[st.overlay, { backgroundColor: p.backdrop }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessibilityLabel="Close PIN recovery modal"
        />
        <View
          style={[
            st.card,
            { backgroundColor: p.card, borderColor: p.line },
          ]}
        >
          <View style={st.header}>
            <SectionTitle
              title="Reset App Lock"
              icon="key-outline"
              sairaOnly
            />
            <Pressable
              onPress={handleClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={20} color={p.muted} />
            </Pressable>
          </View>

          <SairaText style={[st.desc, { color: p.muted }]}>
            Enter your account password to remove the App Lock PIN on this device.
          </SairaText>

          <SettingsGroup compact>
            <View style={st.fieldWrap}>
              <Field
                label="Account password"
                icon="lock-closed-outline"
                secureTextEntry={!showPassword}
                value={password}
                onChangeText={(v) => {
                  setPassword(v);
                  if (error) setError(null);
                }}
                placeholder="Enter your password"
                autoCapitalize="none"
                editable={!recovering}
                right={
                  <Pressable
                    onPress={() => setShowPassword((prev) => !prev)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={
                      showPassword ? "Hide password" : "Show password"
                    }
                  >
                    <Ionicons
                      name={showPassword ? "eye-off-outline" : "eye-outline"}
                      size={18}
                      color={p.muted}
                    />
                  </Pressable>
                }
              />
            </View>
          </SettingsGroup>

          {error ? <Banner tone="danger" text={error} sairaOnly /> : null}

          <View style={st.actions}>
            <ActionButton
              label="Cancel"
              variant="ghost"
              flex={1}
              disabled={recovering}
              onPress={handleClose}
            />
            <ActionButton
              label={recovering ? "Resetting…" : "Reset PIN"}
              variant="primary"
              flex={1}
              loading={recovering}
              disabled={recovering || !password.trim()}
              onPress={() => {
                void handleSubmit();
              }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  desc: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    includeFontPadding: false,
  },
  fieldWrap: {
    paddingVertical: 10,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
});
