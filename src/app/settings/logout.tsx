import React, { useCallback, useState } from "react";
import { View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import AppAlert from "../../components/common/AppAlert";
import { SairaText } from "../../components/ui/SairaText";
import {
  ActionButton,
  IntroCard,
  OptionRow,
  Page,
  SectionTitle,
  SettingsGroup,
} from "../../components/settings/settings";
import { apiErrorMessage, performLogout } from "../../lib/api/auth.api";
import { usePalette } from "../../components/ui";

type Scope = "this" | "all";

const OPTIONS: {
  value: Scope;
  label: string;
  sub: string;
  icon: "phone-portrait-outline" | "laptop-outline";
}[] = [
  {
    value: "this",
    label: "This device only",
    sub: "You'll stay signed in on other devices",
    icon: "phone-portrait-outline",
  },
  {
    value: "all",
    label: "This and all other devices",
    sub: "Every other session will be signed out",
    icon: "laptop-outline",
  },
];

export default function Logout() {
  const router = useRouter();
  const palette = usePalette();
  const [scope, setScope] = useState<Scope>("this");
  const [loading, setLoading] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [apiErr, setApiErr] = useState<string>();

  useFocusEffect(
    useCallback(() => {
      setLoading(false);
      setConfirmVisible(false);
      setApiErr(undefined);
      setScope("this");
    }, []),
  );

  const submit = async () => {
    if (loading) return;
    setLoading(true);
    setApiErr(undefined);
    try {
      await performLogout({ everywhere: scope === "all" });
      router.replace("/auth/login" as never);
    } catch (error: unknown) {
      setApiErr(apiErrorMessage(error, "Could not log out"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Page
        icon="log-out-outline"
        title="Log out"
        subtitle="End your session on Chatty"
        compact
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <ActionButton
              label="Cancel"
              variant="ghost"
              flex={1}
              disabled={loading}
              onPress={() => router.back()}
            />
            <ActionButton
              label="Sign Out"
              variant="danger"
              icon="log-out-outline"
              flex={1.4}
              disabled={loading}
              onPress={() => setConfirmVisible(true)}
            />
          </View>
        }
      >
        <View style={{ gap: 22 }}>
          <IntroCard
            icon="log-out-outline"
            tone="danger"
            title="Sign Out"
            text="Sign out of your Chatty account on this device."
          />

          <View style={{ gap: 10 }}>
            <SectionTitle
              title="Where to sign out"
              icon="shield-checkmark-outline"
            />
            <SettingsGroup compact>
              {OPTIONS.map((option, index) => (
                <OptionRow
                  key={option.value}
                  icon={option.icon}
                  label={option.label}
                  sub={option.sub}
                  selected={scope === option.value}
                  onPress={() => setScope(option.value)}
                  last={index === OPTIONS.length - 1}
                  disabled={loading}
                />
              ))}
            </SettingsGroup>
          </View>

          {apiErr ? (
            <SairaText style={{ color: palette.danger, textAlign: "center" }}>
              {apiErr}
            </SairaText>
          ) : null}
        </View>
      </Page>

      <AppAlert
        visible={confirmVisible}
        type="warning"
        title="Sign Out?"
        message="Are you sure you want to sign out of your Chatty account on this device?"
        sairaOnly
        dismissible={!loading}
        onClose={() => setConfirmVisible(false)}
        buttons={[
          { text: "Cancel", variant: "secondary" },
          {
            text: loading ? "Signing out..." : "Sign Out",
            variant: "danger",
            onPress: () => void submit(),
          },
        ]}
      />
    </>
  );
}
