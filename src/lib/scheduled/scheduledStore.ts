import {
  MAX_TEXT_LENGTH,
  type GetScheduledParams,
  type ScheduledMessageRecord,
  type ScheduledRecurrence,
  type UpdateScheduledPayload,
  normalizeMessagesError,
} from "../api/messages.api";
import {
  type CreateScheduledPayload,
  scheduledApi,
} from "../api/scheduled.api";
import {
  decryptGroupText,
  encryptGroupText,
  getGroupLatestVersion,
  loadGroupKeys,
  prepareGroupKeys,
} from "../e2ee/e2eeGroup";
import { getCachedPlaintext, setCachedPlaintext } from "../e2ee/e2eeKeyStore";
import { E2EE_STATUS, mobileE2EEManager } from "../e2ee/e2eeManager";
import { decryptDmMessage, encryptForPeer } from "../e2ee/e2eeMessages";
import { notificationSocket } from "../realtime/notificationSocket";
import { authState } from "../storage/authState";
import { tokenStorage } from "../storage/tokenStorage";
import { groupsStore } from "../groups/groupsStore";

export const SCHEDULE_MIN_LEAD_MS = 30_000;
export const SCHEDULE_RECOMMENDED_LEAD_MS = 60_000;
export const SCHEDULE_MAX_LEAD_MS = 30 * 86_400_000;
export const SCHEDULE_GROUP_MAX_TEXT = 2000;

export type ScheduledInFlightAction = "send" | "cancel" | "edit";

export type ScheduledStoreState = {
  items: ScheduledMessageRecord[];
  loaded: boolean;
  loading: boolean;
  refreshing: boolean;
  creating: boolean;
  error: string | null;
  inFlightById: Record<string, ScheduledInFlightAction | undefined>;
};

export type CreateUnifiedScheduleInput = {
  messageType: "direct" | "group";
  receiverId?: string;
  groupId?: string;
  text: string;
  scheduledFor: string;
  timezone?: string;
  recurrence?: ScheduledRecurrence;
  clientRequestId?: string;
};

const createInitialState = (): ScheduledStoreState => ({
  items: [],
  loaded: false,
  loading: false,
  refreshing: false,
  creating: false,
  error: null,
  inFlightById: {},
});

let state: ScheduledStoreState = createInitialState();
const listeners = new Set<() => void>();
let lifecycleInitialized = false;
let socketUnsubscribe: (() => void) | null = null;
let authUnsubscribe: (() => void) | null = null;
let fetchPromise: Promise<ScheduledMessageRecord[]> | null = null;

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

function setState(
  updater:
    | Partial<ScheduledStoreState>
    | ((prev: ScheduledStoreState) => ScheduledStoreState),
) {
  state = typeof updater === "function" ? updater(state) : { ...state, ...updater };
  notify();
}

export function getScheduleRecordId(item: Pick<ScheduledMessageRecord, "_id" | "id">): string {
  return String(item._id || item.id || "");
}

const sameId = (a: unknown, b: unknown): boolean =>
  Boolean(a && b && String(a) === String(b));

export function isSchedulePending(status?: string | null): boolean {
  return status === "pending" || status === "scheduled";
}

export function resolveDeviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function extractUserIdFromJwt(token: string | null): string | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
    const atobFn =
      typeof globalThis.atob === "function"
        ? globalThis.atob
        : (s: string) => {
            const B = (
              globalThis as {
                Buffer?: { from: (v: string, enc: string) => { toString: (enc: string) => string } };
              }
            ).Buffer;
            return B ? B.from(s, "base64").toString("utf8") : "";
          };
    const parsed = JSON.parse(atobFn(padded));
    const uid = parsed?.userId ?? parsed?.id ?? parsed?._id ?? parsed?.sub;
    return uid ? String(uid) : null;
  } catch {
    return null;
  }
}

async function resolveCurrentUserId(): Promise<string | null> {
  const tok = await tokenStorage.get().catch(() => null);
  return extractUserIdFromJwt(tok);
}

function dedupeAndSortScheduled(list: ScheduledMessageRecord[]): ScheduledMessageRecord[] {
  const map = new Map<string, ScheduledMessageRecord>();
  for (const item of list) {
    const id = getScheduleRecordId(item);
    if (!id) continue;
    map.set(id, { ...item, _id: item._id || id, id });
  }
  return Array.from(map.values()).sort((a, b) => {
    const ta = new Date(a.scheduledFor).getTime();
    const tb = new Date(b.scheduledFor).getTime();
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });
}

function isE2EEConfigured(uid: string | null): Promise<boolean> | boolean {
  if (
    mobileE2EEManager.status === E2EE_STATUS.READY ||
    mobileE2EEManager.status === E2EE_STATUS.RESTORE_REQUIRED ||
    mobileE2EEManager.status === E2EE_STATUS.ERROR ||
    mobileE2EEManager.status === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE ||
    mobileE2EEManager.status === E2EE_STATUS.SETTING_UP ||
    mobileE2EEManager.status === E2EE_STATUS.RESTORING ||
    Boolean(
      mobileE2EEManager.serverStatus?.hasPublicKey ||
        mobileE2EEManager.serverStatus?.hasKey,
    )
  ) {
    return true;
  }
  return uid ? mobileE2EEManager.hasLocalKey(uid) : false;
}

export async function decryptScheduledRecord(
  item: ScheduledMessageRecord,
  uid?: string | null,
): Promise<ScheduledMessageRecord> {
  const id = getScheduleRecordId(item);
  const resolvedUid = uid !== undefined ? uid : await resolveCurrentUserId();
  const isGroup = item.messageType === "group" || Boolean(item.groupId);
  const isEncrypted = Boolean(
    item.e2ee || item.encrypted || item.iv || item.keyEnvelopes?.length,
  );

  if (!isEncrypted || !item.text) {
    return { ...item, _id: item._id || id, id };
  }

  if (isGroup && item.groupId) {
    const gid = String(item.groupId);
    try {
      if (resolvedUid && mobileE2EEManager.status !== E2EE_STATUS.READY) {
        await mobileE2EEManager.init(resolvedUid).catch(() => {});
      }
      await loadGroupKeys(gid).catch(() => 0);
      if (item.iv && item.groupKeyVersion != null) {
        const plain = await decryptGroupText(
          gid,
          Number(item.groupKeyVersion),
          item.text,
          item.iv,
          {
            ...item,
            senderId: item.senderId ?? resolvedUid,
          },
        );
        return {
          ...item,
          _id: item._id || id,
          id,
          text: plain,
          decrypted: true,
          decryptFailed: false,
        };
      }
    } catch {}

    if (resolvedUid && id) {
      const cached = await getCachedPlaintext(resolvedUid, id).catch(() => null);
      if (cached) {
        return {
          ...item,
          _id: item._id || id,
          id,
          text: cached,
          decrypted: true,
          decryptFailed: false,
        };
      }
    }
    return {
      ...item,
      _id: item._id || id,
      id,
      _cipher: item.text,
      text: "(Encrypted message)",
      decrypted: false,
      decryptFailed: true,
    };
  }

  // Direct message E2EE decryption
  try {
    if (resolvedUid && mobileE2EEManager.status !== E2EE_STATUS.READY) {
      await mobileE2EEManager.init(resolvedUid).catch(() => {});
    }
    const peerId = String(item.receiverId || "");
    const dec = await decryptDmMessage(
      {
        ...item,
        id,
        encrypted: true,
        e2ee: true,
        senderId: item.senderId || resolvedUid || "",
        receiverId: peerId,
      } as any,
      resolvedUid,
      peerId,
    );
    if (dec.text && !dec.decryptFailed) {
      return {
        ...item,
        _id: item._id || id,
        id,
        text: dec.text,
        decrypted: true,
        decryptFailed: false,
      };
    }
  } catch {}

  if (resolvedUid && id) {
    const cached = await getCachedPlaintext(resolvedUid, id).catch(() => null);
    if (cached) {
      return {
        ...item,
        _id: item._id || id,
        id,
        text: cached,
        decrypted: true,
        decryptFailed: false,
      };
    }
  }

  return {
    ...item,
    _id: item._id || id,
    id,
    _cipher: item.text,
    text: "(Encrypted message)",
    decrypted: false,
    decryptFailed: true,
  };
}

export function validateScheduleWindow(isoOrDate: string | Date): Date {
  const when = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(when.getTime())) {
    throw new Error("Please select a valid date and time.");
  }
  const diffMs = when.getTime() - Date.now();
  if (diffMs < SCHEDULE_MIN_LEAD_MS) {
    throw new Error("Scheduled time must be at least 1 minute in the future.");
  }
  if (diffMs > SCHEDULE_MAX_LEAD_MS) {
    throw new Error("Scheduled time cannot exceed 30 days from now.");
  }
  return when;
}

function ensureScheduledLifecycle() {
  if (lifecycleInitialized) return;
  lifecycleInitialized = true;

  authUnsubscribe = authState.subscribe((authed) => {
    if (authed === false) {
      scheduledStore.reset();
    }
  });

  socketUnsubscribe = notificationSocket.subscribe({
    onScheduledCreated: (doc) => {
      if (!doc) return;
      void decryptScheduledRecord(doc as ScheduledMessageRecord).then((dec) => {
        const id = getScheduleRecordId(dec);
        if (!id) return;
        setState((prev) => ({
          ...prev,
          items: dedupeAndSortScheduled([
            ...prev.items.filter((x) => !sameId(getScheduleRecordId(x), id)),
            dec,
          ]),
        }));
      });
    },
    onScheduledUpdated: (doc) => {
      if (!doc) return;
      void decryptScheduledRecord(doc as ScheduledMessageRecord).then((dec) => {
        const id = getScheduleRecordId(dec);
        if (!id) return;
        setState((prev) => ({
          ...prev,
          items: dedupeAndSortScheduled(
            prev.items.map((x) => (sameId(getScheduleRecordId(x), id) ? dec : x)),
          ),
        }));
      });
    },
    onScheduledCancelled: ({ id }) => {
      if (!id) return;
      setState((prev) => ({
        ...prev,
        items: prev.items.filter((x) => !sameId(getScheduleRecordId(x), id)),
      }));
    },
    onScheduledSent: ({ scheduleId }) => {
      if (!scheduleId) return;
      setState((prev) => ({
        ...prev,
        items: prev.items.filter((x) => !sameId(getScheduleRecordId(x), scheduleId)),
      }));
    },
    onScheduledFailed: ({ scheduleId, error }) => {
      if (!scheduleId) return;
      setState((prev) => ({
        ...prev,
        items: prev.items.map((x) =>
          sameId(getScheduleRecordId(x), scheduleId)
            ? { ...x, status: "failed", error: error ?? x.error }
            : x,
        ),
      }));
    },
  });
}

function setInFlight(scheduleId: string, action?: ScheduledInFlightAction) {
  setState((prev) => {
    const next = { ...prev.inFlightById };
    if (action) {
      next[scheduleId] = action;
    } else {
      delete next[scheduleId];
    }
    return { ...prev, inFlightById: next };
  });
}

export const scheduledStore = {
  getState(): ScheduledStoreState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    ensureScheduledLifecycle();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  reset(): void {
    fetchPromise = null;
    setState(createInitialState());
  },

  async fetchScheduled(
    params?: GetScheduledParams,
    { refresh = false }: { refresh?: boolean } = {},
  ): Promise<ScheduledMessageRecord[]> {
    ensureScheduledLifecycle();
    if (!params && fetchPromise) {
      return fetchPromise;
    }

    setState((prev) => ({
      ...prev,
      loading: !prev.loaded && !refresh,
      refreshing: refresh || prev.loaded,
      error: null,
    }));

    const task = (async () => {
      try {
        const list = await scheduledApi.listScheduledMessages(params);
        const uid = await resolveCurrentUserId();
        const decrypted = await Promise.all(
          list.map((item) => decryptScheduledRecord(item, uid)),
        );
        const sorted = dedupeAndSortScheduled(decrypted);
        if (!params) {
          setState({
            items: sorted,
            loaded: true,
            loading: false,
            refreshing: false,
            error: null,
          });
        } else {
          setState((prev) => ({
            ...prev,
            loading: false,
            refreshing: false,
            error: null,
          }));
        }
        return sorted;
      } catch (err) {
        const msg = normalizeMessagesError(err).message;
        setState((prev) => ({
          ...prev,
          loading: false,
          refreshing: false,
          error: msg,
        }));
        throw normalizeMessagesError(err);
      } finally {
        if (!params) fetchPromise = null;
      }
    })();

    if (!params) fetchPromise = task;
    return task;
  },

  async createSchedule(
    input: CreateUnifiedScheduleInput,
  ): Promise<ScheduledMessageRecord> {
    ensureScheduledLifecycle();
    if (state.creating) {
      throw new Error("A scheduled message is already being saved.");
    }

    const cleanText = input.text.trim();
    if (!cleanText) {
      throw new Error("Please enter a message to schedule.");
    }
    const maxLen =
      input.messageType === "group" ? SCHEDULE_GROUP_MAX_TEXT : MAX_TEXT_LENGTH;
    if (cleanText.length > maxLen) {
      throw new Error(`Message exceeds maximum ${maxLen} characters.`);
    }

    if (input.messageType === "group" && !input.groupId) {
      throw new Error("Please select a group.");
    }
    if (input.messageType === "direct" && !input.receiverId) {
      throw new Error("Please select a contact.");
    }

    const validDate = validateScheduleWindow(input.scheduledFor);
    const uid = await resolveCurrentUserId();
    const clientRequestId =
      input.clientRequestId ||
      `sched-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    setState({ creating: true, error: null });
    try {
      let wirePayload: CreateScheduledPayload = {
        messageType: input.messageType,
        ...(input.messageType === "direct"
          ? { receiverId: String(input.receiverId) }
          : { groupId: String(input.groupId) }),
        text: cleanText,
        scheduledFor: validDate.toISOString(),
        timezone: input.timezone || resolveDeviceTimezone(),
        ...(input.recurrence ? { recurrence: input.recurrence } : {}),
        clientRequestId,
      };

      if (input.messageType === "group" && input.groupId) {
        const gid = String(input.groupId);
        const grp = groupsStore.getState().groups.find((g) => sameId(g.id, gid));
        const groupE2ee = Boolean(
          grp?.e2ee ||
            (grp?.latestKeyVersion ?? 0) > 0 ||
            getGroupLatestVersion(gid) > 0,
        );
        if (groupE2ee) {
          if (uid) await mobileE2EEManager.init(uid).catch(() => {});
          if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
            throw new Error(
              mobileE2EEManager.lastError ||
                "End-to-end encryption keys are not ready on this device.",
            );
          }
          let enc: Awaited<ReturnType<typeof encryptGroupText>>;
          try {
            enc = await encryptGroupText(gid, cleanText);
          } catch (err) {
            const msg = err instanceof Error ? err.message : "";
            if (msg === "group-not-encrypted" || msg === "no-group-key") {
              await prepareGroupKeys(
                gid,
                (grp?.members || []).map((m) => m.userId),
              );
              enc = await encryptGroupText(gid, cleanText);
            } else {
              throw err;
            }
          }
          wirePayload = {
            ...wirePayload,
            text: enc.text,
            iv: enc.iv,
            groupKeyVersion: enc.keyVersion,
            encryptionVersion: enc.encryptionVersion,
            algorithm: enc.algorithm,
            senderDeviceId: enc.senderDeviceId,
            encrypted: true,
            e2ee: true,
          };
        }
      } else if (input.messageType === "direct" && input.receiverId) {
        if (uid) await mobileE2EEManager.init(uid).catch(() => {});
        const configured = await isE2EEConfigured(uid);
        if (mobileE2EEManager.status === E2EE_STATUS.READY) {
          const encrypted = await encryptForPeer(String(input.receiverId), cleanText);
          wirePayload = {
            ...wirePayload,
            text: encrypted.text,
            iv: encrypted.iv,
            keyEnvelopes: encrypted.keyEnvelopes,
            senderDeviceId: encrypted.senderDeviceId,
            keyVersion: encrypted.keyVersion,
            algorithm: encrypted.algorithm,
            encryptionVersion: encrypted.encryptionVersion,
            encrypted: true,
            e2ee: true,
          };
        } else if (configured) {
          throw new Error(
            mobileE2EEManager.lastError ||
              "End-to-end encryption is not ready on this device. Restore or re-sync keys before scheduling.",
          );
        }
      }

      const created = await scheduledApi.createScheduledMessage(wirePayload);
      const createdId = getScheduleRecordId(created);
      if ((wirePayload.encrypted || wirePayload.e2ee) && uid && createdId) {
        await setCachedPlaintext(uid, createdId, cleanText).catch(() => {});
      }

      const localRecord: ScheduledMessageRecord = {
        ...created,
        _id: created._id || createdId,
        id: createdId,
        text: cleanText,
        decrypted: Boolean(wirePayload.encrypted || wirePayload.e2ee),
      };

      setState((prev) => ({
        ...prev,
        creating: false,
        items: dedupeAndSortScheduled([
          ...prev.items.filter((x) => !sameId(getScheduleRecordId(x), createdId)),
          localRecord,
        ]),
      }));
      return localRecord;
    } catch (err) {
      setState({ creating: false });
      throw normalizeMessagesError(err);
    }
  },

  async updateSchedule(
    scheduleId: string,
    patch: { text?: string; scheduledFor?: string },
  ): Promise<ScheduledMessageRecord> {
    const sid = String(scheduleId);
    if (state.inFlightById[sid]) {
      throw new Error("Another action is already in progress for this schedule.");
    }
    const existing = state.items.find((x) => sameId(getScheduleRecordId(x), sid));
    if (existing && !isSchedulePending(existing.status)) {
      throw new Error(
        `Cannot edit a scheduled message with status '${existing.status}'.`,
      );
    }
    if (patch.scheduledFor) {
      validateScheduleWindow(patch.scheduledFor);
    }

    const cleanText = patch.text !== undefined ? patch.text.trim() : undefined;
    if (patch.text !== undefined) {
      if (!cleanText) {
        throw new Error("Message text cannot be empty.");
      }
      const isGroup =
        existing?.messageType === "group" || Boolean(existing?.groupId);
      const maxLen = isGroup ? SCHEDULE_GROUP_MAX_TEXT : MAX_TEXT_LENGTH;
      if (cleanText.length > maxLen) {
        throw new Error(`Message exceeds maximum ${maxLen} characters.`);
      }
    }

    setInFlight(sid, "edit");
    const prevItems = state.items;
    const uid = await resolveCurrentUserId();
    let wirePatch: UpdateScheduledPayload = {
      ...(cleanText !== undefined ? { text: cleanText } : {}),
      ...(patch.scheduledFor ? { scheduledFor: patch.scheduledFor } : {}),
    };

    try {
      if (cleanText !== undefined && existing) {
        const isGroup =
          existing.messageType === "group" || Boolean(existing.groupId);
        if (isGroup && existing.groupId) {
          const gid = String(existing.groupId);
          const grp = groupsStore
            .getState()
            .groups.find((g) => sameId(g.id, gid));
          const groupE2ee = Boolean(
            existing.e2ee ||
              existing.encrypted ||
              grp?.e2ee ||
              (grp?.latestKeyVersion ?? 0) > 0 ||
              getGroupLatestVersion(gid) > 0,
          );
          if (groupE2ee) {
            if (uid) await mobileE2EEManager.init(uid).catch(() => {});
            const enc = await encryptGroupText(gid, cleanText);
            wirePatch = {
              ...wirePatch,
              text: enc.text,
              iv: enc.iv,
              groupKeyVersion: enc.keyVersion,
              encryptionVersion: enc.encryptionVersion,
              algorithm: enc.algorithm,
              senderDeviceId: enc.senderDeviceId,
              encrypted: true,
              e2ee: true,
            };
          }
        } else if (existing.receiverId) {
          if (uid) await mobileE2EEManager.init(uid).catch(() => {});
          const wantsE2ee =
            Boolean(existing.e2ee || existing.encrypted) ||
            mobileE2EEManager.status === E2EE_STATUS.READY;
          if (wantsE2ee) {
            if (mobileE2EEManager.status !== E2EE_STATUS.READY) {
              throw new Error(
                mobileE2EEManager.lastError ||
                  "End-to-end encryption is not ready on this device.",
              );
            }
            const encrypted = await encryptForPeer(
              String(existing.receiverId),
              cleanText,
            );
            wirePatch = {
              ...wirePatch,
              text: encrypted.text,
              iv: encrypted.iv,
              keyEnvelopes: encrypted.keyEnvelopes,
              senderDeviceId: encrypted.senderDeviceId,
              keyVersion: encrypted.keyVersion,
              algorithm: encrypted.algorithm,
              encryptionVersion: encrypted.encryptionVersion,
              encrypted: true,
              e2ee: true,
            };
          }
        }
      }

      const updated = await scheduledApi.updateScheduledMessage(sid, wirePatch);
      if ((wirePatch.encrypted || wirePatch.e2ee) && cleanText !== undefined && uid) {
        await setCachedPlaintext(uid, sid, cleanText).catch(() => {});
      }
      const localUpdated: ScheduledMessageRecord = {
        ...updated,
        _id: updated._id || sid,
        id: sid,
        ...(cleanText !== undefined ? { text: cleanText, decrypted: true } : {}),
      };
      setState((prev) => ({
        ...prev,
        items: dedupeAndSortScheduled(
          prev.items.map((x) =>
            sameId(getScheduleRecordId(x), sid) ? localUpdated : x,
          ),
        ),
      }));
      return localUpdated;
    } catch (err) {
      setState({ items: prevItems });
      const normalized = normalizeMessagesError(err);
      if (normalized.status === 404 || normalized.status === 400) {
        void scheduledStore.fetchScheduled(undefined, { refresh: true }).catch(() => {});
      }
      throw normalized;
    } finally {
      setInFlight(sid, undefined);
    }
  },

  async sendNow(
    scheduleId: string,
    { useAlias = false }: { useAlias?: boolean } = {},
  ): Promise<ScheduledMessageRecord> {
    const sid = String(scheduleId);
    if (state.inFlightById[sid]) {
      throw new Error("Action already in progress.");
    }
    setInFlight(sid, "send");
    try {
      const res = useAlias
        ? await scheduledApi.sendScheduledMessageAlias(sid)
        : await scheduledApi.sendScheduledMessageNow(sid);
      // Backend returns the pre-update `claimed` snapshot on 200 OK; only remove after confirmed success.
      setState((prev) => ({
        ...prev,
        items: prev.items.filter((x) => !sameId(getScheduleRecordId(x), sid)),
      }));
      return res;
    } catch (err) {
      const normalized = normalizeMessagesError(err);
      throw normalized;
    } finally {
      setInFlight(sid, undefined);
    }
  },

  async cancelSchedule(scheduleId: string): Promise<void> {
    const sid = String(scheduleId);
    if (state.inFlightById[sid]) {
      throw new Error("Action already in progress.");
    }
    setInFlight(sid, "cancel");
    try {
      await scheduledApi.cancelScheduledMessage(sid);
      setState((prev) => ({
        ...prev,
        items: prev.items.filter((x) => !sameId(getScheduleRecordId(x), sid)),
      }));
    } catch (err) {
      const normalized = normalizeMessagesError(err);
      if (normalized.status === 404) {
        setState((prev) => ({
          ...prev,
          items: prev.items.filter((x) => !sameId(getScheduleRecordId(x), sid)),
        }));
      }
      throw normalized;
    } finally {
      setInFlight(sid, undefined);
    }
  },
};

export default scheduledStore;
