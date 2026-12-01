import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Keyboard, Share, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Text, fonts, usePalette, UiPalette } from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import {
  ActionButton,
  Banner,
  Hero,
  IntroCard,
  OtpInput,
  Page,
  SectionTitle,
} from "../../components/settings/settings";
import { apiErrorMessage, authApi } from "../../lib/api/auth.api";

export default function RecoveryCodes() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);

  const [checking, setChecking] = useState(true);
  const [twoFAEnabled, setTwoFAEnabled] = useState<boolean | null>(null);
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [done, setDone] = useState(false);
  const [apiErr, setApiErr] = useState<string | undefined>();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setChecking(true);
      authApi
        .get2FAStatus()
        .then((enabled) => {
          if (active) setTwoFAEnabled(enabled);
        })
        .catch(() => {
          if (active) setTwoFAEnabled(null);
        })
        .finally(() => {
          if (active) setChecking(false);
        });
      return () => {
        active = false;
      };
    }, []),
  );

  const errCode =
    tried && code.length !== 6 ? "Enter the 6-digit code" : apiErr;

  /* POST /auth/2fa/recovery-codes/regenerate { code } */
  const regenerate = async () => {
    if (loading) return;
    setTried(true);
    setApiErr(undefined);
    if (code.length !== 6) return;

    setLoading(true);
    try {
      const res = await authApi.regenerateRecoveryCodes({ code });
      const d = res?.data ?? res;
      const rc = d?.recoveryCodes ?? d?.backupCodes ?? d?.codes;
      setCodes(Array.isArray(rc) ? rc.map(String) : []);
      setCode("");
      setTried(false);
      Keyboard.dismiss();
    } catch (e: any) {
      setApiErr(apiErrorMessage(e, "Could not regenerate recovery codes."));
    } finally {
      setLoading(false);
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
      >
        <View style={st.loadingBox}>
          <ActivityIndicator size="small" color={p.primary} />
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
        footer={
          <ActionButton
            label="Set up two-factor"
            icon="shield-checkmark-outline"
            onPress={() => router.replace("/settings/two-factor-setup" as never)}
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
          <IntroCard
            icon="warning"
            tone="warn"
            title="Previous codes invalidated"
            text="Your old recovery codes no longer work. Each new code works once and won't be shown again."
          />

          <View style={st.section}>
            <SectionTitle title="Your backup codes" icon="key-outline" />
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
                text="No recovery codes were returned by the server."
              />
            )}
          </View>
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
              onPress: () => router.back(),
            },
          ]}
          onClose={() => setDone(false)}
        />
      </Page>
    );
  }

  return (
    <Page
      icon="document-text-outline"
      title="Recovery codes"
      subtitle="Regenerate backup codes"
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
            label={loading ? "Generating..." : "Regenerate codes"}
            icon="refresh-outline"
            flex={1.4}
            loading={loading}
            disabled={code.length !== 6}
            onPress={regenerate}
          />
        </View>
      }
    >
      <View style={st.stack}>
        <Hero
          icon="key"
          tone="warn"
          title="Replace your recovery codes?"
          text="Generating new recovery codes will immediately invalidate all previously saved backup codes."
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
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    loadingBox: {
      paddingVertical: 40,
      alignItems: "center",
      justifyContent: "center",
    },
    stack: { gap: 26 },
    section: { gap: 4 },
    footerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      width: "100%",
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
