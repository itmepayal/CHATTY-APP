import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Text, UiPalette, fonts, usePalette } from "../ui";
import { alpha } from "../../theme/theme";
import { secondaryFonts } from "../../theme/typography";
import { MappedSession } from "../../lib/sessions/sessionHelpers";
import { DANGER, SUCCESS } from "../settings/settings";

type Props = {
  loading: boolean;
  hasError: boolean;
  totalCount: number;
  otherCount: number;
  currentSession?: MappedSession;
};

export function SecurityOverviewCard({
  loading,
  hasError,
  totalCount,
  otherCount,
  currentSession,
}: Props) {
  const p = usePalette();
  const st = makeStyles(p);

  const isHealthyOnlyThis = !loading && !hasError && currentSession && otherCount === 0;
  const accent = loading
    ? p.primary
    : hasError && totalCount === 0
      ? DANGER
      : isHealthyOnlyThis
        ? SUCCESS
        : p.primary;

  const badgeText = loading
    ? "Loading..."
    : hasError && totalCount === 0
      ? "Unable to load sessions"
      : `${totalCount} ${totalCount === 1 ? "device" : "devices"} signed in`;

  const description = loading
    ? "Checking your active sessions across all signed-in devices."
    : hasError && totalCount === 0
      ? "We couldn't verify active devices right now. Retry below to refresh your security status."
      : isHealthyOnlyThis
        ? "Your account is currently signed in only on this device."
        : otherCount > 0
          ? "Review your active sessions below and sign out any device you don't recognise."
          : "Review the devices signed in to your account and keep your credentials secure.";

  const statusText = loading
    ? "Checking..."
    : currentSession
      ? "Current device active"
      : totalCount > 0
        ? "Session unverified"
        : "No active sessions";

  return (
    <View
      style={st.card}
      accessibilityRole="summary"
      accessibilityLabel={`Security overview. ${badgeText}. ${description}`}
    >
      <View style={st.headerRow}>
        <View
          style={[st.iconWrap, { backgroundColor: alpha(accent, 0.14) }]}
          accessible={false}
        >
          <Ionicons
            name={
              hasError && totalCount === 0
                ? "alert-circle"
                : "shield-checkmark"
            }
            size={22}
            color={accent}
          />
        </View>

        <View style={st.headerText}>
          <SairaText style={st.title}>Session security</SairaText>
          <SairaText style={st.subtitle}>{badgeText}</SairaText>
        </View>
      </View>

      {!loading && !(hasError && totalCount === 0) ? (
        <View style={st.metricsRow}>
          <View style={st.metricBox}>
            <SairaText style={st.metricLabel}>Active sessions</SairaText>
            <SairaText style={st.metricValue}>{String(totalCount)}</SairaText>
          </View>
          <View style={st.metricDivider} />
          <View style={st.metricBox}>
            <SairaText style={st.metricLabel}>This device</SairaText>
            <View style={st.statusInline}>
              <View
                style={[
                  st.dot,
                  {
                    backgroundColor: currentSession ? SUCCESS : p.muted,
                  },
                ]}
              />
              <SairaText style={st.metricStatus} numberOfLines={1}>
                {statusText}
              </SairaText>
            </View>
          </View>
        </View>
      ) : null}

      <SairaText style={st.description}>{description}</SairaText>
    </View>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    card: {
      padding: 16,
      gap: 14,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    iconWrap: {
      width: 44,
      height: 44,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    headerText: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    title: {
      fontFamily: fonts.semiBold,
      fontSize: 15.5,
      lineHeight: 20,
      color: p.text,
      includeFontPadding: false,
    },
    subtitle: {
      fontFamily: secondaryFonts.medium,
      fontSize: 12.5,
      lineHeight: 17,
      color: p.primary,
      includeFontPadding: false,
    },
    metricsRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
    },
    metricBox: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    metricDivider: {
      width: StyleSheet.hairlineWidth,
      height: 28,
      backgroundColor: p.line,
      marginHorizontal: 12,
    },
    metricLabel: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 15,
      color: p.muted,
      includeFontPadding: false,
    },
    metricValue: {
      fontFamily: fonts.semiBold,
      fontSize: 16,
      lineHeight: 21,
      color: p.text,
      includeFontPadding: false,
    },
    statusInline: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    dot: {
      width: 7,
      height: 7,
      borderRadius: RADIUS.full,
    },
    metricStatus: {
      fontFamily: fonts.medium,
      fontSize: 13,
      lineHeight: 18,
      color: p.text,
      flexShrink: 1,
      includeFontPadding: false,
    },
    description: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.text2,
      includeFontPadding: false,
    },
  });
