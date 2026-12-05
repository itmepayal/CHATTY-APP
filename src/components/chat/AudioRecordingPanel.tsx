import { RADIUS } from "../../theme/radius";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Linking, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { File } from "expo-file-system";
import { useIsFocused } from "expo-router";
import { SairaText } from "../ui/SairaText";
import { fonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";
import { MAX_MEDIA_FILE_SIZE, MAX_VOICE_SECONDS, type ReactNativeUploadFile } from "../../lib/api/messages.api";

type Props = {
  onCancel: () => void;
  onSend: (file: ReactNativeUploadFile, duration: number, clientId: string, onProgress: (percent: number) => void) => Promise<void>;
};

const formatDuration = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function audioMime(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "3gp") return "audio/3gpp";
  if (ext === "webm" || ext === "weba") return "audio/webm";
  if (ext === "ogg" || ext === "opus") return "audio/ogg";
  return "audio/mp4";
}

async function waitForRecordingFile(uri: string, timeoutMs = 1_500) {
  const file = new File(uri);
  const deadline = Date.now() + timeoutMs;
  // Android can resolve stop just before finalized file metadata is visible.
  do {
    if (file.exists && file.size > 0) return file;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() < deadline);
  return file;
}

export function AudioRecordingPanel({ onCancel, onSend }: Props) {
  const tokens = useChatTokens();
  const isFocused = useIsFocused();
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
    directory: "cache",
  });
  const recording = useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<"starting" | "recording" | "review" | "sending">("starting");
  const [uri, setUri] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [uploadProgress, setUploadProgress] = useState(0);
  const cancelled = useRef(false);
  const started = useRef(false);
  const recorderPrepared = useRef(false);
  const recorderStarted = useRef(false);
  const stopping = useRef(false);
  const sending = useRef(false);
  const startedAt = useRef(0);
  const uriRef = useRef<string | null>(null);
  const clientIdRef = useRef<string | null>(null);
  const previewPlayer = useAudioPlayer(uri);
  const previewStatus = useAudioPlayerStatus(previewPlayer);

  const removeFile = useCallback((fileUri: string | null) => {
    if (!fileUri) return;
    try {
      const file = new File(fileUri);
      if (file.exists) file.delete();
    } catch {
      // Cache files are disposable; failure to clean one should not block chat.
    }
  }, []);

  const stopRecorder = useCallback(async (keep: boolean) => {
    if (stopping.current) return;
    stopping.current = true;
    try {
      // Finalize any started session even if native state changed to paused
      // after an interruption.
      if (recorderStarted.current || (recorderPrepared.current && recorder.isRecording)) {
        await recorder.stop();
        recorderStarted.current = false;
        recorderPrepared.current = false;
      }
      const recordedUri = recorder.uri?.trim() || null;
      if (!keep || cancelled.current || !recordedUri) {
        removeFile(recordedUri);
        return;
      }
      const file = await waitForRecordingFile(recordedUri);
      const elapsed = Math.max(
        Math.round(recorder.currentTime),
        Math.round((Date.now() - startedAt.current) / 1000),
      );
      if (!file.exists || file.size <= 0 || elapsed < 1) {
        removeFile(recordedUri);
        throw new Error("The recording was empty. Please try again.");
      }
      setUri(recordedUri);
      uriRef.current = recordedUri;
      setDuration(Math.min(elapsed, MAX_VOICE_SECONDS));
      setPhase("review");
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      stopping.current = false;
    }
  }, [recorder, removeFile]);

  const startRecording = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (cancelled.current) return;
      if (!permission.granted) {
        if (permission.canAskAgain) {
          Alert.alert("Microphone access needed", "Chatty needs microphone access to record a voice message.", [
            { text: "OK", onPress: onCancel },
          ]);
        } else {
          Alert.alert("Enable microphone access", "Microphone access is turned off for Chatty. Open Settings to allow voice recording.", [
            { text: "Cancel", style: "cancel", onPress: onCancel },
            { text: "Open Settings", onPress: () => { onCancel(); void Linking.openSettings(); } },
          ]);
        }
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, interruptionMode: "doNotMix" });
      await recorder.prepareToRecordAsync();
      recorderPrepared.current = true;
      if (cancelled.current) {
        await stopRecorder(false);
        return;
      }
      startedAt.current = Date.now();
      recorder.record();
      recorderStarted.current = true;
      setPhase("recording");
    } catch (error) {
      await stopRecorder(false).catch(() => {});
      Alert.alert("Couldn't start recording", error instanceof Error ? error.message : "Check microphone access and try again.");
      onCancel();
    }
  }, [onCancel, recorder, stopRecorder]);

  useEffect(() => {
    const task = setTimeout(() => void startRecording(), 0);
    return () => clearTimeout(task);
  }, [startRecording]);

  useEffect(() => {
    if (recording.durationMillis >= MAX_VOICE_SECONDS * 1000 && phase === "recording") {
      void stopRecorder(true).catch((error) => Alert.alert("Recording failed", error.message));
    }
  }, [phase, recording.durationMillis, stopRecorder]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" && phase !== "review" && phase !== "sending") {
        cancelled.current = true;
        void stopRecorder(false).finally(onCancel);
      }
    });
    return () => sub.remove();
  }, [onCancel, phase, stopRecorder]);

  useEffect(() => () => {
    cancelled.current = true;
    if (recorderStarted.current || recorder.isRecording) {
      void recorder.stop().then(() => removeFile(recorder.uri)).catch((error) => {
        if (__DEV__) console.warn("Failed to finalize voice recording during cleanup", error);
      });
    } else {
      removeFile(uriRef.current);
    }
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  // Keep previewPlayer out of these dependencies: useAudioPlayer replaces its
  // native player when `uri` changes, which must not trigger recording cleanup.
  }, [recorder, removeFile]);

  const cancelRecording = useCallback(async () => {
    if (sending.current) return;
    cancelled.current = true;
    previewPlayer.pause();
    await stopRecorder(false).catch(() => {});
    removeFile(uri);
    uriRef.current = null;
    onCancel();
  }, [onCancel, previewPlayer, removeFile, stopRecorder, uri]);

  useEffect(() => {
    if (isFocused) return;
    const task = setTimeout(() => void cancelRecording(), 0);
    return () => clearTimeout(task);
  }, [cancelRecording, isFocused]);

  const finishRecording = useCallback(async () => {
    if (phase !== "recording") return;
    try {
      await stopRecorder(true);
    } catch (error) {
      Alert.alert("Recording failed", error instanceof Error ? error.message : "Please try again.");
      await cancelRecording();
    }
  }, [cancelRecording, phase, stopRecorder]);

  const sendRecording = useCallback(async () => {
    if (!uri || sending.current || phase !== "review") return;
    const file = await waitForRecordingFile(uri);
    if (!file.exists || file.size <= 0) {
      Alert.alert("Recording unavailable", "Record another voice message and try again.");
      return;
    }
    if (file.size > MAX_MEDIA_FILE_SIZE) {
      Alert.alert("Recording too large", "This recording exceeds the 50 MB upload limit.");
      return;
    }
    sending.current = true;
    setUploadProgress(0);
    setPhase("sending");
    previewPlayer.pause();
    try {
      clientIdRef.current ||= `cid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      await onSend({ uri, name: file.name || `voice-${Date.now()}.m4a`, type: audioMime(file.name), size: file.size }, duration, clientIdRef.current, setUploadProgress);
      removeFile(uri);
      uriRef.current = null;
      onCancel();
    } catch (error) {
      if (__DEV__) console.warn("Voice message upload failed; keeping the recording for retry", error);
      sending.current = false;
      setPhase("review");
    }
  }, [duration, onCancel, onSend, phase, previewPlayer, removeFile, uri]);

  const elapsed = phase === "recording"
    ? Math.min(Math.floor(recording.durationMillis / 1000), MAX_VOICE_SECONDS)
    : duration;
  const progress = previewStatus.duration > 0
    ? Math.min(previewStatus.currentTime / previewStatus.duration, 1)
    : 0;

  return (
    <View style={[styles.wrap, { backgroundColor: tokens.composerInputBg, borderColor: tokens.divider }]}>
      <Pressable onPress={() => void cancelRecording()} accessibilityRole="button" accessibilityLabel="Delete voice recording" disabled={phase === "sending"} style={styles.control}>
        <Ionicons name="trash-outline" size={20} color={tokens.danger} />
      </Pressable>
      <View style={styles.center}>
        <View style={styles.statusRow}>
          {phase === "recording" ? <View style={[styles.dot, { backgroundColor: tokens.danger }]} /> : null}
          <SairaText style={[styles.timer, { color: tokens.text }]}>
            {phase === "starting" ? "Starting…" : phase === "sending" ? `Uploading ${Math.round(uploadProgress)}%` : formatDuration(elapsed)}
          </SairaText>
          {phase === "review" && <SairaText style={[styles.caption, { color: tokens.muted }]}>Voice message</SairaText>}
          {phase === "recording" && (
            <View style={styles.meter} accessibilityLabel="Microphone audio level">
              {Array.from({ length: 16 }, (_, index) => {
                const level = Math.max(0, Math.min(1, (recording.metering ?? -55) + 55) / 55);
                const height = 4 + level * (5 + (index % 4) * 3);
                return <View key={index} style={[styles.meterBar, { height, backgroundColor: tokens.primary }]} />;
              })}
            </View>
          )}
          {phase === "review" && (
            <Pressable onPress={() => { if (previewStatus.playing) previewPlayer.pause(); else previewPlayer.play(); }} accessibilityRole="button" accessibilityLabel={previewStatus.playing ? "Pause voice preview" : "Play voice preview"} style={[styles.play, { backgroundColor: tokens.primary }]}>
              <Ionicons name={previewStatus.playing ? "pause" : "play"} size={16} color={tokens.onPrimary} />
            </Pressable>
          )}
        </View>
        {phase === "review" && <View style={[styles.progressTrack, { backgroundColor: tokens.divider }]}><View style={[styles.progressFill, { backgroundColor: tokens.primary, width: `${progress * 100}%` }]} /></View>}
        {phase === "starting" && <ActivityIndicator size="small" color={tokens.primary} />}
      </View>
      <Pressable
        onPress={() => phase === "recording" ? void finishRecording() : void sendRecording()}
        accessibilityRole="button"
        accessibilityLabel={phase === "recording" ? "Stop recording" : "Send voice message"}
        disabled={phase === "starting" || phase === "sending"}
        style={[styles.send, { backgroundColor: tokens.primary, opacity: phase === "starting" || phase === "sending" ? 0.6 : 1 }]}
      >
        {phase === "sending" ? <ActivityIndicator size="small" color={tokens.onPrimary} /> : <Ionicons name={phase === "recording" ? "stop" : "send"} size={17} color={tokens.onPrimary} />}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { minHeight: 52, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.global, flexDirection: "row", alignItems: "center", gap: 8, padding: 5 },
  control: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  center: { flex: 1, minWidth: 0, gap: 4 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 },
  dot: { width: 9, height: 9, borderRadius: RADIUS.full },
  timer: { fontSize: 13, fontFamily: fonts.semiBold, minWidth: 36 },
  caption: { flex: 1, fontSize: 12 },
  meter: { flex: 1, height: 26, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 2 },
  meterBar: { width: 2, minHeight: 3, borderRadius: RADIUS.full },
  play: { width: 32, height: 32, borderRadius: RADIUS.full, alignItems: "center", justifyContent: "center" },
  progressTrack: { height: 3, borderRadius: RADIUS.full, overflow: "hidden" },
  progressFill: { height: "100%" },
  send: { width: 40, height: 40, borderRadius: RADIUS.full, alignItems: "center", justifyContent: "center" },
});
