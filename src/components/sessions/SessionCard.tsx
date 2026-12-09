import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { UiPalette, fonts, usePalette } from "../ui";
import { alpha } from "../../theme/theme";
import { secondaryFonts } from "../../theme/typography";
import { MappedSession } from "../../lib/sessions/sessionHelpers";
import type { SessionLocationState } from "../../lib/sessions/sessionLocation";
import { DANGER, IconName, SUCCESS } from "../settings/settings";

export const resolveSessionIcon = (s: MappedSession): IconName => {
  if (!s.metadataAvailable) return "hardware-chip-outline";
  if (s.deviceType === "tablet") return "tablet-portrait-outline";
  if (s.deviceType === "desktop" || s.platform === "web") {
    return "laptop-outline";
  }
  if (s.platform === "android") return "logo-android";
  if (s.platform === "ios") return "logo-apple";
  return "phone-portrait-outline";
};

function MetaItem({
  icon,
  text,
  tone = "muted",
  p,
}: {
  icon: IconName;
  text: string;
  tone?: "muted" | "success" | "unavailable";
  p: UiPalette;
}) {
  const color =
    tone === "success"
      ? SUCCESS
      : tone === "unavailable"
        ? p.muted
        : p.text2;
  const iconColor = tone === "success" ? SUCCESS : p.muted;

  return (
    <View style={metaStyles.row}>
      <Ionicons name={icon} size={14} color={iconColor} />
      <SairaText
        numberOfLines={1}
        style={[
          metaStyles.text,
          {
            color,
            fontFamily:
              tone === "success"
                ? secondaryFonts.medium
                : secondaryFonts.regular,
          },
        ]}
      >
        {text}
      </SairaText>
    </View>
  );
}

const metaStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 20,
  },
  text: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    includeFontPadding: false,
  },
});

type Props = {
  session: MappedSession;
  onRevoke: (session: MappedSession) => void;
  busy: boolean;
  revokingThis: boolean;
  locationState?: SessionLocationState;
  locationBusy?: boolean;
  onCaptureLocation?: () => void;
  onOpenLocationSettings?: () => void;
};

export function SessionCard({
  session: s,
  onRevoke,
  busy,
  revokingThis,
  locationState = "not-captured",
  locationBusy = false,
  onCaptureLocation,
  onOpenLocationSettings,
}: Props) {
  const p = usePalette();
  const st = makeStyles(p);
  const icon = resolveSessionIcon(s);

  const secondaryLine = s.metadataAvailable
    ? s.subtitle || s.kind
    : "Historical session";

  const showModelDetail =
    s.metadataAvailable &&
    Boolean(s.model) &&
    !s.title.toLowerCase().includes(s.model.toLowerCase());

  return (
    <View
      style={s.current ? st.currentCard : st.card}
      accessibilityLabel={`${s.current ? "Current device: " : ""}${s.title}${s.location ? `, ${s.location}` : ""}`}
    >
      <View style={st.topRow}>
        <View style={[st.iconBox, s.current && st.iconBoxCurrent]}>
          <Ionicons
            name={icon}
            size={18}
            color={s.current ? p.primary : p.text2}
          />
        </View>

        <View style={st.info}>
          <SairaText style={st.name} numberOfLines={2}>
            {s.title}
          </SairaText>
          {!!secondaryLine && (
            <SairaText style={st.meta} numberOfLines={1}>
              {secondaryLine}
            </SairaText>
          )}
        </View>

        {s.current ? (
          <View style={st.badge}>
            <Ionicons name="checkmark-circle" size={12} color={p.primary} />
            <SairaText style={st.badgeText}>Current device</SairaText>
          </View>
        ) : null}
      </View>

      <View style={st.metaList}>
        {s.current ? (
          <MetaItem icon="ellipse" text="Active now" tone="success" p={p} />
        ) : s.last ? (
          <MetaItem icon="time-outline" text={`Last active ${s.last}`} p={p} />
        ) : null}

        {s.current && s.last && s.last.toLowerCase() !== "active now" ? (
          <MetaItem icon="time-outline" text={s.last} p={p} />
        ) : null}

        {showModelDetail ? (
          <MetaItem
            icon="phone-portrait-outline"
            text={`Model: ${s.model}`}
            p={p}
          />
        ) : null}

        {!!s.browser && !s.subtitle.includes(s.browser) ? (
          <MetaItem icon="browsers-outline" text={s.browser} p={p} />
        ) : null}

        <MetaItem
          icon="location-outline"
          text={
            s.locationSource === "unavailable"
              ? s.current
                ? locationState === "loading"
                  ? "Checking device location..."
                  : "Location unavailable"
                : "Location unavailable"
              : s.locationSource === "ip"
                ? `${s.location} · Approximate`
                : s.location
          }
          tone={s.locationSource === "unavailable" ? "unavailable" : "muted"}
          p={p}
        />

        {s.locationSource === "gps" || s.locationSource === "browser" ? (
          <View style={st.locationAttributionRow}>
            <Ionicons name="information-circle-outline" size={12} color={p.muted} />
            <SairaText style={st.locationAttribution}>
              Map data © OpenStreetMap contributors
            </SairaText>
          </View>
        ) : null}

        {s.current &&
        onCaptureLocation &&
        s.locationSource !== "gps" &&
        s.locationSource !== "browser" ? (
          <View style={st.locationActions}>
            {locationBusy ? (
              <ActivityIndicator size="small" color={p.primary} />
            ) : null}
            <Pressable
              onPress={onCaptureLocation}
              disabled={locationBusy}
              accessibilityRole="button"
              style={st.locationAction}
            >
              <SairaText style={st.locationActionText}>
                {locationBusy ? "Updating location..." : "Add device location"}
              </SairaText>
            </Pressable>
            {locationState === "permission-denied" && onOpenLocationSettings ? (
              <Pressable
                onPress={onOpenLocationSettings}
                accessibilityRole="button"
                style={st.locationAction}
              >
                <SairaText style={st.locationActionText}>Open settings</SairaText>
              </Pressable>
            ) : null}
            {locationState === "permission-denied" && Platform.OS === "web" ? (
              <SairaText style={st.locationActionHint}>
                Allow location in your browser&apos;s site settings.
              </SairaText>
            ) : null}
          </View>
        ) : null}

        {!!s.ip && <MetaItem icon="globe-outline" text={s.ip} p={p} />}

        {!!s.signedIn && (
          <MetaItem
            icon="calendar-outline"
            text={`Signed in ${s.signedIn}`}
            p={p}
          />
        )}
      </View>

      <Pressable
        onPress={() => onRevoke(s)}
        disabled={busy}
        style={({ pressed }) => [
          st.signOutBtn,
          (pressed || busy) && { opacity: 0.6 },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Sign out ${s.title}`}
        accessibilityState={{ disabled: busy, busy: revokingThis }}
      >
        {revokingThis ? (
          <ActivityIndicator size="small" color={DANGER} />
        ) : (
          <Ionicons name="log-out-outline" size={16} color={DANGER} />
        )}
        <SairaText style={st.signOutText}>
          {revokingThis ? "Signing out..." : "Sign out this device"}
        </SairaText>
      </Pressable>
    </View>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    card: {
      padding: 14,
      gap: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
    },
    currentCard: {
      padding: 14,
      gap: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1.5,
      borderColor: alpha(p.primary, 0.45),
      backgroundColor: alpha(p.primary, 0.06),
    },
    topRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    iconBox: {
      width: 36,
      height: 36,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
    },
    iconBoxCurrent: {
      backgroundColor: alpha(p.primary, 0.16),
      borderColor: alpha(p.primary, 0.28),
    },
    info: {
      flex: 1,
      minWidth: 0,
      gap: 3,
    },
    name: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      lineHeight: 20,
      color: p.text,
      includeFontPadding: false,
    },
    meta: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12.5,
      lineHeight: 17,
      color: p.muted,
      includeFontPadding: false,
    },
    badge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: RADIUS.full,
      backgroundColor: alpha(p.primary, 0.14),
    },
    badgeText: {
      fontFamily: fonts.semiBold,
      fontSize: 10.5,
      lineHeight: 14,
      color: p.primary,
      includeFontPadding: false,
    },
    metaList: {
      gap: 6,
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.line,
    },
    signOutBtn: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 11,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: alpha(DANGER, 0.35),
      backgroundColor: alpha(DANGER, 0.06),
    },
    signOutText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      lineHeight: 18,
      color: DANGER,
      includeFontPadding: false,
    },
    locationAttributionRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      marginTop: -5,
      paddingLeft: 21,
    },
    locationAttribution: {
      fontFamily: secondaryFonts.regular,
      fontSize: 10,
      color: p.muted,
      includeFontPadding: false,
    },
    locationActions: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 10,
      paddingLeft: 21,
    },
    locationAction: {
      minHeight: 36,
      justifyContent: "center",
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.1),
    },
    locationActionText: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      color: p.primary,
      includeFontPadding: false,
    },
    locationActionHint: {
      flexBasis: "100%",
      fontFamily: secondaryFonts.regular,
      fontSize: 10,
      color: p.muted,
      includeFontPadding: false,
    },
  });
