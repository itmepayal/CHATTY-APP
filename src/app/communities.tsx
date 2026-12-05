import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { useCallback, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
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
  Field,
  FieldLabel,
  HeaderButton,
  IconName,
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
  TabPills,
  Text,
  Tint,
  colors,
  fonts,
  listContentStyle,
  radius,
  TEXT,
  SURFACE,
  secondaryFonts,
} from "../components/ui";

type CommunityType = "public" | "private" | "invite_only";

interface Channel {
  id: string;
  name: string;
  type: "text" | "announcement" | "voice" | "video";
  topic?: string;
  unreadCount?: number;
}

interface Community {
  id: string;
  name: string;
  slug: string;
  description: string;
  type: CommunityType;
  membersCount: number;
  channelsCount: number;
  tint: Tint;
  avatarIcon: IconName;
  joined: boolean;
  role?: "owner" | "admin" | "moderator" | "member";
  channels: Channel[];
}

const SAMPLE_COMMUNITIES: Community[] = [
  {
    id: "comm_1",
    name: "Chatty Developers",
    slug: "chatty-devs",
    description: "Official developer hub for Chatty platform engineers and architects.",
    type: "public",
    membersCount: 1420,
    channelsCount: 5,
    tint: ["#E0F2FE", "#0284C7"],
    avatarIcon: "code-working",
    joined: true,
    role: "owner",
    channels: [
      { id: "ch_1", name: "announcements", type: "announcement", unreadCount: 2 },
      { id: "ch_2", name: "general", type: "text", unreadCount: 5 },
      { id: "ch_3", name: "backend-architecture", type: "text" },
      { id: "ch_4", name: "frontend-talks", type: "text" },
      { id: "ch_5", name: "voice-lounge", type: "voice" },
    ],
  },
  {
    id: "comm_2",
    name: "Design & UX Guild",
    slug: "ux-guild",
    description: "Designers creating real-time UI/UX systems and design language tokens.",
    type: "public",
    membersCount: 840,
    channelsCount: 4,
    tint: ["#FCE7F3", "#DB2777"],
    avatarIcon: "color-palette",
    joined: true,
    role: "member",
    channels: [
      { id: "ch_6", name: "announcements", type: "announcement" },
      { id: "ch_7", name: "design-critiques", type: "text", unreadCount: 1 },
      { id: "ch_8", name: "mobile-prototypes", type: "text" },
    ],
  },
  {
    id: "comm_3",
    name: "Executive Architecture Board",
    slug: "exec-board",
    description: "Private strategy group for core architects and leadership.",
    type: "private",
    membersCount: 18,
    channelsCount: 3,
    tint: ["#FEF3C7", "#D97706"],
    avatarIcon: "shield-checkmark",
    joined: false,
    channels: [
      { id: "ch_9", name: "leadership-announcements", type: "announcement" },
      { id: "ch_10", name: "confidential-discussions", type: "text" },
    ],
  },
  {
    id: "comm_4",
    name: "Alpha Security Testers",
    slug: "security-alpha",
    description: "Invite-only community for cryptographic auditing and vulnerability triage.",
    type: "invite_only",
    membersCount: 42,
    channelsCount: 2,
    tint: ["#EDE9FE", "#7C3AED"],
    avatarIcon: "lock-closed",
    joined: false,
    channels: [
      { id: "ch_11", name: "security-bulletins", type: "announcement" },
      { id: "ch_12", name: "exploit-reports", type: "text" },
    ],
  },
];

export default function CommunitiesScreen() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<string>("My Communities");
  const [search, setSearch] = useState("");
  const [communities, setCommunities] = useState<Community[]>(SAMPLE_COMMUNITIES);
  const [expandedId, setExpandedId] = useState<string | null>("comm_1");

  // Bottom sheets
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [showRedeemSheet, setShowRedeemSheet] = useState(false);
  const [showJoinRequestSheet, setShowJoinRequestSheet] = useState<Community | null>(null);

  // Form states
  const [newCommName, setNewCommName] = useState("");
  const [newCommDesc, setNewCommDesc] = useState("");
  const [newCommType, setNewCommType] = useState<CommunityType>("public");
  const [inviteCode, setInviteCode] = useState("");
  const [joinNote, setJoinNote] = useState("");

  const toggleExpand = useCallback((id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);

  const filteredCommunities = useMemo(() => {
    return communities.filter((c) => {
      if (activeTab === "My Communities" && !c.joined) return false;
      if (activeTab === "Discover Public" && c.type !== "public") return false;

      if (!search.trim()) return true;
      const term = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(term) ||
        c.slug.toLowerCase().includes(term) ||
        c.description.toLowerCase().includes(term)
      );
    });
  }, [communities, activeTab, search]);

  const handleCreateCommunity = () => {
    if (!newCommName.trim()) {
      Alert.alert("Required", "Please provide a community name.");
      return;
    }

    const created: Community = {
      id: `comm_${Date.now()}`,
      name: newCommName.trim(),
      slug: newCommName.trim().toLowerCase().replace(/\s+/g, "-"),
      description: newCommDesc.trim() || "A new community on Chatty.",
      type: newCommType,
      membersCount: 1,
      channelsCount: 2,
      tint: ["#E0F2FE", "#0284C7"],
      avatarIcon: newCommType === "private" ? "lock-closed" : newCommType === "invite_only" ? "mail" : "globe",
      joined: true,
      role: "owner",
      channels: [
        { id: `ch_${Date.now()}_1`, name: "announcements", type: "announcement" },
        { id: `ch_${Date.now()}_2`, name: "general", type: "text" },
      ],
    };

    setCommunities((prev) => [created, ...prev]);
    setNewCommName("");
    setNewCommDesc("");
    setNewCommType("public");
    setShowCreateSheet(false);
    Alert.alert("Success", `Community "${created.name}" created!`);
  };

  const handleRedeemInvite = () => {
    if (!inviteCode.trim()) {
      Alert.alert("Required", "Please enter an invitation token or code.");
      return;
    }

    // Simulate redemption
    Alert.alert("Success", "Invitation verified! You have joined Alpha Security Testers.", [
      {
        text: "OK",
        onPress: () => {
          setCommunities((prev) =>
            prev.map((c) =>
              c.id === "comm_4"
                ? { ...c, joined: true, role: "member", membersCount: c.membersCount + 1 }
                : c
            )
          );
          setInviteCode("");
          setShowRedeemSheet(false);
          setActiveTab("My Communities");
          setExpandedId("comm_4");
        },
      },
    ]);
  };

  const handleJoinDirect = (comm: Community) => {
    setCommunities((prev) =>
      prev.map((c) =>
        c.id === comm.id
          ? { ...c, joined: true, role: "member", membersCount: c.membersCount + 1 }
          : c
      )
    );
    Alert.alert("Success", `Joined ${comm.name}!`);
  };

  const handleSendJoinRequest = () => {
    if (!showJoinRequestSheet) return;
    Alert.alert(
      "Request Submitted",
      `Your request to join "${showJoinRequestSheet.name}" has been sent to the administrators for approval.`
    );
    setShowJoinRequestSheet(null);
    setJoinNote("");
  };

  const getChannelIconName = (type: Channel["type"]): IconName => {
    switch (type) {
      case "announcement":
        return "megaphone-outline";
      case "voice":
        return "mic-outline";
      case "video":
        return "videocam-outline";
      default:
        return "chatbubble-ellipses-outline";
    }
  };

  return (
    <Screen>
      <ScreenTop
        title="Communities"
        subtitle={`${communities.filter((c) => c.joined).length} joined · WhatsApp-style`}
        scrolled={false}
        actions={
          <View style={styles.topActions}>
            <HeaderButton
              icon="ticket-outline"
              label="Redeem"
              onPress={() => setShowRedeemSheet(true)}
            />
            <HeaderButton
              icon="add-circle-outline"
              label="Create"
              onPress={() => setShowCreateSheet(true)}
            />
          </View>
        }
      />

      <View style={styles.content}>
        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder="Search communities and channels..."
          label="Search communities"
        />

        <View style={styles.tabPillsContainer}>
          <TabPills
            tabs={["My Communities", "Discover Public"]}
            active={activeTab}
            onChange={setActiveTab}
          />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {filteredCommunities.length === 0 ? (
            <EmptyState
              icon="globe-outline"
              title="No Communities Found"
              subtitle={
                activeTab === "My Communities"
                  ? "You haven't joined any communities yet. Discover public communities or enter an invite code."
                  : "No public communities match your search."
              }
            />
          ) : (
            filteredCommunities.map((community) => {
              const isExpanded = expandedId === community.id;

              return (
                <View key={community.id} style={styles.communityCard}>
                  {/* Community Header Row */}
                  <Pressable
                    onPress={() => toggleExpand(community.id)}
                    style={styles.cardHeader}
                  >
                    <Avatar
                      icon={community.avatarIcon}
                      tint={community.tint}
                      size={44}
                    />

                    <View style={styles.cardHeaderText}>
                      <View style={styles.titleRow}>
                        <SairaText style={styles.communityName} numberOfLines={1}>
                          {community.name}
                        </SairaText>

                        {/* Privacy Type Badge */}
                        <View
                          style={[
                            styles.typeBadge,
                            community.type === "public"
                              ? styles.badgePublic
                              : community.type === "private"
                              ? styles.badgePrivate
                              : styles.badgeInvite,
                          ]}
                        >
                          <SairaText style={styles.typeBadgeText}>
                            {community.type === "public"
                              ? "Public"
                              : community.type === "private"
                              ? "Private"
                              : "Invite Only"}
                          </SairaText>
                        </View>
                      </View>

                      <SairaText style={styles.communitySlug}>@{community.slug}</SairaText>

                      <SairaText style={styles.communityDesc} numberOfLines={2}>
                        {community.description}
                      </SairaText>

                      <View style={styles.metaRow}>
                        <SairaText style={styles.metaText}>
                          {community.membersCount} members · {community.channelsCount} channels
                        </SairaText>
                        {community.role && (
                          <SairaText style={styles.roleText}>
                            Role: {community.role}
                          </SairaText>
                        )}
                      </View>
                    </View>

                    <Ionicons
                      name={isExpanded ? "chevron-up" : "chevron-down"}
                      size={20}
                      color={MUTED}
                    />
                  </Pressable>

                  {/* Join / Request Button if not joined */}
                  {!community.joined && (
                    <View style={styles.joinActionRow}>
                      {community.type === "public" ? (
                        <Pressable
                          onPress={() => handleJoinDirect(community)}
                          style={styles.joinButton}
                        >
                          <Ionicons name="enter-outline" size={16} color="#fff" />
                          <SairaText style={styles.joinButtonText}>Join Community</SairaText>
                        </Pressable>
                      ) : community.type === "private" ? (
                        <Pressable
                          onPress={() => setShowJoinRequestSheet(community)}
                          style={styles.requestButton}
                        >
                          <Ionicons name="key-outline" size={16} color="#fff" />
                          <SairaText style={styles.joinButtonText}>Request to Join</SairaText>
                        </Pressable>
                      ) : (
                        <Pressable
                          onPress={() => setShowRedeemSheet(true)}
                          style={styles.inviteOnlyNotice}
                        >
                          <Ionicons name="lock-closed" size={14} color={MUTED} />
                          <SairaText style={styles.inviteNoticeText}>
                            Requires invitation token
                          </SairaText>
                        </Pressable>
                      )}
                    </View>
                  )}

                  {/* Expanded Channels List */}
                  {isExpanded && community.joined && (
                    <View style={styles.channelsContainer}>
                      <View style={styles.channelsHeader}>
                        <SairaText style={styles.channelsTitle}>Channels</SairaText>
                      </View>

                      {community.channels.map((chan) => (
                        <Pressable
                          key={chan.id}
                          onPress={() => {
                            Alert.alert(
                              `Channel #${chan.name}`,
                              `Opened channel #${chan.name} in ${community.name}`
                            );
                          }}
                          style={styles.channelRow}
                        >
                          <View style={styles.channelLeft}>
                            <Ionicons
                              name={getChannelIconName(chan.type)}
                              size={18}
                              color={chan.type === "announcement" ? "#F59E0B" : colors.primary}
                            />
                            <SairaText style={styles.channelName}>#{chan.name}</SairaText>
                            {chan.type === "announcement" && (
                              <View style={styles.announcementTag}>
                                <SairaText style={styles.announcementTagText}>Admin only</SairaText>
                              </View>
                            )}
                          </View>

                          {chan.unreadCount && chan.unreadCount > 0 ? (
                            <View style={styles.unreadBadge}>
                              <SairaText style={styles.unreadBadgeText}>
                                {chan.unreadCount}
                              </SairaText>
                            </View>
                          ) : (
                            <Ionicons
                              name="chevron-forward"
                              size={16}
                              color={MUTED}
                            />
                          )}
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      </View>

      {/* Floating Action Button: Quick Create */}
      <Fab
        icon="add"
        onPress={() => setShowCreateSheet(true)}
        label="Create Community"
      />

      {/* Create Community Sheet */}
      <BottomSheet
        visible={showCreateSheet}
        onClose={() => setShowCreateSheet(false)}
      >
        <FieldLabel>Community Name</FieldLabel>
        <Field
            placeholder="e.g. Mobile Engineering Team"
            value={newCommName}
            onChangeText={setNewCommName}
          />

        <FieldLabel>Description</FieldLabel>
        <Field
            placeholder="What is this community about?"
            value={newCommDesc}
            onChangeText={setNewCommDesc}
            multiline
          />

        <View style={styles.sheetSection}>
          <SairaText style={styles.sheetSectionLabel}>Community Privacy Type</SairaText>
          <View style={styles.typeOptionsRow}>
            {(["public", "private", "invite_only"] as CommunityType[]).map((t) => (
              <Pressable
                key={t}
                onPress={() => setNewCommType(t)}
                style={[
                  styles.typeOption,
                  newCommType === t && styles.typeOptionActive,
                ]}
              >
                <Ionicons
                  name={
                    t === "public"
                      ? "globe-outline"
                      : t === "private"
                      ? "shield-checkmark-outline"
                      : "mail-outline"
                  }
                  size={18}
                  color={newCommType === t ? colors.primary : MUTED}
                />
                <SairaText
                  style={[
                    styles.typeOptionText,
                    newCommType === t && styles.typeOptionTextActive,
                  ]}
                >
                  {t === "public" ? "Public" : t === "private" ? "Private" : "Invite"}
                </SairaText>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.sheetActions}>
          <PrimaryButton
            label="Create Community"
            onPress={handleCreateCommunity}
          />
        </View>
      </BottomSheet>

      {/* Redeem Invite Code Sheet */}
      <BottomSheet
        visible={showRedeemSheet}
        onClose={() => setShowRedeemSheet(false)}
      >
        <SairaText style={styles.sheetHelpText}>
          Enter a cryptographically secure single-use or multi-use invitation link code to join an invite-only community.
        </SairaText>

        <FieldLabel>Invitation Code</FieldLabel>
        <Field
            placeholder="e.g. inv_8f93a02b1c4e"
            value={inviteCode}
            onChangeText={setInviteCode}
            autoCapitalize="none"
          />

        <View style={styles.sheetActions}>
          <PrimaryButton label="Verify & Join" onPress={handleRedeemInvite} />
        </View>
      </BottomSheet>

      {/* Join Request Sheet (Private Communities) */}
      <BottomSheet
        visible={!!showJoinRequestSheet}
        onClose={() => setShowJoinRequestSheet(null)}
      >
        <SairaText style={styles.sheetHelpText}>
          "{showJoinRequestSheet?.name}" requires administrator approval before you can access channels.
        </SairaText>

        <FieldLabel>Note for Admins (Optional)</FieldLabel>
        <Field
            placeholder="Introduce yourself or mention who invited you..."
            value={joinNote}
            onChangeText={setJoinNote}
            multiline
          />

        <View style={styles.sheetActions}>
          <PrimaryButton
            label="Submit Join Request"
            onPress={handleSendJoinRequest}
          />
        </View>
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  tabPillsContainer: {
    marginVertical: 10,
  },
  scrollContent: {
    paddingBottom: 100,
    gap: 12,
  },
  communityCard: {
    backgroundColor: SURFACE,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    overflow: "hidden",
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    padding: 14,
    gap: 12,
  },
  cardHeaderText: {
    flex: 1,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  communityName: {
    fontSize: 16,
    fontFamily: fonts.semiBold,
    color: TEXT,
    flex: 1,
  },
  communitySlug: {
    fontSize: 11,
    color: MUTED,
    marginTop: 1,
    fontFamily: secondaryFonts.regular,
  },
  communityDesc: {
    fontSize: 13,
    color: "#4B5563",
    marginTop: 4,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  metaText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11,
    color: MUTED,
  },
  roleText: {
    fontSize: 11,
    color: colors.primary,
    fontFamily: fonts.medium,
    textTransform: "capitalize",
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.global,
  },
  badgePublic: {
    backgroundColor: "#DCFCE7",
  },
  badgePrivate: {
    backgroundColor: "#FEF3C7",
  },
  badgeInvite: {
    backgroundColor: "#F3E8FF",
  },
  typeBadgeText: {
    fontSize: 10,
    fontFamily: fonts.semiBold,
    color: "#374151",
  },
  joinActionRow: {
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  joinButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    paddingVertical: 8,
    borderRadius: radius.control,
    gap: 6,
  },
  requestButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#D97706",
    paddingVertical: 8,
    borderRadius: radius.control,
    gap: 6,
  },
  joinButtonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: fonts.semiBold,
  },
  inviteOnlyNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },
  inviteNoticeText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    color: MUTED,
  },
  channelsContainer: {
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
    backgroundColor: "#F9FAFB",
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  channelsHeader: {
    paddingVertical: 4,
  },
  channelsTitle: {
    fontSize: 11,
    fontFamily: fonts.semiBold,
    color: MUTED,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  channelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
  },
  channelLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  channelName: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: TEXT,
  },
  announcementTag: {
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: RADIUS.full,
  },
  announcementTagText: {
    fontSize: 9,
    color: "#B45309",
    fontFamily: fonts.medium,
  },
  unreadBadge: {
    backgroundColor: colors.primary,
    borderRadius: RADIUS.global,
    minWidth: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  unreadBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: fonts.bold,
  },
  sheetHelpText: {
    fontSize: 13,
    color: "#4B5563",
    marginBottom: 14,
    lineHeight: 18,
  },
  sheetSection: {
    marginVertical: 12,
  },
  sheetSectionLabel: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: TEXT,
    marginBottom: 8,
  },
  typeOptionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  typeOption: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    gap: 4,
  },
  typeOptionActive: {
    borderColor: colors.primary,
    backgroundColor: "#EFF6FF",
  },
  typeOptionText: {
    fontSize: 12,
    color: MUTED,
    fontFamily: fonts.medium,
  },
  typeOptionTextActive: {
    color: colors.primary,
    fontFamily: fonts.semiBold,
  },
  sheetActions: {
    marginTop: 16,
    marginBottom: 8,
  },
});
