import { RADIUS } from "../../theme/radius";
import React, { useEffect } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { VideoView, useVideoPlayer } from "expo-video";
import { SairaText } from "../ui/SairaText";
import { fonts } from "../../theme/themes";
import { useChatTokens, formatDuration } from "./chatTokens";

export function RecordedAudioMessage({ uri, duration, uploadProgress }: { uri: string; duration: number; uploadProgress?: number }) {
  const tokens = useChatTokens();
  const player = useAudioPlayer(uri, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);

  useEffect(() => () => player.pause(), [player]);

  const progress = status.duration > 0
    ? Math.min(status.currentTime / status.duration, 1)
    : 0;
  const shownDuration = status.duration > 0 ? status.duration : duration;
  const uploading = typeof uploadProgress === "number";

  return (
    <View style={[styles.audio, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
      <Pressable
        onPress={() => status.playing ? player.pause() : player.play()}
        disabled={!status.isLoaded || uploading}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? "Pause voice message" : "Play voice message"}
        style={[styles.play, { backgroundColor: tokens.primary, opacity: status.isLoaded && !uploading ? 1 : 0.72 }]}
      >
        {uploading
          ? <ActivityIndicator size="small" color={tokens.onPrimary} />
          : !status.isLoaded && status.isBuffering
          ? <ActivityIndicator size="small" color={tokens.onPrimary} />
          : <Ionicons name={status.playing ? "pause" : "play"} size={17} color={tokens.onPrimary} />}
      </Pressable>
      <View style={styles.audioInfo}>
        <SairaText style={[styles.title, { color: tokens.text }]}>{uploading ? `Uploading ${Math.round(uploadProgress)}%` : "Voice message"}</SairaText>
        <View style={[styles.track, { backgroundColor: tokens.divider }]}>
          <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: tokens.primary }]} />
        </View>
        <SairaText style={[styles.duration, { color: tokens.muted }]}>
          {status.playing || status.currentTime > 0
            ? formatDuration(Math.max(0, Math.ceil(status.currentTime)))
            : formatDuration(shownDuration)}
        </SairaText>
      </View>
    </View>
  );
}

export function RecordedVideoMessage({ uri, duration, uploadProgress }: { uri: string; duration: number; uploadProgress?: number }) {
  const tokens = useChatTokens();
  const player = useVideoPlayer(uri, (instance) => { instance.loop = false; });
  return (
    <View style={[styles.video, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls
        fullscreenOptions={{ enable: true }}
        accessibilityLabel={`Video message, ${formatDuration(duration)}`}
      />
      {typeof uploadProgress === "number" && (
        <View style={[styles.uploading, { backgroundColor: tokens.card }]} pointerEvents="auto">
          <ActivityIndicator size="small" color={tokens.primary} />
          <SairaText style={[styles.title, { color: tokens.text }]}>
            Uploading video · {Math.round(uploadProgress)}%
          </SairaText>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  audio: { width: 248, maxWidth: "100%", minHeight: 66, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.global, paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  play: { width: 38, height: 38, borderRadius: RADIUS.full, alignItems: "center", justifyContent: "center" },
  audioInfo: { flex: 1, minWidth: 0, gap: 4 },
  title: { fontSize: 12, fontFamily: fonts.semiBold },
  track: { height: 3, borderRadius: RADIUS.full, overflow: "hidden" },
  fill: { height: "100%" },
  duration: { fontSize: 10, alignSelf: "flex-end" },
  video: { width: 248, maxWidth: "100%", aspectRatio: 16 / 9, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.global, overflow: "hidden" },
  uploading: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 8 },
});
