import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import {
  BottomSheet,
  PrimaryButton,
  fonts,
  secondaryFonts,
  usePalette,
} from "../ui";
import { useStoriesStore } from "../../hooks/useStories";
import { useToast } from "../../hooks/useToast";
import type { StoryItem } from "../../lib/api/stories.api";
import {
  formatStoryRemaining,
  storiesStore,
} from "../../lib/stories/storiesStore";
import { alpha } from "../../theme/theme";
import { resolveGradientColors } from "./storyStyles";
import { SkeletonBone } from "../privacy/PrivacySkeletons";

function StoryMediaThumbnail({ uri }: { uri: string }) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  return (
    <View style={[st.thumb, { overflow: "hidden", backgroundColor: "transparent" }]}>
      {loading || failed ? <SkeletonBone width="100%" height={52} radius={RADIUS.global} /> : null}
      {!failed ? (
        <Image
          source={{ uri }}
          style={[st.thumb, StyleSheet.absoluteFill]}
          contentFit="cover"
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onError={() => { setFailed(true); setLoading(false); }}
        />
      ) : null}
    </View>
  );
}

export function MyStoriesSheet() {
  const p = usePalette();
  const s = useStoriesStore();
  const toast = useToast();

  const confirmDelete = (story: StoryItem) => {
    Alert.alert(
      "Delete story?",
      "This story will be permanently removed for everyone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void storiesStore
              .deleteStory(story._id)
              .then(() => toast.success("Story deleted"))
              .catch((err: any) =>
                toast.error(err?.message || "Failed to delete story"),
              );
          },
        },
      ],
    );
  };

  return (
    <BottomSheet
      visible={s.myStoriesOpen}
      onClose={() => storiesStore.setMyStoriesOpen(false)}
    >
      <View style={st.header}>
        <SairaText style={[st.title, { color: p.text }]}>
          My Active Stories ({s.myStories.length})
        </SairaText>
        <Pressable
          onPress={() => {
            storiesStore.setMyStoriesOpen(false);
            storiesStore.setCreatorOpen(true);
          }}
          style={[st.addPill, { backgroundColor: alpha(p.primary, 0.14) }]}
        >
          <Ionicons name="add" size={14} color={p.primary} />
          <SairaText style={[st.addPillText, { color: p.primary }]}>New Story</SairaText>
        </Pressable>
      </View>

      {s.loadingMy && s.myStories.length === 0 ? (
        <View style={st.loadingList} accessibilityLabel="Loading your stories" accessibilityState={{ busy: true }}>
          {[0, 1, 2].map((key) => (
            <View key={key} style={[st.row, key > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.line }]}>
              <View style={st.thumbWrap}><SkeletonBone width={52} height={52} radius={RADIUS.global} /></View>
              <View style={st.loadingCopy}><SkeletonBone width="72%" height={13} radius={5} /><SkeletonBone width="88%" height={11} radius={4} /></View>
              <SkeletonBone width={58} height={30} radius={RADIUS.global} />
            </View>
          ))}
        </View>
      ) : s.myStories.length === 0 ? (
        <View style={st.center}>
          <Ionicons name="images-outline" size={28} color={p.muted} />
          <SairaText style={[st.emptyText, { color: p.muted }]}>
            You have no active stories in the last 24 hours.
          </SairaText>
          <PrimaryButton
            label="Create a Story"
            icon="add"
            onPress={() => {
              storiesStore.setMyStoriesOpen(false);
              storiesStore.setCreatorOpen(true);
            }}
            style={{ marginTop: 10, height: 42 }}
          />
        </View>
      ) : (
        <ScrollView style={{ maxHeight: 380 }}>
          {s.myStories.map((story, idx) => {
            const deleting = s.deletingIds.includes(story._id);
            const reactionEntries = Object.entries(story.reactionCounts || {}).filter(
              ([, c]) => c > 0,
            );
            const viewersCount = story.uniqueViewers ?? story.viewCount ?? 0;

            return (
              <View
                key={story._id}
                style={[
                  st.row,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: p.line,
                  },
                ]}
              >
                <Pressable
                  onPress={() => storiesStore.openMyStoryViewer(story._id)}
                  accessibilityRole="button"
                  accessibilityLabel="View my story"
                  style={st.thumbWrap}
                >
                  {story.mediaType === "image" && story.mediaUrl ? (
                    <StoryMediaThumbnail uri={story.mediaUrl} />
                  ) : story.mediaType === "video" ? (
                    <View
                      style={[
                        st.thumb,
                        {
                          backgroundColor: alpha(p.primary, 0.14),
                          alignItems: "center",
                          justifyContent: "center",
                          overflow: "hidden",
                        },
                      ]}
                    >
                      {story.thumbnailUrl ? (
                        <StoryMediaThumbnail uri={story.thumbnailUrl} />
                      ) : null}
                      <View
                        style={{
                          position: "absolute",
                          width: 24,
                          height: 24,
                          borderRadius: RADIUS.global,
                          backgroundColor: "rgba(0,0,0,0.58)",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Ionicons name="play" size={13} color="#FFFFFF" />
                      </View>
                    </View>
                  ) : (
                    <LinearGradient
                      colors={resolveGradientColors(story.background)}
                      style={[st.thumb, { alignItems: "center", justifyContent: "center", padding: 4 }]}
                    >
                      <SairaText
                        style={[
                          st.thumbText,
                          { color: story.background?.textColor || "#FFFFFF" },
                        ]}
                        numberOfLines={3}
                      >
                        {story.textContent || "Text"}
                      </SairaText>
                    </LinearGradient>
                  )}
                </Pressable>

                <Pressable
                  onPress={() => storiesStore.openMyStoryViewer(story._id)}
                  style={{ flex: 1, gap: 3 }}
                >
                  <SairaText style={[st.rowTitle, { color: p.text }]} numberOfLines={1}>
                    {story.textContent ||
                      story.caption ||
                      (story.mediaType === "video" ? "Video story" : "Photo story")}
                  </SairaText>
                  <SairaText style={[st.rowMeta, { color: p.muted }]}>
                    Expires in{" "}
                    {story.remainingFormatted || formatStoryRemaining(story.expiresAt)}{" "}
                    · {story.privacy}
                  </SairaText>
                  {reactionEntries.length > 0 && (
                    <View style={st.reactRow}>
                      {reactionEntries.slice(0, 4).map(([emoji, count]) => (
                        <View
                          key={emoji}
                          style={[
                            st.reactPill,
                            { backgroundColor: alpha(p.primary, 0.1) },
                          ]}
                        >
                          <SairaText style={[st.reactPillText, { color: p.text }]}>
                            {emoji} {count}
                          </SairaText>
                        </View>
                      ))}
                    </View>
                  )}
                </Pressable>

                <View style={st.actions}>
                  <Pressable
                    onPress={() =>
                      void storiesStore.fetchStoryViewers(story, 1).catch(() => {})
                    }
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${viewersCount} viewers`}
                    style={[
                      st.actionBtn,
                      { backgroundColor: alpha(p.primary, 0.1) },
                    ]}
                  >
                    <Ionicons name="eye-outline" size={16} color={p.primary} />
                    <SairaText style={[st.actionCount, { color: p.primary }]}>
                      {viewersCount}
                    </SairaText>
                  </Pressable>
                  <Pressable
                    disabled={deleting}
                    onPress={() => confirmDelete(story)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Delete story"
                    style={[
                      st.actionBtn,
                      { backgroundColor: alpha(p.danger, 0.12) },
                    ]}
                  >
                    {deleting ? (
                      <ActivityIndicator size="small" color={p.danger} />
                    ) : (
                      <Ionicons name="trash-outline" size={16} color={p.danger} />
                    )}
                  </Pressable>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </BottomSheet>
  );
}

const st = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 16.5,
  },
  addPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  addPillText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  center: {
    alignItems: "center",
    paddingVertical: 24,
    gap: 8,
  },
  loadingList: {
    paddingHorizontal: 4,
  },
  loadingCopy: {
    flex: 1,
    gap: 7,
  },
  emptyText: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    textAlign: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
  },
  thumbWrap: {
    width: 50,
    height: 62,
    borderRadius: RADIUS.global,
    overflow: "hidden",
  },
  thumb: {
    width: "100%",
    height: "100%",
  },
  thumbText: {
    fontFamily: fonts.bold,
    fontSize: 8.5,
    textAlign: "center",
  },
  rowTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  rowMeta: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
  },
  reactRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    marginTop: 2,
  },
  reactPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  reactPillText: {
    fontFamily: secondaryFonts.medium,
    fontSize: 10.5,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: RADIUS.global,
  },
  actionCount: {
    fontFamily: fonts.bold,
    fontSize: 12,
  },
});
