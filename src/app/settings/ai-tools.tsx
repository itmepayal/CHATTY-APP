import { RADIUS } from "../../theme/radius";
import React, { useEffect, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Alert, DeviceEventEmitter, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Ionicons } from "@expo/vector-icons";
import { Page, SettingsGroup, Setting, ToggleRow, SectionTitle, Gap, OptionRow } from "../../components/settings/settings";
import { SairaText } from "../../components/ui/SairaText";
import { usePalette } from "../../components/ui";
import { useAiSettings, aiSettingsStore, RewriteTone } from "../../lib/ai/aiSettingsStore";
import { aiApi, AiPreferences } from "../../lib/api/ai.api";
import { notificationsApi, normalizeNotificationPreferences, normalizeNotificationSettings } from "../../lib/api/notifications.api";
import { DEFAULT_CHAT_PREFERENCES, chatPreferencesApi } from "../../lib/api/chatPreferences.api";
import { LOCAL_NOTIFICATION_PREFS_DEFAULTS, saveLocalNotificationPrefs } from "../../lib/notifications/notificationLocalPrefs";
import { notificationSettingsStore } from "../../lib/notifications/notificationSettingsStore";
import { alpha } from "../../theme/theme";

const TONES: { key: RewriteTone; label: string }[] = [
  { key: "formal", label: "Formal" }, { key: "casual", label: "Casual" },
  { key: "friendly", label: "Friendly" }, { key: "professional", label: "Professional" },
  { key: "persuasive", label: "Persuasive" }, { key: "humorous", label: "Humorous" },
  { key: "concise", label: "Concise" }, { key: "shorter", label: "Shorter" }, { key: "expand", label: "Detailed" },
];
let aiStyleSync: Promise<void> = Promise.resolve();

export default function AiToolsSettingsScreen() {
  const p = usePalette();
  const { settings, loaded } = useAiSettings();
  const [toneOpen, setToneOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fontLarge, setFontLarge] = useState(false);
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);

  useEffect(() => { if (!loaded) void aiSettingsStore.load(); }, [loaded]);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (active) setSystemReduceMotion(value); }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setSystemReduceMotion);
    return () => { active = false; subscription.remove(); };
  }, []);
  useEffect(() => {
    import("@react-native-async-storage/async-storage").then(({ default: storage }) =>
      storage.getItem("app-appearance").then((raw) => { try { setFontLarge(JSON.parse(raw || "{}").fontSize === "large"); } catch {} }),
    ).catch(() => {});
  }, []);

  const persist = async <K extends keyof typeof settings>(key: K, value: (typeof settings)[K]) => {
    try { await aiSettingsStore.set(key, value); }
    catch { Alert.alert("Could not save", "Your previous setting was restored. Check available storage and try again."); }
    if (key === "defaultTone") {
      const backendStyle: Record<string, AiPreferences["preferredStyle"]> = { friendly: "friendly", professional: "professional", concise: "concise", expand: "detailed" };
      const style = backendStyle[String(value)];
      if (style) {
        aiStyleSync = aiStyleSync.then(async () => { await aiApi.updatePersonalization({ preferredStyle: style }); }).catch(() => {
          Alert.alert("Saved on this device", "Your rewrite tone was saved locally, but its AI style preference could not sync with your account.");
        });
      }
    }
  };

  const setLargeText = async (value: boolean) => {
    setFontLarge(value);
    try {
      const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
      const raw = await AsyncStorage.getItem("app-appearance");
      const appearance = { fontSize: "medium", bubble: "round", spacing: "cozy", timestamps: true, timeFormat: "12h", ...(raw ? JSON.parse(raw) : {}) };
      appearance.fontSize = value ? "large" : "medium";
      await AsyncStorage.setItem("app-appearance", JSON.stringify(appearance));
      DeviceEventEmitter.emit("app-appearance-updated", appearance);
    } catch { setFontLarge(!value); Alert.alert("Could not save", "The text size preference could not be saved."); }
  };

  const exportSettings = async () => {
    setBusy(true);
    try {
      const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
      const [appearance, chatPrefs, notificationPrefs] = await Promise.all([
        AsyncStorage.getItem("app-appearance"), chatPreferencesApi.get(), notificationsApi.getNotificationSettings(),
      ]);
      const file = new File(Paths.cache, `chatty-settings-${Date.now()}.json`);
      file.create({ overwrite: true });
      await file.write(JSON.stringify({ aiSettings: settings, appearance: appearance ? JSON.parse(appearance) : {}, chatPreferences: chatPrefs, notificationPreferences: notificationPrefs, exportedAt: new Date().toISOString() }, null, 2));
      if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this device.");
      await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Export Chatty settings", UTI: "public.json" });
    } catch (error) { Alert.alert("Export failed", error instanceof Error ? error.message : "Could not export settings."); }
    finally { setBusy(false); }
  };

  const reset = () => Alert.alert("Reset preferences?", "This restores appearance, composer, AI & tools, and notification preferences to their defaults. Chats, account data, and security settings are not affected.", [
    { text: "Cancel", style: "cancel" },
    { text: "Reset", style: "destructive", onPress: () => { void (async () => {
      try {
        const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
        const appearanceDefaults = { fontSize: "medium", bubble: "round", spacing: "cozy", timestamps: true, timeFormat: "12h" };
        const notificationDefaults = normalizeNotificationSettings({});
        const { inAppNotifications: _inApp, pushNotifications: _push, previewPrivacy: _privacy, vibrationEnabled: _vibration, mutedConversations: _mutedConversations, mutedGroups: _mutedGroups, ...notificationPreferenceDefaults } = normalizeNotificationPreferences({});
        await Promise.all([
          aiSettingsStore.reset(),
          aiApi.updatePersonalization({ preferredStyle: "friendly" }),
          chatPreferencesApi.update(DEFAULT_CHAT_PREFERENCES),
          notificationsApi.updateNotificationSettings({ soundEnabled: notificationDefaults.soundEnabled, soundVolume: notificationDefaults.soundVolume, desktopNotifications: notificationDefaults.desktopNotifications, showPreview: notificationDefaults.showPreview }),
          notificationsApi.updateNotificationPreferences(notificationPreferenceDefaults),
          saveLocalNotificationPrefs(LOCAL_NOTIFICATION_PREFS_DEFAULTS),
          AsyncStorage.setItem("app-appearance", JSON.stringify(appearanceDefaults)),
        ]);
        DeviceEventEmitter.emit("app-appearance-updated", appearanceDefaults);
        await notificationSettingsStore.loadSettings({ refresh: true });
        setFontLarge(false);
        Alert.alert("Settings reset", "Your appearance, composer, AI and notification preferences were restored to defaults.");
      } catch { Alert.alert("Reset incomplete", "Some preferences could not be synchronized. Try again when online."); }
    })(); } },
  ]);

  return <Page title="AI & Tools" subtitle="Writing tools, accessibility and preferences" icon="sparkles">
    {!loaded ? <View style={styles.loading}><ActivityIndicator color={p.primary} /><SairaText style={{ color: p.muted }}>Loading preferences…</SairaText></View> : <>
      <SectionTitle title="AI assistant & writing tools" icon="sparkles-outline" />
      <SettingsGroup>
        <ToggleRow icon="sparkles-outline" label="Enable AI assistant" sub="Display the AI assistant button directly in the chat composer." value={settings.enabled} onValueChange={(v) => void persist("enabled", v)} />
        <Setting icon="create-outline" label="Default rewrite tone" sub="The primary tone selected when opening AI Rewrite." onPress={() => setToneOpen(true)} right={<View style={styles.selectedTone}><SairaText style={{ color: p.primary, fontSize: 12 }}>{TONES.find((tone) => tone.key === settings.defaultTone)?.label}</SairaText><Ionicons name="chevron-down" size={15} color={p.primary} /></View>} />
        <ToggleRow icon="color-wand-outline" label="Highlight grammar corrections" sub="Visually highlight words corrected by the AI grammar tool." value={settings.highlightChanges} onValueChange={(v) => void persist("highlightChanges", v)} last />
      </SettingsGroup>

      <Gap /><SettingsGroup>
        <View style={styles.previewHead}><Ionicons name="checkmark-done-outline" size={16} color={p.primary} /><SairaText style={[styles.previewTitle, { color: p.text }]}>GRAMMAR CORRECTION EXAMPLE</SairaText></View>
        <SairaText style={[styles.original, { color: p.muted, backgroundColor: p.surface }]}>I dont think we can make it tmrw</SairaText>
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 9 }}>
          {["I don't", " think we can make it ", "tomorrow."].map((part, i) => <SairaText key={i} style={[styles.corrected, { color: settings.highlightChanges && (i === 0 || i === 2) ? p.online : p.text, backgroundColor: settings.highlightChanges && (i === 0 || i === 2) ? alpha(p.online, 0.13) : "transparent" }]}>{part}</SairaText>)}
        </View>
      </SettingsGroup>

      <Gap /><SectionTitle title="Accessibility & motion" icon="accessibility-outline" />
      <SettingsGroup>
        <ToggleRow icon="pause-circle-outline" label="Reduce motion" sub="Disables non-essential looping animations and spring transitions across the app." value={settings.reduceMotion} onValueChange={(v) => void persist("reduceMotion", v)} />
        <ToggleRow icon="text-outline" label="Large text mode" sub="Quick shortcut to set your global message font size to Large." value={fontLarge} onValueChange={(v) => void setLargeText(v)} last />
      </SettingsGroup>

      <Gap /><SectionTitle title="Data & preferences management" icon="cloud-download-outline" />
      <SettingsGroup>
        <Setting icon="download-outline" label="Export settings" sub="Share your appearance, chat, notification and AI preferences as JSON." onPress={() => void exportSettings()} right={busy ? <ActivityIndicator color={p.primary} /> : <Ionicons name="chevron-forward" size={17} color={p.muted} />} />
        <Setting icon="refresh-outline" label="Reset to factory defaults" sub="Restore appearance, composer, AI and notification preferences." onPress={reset} last right={<Ionicons name="chevron-forward" size={17} color={p.danger} />} />
      </SettingsGroup>
    </>}
    <Modal visible={toneOpen} transparent animationType={settings.reduceMotion || systemReduceMotion ? "none" : "slide"} onRequestClose={() => setToneOpen(false)}>
      <View style={[styles.overlay, { backgroundColor: p.backdrop }]}><Pressable style={StyleSheet.absoluteFill} onPress={() => setToneOpen(false)} accessibilityLabel="Close tone selector" /><View style={[styles.sheet, { backgroundColor: p.card, borderColor: p.line }]}><View style={[styles.sheetHandle, { backgroundColor: p.line }]} /><SairaText style={[styles.sheetTitle, { color: p.text }]}>Default rewrite tone</SairaText><ScrollView style={{ maxHeight: 430 }}>{TONES.map((tone) => <OptionRow key={tone.key} label={tone.label} selected={settings.defaultTone === tone.key} onPress={() => { setToneOpen(false); void persist("defaultTone", tone.key); }} last={tone.key === "expand"} />)}</ScrollView></View></View>
    </Modal>
  </Page>;
}

const styles = StyleSheet.create({
  loading: { flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 30 },
  selectedTone: { flexDirection: "row", alignItems: "center", gap: 6 },
  previewHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 9 },
  previewTitle: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6 },
  original: { marginHorizontal: 14, padding: 11, borderRadius: RADIUS.global, textDecorationLine: "line-through", overflow: "hidden" },
  corrected: { fontSize: 14, fontWeight: "600", borderRadius: RADIUS.full, overflow: "hidden", paddingHorizontal: 2, marginHorizontal: 12, marginBottom: 14 },
  overlay: { ...StyleSheet.absoluteFill, zIndex: 100, justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: RADIUS.global, borderTopRightRadius: RADIUS.global, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 24 },
  sheetHandle: { alignSelf: "center", width: 40, height: 4, borderRadius: RADIUS.full, opacity: 0.5, marginBottom: 13 },
  sheetTitle: { fontSize: 18, fontWeight: "700", marginBottom: 8 },
});
