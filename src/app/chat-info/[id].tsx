import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, BottomSheet, Screen } from "../../components/ui";
import {
  Gap,
  NavRow,
  Segmented,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  ToggleRow,
  useSettingsStyles,
} from "../../components/settings/settings";
import { ReportUserSheet } from "../../components/chat/ReportUserSheet";
import { ChatPrivacySecuritySection } from "../../components/chat/ChatPrivacySecuritySection";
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
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import {
  chatLockManager,
  useChatLock,
} from "../../lib/messages/chatLockManager";
import { useScreenPrivacyProtection } from "../../lib/security/screenPrivacy";
import { EmptyState, PrimaryButton } from "../../components/ui";
import { callingStore } from "../../lib/calls/callingStore";

/** App-style circular quick action (icon on top, label below). */
function QuickAction({
  icon,
  label,
  onPress,
  accessibilityLabel,
  badge,
  active,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  accessibilityLabel: string;
  badge?: string;
  active?: boolean;
}) {
  const tokens = useChatTokens();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [q.item, pressed && { opacity: 0.7 }]}
    >
      <View
        style={[
          q.circle,
          {
            backgroundColor: alpha(tokens.primary, active ? 0.2 : 0.12),
            borderColor: alpha(tokens.primary, active ? 0.45 : 0.25),
          },
        ]}
      >
        <Ionicons name={icon} size={22} color={tokens.primary} />
        {!!badge && (
          <View style={[q.badge, { backgroundColor: tokens.primary }]}>
            <SairaText style={[q.badgeText, { color: tokens.onPrimary }]}>
              {badge}
            </SairaText>
          </View>
        )}
      </View>
      <SairaText
        style={[q.label, { color: tokens.textSecondary }]}
        numberOfLines={1}
      >
        {label}
      </SairaText>
    </Pressable>
  );
}

export default function ChatInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = decodeURIComponent(String(id || ""));
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const settingsStyles = useSettingsStyles();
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
  const privacyState = usePrivacyStore();

  const [reportOpen, setReportOpen] = useState(false);
  const [pinnedSheetOpen, setPinnedSheetOpen] = useState(false);
  const isFavorite = privacyState.favoriteUserIds.includes(userId);
  const toggleFavorite = async () => {
    const ok = await privacyStore.setUserFavorite(userId, !isFavorite);
    if (ok)
      toast.success(
        isFavorite ? "Removed from Favorites" : "Added to Favorites",
      );
    else toast.error("Couldn't update Favorites");
  };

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
    const isAboutRestricted = Boolean(
      contact?.isAboutRestricted || sb?.isAboutRestricted,
    );
    const bio = !isAboutRestricted ? contact?.bio || sb?.bio || "" : "";
    const isCustomStatusRestricted = Boolean(
      contact?.isCustomStatusRestricted || sb?.isCustomStatusRestricted,
    );
    const customStatus = !isCustomStatusRestricted
      ? contact?.customStatus || (sb as any)?.customStatus || ""
      : "";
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
      customStatus,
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

  const presenceLabel = formatLastSeenLabel(
    peer.lastSeen,
    peer.isOnline,
    peer.isLastSeenRestricted,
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

  const startCall = (kind: "audio" | "video") => {
    void callingStore
      .startCall(
        { id: userId, name: peer.name, avatar: peer.avatar || "" },
        kind,
      )
      .catch((error) =>
        toast.error(
          error instanceof Error ? error.message : "Could not start call.",
        ),
      );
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

  const openProfile = () =>
    router.push(`/contact/${encodeURIComponent(userId)}` as never);

  const { unlockedInSession } = useChatLock();
  const chatLocked = Boolean(
    userId &&
    !unlockedInSession[userId] &&
    chatLockManager.isChatLocked(userId),
  );
  useScreenPrivacyProtection(
    chatLockManager.isChatLockConfigured(userId),
    `chat-info-${userId}`,
  );

  if (chatLocked) {
    return (
      <Screen>
        <ScreenHeader
          icon="lock-closed-outline"
          title="Locked Chat"
          subtitle="Unlock conversation to view info and shared media"
          onBack={() => router.back()}
        />
        <View
          style={{ flex: 1, justifyContent: "center", paddingHorizontal: 24 }}
        >
          <EmptyState
            icon="lock-closed"
            title="Conversation is Locked"
            subtitle="Enter your PIN to view chat info and privacy settings."
            action={
              <PrimaryButton
                label="Unlock Conversation"
                icon="lock-open-outline"
                onPress={() => chatLockManager.openUnlockModal(userId)}
              />
            }
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader
        icon="chatbubble-ellipses-outline"
        title="Chat info"
        subtitle="Profile, media and conversation settings"
        onBack={() => router.back()}
      />

      <ScrollView
        contentContainerStyle={[
          settingsStyles.content,
          { paddingBottom: Math.max(insets.bottom, 0) + 48 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero: centered avatar + name (app style) */}
        <SettingsGroup style={s.fullWidthCard}>
          <View style={s.hero}>
            <Pressable
              onPress={openProfile}
              accessibilityRole="button"
              accessibilityLabel={`Open ${peer.name}'s profile`}
              style={[s.avatarRing, { borderColor: tokens.primary }]}
            >
              <Avatar
                name={peer.name}
                uri={peer.avatar}
                tint={getAvatarTint(userId)}
                size={104}
                online={peer.isOnline}
              />
            </Pressable>
            <SairaText
              style={[s.heroName, { color: tokens.text }]}
              numberOfLines={2}
            >
              {peer.name}
            </SairaText>
            {!!peer.username && (
              <SairaText
                style={[s.heroUsername, { color: tokens.muted }]}
                numberOfLines={1}
              >
                @{peer.username}
              </SairaText>
            )}
            {!!presenceLabel && (
              <View
                style={[
                  s.chip,
                  {
                    backgroundColor: alpha(
                      peer.isOnline ? tokens.online : tokens.muted,
                      0.12,
                    ),
                  },
                ]}
              >
                <View
                  style={[
                    s.chipDot,
                    {
                      backgroundColor: peer.isOnline
                        ? tokens.online
                        : tokens.muted,
                    },
                  ]}
                />
                <SairaText
                  style={[
                    s.chipText,
                    { color: peer.isOnline ? tokens.online : tokens.muted },
                  ]}
                  numberOfLines={1}
                >
                  {presenceLabel}
                </SairaText>
              </View>
            )}
            {!!peer.bio && (
              <SairaText
                style={[s.heroBio, { color: tokens.textSecondary }]}
                numberOfLines={3}
              >
                {peer.bio}
              </SairaText>
            )}
            {!!peer.customStatus && (
              <SairaText
                style={[s.heroBio, { color: tokens.primary }]}
                numberOfLines={2}
              >
                {peer.customStatus}
              </SairaText>
            )}
          </View>
        </SettingsGroup>

        <View style={s.gapSm} />

        {/* Quick actions: 4-column wrapping grid, nothing gets clipped */}
        <SettingsGroup style={s.fullWidthCard}>
          <View style={s.quickGrid}>
            <QuickAction
              icon={isFavorite ? "star" : "star-outline"}
              label={isFavorite ? "Favorited" : "Favorite"}
              accessibilityLabel={
                isFavorite ? "Remove from favorites" : "Add to favorites"
              }
              active={isFavorite}
              onPress={() => void toggleFavorite()}
            />
            <QuickAction
              icon="chatbubble-ellipses"
              label="Chat"
              accessibilityLabel="Back to chat"
              onPress={() => router.back()}
            />
            <QuickAction
              icon="call"
              label="Voice"
              accessibilityLabel={`Call ${peer.name} by voice`}
              onPress={() => startCall("audio")}
            />
            <QuickAction
              icon="videocam"
              label="Video"
              accessibilityLabel={`Start a video call with ${peer.name}`}
              onPress={() => startCall("video")}
            />
            <QuickAction
              icon="person"
              label="Profile"
              accessibilityLabel={`View ${peer.name}'s profile`}
              onPress={openProfile}
            />
            <QuickAction
              icon="pin"
              label="Pinned"
              accessibilityLabel="Pinned messages"
              badge={
                pinnedMessages.length > 0
                  ? String(pinnedMessages.length)
                  : undefined
              }
              onPress={() => setPinnedSheetOpen(true)}
            />
            <QuickAction
              icon="bookmark"
              label="Saved"
              accessibilityLabel="Saved messages"
              onPress={() => router.push("/saved" as never)}
            />
          </View>
        </SettingsGroup>

        <View style={s.gapMd} />

        {/* Disappearing messages */}
        <SettingsGroup style={s.fullWidthCard}>
          <Setting
            icon="timer-outline"
            label="Disappearing messages"
            sub="New messages automatically expire after the selected time"
            right={
              <SairaText
                style={[
                  s.durationValue,
                  { color: disappearAfter > 0 ? tokens.primary : tokens.muted },
                ]}
              >
                {activeDisappearOption.shortLabel}
              </SairaText>
            }
            last
          >
            <Segmented
              value={String(disappearAfter)}
              onChange={(val) => void handleToggleDisappear(Number(val))}
              accentThumb
              options={DISAPPEAR_OPTIONS.map((opt) => ({
                value: String(opt.seconds),
                label: opt.shortLabel,
              }))}
            />
            <SairaText
              style={[s.disappearHint, { color: tokens.textSecondary }]}
            >
              {disappearAfter === 0
                ? "Off — messages remain in chat unless deleted."
                : `Active: messages automatically disappear after ${activeDisappearOption.label}.`}
            </SairaText>
          </Setting>
        </SettingsGroup>

        {/* Privacy section brings its own top spacing, so only a small spacer here */}
        <View style={s.gapSm} />

        <ChatPrivacySecuritySection
          conversationId={userId}
          type="user"
          standardSectionHeading
        />

        {/* Conversation management */}
        <Gap />
        <View style={s.fullWidth}>
          <SectionTitle title="Conversation" icon="chatbubble-outline" />
          <SettingsGroup style={s.fullWidthCard}>
            <NavRow
              icon="calendar-outline"
              label="Scheduled Messages"
              sub="Pending auto-send messages"
              value={String(scheduled.length)}
              onPress={() =>
                router.push(
                  `/scheduled?userId=${encodeURIComponent(userId)}` as never,
                )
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
              onPress={openProfile}
            />
          </SettingsGroup>
        </View>

        {/* Safety / Destructive Action */}
        <Gap />
        <View style={s.fullWidth}>
          <SettingsGroup danger style={s.fullWidthCard}>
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
        sheetStyle={{ paddingBottom: Math.max(insets.bottom, 0) + 16 }}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Pinned Messages ({pinnedMessages.length}/3)
        </SairaText>
        {pinnedMessages.length === 0 ? (
          <View style={s.emptyPinnedWrap}>
            <Ionicons name="pin-outline" size={26} color={tokens.muted} />
            <SairaText
              style={[s.emptyPinnedText, { color: tokens.textSecondary }]}
            >
              Long press any message in the conversation and choose Pin to keep
              it here.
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
  fullWidth: {
    alignSelf: "stretch",
    width: "100%",
  },
  fullWidthCard: {
    alignSelf: "stretch",
    width: "100%",
    marginHorizontal: 0,
  },
  gapSm: { height: 10 },
  gapMd: { height: 16 },
  hero: {
    alignItems: "center",
    alignSelf: "stretch",
    paddingTop: 18,
    paddingBottom: 16,
    gap: 4,
  },
  avatarRing: {
    padding: 4,
    borderRadius: 999,
    borderWidth: 2,
    marginBottom: 10,
  },
  heroName: {
    fontFamily: fonts.semiBold,
    fontSize: 22,
    lineHeight: 28,
    textAlign: "center",
    alignSelf: "stretch",
    includeFontPadding: false,
  },
  heroUsername: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    lineHeight: 18,
    textAlign: "center",
    alignSelf: "stretch",
    includeFontPadding: false,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    marginTop: 8,
  },
  chipDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  chipText: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 16,
    includeFontPadding: false,
  },
  heroBio: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    alignSelf: "stretch",
    marginTop: 10,
    includeFontPadding: false,
  },
  // 4 items per row (25% each). Extra items wrap to the next row and the
  // last row is centered, so nothing is ever clipped.
  quickGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignSelf: "stretch",
    paddingVertical: 14,
    rowGap: 16,
  },
  durationValue: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 17,
    includeFontPadding: false,
  },
  disappearHint: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 17,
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

const q = StyleSheet.create({
  item: {
    width: "25%",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 2,
  },
  circle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: "center",
    alignSelf: "stretch",
    includeFontPadding: false,
  },
  badge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontFamily: fonts.semiBold,
    fontSize: 10.5,
    lineHeight: 14,
    includeFontPadding: false,
  },
});
