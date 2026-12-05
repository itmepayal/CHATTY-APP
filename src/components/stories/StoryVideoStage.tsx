import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useVideoPlayer, VideoView } from "expo-video";
import { Text, fonts, secondaryFonts, usePalette } from "../ui";

type Props = {
  uri: string;
  thumbnailUrl?: string;
  paused: boolean;
  muted: boolean;
  nativeControls?: boolean;
  loop?: boolean;
  autoPlay?: boolean;
  contentFit?: "contain" | "cover" | "fill";
  onReady?: (durationSec: number) => void;
  onProgress?: (fraction: number, currentSec: number, durationSec: number) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
  onSkipNext?: () => void;
};

function normalizeVideoUri(raw: string): string | null {
  const clean = String(raw || "").trim();
  if (!clean) return null;
  if (
    clean.startsWith("http://") ||
    clean.startsWith("https://") ||
    clean.startsWith("file://") ||
    clean.startsWith("content://") ||
    clean.startsWith("ph://") ||
    clean.startsWith("assets-library://") ||
    clean.startsWith("/")
  ) {
    return clean.startsWith("/") ? `file://${clean}` : clean;
  }
  return null;
}

export function StoryVideoStage({
  uri,
  thumbnailUrl,
  paused,
  muted,
  nativeControls = false,
  loop = false,
  autoPlay = true,
  contentFit = "contain",
  onReady,
  onProgress,
  onEnd,
  onError,
  onSkipNext,
}: Props) {
  const p = usePalette();
  const validUri = useMemo(() => normalizeVideoUri(uri), [uri]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    validUri ? "loading" : "error",
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    validUri ? null : "Video source URL is invalid or missing.",
  );
  const [firstFrameRendered, setFirstFrameRendered] = useState(false);

  const onReadyRef = useRef(onReady);
  const onProgressRef = useRef(onProgress);
  const onEndRef = useRef(onEnd);
  const onErrorRef = useRef(onError);
  const mutedRef = useRef(muted);
  const pausedRef = useRef(paused);
  const loopRef = useRef(loop);
  const autoPlayRef = useRef(autoPlay);
  const endEmittedRef = useRef(false);

  useEffect(() => {
    onReadyRef.current = onReady;
    onProgressRef.current = onProgress;
    onEndRef.current = onEnd;
    onErrorRef.current = onError;
    mutedRef.current = muted;
    pausedRef.current = paused;
    loopRef.current = loop;
    autoPlayRef.current = autoPlay;
  });

  const player = useVideoPlayer(validUri, (inst) => {
    inst.loop = loopRef.current;
    inst.muted = mutedRef.current;
    inst.timeUpdateEventInterval = 0.05;
    inst.audioMixingMode = "auto";
  });

  useEffect(() => {
    endEmittedRef.current = false;
    setFirstFrameRendered(false);
    if (!validUri) {
      const msg = "Video source URL is invalid or missing.";
      setStatus("error");
      setErrorMessage(msg);
      onErrorRef.current?.(msg);
      return;
    }

    setErrorMessage(null);
    if (player.status === "readyToPlay") {
      setStatus("ready");
      onReadyRef.current?.(Number(player.duration) || 0);
    } else if (player.status === "error") {
      const msg = "Unable to play this video story.";
      setStatus("error");
      setErrorMessage(msg);
      onErrorRef.current?.(msg);
    } else {
      setStatus("loading");
    }
  }, [player, validUri]);

  useEffect(() => {
    try {
      player.loop = loop;
    } catch {}
  }, [player, loop]);

  useEffect(() => {
    try {
      player.muted = muted;
    } catch {}
  }, [player, muted]);

  useEffect(() => {
    if (!validUri) return;
    try {
      if (paused) {
        player.pause();
      } else if (status !== "error" && (autoPlay || status === "ready")) {
        player.play();
      }
    } catch {}
  }, [player, paused, status, autoPlay, validUri]);

  useEffect(() => {
    if (!validUri) return;

    const statusSub = player.addListener("statusChange", (evt) => {
      if (evt.status === "readyToPlay") {
        setStatus("ready");
        setErrorMessage(null);
        const dur = Number(player.duration) || 0;
        onReadyRef.current?.(dur);
        if (!pausedRef.current && autoPlayRef.current && !player.playing) {
          try {
            player.play();
          } catch {}
        }
      } else if (evt.status === "loading") {
        setStatus((prev) => (prev === "ready" ? prev : "loading"));
      } else if (evt.status === "error") {
        const msg = evt.error?.message || "Unable to play this video story.";
        setStatus("error");
        setErrorMessage(msg);
        onErrorRef.current?.(msg);
      }
    });

    const loadSub = player.addListener("sourceLoad", (evt) => {
      const dur = Number(evt.duration) || Number(player.duration) || 0;
      if (dur > 0) {
        onReadyRef.current?.(dur);
      }
    });

    const timeSub = player.addListener("timeUpdate", (evt) => {
      const dur = Number(player.duration) || 0;
      const cur = Number(evt.currentTime) || 0;
      if (dur > 0) {
        const fraction = Math.min(1, Math.max(0, cur / dur));
        onProgressRef.current?.(fraction, cur, dur);
      }
    });

    const endSub = player.addListener("playToEnd", () => {
      if (loopRef.current) return;
      if (endEmittedRef.current) return;
      endEmittedRef.current = true;
      onEndRef.current?.();
    });

    return () => {
      statusSub.remove();
      loadSub.remove();
      timeSub.remove();
      endSub.remove();
    };
  }, [player, validUri]);

  useEffect(() => {
    return () => {
      try {
        player.pause();
        player.muted = true;
      } catch {}
    };
  }, [player]);

  const handleRetry = useCallback(() => {
    if (!validUri) return;
    endEmittedRef.current = false;
    setStatus("loading");
    setErrorMessage(null);
    setFirstFrameRendered(false);
    const retryTarget =
      validUri.startsWith("http://") || validUri.startsWith("https://")
        ? `${validUri}${validUri.includes("?") ? "&" : "?"}_r=${Date.now()}`
        : validUri;
    try {
      player.replace(retryTarget);
      if (!pausedRef.current) {
        player.play();
      }
    } catch {
      setStatus("error");
      setErrorMessage("Retry failed. Please try again.");
    }
  }, [player, validUri]);

  const handleFirstFrame = useCallback(() => {
    setFirstFrameRendered(true);
    setStatus((prev) => (prev === "error" ? prev : "ready"));
    const dur = Number(player.duration) || 0;
    if (dur > 0) {
      onReadyRef.current?.(dur);
    }
  }, [player]);

  const showPoster =
    Boolean(thumbnailUrl) && (status === "loading" || !firstFrameRendered);

  return (
    <View style={st.wrap}>
      {validUri ? (
        <VideoView
          player={player}
          style={st.video}
          contentFit={contentFit}
          surfaceType="textureView"
          nativeControls={nativeControls}
          fullscreenOptions={{ enable: false }}
          allowsPictureInPicture={false}
          useExoShutter={false}
          playsInline
          onFirstFrameRender={handleFirstFrame}
        />
      ) : null}

      {showPoster ? (
        <Image
          source={{ uri: thumbnailUrl }}
          style={st.poster}
          contentFit={contentFit}
        />
      ) : null}

      {status === "loading" && validUri ? (
        <View style={st.overlayCenter} pointerEvents="none">
          <View style={st.loadingPill}>
            <ActivityIndicator size="small" color="#FFFFFF" />
          </View>
        </View>
      ) : null}

      {status === "error" ? (
        <View style={st.errorOverlay}>
          <Ionicons name="videocam-off-outline" size={38} color="#94A3B8" />
          <SairaText style={st.errorText}>
            {errorMessage || "Unable to play this video."}
          </SairaText>
          <View style={st.errorActions}>
            {validUri ? (
              <Pressable
                onPress={handleRetry}
                accessibilityRole="button"
                accessibilityLabel="Retry video playback"
                style={[st.actionBtn, { backgroundColor: p.primary }]}
              >
                <Ionicons name="refresh" size={14} color={p.onPrimary} />
                <SairaText style={[st.actionText, { color: p.onPrimary }]}>Retry</SairaText>
              </Pressable>
            ) : null}

            {onSkipNext ? (
              <Pressable
                onPress={onSkipNext}
                accessibilityRole="button"
                accessibilityLabel="Skip to next story"
                style={[st.actionBtn, { backgroundColor: "rgba(255,255,255,0.18)" }]}
              >
                <SairaText style={[st.actionText, { color: "#FFFFFF" }]}>Next</SairaText>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  wrap: {
    width: "100%",
    height: "100%",
    backgroundColor: "#05070B",
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
  },
  poster: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.92,
  },
  video: {
    width: "100%",
    height: "100%",
  },
  overlayCenter: {
    position: "absolute",
    zIndex: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingPill: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(15,23,42,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  errorOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(5,7,11,0.9)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 10,
    zIndex: 10,
  },
  errorText: {
    color: "#E2E8F0",
    fontFamily: secondaryFonts.medium,
    fontSize: 13,
    textAlign: "center",
  },
  errorActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.global,
  },
  actionText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
});
