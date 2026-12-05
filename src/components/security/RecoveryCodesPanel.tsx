import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Text, UiPalette, fonts, usePalette } from "../ui";
import { alpha } from "../../theme/theme";
import {
  Banner,
  IntroCard,
  SUCCESS,
  SectionTitle,
} from "../settings/settings";
import { copySensitiveText } from "../../lib/security/twoFactorHelpers";

type Props = {
  codes: string[];
  warning?: string;
  warningTitle?: string;
  sectionTitle?: string;
  emptyMessage?: string;
  shareTitle?: string;
};

export function RecoveryCodesPanel({
  codes,
  warning,
  warningTitle = "Keep these safe",
  sectionTitle = "Your recovery codes",
  emptyMessage = "No recovery codes were returned by the server.",
  shareTitle = "Chatty recovery codes",
}: Props) {
  const p = usePalette();
  const st = useMemo(() => makeStyles(p), [p]);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "shared">(
    "idle",
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const onCopyAll = async () => {
    if (!codes.length) return;
    const outcome = await copySensitiveText(codes.join("\n"), shareTitle);
    if (outcome === "unavailable") return;
    setCopyStatus(outcome);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopyStatus("idle"), 2500);
  };

  return (
    <View style={st.wrap}>
      <IntroCard
        icon="warning"
        tone="warn"
        title={warningTitle}
        text={
          warning ||
          "Each code works once. Store them in a secure password manager or safe place. They won't be shown again."
        }
      />

      <View style={st.section}>
        <SectionTitle
          title={sectionTitle}
          icon="key-outline"
          hint={codes.length ? `${codes.length} codes` : undefined}
        />

        {codes.length ? (
          <>
            <View style={st.grid}>
              {codes.map((c) => (
                <View key={c} style={st.codeChip}>
                  <SairaText selectable style={st.code}>
                    {c}
                  </SairaText>
                </View>
              ))}
            </View>

            <Pressable
              onPress={onCopyAll}
              accessibilityRole="button"
              accessibilityLabel="Copy all recovery codes"
              style={({ pressed }) => [
                st.copyBtn,
                copyStatus !== "idle" && st.copyBtnDone,
                pressed && { opacity: 0.72 },
              ]}
            >
              <Ionicons
                name={
                  copyStatus !== "idle" ? "checkmark-circle" : "copy-outline"
                }
                size={16}
                color={copyStatus !== "idle" ? SUCCESS : p.primary}
              />
              <SairaText
                style={[
                  st.copyText,
                  copyStatus !== "idle" && { color: SUCCESS },
                ]}
              >
                {copyStatus === "copied"
                  ? "Recovery codes copied"
                  : copyStatus === "shared"
                    ? "Recovery codes shared"
                    : "Copy all recovery codes"}
              </SairaText>
            </Pressable>
          </>
        ) : (
          <Banner tone="warn" text={emptyMessage} />
        )}
      </View>
    </View>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    wrap: { gap: 22 },
    section: { gap: 8 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
    codeChip: {
      flexBasis: "48%",
      flexGrow: 1,
      paddingVertical: 13,
      paddingHorizontal: 10,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      alignItems: "center",
    },
    code: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      letterSpacing: 1,
      color: p.text,
      includeFontPadding: false,
    },
    copyBtn: {
      marginTop: 6,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.1),
      borderWidth: 1,
      borderColor: alpha(p.primary, 0.28),
    },
    copyBtnDone: {
      backgroundColor: alpha(SUCCESS, 0.1),
      borderColor: alpha(SUCCESS, 0.35),
    },
    copyText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      lineHeight: 17,
      color: p.primary,
      includeFontPadding: false,
    },
  });
