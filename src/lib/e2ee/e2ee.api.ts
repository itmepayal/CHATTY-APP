import { api } from "../api/client";
import type { EcPublicJwk } from "./e2eeCrypto";

export interface E2EEStatusResponse {
  hasPublicKey?: boolean;
  hasKey?: boolean;
  hasBackup?: boolean;
  backupVersion?: number | null;
  backupUpdatedAt?: string | null;
  publicKeyUpdatedAt?: string | null;
}

export interface DeviceRecord {
  deviceId: string;
  deviceName?: string;
  publicKey: EcPublicJwk;
  keyVersion?: number;
  isRevoked?: boolean;
  lastActiveAt?: string;
  createdAt?: string;
}

export interface ActiveDevicePublicKey {
  userId: string;
  deviceId: string;
  deviceName?: string;
  publicKey: EcPublicJwk;
  keyVersion?: number;
}

function unwrap<T>(res: { data?: { data?: T } | T }): T {
  const body = res?.data as Record<string, unknown> | undefined;
  if (body && typeof body === "object" && "data" in body) {
    return body.data as T;
  }
  return res?.data as T;
}

export async function getE2EEStatusApi(): Promise<E2EEStatusResponse> {
  const res = await api.get("/e2ee/status");
  return unwrap<E2EEStatusResponse>(res) || {};
}

export async function registerE2EEKeysApi(params: {
  publicKey: EcPublicJwk;
  encryptedPrivateKey: string;
  backupVersion?: number;
}) {
  const res = await api.post("/e2ee/keys", {
    publicKey: {
      kty: "EC",
      crv: "P-256",
      x: params.publicKey.x,
      y: params.publicKey.y,
    },
    encryptedPrivateKey: params.encryptedPrivateKey,
    backupVersion: params.backupVersion ?? 1,
  });
  return unwrap(res);
}

export async function getE2EEBackupApi(): Promise<{
  encryptedPrivateKey: string;
  backupVersion: number;
  backupUpdatedAt?: string;
}> {
  const res = await api.get("/e2ee/backup");
  return unwrap(res);
}

export async function updateE2EEBackupApi(params: {
  encryptedPrivateKey: string;
  backupVersion?: number;
}) {
  const res = await api.put("/e2ee/backup", params);
  return unwrap(res);
}

export const RESET_CONFIRM_KEYWORD = "RESET_E2EE_IDENTITY";

export interface ResetE2EEIdentityResponse {
  reset: boolean;
  warning?: string;
}

export async function resetE2EEIdentityApi(params: {
  password: string;
  confirm?: string;
}): Promise<ResetE2EEIdentityResponse> {
  const res = await api.post("/e2ee/reset", {
    password: params.password,
    confirm: params.confirm ?? RESET_CONFIRM_KEYWORD,
  });
  return unwrap<ResetE2EEIdentityResponse>(res);
}

export async function getUserPublicKeyApi(
  userId: string,
): Promise<{ userId: string; publicKey: EcPublicJwk } | null> {
  if (!userId) return null;
  try {
    const res = await api.get(`/messages/e2ee/public-key/${encodeURIComponent(userId)}`);
    return unwrap(res);
  } catch (err: any) {
    if (err?.response?.status === 404) return null;
    throw err;
  }
}

export async function getBatchPublicKeysApi(userIds: string[]) {
  if (!userIds.length) return { keys: [], publicKeys: {}, count: 0 };
  try {
    const res = await api.post("/e2ee/public-keys", { userIds });
    return unwrap(res);
  } catch {
    const res = await api.post("/messages/e2ee/public-keys", { userIds });
    return unwrap(res);
  }
}

export async function getRegisteredDevicesApi(): Promise<DeviceRecord[]> {
  const res = await api.get("/e2ee/devices");
  const data = unwrap<{ devices?: DeviceRecord[] }>(res);
  return data?.devices || [];
}

export async function registerDeviceApi(params: {
  deviceId: string;
  publicKey: EcPublicJwk;
  deviceName?: string;
}): Promise<DeviceRecord> {
  const res = await api.post("/e2ee/devices", {
    deviceId: params.deviceId,
    publicKey: {
      kty: "EC",
      crv: "P-256",
      x: params.publicKey.x,
      y: params.publicKey.y,
    },
    deviceName: params.deviceName,
  });
  return unwrap(res);
}

export async function heartbeatDeviceApi(deviceId: string) {
  const res = await api.post("/e2ee/devices/heartbeat", { deviceId });
  return unwrap(res);
}

export async function revokeDeviceApi(deviceId: string) {
  const res = await api.delete(`/e2ee/devices/${encodeURIComponent(deviceId)}`);
  return unwrap(res);
}

export async function rotateDeviceApi(params: {
  deviceId: string;
  newPublicKey: EcPublicJwk;
  deviceName?: string;
}): Promise<DeviceRecord & { rotated?: boolean }> {
  const res = await api.post("/e2ee/devices/rotate", {
    deviceId: params.deviceId,
    newPublicKey: {
      kty: "EC",
      crv: "P-256",
      x: params.newPublicKey.x,
      y: params.newPublicKey.y,
    },
    deviceName: params.deviceName,
  });
  return unwrap(res);
}

export async function getDevicesPublicKeysApi(userIds: string[]): Promise<{
  devices: ActiveDevicePublicKey[];
  userDevices: Record<string, DeviceRecord[]>;
}> {
  if (!userIds.length) return { devices: [], userDevices: {} };
  try {
    const res = await api.post("/e2ee/devices/public-keys", { userIds });
    return unwrap(res) || { devices: [], userDevices: {} };
  } catch (err: any) {
    if (err?.response?.status === 404) {
      const res = await api.post("/messages/e2ee/devices/public-keys", { userIds });
      return unwrap(res) || { devices: [], userDevices: {} };
    }
    throw err;
  }
}

export async function requestDeviceLinkApi(params: {
  ephemeralPublicKey: EcPublicJwk;
  deviceId: string;
  deviceName?: string;
}): Promise<{
  linkSessionId: string;
  linkingPin: string;
  expiresAt: string;
}> {
  const res = await api.post("/e2ee/devices/link/request", params);
  return unwrap(res);
}

export async function getDeviceLinkStatusApi(linkSessionId: string): Promise<{
  status: string;
  encryptedPayload?: {
    ephemeralPublicKey: EcPublicJwk;
    iv: string;
    ciphertext: string;
  };
  approverDeviceId?: string;
  linkingPin?: string;
  expiresAt?: string;
}> {
  const res = await api.get(
    `/e2ee/devices/link/status/${encodeURIComponent(linkSessionId)}`,
  );
  return unwrap(res);
}

export async function lookupPendingLinkSessionApi(linkingPin: string): Promise<{
  linkSessionId: string;
  linkingPin: string;
  ephemeralPublicKey: EcPublicJwk;
  newDeviceId: string;
  newDeviceName?: string;
  expiresAt: string;
}> {
  const clean = encodeURIComponent(linkingPin.trim().replace(/[\s-]+/g, ""));
  const res = await api.get(`/e2ee/devices/link/pin/${clean}`);
  return unwrap(res);
}

export async function approveDeviceLinkApi(params: {
  linkSessionId?: string;
  linkingPin?: string;
  encryptedPayload: {
    ephemeralPublicKey: EcPublicJwk;
    iv: string;
    ciphertext: string;
  };
  approverDeviceId: string;
}) {
  const cleanPin = params.linkingPin
    ? String(params.linkingPin).trim().replace(/[\s-]+/g, "")
    : undefined;
  const res = await api.post("/e2ee/devices/link/approve", {
    ...params,
    ...(cleanPin !== undefined ? { linkingPin: cleanPin } : {}),
  });
  return unwrap(res);
}

export async function cancelDeviceLinkApi(linkSessionId: string) {
  const res = await api.delete(
    `/e2ee/devices/link/${encodeURIComponent(linkSessionId)}`,
  );
  return unwrap(res);
}
