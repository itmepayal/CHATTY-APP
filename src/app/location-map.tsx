import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Location from "expo-location";
import { LocationMapPreview, type LocationMapCameraRef, type LocationMapMarker } from "../components/chat/LocationMapPreview";
import { contactsStore } from "../lib/contacts/contactsStore";
import { groupsStore } from "../lib/groups/groupsStore";
import { messagesStore } from "../lib/messages/messagesStore";
import { getDeviceCoordinates } from "../lib/location/deviceLocation";
import { usePalette } from "../components/ui";
import { useToast } from "../hooks/useToast";

const isCoordinate = (lat: unknown, lng: unknown) =>
  typeof lat === "number" && typeof lng === "number" &&
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

export default function LocationMapScreen() {
  const p = usePalette();
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ groupId?: string; lat?: string; lng?: string; title?: string }>();
  const groupId = String(params.groupId || "");
  const camera = useRef<LocationMapCameraRef>(null);
  const [currentLocation, setCurrentLocation] = useState<LocationMapMarker | null>(null);
  const [selected, setSelected] = useState<LocationMapMarker | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mapKey, setMapKey] = useState(0);
  const [permission, setPermission] = useState<Location.LocationPermissionResponse | null>(null);
  const [permissionChecked, setPermissionChecked] = useState(false);

  const direct = useSyncExternalStore(messagesStore.subscribe, messagesStore.getState, messagesStore.getState);
  const groupState = useSyncExternalStore(groupsStore.subscribe, groupsStore.getState, groupsStore.getState);
  const contacts = useSyncExternalStore(contactsStore.subscribe, contactsStore.getState, contactsStore.getState);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (groupId) await groupsStore.fetchActiveLocationShares(groupId);
      else await messagesStore.fetchActiveLocationShares();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh active locations.");
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useFocusEffect(useCallback(() => {
    void refresh();
    let active = true;
    void Location.getForegroundPermissionsAsync().then((result) => {
      if (!active) return;
      setPermission(result);
      setPermissionChecked(true);
      if (result.granted) {
        void Location.getLastKnownPositionAsync({ maxAge: 60_000 }).then((last) => {
          if (!active || !last || !isCoordinate(last.coords.latitude, last.coords.longitude)) return;
          setCurrentLocation({ id: "device-location", lat: last.coords.latitude, lng: last.coords.longitude, name: "You", isCurrentUser: true });
        }).catch(() => {});
      }
    }).catch(() => setPermissionChecked(true));
    return () => { active = false; };
  }, [refresh]));

  const markers = useMemo<LocationMapMarker[]>(() => {
    const out: LocationMapMarker[] = [];
    const currentUserId = String(direct.activeUserId || "");
    const contactById = new Map(contacts.contacts.map((contact) => [String(contact._id || contact.id), contact]));
    if (groupId) {
      const active = groupState.activeSharesByGroup[groupId] || { mine: [], inGroup: [] };
      const shares = [...active.mine, ...active.inGroup];
      const group = groupState.groups.find((item) => String(item.id || item._id) === groupId);
      const seen = new Set<string>();
      for (const share of shares) {
        const id = String(share._id || share.id || "");
        const ownerId = String(share.sharerId || "");
        const loc = share.lastLocation;
        if (!id || seen.has(id) || share.status !== "active" || !isCoordinate(loc?.lat, loc?.lng)) continue;
        seen.add(id);
        const member = group?.members?.find((item) => String(item.userId || item._id || item.id) === ownerId);
        out.push({
          id,
          lat: loc!.lat,
          lng: loc!.lng,
          name: ownerId === currentUserId ? "You" : member?.fullName || member?.username || "Group member",
          avatar: member?.avatar || null,
          isOnline: member?.isOnline,
          isLive: true,
          isCurrentUser: ownerId === currentUserId,
        });
      }
    } else {
      const seenSharers = new Set<string>();
      for (const share of [...direct.activeLocationShares]) {
        const id = String(share._id || share.id || "");
        const ownerId = String(share.sharerId || "");
        const loc = share.lastLocation;
        if (!id || share.status !== "active" || !isCoordinate(loc?.lat, loc?.lng) || seenSharers.has(ownerId)) continue;
        seenSharers.add(ownerId);
        const contact = contactById.get(ownerId);
        const avatar = contact?.avatar;
        out.push({
          id,
          lat: loc!.lat,
          lng: loc!.lng,
          name: ownerId === currentUserId ? "You" : contact?.fullName || contact?.username || "Chat contact",
          avatar: avatar?.url || null,
          isOnline: contact?.isOnline,
          isLive: true,
          isCurrentUser: ownerId === currentUserId,
        });
      }
    }

    const lat = Number(params.lat);
    const lng = Number(params.lng);
    if (isCoordinate(lat, lng) && !out.some((marker) => marker.lat === lat && marker.lng === lng)) {
      out.push({ id: "shared-location", lat, lng, name: String(params.title || "Shared location") });
    }
    if (currentLocation && !out.some((marker) => marker.id === currentLocation.id)) out.push(currentLocation);
    return out;
  }, [groupId, groupState.activeSharesByGroup, groupState.groups, direct.activeLocationShares, direct.activeUserId, contacts.contacts, params.lat, params.lng, params.title, currentLocation]);

  const requestAndCenter = useCallback(async () => {
    try {
      const coords = await getDeviceCoordinates();
      const marker: LocationMapMarker = { id: "device-location", lat: coords.lat, lng: coords.lng, name: "You", isCurrentUser: true };
      setCurrentLocation(marker);
      setPermission(await Location.getForegroundPermissionsAsync());
      camera.current?.flyTo({ center: [coords.lng, coords.lat], zoom: 15, duration: 700 });
      setError(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Your location is unavailable.");
      void Location.getForegroundPermissionsAsync().then(setPermission).catch(() => {});
    }
  }, [toast]);

  const centerAll = useCallback(() => {
    if (markers.length === 1) {
      camera.current?.flyTo({ center: [markers[0].lng, markers[0].lat], zoom: 15, duration: 700 });
      return;
    }
    if (markers.length > 1) {
      const lngs = markers.map((marker) => marker.lng);
      const lats = markers.map((marker) => marker.lat);
      camera.current?.fitBounds([
        Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats),
      ], { padding: { top: 100, right: 48, bottom: selected ? 190 : 72, left: 48 }, duration: 700 });
    }
  }, [markers, selected]);

  const stopSelected = useCallback(async () => {
    if (!selected?.isCurrentUser) return;
    try {
      if (groupId) await groupsStore.stopLiveLocation(groupId, selected.id);
      else await messagesStore.stopDirectLocationShare(selected.id);
      setSelected(null);
      toast.success("Live location stopped.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not stop live location.");
    }
  }, [groupId, selected, toast]);

  return (
    <SafeAreaView style={[s.safe, { backgroundColor: p.bg }]} edges={["top", "bottom"]}>
      <View style={[s.header, { borderBottomColor: p.line }]}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Go back" style={s.headerButton}>
          <Ionicons name="arrow-back" size={23} color={p.text} />
        </Pressable>
        <View style={s.headerText}>
          <SairaText style={[s.title, { color: p.text }]}>Live locations</SairaText>
          <SairaText style={[s.subtitle, { color: p.muted }]} numberOfLines={1}>{groupId ? "Group members" : "Shared with you"}</SairaText>
        </View>
        <Pressable onPress={() => void refresh()} accessibilityRole="button" accessibilityLabel="Refresh locations" style={s.headerButton}>
          {loading ? <ActivityIndicator size="small" color={p.primary} /> : <Ionicons name="refresh" size={20} color={p.primary} />}
        </Pressable>
      </View>

      {!permissionChecked ? (
        <View style={s.centerState}><ActivityIndicator color={p.primary} /><SairaText style={{ color: p.muted }}>Checking location access…</SairaText></View>
      ) : (
        <View style={s.mapWrap}>
          <LocationMapPreview
            markers={markers}
            height="100%"
            allowEmpty
            cameraRef={camera}
            mapKey={mapKey}
            onMapError={() => setError("Map style or tiles could not be loaded.")}
            onMarkerPress={setSelected}
          />
          <View style={s.mapControls}>
            <Pressable onPress={() => void requestAndCenter()} style={[s.mapButton, { backgroundColor: p.card }]} accessibilityRole="button" accessibilityLabel="Center on my location"><Ionicons name="locate" size={21} color={p.primary} /></Pressable>
            <Pressable onPress={() => camera.current?.zoomTo(16, { duration: 220 })} style={[s.mapButton, { backgroundColor: p.card }]} accessibilityRole="button" accessibilityLabel="Zoom in"><Ionicons name="add" size={22} color={p.text} /></Pressable>
            <Pressable onPress={() => camera.current?.zoomTo(11, { duration: 220 })} style={[s.mapButton, { backgroundColor: p.card }]} accessibilityRole="button" accessibilityLabel="Zoom out"><Ionicons name="remove" size={22} color={p.text} /></Pressable>
            {markers.length > 1 && <Pressable onPress={centerAll} style={[s.mapButton, { backgroundColor: p.card }]} accessibilityRole="button" accessibilityLabel="Fit all locations"><Ionicons name="scan-outline" size={20} color={p.text} /></Pressable>}
          </View>
          {(error || markers.length === 0) && (
            <View style={[s.notice, { backgroundColor: p.card, borderColor: p.line }]}>
              <SairaText style={{ color: error ? p.danger : p.muted, textAlign: "center" }}>{error || "No active shared locations"}</SairaText>
              {error && <Pressable onPress={() => { setError(null); setMapKey((key) => key + 1); void refresh(); }}><SairaText style={{ color: p.primary, fontFamily: "Saira_600SemiBold" }}>Retry</SairaText></Pressable>}
            </View>
          )}
          {!permission?.granted && (
            <View style={[s.locationPrompt, { backgroundColor: p.card, borderColor: p.line }]}>
              <SairaText style={{ flex: 1, color: p.text2 }} numberOfLines={2}>Allow foreground access to center the map on you.</SairaText>
              <Pressable onPress={() => void requestAndCenter()}><SairaText style={{ color: p.primary, fontFamily: "Saira_600SemiBold" }}>{permission?.canAskAgain === false ? "Settings" : "Allow"}</SairaText></Pressable>
            </View>
          )}
          {selected && (
            <View style={[s.selectedCard, { backgroundColor: p.card, borderColor: p.line }]}>
              <View style={{ flex: 1 }}>
                <SairaText style={{ color: p.text, fontFamily: "Saira_600SemiBold" }}>{selected.name || "Shared location"}</SairaText>
                <SairaText style={{ color: p.muted, fontSize: 12 }}>{selected.isLive ? "Sharing live location" : "Location"}</SairaText>
              </View>
              {selected.isCurrentUser && selected.isLive && <Pressable onPress={() => void stopSelected()} style={[s.stopButton, { backgroundColor: p.dangerBg }]}><SairaText style={{ color: p.danger, fontFamily: "Saira_600SemiBold" }}>Stop</SairaText></Pressable>}
              <Pressable onPress={() => setSelected(null)} accessibilityRole="button" accessibilityLabel="Close selected location"><Ionicons name="close" size={19} color={p.muted} /></Pressable>
            </View>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1 },
  header: { height: 58, flexDirection: "row", alignItems: "center", paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  headerButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerText: { flex: 1, marginLeft: 4 },
  title: { fontFamily: "Saira_600SemiBold", fontSize: 17, lineHeight: 22 },
  subtitle: { fontSize: 12, lineHeight: 16 },
  mapWrap: { flex: 1 },
  mapControls: { position: "absolute", top: 14, right: 14, gap: 9 },
  mapButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: RADIUS.full, elevation: 3 },
  notice: { position: "absolute", top: 14, left: 14, right: 70, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.global, alignItems: "center", gap: 6 },
  selectedCard: { position: "absolute", left: 14, right: 14, bottom: 14, minHeight: 64, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.global, elevation: 4 },
  stopButton: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADIUS.global },
  centerState: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  locationPrompt: { position: "absolute", top: 14, left: 14, right: 70, minHeight: 50, paddingHorizontal: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.global, flexDirection: "row", alignItems: "center", gap: 10 },
});
