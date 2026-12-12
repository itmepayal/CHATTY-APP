import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Avatar, BottomSheet } from "../ui";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import { formatDisappearingShort, useChatTokens } from "./chatTokens";
import { ChatIconButton } from "./ChatIconButton";

export type ChatHeaderMenuAction = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
};

type ConversationHeaderProps = {
  mode?: "conversation";
  peerName: string;
  peerAvatar: string | null;
  peerTint: [string, string];
  avatarIcon?: keyof typeof Ionicons.glyphMap;
  isOnline?: boolean;
  subtitle: string;
  subtitleAccent?: boolean;
  disappearAfter?: number;
  onBack: () => void;
  backLabel?: string;
  onPressPeer?: () => void;
  rightActions?: React.ReactNode;
  menuActions?: ChatHeaderMenuAction[];
};

type TitleHeaderProps = {
  mode: "title";
  title: string;
  subtitle?: string;
  onBack: () => void;
  backLabel?: string;
  rightActions?: React.ReactNode;
  menuActions?: ChatHeaderMenuAction[];
};

export type ChatHeaderProps = ConversationHeaderProps | TitleHeaderProps;

export function ChatHeader(props: ChatHeaderProps) {
  const tokens = useChatTokens();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuActions = props.menuActions ?? [];

  const regularActions = menuActions.filter((a) => !a.danger);
  const dangerActions = menuActions.filter((a) => a.danger);

  const sheetTitle = props.mode === "title" ? props.title : props.peerName;
  const sheetSubtitle = props.subtitle;

  // Nav bar / gesture bar ke upar content rahe
  const sheetBottomPadding = Math.max(insets.bottom, 0) + 16;
  const sheetScrollMaxHeight = Math.round(windowHeight * 0.6);

  const renderActionGroup = (actions: ChatHeaderMenuAction[]) => {
    if (actions.length === 0) return null;
    return (
      <View
        style={[
          s.menuGroup,
          {
            backgroundColor: alpha(tokens.text, 0.04),
            borderColor: alpha(tokens.text, 0.06),
          },
        ]}
      >
        {actions.map((action, index) => {
          const tone = action.danger ? tokens.danger : tokens.primary;
          return (
            <View key={action.label}>
              <Pressable
                disabled={action.disabled}
                onPress={() => {
                  setMenuOpen(false);
                  action.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityState={{ disabled: !!action.disabled }}
                style={({ pressed }) => [
                  s.menuAction,
                  pressed &&
                    !action.disabled && {
                      backgroundColor: alpha(tokens.text, 0.06),
                    },
                  action.disabled && { opacity: 0.45 },
                ]}
              >
                <View
                  style={[
                    s.menuIconTile,
                    { backgroundColor: alpha(tone, 0.13) },
                  ]}
                >
                  <Ionicons name={action.icon} size={18} color={tone} />
                </View>
                <SairaText
                  style={[
                    s.menuActionText,
                    { color: action.danger ? tokens.danger : tokens.text },
                  ]}
                  numberOfLines={1}
                >
                  {action.label}
                </SairaText>
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={alpha(tokens.text, 0.28)}
                />
              </Pressable>
              {index < actions.length - 1 && (
                <View
                  style={[
                    s.menuDivider,
                    { backgroundColor: alpha(tokens.text, 0.07) },
                  ]}
                />
              )}
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View
      style={[
        s.header,
        {
          backgroundColor: tokens.headerBg,
          borderBottomColor: tokens.headerBorder,
        },
        tokens.elevationSm,
      ]}
    >
      <ChatIconButton
        icon="chevron-back"
        label={props.backLabel || "Back"}
        onPress={props.onBack}
        variant="quiet"
        iconSize={22}
      />

      {props.mode === "title" ? (
        <>
          <View style={s.titleCenter}>
            <SairaText
              style={[s.centeredTitle, { color: tokens.text }]}
              numberOfLines={1}
              accessibilityRole="header"
            >
              {props.title}
            </SairaText>
            {!!props.subtitle && (
              <SairaText
                style={[s.centeredSub, { color: tokens.muted }]}
                numberOfLines={1}
              >
                {props.subtitle}
              </SairaText>
            )}
          </View>
          <View style={s.rightSlot}>
            {props.rightActions ?? <View style={s.spacer} />}
          </View>
        </>
      ) : (
        <>
          <Pressable
            onPress={props.onPressPeer}
            disabled={!props.onPressPeer}
            accessibilityRole="button"
            accessibilityLabel={`${props.peerName}, open chat info`}
            style={({ pressed }) => [
              s.peerBtn,
              pressed &&
                props.onPressPeer && {
                  backgroundColor: alpha(tokens.text, 0.05),
                },
            ]}
          >
            {props.avatarIcon ? (
              <View
                style={[
                  s.avatarIconCircle,
                  {
                    backgroundColor: alpha(tokens.primary, 0.14),
                    borderColor: alpha(tokens.primary, 0.28),
                  },
                ]}
              >
                <Ionicons
                  name={props.avatarIcon}
                  size={20}
                  color={tokens.primary}
                />
              </View>
            ) : (
              <Avatar
                name={props.peerName}
                uri={props.peerAvatar}
                tint={props.peerTint}
                size={42}
                online={Boolean(props.isOnline)}
              />
            )}

            <View style={s.peerTextWrap}>
              <SairaText
                style={[s.peerName, { color: tokens.text }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {props.peerName}
              </SairaText>

              <View style={s.peerSubRow}>
                {/* Online dot sirf Avatar par dikhta hai, yahan duplicate dot nahi hai */}
                <SairaText
                  style={[
                    s.peerSub,
                    {
                      color: props.subtitleAccent
                        ? tokens.primary
                        : props.isOnline
                          ? tokens.online
                          : tokens.textSecondary,
                    },
                  ]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {props.subtitle}
                </SairaText>

                {(props.disappearAfter ?? 0) > 0 && (
                  <View
                    style={[
                      s.disappearBadge,
                      {
                        backgroundColor: alpha(tokens.primary, 0.12),
                        borderColor: alpha(tokens.primary, 0.3),
                      },
                    ]}
                  >
                    <Ionicons
                      name="timer-outline"
                      size={11}
                      color={tokens.primary}
                    />
                    <SairaText
                      style={[s.disappearText, { color: tokens.primary }]}
                    >
                      {formatDisappearingShort(props.disappearAfter!)}
                    </SairaText>
                  </View>
                )}
              </View>
            </View>
          </Pressable>

          {props.rightActions ? (
            <View style={s.rightRow}>{props.rightActions}</View>
          ) : null}

          {menuActions.length > 0 ? (
            <ChatIconButton
              icon="ellipsis-horizontal"
              label="More conversation actions"
              onPress={() => setMenuOpen(true)}
              variant="quiet"
              iconSize={22}
            />
          ) : null}
        </>
      )}

      <BottomSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        sheetStyle={{ ...s.menuSheet, paddingBottom: sheetBottomPadding }}
      >
        <View style={s.sheetHeader}>
          {props.mode !== "title" && (
            <>
              {props.avatarIcon ? (
                <View
                  style={[
                    s.sheetIconCircle,
                    { backgroundColor: alpha(tokens.primary, 0.14) },
                  ]}
                >
                  <Ionicons
                    name={props.avatarIcon}
                    size={20}
                    color={tokens.primary}
                  />
                </View>
              ) : (
                <Avatar
                  name={props.peerName}
                  uri={props.peerAvatar}
                  tint={props.peerTint}
                  size={40}
                />
              )}
            </>
          )}
          <View style={s.sheetHeaderText}>
            <SairaText
              style={[s.menuTitle, { color: tokens.text }]}
              numberOfLines={1}
            >
              {sheetTitle}
            </SairaText>
            {!!sheetSubtitle && (
              <SairaText
                style={[s.menuSubtitle, { color: tokens.textSecondary }]}
                numberOfLines={1}
              >
                {sheetSubtitle}
              </SairaText>
            )}
          </View>
        </View>

        <ScrollView
          style={{ maxHeight: sheetScrollMaxHeight }}
          contentContainerStyle={s.menuScrollContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
        >
          {renderActionGroup(regularActions)}
          {renderActionGroup(dangerActions)}
        </ScrollView>
      </BottomSheet>
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 6,
    paddingBottom: 8,
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },

  /* Title mode */
  titleCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 0,
    paddingHorizontal: 4,
  },
  centeredTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.25,
    includeFontPadding: false,
  },
  centeredSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 1,
    includeFontPadding: false,
  },
  rightSlot: {
    minWidth: 40,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  spacer: {
    width: 40,
    height: 40,
  },

  /* Conversation mode */
  peerBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
    minHeight: 52,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: RADIUS.global,
  },
  avatarIconCircle: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  peerTextWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  peerName: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.2,
    includeFontPadding: false,
  },
  peerSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 1,
    minWidth: 0,
  },
  peerSub: {
    fontFamily: secondaryFonts.medium,
    fontSize: 12,
    lineHeight: 16,
    flexShrink: 1,
    includeFontPadding: false,
  },
  disappearBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  disappearText: {
    fontFamily: fonts.semiBold,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.2,
    includeFontPadding: false,
  },
  rightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 0,
  },

  /* Bottom sheet menu */
  menuSheet: {
    gap: 12,
  },
  menuScrollContent: {
    gap: 12,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 6,
    paddingTop: 2,
    paddingBottom: 2,
  },
  sheetIconCircle: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  menuTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.2,
    includeFontPadding: false,
  },
  menuSubtitle: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
    includeFontPadding: false,
  },
  menuGroup: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  menuAction: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
  },
  menuIconTile: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  menuActionText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 15,
    includeFontPadding: false,
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 58,
  },
});
