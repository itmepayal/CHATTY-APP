import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  ActionSheet,
  Avatar,
  Badge,
  BottomSheet,
  Caption,
  CaptionLine,
  EmptyState,
  Fab,
  HeaderButton,
  LINE,
  ListRow,
  MUTED,
  ONLINE,
  PreviewText,
  PrimaryButton,
  RowMeta,
  Screen,
  ScreenTop,
  SearchBar,
  SectionHeader,
  Separator,
  SheetAction,
  StripItem,
  StripSection,
  TabPills,
  Text,
  colors,
  fonts,
  listContentStyle,
  secondaryFonts,
  useReduceMotion,
  useScrolled,
} from "../components/ui";
import {
  formatMessageTime,
  formatSidebarMessagePreview,
} from "../components/chat/chatTokens";
import { useGroupsList, useGroupsStore } from "../hooks/useGroups";
import { useToast } from "../hooks/useToast";
import type { GroupSummary } from "../lib/api/groups.api";
import { getAvatarTint } from "../lib/contacts/contactHelpers";
import { groupsStore } from "../lib/groups/groupsStore";
import { useAppearancePreferences } from "../lib/appearance/appearancePreferencesStore";
import { useNotificationUnreadCount } from "../lib/notifications/notificationStore";
import { alpha } from "../theme/theme";

const TABS = ["All", "Unread", "Archived"] as const;
type GroupTab = (typeof TABS)[number];

export default function Groups() {
  const appearance = useAppearancePreferences();
  const router = useRouter();
  const toast = useToast();
  const go = useCallback(
    (path: string) => router.push(path as never),
    [router],
  );

  const reduceMotion = useReduceMotion();
  const { scrolled, onScroll } = useScrolled();
  const unreadNotifications = useNotificationUnreadCount();
  const groupsState = useGroupsStore();
  const {
    activeGroups,
    archivedGroups,
    totalUnread,
    invites,
    loadingInvites,
    invitesError,
    typingByGroup,
    loading,
    refreshing,
    error,
    refresh,
    acceptInvite,
    declineInvite,
    setArchive,
  } = useGroupsList();

  const [tab, setTab] = useState<GroupTab>("All");
  const [query, setQuery] = useState("");
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [invitesOpen, setInvitesOpen] = useState(false);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const close = () => setSheetId(null);

  const allKnownGroups = useMemo(
    () => [...activeGroups, ...archivedGroups],
    [activeGroups, archivedGroups],
  );
  const sheetGroup =
    allKnownGroups.find((g) => String(g.id) === String(sheetId)) ?? null;

  const unreadCount = useMemo(
    () => activeGroups.filter((g) => (g.unreadCount || 0) > 0).length,
    [activeGroups],
  );

  const sections = useMemo(() => {
    const source = tab === "Archived" ? archivedGroups : activeGroups;
    const filtered = source.filter((g) => {
      const matchesTab =
        tab !== "Unread" || (g.unreadCount || 0) > 0;
      const preview = formatSidebarMessagePreview(g.lastMessage, {
        isLocked: g.isLocked,
      }).toLowerCase();
      const matchesQuery =
        !q ||
        g.name.toLowerCase().includes(q) ||
        preview.includes(q) ||
        (g.description || "").toLowerCase().includes(q);
      return matchesTab && matchesQuery;
    });
    if (filtered.length === 0) return [];
    const title =
      tab === "Archived"
        ? "Archived groups"
        : tab === "Unread"
          ? "Unread groups"
          : "All groups";
    return [{ title, data: filtered }];
  }, [activeGroups, archivedGroups, tab, q]);

  const activeNowGroups = useMemo(
    () =>
      activeGroups
        .filter((g) => g.members.some((m) => m.isOnline))
        .slice(0, 8),
    [activeGroups],
  );

  const openGroup = useCallback(
    (g: GroupSummary) => go(`/group/${encodeURIComponent(g.id)}`),
    [go],
  );

  const handleLeaveOrDelete = useCallback(
    (g: GroupSummary) => {
      close();
      const isOwner = Boolean(
        groupsState.activeUserId &&
          String(g.owner) === String(groupsState.activeUserId),
      );
      Alert.alert(
        isOwner ? "Delete group?" : "Leave group?",
        isOwner
          ? `Permanently delete "${g.name}" for all members?`
          : `Leave "${g.name}"?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: isOwner ? "Delete" : "Leave",
            style: "destructive",
            onPress: () => {
              const op = isOwner
                ? groupsStore.deleteGroup(g.id)
                : groupsStore.leaveGroup(g.id);
              void op
                .then(() =>
                  toast.success(isOwner ? "Group deleted" : "Left group"),
                )
                .catch((err: any) =>
                  toast.error(err?.message || "Action failed"),
                );
            },
          },
        ],
      );
    },
    [groupsState.activeUserId, toast],
  );

  const emptyTitle = q
    ? `No results for “${query.trim()}”`
    : tab === "Unread"
      ? "All caught up!"
      : tab === "Archived"
        ? "No archived groups"
        : error
          ? "Couldn't load groups"
          : "No groups yet";

  const emptySub = q
    ? "Check the spelling or try a different name."
    : tab === "Unread"
      ? "You have no unread group messages."
      : tab === "Archived"
        ? "Groups you archive will appear here."
        : error || "Create a group and start chatting with your people.";

  return (
    <Screen>
      <ScreenTop
        title="Groups"
        subtitle={
          totalUnread > 0
            ? `${totalUnread} unread messages`
            : "Stay connected with your people"
        }
        scrolled={scrolled}
        actions={
          <>
            <HeaderButton
              icon="mail-outline"
              label="Group invitations"
              onPress={() => {
                setInvitesOpen(true);
                void groupsStore.fetchInvites().catch(() => {});
              }}
              badgeCount={invites.length}
            />
            <HeaderButton
              icon="people-outline"
              label="Create a group"
              onPress={() => go("/new-group")}
            />
            <HeaderButton
              icon="notifications-outline"
              label="Notifications"
              onPress={() => go("/notifications")}
              badgeCount={unreadNotifications}
            />
          </>
        }
      >
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Search groups or messages"
          label="Search groups"
        />
        <TabPills
          tabs={TABS}
          active={tab}
          onChange={setTab}
          badges={{
            Unread: unreadCount,
            Archived: archivedGroups.length,
          }}
        />
      </ScreenTop>

      <SectionList
        sections={sections}
        keyExtractor={(g) => String(g.id)}
        stickySectionHeadersEnabled={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={listContentStyle}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || loading}
            onRefresh={() => void refresh().catch(() => {})}
          />
        }
        ListHeaderComponent={
          <>
            {invites.length > 0 && !q && (
              <Pressable
                onPress={() => {
                  setInvitesOpen(true);
                  void groupsStore.fetchInvites().catch(() => {});
                }}
                accessibilityRole="button"
                accessibilityLabel="View pending group invitations"
                style={local.inviteBanner}
              >
                <View style={local.inviteBannerIcon}>
                  <Ionicons name="mail-unread" size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <SairaText style={local.inviteBannerTitle}>
                    {invites.length} pending group{" "}
                    {invites.length === 1 ? "invitation" : "invitations"}
                  </SairaText>
                  <SairaText style={local.inviteBannerSub}>
                    Tap to review and accept or decline
                  </SairaText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={MUTED} />
              </Pressable>
            )}
            {!q && tab === "All" && activeNowGroups.length > 0 ? (
              <StripSection
                title="Active groups"
                right={
                  <View style={local.live}>
                    <View style={local.liveDot} />
                    <SairaText style={local.liveText}>LIVE</SairaText>
                  </View>
                }
              >
                {activeNowGroups.map((g) => (
                  <StripItem
                    key={g.id}
                    label={g.name.split(" ")[0]}
                    accessibilityLabel={`${g.name}`}
                    onPress={() => openGroup(g)}
                    avatar={
                      <Avatar
                        name={g.name}
                        uri={g.avatar ?? null}
                        tint={getAvatarTint(g.id)}
                        size={46}
                        online
                      />
                    }
                  />
                ))}
              </StripSection>
            ) : null}
          </>
        }
        renderSectionHeader={({ section }) => (
          <SectionHeader title={section.title} count={section.data.length} />
        )}
        renderItem={({ item, index }) => {
          const unreadCountItem = item.unreadCount || 0;
          const unread = unreadCountItem > 0;
          const memberCount = item.memberCount ?? item.members.length;
          const onlineCount = item.members.filter((m) => m.isOnline).length;
          const typingList = Object.values(typingByGroup[item.id] || {});
          const isTyping = typingList.length > 0;
          const previewText = isTyping
            ? typingList.length === 1
              ? `${typingList[0].fullName || "Someone"} is typing...`
              : `${typingList.length} people typing...`
            : formatSidebarMessagePreview(item.lastMessage, {
                isLocked: item.isLocked,
                isMine: Boolean(
                  groupsState.activeUserId &&
                    item.lastMessage?.senderId &&
                    String(item.lastMessage.senderId) ===
                      String(groupsState.activeUserId),
                ),
              });
          const timeLabel = formatMessageTime(
            item.lastMessageAt || item.updatedAt || item.createdAt,
            appearance.timeFormat,
          );

          return (
            <ListRow
              index={index}
              reduceMotion={reduceMotion}
              avatar={
                <Avatar
                  name={item.name}
                  uri={item.avatar ?? null}
                  tint={getAvatarTint(item.id)}
                  online={onlineCount > 0}
                />
              }
              title={item.name}
              titleStrong={unread}
              time={timeLabel}
              timeStrong={unread}
              onPress={() => openGroup(item)}
              onLongPress={() => setSheetId(item.id)}
              accessibilityHint="Long press for group options"
              accessibilityLabel={`${item.name}, ${memberCount} members`}
              metaLine={
                <CaptionLine>
                  <Ionicons name="people-outline" size={13} color={MUTED} />
                  <Caption>{memberCount} members</Caption>
                  {onlineCount > 0 && (
                    <>
                      <View style={local.dotSep} />
                      <View style={local.liveDot} />
                      <Caption tone="online">{onlineCount} online</Caption>
                    </>
                  )}
                </CaptionLine>
              }
            >
              {item.e2ee && (
                <Ionicons
                  name="lock-closed"
                  size={12}
                  color={MUTED}
                  style={{ marginRight: 4 }}
                />
              )}
              <PreviewText strong={unread} accent={isTyping}>
                {previewText}
              </PreviewText>
              <RowMeta>
                {unread && <Badge count={unreadCountItem} />}
              </RowMeta>
            </ListRow>
          );
        }}
        ItemSeparatorComponent={Separator}
        ListEmptyComponent={
          <EmptyState
            icon={q ? "search" : "people-outline"}
            title={emptyTitle}
            subtitle={emptySub}
            action={
              !q && tab === "All" ? (
                <PrimaryButton
                  label={error ? "Retry" : "Create group"}
                  icon={error ? "refresh" : "add"}
                  onPress={() =>
                    error ? void refresh().catch(() => {}) : go("/new-group")
                  }
                  style={{ marginTop: 16, height: 42 }}
                />
              ) : undefined
            }
          />
        }
      />

      <Fab
        icon="add"
        label="Create new group"
        onPress={() => go("/new-group")}
      />

      <ActionSheet
        visible={!!sheetGroup}
        onClose={close}
        title={sheetGroup?.name}
        subtitle={
          sheetGroup
            ? `${sheetGroup.memberCount ?? sheetGroup.members.length} members`
            : undefined
        }
        avatar={
          sheetGroup && (
            <Avatar
              name={sheetGroup.name}
              uri={sheetGroup.avatar ?? null}
              tint={getAvatarTint(sheetGroup.id)}
              size={42}
            />
          )
        }
      >
        {sheetGroup && (
          <>
            <SheetAction
              icon="information-circle-outline"
              label="Group information"
              onPress={() => {
                const gid = sheetGroup.id;
                close();
                go(`/group-info/${encodeURIComponent(gid)}`);
              }}
            />
            <SheetAction
              icon="archive-outline"
              label={sheetGroup.isArchived ? "Unarchive group" : "Archive group"}
              onPress={() => {
                const gid = sheetGroup.id;
                const nextArchived = !sheetGroup.isArchived;
                close();
                void setArchive(gid, nextArchived)
                  .then(() =>
                    toast.success(
                      nextArchived ? "Group archived" : "Group unarchived",
                    ),
                  )
                  .catch((err: any) =>
                    toast.error(err?.message || "Failed to update archive"),
                  );
              }}
            />
            <SheetAction
              icon="exit-outline"
              label={
                groupsState.activeUserId &&
                String(sheetGroup.owner) === String(groupsState.activeUserId)
                  ? "Delete group"
                  : "Leave group"
              }
              onPress={() => handleLeaveOrDelete(sheetGroup)}
              danger
            />
          </>
        )}
      </ActionSheet>

      <BottomSheet
        visible={invitesOpen}
        onClose={() => setInvitesOpen(false)}
      >
        <SairaText style={local.sheetTitle}>
          Group Invitations ({invites.length})
        </SairaText>
        {loadingInvites && invites.length === 0 ? (
          <View style={local.sheetCenter}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : invitesError && invites.length === 0 ? (
          <View style={local.sheetCenter}>
            <SairaText style={local.inviteSub}>{invitesError}</SairaText>
            <PrimaryButton
              label="Retry"
              icon="refresh"
              onPress={() => void groupsStore.fetchInvites().catch(() => {})}
              style={{ marginTop: 10, height: 40 }}
            />
          </View>
        ) : invites.length === 0 ? (
          <View style={local.sheetCenter}>
            <Ionicons name="mail-open-outline" size={28} color={MUTED} />
            <SairaText style={local.inviteEmpty}>
              You have no pending group invitations.
            </SairaText>
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 360 }}>
            {invites.map((inv) => {
              const busy = busyInviteId === inv.id;
              return (
                <View key={inv.id} style={local.inviteCard}>
                  <View style={local.inviteTopRow}>
                    <Avatar
                      name={inv.groupName}
                      uri={inv.groupAvatar ?? null}
                      tint={getAvatarTint(inv.groupId || inv.id)}
                      size={42}
                    />
                    <View style={{ flex: 1 }}>
                      <SairaText style={local.inviteName} numberOfLines={1}>
                        {inv.groupName}
                      </SairaText>
                      <SairaText style={local.inviteSub} numberOfLines={2}>
                        Invited by {inv.inviter.fullName}
                        {inv.memberCount > 0 ? ` · ${inv.memberCount} members` : ""}
                      </SairaText>
                    </View>
                  </View>
                  <View style={local.inviteBtns}>
                    <Pressable
                      disabled={busy}
                      onPress={() => {
                        setBusyInviteId(inv.id);
                        void declineInvite(inv.id)
                          .then(() => toast.info("Invitation declined"))
                          .catch((err: any) =>
                            toast.error(err?.message || "Failed to decline"),
                          )
                          .finally(() => setBusyInviteId(null));
                      }}
                      style={[local.inviteBtn, local.declineBtn]}
                    >
                      <SairaText style={local.declineBtnText}>Decline</SairaText>
                    </Pressable>
                    <Pressable
                      disabled={busy}
                      onPress={() => {
                        setBusyInviteId(inv.id);
                        void acceptInvite(inv.id)
                          .then((res) => {
                            toast.success(`Joined "${res.groupName}"`);
                            setInvitesOpen(false);
                            if (res.groupId) {
                              go(`/group/${encodeURIComponent(res.groupId)}`);
                            }
                          })
                          .catch((err: any) =>
                            toast.error(err?.message || "Failed to join group"),
                          )
                          .finally(() => setBusyInviteId(null));
                      }}
                      style={[local.inviteBtn, local.acceptBtn]}
                    >
                      {busy ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <SairaText style={local.acceptBtnText}>Accept</SairaText>
                      )}
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}
      </BottomSheet>
    </Screen>
  );
}

const local = StyleSheet.create({
  live: { flexDirection: "row", alignItems: "center", gap: 5 },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: RADIUS.full,
    backgroundColor: ONLINE,
  },
  liveText: {
    fontFamily: fonts.semiBold,
    fontSize: 9,
    lineHeight: 13,
    color: ONLINE,
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  dotSep: {
    width: 3,
    height: 3,
    borderRadius: RADIUS.full,
    backgroundColor: "#CBD5E1",
    marginHorizontal: 2,
  },
  inviteBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADIUS.global,
    backgroundColor: alpha(colors.primary, 0.08),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha(colors.primary, 0.25),
  },
  inviteBannerIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.global,
    backgroundColor: alpha(colors.primary, 0.14),
    alignItems: "center",
    justifyContent: "center",
  },
  inviteBannerTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
    includeFontPadding: false,
  },
  inviteBannerSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    color: MUTED,
    includeFontPadding: false,
  },
  sheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 16.5,
    marginBottom: 10,
  },
  sheetCenter: {
    alignItems: "center",
    paddingVertical: 20,
    gap: 8,
  },
  inviteEmpty: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    color: MUTED,
    textAlign: "center",
  },
  inviteCard: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: LINE,
    gap: 10,
  },
  inviteTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  inviteName: {
    fontFamily: fonts.semiBold,
    fontSize: 14.5,
  },
  inviteSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    color: MUTED,
  },
  inviteBtns: {
    flexDirection: "row",
    gap: 8,
  },
  inviteBtn: {
    flex: 1,
    height: 36,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  declineBtn: {
    backgroundColor: alpha(MUTED, 0.16),
  },
  declineBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: MUTED,
  },
  acceptBtn: {
    backgroundColor: colors.primary,
  },
  acceptBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: "#FFFFFF",
  },
});
