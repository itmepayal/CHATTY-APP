import { api } from "./client";

export type ChatPreferences = {
  enterToSend: boolean;
  largeEmoji: boolean;
  autoScroll: boolean;
};

export type ChatPreferencesSnapshot = ChatPreferences & {
  version: number;
  updatedAt: string | null;
};

export const DEFAULT_CHAT_PREFERENCES: ChatPreferences = {
  enterToSend: true,
  largeEmoji: true,
  autoScroll: true,
};

export function normalizeChatPreferences(raw: unknown): ChatPreferencesSnapshot {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  return {
    enterToSend: typeof value.enterToSend === "boolean" ? value.enterToSend :
      typeof value.enterIsSend === "boolean" ? value.enterIsSend : DEFAULT_CHAT_PREFERENCES.enterToSend,
    largeEmoji: typeof value.largeEmoji === "boolean" ? value.largeEmoji : DEFAULT_CHAT_PREFERENCES.largeEmoji,
    autoScroll: typeof value.autoScroll === "boolean" ? value.autoScroll : DEFAULT_CHAT_PREFERENCES.autoScroll,
    version: Number.isFinite(Number(value.version)) ? Math.max(0, Number(value.version)) : 0,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : null,
  };
}

export const chatPreferencesApi = {
  async get(): Promise<ChatPreferencesSnapshot> {
    const response = await api.get("/users/chat-prefs");
    return normalizeChatPreferences(response.data?.data ?? response.data?.chatPrefs ?? response.data);
  },
  async update(patch: Partial<ChatPreferences>): Promise<ChatPreferencesSnapshot> {
    const response = await api.patch("/users/chat-prefs", patch);
    return normalizeChatPreferences(response.data?.data ?? response.data?.chatPrefs ?? response.data);
  },
};
