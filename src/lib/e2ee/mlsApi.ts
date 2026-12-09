import { api } from "../api/client";

export interface MlsStatusResponse {
  mlsReadyForRelay: boolean;
  supportedProtocolVersions: string[];
  activeDevicesCount: number;
  mlsEnabledDevicesCount: number;
  devices: {
    deviceId: string;
    platform: string;
    supportedProtocols: string[];
    hasMlsCredential: boolean;
    mlsCiphersuite: number | null;
  }[];
}

export interface MlsKeyPackageUploadItem {
  keyPackageRef: string;
  keyPackage: string;
  ciphersuite: number;
  isLastResort?: boolean;
  expiresAt?: string;
}

export interface MlsClaimedKeyPackage {
  userId: string;
  deviceId: string;
  platform: string;
  keyPackageRef: string;
  keyPackage: string;
  ciphersuite: number;
  isLastResort: boolean;
}

function unwrap<T>(res: { data?: { data?: T } | T }): T {
  const body = res?.data as Record<string, unknown> | undefined;
  if (body && typeof body === "object" && "data" in body) {
    return body.data as T;
  }
  return res?.data as T;
}

export async function getMlsStatusApi(): Promise<MlsStatusResponse> {
  const res = await api.get("/e2ee/mls/status");
  return unwrap<MlsStatusResponse>(res);
}

export async function uploadMlsKeyPackagesApi(params: {
  deviceId: string;
  packages: MlsKeyPackageUploadItem[];
}): Promise<{ deviceId: string; uploaded: number; availableCount: number }> {
  const res = await api.post("/e2ee/mls/key-packages", params);
  return unwrap(res);
}

export async function getMlsKeyPackageCountApi(
  deviceId: string,
): Promise<{ deviceId: string; availableCount: number }> {
  const res = await api.get("/e2ee/mls/key-packages/count", {
    params: { deviceId },
  });
  return unwrap(res);
}

export async function claimMlsKeyPackagesApi(params: {
  targetUserIds: string[];
  ciphersuite?: number;
  excludeDeviceIds?: string[];
}): Promise<{
  claimed: MlsClaimedKeyPackage[];
  missingDevices: { userId: string; deviceId: string }[];
  claimedCount: number;
}> {
  const res = await api.post("/e2ee/mls/key-packages/claim", params);
  return unwrap(res);
}

export async function initMlsConversationApi(params: {
  conversationType: "dm" | "group";
  conversationId: string;
  mlsGroupId: string;
  senderDeviceId: string;
  ciphersuite: number;
}) {
  const res = await api.post("/e2ee/mls/conversations/init", {
    ...params,
    protocolVersion: "mls-v3",
  });
  return unwrap(res);
}

export async function getMlsConversationStateApi(
  conversationType: "dm" | "group",
  conversationId: string,
) {
  const res = await api.get(
    `/e2ee/mls/conversations/${encodeURIComponent(conversationType)}/${encodeURIComponent(conversationId)}`,
  );
  return unwrap(res);
}

export async function relayMlsMessageApi(payload: {
  conversationType: "dm" | "group";
  conversationId: string;
  mlsGroupId: string;
  messageType: "proposal" | "commit" | "application";
  protocolVersion?: "mls-v3";
  epoch: number;
  senderDeviceId: string;
  payload: string;
  clientId?: string;
  welcomes?: {
    targetUserId: string;
    targetDeviceId: string;
    payload: string;
    keyPackageRef?: string;
  }[];
  consumedKeyPackageRefs?: string[];
}) {
  const res = await api.post("/e2ee/mls/messages/relay", payload);
  return unwrap(res);
}

export async function syncMlsConversationEventsApi(
  mlsGroupId: string,
  params: {
    deviceId: string;
    afterEpoch?: number;
    afterSequence?: number;
    limit?: number;
  },
) {
  const res = await api.get(
    `/e2ee/mls/conversations/${encodeURIComponent(mlsGroupId)}/sync`,
    { params },
  );
  return unwrap(res);
}

export async function listPendingMlsWelcomesApi(deviceId: string) {
  const res = await api.get("/e2ee/mls/welcomes", {
    params: { deviceId },
  });
  return unwrap(res);
}

export async function ackMlsWelcomeApi(welcomeId: string, deviceId: string) {
  const res = await api.post(
    `/e2ee/mls/welcomes/${encodeURIComponent(welcomeId)}/ack`,
    { deviceId },
  );
  return unwrap(res);
}
