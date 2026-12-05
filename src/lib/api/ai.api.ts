import { api } from "./client";

type ApiResult<T> = { data?: { data?: T } };
const dataOf = <T>(response: ApiResult<T>) => response.data?.data as T;
const pathId = (id: string) => {
  const clean = typeof id === "string" ? id.trim() : "";
  if (!clean) throw new Error("A valid identifier is required.");
  return encodeURIComponent(clean);
};

export type AiChatMessage = {
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
};
export type AiConversation = {
  _id: string;
  id?: string;
  title?: string;
  messages?: AiChatMessage[];
  createdAt?: string;
  updatedAt?: string;
};
export type AiTask = {
  _id: string;
  title: string;
  assignee?: string | null;
  dueAt?: string | null;
  dueDate?: string | null;
  dueText?: string | null;
  dueTextOriginal?: string | null;
  priority?: "high" | "medium" | "low";
  status?:
    | "open"
    | "done"
    | "pending"
    | "in_progress"
    | "completed"
    | "cancelled";
  sourceChatId?: string | null;
  description?: string;
};
export type AiReminder = {
  _id: string;
  title: string;
  remindAt: string;
  status:
    | "scheduled"
    | "fired"
    | "snoozed"
    | "dismissed"
    | "completed"
    | "missed";
  sourceChatId?: string | null;
  sourceChatType?: "direct" | "group" | null;
  taskId?: string | null;
  timezone?: string;
  recurrence?: {
    freq: "daily" | "weekly" | "monthly";
    interval: number;
    byWeekday?: number[];
  } | null;
};
export type AiMemoryItem = {
  _id: string;
  key: string;
  value: string;
  source?: string;
  createdAt?: string;
  updatedAt?: string;
};
export type AiMemoryData = {
  memoryEnabled: boolean;
  counts?: { conversations?: number; memoryItems?: number; embeddings?: number };
  sizes?: Record<string, number>;
  preferences?: AiPreferences;
  conversations?: Array<{
    id: string;
    title?: string;
    messageCount?: number;
  }>;
  memories?: AiMemoryItem[];
  usageLedgerRetained?: boolean;
};
export type AiPreferences = {
  preferredStyle?: string;
  defaultLanguage?: string;
  customPersona?: string;
  optOutPersonalization?: boolean;
  memoryEnabled?: boolean;
};
export type AiUsage = Record<string, unknown>;
export type AiSentiment = { text: string; sentiment: string; score: number };
export type ReminderCreateInput = {
  title: string;
  remindAt: string;
  timezone?: string;
  originalPhrase?: string;
  dateAssumed?: boolean;
  timeAssumed?: boolean;
  preReminderMinutes?: number;
  recurrence?: {
    freq: "daily" | "weekly" | "monthly";
    interval: number;
    byWeekday?: number[];
  } | null;
  sourceChatId?: string | null;
  sourceChatType?: "direct" | "group" | null;
  sourceMessageId?: string | null;
  taskId?: string | null;
};
export type CallCaptionInput = {
  transcript: string;
  speakerId?: string;
  callId?: string;
};
export type CallSummaryInput = {
  transcript: string;
  callId?: string;
  durationSeconds?: number;
};
export type MeetingMinutesInput = { transcript: string; title?: string };
export type AiAudioFile = { uri: string; name: string; type: string };

export const aiApi = {
  correct: async (text: string, signal?: AbortSignal) =>
    dataOf<{ original: string; corrected: string; changes: Array<unknown> }>(
      await api.post("/ai/correct", { text }, { signal }),
    ),
  rewrite: async (text: string, tone: string, signal?: AbortSignal) =>
    dataOf<{ original: string; rewritten: string; tone: string }>(
      await api.post("/ai/rewrite", { text, tone }, { signal }),
    ),
  hinglish: async (text: string, signal?: AbortSignal) =>
    dataOf<{ original: string; translated: string }>(
      await api.post("/ai/hinglish", { text }, { signal }),
    ),
  compose: async (
    input: { intent: string; tone?: string; length?: string; format?: string },
    signal?: AbortSignal,
  ) =>
    dataOf<{ composed: string; tone?: string; length?: string }>(
      await api.post("/ai/compose", input, { signal }),
    ),
  email: async (
    input: {
      recipient?: string;
      subject?: string;
      points: string[] | string;
      tone?: string;
    },
    signal?: AbortSignal,
  ) =>
    dataOf<{ email: string; subject?: string }>(
      await api.post("/ai/email", input, { signal }),
    ),
  translate: async (
    text: string,
    targetLanguage: string,
    signal?: AbortSignal,
  ) =>
    dataOf<{ original: string; translated: string; targetLanguage: string }>(
      await api.post("/ai/translate", { text, targetLanguage }, { signal }),
    ),
  detectLanguage: async (text: string, signal?: AbortSignal) =>
    dataOf<{ language: string; name?: string; confidence?: number }>(
      await api.post("/ai/language/detect", { text }, { signal }),
    ),
  summarize: async (text: string, signal?: AbortSignal) =>
    dataOf<{ original?: string; summary: string; keyPoints?: string[] }>(
      await api.post("/ai/summarize", { text }, { signal }),
    ),
  summarizeConversation: async (
    messages: Array<Record<string, unknown>>,
    title?: string,
    signal?: AbortSignal,
  ) =>
    dataOf<Record<string, unknown>>(
      await api.post("/ai/conversation/summarize", { messages, title }, { signal }),
    ),
  conversationDigest: async (text: string, signal?: AbortSignal) =>
    dataOf<{
      problem: string;
      decisions: string[];
      actionItems: Array<{ task: string; owner: string; due: string | null }>;
    }>(await api.post("/ai/conversation/digest", { text }, { signal })),
  dailyBrief: async (signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.get("/ai/daily-brief", { signal }),
    ),
  dailyDigest: async (signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.get("/ai/productivity/digest", { signal }),
    ),
  chatbot: async (messages: AiChatMessage[], signal?: AbortSignal) =>
    dataOf<{ reply: string }>(
      await api.post("/ai/chatbot", { messages }, { signal }),
    ),
  sentiment: async (text: string, signal?: AbortSignal) =>
    dataOf<AiSentiment>(
      await api.post("/ai/sentiment", { text }, { signal }),
    ),
  chat: async (
    message: string,
    conversationId?: string | null,
    signal?: AbortSignal,
  ) =>
    dataOf<{
      conversationId: string;
      reply: string;
      title?: string;
      messagesCount?: number;
    }>(
      await api.post(
        "/ai/chat",
        { message, conversationId: conversationId || null },
        { signal },
      ),
    ),
  history: async (conversationId?: string, signal?: AbortSignal) =>
    dataOf<AiConversation | AiConversation[]>(
      await api.get("/ai/history", {
        params: conversationId ? { conversationId } : {},
        signal,
      }),
    ),
  deleteHistory: async (id: string) =>
    dataOf<null>(await api.delete(`/ai/history/${pathId(id)}`)),
  smartReplies: async (
    messages: Array<Record<string, unknown>>,
    lastMessage: Record<string, unknown>,
    signal?: AbortSignal,
  ) =>
    dataOf<{ suggestions: string[] }>(
      await api.post("/ai/smart-reply", { messages, lastMessage }, { signal }),
    ),
  groupSummarize: async (
    messages: Array<Record<string, unknown>>,
    groupName?: string,
    signal?: AbortSignal,
  ) =>
    dataOf<Record<string, unknown>>(
      await api.post("/ai/group/summarize", { messages, groupName }, { signal }),
    ),
  communityAssistant: async (
    query: string,
    guidelines?: string,
    signal?: AbortSignal,
  ) =>
    dataOf<{ reply: string }>(
      await api.post(
        "/ai/community/assistant",
        { query, guidelines },
        { signal },
      ),
    ),
  groupAnnouncement: async (
    topic: string,
    pointsInput: string[] | string,
    signal?: AbortSignal,
  ) => {
    const points = Array.isArray(pointsInput)
      ? pointsInput.map((item) => String(item).trim()).filter(Boolean)
      : String(pointsInput || "")
          .split(/\r?\n/)
          .map((item) => item.trim())
          .filter(Boolean);
    return dataOf<{ announcement: string; topic?: string }>(
      await api.post(
        "/ai/group/announcement",
        { topic, points },
        { signal },
      ),
    );
  },
  groupTopics: async (context: string, signal?: AbortSignal) => {
    const raw = dataOf<unknown[] | { topics?: unknown[] }>(
      await api.get("/ai/group/topics", { params: { context }, signal }),
    );
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === "object" && Array.isArray(raw.topics)) {
      return raw.topics;
    }
    return [];
  },
  extractTasks: async (
    input: { text: string; timezone: string; currentDateTime: string },
    signal?: AbortSignal,
  ) =>
    dataOf<{ tasks: Array<Omit<AiTask, "_id">>; isEmpty: boolean }>(
      await api.post("/ai/productivity/tasks/extract", input, { signal }),
    ),
  productivityTasks: async (signal?: AbortSignal) =>
    dataOf<AiTask[]>(await api.get("/ai/productivity/tasks", { signal })),
  updateProductivityTaskStatus: async (
    id: string,
    status: NonNullable<AiTask["status"]>,
  ) =>
    dataOf<AiTask>(
      await api.patch(`/ai/productivity/tasks/${pathId(id)}`, { status }),
    ),
  suggestReminders: async (
    input: { text: string; chatId?: string; timezone?: string; currentDateTime?: string },
    signal?: AbortSignal,
  ) =>
    dataOf<{ reminders?: Array<Record<string, unknown>> } & Record<string, unknown>>(
      await api.post("/ai/productivity/reminders", input, { signal }),
    ),
  detectReminders: async (
    input: {
      text: string;
      timezone: string;
      currentDateTime: string;
      sourceChatId?: string;
    },
    signal?: AbortSignal,
  ) =>
    dataOf<{
      reminders?: Array<Record<string, unknown>>;
      isEmpty?: boolean;
    }>(await api.post("/ai/detect-reminders", input, { signal })),
  extractCalendar: async (
    input: { text: string; timezone?: string; currentDateTime?: string },
    signal?: AbortSignal,
  ) => dataOf<unknown>(await api.post("/ai/productivity/calendar", input, { signal })),
  tasks: async (signal?: AbortSignal) =>
    dataOf<AiTask[]>(await api.get("/tasks", { signal })),
  updateTask: async (
    id: string,
    patch: Partial<Pick<AiTask, "title" | "assignee" | "dueAt" | "priority" | "status">>,
  ) => dataOf<AiTask>(await api.patch(`/tasks/${pathId(id)}`, patch)),
  deleteTask: async (id: string) =>
    dataOf<AiTask>(await api.delete(`/tasks/${pathId(id)}`)),
  createTask: async (task: Pick<AiTask, "title"> & Partial<AiTask>) =>
    dataOf<AiTask>(await api.post("/tasks", task)),
  reminders: async (
    params: {
      status?:
        | "scheduled"
        | "fired"
        | "snoozed"
        | "dismissed"
        | "completed"
        | "missed";
      upcoming?: boolean;
      overdue?: boolean;
    } = {},
    signal?: AbortSignal,
  ) =>
    dataOf<AiReminder[]>(
      await api.get("/reminders", {
        params: {
          ...(params.status ? { status: params.status } : {}),
          ...(params.upcoming !== undefined
            ? { upcoming: String(params.upcoming) }
            : {}),
          ...(params.overdue !== undefined
            ? { overdue: String(params.overdue) }
            : {}),
        },
        signal,
      }),
    ),
  createReminder: async (body: ReminderCreateInput) =>
    dataOf<AiReminder>(await api.post("/reminders", body)),
  updateReminder: async (
    id: string,
    body: Partial<Pick<ReminderCreateInput, "title" | "remindAt" | "recurrence">>,
  ) => dataOf<AiReminder>(await api.patch(`/reminders/${pathId(id)}`, body)),
  deleteReminder: async (id: string) =>
    dataOf<unknown>(await api.delete(`/reminders/${pathId(id)}`)),
  reminderAction: async (
    id: string,
    action: "snooze" | "complete",
    body: Record<string, unknown> = {},
  ) =>
    dataOf<AiReminder>(
      await api.post(`/reminders/${pathId(id)}/${action}`, body),
    ),
  reminderPushPublicKey: async (signal?: AbortSignal) =>
    dataOf<{ publicKey: string | null }>(
      await api.get("/reminders/push-public-key", { signal }),
    ),
  personalization: async (signal?: AbortSignal) =>
    dataOf<AiPreferences>(
      await api.get("/ai/personalization/preferences", { signal }),
    ),
  updatePersonalization: async (body: AiPreferences) =>
    dataOf<AiPreferences>(
      await api.patch("/ai/personalization/preferences", body),
    ),
  insights: async (signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.get("/ai/personalization/insights", { signal }),
    ),
  memory: async (signal?: AbortSignal) =>
    dataOf<AiMemoryData>(await api.get("/ai/memory", { signal })),
  memorySettings: async (memoryEnabled: boolean) =>
    dataOf<{ memoryEnabled: boolean }>(
      await api.patch("/ai/memory/settings", { memoryEnabled }),
    ),
  createMemoryItem: async (key: string, value: string) =>
    dataOf<AiMemoryItem>(
      await api.post("/ai/memory/items", { key, value }),
    ),
  deleteMemoryItem: async (id: string) =>
    dataOf<{ deleted: boolean }>(
      await api.delete(`/ai/memory/items/${pathId(id)}`),
    ),
  exportMemory: async (signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.get("/ai/memory/export", { signal }),
    ),
  purge: async (body: {
    confirmation: "DELETE";
    history: boolean;
    memory: boolean;
    embeddings: boolean;
    tasksReminders: boolean;
  }) =>
    dataOf<Record<string, unknown>>(
      await api.delete("/ai/memory", { data: body }),
    ),
  clearConversationMemory: async () =>
    dataOf<{ cleared: boolean }>(
      await api.delete("/ai/personalization/memory"),
    ),
  usage: async (signal?: AbortSignal) =>
    dataOf<AiUsage>(await api.get("/ai/usage", { signal })),
  securitySpam: async (text: string, signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.post("/ai/security/spam", { text }, { signal }),
    ),
  securityPhishing: async (text: string, signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.post("/ai/security/phishing", { text }, { signal }),
    ),
  securityPrivacy: async (text: string, signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.post("/ai/security/privacy", { text }, { signal }),
    ),
  securityModerate: async (
    text: string,
    targetUserId?: string,
    signal?: AbortSignal,
  ) =>
    dataOf<Record<string, unknown>>(
      await api.post(
        "/ai/security/moderate",
        { text, ...(targetUserId ? { targetUserId } : {}) },
        { signal },
      ),
    ),
  transcribe: async (
    file: AiAudioFile,
    signal?: AbortSignal,
  ) => {
    const body = new FormData();
    body.append("audio", file as unknown as Blob);
    return dataOf<{ transcript: string; mimeType: string; mode: string }>(
      await api.post("/ai/voice/transcribe", body, {
        signal,
        timeout: 120_000,
        headers: { "Content-Type": "multipart/form-data" },
      }),
    );
  },
  speech: async (
    text: string,
    voice?: string,
    speed?: number,
    signal?: AbortSignal,
  ) =>
    dataOf<{
      text: string;
      voice?: string;
      speed?: number;
      mimeType: string;
      audioBase64: string;
    }>(
      await api.post(
        "/ai/voice/speech",
        {
          text,
          ...(voice ? { voice } : {}),
          ...(speed !== undefined ? { speed } : {}),
        },
        { signal },
      ),
    ),
  summarizeVoice: async (transcript: string, signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.post("/ai/voice/summarize", { transcript }, { signal }),
    ),
  callCaption: async (body: CallCaptionInput, signal?: AbortSignal) =>
    dataOf<{
      callId?: string;
      speakerId: string;
      timestamp: string;
      text: string;
      isFinal: boolean;
    }>(await api.post("/ai/calling/caption", body, { signal })),
  summarizeCall: async (body: CallSummaryInput, signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.post("/ai/calling/summarize", body, { signal }),
    ),
  meetingMinutes: async (body: MeetingMinutesInput, signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.post("/ai/calling/minutes", body, { signal }),
    ),
  noiseProfile: async (signal?: AbortSignal) =>
    dataOf<Record<string, unknown>>(
      await api.get("/ai/calling/noise-profile", { signal }),
    ),
};
