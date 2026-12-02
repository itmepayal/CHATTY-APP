import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet, PrimaryButton } from "../ui";
import { MAX_TEXT_LENGTH } from "../../lib/api/messages.api";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

type PresetOption = {
  id: string;
  label: string;
  computeDate: () => Date;
};

const PRESETS: PresetOption[] = [
  {
    id: "15m",
    label: "In 15 minutes",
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

type Props = {
  visible: boolean;
  initialText?: string;
  initialScheduledFor?: string;
  title?: string;
  submitLabel?: string;
  onClose: () => void;
  onConfirm: (payload: { text: string; scheduledFor: string }) => Promise<void> | void;
};

export function SchedulePickerSheet({
  visible,
  initialText = "",
  initialScheduledFor,
  title = "Schedule Message",
  submitLabel = "Schedule",
  onClose,
  onConfirm,
}: Props) {
  const tokens = useChatTokens();
  const [text, setText] = useState(initialText);
  const [selectedPreset, setSelectedPreset] = useState<string>("1h");
  const [customMinutes, setCustomMinutes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setText(initialText);
      setError(null);
    }
  }, [visible, initialText]);

  const computeTargetDate = (): Date => {
    const mins = Number(customMinutes.trim());
    if (customMinutes.trim() && Number.isFinite(mins)) {
      return new Date(Date.now() + mins * 60_000);
    }
    if (selectedPreset === "existing" && initialScheduledFor) {
      return new Date(initialScheduledFor);
    }
    const preset = PRESETS.find((p) => p.id === selectedPreset) || PRESETS[1];
    return preset.computeDate();
  };

  const handleConfirm = async () => {
    const cleanText = text.trim();
    if (!cleanText) {
      setError("Enter a message to schedule.");
      return;
    }
    const when = computeTargetDate();
    const diffMs = when.getTime() - Date.now();
    if (
      Number.isNaN(when.getTime()) ||
      diffMs < 35_000 ||
      diffMs > 30 * 86_400_000
    ) {
      setError("Pick a time between 1 minute and 30 days from now.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onConfirm({
        text: cleanText,
        scheduledFor: when.toISOString(),
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to schedule message.");
    } finally {
      setSubmitting(false);
    }
  };

  const previewDate = computeTargetDate();

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={[s.title, { color: tokens.text }]}>{title}</Text>

      <Text style={[s.label, { color: tokens.textSecondary }]}>Message</Text>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="Write message to send later..."
        placeholderTextColor={tokens.muted}
        multiline
        maxLength={MAX_TEXT_LENGTH}
        style={[
          s.textBox,
          {
            color: tokens.text,
            backgroundColor: tokens.inputBg,
            borderColor: tokens.border,
          },
        ]}
      />

      <Text style={[s.label, { color: tokens.textSecondary }]}>When to send</Text>
      <View style={s.presetGrid}>
        {PRESETS.map((p) => {
          const active = !customMinutes.trim() && selectedPreset === p.id;
          return (
            <Pressable
              key={p.id}
              onPress={() => {
                setCustomMinutes("");
                setSelectedPreset(p.id);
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
              <Text
                style={[
                  s.presetText,
                  { color: active ? tokens.primary : tokens.text },
                ]}
              >
                {p.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={s.customRow}>
        <Ionicons name="time-outline" size={16} color={tokens.muted} />
        <TextInput
          value={customMinutes}
          onChangeText={setCustomMinutes}
          keyboardType="number-pad"
          placeholder="Or minutes from now (e.g. 5)"
          placeholderTextColor={tokens.muted}
          style={[
            s.customInput,
            {
              color: tokens.text,
              backgroundColor: tokens.inputBg,
              borderColor: tokens.border,
            },
          ]}
        />
      </View>

      {!Number.isNaN(previewDate.getTime()) && (
        <Text style={[s.preview, { color: tokens.muted }]}>
          Sends at: {previewDate.toLocaleString()}
        </Text>
      )}

      {!!error && (
        <Text style={[s.errorText, { color: tokens.danger }]}>{error}</Text>
      )}

      <View style={{ marginTop: 12 }}>
        <PrimaryButton
          label={submitting ? "Saving..." : submitLabel}
          icon="calendar"
          onPress={() => void handleConfirm()}
        />
      </View>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  title: {
    fontFamily: fonts.bold,
    fontSize: 17,
    marginBottom: 10,
  },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    marginTop: 8,
    marginBottom: 6,
  },
  textBox: {
    minHeight: 72,
    maxHeight: 130,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    fontFamily: fonts.regular,
    fontSize: 14,
    textAlignVertical: "top",
  },
  presetGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 38,
    justifyContent: "center",
  },
  presetText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
  },
  customRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
  },
  customInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontFamily: fonts.regular,
    fontSize: 13.5,
  },
  preview: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    marginTop: 8,
  },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    marginTop: 6,
  },
});
