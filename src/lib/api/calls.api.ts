import { api } from "./client";
import { unwrapData } from "./messages.api";

export type CallDirection = "incoming" | "outgoing";
export type CallStatus = "missed" | "rejected" | "cancelled" | "busy" | "completed" | "failed";
export type CallType = "audio" | "video";

export type CallHistoryItem = {
  id: string;
  callId: string;
  direction: CallDirection;
  type: CallType;
  status: CallStatus;
  duration: number;
  activeDuration: number;
  holdDuration: number;
  holdCycles: number;
  holdOwnerId: string | null;
  holdStartedAt: string | null;
  holdStateVersion: number;
  startedAt: string | null;
  answeredAt: string | null;
  endedAt: string | null;
  seen: boolean;
  seenAt: string | null;
  user: { id: string; fullName: string; avatar: string };
};

export type CallTelemetryPayload = {
  kind?: "direct" | "group";
  seq?: number;
  sampledAt?: string;
  sessionId?: string;
  peerUserId?: string;
  connectionState?: string;
  candidateType?: "host" | "srflx" | "prflx" | "relay" | "unknown";
  relayUsed?: boolean;
  rttMs?: number;
  jitterMs?: number;
  packetLossPercent?: number;
  bitrateKbps?: number;
  incomingBitrateKbps?: number;
  outgoingBitrateKbps?: number;
  availableOutgoingBitrateKbps?: number;
  connection?: {
    iceConnectionState?: string;
    iceGatheringState?: string;
    peerConnectionState?: string;
    candidateType?: string;
    relayUsed?: boolean;
    transportProtocol?: string;
    connectionEstablishmentMs?: number;
  };
  audio?: { packetsReceived?: number; packetsLost?: number; jitterMs?: number; bitrateKbps?: number; codec?: string; status?: string };
  video?: { packetsReceived?: number; packetsLost?: number; bitrateKbps?: number; fps?: number; frameWidth?: number; frameHeight?: number; framesDropped?: number; codec?: string; status?: string };
};

export type IceServerConfig = {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  turnOperational: boolean;
  credentialTtlSec: number;
  warning: string | null;
};

export type TranslateCaptionRequest = { text: string; targetLang?: string; sourceLang?: string };
export type TranslateCaptionResponse = { translatedText: string; sourceLang?: string; targetLang?: string; [key: string]: unknown };
export type CallHistoryParams = {
  page?: number;
  limit?: number;
  status?: CallStatus;
  direction?: CallDirection;
  type?: CallType;
};
export type CallHistoryPage = { items: CallHistoryItem[]; page: number; limit: number; hasMore: boolean };
export type DeleteCallHistoryResponse = { success: boolean; callId: string };
export type BulkDeleteCallHistoryResponse = { success: boolean; count: number; deletedIds: string[] };
export type ClearCallHistoryResponse = { success: boolean; count: number };
export type MarkMissedCallsSeenResponse = { modifiedCount: number; remainingUnseen: number };
export type CallTelemetryResponse =
  | { recorded: false; disabled: true }
  | { recorded: true; qualitySummary: Record<string, unknown> };

let cachedIceConfig: IceServerConfig | null = null;
let iceServersExpireAt = 0;
let iceConfigInFlight: Promise<IceServerConfig> | null = null;

const id = (value: unknown) => String(value ?? "").trim();
const date = (value: unknown): string | null => {
  if (!value) return null;
  const parsed = new Date(value as string | number);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

const CALL_STATUSES: readonly CallStatus[] = ["missed", "rejected", "cancelled", "busy", "completed", "failed"];
const normalizeStatus = (value: unknown): CallStatus => CALL_STATUSES.find((status) => status === value) ?? "failed";
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const normalizeCallId = (value: string) => {
  const normalized = value.trim();
  if (!normalized || normalized.length > 128 || !/^[\w-]+$/.test(normalized)) {
    throw new Error("Invalid call ID");
  }
  return normalized;
};

export function normalizeCallHistoryItem(value: unknown): CallHistoryItem {
  const raw = isRecord(value) ? value : {};
  const user = isRecord(raw.user) ? raw.user : {};
  const direction = raw.direction === "outgoing" ? "outgoing" : "incoming";
  return {
    id: id(raw?.id ?? raw?._id),
    callId: id(raw?.callId ?? raw?.id ?? raw?._id),
    direction,
    type: raw.type === "video" ? "video" : "audio",
    status: normalizeStatus(raw.status),
    duration: Number(raw?.duration) || 0,
    activeDuration: Number(raw?.activeDuration ?? raw?.duration) || 0,
    holdDuration: Number(raw?.holdDuration) || 0,
    holdCycles: Number(raw?.holdCycles) || 0,
    holdOwnerId: raw?.holdOwnerId ? id(raw.holdOwnerId) : null,
    holdStartedAt: date(raw?.holdStartedAt),
    holdStateVersion: Number(raw?.holdStateVersion) || 0,
    startedAt: date(raw?.startedAt),
    answeredAt: date(raw?.answeredAt),
    endedAt: date(raw?.endedAt),
    seen: Boolean(raw?.seen),
    seenAt: date(raw?.seenAt),
    user: { id: id(user.id), fullName: String(user.fullName || "User"), avatar: String(user.avatar || "") },
  };
}

export const callsApi = {
  async getCallHistory(params: CallHistoryParams = {}): Promise<CallHistoryPage> {
    const page = params.page ?? 1;
    const requestedLimit = params.limit ?? 50;
    if (!Number.isInteger(page) || page < 1) throw new Error("Page must be a positive integer");
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1) throw new Error("Limit must be a positive integer");
    const limit = Math.min(requestedLimit, 100);
    const response = await api.get("/calls/history", { params: { ...params, page, limit } });
    const rows = unwrapData<unknown>(response.data);
    if (!Array.isArray(rows)) throw new Error("Invalid call history response");
    const items = rows.map(normalizeCallHistoryItem);
    return { items, page, limit, hasMore: items.length === limit };
  },
  async deleteCallHistoryItem(callId: string): Promise<DeleteCallHistoryResponse> {
    const id = normalizeCallId(callId);
    return unwrapData<DeleteCallHistoryResponse>(await api.delete(`/calls/history/${encodeURIComponent(id)}`).then((r) => r.data));
  },
  async bulkDeleteCallHistory(callIds: string[]): Promise<BulkDeleteCallHistoryResponse> {
    if (!Array.isArray(callIds) || callIds.length < 1 || callIds.length > 100) throw new Error("Select between 1 and 100 calls");
    const ids = callIds.map(normalizeCallId);
    return unwrapData<BulkDeleteCallHistoryResponse>(await api.post("/calls/history/bulk-delete", { callIds: ids }).then((r) => r.data));
  },
  async clearCallHistory(): Promise<ClearCallHistoryResponse> {
    return unwrapData<ClearCallHistoryResponse>(await api.delete("/calls/history/clear").then((r) => r.data));
  },
  async markMissedCallsSeen(): Promise<MarkMissedCallsSeenResponse> {
    return unwrapData<MarkMissedCallsSeenResponse>(await api.patch("/calls/mark-seen").then((r) => r.data));
  },
  async getIceServerConfig(forceRefresh = false): Promise<IceServerConfig> {
    if (!forceRefresh && cachedIceConfig && Date.now() < iceServersExpireAt) return cachedIceConfig;
    if (!iceConfigInFlight) {
      iceConfigInFlight = api.get("/calls/ice-servers").then((response) => {
        const config = unwrapData<IceServerConfig>(response.data);
        cachedIceConfig = config;
        // Refresh slightly before temporary TURN credentials expire.
        iceServersExpireAt = Date.now() + Math.max(0, config.credentialTtlSec - 30) * 1000;
        return config;
      }).finally(() => { iceConfigInFlight = null; });
    }
    return iceConfigInFlight;
  },
  async getIceServers(): Promise<RTCIceServer[]> {
    try {
      const config = await callsApi.getIceServerConfig();
      return config.iceServers;
    } catch (error) {
      console.warn("[calls] ICE server request failed; using public STUN only.", error instanceof Error ? error.message : "request failed");
      return [{ urls: "stun:stun.l.google.com:19302" }];
    }
  },
  async submitCallTelemetry(callId: string, payload: CallTelemetryPayload): Promise<CallTelemetryResponse> {
    const id = normalizeCallId(callId);
    return unwrapData<CallTelemetryResponse>(await api.post(`/calls/${encodeURIComponent(id)}/telemetry`, payload).then((r) => r.data));
  },
  async translateCallCaption(payload: TranslateCaptionRequest) {
    // Caption translation sends plaintext caption text to the server; callers must invoke only after user opt-in.
    if (!payload.text.trim()) throw new Error("Caption text is required");
    const response = await api.post("/calls/translate", payload);
    return unwrapData<TranslateCaptionResponse>(response.data);
  },
};
