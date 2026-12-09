import { useSyncExternalStore } from "react";
import { privacyApi } from "../api/privacy.api";
import {
  clearChatUnlockTokens,
  configureChatUnlock,
  getChatUnlockToken,
  setChatUnlockToken,
} from "../api/messages.api";
import { privacyStore } from "../privacy/privacyStore";

export type ChatLockState = {
  unlockedInSession: Record<string, boolean>;
  activeModalChatId: string | null;
  verifying: boolean;
  error: string | null;
};

type PendingWaiter = {
  chatId: string;
  resolve: (token: string | null) => void;
};

let state: ChatLockState = {
  unlockedInSession: {},
  activeModalChatId: null,
  verifying: false,
  error: null,
};

const listeners = new Set<() => void>();
const waiters: PendingWaiter[] = [];

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

function setState(updater: Partial<ChatLockState> | ((prev: ChatLockState) => ChatLockState)) {
  state = typeof updater === "function" ? updater(state) : { ...state, ...updater };
  notify();
}

function flushWaiters(chatId: string, token: string | null) {
  for (let i = waiters.length - 1; i >= 0; i -= 1) {
    if (waiters[i].chatId === chatId || waiters[i].chatId === "app" || chatId === "app") {
      const [w] = waiters.splice(i, 1);
      w.resolve(token);
    }
  }
}

function initUnlockBridge() {
  configureChatUnlock({
    getUnlockToken: (chatId) => {
      const direct = getChatUnlockToken(chatId);
      if (direct) return direct;
      return null;
    },
    onChatLocked: (chatId) => {
      if (chatId) {
        setState((prev) => {
          const next = { ...prev.unlockedInSession };
          delete next[String(chatId)];
          return { ...prev, unlockedInSession: next };
        });
      }
    },
    requestUnlock: (chatId) => chatLockManager.requestUnlock(chatId ?? "app"),
  });
}

initUnlockBridge();

export const chatLockManager = {
  getState(): ChatLockState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  isChatLocked(chatId?: string | null): boolean {
    if (!chatId) return false;
    const cid = String(chatId);
    const lockedChats = (privacyStore.getState().privacy.lockedChats || []).map(String);
    if (!lockedChats.includes(cid)) return false;
    if (state.unlockedInSession[cid]) return false;
    return !getChatUnlockToken(cid);
  },

  isChatLockConfigured(chatId?: string | null): boolean {
    if (!chatId) return false;
    const cid = String(chatId);
    const lockedChats = (privacyStore.getState().privacy.lockedChats || []).map(String);
    return lockedChats.includes(cid);
  },

  openUnlockModal(chatId: string) {
    const cid = String(chatId || "app").trim() || "app";
    setState({ activeModalChatId: cid, verifying: false, error: null });
  },

  requestUnlock(chatId?: string | null): Promise<string | null> {
    const cid = String(chatId || "app").trim() || "app";
    return new Promise((resolve) => {
      waiters.push({ chatId: cid, resolve });
      setState({ activeModalChatId: cid, verifying: false, error: null });
    });
  },

  cancelUnlock() {
    const cid = state.activeModalChatId || "app";
    setState({ activeModalChatId: null, verifying: false, error: null });
    flushWaiters(cid, null);
  },

  async verifyPin(pin: string, chatId?: string | null): Promise<string | null> {
    const cid = String(chatId ?? state.activeModalChatId ?? "app").trim() || "app";
    const cleanPin = typeof pin === "string" ? pin.trim() : String(pin ?? "").trim();
    if (!cleanPin) {
      setState({ error: "Enter your PIN." });
      return null;
    }

    setState({ verifying: true, error: null });
    try {
      // A conversation PIN may exist without enabling this device's global
      // App Lock. In that case, verify against the account conversation PIN.
      const res = await privacyApi.verifyLockPin({
        pin: cleanPin,
        chatId: cid !== "app" ? cid : undefined,
        scope: cid,
      }, { deviceScoped: cid === "app" });
      const token = String(res.unlockToken || "").trim();
      if (token) {
        setChatUnlockToken(cid, token);
      }
      setState((prev) => ({
        ...prev,
        unlockedInSession: {
          ...prev.unlockedInSession,
          [cid]: true,
        },
        activeModalChatId: null,
        verifying: false,
        error: null,
      }));
      flushWaiters(cid, token || null);
      return token || null;
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        "Incorrect PIN. Please try again.";
      setState({ verifying: false, error: msg });
      return null;
    }
  },

  lockChat(chatId: string) {
    const cid = String(chatId);
    setChatUnlockToken(cid, null);
    setState((prev) => {
      const next = { ...prev.unlockedInSession };
      delete next[cid];
      return { ...prev, unlockedInSession: next };
    });
    try {
      import("./messagesStore")
        .then(({ messagesStore }) => {
          messagesStore.purgeLockedConversations([cid]);
        })
        .catch(() => {});
      import("../groups/groupsStore")
        .then(({ groupsStore }) => {
          groupsStore.purgeLockedGroups([cid]);
        })
        .catch(() => {});
    } catch {}
  },

  lockAll() {
    clearChatUnlockTokens();
    const pending = [...waiters];
    waiters.length = 0;
    for (const w of pending) w.resolve(null);
    setState({
      unlockedInSession: {},
      activeModalChatId: null,
      verifying: false,
      error: null,
    });
    try {
      const lockedIds = (privacyStore.getState().privacy.lockedChats || []).map(String);
      if (lockedIds.length > 0) {
        import("./messagesStore")
          .then(({ messagesStore }) => {
            messagesStore.purgeLockedConversations(lockedIds);
          })
          .catch(() => {});
        import("../groups/groupsStore")
          .then(({ groupsStore }) => {
            groupsStore.purgeLockedGroups(lockedIds);
          })
          .catch(() => {});
      }
    } catch {}
  },

  reset() {
    this.lockAll();
  },
};

export function useChatLock() {
  const snapshot = useSyncExternalStore(
    chatLockManager.subscribe,
    chatLockManager.getState,
    chatLockManager.getState,
  );
  return {
    ...snapshot,
    isChatLocked: chatLockManager.isChatLocked,
    isChatLockConfigured: chatLockManager.isChatLockConfigured,
    openUnlockModal: chatLockManager.openUnlockModal,
    requestUnlock: chatLockManager.requestUnlock,
    cancelUnlock: chatLockManager.cancelUnlock,
    verifyPin: chatLockManager.verifyPin,
    lockChat: chatLockManager.lockChat,
    lockAll: chatLockManager.lockAll,
  };
}

export default chatLockManager;
