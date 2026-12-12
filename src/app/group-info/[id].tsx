import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ActionSheet,
  Avatar,
  BottomSheet,
  EmptyState,
  Field,
  FieldLabel,
  PrimaryButton,
  Screen,
  SheetAction,
} from "../../components/ui";
import { chatLockManager, useChatLock } from "../../lib/messages/chatLockManager";
import { useScreenPrivacyProtection } from "../../lib/security/screenPrivacy";
import PhotoPickerSheet from "../../components/common/PhotoPickerSheet";
import {
  NavRow,
  Segmented,
  SettingsGroup,
  ToggleRow,
} from "../../components/settings/settings";
import { ChatHeader } from "../../components/chat/ChatHeader";
import { ChatPrivacySecuritySection } from "../../components/chat/ChatPrivacySecuritySection";
import {
  formatDisappearingShort,
  useChatTokens,
} from "../../components/chat/chatTokens";
import { useContactsList } from "../../hooks/useContacts";
import {
  useGroupConversation,
  useGroupScheduledMessages,
} from "../../hooks/useGroups";
import { useToast } from "../../hooks/useToast";
import {
  GROUP_MAX_PINS,
  type GroupMemberRole,
  type GroupMemberView,
  type GroupMentionAllPermission,
  type GroupWhoCanPin,
} from "../../lib/api/groups.api";
import {
  getAvatarTint,
  getContactDisplayName,
} from "../../lib/contacts/contactHelpers";
import { alpha } from "../../theme/theme";
import { fonts, secondaryFonts } from "../../theme/themes";

const GROUP_DISAPPEAR_OPTIONS = [
  { seconds: 0, label: "Off", shortLabel: "Off" },
  { seconds: 86400, label: "24 hours", shortLabel: "24h" },
  { seconds: 604800, label: "7 days", shortLabel: "7d" },
  { seconds: 2592000, label: "30 days", shortLabel: "30d" },
] as const;

export default function GroupInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const groupId = decodeURIComponent(String(id || ""));
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const toast = useToast();

  const {
    currentUserId,
    group,
    isAdminOrOwner,
    canPin,
    disappearAfter,
    pinnedMessages,
    messageCount,
    callHistory,
    loadingCallHistory,
    pendingKeys,
    togglePin,
    setDisappearing,
    setArchive,
    updateGroup,
    addMembers,
    removeMember,
    changeMemberRole,
    inviteUser,
    leaveGroup,
    deleteGroup,
    syncKeys,
    rotateKeys,
    refreshPendingKeys,
    fetchCallHistory,
  } = useGroupConversation(groupId);
  const { scheduled } = useGroupScheduledMessages(groupId);
  const { contacts } = useContactsList();

  const [pinnedSheetOpen, setPinnedSheetOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [sendingInviteId, setSendingInviteId] = useState<string | null>(null);
  const [sentInviteIds, setSentInviteIds] = useState<string[]>([]);
  const [selectedNewIds, setSelectedNewIds] = useState<string[]>([]);
  const [addingMembers, setAddingMembers] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editWhoCanPin, setEditWhoCanPin] = useState<GroupWhoCanPin>("all");
  const [editMentionPerm, setEditMentionPerm] =
    useState<GroupMentionAllPermission>("everyone");
  const [savingEdit, setSavingEdit] = useState(false);
  const [photoSheetOpen, setPhotoSheetOpen] = useState(false);
  const [memberTarget, setMemberTarget] = useState<GroupMemberView | null>(null);
  const [keysSheetOpen, setKeysSheetOpen] = useState(false);
  const [syncingKeys, setSyncingKeys] = useState(false);
  const [callsSheetOpen, setCallsSheetOpen] = useState(false);

  const isOwner = Boolean(
    group && currentUserId && String(group.owner) === String(currentUserId),
  );

  const activeDisappearOption = useMemo(
    () =>
      GROUP_DISAPPEAR_OPTIONS.find((opt) => opt.seconds === disappearAfter) ?? {
        seconds: disappearAfter,
        label: formatDisappearingShort(disappearAfter),
        shortLabel: formatDisappearingShort(disappearAfter),
      },
    [disappearAfter],
  );

  const existingMemberIds = useMemo(
    () => new Set((group?.members || []).map((m) => String(m.userId))),
    [group?.members],
  );

  const addableContacts = useMemo(
    () => contacts.filter((c) => !existingMemberIds.has(String(c.id))),
    [contacts, existingMemberIds],
  );

  const handleToggleDisappear = (seconds: number) => {
    if (!isAdminOrOwner) {
      toast.info("Only group admins can change disappearing messages.");
      return;
    }
    if (seconds === disappearAfter) return;
    const label =
      seconds === 0 ? "Off" : formatDisappearingShort(seconds);
    Alert.alert(
      "Update Disappearing Messages",
      seconds === 0
        ? "Turn off disappearing messages for new messages in this group?"
        : `New messages in this group will disappear after ${label}.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Confirm",
          onPress: () => {
            void setDisappearing(seconds)
              .then(() =>
                toast.success(
                  seconds === 0
                    ? "Disappearing messages turned off"
                    : `Disappearing timer set to ${label}`,
                ),
              )
              .catch((err: any) =>
                toast.error(
                  err?.message || "Failed to update disappearing timer",
                ),
              );
          },
        },
      ],
    );
  };

  const handleToggleArchive = async (val: boolean) => {
    try {
      await setArchive(val);
      toast.success(val ? "Group archived" : "Group unarchived");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update archive");
    }
  };

  const handleToggleAdminsOnlyPin = async (adminsOnly: boolean) => {
    if (!isAdminOrOwner) return;
    try {
      await updateGroup({ whoCanPin: adminsOnly ? "admins" : "all" });
      toast.success(
        adminsOnly
          ? "Only admins can pin messages"
          : "All members can pin messages",
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to update group settings");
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

  const handleConfirmAddMembers = async () => {
    if (selectedNewIds.length === 0 || addingMembers) return;
    setAddingMembers(true);
    try {
      await addMembers(selectedNewIds);
      toast.success("Members added");
      setSelectedNewIds([]);
      setAddMemberOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Failed to add members");
    } finally {
      setAddingMembers(false);
    }
  };

  const confirmRemoveMember = (uid: string, name: string) => {
    Alert.alert("Remove member", `Remove ${name} from ${group?.name || "this group"}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          void removeMember(uid)
            .then(() => toast.success(`${name} removed`))
            .catch((err: any) =>
              toast.error(err?.message || "Failed to remove member"),
            );
        },
      },
    ]);
  };

  const confirmChangeRole = (member: GroupMemberView, nextRole: GroupMemberRole) => {
    const memberName = member.fullName || member.username || "Member";
    const promote = nextRole === "admin";
    Alert.alert(
      promote ? "Make group admin?" : "Remove admin role?",
      promote
        ? `${memberName} will be able to manage members and group settings.`
        : `${memberName} will become a standard group member.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: promote ? "Make Admin" : "Demote",
          onPress: () => {
            void changeMemberRole(String(member.userId), nextRole)
              .then(() =>
                toast.success(
                  promote
                    ? `${memberName} is now an admin`
                    : `${memberName} is now a member`,
                ),
              )
              .catch((err: any) =>
                toast.error(err?.message || "Failed to update role"),
              );
          },
        },
      ],
    );
  };

  const openEditGroup = () => {
    if (!isAdminOrOwner || !group) return;
    setEditName(group.name || "");
    setEditWhoCanPin(group.whoCanPin || "all");
    setEditMentionPerm(group.mentionAllPermission || "everyone");
    setEditOpen(true);
  };

  const handleSaveGroupEdit = async () => {
    if (!group || savingEdit) return;
    const trimmed = editName.trim();
    if (trimmed.length < 2 || trimmed.length > 50) {
      Alert.alert("Invalid name", "Group name must be 2 to 50 characters.");
      return;
    }
    const patch: {
      name?: string;
      whoCanPin?: GroupWhoCanPin;
      mentionAllPermission?: GroupMentionAllPermission;
    } = {};
    if (trimmed !== group.name) patch.name = trimmed;
    if (editWhoCanPin !== (group.whoCanPin || "all")) patch.whoCanPin = editWhoCanPin;
    if (editMentionPerm !== (group.mentionAllPermission || "everyone")) {
      patch.mentionAllPermission = editMentionPerm;
    }
    if (Object.keys(patch).length === 0) {
      setEditOpen(false);
      return;
    }
    setSavingEdit(true);
    try {
      await updateGroup(patch);
      toast.success("Group updated");
      setEditOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Failed to update group");
    } finally {
      setSavingEdit(false);
    }
  };

  const pickGroupAvatar = async (source: "library" | "camera") => {
    setPhotoSheetOpen(false);
    if (!isAdminOrOwner) return;
    try {
      const perm =
        source === "camera"
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toast.error("Permission required to update group photo.");
        return;
      }
      const res =
        source === "camera"
          ? await ImagePicker.launchCameraAsync({
              allowsEditing: true,
              aspect: [1, 1],
              quality: 0.85,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ["images"],
              allowsEditing: true,
              aspect: [1, 1],
              quality: 0.85,
            });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      await updateGroup({
        avatar: {
          uri: asset.uri,
          name: asset.fileName || `group-${Date.now()}.jpg`,
          type: asset.mimeType || "image/jpeg",
        },
      });
      toast.success("Group photo updated");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update group photo");
    }
  };

  const handleSendInvite = async (uid: string, label: string) => {
    if (sendingInviteId) return;
    setSendingInviteId(uid);
    try {
      await inviteUser(uid);
      setSentInviteIds((prev) => Array.from(new Set([...prev, uid])));
      toast.success(`Invitation sent to ${label}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to send invitation");
    } finally {
      setSendingInviteId(null);
    }
  };

  const handleSyncKeys = async () => {
    if (syncingKeys) return;
    setSyncingKeys(true);
    try {
      await syncKeys();
      toast.success("Group keys synchronized");
    } catch (err: any) {
      toast.error(err?.message || "Failed to sync group keys");
    } finally {
      setSyncingKeys(false);
    }
  };

  const confirmRotateKeys = () => {
    if (!isAdminOrOwner) return;
    Alert.alert(
      "Rotate Group Key?",
      "Generate a new encryption key version for all current group members?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Rotate Key",
          onPress: () => {
            setSyncingKeys(true);
            void rotateKeys()
              .then((v) =>
                toast.success(
                  v > 0 ? `Rotated to key v${v}` : "No eligible keys to rotate",
                ),
              )
              .catch((err: any) =>
                toast.error(err?.message || "Key rotation failed"),
              )
              .finally(() => setSyncingKeys(false));
          },
        },
      ],
    );
  };

  const confirmLeaveOrDelete = () => {
    if (isOwner) {
      Alert.alert(
        "Delete Group?",
        `Delete "${group?.name || "Group"}" permanently for all members?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete Group",
            style: "destructive",
            onPress: () => {
              void deleteGroup()
                .then(() => {
                  toast.success("Group deleted");
                  router.replace("/groups" as never);
                })
                .catch((err: any) =>
                  toast.error(err?.message || "Failed to delete group"),
                );
            },
          },
        ],
      );
      return;
    }

    Alert.alert(
      "Leave Group?",
      `You will no longer receive messages from "${group?.name || "this group"}".`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Leave",
          style: "destructive",
          onPress: () => {
            void leaveGroup()
              .then(() => {
                toast.success("You left the group");
                router.replace("/groups" as never);
              })
              .catch((err: any) =>
                toast.error(err?.message || "Failed to leave group"),
              );
          },
        },
      ],
    );
  };

  const groupName = group?.name || "Group";
  const members = group?.members || [];
  const { unlockedInSession } = useChatLock();
  const groupLocked = Boolean(
    groupId && !unlockedInSession[groupId] && chatLockManager.isChatLocked(groupId),
  );
  useScreenPrivacyProtection(chatLockManager.isChatLockConfigured(groupId), `ginfo-${groupId}`);

  if (groupLocked) {
    return (
      <Screen>
        <ChatHeader
          mode="title"
          title="Locked Group"
          onBack={() => router.back()}
          backLabel="Back"
        />
        <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 24 }}>
          <EmptyState
            icon="lock-closed"
            title="Group is Locked"
            subtitle="Enter your PIN to view group info and members."
            action={
              <PrimaryButton
                label="Unlock Group"
                icon="lock-open-outline"
                onPress={() => chatLockManager.openUnlockModal(groupId)}
              />
            }
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ChatHeader
        mode="title"
        title="Group Info"
        onBack={() => router.back()}
        backLabel="Back to group"
      />

      <ScrollView
        contentContainerStyle={[
          s.scroll,
          { paddingBottom: Math.max(insets.bottom + 16, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            s.profileCard,
            tokens.elevationSm,
            { backgroundColor: tokens.card, borderColor: tokens.divider },
          ]}
        >
          <View
            style={[
              s.profileBanner,
              {
                backgroundColor: alpha(
                  tokens.primary,
                  tokens.isDark ? 0.12 : 0.08,
                ),
              },
            ]}
          />
          <View style={s.profileInner}>
            <Pressable
              disabled={!isAdminOrOwner}
              onPress={() => setPhotoSheetOpen(true)}
              accessibilityRole={isAdminOrOwner ? "button" : undefined}
              accessibilityLabel={
                isAdminOrOwner ? "Change group photo" : undefined
              }
              style={[
                s.avatarRing,
                {
                  borderColor: alpha(tokens.primary, 0.35),
                  backgroundColor: tokens.card,
                },
              ]}
            >
              <Avatar
                name={groupName}
                uri={group?.avatar ?? null}
                tint={getAvatarTint(groupId)}
                size={84}
              />
              {isAdminOrOwner && (
                <View
                  style={[
                    s.camBadge,
                    {
                      backgroundColor: tokens.primary,
                      borderColor: tokens.card,
                    },
                  ]}
                >
                  <Ionicons name="camera" size={14} color="#FFFFFF" />
                </View>
              )}
            </Pressable>
            <View style={s.nameRow}>
              <SairaText style={[s.name, { color: tokens.text }]} numberOfLines={2}>
                {groupName}
              </SairaText>
              {isAdminOrOwner && (
                <Pressable
                  onPress={openEditGroup}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Edit group info"
                  style={[
                    s.editBtn,
                    { backgroundColor: alpha(tokens.primary, 0.12) },
                  ]}
                >
                  <Ionicons
                    name="create-outline"
                    size={16}
                    color={tokens.primary}
                  />
                </Pressable>
              )}
            </View>
            <View
              style={[
                s.presencePill,
                {
                  backgroundColor: tokens.elevatedBg,
                  borderColor: tokens.divider,
                },
              ]}
            >
              <Ionicons
                name={group?.e2ee ? "lock-closed" : "people-outline"}
                size={13}
                color={group?.e2ee ? tokens.primary : tokens.textSecondary}
              />
              <SairaText style={[s.presenceText, { color: tokens.textSecondary }]}>
                {members.length} {members.length === 1 ? "member" : "members"}
                {typeof messageCount === "number"
                  ? ` · ${messageCount} messages`
                  : ""}
                {group?.e2ee ? " · E2EE" : ""}
              </SairaText>
            </View>
            {!!group?.description && (
              <SairaText style={[s.bio, { color: tokens.textSecondary }]}>
                {group.description}
              </SairaText>
            )}
          </View>
        </View>

        <View
          style={[
            s.sectionCard,
            tokens.elevationSm,
            { backgroundColor: tokens.card, borderColor: tokens.divider },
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
                {isAdminOrOwner
                  ? "New messages automatically expire after the selected time"
                  : "Only group admins can change disappearing messages"}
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
                      disappearAfter > 0
                        ? tokens.primary
                        : tokens.textSecondary,
                  },
                ]}
              >
                {activeDisappearOption.shortLabel}
              </SairaText>
            </View>
          </View>

          <View
            style={[s.segmentWrap, !isAdminOrOwner && { opacity: 0.55 }]}
            pointerEvents={isAdminOrOwner ? "auto" : "none"}
          >
            <Segmented
              value={String(disappearAfter)}
              onChange={(val) => handleToggleDisappear(Number(val))}
              accentThumb
              options={GROUP_DISAPPEAR_OPTIONS.map((opt) => ({
                value: String(opt.seconds),
                label: opt.shortLabel,
              }))}
            />
          </View>

          <SairaText style={[s.disappearHint, { color: tokens.textSecondary }]}>
            {disappearAfter === 0
              ? "Off — messages remain in group unless deleted."
              : `Active: new messages disappear after ${activeDisappearOption.label}.`}
          </SairaText>
        </View>

        <ChatPrivacySecuritySection conversationId={groupId} type="group" />

        <View style={s.groupSection}>
          <SairaText style={[s.groupLabel, { color: tokens.muted }]}>
            GROUP SETTINGS
          </SairaText>
          <SettingsGroup>
            <NavRow
              icon="calendar-outline"
              label="Scheduled Messages"
              sub="Pending auto-send group messages"
              value={String(scheduled.length)}
              onPress={() =>
                router.push(
                  `/scheduled?groupId=${encodeURIComponent(groupId)}` as never,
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
              value={`${pinnedMessages.length}/${GROUP_MAX_PINS}`}
              onPress={() => setPinnedSheetOpen(true)}
            />
            <NavRow
              icon="key-outline"
              label="Encryption & Keys"
              sub={
                group?.keyRotationPending
                  ? "Key rotation pending — tap to sync"
                  : group?.e2ee || (group?.latestKeyVersion ?? 0) > 0
                    ? `Encrypted · Key v${group?.latestKeyVersion ?? 1}`
                    : "Check encryption status & keys"
              }
              value={
                pendingKeys?.pending?.length
                  ? `${pendingKeys.pending.length} pending`
                  : group?.e2ee || (group?.latestKeyVersion ?? 0) > 0
                    ? `v${group?.latestKeyVersion ?? 1}`
                    : "Off"
              }
              onPress={() => {
                setKeysSheetOpen(true);
                void refreshPendingKeys();
              }}
            />
            <NavRow
              icon="call-outline"
              label="Group Call History"
              sub="Recent audio & video calls in this group"
              value={callHistory.length > 0 ? String(callHistory.length) : undefined}
              onPress={() => {
                setCallsSheetOpen(true);
                void fetchCallHistory().catch(() => {});
              }}
            />
            {isAdminOrOwner && (
              <ToggleRow
                icon="shield-checkmark-outline"
                label="Admins-Only Pinning"
                sub="Restrict pinning and unpinning to admins"
                value={group?.whoCanPin === "admins"}
                onValueChange={(v) => void handleToggleAdminsOnlyPin(v)}
              />
            )}
            <ToggleRow
              icon="archive-outline"
              label="Archive Group"
              sub="Hide this group from active groups"
              value={Boolean(group?.isArchived)}
              last
              onValueChange={(v) => void handleToggleArchive(v)}
            />
          </SettingsGroup>
        </View>

        <View style={s.groupSection}>
          <View style={s.membersHead}>
            <SairaText style={[s.groupLabel, { color: tokens.muted, marginBottom: 0 }]}>
              MEMBERS ({members.length})
            </SairaText>
            <View style={s.membersHeaderActions}>
              <Pressable
                onPress={() => setInviteOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Invite users"
                style={[
                  s.addMemberBtn,
                  { backgroundColor: alpha(tokens.primary, 0.14) },
                ]}
              >
                <Ionicons name="mail-outline" size={14} color={tokens.primary} />
                <SairaText style={[s.addMemberText, { color: tokens.primary }]}>
                  Invite
                </SairaText>
              </Pressable>
              {isAdminOrOwner && (
                <Pressable
                  onPress={() => setAddMemberOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Add members"
                  style={[
                    s.addMemberBtn,
                    { backgroundColor: alpha(tokens.primary, 0.14) },
                  ]}
                >
                  <Ionicons name="person-add-outline" size={14} color={tokens.primary} />
                  <SairaText style={[s.addMemberText, { color: tokens.primary }]}>
                    Add
                  </SairaText>
                </Pressable>
              )}
            </View>
          </View>
          <View
            style={[
              s.membersCard,
              { backgroundColor: tokens.card, borderColor: tokens.divider },
            ]}
          >
            {members.map((m, idx) => {
              const uid = String(m.userId);
              const isMe = Boolean(
                currentUserId && uid === String(currentUserId),
              );
              const memberIsOwner = Boolean(
                group && String(group.owner) === uid,
              );
              const canManageMember = Boolean(
                isAdminOrOwner && !isMe && !memberIsOwner,
              );
              const memberName = m.fullName || m.username || "Member";
              return (
                <Pressable
                  key={uid}
                  disabled={!canManageMember}
                  onPress={() => setMemberTarget(m)}
                  accessibilityRole={canManageMember ? "button" : undefined}
                  accessibilityLabel={
                    canManageMember ? `Manage ${memberName}` : undefined
                  }
                  style={[
                    s.memberRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: tokens.divider,
                    },
                  ]}
                >
                  <Avatar
                    name={memberName}
                    uri={m.avatar || null}
                    tint={getAvatarTint(uid)}
                    size={38}
                    online={Boolean(m.isOnline)}
                  />
                  <View style={s.memberBody}>
                    <SairaText
                      style={[s.memberName, { color: tokens.text }]}
                      numberOfLines={1}
                    >
                      {memberName}
                      {isMe ? " (You)" : ""}
                    </SairaText>
                    {!!m.username && (
                      <SairaText
                        style={[s.memberSub, { color: tokens.muted }]}
                        numberOfLines={1}
                      >
                        @{m.username}
                      </SairaText>
                    )}
                  </View>
                  {(memberIsOwner || m.role === "admin") && (
                    <View
                      style={[
                        s.rolePill,
                        { backgroundColor: alpha(tokens.primary, 0.14) },
                      ]}
                    >
                      <SairaText style={[s.roleText, { color: tokens.primary }]}>
                        {memberIsOwner ? "Owner" : "Admin"}
                      </SairaText>
                    </View>
                  )}
                  {canManageMember && (
                    <Ionicons
                      name="ellipsis-horizontal"
                      size={18}
                      color={tokens.muted}
                    />
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={s.groupSection}>
          <SettingsGroup danger>
            <NavRow
              icon={isOwner ? "trash-outline" : "exit-outline"}
              label={isOwner ? "Delete Group" : "Leave Group"}
              sub={
                isOwner
                  ? "Permanently remove this group and all messages"
                  : "Exit this group conversation"
              }
              danger
              last
              onPress={confirmLeaveOrDelete}
            />
          </SettingsGroup>
        </View>
      </ScrollView>

      <BottomSheet
        visible={pinnedSheetOpen}
        onClose={() => setPinnedSheetOpen(false)}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Pinned Messages ({pinnedMessages.length}/{GROUP_MAX_PINS})
        </SairaText>
        {pinnedMessages.length === 0 ? (
          <View style={s.emptyPinnedWrap}>
            <Ionicons name="pin-outline" size={26} color={tokens.muted} />
            <SairaText style={[s.emptyPinnedText, { color: tokens.textSecondary }]}>
              Long press any message in the group and choose Pin to keep it here.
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
                    router.replace(
                      `/group/${encodeURIComponent(groupId)}?jumpTo=${encodeURIComponent(pm.id)}` as never,
                    );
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
                {canPin && (
                  <Pressable
                    onPress={() => void handleUnpin(pm.id)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Unpin message"
                  >
                    <SairaText
                      style={{
                        color: tokens.danger,
                        fontFamily: fonts.semiBold,
                        fontSize: 12.5,
                      }}
                    >
                      Unpin
                    </SairaText>
                  </Pressable>
                )}
              </View>
            ))}
          </ScrollView>
        )}
      </BottomSheet>

      <BottomSheet
        visible={addMemberOpen}
        onClose={() => {
          setAddMemberOpen(false);
          setSelectedNewIds([]);
        }}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>Add Members</SairaText>
        {addableContacts.length === 0 ? (
          <SairaText style={[s.emptyPinnedText, { color: tokens.muted }]}>
            All your contacts are already in this group.
          </SairaText>
        ) : (
          <>
            <ScrollView style={{ maxHeight: 300 }}>
              {addableContacts.map((c) => {
                const picked = selectedNewIds.includes(c.id);
                const label = getContactDisplayName(c, c.nickname);
                return (
                  <Pressable
                    key={c.id}
                    onPress={() =>
                      setSelectedNewIds((prev) =>
                        prev.includes(c.id)
                          ? prev.filter((x) => x !== c.id)
                          : [...prev, c.id],
                      )
                    }
                    style={[
                      s.addContactRow,
                      { borderBottomColor: tokens.divider },
                    ]}
                  >
                    <Avatar
                      name={label}
                      uri={!c.isPhotoRestricted ? c.avatar?.url : null}
                      tint={getAvatarTint(c.id)}
                      size={36}
                    />
                    <SairaText
                      style={[s.memberName, { color: tokens.text, flex: 1 }]}
                      numberOfLines={1}
                    >
                      {label}
                    </SairaText>
                    <Ionicons
                      name={picked ? "checkmark-circle" : "ellipse-outline"}
                      size={22}
                      color={picked ? tokens.primary : tokens.muted}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={{ marginTop: 12 }}>
              <PrimaryButton
                label={
                  addingMembers
                    ? "Adding..."
                    : `Add ${selectedNewIds.length} ${selectedNewIds.length === 1 ? "Member" : "Members"}`
                }
                icon="person-add"
                onPress={() => void handleConfirmAddMembers()}
              />
            </View>
          </>
        )}
      </BottomSheet>

      <BottomSheet
        visible={inviteOpen}
        onClose={() => setInviteOpen(false)}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Invite Contacts to Group
        </SairaText>
        {addableContacts.length === 0 ? (
          <SairaText style={[s.emptyPinnedText, { color: tokens.muted }]}>
            All your contacts are already members of this group.
          </SairaText>
        ) : (
          <ScrollView style={{ maxHeight: 320 }}>
            {addableContacts.map((c) => {
              const label = getContactDisplayName(c, c.nickname);
              const sent = sentInviteIds.includes(c.id);
              const busy = sendingInviteId === c.id;
              return (
                <View
                  key={c.id}
                  style={[
                    s.addContactRow,
                    { borderBottomColor: tokens.divider },
                  ]}
                >
                  <Avatar
                    name={label}
                    uri={!c.isPhotoRestricted ? c.avatar?.url : null}
                    tint={getAvatarTint(c.id)}
                    size={36}
                  />
                  <View style={{ flex: 1 }}>
                    <SairaText
                      style={[s.memberName, { color: tokens.text }]}
                      numberOfLines={1}
                    >
                      {label}
                    </SairaText>
                    <SairaText style={[s.memberSub, { color: tokens.muted }]}>
                      @{c.username}
                    </SairaText>
                  </View>
                  <Pressable
                    disabled={busy || sent}
                    onPress={() => void handleSendInvite(c.id, label)}
                    style={[
                      s.invitePillBtn,
                      {
                        backgroundColor: sent
                          ? tokens.elevatedBg
                          : alpha(tokens.primary, 0.14),
                      },
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={tokens.primary} />
                    ) : (
                      <SairaText
                        style={[
                          s.invitePillText,
                          { color: sent ? tokens.muted : tokens.primary },
                        ]}
                      >
                        {sent ? "Invited" : "Invite"}
                      </SairaText>
                    )}
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        )}
      </BottomSheet>

      <BottomSheet visible={editOpen} onClose={() => setEditOpen(false)}>
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>Edit Group</SairaText>
        <View style={{ gap: 12 }}>
          <View>
            <FieldLabel>Group Name</FieldLabel>
            <Field
              value={editName}
              onChangeText={setEditName}
              placeholder="Group name"
              maxLength={50}
            />
          </View>
          <View>
            <FieldLabel>Who Can Pin Messages</FieldLabel>
            <Segmented
              value={editWhoCanPin}
              onChange={(v) => setEditWhoCanPin(v as GroupWhoCanPin)}
              options={[
                { value: "all", label: "Everyone" },
                { value: "admins", label: "Admins Only" },
              ]}
            />
          </View>
          <View>
            <FieldLabel>@all Mention Permission</FieldLabel>
            <Segmented
              value={editMentionPerm}
              onChange={(v) => setEditMentionPerm(v as GroupMentionAllPermission)}
              options={[
                { value: "everyone", label: "All" },
                { value: "admins_only", label: "Admins" },
                { value: "disabled", label: "Off" },
              ]}
            />
          </View>
          <PrimaryButton
            label={savingEdit ? "Saving..." : "Save Changes"}
            icon={savingEdit ? undefined : "checkmark"}
            onPress={() => void handleSaveGroupEdit()}
          />
        </View>
      </BottomSheet>

      <BottomSheet
        visible={keysSheetOpen}
        onClose={() => setKeysSheetOpen(false)}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Encryption & Group Keys
        </SairaText>
        <View style={{ gap: 12 }}>
          <View
            style={[
              s.keysBox,
              {
                backgroundColor: tokens.elevatedBg,
                borderColor: tokens.divider,
              },
            ]}
          >
            <SairaText style={[s.memberName, { color: tokens.text }]}>
              Status:{" "}
              {group?.e2ee || (group?.latestKeyVersion ?? 0) > 0
                ? `End-to-End Encrypted (v${group?.latestKeyVersion ?? 1})`
                : "Not encrypted"}
            </SairaText>
            <SairaText style={[s.memberSub, { color: tokens.muted }]}>
              {pendingKeys?.notEncrypted
                ? "Group has not provisioned E2EE keys yet."
                : pendingKeys?.pending?.length
                  ? `${pendingKeys.pending.length} member(s) awaiting group keys.`
                  : "All eligible members hold the latest group key."}
            </SairaText>
          </View>
          <PrimaryButton
            label={syncingKeys ? "Syncing..." : "Sync Pending Keys"}
            icon={syncingKeys ? undefined : "sync-outline"}
            onPress={() => void handleSyncKeys()}
          />
          {isAdminOrOwner && (
            <Pressable
              onPress={confirmRotateKeys}
              disabled={syncingKeys}
              style={[
                s.secondaryActionBtn,
                { borderColor: alpha(tokens.primary, 0.35) },
              ]}
            >
              <Ionicons name="refresh" size={16} color={tokens.primary} />
              <SairaText style={[s.secondaryActionText, { color: tokens.primary }]}>
                Rotate Group Key
              </SairaText>
            </Pressable>
          )}
        </View>
      </BottomSheet>

      <BottomSheet
        visible={callsSheetOpen}
        onClose={() => setCallsSheetOpen(false)}
      >
        <SairaText style={[s.sheetTitle, { color: tokens.text }]}>
          Group Call History ({callHistory.length})
        </SairaText>
        {loadingCallHistory ? (
          <View style={s.emptyPinnedWrap}>
            <ActivityIndicator color={tokens.primary} />
          </View>
        ) : callHistory.length === 0 ? (
          <View style={s.emptyPinnedWrap}>
            <Ionicons name="call-outline" size={26} color={tokens.muted} />
            <SairaText style={[s.emptyPinnedText, { color: tokens.textSecondary }]}>
              No recent calls recorded in this group.
            </SairaText>
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 300 }}>
            {callHistory.map((call) => (
              <View
                key={call.id}
                style={[s.pinnedRow, { borderBottomColor: tokens.divider }]}
              >
                <Ionicons
                  name={call.type === "video" ? "videocam-outline" : "call-outline"}
                  size={18}
                  color={tokens.primary}
                />
                <View style={{ flex: 1 }}>
                  <SairaText style={[s.memberName, { color: tokens.text }]}>
                    {call.type === "video" ? "Video call" : "Audio call"} ·{" "}
                    {call.status}
                  </SairaText>
                  <SairaText style={[s.memberSub, { color: tokens.muted }]}>
                    {call.startedBy?.fullName || "Member"} ·{" "}
                    {call.participantCount} participant(s) · {call.duration}s
                  </SairaText>
                </View>
              </View>
            ))}
          </ScrollView>
        )}
      </BottomSheet>

      <ActionSheet
        visible={Boolean(memberTarget)}
        onClose={() => setMemberTarget(null)}
        title={memberTarget?.fullName || memberTarget?.username || "Member"}
        subtitle={
          memberTarget?.role === "admin" ? "Group Admin" : "Group Member"
        }
      >
        {memberTarget && (
          <>
            {String(memberTarget.userId) !== String(currentUserId) && (
              <SheetAction
                icon="shield-checkmark-outline"
                label="Verify Member Safety Number"
                onPress={() => {
                  const uid = String(memberTarget.userId);
                  setMemberTarget(null);
                  router.push(`/chat-info/${encodeURIComponent(uid)}` as any);
                }}
              />
            )}
            {(memberTarget.role !== "admin" || isOwner) && (
              <SheetAction
                icon={
                  memberTarget.role === "admin"
                    ? "person-outline"
                    : "shield-checkmark-outline"
                }
                label={
                  memberTarget.role === "admin"
                    ? "Demote to Member"
                    : "Make Group Admin"
                }
                onPress={() => {
                  const tgt = memberTarget;
                  setMemberTarget(null);
                  confirmChangeRole(
                    tgt,
                    tgt.role === "admin" ? "member" : "admin",
                  );
                }}
              />
            )}
            <SheetAction
              icon="person-remove-outline"
              label="Remove from Group"
              danger
              onPress={() => {
                const uid = String(memberTarget.userId);
                const label =
                  memberTarget.fullName || memberTarget.username || "Member";
                setMemberTarget(null);
                confirmRemoveMember(uid, label);
              }}
            />
          </>
        )}
      </ActionSheet>

      <PhotoPickerSheet
        visible={photoSheetOpen}
        hasPhoto={Boolean(group?.avatar)}
        onClose={() => setPhotoSheetOpen(false)}
        onGallery={() => void pickGroupAvatar("library")}
        onCamera={() => void pickGroupAvatar("camera")}
        onRemove={() => setPhotoSheetOpen(false)}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 18,
  },
  profileCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  profileBanner: {
    height: 62,
  },
  profileInner: {
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 20,
    marginTop: -42,
  },
  avatarRing: {
    position: "relative",
    padding: 4,
    borderRadius: RADIUS.full,
    borderWidth: 2,
  },
  camBadge: {
    position: "absolute",
    right: 2,
    bottom: 2,
    width: 26,
    height: 26,
    borderRadius: RADIUS.global,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 10,
  },
  editBtn: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: 21,
    lineHeight: 26,
    textAlign: "center",
  },
  presencePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  presenceText: {
    fontFamily: secondaryFonts.medium,
    fontSize: 12,
  },
  bio: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: 10,
    textAlign: "center",
  },
  sectionCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  sectionIconTile: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionHeadText: { flex: 1 },
  sectionTitle: { fontFamily: fonts.semiBold, fontSize: 14.5 },
  sectionSub: { fontFamily: secondaryFonts.regular, fontSize: 12, marginTop: 1 },
  activeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  activeBadgeText: { fontFamily: fonts.semiBold, fontSize: 11.5 },
  segmentWrap: { marginTop: 2 },
  disappearHint: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
  },
  groupSection: { gap: 8 },
  groupLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    letterSpacing: 0.7,
    paddingHorizontal: 4,
    marginBottom: 2,
  },
  membersHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  membersHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  addMemberBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  invitePillBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    minWidth: 64,
    alignItems: "center",
  },
  invitePillText: { fontFamily: fonts.semiBold, fontSize: 12 },
  keysBox: {
    padding: 12,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  secondaryActionBtn: {
    height: 44,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryActionText: { fontFamily: fonts.semiBold, fontSize: 13.5 },
  addMemberText: { fontFamily: fonts.semiBold, fontSize: 12 },
  membersCard: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  memberBody: { flex: 1, minWidth: 0 },
  memberName: { fontFamily: fonts.semiBold, fontSize: 14 },
  memberSub: { fontFamily: secondaryFonts.regular, fontSize: 12 },
  rolePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  roleText: { fontFamily: fonts.semiBold, fontSize: 11 },
  sheetTitle: { fontFamily: fonts.bold, fontSize: 16.5, marginBottom: 10 },
  emptyPinnedWrap: { alignItems: "center", gap: 8, paddingVertical: 20 },
  emptyPinnedText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    textAlign: "center",
  },
  pinnedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pinnedBody: { flex: 1 },
  pinnedRowText: { fontFamily: secondaryFonts.regular, fontSize: 13.5 },
  addContactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
