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
  platform?: "web" | "android" | "ios" | "desktop" | "unknown";
  keyAlgorithm?: string;
  supportedProtocols?: ("legacy-v1" | "legacy-v2" | "mls-v3")[];
  mlsSignatureKey?: string | null;
  mlsCredentialType?: "basic" | "x509" | null;
  mlsCiphersuite?: number | null;
  publicKey: EcPublicJwk;
  keyVersion?: number;
  isRevoked?: boolean;
  revokedAt?: string | null;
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
  deviceId?: string;
  deviceName?: string;
  platform?: "web" | "android" | "ios" | "desktop" | "unknown";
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
    ...(params.deviceId ? { deviceId: params.deviceId } : {}),
    ...(params.deviceName ? { deviceName: params.deviceName } : {}),
    ...(params.platform ? { platform: params.platform } : {}),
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
): Promise<{ userId: string; publicKey: EcPublicJwk; publicKeyUpdatedAt?: string | null } | null> {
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
  platform?: "web" | "android" | "ios" | "desktop" | "unknown";
  keyAlgorithm?: string;
  supportedProtocols?: ("legacy-v1" | "legacy-v2" | "mls-v3")[];
  mlsSignatureKey?: string | null;
  mlsCredentialType?: "basic" | "x509" | null;
  mlsCiphersuite?: number | null;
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
    ...(params.platform ? { platform: params.platform } : {}),
    ...(params.keyAlgorithm ? { keyAlgorithm: params.keyAlgorithm } : {}),
    ...(params.supportedProtocols ? { supportedProtocols: params.supportedProtocols } : {}),
    ...(params.mlsSignatureKey !== undefined ? { mlsSignatureKey: params.mlsSignatureKey } : {}),
    ...(params.mlsCredentialType !== undefined ? { mlsCredentialType: params.mlsCredentialType } : {}),
    ...(params.mlsCiphersuite !== undefined ? { mlsCiphersuite: params.mlsCiphersuite } : {}),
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

export async function renameDeviceApi(
  deviceId: string,
  deviceName: string,
): Promise<DeviceRecord> {
  const res = await api.patch(`/e2ee/devices/${encodeURIComponent(deviceId)}`, {
    deviceName: String(deviceName || "").trim(),
  });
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
    linkVersion?: number;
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
    linkVersion?: number;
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

// =========================================================================
// V2 ONE-TAP DEVICE LINKING & TRUSTED DEVICE APIs (/api/v1/devices)
// =========================================================================

export interface DeviceLinkV2EncryptedPayload {
  linkVersion: number;
  ephemeralPublicKey: EcPublicJwk;
  iv: string;
  ciphertext: string;
}

export interface DeviceLinkV2RequestPayload {
  id: string;
  requestId: string;
  userId?: string;
  deviceId: string;
  deviceName?: string;
  platform?: "web" | "android" | "ios" | "desktop" | "unknown";
  location?: string | null;
  ip?: string | null;
  newDevicePublicKey?: EcPublicJwk;
  status: "pending" | "approved" | "denied" | "expired";
  encryptedPayload?: DeviceLinkV2EncryptedPayload | null;
  approverDeviceId?: string | null;
  challengeNonce?: string | null;
  createdAt?: string;
  expiresAt: string;
  hasTrustedDevices?: boolean;
  trustedDeviceCount?: number;
}

export interface TrustedDeviceItem {
  id: string;
  deviceId: string;
  name?: string;
  deviceName?: string;
  platform?: "web" | "android" | "ios" | "desktop" | "unknown";
  userAgent?: string | null;
  location?: string | null;
  publicKey?: EcPublicJwk | null;
  trusted?: boolean;
  trustStatus?: string | null;
  lastActive?: string;
  lastActiveAt?: string;
  createdAt?: string;
  current?: boolean;
}

export async function createDeviceLinkRequestApi(params: {
  deviceId: string;
  newDevicePublicKey: EcPublicJwk;
  deviceName?: string;
  platform?: "web" | "android" | "ios" | "desktop" | "unknown";
  userAgent?: string;
}): Promise<DeviceLinkV2RequestPayload> {
  const res = await api.post(
    "/devices/link-request",
    {
      deviceId: params.deviceId,
      newDevicePublicKey: {
        kty: "EC",
        crv: "P-256",
        x: params.newDevicePublicKey.x,
        y: params.newDevicePublicKey.y,
      },
      ...(params.deviceName ? { deviceName: params.deviceName } : {}),
      ...(params.platform ? { platform: params.platform } : {}),
      ...(params.userAgent ? { userAgent: params.userAgent } : {}),
    },
    { headers: { "X-Device-Id": params.deviceId } },
  );
  return unwrap<DeviceLinkV2RequestPayload>(res);
}

export async function getPendingDeviceLinkRequestsApi(
  deviceId?: string,
): Promise<DeviceLinkV2RequestPayload[]> {
  const res = await api.get("/devices/link-request/pending", {
    ...(deviceId ? { headers: { "X-Device-Id": deviceId } } : {}),
  });
  const data = unwrap<{ requests?: DeviceLinkV2RequestPayload[] }>(res);
  return Array.isArray(data?.requests) ? data.requests : [];
}

export async function getDeviceLinkRequestStatusApi(
  requestId: string,
  deviceId?: string,
): Promise<DeviceLinkV2RequestPayload> {
  const res = await api.get(
    `/devices/link-request/${encodeURIComponent(requestId)}`,
    {
      ...(deviceId ? { headers: { "X-Device-Id": deviceId } } : {}),
    },
  );
  return unwrap<DeviceLinkV2RequestPayload>(res);
}

export async function approveDeviceLinkRequestApi(
  requestId: string,
  params: {
    approverDeviceId: string;
    encryptedPayload: DeviceLinkV2EncryptedPayload;
  },
): Promise<{
  success?: boolean;
  id?: string;
  requestId?: string;
  status?: string;
  deviceId?: string;
}> {
  const res = await api.post(
    `/devices/link-request/${encodeURIComponent(requestId)}/approve`,
    {
      approverDeviceId: params.approverDeviceId,
      encryptedPayload: params.encryptedPayload,
    },
    { headers: { "X-Device-Id": params.approverDeviceId } },
  );
  return unwrap(res);
}

export async function denyDeviceLinkRequestApi(
  requestId: string,
  params: { approverDeviceId: string },
): Promise<{
  success?: boolean;
  id?: string;
  requestId?: string;
  status?: string;
  sessionRevoked?: boolean;
}> {
  const res = await api.post(
    `/devices/link-request/${encodeURIComponent(requestId)}/deny`,
    { approverDeviceId: params.approverDeviceId },
    { headers: { "X-Device-Id": params.approverDeviceId } },
  );
  return unwrap(res);
}

export async function cancelDeviceLinkRequestApi(
  requestId: string,
  deviceId?: string,
) {
  const res = await api.delete(
    `/devices/link-request/${encodeURIComponent(requestId)}`,
    {
      ...(deviceId ? { headers: { "X-Device-Id": deviceId } } : {}),
    },
  );
  return unwrap(res);
}

export async function getTrustedDevicesApi(
  deviceId?: string,
): Promise<TrustedDeviceItem[]> {
  const res = await api.get("/devices", {
    ...(deviceId ? { headers: { "X-Device-Id": deviceId } } : {}),
  });
  const data = unwrap<{ devices?: TrustedDeviceItem[] }>(res);
  return Array.isArray(data?.devices) ? data.devices : [];
}

export async function removeTrustedDeviceApi(
  idOrDeviceId: string,
  callerDeviceId?: string,
): Promise<{
  revoked?: boolean;
  id?: string;
  deviceId?: string;
  sessionRevoked?: boolean;
  needsKeyRotation?: boolean;
}> {
  const res = await api.delete(
    `/devices/${encodeURIComponent(idOrDeviceId)}`,
    {
      ...(callerDeviceId ? { headers: { "X-Device-Id": callerDeviceId } } : {}),
    },
  );
  return unwrap(res);
}

export async function getTrustedDevicesWithStatusApi(
  deviceId?: string,
): Promise<{
  devices: TrustedDeviceItem[];
  currentDeviceTrustStatus: string | null;
}> {
  const res = await api.get("/devices", {
    ...(deviceId ? { headers: { "X-Device-Id": deviceId } } : {}),
  });
  const data = unwrap<{
    devices?: TrustedDeviceItem[];
    currentDeviceTrustStatus?: string | null;
  }>(res);
  return {
    devices: Array.isArray(data?.devices) ? data.devices : [],
    currentDeviceTrustStatus: data?.currentDeviceTrustStatus ?? null,
  };
}

export async function issueDeviceChallengeApi(params: {
  deviceId: string;
  purpose?: "device_verify" | "link_complete" | "recovery";
  requestId?: string;
}): Promise<{
  challengeId: string;
  nonce: string;
  serverEphemeralPublicKey: EcPublicJwk;
  expiresAt: string;
}> {
  const res = await api.post(
    "/devices/challenge",
    {
      deviceId: params.deviceId,
      purpose: params.purpose || "device_verify",
      ...(params.requestId ? { requestId: params.requestId } : {}),
    },
    { headers: { "X-Device-Id": params.deviceId } },
  );
  return unwrap(res);
}

export async function verifyDevicePossessionApi(params: {
  deviceId: string;
  challengeId: string;
  proofMac: string;
}) {
  const res = await api.post(
    "/devices/verify-possession",
    {
      deviceId: params.deviceId,
      challengeId: params.challengeId,
      proofMac: params.proofMac,
    },
    { headers: { "X-Device-Id": params.deviceId } },
  );
  return unwrap(res);
}

export async function completeDeviceLinkRequestApi(
  requestId: string,
  params: {
    deviceId: string;
    challengeId: string;
    proofMac: string;
    challengeNonce?: string | null;
    publicKey?: EcPublicJwk;
    deviceName?: string;
    platform?: "web" | "android" | "ios" | "desktop" | "unknown";
  },
) {
  const res = await api.post(
    `/devices/link-request/${encodeURIComponent(requestId)}/complete`,
    {
      deviceId: params.deviceId,
      challengeId: params.challengeId,
      proofMac: params.proofMac,
      ...(params.challengeNonce ? { challengeNonce: params.challengeNonce } : {}),
      ...(params.publicKey ? { publicKey: params.publicKey } : {}),
      ...(params.deviceName ? { deviceName: params.deviceName } : {}),
      ...(params.platform ? { platform: params.platform } : {}),
    },
    { headers: { "X-Device-Id": params.deviceId } },
  );
  return unwrap(res);
}

export async function beginE2EERecoveryApi(deviceId: string): Promise<{
  challengeId: string;
  nonce: string;
  serverEphemeralPublicKey: EcPublicJwk;
  expiresAt: string;
  encryptedPrivateKey: string;
  backupVersion: number;
  publicKey?: EcPublicJwk;
}> {
  const res = await api.post(
    "/e2ee/recovery/begin",
    { deviceId },
    { headers: { "X-Device-Id": deviceId } },
  );
  return unwrap(res);
}

export async function completeE2EERecoveryApi(params: {
  deviceId: string;
  challengeId: string;
  proofMac: string;
  publicKey?: EcPublicJwk;
  deviceName?: string;
  platform?: "web" | "android" | "ios" | "desktop" | "unknown";
}) {
  const res = await api.post(
    "/e2ee/recovery/complete",
    params,
    { headers: { "X-Device-Id": params.deviceId } },
  );
  return unwrap(res);
}
