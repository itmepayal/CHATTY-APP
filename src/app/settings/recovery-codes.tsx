import { SairaText } from "../../components/ui/SairaText";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Keyboard, Share, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Text, UiPalette, fonts, usePalette, secondaryFonts} from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import { RecoveryCodesPanel } from "../../components/security/RecoveryCodesPanel";
import {
  ActionButton,
  Banner,
  Hero,
  OtpInput,
  Page,
  SectionTitle,
} from "../../components/settings/settings";
import { apiErrorMessage, authApi } from "../../lib/api/auth.api";
import { parseRecoveryCodesData } from "../../lib/security/twoFactorHelpers";
import {
  twoFactorStore,
  useTwoFactorState,
} from "../../lib/security/twoFactorStore";

export default function RecoveryCodes() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);
  const tfState = useTwoFactorState();

  const [checking, setChecking] = useState(tfState.loadingStatus);
  const twoFAEnabled = tfState.twoFactorEnabled;
  const statusErr = tfState.statusError;

  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [loading, setLoading] = useState(false);

  const [codes, setCodes] = useState<string[] | null>(null);
  const [codesWarning, setCodesWarning] = useState<string | undefined>();
  const [done, setDone] = useState(false);
  const [apiErr, setApiErr] = useState<string | undefined>();

  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const confirmRegenRef = useRef(false);
  confirmRegenRef.current = confirmRegen;
  const loadingRef = useRef(false);
  loadingRef.current = loading;

  const resetScreenState = useCallback(() => {
    setCode("");
    setTried(false);
    setConfirmRegen(false);
    setLoading(false);
    setCodes(null);
    setCodesWarning(undefined);
    setDone(false);
    setApiErr(undefined);
    submittingRef.current = false;
  }, []);

  const goBackToSecurity = useCallback(() => {
    resetScreenState();
    router.replace("/settings/security" as never);
  }, [resetScreenState, router]);

  const handleBack = useCallback(() => {
    if (loadingRef.current) return true;
    if (confirmRegenRef.current) {
      setConfirmRegen(false);
      return true;
    }
    goBackToSecurity();
    return true;
  }, [goBackToSecurity]);

  const backRef = useRef(handleBack);
  backRef.current = handleBack;

  const loadStatus = useCallback(async () => {
    setChecking(true);
    try {
      await twoFactorStore.refreshStatus();
    } finally {
      if (mountedRef.current) setChecking(false);
    }
  }, []);

  const loadStatusRef = useRef(loadStatus);
  loadStatusRef.current = loadStatus;

  // Expo Router <Tabs> keeps mounted; scrub codes & transient input cleanly on blur
  useFocusEffect(
    useCallback(() => {
      mountedRef.current = true;
      void loadStatusRef.current();

      const sub = BackHandler?.addEventListener?.("hardwareBackPress", () =>
        backRef.current(),
      );

      return () => {
        mountedRef.current = false;
        sub?.remove?.();
        resetScreenState();
      };
    }, [resetScreenState]),
  );

  useEffect(() => resetScreenState, [resetScreenState]);

  const errCode =
    tried && code.length !== 6 ? "Enter the 6-digit code" : apiErr;

  const requestRegenerate = () => {
    if (loading || submittingRef.current) return;
    setTried(true);
    setApiErr(undefined);
    if (code.length !== 6) return;
    setConfirmRegen(true);
  };

  /* POST /auth/2fa/recovery-codes/regenerate { code } */
  const regenerate = async () => {
    if (loading || submittingRef.current || code.length !== 6) return;
    submittingRef.current = true;
    setLoading(true);
    setConfirmRegen(false);
    setApiErr(undefined);

    try {
      const res = await authApi.regenerateRecoveryCodes({ code });
      if (!mountedRef.current) return;
      const parsed = parseRecoveryCodesData(res);
      setCodes(parsed.recoveryCodes);
      setCodesWarning(parsed.warning);
      setCode("");
      setTried(false);
      Keyboard.dismiss();
    } catch (e: unknown) {
      if (!mountedRef.current) return;
      setApiErr(apiErrorMessage(e, "Could not regenerate recovery codes."));
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };

  const shareCodes = async () => {
    if (!codes?.length) return;
    try {
      await Share.share({
        message: `Chatty recovery codes\n\n${codes.join("\n")}`,
      });
    } catch {}
  };

  if (checking) {
    return (
      <Page
        icon="document-text-outline"
        title="Recovery codes"
        subtitle="Manage backup sign-in codes"
        onBack={() => {
          void handleBack();
        }}
      >
        <View style={st.loadingBox}>
          <ActivityIndicator size="small" color={p.primary} />
          <SairaText style={st.loadingText}>Checking two-factor status...</SairaText>
        </View>
      </Page>
    );
  }

  if (statusErr && twoFAEnabled === null) {
    return (
      <Page
        icon="document-text-outline"
        title="Recovery codes"
        subtitle="Unable to verify status"
        onBack={() => {
          void handleBack();
        }}
        footer={
          <ActionButton
            label="Retry"
            icon="refresh-outline"
            onPress={loadStatus}
          />
        }
      >
        <View style={st.stack}>
          <Banner tone="danger" text={statusErr} />
        </View>
      </Page>
    );
  }

  if (twoFAEnabled === false) {
    return (
      <Page
        icon="document-text-outline"
        title="Recovery codes"
        subtitle="Two-factor authentication required"
        onBack={() => {
          void handleBack();
        }}
        footer={
          <ActionButton
            label="Set up two-factor"
            icon="shield-checkmark-outline"
            onPress={() => router.push("/settings/two-factor-setup" as never)}
          />
        }
      >
        <Hero
          icon="shield-outline"
          tone="warn"
          title="Two-factor is not enabled"
          text="Enable two-factor authentication first to generate backup recovery codes."
        />
      </Page>
    );
  }

  if (codes !== null) {
    return (
      <Page
        icon="key-outline"
        title="New recovery codes"
        subtitle="Save these in a safe place"
        onBack={() => {
          void handleBack();
        }}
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
              label="I've saved them"
              icon="checkmark"
              flex={1.4}
              onPress={() => setDone(true)}
            />
          </View>
        }
      >
        <View style={st.stack}>
          <RecoveryCodesPanel
            codes={codes}
            warningTitle="Previous codes invalidated"
            warning={
              codesWarning ||
              "Your old recovery codes no longer work. Each new code works once and won't be shown again."
            }
            sectionTitle="Your backup codes"
            emptyMessage="No recovery codes were returned by the server."
          />
        </View>

        <AppAlert
          visible={done}
          type="success"
          title="Recovery codes saved"
          message="Your new backup recovery codes are active."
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

  return (
    <Page
      icon="document-text-outline"
      title="Recovery codes"
      subtitle="Regenerate backup codes"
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
            label={loading ? "Generating..." : "Regenerate codes"}
            icon="refresh-outline"
            flex={1.4}
            loading={loading}
            disabled={code.length !== 6}
            onPress={requestRegenerate}
          />
        </View>
      }
    >
      <View style={st.stack}>
        <Hero
          icon="key"
          tone="warn"
          title="Replace your recovery codes?"
          text="For your security, existing codes cannot be viewed again. Regenerating replaces all previous backup codes with a fresh set."
        />

        <View style={st.section}>
          <SectionTitle
            title="Verify with authenticator"
            icon="shield-checkmark-outline"
          />
          <OtpInput
            value={code}
            onChange={(v) => {
              setApiErr(undefined);
              setCode(v);
            }}
            error={errCode}
            hint="Enter the current 6-digit code from your authenticator app."
            disabled={loading}
            autoFocus
          />
        </View>
      </View>

      <AppAlert
        visible={confirmRegen}
        type="warning"
        title="Invalidate old recovery codes?"
        message="All previously saved recovery codes will immediately stop working once new codes are generated."
        dismissible={!loading}
        buttons={[
          {
            text: loading ? "Generating..." : "Regenerate",
            variant: "primary",
            onPress: regenerate,
          },
          {
            text: "Cancel",
            variant: "secondary",
            onPress: () => !loading && setConfirmRegen(false),
          },
        ]}
        onClose={() => !loading && setConfirmRegen(false)}
      />
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    loadingBox: {
      paddingVertical: 40,
      gap: 10,
      alignItems: "center",
      justifyContent: "center",
    },
    loadingText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      color: p.muted,
      includeFontPadding: false,
    },
    stack: { gap: 26 },
    section: { gap: 4 },
    footerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      width: "100%",
    },
  });
