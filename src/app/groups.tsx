import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  ActionSheet,
  Avatar,
  BottomSheet,
  EmptyState,
  PrimaryButton,
  SheetAction,
  fonts,
  listContentStyle,
  usePalette,
} from "../components/ui";
import {
  Banner,
  HeaderPill,
  SettingsGroup,
  Segmented,
  useSettingsStyles,
} from "../components/settings/settings";
import { SettingsHeader } from "../components/settings/SettingHeader";
import {
  PrivacyHeaderSkeleton,
  SkeletonBone,
  SkeletonSectionTitle,
} from "../components/privacy/PrivacySkeletons";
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

type GroupTab = "All" | "Unread" | "Archived";

function GroupRowSkeleton({ last = false }: { last?: boolean }) {
  const p = usePalette();
  return (
    <View style={local.row} accessibilityLabel="Loading group">
      <SkeletonBone width={50} height={50} radius={RADIUS.full} />
      <View style={local.copy}>
        <SkeletonBone width="60%" height={14} radius={5} />
        <SkeletonBone width="85%" height={11} radius={4} />
      </View>
      {!last && <View style={[local.divider, { backgroundColor: p.line }]} />}
    </View>
  );
}

function GroupsScreenSkeleton() {
  const p = usePalette();
  const s = useSettingsStyles();
  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <PrivacyHeaderSkeleton
        titleWidth={72}
        subtitleWidth={130}
        accessibilityLabel="Loading groups"
      />
      <View style={local.skeletonBody}>
        <SkeletonSectionTitle width={106} />
        <View
          style={[local.card, { backgroundColor: p.card, borderColor: p.line }]}
        >
          {[0, 1, 2, 3, 4].map((key) => (
            <GroupRowSkeleton key={key} last={key === 4} />
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
}

export default function Groups() {
  const p = usePalette();
  const appearance = useAppearancePreferences();
  const router = useRouter();
  const toast = useToast();
  const go = useCallback(
    (path: string) => router.push(path as never),
    [router],
  );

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
    refreshing,
    loaded,
    offline,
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

  const visibleGroups = useMemo(() => {
    const source = tab === "Archived" ? archivedGroups : activeGroups;
    return source.filter((g) => {
      const matchesTab = tab !== "Unread" || (g.unreadCount || 0) > 0;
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
  }, [activeGroups, archivedGroups, tab, q]);

  const activeNowGroups = useMemo(
    () =>
      activeGroups.filter((g) => g.members.some((m) => m.isOnline)).slice(0, 8),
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

  const initialLoading = !loaded && !error;
  if (initialLoading) return <GroupsScreenSkeleton />;

  const openInvites = () => {
    setInvitesOpen(true);
    void groupsStore.fetchInvites().catch(() => {});
  };

  const renderGroup = ({
    item,
    index,
  }: {
    item: GroupSummary;
    index: number;
  }) => {
    const first = index === 0;
    const last = index === visibleGroups.length - 1;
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
      <Pressable
        onPress={() => openGroup(item)}
        onLongPress={() => setSheetId(item.id)}
        accessibilityRole="button"
        accessibilityHint="Long press for group options"
        accessibilityLabel={`${item.name}, ${memberCount} members, ${unreadCountItem} unread. ${previewText}`}
        style={({ pressed }) => [
          local.row,
          local.cardSides,
          first && local.cardTop,
          last && local.cardBottom,
          {
            backgroundColor: pressed ? p.pressed : p.card,
            borderColor: p.line,
          },
        ]}
      >
        <Avatar
          name={item.name}
          uri={item.avatar ?? null}
          tint={getAvatarTint(item.id)}
          size={50}
          online={onlineCount > 0}
        />
        <View style={local.copy}>
          <View style={local.line}>
            <SairaText
              style={[local.title, { color: p.text }]}
              numberOfLines={1}
            >
              {item.name}
            </SairaText>
            <SairaText
              style={[local.time, { color: unread ? p.primary : p.muted }]}
            >
              {timeLabel}
            </SairaText>
          </View>
          <View style={local.line}>
            {item.e2ee && (
              <Ionicons name="lock-closed" size={12} color={p.muted} />
            )}
            <SairaText
              numberOfLines={1}
              style={[
                local.preview,
                {
                  color: isTyping ? p.primary : unread ? p.text : p.muted,
                  fontFamily: unread ? fonts.semiBold : fonts.regular,
                },
              ]}
            >
              {previewText}
            </SairaText>
            {unread && (
              <View style={[local.unreadBadge, { backgroundColor: p.primary }]}>
                <SairaText style={[local.unreadCount, { color: p.onPrimary }]}>
                  {unreadCountItem > 99 ? "99+" : unreadCountItem}
                </SairaText>
              </View>
            )}
          </View>
        </View>
        {!last && <View style={[local.divider, { backgroundColor: p.line }]} />}
      </Pressable>
    );
  };

  const listTitle =
    tab === "Archived"
      ? "Archived groups"
      : tab === "Unread"
        ? "Unread groups"
        : "All groups";

  const listHeader = (
    <View>
      <View style={local.filterWrap}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "All", label: "All" },
            {
              value: "Unread",
              label: unreadCount ? `Unread ${unreadCount}` : "Unread",
            },
            {
              value: "Archived",
              label: archivedGroups.length
                ? `Archived ${archivedGroups.length}`
                : "Archived",
            },
          ]}
        />
      </View>

      {error || offline ? (
        <View style={local.errorRow}>
          <Banner
            tone={error ? "danger" : "warn"}
            text={error || "You are offline. Showing saved groups."}
            sairaOnly
          />
          {error ? (
            <HeaderPill
              icon="refresh-outline"
              label="Retry"
              onPress={() => void refresh().catch(() => {})}
            />
          ) : null}
        </View>
      ) : null}

      {invites.length > 0 && !q ? (
        <Pressable
          onPress={openInvites}
          accessibilityRole="button"
          style={({ pressed }) => [
            local.inviteRow,
            {
              backgroundColor: alpha(p.primary, pressed ? 0.18 : 0.1),
              borderColor: alpha(p.primary, 0.25),
            },
          ]}
        >
          <Ionicons name="mail-unread-outline" size={20} color={p.primary} />
          <SairaText style={[local.inviteRowText, { color: p.text }]}>
            {invites.length} pending{" "}
            {invites.length === 1 ? "invitation" : "invitations"}
          </SairaText>
          <Ionicons name="chevron-forward" size={18} color={p.muted} />
        </Pressable>
      ) : null}

      {!q && tab === "All" && activeNowGroups.length > 0 ? (
        <>
          <View style={local.sectionHeader}>
            <SairaText style={[local.sectionTitle, { color: p.muted }]}>
              Active now
            </SairaText>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={local.activeGroups}
          >
            {activeNowGroups.map((g) => (
              <Pressable
                key={g.id}
                style={local.activeGroup}
                onPress={() => openGroup(g)}
                accessibilityRole="button"
                accessibilityLabel={g.name}
              >
                <Avatar
                  name={g.name}
                  uri={g.avatar ?? null}
                  tint={getAvatarTint(g.id)}
                  size={46}
                  online
                />
                <SairaText
                  style={[local.activeGroupLabel, { color: p.text }]}
                  numberOfLines={1}
                >
                  {g.name.split(" ")[0]}
                </SairaText>
              </Pressable>
            ))}
          </ScrollView>
        </>
      ) : null}

      <View style={local.sectionHeader}>
        <SairaText style={[local.sectionTitle, { color: p.muted }]}>
          {listTitle}
        </SairaText>
        <Pressable
          onPress={openInvites}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Group invitations"
        >
          <SairaText style={[local.link, { color: p.primary }]}>
            Invites
          </SairaText>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={[local.screen, { backgroundColor: p.bg }]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <SettingsHeader
        title="Groups"
        subtitle={
          totalUnread > 0
            ? `${totalUnread} unread ${totalUnread === 1 ? "message" : "messages"}`
            : "Your conversations"
        }
        query={query}
        onChangeQuery={setQuery}
        onBell={() => go("/notifications")}
        bellDot={unreadNotifications > 0}
        bellCount={unreadNotifications}
        searchPlaceholder="Search groups"
        searchAccessibilityLabel="Search groups"
        sairaOnly
      />

      <FlatList
        data={visibleGroups}
        keyExtractor={(g) => String(g.id)}
        renderItem={renderGroup}
        extraData={typingByGroup}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[listContentStyle, local.listBottomSpace]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh().catch(() => {})}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          <>
            <EmptyState
              icon={q ? "search" : "people-outline"}
              title={emptyTitle}
              subtitle={emptySub}
            />
            {!q && error ? (
              <View style={local.emptyAction}>
                <HeaderPill
                  icon="refresh-outline"
                  label="Retry"
                  onPress={() => void refresh().catch(() => {})}
                />
              </View>
            ) : null}
          </>
        }
      />

      <Pressable
        onPress={() => go("/new-group")}
        accessibilityRole="button"
        accessibilityLabel="Create group"
        style={({ pressed }) => [
          local.fab,
          {
            backgroundColor: p.primary,
            transform: [{ scale: pressed ? 0.95 : 1 }],
          },
        ]}
      >
        <Ionicons name="add" size={28} color={p.onPrimary} />
      </Pressable>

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
              label={
                sheetGroup.isArchived ? "Unarchive group" : "Archive group"
              }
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

      <BottomSheet visible={invitesOpen} onClose={() => setInvitesOpen(false)}>
        <SairaText style={[local.sheetTitle, { color: p.text }]}>
          Group Invitations ({invites.length})
        </SairaText>
        {loadingInvites && invites.length === 0 ? (
          <View style={local.sheetCenter}>
            {[0, 1, 2].map((key) => (
              <SettingsGroup compact key={key} style={local.inviteSkeletonCard}>
                <View style={local.inviteSkeletonTop}>
                  <SkeletonBone width={42} height={42} radius={RADIUS.full} />
                  <View style={{ flex: 1, gap: 7 }}>
                    <SkeletonBone width="58%" height={13} radius={5} />
                    <SkeletonBone width="76%" height={10} radius={4} />
                  </View>
                </View>
                <View style={local.inviteSkeletonButtons}>
                  <SkeletonBone
                    width="48%"
                    height={36}
                    radius={RADIUS.global}
                  />
                  <SkeletonBone
                    width="48%"
                    height={36}
                    radius={RADIUS.global}
                  />
                </View>
              </SettingsGroup>
            ))}
          </View>
        ) : invitesError && invites.length === 0 ? (
          <View style={local.sheetCenter}>
            <SairaText style={[local.inviteSub, { color: p.muted }]}>
              {invitesError}
            </SairaText>
            <PrimaryButton
              label="Retry"
              icon="refresh"
              onPress={() => void groupsStore.fetchInvites().catch(() => {})}
              style={{ marginTop: 10, height: 40 }}
            />
          </View>
        ) : invites.length === 0 ? (
          <View style={local.sheetCenter}>
            <Ionicons name="mail-open-outline" size={28} color={p.muted} />
            <SairaText style={[local.inviteEmpty, { color: p.muted }]}>
              You have no pending group invitations.
            </SairaText>
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 360 }}>
            {invites.map((inv) => {
              const busy = busyInviteId === inv.id;
              return (
                <View
                  key={inv.id}
                  style={[local.inviteCard, { borderBottomColor: p.line }]}
                >
                  <View style={local.inviteTopRow}>
                    <Avatar
                      name={inv.groupName}
                      uri={inv.groupAvatar ?? null}
                      tint={getAvatarTint(inv.groupId || inv.id)}
                      size={42}
                    />
                    <View style={{ flex: 1 }}>
                      <SairaText
                        style={[local.inviteName, { color: p.text }]}
                        numberOfLines={1}
                      >
                        {inv.groupName}
                      </SairaText>
                      <SairaText
                        style={[local.inviteSub, { color: p.muted }]}
                        numberOfLines={2}
                      >
                        Invited by {inv.inviter.fullName}
                        {inv.memberCount > 0
                          ? ` · ${inv.memberCount} members`
                          : ""}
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
                      style={[local.inviteBtn, { backgroundColor: p.pressed }]}
                    >
                      <SairaText
                        style={[local.declineBtnText, { color: p.muted }]}
                      >
                        Decline
                      </SairaText>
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
                      style={[local.inviteBtn, { backgroundColor: p.primary }]}
                    >
                      {busy ? (
                        <ActivityIndicator size="small" color={p.onPrimary} />
                      ) : (
                        <SairaText
                          style={[local.acceptBtnText, { color: p.onPrimary }]}
                        >
                          Accept
                        </SairaText>
                      )}
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}
      </BottomSheet>
    </View>
  );
}

const local = StyleSheet.create({
  screen: { flex: 1 },
  skeletonBody: { paddingTop: 16, gap: 8 },
  listBottomSpace: { paddingBottom: 90 },
  filterWrap: { marginTop: 16, marginHorizontal: 16 },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
    marginHorizontal: 16,
  },
  inviteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    marginTop: 12,
    marginHorizontal: 16,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  inviteRowText: { flex: 1, fontFamily: fonts.medium, fontSize: 13 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 22,
    marginBottom: 8,
    paddingHorizontal: 22,
  },
  sectionTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    includeFontPadding: false,
  },
  link: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  activeGroups: { gap: 14, paddingHorizontal: 22 },
  activeGroup: { alignItems: "center", gap: 5, width: 56 },
  activeGroupLabel: { fontFamily: fonts.medium, fontSize: 11, maxWidth: 56 },
  card: {
    marginHorizontal: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    overflow: "hidden",
  },
  cardSides: {
    marginHorizontal: 16,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  cardTop: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: RADIUS.global,
    borderTopRightRadius: RADIUS.global,
  },
  cardBottom: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: RADIUS.global,
    borderBottomRightRadius: RADIUS.global,
  },
  row: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    minHeight: 72,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  copy: { flex: 1, minWidth: 0, marginLeft: 12, gap: 3 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    includeFontPadding: false,
  },
  time: { fontFamily: fonts.regular, fontSize: 10, lineHeight: 14 },
  preview: { flex: 1, fontSize: 12, lineHeight: 17, includeFontPadding: false },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: RADIUS.full,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadCount: { fontFamily: fonts.semiBold, fontSize: 10 },
  divider: {
    position: "absolute",
    left: 76,
    right: 14,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  emptyAction: { alignItems: "flex-end", marginHorizontal: 16, marginTop: 8 },
  fab: {
    position: "absolute",
    right: 18,
    bottom: 14,
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    elevation: 6,
    shadowColor: "#000000",
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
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
    fontFamily: fonts.regular,
    fontSize: 13.5,
    textAlign: "center",
  },
  inviteCard: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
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
    fontFamily: fonts.regular,
    fontSize: 12,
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
  declineBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  acceptBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  inviteSkeletonCard: { marginBottom: 8, padding: 12, gap: 12 },
  inviteSkeletonTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  inviteSkeletonButtons: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
});
