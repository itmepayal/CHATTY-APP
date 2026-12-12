import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const APP_ROOT = path.resolve(import.meta.dirname, "..");

function buildCompiledCallModules() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "chatty-call-test-"));
  const tscBin = path.join(APP_ROOT, "node_modules", ".bin", "tsc");
  execFileSync(
    tscBin,
    [
      "--ignoreConfig",
      "--outDir",
      outDir,
      "--rootDir",
      path.join(APP_ROOT, "src"),
      "--module",
      "commonjs",
      "--target",
      "es2021",
      "--esModuleInterop",
      "--skipLibCheck",
      "--jsx",
      "react-jsx",
      path.join(APP_ROOT, "src/lib/notifications/notificationPermissions.ts"),
      path.join(APP_ROOT, "src/lib/notifications/deviceLinkPushBridge.ts"),
      path.join(APP_ROOT, "src/lib/calls/callingStore.ts"),
      path.join(APP_ROOT, "src/lib/calls/groupCallingStore.ts"),
    ],
    { cwd: APP_ROOT, stdio: "inherit" },
  );
  return outDir;
}

test("app.config.js includes required Android/iOS calling permissions and background audio", () => {
  const configFactory = require(path.join(APP_ROOT, "app.config.js"));
  const baseExpo = require(path.join(APP_ROOT, "app.json")).expo;
  const resolved = typeof configFactory === "function" ? configFactory({ config: baseExpo }) : configFactory;
  const androidPerms = resolved?.android?.permissions || [];
  for (const perm of [
    "android.permission.INTERNET",
    "android.permission.RECORD_AUDIO",
    "android.permission.CAMERA",
    "android.permission.MODIFY_AUDIO_SETTINGS",
    "android.permission.BLUETOOTH_CONNECT",
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_MICROPHONE",
    "android.permission.FOREGROUND_SERVICE_CAMERA",
    "android.permission.USE_FULL_SCREEN_INTENT",
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.WAKE_LOCK",
  ]) {
    assert.ok(androidPerms.includes(perm), `Missing Android permission ${perm}`);
  }

  const iosPlist = resolved?.ios?.infoPlist || {};
  assert.ok(iosPlist.NSMicrophoneUsageDescription);
  assert.ok(iosPlist.NSCameraUsageDescription);
  assert.ok(Array.isArray(iosPlist.UIBackgroundModes));
  for (const mode of ["audio", "voip", "fetch", "remote-notification"]) {
    assert.ok(iosPlist.UIBackgroundModes.includes(mode), `Missing iOS UIBackgroundMode ${mode}`);
  }
});

test("notificationPermissions and deviceLinkPushBridge configure urgent call channel, actions, and tap/dismissal handling", async () => {
  const channels = [];
  const categories = [];
  const dismissed = [];
  let dismissAllCount = 0;
  let tapListener = null;
  let receivedListener = null;

  const mockExpoNotifications = {
    AndroidImportance: { MAX: 5, HIGH: 4, DEFAULT: 3 },
    AndroidNotificationVisibility: { PUBLIC: 1 },
    DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
    setNotificationChannelAsync: async (id, opts) => {
      channels.push({ id, opts });
    },
    setNotificationCategoryAsync: async (id, actions) => {
      categories.push({ id, actions });
    },
    addNotificationResponseReceivedListener: (cb) => {
      tapListener = cb;
      return { remove: () => { tapListener = null; } };
    },
    addNotificationReceivedListener: (cb) => {
      receivedListener = cb;
      return { remove: () => { receivedListener = null; } };
    },
    getLastNotificationResponseAsync: async () => null,
    dismissNotificationAsync: async (id) => {
      dismissed.push(id);
    },
    dismissAllNotificationsAsync: async () => { dismissAllCount += 1; },
  };

  // Write a tiny CJS harness in tempDir where react-native & expo-notifications are stubbed via Module._load
  const outDir = buildCompiledCallModules();
  const Module = require("node:module");
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "react") return origLoad.call(this, require.resolve("react"), parent, isMain);
    if (request === "react-native") {
      return { Platform: { OS: "android" } };
    }
    if (request === "expo-notifications") {
      return mockExpoNotifications;
    }
    if (request === "expo") {
      return { requireOptionalNativeModule: () => ({}), isRunningInExpoGo: () => false };
    }
    if (request === "expo-device") {
      return { isDevice: true };
    }
    if (request === "expo-constants") {
      return { default: { expoConfig: { extra: { eas: { projectId: "test" } } } } };
    }
    if (request.endsWith("e2eeManager")) {
      return { E2EE_STATUS: { READY: "ready" }, mobileE2EEManager: { status: "idle" } };
    }
    if (request === "./notificationPermissions") {
      return origLoad.call(this, path.join(outDir, "lib/notifications/notificationPermissions.js"), parent, isMain);
    }
    return origLoad.call(this, request, parent, isMain);
  };

  try {
    const perms = require(path.join(outDir, "lib/notifications/notificationPermissions.js"));
    const bridge = require(path.join(outDir, "lib/notifications/deviceLinkPushBridge.js"));

    await perms.ensureIncomingCallNotificationSetup();
    assert.ok(channels.some((c) => c.id.startsWith("chatty_calls_urgent_v2")));
    const callCat = categories.find((c) => c.id === "chatty_incoming_call");
    assert.ok(callCat);
    assert.deepEqual(
      callCat.actions.map((a) => a.identifier),
      ["answer", "decline"],
    );

    const callTaps = [];
    const detach = bridge.attachDeviceLinkPushHandlers({
      isAuthenticated: true,
      userId: "u-bob",
      onCallNotificationTap: (data, action) => {
        callTaps.push({ data, action });
      },
    });

    assert.ok(tapListener);
    assert.ok(receivedListener);

    await tapListener({
      actionIdentifier: "answer",
      notification: {
        request: {
          identifier: "notif-1",
          content: {
            data: {
              type: "call_incoming_video",
              callId: "call-123",
              callerId: "u-alice",
              callerName: "Alice",
              isVideo: true,
            },
          },
        },
      },
    });

    assert.equal(callTaps.length, 1);
    assert.equal(callTaps[0].action, "answer");
    assert.equal(callTaps[0].data.callId, "call-123");
    assert.ok(dismissed.includes("notif-1"));

    await receivedListener({
      request: {
        identifier: "notif-2",
        content: {
          data: {
            type: "call_ended",
            callId: "call-123",
          },
        },
      },
    });
    assert.equal(dismissAllCount, 1);

    detach();
  } finally {
    Module._load = origLoad;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("callingStore and CallOverlay include key reliability, routing, and UI contracts", () => {
  const callingStoreSrc = fs.readFileSync(
    path.join(APP_ROOT, "src/lib/calls/callingStore.ts"),
    "utf8",
  );
  for (const snippet of [
    "enqueueSignaling",
    "peerConnectionPromise",
    "iceConnectionState",
    'direction === "outgoing"',
    "iceRestart",
    "call:heartbeat",
    "call:media",
    "call:held",
    "call:resumed",
    "pendingRestoreCall",
    "PermissionsAndroid.requestMultiple",
    "openAppSettings",
  ]) {
    assert.ok(
      callingStoreSrc.includes(snippet),
      `callingStore.ts missing expected reliability implementation: ${snippet}`,
    );
  }

  const overlaySrc = fs.readFileSync(
    path.join(APP_ROOT, "src/components/call/CallOverlay.tsx"),
    "utf8",
  );
  for (const snippet of [
    "PanResponder",
    "previewPanResponder",
    "callingStore.toggleHold()",
    "callingStore.openAppSettings()",
    "Bluetooth",
    "Headset",
    "Call on hold",
    "On hold by contact",
  ]) {
    assert.ok(
      overlaySrc.includes(snippet),
      `CallOverlay.tsx missing expected UI capability: ${snippet}`,
    );
  }
});

test("group calling dispatches the invitation contract and negotiates native mesh media", async () => {
  const outDir = buildCompiledCallModules();
  const Module = require("node:module");
  const origLoad = Module._load;
  let handlers = null;
  const emitted = [];
  const peerConnections = [];
  class Track {
    constructor(kind, id) { this.kind = kind; this.id = id; this.enabled = true; this.readyState = "live"; this.stopped = false; }
    stop() { this.stopped = true; this.readyState = "ended"; }
  }
  class MediaStream {
    constructor(tracks = []) { this.tracks = [...tracks]; }
    getTracks() { return this.tracks; }
    getAudioTracks() { return this.tracks.filter((track) => track.kind === "audio"); }
    getVideoTracks() { return this.tracks.filter((track) => track.kind === "video"); }
    addTrack(track) { this.tracks.push(track); }
    removeTrack(track) { this.tracks = this.tracks.filter((item) => item !== track); }
  }
  class PeerConnection {
    connectionState = "new";
    signalingState = "stable";
    senders = [];
    addTrack(track) { const sender = { track, replaceTrack: async (next) => { sender.track = next; } }; this.senders.push(sender); }
    getSenders() { return this.senders; }
    async createOffer() { return { type: "offer", sdp: "mobile-offer" }; }
    async createAnswer() { return { type: "answer", sdp: "mobile-answer" }; }
    async setLocalDescription(description) { this.localDescription = description; this.signalingState = description.type === "offer" ? "have-local-offer" : "stable"; }
    async setRemoteDescription(description) { this.remoteDescription = description; this.signalingState = "stable"; }
    async addIceCandidate(candidate) { this.addedCandidates = (this.addedCandidates || []).concat(candidate); }
    async getStats() { return new Map(); }
    close() { this.connectionState = "closed"; this.signalingState = "closed"; this.closed = true; }
  }
  const localStream = new MediaStream([new Track("audio", "local-audio"), new Track("video", "local-video")]);
  const remoteStream = new MediaStream([new Track("video", "remote-video")]);
  const rtc = {
    RTCPeerConnection: class extends PeerConnection { constructor(config) { super(); this.config = config; peerConnections.push(this); } },
    RTCSessionDescription: class { constructor(description) { Object.assign(this, description); } },
    RTCIceCandidate: class { constructor(candidate) { Object.assign(this, candidate); } },
    MediaStream,
  };
  const fakeSocket = {
    subscribe: (value) => { handlers = value; return () => { handlers = null; }; },
    emitEvent: (event, payload) => { emitted.push({ event, payload }); return true; },
    emitWithAck: async (event) => event === "gcall:status"
      ? { active: true, callId: "group-call-2", type: "video", joined: false }
      : event === "gcall:join"
        ? { ok: true, callId: "group-call-2", type: "video", peers: [{ userId: "peer-1", fullName: "Peer", avatar: "", audio: false, video: true }] }
        : { ok: false, reason: "no-call" },
  };
  Module._load = function (request, parent, isMain) {
    if (request === "react") return origLoad.call(this, require.resolve("react"), parent, isMain);
    if (request === "../realtime/notificationSocket") return { notificationSocket: fakeSocket };
    if (request === "../api/calls.api") return { callsApi: { getIceServers: async () => [{ urls: "stun:unit.test" }] } };
    if (request === "./callingStore") return {
      acquireNativeCallMedia: async () => localStream,
      getNativeWebRtcModule: async () => rtc,
      setNativeCallAudioRoute: async () => {},
      startNativeCallAudioSession: async () => {},
      stopNativeCallAudioSession: async () => {},
    };
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const { groupCallingStore } = require(path.join(outDir, "lib/calls/groupCallingStore.js"));
    const { getActiveCallSession } = require(path.join(outDir, "lib/calls/callSessionCoordinator.js"));
    const unsubscribe = groupCallingStore.subscribe(() => {});
    assert.ok(handlers);
    handlers.onCallEvent({
      eventName: "gcall:incoming",
      payload: {
        callId: "group-call-1",
        groupId: "group-1",
        groupName: "Design Team",
        type: "video",
        hostId: "user-a",
        starter: { userId: "user-a", fullName: "Alex", avatar: "" },
      },
    });
    assert.equal(groupCallingStore.getState().incoming.callId, "group-call-1");
    assert.equal(groupCallingStore.getState().incoming.type, "video");
    assert.equal(getActiveCallSession(), "group");
    groupCallingStore.dismissIncoming();
    assert.equal(groupCallingStore.getState().incoming, null);
    assert.equal(getActiveCallSession(), null);

    groupCallingStore.setCurrentUserId("mobile-user");
    await groupCallingStore.joinCall("group-1", "Design Team");
    assert.equal(groupCallingStore.getState().phase, "connecting");
    assert.equal(groupCallingStore.getState().participants["peer-1"].audio, false);
    assert.equal(peerConnections.length, 1);
    assert.equal(emitted.some((item) => item.event === "gcall:signal" && item.payload.data.description?.type === "offer"), true);

    handlers.onCallEvent({ eventName: "gcall:signal", payload: { callId: "group-call-2", from: "peer-1", data: { candidate: { candidate: "early-candidate", sdpMid: "0", sdpMLineIndex: 0 } } } });
    handlers.onCallEvent({ eventName: "gcall:signal", payload: { callId: "group-call-2", from: "peer-1", data: { description: { type: "answer", sdp: "peer-answer" } } } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(peerConnections[0].remoteDescription.type, "answer");
    assert.equal(peerConnections[0].addedCandidates.length, 1);

    peerConnections[0].ontrack({ streams: [remoteStream], track: remoteStream.getVideoTracks()[0] });
    assert.equal(groupCallingStore.getState().participants["peer-1"].stream, remoteStream);
    groupCallingStore.toggleMute();
    groupCallingStore.toggleCamera();
    assert.equal(localStream.getAudioTracks()[0].enabled, false);
    assert.equal(localStream.getVideoTracks()[0].enabled, false);
    groupCallingStore.leave();
    assert.equal(peerConnections[0].closed, true);
    assert.equal(localStream.getTracks().every((track) => track.stopped), true);
    assert.equal(groupCallingStore.getState().phase, "idle");
    unsubscribe();
  } finally {
    Module._load = origLoad;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("callingStore runtime state machine handles signaling serialization, connected timer, ICE restart without glare, and cold-start restore", async () => {
  const outDir = buildCompiledCallModules();
  const Module = require("node:module");
  const origLoad = Module._load;

  const socketHandlers = [];
  const emittedEvents = [];
  let openedSettings = false;
  let androidPermResult = {
    "android.permission.RECORD_AUDIO": "granted",
    "android.permission.CAMERA": "granted",
  };
  const pcInstances = [];

  class FakeTrack {
    constructor(kind) {
      this.kind = kind;
      this.enabled = true;
      this.stopped = false;
    }
    stop() {
      this.stopped = true;
    }
  }
  class FakeMediaStream {
    constructor(kindList) {
      this._tracks = kindList.map((k) => new FakeTrack(k));
    }
    getTracks() {
      return this._tracks;
    }
    getAudioTracks() {
      return this._tracks.filter((t) => t.kind === "audio");
    }
    getVideoTracks() {
      return this._tracks.filter((t) => t.kind === "video");
    }
    addTrack(t) {
      this._tracks.push(t);
    }
    removeTrack(t) {
      this._tracks = this._tracks.filter((x) => x !== t);
    }
  }
  class FakeRTCPeerConnection {
    constructor() {
      this.iceConnectionState = "new";
      this.connectionState = "new";
      this.signalingState = "stable";
      this.remoteDescription = null;
      this.addedIce = [];
      this.tracks = [];
      this.offers = [];
      pcInstances.push(this);
    }
    addTrack(track) {
      this.tracks.push(track);
    }
    getSenders() {
      return this.tracks.map((t) => ({ track: t, replaceTrack: async () => {} }));
    }
    async createOffer(opts) {
      const offer = { type: "offer", sdp: `sdp-offer-${opts?.iceRestart ? "restart" : "init"}` };
      this.offers.push(opts || {});
      return offer;
    }
    async createAnswer() {
      return { type: "answer", sdp: "sdp-answer" };
    }
    async setLocalDescription(desc) {
      this.localDescription = desc;
    }
    async setRemoteDescription(desc) {
      this.remoteDescription = desc;
    }
    async addIceCandidate(cand) {
      this.addedIce.push(cand);
    }
    close() {
      this.closed = true;
    }
  }

  let hasSocket = true;
  const mockNotificationSocket = {
    subscribe: (h) => {
      socketHandlers.push(h);
      return () => {};
    },
    _getDebugState: () => ({ hasSocket }),
    emitWithAck: async (event, payload) => {
      emittedEvents.push({ event, payload });
      if (event === "call:invite") return { ok: true, callId: "call-out-1" };
      if (event === "call:accept") return { ok: true };
      if (event === "call:get-state") {
        return {
          ok: true,
          callState: {
            callId: payload.callId,
            callerId: "u-alice",
            callerName: "Alice",
            callerAvatar: "",
            state: "ringing",
            type: "video",
          },
        };
      }
      return { ok: true };
    },
    emitEvent: (event, payload) => {
      emittedEvents.push({ event, payload });
    },
    emit: (event, payload) => {
      emittedEvents.push({ event, payload });
    },
    connect: () => {},
  };

  Module._load = function (request, parent, isMain) {
    if (request === "react") return origLoad.call(this, require.resolve("react"), parent, isMain);
    if (request === "react-native") {
      return {
        Platform: { OS: "android", Version: 33 },
        Linking: { openSettings: async () => { openedSettings = true; } },
        PermissionsAndroid: {
          PERMISSIONS: {
            RECORD_AUDIO: "android.permission.RECORD_AUDIO",
            CAMERA: "android.permission.CAMERA",
          },
          RESULTS: { GRANTED: "granted" },
          requestMultiple: async () => androidPermResult,
        },
        DeviceEventEmitter: { addListener: () => ({ remove: () => {} }) },
        NativeModules: { WebRTCModule: {} },
      };
    }
    if (request === "react-native-webrtc") {
      const rtcApi = {
        mediaDevices: {
          getUserMedia: async ({ video }) => new FakeMediaStream(video ? ["audio", "video"] : ["audio"]),
        },
        MediaStream: FakeMediaStream,
        RTCPeerConnection: FakeRTCPeerConnection,
        RTCSessionDescription: function (d) { return d; },
        RTCIceCandidate: function (c) { return c; },
        registerGlobals: () => {
          globalThis.RTCPeerConnection = FakeRTCPeerConnection;
          globalThis.RTCSessionDescription = function (d) { return d; };
          globalThis.RTCIceCandidate = function (c) { return c; };
          Object.defineProperty(globalThis, "navigator", {
            configurable: true,
            value: { mediaDevices: rtcApi.mediaDevices },
          });
        },
      };
      return rtcApi;
    }
    if (request === "react-native-incall-manager") {
      const managerStub = {
        start: () => {},
        stop: () => {},
        setSpeakerphoneOn: () => {},
        setForceSpeakerphoneOn: () => {},
        setMicrophoneMute: () => {},
        startRingtone: () => {},
        stopRingtone: () => {},
        chooseAudioRoute: () => {},
      };
      managerStub.default = managerStub;
      return managerStub;
    }
    if (request === "../api/calls.api") {
      return {
        callsApi: {
          getIceServers: async () => ({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] }),
        },
      };
    }
    if (request === "../storage/authState") {
      return { authState: { get: () => true, subscribe: () => () => {} } };
    }
    if (request === "../contacts/contactsStore") {
      return { contactsStore: { getState: () => ({ chats: [] }) } };
    }
    if (request === "../realtime/notificationSocket") {
      return { notificationSocket: mockNotificationSocket };
    }
    return origLoad.call(this, request, parent, isMain);
  };

  try {
    const { callingStore } = require(path.join(outDir, "lib/calls/callingStore.js"));
    callingStore.setCurrentUserId("u-me");
    callingStore.start();

    // 1. Permission denied sets permissionDenied=true and openAppSettings calls Linking.openSettings
    androidPermResult = { "android.permission.RECORD_AUDIO": "denied", "android.permission.CAMERA": "denied" };
    await assert.rejects(
      callingStore.startCall({ id: "u-bob", name: "Bob", avatar: "" }, "audio"),
    );
    assert.equal(callingStore.getState().phase, "error");
    assert.equal(callingStore.getState().permissionDenied, true);
    await callingStore.openAppSettings();
    assert.equal(openedSettings, true);
    callingStore.end();

    // 2. Grant permissions, start outgoing video call, verify buffered ICE + connectedAt starts ONLY after connected + outgoing ICE restart
    androidPermResult = { "android.permission.RECORD_AUDIO": "granted", "android.permission.CAMERA": "granted" };
    await callingStore.startCall({ id: "u-bob", name: "Bob", avatar: "" }, "video");
    assert.equal(callingStore.getState().phase, "ringing");
    assert.equal(callingStore.getState().connectedAt, null);
    assert.equal(callingStore.getState().speaker, true); // video default speaker

    const h = socketHandlers[0];
    // Queue ICE before remoteDescription arrives
    h.onCallEvent?.({ eventName: "call:ice", payload: { callId: "call-out-1", candidate: { candidate: "cand-1" } } });
    h.onCallEvent?.({ eventName: "call:accepted", payload: { callId: "call-out-1" } });
    await new Promise((r) => setTimeout(r, 30));
    const pc1 = pcInstances[pcInstances.length - 1];
    assert.equal(pc1.addedIce.length, 0);

    h.onCallEvent?.({ eventName: "call:answer", payload: { callId: "call-out-1", answer: { type: "answer", sdp: "ans" } } });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(pc1.addedIce.length, 1);
    assert.equal(callingStore.getState().connectedAt, null);

    // Transition via iceConnectionState -> connected starts duration timer
    pc1.iceConnectionState = "connected";
    pc1.oniceconnectionstatechange?.();
    assert.equal(callingStore.getState().phase, "connected");
    assert.ok(typeof callingStore.getState().connectedAt === "number");

    // Hold sync & Mute sync
    callingStore.toggleMute();
    assert.equal(callingStore.getState().muted, true);
    callingStore.toggleHold();
    assert.ok(emittedEvents.some((e) => e.event === "call:hold" && e.payload.callId === "call-out-1"));
    h.onCallEvent?.({ eventName: "call:held", payload: { callId: "call-out-1", heldBy: "u-me" } });
    assert.equal(callingStore.getState().isHeld, true);
    assert.equal(callingStore.getState().heldBy, "me");

    // Outgoing ICE restart on failure
    pc1.connectionState = "failed";
    pc1.onconnectionstatechange?.();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(pc1.offers.some((o) => o.iceRestart === true));

    callingStore.end();
    assert.equal(callingStore.getState().phase, "idle");

    // 3. Cold-start restoreIncoming queues until onConnected fires
    hasSocket = false;
    await callingStore.restoreIncoming("call-cold-1", { id: "", name: "User", avatar: "" }, "video", "open");
    assert.equal(callingStore.getState().phase, "idle");
    hasSocket = true;
    h.onConnected?.();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(callingStore.getState().phase, "ringing");
    assert.equal(callingStore.getState().callId, "call-cold-1");
    assert.equal(callingStore.getState().peer?.name, "Alice");
    callingStore.reject();
  } finally {
    Module._load = origLoad;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
