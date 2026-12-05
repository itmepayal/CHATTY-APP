import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet, PrimaryButton } from "../ui";
import { MAX_TEXT_LENGTH } from "../../lib/api/messages.api";
import {
  SCHEDULE_GROUP_MAX_TEXT,
  SCHEDULE_MAX_LEAD_MS,
  SCHEDULE_MIN_LEAD_MS,
  resolveDeviceTimezone,
} from "../../lib/scheduled/scheduledStore";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import { ChatTokens, useChatTokens } from "./chatTokens";

export type DateTimeScheduleValue = {
  date: Date;
  timezone: string;
};

type PresetId = "15m" | "1h" | "3h" | "tonight" | "tomorrow" | "custom";

type PresetOption = {
  id: PresetId;
  label: string;
  computeDate: () => Date;
};

const buildPresets = (): PresetOption[] => [
  {
    id: "15m",
    label: "In 15m",
    computeDate: () => new Date(Date.now() + 15 * 60_000),
  },
  {
    id: "1h",
    label: "In 1 hour",
    computeDate: () => new Date(Date.now() + 60 * 60_000),
  },
  {
    id: "3h",
    label: "In 3 hours",
    computeDate: () => new Date(Date.now() + 3 * 60 * 60_000),
  },
  {
    id: "tonight",
    label: "Tonight 8:00 PM",
    computeDate: () => {
      const d = new Date();
      d.setHours(20, 0, 0, 0);
      if (d.getTime() <= Date.now() + 60_000) {
        d.setDate(d.getDate() + 1);
      }
      return d;
    },
  },
  {
    id: "tomorrow",
    label: "Tomorrow 9:00 AM",
    computeDate: () => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d;
    },
  },
];

export function formatTimezoneSummary(tz?: string): string {
  const zone = tz || resolveDeviceTimezone();
  try {
    const offsetMin = -new Date().getTimezoneOffset();
    const sign = offsetMin >= 0 ? "+" : "-";
    const abs = Math.abs(offsetMin);
    const hh = Math.floor(abs / 60);
    const mm = abs % 60;
    const gmt = mm ? `GMT${sign}${hh}:${String(mm).padStart(2, "0")}` : `GMT${sign}${hh}`;
    return `${zone} (${gmt})`;
  } catch {
    return zone;
  }
}

export function formatCountdownLabel(target: Date): string {
  const diffMs = target.getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return "Past time";
  const mins = Math.round(diffMs / 60_000);
  if (mins < 60) return `In ${Math.max(1, mins)}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins > 0 ? `In ${hrs}h ${remMins}m` : `In ${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `In ${days}d ${remHrs}h` : `In ${days}d`;
}

export function formatScheduledDateLabel(isoOrDate: string | Date): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "Invalid date";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startTarget - startToday) / 86_400_000);

  if (dayDiff === 0) return "Today";
  if (dayDiff === 1) return "Tomorrow";
  return d.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatScheduledTimeLabel(isoOrDate: string | Date): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

type DatePickerProps = {
  tokens: ChatTokens;
  value: Date;
  onChange: (next: Date) => void;
};

export function DateTimeSchedulePicker({ tokens, value, onChange }: DatePickerProps) {
  const [preset, setPreset] = useState<PresetId>("custom");
  const presets = useMemo(() => buildPresets(), []);

  const dayOptions = useMemo(() => {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    return Array.from({ length: 30 }, (_, offset) => {
      const d = new Date(base);
      d.setDate(base.getDate() + offset);
      const label =
        offset === 0
          ? "Today"
          : offset === 1
            ? "Tomorrow"
            : d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
      return { offset, date: d, label };
    });
  }, []);

  const selectedDayOffset = useMemo(() => {
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startVal = new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
    return Math.max(0, Math.min(29, Math.round((startVal - startToday) / 86_400_000)));
  }, [value]);

  const hour24 = value.getHours();
  const minute = value.getMinutes();
  const isPM = hour24 >= 12;
  const displayHour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const timezoneLabel = useMemo(() => formatTimezoneSummary(), []);

  const updateWith = (mutator: (draft: Date) => void) => {
    const next = new Date(value.getTime());
    next.setSeconds(0, 0);
    mutator(next);
    setPreset("custom");
    onChange(next);
  };

  const selectDay = (dayDate: Date) => {
    updateWith((draft) => {
      draft.setFullYear(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate());
    });
  };

  const shiftHour = (delta: number) => {
    updateWith((draft) => {
      const nextHour = ((draft.getHours() + delta) % 24 + 24) % 24;
      draft.setHours(nextHour);
    });
  };

  const shiftMinute = (delta: number) => {
    updateWith((draft) => {
      const nextMin = ((draft.getMinutes() + delta) % 60 + 60) % 60;
      draft.setMinutes(nextMin);
    });
  };

  const togglePeriod = () => {
    updateWith((draft) => {
      const h = draft.getHours();
      draft.setHours(h >= 12 ? h - 12 : h + 12);
    });
  };

  const diffMs = value.getTime() - Date.now();
  const isTooSoon = Number.isNaN(diffMs) || diffMs < SCHEDULE_MIN_LEAD_MS;
  const isTooFar = diffMs > SCHEDULE_MAX_LEAD_MS;

  return (
    <View style={s.pickerWrap}>
      <SairaText style={[s.sectionLbl, { color: tokens.textSecondary }]}>
        QUICK PRESETS
      </SairaText>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.presetScroll}
      >
        {presets.map((p) => {
          const active = preset === p.id;
          return (
            <Pressable
              key={p.id}
              onPress={() => {
                setPreset(p.id);
                onChange(p.computeDate());
              }}
              accessibilityRole="button"
              style={[
                s.presetChip,
                {
                  backgroundColor: active
                    ? alpha(tokens.primary, 0.16)
                    : tokens.inputBg,
                  borderColor: active ? tokens.primary : tokens.border,
                },
              ]}
            >
              <SairaText
                style={[
                  s.presetText,
                  { color: active ? tokens.primary : tokens.text },
                ]}
              >
                {p.label}
              </SairaText>
            </Pressable>
          );
        })}
      </ScrollView>

      <SairaText style={[s.sectionLbl, { color: tokens.textSecondary }]}>
        SELECT DATE
      </SairaText>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.dayScroll}
      >
        {dayOptions.map((d) => {
          const active = d.offset === selectedDayOffset;
          return (
            <Pressable
              key={d.offset}
              onPress={() => selectDay(d.date)}
              accessibilityRole="button"
              style={[
                s.dayChip,
                {
                  backgroundColor: active
                    ? tokens.primary
                    : tokens.inputBg,
                  borderColor: active ? tokens.primary : tokens.border,
                },
              ]}
            >
              <SairaText
                style={[
                  s.dayChipText,
                  { color: active ? tokens.onPrimary : tokens.text },
                ]}
              >
                {d.label}
              </SairaText>
            </Pressable>
          );
        })}
      </ScrollView>

      <SairaText style={[s.sectionLbl, { color: tokens.textSecondary }]}>
        SELECT TIME
      </SairaText>
      <View
        style={[
          s.timeBox,
          { backgroundColor: tokens.inputBg, borderColor: tokens.border },
        ]}
      >
        <View style={s.timeStepperRow}>
          <View style={s.timeCol}>
            <Pressable
              onPress={() => shiftHour(1)}
              accessibilityRole="button"
              accessibilityLabel="Increase hour"
              style={[s.stepBtn, { backgroundColor: tokens.card }]}
            >
              <Ionicons name="chevron-up" size={18} color={tokens.text} />
            </Pressable>
            <SairaText style={[s.timeDigit, { color: tokens.text }]}>
              {String(displayHour12).padStart(2, "0")}
            </SairaText>
            <Pressable
              onPress={() => shiftHour(-1)}
              accessibilityRole="button"
              accessibilityLabel="Decrease hour"
              style={[s.stepBtn, { backgroundColor: tokens.card }]}
            >
              <Ionicons name="chevron-down" size={18} color={tokens.text} />
            </Pressable>
          </View>

          <SairaText style={[s.timeColon, { color: tokens.muted }]}>:</SairaText>

          <View style={s.timeCol}>
            <Pressable
              onPress={() => shiftMinute(5)}
              onLongPress={() => shiftMinute(1)}
              accessibilityRole="button"
              accessibilityLabel="Increase minutes"
              style={[s.stepBtn, { backgroundColor: tokens.card }]}
            >
              <Ionicons name="chevron-up" size={18} color={tokens.text} />
            </Pressable>
            <SairaText style={[s.timeDigit, { color: tokens.text }]}>
              {String(minute).padStart(2, "0")}
            </SairaText>
            <Pressable
              onPress={() => shiftMinute(-5)}
              onLongPress={() => shiftMinute(-1)}
              accessibilityRole="button"
              accessibilityLabel="Decrease minutes"
              style={[s.stepBtn, { backgroundColor: tokens.card }]}
            >
              <Ionicons name="chevron-down" size={18} color={tokens.text} />
            </Pressable>
          </View>

          <Pressable
            onPress={togglePeriod}
            accessibilityRole="button"
            accessibilityLabel={`Switch AM or PM, currently ${isPM ? "PM" : "AM"}`}
            style={[
              s.periodBtn,
              {
                backgroundColor: alpha(tokens.primary, 0.14),
                borderColor: alpha(tokens.primary, 0.35),
              },
            ]}
          >
            <SairaText style={[s.periodText, { color: tokens.primary }]}>
              {isPM ? "PM" : "AM"}
            </SairaText>
          </Pressable>
        </View>

        <View style={s.minuteNudgeRow}>
          {[-1, +1, +10].map((delta) => (
            <Pressable
              key={delta}
              onPress={() => shiftMinute(delta)}
              style={[s.nudgeChip, { backgroundColor: tokens.card, borderColor: tokens.border }]}
            >
              <SairaText style={[s.nudgeText, { color: tokens.textSecondary }]}>
                {delta > 0 ? `+${delta}m` : `${delta}m`}
              </SairaText>
            </Pressable>
          ))}
        </View>
      </View>

      <View
        style={[
          s.summaryBox,
          {
            backgroundColor: isTooSoon || isTooFar
              ? tokens.dangerBg
              : alpha(tokens.primary, 0.08),
            borderColor: isTooSoon || isTooFar
              ? alpha(tokens.danger, 0.35)
              : alpha(tokens.primary, 0.22),
          },
        ]}
      >
        <View style={s.summaryTop}>
          <Ionicons
            name={isTooSoon || isTooFar ? "alert-circle-outline" : "calendar-outline"}
            size={15}
            color={isTooSoon || isTooFar ? tokens.danger : tokens.primary}
          />
          <SairaText
            style={[
              s.summaryMain,
              { color: isTooSoon || isTooFar ? tokens.danger : tokens.text },
            ]}
          >
            {formatScheduledDateLabel(value)} at {formatScheduledTimeLabel(value)}
          </SairaText>
          <View
            style={[
              s.countdownBadge,
              {
                backgroundColor: isTooSoon || isTooFar
                  ? alpha(tokens.danger, 0.14)
                  : alpha(tokens.primary, 0.14),
              },
            ]}
          >
            <SairaText
              style={[
                s.countdownText,
                { color: isTooSoon || isTooFar ? tokens.danger : tokens.primary },
              ]}
            >
              {isTooFar ? "> 30d limit" : formatCountdownLabel(value)}
            </SairaText>
          </View>
        </View>
        <SairaText style={[s.tzText, { color: tokens.muted }]}>
          Timezone: {timezoneLabel}
        </SairaText>
      </View>
    </View>
  );
}

type Props = {
  visible: boolean;
  initialText?: string;
  initialScheduledFor?: string;
  recipientLabel?: string;
  isGroup?: boolean;
  title?: string;
  submitLabel?: string;
  onClose: () => void;
  onConfirm: (payload: {
    text: string;
    scheduledFor: string;
    timezone: string;
  }) => Promise<void> | void;
};

export function SchedulePickerSheet({
  visible,
  initialText = "",
  initialScheduledFor,
  recipientLabel,
  isGroup = false,
  title = "Schedule Message",
  submitLabel = "Schedule Message",
  onClose,
  onConfirm,
}: Props) {
  const tokens = useChatTokens();
  const [text, setText] = useState(initialText);
  const [targetDate, setTargetDate] = useState<Date>(
    () => new Date(Date.now() + 60 * 60_000),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  const maxChars = isGroup ? SCHEDULE_GROUP_MAX_TEXT : MAX_TEXT_LENGTH;

  useEffect(() => {
    if (!visible) return;
    setText(initialText);
    setError(null);
    if (initialScheduledFor) {
      const parsed = new Date(initialScheduledFor);
      if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now() + 60_000) {
        setTargetDate(parsed);
        return;
      }
    }
    setTargetDate(new Date(Date.now() + 60 * 60_000));
  }, [visible, initialText, initialScheduledFor]);

  const handleConfirm = async () => {
    if (submitLockRef.current || submitting) return;
    const cleanText = text.trim();
    if (!cleanText) {
      setError("Enter a message to schedule.");
      return;
    }
    if (cleanText.length > maxChars) {
      setError(`Message exceeds ${maxChars} characters.`);
      return;
    }

    const diffMs = targetDate.getTime() - Date.now();
    if (Number.isNaN(targetDate.getTime()) || diffMs < SCHEDULE_MIN_LEAD_MS) {
      setError("Pick a future time at least 1 minute from now.");
      return;
    }
    if (diffMs > SCHEDULE_MAX_LEAD_MS) {
      setError("Scheduled time cannot exceed 30 days from now.");
      return;
    }

    setError(null);
    setSubmitting(true);
    submitLockRef.current = true;
    try {
      await onConfirm({
        text: cleanText,
        scheduledFor: targetDate.toISOString(),
        timezone: resolveDeviceTimezone(),
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to save scheduled message.");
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
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: 620 }}
      >
        <View style={s.sheetContent}>
          <View style={s.headerRow}>
            <View style={{ flex: 1 }}>
              <SairaText style={[s.title, { color: tokens.text }]}>{title}</SairaText>
              {!!recipientLabel && (
                <SairaText style={[s.recipientSub, { color: tokens.muted }]}>
                  To: {recipientLabel}
                </SairaText>
              )}
            </View>
            <Pressable
              onPress={() => {
                if (!submitting) onClose();
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close schedule picker"
            >
              <Ionicons name="close" size={20} color={tokens.muted} />
            </Pressable>
          </View>

          <View style={s.labelRow}>
            <SairaText style={[s.sectionLbl, { color: tokens.textSecondary }]}>
              MESSAGE
            </SairaText>
            <SairaText style={[s.charCount, { color: tokens.muted }]}>
              {text.length}/{maxChars}
            </SairaText>
          </View>
          <SairaTextInput
            value={text}
            onChangeText={setText}
            placeholder="Write message to send later..."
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
              label={submitting ? "Saving..." : submitLabel}
              icon="calendar-outline"
              onPress={() => void handleConfirm()}
            />
          </View>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  sheetContent: {
    paddingHorizontal: 10,
    paddingBottom: 6,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 17,
    includeFontPadding: false,
  },
  recipientSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    marginTop: 2,
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 6,
  },
  sectionLbl: {
    fontFamily: fonts.semiBold,
    fontSize: 10.5,
    letterSpacing: 0.8,
    marginTop: 10,
    marginBottom: 6,
    includeFontPadding: false,
  },
  charCount: {
    fontFamily: secondaryFonts.regular,
    fontSize: 10.5,
    marginTop: 8,
  },
  textBox: {
    minHeight: 74,
    maxHeight: 130,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    textAlignVertical: "top",
  },
  pickerWrap: {
    marginTop: 4,
  },
  presetScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    justifyContent: "center",
  },
  presetText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  dayScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  dayChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    justifyContent: "center",
  },
  dayChipText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  timeBox: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  timeStepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  timeCol: {
    alignItems: "center",
    gap: 4,
  },
  stepBtn: {
    width: 44,
    height: 30,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  timeDigit: {
    fontFamily: fonts.bold,
    fontSize: 22,
    minWidth: 34,
    textAlign: "center",
    includeFontPadding: false,
  },
  timeColon: {
    fontFamily: fonts.bold,
    fontSize: 20,
    marginHorizontal: -2,
  },
  periodBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    marginLeft: 4,
  },
  periodText: {
    fontFamily: fonts.bold,
    fontSize: 13.5,
  },
  minuteNudgeRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
  },
  nudgeChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
  },
  nudgeText: {
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  summaryBox: {
    marginTop: 12,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  summaryTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  summaryMain: {
    flex: 1,
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
  },
  countdownBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.global,
  },
  countdownText: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
  },
  tzText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11,
    marginLeft: 21,
  },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    marginTop: 8,
  },
});
