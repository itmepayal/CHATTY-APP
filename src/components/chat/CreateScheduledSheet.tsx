import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar, BottomSheet, PrimaryButton, SearchBar } from "../ui";
import { MAX_TEXT_LENGTH } from "../../lib/api/messages.api";
import {
  getAvatarTint,
  getContactDisplayName,
} from "../../lib/contacts/contactHelpers";
import { useContactsList } from "../../hooks/useContacts";
import { useGroupsList } from "../../hooks/useGroups";
import {
  type CreateUnifiedScheduleInput,
  SCHEDULE_GROUP_MAX_TEXT,
  SCHEDULE_MAX_LEAD_MS,
  SCHEDULE_MIN_LEAD_MS,
  resolveDeviceTimezone,
} from "../../lib/scheduled/scheduledStore";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import {
  DateTimeSchedulePicker,
  formatScheduledDateLabel,
  formatScheduledTimeLabel,
  formatTimezoneSummary,
} from "./SchedulePickerSheet";
import { useChatTokens } from "./chatTokens";

export type ScheduleRecipientTarget = {
  messageType: "direct" | "group";
  id: string;
  name: string;
  subtitle?: string;
  avatarUrl?: string | null;
};

type Props = {
  visible: boolean;
  initialTarget?: ScheduleRecipientTarget | null;
  onClose: () => void;
  onCreate: (input: CreateUnifiedScheduleInput) => Promise<void>;
};

export function CreateScheduledSheet({
  visible,
  initialTarget,
  onClose,
  onCreate,
}: Props) {
  const tokens = useChatTokens();
  const { contacts } = useContactsList({ autoFetch: visible });
  const { groups } = useGroupsList({ autoFetch: visible });

  const [step, setStep] = useState<"recipient" | "compose" | "review">("recipient");
  const [targetType, setTargetType] = useState<"direct" | "group">("direct");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ScheduleRecipientTarget | null>(null);
  const [text, setText] = useState("");
  const [targetDate, setTargetDate] = useState<Date>(
    () => new Date(Date.now() + 60 * 60_000),
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setSearch("");
    setText("");
    setTargetDate(new Date(Date.now() + 60 * 60_000));
    if (initialTarget) {
      setSelected(initialTarget);
      setTargetType(initialTarget.messageType);
      setStep("compose");
    } else {
      setSelected(null);
      setTargetType("direct");
      setStep("recipient");
    }
  }, [visible, initialTarget]);

  const directItems = useMemo<ScheduleRecipientTarget[]>(() => {
    const q = search.trim().toLowerCase();
    return contacts
      .map((c) => {
        const display = getContactDisplayName(c, c.nickname);
        return {
          messageType: "direct" as const,
          id: c.id,
          name: display,
          subtitle: `@${c.username}`,
          avatarUrl: !c.isPhotoRestricted ? c.avatar?.url : null,
        };
      })
      .filter((item) => {
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          (item.subtitle || "").toLowerCase().includes(q)
        );
      });
  }, [contacts, search]);

  const groupItems = useMemo<ScheduleRecipientTarget[]>(() => {
    const q = search.trim().toLowerCase();
    return groups
      .map((g) => ({
        messageType: "group" as const,
        id: g.id,
        name: g.name,
        subtitle: `${g.memberCount || g.members?.length || 0} members`,
        avatarUrl: g.avatar ?? null,
      }))
      .filter((item) => {
        if (!q) return true;
        return item.name.toLowerCase().includes(q);
      });
  }, [groups, search]);

  const activeList = targetType === "direct" ? directItems : groupItems;
  const maxChars =
    selected?.messageType === "group" ? SCHEDULE_GROUP_MAX_TEXT : MAX_TEXT_LENGTH;

  const validateCompose = (): boolean => {
    if (!selected) {
      setError("Select a conversation first.");
      setStep("recipient");
      return false;
    }
    const clean = text.trim();
    if (!clean) {
      setError("Enter a message to schedule.");
      return false;
    }
    if (clean.length > maxChars) {
      setError(`Message exceeds maximum ${maxChars} characters.`);
      return false;
    }
    const diffMs = targetDate.getTime() - Date.now();
    if (Number.isNaN(targetDate.getTime()) || diffMs < SCHEDULE_MIN_LEAD_MS) {
      setError("Scheduled time must be at least 1 minute in the future.");
      return false;
    }
    if (diffMs > SCHEDULE_MAX_LEAD_MS) {
      setError("Scheduled time cannot exceed 30 days from now.");
      return false;
    }
    setError(null);
    return true;
  };

  const handleConfirm = async () => {
    if (submitLockRef.current || submitting || !selected) return;
    if (!validateCompose()) return;

    setSubmitting(true);
    submitLockRef.current = true;
    try {
      await onCreate({
        messageType: selected.messageType,
        ...(selected.messageType === "direct"
          ? { receiverId: selected.id }
          : { groupId: selected.id }),
        text: text.trim(),
        scheduledFor: targetDate.toISOString(),
        timezone: resolveDeviceTimezone(),
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to schedule message.");
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={() => {
        if (!submitting) onClose();
      }}
    >
      <View style={s.wrap}>
        <View style={s.topRow}>
          {step !== "recipient" ? (
            <Pressable
              onPress={() => {
                setError(null);
                setStep(step === "review" ? "compose" : "recipient");
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Previous step"
              style={s.backIconBtn}
            >
              <Ionicons name="chevron-back" size={20} color={tokens.text} />
            </Pressable>
          ) : (
            <View style={{ width: 28 }} />
          )}

          <View style={s.headerCenter}>
            <SairaText style={[s.title, { color: tokens.text }]}>
              {step === "recipient"
                ? "Choose Recipient"
                : step === "compose"
                  ? "Schedule Message"
                  : "Review & Confirm"}
            </SairaText>
            <SairaText style={[s.stepSub, { color: tokens.muted }]}>
              Step {step === "recipient" ? 1 : step === "compose" ? 2 : 3} of 3
            </SairaText>
          </View>

          <Pressable
            onPress={() => {
              if (!submitting) onClose();
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={s.backIconBtn}
          >
            <Ionicons name="close" size={20} color={tokens.muted} />
          </Pressable>
        </View>

        {step === "recipient" && (
          <View style={s.stepBody}>
            <View
              style={[
                s.segmentTrack,
                { backgroundColor: tokens.inputBg, borderColor: tokens.border },
              ]}
            >
              {(["direct", "group"] as const).map((kind) => {
                const active = targetType === kind;
                return (
                  <Pressable
                    key={kind}
                    onPress={() => setTargetType(kind)}
                    style={[
                      s.segmentBtn,
                      active && { backgroundColor: tokens.primary },
                    ]}
                  >
                    <Ionicons
                      name={kind === "direct" ? "person-outline" : "people-outline"}
                      size={15}
                      color={active ? tokens.onPrimary : tokens.textSecondary}
                    />
                    <SairaText
                      style={[
                        s.segmentText,
                        { color: active ? tokens.onPrimary : tokens.textSecondary },
                      ]}
                    >
                      {kind === "direct" ? "Direct Chats" : "Groups"}
                    </SairaText>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ marginVertical: 10 }}>
              <SearchBar
                value={search}
                onChangeText={setSearch}
                placeholder={
                  targetType === "direct" ? "Search contacts..." : "Search groups..."
                }
                label="Search recipient"
              />
            </View>

            <FlatList
              data={activeList}
              keyExtractor={(it) => `${it.messageType}-${it.id}`}
              style={{ maxHeight: 340 }}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => {
                    setSelected(item);
                    setError(null);
                    setStep("compose");
                  }}
                  style={({ pressed }) => [
                    s.recipientRow,
                    { borderBottomColor: tokens.border },
                    pressed && { backgroundColor: alpha(tokens.primary, 0.06) },
                  ]}
                >
                  <Avatar
                    name={item.name}
                    uri={item.avatarUrl}
                    icon={item.messageType === "group" ? "people" : undefined}
                    tint={getAvatarTint(item.id)}
                    size={42}
                  />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <SairaText
                      style={[s.recipientName, { color: tokens.text }]}
                      numberOfLines={1}
                    >
                      {item.name}
                    </SairaText>
                    {!!item.subtitle && (
                      <SairaText
                        style={[s.recipientMeta, { color: tokens.muted }]}
                        numberOfLines={1}
                      >
                        {item.subtitle}
                      </SairaText>
                    )}
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={tokens.muted} />
                </Pressable>
              )}
              ListEmptyComponent={
                <View style={s.emptyMini}>
                  <Ionicons
                    name={targetType === "direct" ? "person-outline" : "people-outline"}
                    size={26}
                    color={tokens.muted}
                  />
                  <SairaText style={[s.emptyMiniText, { color: tokens.muted }]}>
                    {targetType === "direct"
                      ? "No matching contacts found."
                      : "No matching groups found."}
                  </SairaText>
                </View>
              }
            />
          </View>
        )}

        {step === "compose" && selected && (
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ maxHeight: 540 }}
          >
            <View style={s.stepBody}>
              <View
                style={[
                  s.targetPill,
                  {
                    backgroundColor: alpha(tokens.primary, 0.09),
                    borderColor: alpha(tokens.primary, 0.25),
                  },
                ]}
              >
                <Avatar
                  name={selected.name}
                  uri={selected.avatarUrl}
                  icon={selected.messageType === "group" ? "people" : undefined}
                  tint={getAvatarTint(selected.id)}
                  size={28}
                />
                <View style={{ flex: 1 }}>
                  <SairaText style={[s.targetName, { color: tokens.text }]} numberOfLines={1}>
                    {selected.name}
                  </SairaText>
                  <SairaText style={[s.targetKind, { color: tokens.primary }]}>
                    {selected.messageType === "group" ? "Group chat" : "Direct message"}
                  </SairaText>
                </View>
                <Pressable onPress={() => setStep("recipient")}>
                  <SairaText style={[s.changeBtn, { color: tokens.primary }]}>
                    Change
                  </SairaText>
                </Pressable>
              </View>

              <View style={s.labelRow}>
                <SairaText style={[s.sectionLbl, { color: tokens.textSecondary }]}>
                  MESSAGE CONTENT
                </SairaText>
                <SairaText style={[s.charCount, { color: tokens.muted }]}>
                  {text.length}/{maxChars}
                </SairaText>
              </View>
              <SairaTextInput
                value={text}
                onChangeText={setText}
                placeholder="Type your scheduled message..."
                placeholderTextColor={tokens.muted}
                multiline
                maxLength={maxChars}
                style={[
                  s.textBox,
                  {
                    color: tokens.text,
                    backgroundColor: tokens.inputBg,
                    borderColor: tokens.border,
                  },
                ]}
              />

              <SairaText style={[s.helperNote, { color: tokens.muted }]}>
                Text messages only — attachments are not supported on scheduled sends.
              </SairaText>

              <DateTimeSchedulePicker
                tokens={tokens}
                value={targetDate}
                onChange={(d) => {
                  setTargetDate(d);
                  setError(null);
                }}
              />

              {!!error && (
                <SairaText style={[s.errorText, { color: tokens.danger }]}>{error}</SairaText>
              )}

              <View style={{ marginTop: 14 }}>
                <PrimaryButton
                  label="Review Schedule"
                  icon="arrow-forward"
                  onPress={() => {
                    if (validateCompose()) setStep("review");
                  }}
                />
              </View>
            </View>
          </ScrollView>
        )}

        {step === "review" && selected && (
          <View style={s.stepBody}>
            <View
              style={[
                s.reviewCard,
                { backgroundColor: tokens.inputBg, borderColor: tokens.border },
              ]}
            >
              <View style={s.reviewRow}>
                <SairaText style={[s.reviewKey, { color: tokens.muted }]}>Recipient</SairaText>
                <View style={s.reviewValRow}>
                  <Ionicons
                    name={selected.messageType === "group" ? "people-outline" : "person-outline"}
                    size={14}
                    color={tokens.primary}
                  />
                  <SairaText style={[s.reviewVal, { color: tokens.text }]} numberOfLines={1}>
                    {selected.name}
                  </SairaText>
                </View>
              </View>

              <View style={[s.divider, { backgroundColor: tokens.border }]} />

              <View style={s.reviewRow}>
                <SairaText style={[s.reviewKey, { color: tokens.muted }]}>Delivery</SairaText>
                <SairaText style={[s.reviewVal, { color: tokens.primary }]}>
                  {formatScheduledDateLabel(targetDate)} at{" "}
                  {formatScheduledTimeLabel(targetDate)}
                </SairaText>
              </View>

              <View style={s.reviewRow}>
                <SairaText style={[s.reviewKey, { color: tokens.muted }]}>Timezone</SairaText>
                <SairaText style={[s.reviewValSub, { color: tokens.textSecondary }]}>
                  {formatTimezoneSummary()}
                </SairaText>
              </View>

              <View style={[s.divider, { backgroundColor: tokens.border }]} />

              <SairaText style={[s.reviewKey, { color: tokens.muted, marginBottom: 4 }]}>
                Message Preview
              </SairaText>
              <SairaText style={[s.reviewMsg, { color: tokens.text }]}>
                {text.trim()}
              </SairaText>
            </View>

            {!!error && (
              <SairaText style={[s.errorText, { color: tokens.danger }]}>{error}</SairaText>
            )}

            <View style={s.reviewActions}>
              <Pressable
                disabled={submitting}
                onPress={() => setStep("compose")}
                style={[
                  s.secondaryBtn,
                  { backgroundColor: tokens.inputBg, borderColor: tokens.border },
                ]}
              >
                <SairaText style={[s.secondaryBtnText, { color: tokens.text }]}>
                  Edit
                </SairaText>
              </Pressable>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label={submitting ? "Scheduling..." : "Confirm Schedule"}
                  icon="checkmark-circle-outline"
                  onPress={() => void handleConfirm()}
                />
              </View>
            </View>
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  wrap: { paddingHorizontal: 8 },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  backIconBtn: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: {
    flex: 1,
    alignItems: "center",
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 16,
    includeFontPadding: false,
  },
  stepSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11,
    marginTop: 1,
  },
  stepBody: {
    paddingHorizontal: 4,
    paddingBottom: 6,
  },
  segmentTrack: {
    flexDirection: "row",
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 36,
    borderRadius: RADIUS.global,
  },
  segmentText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
  },
  recipientRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  recipientName: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  recipientMeta: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
  },
  emptyMini: {
    alignItems: "center",
    paddingVertical: 32,
    gap: 8,
  },
  emptyMiniText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
  },
  targetPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  targetName: {
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
  },
  targetKind: {
    fontFamily: secondaryFonts.medium,
    fontSize: 11,
  },
  changeBtn: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 10,
    marginBottom: 6,
  },
  sectionLbl: {
    fontFamily: fonts.semiBold,
    fontSize: 10.5,
    letterSpacing: 0.8,
  },
  charCount: {
    fontFamily: secondaryFonts.regular,
    fontSize: 10.5,
  },
  textBox: {
    minHeight: 82,
    maxHeight: 130,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    textAlignVertical: "top",
  },
  helperNote: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11,
    marginTop: 5,
  },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    marginTop: 8,
  },
  reviewCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  reviewRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  reviewKey: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
  },
  reviewValRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexShrink: 1,
  },
  reviewVal: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  reviewValSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    flexShrink: 1,
    textAlign: "right",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  reviewMsg: {
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  reviewActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
    alignItems: "center",
  },
  secondaryBtn: {
    height: 48,
    paddingHorizontal: 18,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: "center",
    alignItems: "center",
  },
  secondaryBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
});
