import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { memo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { Avatar, fonts, secondaryFonts, usePalette } from "../ui";
import { useStoriesFeed } from "../../hooks/useStories";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";
import { alpha } from "../../theme/theme";
import { getFirstActiveStory } from "../../lib/stories/storiesStore";
import { ShimmerSweep, useReduceMotion } from "../motion";

function StoryMediaThumbnail({
  story,
  fallback,
}: {
  story: ReturnType<typeof getFirstActiveStory>;
  fallback: React.ReactNode;
}) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const uri =
    story?.mediaType === "image"
      ? story.mediaUrl
      : story?.mediaType === "video"
        ? story.thumbnailUrl || ""
        : "";
  if (story?.mediaType === "video" && (!uri || failedUri === uri)) {
    return (
      <View style={s.videoPlaceholder}>
        <Ionicons name="play" size={18} color="#FFFFFF" />
      </View>
    );
  }
  if (!uri || failedUri === uri) return <>{fallback}</>;
  return (
    <Image
      source={{ uri }}
      style={s.mediaThumbnail}
      contentFit="cover"
      transition={120}
      onError={() => setFailedUri(uri)}
    />
  );
}

export const StoryTray = memo(function StoryTray() {
  const p = usePalette();
  const reduceMotion = useReduceMotion();
  const {
    feed,
    myStories,
    loading,
    error,
    disabled,
    openCreator,
    openMyStories,
    openFeedViewer,
    openMyStoryViewer,
    refresh,
  } = useStoriesFeed();

  if (disabled) return null;

  const selfFeedIndex = feed.findIndex((g) => g.isSelf);
  const selfGroup = selfFeedIndex >= 0 ? feed[selfFeedIndex] : null;
  const hasOwnStories =
    myStories.length > 0 || Boolean(selfGroup?.stories.length);
  const myStoryCount = myStories.length || selfGroup?.stories.length || 0;
  const myFirstStory = getFirstActiveStory(
    myStories.length ? myStories : (selfGroup?.stories ?? []),
  );
  const otherEntries = feed
    .map((group, feedIndex) => ({ group, feedIndex }))
    .filter((entry) => !entry.group.isSelf);

  return (
    <View
      style={[
        s.container,
        {
          borderBottomColor: p.line,
          backgroundColor: p.bg,
        },
      ]}
    >
      <View style={s.headerRow}>
        <SairaText style={[s.heading, { color: p.muted }]}>Stories</SairaText>
        <View style={s.headerActions}>
          {hasOwnStories && (
            <Pressable
              onPress={openMyStories}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Manage your ${myStoryCount} active stories`}
              style={[s.managePill, { backgroundColor: alpha(p.primary, 0.1) }]}
            >
              <Ionicons name="albums-outline" size={12} color={p.primary} />
              <SairaText style={[s.manageText, { color: p.primary }]}>
                Your Stories ({myStoryCount})
              </SairaText>
            </Pressable>
          )}
          <Pressable
            onPress={openCreator}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Add new story"
            style={[s.managePill, { backgroundColor: alpha(p.primary, 0.1) }]}
          >
            <Ionicons name="add" size={13} color={p.primary} />
            <SairaText style={[s.manageText, { color: p.primary }]}>
              Add
            </SairaText>
          </Pressable>
        </View>
      </View>

      {loading && feed.length === 0 && myStories.length === 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.row}
        >
          {[0, 1, 2, 3, 4].map((idx) => (
            <View key={idx} style={s.item}>
              <View
                style={[
                  s.skeletonCircle,
                  { backgroundColor: alpha(p.muted, 0.16) },
                ]}
              >
                <ShimmerSweep reduce={reduceMotion} radius={RADIUS.global} />
              </View>
              <View
                style={[
                  s.skeletonLine,
                  { backgroundColor: alpha(p.muted, 0.14) },
                ]}
              >
                <ShimmerSweep reduce={reduceMotion} radius={RADIUS.full} />
              </View>
            </View>
          ))}
        </ScrollView>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.row}
        >
          {/* Self / My Story Tile */}
          <View style={s.item}>
            <Pressable
              onPress={() =>
                hasOwnStories ? openMyStoryViewer() : openCreator()
              }
              onLongPress={() => {
                if (hasOwnStories) openMyStories();
                else openCreator();
              }}
              accessibilityRole="button"
              accessibilityLabel={
                hasOwnStories
                  ? "View your story. Long press to manage."
                  : "Create your story"
              }
              style={s.ringWrap}
            >
              {hasOwnStories ? (
                <LinearGradient
                  colors={[p.primary, alpha(p.primary, 0.65)]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={s.gradientRing}
                >
                  <View style={[s.ringInner, { backgroundColor: p.bg }]}>
                    <StoryMediaThumbnail
                      story={myFirstStory}
                      fallback={
                        <Avatar
                          name={selfGroup?.user.fullName || "You"}
                          uri={selfGroup?.user.avatar ?? null}
                          tint={getAvatarTint(selfGroup?.user._id || "me")}
                          size={38}
                        />
                      }
                    />
                  </View>
                </LinearGradient>
              ) : (
                <View
                  style={[
                    s.addRing,
                    {
                      borderColor: alpha(p.primary, 0.38),
                      backgroundColor: alpha(p.primary, 0.08),
                    },
                  ]}
                >
                  <Ionicons name="add" size={24} color={p.primary} />
                </View>
              )}
              {hasOwnStories && (
                <Pressable
                  onPress={openCreator}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Add another story"
                  style={[
                    s.plusBadge,
                    {
                      backgroundColor: p.primary,
                      borderColor: p.bg,
                    },
                  ]}
                >
                  <Ionicons name="add" size={12} color="#FFFFFF" />
                </Pressable>
              )}
            </Pressable>
            <SairaText style={[s.label, { color: p.text }]} numberOfLines={1}>
              {hasOwnStories ? "Your Story" : "Add Story"}
            </SairaText>
          </View>

          {/* Contacts / Feed Stories */}
          {otherEntries.map(({ group, feedIndex }) => {
            const displayName =
              group.user.fullName || group.user.username || "User";
            const firstWord = displayName.split(" ")[0];
            return (
              <View key={group.user._id || feedIndex} style={s.item}>
                <Pressable
                  onPress={() => openFeedViewer(feedIndex, 0)}
                  accessibilityRole="button"
                  accessibilityLabel={`${displayName}, ${group.stories.length} ${group.stories.length === 1 ? "story" : "stories"}${group.hasUnseen ? ", unseen" : ""}`}
                  style={s.ringWrap}
                >
                  {group.hasUnseen ? (
                    <LinearGradient
                      colors={[p.primary, "#ec4899", "#f59e0b"]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={s.gradientRing}
                    >
                      <View style={[s.ringInner, { backgroundColor: p.bg }]}>
                        <StoryMediaThumbnail
                          story={getFirstActiveStory(group.stories)}
                          fallback={
                            <Avatar
                              name={displayName}
                              uri={group.user.avatar ?? null}
                              tint={getAvatarTint(group.user._id)}
                              size={38}
                            />
                          }
                        />
                      </View>
                    </LinearGradient>
                  ) : (
                    <View
                      style={[
                        s.seenRing,
                        { borderColor: alpha(p.muted, 0.35) },
                      ]}
                    >
                      <View style={[s.ringInner, { backgroundColor: p.bg }]}>
                        <StoryMediaThumbnail
                          story={getFirstActiveStory(group.stories)}
                          fallback={
                            <Avatar
                              name={displayName}
                              uri={group.user.avatar ?? null}
                              tint={getAvatarTint(group.user._id)}
                              size={38}
                            />
                          }
                        />
                      </View>
                    </View>
                  )}
                  {group.stories.length > 1 && (
                    <View
                      style={[
                        s.countBadge,
                        {
                          backgroundColor: group.hasUnseen
                            ? p.primary
                            : p.surface,
                          borderColor: p.bg,
                        },
                      ]}
                    >
                      <SairaText
                        style={[
                          s.countBadgeText,
                          { color: group.hasUnseen ? "#FFFFFF" : p.text2 },
                        ]}
                      >
                        {group.stories.length}
                      </SairaText>
                    </View>
                  )}
                </Pressable>
                <SairaText
                  style={[
                    s.label,
                    {
                      color: group.hasUnseen ? p.text : p.muted,
                      fontFamily: group.hasUnseen
                        ? fonts.semiBold
                        : secondaryFonts.regular,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {firstWord}
                </SairaText>
              </View>
            );
          })}
        </ScrollView>
      )}
      {!!error && (
        <View style={s.errorRow}>
          <SairaText
            style={[s.errorText, { color: p.muted }]}
            numberOfLines={1}
          >
            Couldn’t load stories
          </SairaText>
          <Pressable
            onPress={() => void refresh().catch(() => {})}
            accessibilityRole="button"
            accessibilityLabel="Retry loading stories"
            hitSlop={8}
          >
            <SairaText style={[s.errorAction, { color: p.primary }]}>
              Retry
            </SairaText>
          </Pressable>
        </View>
      )}
    </View>
  );
});

const s = StyleSheet.create({
  mediaThumbnail: { width: 38, height: 38, borderRadius: RADIUS.full },
  videoPlaceholder: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#475569",
  },
  container: {
    paddingTop: 6,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    marginBottom: 5,
  },
  heading: {
    fontFamily: fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.9,
    textTransform: "uppercase",
    includeFontPadding: false,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  managePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  manageText: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  row: {
    paddingHorizontal: 14,
    gap: 12,
    alignItems: "center",
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingTop: 7,
  },
  errorText: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
  },
  errorAction: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
  },
  item: {
    width: 54,
    alignItems: "center",
    gap: 5,
  },
  ringWrap: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  gradientRing: {
    width: 46,
    height: 46,
    borderRadius: RADIUS.global,
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  seenRing: {
    width: 46,
    height: 46,
    borderRadius: RADIUS.global,
    borderWidth: 2,
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  ringInner: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  addRing: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  plusBadge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 20,
    height: 20,
    borderRadius: RADIUS.global,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  countBadge: {
    position: "absolute",
    right: -2,
    bottom: 0,
    minWidth: 18,
    height: 18,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  countBadgeText: {
    fontFamily: fonts.bold,
    fontSize: 9.5,
    includeFontPadding: false,
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    textAlign: "center",
    includeFontPadding: false,
  },
  skeletonCircle: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.global,
  },
  skeletonLine: {
    width: 44,
    height: 10,
    borderRadius: RADIUS.full,
  },
});
