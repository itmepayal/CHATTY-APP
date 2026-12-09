import {
  chattyCryptoMlsBridge,
  probeNativeMlsReadiness,
} from "../../../modules/chatty-crypto";
import { clearDeviceCache, getDeviceId } from "./e2eeDevice";
import {
  probeMobileMlsBootstrap,
  type MlsBootstrapDiagnostics,
} from "./mlsBootstrap";
import {
  ackMlsWelcomeApi,
  listPendingMlsWelcomesApi,
  syncMlsConversationEventsApi,
} from "./mlsApi";
import { loadSealedMlsState, saveSealedMlsState } from "./mlsStateStore";

export interface MobileMlsSocketPayload {
  id?: string;
  welcomeId?: string;
  conversationType?: "dm" | "group";
  conversationId?: string;
  mlsGroupId?: string;
  messageType?: "proposal" | "commit" | "welcome" | "application";
  epoch?: number;
  sequence?: number;
  senderUserId?: string;
  senderDeviceId?: string;
  payload?: string;
}

class MobileMlsCoordinator {
  private userId: string | null = null;
  private deviceId: string | null = null;
  private diagnostics: MlsBootstrapDiagnostics = {
    mlsActive: false,
    phase: "idle",
    nativeEngineStatus: "uninitialized",
    secureStorageReady: false,
    serverStatus: null,
    retryable: true,
    errorMessage: null,
  };
  private seenEventIds = new Set<string>();
  private pendingSyncGroups = new Set<string>();
  private listeners = new Set<(snap: MlsBootstrapDiagnostics) => void>();

  subscribe(fn: (snap: MlsBootstrapDiagnostics) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // ignore
      }
    }
  }

  getSnapshot(): MlsBootstrapDiagnostics & {
    userId: string | null;
    deviceId: string | null;
    pendingSyncGroupCount: number;
  } {
    return {
      ...this.diagnostics,
      userId: this.userId,
      deviceId: this.deviceId,
      pendingSyncGroupCount: this.pendingSyncGroups.size,
    };
  }

  async initialize(params: {
    userId: string;
    checkRemote?: boolean;
  }): Promise<ReturnType<MobileMlsCoordinator["getSnapshot"]>> {
    this.userId = String(params.userId);
    this.deviceId = await getDeviceId();
    this.diagnostics = await probeMobileMlsBootstrap({
      userId: this.userId,
      checkRemote: params.checkRemote,
    });
    this.notify();
    return this.getSnapshot();
  }

  clearSession(): void {
    // Preserve SecureStore sealing keys and encrypted MLS snapshots across logout.
    this.userId = null;
    this.deviceId = null;
    this.seenEventIds.clear();
    this.pendingSyncGroups.clear();
    this.diagnostics = {
      mlsActive: false,
      phase: "idle",
      nativeEngineStatus: "uninitialized",
      secureStorageReady: false,
      serverStatus: null,
      retryable: true,
      errorMessage: null,
    };
    this.notify();
  }

  private isDuplicateEvent(payload?: MobileMlsSocketPayload | null): boolean {
    const key = payload?.id || payload?.welcomeId;
    if (!key) return false;
    const str = String(key);
    if (this.seenEventIds.has(str)) return true;
    this.seenEventIds.add(str);
    if (this.seenEventIds.size > 2000) {
      const oldest = this.seenEventIds.values().next().value;
      if (oldest) this.seenEventIds.delete(oldest);
    }
    return false;
  }

  handleDeviceChangedEvent(payload?: { userId?: string }): void {
    clearDeviceCache(payload?.userId);
    this.notify();
  }

  async handleMlsSocketEvent(
    eventName:
      | "e2ee:mls:proposal"
      | "e2ee:mls:commit"
      | "e2ee:mls:welcome"
      | "e2ee:mls:message",
    payload?: MobileMlsSocketPayload | null,
  ): Promise<{
    handled: boolean;
    duplicate?: boolean;
    queuedForSync?: boolean;
    reason?: string;
    result?: unknown;
  }> {
    if (!payload || this.isDuplicateEvent(payload)) {
      return { handled: false, duplicate: true };
    }

    const groupId = payload.mlsGroupId ? String(payload.mlsGroupId) : null;
    if (groupId) {
      this.pendingSyncGroups.add(groupId);
    }

    const probe = probeNativeMlsReadiness();
    if (!probe.available || !this.diagnostics.mlsActive) {
      this.notify();
      return {
        handled: false,
        queuedForSync: Boolean(groupId),
        reason: "NATIVE_MLS_MODULE_NOT_COMPILED",
      };
    }

    if (eventName === "e2ee:mls:welcome" && payload.payload) {
      const res = await chattyCryptoMlsBridge.processWelcome({
        welcomePayload: payload.payload,
      });
      if (this.userId && this.deviceId) {
        const snapshot = await chattyCryptoMlsBridge.exportStateSnapshot({
          userId: this.userId,
          deviceId: this.deviceId,
        });
        await saveSealedMlsState(this.userId, this.deviceId, snapshot);
        if (payload.welcomeId) {
          await ackMlsWelcomeApi(payload.welcomeId, this.deviceId).catch(() => {});
        }
      }
      if (groupId) this.pendingSyncGroups.delete(groupId);
      return { handled: true, result: res };
    }

    if (eventName === "e2ee:mls:commit" && groupId && payload.payload) {
      const res = await chattyCryptoMlsBridge.processCommit({
        mlsGroupId: groupId,
        commitPayload: payload.payload,
        epoch: Number(payload.epoch ?? 0),
      });
      this.pendingSyncGroups.delete(groupId);
      return { handled: true, result: res };
    }

    if (eventName === "e2ee:mls:proposal" && groupId && payload.payload) {
      const res = await chattyCryptoMlsBridge.processProposal({
        mlsGroupId: groupId,
        proposalPayload: payload.payload,
        epoch: Number(payload.epoch ?? 0),
      });
      return { handled: true, result: res };
    }

    if (eventName === "e2ee:mls:message" && groupId && payload.payload) {
      const res = await chattyCryptoMlsBridge.decryptMessage({
        mlsGroupId: groupId,
        ciphertextPayload: payload.payload,
        epoch: Number(payload.epoch ?? 0),
      });
      return { handled: true, result: res };
    }

    return { handled: false, reason: "INVALID_MLS_PAYLOAD" };
  }

  async syncPendingWelcomesAndGroups(afterEpoch = 0): Promise<void> {
    if (!this.userId || !this.deviceId) {
      throw new Error("Authenticated userId and deviceId required to sync MLS.");
    }
    const probe = probeNativeMlsReadiness();
    if (!probe.available) {
      chattyCryptoMlsBridge.getGroupEpoch({ mlsGroupId: "sync-probe" });
      return;
    }

    const sealed = await loadSealedMlsState(this.userId, this.deviceId, {
      asText: true,
    });
    if (typeof sealed === "string" && sealed) {
      await chattyCryptoMlsBridge.importStateSnapshot({
        userId: this.userId,
        deviceId: this.deviceId,
        snapshotB64: sealed,
      });
    }

    const welcomeRes = await listPendingMlsWelcomesApi(this.deviceId);
    for (const w of welcomeRes?.welcomes || []) {
      await this.handleMlsSocketEvent("e2ee:mls:welcome", w);
    }

    for (const gid of [...this.pendingSyncGroups]) {
      const syncRes = await syncMlsConversationEventsApi(gid, {
        deviceId: this.deviceId,
        afterEpoch,
      });
      for (const ev of syncRes?.events || []) {
        const evName =
          ev.messageType === "commit" ? "e2ee:mls:commit" : "e2ee:mls:proposal";
        await this.handleMlsSocketEvent(evName, { ...ev, mlsGroupId: gid });
      }
      this.pendingSyncGroups.delete(gid);
    }
  }
}

export const mobileMlsCoordinator = new MobileMlsCoordinator();
export default MobileMlsCoordinator;
