import React, { Suspense, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Animated,
  Modal,
  PanResponder,
  Pressable,
  StatusBar,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/themes";
import { callingStore, useCallingState } from "../../lib/calls/callingStore";

const formatDuration = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
const CallMediaView = React.lazy(() => import("./CallMediaView"));

function DraggableLocalPreview({
  insetsTop,
  insetsBottom,
  immersive,
  borderColor,
  backgroundColor,
  localStream,
  cameraEnabled,
  camera,
  surfaceColor,
  mutedColor,
}: {
  insetsTop: number;
  insetsBottom: number;
  immersive: boolean;
  borderColor: string;
  backgroundColor: string;
  localStream: NonNullable<ReturnType<typeof useCallingState>["localStream"]> | null;
  cameraEnabled: boolean;
  camera: "front" | "back";
  surfaceColor: string;
  mutedColor: string;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [previewPan] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const [previewAnchor, setPreviewAnchor] = useState({ x: 0, y: 0 });

  const previewBounds = useMemo(
    () => ({
      minX: Math.min(0, -(windowWidth - 104 - 36)),
      maxX: 0,
      minY: 0,
      maxY: Math.max(
        80,
        windowHeight - (insetsTop + 68) - Math.max(insetsBottom, 14) - 154 - 160,
      ),
    }),
    [insetsBottom, insetsTop, windowHeight, windowWidth],
  );

  const previewPanResponder = useMemo(() => {
    const clampPoint = (dx: number, dy: number) => ({
      x: Math.max(previewBounds.minX, Math.min(previewBounds.maxX, previewAnchor.x + dx)),
      y: Math.max(previewBounds.minY, Math.min(previewBounds.maxY, previewAnchor.y + dy)),
    });
    return PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) =>
        Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4,
      onPanResponderMove: (_, gesture) => {
        previewPan.setValue(clampPoint(gesture.dx, gesture.dy));
      },
      onPanResponderRelease: (_, gesture) => {
        const next = clampPoint(gesture.dx, gesture.dy);
        previewPan.setValue(next);
        setPreviewAnchor(next);
      },
      onPanResponderTerminate: (_, gesture) => {
        const next = clampPoint(gesture.dx, gesture.dy);
        previewPan.setValue(next);
        setPreviewAnchor(next);
      },
    });
  }, [previewAnchor, previewBounds, previewPan]);

  return (
    <Animated.View
      {...previewPanResponder.panHandlers}
      style={[
        styles.localPreviewWrap,
        {
          top: insetsTop + 68,
          borderColor,
          backgroundColor,
          transform: previewPan.getTranslateTransform(),
        },
      ]}
    >
      {localStream && cameraEnabled ? (
        <Suspense fallback={<View style={styles.previewPlaceholder}><Ionicons name="videocam" size={22} color={mutedColor} /></View>}>
          <CallMediaView stream={localStream} style={styles.preview} mirror={camera === "front"} />
        </Suspense>
      ) : (
        <View style={[styles.previewPlaceholder, { backgroundColor: surfaceColor }]}>
          <Ionicons name="videocam-off" size={24} color={immersive ? "#FFFFFF" : mutedColor} />
          <SairaText style={[styles.previewOffText, { color: immersive ? "#FFFFFF" : mutedColor }]}>Camera off</SairaText>
        </View>
      )}
    </Animated.View>
  );
}

export function CallOverlay() {
  const call = useCallingState();
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const [clock, setClock] = useState(() => Date.now());
  const [minimizedCallId, setMinimizedCallId] = useState<string | null>(null);
  const [pulse] = useState(() => new Animated.Value(0));
  const minimized = !!call.callId && minimizedCallId === call.callId;

  useEffect(() => {
    if (call.phase !== "connected" || !call.connectedAt) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [call.phase, call.connectedAt]);

  useEffect(() => {
    if (call.phase === "idle") return;
    if (call.phase !== "ringing" && call.phase !== "calling" && call.phase !== "connecting") return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1200, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1200, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [call.phase, pulse]);

  const isIncoming = call.phase === "ringing" && call.direction === "incoming";
  const isVideo = call.type === "video";
  const hasRemoteVideo = Boolean(
    call.remoteStream?.getVideoTracks().some(
      (track) => track.readyState === "live" && track.enabled,
    ),
  );
  const immersive = isVideo && hasRemoteVideo;
  const elapsed = call.connectedAt
    ? Math.max(0, Math.floor((Math.max(clock, call.connectedAt) - call.connectedAt) / 1000))
    : 0;
  const status = useMemo(() => {
    switch (call.phase) {
      case "calling": return call.localStream ? "Calling" : isVideo ? "Requesting microphone and camera" : "Requesting microphone";
      case "ringing": return isIncoming ? `Incoming ${isVideo ? "video" : "voice"} call` : "Ringing";
      case "connecting": return !call.localStream ? isVideo ? "Requesting microphone and camera" : "Requesting microphone" : "Connecting…";
      case "connected": return formatDuration(elapsed);
      case "reconnecting": return "Reconnecting…";
      case "error": return call.error || "Call failed";
      default: return "Preparing call…";
    }
  }, [call.error, call.localStream, call.phase, elapsed, isIncoming, isVideo]);
  const surface = immersive ? "#000000" : palette.bg;
  const foreground = immersive ? "#FFFFFF" : palette.text;
  const secondary = immersive ? "rgba(255,255,255,0.76)" : palette.text2;
  const peerName = call.peer?.name || "Contact";
  const peerAvatar = call.peer?.avatar || undefined;
  const audioRouteUi: {
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    active: boolean;
  } =
    call.audioRoute === "bluetooth"
      ? { icon: "bluetooth", label: "Bluetooth", active: true }
      : call.audioRoute === "wired"
        ? { icon: "headset", label: "Headset", active: true }
        : call.audioRoute === "speaker"
          ? { icon: "volume-high", label: "Speaker on", active: true }
          : { icon: "volume-medium", label: "Speaker", active: false };
  const peerMediaBadges: string[] = [];
  if (call.isHeld) {
    peerMediaBadges.push(call.heldBy === "me" ? "Call on hold" : "On hold by contact");
  }
  if (call.silenced) {
    peerMediaBadges.push("Silenced");
  }
  if (call.phase === "connected" && call.peerMuted) {
    peerMediaBadges.push("Contact muted");
  }
  if (call.phase === "connected" && isVideo && !call.peerCameraEnabled) {
    peerMediaBadges.push("Contact camera off");
  }
  const endCall = () => callingStore.end();
  const minimize = () => {
    if (call.callId) setMinimizedCallId(call.callId);
  };

  if (call.phase === "idle") return null;

  if (minimized) {
    return (
      <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Return to ${isVideo ? "video" : "voice"} call with ${peerName}`}
          onPress={() => setMinimizedCallId(null)}
          style={[styles.miniCall, { bottom: Math.max(insets.bottom, 12) + 76, backgroundColor: palette.card, borderColor: palette.line }]}
        >
          <View style={[styles.miniIcon, { backgroundColor: palette.primary }]}>
            <Ionicons name={isVideo ? "videocam" : "call"} size={17} color={palette.onPrimary} />
          </View>
          <View style={styles.miniCopy}>
            <SairaText style={[styles.miniName, { color: palette.text }]} numberOfLines={1}>{peerName}</SairaText>
            <SairaText style={[styles.miniStatus, { color: palette.muted }]}>{call.phase === "connected" ? formatDuration(elapsed) : status}</SairaText>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="End call" hitSlop={10} onPress={endCall} style={[styles.miniEnd, { backgroundColor: palette.danger }]}>
            <Ionicons name="call" size={16} color={palette.onDanger} style={styles.hangupIcon} />
          </Pressable>
      </Pressable>
    );
  }

  const accept = () => {
    void callingStore.accept().catch((error) =>
      Alert.alert("Could not accept call", error instanceof Error ? error.message : "Check microphone or camera permissions and try again."),
    );
  };
  const callBack = () => {
    const peer = call.peer;
    const type = call.type;
    callingStore.end();
    if (!peer) return;
    void callingStore.startCall(peer, type).catch((error) =>
      Alert.alert("Could not start call", error instanceof Error ? error.message : "Please try again."),
    );
  };

  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={minimize}>
      <StatusBar barStyle={immersive || palette.isDarkBg ? "light-content" : "dark-content"} />
      <View style={[styles.root, { paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 14) + 16, backgroundColor: surface }]}>
        {immersive ? <Suspense fallback={null}><CallMediaView stream={call.remoteStream!} style={StyleSheet.absoluteFill} /></Suspense> : null}

        <View style={[styles.topBar, { paddingTop: 4 }]}>
          <Pressable onPress={minimize} accessibilityRole="button" accessibilityLabel="Minimize call" style={[styles.minimizeButton, { backgroundColor: immersive ? "rgba(0,0,0,0.36)" : palette.surface }]}>
            <Ionicons name="chevron-down" size={22} color={foreground} />
          </Pressable>
          <View style={[styles.callBadge, { backgroundColor: immersive ? "rgba(0,0,0,0.38)" : palette.surface }]}>
            <Ionicons name={isVideo ? "videocam" : "call"} size={15} color={immersive ? "#FFFFFF" : palette.primary} />
            <SairaText style={[styles.callBadgeText, { color: foreground }]}>{isVideo ? "Video call" : "Voice call"}</SairaText>
          </View>
          <View style={styles.topSpacer} />
        </View>

        {isVideo ? (
          <DraggableLocalPreview
            key={call.callId || "none"}
            insetsTop={insets.top}
            insetsBottom={insets.bottom}
            immersive={immersive}
            borderColor={immersive ? "rgba(255,255,255,0.42)" : palette.line}
            backgroundColor={palette.card}
            localStream={call.localStream}
            cameraEnabled={call.cameraEnabled}
            camera={call.camera}
            surfaceColor={immersive ? "#22252B" : palette.surface}
            mutedColor={palette.muted}
          />
        ) : null}

        {!immersive ? (
          <View style={styles.identity}>
            <View style={styles.avatarStage}>
              {(call.phase === "ringing" || call.phase === "calling" || call.phase === "connecting") ? (
                <Animated.View style={[styles.pulseRing, { borderColor: alpha(palette.primary, 0.5), opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0.08] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.32] }) }] }]} />
              ) : null}
              <Avatar name={peerName} uri={peerAvatar} tint={[palette.primary, palette.onPrimary]} size={116} />
            </View>
            <SairaText style={[styles.name, { color: foreground }]} numberOfLines={1}>{peerName}</SairaText>
            <View style={styles.statusRow}>
              <View style={[styles.statusDot, { backgroundColor: call.phase === "connected" ? palette.online : call.phase === "error" ? palette.danger : palette.primary }]} />
              <SairaText style={[styles.status, { color: secondary }]}>{status}</SairaText>
            </View>
            {call.phase === "connected" && call.type === "audio" ? <SairaText style={[styles.connectionHint, { color: palette.muted }]}>Secure connection</SairaText> : null}
            {call.phase === "connected" && isVideo && !call.remoteStream ? <SairaText style={[styles.connectionHint, { color: palette.muted }]}>Waiting for the other participant’s video</SairaText> : null}
            {peerMediaBadges.length > 0 ? (
              <View style={styles.badgeRow}>
                {peerMediaBadges.map((badge) => (
                  <View key={badge} style={[styles.statePill, { backgroundColor: palette.surface, borderColor: palette.line }]}>
                    <SairaText style={[styles.statePillText, { color: palette.text2 }]}>{badge}</SairaText>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : (
          <View style={[styles.remoteCaption, { top: insets.top + 70 }]}>
            <SairaText style={styles.remoteName}>{peerName}</SairaText>
            <SairaText style={styles.remoteStatus}>{status}</SairaText>
            {peerMediaBadges.length > 0 ? (
              <View style={styles.badgeRowLeft}>
                {peerMediaBadges.map((badge) => (
                  <View key={badge} style={[styles.statePill, { backgroundColor: "rgba(0,0,0,0.48)", borderColor: "rgba(255,255,255,0.22)" }]}>
                    <SairaText style={[styles.statePillText, { color: "#FFFFFF" }]}>{badge}</SairaText>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        )}

        {!!call.error && call.phase !== "error" ? <SairaText style={[styles.inlineError, { color: immersive ? "#FFE4E6" : palette.danger }]}>{call.error}</SairaText> : null}

        <View style={[styles.controlPanel, { backgroundColor: immersive ? "rgba(14,16,20,0.72)" : palette.card, borderColor: immersive ? "rgba(255,255,255,0.12)" : palette.line, marginBottom: 4 }]}>
          <View style={styles.controlGrid}>
            {isIncoming ? (
              <>
                <Control icon="call" label="Decline" background={palette.danger} foreground={palette.onDanger} onPress={() => callingStore.reject()} hangup />
                <Control icon={isVideo ? "videocam" : "call"} label={`Accept ${isVideo ? "video" : "voice"} call`} background={palette.online} foreground="#FFFFFF" onPress={accept} />
              </>
            ) : call.phase === "error" ? (
              <>
                <Control icon="close" label="Close" background={immersive ? "rgba(255,255,255,0.16)" : palette.surface} foreground={foreground} onPress={endCall} />
                {call.permissionDenied ? (
                  <Control icon="settings-outline" label="Settings" background={palette.primary} foreground={palette.onPrimary} onPress={() => void callingStore.openAppSettings()} />
                ) : call.peer ? (
                  <Control icon={isVideo ? "videocam" : "call"} label="Call back" background={palette.primary} foreground={palette.onPrimary} onPress={callBack} />
                ) : null}
              </>
            ) : (call.phase === "calling" || call.phase === "connecting") && !call.localStream ? (
              <Control icon="call" label="Cancel" background={palette.danger} foreground={palette.onDanger} onPress={endCall} hangup />
            ) : (
              <>
                <Control icon={call.muted ? "mic-off" : "mic"} label={call.muted ? "Unmute" : "Mute"} active={call.muted} immersive={immersive} onPress={() => callingStore.toggleMute()} />
                {isVideo ? <Control icon={call.cameraEnabled ? "videocam" : "videocam-off"} label={call.cameraEnabled ? "Camera off" : "Camera on"} active={!call.cameraEnabled} immersive={immersive} onPress={() => callingStore.toggleCamera()} /> : null}
                {isVideo ? <Control icon="camera-reverse" label="Switch camera" immersive={immersive} onPress={() => void callingStore.switchCamera()} /> : null}
                {call.phase === "connected" ? (
                  <Control
                    icon={call.isHeld ? "play" : "pause"}
                    label={call.heldBy === "peer" ? "On hold" : call.isHeld ? "Resume" : "Hold"}
                    active={call.isHeld}
                    immersive={immersive}
                    onPress={() => callingStore.toggleHold()}
                  />
                ) : null}
                <Control icon={audioRouteUi.icon} label={audioRouteUi.label} active={audioRouteUi.active} immersive={immersive} onPress={() => callingStore.toggleSpeaker()} />
                <Control icon="call" label="End call" background={palette.danger} foreground={palette.onDanger} onPress={endCall} hangup />
              </>
            )}
          </View>
          {!isIncoming && call.phase !== "error" && call.phase !== "connected" ? <SairaText style={[styles.helpText, { color: secondary }]}>{status}</SairaText> : null}
        </View>
      </View>
    </Modal>
  );
}

function Control({
  icon,
  label,
  onPress,
  active = false,
  immersive = false,
  background,
  foreground,
  hangup = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  active?: boolean;
  immersive?: boolean;
  background?: string;
  foreground?: string;
  hangup?: boolean;
}) {
  const palette = usePalette();
  const bg = background ?? (active ? (immersive ? "#FFFFFF" : palette.primary) : immersive ? "rgba(255,255,255,0.16)" : palette.surface);
  const fg = foreground ?? (active ? (immersive ? "#101216" : palette.onPrimary) : immersive ? "#FFFFFF" : palette.text);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }} style={({ pressed }) => [styles.control, { opacity: pressed ? 0.78 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] }]}>
      <View style={[styles.controlCircle, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={23} color={fg} style={hangup ? styles.hangupIcon : undefined} />
      </View>
      <SairaText style={[styles.controlLabel, { color: immersive ? "#FFFFFF" : palette.text2 }]} numberOfLines={1}>{label}</SairaText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20 },
  topBar: { width: "100%", flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  minimizeButton: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  callBadge: { flexDirection: "row", alignItems: "center", gap: 7, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  callBadgeText: { fontFamily: fonts.medium, fontSize: 13 },
  topSpacer: { width: 42 },
  identity: { alignItems: "center", justifyContent: "center", gap: 12, width: "100%", paddingHorizontal: 24, marginTop: -18 },
  avatarStage: { width: 150, height: 150, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  pulseRing: { position: "absolute", width: 138, height: 138, borderRadius: 69, borderWidth: 2 },
  name: { maxWidth: "100%", fontFamily: fonts.semiBold, fontSize: 29, lineHeight: 36, textAlign: "center", includeFontPadding: false },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 24 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  status: { fontFamily: fonts.medium, fontSize: 15, textAlign: "center" },
  connectionHint: { fontFamily: fonts.regular, fontSize: 12, marginTop: 2 },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 4 },
  badgeRowLeft: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  statePill: { borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingVertical: 4 },
  statePillText: { fontFamily: fonts.medium, fontSize: 11, includeFontPadding: false },
  localPreviewWrap: { position: "absolute", right: 18, zIndex: 2, borderRadius: 18, overflow: "hidden", borderWidth: 1, elevation: 8 },
  preview: { width: 104, height: 154, backgroundColor: "#20242B" },
  previewPlaceholder: { width: 104, height: 154, alignItems: "center", justifyContent: "center", gap: 6 },
  previewOffText: { fontFamily: fonts.medium, fontSize: 10 },
  remoteCaption: { position: "absolute", left: 22, right: 140, gap: 2 },
  remoteName: { color: "#FFFFFF", fontFamily: fonts.semiBold, fontSize: 19, textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 8 },
  remoteStatus: { color: "rgba(255,255,255,0.8)", fontFamily: fonts.medium, fontSize: 13, textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 8 },
  inlineError: { fontFamily: fonts.medium, textAlign: "center", paddingHorizontal: 18 },
  controlPanel: { width: "100%", maxWidth: 420, borderRadius: 30, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingTop: 18, paddingBottom: 14, gap: 10 },
  controlGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "flex-start", columnGap: 10, rowGap: 14 },
  control: { minWidth: 62, maxWidth: 72, alignItems: "center", gap: 7, paddingHorizontal: 2 },
  controlCircle: { width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center" },
  controlLabel: { fontFamily: fonts.medium, fontSize: 10.5, lineHeight: 14, textAlign: "center", includeFontPadding: false },
  hangupIcon: { transform: [{ rotate: "135deg" }] },
  helpText: { fontFamily: fonts.regular, fontSize: 12, textAlign: "center" },
  miniCall: { position: "absolute", zIndex: 99, left: 14, right: 14, minHeight: 62, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 9, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 10, elevation: 9, shadowColor: "#000000", shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 5 } },
  miniIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  miniCopy: { flex: 1, gap: 1 },
  miniName: { fontFamily: fonts.semiBold, fontSize: 13 },
  miniStatus: { fontFamily: fonts.medium, fontSize: 11 },
  miniEnd: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
});
