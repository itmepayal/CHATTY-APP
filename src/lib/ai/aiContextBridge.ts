export type AiConversationContext = { text: string; title: string };
const pendingContexts = new Map<string, AiConversationContext>();

export function storeAiConversationContext(id: string, context: AiConversationContext) {
  pendingContexts.set(id, context);
}

export function takeAiConversationContext(id: string) {
  const context = pendingContexts.get(id) ?? null;
  pendingContexts.delete(id);
  return context;
}
