import { useEffect, useState } from "react";
import { fetchActiveDevicesForUsers, verifyPeerIdentityKey } from "../lib/e2ee/e2eeDevice";
import { E2EE_STATUS, mobileE2EEManager, type MobileE2EEStatus } from "../lib/e2ee/e2eeManager";
import { hasGroupEncryptionKey, loadGroupKeys } from "../lib/e2ee/e2eeGroup";

export type MessageSecurityStatus =
  | "loading"
  | "encrypted"
  | "verification_required"
  | "pending"
  | "unencrypted"
  | "unavailable"
  | "error";

type Options = {
  kind: "direct" | "group";
  conversationId: string;
  e2eeStatus: MobileE2EEStatus;
  groupEnabled?: boolean | null;
  latestGroupVersion?: number;
  groupRotationPending?: boolean;
  groupHasPendingMembers?: boolean;
};

export function useMessageSecurityStatus(options: Options): MessageSecurityStatus {
  const {
    kind, conversationId, e2eeStatus, groupEnabled = false,
    latestGroupVersion = 0, groupRotationPending = false,
    groupHasPendingMembers = false,
  } = options;
  const [status, setStatus] = useState<MessageSecurityStatus>("loading");

  useEffect(() => {
    let alive = true;
    void (async () => {
      await Promise.resolve();
      if (!alive) return;
      setStatus("loading");

      if (kind === "group" && groupEnabled !== true) {
        setStatus(groupEnabled === false ? "unencrypted" : "loading");
        return;
      }
      if (e2eeStatus !== E2EE_STATUS.READY) {
        setStatus(
          e2eeStatus === E2EE_STATUS.LOADING || e2eeStatus === E2EE_STATUS.SETTING_UP || e2eeStatus === E2EE_STATUS.RESTORING
            ? "loading"
            : "unavailable",
        );
        return;
      }

      try {
        if (kind === "group") {
          if (groupRotationPending || groupHasPendingMembers) {
            if (alive) setStatus("pending");
            return;
          }
          const version = await loadGroupKeys(conversationId, { force: true });
          if (!alive) return;
          setStatus(
            version > 0 && version >= latestGroupVersion && hasGroupEncryptionKey(conversationId, version)
              ? "encrypted"
              : "pending",
          );
          return;
        }

        const me = mobileE2EEManager.me;
        if (!me?.userId || !conversationId) {
          if (alive) setStatus("unavailable");
          return;
        }
        const peerDevices = await fetchActiveDevicesForUsers([conversationId]);
        if (!alive) return;
        const peerKey = peerDevices.find((device) => String(device.userId) === String(conversationId))?.publicKey;
        if (!peerKey) {
          setStatus("unavailable");
          return;
        }
        const trust = await verifyPeerIdentityKey(me.userId, conversationId, peerKey);
        if (alive) setStatus(trust.verified ? "encrypted" : "verification_required");
      } catch {
        if (alive) setStatus("error");
      }
    })();
    return () => { alive = false; };
  }, [
    kind, conversationId, e2eeStatus, groupEnabled, latestGroupVersion,
    groupRotationPending, groupHasPendingMembers,
  ]);

  return status;
}
