import { SairaText } from "../../components/ui/SairaText";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Keyboard, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Text, UiPalette, fonts, usePalette, secondaryFonts} from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import {
  ActionButton,
  Banner,
  Hero,
  OtpInput,
  Page,
  SectionTitle,
} from "../../components/settings/settings";
import {
  twoFactorStore,
  useTwoFactorState,
} from "../../lib/security/twoFactorStore";

export default function TwoFactorDisable() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);
  const tfState = useTwoFactorState();

  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [done, setDone] = useState(false);

  const loading = tfState.phase === "disabling";
  const mountedRef = useRef(true);
  const confirmDisableRef = useRef(false);
  confirmDisableRef.current = confirmDisable;
  const loadingRef = useRef(false);
  loadingRef.current = loading;

  const resetState = useCallback(() => {
    setCode("");
    setTried(false);
    setConfirmDisable(false);
    setDone(false);
    twoFactorStore.clearError();
  }, []);

  const goBackToSecurity = useCallback(() => {
    resetState();
    router.replace("/settings/security" as never);
  }, [resetState, router]);

  const handleBack = useCallback(() => {
    if (loadingRef.current) return true;
    if (confirmDisableRef.current) {
      setConfirmDisable(false);
      return true;
    }
    goBackToSecurity();
    return true;
  }, [goBackToSecurity]);

  const backRef = useRef(handleBack);
  backRef.current = handleBack;

  useFocusEffect(
    useCallback(() => {
      mountedRef.current = true;
      twoFactorStore.clearError();
      void twoFactorStore.refreshStatus();

      const sub = BackHandler?.addEventListener?.("hardwareBackPress", () =>
        backRef.current(),
      );
      return () => {
        mountedRef.current = false;
        sub?.remove?.();
        resetState();
      };
    }, [resetState]),
  );

  useEffect(() => resetState, [resetState]);

  const errCode =
    tried && code.length !== 6 ? "Enter the 6-digit code" : tfState.error;

  const requestDisable = () => {
    if (loadingRef.current) return;
    setTried(true);
    twoFactorStore.clearError();
    if (code.length !== 6) return;
    setConfirmDisable(true);
  };

  /* POST /auth/2fa/disable -> refetches GET /auth/check -> clears all setup/recovery state */
  const submit = async () => {
    if (loadingRef.current || code.length !== 6) return;

    setConfirmDisable(false);
    const ok = await twoFactorStore.confirmDisable(code);
    if (!mountedRef.current) return;
    if (ok) {
      setCode("");
      setTried(false);
      Keyboard.dismiss();
      setDone(true);
    }
  };

  if (tfState.twoFactorEnabled === false && !done) {
    return (
      <Page
        icon="shield-outline"
        title="Turn off two-factor"
        subtitle="Two-factor is already off"
        onBack={() => {
          void handleBack();
        }}
        footer={
          <ActionButton
            label="Back to security"
            icon="shield-checkmark"
            onPress={goBackToSecurity}
          />
        }
      >
        <View style={st.stack}>
          <Banner
            tone="info"
            text="Two-step verification is not currently enabled on this account."
          />
        </View>
      </Page>
    );
  }

  return (
    <Page
      icon="shield-outline"
      title="Turn off two-factor"
      subtitle="Your account will be less secure"
      onBack={() => {
        void handleBack();
      }}
      footer={
        <View style={st.footerRow}>
          <ActionButton
            label="Cancel"
            variant="ghost"
            flex={1}
            disabled={loading}
            onPress={() => {
              void handleBack();
            }}
          />
          <ActionButton
            label={loading ? "Turning off..." : "Turn off"}
            variant="danger"
            icon="shield-outline"
            flex={1.4}
            loading={loading}
            disabled={code.length !== 6 || loading}
            onPress={requestDisable}
          />
        </View>
      }
    >
      <View style={st.stack}>
        <Hero
          icon="warning"
          tone="danger"
          title="Are you sure?"
          text="Without two-factor, anyone who knows your password can sign in to your account."
        />

        <View style={st.fieldSection}>
          <SectionTitle
            title="Verify it's you"
            icon="shield-checkmark-outline"
          />
          <OtpInput
            value={code}
            onChange={(v) => {
              twoFactorStore.clearError();
              setCode(v);
            }}
            error={errCode}
            disabled={loading}
          />
          <SairaText style={st.hint}>
            Enter the current 6-digit code from your authenticator app. Recovery
            codes can&apos;t be used here.
          </SairaText>
        </View>
      </View>

      <AppAlert
        visible={confirmDisable}
        type="warning"
        title="Disable two-factor authentication?"
        message="You will no longer need a verification code when signing in. You can re-enable it anytime in security settings."
        dismissible={!loading}
        buttons={[
          {
            text: loading ? "Turning off..." : "Disable 2FA",
            variant: "primary",
            onPress: submit,
          },
          {
            text: "Cancel",
            variant: "secondary",
            onPress: () => !loading && setConfirmDisable(false),
          },
        ]}
        onClose={() => !loading && setConfirmDisable(false)}
      />

      <AppAlert
        visible={done}
        type="success"
        title="Two-factor turned off"
        message="Your account is no longer protected by two-step verification."
        dismissible={false}
        buttons={[
          {
            text: "Done",
            variant: "primary",
            onPress: goBackToSecurity,
          },
        ]}
        onClose={goBackToSecurity}
      />
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    stack: { gap: 32 },
    fieldSection: { gap: 4 },
    footerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      width: "100%",
    },
    hint: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
      textAlign: "center",
      marginTop: 4,
      includeFontPadding: false,
    },
  });
