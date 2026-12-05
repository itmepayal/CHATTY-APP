import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { BottomSheet, PrimaryButton } from "../ui";
import {
  REPORT_DETAILS_MAX_LENGTH,
  REPORT_REASONS,
  type ReportReason,
} from "../../lib/api/messages.api";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts} from "../../theme/themes";
import { useChatTokens } from "./chatTokens";

const REASON_LABELS: Record<ReportReason, string> = {
  spam: "Spam or unwanted messages",
  harassment: "Harassment or bullying",
  fake_account: "Fake account",
  inappropriate: "Inappropriate behavior",
  inappropriate_profile: "Inappropriate profile",
  inappropriate_content: "Inappropriate content",
  impersonation: "Impersonation",
  hate_speech: "Hate speech",
  other: "Other",
};

type Props = {
  visible: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    reason: ReportReason;
    details?: string;
  }) => Promise<void> | void;
};

export function ReportUserSheet({ visible, onClose, onSubmit }: Props) {
  const tokens = useChatTokens();
  const [reason, setReason] = useState<ReportReason>("spam");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        reason,
        details: details.trim() || undefined,
      });
      setDetails("");
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to submit report.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: 500 }}
      >
        <SairaText style={[s.title, { color: tokens.text }]}>Report User</SairaText>
        <SairaText style={[s.sub, { color: tokens.muted }]}>
          Select a reason and optionally add context for moderators.
        </SairaText>

        <View style={s.list}>
          {REPORT_REASONS.map((r) => {
            const active = reason === r;
            return (
              <Pressable
                key={r}
                onPress={() => setReason(r)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={[
                  s.reasonRow,
                  {
                    backgroundColor: active
                      ? alpha(tokens.primary, 0.14)
                      : tokens.inputBg,
                    borderColor: active ? tokens.primary : tokens.border,
                  },
                ]}
              >
                <SairaText
                  style={[
                    s.reasonText,
                    { color: active ? tokens.primary : tokens.text },
                  ]}
                >
                  {REASON_LABELS[r]}
                </SairaText>
              </Pressable>
            );
          })}
        </View>

        <SairaTextInput
          value={details}
          onChangeText={setDetails}
          placeholder="Additional details (optional, max 500 chars)..."
          placeholderTextColor={tokens.muted}
          multiline
          maxLength={REPORT_DETAILS_MAX_LENGTH}
          style={[
            s.details,
            {
              color: tokens.text,
              backgroundColor: tokens.inputBg,
              borderColor: tokens.border,
            },
          ]}
        />

        {!!error && (
          <SairaText style={[s.errorText, { color: tokens.danger }]}>{error}</SairaText>
        )}

        <View style={{ marginTop: 12 }}>
          <PrimaryButton
            label={submitting ? "Submitting..." : "Submit Report"}
            icon="flag-outline"
            onPress={() => void handleSubmit()}
          />
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  title: { fontFamily: fonts.bold, fontSize: 17 },
  sub: { fontFamily: secondaryFonts.regular, fontSize: 12.5, marginTop: 2, marginBottom: 10 },
  list: { gap: 6, marginBottom: 12 },
  reasonRow: {
    minHeight: 42,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    paddingHorizontal: 12,
    justifyContent: "center",
  },
  reasonText: { fontFamily: fonts.medium, fontSize: 13.5 },
  details: {
    minHeight: 80,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    textAlignVertical: "top",
  },
  errorText: { fontFamily: fonts.medium, fontSize: 12.5, marginTop: 8 },
});
