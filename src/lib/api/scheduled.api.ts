import { api } from "./client";
import {
  CancelScheduledResponse,
  GetScheduledParams,
  MessageKeyEnvelope,
  MessageRequestOptions,
  ScheduledMessageRecord,
  ScheduledRecurrence,
  UpdateScheduledPayload,
  executeWithChatLock,
  requirePathId,
  unwrapData,
} from "./messages.api";

/**
 * Payload for `POST /scheduled` (Swagger tag: "Scheduled Messages").
 * Supports both direct (1:1) and group scheduled messages.
 */
export type CreateScheduledPayload = {
  receiverId?: string;
  groupId?: string;
  messageType?: "direct" | "group";
  text?: string;
  scheduledFor: string;
  timezone?: string;
  encrypted?: boolean;
  e2ee?: boolean;
  iv?: string | null;
  senderDeviceId?: string;
  keyVersion?: number;
  algorithm?: string;
  encryptionVersion?: number;
  keyEnvelopes?: MessageKeyEnvelope[];
  groupKeyVersion?: number | null;
  clientRequestId?: string;
  recurrence?: ScheduledRecurrence;
};

/**
 * GET /scheduled
 * Lists pending scheduled messages (optionally filtered by `to`, `groupId`, or `type`).
 */
export async function listScheduledMessages(
  params?: GetScheduledParams,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord[]> {
  return executeWithChatLock(
    params?.to ?? params?.groupId ?? null,
    options,
    async (headers) => {
      const query: Record<string, string> = {};
      if (params?.to) query.to = params.to;
      if (params?.groupId) query.groupId = params.groupId;
      if (params?.type) query.type = params.type;

      const res = await api.get("/scheduled", {
        headers,
        params: Object.keys(query).length ? query : undefined,
        ...(options?.signal ? { signal: options.signal } : {}),
        ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
      });
      const data = unwrapData<ScheduledMessageRecord[]>(res.data);
      return Array.isArray(data) ? data : [];
    },
  );
}

/**
 * POST /scheduled
 * Schedules a direct or group message via the unified `/scheduled` root endpoint.
 */
export async function createScheduledMessage(
  payload: CreateScheduledPayload,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord> {
  const scopeChatId = payload.receiverId ?? payload.groupId ?? null;
  return executeWithChatLock(scopeChatId, options, async (headers) => {
    const res = await api.post("/scheduled", payload, {
      headers,
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    return unwrapData<ScheduledMessageRecord>(res.data);
  });
}

/**
 * PATCH /scheduled/{scheduleId}
 * Updates text, encryption metadata, or `scheduledFor` on a pending scheduled message.
 */
export async function updateScheduledMessage(
  scheduleId: string,
  patch: UpdateScheduledPayload,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord> {
  const sid = requirePathId(scheduleId, "scheduleId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.patch(`/scheduled/${sid}`, patch, {
      headers,
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    return unwrapData<ScheduledMessageRecord>(res.data);
  });
}

/**
 * DELETE /scheduled/{scheduleId}
 * Cancels a pending scheduled message owned by the current user.
 */
export async function cancelScheduledMessage(
  scheduleId: string,
  options?: MessageRequestOptions,
): Promise<CancelScheduledResponse> {
  const sid = requirePathId(scheduleId, "scheduleId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.delete(`/scheduled/${sid}`, {
      headers,
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    return unwrapData<CancelScheduledResponse>(res.data);
  });
}

/**
 * POST /scheduled/{scheduleId}/send-now
 * Immediately dispatches a pending scheduled message.
 */
export async function sendScheduledMessageNow(
  scheduleId: string,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord> {
  const sid = requirePathId(scheduleId, "scheduleId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.post(`/scheduled/${sid}/send-now`, undefined, {
      headers,
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    return unwrapData<ScheduledMessageRecord>(res.data);
  });
}

/**
 * POST /scheduled/{scheduleId}/send
 * Alias of `POST /scheduled/{scheduleId}/send-now` exposed under the Swagger
 * "Scheduled Messages" tag.
 */
export async function sendScheduledMessageAlias(
  scheduleId: string,
  options?: MessageRequestOptions,
): Promise<ScheduledMessageRecord> {
  const sid = requirePathId(scheduleId, "scheduleId");
  return executeWithChatLock(null, options, async (headers) => {
    const res = await api.post(`/scheduled/${sid}/send`, undefined, {
      headers,
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    return unwrapData<ScheduledMessageRecord>(res.data);
  });
}

export const scheduledApi = {
  listScheduledMessages,
  createScheduledMessage,
  updateScheduledMessage,
  cancelScheduledMessage,
  sendScheduledMessageNow,
  sendScheduledMessageAlias,
};

export default scheduledApi;
