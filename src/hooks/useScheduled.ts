import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { GetScheduledParams } from "../lib/api/messages.api";
import {
  type CreateUnifiedScheduleInput,
  type ScheduledStoreState,
  getScheduleRecordId,
  scheduledStore,
} from "../lib/scheduled/scheduledStore";

export function useScheduledStore(): ScheduledStoreState {
  return useSyncExternalStore(
    scheduledStore.subscribe,
    scheduledStore.getState,
    scheduledStore.getState,
  );
}

export function useAllScheduledMessages({
  filterUserId,
  filterGroupId,
  autoFetch = true,
}: {
  filterUserId?: string;
  filterGroupId?: string;
  autoFetch?: boolean;
} = {}) {
  const s = useScheduledStore();

  useEffect(() => {
    if (autoFetch) {
      void scheduledStore.fetchScheduled().catch(() => {});
    }
  }, [autoFetch]);

  const items = useMemo(() => {
    return s.items.filter((it) => {
      if (filterGroupId) {
        return String(it.groupId || "") === String(filterGroupId);
      }
      if (filterUserId) {
        return (
          it.messageType !== "group" &&
          String(it.receiverId || "") === String(filterUserId)
        );
      }
      return true;
    });
  }, [s.items, filterGroupId, filterUserId]);

  const refresh = useCallback(
    (params?: GetScheduledParams) =>
      scheduledStore.fetchScheduled(params, { refresh: true }),
    [],
  );

  const create = useCallback(
    (input: CreateUnifiedScheduleInput) => scheduledStore.createSchedule(input),
    [],
  );

  const update = useCallback(
    (scheduleId: string, patch: { text?: string; scheduledFor?: string }) =>
      scheduledStore.updateSchedule(scheduleId, patch),
    [],
  );

  const sendNow = useCallback(
    (scheduleId: string, opts?: { useAlias?: boolean }) =>
      scheduledStore.sendNow(scheduleId, opts),
    [],
  );

  const cancel = useCallback(
    (scheduleId: string) => scheduledStore.cancelSchedule(scheduleId),
    [],
  );

  return {
    scheduled: items,
    allScheduledCount: s.items.length,
    loading: s.loading,
    refreshing: s.refreshing,
    loaded: s.loaded,
    creating: s.creating,
    error: s.error,
    inFlightById: s.inFlightById,
    getRecordId: getScheduleRecordId,
    refresh,
    create,
    update,
    sendNow,
    cancel,
  };
}
