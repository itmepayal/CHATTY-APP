import { Platform } from "react-native";
import { appLockStorage } from "../storage/appLockStorage";
import {
  getDevicesPublicKeysApi,
  getRegisteredDevicesApi,
  getUserPublicKeyApi,
  heartbeatDeviceApi,
  registerDeviceApi,
  rotateDeviceApi,
  type ActiveDevicePublicKey,
  type DeviceRecord,
} from "./e2ee.api";
import { computeKeyFingerprint, publicKeysMatch, type EcPublicJwk } from "./e2eeCrypto";
import { getTrustedPeerIdentity, saveTrustedPeerIdentity } from "./e2eeKeyStore";

const DEVICE_CACHE_TTL_MS = 60_000;
const REGISTRATION_COOLDOWN_MS = 60_000;
const HEARTBEAT_THROTTLE_MS = 60_000;

let cachedDeviceId: string | null = null;
let lastRegisteredFingerprint: string | null = null;
let lastRegisteredAt = 0;
let lastRegisteredResult: DeviceRecord | { isRevoked: true } | null = null;
let lastHeartbeatAt = 0;

const deviceCache = new Map<string, DeviceRecord[]>();
const deviceCacheTimes = new Map<string, number>();

export async function getDeviceId(): Promise<string> {
  if (cachedDeviceId && cachedDeviceId !== "device-session-fallback") {
    return cachedDeviceId;
  }
  const id = await appLockStorage.getOrCreateDeviceId();
  cachedDeviceId = id;
  return id;
}

export function getCachedDeviceId(): string | null {
  return cachedDeviceId;
}

export function getDevicePlatform(): "ios" | "android" | "web" | "unknown" {
  if (Platform.OS === "ios") return "ios";
  if (Platform.OS === "android") return "android";
  if (Platform.OS === "web") return "web";
  return "unknown";
}

export function getDeviceName(): string {
  if (Platform.OS === "ios") return "Chatty iOS";
  if (Platform.OS === "android") return "Chatty Android";
  return "Chatty Mobile";
}

export function clearDeviceCache(userId?: string): void {
  if (userId) {
    const uid = String(userId);
    deviceCache.delete(uid);
    deviceCacheTimes.delete(uid);
  } else {
    deviceCache.clear();
    deviceCacheTimes.clear();
    cachedDeviceId = null;
  }
  lastRegisteredFingerprint = null;
  lastRegisteredAt = 0;
  lastRegisteredResult = null;
  lastHeartbeatAt = 0;
}

export type RegisterDeviceResult =
  | (DeviceRecord & { isRevoked?: boolean; resynced?: boolean })
  | { isRevoked: true }
  | { resyncFailed: true; reason: string }
  | null;

export async function resyncCurrentDeviceKey(
  userId: string,
  publicJwk: EcPublicJwk,
): Promise<RegisterDeviceResult> {
  if (!userId || !publicJwk) return null;
  const deviceId = await getDeviceId();
  const deviceName = getDeviceName();
  const fingerprint = `${userId}:${deviceId}:${publicJwk.x}:${publicJwk.y}`;

  try {
    const devices = await getRegisteredDevicesApi().catch(() => []);
    const existing = devices.find((d) => d.deviceId === deviceId);
    if (existing?.isRevoked) {
      return { isRevoked: true };
    }

    if (existing?.publicKey && publicKeysMatch(existing.publicKey, publicJwk)) {
      lastRegisteredFingerprint = fingerprint;
      lastRegisteredAt = Date.now();
      lastRegisteredResult = existing;
      return existing;
    }

    if (typeof __DEV__ === "undefined" || __DEV__) {
      console.warn("[E2EE Device] Deliberate resync of device public key with server", {
        deviceId,
        hadServerDevice: Boolean(existing),
      });
    }

    const res = existing
      ? await rotateDeviceApi({
          deviceId,
          newPublicKey: publicJwk,
          deviceName,
        })
      : await registerDeviceApi({
          deviceId,
          publicKey: publicJwk,
          deviceName,
        });

    clearDeviceCache(userId);
    lastRegisteredFingerprint = fingerprint;
    lastRegisteredAt = Date.now();
    lastRegisteredResult = res;
    return { ...res, resynced: true };
  } catch (err: any) {
    if (err?.response?.status === 403) {
      return { isRevoked: true };
    }
    const reason =
      err?.response?.data?.message || err?.message || "Device key resync failed";
    console.warn("[E2EE Device] Device key resync failed:", reason);
    lastRegisteredFingerprint = null;
    return { resyncFailed: true, reason };
  }
}

export async function registerCurrentDevice(
  userId: string,
  publicJwk: EcPublicJwk,
): Promise<RegisterDeviceResult> {
  if (!userId || !publicJwk) return null;
  const deviceId = await getDeviceId();
  const deviceName = getDeviceName();
  const fingerprint = `${userId}:${deviceId}:${publicJwk.x}:${publicJwk.y}`;
  const now = Date.now();

  if (
    lastRegisteredFingerprint === fingerprint &&
    now - lastRegisteredAt < REGISTRATION_COOLDOWN_MS
  ) {
    void heartbeatDeviceApi(deviceId).catch(() => {});
    return lastRegisteredResult;
  }

  try {
    const res = await registerDeviceApi({
      deviceId,
      publicKey: publicJwk,
      deviceName,
      platform: getDevicePlatform(),
    });
    lastRegisteredFingerprint = fingerprint;
    lastRegisteredAt = now;
    lastRegisteredResult = res;
    return res;
  } catch (err: any) {
    if (err?.response?.status === 403) {
      return { isRevoked: true };
    }
    if (err?.response?.status === 409) {
      // Device ID exists with a different public key on the server; do NOT swallow silently.
      lastRegisteredFingerprint = null;
      if (typeof __DEV__ === "undefined" || __DEV__) {
        console.warn(
          "[E2EE Device] 409 conflict on registerCurrentDevice; comparing and resyncing device key",
          { deviceId },
        );
      }
      return await resyncCurrentDeviceKey(userId, publicJwk);
    }
    return {
      resyncFailed: true,
      reason: err?.response?.data?.message || err?.message || "Device registration failed",
    };
  }
}

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 3 * 60 * 1000;

export async function touchDeviceActivity(opts?: {
  force?: boolean;
}): Promise<{ isRevoked?: boolean } | null> {
  const now = Date.now();
  if (!opts?.force && now - lastHeartbeatAt < HEARTBEAT_THROTTLE_MS) return null;
  lastHeartbeatAt = now;

  try {
    const deviceId = await getDeviceId();
    if (!deviceId || deviceId === "device-session-fallback") return null;
    return (await heartbeatDeviceApi(deviceId)) as { isRevoked?: boolean };
  } catch (err: any) {
    if (err?.response?.status === 403) {
      return { isRevoked: true };
    }
    return null;
  }
}

export function startDeviceHeartbeat(
  intervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
  onRevoked?: () => void,
): void {
  stopDeviceHeartbeat();
  const run = () => {
    void touchDeviceActivity({ force: true })
      .then((res) => {
        if (res?.isRevoked) {
          onRevoked?.();
        }
      })
      .catch(() => {});
  };
  run();
  heartbeatTimer = setInterval(run, Math.max(60_000, intervalMs));
  const timerAny = heartbeatTimer as unknown as { unref?: () => void };
  if (typeof timerAny?.unref === "function") {
    timerAny.unref();
  }
}

export function stopDeviceHeartbeat(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

export async function fetchActiveDevicesForUsers(
  userIds: string[],
  opts?: { force?: boolean },
): Promise<ActiveDevicePublicKey[]> {
  const uniqueIds = [...new Set((userIds || []).map(String).filter(Boolean))];
  if (!uniqueIds.length) return [];

  const now = Date.now();
  const needed = uniqueIds.filter((uid) => {
    if (opts?.force) return true;
    const cachedAt = deviceCacheTimes.get(uid);
    return !cachedAt || now - cachedAt > DEVICE_CACHE_TTL_MS;
  });

  if (needed.length > 0) {
    try {
      const res = await getDevicesPublicKeysApi(needed);
      const userDevices = res?.userDevices || {};
      for (const uid of needed) {
        const list = Array.isArray(userDevices[uid]) ? userDevices[uid] : [];
        deviceCache.set(uid, list);
        deviceCacheTimes.set(uid, now);
      }
    } catch (err: any) {
      console.warn("[E2EE Device] Batch device lookup failed:", err?.message);
    }
  }

  const allDevices: ActiveDevicePublicKey[] = [];
  for (const uid of uniqueIds) {
    let devices = deviceCache.get(uid);

    if (!devices || devices.length === 0) {
      try {
        const pub = await getUserPublicKeyApi(uid);
        if (pub?.publicKey) {
          devices = [
            {
              deviceId: "default",
              publicKey: pub.publicKey,
              keyVersion: 1,
            },
          ];
          deviceCache.set(uid, devices);
          deviceCacheTimes.set(uid, now);
        }
      } catch {
        devices = [];
      }
    }

    if (Array.isArray(devices)) {
      for (const d of devices) {
        if (d?.publicKey && !d.isRevoked) {
          allDevices.push({
            userId: uid,
            deviceId: d.deviceId || "default",
            deviceName: d.deviceName,
            publicKey: d.publicKey,
            keyVersion: d.keyVersion || 1,
          });
        }
      }
    }
  }

  return allDevices;
}

export async function verifyPeerIdentityKey(
  ownerUserId: string,
  peerUserId: string,
  currentPublicJwk?: Partial<EcPublicJwk> | null,
): Promise<{
  status: "unconfigured" | "pinned" | "verified" | "key_changed";
  changed: boolean;
  verified: boolean;
  previousKey?: Partial<EcPublicJwk>;
  currentKey?: Partial<EcPublicJwk>;
}> {
  if (!ownerUserId || !peerUserId || !currentPublicJwk?.x || !currentPublicJwk?.y) {
    return { status: "unconfigured", changed: false, verified: false };
  }
  const existing = await getTrustedPeerIdentity(ownerUserId, peerUserId);
  if (!existing?.publicJwk) {
    await saveTrustedPeerIdentity(ownerUserId, peerUserId, {
      publicJwk: currentPublicJwk as EcPublicJwk,
      verified: false,
    }).catch(() => {});
    return { status: "pinned", changed: false, verified: false };
  }
  const existingFingerprint = computeKeyFingerprint(existing.publicJwk);
  const currentFingerprint = computeKeyFingerprint(currentPublicJwk);
  if (existingFingerprint && existingFingerprint === currentFingerprint) {
    return {
      status: existing.verified ? "verified" : "pinned",
      changed: false,
      verified: Boolean(existing.verified),
    };
  }
  return {
    status: "key_changed",
    changed: true,
    verified: false,
    previousKey: existing.publicJwk,
    currentKey: currentPublicJwk,
  };
}

export async function markPeerVerified(
  ownerUserId: string,
  peerUserId: string,
  publicJwk: Partial<EcPublicJwk>,
) {
  if (!ownerUserId || !peerUserId || !publicJwk?.x || !publicJwk?.y) return null;
  return saveTrustedPeerIdentity(ownerUserId, peerUserId, {
    publicJwk: publicJwk as EcPublicJwk,
    verified: true,
    verifiedAt: new Date().toISOString(),
  });
}

export async function acceptPeerKeyChange(
  ownerUserId: string,
  peerUserId: string,
  newPublicJwk: Partial<EcPublicJwk>,
) {
  if (!ownerUserId || !peerUserId || !newPublicJwk?.x || !newPublicJwk?.y) return null;
  return saveTrustedPeerIdentity(ownerUserId, peerUserId, {
    publicJwk: newPublicJwk as EcPublicJwk,
    verified: false,
  });
}
