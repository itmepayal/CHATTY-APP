import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Keyboard,
  LayoutChangeEvent,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import { Tabs, useRouter, useSegments } from "expo-router";
import * as Linking from "expo-linking";
import * as SplashScreen from "expo-splash-screen";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useFonts,
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
} from "@expo-google-fonts/poppins";
import { ThemeProvider, makeUseStyles, useTheme } from "../theme/theme";
import { usePalette } from "../components/ui";
import { authApi } from "../lib/api/auth.api";
import { setUnauthorizedHandler } from "../lib/api/client";
import { extractResetTokenFromDeepLink } from "../lib/navigation/deepLinks";
import { notificationStore } from "../lib/notifications/notificationStore";
import { notificationSettingsStore } from "../lib/notifications/notificationSettingsStore";
import { privacyStore } from "../lib/privacy/privacyStore";
import { resetAppLock } from "../hooks/useAppLock";
import { AppLockScreen } from "../components/security/AppLockScreen";
import { twoFactorStore } from "../lib/security/twoFactorStore";
import { authState } from "../lib/storage/authState";

SplashScreen.preventAutoHideAsync();

type IconName = keyof typeof Ionicons.glyphMap;

type TabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>["tabBar"]>
>[0];

const TAB_ICONS: Record<
  string,
  { on: IconName; off: IconName; title: string }
> = {
  chats: { on: "chatbubble", off: "chatbubble-outline", title: "Chats" },
  calls: { on: "call", off: "call-outline", title: "Calls" },
  groups: { on: "people", off: "people-outline", title: "Groups" },
  settings: { on: "settings", off: "settings-outline", title: "Settings" },
};

const BAR_PAD = 8;
const BAR_HEIGHT = 68;

const PUBLIC_PATHS = [
  "",
  "index",
  "settings/two-factor-login",
  "settings/admin-mfa-enroll",
];

const ALLOW_WHEN_AUTHED_PUBLIC_PATHS = [
  "settings/two-factor-login",
  "settings/admin-mfa-enroll",
  "auth/new-password",
  "auth/open-app/reset-password/[token]",
];

function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const segments = useSegments();
  const p = usePalette();
  const [authed, setAuthed] = useState<boolean | null>(authState.get());
  const handledUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    authApi.check().then((ok) => {
      if (alive) setAuthed(ok);
    });
    const unsub = authState.subscribe((v) => setAuthed(v));
    setUnauthorizedHandler(() => router.replace("/auth/login" as never));

    const handleIncomingUrl = (url: string | null) => {
      if (!url || handledUrlRef.current === url) return;
      const resetToken = extractResetTokenFromDeepLink(url);
      if (resetToken) {
        handledUrlRef.current = url;
        router.replace({
          pathname: "/auth/new-password",
          params: { token: resetToken },
        } as never);
      }
    };

    Linking.getInitialURL()
      .then((initialUrl) => {
        if (alive) handleIncomingUrl(initialUrl);
      })
      .catch(() => {});

    const linkSub = Linking.addEventListener("url", (event) => {
      handleIncomingUrl(event.url);
    });

    return () => {
      alive = false;
      unsub();
      linkSub.remove();
    };
  }, [router]);

  const path = (segments as string[]).join("/");
  const isPublic = segments[0] === "auth" || PUBLIC_PATHS.includes(path);

  useEffect(() => {
    if (authed === true) {
      notificationStore.startRealtime();
      notificationSettingsStore.startRealtime();
      privacyStore.startRealtime();
      void privacyStore.fetchPrivacy({ refresh: false });
    } else if (authed === false) {
      notificationStore.reset();
      notificationSettingsStore.reset({ clearStorage: true });
      privacyStore.reset({ clearStorage: true });
      void resetAppLock({ clearStorage: true });
      twoFactorStore.reset();
    }
  }, [authed]);

  useEffect(() => {
    if (authed === null) return;

    if (!authed && !isPublic) {
      router.replace("/auth/login" as never);
      return;
    }

    if (authed && isPublic && !ALLOW_WHEN_AUTHED_PUBLIC_PATHS.includes(path)) {
      router.replace("/chats" as never);
    }
  }, [authed, isPublic, path, router]);

  const blocked = authed === null || (!authed && !isPublic);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {blocked && (
        <View
          pointerEvents="auto"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: p.bg,
          }}
        />
      )}
      {authed === true ? <AppLockScreen /> : null}
    </View>
  );
}

const useStyles = makeUseStyles((t) => ({
  wrap: {
    alignItems: "center",
    paddingHorizontal: t.spacing.sm + 2,
    paddingTop: 6,
    backgroundColor: "transparent",
  },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    maxWidth: 380,
    height: BAR_HEIGHT,
    paddingHorizontal: BAR_PAD,
    borderRadius: 26,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
    elevation: 12,
    shadowColor: t.colors.primary,
    shadowOpacity: 0.14,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
  },
  indicator: {
    position: "absolute",
    left: BAR_PAD + 4,
    top: 8,
    height: BAR_HEIGHT - 16,
    borderRadius: 20,
    backgroundColor: t.colors.primaryLight,
    alignItems: "center",
  },
  indicatorBar: {
    width: 18,
    height: 3.5,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
    backgroundColor: t.colors.primary,
  },
  tab: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  tabInner: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 3,
  },
  label: {
    marginTop: 3,
    fontSize: 10.5,
    lineHeight: 14,
    fontFamily: t.fonts.medium,
    color: t.colors.mutedText,
    includeFontPadding: false,
  },
  labelActive: {
    fontFamily: t.fonts.semiBold,
    color: t.colors.primary,
  },
  badge: {
    position: "absolute",
    top: -6,
    right: -11,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: t.colors.error,
    borderWidth: 1.5,
    borderColor: t.colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: t.colors.white,
    fontSize: 9.5,
    fontFamily: t.fonts.semiBold,
    includeFontPadding: false,
  },
}));

function TabItem({
  routeName,
  focused,
  badge,
  onPress,
  onLongPress,
}: {
  routeName: string;
  focused: boolean;
  badge?: number | string;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const cfg = TAB_ICONS[routeName];
  const lift = useRef(new Animated.Value(focused ? 1 : 0)).current;
  const press = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.spring(lift, {
      toValue: focused ? 1 : 0,
      useNativeDriver: true,
      friction: 6,
      tension: 140,
    }).start();
  }, [focused, lift]);

  const pressTo = (v: number) =>
    Animated.spring(press, {
      toValue: v,
      useNativeDriver: true,
      friction: 7,
      tension: 200,
    }).start();

  const iconScale = lift.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.12],
  });
  const iconLift = lift.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -1],
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={focused ? { selected: true } : {}}
      accessibilityLabel={cfg?.title ?? routeName}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => pressTo(0.9)}
      onPressOut={() => pressTo(1)}
      style={styles.tab}
    >
      <Animated.View
        style={[styles.tabInner, { transform: [{ scale: press }] }]}
      >
        <Animated.View
          style={{
            transform: [{ scale: iconScale }, { translateY: iconLift }],
          }}
        >
          <Ionicons
            name={(focused ? cfg?.on : cfg?.off) ?? "ellipse"}
            size={22}
            color={focused ? colors.primary : colors.mutedText}
          />
          {badge != null && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge}</Text>
            </View>
          )}
        </Animated.View>

        <Text
          numberOfLines={1}
          style={[styles.label, focused && styles.labelActive]}
        >
          {cfg?.title ?? routeName}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function FloatingTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
}: TabBarProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [barW, setBarW] = useState(0);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const x = useRef(new Animated.Value(0)).current;

  const visibleRoutes = state.routes.filter((r) => !!TAB_ICONS[r.name]);
  const activeKey = state.routes[state.index]?.key;
  const activeIndex = visibleRoutes.findIndex((r) => r.key === activeKey);

  const count = visibleRoutes.length;
  const tabW = barW > 0 && count > 0 ? (barW - BAR_PAD * 2) / count : 0;

  useEffect(() => {
    if (!tabW || activeIndex < 0) return;
    Animated.spring(x, {
      toValue: activeIndex * tabW,
      useNativeDriver: true,
      friction: 9,
      tension: 120,
    }).start();
  }, [activeIndex, tabW, x]);

  useEffect(() => {
    const showEvt =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const a = Keyboard.addListener(showEvt, () => setKeyboardOpen(true));
    const b = Keyboard.addListener(hideEvt, () => setKeyboardOpen(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  if (keyboardOpen || activeIndex < 0) return null;

  const onLayout = (e: LayoutChangeEvent) =>
    setBarW(e.nativeEvent.layout.width);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) }]}
    >
      <View style={styles.bar} onLayout={onLayout}>
        {tabW > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.indicator,
              { width: tabW - 8, transform: [{ translateX: x }] },
            ]}
          >
            <View style={styles.indicatorBar} />
          </Animated.View>
        )}

        {visibleRoutes.map((route, index) => {
          const focused = activeIndex === index;
          const { options } = descriptors[route.key];

          const onPress = () => {
            const event = emitter.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          const onLongPress = () => {
            emitter.emit({ type: "tabLongPress", target: route.key });
          };

          return (
            <TabItem
              key={route.key}
              routeName={route.name}
              focused={focused}
              badge={options.tabBarBadge}
              onPress={onPress}
              onLongPress={onLongPress}
            />
          );
        })}
      </View>
    </View>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <ThemeProvider>
      <AuthGate>
        <Tabs
          tabBar={(props) => <FloatingTabBar {...props} />}
          backBehavior="history"
          screenOptions={{ headerShown: false }}
        >
          {/* Main tabs */}
          <Tabs.Screen
            name="chats"
            options={{ title: "Chats", tabBarBadge: 3 }}
          />
          <Tabs.Screen name="calls" options={{ title: "Calls" }} />
          <Tabs.Screen name="groups" options={{ title: "Groups" }} />
          <Tabs.Screen name="settings" options={{ title: "Settings" }} />

          {/* Settings sub-screens */}
          <Tabs.Screen
            name="settings/security"
            options={{ title: "Security" }}
          />
          <Tabs.Screen name="settings/privacy" options={{ title: "Privacy" }} />
          <Tabs.Screen
            name="settings/app-lock"
            options={{ title: "AppLock" }}
          />
          <Tabs.Screen
            name="settings/appearance"
            options={{ title: "Appearance" }}
          />
          <Tabs.Screen
            name="settings/chat-settings"
            options={{ title: "ChatSettings" }}
          />
          <Tabs.Screen
            name="settings/notifications-settings"
            options={{ title: "Notifications" }}
          />
          <Tabs.Screen name="settings/profile" options={{ title: "Profile" }} />
          <Tabs.Screen
            name="settings/sessions"
            options={{ title: "Sessions" }}
          />
          <Tabs.Screen
            name="settings/change-password"
            options={{ title: "ChangePassword" }}
          />
          <Tabs.Screen
            name="settings/recovery-codes"
            options={{ title: "RecoveryCodes" }}
          />
          <Tabs.Screen
            name="settings/two-factor-setup"
            options={{ title: "TwoFactorSetup" }}
          />
          <Tabs.Screen
            name="settings/two-factor-disable"
            options={{ title: "TwoFactorDisable" }}
          />
          <Tabs.Screen
            name="settings/two-factor-login"
            options={{ title: "TwoFactorLogin" }}
          />
          <Tabs.Screen
            name="settings/admin-mfa-enroll"
            options={{ title: "AdminMfaEnroll" }}
          />
          <Tabs.Screen
            name="settings/delete-account"
            options={{ title: "DeleteAccount" }}
          />
          <Tabs.Screen name="settings/logout" options={{ title: "Logout" }} />
          <Tabs.Screen
            name="settings/help"
            options={{ title: "HelpSupport" }}
          />

          {/* Auth */}
          <Tabs.Screen name="auth/login" options={{ title: "Login" }} />
          <Tabs.Screen name="auth/register" options={{ title: "Register" }} />
          <Tabs.Screen
            name="auth/reset-password"
            options={{ title: "ResetPassword" }}
          />
          <Tabs.Screen
            name="auth/new-password"
            options={{ title: "NewPassword" }}
          />
          <Tabs.Screen
            name="auth/open-app/reset-password/[token]"
            options={{ title: "OpenAppResetPassword" }}
          />

          {/* Others */}
          <Tabs.Screen name="index" options={{ title: "GetStarted" }} />
          <Tabs.Screen name="chat/[id]" options={{ title: "ChatScreen" }} />
          <Tabs.Screen name="chat-info/[id]" options={{ title: "ChatInfo" }} />
          <Tabs.Screen name="call/[id]" options={{ title: "CallDetail" }} />
          <Tabs.Screen
            name="video-call/[id]"
            options={{ title: "VideoCall" }}
          />
          <Tabs.Screen name="new-chat" options={{ title: "NewChat" }} />
          <Tabs.Screen name="new-group" options={{ title: "NewGroup" }} />
          <Tabs.Screen
            name="notifications"
            options={{ title: "Notifications" }}
          />
        </Tabs>
      </AuthGate>
    </ThemeProvider>
  );
}
