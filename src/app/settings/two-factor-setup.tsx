import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Keyboard, Share, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { alpha } from "../../theme/theme";
import { UiPalette, fonts, usePalette, secondaryFonts } from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import { RecoveryCodesPanel } from "../../components/security/RecoveryCodesPanel";
import { TwoFactorQrCard } from "../../components/security/TwoFactorQrCard";
import {
  ActionButton,
  Banner,
  Card,
  IntroCard,
  OtpInput,
  Page,
  SectionTitle,
  StepProgress,
} from "../../components/settings/settings";
import {
  twoFactorStore,
  useTwoFactorState,
} from "../../lib/security/twoFactorStore";

const LABELS = ["Start", "Scan", "Backup"];

export default function TwoFactorSetup() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);
  const tfState = useTwoFactorState();

  // Tracks whether the user is currently viewing Step 1 overview vs Step 2 QR/OTP
  const [viewStep, setViewStep] = useState<1 | 2>(1);
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState(false);

  const mountedRef = useRef(true);
  const phaseRef = useRef(tfState.phase);
  phaseRef.current = tfState.phase;
  const viewStepRef = useRef(viewStep);
  viewStepRef.current = viewStep;

  const isSetupLoading = tfState.phase === "setup_pending";
  const isVerifying = tfState.phase === "verification_pending";
  const isBusy = isSetupLoading || isVerifying || tfState.loadingStatus;
  const busyRef = useRef(false);
  busyRef.current = isSetupLoading || isVerifying;

  const hasPreparedSetup = Boolean(
    !tfState.setupExpired &&
      tfState.twoFactorEnabled !== true &&
      (tfState.qrCodeUrl || tfState.otpauthUrl || tfState.manualKey),
  );
  const alreadyEnabled =
    tfState.twoFactorEnabled === true &&
    tfState.phase !== "recovery_codes_shown";

  const resetLocalAndStore = useCallback(() => {
    setViewStep(1);
    setCode("");
    setTried(false);
    setDone(false);
    twoFactorStore.clearTransientSetup();
  }, []);

  const goToSecurity = useCallback(() => {
    if (phaseRef.current === "recovery_codes_shown") {
      twoFactorStore.acknowledgeRecoveryCodes();
    } else {
      twoFactorStore.clearTransientSetup();
    }
    setViewStep(1);
    setCode("");
    setTried(false);
    setDone(false);
    router.replace("/settings/security" as never);
  }, [router]);

  const handleHeaderOrHardwareBack = useCallback(() => {
    if (busyRef.current) return true;

    if (
      viewStepRef.current === 2 &&
      phaseRef.current !== "recovery_codes_shown"
    ) {
      // Return cleanly to Step 1 without discarding the current attempt's prepared QR/key
      setViewStep(1);
      setTried(false);
      twoFactorStore.clearError();
      return true;
    }

    goToSecurity();
    return true;
  }, [goToSecurity]);

  const backHandlerRef = useRef(handleHeaderOrHardwareBack);
  backHandlerRef.current = handleHeaderOrHardwareBack;

  // Expo Router <Tabs> keeps screens mounted across blur; reset transient setup/codes state on blur
  useFocusEffect(
    useCallback(() => {
      mountedRef.current = true;
      twoFactorStore.clearTransientSetup();
      setViewStep(1);
      setCode("");
      setTried(false);
      setDone(false);
      void twoFactorStore.refreshStatus();

      const sub = BackHandler?.addEventListener?.("hardwareBackPress", () =>
        backHandlerRef.current(),
      );

      return () => {
        mountedRef.current = false;
        sub?.remove?.();
        resetLocalAndStore();
      };
    }, [resetLocalAndStore]),
  );

  // Scrub temporary setup secrets/codes from memory on unmount
  useEffect(() => resetLocalAndStore, [resetLocalAndStore]);

  const errCode =
    tried && code.length !== 6 ? "Enter the 6-digit code" : tfState.error;

  /* POST /auth/2fa/setup -> QR + manual key (never enables 2FA or jumps to Recovery Codes) */
  const startSetup = async () => {
    if (busyRef.current) return;
    twoFactorStore.clearError();
    const ok = await twoFactorStore.startSetup();
    if (!mountedRef.current) return;
    if (ok) {
      setCode("");
      setTried(false);
      setViewStep(2);
    }
  };

  /* POST /auth/2fa/enable + status refetch -> confirms enabled before showing Step 3 recovery codes */
  const verify = async () => {
    if (busyRef.current) return;
    setTried(true);
    twoFactorStore.clearError();
    if (code.length !== 6) return;

    const ok = await twoFactorStore.confirmEnable(code);
    if (!mountedRef.current) return;
    if (ok) {
      setCode("");
      setTried(false);
      Keyboard.dismiss();
    }
  };

  const shareCodes = async () => {
    if (!tfState.recoveryCodes.length) return;
    try {
      await Share.share({
        message: `Chatty recovery codes\n\n${tfState.recoveryCodes.join("\n")}`,
      });
    } catch {}
  };

  const stepRow = (
    n: number,
    icon: keyof typeof Ionicons.glyphMap,
    title: string,
    text: string,
    last?: boolean,
  ) => (
    <View key={n} style={[st.stepRow, !last && st.stepRowDivider]}>
      <View style={st.stepIcon}>
        <Ionicons name={icon} size={18} color={p.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <SairaText style={st.stepTitle}>{title}</SairaText>
        <SairaText style={st.stepText}>{text}</SairaText>
      </View>
      <SairaText style={st.stepIndex}>{n}</SairaText>
    </View>
  );

  /* ---------------- Step 3: Backend-confirmed enabled -> Recovery Codes ---------------- */
  if (tfState.phase === "recovery_codes_shown") {
    return (
      <Page
        icon="shield-checkmark-outline"
        title="Two-factor authentication"
        subtitle="Save your backup codes"
        onBack={() => {
          void handleHeaderOrHardwareBack();
        }}
        footer={
          <View style={st.footerRow}>
            <ActionButton
              label="Share codes"
              variant="ghost"
              icon="share-outline"
              flex={1}
              disabled={!tfState.recoveryCodes.length}
              onPress={shareCodes}
            />
            <ActionButton
              label="I've saved them"
              icon="checkmark"
              flex={1.4}
              onPress={() => setDone(true)}
            />
          </View>
        }
      >
        <View style={st.stack}>
          <StepProgress step={3} labels={LABELS} />

          <IntroCard
            icon="shield-checkmark"
            tone="success"
            title="Two-factor authentication enabled"
            text="Your account is protected. Save these one-time recovery codes somewhere secure."
          />

          <RecoveryCodesPanel
            codes={tfState.recoveryCodes}
            warning={tfState.recoveryWarning}
            sectionTitle="Your codes"
            emptyMessage="Two-factor enabled, but no recovery codes were returned."
          />
        </View>

        <AppAlert
          visible={done}
          type="success"
          title="Two-factor enabled"
          message="Your account is now protected with two-step verification."
          dismissible={false}
          buttons={[
            {
              text: "Done",
              variant: "primary",
              onPress: goToSecurity,
            },
          ]}
          onClose={goToSecurity}
        />
      </Page>
    );
  }

  /* ---------------- Step 2: Scan QR / Manual Key & Verify OTP ---------------- */
  if (
    viewStep === 2 &&
    (tfState.phase === "authenticator_ready" ||
      tfState.phase === "verification_pending")
  ) {
    return (
      <Page
        icon="shield-checkmark-outline"
        title="Two-factor authentication"
        subtitle="Connect your authenticator app"
        onBack={() => {
          void handleHeaderOrHardwareBack();
        }}
        footer={
          tfState.setupExpired ? (
            <View style={st.footerRow}>
              <ActionButton
                label="Back"
                variant="ghost"
                flex={1}
                disabled={isSetupLoading}
                onPress={() => {
                  void handleHeaderOrHardwareBack();
                }}
              />
              <ActionButton
                label={isSetupLoading ? "Restarting..." : "Restart setup"}
                icon="refresh-outline"
                flex={1.4}
                loading={isSetupLoading}
                onPress={startSetup}
              />
            </View>
          ) : (
            <View style={st.footerRow}>
              <ActionButton
                label="Back"
                variant="ghost"
                flex={1}
                disabled={isVerifying}
                onPress={() => {
                  void handleHeaderOrHardwareBack();
                }}
              />
              <ActionButton
                label={isVerifying ? "Verifying..." : "Enable two-factor"}
                icon="checkmark"
                flex={1.4}
                loading={isVerifying}
                disabled={code.length !== 6}
                onPress={verify}
              />
            </View>
          )
        }
      >
        <View style={st.stack}>
          <StepProgress step={2} labels={LABELS} />

          <SectionTitle
            title="Authenticator app"
            icon="phone-portrait-outline"
          />
          <TwoFactorQrCard
            qrCodeUrl={tfState.qrCodeUrl}
            otpauthUrl={tfState.otpauthUrl}
            manualKey={tfState.manualKey}
            caption="Scan this code with your authenticator app"
          />

          <View style={st.section}>
            <SectionTitle title="Verify your authenticator" icon="keypad-outline" />
            <Card>
              <SairaText style={st.verificationDescription}>
                Enter the verification code generated by your authenticator app.
              </SairaText>
              <OtpInput
                value={code}
                onChange={(v) => {
                  twoFactorStore.clearError();
                  setCode(v);
                }}
                error={errCode}
                hint="The code changes every 30 seconds."
                disabled={isVerifying}
              />
            </Card>
          </View>
        </View>
      </Page>
    );
  }

  /* ---------------- Step 1: Overview / Start or Continue Setup ---------------- */
  return (
    <Page
      icon="shield-checkmark-outline"
      title="Two-factor authentication"
      subtitle="Add an extra layer of account security"
      onBack={() => {
        void handleHeaderOrHardwareBack();
      }}
      footer={
        <View style={st.footerRow}>
          <ActionButton
            label="Cancel"
            variant="ghost"
            flex={1}
            disabled={isSetupLoading}
            onPress={() => {
              void handleHeaderOrHardwareBack();
            }}
          />
          {alreadyEnabled ? (
            <ActionButton
              label="Back to security"
              icon="shield-checkmark"
              flex={1.4}
              onPress={goToSecurity}
            />
          ) : (
            <ActionButton
              label={
                isSetupLoading
                  ? "Starting..."
                  : hasPreparedSetup
                    ? "Continue setup"
                    : "Start setup"
              }
              icon="shield-checkmark"
              flex={1.4}
              loading={isSetupLoading}
              disabled={isBusy}
              onPress={startSetup}
            />
          )}
        </View>
      }
    >
      <View style={st.stack}>
        <StepProgress step={1} labels={LABELS} />

        <IntroCard
          icon="shield-checkmark-outline"
          title="Secure your account"
          text="Add an additional verification step when signing in. Use an authenticator app to generate your sign-in codes."
        />

        {alreadyEnabled && (
          <Banner
            tone="info"
            text="Two-step verification is already enabled."
          />
        )}

        {!!tfState.error && !alreadyEnabled && (
          <Banner tone="danger" text={tfState.error} />
        )}

        <View>
          <SectionTitle title="Setup steps" icon="list-outline" />
          <Card>
            {stepRow(
              1,
              "qr-code-outline",
              "Scan the setup key",
              "Use your authenticator app.",
            )}
            {stepRow(
              2,
              "keypad-outline",
              "Enter the 6-digit code",
              "Confirms the app is paired properly.",
            )}
            {stepRow(
              3,
              "key-outline",
              "Save recovery codes",
              "Keep a set of one-time backup codes safely.",
              true,
            )}
          </Card>
        </View>
      </View>
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    stack: { gap: 20 },
    section: { gap: 4 },
    verificationDescription: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.muted,
      marginBottom: 12,
      includeFontPadding: false,
    },
    footerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      width: "100%",
    },

    stepRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 14,
    },
    stepRowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
    },
    stepIcon: {
      width: 36,
      height: 36,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: alpha(p.primary, 0.1),
    },
    stepTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      lineHeight: 18,
      color: p.text,
      includeFontPadding: false,
    },
    stepText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 16,
      color: p.muted,
      marginTop: 2,
      includeFontPadding: false,
    },
    stepIndex: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      color: p.muted,
      includeFontPadding: false,
    },
  });
