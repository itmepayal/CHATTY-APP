import { RADIUS } from "../../theme/radius";
import React, { Component, Suspense, lazy } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  TurboModuleRegistry,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { usePalette } from "../ui";

export type LocationMapMarker = {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  avatar?: string | null;
  isOnline?: boolean;
  isLive?: boolean;
  isCurrentUser?: boolean;
};

export type LocationMapPreviewProps = {
  markers: LocationMapMarker[];
  height?: number | `${number}%`;
  onMarkerPress?: (marker: LocationMapMarker) => void;
  cameraRef?: React.RefObject<LocationMapCameraRef | null>;
  mapKey?: number;
  onMapError?: () => void;
  allowEmpty?: boolean;
};

export type LocationMapCameraRef = {
  flyTo(options: { center: [number, number]; zoom?: number; duration?: number }): void;
  zoomTo(zoom: number, options?: { duration?: number }): void;
  fitBounds(
    bounds: [number, number, number, number],
    options?: { padding?: { top: number; right: number; bottom: number; left: number }; duration?: number },
  ): void;
};

function hasMapLibreCameraModule(): boolean {
  try {
    return TurboModuleRegistry.get("MLRNCameraModule") != null;
  } catch {
    return false;
  }
}

function LocationMapFallback({ markers, height = 132 }: LocationMapPreviewProps) {
  const p = usePalette();
  const marker = markers.find(
    (item) =>
      Number.isFinite(item.lat) &&
      Number.isFinite(item.lng) &&
      Math.abs(item.lat) <= 90 &&
      Math.abs(item.lng) <= 180,
  );
  const coordinates = marker ? `${marker.lat.toFixed(5)}, ${marker.lng.toFixed(5)}` : null;
  const label = marker?.name?.trim() || "Shared location";

  const openInMaps = () => {
    if (!marker) return;
    const { lat, lng } = marker;
    const encodedLabel = encodeURIComponent(label);
    const appUrl =
      Platform.OS === "ios"
        ? `http://maps.apple.com/?ll=${lat},${lng}&q=${encodedLabel}`
        : `geo:${lat},${lng}?q=${lat},${lng}(${encodedLabel})`;
    const webFallback = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;

    void Linking.openURL(appUrl).catch(() => Linking.openURL(webFallback).catch(() => {}));
  };

  return (
    <View style={[s.fallback, { height, backgroundColor: p.surface, borderColor: p.line }]}>
      <View style={[s.iconWrap, { backgroundColor: p.primary + "18" }]}>
        <Ionicons name="location" size={22} color={p.primary} />
      </View>
      <View style={s.fallbackText}>
        <SairaText style={[s.fallbackTitle, { color: p.text }]} numberOfLines={1}>
          {marker ? label : "Location unavailable"}
        </SairaText>
        <SairaText style={{ color: p.muted, fontSize: 12 }} numberOfLines={1}>
          {coordinates || "Map preview is unavailable on this device."}
        </SairaText>
      </View>
      {marker ? (
        <Pressable
          onPress={openInMaps}
          accessibilityRole="button"
          accessibilityLabel="Open location in Maps"
          style={[s.openButton, { backgroundColor: p.primary }]}
        >
          <SairaText style={s.openButtonText}>Open in Maps</SairaText>
        </Pressable>
      ) : null}
    </View>
  );
}

// MapLibre's package entry eagerly evaluates NativeCameraModule. Check for
// the native module before the dynamic import so Expo Go never evaluates it.
const NativeLocationMapPreview = lazy(async () => {
  if (!hasMapLibreCameraModule()) {
    if (__DEV__) {
      console.warn(
        "[Chatty maps] MLRNCameraModule is not registered in this app binary. Showing the location fallback; install a rebuilt Chatty development client to render the native map.",
      );
    }
    return { default: LocationMapFallback };
  }

  try {
    const loaded = await import("./NativeLocationMapPreview");
    return typeof loaded.default === "function"
      ? { default: loaded.default }
      : { default: LocationMapFallback };
  } catch {
    if (__DEV__) {
      console.error("[Chatty maps] Could not load the native MapLibre preview module.");
    }
    return { default: LocationMapFallback };
  }
});

type MapErrorBoundaryProps = {
  fallback: React.ReactNode;
  children: React.ReactNode;
};

class MapErrorBoundary extends Component<MapErrorBoundaryProps, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    if (__DEV__) {
      console.error("[Chatty maps] Map preview failed while rendering.", error);
    }
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

export function LocationMapPreview(props: LocationMapPreviewProps) {
  const p = usePalette();
  const height = props.height ?? 132;
  const fallback = <LocationMapFallback {...props} />;

  return (
    <MapErrorBoundary key={props.mapKey ?? 0} fallback={fallback}>
      <Suspense
        fallback={
          <View style={[s.loading, { height, backgroundColor: p.surface }]}>
            <ActivityIndicator color={p.primary} />
            <SairaText style={{ color: p.muted }}>Loading map…</SairaText>
          </View>
        }
      >
        <NativeLocationMapPreview {...props} />
      </Suspense>
    </MapErrorBoundary>
  );
}

const s = StyleSheet.create({
  loading: { alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  fallback: {
    width: "100%",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    overflow: "hidden",
  },
  iconWrap: { width: 40, height: 40, borderRadius: RADIUS.full, alignItems: "center", justifyContent: "center" },
  fallbackText: { flex: 1, minWidth: 0, gap: 2 },
  fallbackTitle: { fontFamily: "Saira_600SemiBold", fontSize: 13 },
  openButton: { minHeight: 36, paddingHorizontal: 10, borderRadius: RADIUS.global, alignItems: "center", justifyContent: "center" },
  openButtonText: { color: "#FFFFFF", fontFamily: "Saira_600SemiBold", fontSize: 11 },
});
