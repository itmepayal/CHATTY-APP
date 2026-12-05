import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet, PrimaryButton } from "../ui";
import {
  POLL_MAX_OPTIONS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_MAX_LENGTH,
  POLL_QUESTION_MAX_LENGTH,
} from "../../lib/api/messages.api";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts} from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

const POLL_DURATION_OPTIONS = [
  { id: "never", label: "No expiry", hours: 0 },
  { id: "1h", label: "1 hour", hours: 1 },
  { id: "24h", label: "24 hours", hours: 24 },
  { id: "3d", label: "3 days", hours: 72 },
  { id: "1w", label: "7 days", hours: 168 },
] as const;

type Props = {
  visible: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    question: string;
    options: string[];
    allowMultipleAnswers: boolean;
    isAnonymous: boolean;
    canChangeVote: boolean;
    expiresAt?: string | null;
  }) => Promise<void> | void;
};

export function CreatePollSheet({ visible, onClose, onSubmit }: Props) {
  const tokens = useChatTokens();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [allowMultipleAnswers, setAllowMultipleAnswers] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [canChangeVote, setCanChangeVote] = useState(true);
  const [durationId, setDurationId] = useState<(typeof POLL_DURATION_OPTIONS)[number]["id"]>("never");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setQuestion("");
    setOptions(["", ""]);
    setAllowMultipleAnswers(false);
    setIsAnonymous(false);
    setCanChangeVote(true);
    setDurationId("never");
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleOptionChange = (idx: number, val: string) => {
    setOptions((prev) => prev.map((o, i) => (i === idx ? val : o)));
  };

  const handleAddOption = () => {
    if (options.length >= POLL_MAX_OPTIONS) return;
    setOptions((prev) => [...prev, ""]);
  };

  const handleRemoveOption = (idx: number) => {
    if (options.length <= POLL_MIN_OPTIONS) return;
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async () => {
    const cleanQ = question.trim();
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!cleanQ) {
      setError("Enter a poll question.");
      return;
    }
    if (cleanOpts.length < POLL_MIN_OPTIONS) {
      setError(`Add at least ${POLL_MIN_OPTIONS} non-empty options.`);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const dur = POLL_DURATION_OPTIONS.find((d) => d.id === durationId);
      const expiresAt =
        dur && dur.hours > 0
          ? new Date(Date.now() + dur.hours * 3600_000).toISOString()
          : null;
      await onSubmit({
        question: cleanQ,
        options: cleanOpts,
        allowMultipleAnswers,
        isAnonymous,
        canChangeVote,
        expiresAt,
      });
      handleClose();
    } catch (err: any) {
      setError(err?.message || "Failed to create poll.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={handleClose}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: 520 }}
      >
        <SairaText style={[s.title, { color: tokens.text }]}>Create Poll</SairaText>
        <SairaText style={[s.label, { color: tokens.textSecondary }]}>Question</SairaText>
        <SairaTextInput
          value={question}
          onChangeText={setQuestion}
          placeholder="Ask a question..."
          placeholderTextColor={tokens.muted}
          maxLength={POLL_QUESTION_MAX_LENGTH}
          style={[
            s.input,
            {
              color: tokens.text,
              backgroundColor: tokens.inputBg,
              borderColor: tokens.border,
            },
          ]}
        />

        <SairaText style={[s.label, { color: tokens.textSecondary }]}>
          Options ({options.length}/{POLL_MAX_OPTIONS})
        </SairaText>
        {options.map((opt, idx) => (
          <View key={idx} style={s.optRow}>
            <SairaTextInput
              value={opt}
              onChangeText={(t) => handleOptionChange(idx, t)}
              placeholder={`Option ${idx + 1}`}
              placeholderTextColor={tokens.muted}
              maxLength={POLL_OPTION_MAX_LENGTH}
              style={[
                s.optInput,
                {
                  color: tokens.text,
                  backgroundColor: tokens.inputBg,
                  borderColor: tokens.border,
                },
              ]}
            />
            {options.length > POLL_MIN_OPTIONS && (
              <Pressable
                onPress={() => handleRemoveOption(idx)}
                accessibilityRole="button"
                accessibilityLabel={`Remove option ${idx + 1}`}
                style={s.removeBtn}
              >
                <Ionicons name="trash-outline" size={18} color={tokens.danger} />
              </Pressable>
            )}
          </View>
        ))}

        {options.length < POLL_MAX_OPTIONS && (
          <Pressable
            onPress={handleAddOption}
            accessibilityRole="button"
            style={s.addBtn}
          >
            <Ionicons name="add-circle-outline" size={18} color={tokens.primary} />
            <SairaText style={[s.addText, { color: tokens.primary }]}>Add option</SairaText>
          </Pressable>
        )}

        <View style={[s.toggleRow, { borderTopColor: tokens.border }]}>
          <SairaText style={[s.toggleLabel, { color: tokens.text }]}>
            Allow multiple answers
          </SairaText>
          <Switch
            value={allowMultipleAnswers}
            onValueChange={setAllowMultipleAnswers}
          />
        </View>
        <View style={[s.toggleRow, { borderTopColor: tokens.border }]}>
          <SairaText style={[s.toggleLabel, { color: tokens.text }]}>
            Anonymous voting
          </SairaText>
          <Switch value={isAnonymous} onValueChange={setIsAnonymous} />
        </View>
        <View style={[s.toggleRow, { borderTopColor: tokens.border }]}>
          <SairaText style={[s.toggleLabel, { color: tokens.text }]}>
            Allow vote changes
          </SairaText>
          <Switch value={canChangeVote} onValueChange={setCanChangeVote} />
        </View>

        <SairaText style={[s.label, { color: tokens.textSecondary }]}>
          Poll duration
        </SairaText>
        <View style={s.durationRow}>
          {POLL_DURATION_OPTIONS.map((d) => {
            const active = durationId === d.id;
            return (
              <Pressable
                key={d.id}
                onPress={() => setDurationId(d.id)}
                accessibilityRole="button"
                style={[
                  s.durationChip,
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
                    s.durationText,
                    { color: active ? tokens.primary : tokens.text },
                  ]}
                >
                  {d.label}
                </SairaText>
              </Pressable>
            );
          })}
        </View>

        {!!error && (
          <SairaText style={[s.errorText, { color: tokens.danger }]}>{error}</SairaText>
        )}

        <View style={{ marginTop: 14 }}>
          <PrimaryButton
            label={submitting ? "Creating..." : "Send Poll"}
            icon="stats-chart"
            onPress={() => void handleSubmit()}
          />
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  title: {
    fontFamily: fonts.bold,
    fontSize: 17,
    marginBottom: 12,
  },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    marginBottom: 6,
    marginTop: 8,
  },
  input: {
    minHeight: 44,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
  },
  optRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  optInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
  },
  removeBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
  },
  addText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toggleLabel: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
  },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    marginTop: 6,
  },
  durationRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 4,
  },
  durationChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  durationText: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
});
