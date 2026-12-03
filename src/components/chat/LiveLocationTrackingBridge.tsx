import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";
import { messagesStore } from "../../lib/messages/messagesStore";
import { groupsStore } from "../../lib/groups/groupsStore";
import { notificationSocket } from "../../lib/realtime/notificationSocket";
import { toast } from "../toast";

export function LiveLocationTrackingBridge() {
  const [appIsActive, setAppIsActive] = useState(AppState.currentState === "active");
  const direct = useSyncExternalStore(messagesStore.subscribe, messagesStore.getState, messagesStore.getState);
  const groups = useSyncExternalStore(groupsStore.subscribe, groupsStore.getState, groupsStore.getState);
  const directMine = useMemo(() => direct.activeLocationShares.filter((share) => String(share.sharerId) === String(direct.activeUserId)), [direct.activeLocationShares, direct.activeUserId]);
  const groupMine = useMemo(() => Object.entries(groups.activeSharesByGroup).flatMap(([groupId, shares]) => shares.mine.map((share) => ({ groupId, share }))), [groups.activeSharesByGroup]);
  const trackingKey = useMemo(() => [
    ...directMine.map((share) => `d:${share._id || share.id}`),
    ...groupMine.map(({ groupId, share }) => `g:${groupId}:${share._id || share.id}`),
  ].sort().join("|"), [directMine, groupMine]);

  useEffect(() => {
    const restore = () => {
      void messagesStore.fetchActiveLocationShares().catch(() => {});
      void groupsStore.fetchGroups({ silent: true }).then((items) => Promise.all(
        items.map((group) => groupsStore.fetchActiveLocationShares(group.id).catch(() => null)),
      )).catch(() => {});
    };
    restore();
    const unsubscribe = notificationSocket.subscribe({ onConnected: restore });
    const appSub = AppState.addEventListener("change", (state) => {
      setAppIsActive(state === "active");
      if (state === "active") restore();
    });
    return () => { unsubscribe(); appSub.remove(); };
  }, []);

  useEffect(() => {
    if (!trackingKey || !appIsActive) return;
    let active = true;
    let subscription: Location.LocationSubscription | null = null;
    void Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Balanced, timeInterval: 6000, distanceInterval: 10 },
      ({ coords }) => {
        if (!active) return;
        const point = {
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: coords.accuracy ?? undefined,
          heading: coords.heading ?? undefined,
          speed: coords.speed ?? undefined,
        };
        for (const share of directMine) {
          const shareId = String(share._id || share.id || "");
          if (shareId) notificationSocket.emitLocationUpdate({ shareId, ...point });
        }
        for (const { groupId, share } of groupMine) {
          const shareId = String(share._id || share.id || "");
          if (shareId) void groupsStore.updateLiveLocation(groupId, shareId, point).catch(() => {});
        }
      },
    ).then((watch) => {
      if (active) subscription = watch;
      else watch.remove();
    }).catch(() => toast.error("Live location updates are unavailable. Check your location permission."));
    return () => { active = false; subscription?.remove(); };
  }, [trackingKey, directMine, groupMine, appIsActive]);

  return null;
}
