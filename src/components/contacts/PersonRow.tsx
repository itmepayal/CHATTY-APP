import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { Avatar, fonts, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { useSettingsStyles } from "../settings/settings";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const AVATAR = 40;
const ROW_PAD_X = 14;
const ROW_GAP = 12;

/** Same row layout as the Favorites screen. */
export function PersonRow({
  id,
  name,
  uri,
  sub,
  note,
  last,
  onPress,
  right,
}: {
  id: string;
  name: string;
  uri?: string | null;
  sub?: string;
  note?: string | null;
  last: boolean;
  onPress: () => void;
  right?: React.ReactNode;
}) {
  const p = usePalette();
  const styles = useSettingsStyles();

  return (
    <View>
      <View style={local.row}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`View ${name}'s profile`}
          style={({ pressed }) => [local.main, pressed && local.pressed]}
        >
          <Avatar
            name={name}
            uri={uri}
            tint={getAvatarTint(id)}
            size={AVATAR}
          />
          <View style={local.textWrap}>
            <SairaText numberOfLines={1} style={styles.settingLabel}>
              {name}
            </SairaText>
            {!!sub && (
              <SairaText numberOfLines={1} style={styles.settingSub}>
                {sub}
              </SairaText>
            )}
            {!!note && (
              <SairaText
                numberOfLines={2}
                style={[styles.settingSub, { color: p.text2 }]}
              >
                “{note}”
              </SairaText>
            )}
          </View>
        </Pressable>
        {right}
      </View>
      {!last && <View style={[local.divider, { backgroundColor: p.line }]} />}
    </View>
  );
}

/** Round icon action (accept, decline, message). */
export function IconAction({
  icon,
  label,
  filled = false,
  loading = false,
  disabled = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  filled?: boolean;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  const color = filled ? p.onPrimary : p.primary;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      hitSlop={5}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={({ pressed }) => [
        local.iconBtn,
        { backgroundColor: filled ? p.primary : alpha(p.primary, 0.1) },
        { opacity: disabled && !loading ? 0.5 : pressed ? 0.7 : 1 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <Ionicons name={icon} size={18} color={color} />
      )}
    </Pressable>
  );
}

/** Small text action (Add, Cancel). */
export function PillAction({
  text,
  label,
  filled = false,
  loading = false,
  disabled = false,
  onPress,
}: {
  text: string;
  label: string;
  filled?: boolean;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  const color = filled ? p.onPrimary : p.primary;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={({ pressed }) => [
        local.pill,
        { backgroundColor: filled ? p.primary : alpha(p.primary, 0.1) },
        { opacity: disabled && !loading ? 0.5 : pressed ? 0.7 : 1 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <SairaText style={[local.pillText, { color }]}>{text}</SairaText>
      )}
    </Pressable>
  );
}

export function SkeletonRows({ count = 4 }: { count?: number }) {
  const p = usePalette();
  const fill = { backgroundColor: p.surface };

  return (
    <>
      {Array.from({ length: count }, (_, n) => (
        <View key={n}>
          <View style={local.row}>
            <View style={[local.skelCircle, fill]} />
            <View style={local.skelLines}>
              <View style={[local.skelLine, fill]} />
              <View style={[local.skelShort, fill]} />
            </View>
          </View>
          {n < count - 1 && (
            <View style={[local.divider, { backgroundColor: p.line }]} />
          )}
        </View>
      ))}
    </>
  );
}

const local = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: ROW_PAD_X,
    paddingVertical: 12,
  },
  main: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: ROW_GAP,
  },
  pressed: { opacity: 0.7 },
  textWrap: { flex: 1, minWidth: 0 },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: ROW_PAD_X + AVATAR + ROW_GAP,
    marginRight: ROW_PAD_X,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  pill: {
    minWidth: 68,
    height: 32,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  pillText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  skelCircle: { width: AVATAR, height: AVATAR, borderRadius: RADIUS.full },
  skelLines: { flex: 1, gap: 8, marginLeft: ROW_GAP - 8 },
  skelLine: { width: "55%", height: 12, borderRadius: RADIUS.full },
  skelShort: { width: "32%", height: 9, borderRadius: RADIUS.full },
});
