import { AppState, type AppStateStatus } from "react-native";
import { BASE_URL } from "../api/client";
import type {
  CategoryCounts,
  NotificationItem,
} from "../api/notifications.api";
import { normalizeNotificationItem } from "../api/notifications.api";
import { tokenStorage } from "../storage/tokenStorage";

export type NotificationSocketHandlers = {
  onConnected?: () => void;
  onNew?: (notification: NotificationItem) => void;
  onCountUpdated?: (payload: {
    count: number;
    categoryCounts: CategoryCounts;
  }) => void;
  onRead?: (payload: { id: string; category?: string }) => void;
  onUnread?: (payload: { id: string; category?: string }) => void;
  onDeleted?: (payload: { id: string }) => void;
  onCleared?: (payload: { category?: string }) => void;
  onSettingsUpdated?: (payload: { settings?: unknown; updatedAt?: string }) => void;
  onPreferencesUpdated?: (payload: {
    preferences?: unknown;
    updatedAt?: string;
  }) => void;
  onPrivacyUpdated?: (privacy: unknown) => void;
  onRelationsUpdated?: (payload: {
    blockedUsers?: string[];
    favorites?: string[];
  }) => void;
};

const toSocketWsUrl = (): string => {
  const cleaned = BASE_URL.replace(/\/api\/v1\/?$/i, "").replace(/\/+$/, "");
  const wsOrigin = cleaned.replace(/^http/i, (m) =>
    m.toLowerCase() === "https" ? "wss" : "ws",
  );
  return `${wsOrigin}/socket.io/?EIO=4&transport=websocket`;
};

const BASE_BACKOFF_MS = 1500;
const MAX_BACKOFF_MS = 60000;
const SLOW_RECOVERY_INTERVAL_MS = 60000;
const MAX_FAST_HANDSHAKE_FAILURES = 5;

const subscribers = new Set<NotificationSocketHandlers>();
let ws: WebSocket | null = null;
let openPromise: Promise<void> | null = null;
let shouldStayConnected = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let consecutiveHandshakeFailures = 0;
let lastTokenSeen: string | null = null;
let activeSocketId: string | null = null;

let appStateSubscription: { remove?: () => void } | null = null;
let tokenUnsubscribe: (() => void) | null = null;
let webOnlineHandler: (() => void) | null = null;

const emitToSubscribers = (
  fn: (h: NotificationSocketHandlers) => void,
) => {
  for (const h of subscribers) {
    try {
      fn(h);
    } catch {}
  }
};

const handleSocketIoEvent = (eventName: string, payload: any) => {
  switch (eventName) {
    case "notification:new": {
      const normalized = normalizeNotificationItem(payload);
      if (normalized) {
        emitToSubscribers((h) => h.onNew?.(normalized));
      }
      break;
    }
    case "notification:count:updated": {
      const count =
        typeof payload?.count === "number" && Number.isFinite(payload.count)
          ? Math.max(0, payload.count)
          : 0;
      const categoryCounts =
        payload?.categoryCounts && typeof payload.categoryCounts === "object"
          ? payload.categoryCounts
          : {};
      emitToSubscribers((h) => h.onCountUpdated?.({ count, categoryCounts }));
      break;
    }
    case "notification:read": {
      const id = String(payload?.id ?? "").trim();
      if (id) {
        emitToSubscribers((h) =>
          h.onRead?.({ id, category: payload?.category }),
        );
      }
      break;
    }
    case "notification:unread": {
      const id = String(payload?.id ?? "").trim();
      if (id) {
        emitToSubscribers((h) =>
          h.onUnread?.({ id, category: payload?.category }),
        );
      }
      break;
    }
    case "notification:deleted": {
      const id = String(payload?.id ?? "").trim();
      if (id) {
        emitToSubscribers((h) => h.onDeleted?.({ id }));
      }
      break;
    }
    case "notification:cleared": {
      emitToSubscribers((h) => h.onCleared?.({ category: payload?.category }));
      break;
    }
    case "settings:notifications:updated": {
      emitToSubscribers((h) =>
        h.onSettingsUpdated?.({
          settings: payload?.settings ?? payload,
          updatedAt: payload?.updatedAt,
        }),
      );
      break;
    }
    case "settings:notifications:preferences:updated": {
      emitToSubscribers((h) =>
        h.onPreferencesUpdated?.({
          preferences: payload?.preferences ?? payload,
          updatedAt: payload?.updatedAt,
        }),
      );
      break;
    }
    case "privacy:settings-updated":
    case "privacy:update": {
      if (payload && typeof payload === "object") {
        emitToSubscribers((h) => h.onPrivacyUpdated?.(payload));
      }
      break;
    }
    case "relationsUpdated": {
      emitToSubscribers((h) =>
        h.onRelationsUpdated?.({
          blockedUsers: Array.isArray(payload?.blockedUsers)
            ? payload.blockedUsers.map(String)
            : undefined,
          favorites: Array.isArray(payload?.favorites)
            ? payload.favorites.map(String)
            : undefined,
        }),
      );
      break;
    }
    default:
      break;
  }
};

const clearReconnectTimer = () => {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
};

const withJitter = (ms: number): number => {
  const factor = 0.8 + Math.random() * 0.4; // +/- 20% jitter
  return Math.max(250, Math.round(ms * factor));
};

const computeNextDelay = (): number => {
  if (consecutiveHandshakeFailures >= MAX_FAST_HANDSHAKE_FAILURES) {
    // Exit tight retry loop into slow capped recovery while waiting for foreground/network/token triggers
    return withJitter(SLOW_RECOVERY_INTERVAL_MS);
  }
  const exp = BASE_BACKOFF_MS * Math.pow(2, reconnectAttempt);
  reconnectAttempt = Math.min(reconnectAttempt + 1, 6);
  return withJitter(Math.min(MAX_BACKOFF_MS, exp));
};

const scheduleReconnect = () => {
  clearReconnectTimer();
  if (!shouldStayConnected) return;
  const delay = computeNextDelay();
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void openSocket();
  }, delay);
};

const detachRecoveryTriggers = () => {
  if (appStateSubscription) {
    appStateSubscription.remove?.();
    appStateSubscription = null;
  }
  if (tokenUnsubscribe) {
    tokenUnsubscribe();
    tokenUnsubscribe = null;
  }
  if (webOnlineHandler && typeof window !== "undefined") {
    window.removeEventListener?.("online", webOnlineHandler);
    webOnlineHandler = null;
  }
};

const attachRecoveryTriggers = () => {
  if (!appStateSubscription && AppState?.addEventListener) {
    appStateSubscription = AppState.addEventListener(
      "change",
      (nextState: AppStateStatus) => {
        if (nextState === "active" && shouldStayConnected) {
          triggerImmediateReconnect();
        }
      },
    );
  }

  if (!tokenUnsubscribe && typeof tokenStorage?.subscribe === "function") {
    tokenUnsubscribe = tokenStorage.subscribe(() => {
      if (shouldStayConnected) {
        triggerImmediateReconnect();
      }
    });
  }

  if (
    !webOnlineHandler &&
    typeof window !== "undefined" &&
    typeof window.addEventListener === "function"
  ) {
    webOnlineHandler = () => {
      if (shouldStayConnected) {
        triggerImmediateReconnect();
      }
    };
    window.addEventListener("online", webOnlineHandler);
  }
};

function closeActiveSocket() {
  activeSocketId = null;
  if (!ws) return;
  const current = ws;
  ws = null;
  current.onopen = null;
  current.onmessage = null;
  current.onerror = null;
  current.onclose = null;
  try {
    current.close();
  } catch {}
}

function triggerImmediateReconnect() {
  if (!shouldStayConnected) return;
  if (
    ws &&
    (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }
  clearReconnectTimer();
  reconnectAttempt = 0;
  consecutiveHandshakeFailures = 0;
  void openSocket();
}

async function openSocket(): Promise<void> {
  if (!shouldStayConnected) return;
  if (typeof WebSocket !== "function") return;
  if (
    ws &&
    (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }
  if (openPromise) return openPromise;

  openPromise = (async () => {
    const token = await tokenStorage.get().catch(() => null);
    if (!token || !shouldStayConnected) return;
    if (
      ws &&
      (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    lastTokenSeen = token;

    try {
      let didOpen = false;
      const socket = new WebSocket(toSocketWsUrl());
      ws = socket;

      socket.onopen = () => {
        if (ws !== socket) return;
        didOpen = true;
        consecutiveHandshakeFailures = 0;
        reconnectAttempt = 0;
      };

      socket.onmessage = (event) => {
        if (ws !== socket) return;
        didOpen = true;
        consecutiveHandshakeFailures = 0;
        const raw = typeof event?.data === "string" ? event.data : "";
        if (!raw) return;

        // Engine.IO ping -> pong
        if (raw === "2") {
          try {
            socket.send("3");
          } catch {}
          return;
        }

        // Engine.IO OPEN ("0{...}") -> send Socket.IO CONNECT ("40{lastTokenSeen}")
        if (raw.startsWith("0")) {
          try {
            socket.send(`40${JSON.stringify({ token: lastTokenSeen })}`);
          } catch {}
          return;
        }

        // Socket.IO CONNECT ACK ("40{...}")
        if (raw.startsWith("40")) {
          reconnectAttempt = 0;
          consecutiveHandshakeFailures = 0;
          try {
            const ack = JSON.parse(raw.slice(2));
            activeSocketId =
              typeof ack?.sid === "string" && ack.sid.trim()
                ? ack.sid.trim()
                : null;
          } catch {
            activeSocketId = null;
          }
          emitToSubscribers((h) => h.onConnected?.());
          return;
        }

        // Socket.IO EVENT ("42[\"event\", payload]")
        if (raw.startsWith("42")) {
          try {
            const parsed = JSON.parse(raw.slice(2));
            if (Array.isArray(parsed) && typeof parsed[0] === "string") {
              handleSocketIoEvent(parsed[0], parsed[1]);
            }
          } catch {}
        }
      };

      socket.onerror = () => {
        // Handled via onclose backoff & recovery triggers without logging tokens
      };

      socket.onclose = () => {
        if (ws === socket) {
          ws = null;
          activeSocketId = null;
        }
        if (!didOpen) {
          consecutiveHandshakeFailures += 1;
        }
        if (shouldStayConnected) {
          scheduleReconnect();
        }
      };
    } catch {
      consecutiveHandshakeFailures += 1;
      if (shouldStayConnected) {
        scheduleReconnect();
      }
    }
  })().finally(() => {
    openPromise = null;
  });

  return openPromise;
}

export const notificationSocket = {
  subscribe(handlers: NotificationSocketHandlers): () => void {
    subscribers.add(handlers);
    return () => {
      subscribers.delete(handlers);
    };
  },

  connect() {
    shouldStayConnected = true;
    attachRecoveryTriggers();
    void openSocket();
  },

  reconnect() {
    shouldStayConnected = true;
    attachRecoveryTriggers();
    triggerImmediateReconnect();
  },

  disconnect() {
    shouldStayConnected = false;
    reconnectAttempt = 0;
    consecutiveHandshakeFailures = 0;
    lastTokenSeen = null;
    activeSocketId = null;
    clearReconnectTimer();
    detachRecoveryTriggers();
    closeActiveSocket();
  },

  getSocketId(): string | null {
    return activeSocketId;
  },

  emitPrivacyUpdate(): boolean {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(`42${JSON.stringify(["privacy:update"])}`);
      return true;
    } catch {
      return false;
    }
  },

  /** Exposed strictly for deterministic integration testing */
  _dispatchTestEvent(eventName: string, payload: unknown) {
    handleSocketIoEvent(eventName, payload);
  },

  /** Exposed strictly for deterministic integration testing of socket lifecycle & backoff */
  _getDebugState() {
    return {
      shouldStayConnected,
      hasSocket: ws !== null,
      hasReconnectTimer: reconnectTimer !== null,
      reconnectAttempt,
      consecutiveHandshakeFailures,
    };
  },
};
