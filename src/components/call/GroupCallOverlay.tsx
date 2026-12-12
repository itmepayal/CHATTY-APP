import React, { Suspense, useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Avatar, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { fonts } from "../../theme/themes";
import { alpha } from "../../theme/theme";
import { groupCallingStore, useGroupCallingState, type GroupCallParticipant } from "../../lib/calls/groupCallingStore";

const CallMediaView = React.lazy(() => import("./CallMediaView"));
const clockText = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

function Control({ icon, label, onPress, active = false, danger = false }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; active?: boolean; danger?: boolean }) {
  const palette = usePalette();
  const backgroundColor = danger ? palette.danger : active ? palette.primary : alpha(palette.text, 0.1);
  const color = danger ? palette.onDanger : active ? palette.onPrimary : palette.text;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.control, { backgroundColor, opacity: pressed ? 0.78 : 1 }]}>
      <Ionicons name={icon} size={22} color={color} />
      <SairaText style={[styles.controlLabel, { color: palette.text2 }]}>{label}</SairaText>
    </Pressable>
  );
}

function ParticipantTile({ person, local, videoCall, palette, width, speaking = false }: { person: GroupCallParticipant; local?: boolean; videoCall: boolean; palette: ReturnType<typeof usePalette>; width: number; speaking?: boolean }) {
  const hasVideo = videoCall && person.video && person.stream?.getVideoTracks().some((track) => track.readyState === "live" && track.enabled);
  return (
    <View style={[styles.tile, { width, backgroundColor: palette.card, borderColor: speaking ? palette.primary : palette.line, borderWidth: speaking ? 2 : StyleSheet.hairlineWidth }]}>
      {hasVideo && person.stream ? (
        <Suspense fallback={<View style={styles.videoPlaceholder} />}>
          <CallMediaView stream={person.stream} style={StyleSheet.absoluteFill} mirror={local} />
        </Suspense>
      ) : (
        <View style={[styles.avatarStage, { backgroundColor: palette.surface }]}>
          <Avatar name={person.fullName} uri={person.avatar || undefined} size={72} tint={[palette.primary, palette.onPrimary]} />
          {videoCall && <Ionicons name="videocam-off" size={16} color={palette.muted} style={styles.cameraOff} />}
        </View>
      )}
      <View style={[styles.namePlate, { backgroundColor: alpha("#000000", 0.55) }]}>
        <SairaText numberOfLines={1} style={styles.participantName}>{local ? "You" : person.fullName}</SairaText>
        {!person.audio && <Ionicons name="mic-off" size={14} color="#FFFFFF" />}
        {speaking && <Ionicons name="volume-high" size={14} color="#FFFFFF" />}
        {person.connection !== "connected" && !local && <Ionicons name="sync" size={14} color="#FFFFFF" />}
      </View>
    </View>
  );
}

export function GroupCallOverlay() {
  const call = useGroupCallingState();
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const [now, setNow] = useState(() => Date.now());
  const visible = call.incoming !== null || call.phase !== "idle";
  const participants = useMemo(() => Object.values(call.participants), [call.participants]);
  const participantCount = participants.length + (call.localStream ? 1 : 0);
  const videoCall = call.type === "video";
  const tiles = useMemo(() => {
    const local = call.localStream ? [{
      userId: call.localUserId || "local",
      fullName: "You",
      avatar: "",
      audio: !call.muted,
      video: call.cameraEnabled,
      connection: "connected" as const,
      stream: call.localStream,
    }] : [];
    return [...local, ...participants];
  }, [call.cameraEnabled, call.localStream, call.localUserId, call.muted, participants]);

  useEffect(() => {
    if (!call.connectedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [call.connectedAt]);

  const elapsed = call.connectedAt ? Math.max(0, Math.floor((now - call.connectedAt) / 1000)) : 0;
  const status = call.phase === "connected" ? clockText(elapsed)
    : call.phase === "reconnecting" ? "Reconnecting…"
      : call.phase === "failed" ? call.error || "Call failed"
        : call.phase === "ended" ? call.error || "Call ended"
          : call.phase === "initiating" ? "Starting call…"
            : call.phase === "joining" ? "Joining call…"
              : "Connecting…";
  const tileWidth = Math.min(width - 36, tiles.length <= 1 ? width - 36 : (width - 30) / 2);

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={() => call.incoming ? groupCallingStore.dismissIncoming() : groupCallingStore.leave()} statusBarTranslucent>
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
        {call.incoming && call.phase === "idle" ? (
          <View style={styles.incoming}>
            <View style={[styles.groupIcon, { backgroundColor: palette.surface }]}>
              <Avatar name={call.incoming.groupName} size={96} tint={[palette.primary, palette.onPrimary]} />
            </View>
            <SairaText style={[styles.title, { color: palette.text }]}>{call.incoming.groupName}</SairaText>
            <SairaText style={[styles.subtitle, { color: palette.text2 }]}>{call.incoming.starter.fullName} started a group {call.incoming.type} call</SairaText>
            <View style={styles.incomingActions}>
              <Control icon="close" label="Not now" danger onPress={groupCallingStore.dismissIncoming} />
              <Control icon="call" label="Join" active onPress={() => {
                void groupCallingStore.joinCall(call.incoming!.groupId, call.incoming!.groupName, "", call.incoming!.callId)
                  .catch((error) => console.warn("[GroupCalling] Join failed", error));
              }} />
            </View>
            <SairaText style={[styles.hint, { color: palette.muted }]}>Calls can be joined while Chatty is open. Background group-call alerts are not configured.</SairaText>
          </View>
        ) : (
          <>
            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <SairaText style={[styles.title, { color: palette.text }]} numberOfLines={1}>{call.groupName || "Group call"}</SairaText>
                <SairaText style={[styles.subtitle, { color: call.phase === "reconnecting" ? palette.danger : palette.text2 }]}>{status} · {participantCount} {participantCount === 1 ? "participant" : "participants"}</SairaText>
              </View>
              {call.groupAvatar ? <Avatar name={call.groupName} uri={call.groupAvatar} size={42} tint={[palette.primary, palette.onPrimary]} /> : null}
            </View>

            {videoCall ? (
              <ScrollView contentContainerStyle={styles.videoGrid}>
                {tiles.map((person) => <ParticipantTile key={person.userId} person={person} local={person.userId === call.localUserId || person.userId === "local"} videoCall palette={palette} width={tileWidth} speaking={person.userId === call.activeSpeakerId} />)}
                {tiles.length === 0 && <SairaText style={{ color: palette.text2 }}>Waiting for participants…</SairaText>}
              </ScrollView>
            ) : (
              <ScrollView contentContainerStyle={styles.voiceGrid}>
                {call.localStream && <ParticipantTile person={{ userId: call.localUserId || "local", fullName: "You", avatar: "", audio: !call.muted, video: false, connection: "connected", stream: call.localStream }} local videoCall={false} palette={palette} width={width - 40} />}
                {participants.map((person) => <ParticipantTile key={person.userId} person={person} videoCall={false} palette={palette} width={width - 40} speaking={person.userId === call.activeSpeakerId} />)}
                {!participantCount && <SairaText style={{ color: palette.text2 }}>Waiting for participants…</SairaText>}
              </ScrollView>
            )}

            {!!call.error && <SairaText style={[styles.error, { color: palette.danger }]}>{call.error}</SairaText>}
            {call.phase === "ended" || call.phase === "failed" ? (
              <Pressable onPress={groupCallingStore.clearStatus} style={[styles.closeButton, { backgroundColor: palette.primary }]}><SairaText style={{ color: palette.onPrimary, fontFamily: fonts.semiBold }}>Close</SairaText></Pressable>
            ) : (
              <View style={styles.controls}>
                <Control icon={call.muted ? "mic-off" : "mic"} label={call.muted ? "Unmute" : "Mute"} active={call.muted} onPress={groupCallingStore.toggleMute} />
                {videoCall && <Control icon={call.cameraEnabled ? "videocam" : "videocam-off"} label={call.cameraEnabled ? "Camera" : "Camera off"} active={!call.cameraEnabled} onPress={groupCallingStore.toggleCamera} />}
                {videoCall && <Control icon="camera-reverse" label="Switch" onPress={() => void groupCallingStore.switchCamera()} />}
                <Control icon={call.speaker ? "volume-high" : "volume-medium"} label={call.speaker ? "Speaker" : "Earpiece"} active={call.speaker} onPress={() => void groupCallingStore.toggleSpeaker()} />
                <Control icon="call" label="Leave" danger onPress={groupCallingStore.leave} />
              </View>
            )}
          </>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { minHeight: 72, paddingHorizontal: 20, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "rgba(127,127,127,0.25)" },
  title: { fontFamily: fonts.semiBold, fontSize: 21 },
  subtitle: { fontFamily: fonts.regular, fontSize: 13, marginTop: 4 },
  videoGrid: { flexGrow: 1, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignContent: "center", gap: 10, padding: 10 },
  voiceGrid: { flexGrow: 1, justifyContent: "center", alignItems: "center", gap: 12, padding: 20 },
  tile: { height: 220, borderRadius: 20, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, justifyContent: "center", alignItems: "center" },
  videoPlaceholder: { ...StyleSheet.absoluteFill },
  avatarStage: { ...StyleSheet.absoluteFill, justifyContent: "center", alignItems: "center" },
  cameraOff: { position: "absolute", right: 12, top: 12 },
  namePlate: { position: "absolute", left: 8, right: 8, bottom: 8, minHeight: 34, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  participantName: { color: "#FFFFFF", fontFamily: fonts.medium, fontSize: 13, flex: 1 },
  controls: { minHeight: 110, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 20, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(127,127,127,0.2)" },
  control: { minWidth: 62, minHeight: 60, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 9, alignItems: "center", justifyContent: "center", gap: 5 },
  controlLabel: { fontFamily: fonts.medium, fontSize: 11 },
  incoming: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 28, gap: 18 },
  groupIcon: { width: 124, height: 124, borderRadius: 62, justifyContent: "center", alignItems: "center" },
  incomingActions: { flexDirection: "row", justifyContent: "center", gap: 38, marginTop: 24 },
  hint: { maxWidth: 320, textAlign: "center", fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, marginTop: 22 },
  error: { textAlign: "center", marginHorizontal: 20, marginBottom: 10, fontFamily: fonts.medium },
  closeButton: { alignSelf: "center", minWidth: 120, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 24, marginBottom: 24 },
});
