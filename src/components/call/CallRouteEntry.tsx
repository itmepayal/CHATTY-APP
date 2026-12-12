import React, { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Avatar, Screen, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { fonts } from "../../theme/themes";
import { callingStore, useCallingState } from "../../lib/calls/callingStore";

export function CallRouteEntry({ expectedType }: { expectedType: "audio" | "video" }) {
  const params = useLocalSearchParams<{ id: string; peerId?: string; peerName?: string; peerAvatar?: string; callType?: string }>();
  const call = useCallingState();
  const palette = usePalette();
  const router = useRouter();
  const callId = Array.isArray(params.id) ? params.id[0] : params.id;
  const peerId = Array.isArray(params.peerId) ? params.peerId[0] : params.peerId;
  const peerName = Array.isArray(params.peerName) ? params.peerName[0] : params.peerName;
  const peerAvatar = Array.isArray(params.peerAvatar) ? params.peerAvatar[0] : params.peerAvatar;
  const callTypeParam = Array.isArray(params.callType) ? params.callType[0] : params.callType;
  const resolvedType: "audio" | "video" =
    callTypeParam === "video" || expectedType === "video" ? "video" : "audio";
  useEffect(() => {
    if (callId) {
      void callingStore.restoreIncoming(
        callId,
        { id: peerId || "", name: peerName || "User", avatar: peerAvatar || "" },
        resolvedType,
      );
    }
  }, [callId, peerAvatar, peerId, peerName, resolvedType]);

  const isActive = call.phase !== "idle";
  const title = isActive
    ? `Opening ${call.type} call`
    : expectedType === "video"
      ? "Video call unavailable"
      : "Voice call unavailable";
  const detail = isActive
    ? "Your call controls are ready."
    : "This call may have ended, or its incoming call notification has expired.";

  return (
    <Screen>
      <View style={styles.wrap}>
        <View style={[styles.identityCard, { backgroundColor: palette.card, borderColor: palette.line }]}>
          <View style={[styles.callIcon, { backgroundColor: palette.surface }]}>
            <Ionicons name={expectedType === "video" ? "videocam-outline" : "call-outline"} size={23} color={palette.primary} />
          </View>
          <Avatar name={peerName || call.peer?.name || "Contact"} uri={peerAvatar || call.peer?.avatar} tint={[palette.primary, palette.onPrimary]} size={82} />
          <SairaText style={[styles.title, { color: palette.text }]}>{title}</SairaText>
          <SairaText style={[styles.detail, { color: palette.muted }]}>{detail}</SairaText>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.canGoBack() ? router.back() : router.replace("/calls")}
          style={({ pressed }) => [styles.button, { backgroundColor: palette.primary, opacity: pressed ? 0.84 : 1 }]}
        >
          <Ionicons name="arrow-back" size={18} color={palette.onPrimary} />
          <SairaText style={[styles.buttonText, { color: palette.onPrimary }]}>Back to calls</SairaText>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 18 },
  identityCard: { width: "100%", maxWidth: 380, alignItems: "center", borderRadius: 28, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 26, paddingVertical: 30, gap: 16 },
  callIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.semiBold, fontSize: 22, textAlign: "center" },
  detail: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, textAlign: "center" },
  button: { minHeight: 48, borderRadius: 24, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  buttonText: { fontFamily: fonts.semiBold, fontSize: 14 },
});
