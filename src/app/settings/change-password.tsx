import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useMemo, useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { alpha } from "../../theme/theme";
import { Text, fonts, usePalette, UiPalette, secondaryFonts} from "../../components/ui";
import AuthInput from "../../components/forms/AuthInput";
import AppAlert, { AlertType } from "../../components/common/AppAlert";
import { authApi } from "../../lib/api/auth.api";
import {
  ActionButton,
  Card,
  DANGER,
  IntroCard,
  Page,
  SectionTitle,
  SUCCESS,
  WARN,
} from "../../components/settings/settings";

const RULES: { label: string; test: (p: string) => boolean }[] = [
  { label: "8+ characters", test: (p) => p.length >= 8 },
  {
    label: "Upper & lowercase",
    test: (p) => /[A-Z]/.test(p) && /[a-z]/.test(p),
  },
  { label: "At least one number", test: (p) => /\d/.test(p) },
  { label: "At least one symbol", test: (p) => /[^A-Za-z0-9]/.test(p) },
];
const LABELS = ["Too weak", "Weak", "Okay", "Good", "Strong"];
// index 0 is resolved from the palette (p.line) at render time
const STRENGTH_COLORS = [null, DANGER, WARN, "#10B981", SUCCESS] as const;

type AlertState = {
  visible: boolean;
  type: AlertType;
  title: string;
  message?: string;
  onDone?: () => void;
};

// Extracts a readable message from a backend or network error
const getErrorMessage = (e: any): string => {
  const status = e?.response?.status;
  const msg = e?.response?.data?.message ?? e?.response?.data?.error;
  if (typeof msg === "string" && msg.length > 0) return msg;
  if (status === 400 || status === 401 || status === 403)
    return "Your current password looks incorrect. Please try again.";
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

  const passed = RULES.map((r) => r.test(next));
  const sc = passed.filter(Boolean).length;
  const hasNext = next.length > 0;
  const scColor = STRENGTH_COLORS[sc] ?? p.line;
  const matches = confirm.length > 0 && confirm === next;

  // AuthInput shows errors inline next to the label, so keep them short.
  const errCur = tried && !cur ? "Enter current password" : undefined;
  const errNext =
    tried && next.length < 8
      ? "Use at least 8 characters"
      : tried && next.length > 128
        ? "Use at most 128 characters"
        : tried && next === cur
          ? "Must differ from current"
          : undefined;
  const errConf =
    tried && confirm !== next ? "Passwords don't match" : undefined;

  const canSubmit = !!cur && !!next && !!confirm;

  const closeAlert = () => setAlertState((a) => ({ ...a, visible: false }));

  const submit = async () => {
    if (loading) return;
    setTried(true);
    if (
      !cur ||
      next.length < 8 ||
      next.length > 128 ||
      next === cur ||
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
        message: getErrorMessage(e),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page
      icon="lock-closed-outline"
      title="Change password"
      subtitle="Keep your account secure"
      footer={
        <View style={st.footerRow}>
          <ActionButton
            label="Cancel"
            variant="ghost"
            flex={1}
            disabled={loading}
            onPress={() => router.back()}
          />
          <ActionButton
            label={loading ? "Changing..." : "Change password"}
            icon="shield-checkmark"
            flex={1.4}
            loading={loading}
            disabled={!canSubmit}
            onPress={submit}
          />
        </View>
      }
    >
      <View style={st.stack}>
        <IntroCard
          icon="shield-checkmark"
          title="Protect your account"
          text="Use a password you don't use anywhere else. Avoid names, birthdays and common words."
        />

        {/* Current */}
        <View style={st.fieldSection}>
          <SectionTitle title="Verify it's you" icon="key-outline" />
          <AuthInput
            key={`cur-${formKey}`}
            label="Current password"
            isPassword
            leftIcon="key-outline"
            value={cur}
            onChangeText={setCur}
            error={errCur}
            placeholder="Enter current password"
            autoComplete="current-password"
            textContentType="password"
          />
        </View>

        {/* New */}
        <View style={st.section}>
          <SectionTitle title="New password" icon="lock-closed-outline" />
          <AuthInput
            key={`new-${formKey}`}
            label="New password"
            isPassword
            leftIcon="lock-closed-outline"
            value={next}
            onChangeText={setNext}
            error={errNext}
            placeholder="Create a new password"
            autoComplete="new-password"
            textContentType="newPassword"
          />

          {/* cancels AuthInput's marginBottom (12) */}
          <View style={st.pullUp}>
            <Card>
              <View style={st.strength}>
                <View style={st.strengthHead}>
                  <SairaText style={st.strengthTitle}>Password strength</SairaText>
                  <View
                    style={[
                      st.chip,
                      {
                        backgroundColor: hasNext
                          ? alpha(scColor, 0.14)
                          : alpha(p.muted, 0.12),
                      },
                    ]}
                  >
                    <SairaText
                      style={[
                        st.chipText,
                        { color: hasNext && sc > 0 ? scColor : p.muted },
                      ]}
                    >
                      {hasNext ? LABELS[sc] : "Not set"}
                    </SairaText>
                  </View>
                </View>

                <View style={st.bars}>
                  {[1, 2, 3, 4].map((i) => (
                    <View
                      key={i}
                      style={[
                        st.bar,
                        {
                          backgroundColor:
                            hasNext && i <= sc ? scColor : p.line,
                        },
                      ]}
                    />
                  ))}
                </View>
              </View>

              <View style={st.ruleDivider} />

              <View style={st.rules}>
                {RULES.map((r, i) => {
                  const ok = hasNext && passed[i];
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
            label="Confirm new password"
            isPassword
            leftIcon="shield-checkmark-outline"
            value={confirm}
            onChangeText={setConfirm}
            error={errConf}
            placeholder="Re-enter new password"
            autoComplete="new-password"
            textContentType="newPassword"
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

    strength: { paddingTop: 14, paddingBottom: 14, gap: 12 },
    strengthHead: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    strengthTitle: {
      fontFamily: fonts.medium,
      fontSize: 13,
      lineHeight: 18,
      color: p.text,
      includeFontPadding: false,
    },
    chip: {
      paddingHorizontal: 10,
      height: 24,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    chipText: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      lineHeight: 16,
      includeFontPadding: false,
    },
    bars: { flexDirection: "row", gap: 6 },
    bar: { flex: 1, height: 5, borderRadius: RADIUS.full },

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
