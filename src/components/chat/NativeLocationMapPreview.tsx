import { RADIUS } from "../../theme/radius";
import React, { memo, useMemo, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from "react-native";
import { Camera, Map, Marker, type CameraRef } from "@maplibre/maplibre-react-native";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { usePalette } from "../ui";
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM, MAP_STYLES } from "../../lib/location/mapStyles";
import type { LocationMapMarker, LocationMapPreviewProps } from "./LocationMapPreview";

type Props = LocationMapPreviewProps;

const LocationMarker = memo(function LocationMarker({
  marker,
  onPress,
}: {
  marker: LocationMapMarker;
  onPress?: () => void;
}) {
  const p = usePalette();
  return (
    <Marker id={marker.id} lngLat={[marker.lng, marker.lat]} onPress={onPress}>
      <Pressable onPress={onPress} style={[s.marker, { borderColor: p.bg }]}>
        {marker.avatar ? (
          <Image source={{ uri: marker.avatar }} style={s.markerImage} />
        ) : (
          <View style={[s.markerFallback, { backgroundColor: marker.isCurrentUser ? p.primary : p.surface }]}>
            <Ionicons name={marker.isCurrentUser ? "navigate" : "person"} size={17} color={marker.isCurrentUser ? "#FFFFFF" : p.text2} />
          </View>
        )}
        {marker.isLive && <View style={[s.liveDot, { backgroundColor: p.online, borderColor: p.bg }]} />}
        {marker.isOnline && !marker.isLive && <View style={[s.liveDot, { backgroundColor: p.online, borderColor: p.bg }]} />}
      </Pressable>
    </Marker>
  );
});

export default function NativeLocationMapPreview({
  markers,
  height = 132,
  onMarkerPress,
  cameraRef,
  mapKey = 0,
  onMapError,
  allowEmpty = false,
}: Props) {
  const p = usePalette();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const valid = useMemo(
    () => markers.filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng) && Math.abs(item.lat) <= 90 && Math.abs(item.lng) <= 180),
    [markers],
  );
  const center = valid[0];
  const mapStyle = p.isDarkBg ? MAP_STYLES.dark : MAP_STYLES.light;

  if (!valid.length && !allowEmpty) {
    return (
      <View style={[s.empty, { height, backgroundColor: p.surface }]}>
        <SairaText style={{ color: p.muted }}>Location unavailable</SairaText>
      </View>
    );
  }

  return (
    <View style={[s.container, { height }]}>
      <Map
        key={mapKey}
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        attribution
        logo={false}
        compass
        onWillStartLoadingMap={() => { setLoading(true); setFailed(false); }}
        onDidFinishLoadingMap={() => setLoading(false)}
        onDidFailLoadingMap={(event) => {
          setLoading(false);
          setFailed(true);
          if (__DEV__) {
            console.warn("[Chatty maps] MapLibre failed to load the map style or initial map resources.", event.nativeEvent);
          }
          onMapError?.();
        }}
      >
        <Camera
          ref={cameraRef as React.RefObject<CameraRef | null> | undefined}
          initialViewState={{ center: center ? [center.lng, center.lat] : MAP_DEFAULT_CENTER, zoom: center ? 14 : MAP_DEFAULT_ZOOM }}
        />
        {valid.map((marker) => (
          <LocationMarker key={marker.id} marker={marker} onPress={() => onMarkerPress?.(marker)} />
        ))}
      </Map>
      {loading && (
        <View pointerEvents="none" style={[s.statusOverlay, { backgroundColor: p.surface }]}>
          <ActivityIndicator color={p.primary} />
          <SairaText style={{ color: p.text2 }}>Loading map…</SairaText>
        </View>
      )}
      {failed && (
        <View style={[s.statusOverlay, { backgroundColor: p.surface }]}>
          <Ionicons name="cloud-offline-outline" size={22} color={p.muted} />
          <SairaText style={{ color: p.text2, textAlign: "center" }}>Map tiles are unavailable. Check your connection and retry.</SairaText>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { width: "100%", overflow: "hidden" },
  empty: { alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  marker: { width: 44, height: 44, borderRadius: RADIUS.full, borderWidth: 3, backgroundColor: "#FFFFFF", overflow: "visible", elevation: 5, shadowColor: "#000000", shadowOpacity: 0.22, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
  markerImage: { width: "100%", height: "100%", borderRadius: RADIUS.global },
  markerFallback: { flex: 1, borderRadius: RADIUS.global, alignItems: "center", justifyContent: "center" },
  liveDot: { position: "absolute", right: -1, bottom: -1, width: 13, height: 13, borderWidth: 2, borderRadius: RADIUS.full },
  statusOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 8, padding: 20 },
});
