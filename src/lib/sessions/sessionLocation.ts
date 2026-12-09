import * as Location from "expo-location";
import { Alert, Linking, Platform } from "react-native";
import { authApi } from "../api/auth.api";

export type SessionLocationState =
  | "loading"
  | "not-captured"
  | "permission-required"
  | "permission-denied"
  | "services-disabled"
  | "temporary-unavailable"
  | "unsupported";

const requestLocationDisclosure = () =>
  new Promise<boolean>((resolve) => {
    Alert.alert(
      "Show your device location?",
      "Chatty will use your location once to add a place name to this active session. The server stores the coordinates with this session and asks OpenStreetMap to resolve the place name. Location is optional and is never shown as raw coordinates.",
      [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        { text: "Continue", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });

const getNativePosition = async (allowPrompt: boolean) => {
  let permission = await Location.getForegroundPermissionsAsync();
  let requestedNow = false;
  if (!permission.granted && allowPrompt) {
    if (!permission.canAskAgain) {
      return { state: "permission-denied" as const };
    }
    if (!(await requestLocationDisclosure())) {
      return { state: "permission-required" as const };
    }
    permission = await Location.requestForegroundPermissionsAsync();
    requestedNow = true;
  }
  if (!permission.granted) {
    return {
      state:
        requestedNow || !permission.canAskAgain
          ? ("permission-denied" as const)
          : ("permission-required" as const),
    };
  }

  if (!(await Location.hasServicesEnabledAsync())) {
    return { state: "services-disabled" as const };
  }

  const lastKnown = await Location.getLastKnownPositionAsync({
    maxAge: 5 * 60 * 1000,
    requiredAccuracy: 2000,
  }).catch(() => null);
  if (lastKnown) return { position: lastKnown, state: null };

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const position = await Promise.race([
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
        mayShowUserSettingsDialog: false,
      }),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("timeout")), 12000);
      }),
    ]);
    return { position, state: null };
  } catch {
    return { state: "temporary-unavailable" as const };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

const getWebPosition = (allowPrompt: boolean) =>
  new Promise<
    | { position: GeolocationPosition; state: null }
    | { state: SessionLocationState }
  >((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve({ state: "unsupported" });
      return;
    }

    const read = (permissionGranted: boolean) => {
      if (!permissionGranted && !allowPrompt) {
        resolve({ state: "permission-required" });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => resolve({ position, state: null }),
        (error) => {
          resolve({
            state:
              error.code === error.PERMISSION_DENIED
                ? "permission-denied"
                : "temporary-unavailable",
          });
        },
        { enableHighAccuracy: false, maximumAge: 5 * 60 * 1000, timeout: 12000 },
      );
    };

    if (!allowPrompt && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "geolocation" })
        .then((permission) => read(permission.state === "granted"))
        .catch(() => resolve({ state: "permission-required" }));
      return;
    }
    read(allowPrompt);
  });

let locationUpdatePromise: Promise<SessionLocationState | "captured"> | null = null;

export function updateCurrentSessionLocation(options?: {
  allowPrompt?: boolean;
}): Promise<SessionLocationState | "captured"> {
  if (locationUpdatePromise) return locationUpdatePromise;
  locationUpdatePromise = (async () => {
    const allowPrompt = Boolean(options?.allowPrompt);
    if (Platform.OS === "web" && typeof window !== "undefined") {
      if (window.isSecureContext === false) return "unsupported";
      const result = await getWebPosition(allowPrompt);
      if (result.state) return result.state;
      if (!result.position) return "temporary-unavailable";
      const coords = result.position.coords;
      await authApi.updateCurrentSessionLocation({
        latitude: coords.latitude,
        longitude: coords.longitude,
        ...(typeof coords.accuracy === "number" && Number.isFinite(coords.accuracy)
          ? { accuracy: coords.accuracy }
          : {}),
        capturedAt: new Date(result.position.timestamp).toISOString(),
        source: "browser",
        permissionStatus: "granted",
      });
      return "captured";
    }

    const result = await getNativePosition(allowPrompt);
    if (result.state) return result.state;
    if (!result.position) return "temporary-unavailable";
    const { latitude, longitude, accuracy } = result.position.coords;
    await authApi.updateCurrentSessionLocation({
      latitude,
      longitude,
      ...(typeof accuracy === "number" && Number.isFinite(accuracy)
        ? { accuracy }
        : {}),
      capturedAt: new Date(result.position.timestamp).toISOString(),
      source: "gps",
      permissionStatus: "granted",
    });
    return "captured";
  })().finally(() => {
    locationUpdatePromise = null;
  });
  return locationUpdatePromise;
}

let recoveryPromise: Promise<SessionLocationState | "captured"> | null = null;

export const recoverCurrentSessionLocation = () => {
  if (recoveryPromise) return recoveryPromise;
  recoveryPromise = (async () => {
    const sessions = await authApi.getSessions();
    const current = sessions.find((session) => session.current);
    const capturedAt = current?.locationCapturedAt
      ? new Date(current.locationCapturedAt).getTime()
      : 0;
    if (
      Number.isFinite(capturedAt) &&
      Date.now() - capturedAt < 24 * 60 * 60 * 1000
    ) {
      return "captured" as const;
    }
    return updateCurrentSessionLocation({ allowPrompt: false });
  })().finally(() => {
    recoveryPromise = null;
  });
  return recoveryPromise;
};

export const openLocationSettings = () => {
  void Linking.openSettings();
};
