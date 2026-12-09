import { Platform } from "react-native";
import { collectDeviceMetadata } from "../sessions/deviceInfo";
import { getDeviceId, getDeviceName } from "./e2eeDevice";
import { validatePrivateKeyMatchesPublic } from "./e2eeCrypto";
import { getKeyRecord } from "./e2eeKeyStore";

export interface PersistentDeviceIdentity {
  deviceId: string;
  deviceName: string;
  deviceType: "mobile" | "tablet" | "desktop";
  platform: "android" | "ios" | "web" | "unknown";
  osName: string;
  osVersion: string | null;
  appVersion: string | null;
  lastActiveAt: string;
}

export async function ensurePersistentDeviceIdentity(): Promise<PersistentDeviceIdentity> {
  const deviceId = await getDeviceId();
  if (!deviceId || deviceId === "device-session-fallback") {
    throw new Error(
      "Could not access secure device storage to establish this device's identity.",
    );
  }

  const meta = await collectDeviceMetadata().catch(() => null);
  const platformRaw = meta?.platform ?? Platform?.OS;
  const platform: PersistentDeviceIdentity["platform"] =
    platformRaw === "android" || platformRaw === "ios" || platformRaw === "web"
      ? platformRaw
      : "unknown";

  const deviceName =
    [meta?.manufacturer, meta?.model].filter(Boolean).join(" ").trim() ||
    meta?.deviceName ||
    getDeviceName();

  return {
    deviceId,
    deviceName,
    deviceType:
      meta?.deviceType ?? (Platform?.OS === "web" ? "desktop" : "mobile"),
    platform,
    osName:
      meta?.osName ||
      (platform === "ios"
        ? "iOS"
        : platform === "android"
          ? "Android"
          : "Web"),
    osVersion: meta?.osVersion ?? null,
    appVersion: meta?.appVersion ?? null,
    lastActiveAt: new Date().toISOString(),
  };
}

export async function verifyStoredIdentityIntegrity(
  userId: string,
): Promise<{
  valid: boolean;
  hasLocalRecord: boolean;
}> {
  if (!userId) return { valid: false, hasLocalRecord: false };
  const record = await getKeyRecord(userId).catch(() => null);
  if (!record?.privateJwk?.d || !record?.publicJwk?.x || !record?.publicJwk?.y) {
    return { valid: false, hasLocalRecord: false };
  }
  const matches = validatePrivateKeyMatchesPublic(
    record.privateJwk,
    record.publicJwk,
  );
  return { valid: matches, hasLocalRecord: true };
}
