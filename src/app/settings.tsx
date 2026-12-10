import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  DimensionValue,
  Easing,
  Image,
  Pressable,
  ScrollView,
  StyleProp,
  Switch,
  TextStyle,
  View,
  ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import {
  Avatar,
  EmptyState,
  IconName,
  fonts,
  listContentStyle,
  space,
  usePalette,
  secondaryFonts,
} from "../components/ui";
import { alpha, makeUseStyles, useTheme } from "../theme/theme";
import { SettingsHeader } from "../components/settings/SettingHeader";
import { useNotificationUnreadCount } from "../lib/notifications/notificationStore";
import { privacyStore, usePrivacyStore } from "../lib/privacy/privacyStore";
import {
  twoFactorStore,
  useTwoFactorState,
} from "../lib/security/twoFactorStore";
import { userApi, UserProfile } from "../lib/api/user.api";
import { notificationSocket } from "../lib/realtime/notificationSocket";

/* ───────────────────────── Data ───────────────────────── */

type Group = "Account" | "Personalization" | "Messaging" | "Support" | "Tools";

type SettingItem = {
  id: string;
  label: string;
  sub: string;
  value?: string;
  valueLoading?: boolean;
  badge?: number;
  group: Group;
  icon: IconName;
  route?: string;
  toggle?: boolean;
  keywords: string;
};

let cachedProfile: UserProfile | null = null;
twoFactorStore.onProfileSyncNeeded(() => {
  cachedProfile = null;
});

const ITEMS: SettingItem[] = [
  {
    id: "account",
    label: "Account & Security",
    sub: "Password, two-factor, devices",
    group: "Account",
    icon: "shield-checkmark-outline",
    route: "/settings/security",
    keywords:
      "password passkey 2fa two factor login trusted devices sessions delete",
  },
  {
    id: "privacy",
    label: "Privacy",
    sub: "Last seen, profile photo, blocked",
    group: "Account",
    icon: "lock-closed-outline",
    route: "/settings/privacy",
    keywords: "last seen online profile photo block",
  },
  {
    id: "badges",
    label: "Badges & achievements",
    sub: "Your collection, progress and featured badge",
    group: "Tools",
    icon: "ribbon-outline",
    route: "/badges",
    keywords: "badges achievements awards collection medals progress",
  },
  {
    id: "notifications",
    label: "Notifications & sounds",
    sub: "Messages, groups, calls",
    group: "Personalization",
    icon: "notifications-outline",
    route: "/settings/notifications-settings",
    badge: 0,
    keywords: "alerts sound mute quiet hours do not disturb mention",
  },
  {
    id: "appearance",
    label: "Appearance & themes",
    sub: "Theme, text size, bubble style",
    value: "Light",
    group: "Personalization",
    icon: "color-palette-outline",
    route: "/settings/appearance",
    keywords: "theme dark mode light font size bubble spacing",
  },
  {
    id: "chat",
    label: "Chat preferences",
    sub: "Downloads, disappearing messages and composer",
    group: "Messaging",
    icon: "chatbubble-ellipses-outline",
    route: "/settings/chat-settings",
    keywords: "disappearing messages archived link preview enter download",
  },
  {
    id: "ai",
    label: "AI & tools",
    sub: "Composer assistant, writing preferences and accessibility",
    group: "Tools",
    icon: "sparkles-outline",
    route: "/settings/ai-tools",
    keywords: "ai assistant writer rewrite grammar tone accessibility motion",
  },
  {
    id: "receipts",
    label: "Read receipts",
    sub: "Let others see when you have read their messages",
    group: "Messaging",
    icon: "checkmark-done-outline",
    toggle: true,
    keywords: "read receipts seen blue ticks privacy",
  },
  {
    id: "typing",
    label: "Typing indicators",
    sub: "Show when you are actively typing in a chat",
    group: "Messaging",
    icon: "ellipsis-horizontal-circle-outline",
    toggle: true,
    keywords: "typing indicators privacy status",
  },
  {
    id: "scheduled",
    label: "Scheduled messages",
    sub: "Manage upcoming auto-send messages",
    group: "Messaging",
    icon: "calendar-outline",
    route: "/scheduled",
    keywords: "scheduled messages queue timer reminder send later",
  },
  {
    id: "saved",
    label: "Saved messages",
    sub: "Notes, bookmarks, folders and tags",
    group: "Messaging",
    icon: "bookmark-outline",
    route: "/saved",
    keywords: "saved messages vault notes bookmarks folders tags",
  },
  {
    id: "gifts",
    label: "Gift Store",
    sub: "Browse gifts, categories and favorites",
    group: "Tools",
    icon: "gift-outline",
    route: "/gifts",
    keywords: "gift store gifts favorites categories marketplace",
  },
  {
    id: "store",
    label: "Sticker Store",
    sub: "Discover, download and manage sticker packs",
    group: "Tools",
    icon: "storefront-outline",
    route: "/stickers",
    keywords:
      "store stickers sticker marketplace packs emoji animated custom trending favorites",
  },
  {
    id: "wallet",
    label: "Wallets",
    sub: "Coins balance, daily bonus and transactions",
    group: "Tools",
    icon: "wallet-outline",
    route: "/wallet",
    keywords: "wallet wallets coins balance transactions daily bonus history",
  },
  {
    id: "help",
    label: "Help & support",
    sub: "FAQ, contact us, report a problem",
    group: "Support",
    icon: "help-circle-outline",
    route: "/settings/help",
    keywords: "faq contact feedback report bug about version",
  },
];

const GROUPS: Group[] = [
  "Account",
  "Personalization",
  "Messaging",
  "Tools",
  "Support",
];

const prettyName = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);

/* ───────────────────────── Styles ───────────────────────── */

const ICON_BOX = 38;
const ROW_PAD = 14;
const DIVIDER_INSET = ROW_PAD + ICON_BOX + 12;
const PROFILE_AVATAR = 52;

const useStyles = makeUseStyles((t) => ({
  /* Profile */
  profile: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: space.screen,
    marginTop: 16,
    padding: 14,
    borderRadius: RADIUS.global,
    backgroundColor: t.colors.card,
    borderWidth: 1,
    borderColor: t.colors.hairline,
  },
  profilePressed: { backgroundColor: alpha(t.colors.primary, 0.05) },
  profileBody: { flex: 1, minWidth: 0, marginLeft: 14 },
  profileName: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    lineHeight: 21,
    color: t.colors.ink,
    includeFontPadding: false,
  },
  profileUser: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 17,
    color: t.colors.primary,
    includeFontPadding: false,
  },
  profileEmail: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 17,
    color: t.colors.muted,
    includeFontPadding: false,
  },
  avatarWrap: { width: PROFILE_AVATAR, height: PROFILE_AVATAR },
  avatarImg: {
    width: PROFILE_AVATAR,
    height: PROFILE_AVATAR,
    borderRadius: RADIUS.full,
    backgroundColor: alpha(t.colors.muted, 0.15),
  },
  /* Skeleton (profile card jitni hi height, taaki layout jump na ho) */
  skelLines: { gap: 4 },
  skelChevron: { marginLeft: 8 },

  /* Section */
  sectionLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: t.colors.muted,
    marginTop: 24,
    marginBottom: 8,
    paddingHorizontal: space.screen + 6,
    includeFontPadding: false,
  },
  card: {
    marginHorizontal: space.screen,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    borderColor: t.colors.hairline,
    backgroundColor: t.colors.card,
    overflow: "hidden",
  },

  /* Row */
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 64,
    paddingVertical: 11,
    paddingHorizontal: ROW_PAD,
  },
  rowPressed: { backgroundColor: alpha(t.colors.primary, 0.05) },
  rowDivider: {
    position: "absolute",
    left: DIVIDER_INSET,
    right: ROW_PAD,
    bottom: 0,
    height: 1,
    backgroundColor: t.colors.hairline,
  },
  iconBox: {
    width: ICON_BOX,
    height: ICON_BOX,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: { flex: 1, minWidth: 0, marginLeft: 12 },
  rowTitle: {
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 19,
    color: t.colors.ink,
    includeFontPadding: false,
  },
  rowSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.muted,
    includeFontPadding: false,
  },
  rowRight: { flexDirection: "row", alignItems: "center", marginLeft: 8 },
  rowValue: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.muted,
    marginRight: 4,
    includeFontPadding: false,
  },

  /* Logout + footer */
  logoutCard: { marginTop: 28 },
  logoutRow: {
    flexDirection: "row",
    alignItems: "center",
    height: 56,
    paddingHorizontal: ROW_PAD,
  },
  logoutPressed: { backgroundColor: alpha(t.colors.error, 0.06) },
  logoutIcon: {
    width: ICON_BOX,
    height: ICON_BOX,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: alpha(t.colors.error, 0.1),
  },
  logoutText: {
    flex: 1,
    marginLeft: 12,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 19,
    color: t.colors.error,
    includeFontPadding: false,
  },
  version: {
    fontFamily: secondaryFonts.regular,
    fontSize: 11,
    lineHeight: 15,
    color: t.colors.muted,
    textAlign: "center",
    marginTop: 18,
    marginBottom: 8,
    includeFontPadding: false,
  },
}));

/* ───────────────────────── Skeleton ───────────────────────── */

/** Ek soft pulse (opacity) wala bone. Sab bones same timing par chalte hain. */
function Bone({
  width,
  height,
  radius = 6,
  style,
}: {
  width: DimensionValue;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const [pulse] = useState(() => new Animated.Value(0));
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);

  const opacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.55, 1],
  });

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: alpha(colors.muted, 0.18),
          opacity: reduceMotion ? 0.75 : opacity,
        },
        style,
      ]}
    />
  );
}

function ProfileSkeleton() {
  const st = useStyles();

  return (
    <View
      style={st.profile}
      accessible
      accessibilityLabel="Loading profile"
      accessibilityState={{ busy: true }}
    >
      <Bone
        width={PROFILE_AVATAR}
        height={PROFILE_AVATAR}
        radius={PROFILE_AVATAR / 2}
      />
      <View style={[st.profileBody, st.skelLines]}>
        {/* name (lineHeight 21) */}
        <Bone
          width="55%"
          height={15}
          radius={7}
          style={{ marginVertical: 3 }}
        />
        {/* username (lineHeight 17) */}
        <Bone
          width="32%"
          height={11}
          radius={6}
          style={{ marginVertical: 3 }}
        />
        {/* email (lineHeight 17) */}
        <Bone
          width="72%"
          height={11}
          radius={6}
          style={{ marginVertical: 3 }}
        />
      </View>
      <Bone width={18} height={18} radius={9} style={st.skelChevron} />
    </View>
  );
}

/* ───────────────────────── Pieces ───────────────────────── */

function ProfileCard({
  profile,
  loadError,
  onPress,
  onRetry,
}: {
  profile: UserProfile | null;
  loadError: boolean;
  onPress: () => void;
  onRetry: () => void;
}) {
  const st = useStyles();
  const p = usePalette();

  const name = profile?.fullName?.trim() || "Your profile";
  const username = profile?.username?.trim();
  const email =
    loadError && !profile
      ? "Profile could not load · Retry"
      : profile?.email?.trim() || "Email not added";
  const avatarUrl = profile?.avatar?.url;
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  return (
    <Pressable
      onPress={loadError && !profile ? onRetry : onPress}
      accessibilityRole="button"
      accessibilityLabel={
        loadError && !profile
          ? "Profile could not load. Retry loading profile"
          : `${name}. ${email}. Edit profile`
      }
      style={({ pressed }) => [st.profile, pressed && st.profilePressed]}
    >
      {avatarUrl && failedAvatarUrl !== avatarUrl ? (
        <View style={st.avatarWrap}>
          <Image
            source={{ uri: avatarUrl }}
            style={st.avatarImg}
            onError={() => setFailedAvatarUrl(avatarUrl)}
            accessibilityLabel={`${name} profile photo`}
          />
        </View>
      ) : (
        <Avatar
          name={name}
          tint={[alpha(p.primary, 0.15), p.primary]}
          size={PROFILE_AVATAR}
        />
      )}

      <View style={st.profileBody}>
        <SairaText style={st.profileName} numberOfLines={1}>
          {name}
        </SairaText>
        <SairaText style={st.profileUser} numberOfLines={1}>
          {username ? `@${username}` : "Username not set"}
        </SairaText>
        <SairaText style={st.profileEmail} numberOfLines={1}>
          {email}
        </SairaText>
      </View>
      {loadError && !profile ? (
        <Ionicons name="refresh-outline" size={18} color={p.primary} />
      ) : (
        <Ionicons name="chevron-forward" size={18} color={p.muted} />
      )}
    </Pressable>
  );
}

type RowProps = {
  item: SettingItem;
  last: boolean;
  on: boolean;
  query: string;
  onOpen: (path: string) => void;
  onToggle: (id: string, v: boolean) => void;
};

function HighlightedText({
  text,
  query,
  style,
  numberOfLines = 1,
}: {
  text: string;
  query: string;
  style: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  const p = usePalette();
  const { colors } = useTheme();
  const needle = query.trim();
  const index = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (index < 0)
    return (
      <SairaText style={style} numberOfLines={numberOfLines}>
        {text}
      </SairaText>
    );
  return (
    <SairaText style={style} numberOfLines={numberOfLines}>
      {text.slice(0, index)}
      <SairaText
        style={{
          color: p.primary,
          backgroundColor: alpha(colors.primary, 0.14),
          fontFamily: fonts.semiBold,
        }}
      >
        {text.slice(index, index + needle.length)}
      </SairaText>
      {text.slice(index + needle.length)}
    </SairaText>
  );
}

function SettingRow({ item, last, on, query, onOpen, onToggle }: RowProps) {
  const st = useStyles();
  const p = usePalette();
  const { colors } = useTheme();

  const left = (
    <>
      <View
        style={[st.iconBox, { backgroundColor: alpha(colors.primary, 0.12) }]}
      >
        <Ionicons name={item.icon} size={18} color={colors.primary} />
      </View>
      <View style={st.rowBody}>
        <HighlightedText text={item.label} query={query} style={st.rowTitle} />
        <HighlightedText text={item.sub} query={query} style={st.rowSub} />
      </View>
    </>
  );

  if (item.toggle) {
    return (
      <View style={st.row}>
        <Pressable
          onPress={() => onToggle(item.id, !on)}
          accessibilityRole="button"
          accessibilityLabel={`${item.label}. ${item.sub}`}
          style={({ pressed }) => [
            {
              flex: 1,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
            },
            pressed && st.rowPressed,
          ]}
        >
          {left}
        </Pressable>
        <Switch
          value={on}
          onValueChange={(v) => onToggle(item.id, v)}
          accessibilityRole="switch"
          accessibilityLabel={item.label}
          accessibilityState={{ checked: on }}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.white}
        />
        {!last && <View style={st.rowDivider} />}
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => item.route && onOpen(item.route)}
      accessibilityRole="button"
      accessibilityHint="Opens this setting"
      accessibilityLabel={`${item.label}. ${item.sub}${
        item.value ? `. ${item.value}` : ""
      }`}
      style={({ pressed }) => [st.row, pressed && st.rowPressed]}
    >
      {left}
      <View style={st.rowRight}>
        {item.badge ? (
          <View
            style={{
              minWidth: 20,
              height: 20,
              borderRadius: RADIUS.global,
              paddingHorizontal: 6,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: alpha(colors.primary, 0.12),
              marginRight: 6,
            }}
          >
            <SairaText
              style={{
                color: colors.primary,
                fontFamily: fonts.semiBold,
                fontSize: 10,
              }}
            >
              {item.badge > 99 ? "99+" : item.badge}
            </SairaText>
          </View>
        ) : item.valueLoading ? (
          <Bone width={42} height={12} radius={6} style={{ marginRight: 8 }} />
        ) : item.value ? (
          <SairaText style={st.rowValue}>{item.value}</SairaText>
        ) : null}
        <Ionicons name="chevron-forward" size={16} color={p.muted} />
      </View>
      {!last && <View style={st.rowDivider} />}
    </Pressable>
  );
}

/* ───────────────────────── Screen ───────────────────────── */

export default function Settings() {
  const router = useRouter();
  const p = usePalette();
  const st = useStyles();
  const { name: themeName } = useTheme();
  const unreadNotifications = useNotificationUnreadCount();
  const { privacy: privacyState } = usePrivacyStore();
  const tfState = useTwoFactorState();

  const lastNavRef = useRef<{ path: string; at: number } | null>(null);
  const go = useCallback(
    (path: string) => {
      const now = Date.now();
      if (
        lastNavRef.current &&
        lastNavRef.current.path === path &&
        now - lastNavRef.current.at < 450
      ) {
        return;
      }
      lastNavRef.current = { path, at: now };
      router.push(path as never);
    },
    [router],
  );
  const openLogout = useCallback(() => go("/settings/logout"), [go]);

  const [query, setQuery] = useState("");

  /* ── user profile (asli data) ── */
  const [profile, setProfile] = useState<UserProfile | null>(cachedProfile);
  // Skeleton sirf tab jab cache bhi khali ho (pehli baar)
  const [profileLoading, setProfileLoading] = useState(!cachedProfile);
  const [profileError, setProfileError] = useState(false);

  const retryProfile = useCallback(async () => {
    setProfileLoading(true);
    setProfileError(false);
    try {
      const user = await userApi.getProfile();
      if (!user) throw new Error("Profile unavailable");
      cachedProfile = user;
      setProfile(user);
    } catch {
      setProfileError(true);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  // Tabs me screen mounted rehti hai, isliye har focus par naya data lo
  // (Edit profile se wapas aate hi naam/photo update dikhe)
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void twoFactorStore.refreshStatus();
      void privacyStore.fetchPrivacy({ refresh: false });
      (async () => {
        try {
          const u = await userApi.getProfile();
          if (u) {
            cachedProfile = u;
            if (alive) {
              setProfile(u);
              setProfileError(false);
            }
          } else if (alive) {
            setProfileError(true);
          }
        } catch {
          if (alive) setProfileError(true);
        } finally {
          if (alive) setProfileLoading(false);
        }
      })();
      const unsubscribeProfile = notificationSocket.subscribe({
        onUserProfileUpdated: () => {
          cachedProfile = null;
          void userApi
            .getProfile()
            .then((u) => {
              if (!u) return;
              cachedProfile = u;
              if (alive) {
                setProfile(u);
                setProfileError(false);
              }
            })
            .catch(() => {});
        },
      });
      return () => {
        alive = false;
        unsubscribeProfile();
      };
    }, []),
  );

  const q = query.trim().toLowerCase();
  const setFlag = useCallback((id: string, v: boolean) => {
    if (id === "receipts") {
      void privacyStore.setPrivacy("readReceipts", v);
      return;
    }
    if (id === "typing") {
      void privacyStore.setPrivacy("typingIndicator", v);
    }
  }, []);

  const items = useMemo<SettingItem[]>(
    () =>
      ITEMS.map((i) => {
        if (i.id === "notifications")
          return { ...i, badge: unreadNotifications };
        if (i.id === "appearance")
          return { ...i, value: prettyName(themeName) };
        if (i.id === "account") {
          // Profile aane tak 2FA badge ki jagah skeleton
          if (profileLoading && !profile && tfState.twoFactorEnabled === null) {
            return { ...i, valueLoading: true };
          }
          const tf = tfState.twoFactorEnabled ?? profile?.twoFactorEnabled;
          return {
            ...i,
            value:
              tf === true ? "2FA on" : tf === false ? "2FA off" : undefined,
          };
        }
        return i;
      }),
    [
      themeName,
      profile,
      profileLoading,
      tfState.twoFactorEnabled,
      unreadNotifications,
    ],
  );

  const sections = useMemo(() => {
    const filtered = items.filter((i) => {
      if (!q) return true;
      return (
        i.label.toLowerCase().includes(q) ||
        i.sub.toLowerCase().includes(q) ||
        i.keywords.includes(q)
      );
    });

    return GROUPS.map((g) => ({
      title: g,
      data: filtered.filter((i) => i.group === g),
    })).filter((s) => s.data.length > 0);
  }, [items, q]);

  const showSkeleton = profileLoading && !profile;

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />

      <SettingsHeader
        title="Settings"
        subtitle="Manage your account and preferences."
        query={query}
        onChangeQuery={setQuery}
        onBell={() => go("/notifications")}
        bellDot={unreadNotifications > 0}
        bellCount={unreadNotifications}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={listContentStyle}
      >
        {showSkeleton ? (
          <ProfileSkeleton />
        ) : (
          <ProfileCard
            profile={profile}
            loadError={profileError}
            onPress={() => go("/settings/profile")}
            onRetry={() => void retryProfile()}
          />
        )}

        {sections.length === 0 ? (
          <EmptyState
            icon={q ? "search" : "settings-outline"}
            title={q ? `No results for “${query.trim()}”` : "Nothing here"}
            subtitle={
              q
                ? "Check the spelling or try a different word."
                : "No settings in this section yet."
            }
          />
        ) : (
          sections.map((sec) => (
            <View key={sec.title}>
              <SairaText style={st.sectionLabel}>{sec.title}</SairaText>
              <View style={st.card}>
                {sec.data.map((item, i) => (
                  <SettingRow
                    key={item.id}
                    item={item}
                    last={i === sec.data.length - 1}
                    query={query}
                    on={
                      item.id === "receipts"
                        ? privacyState.readReceipts
                        : item.id === "typing"
                          ? privacyState.typingIndicator
                          : false
                    }
                    onOpen={go}
                    onToggle={setFlag}
                  />
                ))}
              </View>
            </View>
          ))
        )}

        <View style={[st.card, st.logoutCard]}>
          <Pressable
            onPress={openLogout}
            accessibilityRole="button"
            accessibilityLabel="Log out"
            style={({ pressed }) => [st.logoutRow, pressed && st.logoutPressed]}
          >
            <View style={st.logoutIcon}>
              <Ionicons name="log-out-outline" size={18} color={p.danger} />
            </View>
            <SairaText style={st.logoutText}>Log out</SairaText>
            <Ionicons name="chevron-forward" size={16} color={p.danger} />
          </Pressable>
        </View>

        <SairaText style={st.version}>Chatty v1.0.0</SairaText>
      </ScrollView>
    </View>
  );
}
