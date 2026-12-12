import React, { memo, useCallback, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import {
  Avatar,
  EmptyState,
  fonts,
  listContentStyle,
  usePalette,
} from "../components/ui";
import { SairaText } from "../components/ui/SairaText";
import {
  Banner,
  HeaderPill,
  Segmented,
  useSettingsStyles,
} from "../components/settings/settings";
import { SettingsHeader } from "../components/settings/SettingHeader";
import {
  PrivacyHeaderSkeleton,
  SkeletonBone,
  SkeletonSectionTitle,
} from "../components/privacy/PrivacySkeletons";
import { useStoriesFeed, useStoriesStore } from "../hooks/useStories";
import type { StoryFeedGroup } from "../lib/api/stories.api";
import {
  formatStoryRemaining,
  formatStoryTimeAgo,
  getFirstActiveStory,
} from "../lib/stories/storiesStore";
import { useNotificationUnreadCount } from "../lib/notifications/notificationStore";
import { getAvatarTint } from "../lib/contacts/contactHelpers";
import { RADIUS } from "../theme/radius";
import { alpha } from "../theme/theme";

type StoryEntry = { group: StoryFeedGroup; feedIndex: number };
const TABS = ["All", "New", "Viewed"] as const;
type Tab = (typeof TABS)[number];

function StorySkeletonRow({ last = false }: { last?: boolean }) {
  const p = usePalette();
  return (
    <View style={styles.row} accessibilityLabel="Loading story">
      <View style={styles.avatarRing}>
        <SkeletonBone width={52} height={52} radius={RADIUS.full} />
      </View>
      <View style={styles.copy}>
        <SkeletonBone width="55%" height={14} radius={5} />
        <SkeletonBone width="75%" height={11} radius={4} />
      </View>
      {!last && <View style={[styles.divider, { backgroundColor: p.line }]} />}
    </View>
  );
}

function SkeletonCard({ count }: { count: number }) {
  const p = usePalette();
  return (
    <View
      style={[styles.card, { backgroundColor: p.card, borderColor: p.line }]}
    >
      {Array.from({ length: count }, (_, i) => (
        <StorySkeletonRow key={i} last={i === count - 1} />
      ))}
    </View>
  );
}

function StoryScreenSkeleton() {
  const p = usePalette();
  const s = useSettingsStyles();
  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <PrivacyHeaderSkeleton
        titleWidth={70}
        subtitleWidth={120}
        accessibilityLabel="Loading stories"
      />
      <View style={styles.skeletonBody}>
        <SkeletonSectionTitle width={72} />
        <SkeletonCard count={1} />
        <View style={styles.skeletonGap} />
        <SkeletonSectionTitle width={120} />
        <SkeletonCard count={4} />
      </View>
    </SafeAreaView>
  );
}

function StoryAvatar({
  name,
  uri,
  tintKey,
  unseen,
  showAdd = false,
}: {
  name: string;
  uri: string | null;
  tintKey: string;
  unseen: boolean;
  showAdd?: boolean;
}) {
  const p = usePalette();
  const avatar = (
    <Avatar
      name={name}
      uri={uri}
      tint={getAvatarTint(tintKey)}
      size={46}
      sairaOnly
    />
  );
  return (
    <View style={styles.avatarRing}>
      {unseen ? (
        <LinearGradient
          colors={[p.primary, alpha(p.primary, 0.55)]}
          style={styles.ring}
        >
          <View style={[styles.ringInner, { backgroundColor: p.card }]}>
            {avatar}
          </View>
        </LinearGradient>
      ) : (
        <View
          style={[
            styles.ring,
            styles.viewedRing,
            { borderColor: showAdd ? "transparent" : alpha(p.muted, 0.35) },
          ]}
        >
          {avatar}
        </View>
      )}
      {showAdd && (
        <View
          style={[
            styles.addBadge,
            { backgroundColor: p.primary, borderColor: p.card },
          ]}
        >
          <Ionicons name="add" size={13} color={p.onPrimary} />
        </View>
      )}
    </View>
  );
}

const StoryRow = memo(function StoryRow({
  entry,
  first,
  last,
  onOpen,
}: {
  entry: StoryEntry;
  first: boolean;
  last: boolean;
  onOpen: (feedIndex: number, storyIndex: number) => void;
}) {
  const p = usePalette();
  const { group } = entry;
  const storyIndex = group.hasUnseen
    ? Math.max(
        0,
        group.stories.findIndex((story) => !story.hasViewed),
      )
    : 0;
  const story = group.stories[storyIndex] ?? getFirstActiveStory(group.stories);
  const latest = formatStoryTimeAgo(group.latestStoryAt ?? story?.createdAt);
  const name = group.user.fullName || group.user.username || "Chatty user";
  const count = group.stories.length;
  const meta = [latest, `${count} ${count === 1 ? "story" : "stories"}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <Pressable
      onPress={() => onOpen(entry.feedIndex, storyIndex)}
      accessibilityRole="button"
      accessibilityLabel={`${name}. ${meta}. ${group.hasUnseen ? "Unseen" : "Viewed"}`}
      style={({ pressed }) => [
        styles.row,
        styles.cardSides,
        first && styles.cardTop,
        last && styles.cardBottom,
        { backgroundColor: pressed ? p.pressed : p.card, borderColor: p.line },
      ]}
    >
      <StoryAvatar
        name={name}
        uri={group.user.avatar ?? null}
        tintKey={group.user._id}
        unseen={group.hasUnseen}
      />
      <View style={styles.copy}>
        <SairaText style={[styles.title, { color: p.text }]} numberOfLines={1}>
          {name}
        </SairaText>
        <SairaText
          style={[styles.subtitle, { color: p.muted }]}
          numberOfLines={1}
        >
          {meta}
        </SairaText>
      </View>
      {group.hasUnseen && (
        <View style={[styles.unseenDot, { backgroundColor: p.primary }]} />
      )}
      {!last && <View style={[styles.divider, { backgroundColor: p.line }]} />}
    </Pressable>
  );
});

export default function StoriesScreen() {
  const p = usePalette();
  const router = useRouter();
  const unreadNotifications = useNotificationUnreadCount();
  const stories = useStoriesStore();
  const {
    feed,
    myStories,
    loading,
    refreshing,
    loaded,
    disabled,
    error,
    refresh,
    openCreator,
    openFeedViewer,
    openMyStoryViewer,
  } = useStoriesFeed();
  const [tab, setTab] = useState<Tab>("All");
  const [query, setQuery] = useState("");

  const selfGroup = feed.find((group) => group.isSelf) ?? null;
  const myUser = myStories[0]?.userId;
  const owner =
    selfGroup?.user ?? (myUser && typeof myUser === "object" ? myUser : null);

  const others = useMemo(
    () =>
      feed
        .map((group, feedIndex) => ({ group, feedIndex }))
        .filter(({ group }) => !group.isSelf),
    [feed],
  );
  const entries = useMemo(() => {
    const cleanQ = query.trim().toLowerCase();
    return others.filter(({ group }) => {
      if (tab === "New" && !group.hasUnseen) return false;
      if (tab === "Viewed" && group.hasUnseen) return false;
      return (group.user.fullName || group.user.username || "")
        .toLowerCase()
        .includes(cleanQ);
    });
  }, [others, tab, query]);
  const newCount = others.filter(({ group }) => group.hasUnseen).length;

  const handleOpenStory = useCallback(
    (feedIndex: number, storyIndex: number) =>
      openFeedViewer(feedIndex, storyIndex),
    [openFeedViewer],
  );
  const handleRefresh = useCallback(() => {
    void refresh().catch(() => {});
  }, [refresh]);

  if (!disabled && !loaded && !stories.myLoaded && !error) {
    return <StoryScreenSkeleton />;
  }

  const ownCount = myStories.length;
  const firstOwnStory = getFirstActiveStory(myStories);
  const ownSubtitle = stories.creating
    ? `Uploading ${Math.round(stories.uploadProgress)}%`
    : firstOwnStory
      ? `${ownCount} active · ${firstOwnStory.privacy} · expires in ${formatStoryRemaining(firstOwnStory.expiresAt)}`
      : "Share a photo, video, or text update";

  const emptyTitle = disabled
    ? "Stories aren’t available"
    : error
      ? "Couldn’t load stories"
      : query
        ? `No results for “${query.trim()}”`
        : tab === "New"
          ? "No new stories"
          : tab === "Viewed"
            ? "No viewed stories"
            : "No recent stories";
  const emptySubtitle = disabled
    ? "Stories are currently disabled for this account."
    : error
      ? "Check your connection, then try again."
      : query
        ? "Check the spelling or try a different name."
        : tab === "New"
          ? "You're all caught up."
          : "Stories from your contacts will appear here.";

  const listHeader = (
    <View>
      <View style={styles.filterWrap}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={TABS.map((value) => ({
            value,
            label: value === "New" && newCount > 0 ? `New ${newCount}` : value,
          }))}
        />
      </View>

      {error && others.length > 0 ? (
        <View style={styles.errorRow}>
          <Banner
            tone="danger"
            text="Couldn’t refresh stories. Your saved stories are still available."
            sairaOnly
          />
          <HeaderPill
            icon="refresh-outline"
            label="Retry"
            onPress={handleRefresh}
          />
        </View>
      ) : null}

      {!disabled && !query && tab === "All" ? (
        <>
          <SairaText style={[styles.sectionTitle, { color: p.muted }]}>
            My story
          </SairaText>
          {!stories.myLoaded && stories.loadingMy && ownCount === 0 ? (
            <SkeletonCard count={1} />
          ) : (
            <Pressable
              onPress={() => (ownCount ? openMyStoryViewer() : openCreator())}
              accessibilityRole="button"
              accessibilityLabel={
                ownCount ? "View my active stories" : "Add a story"
              }
              style={({ pressed }) => [
                styles.card,
                styles.row,
                {
                  backgroundColor: pressed ? p.pressed : p.card,
                  borderColor: p.line,
                },
              ]}
            >
              <StoryAvatar
                name={owner?.fullName || "You"}
                uri={owner?.avatar ?? null}
                tintKey={owner?._id || "me"}
                unseen={ownCount > 0}
                showAdd={ownCount === 0}
              />
              <View style={styles.copy}>
                <SairaText style={[styles.title, { color: p.text }]}>
                  My Story
                </SairaText>
                <SairaText
                  style={[styles.subtitle, { color: p.muted }]}
                  numberOfLines={2}
                >
                  {ownSubtitle}
                </SairaText>
                {stories.creating ? (
                  <View
                    style={[
                      styles.progressTrack,
                      { backgroundColor: alpha(p.primary, 0.14) },
                    ]}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.max(4, stories.uploadProgress)}%`,
                          backgroundColor: p.primary,
                        },
                      ]}
                    />
                  </View>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={18} color={p.muted} />
            </Pressable>
          )}
        </>
      ) : null}

      {!disabled && entries.length > 0 ? (
        <SairaText style={[styles.sectionTitle, { color: p.muted }]}>
          Recent stories
        </SairaText>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: p.bg }]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <SettingsHeader
        title="Stories"
        subtitle={
          newCount > 0
            ? `${newCount} new ${newCount === 1 ? "update" : "updates"}`
            : "Recent updates"
        }
        query={query}
        onChangeQuery={setQuery}
        onBell={() => router.push("/notifications" as never)}
        bellDot={unreadNotifications > 0}
        bellCount={unreadNotifications}
        searchPlaceholder="Search stories"
        searchAccessibilityLabel="Search stories"
        sairaOnly
      />
      <FlatList
        data={disabled ? [] : entries}
        keyExtractor={(item) => item.group.user._id || String(item.feedIndex)}
        renderItem={({ item, index }) => (
          <StoryRow
            entry={item}
            first={index === 0}
            last={index === entries.length - 1}
            onOpen={handleOpenStory}
          />
        )}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          loading && others.length === 0 ? (
            <View style={styles.loadingWrap}>
              <SkeletonCard count={4} />
            </View>
          ) : (
            <>
              <EmptyState
                icon={query ? "search" : "albums-outline"}
                title={emptyTitle}
                subtitle={emptySubtitle}
              />
              {error && !disabled ? (
                <View style={styles.emptyAction}>
                  <HeaderPill
                    icon="refresh-outline"
                    label="Try again"
                    onPress={handleRefresh}
                  />
                </View>
              ) : null}
            </>
          )
        }
        contentContainerStyle={[listContentStyle, styles.listBottomSpace]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        windowSize={7}
      />
      {!disabled && (
        <Pressable
          onPress={openCreator}
          accessibilityRole="button"
          accessibilityLabel="Add story"
          style={({ pressed }) => [
            styles.fab,
            {
              backgroundColor: p.primary,
              transform: [{ scale: pressed ? 0.95 : 1 }],
            },
          ]}
        >
          <Ionicons name="camera" size={25} color={p.onPrimary} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  listBottomSpace: { paddingBottom: 90 },
  filterWrap: { marginTop: 16, marginHorizontal: 16 },
  sectionTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginTop: 22,
    marginBottom: 8,
    paddingHorizontal: 22,
    includeFontPadding: false,
  },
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
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  copy: { flex: 1, minWidth: 0, marginLeft: 12, marginRight: 8, gap: 2 },
  title: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: false,
  },
  divider: {
    position: "absolute",
    left: 78,
    right: 14,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  avatarRing: { width: 52, height: 52 },
  ring: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  viewedRing: { borderWidth: 2 },
  ringInner: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  addBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  unseenDot: { width: 8, height: 8, borderRadius: RADIUS.full },
  progressTrack: {
    height: 4,
    overflow: "hidden",
    borderRadius: RADIUS.full,
    marginTop: 6,
  },
  progressFill: { height: "100%", borderRadius: RADIUS.full },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
    marginHorizontal: 16,
  },
  loadingWrap: { marginTop: 22 },
  emptyAction: { alignItems: "flex-end", marginHorizontal: 16, marginTop: 8 },
  skeletonBody: { paddingTop: 16 },
  skeletonGap: { height: 20 },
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
});
