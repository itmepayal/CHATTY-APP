import React, { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Share, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Text, UiPalette, fonts, usePalette } from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import { RecoveryCodesPanel } from "../../components/security/RecoveryCodesPanel";
import { TwoFactorQrCard } from "../../components/security/TwoFactorQrCard";
import {
  ActionButton,
  Banner,
  Hero,
  OtpInput,
  Page,
  SectionTitle,
  StepProgress,
} from "../../components/settings/settings";
import {
  apiErrorMessage,
  authApi,
  clearPendingAdminMfa,
  getPendingAdminMfa,
} from "../../lib/api/auth.api";
import {
  isExpiredChallengeError,
  normalizeManualKey,
  parseRecoveryCodesData,
} from "../../lib/security/twoFactorHelpers";

const LABELS = ["Scan", "Backup"];

export default function AdminMfaEnroll() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);
  const params = useLocalSearchParams<{
    enrollmentToken?: string;
  }>();

  // Keep secret & QR strictly in ephemeral memory (never URL params)
  const [initialChallenge, setInitialChallenge] = useState(() =>
    getPendingAdminMfa(),
  );

  const paramToken = Array.isArray(params.enrollmentToken)
    ? params.enrollmentToken[0]
    : params.enrollmentToken;

  const enrollmentToken =
    initialChallenge?.enrollmentToken ??
    (typeof paramToken === "string" ? paramToken : "");

  const [step, setStep] = useState<1 | 2>(1);
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  const [codes, setCodes] = useState<string[]>([]);
  const [codesWarning, setCodesWarning] = useState<string | undefined>();
  const [done, setDone] = useState(false);
  const [apiErr, setApiErr] = useState<string | undefined>();
  const [sessionExpired, setSessionExpired] = useState(false);

  const submittingRef = useRef(false);

  const qrImage = initialChallenge?.qrCodeDataUrl;
  const secret = normalizeManualKey(initialChallenge?.secret);
  const otpauthUri = secret
    ? `otpauth://totp/Chatty:Admin?secret=${encodeURIComponent(secret)}&issuer=Chatty`
    : undefined;

  useEffect(
    () => () => {
      setCode("");
      setCodes([]);
    },
    [],
  );

  const errCode =
    tried && code.length !== 6 ? "Enter the 6-digit code" : apiErr;

  /* POST /auth/2fa/enroll-admin-mfa { enrollmentToken, code } */
  const submit = async () => {
    if (loading || submittingRef.current) return;
    setTried(true);
    setApiErr(undefined);

    if (!enrollmentToken) {
      setSessionExpired(true);
      setApiErr("Your admin enrollment session expired. Please sign in again.");
      return;
    }

    if (code.length !== 6) return;

    submittingRef.current = true;
    setLoading(true);
    try {
      const res = await authApi.enrollAdminMfa({
        enrollmentToken,
        code,
      });
      const parsed = parseRecoveryCodesData(res);
      setCodes(parsed.recoveryCodes);
      setCodesWarning(parsed.warning);

      // Scrub ephemeral challenge & TOTP code once enrollment is confirmed
      setInitialChallenge(null);
      setCode("");
      setTried(false);

      Keyboard.dismiss();
      setStep(2);
    } catch (e: unknown) {
      if (isExpiredChallengeError(e)) {
        setSessionExpired(true);
      }
      setApiErr(
        apiErrorMessage(e, "Could not complete MFA enrollment. Try again."),
      );
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const shareCodes = async () => {
    if (!codes.length) return;
    try {
      await Share.share({
        message: `Chatty Admin recovery codes\n\n${codes.join("\n")}`,
      });
    } catch {}
  };

  const backToLogin = () => {
    clearPendingAdminMfa();
    setInitialChallenge(null);
    setCode("");
    setCodes([]);
    router.replace("/auth/login" as never);
  };

  const finishAdminAuth = () => {
    setCodes([]);
    setCodesWarning(undefined);
    setDone(false);
    router.replace("/chats" as never);
  };

  if (step === 1) {
    const expired = !enrollmentToken || sessionExpired;
    return (
      <Page
        icon="shield-checkmark-outline"
        title="Admin MFA required"
        subtitle="Mandatory security enrollment"
        footer={
          <View style={st.footerRow}>
            <ActionButton
              label="Back to login"
              variant="ghost"
              flex={expired ? 1 : 1}
              disabled={loading}
              onPress={backToLogin}
            />
            {!expired ? (
              <ActionButton
                label={loading ? "Enrolling..." : "Verify & finish"}
                icon="shield-checkmark"
                flex={1.4}
                loading={loading}
                disabled={code.length !== 6}
                onPress={submit}
              />
            ) : null}
          </View>
        }
      >
        <View style={st.stack}>
          <StepProgress step={1} labels={LABELS} />

          <Hero
            icon="shield-checkmark"
            title="Set up administrator MFA"
            text="Administrator accounts must enroll two-factor authentication before accessing the platform. Enrollment cannot be skipped."
          />

          {expired && (
            <Banner
              tone="danger"
              text={
                apiErr ||
                "Enrollment session expired. Return to login and sign in again."
              }
            />
          )}

          {!expired && (qrImage || otpauthUri || !!secret) && (
            <TwoFactorQrCard
              qrCodeUrl={qrImage}
              otpauthUrl={otpauthUri}
              manualKey={secret}
              caption="Scan this QR code with your authenticator app"
              accessibilityLabel="Administrator MFA QR code"
            />
          )}

          {!expired ? (
            <View style={st.section}>
              <SectionTitle
                title="Enter the 6-digit code"
                icon="keypad-outline"
              />
              <OtpInput
                value={code}
                onChange={(v) => {
                  setApiErr(undefined);
                  setCode(v);
                }}
                error={errCode}
                hint="The code refreshes every 30 seconds."
                disabled={loading}
                autoFocus
              />
            </View>
          ) : null}
        </View>
      </Page>
    );
  }

  return (
    <Page
      icon="key-outline"
      title="Save recovery codes"
      subtitle="Step 2 of 2"
      footer={
        <View style={st.footerRow}>
          <ActionButton
            label="Share codes"
            variant="ghost"
            icon="share-outline"
            flex={1}
            disabled={!codes.length}
            onPress={shareCodes}
          />
          <ActionButton
            label="Continue"
            icon="checkmark"
            flex={1.4}
            onPress={() => setDone(true)}
          />
        </View>
      }
    >
      <View style={st.stack}>
        <StepProgress step={2} labels={LABELS} />

        <RecoveryCodesPanel
          codes={codes}
          warning={codesWarning}
          sectionTitle="Your recovery codes"
          emptyMessage="Enrollment completed. No recovery codes were returned."
          shareTitle="Chatty Admin recovery codes"
        />
      </View>

      <AppAlert
        visible={done}
        type="success"
        title="Admin MFA enrolled"
        message="Two-factor authentication is now active on your administrator account."
        dismissible={false}
        buttons={[
          {
            text: "Continue",
            variant: "primary",
            onPress: finishAdminAuth,
          },
        ]}
        onClose={finishAdminAuth}
      />
    </Page>
  );
}

const makeStyles = (_p: UiPalette) =>
  StyleSheet.create({
    stack: { gap: 26 },
    section: { gap: 4 },
    footerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      width: "100%",
    },
  });
