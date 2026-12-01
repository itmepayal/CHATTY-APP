import React, { useEffect, useMemo, useState } from "react";
import { Image, Keyboard, Share, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import QRCode from "react-native-qrcode-svg";
import { alpha } from "../../theme/theme";
import { Text, fonts, usePalette, UiPalette } from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import {
  ActionButton,
  Banner,
  Card,
  Hero,
  IntroCard,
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

const LABELS = ["Scan", "Backup"];

const groupSecret = (s: string) =>
  s
    .replace(/\s+/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();

export default function AdminMfaEnroll() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);
  const params = useLocalSearchParams<{
    enrollmentToken?: string;
    secret?: string;
  }>();

  const pending = getPendingAdminMfa();
  const paramToken = Array.isArray(params.enrollmentToken)
    ? params.enrollmentToken[0]
    : params.enrollmentToken;
  const paramSecret = Array.isArray(params.secret)
    ? params.secret[0]
    : params.secret;

  const enrollmentToken = pending?.enrollmentToken ?? paramToken ?? "";
  const qrImage = pending?.qrCodeDataUrl;
  const secret = pending?.secret ?? paramSecret ?? "";
  const otpauthUri = secret
    ? `otpauth://totp/Chatty:Admin?secret=${encodeURIComponent(secret)}&issuer=Chatty`
    : undefined;

  const [step, setStep] = useState<1 | 2>(1);
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  const [codes, setCodes] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [apiErr, setApiErr] = useState<string | undefined>();

  useEffect(() => {
    return () => {
      // Clear ephemeral challenge if user leaves before enrolling.
      if (step === 1) clearPendingAdminMfa();
    };
  }, [step]);

  const errCode =
    tried && code.length !== 6 ? "Enter the 6-digit code" : apiErr;

  const submit = async () => {
    if (loading) return;
    setTried(true);
    setApiErr(undefined);

    if (!enrollmentToken) {
      setApiErr("Your admin enrollment session expired. Please sign in again.");
      return;
    }

    if (code.length !== 6) return;

    setLoading(true);
    try {
      const res = await authApi.enrollAdminMfa({
        enrollmentToken,
        code,
      });
      const d = res?.data ?? res;
      const rc = d?.recoveryCodes ?? d?.backupCodes;
      if (Array.isArray(rc)) {
        setCodes(rc.map(String));
      }
      Keyboard.dismiss();
      setStep(2);
    } catch (e: any) {
      setApiErr(
        apiErrorMessage(e, "Could not complete MFA enrollment. Try again."),
      );
    } finally {
      setLoading(false);
    }
  };

  const shareCodes = async () => {
    try {
      await Share.share({
        message: `Chatty Admin recovery codes\n\n${codes.join("\n")}`,
      });
    } catch {}
  };

  const backToLogin = () => {
    clearPendingAdminMfa();
    router.replace("/auth/login" as never);
  };

  if (step === 1) {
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
              flex={1}
              disabled={loading}
              onPress={backToLogin}
            />
            <ActionButton
              label={loading ? "Enrolling..." : "Verify & finish"}
              icon="shield-checkmark"
              flex={1.4}
              loading={loading}
              disabled={!enrollmentToken || code.length !== 6}
              onPress={submit}
            />
          </View>
        }
      >
        <View style={st.stack}>
          <StepProgress step={1} labels={LABELS} />

          <Hero
            icon="shield-checkmark"
            title="Set up administrator MFA"
            text="Administrator accounts must enroll two-factor authentication before accessing the platform."
          />

          {!enrollmentToken && (
            <Banner
              tone="danger"
              text="Enrollment session expired. Return to login and sign in again."
            />
          )}

          {(qrImage || otpauthUri || !!secret) && (
            <Card>
              <View style={st.qrWrap}>
                <View style={st.qrBox}>
                  {qrImage ? (
                    <Image
                      source={{ uri: qrImage }}
                      style={{ width: 176, height: 176 }}
                      resizeMode="contain"
                      accessibilityLabel="Admin MFA QR code"
                    />
                  ) : otpauthUri ? (
                    <QRCode value={otpauthUri} size={176} />
                  ) : (
                    <View style={st.qrEmpty}>
                      <Ionicons name="qr-code-outline" size={40} color="#999" />
                    </View>
                  )}
                </View>
                <Text style={st.qrCaption}>
                  Scan this QR code with your authenticator app
                </Text>
                {!!secret && (
                  <>
                    <Text style={st.or}>
                      Can&apos;t scan? Enter this setup key manually
                    </Text>
                    <Text selectable style={st.secret}>
                      {groupSecret(secret)}
                    </Text>
                  </>
                )}
              </View>
            </Card>
          )}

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
              disabled={loading || !enrollmentToken}
              autoFocus
            />
          </View>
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

        <IntroCard
          icon="warning"
          tone="warn"
          title="Keep these safe"
          text="Each recovery code can be used once if you lose access to your authenticator app. You won't see them again."
        />

        <View style={st.section}>
          <SectionTitle title="Your recovery codes" icon="key-outline" />
          {codes.length ? (
            <View style={st.grid}>
              {codes.map((c) => (
                <View key={c} style={st.codeChip}>
                  <Text selectable style={st.code}>
                    {c}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <Banner
              tone="warn"
              text="Enrollment completed. No recovery codes were returned."
            />
          )}
        </View>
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
            onPress: () => router.replace("/chats" as never),
          },
        ]}
        onClose={() => setDone(false)}
      />
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    stack: { gap: 26 },
    section: { gap: 4 },
    footerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      width: "100%",
    },
    qrWrap: { alignItems: "center", gap: 12, paddingVertical: 20 },
    qrBox: {
      padding: 14,
      backgroundColor: "#fff",
      borderRadius: 18,
      borderWidth: 1,
      borderColor: p.line,
    },
    qrEmpty: {
      width: 176,
      height: 176,
      alignItems: "center",
      justifyContent: "center",
    },
    qrCaption: {
      fontFamily: fonts.medium,
      fontSize: 13,
      color: p.text,
      textAlign: "center",
    },
    or: {
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.muted,
      marginTop: 4,
    },
    secret: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      letterSpacing: 1.5,
      color: p.text,
      backgroundColor: alpha(p.muted, 0.12),
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 12,
      overflow: "hidden",
      textAlign: "center",
    },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 },
    codeChip: {
      flexBasis: "48%",
      flexGrow: 1,
      paddingVertical: 13,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      alignItems: "center",
    },
    code: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      letterSpacing: 1,
      color: p.text,
    },
  });
