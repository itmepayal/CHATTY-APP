import React, { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
  ActionButton,
  Gap,
  HeaderPill,
  NavRow,
  ScreenHeader,
  SectionTitle,
  SettingsFooter,
  SettingsGroup,
  Setting,
  SUCCESS,
  ToggleRow,
  useSettingsStyles,
} from "../settings/settings";
import { usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { RADIUS } from "../../theme/radius";
import { getBottomContentPadding } from "../../theme/layout";
import { fonts } from "../../theme/typography";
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
  onUpdatePrivacy: <K extends keyof PrivacySettings>(
    key: K,
    value: PrivacySettings[K],
  ) => Promise<boolean>;
  onOpenBlocked: () => void;
  onOpenAppLock: () => void;
};

function CheckupSegment({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: VisibilityLevel;
  onChange: (value: VisibilityLevel) => void;
  disabled?: boolean;
}) {
  const p = usePalette();
  return (
    <View
      style={[
        st.segment,
        { backgroundColor: p.surface, borderColor: p.line },
      ]}
    >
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
            style={({ pressed }) => [
              st.segmentButton,
              selected && { backgroundColor: p.primary },
              pressed && !selected && { opacity: 0.72 },
            ]}
          >
            <SairaText
              style={[
                st.segmentText,
                { color: selected ? p.onPrimary : p.text2 },
              ]}
              numberOfLines={1}
            >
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
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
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
    {
      title: "Choose who can contact you",
      subtitle: "Review and manage blocked contacts.",
      icon: "person-remove-outline" as const,
    },
    {
      title: "Control your personal info",
      subtitle:
        "Choose who can see when you're online and your personal profile details.",
      icon: "eye-outline" as const,
    },
    {
      title: "Add more privacy to your chats",
      subtitle:
        "Decide whether to share read checkmarks and real-time typing signals.",
      icon: "checkmark-done-outline" as const,
    },
    {
      title: "Add more protection to your account",
      subtitle:
        "Lock Chatty with a secure 4-digit PIN for device-level security.",
      icon: "lock-closed-outline" as const,
    },
  ];
  const step = steps[currentStep];

  const visibilityItems = [
    {
      key: "lastSeenVisibility" as const,
      label: "Last Seen",
      icon: "time-outline" as const,
      value: privacy.lastSeenVisibility,
    },
    {
      key: "profilePhotoVisibility" as const,
      label: "Profile Photo",
      icon: "image-outline" as const,
      value: privacy.profilePhotoVisibility,
    },
    {
      key: "aboutVisibility" as const,
      label: "About Bio",
      icon: "document-text-outline" as const,
      value: privacy.aboutVisibility,
    },
  ];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={close}
    >
      <SafeAreaView edges={["top"]} style={[s.safe, { backgroundColor: p.bg }]}>
        <StatusBar style={p.isDarkBg ? "light" : "dark"} />
        <ScreenHeader
          icon="shield-checkmark-outline"
          title="Privacy checkup"
          subtitle="Review your settings in four guided steps"
          onBack={close}
          sairaOnly
          right={
            <HeaderPill
              icon={saving ? "sync-outline" : "shield-checkmark-outline"}
              label={saving ? "Saving" : `${currentStep + 1} of ${totalSteps}`}
              color={p.primary}
            />
          }
        />

        <View style={[st.progressTrack, { backgroundColor: p.surface }]}>
          <View
            style={[
              st.progressFill,
              { width: progress, backgroundColor: p.primary },
            ]}
          />
        </View>

        <ScrollView
          contentContainerStyle={[
            s.content,
            s.contentCompact,
            { paddingBottom: getBottomContentPadding(insets.bottom, 20, 24) },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <SectionTitle title={step.title} icon={step.icon} sairaOnly />
          <SairaText style={[st.stepSubtitle, { color: p.muted }]}>
            {step.subtitle}
          </SairaText>
          <Gap size={12} />

          {currentStep === 0 ? (
            <SettingsGroup compact>
              <NavRow
                icon="ban-outline"
                danger
                label={`Blocked Contacts (${blockedCount})`}
                sub="Manage accounts you have blocked from messaging or calling you."
                onPress={openBlocked}
                sairaOnly
                last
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
                    sairaOnly
                    right={
                      <SairaText style={[st.valueText, { color: p.primary }]}>
                        {item.value}
                      </SairaText>
                    }
                    last
                  >
                    <CheckupSegment
                      label={item.label}
                      value={item.value}
                      disabled={saving}
                      onChange={(value) => {
                        void onUpdatePrivacy(item.key, value);
                      }}
                    />
                  </Setting>
                </SettingsGroup>
              ))}
            </View>
          ) : null}

          {currentStep === 2 ? (
            <SettingsGroup compact>
              <ToggleRow
                icon="checkmark-done-outline"
                label="Read Receipts"
                sub="Shows blue double checkmarks when messages are seen."
                value={Boolean(privacy.readReceipts)}
                disabled={saving}
                onValueChange={(value) => {
                  void onUpdatePrivacy("readReceipts", value);
                }}
              />
              <ToggleRow
                icon="ellipsis-horizontal-outline"
                label="Typing Indicator"
                sub="Broadcasts when you are typing inside a conversation."
                value={Boolean(privacy.typingIndicator)}
                disabled={saving}
                last
                onValueChange={(value) => {
                  void onUpdatePrivacy("typingIndicator", value);
                }}
              />
            </SettingsGroup>
          ) : null}

          {currentStep === 3 ? (
            <SettingsGroup compact>
              <Setting
                icon={
                  lockEnabled ? "shield-checkmark-outline" : "lock-closed-outline"
                }
                label="App Lock & PIN"
                sub={
                  lockEnabled
                    ? "App Lock is currently enabled. You will be asked for your PIN when reopening Chatty."
                    : "Protect your conversations from unauthorized access when leaving your device unattended."
                }
                sairaOnly
                last
                right={
                  <HeaderPill
                    icon={lockEnabled ? "checkmark-circle" : "lock-closed-outline"}
                    label={lockEnabled ? "Enabled" : "Not enabled"}
                    color={lockEnabled ? SUCCESS : p.muted}
                  />
                }
              >
                <ActionButton
                  label={
                    lockEnabled ? "Change or Disable PIN" : "Configure App Lock PIN"
                  }
                  variant="primary"
                  onPress={openAppLock}
                />
              </Setting>
            </SettingsGroup>
          ) : null}
        </ScrollView>

        <View style={{ paddingBottom: Math.max(insets.bottom, 0) }}>
          <SettingsFooter>
            <ActionButton
              label="Back"
              icon="chevron-back"
              variant="ghost"
              flex={1}
              disabled={currentStep === 0}
              onPress={() =>
                setCurrentStep((current) => Math.max(0, current - 1))
              }
            />
            <ActionButton
              label={isLast ? "Done" : "Next"}
              icon={isLast ? "checkmark-circle-outline" : "chevron-forward"}
              variant="primary"
              flex={1.2}
              onPress={() =>
                isLast
                  ? close()
                  : setCurrentStep((current) =>
                      Math.min(totalSteps - 1, current + 1),
                    )
              }
            />
          </SettingsFooter>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  progressTrack: { height: 4, width: "100%" },
  progressFill: { height: "100%" },
  stepSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 17,
    paddingHorizontal: 2,
  },
  stack: { gap: 12 },
  valueText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  segment: {
    flexDirection: "row",
    padding: 3,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    gap: 4,
    marginTop: 8,
  },
  segmentButton: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 6,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
});
