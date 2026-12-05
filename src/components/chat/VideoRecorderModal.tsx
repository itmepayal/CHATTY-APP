import { RADIUS } from "../../theme/radius";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Modal, Pressable, StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import { VideoView, useVideoPlayer } from "expo-video";
import { useIsFocused } from "expo-router";
import { File } from "expo-file-system";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SairaText } from "../ui/SairaText";
import { fonts } from "../../theme/themes";
import { useChatTokens } from "./chatTokens";
import { MAX_MEDIA_FILE_SIZE, MAX_VIDEO_SECONDS, type ReactNativeUploadFile } from "../../lib/api/messages.api";

type Props = {
  visible: boolean;
  onClose: () => void;
  onSend: (file: ReactNativeUploadFile, duration: number, clientId: string, onProgress: (percent: number) => void) => Promise<void>;
};

type Phase = "starting" | "ready" | "recording" | "review" | "sending";

const formatDuration = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export default function VideoRecorderModal({ visible, onClose, onSend }: Props) {
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const isFocused = useIsFocused();
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [microphonePermission, requestMicrophonePermission] = useMicrophonePermissions();
  const cameraRef = useRef<CameraView>(null);
  const recordingPromise = useRef<Promise<{ uri: string } | undefined> | null>(null);
  const cancelled = useRef(false);
  const sending = useRef(false);
  const uriRef = useRef<string | null>(null);
  const clientIdRef = useRef<string | null>(null);
  const startedAt = useRef(0);
  const [phase, setPhase] = useState<Phase>("starting");
  const [facing, setFacing] = useState<"front" | "back">("back");
  const [cameraReady, setCameraReady] = useState(false);
  const [uri, setUri] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [fileSize, setFileSize] = useState(0);
  const [uploadProgress, setUploadProgress] = useState(0);
  const player = useVideoPlayer(uri, (instance) => { instance.loop = false; });

  const removeFile = useCallback((fileUri: string | null) => {
    if (!fileUri) return;
    try {
      const file = new File(fileUri);
      if (file.exists) file.delete();
    } catch {
      // Temporary cache cleanup should not block closing the recorder.
    }
  }, []);

  const initializeCamera = useCallback(async () => {
    if (!visible) return;
    cancelled.current = false;
    setPhase("starting");
    setCameraReady(false);
    const camera = cameraPermission?.granted
      ? cameraPermission
      : await requestCameraPermission();
    if (!camera.granted) {
      Alert.alert("Camera access needed", "Allow camera access in system settings to record a video message.");
      onClose();
      return;
    }
    if (cancelled.current) return;
    const microphone = microphonePermission?.granted
      ? microphonePermission
      : await requestMicrophonePermission();
    if (!microphone.granted) {
      Alert.alert("Microphone access needed", "Allow microphone access to include audio in your video message.");
      onClose();
      return;
    }
    if (cancelled.current) return;
    if (!cancelled.current) setPhase("ready");
  }, [cameraPermission, microphonePermission, onClose, requestCameraPermission, requestMicrophonePermission, visible]);

  const initializeCameraRef = useRef(initializeCamera);
  useEffect(() => {
    initializeCameraRef.current = initializeCamera;
  }, [initializeCamera]);

  useEffect(() => {
    if (!visible) return;
    const task = setTimeout(() => void initializeCameraRef.current(), 0);
    return () => clearTimeout(task);
  }, [visible]);

  const finishRecording = useCallback(async (discard: boolean) => {
    const pending = recordingPromise.current;
    if (!pending) return;
    cameraRef.current?.stopRecording();
    recordingPromise.current = null;
    try {
      const result = await pending;
      if (!result?.uri) throw new Error("The camera did not produce a video file.");
      if (discard || cancelled.current) {
        removeFile(result.uri);
        return;
      }
      const file = new File(result.uri);
      if (!file.exists || file.size <= 0) {
        removeFile(result.uri);
        throw new Error("The video recording was empty. Please try again.");
      }
      if (file.size > MAX_MEDIA_FILE_SIZE) {
        removeFile(result.uri);
        throw new Error("This video exceeds the 50 MB upload limit. Record a shorter clip.");
      }
      setUri(result.uri);
      uriRef.current = result.uri;
      setFileSize(file.size);
      setSeconds(Math.min(MAX_VIDEO_SECONDS, Math.max(seconds, Math.round((Date.now() - startedAt.current) / 1000))));
      setPhase("review");
    } catch (error) {
      if (!discard && !cancelled.current) {
        Alert.alert("Video recording failed", error instanceof Error ? error.message : "Please try again.");
        setPhase("ready");
      }
    }
  }, [removeFile, seconds]);

  const startRecording = useCallback(() => {
    if (phase !== "ready" || !cameraRef.current || recordingPromise.current) return;
    cancelled.current = false;
    setSeconds(0);
    startedAt.current = Date.now();
    setPhase("recording");
    let pending: Promise<{ uri: string } | undefined>;
    try {
      pending = cameraRef.current.recordAsync({
        maxDuration: MAX_VIDEO_SECONDS,
        maxFileSize: MAX_MEDIA_FILE_SIZE,
        progressUpdateInterval: 0.25,
      });
    } catch (error) {
      setPhase("ready");
      Alert.alert("Couldn't record video", error instanceof Error ? error.message : "Please try again.");
      return;
    }
    recordingPromise.current = pending;
    void pending.then((result) => {
      if (recordingPromise.current !== pending) return;
      recordingPromise.current = null;
      if (result?.uri && !cancelled.current) {
        const file = new File(result.uri);
        if (file.exists && file.size > 0 && file.size <= MAX_MEDIA_FILE_SIZE) {
          setUri(result.uri);
          uriRef.current = result.uri;
          setFileSize(file.size);
          setSeconds(Math.min(MAX_VIDEO_SECONDS, Math.max(seconds, Math.round((Date.now() - startedAt.current) / 1000))));
          setPhase("review");
          return;
        }
        removeFile(result.uri);
        Alert.alert("Video unavailable", "The clip was empty or exceeded the 50 MB upload limit.");
      }
      if (!cancelled.current) setPhase("ready");
    }).catch((error) => {
      recordingPromise.current = null;
      if (!cancelled.current) {
        Alert.alert("Couldn't record video", error instanceof Error ? error.message : "Check camera and microphone access.");
        setPhase("ready");
      }
    });
  }, [phase, removeFile, seconds]);

  useEffect(() => {
    if (phase !== "recording") return;
    const timer = setInterval(() => {
      setSeconds(Math.min(MAX_VIDEO_SECONDS, Math.floor((Date.now() - startedAt.current) / 1000)));
    }, 250);
    return () => clearInterval(timer);
  }, [phase]);

  const discardRecording = useCallback(async () => {
    if (sending.current) return;
    cancelled.current = true;
    player.pause();
    await finishRecording(true);
    removeFile(uri);
    uriRef.current = null;
    setUri(null);
    setFileSize(0);
    setSeconds(0);
    if (visible) setPhase("ready");
  }, [finishRecording, player, removeFile, uri, visible]);

  const close = useCallback(async () => {
    await discardRecording();
    onClose();
  }, [discardRecording, onClose]);

  const sendRecording = useCallback(async () => {
    if (!uri || sending.current || phase !== "review") return;
    const file = new File(uri);
    if (!file.exists || file.size <= 0 || file.size > MAX_MEDIA_FILE_SIZE) {
      Alert.alert("Video unavailable", "Record another clip and try again.");
      return;
    }
    sending.current = true;
    setUploadProgress(0);
    setPhase("sending");
    player.pause();
    try {
      clientIdRef.current ||= `cid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      await onSend({ uri, name: file.name || `video-${Date.now()}.mp4`, type: "video/mp4", size: file.size || fileSize }, Math.max(1, seconds), clientIdRef.current, setUploadProgress);
      removeFile(uri);
      uriRef.current = null;
      setUri(null);
      onClose();
    } catch {
      sending.current = false;
      setPhase("review");
    }
  }, [fileSize, onClose, onSend, phase, player, removeFile, seconds, uri]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" && visible) void close();
    });
    return () => sub.remove();
  }, [close, visible]);

  useEffect(() => {
    if (!visible || isFocused) return;
    const task = setTimeout(() => void close(), 0);
    return () => clearTimeout(task);
  }, [close, isFocused, visible]);

  useEffect(() => () => {
    cancelled.current = true;
    player.pause();
    const pending = recordingPromise.current;
    if (pending) {
      cameraRef.current?.stopRecording();
      void pending.then((result) => removeFile(result?.uri ?? null)).catch(() => {});
    }
    removeFile(uriRef.current);
  }, [player, removeFile]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => void close()} statusBarTranslucent>
      <View style={[styles.root, { backgroundColor: tokens.bg }]}>
        {(phase === "review" || phase === "sending") && uri ? (
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls fullscreenOptions={{ enable: true }} />
        ) : visible && phase !== "starting" ? (
          <CameraView
            key={facing}
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            mode="video"
            mute={false}
            videoQuality="480p"
            videoBitrate={1_000_000}
            onCameraReady={() => setCameraReady(true)}
            onRecordingProgress={(event) => setSeconds(Math.min(Math.floor(event.duration), MAX_VIDEO_SECONDS))}
            onMountError={(event) => {
              Alert.alert("Camera unavailable", event.message || "Chatty couldn't open the camera.");
              onClose();
            }}
          />
        ) : null}

        <View style={[styles.top, { paddingTop: insets.top + 10 }]}>
          <View style={styles.topRow}>
            <Pressable onPress={() => void close()} accessibilityRole="button" accessibilityLabel="Close video recorder" style={[styles.roundButton, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
              <Ionicons name="close" size={22} color={tokens.text} />
            </Pressable>
            <View style={[styles.timerPill, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
              {phase === "recording" && <View style={[styles.dot, { backgroundColor: tokens.danger }]} />}
              <SairaText style={[styles.timer, { color: tokens.text }]}>{phase === "starting" ? "Opening camera…" : formatDuration(seconds)}</SairaText>
            </View>
            {phase === "ready" ? (
              <Pressable onPress={() => { setCameraReady(false); setFacing((value) => value === "front" ? "back" : "front"); }} accessibilityRole="button" accessibilityLabel="Switch front or rear camera" style={[styles.roundButton, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
                <Ionicons name="camera-reverse-outline" size={21} color={tokens.text} />
              </Pressable>
            ) : <View style={styles.roundButton} />}
          </View>
        </View>

        {phase === "starting" && <View style={styles.loading}><ActivityIndicator size="large" color={tokens.primary} /></View>}

        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 18) + 8, backgroundColor: tokens.bg }]}>
          {phase === "review" || phase === "sending" ? (
            <>
              <SairaText style={[styles.hint, { color: tokens.textSecondary }]}>{formatDuration(seconds)} · {(fileSize / 1024 / 1024).toFixed(1)} MB</SairaText>
              <View style={styles.reviewRow}>
                <Pressable onPress={() => void discardRecording()} accessibilityRole="button" accessibilityLabel="Delete video recording" style={[styles.secondaryButton, { borderColor: tokens.border, backgroundColor: tokens.card }]}>
                  <Ionicons name="trash-outline" size={18} color={tokens.danger} />
                  <SairaText style={[styles.secondaryText, { color: tokens.text }]}>Delete</SairaText>
                </Pressable>
                <Pressable onPress={() => void sendRecording()} disabled={phase === "sending"} accessibilityRole="button" accessibilityLabel="Send video message" style={[styles.sendButton, { backgroundColor: tokens.primary }]}>
                  {phase === "sending" ? <ActivityIndicator size="small" color={tokens.onPrimary} /> : <Ionicons name="send" size={17} color={tokens.onPrimary} />}
                  <SairaText style={[styles.sendText, { color: tokens.onPrimary }]}>{phase === "sending" ? `Uploading ${Math.round(uploadProgress)}%` : "Send"}</SairaText>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <SairaText style={[styles.hint, { color: tokens.textSecondary }]}>{phase === "recording" ? "Recording video with microphone audio" : `Record a video · max ${MAX_VIDEO_SECONDS}s`}</SairaText>
              <Pressable onPress={() => phase === "recording" ? void finishRecording(false) : startRecording()} disabled={phase === "starting" || (phase === "ready" && !cameraReady)} accessibilityRole="button" accessibilityLabel={phase === "recording" ? "Stop video recording" : "Start video recording"} style={[styles.recordButton, { backgroundColor: phase === "recording" ? tokens.danger : tokens.primary }]}>
                <Ionicons name={phase === "recording" ? "stop" : "videocam"} size={23} color={tokens.onPrimary} />
              </Pressable>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 1, paddingHorizontal: 16 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  roundButton: { width: 44, height: 44, borderRadius: RADIUS.full, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  timerPill: { minHeight: 38, paddingHorizontal: 14, borderRadius: RADIUS.global, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 8 },
  timer: { fontSize: 13, fontFamily: fonts.semiBold },
  dot: { width: 9, height: 9, borderRadius: RADIUS.full },
  loading: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  bottom: { position: "absolute", bottom: 0, left: 0, right: 0, alignItems: "center", paddingTop: 18, paddingHorizontal: 20, gap: 14 },
  hint: { textAlign: "center", fontSize: 13 },
  recordButton: { width: 66, height: 66, borderRadius: RADIUS.full, alignItems: "center", justifyContent: "center" },
  reviewRow: { flexDirection: "row", width: "100%", gap: 10 },
  secondaryButton: { flex: 1, minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.global, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  secondaryText: { fontSize: 14, fontFamily: fonts.semiBold },
  sendButton: { flex: 1, minHeight: 48, borderRadius: RADIUS.global, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  sendText: { fontSize: 14, fontFamily: fonts.semiBold },
});
