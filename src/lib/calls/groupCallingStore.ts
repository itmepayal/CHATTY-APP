import React from "react";
import type {
  MediaStream as WebRtcMediaStream,
  RTCIceCandidate,
  RTCPeerConnection,
} from "react-native-webrtc";
import { authState } from "../storage/authState";
import { callsApi } from "../api/calls.api";
import { notificationSocket } from "../realtime/notificationSocket";
import { acquireNativeCallMedia, getNativeWebRtcModule, setNativeCallAudioRoute, startNativeCallAudioSession, stopNativeCallAudioSession } from "./callingStore";
import { claimCallSession, releaseCallSession } from "./callSessionCoordinator";
import { GROUP_CALL_EVENTS, type GroupCallType, type GroupCallPeerPayload, type GroupCallStartAck, type GroupCallStatusAck, type GroupCallJoinAck, type GroupCallSignalPayload } from "./groupCallProtocol";

export type { GroupCallType } from "./groupCallProtocol";
export type GroupCallPhase =
  | "idle"
  | "incoming"
  | "initiating"
  | "joining"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "ended"
  | "failed";

export type GroupCallParticipant = {
  userId: string;
  fullName: string;
  avatar: string;
  audio: boolean;
  video: boolean;
  connection: RTCPeerConnectionState | "new";
  stream: WebRtcMediaStream | null;
};

export type GroupCallState = {
  phase: GroupCallPhase;
  callId: string | null;
  groupId: string | null;
  groupName: string;
  groupAvatar: string;
  type: GroupCallType;
  localUserId: string | null;
  localStream: WebRtcMediaStream | null;
  participants: Record<string, GroupCallParticipant>;
  muted: boolean;
  cameraEnabled: boolean;
  camera: "front" | "back";
  speaker: boolean;
  connectedAt: number | null;
  activeSpeakerId: string | null;
  error: string | null;
  incoming: GroupCallInvitation | null;
};

export type GroupCallInvitation = {
  callId: string;
  groupId: string;
  groupName: string;
  type: GroupCallType;
  hostId: string;
  starter: { userId: string; fullName: string; avatar: string };
};

type GroupCallPeer = GroupCallPeerPayload;

const emptyState: GroupCallState = {
  phase: "idle",
  callId: null,
  groupId: null,
  groupName: "",
  groupAvatar: "",
  type: "audio",
  localUserId: null,
  localStream: null,
  participants: {},
  muted: false,
  cameraEnabled: false,
  camera: "front",
  speaker: false,
  connectedAt: null,
  activeSpeakerId: null,
  error: null,
  incoming: null,
};

let state = emptyState;
const subscribers = new Set<() => void>();
const pcs = new Map<string, RTCPeerConnection>();
const remoteStreams = new Map<string, WebRtcMediaStream>();
const pendingIce = new Map<string, RTCIceCandidate[]>();
const receivedIceKeys = new Map<string, Set<string>>();
const ignoredOffers = new Set<string>();
const signalingQueue = new Map<string, Promise<void>>();
let socketUnsubscribe: (() => void) | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let speakerTimer: ReturnType<typeof setInterval> | null = null;
let speakerScanInFlight = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
let makingOffer = new Set<string>();
let authUnsubscribe: (() => void) | null = null;
let currentUserId: string | null = null;

const setState = (patch: Partial<GroupCallState>) => {
  state = { ...state, ...patch };
  for (const listener of subscribers) {
    try { listener(); } catch (error) { console.error("[GroupCalling] State listener failed", error); }
  }
};
const emit = (event: string, payload: unknown) => notificationSocket.emitEvent(event, payload);
const emitAck = <T,>(event: string, payload: unknown) =>
  notificationSocket.emitWithAck<T>(event, payload, 10_000);
const current = (callId: string, token = generation) =>
  token === generation && state.callId === callId && state.phase !== "idle";

function participant(userId: string, values: Partial<GroupCallParticipant> = {}): GroupCallParticipant {
  return {
    userId,
    fullName: "User",
    avatar: "",
    audio: true,
    video: state.type === "video",
    connection: "new",
    stream: null,
    ...values,
  };
}

function patchParticipant(userId: string, patch: Partial<GroupCallParticipant>) {
  if (!state.callId || userId === state.localUserId) return;
  const existing = state.participants[userId] || participant(userId);
  setState({ participants: { ...state.participants, [userId]: { ...existing, ...patch } } });
}

function closePeer(userId: string) {
  const pc = pcs.get(userId);
  const remote = remoteStreams.get(userId);
  remote?.getTracks().forEach((track) => {
    try { track.stop(); } catch (error) { console.warn("[GroupCalling] Remote track cleanup failed", error); }
  });
  if (pc) {
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    try { pc.close(); } catch (error) { console.warn("[GroupCalling] Peer close failed", error); }
    pcs.delete(userId);
  }
  remoteStreams.delete(userId);
  pendingIce.delete(userId);
  receivedIceKeys.delete(userId);
  ignoredOffers.delete(userId);
  makingOffer.delete(userId);
  signalingQueue.delete(userId);
  if (pcs.size === 0 && speakerTimer) {
    clearInterval(speakerTimer);
    speakerTimer = null;
    if (state.activeSpeakerId) setState({ activeSpeakerId: null });
  }
}

function closeMedia() {
  for (const userId of [...pcs.keys()]) closePeer(userId);
  state.localStream?.getTracks().forEach((track) => {
    try { track.stop(); } catch (error) { console.warn("[GroupCalling] Local track stop failed", error); }
  });
  if (heartbeat) clearInterval(heartbeat);
  if (speakerTimer) clearInterval(speakerTimer);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  heartbeat = null;
  speakerTimer = null;
  reconnectTimer = null;
  void stopNativeCallAudioSession().catch((error) => console.warn("[GroupCalling] Audio session cleanup failed", error));
}

function reset(phase: "idle" | "ended" | "failed" = "idle", error: string | null = null) {
  generation += 1;
  closeMedia();
  releaseCallSession("group");
  state = phase === "idle" ? { ...emptyState } : { ...emptyState, phase, error };
  for (const listener of subscribers) {
    try { listener(); } catch (cause) { console.error("[GroupCalling] State listener failed", cause); }
  }
}

function heartbeatStart(callId: string) {
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = setInterval(() => {
    if (current(callId)) emit(GROUP_CALL_EVENTS.heartbeat, { callId });
  }, 15_000);
}

function startSpeakerDetection() {
  if (speakerTimer) return;
  speakerTimer = setInterval(() => {
    if (speakerScanInFlight || !state.callId) return;
    speakerScanInFlight = true;
    void (async () => {
      let loudestId: string | null = null;
      let loudestLevel = 0.035;
      for (const [userId, pc] of pcs) {
        if (typeof pc.getStats !== "function") continue;
        try {
          const report: any = await pc.getStats();
          const entries: any[] = [];
          if (typeof report?.forEach === "function") report.forEach((value: any) => entries.push(value));
          else if (typeof report?.values === "function") entries.push(...report.values());
          for (const stat of entries) {
            if ((stat.type !== "inbound-rtp" && stat.type !== "inboundrtp") || (stat.kind || stat.mediaType) !== "audio") continue;
            const level = Number(stat.audioLevel);
            if (Number.isFinite(level) && level > loudestLevel) {
              loudestLevel = level;
              loudestId = userId;
            }
          }
        } catch (error) {
          console.info(`[GroupCalling] Audio level stats unavailable for ${userId}`, error);
        }
      }
      if (state.activeSpeakerId !== loudestId) setState({ activeSpeakerId: loudestId });
    })().finally(() => { speakerScanInFlight = false; });
  }, 800);
}

function enqueue(userId: string, task: () => Promise<void>) {
  const previous = signalingQueue.get(userId) || Promise.resolve();
  const next = previous.catch(() => undefined).then(task).catch((error) => {
    console.warn(`[GroupCalling] Signaling from ${userId} failed`, error);
  });
  signalingQueue.set(userId, next);
  return next;
}

async function createPeer(userId: string, callId: string, token: number) {
  const existing = pcs.get(userId);
  if (existing) return existing;
  const rtc = await getNativeWebRtcModule();
  if (!current(callId, token) || !state.localStream) throw new Error("The group call ended during peer setup.");
  const iceServers = await callsApi.getIceServers();
  if (!current(callId, token)) throw new Error("The group call ended during peer setup.");
  const pc = new rtc.RTCPeerConnection({ iceServers });
  pcs.set(userId, pc);
  startSpeakerDetection();
  state.localStream.getTracks().forEach((track) => pc.addTrack(track, state.localStream!));

  if (state.type === "video" && !state.localStream.getVideoTracks().length) {
    pc.addTransceiver("video", { direction: "recvonly" });
  }

  pc.onicecandidate = ({ candidate }: any) => {
    if (candidate && current(callId, token) && pcs.get(userId) === pc) {
      emit(GROUP_CALL_EVENTS.signal, { callId, to: userId, data: { candidate: candidate.toJSON() } });
    }
  };
  pc.ontrack = ({ streams, track }: any) => {
    if (!current(callId, token) || pcs.get(userId) !== pc) return;
    let stream = streams?.[0] as WebRtcMediaStream | undefined;
    if (!stream) {
      stream = remoteStreams.get(userId) || new rtc.MediaStream();
      if (!stream.getTracks().some((item: any) => item.id === track.id)) stream.addTrack(track);
    }
    remoteStreams.set(userId, stream);
    patchParticipant(userId, { stream });
  };
  pc.onconnectionstatechange = () => {
    if (!current(callId, token) || pcs.get(userId) !== pc) return;
    const connection = pc.connectionState;
    patchParticipant(userId, { connection });
    if (connection === "connected") {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      setState({ phase: "connected", connectedAt: state.connectedAt || Date.now(), error: null });
    } else if (connection === "disconnected") {
      setState({ phase: "reconnecting" });
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        if (current(callId, token) && pc.connectionState === "disconnected") {
          setState({ error: `Connection to ${state.participants[userId]?.fullName || "a participant"} was lost.` });
        }
      }, 20_000);
    } else if (connection === "failed") {
      setState({ phase: "reconnecting" });
      void enqueue(userId, async () => {
        if (!current(callId, token) || pc.signalingState === "closed") return;
        try {
          makingOffer.add(userId);
          const offer = await pc.createOffer({ iceRestart: true });
          await pc.setLocalDescription(offer);
          emit(GROUP_CALL_EVENTS.signal, { callId, to: userId, data: { description: pc.localDescription } });
        } catch (error) {
          console.warn("[GroupCalling] ICE restart failed", error);
        } finally { makingOffer.delete(userId); }
      });
    }
  };
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === "failed") {
      console.warn(`[GroupCalling] ICE connection failed for ${userId}`);
    }
  };
  return pc;
}

async function offerTo(userId: string, callId: string, token: number) {
  await enqueue(userId, async () => {
    const pc = await createPeer(userId, callId, token);
    if (!current(callId, token) || pc.signalingState !== "stable") return;
    makingOffer.add(userId);
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (current(callId, token)) {
        emit(GROUP_CALL_EVENTS.signal, { callId, to: userId, data: { description: pc.localDescription } });
      }
    } finally { makingOffer.delete(userId); }
  });
}

async function flushIce(userId: string, pc: RTCPeerConnection) {
  const queued = pendingIce.get(userId) || [];
  pendingIce.delete(userId);
  for (const candidate of queued) {
    try { await pc.addIceCandidate(candidate); }
    catch (error) { console.warn("[GroupCalling] Queued ICE candidate rejected", error); }
  }
}

async function handleSignal(payload: GroupCallSignalPayload) {
  const callId = String(payload?.callId || "");
  const from = String(payload?.from || "");
  const data = payload?.data;
  if (!from || !data || !current(callId)) return;
  const token = generation;
  await enqueue(from, async () => {
    const rtc = await getNativeWebRtcModule();
    let pc = await createPeer(from, callId, token);
    if (data.candidate) {
      const rawCandidate = data.candidate;
      const candidateKey = [rawCandidate.candidate, rawCandidate.sdpMid, rawCandidate.sdpMLineIndex, rawCandidate.usernameFragment].join("|");
      const seen = receivedIceKeys.get(from) || new Set<string>();
      if (seen.has(candidateKey)) return;
      seen.add(candidateKey);
      receivedIceKeys.set(from, seen);
      const candidate = new rtc.RTCIceCandidate(data.candidate as any);
      if (!pc.remoteDescription) {
        const queue = pendingIce.get(from) || [];
        queue.push(candidate);
        pendingIce.set(from, queue);
      } else {
        try { await pc.addIceCandidate(candidate); }
        catch (error) {
          if (!ignoredOffers.has(from)) console.warn("[GroupCalling] ICE candidate rejected", error);
        }
      }
      return;
    }
    const description = data.description;
    if (!description || typeof description.sdp !== "string" || !["offer", "answer"].includes(String(description.type))) return;
    const offerCollision = description.type === "offer" && (makingOffer.has(from) || pc.signalingState !== "stable");
    const polite = String(state.localUserId || "") > from;
    if (offerCollision && !polite) {
      ignoredOffers.add(from);
      return;
    }
    ignoredOffers.delete(from);
    try {
      if (offerCollision && polite && pc.signalingState !== "stable") {
        await pc.setLocalDescription({ type: "rollback" } as any);
      }
      await pc.setRemoteDescription(new rtc.RTCSessionDescription(description as any));
      await flushIce(from, pc);
      if (description.type === "offer") {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (current(callId, token)) {
          emit(GROUP_CALL_EVENTS.signal, { callId, to: from, data: { description: pc.localDescription } });
        }
      }
    } catch (error) {
      console.error("[GroupCalling] SDP negotiation failed", error);
    }
  });
}

function applyPeers(peers: GroupCallPeer[]) {
  const next = { ...state.participants };
  for (const peer of peers) {
    if (!peer.userId || peer.userId === state.localUserId) continue;
    next[peer.userId] = participant(peer.userId, {
      ...next[peer.userId],
      fullName: peer.fullName || next[peer.userId]?.fullName || "User",
      avatar: peer.avatar || next[peer.userId]?.avatar || "",
      audio: typeof peer.audio === "boolean" ? peer.audio : next[peer.userId]?.audio ?? true,
      video: typeof peer.video === "boolean" ? peer.video : next[peer.userId]?.video ?? state.type === "video",
    });
  }
  setState({ participants: next });
}

async function handleSocketEvent(eventName: string, payload: any) {
  if (eventName === GROUP_CALL_EVENTS.incoming) {
    const callId = String(payload?.callId || "");
    const groupId = String(payload?.groupId || "");
    if (!callId || !groupId || state.incoming?.callId === callId || state.callId === callId) return;
    if (state.phase !== "idle" || !claimCallSession("group")) return;
    setState({ incoming: {
      callId,
      groupId,
      groupName: String(payload.groupName || "Group"),
      type: payload.type === "video" ? "video" : "audio",
      hostId: String(payload.hostId || ""),
      starter: {
        userId: String(payload.starter?.userId || ""),
        fullName: String(payload.starter?.fullName || "Someone"),
        avatar: String(payload.starter?.avatar || ""),
      },
    } });
    return;
  }
  if (eventName === GROUP_CALL_EVENTS.peerJoined && current(String(payload?.callId || ""))) {
    const uid = String(payload.userId || "");
    if (uid && uid !== state.localUserId) applyPeers([{ userId: uid, fullName: payload.fullName, avatar: payload.avatar, audio: payload.audio, video: payload.video }]);
    return;
  }
  if (eventName === GROUP_CALL_EVENTS.signal) return handleSignal(payload);
  if (eventName === GROUP_CALL_EVENTS.media && current(String(payload?.callId || ""))) {
    const uid = String(payload.userId || "");
    if (uid) patchParticipant(uid, {
      audio: typeof payload.audio === "boolean" ? payload.audio : true,
      video: typeof payload.video === "boolean" ? payload.video : true,
    });
    return;
  }
  if (eventName === GROUP_CALL_EVENTS.peerLeft && current(String(payload?.callId || ""))) {
    const uid = String(payload.userId || "");
    if (uid) {
      closePeer(uid);
      const participants = { ...state.participants };
      delete participants[uid];
      setState({ participants });
    }
    return;
  }
  if (eventName === GROUP_CALL_EVENTS.ended) {
    if (state.incoming?.callId === String(payload?.callId || "")) {
      setState({ incoming: null });
      releaseCallSession("group");
    } else if (current(String(payload?.callId || ""))) {
      reset("ended", String(payload.reason || "Call ended."));
    }
    return;
  }
  if (eventName === GROUP_CALL_EVENTS.joinedElsewhere && current(String(payload?.callId || ""))) {
    reset("failed", "This account joined the group call on another device.");
    return;
  }
  if (eventName === GROUP_CALL_EVENTS.kick && current(String(payload?.callId || ""))) {
    reset("ended", "You were removed from the group call.");
  }
}

async function recoverAfterSocketReconnect() {
  if (!state.callId || !state.groupId) return;
  const callId = state.callId;
  const groupId = state.groupId;
  const token = generation;
  setState({ phase: "reconnecting" });
  try {
    const status = await emitAck<GroupCallStatusAck>(GROUP_CALL_EVENTS.status, { groupId });
    if (!current(callId, token) || !status.active) return reset("ended", "The group call ended while you were reconnecting.");
    const joined = await emitAck<GroupCallJoinAck>(GROUP_CALL_EVENTS.join, { groupId });
    if (joined.reason === "already-joined") return;
    if (!current(callId, token)) return;
    if (!joined.ok || !joined.callId) return reset("failed", "Could not rejoin the group call.");
    if (joined.callId !== callId) return reset("ended", "The group call session changed.");
    for (const userId of [...pcs.keys()]) closePeer(userId);
    setState({
      participants: Object.fromEntries(Object.entries(state.participants).map(([userId, person]) => [
        userId,
        { ...person, connection: "new" as const, stream: null },
      ])),
    });
    applyPeers(joined.peers || []);
    for (const peer of joined.peers || []) await offerTo(peer.userId, callId, token);
  } catch (error) {
    if (current(callId, token)) setState({ error: error instanceof Error ? error.message : "Reconnection failed." });
  }
}

export const groupCallingStore = {
  setCurrentUserId(userId: string | null) { currentUserId = userId; },
  subscribe(listener: () => void) {
    subscribers.add(listener);
    groupCallingStore.start();
    return () => subscribers.delete(listener);
  },
  getState: () => state,
  start() {
    if (socketUnsubscribe) return;
    socketUnsubscribe = notificationSocket.subscribe({
      onConnected: () => { void recoverAfterSocketReconnect(); },
      onCallEvent: ({ eventName, payload }) => { void handleSocketEvent(eventName, payload); },
    });
    if (!authUnsubscribe) {
      authUnsubscribe = authState.subscribe((authed) => {
        if (!authed && (state.phase !== "idle" || state.incoming)) {
          if (state.callId) emit(GROUP_CALL_EVENTS.leave, { callId: state.callId });
          reset();
        }
      });
    }
  },
  async startCall(group: { id: string; name: string; avatar?: string | null }, type: GroupCallType) {
    if (state.phase !== "idle" || state.incoming || !claimCallSession("group")) throw new Error("Finish or dismiss your current call invitation before starting a group call.");
    const token = ++generation;
    setState({ ...emptyState, phase: "initiating", groupId: group.id, groupName: group.name, groupAvatar: group.avatar || "", type, localUserId: currentUserId, speaker: type === "video" });
    let stream: WebRtcMediaStream | null = null;
    try {
      stream = await acquireNativeCallMedia(type);
      if (token !== generation) { stream.getTracks().forEach((track) => track.stop()); return; }
      setState({ localStream: stream, cameraEnabled: type === "video" && stream.getVideoTracks().length > 0 });
      await startNativeCallAudioSession(type, type === "video" ? "speaker" : "earpiece");
      let response: GroupCallStartAck;
      try {
        response = await emitAck<GroupCallStartAck>(GROUP_CALL_EVENTS.start, { groupId: group.id, type });
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : "Could not contact the call service.");
      }
      if (token !== generation) return;
      if (response.reason === "active") {
        stream?.getTracks().forEach((track) => track.stop());
        await stopNativeCallAudioSession();
        setState({ phase: "joining", callId: response.callId || null });
        setState({ localStream: null });
        await groupCallingStore.joinCall(group.id, group.name, group.avatar || "", response.callId);
        return;
      }
      if (!response.ok || !response.callId) throw new Error(response.message || groupCallReason(response.reason));
      setState({ callId: response.callId, phase: "connecting" });
      heartbeatStart(response.callId);
    } catch (error) {
      if (token === generation) reset("failed", error instanceof Error ? error.message : "Could not start the group call.");
      throw error;
    }
  },
  async joinCall(groupId: string, groupName = "Group", groupAvatar = "", expectedCallId?: string | null) {
    if (state.phase === "joining" && state.callId === null) {
      throw new Error("A group call join is already in progress.");
    }
    if (state.phase !== "idle" && state.phase !== "incoming" && state.phase !== "joining") {
      throw new Error("Finish your current call before joining another call.");
    }
    if (!claimCallSession("group")) throw new Error("Finish your current call before joining a group call.");
    const token = state.phase === "joining" ? generation : ++generation;
    const invitation = state.incoming;
    const gid = String(groupId);
    const type = invitation?.groupId === gid ? invitation.type : state.type;
    setState({ ...state, phase: "joining", groupId: gid, groupName: groupName || invitation?.groupName || "Group", groupAvatar: groupAvatar || "", type, incoming: null, error: null, localUserId: currentUserId || state.localUserId });
    let stream: WebRtcMediaStream | null = state.localStream;
    try {
      const status = await emitAck<GroupCallStatusAck>(GROUP_CALL_EVENTS.status, { groupId: gid });
      if (!status.active || !status.callId) throw new Error("This group call has already ended.");
      if (expectedCallId && status.callId !== expectedCallId) throw new Error("This group call invitation has expired.");
      if (status.joined) throw new Error("You are already in this group call on another device.");
      const callType = status.type || type;
      if (!stream) stream = await acquireNativeCallMedia(callType);
      if (token !== generation) { stream.getTracks().forEach((track) => track.stop()); return; }
      setState({ callId: status.callId, type: callType, localStream: stream, cameraEnabled: callType === "video" && stream.getVideoTracks().length > 0 });
      await startNativeCallAudioSession(callType, callType === "video" ? "speaker" : "earpiece");
      const response = await emitAck<GroupCallJoinAck>(GROUP_CALL_EVENTS.join, { groupId: gid });
      if (token !== generation) return;
      if (!response.ok || !response.callId) throw new Error(groupCallReason(response.reason));
      if (response.callId !== status.callId) throw new Error("The group call changed while joining.");
      applyPeers(response.peers || []);
      setState({ callId: response.callId, type: response.type || callType, phase: "connecting" });
      heartbeatStart(response.callId);
      emit(GROUP_CALL_EVENTS.media, { callId: response.callId, audio: true, video: callType === "video" && stream.getVideoTracks().some((track: any) => track.enabled) });
      for (const peer of response.peers || []) await offerTo(peer.userId, response.callId, token);
    } catch (error) {
      if (token === generation) reset("failed", error instanceof Error ? error.message : "Could not join the group call.");
      throw error;
    }
  },
  async switchCamera() {
    if (state.type !== "video" || !state.localStream || !state.callId) return;
    const next = state.camera === "front" ? "back" : "front";
    try {
      const replacement = await acquireNativeCallMedia("video", next === "front" ? "user" : "environment");
      const newTrack = replacement.getVideoTracks()[0];
      if (!newTrack) throw new Error("No camera is available.");
      for (const pc of pcs.values()) {
        const sender = pc.getSenders().find((item) => item.track?.kind === "video");
        if (sender) await sender.replaceTrack(newTrack);
      }
      replacement.getAudioTracks().forEach((track) => track.stop());
      const oldTrack = state.localStream.getVideoTracks()[0];
      if (oldTrack) { state.localStream.removeTrack(oldTrack); oldTrack.stop(); }
      state.localStream.addTrack(newTrack);
      setState({ localStream: state.localStream, camera: next, cameraEnabled: true });
      emit(GROUP_CALL_EVENTS.media, { callId: state.callId, audio: !state.muted, video: true });
    } catch (error) {
      setState({ error: error instanceof Error ? error.message : "Could not switch cameras." });
    }
  },
  toggleMute() {
    if (!state.callId) return;
    const muted = !state.muted;
    state.localStream?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    setState({ muted });
    emit(GROUP_CALL_EVENTS.media, { callId: state.callId, audio: !muted, video: state.cameraEnabled });
  },
  toggleCamera() {
    const track = state.localStream?.getVideoTracks()[0];
    if (!track || !state.callId) return;
    const cameraEnabled = !state.cameraEnabled;
    track.enabled = cameraEnabled;
    setState({ cameraEnabled });
    emit(GROUP_CALL_EVENTS.media, { callId: state.callId, audio: !state.muted, video: cameraEnabled });
  },
  async toggleSpeaker() {
    const speaker = !state.speaker;
    setState({ speaker });
    try { await setNativeCallAudioRoute(speaker ? "speaker" : "earpiece"); }
    catch (error) { setState({ error: error instanceof Error ? error.message : "Could not change audio output." }); }
  },
  leave() {
    if (state.callId) emit(GROUP_CALL_EVENTS.leave, { callId: state.callId });
    reset();
  },
  dismissIncoming() { setState({ incoming: null }); releaseCallSession("group"); },
  clearStatus() { if (state.phase === "ended" || state.phase === "failed") reset(); },
};

function groupCallReason(reason?: string) {
  switch (reason) {
    case "not-member": return "You are not a member of this group.";
    case "busy": return "Finish your current call before joining this group call.";
    case "active": return "A group call is already active.";
    case "full": return "This group call has reached its six-participant limit.";
    case "calls-disabled": return "Calling is currently disabled.";
    case "offline": return "You are offline. Check your connection and try again.";
    case "timeout": return "The call service did not respond. Try again.";
    case "already-joined": return "You are already in this call on another device.";
    case "no-call": return "This group call has ended.";
    default: return "Could not connect to this group call.";
  }
}

export function useGroupCallingState() {
  return React.useSyncExternalStore(groupCallingStore.subscribe, groupCallingStore.getState, groupCallingStore.getState);
}
