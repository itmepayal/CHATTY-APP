import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, BottomSheet, Screen } from "../../components/ui";
import {
  NavRow,
  Segmented,
  SettingsGroup,
  ToggleRow,
} from "../../components/settings/settings";
import { ChatHeader } from "../../components/chat/ChatHeader";
import { ReportUserSheet } from "../../components/chat/ReportUserSheet";
import {
  DISAPPEAR_OPTIONS,
  formatDisappearingShort,
  formatLastSeenLabel,
  useChatTokens,
} from "../../components/chat/chatTokens";
import { useContactsStore } from "../../hooks/useContacts";
import {
  useChatSidebar,
  useConversation,
  useScheduledMessages,
} from "../../hooks/useMessages";
import { useToast } from "../../hooks/useToast";
import {
  getAvatarTint,
  getContactDisplayName,
} from "../../lib/contacts/contactHelpers";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";

export default function ChatInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = decodeURIComponent(String(id || ""));
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const toast = useToast();

  const {
    disappearAfter,
    pinnedMessages,
    togglePin,
    setDisappearing,
    setArchive,
    reportUser,
  } = useConversation(userId);
  const { chats } = useChatSidebar({ autoFetch: true });
  const { scheduled } = useScheduledMessages(userId);
  const contactsState = useContactsStore();

  const [reportOpen, setReportOpen] = useState(false);
  const [pinnedSheetOpen, setPinnedSheetOpen] = useState(false);

  const peer = useMemo(() => {
    const sb = chats.find((c) => String(c.id) === userId);
    const contact = contactsState.contacts.find((c) => c.id === userId);
    const name = contact
      ? getContactDisplayName(contact, contact.nickname)
      : sb?.fullName || "User";
    const avatar =
      (!contact?.isPhotoRestricted && contact?.avatar?.url) ||
      (!sb?.isPhotoRestricted && sb?.avatar) ||
      null;
    const bio =
      (!contact?.isAboutRestricted && contact?.bio) ||
      (!sb?.isAboutRestricted && sb?.bio) ||
      "";
    const username = contact?.username || "";
    const isOnline =
      Boolean(contactsState.onlineUserIds[userId]) ||
      Boolean(contact?.isOnline);
    const lastSeen = contact?.lastSeen ?? sb?.lastSeen ?? null;
    const isLastSeenRestricted = Boolean(
      contact?.isLastSeenRestricted || sb?.isLastSeenRestricted,
    );
    const isArchived = Boolean(sb?.isArchived);
    const isLocked = Boolean(sb?.isLocked);

    return {
      name,
      avatar,
      bio,
      username,
      isOnline,
      lastSeen,
      isLastSeenRestricted,
      isArchived,
      isLocked,
    };
  }, [chats, contactsState.contacts, contactsState.onlineUserIds, userId]);

  const activeDisappearOption = useMemo(
    () =>
      DISAPPEAR_OPTIONS.find((opt) => opt.seconds === disappearAfter) ??
      DISAPPEAR_OPTIONS[0],
    [disappearAfter],
  );

  const handleToggleDisappear = async (seconds: number) => {
    try {
      await setDisappearing(seconds);
      toast.success(
        seconds === 0
          ? "Disappearing messages turned off"
          : `Disappearing timer set to ${formatDisappearingShort(seconds)}`,
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to update disappearing timer");
    }
  };

  const handleToggleArchive = async (val: boolean) => {
    try {
      await setArchive(val);
      toast.success(val ? "Chat archived" : "Chat unarchived");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update archive");
    }
  };

  const handleUnpin = async (messageId: string) => {
    try {
      await togglePin(messageId);
      toast.success("Message unpinned");
    } catch (err: any) {
      toast.error(err?.message || "Failed to unpin message");
    }
  };

  const confirmReportPrompt = () => {
    Alert.alert(
      `Report ${peer.name}?`,
      "Your report helps keep Chatty safe. You can add context in the next step.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Continue",
          style: "destructive",
          onPress: () => setReportOpen(true),
        },
      ],
    );
  };

  return (
    <Screen>
      <ChatHeader
        mode="title"
        title="Chat Info"
        onBack={() => router.back()}
        backLabel="Back to conversation"
      />

      <ScrollView
        contentContainerStyle={[
          s.scroll,
          { paddingBottom: Math.max(insets.bottom + 12, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero Contact Profile Card */}
        <View
          style={[
            s.profileCard,
            tokens.elevationSm,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.divider,
            },
          ]}
        >
          <View
            style={[
              s.profileBanner,
              { backgroundColor: alpha(tokens.primary, tokens.isDark ? 0.12 : 0.08) },
            ]}
          />
          <View style={s.profileInner}>
            <View
              style={[
                s.avatarRing,
                {
                  borderColor: alpha(
                    peer.isOnline ? tokens.online : tokens.primary,
                    peer.isOnline ? 0.45 : 0.25,
                  ),
                  backgroundColor: tokens.card,
                },
              ]}
            >
              <Avatar
                name={peer.name}
                uri={peer.avatar}
                tint={getAvatarTint(userId)}
                size={84}
                online={peer.isOnline}
              />
            </View>

            <SairaText
              style={[s.name, { color: tokens.text }]}
              numberOfLines={2}
              ellipsizeMode="tail"
            >
              {peer.name}
            </SairaText>

            {!!peer.username && (
              <SairaText
                style={[s.handle, { color: tokens.muted }]}
                numberOfLines={1}
                ellipsizeMode="middle"
              >
                @{peer.username}
              </SairaText>
            )}

            <View
              style={[
                s.presencePill,
                {
                  backgroundColor: peer.isOnline
                    ? alpha(tokens.online, 0.14)
                    : tokens.elevatedBg,
                  borderColor: peer.isOnline
                    ? alpha(tokens.online, 0.35)
                    : tokens.divider,
                },
              ]}
            >
              <View
                style={[
                  s.presenceDot,
                  {
                    backgroundColor: peer.isOnline ? tokens.online : tokens.muted,
                  },
                ]}
              />
              <SairaText
                style={[
                  s.presenceText,
                  {
                    color: peer.isOnline ? tokens.online : tokens.textSecondary,
                  },
                ]}
              >
                {formatLastSeenLabel(
                  peer.lastSeen,
                  peer.isOnline,
                  peer.isLastSeenRestricted,
                )}
              </SairaText>
            </View>

            {!!peer.bio && (
              <SairaText style={[s.bio, { color: tokens.textSecondary }]}>
                {peer.bio}
              </SairaText>
            )}
          </View>
        </View>

        {/* Disappearing Messages Card */}
        <View
          style={[
            s.sectionCard,
            tokens.elevationSm,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.divider,
            },
          ]}
        >
          <View style={s.sectionHead}>
            <View
              style={[
                s.sectionIconTile,
                { backgroundColor: alpha(tokens.primary, 0.14) },
              ]}
            >
              <Ionicons name="timer-outline" size={18} color={tokens.primary} />
            </View>
            <View style={s.sectionHeadText}>
              <SairaText style={[s.sectionTitle, { color: tokens.text }]}>
                Disappearing Messages
              </SairaText>
              <SairaText style={[s.sectionSub, { color: tokens.muted }]}>
                New messages automatically expire after the selected time
              </SairaText>
            </View>
            <View
              style={[
                s.activeBadge,
                {
                  backgroundColor:
                    disappearAfter > 0
                      ? alpha(tokens.primary, 0.16)
                      : tokens.elevatedBg,
                  borderColor:
                    disappearAfter > 0
                      ? alpha(tokens.primary, 0.35)
                      : tokens.divider,
                },
              ]}
            >
              <SairaText
                style={[
                  s.activeBadgeText,
                  {
                    color:
                      disappearAfter > 0 ? tokens.primary : tokens.textSecondary,
                  },
                ]}
              >
                {activeDisappearOption.shortLabel}
              </SairaText>
            </View>
          </View>

          <View style={s.segmentWrap}>
            <Segmented
              value={String(disappearAfter)}
              onChange={(val) => void handleToggleDisappear(Number(val))}
              accentThumb
              options={DISAPPEAR_OPTIONS.map((opt) => ({
                value: String(opt.seconds),
                label: opt.shortLabel,
              }))}
            />
          </View>

          <SairaText style={[s.disappearHint, { color: tokens.textSecondary }]}>
            {disappearAfter === 0
              ? "Off — messages remain in chat unless deleted."
              : `Active: messages automatically disappear after ${activeDisappearOption.label}.`}
          </SairaText>
        </View>

        {/* Unified Conversation Management Container */}
        <View style={s.groupSection}>
          <SairaText style={[s.groupLabel, { color: tokens.muted }]}>
            CONVERSATION
          </SairaText>
          <SettingsGroup>
            <NavRow
              icon="calendar-outline"
              label="Scheduled Messages"
              sub="Pending auto-send messages"
              value={String(scheduled.length)}
              onPress={() =>
                router.push(`/scheduled?userId=${encodeURIComponent(userId)}` as never)
              }
            />
            <NavRow
              icon="bookmark-outline"
              label="Saved Messages"
              sub="Your personal vault & notes"
              onPress={() => router.push("/saved" as never)}
            />
            <NavRow
              icon="pin-outline"
              label="Pinned Messages"
              sub={
                pinnedMessages.length > 0
                  ? "View or manage pinned highlights"
                  : "No pinned messages yet"
              }
              value={`${pinnedMessages.length}/3`}
              onPress={() => setPinnedSheetOpen(true)}
            />
            <ToggleRow
              icon="archive-outline"
              label="Archive Chat"
              sub="Hide this conversation from your main Chats tab"
              value={peer.isArchived}
              onValueChange={(v) => void handleToggleArchive(v)}
            />
            <NavRow
              icon="person-outline"
              label="Contact Profile"
              sub="View full profile, mutual contacts, and actions"
              last
              onPress={() =>
                router.push(`/contact/${encodeURIComponent(userId)}` as never)
              }
            />
          </SettingsGroup>
        </View>

        {/* Safety / Destructive Action */}
        <View style={s.groupSection}>
          <SettingsGroup danger>
            <NavRow
              icon="flag-outline"
              label="Report User"
              sub="Flag inappropriate behavior or spam"
              danger
              last
              onPress={confirmReportPrompt}
            />
          </SettingsGroup>
        </View>
      </ScrollView>

      {/* Pinned Messages Management Sheet */}
      <BottomSheet
        visible={pinnedSheetOpen}
        onClose={() => setPinnedSheetOpen(false)}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Pinned Messages ({pinnedMessages.length}/3)
        </SairaText>
        {pinnedMessages.length === 0 ? (
          <View style={s.emptyPinnedWrap}>
            <Ionicons name="pin-outline" size={26} color={tokens.muted} />
            <SairaText style={[s.emptyPinnedText, { color: tokens.textSecondary }]}>
              Long press any message in the conversation and choose Pin to keep it here.
            </SairaText>
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 300 }}>
            {pinnedMessages.map((pm) => (
              <View
                key={pm.id}
                style={[s.pinnedRow, { borderBottomColor: tokens.divider }]}
              >
                <Pressable
                  onPress={() => {
                    setPinnedSheetOpen(false);
                    router.back();
                  }}
                  style={s.pinnedBody}
                >
                  <SairaText
                    style={[s.pinnedRowText, { color: tokens.text }]}
                    numberOfLines={2}
                  >
                    {pm.text || "Attachment"}
                  </SairaText>
                </Pressable>
                <Pressable
                  onPress={() => void handleUnpin(pm.id)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Unpin message"
                  style={[
                    s.unpinPill,
                    { backgroundColor: alpha(tokens.danger, 0.14) },
                  ]}
                >
                  <SairaText style={[s.unpinText, { color: tokens.danger }]}>
                    Unpin
                  </SairaText>
                </Pressable>
              </View>
            ))}
          </ScrollView>
        )}
      </BottomSheet>

      <ReportUserSheet
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        onSubmit={async (payload) => {
          await reportUser(payload);
          toast.success("Report submitted. Thank you.");
        }}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 16,
  },
  profileCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  profileBanner: {
    height: 54,
    width: "100%",
  },
  profileInner: {
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 20,
    marginTop: -42,
    gap: 6,
  },
  avatarRing: {
    padding: 4,
    borderRadius: RADIUS.full,
    borderWidth: 2,
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: 20,
    lineHeight: 26,
    textAlign: "center",
    marginTop: 6,
    letterSpacing: -0.2,
    includeFontPadding: false,
  },
  handle: {
    fontFamily: secondaryFonts.medium,
    fontSize: 13,
    lineHeight: 18,
    includeFontPadding: false,
  },
  presencePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  presenceDot: {
    width: 7,
    height: 7,
    borderRadius: RADIUS.full,
  },
  presenceText: {
    fontFamily: secondaryFonts.medium,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  bio: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 6,
    maxWidth: 320,
  },
  sectionCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 15,
    gap: 12,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  sectionIconTile: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionHeadText: {
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: {
    fontFamily: fonts.bold,
    fontSize: 14.5,
    lineHeight: 19,
    includeFontPadding: false,
  },
  sectionSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
    includeFontPadding: false,
  },
  activeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  activeBadgeText: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  segmentWrap: {
    width: "100%",
  },
  disappearHint: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 17,
    includeFontPadding: false,
  },
  groupSection: {
    gap: 8,
  },
  groupLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    letterSpacing: 0.9,
    paddingHorizontal: 4,
    includeFontPadding: false,
  },
  sheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 16,
    marginBottom: 12,
  },
  emptyPinnedWrap: {
    alignItems: "center",
    paddingVertical: 20,
    paddingHorizontal: 12,
    gap: 8,
  },
  emptyPinnedText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  pinnedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pinnedBody: {
    flex: 1,
    minWidth: 0,
  },
  pinnedRowText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
  },
  unpinPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  unpinText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
});
