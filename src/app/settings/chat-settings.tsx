import React, { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { usePalette } from "../../components/ui";
import GiftStoreDialog, {
  type GiftDialogConfig,
} from "../../components/gifts/GiftStoreDialog";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  ScreenHeader,
  SectionTitle,
  SettingsFooter,
  SettingsGroup,
  ToggleRow,
  useSettingsStyles,
} from "../../components/settings/settings";
import ChatPreferencesSkeleton from "../../components/settings/ChatPreferencesSkeleton";
import { type ChatPreferences } from "../../lib/api/chatPreferences.api";
import {
  chatPreferencesStore,
  useChatPreferences,
} from "../../lib/chat/chatPreferencesStore";

const PREFS: {
  key: keyof ChatPreferences;
  title: string;
  detail: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    key: "enterToSend",
    title: "Enter to send",
    detail: "Press Enter to send a message instead of adding a new line.",
    icon: "return-down-back-outline",
  },
  {
    key: "largeEmoji",
    title: "Large emoji",
    detail: "Show messages containing only emoji at a larger size.",
    icon: "happy-outline",
  },
  {
    key: "autoScroll",
    title: "Auto-scroll to new messages",
    detail: "Keep the latest messages in view as a conversation updates.",
    icon: "arrow-down-circle-outline",
  },
];

export default function ChatSettingsScreen() {
  const p = usePalette();
  const s = useSettingsStyles();
  const state = useChatPreferences();
  const [dialog, setDialog] = useState<GiftDialogConfig | null>(null);
  const dirty =
    state.draft.enterToSend !== state.original.enterToSend ||
    state.draft.largeEmoji !== state.original.largeEmoji ||
    state.draft.autoScroll !== state.original.autoScroll;

  useEffect(() => {
    void chatPreferencesStore.load();
  }, []);

  const reset = () =>
    setDialog({
      title: "Reset chat settings?",
      message:
        "Restore the default values for all chat preferences? You can review them before saving.",
      tone: "confirm",
      actions: [
        { label: "Cancel", kind: "secondary" },
        {
          label: "Reset",
          onPress: () => chatPreferencesStore.resetDraft(),
        },
      ],
    });

  const save = async () => {
    if (!state.loaded) return;
    const saved = await chatPreferencesStore.save();
    if (saved) {
      setDialog({
        title: "Preferences saved",
        message: "Your chat preferences have been updated.",
        tone: "success",
      });
    }
  };

  if (!state.loaded && !state.error) {
    return <ChatPreferencesSkeleton />;
  }

  return (
    <View style={[s.safe, { backgroundColor: p.bg }]}>
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1 }}>
        <StatusBar style={p.isDarkBg ? "light" : "dark"} />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScreenHeader
            icon="chatbubble-ellipses"
            title="Chat Preferences"
            subtitle="Manage how messages look and behave"
            right={
              <HeaderPill
                icon="refresh"
                label="Reset"
                onPress={reset}
                accessibilityLabel="Reset chat settings to defaults"
              />
            }
          />
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={[s.content, s.contentCompact]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={state.loading && state.loaded}
                onRefresh={() => void chatPreferencesStore.load()}
                tintColor={p.primary}
                colors={[p.primary]}
              />
            }
          >
            {state.loaded ? (
              <>
                <View style={styles.sectionHeading}>
                  <SectionTitle
                    title="Message composer & reading"
                    icon="chatbubble-ellipses-outline"
                    hint={dirty ? "Unsaved changes" : "All changes saved"}
                    sairaOnly
                  />
                </View>
                <SettingsGroup compact>
                  {PREFS.slice(0, 2).map((item, index) => (
                    <ToggleRow
                      key={item.key}
                      icon={item.icon}
                      label={item.title}
                      sub={item.detail}
                      value={state.draft[item.key]}
                      disabled={state.saving}
                      onValueChange={(value) =>
                        chatPreferencesStore.set(item.key, value)
                      }
                      last={index === 1}
                    />
                  ))}
                </SettingsGroup>

                <Gap size={20} />
                <SectionTitle
                  title="Message behavior"
                  icon="options-outline"
                  sairaOnly
                />
                <SettingsGroup compact>
                  <ToggleRow
                    icon={PREFS[2].icon}
                    label={PREFS[2].title}
                    sub={PREFS[2].detail}
                    value={state.draft[PREFS[2].key]}
                    disabled={state.saving}
                    onValueChange={(value) =>
                      chatPreferencesStore.set(PREFS[2].key, value)
                    }
                    last
                  />
                </SettingsGroup>
              </>
            ) : (
              <View style={styles.errorState}>
                <Banner
                  tone="danger"
                  text={state.error ?? "Could not load chat preferences."}
                  sairaOnly
                />
                <ActionButton
                  label="Try again"
                  icon="refresh"
                  onPress={() => void chatPreferencesStore.load()}
                  flex={1}
                />
              </View>
            )}
            {state.loaded && state.error ? (
              <View style={styles.saveError}>
                <Banner tone="danger" text={state.error} sairaOnly />
              </View>
            ) : null}
          </ScrollView>
          {state.loaded ? (
            <SettingsFooter>
              <ActionButton
                label="Reset defaults"
                onPress={reset}
                variant="ghost"
                flex={1}
              />
              <ActionButton
                label="Save changes"
                onPress={() => void save()}
                icon="checkmark"
                loading={state.saving}
                disabled={!dirty || state.saving || !state.loaded}
                flex={1}
              />
            </SettingsFooter>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
      <GiftStoreDialog config={dialog} onDismiss={() => setDialog(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeading: { marginBottom: 12 },
  errorState: { gap: 14 },
  saveError: { marginTop: 14 },
});
