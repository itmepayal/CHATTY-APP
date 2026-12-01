import React, { useEffect, useState } from "react";
import {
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
import { Text, fonts, usePalette } from "../ui";
import { ActionButton, DANGER } from "../settings/settings";
import type {
  PrivacySettings,
  VisibilityLevel,
} from "../../lib/api/privacy.api";

const CHECKUP_VISIBILITY_OPTIONS: readonly {
  value: VisibilityLevel;
  label: string;
}[] = [
  { value: "everyone", label: "Everyone" },
  { value: "contacts", label: "Contacts" },
  { value: "nobody", label: "Nobody" },
];

type Props = {
  visible: boolean;
  privacy: PrivacySettings;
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
  onChange: (v: VisibilityLevel) => void;
  disabled?: boolean;
}) {
  const p = usePalette();
  return (
    <View style={[st.segRow, { backgroundColor: p.surface, borderColor: p.line }]}>
      {CHECKUP_VISIBILITY_OPTIONS.map((opt) => {
        const selected = value === opt.value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${label}: ${opt.label}`}
            style={[
              st.segBtn,
              selected && { backgroundColor: p.primary },
            ]}
          >
            <Text
              style={[
                st.segTxt,
                { color: selected ? p.onPrimary : p.text2 },
              ]}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function PrivacyCheckupModal({
  visible,
  privacy,
  blockedCount,
  saving = false,
  onClose,
  onUpdatePrivacy,
  onOpenBlocked,
  onOpenAppLock,
}: Props) {
  const p = usePalette();
  const [currentStep, setCurrentStep] = useState(0);

  useEffect(() => {
    if (visible) {
      setCurrentStep(0);
    }
  }, [visible]);

  if (!visible) return null;

  const totalSteps = 4;
  const isLast = currentStep === totalSteps - 1;
  const progressPct = `${((currentStep + 1) / totalSteps) * 100}%` as `${number}%`;

  const stepMeta = [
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
      subtitle: "Lock Chatty with a secure 4-digit PIN for device-level security.",
      icon: "lock-closed-outline" as const,
    },
  ][currentStep];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView
        edges={["top", "bottom"]}
        style={[st.safe, { backgroundColor: p.bg }]}
      >
        <View style={[st.header, { borderBottomColor: p.line }]}>
          <View
            style={[st.headerIcon, { backgroundColor: alpha(p.primary, 0.14) }]}
          >
            <Ionicons
              name="shield-checkmark-outline"
              size={20}
              color={p.primary}
            />
          </View>
          <View style={st.headerText}>
            <View style={st.titleRow}>
              <Text style={[st.title, { color: p.text }]}>Privacy Checkup</Text>
              <View
                style={[
                  st.stepBadge,
                  { backgroundColor: alpha(p.primary, 0.14) },
                ]}
              >
                <Text style={[st.stepBadgeTxt, { color: p.primary }]}>
                  {currentStep + 1} of {totalSteps}
                </Text>
              </View>
            </View>
            <Text style={[st.sub, { color: p.muted }]}>
              Review and strengthen your security posture
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close Privacy Checkup"
          >
            <Ionicons name="close-circle" size={24} color={p.muted} />
          </Pressable>
        </View>

        <View style={[st.progressTrack, { backgroundColor: p.surface }]}>
          <View
            style={[
              st.progressFill,
              { width: progressPct, backgroundColor: p.primary },
            ]}
          />
        </View>

        <ScrollView contentContainerStyle={st.content}>
          <View style={st.stepHeading}>
            <View style={st.titleRow}>
              <Ionicons name={stepMeta.icon} size={17} color={p.primary} />
              <Text style={[st.stepTitle, { color: p.text }]}>
                {stepMeta.title}
              </Text>
            </View>
            <Text style={[st.sub, { color: p.muted }]}>
              {stepMeta.subtitle}
            </Text>
          </View>

          {currentStep === 0 ? (
            <Pressable
              onPress={onOpenBlocked}
              accessibilityRole="button"
              accessibilityLabel="Manage blocked contacts"
              style={[
                st.stepCard,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              <View
                style={[
                  st.rowIcon,
                  { backgroundColor: alpha(DANGER, 0.12) },
                ]}
              >
                <Ionicons name="ban-outline" size={18} color={DANGER} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={[st.rowTitle, { color: p.text }]}>
                  Blocked Contacts ({blockedCount})
                </Text>
                <Text style={[st.sub, { color: p.muted }]}>
                  Manage accounts you have blocked from messaging or calling you.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={p.muted} />
            </Pressable>
          ) : null}

          {currentStep === 1 ? (
            <View style={st.stack}>
              {[
                {
                  key: "lastSeenVisibility" as const,
                  label: "Last Seen",
                  val: privacy.lastSeenVisibility,
                },
                {
                  key: "profilePhotoVisibility" as const,
                  label: "Profile Photo",
                  val: privacy.profilePhotoVisibility,
                },
                {
                  key: "aboutVisibility" as const,
                  label: "About Bio",
                  val: privacy.aboutVisibility,
                },
              ].map((item) => (
                <View
                  key={item.key}
                  style={[
                    st.infoCard,
                    { backgroundColor: p.card, borderColor: p.line },
                  ]}
                >
                  <View style={st.infoTop}>
                    <Text style={[st.rowTitle, { color: p.text }]}>
                      {item.label}
                    </Text>
                    <Text style={[st.valTag, { color: p.primary }]}>
                      {item.val}
                    </Text>
                  </View>
                  <CheckupSegment
                    label={item.label}
                    value={item.val}
                    disabled={saving}
                    onChange={(v) => {
                      void onUpdatePrivacy(item.key, v);
                    }}
                  />
                </View>
              ))}
            </View>
          ) : null}

          {currentStep === 2 ? (
            <View style={st.stack}>
              <View
                style={[
                  st.stepCard,
                  { backgroundColor: p.card, borderColor: p.line },
                ]}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={[st.rowTitle, { color: p.text }]}>
                    Read Receipts
                  </Text>
                  <Text style={[st.sub, { color: p.muted }]}>
                    Shows blue double checkmarks when messages are seen.
                  </Text>
                </View>
                <Switch
                  value={Boolean(privacy.readReceipts)}
                  disabled={saving}
                  onValueChange={(v) => {
                    void onUpdatePrivacy("readReceipts", v);
                  }}
                  trackColor={{ false: p.line, true: p.primary }}
                  thumbColor="#FFFFFF"
                  ios_backgroundColor={p.line}
                  accessibilityLabel="Checkup Read receipts"
                />
              </View>

              <View
                style={[
                  st.stepCard,
                  { backgroundColor: p.card, borderColor: p.line },
                ]}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={[st.rowTitle, { color: p.text }]}>
                    Typing Indicator
                  </Text>
                  <Text style={[st.sub, { color: p.muted }]}>
                    Broadcasts when you are typing inside a conversation.
                  </Text>
                </View>
                <Switch
                  value={Boolean(privacy.typingIndicator)}
                  disabled={saving}
                  onValueChange={(v) => {
                    void onUpdatePrivacy("typingIndicator", v);
                  }}
                  trackColor={{ false: p.line, true: p.primary }}
                  thumbColor="#FFFFFF"
                  ios_backgroundColor={p.line}
                  accessibilityLabel="Checkup Typing indicator"
                />
              </View>
            </View>
          ) : null}

          {currentStep === 3 ? (
            <View
              style={[
                st.lockHero,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              <View
                style={[
                  st.lockIcon,
                  { backgroundColor: alpha(p.primary, 0.14) },
                ]}
              >
                <Ionicons name="lock-closed" size={24} color={p.primary} />
              </View>
              <Text style={[st.rowTitle, { color: p.text }]}>
                App Lock &amp; PIN
              </Text>
              <Text style={[st.sub, { color: p.muted, textAlign: "center" }]}>
                {privacy.appLockEnabled
                  ? "App Lock is currently ENABLED. You will be asked for your PIN when reopening Chatty."
                  : "Protect your conversations from unauthorized access when leaving your device unattended."}
              </Text>
              <ActionButton
                label={
                  privacy.appLockEnabled
                    ? "Change or Disable PIN"
                    : "Configure App Lock PIN"
                }
                variant="primary"
                onPress={onOpenAppLock}
              />
            </View>
          ) : null}
        </ScrollView>

        <View
          style={[
            st.footer,
            { borderTopColor: p.line, backgroundColor: p.card },
          ]}
        >
          <ActionButton
            label="Back"
            icon="chevron-back"
            variant="ghost"
            flex={1}
            disabled={currentStep === 0}
            onPress={() => setCurrentStep((cur) => Math.max(0, cur - 1))}
          />
          <ActionButton
            label={isLast ? "Done" : "Next"}
            icon={isLast ? "checkmark-circle-outline" : "chevron-forward"}
            variant="primary"
            flex={1.2}
            onPress={() => {
              if (isLast) onClose();
              else setCurrentStep((cur) => Math.min(totalSteps - 1, cur + 1));
            }}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, minWidth: 0, gap: 2 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    includeFontPadding: false,
  },
  stepBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  stepBadgeTxt: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
  },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  progressTrack: {
    height: 4,
    width: "100%",
  },
  progressFill: {
    height: "100%",
  },
  content: {
    padding: 16,
    gap: 16,
  },
  stepHeading: { gap: 4 },
  stepTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
  },
  stack: { gap: 12 },
  stepCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rowTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  infoCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
  },
  infoTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  valTag: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  segRow: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 9,
    alignItems: "center",
  },
  segTxt: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  lockHero: {
    padding: 20,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    gap: 12,
  },
  lockIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
