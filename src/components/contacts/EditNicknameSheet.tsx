import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { alpha } from "../../theme/theme";
import { secondaryFonts } from "../../theme/typography";
import {
  Avatar,
  BottomSheet,
  Field,
  FieldLabel,
  Text,
  Tint,
  UiPalette,
  fonts,
  radius,
  usePalette,
} from "../ui";
import { MAX_NICKNAME_LENGTH } from "../../lib/api/contacts.api";
import { useUpdateNickname } from "../../hooks/useContacts";
import { useToast } from "../../hooks/useToast";

export type EditNicknameTarget = {
  userId: string;
  fullName: string;
  username?: string;
  avatarUrl?: string | null;
  currentNickname?: string | null;
  tint: Tint;
};

type Props = {
  visible: boolean;
  target: EditNicknameTarget | null;
  onClose: () => void;
  onSuccess?: (newNickname: string | null) => void;
};

export function EditNicknameSheet({ visible, target, onClose, onSuccess }: Props) {
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const toast = useToast();
  const { updateNickname, isUpdating } = useUpdateNickname();

  const [value, setValue] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (visible && target) {
      setValue(target.currentNickname ?? "");
      setSubmitError(null);
    }
  }, [visible, target?.userId, target?.currentNickname]);

  const trimmed = value.trim();
  const overLimit = trimmed.length > MAX_NICKNAME_LENGTH;
  const validationError = overLimit
    ? `Nickname must be ${MAX_NICKNAME_LENGTH} characters or fewer (${trimmed.length}/${MAX_NICKNAME_LENGTH}).`
    : null;
  const activeError = validationError ?? submitError;

  const busy = target ? isUpdating(target.userId) : false;
  const hasCurrentNickname = Boolean(target?.currentNickname?.trim());
  const unchanged =
    trimmed === (target?.currentNickname ?? "").trim();

  const handleSave = async (overrideValue?: string) => {
    if (!target || busy) return;
    const nextTrimmed = (overrideValue !== undefined ? overrideValue : value).trim();
    if (nextTrimmed.length > MAX_NICKNAME_LENGTH) {
      setSubmitError(
        `Nickname cannot exceed ${MAX_NICKNAME_LENGTH} characters.`,
      );
      return;
    }

    Keyboard.dismiss();
    setSubmitError(null);
    try {
      const res = await updateNickname(target.userId, nextTrimmed || null);
      if (!nextTrimmed && res.nickname) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        toast.info("Nickname could not be cleared on the server.");
        onSuccess?.(res.nickname);
        onClose();
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      toast.success(
        res.nickname
          ? `Nickname updated to "${res.nickname}"`
          : `Nickname cleared for ${target.fullName}`,
      );
      onSuccess?.(res.nickname);
      onClose();
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      const msg = err?.message || "Could not update nickname.";
      setSubmitError(msg);
      toast.error(msg);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={busy ? () => {} : onClose}>
      {target ? (
        <View style={s.body}>
          <View style={s.header}>
            <Avatar
              name={target.fullName}
              uri={target.avatarUrl}
              tint={target.tint}
              size={44}
            />
            <View style={s.headerText}>
              <SairaText style={s.title} numberOfLines={1}>
                Edit nickname
              </SairaText>
              <SairaText style={s.subtitle} numberOfLines={1}>
                {target.fullName}
                {target.username ? ` · @${target.username}` : ""}
              </SairaText>
            </View>
            <Pressable
              onPress={onClose}
              disabled={busy}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close edit nickname"
              style={({ pressed }) => [s.closeBtn, pressed && { opacity: 0.65 }]}
            >
              <Ionicons name="close" size={18} color={p.text2} />
            </Pressable>
          </View>

          <View style={s.fieldWrap}>
            <View style={s.labelRow}>
              <FieldLabel style={s.label}>Nickname</FieldLabel>
              <SairaText
                style={[
                  s.counter,
                  overLimit && { color: p.danger, fontFamily: fonts.semiBold },
                ]}
              >
                {trimmed.length}/{MAX_NICKNAME_LENGTH}
              </SairaText>
            </View>

            <Field
              value={value}
              onChangeText={(text) => {
                setValue(text);
                if (submitError) setSubmitError(null);
              }}
              placeholder={`Display as ${target.fullName}`}
              editable={!busy}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => {
                if (!overLimit && !unchanged) {
                  void handleSave();
                }
              }}
              accessibilityLabel="Contact nickname"
              accessibilityHint={`Optional nickname up to ${MAX_NICKNAME_LENGTH} characters. Leave blank to use ${target.fullName}.`}
              style={[activeError ? s.inputError : undefined]}
            />

            {activeError ? (
              <View style={s.errorRow} accessibilityRole="alert">
                <Ionicons name="alert-circle" size={14} color={p.danger} />
                <SairaText style={s.errorText}>{activeError}</SairaText>
              </View>
            ) : (
              <SairaText style={s.helperText}>
                Only visible to you. Leave blank to restore {target.fullName}.
              </SairaText>
            )}
          </View>

          {(hasCurrentNickname || value.length > 0) && (
            <Pressable
              onPress={() => {
                if (hasCurrentNickname && value.trim().length > 0) {
                  setValue("");
                  void handleSave("");
                } else {
                  setValue("");
                  setSubmitError(null);
                }
              }}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Clear nickname and reset to display name"
              style={({ pressed }) => [s.clearBtn, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name="refresh-outline" size={16} color={p.text2} />
              <SairaText style={s.clearText}>
                Reset to {target.fullName}
              </SairaText>
            </Pressable>
          )}

          <View style={s.actions}>
            <Pressable
              onPress={onClose}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              style={({ pressed }) => [
                s.btn,
                s.btnSecondary,
                pressed && { opacity: 0.8 },
              ]}
            >
              <SairaText style={s.btnSecondaryText}>Cancel</SairaText>
            </Pressable>

            <Pressable
              onPress={() => void handleSave()}
              disabled={busy || overLimit || unchanged}
              accessibilityRole="button"
              accessibilityLabel="Save nickname"
              accessibilityState={{ disabled: busy || overLimit || unchanged }}
              style={({ pressed }) => [
                s.btn,
                s.btnPrimary,
                (busy || overLimit || unchanged) && s.btnDisabled,
                pressed && { opacity: 0.85 },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={p.onPrimary} />
              ) : (
                <SairaText style={s.btnPrimaryText}>Save</SairaText>
              )}
            </Pressable>
          </View>
        </View>
      ) : null}
    </BottomSheet>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    body: {
      paddingHorizontal: 12,
      paddingTop: 2,
      gap: 14,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    headerText: {
      flex: 1,
      minWidth: 0,
    },
    title: {
      fontFamily: fonts.semiBold,
      fontSize: 16,
      lineHeight: 22,
      color: p.text,
      includeFontPadding: false,
    },
    subtitle: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: p.muted,
      includeFontPadding: false,
    },
    closeBtn: {
      width: 44,
      height: 44,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    fieldWrap: {
      gap: 6,
    },
    labelRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    label: {
      marginBottom: 0,
    },
    counter: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11,
      color: p.muted,
      includeFontPadding: false,
    },
    inputError: {
      borderColor: p.danger,
      backgroundColor: alpha(p.danger, 0.06),
    },
    errorRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginTop: 2,
    },
    errorText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.danger,
      includeFontPadding: false,
    },
    helperText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },
    clearBtn: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 6,
      minHeight: 44,
      paddingHorizontal: 10,
      borderRadius: radius.pill,
      backgroundColor: p.surface,
    },
    clearText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: p.text2,
      includeFontPadding: false,
    },
    actions: {
      flexDirection: "row",
      gap: 10,
      marginTop: 2,
    },
    btn: {
      flex: 1,
      minHeight: 48,
      borderRadius: radius.control,
      alignItems: "center",
      justifyContent: "center",
    },
    btnSecondary: {
      backgroundColor: p.surface,
    },
    btnSecondaryText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.text,
      includeFontPadding: false,
    },
    btnPrimary: {
      backgroundColor: p.primary,
    },
    btnPrimaryText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.onPrimary,
      includeFontPadding: false,
    },
    btnDisabled: {
      opacity: 0.45,
    },
  });
