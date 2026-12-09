import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Text, fonts, secondaryFonts, usePalette } from "../ui";
import { useContactsList } from "../../hooks/useContacts";
import { useStoriesStore } from "../../hooks/useStories";
import { useToast } from "../../hooks/useToast";
import {
  MAX_STORY_CAPTION_LENGTH,
  MAX_STORY_IMAGE_BYTES,
  MAX_STORY_TEXT_LENGTH,
  MAX_STORY_VIDEO_BYTES,
  MAX_STORY_VIDEO_DURATION_SECONDS,
  type StoryAttachmentFile,
  type StoryFont,
  type StoryMediaType,
  type StoryOverlay,
  type StoryPrivacy,
  type StoryTextAlignment,
  type StoryTextSize,
  validateStoryPayload,
} from "../../lib/api/stories.api";
import { getAvatarTint } from "../../lib/contacts/contactHelpers";
import {
  createStoryOverlay,
  duplicateOverlayById,
  removeOverlayById,
  sanitizeOverlaysForSubmit,
  updateOverlayById,
} from "../../lib/stories/storyOverlays";
import { storiesStore } from "../../lib/stories/storiesStore";
import { privacyStore } from "../../lib/privacy/privacyStore";
import { alpha } from "../../theme/theme";
import {
  type OverlayTransformPatch,
  StoryOverlayStage,
} from "./StoryOverlayStage";
import { StoryVideoStage } from "./StoryVideoStage";
import {
  STORY_FONTS,
  STORY_GRADIENTS,
  STORY_STICKER_EMOJIS,
  STORY_TEXT_COLORS,
  STORY_TEXT_SIZES,
} from "./storyStyles";

const MAX_OVERLAYS = 12;

const PRIVACY_OPTIONS: Array<{
  id: StoryPrivacy;
  label: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  {
    id: "contacts",
    label: "Contacts",
    desc: "Only people in your contacts",
    icon: "people-outline",
  },
  {
    id: "everyone",
    label: "Everyone",
    desc: "Any user on the platform",
    icon: "globe-outline",
  },
  {
    id: "custom",
    label: "Only Share With…",
    desc: "Choose specific contacts who can see this",
    icon: "checkmark-circle-outline",
  },
  {
    id: "excluded",
    label: "Hide From…",
    desc: "All contacts except selected people",
    icon: "eye-off-outline",
  },
];

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDurationClock(sec?: number): string {
  if (!sec || sec <= 0) return "";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function resolveDefaultStoryPrivacy(): {
  privacy: StoryPrivacy;
  allowedViewers: string[];
  excludedViewers: string[];
} {
  const priv = privacyStore.getState().privacy;
  const vis = priv?.statusVisibility || "contacts";
  if (vis === "only_share_with") {
    return {
      privacy: "custom",
      allowedViewers: [...(priv.statusIncluded || [])].map(String),
      excludedViewers: [],
    };
  }
  if (vis === "contacts_except") {
    return {
      privacy: "excluded",
      allowedViewers: [],
      excludedViewers: [...(priv.statusExceptions || [])].map(String),
    };
  }
  return { privacy: "contacts", allowedViewers: [], excludedViewers: [] };
}

export function StoryCreatorModal() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const s = useStoriesStore();
  const toast = useToast();
  const { contacts } = useContactsList({ autoFetch: s.creatorOpen });

  const [mode, setMode] = useState<StoryMediaType>("text");
  const [textContent, setTextContent] = useState("");
  const [caption, setCaption] = useState("");
  const [gradientIdx, setGradientIdx] = useState(0);
  const [textColor, setTextColor] = useState<string>("#FFFFFF");
  const [textSize, setTextSize] = useState<StoryTextSize>("lg");
  const [textFont, setTextFont] = useState<StoryFont>("sans");
  const [textAlignment, setTextAlignment] =
    useState<StoryTextAlignment>("center");

  const [mediaFile, setMediaFile] = useState<StoryAttachmentFile | null>(null);
  const [mediaDurationSec, setMediaDurationSec] = useState<number | undefined>(
    undefined,
  );
  const [previewPaused, setPreviewPaused] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(false);

  const [overlays, setOverlays] = useState<StoryOverlay[]>([]);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [canvasInteracting, setCanvasInteracting] = useState(false);

  // Text sticker editor sheet state
  const [textStickerOpen, setTextStickerOpen] = useState(false);
  const [editingOverlayId, setEditingOverlayId] = useState<string | null>(null);
  const [stickerTextDraft, setStickerTextDraft] = useState("");
  const [stickerColorDraft, setStickerColorDraft] = useState("#FFFFFF");
  const [stickerFontDraft, setStickerFontDraft] = useState<StoryFont>("sans");

  const [privacy, setPrivacy] = useState<StoryPrivacy>(
    () => resolveDefaultStoryPrivacy().privacy,
  );
  const [allowedViewers, setAllowedViewers] = useState<string[]>(
    () => resolveDefaultStoryPrivacy().allowedViewers,
  );
  const [excludedViewers, setExcludedViewers] = useState<string[]>(
    () => resolveDefaultStoryPrivacy().excludedViewers,
  );
  const [privacySheetOpen, setPrivacySheetOpen] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!s.creatorOpen) return;
    const defaults = resolveDefaultStoryPrivacy();
    setPrivacy(defaults.privacy);
    setAllowedViewers(defaults.allowedViewers);
    setExcludedViewers(defaults.excludedViewers);
  }, [s.creatorOpen]);

  const selectedGradient = STORY_GRADIENTS[gradientIdx] || STORY_GRADIENTS[0];

  const resetForm = useCallback(() => {
    setMode("text");
    setTextContent("");
    setCaption("");
    setGradientIdx(0);
    setTextColor("#FFFFFF");
    setTextSize("lg");
    setTextFont("sans");
    setTextAlignment("center");
    setMediaFile(null);
    setMediaDurationSec(undefined);
    setPreviewPaused(false);
    setPreviewMuted(false);
    setOverlays([]);
    setSelectedOverlayId(null);
    setCanvasInteracting(false);
    setTextStickerOpen(false);
    setEditingOverlayId(null);
    setStickerTextDraft("");
    const defaults = resolveDefaultStoryPrivacy();
    setPrivacy(defaults.privacy);
    setAllowedViewers(defaults.allowedViewers);
    setExcludedViewers(defaults.excludedViewers);
    setPrivacySheetOpen(false);
    setLocalError(null);
  }, []);

  const handleClose = useCallback(() => {
    if (s.creating) return;
    resetForm();
    storiesStore.setCreatorOpen(false);
  }, [s.creating, resetForm]);

  const handlePickMedia = useCallback(
    async (kind: "image" | "video", source: "library" | "camera") => {
      setLocalError(null);
      try {
        const perm =
          source === "camera"
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();

        if (!perm.granted) {
          toast.error("Permission is required to access your media.");
          return;
        }
        const mediaTypes =
          kind === "video" ? (["videos"] as const) : (["images"] as const);
        const result =
          source === "camera"
            ? await ImagePicker.launchCameraAsync({
                mediaTypes: [...mediaTypes],
                quality: 0.85,
                videoMaxDuration: MAX_STORY_VIDEO_DURATION_SECONDS,
                videoExportPreset: ImagePicker.VideoExportPreset.MediumQuality,
              })
            : await ImagePicker.launchImageLibraryAsync({
                mediaTypes: [...mediaTypes],
                quality: 0.85,
                videoMaxDuration: MAX_STORY_VIDEO_DURATION_SECONDS,
                videoExportPreset: ImagePicker.VideoExportPreset.MediumQuality,
              });

        if (result.canceled || !result.assets?.length) return;
        const asset = result.assets[0];
        const isVideo = kind === "video" || asset.type === "video";
        const ext = isVideo ? "mp4" : "jpg";
        const fileName =
          asset.fileName ||
          `story-${isVideo ? "video" : "image"}-${Date.now()}.${ext}`;
        const mimeType =
          asset.mimeType || (isVideo ? "video/mp4" : "image/jpeg");
        const candidate: StoryAttachmentFile = {
          uri: asset.uri,
          name: fileName,
          type: mimeType,
          size: typeof asset.fileSize === "number" ? asset.fileSize : undefined,
        };
        const durationSec = asset.duration
          ? Math.max(1, Math.round(asset.duration / 1000))
          : undefined;

        try {
          validateStoryPayload({
            mediaType: isVideo ? "video" : "image",
            media: candidate,
            duration: durationSec,
          });
        } catch (err: any) {
          const msg = err?.message || "Selected file is not valid.";
          setLocalError(msg);
          toast.error(msg);
          return;
        }

        setMode(isVideo ? "video" : "image");
        setMediaFile(candidate);
        setMediaDurationSec(durationSec);
        setPreviewPaused(false);
        setPreviewMuted(false);
      } catch (err: any) {
        const msg = err?.message || "Could not pick media.";
        setLocalError(msg);
        toast.error(msg);
      }
    },
    [toast],
  );

  const handleAddEmojiOverlay = useCallback(
    (emoji: string) => {
      if (overlays.length >= MAX_OVERLAYS) {
        toast.info(`Maximum ${MAX_OVERLAYS} stickers allowed`);
        return;
      }
      const created = createStoryOverlay({
        type: "emoji",
        content: emoji,
        existingCount: overlays.length,
      });
      setOverlays((prev) => [...prev, created]);
      setSelectedOverlayId(created.id);
    },
    [overlays.length, toast],
  );

  const openNewTextSticker = useCallback(() => {
    if (overlays.length >= MAX_OVERLAYS) {
      toast.info(`Maximum ${MAX_OVERLAYS} stickers allowed`);
      return;
    }
    setEditingOverlayId(null);
    setStickerTextDraft("");
    setStickerColorDraft("#FFFFFF");
    setStickerFontDraft("sans");
    setTextStickerOpen(true);
  }, [overlays.length, toast]);

  const openEditTextSticker = useCallback((ov: StoryOverlay) => {
    setEditingOverlayId(ov.id);
    setStickerTextDraft(ov.content);
    setStickerColorDraft(ov.color || "#FFFFFF");
    setStickerFontDraft((ov.font as StoryFont) || "sans");
    setTextStickerOpen(true);
  }, []);

  const handleSaveTextSticker = useCallback(() => {
    const trimmed = stickerTextDraft.trim();
    if (!trimmed) {
      toast.info("Enter text for the sticker");
      return;
    }
    if (editingOverlayId) {
      setOverlays((prev) =>
        updateOverlayById(prev, editingOverlayId, {
          content: trimmed,
          color: stickerColorDraft,
          font: stickerFontDraft,
        }),
      );
      setSelectedOverlayId(editingOverlayId);
    } else {
      const created = createStoryOverlay({
        type: "text",
        content: trimmed,
        existingCount: overlays.length,
        color: stickerColorDraft,
        font: stickerFontDraft,
      });
      setOverlays((prev) => [...prev, created]);
      setSelectedOverlayId(created.id);
    }
    setTextStickerOpen(false);
    setEditingOverlayId(null);
    setStickerTextDraft("");
  }, [
    editingOverlayId,
    overlays.length,
    stickerColorDraft,
    stickerFontDraft,
    stickerTextDraft,
    toast,
  ]);

  const handleCommitTransform = useCallback(
    (id: string, patch: OverlayTransformPatch) => {
      setOverlays((prev) => updateOverlayById(prev, id, patch));
    },
    [],
  );

  const handleDuplicateOverlay = useCallback(
    (id: string) => {
      if (overlays.length >= MAX_OVERLAYS) {
        toast.info(`Maximum ${MAX_OVERLAYS} stickers allowed`);
        return;
      }
      const res = duplicateOverlayById(overlays, id);
      setOverlays(res.overlays);
      if (res.duplicatedId) setSelectedOverlayId(res.duplicatedId);
    },
    [overlays, toast],
  );

  const handleRemoveOverlay = useCallback((id: string) => {
    setOverlays((prev) => removeOverlayById(prev, id));
    setSelectedOverlayId((cur) => (cur === id ? null : cur));
  }, []);

  const handleNudgeScale = useCallback((id: string, delta: number) => {
    setOverlays((prev) => {
      const target = prev.find((o) => o.id === id);
      if (!target) return prev;
      return updateOverlayById(prev, id, {
        scale: (target.scale || 1) + delta,
      });
    });
  }, []);

  const handleResetTransform = useCallback((id: string) => {
    setOverlays((prev) =>
      updateOverlayById(prev, id, {
        scale: 1,
        rotation: 0,
      }),
    );
  }, []);

  const toggleAudienceUser = useCallback(
    (userId: string) => {
      if (privacy === "custom") {
        setAllowedViewers((prev) =>
          prev.includes(userId)
            ? prev.filter((id) => id !== userId)
            : [...prev, userId],
        );
      } else if (privacy === "excluded") {
        setExcludedViewers((prev) =>
          prev.includes(userId)
            ? prev.filter((id) => id !== userId)
            : [...prev, userId],
        );
      }
    },
    [privacy],
  );

  const canPublish = useMemo(() => {
    if (s.creating) return false;
    if (mode === "text") return textContent.trim().length > 0;
    return Boolean(mediaFile);
  }, [s.creating, mode, textContent, mediaFile]);

  const privacyLabel = useMemo(() => {
    if (privacy === "everyone") return "Everyone";
    if (privacy === "custom") return `Custom (${allowedViewers.length})`;
    if (privacy === "excluded") return `Except (${excludedViewers.length})`;
    return "Contacts";
  }, [privacy, allowedViewers.length, excludedViewers.length]);

  const handlePublish = useCallback(async () => {
    setLocalError(null);
    if (privacy === "custom" && allowedViewers.length === 0) {
      setLocalError("Select at least one contact for Custom visibility.");
      setPrivacySheetOpen(true);
      return;
    }

    const cleanOverlays = sanitizeOverlaysForSubmit(overlays);

    try {
      await storiesStore.createStory({
        mediaType: mode,
        media: mode === "text" ? null : mediaFile,
        textContent: mode === "text" ? textContent.trim() : undefined,
        caption: mode !== "text" ? caption.trim() : undefined,
        textAlignment,
        textSize,
        background: {
          type: selectedGradient.type,
          value: selectedGradient.value,
          textColor,
          font: textFont,
        },
        overlays: cleanOverlays,
        privacy,
        allowedViewers: privacy === "custom" ? allowedViewers : undefined,
        excludedViewers: privacy === "excluded" ? excludedViewers : undefined,
        duration: mode === "video" ? mediaDurationSec : undefined,
      });
      toast.success("Story shared");
      resetForm();
      storiesStore.setCreatorOpen(false);
    } catch (err: any) {
      if (err?.code === "ERR_CANCELED") {
        toast.info("Story upload canceled");
        return;
      }
      const msg = err?.message || "Failed to publish story.";
      setLocalError(msg);
      toast.error(msg);
    }
  }, [
    mode,
    mediaFile,
    textContent,
    caption,
    textAlignment,
    textSize,
    selectedGradient,
    textColor,
    textFont,
    overlays,
    privacy,
    allowedViewers,
    excludedViewers,
    mediaDurationSec,
    toast,
    resetForm,
  ]);

  const cycleAlignment = () => {
    setTextAlignment((prev) =>
      prev === "center" ? "left" : prev === "left" ? "right" : "center",
    );
  };

  if (!s.creatorOpen) {
    return null;
  }

  const sizeMetrics = STORY_TEXT_SIZES[textSize];
  const fontMetrics = STORY_FONTS[textFont];
  const videoPreviewPaused =
    previewPaused || privacySheetOpen || textStickerOpen || s.creating;

  return (
    <Modal
      visible={s.creatorOpen}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleClose}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View
          style={[
            st.root,
            {
              backgroundColor: p.bg,
              paddingTop: insets.top + 8,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          {/* Top bar */}
          <View style={[st.topBar, { borderBottomColor: p.line }]}>
            <Pressable
              onPress={handleClose}
              disabled={s.creating}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close story creator"
              style={({ pressed }) => [st.topBtn, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name="close" size={22} color={p.text} />
            </Pressable>

            <View style={{ alignItems: "center" }}>
              <SairaText style={[st.headerTitle, { color: p.text }]}>
                Create Story
              </SairaText>
              <SairaText style={[st.headerSub, { color: p.muted }]}>
                Expires automatically in 24h
              </SairaText>
            </View>

            <Pressable
              onPress={() => void handlePublish()}
              disabled={!canPublish}
              accessibilityRole="button"
              accessibilityLabel="Share story"
              style={({ pressed }) => [
                st.shareBtn,
                {
                  backgroundColor: canPublish
                    ? p.primary
                    : alpha(p.muted, 0.25),
                },
                pressed && canPublish && { opacity: 0.85 },
              ]}
            >
              {s.creating ? (
                <ActivityIndicator size="small" color={p.onPrimary} />
              ) : (
                <View style={st.shareBtnInner}>
                  <SairaText
                    style={[
                      st.shareBtnText,
                      { color: canPublish ? p.onPrimary : p.muted },
                    ]}
                  >
                    Share
                  </SairaText>
                  <Ionicons
                    name="arrow-forward"
                    size={14}
                    color={canPublish ? p.onPrimary : p.muted}
                  />
                </View>
              )}
            </Pressable>
          </View>

          {/* Mode Tabs */}
          <View style={[st.modeRow, { backgroundColor: p.surface }]}>
            {(
              [
                { id: "text", label: "Text", icon: "text-outline" },
                { id: "image", label: "Photo", icon: "image-outline" },
                { id: "video", label: "Video", icon: "videocam-outline" },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  disabled={s.creating}
                  onPress={() => {
                    setLocalError(null);
                    setMode(tab.id);
                    if (tab.id !== "video") {
                      setPreviewPaused(true);
                    }
                    if (tab.id !== "text" && mediaFile) {
                      const fileIsVideo = mediaFile.type.startsWith("video/");
                      if (
                        (tab.id === "video" && !fileIsVideo) ||
                        (tab.id === "image" && fileIsVideo)
                      ) {
                        setMediaFile(null);
                        setMediaDurationSec(undefined);
                      }
                    }
                  }}
                  style={[
                    st.modeTab,
                    active && {
                      backgroundColor: p.bg,
                      borderColor: alpha(p.primary, 0.35),
                    },
                  ]}
                >
                  <Ionicons
                    name={tab.icon}
                    size={16}
                    color={active ? p.primary : p.muted}
                  />
                  <SairaText
                    style={[
                      st.modeLabel,
                      { color: active ? p.primary : p.text2 },
                    ]}
                  >
                    {tab.label}
                  </SairaText>
                </Pressable>
              );
            })}
          </View>

          {/* Error banner */}
          {(localError || s.createError) && (
            <View
              style={[
                st.errorBanner,
                {
                  backgroundColor: alpha(p.danger, 0.12),
                  borderColor: alpha(p.danger, 0.35),
                },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={16} color={p.danger} />
              <SairaText style={[st.errorText, { color: p.danger }]}>
                {localError || s.createError}
              </SairaText>
            </View>
          )}

          {/* Upload progress */}
          {s.creating && (
            <View style={st.progressWrap}>
              <View
                style={[
                  st.progressTrack,
                  { backgroundColor: alpha(p.primary, 0.16) },
                ]}
              >
                <View
                  style={[
                    st.progressFill,
                    {
                      backgroundColor: p.primary,
                      width: `${Math.max(8, s.uploadProgress)}%`,
                    },
                  ]}
                />
              </View>
              <View style={st.progressMetaRow}>
                <SairaText style={[st.progressText, { color: p.text2 }]}>
                  Uploading story… {s.uploadProgress}%
                </SairaText>
                <Pressable
                  onPress={() => storiesStore.cancelCreateStory()}
                  hitSlop={8}
                >
                  <SairaText
                    style={[
                      st.progressText,
                      { color: p.danger, fontFamily: fonts.semiBold },
                    ]}
                  >
                    Cancel upload
                  </SairaText>
                </Pressable>
              </View>
            </View>
          )}

          {/* Main Canvas + Studio Controls */}
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={st.scrollContent}
            scrollEnabled={!canvasInteracting}
            keyboardShouldPersistTaps="handled"
          >
            {mode === "text" ? (
              <View style={st.canvasCard}>
                <LinearGradient
                  colors={selectedGradient.colors}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={st.textCanvas}
                >
                  <SairaTextInput
                    value={textContent}
                    onChangeText={setTextContent}
                    placeholder="Type a thought, update, or quote…"
                    placeholderTextColor="rgba(255,255,255,0.62)"
                    multiline
                    maxLength={MAX_STORY_TEXT_LENGTH}
                    textAlign={textAlignment}
                    style={[
                      st.textCanvasInput,
                      fontMetrics.style,
                      {
                        color: textColor,
                        fontSize: sizeMetrics.fontSize,
                        lineHeight: sizeMetrics.lineHeight,
                        textAlign: textAlignment,
                      },
                    ]}
                  />

                  <StoryOverlayStage
                    overlays={overlays}
                    editable={true}
                    selectedId={selectedOverlayId}
                    onSelectOverlay={setSelectedOverlayId}
                    onCommitTransform={handleCommitTransform}
                    onDuplicateOverlay={handleDuplicateOverlay}
                    onDeleteOverlay={handleRemoveOverlay}
                    onEditTextOverlay={openEditTextSticker}
                    onNudgeScale={handleNudgeScale}
                    onResetTransform={handleResetTransform}
                    onInteractionChange={setCanvasInteracting}
                  />

                  <SairaText style={st.charCounterLight}>
                    {textContent.length}/{MAX_STORY_TEXT_LENGTH}
                  </SairaText>
                </LinearGradient>

                {/* Text Controls */}
                <View style={st.controlsBlock}>
                  <SairaText style={[st.ctrlHeading, { color: p.text2 }]}>
                    Background
                  </SairaText>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={st.swatchRow}
                  >
                    {STORY_GRADIENTS.map((g, idx) => {
                      const active = idx === gradientIdx;
                      return (
                        <Pressable
                          key={g.id}
                          onPress={() => setGradientIdx(idx)}
                          style={[
                            st.gradientDotWrap,
                            active && {
                              borderColor: p.primary,
                              borderWidth: 2,
                            },
                          ]}
                        >
                          <LinearGradient
                            colors={g.colors}
                            style={st.gradientDot}
                          />
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <View style={st.inlineControls}>
                    <Pressable
                      onPress={cycleAlignment}
                      style={[st.chipBtn, { backgroundColor: p.surface }]}
                    >
                      <Ionicons
                        name={
                          textAlignment === "left"
                            ? "reorder-three-outline"
                            : textAlignment === "right"
                              ? "menu-outline"
                              : "filter-outline"
                        }
                        size={16}
                        color={p.text}
                      />
                      <SairaText style={[st.chipLabel, { color: p.text }]}>
                        {textAlignment.toUpperCase()}
                      </SairaText>
                    </Pressable>

                    {(["sm", "md", "lg", "xl"] as const).map((sz) => (
                      <Pressable
                        key={sz}
                        onPress={() => setTextSize(sz)}
                        style={[
                          st.chipBtn,
                          {
                            backgroundColor:
                              textSize === sz
                                ? alpha(p.primary, 0.16)
                                : p.surface,
                          },
                        ]}
                      >
                        <SairaText
                          style={[
                            st.chipLabel,
                            { color: textSize === sz ? p.primary : p.text },
                          ]}
                        >
                          {sz.toUpperCase()}
                        </SairaText>
                      </Pressable>
                    ))}
                  </View>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={st.swatchRow}
                  >
                    {(Object.keys(STORY_FONTS) as StoryFont[]).map((fk) => {
                      const active = fk === textFont;
                      return (
                        <Pressable
                          key={fk}
                          onPress={() => setTextFont(fk)}
                          style={[
                            st.chipBtn,
                            {
                              backgroundColor: active
                                ? alpha(p.primary, 0.16)
                                : p.surface,
                            },
                          ]}
                        >
                          <SairaText
                            style={[
                              st.chipLabel,
                              STORY_FONTS[fk].style,
                              { color: active ? p.primary : p.text },
                            ]}
                          >
                            {STORY_FONTS[fk].label}
                          </SairaText>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <View style={st.swatchRow}>
                    {STORY_TEXT_COLORS.map((hex) => {
                      const active = textColor === hex;
                      return (
                        <Pressable
                          key={hex}
                          onPress={() => setTextColor(hex)}
                          style={[
                            st.colorSwatch,
                            {
                              backgroundColor: hex,
                              borderColor: active ? p.primary : p.line,
                              borderWidth: active ? 2.5 : 1,
                            },
                          ]}
                        />
                      );
                    })}
                  </View>
                </View>
              </View>
            ) : (
              <View style={st.canvasCard}>
                {mediaFile ? (
                  <View
                    style={[
                      st.mediaPreviewBox,
                      { backgroundColor: "#0B1018", borderColor: p.line },
                    ]}
                  >
                    {mode === "image" ? (
                      <Image
                        source={{ uri: mediaFile.uri }}
                        style={st.mediaPreviewImage}
                        contentFit="contain"
                      />
                    ) : (
                      <StoryVideoStage
                        key={mediaFile.uri}
                        uri={mediaFile.uri}
                        paused={videoPreviewPaused}
                        muted={previewMuted}
                        nativeControls={false}
                        loop={true}
                        autoPlay={true}
                        contentFit="contain"
                        onReady={(dur) => {
                          if (!mediaDurationSec && dur > 0) {
                            setMediaDurationSec(Math.max(1, Math.round(dur)));
                          }
                        }}
                      />
                    )}

                    <StoryOverlayStage
                      overlays={overlays}
                      editable={true}
                      selectedId={selectedOverlayId}
                      onSelectOverlay={setSelectedOverlayId}
                      onCommitTransform={handleCommitTransform}
                      onDuplicateOverlay={handleDuplicateOverlay}
                      onDeleteOverlay={handleRemoveOverlay}
                      onEditTextOverlay={openEditTextSticker}
                      onNudgeScale={handleNudgeScale}
                      onResetTransform={handleResetTransform}
                      onInteractionChange={setCanvasInteracting}
                    />

                    {/* Bottom Media Preview Toolbar */}
                    <View style={st.previewBottomBar} pointerEvents="box-none">
                      <View style={st.previewControlsLeft}>
                        {mode === "video" && (
                          <>
                            <Pressable
                              onPress={() => setPreviewPaused((v) => !v)}
                              accessibilityRole="button"
                              accessibilityLabel={
                                previewPaused
                                  ? "Play video preview"
                                  : "Pause video preview"
                              }
                              style={st.previewIconPill}
                            >
                              <Ionicons
                                name={previewPaused ? "play" : "pause"}
                                size={15}
                                color="#FFFFFF"
                              />
                              <SairaText style={st.previewPillText}>
                                {previewPaused ? "Play" : "Pause"}
                              </SairaText>
                            </Pressable>

                            <Pressable
                              onPress={() => setPreviewMuted((v) => !v)}
                              accessibilityRole="button"
                              accessibilityLabel={
                                previewMuted ? "Unmute video" : "Mute video"
                              }
                              style={st.previewIconPill}
                            >
                              <Ionicons
                                name={
                                  previewMuted ? "volume-mute" : "volume-high"
                                }
                                size={15}
                                color="#FFFFFF"
                              />
                            </Pressable>

                            {(mediaDurationSec || mediaFile.size) && (
                              <View style={st.previewMetaPill}>
                                <SairaText style={st.previewMetaText}>
                                  {[
                                    formatDurationClock(mediaDurationSec),
                                    formatFileSize(mediaFile.size),
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </SairaText>
                              </View>
                            )}
                          </>
                        )}
                      </View>

                      <Pressable
                        onPress={() => {
                          setMediaFile(null);
                          setMediaDurationSec(undefined);
                          setPreviewPaused(false);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Replace selected media"
                        style={st.clearMediaBtn}
                      >
                        <Ionicons
                          name="swap-horizontal"
                          size={15}
                          color="#FFFFFF"
                        />
                        <SairaText style={st.clearMediaText}>Replace</SairaText>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View
                    style={[
                      st.pickerCard,
                      {
                        backgroundColor: p.surface,
                        borderColor: p.line,
                      },
                    ]}
                  >
                    <View
                      style={[
                        st.pickerIconBadge,
                        { backgroundColor: alpha(p.primary, 0.12) },
                      ]}
                    >
                      <Ionicons
                        name={
                          mode === "video"
                            ? "videocam-outline"
                            : "images-outline"
                        }
                        size={36}
                        color={p.primary}
                      />
                    </View>
                    <SairaText style={[st.pickerTitle, { color: p.text }]}>
                      {mode === "video"
                        ? "Select a Video Story"
                        : "Select a Photo Story"}
                    </SairaText>
                    <SairaText style={[st.pickerSub, { color: p.muted }]}>
                      {mode === "video"
                        ? `MP4 / MOV / WebM up to ${Math.round(MAX_STORY_VIDEO_BYTES / 1024 / 1024)} MB · max ${MAX_STORY_VIDEO_DURATION_SECONDS}s`
                        : `JPG / PNG / WebP up to ${Math.round(MAX_STORY_IMAGE_BYTES / 1024 / 1024)} MB`}
                    </SairaText>

                    <View style={st.pickerButtons}>
                      <Pressable
                        onPress={() => void handlePickMedia(mode, "library")}
                        style={[
                          st.pickActionBtn,
                          { backgroundColor: p.primary },
                        ]}
                      >
                        <Ionicons
                          name="folder-open-outline"
                          size={17}
                          color={p.onPrimary}
                        />
                        <SairaText
                          style={[st.pickActionText, { color: p.onPrimary }]}
                        >
                          Gallery
                        </SairaText>
                      </Pressable>

                      <Pressable
                        onPress={() => void handlePickMedia(mode, "camera")}
                        style={[
                          st.pickActionBtn,
                          {
                            backgroundColor: alpha(p.primary, 0.14),
                            borderWidth: 1,
                            borderColor: alpha(p.primary, 0.3),
                          },
                        ]}
                      >
                        <Ionicons
                          name="camera-outline"
                          size={17}
                          color={p.primary}
                        />
                        <SairaText style={[st.pickActionText, { color: p.primary }]}>
                          Camera
                        </SairaText>
                      </Pressable>
                    </View>
                  </View>
                )}

                {/* Caption Input */}
                <View
                  style={[
                    st.captionBox,
                    {
                      backgroundColor: p.surface,
                      borderColor: p.line,
                    },
                  ]}
                >
                  <SairaTextInput
                    value={caption}
                    onChangeText={setCaption}
                    placeholder="Add a caption (optional)…"
                    placeholderTextColor={p.muted}
                    maxLength={MAX_STORY_CAPTION_LENGTH}
                    multiline
                    style={[st.captionInput, { color: p.text }]}
                  />
                  <SairaText style={[st.captionCounter, { color: p.muted }]}>
                    {caption.length}/{MAX_STORY_CAPTION_LENGTH}
                  </SairaText>
                </View>
              </View>
            )}

            {/* Interactive Stickers & Text Overlays Tray */}
            <View style={st.controlsBlock}>
              <View style={st.stickerHeader}>
                <View style={st.stickerHeaderLeft}>
                  <SairaText style={[st.ctrlHeading, { color: p.text2 }]}>
                    Stickers & Overlays
                  </SairaText>
                  {overlays.length > 0 && (
                    <View
                      style={[
                        st.overlayCountPill,
                        { backgroundColor: alpha(p.primary, 0.14) },
                      ]}
                    >
                      <SairaText
                        style={[st.overlayCountText, { color: p.primary }]}
                      >
                        {overlays.length}/{MAX_OVERLAYS}
                      </SairaText>
                    </View>
                  )}
                </View>

                <Pressable
                  onPress={openNewTextSticker}
                  accessibilityRole="button"
                  accessibilityLabel="Add movable text sticker"
                  style={[
                    st.addTextStickerBtn,
                    {
                      backgroundColor: alpha(p.primary, 0.14),
                      borderColor: alpha(p.primary, 0.3),
                    },
                  ]}
                >
                  <Ionicons name="text" size={14} color={p.primary} />
                  <SairaText
                    style={[st.addTextStickerLabel, { color: p.primary }]}
                  >
                    + Text Sticker
                  </SairaText>
                </Pressable>
              </View>

              {overlays.length > 0 && (
                <SairaText style={[st.gestureHint, { color: p.muted }]}>
                  Drag to move · Pinch to resize · Twist to rotate · Tap sticker
                  to edit, duplicate, or remove
                </SairaText>
              )}

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={st.swatchRow}
              >
                {STORY_STICKER_EMOJIS.map((em) => (
                  <Pressable
                    key={em}
                    onPress={() => handleAddEmojiOverlay(em)}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${em} sticker`}
                    style={({ pressed }) => [
                      st.stickerBtn,
                      {
                        backgroundColor: p.surface,
                        borderColor: p.line,
                      },
                      pressed && { transform: [{ scale: 0.92 }] },
                    ]}
                  >
                    <SairaText style={{ fontSize: 22 }}>{em}</SairaText>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </ScrollView>

          {/* Audience Footer */}
          <View
            style={[
              st.footerBar,
              { borderTopColor: p.line, backgroundColor: p.surface },
            ]}
          >
            <Pressable
              onPress={() => setPrivacySheetOpen(true)}
              style={({ pressed }) => [
                st.privacyBtn,
                { backgroundColor: alpha(p.primary, 0.12) },
                pressed && { opacity: 0.78 },
              ]}
            >
              <Ionicons
                name="shield-checkmark-outline"
                size={16}
                color={p.primary}
              />
              <SairaText style={[st.privacyBtnText, { color: p.primary }]}>
                Visible to: {privacyLabel}
              </SairaText>
              <Ionicons name="chevron-up" size={14} color={p.primary} />
            </Pressable>

            <SairaText style={[st.ttlHint, { color: p.muted }]}>24h Story</SairaText>
          </View>

          {/* Text Sticker Editor Overlay */}
          {textStickerOpen && (
            <KeyboardAvoidingView
              style={st.modalOverlayBackdrop}
              behavior={Platform.OS === "ios" ? "padding" : "height"}
            >
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setTextStickerOpen(false)}
              />
              <View
                style={[
                  st.textStickerSheet,
                  {
                    backgroundColor: p.bg,
                    borderColor: p.line,
                  },
                ]}
              >
                <View style={st.privacyPanelHeader}>
                  <SairaText style={[st.privacyTitle, { color: p.text }]}>
                    {editingOverlayId ? "Edit Text Sticker" : "Add Text Sticker"}
                  </SairaText>
                  <Pressable onPress={() => setTextStickerOpen(false)}>
                    <SairaText style={[st.doneText, { color: p.muted }]}>Cancel</SairaText>
                  </Pressable>
                </View>

                <SairaTextInput
                  value={stickerTextDraft}
                  onChangeText={setStickerTextDraft}
                  placeholder="Write a sticker label…"
                  placeholderTextColor={p.muted}
                  maxLength={80}
                  autoFocus
                  style={[
                    st.textStickerInput,
                    STORY_FONTS[stickerFontDraft].style,
                    {
                      color: stickerColorDraft,
                      backgroundColor: "#0F172A",
                    },
                  ]}
                />

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={st.swatchRow}
                >
                  {(Object.keys(STORY_FONTS) as StoryFont[]).map((fk) => {
                    const active = fk === stickerFontDraft;
                    return (
                      <Pressable
                        key={fk}
                        onPress={() => setStickerFontDraft(fk)}
                        style={[
                          st.chipBtn,
                          {
                            backgroundColor: active
                              ? alpha(p.primary, 0.16)
                              : p.surface,
                          },
                        ]}
                      >
                        <SairaText
                          style={[
                            st.chipLabel,
                            STORY_FONTS[fk].style,
                            { color: active ? p.primary : p.text },
                          ]}
                        >
                          {STORY_FONTS[fk].label}
                        </SairaText>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={st.swatchRow}>
                  {STORY_TEXT_COLORS.map((hex) => {
                    const active = stickerColorDraft === hex;
                    return (
                      <Pressable
                        key={hex}
                        onPress={() => setStickerColorDraft(hex)}
                        style={[
                          st.colorSwatch,
                          {
                            backgroundColor: hex,
                            borderColor: active ? p.primary : p.line,
                            borderWidth: active ? 2.5 : 1,
                          },
                        ]}
                      />
                    );
                  })}
                </View>

                <Pressable
                  onPress={handleSaveTextSticker}
                  style={[st.saveStickerBtn, { backgroundColor: p.primary }]}
                >
                  <SairaText style={[st.saveStickerText, { color: p.onPrimary }]}>
                    {editingOverlayId ? "Update Sticker" : "Add to Story"}
                  </SairaText>
                </Pressable>
              </View>
            </KeyboardAvoidingView>
          )}

          {/* Audience Selector Overlay */}
          {privacySheetOpen && (
            <View style={st.privacyBackdrop}>
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setPrivacySheetOpen(false)}
              />
              <View
                style={[
                  st.privacyPanel,
                  {
                    backgroundColor: p.bg,
                    borderTopColor: p.line,
                    paddingBottom: Math.max(insets.bottom, 16),
                  },
                ]}
              >
                <View style={st.privacyPanelHeader}>
                  <SairaText style={[st.privacyTitle, { color: p.text }]}>
                    Story Privacy
                  </SairaText>
                  <Pressable onPress={() => setPrivacySheetOpen(false)}>
                    <SairaText style={[st.doneText, { color: p.primary }]}>Done</SairaText>
                  </Pressable>
                </View>

                {PRIVACY_OPTIONS.map((opt) => {
                  const selected = privacy === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => setPrivacy(opt.id)}
                      style={[
                        st.privacyOption,
                        {
                          backgroundColor: selected
                            ? alpha(p.primary, 0.1)
                            : "transparent",
                          borderColor: selected ? p.primary : p.line,
                        },
                      ]}
                    >
                      <Ionicons
                        name={opt.icon}
                        size={20}
                        color={selected ? p.primary : p.muted}
                      />
                      <View style={{ flex: 1 }}>
                        <SairaText style={[st.privacyOptTitle, { color: p.text }]}>
                          {opt.label}
                        </SairaText>
                        <SairaText style={[st.privacyOptDesc, { color: p.muted }]}>
                          {opt.desc}
                        </SairaText>
                      </View>
                      {selected && (
                        <Ionicons name="checkmark" size={20} color={p.primary} />
                      )}
                    </Pressable>
                  );
                })}

                {(privacy === "custom" || privacy === "excluded") && (
                  <View style={st.contactsPickerWrap}>
                    <SairaText style={[st.ctrlHeading, { color: p.text2 }]}>
                      {privacy === "custom"
                        ? `Allowed Contacts (${allowedViewers.length})`
                        : `Excluded Contacts (${excludedViewers.length})`}
                    </SairaText>
                    <ScrollView style={{ maxHeight: 190 }}>
                      {contacts.length === 0 ? (
                        <SairaText style={[st.emptyContacts, { color: p.muted }]}>
                          No contacts loaded yet.
                        </SairaText>
                      ) : (
                        contacts.map((c) => {
                          const list =
                            privacy === "custom"
                              ? allowedViewers
                              : excludedViewers;
                          const checked = list.includes(c.id);
                          return (
                            <Pressable
                              key={c.id}
                              onPress={() => toggleAudienceUser(c.id)}
                              style={st.contactRow}
                            >
                              <Avatar
                                name={c.fullName}
                                uri={c.avatar?.url ?? null}
                                tint={getAvatarTint(c.id)}
                                size={32}
                              />
                              <SairaText
                                style={[st.contactName, { color: p.text }]}
                                numberOfLines={1}
                              >
                                {c.nickname || c.fullName}
                              </SairaText>
                              <Ionicons
                                name={checked ? "checkbox" : "square-outline"}
                                size={20}
                                color={checked ? p.primary : p.muted}
                              />
                            </Pressable>
                          );
                        })
                      )}
                    </ScrollView>
                  </View>
                )}
              </View>
            </View>
          )}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topBtn: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    includeFontPadding: false,
  },
  headerSub: {
    fontFamily: secondaryFonts.medium,
    fontSize: 11,
  },
  shareBtn: {
    minWidth: 82,
    height: 36,
    borderRadius: RADIUS.global,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  shareBtnInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  shareBtnText: {
    fontFamily: fonts.bold,
    fontSize: 13,
    includeFontPadding: false,
  },
  modeRow: {
    flexDirection: "row",
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: RADIUS.global,
    padding: 4,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    height: 36,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderColor: "transparent",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  modeLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 14,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  errorText: {
    flex: 1,
    fontFamily: secondaryFonts.medium,
    fontSize: 12.5,
  },
  progressWrap: {
    marginHorizontal: 14,
    marginTop: 8,
    gap: 4,
  },
  progressMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  progressTrack: {
    height: 5,
    borderRadius: RADIUS.full,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: RADIUS.full,
  },
  progressText: {
    fontFamily: secondaryFonts.medium,
    fontSize: 11.5,
  },
  scrollContent: {
    padding: 14,
    gap: 14,
    paddingBottom: 28,
  },
  canvasCard: {
    gap: 12,
  },
  textCanvas: {
    height: 360,
    borderRadius: RADIUS.global,
    padding: 22,
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
    overflow: "hidden",
  },
  textCanvasInput: {
    width: "100%",
    minHeight: 120,
    maxHeight: 260,
    paddingHorizontal: 8,
    zIndex: 4,
  },
  charCounterLight: {
    position: "absolute",
    right: 14,
    bottom: 12,
    color: "rgba(255,255,255,0.75)",
    fontFamily: secondaryFonts.medium,
    fontSize: 11,
    zIndex: 20,
  },
  controlsBlock: {
    gap: 10,
  },
  ctrlHeading: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    includeFontPadding: false,
  },
  swatchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  gradientDotWrap: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.global,
    padding: 2,
    justifyContent: "center",
    alignItems: "center",
  },
  gradientDot: {
    width: "100%",
    height: "100%",
    borderRadius: RADIUS.global,
  },
  inlineControls: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chipBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADIUS.global,
  },
  chipLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  colorSwatch: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.global,
  },
  mediaPreviewBox: {
    height: 390,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    overflow: "hidden",
    position: "relative",
    justifyContent: "center",
    alignItems: "center",
  },
  mediaPreviewImage: {
    width: "100%",
    height: "100%",
  },
  previewBottomBar: {
    position: "absolute",
    bottom: 12,
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    zIndex: 25,
  },
  previewControlsLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  previewIconPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(15,23,42,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
  },
  previewPillText: {
    color: "#FFFFFF",
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  previewMetaPill: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(15,23,42,0.6)",
  },
  previewMetaText: {
    color: "#E2E8F0",
    fontFamily: secondaryFonts.medium,
    fontSize: 11,
    includeFontPadding: false,
  },
  clearMediaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(15,23,42,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
  },
  clearMediaText: {
    color: "#FFFFFF",
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  pickerCard: {
    height: 300,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderStyle: "dashed",
    paddingHorizontal: 22,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  pickerIconBadge: {
    width: 68,
    height: 68,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  pickerTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
  },
  pickerSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
    textAlign: "center",
  },
  pickerButtons: {
    flexDirection: "row",
    gap: 12,
    marginTop: 8,
  },
  pickActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: RADIUS.global,
  },
  pickActionText: {
    fontFamily: fonts.semiBold,
    fontSize: 13.5,
    includeFontPadding: false,
  },
  captionBox: {
    borderRadius: RADIUS.global,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  captionInput: {
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    minHeight: 38,
    maxHeight: 90,
  },
  captionCounter: {
    textAlign: "right",
    fontFamily: secondaryFonts.medium,
    fontSize: 11,
  },
  stickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stickerHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  overlayCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  overlayCountText: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  addTextStickerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  addTextStickerLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
  },
  gestureHint: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    lineHeight: 16,
  },
  stickerBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  footerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  privacyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.global,
  },
  privacyBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
  ttlHint: {
    fontFamily: secondaryFonts.medium,
    fontSize: 12,
  },
  modalOverlayBackdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.62)",
    justifyContent: "center",
    paddingHorizontal: 18,
    zIndex: 60,
  },
  textStickerSheet: {
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  textStickerInput: {
    borderRadius: RADIUS.global,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 18,
    textAlign: "center",
  },
  saveStickerBtn: {
    height: 44,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  saveStickerText: {
    fontFamily: fonts.bold,
    fontSize: 14,
    includeFontPadding: false,
  },
  privacyBackdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.48)",
    justifyContent: "flex-end",
    zIndex: 50,
  },
  privacyPanel: {
    borderTopLeftRadius: RADIUS.global,
    borderTopRightRadius: RADIUS.global,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 8,
  },
  privacyPanelHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  privacyTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
  },
  doneText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  privacyOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADIUS.global,
    borderWidth: 1,
  },
  privacyOptTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  privacyOptDesc: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
  },
  contactsPickerWrap: {
    marginTop: 6,
    gap: 6,
  },
  emptyContacts: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13,
    paddingVertical: 10,
  },
  contactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 7,
  },
  contactName: {
    flex: 1,
    fontFamily: secondaryFonts.medium,
    fontSize: 14,
  },
});
