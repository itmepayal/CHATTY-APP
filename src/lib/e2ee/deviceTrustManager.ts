import {
  getTrustedDevicesApi,
  removeTrustedDeviceApi,
  type TrustedDeviceItem,
} from "./e2ee.api";
import { clearDeviceCache, getDeviceId } from "./e2eeDevice";

export async function listTrustedDevices(): Promise<{
  devices: TrustedDeviceItem[];
  currentDeviceId: string;
}> {
  const currentDeviceId = await getDeviceId();
  const raw = await getTrustedDevicesApi(currentDeviceId);
  const devices = (Array.isArray(raw) ? raw : []).map((d) => ({
    ...d,
    current: Boolean(d.current || d.deviceId === currentDeviceId),
  }));
  return { devices, currentDeviceId };
}

export async function verifyCurrentDeviceIsTrusted(): Promise<{
  trusted: boolean;
  hasOtherTrustedDevices: boolean;
  devices: TrustedDeviceItem[];
  currentDeviceId: string;
}> {
  const { devices, currentDeviceId } = await listTrustedDevices();
  const self = devices.find((d) => d.deviceId === currentDeviceId);
  const trusted = Boolean(self && self.trusted !== false);
  const hasOtherTrustedDevices = devices.some(
    (d) => d.deviceId !== currentDeviceId && d.trusted !== false,
  );
  return { trusted, hasOtherTrustedDevices, devices, currentDeviceId };
}

export async function revokeTrustedDevice(params: {
  device: TrustedDeviceItem;
  allowSelfRevoke?: boolean;
}) {
  const currentDeviceId = await getDeviceId();
  const target = params.device;
  const isSelf = Boolean(target.current || target.deviceId === currentDeviceId);
  if (isSelf && !params.allowSelfRevoke) {
    throw new Error("Self-revocation requires explicit confirmation.");
  }
  const identifier = target.id || target.deviceId;
  const res = await removeTrustedDeviceApi(identifier, currentDeviceId);
  clearDeviceCache();
  return { ...res, revokedSelf: isSelf };
}
