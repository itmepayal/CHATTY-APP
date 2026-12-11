import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Keyboard,
  Pressable,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { Avatar, fonts, secondaryFonts, usePalette } from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import {
  ActionButton,
  Divider,
  Field,
  Page,
  Setting,
  SettingsGroup,
  SectionTitle,
} from "../../components/settings/settings";
import { alpha, makeUseStyles, useTheme } from "../../theme/theme";
import { apiErrorMessage } from "../../lib/api/auth.api";
import { userApi, UserProfile } from "../../lib/api/user.api";
import { notificationSocket } from "../../lib/realtime/notificationSocket";
import { ProfileBadgesPreview } from "../../components/badges/ProfileBadgesPreview";
import { ProfilePhotoActionSheet } from "../../components/profile/ProfilePhotoActionSheet";

/* ───────────────────────── Form helpers ───────────────────────── */

type Form = {
  fullName: string;
  username: string;
  gender: string;
  dob: string;
  phone: string;
  location: string;
  website: string;
  bio: string;
  customStatus: string;
};
type FieldKey = keyof Form;
type Errors = Partial<Record<FieldKey, string>>;

const KEYS: FieldKey[] = [
  "fullName",
  "username",
  "gender",
  "dob",
  "phone",
  "location",
  "website",
  "bio",
  "customStatus",
];

// Backend jo values accept karta hai wahi rakho (Swagger example: "Female")
// Keep option order and labels aligned with Client Web / backend enum values.
const GENDERS = ["Female", "Male", "Other", "Prefer not to say"];

const BIO_MAX = 160;
const STATUS_MAX = 120;
const AVATAR = 72;
/** Avatar ke peeche halka glow. Chahiye to true kar do. */
const SHOW_HALO = false;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const toForm = (u: UserProfile | null): Form => ({
  fullName: u?.fullName ?? "",
  username: u?.username ?? "",
  gender: u?.gender ?? "",
  dob: (u?.dob ?? "").slice(0, 10),
  phone: u?.phone ?? "",
  location: u?.location ?? "",
  website: u?.website ?? "",
  bio: u?.bio ?? "",
  customStatus: u?.customStatus ?? "",
});

/** "20261103" -> "2026-11-03" (typing ke saath auto format) */
const maskDob = (raw: string) => {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 4) return d;
  if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
};

const isValidDob = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  )
    return false;
  return y >= 1900 && dt.getTime() <= Date.now();
};

const validate = (f: Form): Errors => {
  const e: Errors = {};
  if (!f.fullName.trim()) e.fullName = "Name can't be empty";
  if (f.username.trim() && !/^[a-z0-9_.]{3,20}$/i.test(f.username.trim()))
    e.username = "3–20 letters, numbers, . or _";
  if (f.dob.trim() && !isValidDob(f.dob.trim()))
    e.dob = "Use a valid past date: YYYY-MM-DD";
  if (f.phone.trim() && !/^[+\d\s()-]{6,20}$/.test(f.phone.trim()))
    e.phone = "Enter a valid phone number";
  if (f.website.trim() && !/^https?:\/\/\S+\.\S+/i.test(f.website.trim()))
    e.website = "Start with http:// or https://";
  if (f.bio.length > BIO_MAX) e.bio = `Max ${BIO_MAX} characters`;
  if (f.customStatus.length > STATUS_MAX)
    e.customStatus = `Max ${STATUS_MAX} characters`;
  return e;
};

const joinedLabel = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `Joined ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

const getCompletion = (f: Form, p: UserProfile | null) => {
  const items = [
    { label: "Photo", ok: !!p?.avatar?.url },
    { label: "Name", ok: !!f.fullName.trim() },
    { label: "Email", ok: !!p?.email },
    { label: "Username", ok: !!f.username.trim() },
    { label: "Phone", ok: !!f.phone.trim() },
    { label: "Gender", ok: !!f.gender },
    { label: "Birthday", ok: !!f.dob.trim() },
    { label: "Location", ok: !!f.location.trim() },
    { label: "Website", ok: !!f.website.trim() },
    { label: "Bio", ok: !!f.bio.trim() },
  ];
  const done = items.filter((i) => i.ok).length;
  return {
    done,
    total: items.length,
    percent: Math.round((done / items.length) * 100),
    missing: items.filter((i) => !i.ok).map((i) => i.label),
  };
};

/* ───────────────────────── Styles ─────────────────────────
   App-style: flat list rows (label left, value right),
   chhote font sizes (Two-Factor screen jaise)
────────────────────────────────────────────────────────── */

const useStyles = makeUseStyles((t) => ({
  stack: { gap: 18, paddingBottom: 8 },
  section: { gap: 0 },
  fieldWrap: { paddingVertical: 10 },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    width: "100%",
  },

  /* Compact profile identity card */
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 14,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderColor: t.colors.hairline,
    backgroundColor: t.colors.card,
  },
  heroInfo: { flex: 1, minWidth: 0, alignItems: "flex-start" },
  avatarStage: {
    width: AVATAR + 10,
    height: AVATAR + 10,
    alignItems: "center",
    justifyContent: "center",
  },
  haloOuter: {
    position: "absolute",
    width: AVATAR + 40,
    height: AVATAR + 40,
    borderRadius: RADIUS.full,
    backgroundColor: alpha(t.colors.primary, 0.05),
  },
  haloInner: {
    position: "absolute",
    width: AVATAR + 20,
    height: AVATAR + 20,
    borderRadius: RADIUS.full,
    backgroundColor: alpha(t.colors.primary, 0.08),
  },
  avatarBox: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: RADIUS.full,
  },
  avatarImg: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: RADIUS.full,
    backgroundColor: alpha(t.colors.muted, 0.15),
  },
  avatarBusy: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: alpha(t.colors.ink, 0.35),
  },
  camera: {
    position: "absolute",
    right: -2,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: RADIUS.global,
    backgroundColor: t.colors.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: t.colors.card,
  },
  sumName: {
    fontFamily: fonts.semiBold,
    fontSize: 18,
    lineHeight: 24,
    color: t.colors.ink,
    includeFontPadding: false,
    textAlign: "left",
  },
  sumUser: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: t.colors.muted,
    includeFontPadding: false,
  },
  linkRow: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    flexWrap: "wrap",
    columnGap: 18,
    rowGap: 6,
  },
  link: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  linkText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.primary,
    includeFontPadding: false,
  },
  linkDanger: { color: t.colors.error },
  dirtyRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dirtyDot: {
    width: 6,
    height: 6,
    borderRadius: RADIUS.full,
    backgroundColor: t.colors.warning,
  },
  dirtyText: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.warning,
    includeFontPadding: false,
  },

  /* Slim completion (card nahi) */
  slim: {
    gap: 8,
    padding: 14,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderColor: t.colors.hairline,
    backgroundColor: t.colors.card,
  },
  slimHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  slimTitle: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.ink,
    includeFontPadding: false,
  },
  slimPct: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.primary,
    includeFontPadding: false,
  },
  track: {
    height: 5,
    borderRadius: RADIUS.full,
    backgroundColor: alpha(t.colors.muted, 0.16),
    overflow: "hidden",
  },
  fill: {
    height: 5,
    borderRadius: RADIUS.full,
    backgroundColor: t.colors.primary,
  },
  slimHint: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.muted,
    includeFontPadding: false,
  },

  /* Group (list) */
  group: {
    marginTop: 10,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderColor: t.colors.hairline,
    backgroundColor: t.colors.card,
    overflow: "hidden",
  },

  /* Stacked native form control */
  row: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 6,
  },
  rowFocused: { backgroundColor: alpha(t.colors.primary, 0.04) },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: t.colors.hairline,
  },
  labelCol: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minHeight: 20,
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 20,
    color: t.colors.ink,
    includeFontPadding: false,
  },
  labelFocused: { color: t.colors.primary },
  valueCol: { gap: 3 },
  control: {
    minHeight: 42,
    justifyContent: "center",
    paddingHorizontal: 11,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderColor: t.colors.hairline,
    backgroundColor: alpha(t.colors.muted, 0.045),
  },
  controlFocused: {
    borderColor: t.colors.primary,
    backgroundColor: t.colors.card,
  },
  input: {
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    lineHeight: 20,
    minHeight: 40,
    color: t.colors.ink,
    paddingVertical: 8,
    paddingHorizontal: 0,
    includeFontPadding: false,
  },
  inputRowWrap: { flexDirection: "row", alignItems: "center", gap: 8 },
  inputLocked: { color: t.colors.muted },
  hint: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.muted,
    includeFontPadding: false,
  },
  fieldError: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.error,
    includeFontPadding: false,
  },

  /* Gender segmented (row ke right me) */
  seg: {
    flexDirection: "row",
    flexWrap: "wrap",
    padding: 3,
    gap: 5,
    borderRadius: RADIUS.global,
    backgroundColor: alpha(t.colors.muted, 0.1),
  },
  segItem: {
    minWidth: 62,
    flexGrow: 1,
    height: 32,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  segItemActive: {
    backgroundColor: t.colors.primary,
  },
  segText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.muted,
    includeFontPadding: false,
  },
  segTextActive: { fontFamily: fonts.semiBold },

  /* Bio (stacked) */
  bioWrap: { paddingVertical: 10, paddingHorizontal: 0, gap: 8 },
  bioInput: {
    minHeight: 84,
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.ink,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderColor: t.colors.hairline,
    backgroundColor: alpha(t.colors.muted, 0.045),
    textAlign: "center",
    includeFontPadding: false,
  },
  bioFoot: { flexDirection: "row", alignItems: "center", gap: 10 },
  bioTrack: {
    flex: 1,
    height: 3,
    borderRadius: RADIUS.full,
    backgroundColor: alpha(t.colors.muted, 0.16),
    overflow: "hidden",
  },
  bioFill: { height: 3, borderRadius: RADIUS.full },
  bioCount: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.muted,
    includeFontPadding: false,
  },

  /* States */
  center: { alignItems: "center", paddingVertical: 56, gap: 14 },
  error: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 17,
    color: t.colors.error,
    textAlignVertical: "top",
    includeFontPadding: false,
  },
  note: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.muted,
    textAlign: "center",
    includeFontPadding: false,
  },
}));

/* ───────────────────────── Screen ───────────────────────── */

export default function Profile() {
  const router = useRouter();
  const st = useStyles();
  const { colors } = useTheme();
  const palette = usePalette();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<Form>(toForm(null));
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | undefined>();

  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [apiErr, setApiErr] = useState<string | undefined>();
  const [serverErr, setServerErr] = useState<Errors>({});

  const [sheet, setSheet] = useState(false);
  const [confirmRemovePhoto, setConfirmRemovePhoto] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarErr, setAvatarErr] = useState<string | undefined>();

  /* ── animations ── */
  const enter = useRef(new Animated.Value(0)).current;
  const prog = useRef(new Animated.Value(0)).current;

  /* ── load ── */
  const load = useCallback(async () => {
    setLoading(true);
    setLoadErr(undefined);
    try {
      const u = await userApi.getProfile();
      setProfile(u);
      setForm(toForm(u));
    } catch (e: any) {
      setLoadErr(apiErrorMessage(e, "Could not load your profile"));
    } finally {
      setLoading(false);
    }
  }, []);

  // Tabs me screen mounted rehti hai, isliye har focus par reset + reload
  useFocusEffect(
    useCallback(() => {
      setTried(false);
      setSaving(false);
      setSaved(false);
      setApiErr(undefined);
      setServerErr({});
      setAvatarErr(undefined);
      load();
    }, [load]),
  );

  /* ── derived ── */
  const errors = useMemo(() => validate(form), [form]);
  const hasErrors = Object.keys(errors).length > 0;
  const base = useMemo(() => toForm(profile), [profile]);
  const changed = KEYS.filter((k) => form[k].trim() !== base[k]);
  const dirty = changed.length > 0;

  useEffect(() => {
    const unsub = notificationSocket.subscribe({
      onUserProfileUpdated: ({ userId }) => {
        const myId = profile?.id ?? profile?._id;
        if (myId && String(myId) !== String(userId)) return;
        if (dirty || saving) return;
        void userApi
          .getProfile()
          .then((u) => {
            if (!u) return;
            setProfile(u);
            setForm(toForm(u));
          })
          .catch(() => {});
      },
    });
    return unsub;
  }, [profile?.id, profile?._id, dirty, saving]);
  const completion = useMemo(
    () => getCompletion(form, profile),
    [form, profile],
  );

  // entrance animation (content aate hi halka slide-up + fade)
  useEffect(() => {
    if (loading) {
      enter.setValue(0);
      return;
    }
    Animated.timing(enter, {
      toValue: 1,
      duration: 360,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [loading, enter]);

  // progress bar animation
  useEffect(() => {
    Animated.timing(prog, {
      toValue: completion.percent,
      duration: 600,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [completion.percent, prog]);

  const shown = (k: FieldKey) =>
    serverErr[k] ?? (tried ? errors[k] : undefined);

  const set = (k: FieldKey) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setApiErr(undefined);
    setServerErr((e) => ({ ...e, [k]: undefined }));
  };

  /* ── save: PATCH /users/profile ── */
  const submit = async () => {
    if (saving || !dirty) return;
    Keyboard.dismiss();
    setTried(true);
    setApiErr(undefined);
    if (hasErrors) return;

    const keys = changed;
    const payload: Partial<Form> = {};
    keys.forEach((k) => {
      payload[k] = form[k].trim(); // "" = field hata do
    });

    setSaving(true);
    try {
      const u = await userApi.updateProfile(payload);

      // Server se fresh data lo, taaki UI me wahi dikhe jo actually save hua
      const fresh = await userApi.getProfile().catch(() => null);
      const merged = (fresh ?? {
        ...(profile as UserProfile),
        ...payload,
        ...(u ?? {}),
      }) as UserProfile;

      setProfile(merged);
      setForm(toForm(merged));
      setSaved(true);
    } catch (e: any) {
      if (e?.response?.status === 409) {
        setServerErr((s) => ({
          ...s,
          username: apiErrorMessage(e, "Username already taken"),
        }));
      } else {
        setApiErr(apiErrorMessage(e, "Could not save changes"));
      }
    } finally {
      setSaving(false);
    }
  };

  /* ── avatar ── */
  const refreshProfile = async () => {
    const u = await userApi.getProfile();
    setProfile(u);
  };

  const pickAvatar = () => {
    setSheet(false);
    // iOS: sheet band hone ke baad picker kholo
    setTimeout(async () => {
      setAvatarErr(undefined);
      try {
        const res = await ImagePicker.launchImageLibraryAsync({
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.8,
        });
        const uri = res.assets?.[0]?.uri;
        if (res.canceled || !uri) return;

        setAvatarBusy(true);
        await userApi.uploadAvatar(uri); // PATCH /users/profile/avatar
        await refreshProfile();
      } catch (e: any) {
        setAvatarErr(apiErrorMessage(e, "Could not update photo"));
      } finally {
        setAvatarBusy(false);
      }
    }, 350);
  };

  const removeAvatar = async () => {
    setSheet(false);
    setAvatarErr(undefined);
    setAvatarBusy(true);
    try {
      await userApi.removeAvatar(); // DELETE /users/profile/avatar
      await refreshProfile();
    } catch (e: any) {
      setAvatarErr(apiErrorMessage(e, "Could not remove photo"));
    } finally {
      setAvatarBusy(false);
    }
  };

  const requestRemoveAvatar = () => {
    setSheet(false);
    setTimeout(() => setConfirmRemovePhoto(true), 300);
  };

  const requestLeave = () => {
    if (saving) return;
    if (!dirty) {
      router.back();
      return;
    }
    Alert.alert(
      "Discard unsaved changes?",
      "Your profile edits have not been saved.",
      [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: () => router.back() },
      ],
    );
  };

  const avatarUrl = profile?.avatar?.url;
  const displayName = form.fullName.trim() || profile?.fullName || "?";
  const joined = joinedLabel(profile?.createdAt);
  const missingText = completion.missing.slice(0, 4).join(", ");
  const missingMore = completion.missing.length - 4;
  const bioPct = Math.min(100, Math.round((form.bio.length / BIO_MAX) * 100));
  const bioNearLimit = form.bio.length >= BIO_MAX * 0.9;

  /* ── UI ── */
  return (
    <Page
      icon="person-outline"
      title="Edit profile"
      subtitle="How others see you"
      onBack={requestLeave}
      footer={
        <View style={st.footerRow}>
          <ActionButton
            label="Cancel"
            variant="ghost"
            flex={1}
            disabled={saving}
            onPress={requestLeave}
          />
          <ActionButton
            label={saving ? "Saving..." : "Save changes"}
            variant="primary"
            icon="checkmark"
            flex={1.4}
            loading={saving}
            disabled={loading || !!loadErr || !dirty || hasErrors}
            onPress={submit}
          />
        </View>
      }
    >
      <StatusBar style={palette.isDarkBg ? "light" : "dark"} />
      {loading ? (
        <View style={st.center}>
          <ActivityIndicator color={palette.primary} />
        </View>
      ) : loadErr ? (
        <View style={st.center}>
          <Ionicons
            name="cloud-offline-outline"
            size={32}
            color={colors.muted}
          />
          <SairaText style={st.error}>{loadErr}</SairaText>
          <ActionButton label="Try again" variant="ghost" onPress={load} />
        </View>
      ) : (
        <Animated.View
          style={[
            st.stack,
            {
              opacity: enter,
              transform: [
                {
                  translateY: enter.interpolate({
                    inputRange: [0, 1],
                    outputRange: [16, 0],
                  }),
                },
              ],
            },
          ]}
        >
          {/* Profile identity and photo actions */}
          <View style={[st.hero, { backgroundColor: palette.card }]}>
            <View style={st.avatarStage}>
              {SHOW_HALO ? (
                <>
                  <View style={st.haloOuter} />
                  <View style={st.haloInner} />
                </>
              ) : null}

              <Pressable
                onPress={() => setSheet(true)}
                disabled={avatarBusy}
                accessibilityRole="button"
                accessibilityLabel="Change profile photo"
                style={({ pressed }) => [
                  st.avatarBox,
                  pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
                ]}
              >
                {avatarUrl ? (
                  <Image source={{ uri: avatarUrl }} style={st.avatarImg} />
                ) : (
                  <Avatar
                    name={displayName}
                    tint={[alpha(palette.primary, 0.14), palette.primary]}
                    size={AVATAR}
                  />
                )}

                {avatarBusy ? (
                  <View style={st.avatarBusy}>
                    <ActivityIndicator color={palette.onPrimary} />
                  </View>
                ) : (
                  <View style={st.camera}>
                    <Ionicons
                      name="camera"
                      size={14}
                      color={palette.onPrimary}
                    />
                  </View>
                )}
              </Pressable>
            </View>

            <View style={st.heroInfo}>
              <SairaText style={st.sumName} numberOfLines={1}>
                {displayName}
              </SairaText>
              <SairaText style={st.sumUser} numberOfLines={1}>
                {profile?.username ? `@${profile.username}` : "No username yet"}
              </SairaText>
              <View style={st.linkRow}>
                <Pressable
                  onPress={() => setSheet(true)}
                  disabled={avatarBusy}
                  accessibilityRole="button"
                  style={st.link}
                >
                  <SairaText style={st.linkText}>Change photo</SairaText>
                </Pressable>
                {avatarUrl ? (
                  <Pressable
                    onPress={requestRemoveAvatar}
                    disabled={avatarBusy}
                    accessibilityRole="button"
                    accessibilityLabel="Remove photo"
                    style={st.link}
                  >
                    <SairaText style={[st.linkText, st.linkDanger]}>
                      Remove
                    </SairaText>
                  </Pressable>
                ) : null}
              </View>

              {dirty ? (
                <View style={st.dirtyRow}>
                  <View style={st.dirtyDot} />
                  <SairaText style={st.dirtyText}>Unsaved changes</SairaText>
                </View>
              ) : null}

              {avatarErr ? (
                <SairaText style={[st.error, { marginTop: 6 }]}>
                  {avatarErr}
                </SairaText>
              ) : null}
            </View>
          </View>

          {/* ── Slim completion ── */}
          <View style={st.slim}>
            <View style={st.slimHead}>
              <SairaText style={st.slimTitle}>
                {completion.percent === 100
                  ? "Profile complete"
                  : "Profile strength"}
              </SairaText>
              <SairaText style={st.slimPct}>{completion.percent}%</SairaText>
            </View>
            <View style={st.track}>
              <Animated.View
                style={[
                  st.fill,
                  {
                    width: prog.interpolate({
                      inputRange: [0, 100],
                      outputRange: ["0%", "100%"],
                    }),
                  },
                ]}
              />
            </View>
            {completion.missing.length ? (
              <SairaText style={st.slimHint}>
                Add: {missingText}
                {missingMore > 0 ? ` +${missingMore} more` : ""}
              </SairaText>
            ) : null}
          </View>

          {/* ── Basic details ── */}
          <View style={st.section}>
            <SectionTitle title="Basic details" icon="person-outline" />
            <SettingsGroup>
              <View style={st.fieldWrap}>
                <Field
                  icon="person-outline"
                  label="Full name"
                  value={form.fullName}
                  onChangeText={set("fullName")}
                  error={shown("fullName")}
                  maxLength={40}
                  editable={!saving}
                  placeholder="Your name"
                  selectionColor={palette.primary}
                  returnKeyType="next"
                />
              </View>
              <Divider />
              <View style={st.fieldWrap}>
                <Field
                  icon="at-outline"
                  label="Username"
                  value={form.username}
                  onChangeText={set("username")}
                  error={shown("username")}
                  hint="3–20 letters, numbers, . or _"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={20}
                  editable={!saving}
                  placeholder="Not added"
                  selectionColor={palette.primary}
                  returnKeyType="next"
                />
              </View>
              <Divider />
              <View style={st.fieldWrap}>
                <Field
                  icon="calendar-outline"
                  label="Birthday"
                  value={form.dob}
                  onChangeText={(value) => set("dob")(maskDob(value))}
                  error={shown("dob")}
                  hint="Format: YYYY-MM-DD"
                  keyboardType="number-pad"
                  maxLength={10}
                  editable={!saving}
                  placeholder="YYYY-MM-DD"
                  selectionColor={palette.primary}
                />
              </View>
              <Divider />
              <Setting icon="male-female-outline" label="Gender" last>
                <View style={st.seg}>
                  {GENDERS.map((g) => {
                    const active = form.gender === g;
                    return (
                      <Pressable
                        key={g}
                        disabled={saving}
                        onPress={() => set("gender")(active ? "" : g)}
                        accessibilityRole="radio"
                        accessibilityState={{
                          selected: active,
                          disabled: saving,
                        }}
                        accessibilityLabel={g}
                        style={[st.segItem, active && st.segItemActive]}
                      >
                        <SairaText
                          style={[
                            st.segText,
                            active && st.segTextActive,
                            active && { color: palette.onPrimary },
                          ]}
                        >
                          {g}
                        </SairaText>
                      </Pressable>
                    );
                  })}
                </View>
              </Setting>
            </SettingsGroup>
          </View>

          {/* ── Contact ── */}
          <View style={st.section}>
            <SectionTitle title="Contact" icon="mail-outline" />
            <SettingsGroup>
              <View style={st.fieldWrap}>
                <Field
                  icon="mail-outline"
                  label="Email address"
                  value={profile?.email ?? ""}
                  editable={false}
                  hint="Your email is verified and can't be changed here."
                  right={
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Ionicons
                        name="shield-checkmark"
                        size={16}
                        color={palette.primary}
                      />
                      <Ionicons
                        name="lock-closed-outline"
                        size={14}
                        color={palette.muted}
                      />
                    </View>
                  }
                />
              </View>
              <Divider />
              <View style={st.fieldWrap}>
                <Field
                  icon="call-outline"
                  label="Phone number"
                  value={form.phone}
                  onChangeText={set("phone")}
                  error={shown("phone")}
                  keyboardType="phone-pad"
                  editable={!saving}
                  placeholder="Not added"
                  selectionColor={palette.primary}
                />
              </View>
            </SettingsGroup>
          </View>

          {/* ── Find me online ── */}
          <View style={st.section}>
            <SectionTitle title="Find me online" icon="globe-outline" />
            <SettingsGroup>
              <View style={st.fieldWrap}>
                <Field
                  icon="location-outline"
                  label="Location"
                  value={form.location}
                  onChangeText={set("location")}
                  editable={!saving}
                  placeholder="Not added"
                  selectionColor={palette.primary}
                />
              </View>
              <Divider />
              <View style={st.fieldWrap}>
                <Field
                  icon="link-outline"
                  label="Website"
                  value={form.website}
                  onChangeText={set("website")}
                  error={shown("website")}
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!saving}
                  placeholder="https://example.com"
                  selectionColor={palette.primary}
                />
              </View>
            </SettingsGroup>
          </View>

          {/* ── About ── */}
          <View style={st.section}>
            <SectionTitle title="About" icon="document-text-outline" />
            <SettingsGroup>
              <View style={st.bioWrap}>
                <Field
                  icon="document-text-outline"
                  label="About me"
                  value={form.bio}
                  onChangeText={(value) => set("bio")(value.slice(0, BIO_MAX))}
                  multiline
                  editable={!saving}
                  selectionColor={palette.primary}
                  placeholder="A short line about you"
                  hint={`${form.bio.length}/${BIO_MAX} characters`}
                  accessibilityLabel="About me"
                />
                <View style={st.bioFoot}>
                  <View style={st.bioTrack}>
                    <View
                      style={[
                        st.bioFill,
                        {
                          width: `${bioPct}%`,
                          backgroundColor: bioNearLimit
                            ? palette.danger
                            : palette.primary,
                        },
                      ]}
                    />
                  </View>
                </View>
              </View>
            </SettingsGroup>
          </View>

          {/* ── Status (independent from About) ── */}
          <View style={st.section}>
            <SectionTitle title="Status" icon="sparkles-outline" />
            <SettingsGroup>
              <View style={st.fieldWrap}>
                <Field
                  icon="sparkles-outline"
                  label="Custom status"
                  value={form.customStatus}
                  onChangeText={(value) =>
                    set("customStatus")(value.slice(0, STATUS_MAX))
                  }
                  error={shown("customStatus")}
                  maxLength={STATUS_MAX}
                  editable={!saving}
                  selectionColor={palette.primary}
                  placeholder="e.g. Available, In a meeting"
                  hint={`${form.customStatus.length}/${STATUS_MAX} characters`}
                  accessibilityLabel="Custom status"
                />
              </View>
            </SettingsGroup>
          </View>

          {apiErr ? <SairaText style={st.error}>{apiErr}</SairaText> : null}

          <SairaText style={st.note}>
            {joined ? `${joined} · ` : ""}
            Clear an optional field and save to remove it.
          </SairaText>
          <ProfileBadgesPreview />
        </Animated.View>
      )}

      {/* Photo actions */}
      <ProfilePhotoActionSheet
        visible={sheet}
        onClose={() => setSheet(false)}
        name={displayName}
        hasPhoto={!!avatarUrl}
        busy={avatarBusy}
        onChoosePhoto={pickAvatar}
        onRemovePhoto={requestRemoveAvatar}
      />

      <AppAlert
        visible={confirmRemovePhoto}
        type="warning"
        title="Remove your profile photo?"
        message="Your photo will be replaced with the default avatar. You can upload a new one anytime."
        buttons={[
          {
            text: "Cancel",
            variant: "secondary",
            onPress: () => setConfirmRemovePhoto(false),
          },
          {
            text: "Remove photo",
            variant: "primary",
            onPress: () => void removeAvatar(),
          },
        ]}
        onClose={() => setConfirmRemovePhoto(false)}
      />

      {/* Saved */}
      <AppAlert
        visible={saved}
        type="success"
        title="Profile updated"
        message="Your changes have been saved."
        dismissible={false}
        buttons={[
          {
            text: "Done",
            variant: "primary",
            onPress: () => {
              setSaved(false);
              router.navigate("/settings" as never);
            },
          },
        ]}
        onClose={() => setSaved(false)}
      />
    </Page>
  );
}
