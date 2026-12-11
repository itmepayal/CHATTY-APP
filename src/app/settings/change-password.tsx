import { SairaText } from "../../components/ui/SairaText";
import React, { useMemo, useRef, useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { fonts, usePalette, UiPalette, secondaryFonts } from "../../components/ui";
import AuthInput, { AuthInputRef } from "../../components/forms/AuthInput";
import AppAlert, { AlertType } from "../../components/common/AppAlert";
import { authApi } from "../../lib/api/auth.api";
import {
  ActionButton,
  Card,
  IntroCard,
  Page,
  SUCCESS,
} from "../../components/settings/settings";

const PASSWORD_MIN_LENGTH = 6;
const PASSWORD_MAX_LENGTH = 128;
const RULES: {
  label: string;
  test: (password: string, currentPassword: string) => boolean;
}[] = [
  {
    label: `At least ${PASSWORD_MIN_LENGTH} characters`,
    test: (password) => password.length >= PASSWORD_MIN_LENGTH,
  },
  {
    label: `No more than ${PASSWORD_MAX_LENGTH} characters`,
    test: (password) => password.length <= PASSWORD_MAX_LENGTH,
  },
  {
    label: "Different from current password",
    test: (password, currentPassword) => Boolean(password) && password !== currentPassword,
  },
];

type AlertState = {
  visible: boolean;
  type: AlertType;
  title: string;
  message?: string;
  onDone?: () => void;
};

// Extracts a readable message from a backend or network error
const getErrorMessage = (e: any, submittedPasswords: string[]): string => {
  const status = e?.response?.status;
  const msg = e?.response?.data?.message ?? e?.response?.data?.error;
  if (
    typeof msg === "string" &&
    msg.length > 0 &&
    !submittedPasswords.some(
      (secret) => secret && msg.toLowerCase().includes(secret.toLowerCase()),
    )
  ) return msg;
  if (status === 400 || status === 422)
    return "Check the password requirements and try again.";
  if (status === 401)
    return "Your current password is incorrect. Please try again.";
  if (status === 403)
    return "You aren't authorized to change this password. Please sign in again.";
  if (!e?.response)
    return "Can't reach the server. Check your internet and try again.";
  return "Something went wrong. Please try again.";
};

export default function ChangePassword() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);

  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  // bumped after success -> inputs remount (text + eye toggle reset)
  const [formKey, setFormKey] = useState(0);
  const [alertState, setAlertState] = useState<AlertState>({
    visible: false,
    type: "info",
    title: "",
  });
  const newPasswordRef = useRef<AuthInputRef>(null);
  const confirmPasswordRef = useRef<AuthInputRef>(null);

  const hasNext = next.length > 0;
  const passed = RULES.map((rule) => hasNext && rule.test(next, cur));
  const passedCount = passed.filter(Boolean).length;
  const validLength =
    next.length >= PASSWORD_MIN_LENGTH && next.length <= PASSWORD_MAX_LENGTH;
  const differsFromCurrent = next !== cur;
  const matches = confirm.length > 0 && confirm === next;

  // AuthInput shows errors inline next to the label, so keep them short.
  const errCur = tried && !cur ? "Enter current password" : undefined;
  const errNext =
    next.length > PASSWORD_MAX_LENGTH
      ? `Use no more than ${PASSWORD_MAX_LENGTH} characters`
      : next.length > 0 && next.length < PASSWORD_MIN_LENGTH
        ? `Use at least ${PASSWORD_MIN_LENGTH} characters`
        : next.length > 0 && !differsFromCurrent
          ? "Choose a password different from the current one"
          : tried && !next
            ? "Enter a new password"
            : undefined;
  const errConf =
    confirm.length > 0 && confirm !== next
      ? "Passwords don't match"
      : tried && !confirm
        ? "Confirm your new password"
        : undefined;

  const canSubmit =
    Boolean(cur) &&
    validLength &&
    differsFromCurrent &&
    Boolean(confirm) &&
    confirm === next &&
    !loading;

  const closeAlert = () => setAlertState((a) => ({ ...a, visible: false }));

  const submit = async () => {
    if (loading) return;
    setTried(true);
    if (
      !cur ||
      !validLength ||
      !differsFromCurrent ||
      confirm !== next
    ) {
      return;
    }

    setLoading(true);
    try {
      const result = await authApi.changePassword({
        currentPassword: cur,
        newPassword: next,
        confirmPassword: confirm,
      });
      Keyboard.dismiss();
      setCur("");
      setNext("");
      setConfirm("");
      setTried(false);
      setFormKey((k) => k + 1);

      if (result?.reauthRequired) {
        setAlertState({
          visible: true,
          type: "success",
          title: "Password updated",
          message:
            "Your password was updated and all sessions were signed out. Please sign in again.",
          onDone: () => router.replace("/auth/login" as never),
        });
        return;
      }

      await Promise.allSettled([
        authApi.getSecurityStatus(),
        authApi.getSessions(),
      ]);

      setAlertState({
        visible: true,
        type: "success",
        title: "Password updated",
        message:
          "Your password has been changed successfully. Other devices were signed out.",
        onDone: () => router.back(),
      });
    } catch (e: any) {
      setAlertState({
        visible: true,
        type: "error",
        title: "Couldn't update password",
        message: getErrorMessage(e, [cur, next, confirm]),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page
      compact
      icon="lock-closed-outline"
      title="Change Password"
      subtitle="Update your password to keep your account secure."
      footer={
        <View style={st.footerRow}>
          <ActionButton
            label={loading ? "Updating Password..." : "Update Password"}
            icon="lock-closed"
            loading={loading}
            disabled={!canSubmit || loading}
            flex={1}
            onPress={submit}
          />
        </View>
      }
    >
      <View style={st.stack}>
        <IntroCard
          icon="shield-checkmark"
          title="Keep your account secure"
          text="Use a strong, unique password that you don't use elsewhere. Changing your password signs out other active sessions."
        />

        {/* Current */}
        <View style={st.fieldSection}>
          <AuthInput
            key={`cur-${formKey}`}
            label="Current Password"
            isPassword
            leftIcon="key-outline"
            value={cur}
            onChangeText={setCur}
            error={errCur}
            hint={!cur ? "Required to verify your identity." : undefined}
            placeholder="Enter current password"
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="next"
            onSubmitEditing={() => newPasswordRef.current?.focus()}
          />
        </View>

        {/* New */}
        <View style={st.section}>
          <AuthInput
            key={`new-${formKey}`}
            ref={newPasswordRef}
            label="New Password"
            isPassword
            leftIcon="lock-closed-outline"
            value={next}
            onChangeText={setNext}
            error={errNext}
            hint={!next ? `Use ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} characters.` : undefined}
            placeholder="Create a new password"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            onSubmitEditing={() => confirmPasswordRef.current?.focus()}
          />

          {/* cancels AuthInput's marginBottom (12) */}
          <View style={st.pullUp}>
            <Card>
              <View style={st.requirementsHeader}>
                <SairaText style={st.strengthTitle}>Password requirements</SairaText>
                <SairaText style={[st.requirementCount, { color: p.muted }]}>
                  {passedCount}/{RULES.length} met
                </SairaText>
              </View>

              <View style={st.ruleDivider} />

              <View style={st.rules}>
                {RULES.map((r, i) => {
                  const ok = passed[i];
                  return (
                    <View key={r.label} style={st.rule}>
                      <Ionicons
                        name={ok ? "checkmark-circle" : "ellipse-outline"}
                        size={16}
                        color={ok ? SUCCESS : p.muted}
                      />
                      <SairaText
                        style={[st.ruleText, ok && { color: p.text }]}
                        numberOfLines={1}
                      >
                        {r.label}
                      </SairaText>
                    </View>
                  );
                })}
              </View>
            </Card>
          </View>
        </View>

        {/* Confirm */}
        <View style={st.confirmSection}>
          <AuthInput
            key={`confirm-${formKey}`}
            ref={confirmPasswordRef}
            label="Confirm New Password"
            isPassword
            leftIcon="shield-checkmark-outline"
            value={confirm}
            onChangeText={setConfirm}
            error={errConf}
            placeholder="Re-enter new password"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={submit}
            hint={!confirm && next ? "Re-enter your new password to continue." : undefined}
          />
          {matches && (
            <View style={st.matchRow}>
              <Ionicons name="checkmark-circle" size={14} color={SUCCESS} />
              <SairaText style={st.matchText}>Passwords match</SairaText>
            </View>
          )}
        </View>
      </View>

      <AppAlert
        visible={alertState.visible}
        type={alertState.type}
        title={alertState.title}
        message={alertState.message}
        dismissible={alertState.type !== "success"}
        buttons={[
          {
            text: alertState.type === "success" ? "Done" : "OK",
            variant: "primary",
            onPress: alertState.onDone,
          },
        ]}
        onClose={closeAlert}
      />
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    stack: { gap: 26 },
    section: { gap: 12 },
    // AuthInput has marginBottom: 12, so cancel the trailing gap
    fieldSection: { gap: 12, marginBottom: -12 },
    confirmSection: { gap: 0 },
    pullUp: { marginTop: -12 },

    footerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      width: "100%",
    },

    requirementsHeader: {
      paddingTop: 14,
      paddingBottom: 12,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    strengthTitle: {
      fontFamily: fonts.medium,
      fontSize: 13,
      lineHeight: 18,
      color: p.text,
      includeFontPadding: false,
    },
    requirementCount: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      lineHeight: 16,
      includeFontPadding: false,
    },

    ruleDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: p.line,
    },
    rules: {
      flexDirection: "row",
      flexWrap: "wrap",
      rowGap: 12,
      paddingVertical: 14,
    },
    rule: {
      width: "50%",
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingRight: 6,
    },
    ruleText: {
      flexShrink: 1,
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },

    matchRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginTop: -6,
      marginLeft: 2,
    },
    matchText: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      lineHeight: 16,
      color: SUCCESS,
      includeFontPadding: false,
    },
  });
