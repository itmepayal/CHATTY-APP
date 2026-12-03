import { useCallback } from "react";
import { badgesStore, useBadgesStore } from "./badgesStore";

/** Screen-facing hook; keeps the shared badge cache used by profile screens. */
export function useBadges() {
  const state = useBadgesStore();
  const refresh = useCallback(() => badgesStore.loadOverview(true), []);
  return { ...state, refresh };
}
