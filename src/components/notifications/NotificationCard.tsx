import React, { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { UiPalette, usePalette } from "../ui";
import {
  DANGER,
  INFO,
  SUCCESS,
  WARN,
  useSettingsStyles,
} from "../settings/settings";
import { GiftSkeletonBlock } from "../gifts/GiftSkeletonBlock";
import type { NotificationItem } from "../../lib/api/notifications.api";
import {
  formatNotificationTime,
  getCategoryLabel,
  resolveNotificationVisual,
} from "../../lib/notifications/notificationHelpers";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/typography";

type Props = {
  item: NotificationItem;
  pending: boolean;
  onPress: (item: NotificationItem) => void;
  onOpenActions: (item: NotificationItem) => void;
  embedded?: boolean;
  last?: boolean;
  leadingAccessory?: React.ReactNode;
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

/** "0m ago" / "0 min ago" -> "Just now" so all fresh items read the same. */
const normalizeTimeLabel = (label?: string | null) => {
  if (!label) return label ?? "";
  return /^0\s*(m|min|mins|minute|minutes|s|sec|secs|second|seconds)\b/i.test(
    label.trim(),
  )
    ? "Just now"
    : label;
};

function NotificationCardBase({
  item,
  pending,
  onPress,
  onOpenActions,
  embedded = false,
  last = false,
  leadingAccessory,
}: Props) {
  const p = usePalette();
  const s = useSettingsStyles();
  const st = makeStyles(p);
  const visual = resolveNotificationVisual(item);
  const accent = toneToColor(visual.tone, p);
  const timeLabel = normalizeTimeLabel(formatNotificationTime(item.createdAt));
  const categoryLabel = getCategoryLabel(item.category);
  const unread = !item.isRead;

  return (
    <Pressable
      onPress={() => onPress(item)}
      onLongPress={() => onOpenActions(item)}
      disabled={pending}
      accessibilityRole="button"
      accessibilityLabel={`${unread ? "Unread notification: " : ""}${item.title}. ${item.body ? `${item.body}. ` : ""}${categoryLabel}${timeLabel ? `, ${timeLabel}` : ""}`}
      style={[
        embedded ? s.settingCompact : st.standaloneCard,
        embedded ? st.embeddedRow : undefined,
        embedded && !last ? s.settingDivider : undefined,
        !embedded && unread && st.cardUnread,
        pending && { opacity: 0.7 },
      ]}
    >
      {({ pressed }) => (
        <>
          {/* Embedded mode: rounded tint layer (unread / pressed) */}
          {embedded && (unread || (pressed && !pending)) ? (
            <View
              pointerEvents="none"
              style={[
                st.embeddedBg,
                {
                  backgroundColor: alpha(
                    p.primary,
                    pressed && !pending
                      ? p.isDarkBg
                        ? 0.16
                        : 0.09
                      : p.isDarkBg
                        ? 0.11
                        : 0.06,
                  ),
                },
              ]}
            />
          ) : null}

          {/* Standalone mode: pressed overlay */}
          {!embedded && pressed && !pending ? (
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  borderRadius: RADIUS.global,
                  backgroundColor: alpha(p.primary, p.isDarkBg ? 0.09 : 0.05),
                },
              ]}
            />
          ) : null}

          {leadingAccessory}

          <View
            style={[
              st.iconWrap,
              { backgroundColor: alpha(accent, unread ? 0.16 : 0.11) },
            ]}
          >
            <Ionicons name={visual.icon} size={17} color={accent} />
            {unread ? (
              <View style={[st.unreadDot, { borderColor: p.card }]} />
            ) : null}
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
                style={({ pressed: morePressed }) => [
                  st.moreBtn,
                  embedded && st.moreBtnEmbedded,
                  morePressed && { backgroundColor: p.surface },
                ]}
              >
                {pending ? (
                  <GiftSkeletonBlock
                    style={st.pendingBone}
                    baseColor={alpha(p.primary, 0.2)}
                    shimmerColor={alpha(p.primary, 0.45)}
                  />
                ) : (
                  <Ionicons
                    name="ellipsis-vertical"
                    size={16}
                    color={p.muted}
                  />
                )}
              </Pressable>
            </View>

            {item.body ? (
              <SairaText style={st.desc} numberOfLines={3}>
                {item.body}
              </SairaText>
            ) : null}

            <View style={st.metaRow}>
              <View style={st.catPill}>
                <SairaText style={st.catText}>{categoryLabel}</SairaText>
              </View>
              {item.sender?.fullName ? (
                <SairaText style={st.senderText} numberOfLines={1}>
                  {item.sender.fullName}
                </SairaText>
              ) : null}
              {timeLabel ? (
                <SairaText style={[st.time, unread && { color: p.primary }]}>
                  {timeLabel}
                </SairaText>
              ) : null}
            </View>
          </View>
        </>
      )}
    </Pressable>
  );
}

export const NotificationCard = memo(NotificationCardBase);

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    embeddedRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
      minHeight: 68,
      // no overflow:hidden -> tint layer can extend past the row padding
    },
    embeddedBg: {
      position: "absolute",
      top: 2,
      bottom: 2,
      left: -6,
      right: -6,
      borderRadius: 12,
    },
    standaloneCard: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 14,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
    },
    cardUnread: {
      backgroundColor: alpha(p.primary, p.isDarkBg ? 0.08 : 0.04),
      borderRadius: RADIUS.global,
    },
    iconWrap: {
      width: 36,
      height: 36,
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
      fontSize: 14.5,
      lineHeight: 20,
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
    moreBtnEmbedded: {
      marginRight: 0,
    },
    pendingBone: {
      width: 16,
      height: 16,
      borderRadius: RADIUS.full,
    },
    desc: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 17,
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
      fontFamily: fonts.medium,
      fontSize: 11,
      lineHeight: 14,
      color: p.muted,
      includeFontPadding: false,
    },
    senderText: {
      fontFamily: fonts.medium,
      fontSize: 11,
      lineHeight: 15,
      color: p.muted,
      maxWidth: 120,
      includeFontPadding: false,
    },
    time: {
      fontFamily: fonts.medium,
      fontSize: 11,
      lineHeight: 15,
      color: p.muted,
      marginLeft: "auto",
      includeFontPadding: false,
    },
  });
