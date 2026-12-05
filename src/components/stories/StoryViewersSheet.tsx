import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  Avatar,
  BottomSheet,
  PrimaryButton,
  SearchBar,
  Text,
  fonts,
  secondaryFonts,
  usePalette,
} from "../ui";
import { useStoriesStore } from "../../hooks/useStories";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";
import { formatStoryTimeAgo, storiesStore } from "../../lib/stories/storiesStore";
import { alpha } from "../../theme/theme";

export function StoryViewersSheet() {
  const p = usePalette();
  const s = useStoriesStore();
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return s.viewersList;
    return s.viewersList.filter(
      (v) =>
        v.user.fullName.toLowerCase().includes(q) ||
        (v.user.username || "").toLowerCase().includes(q),
    );
  }, [s.viewersList, query]);

  const totalCount =
    s.viewersTotalCount ||
    s.storyForViewers?.viewCount ||
    s.viewersList.length;

  return (
    <BottomSheet
      visible={s.viewersOpen}
      onClose={() => {
        setQuery("");
        storiesStore.closeViewersSheet();
      }}
    >
      <View style={st.header}>
        <View style={[st.iconTile, { backgroundColor: alpha(p.primary, 0.12) }]}>
          <Ionicons name="eye-outline" size={18} color={p.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <SairaText style={[st.title, { color: p.text }]}>
            Story Viewers ({totalCount})
          </SairaText>
          <SairaText style={[st.subtitle, { color: p.muted }]}>
            Visible only to you as story owner
          </SairaText>
        </View>
      </View>

      {s.viewersList.length > 5 && !s.viewersError && (
        <View style={{ marginBottom: 10 }}>
          <SearchBar
            value={query}
            onChangeText={setQuery}
            placeholder="Search viewers"
            label="Search story viewers"
          />
        </View>
      )}

      {s.loadingViewers ? (
        <View style={st.center}>
          <ActivityIndicator color={p.primary} />
        </View>
      ) : s.viewersError ? (
        <View style={st.center}>
          <Ionicons name="alert-circle-outline" size={26} color={p.danger} />
          <SairaText style={[st.emptyText, { color: p.text2 }]}>
            {s.viewersError}
          </SairaText>
          {s.storyForViewers && (
            <PrimaryButton
              label="Retry"
              icon="refresh"
              onPress={() => {
                if (s.storyForViewers) {
                  void storiesStore.fetchStoryViewers(s.storyForViewers, 1).catch(() => {});
                }
              }}
              style={{ marginTop: 8, height: 40 }}
            />
          )}
        </View>
      ) : filtered.length === 0 ? (
        <View style={st.center}>
          <Ionicons name="eye-off-outline" size={26} color={p.muted} />
          <SairaText style={[st.emptyText, { color: p.muted }]}>
            {query.trim()
              ? "No viewers match your search."
              : "No one has viewed this story yet."}
          </SairaText>
        </View>
      ) : (
        <ScrollView style={{ maxHeight: 340 }}>
          {filtered.map((entry, idx) => (
            <View
              key={entry.user._id || idx}
              style={[
                st.row,
                idx > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: p.line,
                },
              ]}
            >
              <Avatar
                name={entry.user.fullName}
                uri={entry.user.avatar ?? null}
                tint={getAvatarTint(entry.user._id)}
                size={38}
              />
              <View style={{ flex: 1 }}>
                <SairaText style={[st.name, { color: p.text }]} numberOfLines={1}>
                  {entry.user.fullName}
                </SairaText>
                <SairaText style={[st.time, { color: p.muted }]} numberOfLines={1}>
                  {entry.user.username ? `@${entry.user.username} · ` : ""}
                  {formatStoryTimeAgo(entry.viewedAt)}
                </SairaText>
              </View>
              {!!entry.reaction && (
                <View
                  style={[
                    st.reactionPill,
                    { backgroundColor: alpha(p.primary, 0.12) },
                  ]}
                >
                  <SairaText style={st.reactionEmoji}>{entry.reaction}</SairaText>
                </View>
              )}
            </View>
          ))}

          {s.viewersHasMore && (
            <Pressable
              disabled={s.loadingMoreViewers}
              onPress={() => void storiesStore.loadMoreViewers().catch(() => {})}
              style={[
                st.loadMoreBtn,
                { borderColor: p.line, backgroundColor: p.surface },
              ]}
            >
              {s.loadingMoreViewers ? (
                <ActivityIndicator size="small" color={p.primary} />
              ) : (
                <SairaText style={[st.loadMoreText, { color: p.primary }]}>
                  Load more viewers
                </SairaText>
              )}
            </Pressable>
          )}
        </ScrollView>
      )}
    </BottomSheet>
  );
}

const st = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 16.5,
  },
  subtitle: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 24,
    gap: 8,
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
  name: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  time: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
  },
  reactionPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  reactionEmoji: {
    fontSize: 16,
  },
  loadMoreBtn: {
    alignSelf: "center",
    marginVertical: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  loadMoreText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
  },
});
