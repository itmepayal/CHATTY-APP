import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect } from "expo-router";
import { Avatar, usePalette } from "../../components/ui";
import { SairaText } from "../../components/ui/SairaText";
import AppAlert from "../../components/common/AppAlert";
import { ActionButton, Banner, ScreenHeader, SettingsGroup, useSettingsStyles } from "../../components/settings/settings";
import { GiftSkeletonBlock } from "../../components/gifts/GiftSkeletonBlock";
import { userApi, type UserProfile } from "../../lib/api/user.api";
import { apiErrorMessage } from "../../lib/api/auth.api";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

type Notice = { type: "success" | "error" | "warning"; title: string; message: string };
const AVATAR_SIZE = 144;

export default function ProfilePhoto() {
  const p = usePalette();
  const common = useSettingsStyles();
  const s = React.useMemo(() => makeStyles(p), [p]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setProfile(await userApi.getProfile());
    } catch (e) {
      setError(apiErrorMessage(e, "Could not load your profile photo."));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const chooseImage = useCallback(async (source: "gallery" | "camera") => {
    if (busy) return;
    setError(null);
    try {
      let result: ImagePicker.ImagePickerResult;
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setNotice({ type: "warning", title: "Camera permission needed", message: "Allow camera access in Settings to take a profile photo." });
          return;
        }
        result = await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.8 });
      } else {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setNotice({ type: "warning", title: "Photo access needed", message: "Allow photo library access to choose a profile photo." });
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.8 });
      }
      const uri = result.assets?.[0]?.uri;
      if (result.canceled || !uri) return;
      setBusy(true);
      const updated = await userApi.uploadAvatar(uri);
      setProfile(updated ?? await userApi.getProfile());
      setNotice({ type: "success", title: "Photo updated", message: "Your profile photo has been updated." });
    } catch (e) {
      setNotice({ type: "error", title: "Upload failed", message: apiErrorMessage(e, "Could not update your profile photo.") });
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const removePhoto = useCallback(async () => {
    if (busy) return;
    setConfirmRemove(false);
    setBusy(true);
    try {
      const updated = await userApi.removeAvatar();
      setProfile(updated ?? await userApi.getProfile());
      setNotice({ type: "success", title: "Photo removed", message: "Your default profile image is now visible." });
    } catch (e) {
      setNotice({ type: "error", title: "Could not remove photo", message: apiErrorMessage(e, "Please try again." ) });
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const displayName = profile?.fullName || profile?.username || "Your profile";
  const photo = profile?.avatar?.url;

  return (
    <SafeAreaView style={common.safe} edges={["top", "bottom"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader sairaOnly icon="person-circle-outline" title="Profile photo" subtitle="How others see you" />
      <ScrollView contentContainerStyle={[common.content, s.content]} showsVerticalScrollIndicator={false}>
        {loading ? (
          <PhotoSkeleton p={p} s={s} />
        ) : error ? (
          <SettingsGroup compact style={s.group}>
            <Banner tone="danger" text={error} sairaOnly />
            <ActionButton label="Try again" icon="refresh-outline" variant="ghost" onPress={() => void load()} />
          </SettingsGroup>
        ) : (
          <>
            <SettingsGroup compact style={s.previewCard}>
              <View style={s.avatarWrap}>
                {photo ? (
                  <Image source={{ uri: photo }} style={s.avatar} resizeMode="cover" />
                ) : (
                  <Avatar name={displayName} tint={[alpha(p.primary, 0.14), p.primary]} size={AVATAR_SIZE} />
                )}
                {busy ? <View style={s.busyOverlay}><ActivityIndicator color={p.onPrimary} size="large" /></View> : null}
                <View style={s.cameraBadge}><Ionicons name="camera" size={17} color={p.onPrimary} /></View>
              </View>
              <SairaText style={s.name} numberOfLines={1}>{displayName}</SairaText>
              <SairaText style={s.description}>Choose a clear photo so friends can recognize you.</SairaText>
              <View style={s.actions}>
                <ActionButton label="Choose from Gallery" icon="images-outline" onPress={() => void chooseImage("gallery")} loading={busy} />
                <ActionButton label="Take Photo" icon="camera-outline" variant="ghost" onPress={() => void chooseImage("camera")} disabled={busy} />
                {photo ? <ActionButton label="Remove Photo" icon="trash-outline" variant="danger" onPress={() => setConfirmRemove(true)} disabled={busy} /> : null}
              </View>
            </SettingsGroup>

            <View style={s.sectionHeading}>
              <View style={s.sectionIcon}><Ionicons name="information-circle-outline" size={17} color={p.primary} /></View>
              <SairaText style={s.sectionTitle}>Photo guidelines</SairaText>
            </View>
            <SettingsGroup compact style={s.infoCard}>
              <InfoRow icon="crop-outline" text="The image is cropped to a square preview." p={p} s={s} />
              <View style={s.divider} />
              <InfoRow icon="cloud-upload-outline" text="The server checks image uploads against its configured size limit." p={p} s={s} />
            </SettingsGroup>
          </>
        )}
      </ScrollView>

      <AppAlert visible={confirmRemove} type="warning" title="Remove profile photo?" message="Your default profile image will be shown instead. You can add a new photo anytime." sairaOnly onClose={() => setConfirmRemove(false)} buttons={[
        { text: "Keep photo", variant: "secondary" },
        { text: busy ? "Removing…" : "Remove", variant: "danger", onPress: () => void removePhoto() },
      ]} />
      <AppAlert visible={!!notice} type={notice?.type ?? "info"} title={notice?.title ?? ""} message={notice?.message} sairaOnly onClose={() => setNotice(null)} buttons={[{ text: "Done", variant: "primary" }]} />
    </SafeAreaView>
  );
}

function InfoRow({ icon, text, p, s }: { icon: React.ComponentProps<typeof Ionicons>["name"]; text: string; p: ReturnType<typeof usePalette>; s: ReturnType<typeof makeStyles> }) {
  return <View style={s.infoRow}><Ionicons name={icon} size={17} color={p.muted} /><SairaText style={s.infoText}>{text}</SairaText></View>;
}

function PhotoSkeleton({ p, s }: { p: ReturnType<typeof usePalette>; s: ReturnType<typeof makeStyles> }) {
  const bone = { baseColor: alpha(p.muted, 0.12), shimmerColor: alpha(p.card, 0.8) };
  return <>
    <SettingsGroup compact style={s.previewCard}>
      <GiftSkeletonBlock style={s.avatarSkeleton} {...bone} />
      <GiftSkeletonBlock style={s.nameSkeleton} {...bone} />
      <GiftSkeletonBlock style={s.descriptionSkeleton} {...bone} />
      <View style={s.actions}>
        <GiftSkeletonBlock style={s.buttonSkeleton} {...bone} />
        <GiftSkeletonBlock style={s.buttonSkeleton} {...bone} />
      </View>
    </SettingsGroup>
    <View style={s.sectionHeading}><GiftSkeletonBlock style={s.headingIconSkeleton} {...bone} /><GiftSkeletonBlock style={s.headingSkeleton} {...bone} /></View>
    <SettingsGroup compact style={s.infoCard}><GiftSkeletonBlock style={s.infoSkeleton} {...bone} /><GiftSkeletonBlock style={s.infoSkeleton} {...bone} /></SettingsGroup>
  </>;
}

const makeStyles = (p: ReturnType<typeof usePalette>) => StyleSheet.create({
  content: { paddingTop: 14, paddingBottom: 26, gap: 14 },
  group: { gap: 12, padding: 16 },
  previewCard: { alignItems: "center", paddingHorizontal: 18, paddingVertical: 22 },
  avatarWrap: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: RADIUS.full, marginBottom: 14, borderWidth: 3, borderColor: alpha(p.primary, 0.35), alignItems: "center", justifyContent: "center" },
  avatar: { width: AVATAR_SIZE - 6, height: AVATAR_SIZE - 6, borderRadius: RADIUS.full, backgroundColor: p.surface },
  busyOverlay: { ...StyleSheet.absoluteFill, borderRadius: RADIUS.full, backgroundColor: alpha(p.text, 0.42), alignItems: "center", justifyContent: "center" },
  cameraBadge: { position: "absolute", right: -1, bottom: 1, width: 32, height: 32, borderRadius: RADIUS.full, backgroundColor: p.primary, borderWidth: 3, borderColor: p.card, alignItems: "center", justifyContent: "center" },
  name: { color: p.text, fontSize: 19, lineHeight: 25, fontWeight: "600", textAlign: "center", maxWidth: "100%" },
  description: { color: p.muted, fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 4, marginBottom: 17 },
  actions: { width: "100%", gap: 9 },
  sectionHeading: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 3 },
  sectionIcon: { width: 30, height: 30, borderRadius: RADIUS.global, backgroundColor: alpha(p.primary, 0.1), alignItems: "center", justifyContent: "center" },
  sectionTitle: { color: p.text, fontSize: 15, lineHeight: 20, fontWeight: "600" },
  infoCard: { paddingHorizontal: 15, paddingVertical: 3 },
  infoRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 11 },
  infoText: { flex: 1, color: p.muted, fontSize: 13, lineHeight: 19 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: p.line, marginLeft: 28 },
  avatarSkeleton: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: RADIUS.full, marginBottom: 15 },
  nameSkeleton: { width: 150, height: 20, borderRadius: RADIUS.global, marginBottom: 9 },
  descriptionSkeleton: { width: "72%", height: 14, borderRadius: RADIUS.global, marginBottom: 20 },
  buttonSkeleton: { width: "100%", height: 46, borderRadius: RADIUS.global },
  headingIconSkeleton: { width: 30, height: 30, borderRadius: RADIUS.global },
  headingSkeleton: { width: 120, height: 15, borderRadius: RADIUS.global },
  infoSkeleton: { width: "100%", height: 18, borderRadius: RADIUS.global, marginVertical: 12 },
});
