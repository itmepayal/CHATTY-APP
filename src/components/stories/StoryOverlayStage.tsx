import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { Text, fonts } from "../ui";
import type { StoryFont, StoryOverlay } from "../../lib/api/stories.api";
import {
  type CanvasSize,
  OVERLAY_MAX_SCALE,
  OVERLAY_MIN_SCALE,
} from "../../lib/stories/storyOverlays";
import { STORY_FONTS } from "./storyStyles";

export type OverlayTransformPatch = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
};

type OverlayItemProps = {
  overlay: StoryOverlay;
  canvasSize: CanvasSize;
  editable: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
  onEditText?: (overlay: StoryOverlay) => void;
  onInteractionChange?: (active: boolean) => void;
  onCommitTransform?: (id: string, patch: OverlayTransformPatch) => void;
};

function getOverlayFontStyle(fontKey?: string) {
  const key = (fontKey || "sans") as StoryFont;
  return STORY_FONTS[key]?.style ?? { fontFamily: fonts.bold };
}

const StoryOverlayItem = memo(function StoryOverlayItem({
  overlay,
  canvasSize,
  editable,
  selected,
  onSelect,
  onEditText,
  onInteractionChange,
  onCommitTransform,
}: OverlayItemProps) {
  const defaultW = overlay.type === "emoji" ? 54 : 130;
  const defaultH = overlay.type === "emoji" ? 54 : 38;

  const isInteractingRef = useRef(false);

  const canvasW = useSharedValue(canvasSize.width || 1);
  const canvasH = useSharedValue(canvasSize.height || 1);
  const itemW = useSharedValue(defaultW);
  const itemH = useSharedValue(defaultH);

  const centerX = useSharedValue(
    ((overlay.x ?? 50) / 100) * (canvasSize.width || 1),
  );
  const centerY = useSharedValue(
    ((overlay.y ?? 50) / 100) * (canvasSize.height || 1),
  );
  const scale = useSharedValue(overlay.scale || 1);
  const rotation = useSharedValue(((overlay.rotation || 0) * Math.PI) / 180);

  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startRot = useSharedValue(0);
  const panActive = useSharedValue(false);
  const pinchActive = useSharedValue(false);
  const rotActive = useSharedValue(false);

  useEffect(() => {
    canvasW.value = Math.max(1, canvasSize.width);
    canvasH.value = Math.max(1, canvasSize.height);
    if (!isInteractingRef.current && canvasSize.width > 0 && canvasSize.height > 0) {
      centerX.value = ((overlay.x ?? 50) / 100) * canvasSize.width;
      centerY.value = ((overlay.y ?? 50) / 100) * canvasSize.height;
      scale.value = overlay.scale || 1;
      rotation.value = ((overlay.rotation || 0) * Math.PI) / 180;
    }
  }, [
    overlay.x,
    overlay.y,
    overlay.scale,
    overlay.rotation,
    canvasSize.width,
    canvasSize.height,
    canvasW,
    canvasH,
    centerX,
    centerY,
    scale,
    rotation,
  ]);

  const setActiveInteraction = useCallback(
    (active: boolean) => {
      isInteractingRef.current = active;
      onInteractionChange?.(active);
    },
    [onInteractionChange],
  );

  const commitFromWorklet = useCallback(
    (cxPx: number, cyPx: number, sc: number, rotRad: number) => {
      isInteractingRef.current = false;
      onInteractionChange?.(false);
      if (!onCommitTransform || canvasSize.width <= 0 || canvasSize.height <= 0) {
        return;
      }
      const xPct = (cxPx / canvasSize.width) * 100;
      const yPct = (cyPx / canvasSize.height) * 100;
      let deg = (rotRad * 180) / Math.PI;
      deg = deg % 360;
      if (deg > 180) deg -= 360;
      if (deg < -180) deg += 360;
      onCommitTransform(overlay.id, {
        x: xPct,
        y: yPct,
        scale: sc,
        rotation: Number(deg.toFixed(1)),
      });
    },
    [canvasSize.height, canvasSize.width, onCommitTransform, onInteractionChange, overlay.id],
  );

  const handleTapSelect = useCallback(() => {
    onSelect(overlay.id);
  }, [onSelect, overlay.id]);

  const handleDoubleTapEdit = useCallback(() => {
    onSelect(overlay.id);
    if (overlay.type === "text" && onEditText) {
      onEditText(overlay);
    }
  }, [onEditText, onSelect, overlay]);

  const gesture = useMemo(() => {
    if (!editable) {
      return Gesture.Tap();
    }

    const singleTap = Gesture.Tap()
      .numberOfTaps(1)
      .maxDistance(10)
      .onEnd((_e, success) => {
        if (success) {
          runOnJS(handleTapSelect)();
        }
      });

    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDistance(12)
      .onEnd((_e, success) => {
        if (success) {
          runOnJS(handleDoubleTapEdit)();
        }
      });

    const tapChain = Gesture.Exclusive(doubleTap, singleTap);

    const pan = Gesture.Pan()
      .minDistance(2)
      .shouldCancelWhenOutside(false)
      .onStart(() => {
        panActive.value = true;
        startX.value = centerX.value;
        startY.value = centerY.value;
        runOnJS(handleTapSelect)();
        runOnJS(setActiveInteraction)(true);
      })
      .onUpdate((e) => {
        const w = canvasW.value;
        const h = canvasH.value;
        const padX = Math.max(18, Math.min(w * 0.25, itemW.value * 0.4));
        const padY = Math.max(18, Math.min(h * 0.25, itemH.value * 0.4));
        const nextX = startX.value + e.translationX;
        const nextY = startY.value + e.translationY;
        centerX.value = Math.max(padX, Math.min(w - padX, nextX));
        centerY.value = Math.max(padY, Math.min(h - padY, nextY));
      })
      .onFinalize(() => {
        if (!panActive.value) return;
        panActive.value = false;
        if (!pinchActive.value && !rotActive.value) {
          runOnJS(commitFromWorklet)(
            centerX.value,
            centerY.value,
            scale.value,
            rotation.value,
          );
        }
      });

    const pinch = Gesture.Pinch()
      .onStart(() => {
        pinchActive.value = true;
        startScale.value = scale.value;
        runOnJS(handleTapSelect)();
        runOnJS(setActiveInteraction)(true);
      })
      .onUpdate((e) => {
        const nextScale = startScale.value * e.scale;
        scale.value = Math.max(
          OVERLAY_MIN_SCALE,
          Math.min(OVERLAY_MAX_SCALE, nextScale),
        );
      })
      .onFinalize(() => {
        if (!pinchActive.value) return;
        pinchActive.value = false;
        if (!panActive.value && !rotActive.value) {
          runOnJS(commitFromWorklet)(
            centerX.value,
            centerY.value,
            scale.value,
            rotation.value,
          );
        }
      });

    const rotate = Gesture.Rotation()
      .onStart(() => {
        rotActive.value = true;
        startRot.value = rotation.value;
        runOnJS(handleTapSelect)();
        runOnJS(setActiveInteraction)(true);
      })
      .onUpdate((e) => {
        rotation.value = startRot.value + e.rotation;
      })
      .onFinalize(() => {
        if (!rotActive.value) return;
        rotActive.value = false;
        if (!panActive.value && !pinchActive.value) {
          runOnJS(commitFromWorklet)(
            centerX.value,
            centerY.value,
            scale.value,
            rotation.value,
          );
        }
      });

    return Gesture.Simultaneous(tapChain, pan, pinch, rotate);
  }, [
    canvasH,
    canvasW,
    centerX,
    centerY,
    commitFromWorklet,
    editable,
    handleDoubleTapEdit,
    handleTapSelect,
    itemH,
    itemW,
    panActive,
    pinchActive,
    rotActive,
    rotation,
    scale,
    setActiveInteraction,
    startRot,
    startScale,
    startX,
    startY,
  ]);

  const animStyle = useAnimatedStyle(() => {
    const tx = centerX.value - itemW.value / 2;
    const ty = centerY.value - itemH.value / 2;
    const deg = (rotation.value * 180) / Math.PI;
    return {
      transform: [
        { translateX: tx },
        { translateY: ty },
        { scale: scale.value },
        { rotate: `${deg}deg` },
      ],
    };
  });

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      if (width > 0) itemW.value = width;
      if (height > 0) itemH.value = height;
    },
    [itemH, itemW],
  );

  const visible = canvasSize.width > 0 && canvasSize.height > 0;

  const contentNode = (
    <Animated.View
      onLayout={handleLayout}
      collapsable={false}
      style={[
        st.overlayWrap,
        !visible && { opacity: 0 },
        editable && selected && st.selectedOutline,
        animStyle,
      ]}
    >
      {overlay.type === "emoji" ? (
        <SairaText style={st.emojiText}>{overlay.content}</SairaText>
      ) : (
        <View style={st.textStickerPill}>
          <SairaText
            style={[
              st.textStickerText,
              getOverlayFontStyle(overlay.font),
              { color: overlay.color || "#FFFFFF" },
            ]}
          >
            {overlay.content}
          </SairaText>
        </View>
      )}
    </Animated.View>
  );

  if (!editable) {
    return contentNode;
  }

  return <GestureDetector gesture={gesture}>{contentNode}</GestureDetector>;
});

type Props = {
  overlays: StoryOverlay[];
  editable?: boolean;
  selectedId?: string | null;
  onSelectOverlay?: (id: string | null) => void;
  onCommitTransform?: (id: string, patch: OverlayTransformPatch) => void;
  onDuplicateOverlay?: (id: string) => void;
  onDeleteOverlay?: (id: string) => void;
  onEditTextOverlay?: (overlay: StoryOverlay) => void;
  onNudgeScale?: (id: string, delta: number) => void;
  onResetTransform?: (id: string) => void;
  onInteractionChange?: (active: boolean) => void;
};

export const StoryOverlayStage = memo(function StoryOverlayStage({
  overlays,
  editable = false,
  selectedId = null,
  onSelectOverlay,
  onCommitTransform,
  onDuplicateOverlay,
  onDeleteOverlay,
  onEditTextOverlay,
  onNudgeScale,
  onResetTransform,
  onInteractionChange,
}: Props) {
  const [canvasSize, setCanvasSize] = useState<CanvasSize>({
    width: 0,
    height: 0,
  });

  const handleCanvasLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setCanvasSize((prev) =>
      Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
        ? prev
        : { width, height },
    );
  }, []);

  const handleSelect = useCallback(
    (id: string) => {
      onSelectOverlay?.(id);
    },
    [onSelectOverlay],
  );

  const selectedOverlay = useMemo(
    () => (editable && selectedId ? overlays.find((o) => o.id === selectedId) ?? null : null),
    [editable, overlays, selectedId],
  );

  if (!editable && (!overlays || overlays.length === 0)) {
    return null;
  }

  return (
    <View
      onLayout={handleCanvasLayout}
      pointerEvents={editable ? "box-none" : "none"}
      style={[StyleSheet.absoluteFill, st.stage]}
    >
      {editable && selectedId ? (
        <Pressable
          onPress={() => onSelectOverlay?.(null)}
          style={StyleSheet.absoluteFill}
          accessibilityLabel="Deselect sticker"
        />
      ) : null}

      {overlays.map((ov) => (
        <StoryOverlayItem
          key={ov.id}
          overlay={ov}
          canvasSize={canvasSize}
          editable={editable}
          selected={editable && selectedId === ov.id}
          onSelect={handleSelect}
          onEditText={onEditTextOverlay}
          onInteractionChange={onInteractionChange}
          onCommitTransform={onCommitTransform}
        />
      ))}

      {editable && selectedOverlay ? (
        <View style={st.hudContainer} pointerEvents="box-none">
          <View style={st.hudBar}>
            {selectedOverlay.type === "text" && onEditTextOverlay ? (
              <Pressable
                onPress={() => onEditTextOverlay(selectedOverlay)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Edit text sticker"
                style={st.hudBtn}
              >
                <Ionicons name="pencil" size={14} color="#FFFFFF" />
              </Pressable>
            ) : null}

            {onNudgeScale ? (
              <>
                <Pressable
                  onPress={() => onNudgeScale(selectedOverlay.id, -0.2)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Decrease sticker size"
                  style={st.hudBtn}
                >
                  <Ionicons name="remove" size={15} color="#FFFFFF" />
                </Pressable>
                <Pressable
                  onPress={() => onNudgeScale(selectedOverlay.id, 0.2)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Increase sticker size"
                  style={st.hudBtn}
                >
                  <Ionicons name="add" size={15} color="#FFFFFF" />
                </Pressable>
              </>
            ) : null}

            {onResetTransform ? (
              <Pressable
                onPress={() => onResetTransform(selectedOverlay.id)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Reset sticker rotation and size"
                style={st.hudBtn}
              >
                <Ionicons name="refresh" size={14} color="#FFFFFF" />
              </Pressable>
            ) : null}

            {onDuplicateOverlay ? (
              <Pressable
                onPress={() => onDuplicateOverlay(selectedOverlay.id)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Duplicate sticker"
                style={st.hudBtn}
              >
                <Ionicons name="copy-outline" size={14} color="#FFFFFF" />
              </Pressable>
            ) : null}

            {onDeleteOverlay ? (
              <Pressable
                onPress={() => onDeleteOverlay(selectedOverlay.id)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Delete sticker"
                style={[st.hudBtn, st.hudDeleteBtn]}
              >
                <Ionicons name="trash-outline" size={14} color="#FFFFFF" />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
});

const st = StyleSheet.create({
  stage: {
    zIndex: 12,
    overflow: "hidden",
  },
  overlayWrap: {
    position: "absolute",
    left: 0,
    top: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: RADIUS.global,
  },
  selectedOutline: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "rgba(255,255,255,0.92)",
    backgroundColor: "rgba(0,0,0,0.22)",
  },
  emojiText: {
    fontSize: 38,
    lineHeight: 44,
    includeFontPadding: false,
  },
  textStickerPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(0,0,0,0.44)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  textStickerText: {
    fontSize: 18,
    lineHeight: 24,
    textAlign: "center",
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    includeFontPadding: false,
  },
  hudContainer: {
    position: "absolute",
    top: 10,
    left: 10,
    right: 10,
    alignItems: "center",
    zIndex: 30,
  },
  hudBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(15,23,42,0.82)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  hudBtn: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  hudDeleteBtn: {
    backgroundColor: "rgba(239,68,68,0.85)",
  },
});
