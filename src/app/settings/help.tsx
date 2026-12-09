import React, { useState } from "react";
import { Linking, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../../components/ui/SairaText";
import { usePalette } from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import {
  ActionButton,
  Body,
  IntroCard,
  NavRow,
  Page,
  SectionTitle,
  Segmented,
  Setting,
  SettingsGroup,
  useSettingsStyles,
} from "../../components/settings/settings";

const SUPPORT_EMAIL = "support@chatty.app";
const HELP_CENTER_URL = "https://chatty.app/help";
const APP_VERSION = "1.0.0";

const CATEGORIES = ["All", "Account", "Privacy", "Chats", "Alerts"] as const;
type Category = (typeof CATEGORIES)[number];

type Faq = {
  id: string;
  category: Exclude<Category, "All">;
  icon:
    | "key-outline"
    | "shield-checkmark-outline"
    | "person-remove-outline"
    | "chatbubble-ellipses-outline"
    | "notifications-outline"
    | "trash-outline";
  q: string;
  a: string;
};

const FAQS: Faq[] = [
  {
    id: "reset",
    category: "Account",
    icon: "key-outline",
    q: "How do I reset my password?",
    a: "Go to Settings → Account & Security → Password. If you can't sign in, tap “Forgot password” on the login screen and we'll email you a reset link.",
  },
  {
    id: "2fa",
    category: "Account",
    icon: "shield-checkmark-outline",
    q: "How do I turn on two-factor?",
    a: "Open Settings → Account & Security → Two-factor and scan the QR code with any authenticator app. Enter the 6-digit code to finish.",
  },
  {
    id: "block",
    category: "Privacy",
    icon: "person-remove-outline",
    q: "How do I block someone?",
    a: "Open the chat, tap the contact name at the top and choose Block. You can manage blocked people from Settings → Privacy.",
  },
  {
    id: "disappearing",
    category: "Chats",
    icon: "chatbubble-ellipses-outline",
    q: "What are disappearing messages?",
    a: "Messages that delete themselves after the time you choose. Turn them on from the chat menu or Settings → Chat settings.",
  },
  {
    id: "notif",
    category: "Alerts",
    icon: "notifications-outline",
    q: "I'm not getting notifications",
    a: "Check that Push notifications is on in Settings, and that Chatty is allowed to send notifications in your phone's system settings.",
  },
  {
    id: "delete",
    category: "Account",
    icon: "trash-outline",
    q: "How do I delete my account?",
    a: "Go to Settings → Account & Security and scroll to the bottom. Deleting your account removes your chats and can't be undone.",
  },
];

export default function HelpSupport() {
  const palette = usePalette();
  const styles = useSettingsStyles();
  const [category, setCategory] = useState<Category>("All");
  const [openId, setOpenId] = useState<string | null>(null);
  const [linkErr, setLinkErr] = useState<string | null>(null);

  const filteredFaqs = FAQS.filter(
    (faq) => category === "All" || faq.category === category,
  );

  const openLink = (url: string, errorMessage: string) => {
    void Linking.openURL(url).catch(() => setLinkErr(errorMessage));
  };
  const emailSupport = (subject: string) =>
    openLink(
      `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`,
      `Could not open your email app. Write to us at ${SUPPORT_EMAIL}.`,
    );
  const selectCategory = (value: Category) => {
    setCategory(value);
    setOpenId(null);
  };

  return (
    <>
      <Page
        icon="help-circle-outline"
        title="Help & Support"
        subtitle="Answers and ways to reach our team"
        footer={
          <ActionButton
            label="Report a problem"
            variant="primary"
            icon="bug-outline"
            onPress={() => emailSupport("Problem report - Chatty")}
          />
        }
      >
        <View style={{ gap: 22 }}>
          <IntroCard
            icon="help-buoy"
            title="How can we help?"
            text="Browse common questions or contact the Chatty support team."
          />

          <View style={{ gap: 10 }}>
            <SectionTitle title="Help topics" icon="chatbubbles-outline" />
            <Segmented<Category>
              value={category}
              onChange={selectCategory}
              options={CATEGORIES.map((value) => ({ value, label: value }))}
              accentThumb
            />

            <SettingsGroup compact>
              {filteredFaqs.map((faq, index) => {
                const isOpen = openId === faq.id;
                return (
                  <Setting
                    key={faq.id}
                    icon={faq.icon}
                    label={faq.q}
                    onPress={() => setOpenId(isOpen ? null : faq.id)}
                    accessibilityLabel={faq.q}
                    last={index === filteredFaqs.length - 1 && !isOpen}
                    right={
                      <Ionicons
                        name={isOpen ? "chevron-up" : "chevron-down"}
                        size={16}
                        color={palette.muted}
                      />
                    }
                  >
                    {isOpen ? (
                      <View
                        style={{
                          paddingLeft: 48,
                          paddingRight: 4,
                          paddingBottom: 12,
                        }}
                      >
                        <Body>{faq.a}</Body>
                      </View>
                    ) : null}
                  </Setting>
                );
              })}
            </SettingsGroup>
          </View>

          <View style={{ gap: 10 }}>
            <SectionTitle title="Contact support" icon="headset-outline" />
            <SettingsGroup compact>
              <NavRow
                icon="mail-outline"
                label="Email support"
                sub={SUPPORT_EMAIL}
                onPress={() => emailSupport("Chatty Support")}
              />
              <NavRow
                icon="globe-outline"
                label="Help center"
                sub="Guides and tutorials"
                last
                onPress={() =>
                  openLink(HELP_CENTER_URL, "Could not open the Help Center.")
                }
              />
            </SettingsGroup>
          </View>

          <View style={{ alignItems: "center", gap: 4 }}>
            <SairaText style={styles.settingSub}>
              Chatty v{APP_VERSION}
            </SairaText>
            <SairaText style={styles.settingSub}>
              We usually reply within 24 hours.
            </SairaText>
          </View>
        </View>
      </Page>

      <AppAlert
        visible={!!linkErr}
        type="error"
        title="Could not open link"
        message={linkErr ?? undefined}
        buttons={[{ text: "OK", variant: "primary" }]}
        onClose={() => setLinkErr(null)}
      />
    </>
  );
}
