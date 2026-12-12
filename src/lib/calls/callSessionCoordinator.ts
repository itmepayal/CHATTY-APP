export type CallSessionKind = "direct" | "group";

let activeSession: CallSessionKind | null = null;

/** Serialize native call ownership so direct and group sessions cannot overlap. */
export function claimCallSession(kind: CallSessionKind): boolean {
  if (activeSession && activeSession !== kind) return false;
  activeSession = kind;
  return true;
}

export function releaseCallSession(kind: CallSessionKind): void {
  if (activeSession === kind) activeSession = null;
}

export function getActiveCallSession(): CallSessionKind | null {
  return activeSession;
}
