import { SairaText } from "../../components/ui/SairaText";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Text, UiPalette, fonts, usePalette, secondaryFonts} from "../../components/ui";
import AuthInput from "../../components/forms/AuthInput";
import {
  ActionButton,
  Banner,
  Hero,
  OtpInput,
  Page,
} from "../../components/settings/settings";
import { authApi, apiErrorMessage } from "../../lib/api/auth.api";
import {
  isExpiredChallengeError,
  isValidRecoveryCodeInput,
  normalizeRecoveryCodeInput,
} from "../../lib/security/twoFactorHelpers";

export default function TwoFactorLogin() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);
  const params = useLocalSearchParams<{
    challengeToken?: string;
    accountType?: string;
  }>();

  const challengeToken = Array.isArray(params.challengeToken)
    ? params.challengeToken[0]
    : params.challengeToken;

  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [apiErr, setApiErr] = useState<string | undefined>();
  const [challengeExpired, setChallengeExpired] = useState(false);

  const submittingRef = useRef(false);

  useEffect(
    () => () => {
      setCode("");
    },
    [],
  );

  const valid = useRecovery
    ? isValidRecoveryCodeInput(code)
    : code.length === 6;

  const err =
    tried && !valid
      ? useRecovery
        ? "Enter your full recovery code (e.g. XXXXX-XXXXX)"
        : "Enter the 6-digit code"
      : apiErr;

  const hasValidToken =
    typeof challengeToken === "string" && challengeToken.length > 0;

  /* POST /auth/2fa/verify-login { challengeToken, code, useRecoveryCode } */
  const verify = async () => {
    if (loading || submittingRef.current) return;
    setTried(true);
    setApiErr(undefined);

    if (!hasValidToken) {
      setChallengeExpired(true);
      setApiErr("Your sign-in session expired. Please log in again.");
      return;
    }

    if (!valid) return;

    submittingRef.current = true;
    setLoading(true);
    try {
      await authApi.verify2FALogin({
        challengeToken,
        code: useRecovery ? normalizeRecoveryCodeInput(code) : code.trim(),
        useRecoveryCode: useRecovery,
      });
      setCode("");
      Keyboard.dismiss();
      router.replace("/chats" as never);
    } catch (e: unknown) {
      if (isExpiredChallengeError(e)) {
        setChallengeExpired(true);
      }
      setApiErr(apiErrorMessage(e, "Invalid code. Please try again."));
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const toggle = () => {
    if (loading) return;
    setUseRecovery((v) => !v);
    setCode("");
    setTried(false);
    setApiErr(undefined);
    setFormKey((k) => k + 1);
  };

  return (
    <Page
      icon="shield-checkmark-outline"
      title="Two-step verification"
      subtitle="Confirm it's really you"
      footer={
        <View style={st.footerCol}>
          {challengeExpired || !hasValidToken ? (
            <ActionButton
              label="Return to login"
              icon="log-in-outline"
              onPress={() => router.replace("/auth/login" as never)}
            />
          ) : (
            <ActionButton
              label={loading ? "Verifying..." : "Verify and sign in"}
              icon="shield-checkmark"
              loading={loading}
              disabled={!valid}
              onPress={verify}
            />
          )}
          <ActionButton
            label={
              useRecovery
                ? "Use authenticator code instead"
                : "Use a recovery code instead"
            }
            variant="ghost"
            disabled={loading || challengeExpired || !hasValidToken}
            onPress={toggle}
          />
        </View>
      }
    >
      <View style={st.stack}>
        <Hero
          icon={useRecovery ? "key" : "shield-checkmark"}
          title={
            useRecovery ? "Enter a recovery code" : "Enter your 6-digit code"
          }
          text={
            useRecovery
              ? "Enter one of the backup codes you saved when you set up two-factor. Each code works once."
              : "Open your authenticator app and enter the current code for Chatty."
          }
        />

        {(!hasValidToken || challengeExpired) && (
          <Banner
            tone="danger"
            text={
              apiErr ||
              "Your verification session has expired. Return to login and sign in again."
            }
          />
        )}

        <View>
          {useRecovery ? (
            <AuthInput
              key={`code-${formKey}`}
              label="Recovery code"
              leftIcon="key-outline"
              value={code}
              onChangeText={(t: string) => {
                setApiErr(undefined);
                setCode(normalizeRecoveryCodeInput(t));
              }}
              error={err}
              placeholder="XXXXX-XXXXX"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={14}
              editable={!loading && hasValidToken && !challengeExpired}
            />
          ) : (
            <>
              <OtpInput
                key={`otp-${formKey}`}
                value={code}
                onChange={(v) => {
                  setApiErr(undefined);
                  setCode(v);
                }}
                error={err}
                disabled={loading || !hasValidToken || challengeExpired}
                autoFocus
              />
              <SairaText style={st.hint}>The code refreshes every 30 seconds.</SairaText>
            </>
          )}
        </View>
      </View>
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    stack: { gap: 28 },
    footerCol: { gap: 10, width: "100%" },
    hint: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
      textAlign: "center",
      marginTop: 10,
      includeFontPadding: false,
    },
  });
