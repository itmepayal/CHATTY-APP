import React, { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { fonts, usePalette } from "../ui";
import { ActionButton, SettingsFooter, SettingsGroup, Setting, ScreenHeader, SectionTitle, SUCCESS } from "../settings/settings";
import { SairaText } from "../ui/SairaText";
import type { PrivacySettings, VisibilityLevel } from "../../lib/api/privacy.api";

const VISIBILITY_OPTIONS: readonly { value: VisibilityLevel; label: string }[] = [
  { value: "everyone", label: "Everyone" },
  { value: "contacts", label: "Contacts" },
  { value: "nobody", label: "Nobody" },
];

type Props = {
  visible: boolean;
  privacy: PrivacySettings;
  appLockEnabled?: boolean;
  blockedCount: number;
  saving?: boolean;
  onClose: () => void;
  onUpdatePrivacy: <K extends keyof PrivacySettings>(key: K, value: PrivacySettings[K]) => Promise<boolean>;
  onOpenBlocked: () => void;
  onOpenAppLock: () => void;
};

function CheckupSegment({ label, value, onChange, disabled }: {
  label: string;
  value: VisibilityLevel;
  onChange: (value: VisibilityLevel) => void;
  disabled?: boolean;
}) {
  const p = usePalette();
  return (
    <View style={[st.segment, { backgroundColor: p.surface, borderColor: p.line }]}>
      {VISIBILITY_OPTIONS.map((option) => {
        const selected = value === option.value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${label}: ${option.label}`}
            style={({ pressed }) => [st.segmentButton, selected && { backgroundColor: p.primary }, pressed && !selected && { opacity: 0.72 }]}
          >
            <SairaText style={[st.segmentText, { color: selected ? p.onPrimary : p.text2 }]} numberOfLines={1}>
              {option.label}
            </SairaText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function PrivacyCheckupModal({
  visible,
  privacy,
  appLockEnabled,
  blockedCount,
  saving = false,
  onClose,
  onUpdatePrivacy,
  onOpenBlocked,
  onOpenAppLock,
}: Props) {
  const p = usePalette();
  const [currentStep, setCurrentStep] = useState(0);
  const lockEnabled = appLockEnabled ?? privacy.appLockEnabled;
  const totalSteps = 4;
  const isLast = currentStep === totalSteps - 1;
  const progress = `${((currentStep + 1) / totalSteps) * 100}%` as `${number}%`;
  const close = () => {
    setCurrentStep(0);
    onClose();
  };
  const openBlocked = () => {
    setCurrentStep(0);
    onOpenBlocked();
  };
  const openAppLock = () => {
    setCurrentStep(0);
    onOpenAppLock();
  };

  const steps = [
    { title: "Choose who can contact you", subtitle: "Review and manage blocked contacts.", icon: "person-remove-outline" as const },
    { title: "Control your personal info", subtitle: "Choose who can see when you're online and your personal profile details.", icon: "eye-outline" as const },
    { title: "Add more privacy to your chats", subtitle: "Decide whether to share read checkmarks and real-time typing signals.", icon: "checkmark-done-outline" as const },
    { title: "Add more protection to your account", subtitle: "Lock Chatty with a secure 4-digit PIN for device-level security.", icon: "lock-closed-outline" as const },
  ];
  const step = steps[currentStep];

  const visibilityItems = [
    { key: "lastSeenVisibility" as const, label: "Last Seen", icon: "time-outline" as const, value: privacy.lastSeenVisibility },
    { key: "profilePhotoVisibility" as const, label: "Profile Photo", icon: "image-outline" as const, value: privacy.profilePhotoVisibility },
    { key: "aboutVisibility" as const, label: "About Bio", icon: "document-text-outline" as const, value: privacy.aboutVisibility },
  ];

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView edges={["top", "bottom"]} style={[st.safe, { backgroundColor: p.bg }]}>
        <ScreenHeader
          icon="shield-checkmark-outline"
          title="Privacy Checkup"
          subtitle="Review your privacy settings"
          onBack={close}
          right={(
            <View style={st.headerRight}>
              <View style={[st.stepBadge, { backgroundColor: alpha(p.primary, 0.14) }]}>
                <SairaText style={[st.stepBadgeText, { color: p.primary }]}>{currentStep + 1} of {totalSteps}</SairaText>
              </View>
              {saving ? <ActivityIndicator size="small" color={p.primary} /> : null}
            </View>
          )}
        />

        <View style={[st.progressTrack, { backgroundColor: p.surface }]}>
          <View style={[st.progressFill, { width: progress, backgroundColor: p.primary }]} />
        </View>

        <ScrollView contentContainerStyle={st.content} showsVerticalScrollIndicator={false}>
          <View style={st.stepHeading}>
            <SectionTitle title={step.title} icon={step.icon} />
            <SairaText style={[st.stepSubtitle, { color: p.muted }]}>{step.subtitle}</SairaText>
          </View>

          {currentStep === 0 ? (
            <SettingsGroup compact>
              <Setting
                icon="ban-outline"
                danger
                label={`Blocked Contacts (${blockedCount})`}
                sub="Manage accounts you have blocked from messaging or calling you."
                onPress={openBlocked}
                accessibilityLabel="Manage blocked contacts"
                last
                right={<Ionicons name="chevron-forward" size={16} color={p.muted} />}
              />
            </SettingsGroup>
          ) : null}

          {currentStep === 1 ? (
            <View style={st.stack}>
              {visibilityItems.map((item) => (
                <SettingsGroup compact key={item.key}>
                  <Setting
                    icon={item.icon}
                    label={item.label}
                    right={<SairaText style={[st.valueText, { color: p.primary }]}>{item.value}</SairaText>}
                    last
                  >
                    <CheckupSegment
                      label={item.label}
                      value={item.value}
                      disabled={saving}
                      onChange={(value) => { void onUpdatePrivacy(item.key, value); }}
                    />
                  </Setting>
                </SettingsGroup>
              ))}
            </View>
          ) : null}

          {currentStep === 2 ? (
            <SettingsGroup compact>
              <Setting
                icon="checkmark-done-outline"
                label="Read Receipts"
                sub="Shows blue double checkmarks when messages are seen."
                right={(
                  <Switch
                    value={Boolean(privacy.readReceipts)}
                    disabled={saving}
                    onValueChange={(value) => { void onUpdatePrivacy("readReceipts", value); }}
                    trackColor={{ false: p.line, true: p.primary }}
                    thumbColor={p.onPrimary}
                    ios_backgroundColor={p.line}
                    accessibilityRole="switch"
                    accessibilityLabel="Checkup Read receipts"
                  />
                )}
              />
              <Setting
                icon="ellipsis-horizontal-outline"
                label="Typing Indicator"
                sub="Broadcasts when you are typing inside a conversation."
                last
                right={(
                  <Switch
                    value={Boolean(privacy.typingIndicator)}
                    disabled={saving}
                    onValueChange={(value) => { void onUpdatePrivacy("typingIndicator", value); }}
                    trackColor={{ false: p.line, true: p.primary }}
                    thumbColor={p.onPrimary}
                    ios_backgroundColor={p.line}
                    accessibilityRole="switch"
                    accessibilityLabel="Checkup Typing indicator"
                  />
                )}
              />
            </SettingsGroup>
          ) : null}

          {currentStep === 3 ? (
            <SettingsGroup compact>
              <Setting
                icon={lockEnabled ? "shield-checkmark-outline" : "lock-closed-outline"}
                label="App Lock & PIN"
                sub={lockEnabled
                  ? "App Lock is currently enabled. You will be asked for your PIN when reopening Chatty."
                  : "Protect your conversations from unauthorized access when leaving your device unattended."}
                last
                right={(
                  <SairaText style={[st.valueText, { color: lockEnabled ? SUCCESS : p.muted }]}>
                    {lockEnabled ? "Enabled" : "Not enabled"}
                  </SairaText>
                )}
              >
                <ActionButton
                  label={lockEnabled ? "Change or Disable PIN" : "Configure App Lock PIN"}
                  variant="primary"
                  onPress={openAppLock}
                />
              </Setting>
            </SettingsGroup>
          ) : null}
        </ScrollView>

        <SettingsFooter>
          <ActionButton
            label="Back"
            icon="chevron-back"
            variant="ghost"
            flex={1}
            disabled={currentStep === 0}
            onPress={() => setCurrentStep((current) => Math.max(0, current - 1))}
          />
          <ActionButton
            label={isLast ? "Done" : "Next"}
            icon={isLast ? "checkmark-circle-outline" : "chevron-forward"}
            variant="primary"
            flex={1.2}
            onPress={() => isLast ? close() : setCurrentStep((current) => Math.min(totalSteps - 1, current + 1))}
          />
        </SettingsFooter>
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  stepBadgeText: { fontFamily: fonts.bold, fontSize: 11, includeFontPadding: false },
  progressTrack: { height: 4, width: "100%" },
  progressFill: { height: "100%" },
  content: { padding: 16, gap: 14 },
  stepHeading: { gap: 4 },
  stepSubtitle: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, paddingLeft: 22 },
  stack: { gap: 12 },
  valueText: { fontFamily: fonts.semiBold, fontSize: 12, includeFontPadding: false },
  segment: { flexDirection: "row", padding: 3, borderRadius: 12, borderWidth: 1, gap: 4, marginTop: 10 },
  segmentButton: { flex: 1, minHeight: 40, paddingHorizontal: 6, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  segmentText: { fontFamily: fonts.semiBold, fontSize: 12, includeFontPadding: false },
});
