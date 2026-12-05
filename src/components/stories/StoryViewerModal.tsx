import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import EmojiPicker from "../chat/EmojiPicker";
import { Avatar, Text, fonts, secondaryFonts, usePalette } from "../ui";
import { useStoriesStore } from "../../hooks/useStories";
import { useToast } from "../../hooks/useToast";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";
import {
  formatStoryRemaining,
  formatStoryTimeAgo,
  storiesStore,
} from "../../lib/stories/storiesStore";
import { alpha } from "../../theme/theme";
import { StoryOverlayStage } from "./StoryOverlayStage";
import { StoryVideoStage } from "./StoryVideoStage";
import {
  STORY_FONTS,
  STORY_QUICK_REACTIONS,
  STORY_TEXT_SIZES,
  resolveGradientColors,
} from "./storyStyles";

const TICK_MS = 50;
const REPLY_QUICK_EMOJIS = ["❤️", "😂", "🔥", "👏", "😍", "🙌", "✨", "🥳"] as const;

export function StoryViewerModal() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const s = useStoriesStore();

  const [progress, setProgress] = useState(0);
  const [replyText, setReplyText] = useState("");
  const [replyFocused, setReplyFocused] = useState(false);
  const [showReplyEmojiPicker, setShowReplyEmojiPicker] = useState(false);
  const [recentEmojis, setRecentEmojis] = useState<string[]>([
    ...STORY_QUICK_REACTIONS,
  ]);
  const [recentReactBadge, setRecentReactBadge] = useState<string | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [imageRetrySeq, setImageRetrySeq] = useState(0);
  const [videoError, setVideoError] = useState(false);
  const [isMuted, setIsMuted] = useState(Platform.OS === "web");
  const [appPaused, setAppPaused] = useState(false);

  const holdPauseRef = useRef(false);
  const progressRef = useRef(0);
  const advancingRef = useRef(false);
  const isMountedRef = useRef(true);
  const reactBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const replyInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

  const activeGroup = s.viewerGroups[s.activeUserIndex] ?? null;
  const activeStory = activeGroup?.stories[s.activeStoryIndex] ?? null;
  const storyOwnerId =
    typeof activeStory?.userId === "string"
      ? activeStory.userId
      : activeStory?.userId?._id ||
        activeStory?.userId?.id ||
        activeGroup?.user._id ||
        "";
  const isOwner = Boolean(
    activeGroup?.isSelf || (s.activeUserId && storyOwnerId === s.activeUserId),
  );

  const durationMs = useMemo(() => {
    if (!activeStory) return 7000;
    if (activeStory.mediaType === "video") {
      const secs =
        activeStory.duration && activeStory.duration > 0
          ? Math.min(Math.max(activeStory.duration, 5), 60)
          : 15;
      return secs * 1000;
    }
    const secs =
      activeStory.duration && activeStory.duration > 0
        ? Math.min(Math.max(activeStory.duration, 4), 15)
        : 7;
    return secs * 1000;
  }, [activeStory]);

  useEffect(() => {
    progressRef.current = 0;
    advancingRef.current = false;
    setProgress(0);
    setReplyText("");
    setReplyFocused(false);
    setShowReplyEmojiPicker(false);
    setRecentReactBadge(null);
    setImageError(false);
    setImageRetrySeq(0);
    setVideoError(false);

    if (reactBadgeTimerRef.current) {
      clearTimeout(reactBadgeTimerRef.current);
      reactBadgeTimerRef.current = null;
    }

    if (!s.viewerOpen || !activeStory) {
      setImageLoading(false);
      return;
    }

    setImageLoading(activeStory.mediaType === "image");

    if (!isOwner && activeStory._id) {
      void storiesStore.recordView(activeStory._id);
    }
  }, [s.viewerOpen, activeStory?._id, activeStory?.mediaType, isOwner]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (reactBadgeTimerRef.current) {
        clearTimeout(reactBadgeTimerRef.current);
        reactBadgeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!s.viewerOpen) {
      setAppPaused(false);
      return;
    }
    const sub = AppState.addEventListener("change", (next) => {
      setAppPaused(next !== "active");
    });
    return () => sub.remove();
  }, [s.viewerOpen]);

  const effectivePaused =
    !s.viewerOpen ||
    !activeStory ||
    s.isPaused ||
    s.viewersOpen ||
    replyFocused ||
    showReplyEmojiPicker ||
    appPaused ||
    (activeStory.mediaType === "image" && imageLoading && !imageError);

  const isVideoStory = activeStory?.mediaType === "video";

  const activeStoryId = activeStory?._id;
  const activeStoryExpiresAt = activeStory?.expiresAt;

  // Story progress timer for text & image stories (video syncs from player timeUpdate/playToEnd)
  useEffect(() => {
    if (effectivePaused || !activeStoryId || !activeStoryExpiresAt || isVideoStory) {
      return;
    }

    const timer = setInterval(() => {
      if (!isMountedRef.current) return;
      if (new Date(activeStoryExpiresAt).getTime() <= Date.now()) {
        storiesStore.purgeExpired();
        return;
      }
      const next = progressRef.current + TICK_MS / durationMs;
      if (next >= 1) {
        if (!advancingRef.current) {
          advancingRef.current = true;
          progressRef.current = 0;
          setProgress(0);
          storiesStore.nextStory();
        }
        return;
      }
      progressRef.current = next;
      setProgress(next);
    }, TICK_MS);

    return () => clearInterval(timer);
  }, [
    effectivePaused,
    activeStoryId,
    activeStoryExpiresAt,
    durationMs,
    isVideoStory,
  ]);

  const handleVideoProgress = useCallback((fraction: number) => {
    if (!isMountedRef.current) return;
    progressRef.current = fraction;
    setProgress(fraction);
  }, []);

  const handleVideoEnd = useCallback(() => {
    if (!isMountedRef.current || advancingRef.current) return;
    advancingRef.current = true;
    progressRef.current = 1;
    setProgress(1);
    storiesStore.nextStory();
  }, []);

  const handleVideoError = useCallback(() => {
    if (!isMountedRef.current) return;
    setVideoError(true);
  }, []);

  const handleVideoReady = useCallback(() => {
    if (!isMountedRef.current) return;
    setVideoError(false);
  }, []);

  const handleSkipNext = useCallback(() => {
    storiesStore.nextStory();
  }, []);

  const handleTapZone = useCallback((zone: "prev" | "next") => {
    if (holdPauseRef.current) return;
    if (showReplyEmojiPicker) {
      setShowReplyEmojiPicker(false);
      return;
    }
    if (replyFocused) {
      replyInputRef.current?.blur();
      setReplyFocused(false);
      return;
    }
    if (zone === "prev") {
      storiesStore.prevStory();
    } else {
      storiesStore.nextStory();
    }
  }, [replyFocused, showReplyEmojiPicker]);

  const handleOpenViewers = useCallback(() => {
    if (!activeStory) return;
    storiesStore.setPaused(true);
    void storiesStore.fetchStoryViewers(activeStory);
  }, [activeStory]);

  const handleDeleteCurrent = useCallback(() => {
    if (!activeStory) return;
    storiesStore.setPaused(true);
    Alert.alert(
      "Delete story?",
      "This story will be permanently removed for everyone.",
      [
        {
          text: "Cancel",
          style: "cancel",
          onPress: () => storiesStore.setPaused(false),
        },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void storiesStore
              .deleteStory(activeStory._id)
              .then(() => {
                toast.success("Story deleted");
                storiesStore.setPaused(false);
              })
              .catch((err: any) => {
                toast.error(err?.message || "Failed to delete story");
                storiesStore.setPaused(false);
              });
          },
        },
      ],
    );
  }, [activeStory, toast]);

  // Dedicated Quick Reaction action (calls POST /stories/:id/react)
  const handleReact = useCallback(
    async (emoji: string) => {
      if (!activeStory || s.reacting) return;
      setRecentReactBadge(emoji);
      if (reactBadgeTimerRef.current) clearTimeout(reactBadgeTimerRef.current);
      reactBadgeTimerRef.current = setTimeout(() => {
        setRecentReactBadge(null);
      }, 1100);
      setRecentEmojis((prev) =>
        [emoji, ...prev.filter((e) => e !== emoji)].slice(0, 12),
      );
      try {
        await storiesStore.reactToStory(activeStory._id, emoji);
        toast.success(`Reacted ${emoji}`);
      } catch (err: any) {
        toast.error(err?.message || "Failed to send reaction");
      }
    },
    [activeStory, s.reacting, toast],
  );

  // Reply Emoji insertion (ONLY inserts emoji into controlled replyText; does NOT react or send)
  const handleInsertReplyEmoji = useCallback((emoji: string) => {
    setReplyText((prev) => `${prev}${emoji}`);
    setRecentEmojis((prev) =>
      [emoji, ...prev.filter((e) => e !== emoji)].slice(0, 12),
    );
    requestAnimationFrame(() => {
      replyInputRef.current?.focus();
    });
  }, []);

  const handleBackspaceReplyEmoji = useCallback(() => {
    setReplyText((prev) => {
      const chars = Array.from(prev);
      chars.pop();
      return chars.join("");
    });
  }, []);

  const handleSendReply = useCallback(async () => {
    if (!activeStory || s.sendingReply) return;
    const clean = replyText.trim();
    if (!clean) return;
    try {
      await storiesStore.replyToStory(activeStory._id, clean, storyOwnerId);
      setReplyText("");
      setReplyFocused(false);
      setShowReplyEmojiPicker(false);
      replyInputRef.current?.blur();
      Keyboard.dismiss();
      toast.success("Reply sent in DM");
    } catch (err: any) {
      toast.error(err?.message || "Could not send story reply");
    }
  }, [activeStory, s.sendingReply, replyText, storyOwnerId, toast]);

  const reactionSummary = useMemo(() => {
    const counts = activeStory?.reactionCounts || {};
    return Object.entries(counts)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [activeStory?.reactionCounts]);

  if (!s.viewerOpen || !activeGroup || !activeStory) {
    return null;
  }

  const textSizeMetric = STORY_TEXT_SIZES[activeStory.textSize || "lg"];
  const textFontMetric =
    STORY_FONTS[activeStory.background?.font || "sans"] || STORY_FONTS.sans;
  const textColor = activeStory.background?.textColor || "#FFFFFF";
  const imageUri =
    imageRetrySeq > 0 && activeStory.mediaUrl
      ? `${activeStory.mediaUrl}${activeStory.mediaUrl.includes("?") ? "&" : "?"}_r=${imageRetrySeq}`
      : activeStory.mediaUrl;

  return (
    <Modal
      visible={s.viewerOpen}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={() => storiesStore.closeViewer()}
    >
      <KeyboardAvoidingView
        style={st.root}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        {/* Top Progress Bars + Author Header */}
        <LinearGradient
          colors={["rgba(5,7,11,0.82)", "rgba(5,7,11,0.34)", "transparent"]}
          style={[st.topOverlay, { paddingTop: insets.top + 8 }]}
          pointerEvents="box-none"
        >
          <View style={st.progressRow}>
            {activeGroup.stories.map((item, idx) => {
              const fillPct =
                idx < s.activeStoryIndex
                  ? 100
                  : idx === s.activeStoryIndex
                    ? Math.min(100, Math.round(progress * 100))
                    : 0;
              return (
                <View key={item._id} style={st.progressTrack}>
                  <View style={[st.progressFill, { width: `${fillPct}%` }]} />
                </View>
              );
            })}
          </View>

          <View style={st.headerRow}>
            <Avatar
              name={activeGroup.user.fullName}
              uri={activeGroup.user.avatar}
              tint={getAvatarTint(activeGroup.user._id)}
              size={38}
            />
            <View style={st.authorMeta}>
              <SairaText style={st.authorName} numberOfLines={1}>
                {isOwner ? "Your Story" : activeGroup.user.fullName}
              </SairaText>
              <SairaText style={st.authorTime}>
                {formatStoryTimeAgo(activeStory.createdAt)} ·{" "}
                {formatStoryRemaining(activeStory.expiresAt)}
                {isOwner ? ` · ${activeStory.privacy}` : ""}
              </SairaText>
            </View>

            {activeStory.mediaType === "video" && (
              <Pressable
                onPress={() => setIsMuted((m) => !m)}
                hitSlop={8}
                style={st.headerBtn}
                accessibilityRole="button"
                accessibilityLabel={isMuted ? "Unmute video" : "Mute video"}
              >
                <Ionicons
                  name={isMuted ? "volume-mute" : "volume-high"}
                  size={18}
                  color="#FFFFFF"
                />
              </Pressable>
            )}

            <Pressable
              onPress={() => storiesStore.setPaused(!s.isPaused)}
              hitSlop={8}
              style={st.headerBtn}
              accessibilityRole="button"
              accessibilityLabel={s.isPaused ? "Play story" : "Pause story"}
            >
              <Ionicons
                name={s.isPaused ? "play" : "pause"}
                size={18}
                color="#FFFFFF"
              />
            </Pressable>

            <Pressable
              onPress={() => storiesStore.closeViewer()}
              hitSlop={8}
              style={st.headerBtn}
              accessibilityRole="button"
              accessibilityLabel="Close story viewer"
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </Pressable>
          </View>
        </LinearGradient>

        {/* Main Story Media Canvas */}
        <View style={st.stage}>
          {activeStory.mediaType === "text" && (
            <LinearGradient
              colors={resolveGradientColors(activeStory.background)}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={st.textStage}
            >
              <SairaText
                style={[
                  textFontMetric.style,
                  {
                    color: textColor,
                    fontSize: textSizeMetric.fontSize,
                    lineHeight: textSizeMetric.lineHeight,
                    textAlign: activeStory.textAlignment || "center",
                  },
                ]}
              >
                {activeStory.textContent}
              </SairaText>
            </LinearGradient>
          )}

          {activeStory.mediaType === "image" && (
            <View style={st.mediaStage}>
              {imageLoading && !imageError && (
                <View style={st.centerLoader} pointerEvents="none">
                  <ActivityIndicator size="large" color="#FFFFFF" />
                </View>
              )}
              {imageError ? (
                <View style={st.mediaFallback}>
                  <Ionicons name="image-outline" size={44} color="#94A3B8" />
                  <SairaText style={st.mediaFallbackText}>
                    Unable to load story image
                  </SairaText>
                  <Pressable
                    onPress={() => {
                      setImageError(false);
                      setImageLoading(true);
                      setImageRetrySeq((n) => n + 1);
                    }}
                    style={[st.retryBtn, { backgroundColor: p.primary }]}
                  >
                    <Ionicons name="refresh" size={14} color={p.onPrimary} />
                    <SairaText style={[st.retryText, { color: p.onPrimary }]}>Retry</SairaText>
                  </Pressable>
                </View>
              ) : (
                <Image
                  source={{ uri: imageUri }}
                  style={st.fullMedia}
                  contentFit="contain"
                  onLoadEnd={() => setImageLoading(false)}
                  onError={() => {
                    setImageLoading(false);
                    setImageError(true);
                  }}
                />
              )}
            </View>
          )}

          {activeStory.mediaType === "video" && (
            <View style={st.mediaStage}>
              <StoryVideoStage
                key={`${activeStory._id}:${activeStory.mediaUrl}`}
                uri={activeStory.mediaUrl}
                thumbnailUrl={activeStory.thumbnailUrl}
                paused={effectivePaused}
                muted={isMuted}
                nativeControls={false}
                loop={false}
                autoPlay={true}
                contentFit="contain"
                onReady={handleVideoReady}
                onProgress={handleVideoProgress}
                onEnd={handleVideoEnd}
                onError={handleVideoError}
                onSkipNext={handleSkipNext}
              />
            </View>
          )}

          {/* Tap Left (35%) / Right (65%) + Hold-to-Pause stage navigation */}
          {!videoError && !imageError && (
            <View style={st.touchOverlay} pointerEvents="box-none">
              <Pressable
                style={st.leftTapZone}
                onPress={() => handleTapZone("prev")}
                onLongPress={() => {
                  holdPauseRef.current = true;
                  storiesStore.setPaused(true);
                }}
                onPressOut={() => {
                  if (holdPauseRef.current) {
                    holdPauseRef.current = false;
                    storiesStore.setPaused(false);
                  }
                }}
                accessibilityLabel="Previous story"
              />
              <Pressable
                style={st.rightTapZone}
                onPress={() => handleTapZone("next")}
                onLongPress={() => {
                  holdPauseRef.current = true;
                  storiesStore.setPaused(true);
                }}
                onPressOut={() => {
                  if (holdPauseRef.current) {
                    holdPauseRef.current = false;
                    storiesStore.setPaused(false);
                  }
                }}
                accessibilityLabel="Next story"
              />
            </View>
          )}

          {/* Overlays rendered with exact scaled, rotated, color & font parity */}
          <StoryOverlayStage
            overlays={activeStory.overlays || []}
            editable={false}
          />

          {/* Floating reaction feedback */}
          {recentReactBadge && (
            <View style={st.floatingReaction} pointerEvents="none">
              <View style={st.floatingReactionBadge}>
                <SairaText style={st.floatingReactionEmoji}>{recentReactBadge}</SairaText>
              </View>
            </View>
          )}
        </View>

        {/* Caption & Bottom Interaction Bar */}
        <LinearGradient
          colors={["transparent", "rgba(5,7,11,0.72)", "rgba(5,7,11,0.94)"]}
          style={[
            st.bottomOverlay,
            { paddingBottom: Math.max(insets.bottom, 12) },
          ]}
        >
          {Boolean(activeStory.caption) && (
            <View style={st.captionWrap}>
              <SairaText style={st.captionText}>{activeStory.caption}</SairaText>
            </View>
          )}

          {isOwner ? (
            <View style={st.ownerBar}>
              {reactionSummary.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={st.reactionSummaryRow}
                >
                  {reactionSummary.map(([emoji, count]) => (
                    <View key={emoji} style={st.reactionChip}>
                      <SairaText style={st.reactionChipText}>
                        {emoji} {count}
                      </SairaText>
                    </View>
                  ))}
                </ScrollView>
              )}

              <View style={st.ownerActions}>
                <Pressable
                  onPress={handleOpenViewers}
                  accessibilityRole="button"
                  accessibilityLabel="View story viewers"
                  style={st.ownerBtn}
                >
                  <Ionicons name="eye-outline" size={18} color="#FFFFFF" />
                  <SairaText style={st.ownerBtnText}>
                    {activeStory.uniqueViewers ?? activeStory.viewCount ?? 0} Viewers
                  </SairaText>
                </Pressable>

                <Pressable
                  onPress={handleDeleteCurrent}
                  accessibilityRole="button"
                  accessibilityLabel="Delete current story"
                  style={[
                    st.ownerBtn,
                    {
                      backgroundColor: alpha(p.danger, 0.24),
                      borderColor: alpha("#FCA5A5", 0.3),
                    },
                  ]}
                >
                  <Ionicons name="trash-outline" size={18} color="#FCA5A5" />
                  <SairaText style={[st.ownerBtnText, { color: "#FCA5A5" }]}>
                    Delete
                  </SairaText>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={st.viewerActionsWrap}>
              {/* 1. Dedicated Quick Reactions Strip (calls reactToStory only) */}
              <View style={st.reactSection}>
                <View style={st.reactLabelPill}>
                  <Ionicons name="sparkles" size={12} color="#FDE047" />
                  <SairaText style={st.reactLabelText}>React</SairaText>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="always"
                  contentContainerStyle={st.quickReactionsRow}
                >
                  {STORY_QUICK_REACTIONS.map((emoji) => (
                    <Pressable
                      key={emoji}
                      disabled={s.reacting}
                      onPress={() => void handleReact(emoji)}
                      accessibilityRole="button"
                      accessibilityLabel={`React with ${emoji}`}
                      style={({ pressed }) => [
                        st.quickEmojiBtn,
                        pressed && { transform: [{ scale: 1.14 }] },
                      ]}
                    >
                      <SairaText style={st.quickEmojiGlyph}>{emoji}</SairaText>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>

              {/* 2. Reply Emoji Picker Panel (ONLY inserts emojis into replyText) */}
              {showReplyEmojiPicker && (
                <View style={[st.emojiPanel, { backgroundColor: p.bg }]}>
                  <View style={st.replyEmojiShortcutsRow}>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="always"
                      contentContainerStyle={st.replyEmojiShortcutList}
                    >
                      {REPLY_QUICK_EMOJIS.map((em) => (
                        <Pressable
                          key={em}
                          onPress={() => handleInsertReplyEmoji(em)}
                          accessibilityRole="button"
                          accessibilityLabel={`Insert ${em} into reply`}
                          style={st.replyEmojiShortcutChip}
                        >
                          <SairaText style={{ fontSize: 18 }}>{em}</SairaText>
                        </Pressable>
                      ))}
                    </ScrollView>
                    <Pressable
                      onPress={() => setShowReplyEmojiPicker(false)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Close emoji keyboard"
                      style={st.closeEmojiBtn}
                    >
                      <Ionicons name="chevron-down" size={18} color={p.text2} />
                    </Pressable>
                  </View>

                  <EmojiPicker
                    recent={recentEmojis}
                    preview={replyText}
                    onPick={handleInsertReplyEmoji}
                    onBackspace={handleBackspaceReplyEmoji}
                  />
                </View>
              )}

              {/* 3. Direct Reply Composer */}
              <View style={st.replyRow}>
                <View style={st.replyInputWrap}>
                  <Pressable
                    onPress={() => {
                      setShowReplyEmojiPicker((v) => !v);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={
                      showReplyEmojiPicker
                        ? "Hide reply emojis"
                        : "Insert emoji in reply"
                    }
                    style={[
                      st.inlineEmojiBtn,
                      showReplyEmojiPicker && {
                        backgroundColor: alpha(p.primary, 0.35),
                      },
                    ]}
                  >
                    <Ionicons
                      name={showReplyEmojiPicker ? "close" : "happy-outline"}
                      size={19}
                      color="#FFFFFF"
                    />
                  </Pressable>

                  <SairaTextInput
                    ref={replyInputRef}
                    value={replyText}
                    onChangeText={setReplyText}
                    onFocus={() => {
                      setReplyFocused(true);
                    }}
                    onBlur={() => setReplyFocused(false)}
                    placeholder={`Reply to ${activeGroup.user.fullName}…`}
                    placeholderTextColor="rgba(255,255,255,0.62)"
                    returnKeyType="send"
                    onSubmitEditing={() => void handleSendReply()}
                    style={st.replyInput}
                  />
                </View>

                <Pressable
                  onPress={() => void handleSendReply()}
                  disabled={s.sendingReply || !replyText.trim()}
                  accessibilityRole="button"
                  accessibilityLabel="Send story reply"
                  style={[
                    st.sendReplyBtn,
                    {
                      backgroundColor: replyText.trim()
                        ? p.primary
                        : "rgba(255,255,255,0.2)",
                    },
                  ]}
                >
                  {s.sendingReply ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="send" size={16} color="#FFFFFF" />
                  )}
                </Pressable>
              </View>
            </View>
          )}
        </LinearGradient>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#05070B",
  },
  topOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 25,
    paddingHorizontal: 14,
    paddingBottom: 14,
    gap: 10,
  },
  progressRow: {
    flexDirection: "row",
    gap: 5,
  },
  progressTrack: {
    flex: 1,
    height: 3,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(255,255,255,0.28)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: RADIUS.full,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  authorMeta: {
    flex: 1,
    gap: 1,
  },
  authorName: {
    color: "#FFFFFF",
    fontFamily: fonts.bold,
    fontSize: 15,
    includeFontPadding: false,
  },
  authorTime: {
    color: "rgba(255,255,255,0.78)",
    fontFamily: secondaryFonts.medium,
    fontSize: 12,
  },
  headerBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(15,23,42,0.52)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  stage: {
    flex: 1,
    position: "relative",
    backgroundColor: "#05070B",
  },
  textStage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 30,
  },
  mediaStage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  fullMedia: {
    width: "100%",
    height: "100%",
  },
  centerLoader: {
    position: "absolute",
    zIndex: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  mediaFallback: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 24,
  },
  mediaFallbackText: {
    color: "#CBD5E1",
    fontFamily: secondaryFonts.medium,
    fontSize: 14,
  },
  retryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.global,
    marginTop: 4,
  },
  retryText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
  touchOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: "row",
    zIndex: 6,
  },
  leftTapZone: {
    flex: 0.35,
    height: "100%",
  },
  rightTapZone: {
    flex: 0.65,
    height: "100%",
  },
  floatingReaction: {
    position: "absolute",
    top: "42%",
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 20,
  },
  floatingReactionBadge: {
    width: 84,
    height: 84,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(15,23,42,0.68)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  floatingReactionEmoji: {
    fontSize: 48,
    lineHeight: 54,
  },
  bottomOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    paddingHorizontal: 14,
    paddingTop: 22,
    gap: 10,
  },
  captionWrap: {
    backgroundColor: "rgba(15,23,42,0.7)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    borderRadius: RADIUS.global,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignSelf: "center",
    maxWidth: "94%",
  },
  captionText: {
    color: "#FFFFFF",
    fontFamily: secondaryFonts.medium,
    fontSize: 14,
    textAlign: "center",
    lineHeight: 20,
  },
  ownerBar: {
    gap: 10,
  },
  reactionSummaryRow: {
    gap: 8,
    paddingVertical: 2,
  },
  reactionChip: {
    backgroundColor: "rgba(255,255,255,0.16)",
    borderRadius: RADIUS.full,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  reactionChipText: {
    color: "#FFFFFF",
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  ownerActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  ownerBtn: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(255,255,255,0.15)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  ownerBtnText: {
    color: "#FFFFFF",
    fontFamily: fonts.semiBold,
    fontSize: 14,
    includeFontPadding: false,
  },
  viewerActionsWrap: {
    gap: 10,
  },
  reactSection: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  reactLabelPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  reactLabelText: {
    color: "#F8FAFC",
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  quickReactionsRow: {
    gap: 8,
    paddingRight: 8,
    alignItems: "center",
  },
  quickEmojiBtn: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  quickEmojiGlyph: {
    fontSize: 19,
    lineHeight: 22,
  },
  emojiPanel: {
    borderRadius: RADIUS.global,
    padding: 8,
    maxHeight: 310,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  replyEmojiShortcutsRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingBottom: 6,
    gap: 8,
  },
  replyEmojiShortcutList: {
    gap: 6,
    paddingHorizontal: 2,
  },
  replyEmojiShortcutChip: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(100,116,139,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  closeEmojiBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(100,116,139,0.14)",
  },
  replyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  replyInputWrap: {
    flex: 1,
    height: 46,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(255,255,255,0.15)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 6,
    paddingRight: 14,
    gap: 6,
  },
  inlineEmojiBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  replyInput: {
    flex: 1,
    height: "100%",
    color: "#FFFFFF",
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    paddingVertical: 0,
  },
  sendReplyBtn: {
    width: 46,
    height: 46,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
});
