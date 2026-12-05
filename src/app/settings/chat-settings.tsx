import { RADIUS } from "../../theme/radius";
import React, { useEffect } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../../components/ui/SairaText";
import { usePalette } from "../../components/ui";
import { alpha } from "../../theme/theme";
import {
  ActionButton,
  Gap,
  HeaderPill,
  ScreenHeader,
  SectionTitle,
  SettingsFooter,
  SettingsGroup,
  ToggleRow,
  useSettingsStyles,
} from "../../components/settings/settings";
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
  const dirty =
    state.draft.enterToSend !== state.original.enterToSend ||
    state.draft.largeEmoji !== state.original.largeEmoji ||
    state.draft.autoScroll !== state.original.autoScroll;

  useEffect(() => {
    void chatPreferencesStore.load();
  }, []);

  const reset = () =>
    Alert.alert(
      "Reset chat settings?",
      "Restore the default values for all chat preferences? You can review them before saving.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset",
          style: "destructive",
          onPress: () => chatPreferencesStore.resetDraft(),
        },
      ],
    );

  const save = async () => {
    if (!state.loaded) return;
    const saved = await chatPreferencesStore.save();
    if (saved) Alert.alert("Saved", "Your chat preferences have been updated.");
  };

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
            title="Chat"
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
            contentContainerStyle={s.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.sectionHeading}>
              <SectionTitle
                title="Message composer & reading"
                icon="chatbubble-ellipses-outline"
              />
              <View
                style={[
                  styles.unsaved,
                  {
                    backgroundColor: alpha(dirty ? p.primary : p.online, 0.12),
                  },
                ]}
              >
                <View
                  style={[
                    styles.dot,
                    { backgroundColor: dirty ? p.primary : p.online },
                  ]}
                />
                <SairaText
                  style={{ color: dirty ? p.primary : p.online, fontSize: 11 }}
                >
                  {dirty ? "Unsaved changes" : "All changes saved"}
                </SairaText>
              </View>
            </View>

            <SettingsGroup>
              {PREFS.slice(0, 2).map((item, index) => (
                <ToggleRow
                  key={item.key}
                  icon={item.icon}
                  label={item.title}
                  sub={item.detail}
                  value={state.draft[item.key]}
                  disabled={!state.loaded || state.saving}
                  onValueChange={(value) =>
                    chatPreferencesStore.set(item.key, value)
                  }
                  last={index === 1}
                />
              ))}
            </SettingsGroup>

            <Gap />
            <SectionTitle title="Message behavior" icon="options-outline" />
            <SettingsGroup>
              <ToggleRow
                icon={PREFS[2].icon}
                label={PREFS[2].title}
                sub={PREFS[2].detail}
                value={state.draft[PREFS[2].key]}
                disabled={!state.loaded || state.saving}
                onValueChange={(value) =>
                  chatPreferencesStore.set(PREFS[2].key, value)
                }
                last
              />
            </SettingsGroup>

            {state.loading && (
              <View style={styles.loadingStatus}>
                <ActivityIndicator color={p.primary} />
                <SairaText style={{ color: p.muted, fontSize: 12 }}>
                  Loading your preferences…
                </SairaText>
              </View>
            )}
            {state.error && (
              <View style={styles.errorRow}>
                <SairaText
                  accessibilityRole="alert"
                  style={{ color: p.danger, flex: 1 }}
                >
                  {state.error}
                </SairaText>
                {!state.loaded && (
                  <Pressable
                    onPress={() => void chatPreferencesStore.load()}
                    accessibilityRole="button"
                  >
                    <SairaText style={{ color: p.primary }}>Retry</SairaText>
                  </Pressable>
                )}
              </View>
            )}
          </ScrollView>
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
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeading: { gap: 6, marginBottom: 14 },
  unsaved: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: RADIUS.global,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  dot: { width: 7, height: 7, borderRadius: RADIUS.full },
  loadingStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 12,
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 10,
  },
});
