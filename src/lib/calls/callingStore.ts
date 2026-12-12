import type {
  MediaStream as WebRtcMediaStream,
  RTCPeerConnection,
  RTCIceCandidate,
} from "react-native-webrtc";
import {
  DeviceEventEmitter,
  Linking,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from "react-native";
import React from "react";
import { callsApi } from "../api/calls.api";
import { authState } from "../storage/authState";
import { contactsStore } from "../contacts/contactsStore";
import { notificationSocket } from "../realtime/notificationSocket";
import { claimCallSession, releaseCallSession } from "./callSessionCoordinator";

export type CallPeer = { id: string; name: string; avatar: string };
export type CallAudioRoute = "earpiece" | "speaker" | "bluetooth" | "wired";
export type CallPhase =
  | "idle"
  | "calling"
  | "ringing"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error";
export type CallingState = {
  phase: CallPhase;
  callId: string | null;
  peer: CallPeer | null;
  type: "audio" | "video";
  direction: "incoming" | "outgoing" | null;
  localStream: WebRtcMediaStream | null;
  remoteStream: WebRtcMediaStream | null;
  muted: boolean;
  cameraEnabled: boolean;
  peerMuted: boolean;
  peerCameraEnabled: boolean;
  isHeld: boolean;
  heldBy: "me" | "peer" | null;
  silenced: boolean;
  speaker: boolean;
  audioRoute: CallAudioRoute;
  availableAudioRoutes: CallAudioRoute[];
  camera: "front" | "back";
  connectedAt: number | null;
  error: string | null;
  permissionDenied: boolean;
};

const idleState: CallingState = {
  phase: "idle",
  callId: null,
  peer: null,
  type: "audio",
  direction: null,
  localStream: null,
  remoteStream: null,
  muted: false,
  cameraEnabled: true,
  peerMuted: false,
  peerCameraEnabled: true,
  isHeld: false,
  heldBy: null,
  silenced: false,
  speaker: false,
  audioRoute: "earpiece",
  availableAudioRoutes: ["earpiece", "speaker"],
  camera: "front",
  connectedAt: null,
  error: null,
  permissionDenied: false,
};

type WebRtcModule = typeof import("react-native-webrtc");
type InCallManagerModule = typeof import("react-native-incall-manager").default & {
  startRingtone?: (
    ringtone: string,
    vibrate?: number,
    iosCategory?: string,
    seconds?: number,
  ) => void;
  stopRingtone?: () => void;
  stopRingback?: () => void;
  setForceSpeakerphoneOn?: (flag: boolean | null) => void;
  chooseAudioRoute?: (route: string) => Promise<void> | void;
};

let webRtcModule: WebRtcModule | null = null;
let webRtcInitialization: Promise<WebRtcModule> | null = null;
let webRtcGlobalsRegistered = false;
export type WebRtcInitializationStatus =
  | "not-started"
  | "initializing"
  | "ready"
  | "failed";
let webRtcInitializationStatus: WebRtcInitializationStatus = "not-started";
let webRtcInitializationError: string | null = null;
let inCallManager: InCallManagerModule | null = null;

function stopCallTones(manager: InCallManagerModule) {
  try {
    manager.stopRingback?.();
  } catch (error) {
    console.warn("[Calling] Could not stop outgoing ringback", error);
  }
  try {
    manager.stopRingtone?.();
  } catch (error) {
    console.warn("[Calling] Could not stop incoming ringtone", error);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null &&
    (typeof value === "object" || typeof value === "function")
    ? (value as Record<string, unknown>)
    : null;
}

function resolveWebRtcExports(imported: unknown): WebRtcModule {
  const namespace = asRecord(imported);
  const defaultExport = namespace?.default;
  const fallback = asRecord(defaultExport);
  const exports =
    namespace && typeof namespace.registerGlobals === "function"
      ? namespace
      : fallback && typeof fallback.registerGlobals === "function"
        ? fallback
        : null;

  if (!exports) {
    const available = namespace
      ? Object.keys(namespace).sort().join(", ")
      : typeof imported;
    throw new Error(
      `The installed react-native-webrtc module does not expose registerGlobals. Available exports: ${available}.`,
    );
  }

  const requiredFunctions = [
    "registerGlobals",
    "RTCPeerConnection",
    "RTCSessionDescription",
    "RTCIceCandidate",
  ];
  const missingFunctions = requiredFunctions.filter(
    (key) => typeof exports[key] !== "function",
  );
  const mediaDevices = asRecord(exports.mediaDevices);
  if (
    missingFunctions.length ||
    typeof mediaDevices?.getUserMedia !== "function"
  ) {
    const missing = [
      ...missingFunctions,
      ...(typeof mediaDevices?.getUserMedia !== "function"
        ? ["mediaDevices.getUserMedia"]
        : []),
    ];
    throw new Error(
      `The installed react-native-webrtc module is incomplete. Missing exports: ${missing.join(", ")}.`,
    );
  }

  return exports as unknown as WebRtcModule;
}

async function ensureWebRtcInitialized(): Promise<WebRtcModule> {
  if (webRtcModule) return webRtcModule;
  if (!webRtcInitialization) {
    webRtcInitializationStatus = "initializing";
    webRtcInitializationError = null;
    const attempt: Promise<WebRtcModule> = (async () => {
      try {
        if (Platform.OS !== "android" && Platform.OS !== "ios") {
          throw new Error(
            `Native WebRTC calling is not supported on ${Platform.OS}. Use a supported iOS or Android development build.`,
          );
        }
        if (NativeModules.WebRTCModule == null) {
          throw new Error(
            "The native WebRTC module is missing from this app binary. Install a fresh Chatty development build; Expo Go does not include react-native-webrtc.",
          );
        }

        // Keep this as a synchronous, guarded require. Metro's async import path
        // can split react-native-webrtc into an async chunk and fail resolving
        // one of its internal modules on device builds.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const module = resolveWebRtcExports(require("react-native-webrtc"));
        if (!webRtcGlobalsRegistered) {
          module.registerGlobals();
          webRtcGlobalsRegistered = true;
        }

        const runtime = globalThis as {
          RTCPeerConnection?: unknown;
          RTCSessionDescription?: unknown;
          RTCIceCandidate?: unknown;
          navigator?: { mediaDevices?: { getUserMedia?: unknown } };
        };
        const missingGlobals = [
          ...(typeof runtime.RTCPeerConnection !== "function"
            ? ["RTCPeerConnection"]
            : []),
          ...(typeof runtime.RTCSessionDescription !== "function"
            ? ["RTCSessionDescription"]
            : []),
          ...(typeof runtime.RTCIceCandidate !== "function"
            ? ["RTCIceCandidate"]
            : []),
          ...(typeof runtime.navigator?.mediaDevices?.getUserMedia !== "function"
            ? ["navigator.mediaDevices.getUserMedia"]
            : []),
        ];
        if (missingGlobals.length) {
          throw new Error(
            `registerGlobals did not install the required WebRTC runtime APIs: ${missingGlobals.join(", ")}.`,
          );
        }

        webRtcModule = module;
        webRtcInitializationStatus = "ready";
        return module;
      } catch (error) {
        const cause = error instanceof Error ? error.message : String(error);
        const diagnostic = new Error(`WebRTC initialization failed: ${cause}`);
        webRtcInitializationStatus = "failed";
        webRtcInitializationError = diagnostic.message;
        console.error("[Calling] WebRTC initialization failed", error);
        throw diagnostic;
      }
    })();
    webRtcInitialization = attempt;
    try {
      return await attempt;
    } catch (error) {
      if (webRtcInitialization === attempt) webRtcInitialization = null;
      throw error;
    }
  }
  return webRtcInitialization;
}

async function ensureInCallManager(): Promise<InCallManagerModule> {
  if (!inCallManager) {
    inCallManager = (await import("react-native-incall-manager"))
      .default as InCallManagerModule;
  }
  return inCallManager;
}

class CallMediaPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermissionDeniedError";
  }
}

async function ensureMediaPermissions(type: "audio" | "video"): Promise<void> {
  if (Platform.OS !== "android") return;
  const required: (typeof PermissionsAndroid.PERMISSIONS)[keyof typeof PermissionsAndroid.PERMISSIONS][] =
    [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
  if (type === "video") {
    required.push(PermissionsAndroid.PERMISSIONS.CAMERA);
  }
  const optionalBt =
    Number(Platform.Version) >= 31
      ? PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT
      : null;

  const result = await PermissionsAndroid.requestMultiple(
    optionalBt ? [...required, optionalBt] : required,
  );
  const micGranted =
    result[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] ===
    PermissionsAndroid.RESULTS.GRANTED;
  const camGranted =
    type !== "video" ||
    result[PermissionsAndroid.PERMISSIONS.CAMERA] ===
      PermissionsAndroid.RESULTS.GRANTED;

  if (!micGranted && !camGranted) {
    throw new CallMediaPermissionError(
      "Allow Chatty to use your microphone and camera in Android Settings, then try again.",
    );
  }
  if (!micGranted) {
    throw new CallMediaPermissionError(
      "Allow Chatty to use your microphone in Android Settings, then try again.",
    );
  }
  if (!camGranted) {
    throw new CallMediaPermissionError(
      "Allow Chatty to use your camera in Android Settings, then try again.",
    );
  }
}

function isPermissionError(error: unknown): boolean {
  if (error instanceof CallMediaPermissionError) return true;
  const item = asRecord(error);
  const name = typeof item?.name === "string" ? item.name.toLowerCase() : "";
  const detail = error instanceof Error ? error.message : String(error ?? "");
  return /notallowed|permission|denied|securityerror/.test(
    `${name} ${detail}`.toLowerCase(),
  );
}

function getCallError(error: unknown, action: string, type: "audio" | "video") {
  const item = asRecord(error);
  const name = typeof item?.name === "string" ? item.name.toLowerCase() : "";
  const detail = error instanceof Error ? error.message : String(error ?? "");
  const source = `${name} ${detail}`.toLowerCase();
  if (/notallowed|permission|denied|securityerror/.test(source)) {
    return type === "video"
      ? "Allow Chatty to use your microphone and camera in Settings, then try again."
      : "Allow Chatty to use your microphone in Settings, then try again.";
  }
  if (/notfound|devicesnotfound|no device|device unavailable/.test(source)) {
    return type === "video"
      ? "No available microphone or camera was found. Check your device and try again."
      : "No available microphone was found. Check your device and try again.";
  }
  if (/notreadable|trackstart|in use|busy/.test(source)) {
    return "Your microphone or camera is being used by another app. Close it and try again.";
  }
  return detail ? `${action}: ${detail}` : `${action}. Please try again.`;
}

let state = idleState;
const listeners = new Set<() => void>();
const notify = () =>
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.error("[Calling] State listener failed", error);
    }
  });
const setState = (patch: Partial<CallingState>) => {
  state = { ...state, ...patch };
  notify();
};

let peerConnection: RTCPeerConnection | null = null;
let peerConnectionPromise: Promise<RTCPeerConnection> | null = null;
let localStream: WebRtcMediaStream | null = null;
let remoteStream: WebRtcMediaStream | null = null;
let pendingIce: RTCIceCandidate[] = [];
let socketUnsubscribe: (() => void) | null = null;
let wiredSub: { remove?: () => void } | null = null;
let audioRouteSub: { remove?: () => void } | null = null;
let startInFlight = false;
let incomingTimeout: ReturnType<typeof setTimeout> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let connectTimeout: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let signalingChain: Promise<void> = Promise.resolve();
let callGeneration = 0;
let myUserId: string | null = null;
let earlyAcceptedCallId: string | null = null;

type PendingRestoreCall = {
  callId: string;
  peer: CallPeer;
  type: "audio" | "video";
  autoAction?: "open" | "accept" | "reject";
};
let pendingRestoreCall: PendingRestoreCall | null = null;

const current = (callId: unknown) =>
  !!state.callId && String(callId ?? "") === state.callId;
const socketEmit = (event: string, payload: unknown) =>
  notificationSocket.emitEvent(event, payload);

function enqueueSignaling(task: () => Promise<void>) {
  signalingChain = signalingChain.then(task).catch((error) => {
    console.warn("[Calling] Serialized signaling step failed", error);
  });
  return signalingChain;
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function startHeartbeat(callId: string) {
  stopHeartbeat();
  heartbeatTimer = setInterval(() => {
    if (
      current(callId) &&
      (state.phase === "connecting" ||
        state.phase === "connected" ||
        state.phase === "reconnecting")
    ) {
      socketEmit("call:heartbeat", { callId });
    }
  }, 15_000);
}

function stopAudioHardware() {
  void ensureInCallManager()
    .then((manager) => {
      stopCallTones(manager);
      manager.stop?.();
    })
    .catch((error) => {
      console.warn("[Calling] Could not stop the audio session", error);
    });
}

function applyAudioRouteToHardware(route: CallAudioRoute) {
  const speaker = route === "speaker";
  void ensureInCallManager()
    .then(async (manager) => {
      if (typeof manager.chooseAudioRoute === "function") {
        const target =
          route === "bluetooth"
            ? "BLUETOOTH"
            : route === "wired"
              ? "WIRED_HEADSET"
              : route === "speaker"
                ? "SPEAKER_PHONE"
                : "EARPIECE";
        try {
          await manager.chooseAudioRoute(target);
        } catch {
          manager.setForceSpeakerphoneOn?.(speaker);
          manager.setSpeakerphoneOn(speaker);
        }
      } else {
        manager.setForceSpeakerphoneOn?.(speaker);
        manager.setSpeakerphoneOn(speaker);
      }
    })
    .catch((error) => {
      console.warn("[Calling] Could not switch audio route", error);
    });
}

function cleanup() {
  releaseCallSession("direct");
  callGeneration += 1;
  startInFlight = false;
  pendingRestoreCall = null;
  earlyAcceptedCallId = null;
  if (incomingTimeout) clearTimeout(incomingTimeout);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (connectTimeout) clearTimeout(connectTimeout);
  incomingTimeout = null;
  reconnectTimer = null;
  connectTimeout = null;
  stopHeartbeat();
  peerConnectionPromise = null;
  try {
    peerConnection?.close();
  } catch (error) {
    console.warn("[Calling] Peer connection cleanup failed", error);
  }
  peerConnection = null;
  localStream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // ignore
    }
  });
  localStream = null;
  remoteStream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // ignore
    }
  });
  remoteStream = null;
  pendingIce = [];
  stopAudioHardware();
  state = {
    ...idleState,
    availableAudioRoutes: state.availableAudioRoutes,
  };
  notify();
}

function finishWithMessage(message: string, permissionDenied = false) {
  releaseCallSession("direct");
  callGeneration += 1;
  startInFlight = false;
  pendingRestoreCall = null;
  earlyAcceptedCallId = null;
  if (incomingTimeout) clearTimeout(incomingTimeout);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (connectTimeout) clearTimeout(connectTimeout);
  incomingTimeout = null;
  reconnectTimer = null;
  connectTimeout = null;
  stopHeartbeat();
  peerConnectionPromise = null;
  try {
    peerConnection?.close();
  } catch (error) {
    console.warn("[Calling] Peer connection cleanup failed", error);
  }
  peerConnection = null;
  localStream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // ignore
    }
  });
  localStream = null;
  remoteStream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // ignore
    }
  });
  remoteStream = null;
  pendingIce = [];
  stopAudioHardware();
  state = {
    ...state,
    phase: "error",
    error: message,
    permissionDenied,
    localStream: null,
    remoteStream: null,
  };
  notify();
}

async function createLocalMedia(
  type: "audio" | "video",
  facingMode: "user" | "environment" = "user",
) {
  await ensureMediaPermissions(type);
  const { mediaDevices } = await ensureWebRtcInitialized();
  try {
    return await mediaDevices.getUserMedia({
      audio: true,
      video:
        type === "video"
          ? { facingMode, width: 640, height: 480, frameRate: 24 }
          : false,
    });
  } catch (error) {
    console.warn(`[Calling] Unable to acquire local ${type} media`, error);
    throw new Error(getCallError(error, "Couldn't access call media", type));
  }
}

/** Shared native WebRTC entry points for direct and group calls. */
export async function acquireNativeCallMedia(
  type: "audio" | "video",
  facingMode: "user" | "environment" = "user",
): Promise<WebRtcMediaStream> {
  return createLocalMedia(type, facingMode);
}

export async function getNativeWebRtcModule(): Promise<WebRtcModule> {
  return ensureWebRtcInitialized();
}

export async function startNativeCallAudioSession(
  type: "audio" | "video",
  route: CallAudioRoute = type === "video" ? "speaker" : "earpiece",
): Promise<void> {
  const manager = await ensureInCallManager();
  stopCallTones(manager);
  manager.start({ media: type, auto: true });
  await setNativeCallAudioRoute(route);
}

export async function setNativeCallAudioRoute(route: CallAudioRoute): Promise<void> {
  const manager = await ensureInCallManager();
  const speaker = route === "speaker";
  if (typeof manager.chooseAudioRoute === "function") {
    const nativeRoute =
      route === "bluetooth"
        ? "BLUETOOTH"
        : route === "wired"
          ? "WIRED_HEADSET"
          : speaker
            ? "SPEAKER_PHONE"
            : "EARPIECE";
    try {
      await manager.chooseAudioRoute(nativeRoute);
      return;
    } catch (error) {
      console.warn("[Calling] Native group audio route selection failed", error);
    }
  }
  manager.setForceSpeakerphoneOn?.(speaker);
  manager.setSpeakerphoneOn(speaker);
}

export async function stopNativeCallAudioSession(): Promise<void> {
  const manager = await ensureInCallManager();
  stopCallTones(manager);
  manager.stop?.();
}

function handleConnectedTransition(callId: string) {
  if (!current(callId)) return;
  if (connectTimeout) clearTimeout(connectTimeout);
  connectTimeout = null;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  const connectedAt = state.connectedAt ?? Date.now();
  setState({
    phase: "connected",
    connectedAt,
    error: null,
    permissionDenied: false,
  });
  void ensureInCallManager()
    .then((manager) => {
      stopCallTones(manager);
      manager.start({ media: state.type, auto: true });
      applyAudioRouteToHardware(state.audioRoute);
    })
    .catch((error) => {
      console.warn(
        "[Calling] Could not configure the connected call audio session",
        error,
      );
    });
}

function armConnectTimeout(callId: string) {
  if (connectTimeout) clearTimeout(connectTimeout);
  connectTimeout = setTimeout(() => {
    connectTimeout = null;
    if (current(callId) && state.phase !== "connected") {
      socketEmit("call:end", { callId });
      finishWithMessage("Couldn't connect this call. Please try again.");
    }
  }, 30_000);
}

async function createPeerConnection(
  callId: string,
  iceServers?: RTCIceServer[],
): Promise<RTCPeerConnection> {
  if (peerConnection && current(callId)) return peerConnection;
  if (peerConnectionPromise) return peerConnectionPromise;

  const creating = (async () => {
    const { RTCPeerConnection: PeerConnection } =
      await ensureWebRtcInitialized();
    const config = iceServers?.length
      ? iceServers
      : await callsApi.getIceServers();
    if (!current(callId)) {
      throw new Error("Call ended before peer connection initialized.");
    }
    const pc = new PeerConnection({ iceServers: config });
    peerConnection = pc;

    for (const track of localStream?.getTracks() ?? []) {
      pc.addTrack(track, localStream!);
    }

    pc.onicecandidate = (event: any) => {
      const candidate = event.candidate;
      if (candidate && current(callId)) {
        socketEmit("call:ice", { callId, candidate: candidate.toJSON() });
      }
    };

    pc.ontrack = (event: any) => {
      const { streams, track } = event;
      if (!current(callId)) return;
      // Keep one stream object for RTCView even if audio/video arrive in
      // separate ontrack events or the implementation supplies new streams.
      if (!remoteStream) {
        remoteStream = streams?.[0] ?? (webRtcModule ? new webRtcModule.MediaStream() : null);
      }
      const incomingTracks = [track, ...(streams?.flatMap((item: any) => item.getTracks()) ?? [])];
      for (const incomingTrack of incomingTracks) {
        if (
          remoteStream &&
          incomingTrack &&
          !remoteStream.getTracks().some((entry: any) => entry.id === incomingTrack.id)
        ) {
          remoteStream.addTrack(incomingTrack);
        }
      }
      setState({ remoteStream });
    };

    pc.oniceconnectionstatechange = () => {
      if (!current(callId)) return;
      const iceState = pc.iceConnectionState;
      if (iceState === "connected" || iceState === "completed") {
        handleConnectedTransition(callId);
      } else if (iceState === "disconnected") {
        setState({ phase: "reconnecting" });
      } else if (iceState === "failed") {
        setState({ phase: "reconnecting" });
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          if (
            current(callId) &&
            (peerConnection?.iceConnectionState === "failed" ||
              peerConnection?.connectionState === "failed")
          ) {
            socketEmit("call:end", { callId });
            finishWithMessage(
              "Couldn't reconnect. Check your network and try again.",
            );
          }
        }, 18_000);
        // Only the outgoing side initiates ICE restart to prevent offer glare collisions.
        if (state.direction === "outgoing") {
          socketEmit("call:reconnect", { callId });
          void pc
            .createOffer({ iceRestart: true })
            .then(async (offer) => {
              await pc.setLocalDescription(offer);
              if (current(callId)) {
                socketEmit("call:offer", {
                  callId,
                  offer: { type: offer.type, sdp: offer.sdp },
                });
              }
            })
            .catch((error) => {
              console.warn("[Calling] ICE restart negotiation failed", error);
              if (current(callId)) {
                setState({
                  error:
                    "The call connection could not recover. Trying to reconnect…",
                });
              }
            });
        }
      }
    };

    pc.onconnectionstatechange = () => {
      if (!current(callId)) return;
      if (pc.connectionState === "connected") {
        handleConnectedTransition(callId);
      } else if (
        pc.connectionState === "disconnected" ||
        pc.connectionState === "failed"
      ) {
        setState({ phase: "reconnecting" });
      }
    };

    return pc;
  })();

  peerConnectionPromise = creating;
  try {
    return await creating;
  } finally {
    if (peerConnectionPromise === creating) {
      peerConnectionPromise = null;
    }
  }
}

async function applyIce(candidate: unknown) {
  if (
    !candidate ||
    typeof candidate !== "object" ||
    typeof (candidate as any).candidate !== "string"
  ) {
    return;
  }
  const { RTCIceCandidate: IceCandidate } = await ensureWebRtcInitialized();
  const ice = new IceCandidate(candidate as RTCIceCandidateInit);
  if (!peerConnection?.remoteDescription) pendingIce.push(ice);
  else await peerConnection.addIceCandidate(ice);
}

async function flushIce() {
  const queued = pendingIce;
  pendingIce = [];
  for (const candidate of queued) {
    try {
      await peerConnection?.addIceCandidate(candidate);
    } catch (error) {
      console.warn("[Calling] Failed flushing ICE candidate", error);
    }
  }
}

function enterIncomingRinging(
  callId: string,
  peer: CallPeer,
  type: "audio" | "video",
  silenced = false,
) {
  const defaultSpeaker = type === "video";
  setState({
    phase: "ringing",
    callId,
    peer,
    type,
    direction: "incoming",
    silenced,
    speaker: defaultSpeaker,
    audioRoute: defaultSpeaker ? "speaker" : "earpiece",
    muted: false,
    cameraEnabled: type === "video",
    peerMuted: false,
    peerCameraEnabled: type === "video",
    isHeld: false,
    heldBy: null,
    connectedAt: null,
    error: null,
    permissionDenied: false,
  });

  if (!silenced) {
    void ensureInCallManager()
      .then((manager) => {
        manager.startRingtone?.("_DEFAULT_", 0, "", 35);
      })
      .catch(() => {});
  }

  if (incomingTimeout) clearTimeout(incomingTimeout);
  incomingTimeout = setTimeout(() => {
    if (current(callId) && state.phase === "ringing") {
      finishWithMessage("This call expired before it was answered.");
    }
  }, 65_000);
}

async function onSocketEvent(eventName: string, payload: any) {
  if (!payload || typeof payload !== "object") return;
  if (eventName === "call:incoming" || eventName === "call:waiting") {
    const callId = String(payload.callId ?? "");
    const ownsSession = callId ? claimCallSession("direct") : false;
    if (!callId || state.phase !== "idle" || !ownsSession) {
      if (callId && (state.phase !== "idle" || !ownsSession)) {
        socketEmit("call:reject", { callId, reason: "busy" });
      }
      return;
    }
    const callerId = String(payload.from ?? "");
    const caller = contactsStore
      .getState()
      .contacts.find((contact) => contact.id === callerId);
    enterIncomingRinging(
      callId,
      {
        id: callerId,
        name: String(payload.fromName || caller?.fullName || "User"),
        avatar: String(payload.avatar || caller?.avatar?.url || ""),
      },
      payload.type === "video" ? "video" : "audio",
      Boolean(payload.silenced),
    );
    return;
  }

  if (
    eventName === "call:accepted" &&
    state.direction === "outgoing" &&
    !state.callId
  ) {
    earlyAcceptedCallId = String(payload.callId);
    return;
  }

  if (!current(payload.callId)) return;
  if (state.phase === "error") return;

  if (eventName === "call:accepted" && state.direction === "outgoing") {
    // The native audio session started ringback with the outgoing invite.
    // Stop both call tones on server-confirmed acceptance, without waiting for ICE.
    if (inCallManager) stopCallTones(inCallManager);
    else void ensureInCallManager().then(stopCallTones).catch((error) => {
      console.warn("[Calling] Could not stop call tones after acceptance", error);
    });
    await enqueueSignaling(async () => {
      if (!current(payload.callId)) return;
      try {
        setState({ phase: "connecting" });
        armConnectTimeout(state.callId!);
        startHeartbeat(state.callId!);
        const pc = await createPeerConnection(state.callId!);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socketEmit("call:offer", {
          callId: state.callId,
          offer: { type: offer.type, sdp: offer.sdp },
        });
      } catch (error) {
        console.error("[Calling] Outgoing offer negotiation failed", error);
        socketEmit("call:end", { callId: state.callId });
        finishWithMessage("Couldn't connect this call. Please try again.");
      }
    });
  } else if (eventName === "call:offer") {
    await enqueueSignaling(async () => {
      if (!current(payload.callId)) return;
      try {
        const { RTCSessionDescription } = await ensureWebRtcInitialized();
        const pc = await createPeerConnection(state.callId!);
        const offer = payload.offer;
        if (
          !offer ||
          offer.type !== "offer" ||
          typeof offer.sdp !== "string" ||
          !offer.sdp.trim()
        ) {
          throw new Error("Received an invalid WebRTC offer.");
        }
        if (pc.signalingState !== "stable") {
          if (state.direction === "outgoing") return;
          await pc.setLocalDescription({ type: "rollback", sdp: "" });
        }
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await flushIce();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socketEmit("call:answer", {
          callId: state.callId,
          answer: { type: answer.type, sdp: answer.sdp },
        });
      } catch (error) {
        console.error("[Calling] Incoming offer negotiation failed", error);
        finishWithMessage("Couldn't connect this call. Please try again.");
      }
    });
  } else if (eventName === "call:answer") {
    await enqueueSignaling(async () => {
      if (!current(payload.callId)) return;
      try {
        const { RTCSessionDescription } = await ensureWebRtcInitialized();
        const answer = payload.answer;
        if (
          !peerConnection ||
          !answer ||
          answer.type !== "answer" ||
          typeof answer.sdp !== "string" ||
          !answer.sdp.trim()
        ) {
          throw new Error("Received an invalid WebRTC answer.");
        }
        await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
        await flushIce();
      } catch (error) {
        console.warn("[Calling] Remote call answer negotiation failed", error);
        finishWithMessage("Couldn't connect this call. Please try again.");
      }
    });
  } else if (eventName === "call:ice") {
    await enqueueSignaling(async () => {
      if (!current(payload.callId)) return;
      try {
        await applyIce(payload.candidate);
      } catch (error) {
        console.warn("[Calling] Remote ICE candidate could not be applied", error);
      }
    });
  } else if (eventName === "call:media") {
    setState({
      peerMuted:
        typeof payload.audio === "boolean" ? !payload.audio : state.peerMuted,
      peerCameraEnabled:
        typeof payload.video === "boolean"
          ? payload.video
          : state.peerCameraEnabled,
    });
  } else if (eventName === "call:held") {
    const owner = payload.holdOwnerId || payload.heldBy;
    const isMe = myUserId ? String(owner) === String(myUserId) : false;
    setState({ isHeld: true, heldBy: isMe ? "me" : "peer" });
  } else if (eventName === "call:resumed") {
    setState({ isHeld: false, heldBy: null });
  } else if (eventName === "call:state") {
    const isHeld = Boolean(payload.isHeld);
    const owner = payload.holdOwnerId || payload.heldBy;
    const isMe = isHeld && myUserId ? String(owner) === String(myUserId) : false;
    setState({
      isHeld,
      heldBy: isHeld ? (isMe ? "me" : "peer") : null,
    });
  } else if (
    eventName === "call:ended" ||
    eventName === "call:answered-elsewhere"
  ) {
    if (eventName === "call:answered-elsewhere") {
      finishWithMessage("This call was answered on another device.");
    } else {
      const status = String(payload.status ?? "");
      const reason = String(payload.reason ?? "");
      const message =
        reason === "calls-disabled-by-admin" || reason === "calls-disabled"
          ? "Audio & Video Calling is currently disabled by the administrator."
          : status === "busy" || reason === "busy"
            ? "This contact is busy."
            : status === "rejected" || reason === "rejected"
              ? "The call was declined."
              : status === "missed" || reason.includes("timeout")
                ? "No answer. You can try again."
                : status === "cancelled"
                  ? "The call was cancelled."
                  : status === "completed"
                    ? "Call ended."
                    : "The call ended unexpectedly. You can try again.";
      finishWithMessage(message);
    }
  } else if (eventName === "call:reconnecting") {
    setState({ phase: "reconnecting" });
  } else if (eventName === "call:reconnected") {
    setState({
      phase: state.connectedAt ? "connected" : "connecting",
    });
  }
}

async function processPendingRestore() {
  const pending = pendingRestoreCall;
  if (!pending) return;
  pendingRestoreCall = null;
  await callingStore.restoreIncoming(
    pending.callId,
    pending.peer,
    pending.type,
    pending.autoAction,
  );
}

export const callingStore = {
  setCurrentUserId(userId: string | null) {
    myUserId = userId;
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    callingStore.start();
    return () => listeners.delete(listener);
  },
  getState() {
    callingStore.start();
    return state;
  },
  getWebRtcInitialization() {
    return {
      status: webRtcInitializationStatus,
      error: webRtcInitializationError,
    };
  },
  retryWebRtcInitialization() {
    return ensureWebRtcInitialized();
  },
  openAppSettings() {
    void Linking.openSettings().catch(() => {});
  },
  start() {
    if (socketUnsubscribe) return;
    socketUnsubscribe = notificationSocket.subscribe({
      onConnected: () => {
        if (pendingRestoreCall) {
          void processPendingRestore();
          return;
        }
        const callId = state.callId;
        if (!callId || !peerConnection) return;
        setState({ phase: "reconnecting" });
        socketEmit("call:reconnect", { callId });
        if (state.direction === "outgoing") {
          void peerConnection
            .createOffer({ iceRestart: true })
            .then(async (offer) => {
              await peerConnection?.setLocalDescription(offer);
              if (current(callId)) {
                socketEmit("call:offer", {
                  callId,
                  offer: { type: offer.type, sdp: offer.sdp },
                });
              }
            })
            .catch((error) => {
              console.warn(
                "[Calling] ICE restart after socket reconnect failed",
                error,
              );
              if (current(callId)) {
                setState({
                  error:
                    "The call connection could not recover. Trying to reconnect…",
                });
              }
            });
        }
      },
      onCallEvent: ({ eventName, payload }) => {
        void onSocketEvent(eventName, payload);
      },
    });

    if (Platform.OS !== "web" && !wiredSub) {
      try {
        wiredSub = DeviceEventEmitter.addListener(
          "WiredHeadset",
          (data: { isPlugged?: boolean; hasMic?: boolean }) => {
            const hasWired = Boolean(data?.isPlugged);
            const nextRoutes: CallAudioRoute[] = [
              "earpiece",
              "speaker",
              ...(hasWired ? (["wired"] as CallAudioRoute[]) : []),
              ...(state.availableAudioRoutes.includes("bluetooth")
                ? (["bluetooth"] as CallAudioRoute[])
                : []),
            ];
            setState({
              availableAudioRoutes: nextRoutes,
              audioRoute: hasWired
                ? "wired"
                : state.speaker
                  ? "speaker"
                  : "earpiece",
            });
          },
        );
      } catch {
        wiredSub = null;
      }
    }

    if (Platform.OS !== "web" && !audioRouteSub) {
      try {
        audioRouteSub = DeviceEventEmitter.addListener(
          "onAudioDeviceChanged",
          (data: {
            availableAudioDeviceList?: string;
            selectedAudioDevice?: string;
          }) => {
            let list: string[] = [];
            try {
              list = JSON.parse(data?.availableAudioDeviceList || "[]");
            } catch {
              list = [];
            }
            const routes: CallAudioRoute[] = ["earpiece", "speaker"];
            if (list.includes("BLUETOOTH")) routes.push("bluetooth");
            if (list.includes("WIRED_HEADSET")) routes.push("wired");
            const selected = String(data?.selectedAudioDevice || "");
            const audioRoute: CallAudioRoute =
              selected === "BLUETOOTH"
                ? "bluetooth"
                : selected === "WIRED_HEADSET"
                  ? "wired"
                  : selected === "SPEAKER_PHONE"
                    ? "speaker"
                    : "earpiece";
            setState({
              availableAudioRoutes: routes,
              audioRoute,
              speaker: audioRoute === "speaker",
            });
          },
        );
      } catch {
        audioRouteSub = null;
      }
    }

    authState.subscribe((authed) => {
      if (!authed && state.phase !== "idle") {
        if (state.callId) socketEmit("call:end", { callId: state.callId });
        cleanup();
      }
    });
  },
  async startCall(peer: CallPeer, type: "audio" | "video") {
    if (
      startInFlight ||
      state.phase !== "idle" ||
      !peer.id ||
      !claimCallSession("direct")
    ) return;
    const generation = ++callGeneration;
    startInFlight = true;
    const defaultSpeaker = type === "video";
    setState({
      ...idleState,
      availableAudioRoutes: state.availableAudioRoutes,
      phase: "calling",
      peer,
      type,
      direction: "outgoing",
      speaker: defaultSpeaker,
      audioRoute: defaultSpeaker ? "speaker" : "earpiece",
      cameraEnabled: type === "video",
    });
    try {
      const manager = await ensureInCallManager();
      const acquired = await createLocalMedia(type);
      if (generation !== callGeneration) {
        acquired.getTracks().forEach((track) => track.stop());
        return;
      }
      localStream = acquired;
      setState({ localStream });
      manager.start({ media: type, auto: true, ringback: "_DEFAULT_" });
      applyAudioRouteToHardware(defaultSpeaker ? "speaker" : "earpiece");

      const response: any = await notificationSocket.emitWithAck(
        "call:invite",
        { to: peer.id, type },
      );
      if (generation !== callGeneration) {
        if (response?.callId) {
          socketEmit("call:cancel", { callId: String(response.callId) });
        }
        return;
      }
      if (!response?.ok || !response.callId) {
        throw new Error(
          response?.code === "CALLING_DISABLED" ||
            response?.reason === "calls-disabled"
            ? response?.message ||
                "Audio & Video Calling is currently disabled by the administrator."
            : response?.reason === "offline"
              ? "This contact is offline."
              : response?.reason === "busy"
                ? "This contact is on another call."
                : response?.reason === "rate_limited"
                  ? "Too many call attempts. Please wait a moment."
                  : response?.reason === "not-allowed"
                    ? "You can't call this user."
                    : "Call could not be started.",
        );
      }
      setState({ phase: "ringing", callId: String(response.callId) });
      if (earlyAcceptedCallId === String(response.callId)) {
        earlyAcceptedCallId = null;
        void onSocketEvent("call:accepted", { callId: String(response.callId) });
      }
    } catch (error) {
      if (generation !== callGeneration) return;
      const msg =
        error instanceof Error ? error.message : "Could not start call.";
      if (isPermissionError(error)) {
        finishWithMessage(msg, true);
      } else {
        cleanup();
      }
      throw error;
    } finally {
      if (generation === callGeneration) startInFlight = false;
    }
  },
  async restoreIncoming(
    callId: string,
    peer: CallPeer,
    type: "audio" | "video",
    autoAction: "open" | "accept" | "reject" = "open",
  ) {
    if (!callId || state.phase !== "idle") return;
    if (!notificationSocket._getDebugState().hasSocket) {
      pendingRestoreCall = { callId, peer, type, autoAction };
      return;
    }
    try {
      const response: any = await notificationSocket.emitWithAck(
        "call:get-state",
        { callId },
      );
      if (!response?.ok || response.callState?.state !== "ringing") return;
      const st = response.callState;
      const resolvedPeer: CallPeer = {
        id: String(st.callerId || peer.id || ""),
        name: String(st.callerName || peer.name || "User"),
        avatar: String(st.callerAvatar || peer.avatar || ""),
      };
      const resolvedType = st.type === "video" || type === "video" ? "video" : "audio";

      if (autoAction === "reject") {
        socketEmit("call:reject", { callId, reason: "rejected" });
        return;
      }

      if (!claimCallSession("direct")) {
        socketEmit("call:reject", { callId, reason: "busy" });
        return;
      }

      enterIncomingRinging(callId, resolvedPeer, resolvedType);
      if (autoAction === "accept") {
        await callingStore.accept();
      }
    } catch (error) {
      console.info(
        "[Calling] Could not restore incoming call state; it may have expired",
        error,
      );
    }
  },
  async accept() {
    const callId = state.callId;
    if (
      !callId ||
      state.phase !== "ringing" ||
      !claimCallSession("direct")
    ) return;
    if (incomingTimeout) clearTimeout(incomingTimeout);
    incomingTimeout = null;
    try {
      const manager = await ensureInCallManager();
      stopCallTones(manager);
      setState({ phase: "connecting", error: null, permissionDenied: false });
      armConnectTimeout(callId);
      localStream = await createLocalMedia(state.type);
      setState({ localStream });
      manager.start({ media: state.type, auto: true });
      applyAudioRouteToHardware(state.audioRoute);

      await createPeerConnection(callId);
      const response: any = await notificationSocket.emitWithAck(
        "call:accept",
        { callId },
      );
      if (!response?.ok) {
        throw new Error(
          response?.code === "CALLING_DISABLED"
            ? response?.message || "Calling is currently disabled."
            : "This call is no longer available.",
        );
      }
      startHeartbeat(callId);
    } catch (error) {
      socketEmit("call:reject", { callId });
      const msg =
        error instanceof Error ? error.message : "Could not accept call.";
      if (isPermissionError(error)) {
        finishWithMessage(msg, true);
      } else {
        cleanup();
      }
      throw error;
    }
  },
  reject() {
    if (state.callId) socketEmit("call:reject", { callId: state.callId });
    cleanup();
  },
  end() {
    if (state.phase === "error") {
      cleanup();
      return;
    }
    if (state.callId) {
      socketEmit(
        state.phase === "calling" ? "call:cancel" : "call:end",
        { callId: state.callId },
      );
    }
    cleanup();
  },
  toggleMute() {
    const muted = !state.muted;
    for (const track of localStream?.getAudioTracks() ?? []) {
      track.enabled = !muted;
    }
    void ensureInCallManager()
      .then((manager) => manager.setMicrophoneMute(muted))
      .catch((error) => {
        console.warn("[Calling] Could not update microphone mute state", error);
      });
    setState({ muted });
    if (state.callId) {
      socketEmit("call:media", {
        callId: state.callId,
        audio: !muted,
        video: state.cameraEnabled,
      });
    }
  },
  toggleCamera() {
    const cameraEnabled = !state.cameraEnabled;
    for (const track of localStream?.getVideoTracks() ?? []) {
      track.enabled = cameraEnabled;
    }
    setState({ cameraEnabled });
    if (state.callId) {
      socketEmit("call:media", {
        callId: state.callId,
        audio: !state.muted,
        video: cameraEnabled,
      });
    }
  },
  async switchCamera() {
    const next = state.camera === "front" ? "back" : "front";
    try {
      const stream = await createLocalMedia(
        "video",
        next === "front" ? "user" : "environment",
      );
      const newTrack = stream.getVideoTracks()[0];
      const sender = peerConnection
        ?.getSenders()
        .find((item) => item.track?.kind === "video");
      if (sender && newTrack) await sender.replaceTrack(newTrack);
      stream.getAudioTracks().forEach((track) => track.stop());
      localStream?.getVideoTracks().forEach((track) => {
        localStream?.removeTrack(track);
        track.stop();
      });
      if (newTrack) localStream?.addTrack(newTrack);
      setState({ localStream, camera: next, cameraEnabled: true });
    } catch (error) {
      console.warn("[Calling] Camera switch failed", error);
      setState({
        error: getCallError(error, "Couldn't switch cameras", "video"),
      });
    }
  },
  setAudioRoute(route: CallAudioRoute) {
    applyAudioRouteToHardware(route);
    setState({ audioRoute: route, speaker: route === "speaker" });
  },
  toggleSpeaker() {
    const routes = state.availableAudioRoutes;
    if (routes.includes("bluetooth") && state.audioRoute !== "bluetooth" && state.audioRoute !== "speaker") {
      callingStore.setAudioRoute("bluetooth");
      return;
    }
    const nextRoute: CallAudioRoute =
      state.audioRoute === "speaker"
        ? routes.includes("bluetooth")
          ? "bluetooth"
          : routes.includes("wired")
            ? "wired"
            : "earpiece"
        : "speaker";
    callingStore.setAudioRoute(nextRoute);
  },
  toggleHold() {
    const callId = state.callId;
    if (!callId || state.phase !== "connected") return;
    if (state.isHeld && state.heldBy === "peer") return;
    socketEmit(state.isHeld ? "call:resume" : "call:hold", { callId });
  },
};

export function useCallingState() {
  return React.useSyncExternalStore(
    callingStore.subscribe,
    callingStore.getState,
    callingStore.getState,
  );
}
