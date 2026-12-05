import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";
import { Text, UiPalette, fonts, usePalette, secondaryFonts} from "../ui";
import { alpha } from "../../theme/theme";
import { Card, SUCCESS } from "../settings/settings";
import {
  copySensitiveText,
  groupManualKey,
  normalizeManualKey,
} from "../../lib/security/twoFactorHelpers";

type Props = {
  qrCodeUrl?: string;
  otpauthUrl?: string;
  manualKey?: string;
  caption?: string;
  accessibilityLabel?: string;
};

export function TwoFactorQrCard({
  qrCodeUrl,
  otpauthUrl,
  manualKey,
  caption = "Scan this code with your authenticator app",
  accessibilityLabel = "Two-factor QR code",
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

  const groupedKey = groupManualKey(manualKey);
  const rawKey = normalizeManualKey(manualKey);

  const onCopyKey = async () => {
    if (!rawKey) return;
    const outcome = await copySensitiveText(rawKey, "Chatty authenticator key");
    if (outcome === "unavailable") return;
    setCopyStatus(outcome);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopyStatus("idle"), 2500);
  };

  return (
    <Card>
      <View style={st.qrWrap}>
        <View style={st.qrBox}>
          {qrCodeUrl ? (
            <Image
              source={{ uri: qrCodeUrl }}
              style={st.qrImg}
              resizeMode="contain"
              accessibilityLabel={accessibilityLabel}
            />
          ) : otpauthUrl ? (
            <QRCode value={otpauthUrl} size={176} />
          ) : (
            <View style={st.qrEmpty}>
              <Ionicons name="qr-code-outline" size={40} color={p.muted} />
            </View>
          )}
        </View>

        <SairaText style={st.qrCaption}>{caption}</SairaText>

        {!!groupedKey && (
          <View style={st.manualWrap}>
            <SairaText style={st.or}>
              Can&apos;t scan? Enter this setup key manually
            </SairaText>
            <SairaText selectable style={st.secret}>
              {groupedKey}
            </SairaText>
            <Pressable
              onPress={onCopyKey}
              accessibilityRole="button"
              accessibilityLabel="Copy setup key"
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
                size={15}
                color={copyStatus !== "idle" ? SUCCESS : p.primary}
              />
              <SairaText
                style={[
                  st.copyText,
                  copyStatus !== "idle" && { color: SUCCESS },
                ]}
              >
                {copyStatus === "copied"
                  ? "Setup key copied"
                  : copyStatus === "shared"
                    ? "Key shared"
                    : "Copy setup key"}
              </SairaText>
            </Pressable>
          </View>
        )}
      </View>
    </Card>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    qrWrap: {
      alignItems: "center",
      gap: 12,
      paddingVertical: 18,
      paddingHorizontal: 14,
    },
    qrBox: {
      padding: 14,
      backgroundColor: "#FFFFFF",
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
    },
    qrImg: { width: 176, height: 176 },
    qrEmpty: {
      width: 176,
      height: 176,
      alignItems: "center",
      justifyContent: "center",
    },
    qrCaption: {
      fontFamily: fonts.medium,
      fontSize: 13,
      lineHeight: 18,
      color: p.text,
      textAlign: "center",
      includeFontPadding: false,
    },
    manualWrap: {
      width: "100%",
      alignItems: "center",
      gap: 10,
      marginTop: 4,
    },
    or: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 16,
      color: p.muted,
      textAlign: "center",
      includeFontPadding: false,
    },
    secret: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      lineHeight: 20,
      letterSpacing: 1.4,
      color: p.text,
      backgroundColor: alpha(p.muted, 0.12),
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: RADIUS.global,
      overflow: "hidden",
      textAlign: "center",
      includeFontPadding: false,
    },
    copyBtn: {
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 8,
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
      fontSize: 12.5,
      lineHeight: 16,
      color: p.primary,
      includeFontPadding: false,
    },
  });
