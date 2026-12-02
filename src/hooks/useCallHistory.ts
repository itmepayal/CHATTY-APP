import { useCallback, useEffect, useSyncExternalStore } from "react";
import { callsStore } from "../lib/calls/callsStore";

export function useCallHistory() {
  const state = useSyncExternalStore(callsStore.subscribe, callsStore.getState, callsStore.getState);
  useEffect(() => { if (!state.loaded) void callsStore.fetch().catch(() => {}); }, [state.loaded]);
  const refresh = useCallback(() => callsStore.fetch({ refresh: true }), []);
  const loadMore = useCallback(() => callsStore.loadMore(), []);
  const markMissedSeen = useCallback(() => callsStore.markMissedSeen(), []);
  return { ...state, refresh, loadMore, markMissedSeen, deleteOne: callsStore.deleteOne, bulkDelete: callsStore.bulkDelete, clear: callsStore.clear };
}
