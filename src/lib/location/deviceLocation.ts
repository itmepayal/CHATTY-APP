import * as Location from "expo-location";
import { Alert, Linking } from "react-native";

export type DeviceCoordinates = {
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
};

function confirmForegroundLocationUse(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      "Use your location?",
      "Chatty accesses your location only while you use the app, to place or share the location you selected. Live sharing stops when you end it or when its session expires.",
      [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        { text: "Continue", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export async function requestForegroundLocationPermission(): Promise<Location.LocationPermissionResponse> {
  const existing = await Location.getForegroundPermissionsAsync();
  if (existing.granted) return existing;
  if (!existing.canAskAgain) {
    Alert.alert(
      "Location access is off",
      "Enable location access for Chatty in Settings to use your current location.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Open Settings", onPress: () => void Linking.openSettings() },
      ],
    );
    return existing;
  }
  if (!(await confirmForegroundLocationUse())) return existing;
  return Location.requestForegroundPermissionsAsync();
}

export async function getDeviceCoordinates(): Promise<DeviceCoordinates> {
  const permission = await requestForegroundLocationPermission();
  if (!permission.granted) {
    throw new Error(
      permission.canAskAgain
        ? "Location permission is required to share your location."
        : "Location permission is disabled. Enable it in your device settings.",
    );
  }
  const enabled = await Location.hasServicesEnabledAsync();
  if (!enabled) throw new Error("Turn on location services and try again.");

  let result: Location.LocationObject;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    result = await Promise.race([
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
        mayShowUserSettingsDialog: true,
      }),
      new Promise<Location.LocationObject>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("Location request timed out.")), 15_000);
      }),
    ]);
  } catch {
    throw new Error("Your current location is unavailable or timed out. Try again with location services enabled.");
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const { latitude, longitude, accuracy, heading, speed } = result.coords;
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    throw new Error("The device returned invalid coordinates.");
  }
  return { lat: latitude, lng: longitude, accuracy: accuracy ?? undefined, heading: heading ?? undefined, speed: speed ?? undefined };
}
