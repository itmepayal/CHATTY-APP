import { SairaText } from "../../components/ui/SairaText";
import { RADIUS } from "../../theme/radius";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  Avatar,
  fonts,
  usePalette,
  UiPalette,
  secondaryFonts,
} from "../../components/ui";
import AuthInput from "../../components/forms/AuthInput";
import AppAlert from "../../components/common/AppAlert";
import {
  ActionButton,
  Banner,
  OtpInput,
  Page,
  SectionTitle,
  Setting,
  SettingsGroup,
} from "../../components/settings/settings";
import { authApi, apiErrorMessage } from "../../lib/api/auth.api";
import { userApi, type UserProfile } from "../../lib/api/user.api";
import { alpha } from "../../theme/theme";

type StatusState = "loading" | "ready" | "error";

export default function DeleteAccount() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);

  const [password, setPassword] = useState("");
  const [word, setWord] = useState("");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const [twoFA, setTwoFA] = useState(false);
  const [status, setStatus] = useState<StatusState>("loading");
  const [acknowledged, setAcknowledged] = useState(false);

  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);
  const [apiErr, setApiErr] = useState<string | undefined>();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const submitLock = useRef(false);
  const mounted = useRef(true);

  const loadStatus = useCallback(async () => {
    setStatus("loading");
    try {
      const enabled = await authApi.get2FAStatus();
      if (!mounted.current) return;
      if (typeof enabled !== "boolean") {
        setStatus("error");
        return;
      }
      setTwoFA(enabled);
      setStatus("ready");
    } catch {
      if (mounted.current) setStatus("error");
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const statusLoad = setTimeout(() => void loadStatus(), 0);
    return () => {
      clearTimeout(statusLoad);
      mounted.current = false;
    };
  }, [loadStatus]);

  useEffect(() => {
    let active = true;
    void userApi
      .getProfile()
      .then((user) => {
        if (active) setProfile(user);
      })
      .catch(() => {
        if (active) setProfile(null);
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const wordOk = word.trim().toUpperCase() === "DELETE";
  const passOk = password.length > 0;
  const codeOk = !twoFA
    ? true
    : useRecovery
      ? code.trim().length >= 10
      : code.length === 6;

  const valid = passOk && wordOk && codeOk && acknowledged;

  const passErr = tried && !passOk ? "Enter your password" : undefined;
  const wordErr = tried && !wordOk ? "Type DELETE to continue" : undefined;
  const codeErr =
    tried && !codeOk
      ? useRecovery
        ? "Enter your full recovery code"
        : "Enter the 6-digit code"
      : undefined;

  const askConfirm = () => {
    if (loading || status !== "ready") return;
    setTried(true);
    setApiErr(undefined);
    if (!valid) return;
    Keyboard.dismiss();
    setConfirm(true);
  };

  const submit = async () => {
    if (loading || submitLock.current) return;
    submitLock.current = true;
    setLoading(true);
    setApiErr(undefined);

    try {
      await authApi.deleteAccount({
        confirmation: "DELETE",
        password,
        code: twoFA ? code : undefined,
        useRecoveryCode: twoFA ? useRecovery : undefined,
      });
      setConfirm(false);
      setDone(true);
    } catch (e: any) {
      setConfirm(false);
      setApiErr(apiErrorMessage(e, "Could not delete your account"));
    } finally {
      submitLock.current = false;
      setLoading(false);
    }
  };

  const toggleRecovery = () => {
    setUseRecovery((v) => !v);
    setCode("");
    setTried(false);
    setApiErr(undefined);
    setFormKey((k) => k + 1);
  };

  const name = profileLoading
    ? "Loading account..."
    : profile?.fullName?.trim() || "Name unavailable";
  const contact = profileLoading
    ? "Please wait"
    : profile?.email?.trim() || profile?.phone?.trim() || "Contact unavailable";

  return (
    <Page
      icon="trash-outline"
      title="Delete Account"
      subtitle="Permanently remove your account and associated data"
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
            label="Delete My Account"
            variant="danger"
            icon="trash-outline"
            flex={1.4}
            loading={loading}
            disabled={loading || status !== "ready" || !valid}
            onPress={askConfirm}
          />
        </View>
      }
    >
      <View style={st.stack}>
        <View style={st.section}>
          <SectionTitle title="Account information" icon="person-outline" />
          <SettingsGroup compact>
            <Setting
              leading={
                profile?.avatar?.url ? (
                  <Avatar
                    name={profile.fullName || undefined}
                    uri={profile.avatar.url}
                    tint={[alpha(p.primary, 0.12), p.primary]}
                    size={42}
                  />
                ) : (
                  <View style={st.avatarFallback}>
                    <Ionicons
                      name="person-outline"
                      size={20}
                      color={p.primary}
                    />
                  </View>
                )
              }
              label={name}
              sub={contact}
              labelNumberOfLines={2}
              subNumberOfLines={2}
              right={
                profileLoading ? (
                  <ActivityIndicator size="small" color={p.primary} />
                ) : undefined
              }
              last
            />
          </SettingsGroup>
        </View>

        <View style={st.section}>
          <SectionTitle
            title="Before you delete your account"
            icon="alert-circle-outline"
          />
          <SettingsGroup compact>
            <Setting
              icon="person-circle-outline"
              label="Account and profile information"
              sub="Your account will be permanently removed."
            />
            <Setting
              icon="chatbubbles-outline"
              label="Chats and messages"
              sub="Direct messages and messages sent by you will be removed."
            />
            <Setting
              icon="people-outline"
              label="Group memberships"
              sub="You will be removed from groups you belong to."
            />
            <Setting
              icon="phone-portrait-outline"
              label="Active sessions"
              sub="All sessions for this account will be ended."
              last
            />
          </SettingsGroup>
        </View>

        <SettingsGroup>
          <View style={st.warningContent}>
            <View style={st.warningIcon}>
              <Ionicons name="warning-outline" size={18} color={p.danger} />
            </View>
            <View style={st.warningText}>
              <SairaText style={st.warningTitle}>
                Permanent Account Deletion
              </SairaText>
              <SairaText style={st.body}>
                Deleting your account may permanently remove your account and
                associated information.
              </SairaText>
            </View>
          </View>
        </SettingsGroup>

        {!!apiErr && <Banner tone="danger" text={apiErr} />}

        <View style={st.section}>
          <SectionTitle
            title="Confirm deletion"
            icon="shield-checkmark-outline"
          />
          <SettingsGroup compact>
            <Setting
              icon="lock-closed-outline"
              label="Verify your identity"
              sub="Enter your password and type DELETE to continue."
              last
            />

            <View style={st.fields}>
              <AuthInput
                label="Password"
                leftIcon="lock-closed-outline"
                value={password}
                onChangeText={(t: string) => {
                  setApiErr(undefined);
                  setTried(true);
                  setPassword(t);
                }}
                error={passErr}
                placeholder="Enter your password"
                autoCapitalize="none"
                secureTextEntry
              />

              <AuthInput
                label="Type DELETE to confirm"
                leftIcon="create-outline"
                value={word}
                onChangeText={(t: string) => {
                  setApiErr(undefined);
                  setTried(true);
                  setWord(t);
                }}
                error={wordErr}
                placeholder="DELETE"
                autoCapitalize="characters"
              />

              {status === "loading" && (
                <View style={st.statusRow}>
                  <ActivityIndicator size="small" color={p.primary} />
                  <SairaText style={st.body}>
                    Checking security settings...
                  </SairaText>
                </View>
              )}

              {status === "error" && (
                <View>
                  <Banner
                    tone="danger"
                    text="Could not check your security settings."
                  />
                  <Pressable
                    accessibilityRole="button"
                    style={st.link}
                    onPress={() => void loadStatus()}
                  >
                    <SairaText style={st.linkText}>Try again</SairaText>
                  </Pressable>
                </View>
              )}

              {status === "ready" && twoFA && (
                <View style={st.twoFA}>
                  {useRecovery ? (
                    <AuthInput
                      key={`code-${formKey}`}
                      label="Recovery code"
                      leftIcon="key-outline"
                      value={code}
                      onChangeText={(t: string) => {
                        setApiErr(undefined);
                        setTried(true);
                        setCode(t);
                      }}
                      error={codeErr}
                      placeholder="xxxxx-xxxxx"
                      autoCapitalize="none"
                      maxLength={11}
                    />
                  ) : (
                    <>
                      <SairaText style={st.fieldLabel}>
                        Authenticator code
                      </SairaText>
                      <OtpInput
                        key={`otp-${formKey}`}
                        value={code}
                        onChange={(v) => {
                          setApiErr(undefined);
                          setTried(true);
                          setCode(v);
                        }}
                        error={codeErr}
                        disabled={loading}
                      />
                    </>
                  )}

                  <Pressable
                    accessibilityRole="button"
                    style={st.link}
                    disabled={loading}
                    onPress={toggleRecovery}
                  >
                    <SairaText style={st.linkText}>
                      {useRecovery
                        ? "Use authenticator code instead"
                        : "Use a recovery code instead"}
                    </SairaText>
                  </Pressable>
                </View>
              )}
            </View>

            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: acknowledged, disabled: loading }}
              accessibilityLabel="I understand that deleting my account may permanently remove my account and associated data."
              disabled={loading}
              onPress={() => {
                setAcknowledged((value) => !value);
                setTried(true);
              }}
              style={({ pressed }) => [
                st.acknowledgement,
                pressed && { opacity: 0.75 },
              ]}
            >
              <View style={[st.checkbox, acknowledged && st.checkboxChecked]}>
                {acknowledged ? (
                  <Ionicons name="checkmark" size={14} color={p.onPrimary} />
                ) : null}
              </View>
              <SairaText style={st.acknowledgementText}>
                I understand that deleting my account may permanently remove my
                account and associated data.
              </SairaText>
            </Pressable>
            {!valid && status === "ready" ? (
              <SairaText style={st.helperText}>
                Complete the verification fields and acknowledge the
                consequences to continue.
              </SairaText>
            ) : null}
          </SettingsGroup>
        </View>
      </View>

      {/* Final confirm */}
      <AppAlert
        visible={confirm}
        type="warning"
        title="Are you absolutely sure?"
        message="This action may permanently delete your account and associated data. It may not be reversible."
        sairaOnly
        dismissible={false}
        buttons={[
          {
            text: "Cancel",
            variant: "secondary",
            onPress: () => !loading && setConfirm(false),
          },
          {
            text: loading ? "Deleting..." : "Confirm Delete",
            variant: "danger",
            onPress: submit,
          },
        ]}
        onClose={() => {}}
      />

      {/* Success */}
      <AppAlert
        visible={done}
        type="success"
        title="Account deleted"
        message="Your account has been permanently deleted."
        dismissible={false}
        buttons={[
          {
            text: "Done",
            variant: "primary",
            onPress: () => router.replace("/auth/login" as never),
          },
        ]}
        onClose={() => setDone(false)}
      />
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    stack: { gap: 20 },
    section: { gap: 0 },
    footerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      width: "100%",
    },
    avatarFallback: {
      width: 42,
      height: 42,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: alpha(p.primary, 0.12),
    },
    body: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      lineHeight: 18,
      color: p.muted,
      includeFontPadding: false,
    },

    warningContent: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
      paddingVertical: 14,
    },
    warningIcon: {
      width: 34,
      height: 34,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.danger, 0.12),
      alignItems: "center",
      justifyContent: "center",
    },
    warningText: {
      flex: 1,
      minWidth: 0,
      gap: 3,
    },
    warningTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 19,
      color: p.danger,
      includeFontPadding: false,
    },
    fields: { gap: 4, paddingHorizontal: 0, paddingTop: 6 },
    statusRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    twoFA: { gap: 8 },
    acknowledgement: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 10,
      paddingHorizontal: 0,
      paddingTop: 14,
      paddingBottom: 10,
    },
    checkbox: {
      width: 20,
      height: 20,
      marginTop: 1,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: p.surface,
    },
    checkboxChecked: {
      borderColor: p.danger,
      backgroundColor: p.danger,
    },
    acknowledgementText: {
      flex: 1,
      fontFamily: secondaryFonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.text2,
      includeFontPadding: false,
    },
    helperText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
      paddingHorizontal: 0,
      paddingBottom: 12,
      includeFontPadding: false,
    },
    fieldLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      lineHeight: 18,
      color: p.text,
      includeFontPadding: false,
    },
    link: { alignSelf: "center", paddingVertical: 12, paddingHorizontal: 16 },
    linkText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      lineHeight: 18,
      color: p.primary,
      includeFontPadding: false,
    },
  });
