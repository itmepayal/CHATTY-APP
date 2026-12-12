/** Existing authenticated Socket.IO group-call contract. Keep names and fields in sync with server/src/modules/calling/constants/call.constants.js and groupCallSignaling.js. */
export const GROUP_CALL_EVENTS = {
  start: "gcall:start",
  join: "gcall:join",
  status: "gcall:status",
  signal: "gcall:signal",
  media: "gcall:media",
  leave: "gcall:leave",
  incoming: "gcall:incoming",
  peerJoined: "gcall:peer-joined",
  peerLeft: "gcall:peer-left",
  ended: "gcall:ended",
  joinedElsewhere: "gcall:joined-elsewhere",
  hostChanged: "gcall:host-changed",
  heartbeat: "gcall:heartbeat",
  qualityStats: "gcall:quality-stats",
  reaction: "gcall:reaction",
  caption: "gcall:caption",
  screenShare: "gcall:screenshare",
  kick: "gcall:kick",
  mutePeer: "gcall:mute-peer",
} as const;

export type GroupCallType = "audio" | "video";
export type GroupCallFailureReason =
  | "invalid"
  | "not-allowed"
  | "not-member"
  | "active"
  | "busy"
  | "no-call"
  | "already-joined"
  | "full"
  | "unavailable"
  | "offline"
  | "timeout"
  | "error"
  | "calls-disabled";

export type GroupCallPeerPayload = {
  userId: string;
  fullName: string;
  avatar: string;
  audio?: boolean;
  video?: boolean;
};
export type GroupCallStartAck = {
  ok: boolean;
  reason?: GroupCallFailureReason;
  code?: "CALLING_DISABLED";
  message?: string;
  callId?: string;
  hostId?: string;
  me?: GroupCallPeerPayload;
  type?: GroupCallType;
};
export type GroupCallStatusAck = {
  active: boolean;
  callId?: string;
  type?: GroupCallType;
  count?: number;
  joined?: boolean;
};
export type GroupCallJoinAck = {
  ok: boolean;
  reason?: GroupCallFailureReason;
  code?: "CALLING_DISABLED";
  message?: string;
  callId?: string;
  type?: GroupCallType;
  hostId?: string;
  peers?: GroupCallPeerPayload[];
  screenSharingUserId?: string | null;
};
export type GroupCallDescription = { type: "offer" | "answer"; sdp: string };
export type GroupCallSignalData = {
  description?: GroupCallDescription;
  candidate?: RTCIceCandidateInit;
};
export type GroupCallSignalPayload = {
  callId: string;
  from: string;
  data: GroupCallSignalData;
};
export type GroupCallSignalRequest = {
  callId: string;
  to: string;
  data: GroupCallSignalData;
};
export type GroupCallIncomingPayload = {
  callId: string;
  groupId: string;
  groupName: string;
  type: GroupCallType;
  hostId: string;
  starter: GroupCallPeerPayload;
};
export type GroupCallPeerJoinedPayload = GroupCallPeerPayload & {
  callId: string;
  hostId: string;
};
export type GroupCallPeerLeftPayload = {
  callId: string;
  userId: string;
  reason: string;
  hostId?: string;
};
export type GroupCallMediaRequest = {
  callId: string;
  audio: boolean;
  video: boolean;
};
export type GroupCallMediaPayload = GroupCallMediaRequest & { userId: string };
export type GroupCallEndedPayload = {
  callId: string;
  groupId: string;
  status: string;
  reason: string;
  duration: number;
  endedBy: string | null;
  endedByType: string;
};
export type GroupCallJoinedElsewherePayload = { callId: string };
