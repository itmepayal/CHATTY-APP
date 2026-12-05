import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { memo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import { secondaryFonts } from "../../theme/typography";
import { Text, UiPalette, fonts, radius, usePalette } from "../ui";
import { DANGER, INFO, SUCCESS, WARN } from "../settings/settings";
import type { NotificationItem } from "../../lib/api/notifications.api";
import {
  formatNotificationTime,
  getCategoryLabel,
  resolveNotificationVisual,
} from "../../lib/notifications/notificationHelpers";

type Props = {
  item: NotificationItem;
  pending: boolean;
  onPress: (item: NotificationItem) => void;
  onOpenActions: (item: NotificationItem) => void;
};

const toneToColor = (
  tone: "primary" | "success" | "warn" | "danger" | "info",
  p: UiPalette,
) => {
  switch (tone) {
    case "success":
      return SUCCESS;
    case "warn":
      return WARN;
    case "danger":
      return DANGER;
    case "info":
      return INFO;
    case "primary":
    default:
      return p.primary;
  }
};

function NotificationCardBase({
  item,
  pending,
  onPress,
  onOpenActions,
}: Props) {
  const p = usePalette();
  const st = makeStyles(p);
  const visual = resolveNotificationVisual(item);
  const accent = toneToColor(visual.tone, p);
  const timeLabel = formatNotificationTime(item.createdAt);
  const categoryLabel = getCategoryLabel(item.category);
  const unread = !item.isRead;

  return (
    <Pressable
      onPress={() => onPress(item)}
      onLongPress={() => onOpenActions(item)}
      disabled={pending}
      accessibilityRole="button"
      accessibilityLabel={`${unread ? "Unread notification: " : ""}${item.title}. ${item.body ? `${item.body}. ` : ""}${categoryLabel}${timeLabel ? `, ${timeLabel}` : ""}`}
      style={({ pressed }) => [
        st.card,
        unread && st.cardUnread,
        pressed && !pending && { opacity: 0.82 },
        pending && { opacity: 0.68 },
      ]}
    >
      <View
        style={[
          st.iconWrap,
          { backgroundColor: alpha(accent, unread ? 0.16 : 0.11) },
        ]}
      >
        <Ionicons name={visual.icon} size={20} color={accent} />
        {unread ? <View style={[st.unreadDot, { borderColor: p.card }]} /> : null}
      </View>

      <View style={st.body}>
        <View style={st.topRow}>
          <SairaText
            style={[st.title, unread && st.titleUnread]}
            numberOfLines={2}
          >
            {item.title}
          </SairaText>

          <Pressable
            onPress={() => onOpenActions(item)}
            disabled={pending}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`More actions for ${item.title}`}
            style={({ pressed }) => [
              st.moreBtn,
              pressed && { backgroundColor: p.surface },
            ]}
          >
            {pending ? (
              <ActivityIndicator size="small" color={p.primary} />
            ) : (
              <Ionicons
                name="ellipsis-vertical"
                size={16}
                color={p.muted}
              />
            )}
          </Pressable>
        </View>

        {!!item.body && (
          <SairaText style={st.desc} numberOfLines={3}>
            {item.body}
          </SairaText>
        )}

        <View style={st.metaRow}>
          <View style={st.catPill}>
            <SairaText style={st.catText}>{categoryLabel}</SairaText>
          </View>
          {item.sender?.fullName ? (
            <SairaText style={st.senderText} numberOfLines={1}>
              {item.sender.fullName}
            </SairaText>
          ) : null}
          {!!timeLabel && (
            <SairaText style={[st.time, unread && { color: p.primary }]}>
              {timeLabel}
            </SairaText>
          )}
        </View>
      </View>
    </Pressable>
  );
}

export const NotificationCard = memo(NotificationCardBase);

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    card: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
    },
    cardUnread: {
      borderColor: alpha(p.primary, 0.34),
      backgroundColor: alpha(p.primary, 0.06),
    },
    iconWrap: {
      width: 42,
      height: 42,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 1,
    },
    unreadDot: {
      position: "absolute",
      top: -2,
      right: -2,
      width: 10,
      height: 10,
      borderRadius: RADIUS.full,
      backgroundColor: p.primary,
      borderWidth: 2,
    },
    body: {
      flex: 1,
      minWidth: 0,
      gap: 4,
    },
    topRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: 6,
    },
    title: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 14,
      lineHeight: 19,
      color: p.text,
      includeFontPadding: false,
    },
    titleUnread: {
      fontFamily: fonts.semiBold,
    },
    moreBtn: {
      width: 28,
      height: 28,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
      marginTop: -2,
      marginRight: -4,
    },
    desc: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.text2,
      includeFontPadding: false,
    },
    metaRow: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 8,
      marginTop: 4,
    },
    catPill: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    catText: {
      fontFamily: secondaryFonts.medium,
      fontSize: 10.5,
      lineHeight: 14,
      color: p.muted,
      includeFontPadding: false,
    },
    senderText: {
      fontFamily: secondaryFonts.medium,
      fontSize: 11,
      lineHeight: 15,
      color: p.muted,
      maxWidth: 120,
      includeFontPadding: false,
    },
    time: {
      fontFamily: secondaryFonts.medium,
      fontSize: 11,
      lineHeight: 15,
      color: p.muted,
      marginLeft: "auto",
      includeFontPadding: false,
    },
  });
