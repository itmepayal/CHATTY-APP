const pendingDrafts = new Map<string, { id: string; text: string }>();

export function storeAiDraft(conversationId: string, text: string) {
  pendingDrafts.set(conversationId, { id: `${Date.now()}-${Math.random()}`, text });
}

export function takeAiDraft(conversationId: string) {
  const draft = pendingDrafts.get(conversationId) ?? null;
  pendingDrafts.delete(conversationId);
  return draft;
}
