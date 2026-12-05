import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { Text, fonts, usePalette, secondaryFonts} from "../ui";
import { ActionButton, DANGER, SUCCESS } from "../settings/settings";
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

const VIS_DISPLAY: Record<string, string> = {
  everyone: "Everyone",
  contacts: "My contacts",
  contacts_except: "Contacts, except…",
  nobody: "Nobody",
};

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
            style={({ pressed }) => [
              st.segBtn,
              selected && { backgroundColor: p.primary },
              pressed && !selected && { opacity: 0.72 },
            ]}
          >
            <SairaText
              style={[
                st.segTxt,
                { color: selected ? p.onPrimary : p.text2 },
              ]}
              numberOfLines={1}
            >
              {opt.label}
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
  const isDeviceAppLockEnabled =
    appLockEnabled !== undefined ? appLockEnabled : privacy.appLockEnabled;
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
  const stepBadgeLabel = `${currentStep + 1} of ${totalSteps}`;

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
            style={[
              st.headerIcon,
              { backgroundColor: alpha(p.primary, p.isDarkBg ? 0.2 : 0.12) },
            ]}
          >
            <Ionicons
              name="shield-checkmark-outline"
              size={20}
              color={p.primary}
            />
          </View>
          <View style={st.headerText}>
            <View style={st.titleRow}>
              <SairaText style={[st.title, { color: p.text }]}>Privacy Checkup</SairaText>
              <View
                style={[
                  st.stepBadge,
                  { backgroundColor: alpha(p.primary, 0.14) },
                ]}
              >
                <SairaText style={[st.stepBadgeTxt, { color: p.primary }]}>
                  {stepBadgeLabel}
                </SairaText>
              </View>
              {saving ? (
                <ActivityIndicator size="small" color={p.primary} />
              ) : null}
            </View>
            <SairaText style={[st.sub, { color: p.muted }]}>
              Review and strengthen your security posture
            </SairaText>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Close Privacy Checkup"
            style={({ pressed }) => [
              st.closeBtn,
              { backgroundColor: p.surface },
              pressed && { opacity: 0.65 },
            ]}
          >
            <Ionicons name="close" size={18} color={p.text2} />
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
          <View
            style={[
              st.stepHeadingCard,
              { backgroundColor: p.card, borderColor: p.line },
            ]}
          >
            <View
              style={[
                st.stepHeadingIcon,
                { backgroundColor: alpha(p.primary, 0.12) },
              ]}
            >
              <Ionicons name={stepMeta.icon} size={18} color={p.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <SairaText style={[st.stepTitle, { color: p.text }]}>
                {stepMeta.title}
              </SairaText>
              <SairaText style={[st.sub, { color: p.muted }]}>
                {stepMeta.subtitle}
              </SairaText>
            </View>
          </View>

          {currentStep === 0 ? (
            <Pressable
              onPress={onOpenBlocked}
              accessibilityRole="button"
              accessibilityLabel="Manage blocked contacts"
              style={({ pressed }) => [
                st.stepCard,
                { backgroundColor: p.card, borderColor: p.line },
                pressed && { opacity: 0.78 },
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
                <SairaText style={[st.rowTitle, { color: p.text }]}>
                  Blocked Contacts ({blockedCount})
                </SairaText>
                <SairaText style={[st.sub, { color: p.muted }]}>
                  Manage accounts you have blocked from messaging or calling you.
                </SairaText>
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
                  icon: "time-outline" as const,
                  val: privacy.lastSeenVisibility,
                },
                {
                  key: "profilePhotoVisibility" as const,
                  label: "Profile Photo",
                  icon: "image-outline" as const,
                  val: privacy.profilePhotoVisibility,
                },
                {
                  key: "aboutVisibility" as const,
                  label: "About Bio",
                  icon: "document-text-outline" as const,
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
                    <View style={st.infoLabelRow}>
                      <Ionicons name={item.icon} size={16} color={p.primary} />
                      <SairaText style={[st.rowTitle, { color: p.text }]}>
                        {item.label}
                      </SairaText>
                    </View>
                    <View
                      style={[
                        st.valPill,
                        { backgroundColor: alpha(p.primary, 0.12) },
                      ]}
                    >
                      <SairaText style={[st.valTag, { color: p.primary }]}>
                        {VIS_DISPLAY[item.val] ?? item.val}
                      </SairaText>
                    </View>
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
                <View
                  style={[
                    st.rowIcon,
                    { backgroundColor: alpha(p.primary, 0.12) },
                  ]}
                >
                  <Ionicons
                    name="checkmark-done-outline"
                    size={18}
                    color={p.primary}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <SairaText style={[st.rowTitle, { color: p.text }]}>
                    Read Receipts
                  </SairaText>
                  <SairaText style={[st.sub, { color: p.muted }]}>
                    Shows blue double checkmarks when messages are seen.
                  </SairaText>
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
                  accessibilityRole="switch"
                  accessibilityLabel="Checkup Read receipts"
                />
              </View>

              <View
                style={[
                  st.stepCard,
                  { backgroundColor: p.card, borderColor: p.line },
                ]}
              >
                <View
                  style={[
                    st.rowIcon,
                    { backgroundColor: alpha(p.primary, 0.12) },
                  ]}
                >
                  <Ionicons
                    name="ellipsis-horizontal-outline"
                    size={18}
                    color={p.primary}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <SairaText style={[st.rowTitle, { color: p.text }]}>
                    Typing Indicator
                  </SairaText>
                  <SairaText style={[st.sub, { color: p.muted }]}>
                    Broadcasts when you are typing inside a conversation.
                  </SairaText>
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
                  accessibilityRole="switch"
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
                  st.lockIconRing,
                  {
                    backgroundColor: alpha(
                      isDeviceAppLockEnabled ? SUCCESS : p.primary,
                      0.1,
                    ),
                  },
                ]}
              >
                <View
                  style={[
                    st.lockIcon,
                    {
                      backgroundColor: alpha(
                        isDeviceAppLockEnabled ? SUCCESS : p.primary,
                        0.16,
                      ),
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      isDeviceAppLockEnabled
                        ? "shield-checkmark"
                        : "lock-closed"
                    }
                    size={24}
                    color={isDeviceAppLockEnabled ? SUCCESS : p.primary}
                  />
                </View>
              </View>
              <View style={st.titleRow}>
                <SairaText style={[st.rowTitle, { color: p.text }]}>
                  App Lock &amp; PIN
                </SairaText>
                <View
                  style={[
                    st.valPill,
                    {
                      backgroundColor: isDeviceAppLockEnabled
                        ? alpha(SUCCESS, 0.14)
                        : p.surface,
                    },
                  ]}
                >
                  <SairaText
                    style={[
                      st.valTag,
                      { color: isDeviceAppLockEnabled ? SUCCESS : p.muted },
                    ]}
                  >
                    {isDeviceAppLockEnabled ? "Enabled" : "Not enabled"}
                  </SairaText>
                </View>
              </View>
              <SairaText style={[st.sub, { color: p.muted, textAlign: "center" }]}>
                {isDeviceAppLockEnabled
                  ? "App Lock is currently enabled. You will be asked for your PIN when reopening Chatty."
                  : "Protect your conversations from unauthorized access when leaving your device unattended."}
              </SairaText>
              <ActionButton
                label={
                  isDeviceAppLockEnabled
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
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, minWidth: 0, gap: 2 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: {
    fontFamily: fonts.bold,
    fontSize: 16.5,
    includeFontPadding: false,
  },
  stepBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  stepBadgeTxt: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    includeFontPadding: false,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  sub: {
    fontFamily: secondaryFonts.regular,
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
    gap: 14,
  },
  stepHeadingCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  stepHeadingIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  stepTitle: {
    fontFamily: fonts.bold,
    fontSize: 15,
    includeFontPadding: false,
  },
  stack: { gap: 12 },
  stepCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    minHeight: 64,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  rowTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    includeFontPadding: false,
  },
  infoCard: {
    padding: 14,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    gap: 10,
  },
  infoTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  infoLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  valPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  valTag: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  segRow: {
    flexDirection: "row",
    padding: 3,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 6,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  segTxt: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  lockHero: {
    padding: 20,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    gap: 12,
  },
  lockIconRing: {
    width: 72,
    height: 72,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  lockIcon: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.global,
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
