import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar, HeaderButton } from "../ui";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";
import { formatDisappearingShort, useChatTokens } from "./chatTokens";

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
};

type TitleHeaderProps = {
  mode: "title";
  title: string;
  subtitle?: string;
  onBack: () => void;
  backLabel?: string;
  rightActions?: React.ReactNode;
};

export type ChatHeaderProps = ConversationHeaderProps | TitleHeaderProps;

export function ChatHeader(props: ChatHeaderProps) {
  const tokens = useChatTokens();

  return (
    <View
      style={[
        s.header,
        {
          paddingTop: 6,
          backgroundColor: tokens.headerBg,
          borderBottomColor: tokens.headerBorder,
        },
        tokens.elevationSm,
      ]}
    >
      <HeaderButton
        icon="chevron-back"
        label={props.backLabel || "Back"}
        onPress={props.onBack}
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
              pressed && props.onPressPeer && { opacity: 0.78 },
            ]}
          >
            {props.avatarIcon ? (
              <View
                style={[
                  s.avatarIconCircle,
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
                {props.isOnline && !props.subtitleAccent && (
                  <View
                    style={[s.statusDot, { backgroundColor: tokens.online }]}
                  />
                )}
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
                        backgroundColor: alpha(tokens.primary, 0.16),
                        borderColor: alpha(tokens.primary, 0.35),
                      },
                    ]}
                  >
                    <Ionicons
                      name="timer-outline"
                      size={10.5}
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
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingBottom: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 9,
  },
  titleCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 0,
  },
  centeredTitle: {
    fontFamily: fonts.bold,
    fontSize: 16.5,
    lineHeight: 22,
    letterSpacing: -0.2,
    includeFontPadding: false,
  },
  centeredSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    lineHeight: 15,
    includeFontPadding: false,
  },
  rightSlot: {
    minWidth: 38,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  spacer: {
    width: 38,
    height: 38,
  },
  peerBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    minWidth: 0,
    minHeight: 44,
  },
  avatarIconCircle: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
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
    lineHeight: 20,
    letterSpacing: -0.15,
    includeFontPadding: false,
  },
  peerSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
    minWidth: 0,
  },
  statusDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: RADIUS.full,
  },
  peerSub: {
    fontFamily: secondaryFonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    flexShrink: 1,
    includeFontPadding: false,
  },
  disappearBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  disappearText: {
    fontFamily: fonts.semiBold,
    fontSize: 10,
    lineHeight: 13,
    includeFontPadding: false,
  },
  rightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
});
