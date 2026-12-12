import { RADIUS } from "../theme/radius";
import { getBottomSafeAreaPadding } from "../theme/layout";
import { SairaText } from "../components/ui/SairaText";
import "../lib/polyfills/crypto";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  AppState,
  Keyboard,
  LayoutChangeEvent,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  View,
} from "react-native";
import { Tabs, useRouter, useSegments } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import * as Linking from "expo-linking";
import * as SplashScreen from "expo-splash-screen";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
import { ThemeProvider, makeUseStyles, useTheme } from "../theme/theme";
import { APP_FONT_ASSETS } from "../theme/fontAssets";
import { BrandedLoadingScreen } from "../components/ui/BrandedLoadingScreen";
import { authApi } from "../lib/api/auth.api";
import { api, setUnauthorizedHandler } from "../lib/api/client";
import {
  extractProtectedRouteFromDeepLink,
  extractResetTokenFromDeepLink,
} from "../lib/navigation/deepLinks";
import {
  notificationStore,
  useNotificationUnreadCount,
} from "../lib/notifications/notificationStore";
import { formatUnreadBadge } from "../lib/notifications/notificationHelpers";
import {
  registerDevicePushIfPermitted,
  unregisterDevicePushOnLogout,
} from "../lib/notifications/pushRegistration";
import { notificationSettingsStore } from "../lib/notifications/notificationSettingsStore";
import { privacyStore } from "../lib/privacy/privacyStore";
import { contactsStore } from "../lib/contacts/contactsStore";
import { useContactChats, useContactRequests } from "../hooks/useContacts";
import {
  initAppLockForUser,
  resetAppLock,
  useAppLock,
} from "../hooks/useAppLock";
import { AppLockScreen } from "../components/security/AppLockScreen";
import { useScreenPrivacyProtection } from "../lib/security/screenPrivacy";
import { E2EEGateScreen } from "../components/security/E2EEGateScreen";
import { DeviceLinkApprovalModal } from "../components/security/DeviceLinkApprovalModal";
import { ChatUnlockModal } from "../components/chat/ChatUnlockModal";
import { LiveLocationTrackingBridge } from "../components/chat/LiveLocationTrackingBridge";
import { chatLockManager } from "../lib/messages/chatLockManager";
import { messagesStore } from "../lib/messages/messagesStore";
import { groupsStore } from "../lib/groups/groupsStore";
import {
  E2EE_STATUS,
  mobileE2EEManager,
  type MobileE2EEStatus,
} from "../lib/e2ee/e2eeManager";
import { startDeviceLinkRealtimeBridge } from "../lib/e2ee/deviceLinkManager";
import { notificationSocket } from "../lib/realtime/notificationSocket";
import { attachDeviceLinkPushHandlers } from "../lib/notifications/deviceLinkPushBridge";
import { clearAllGroupKeyCache } from "../lib/e2ee/e2eeGroup";
import { savedMessagesStore } from "../lib/saved/savedMessagesStore";
import { scheduledStore } from "../lib/scheduled/scheduledStore";
import { twoFactorStore } from "../lib/security/twoFactorStore";
import { badgesStore } from "../lib/badges/badgesStore";
import { AchievementUnlockModal } from "../components/badges/AchievementUnlockModal";
import { stickersStore } from "../lib/stickers/stickersStore";
import { giftsStore } from "../lib/gifts/giftsStore";
import { authState } from "../lib/storage/authState";
import { appearancePreferencesStore } from "../lib/appearance/appearancePreferencesStore";
import { recoverCurrentSessionLocation } from "../lib/sessions/sessionLocation";
import { tokenStorage } from "../lib/storage/tokenStorage";
import { ToastProvider, toast, toastService } from "../components/toast";
import { CallOverlay } from "../components/call/CallOverlay";
import { GroupCallOverlay } from "../components/call/GroupCallOverlay";
import { callingStore } from "../lib/calls/callingStore";
import { groupCallingStore } from "../lib/calls/groupCallingStore";
import { StoryCreatorModal } from "../components/stories/StoryCreatorModal";
import { StoryViewerModal } from "../components/stories/StoryViewerModal";
import { StoryViewersSheet } from "../components/stories/StoryViewersSheet";
import { MyStoriesSheet } from "../components/stories/MyStoriesSheet";
import { useStoriesFeed } from "../hooks/useStories";
import { useGroupsList } from "../hooks/useGroups";
import { useCallHistory } from "../hooks/useCallHistory";

function decodeBase64UrlUtf8(input: string): string | null {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  if (typeof atob === "function") {
    return atob(padded);
  }
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < padded.length; i++) {
    const ch = padded[i];
    if (ch === "=") break;
    const idx = alphabet.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((value >>> bits) & 0xff);
    }
  }
  return out;
}

function decodeUserIdFromJwt(token: string | null): string | null {
  if (!token || typeof token !== "string") return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const json = decodeBase64UrlUtf8(parts[1]);
    if (!json) return null;
    const payload = JSON.parse(json);
    const id = payload?.userId ?? payload?.sub ?? payload?.id ?? payload?._id;
    return typeof id === "string" && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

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
  stories: { on: "play-circle", off: "play-circle-outline", title: "Stories" },
  groups: { on: "people", off: "people-outline", title: "Groups" },
  calls: { on: "call", off: "call-outline", title: "Calls" },
  favorites: { on: "star", off: "star-outline", title: "Favorites" },
  "new-chat": { on: "people", off: "people-outline", title: "Contacts" },
  requests: { on: "person-add", off: "person-add-outline", title: "Requests" },
  settings: { on: "settings", off: "settings-outline", title: "Settings" },
};

const BAR_PAD = 8;
const BAR_HEIGHT = 70;
const SHEET_OFFSET = 420;

// Bar me 4 main tabs + beech me "More" button
const DOCK_SLOTS = ["chats", "stories", "more", "groups", "calls"] as const;

// "More" sheet ke andar wale tabs
const MORE_TABS: Record<string, string> = {
  favorites: "Starred chats",
  "new-chat": "People you know",
  requests: "Pending invites",
  settings: "Account & privacy",
};

function formatDockBadge(badge?: number | string) {
  if (typeof badge === "number") return badge > 99 ? "99+" : badge;
  return badge;
}

// More button par chhupe hue tabs ke badges ka total
function sumBadges(badges: (number | string | undefined)[]) {
  let total = 0;
  for (const b of badges) {
    if (b == null) continue;
    if (typeof b === "string" && b.includes("+")) return "99+";
    total += Number(b) || 0;
  }
  return total > 0 ? formatDockBadge(total) : undefined;
}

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

async function resolveAuthenticatedUserId(): Promise<string | null> {
  const tok = await tokenStorage.get().catch(() => null);
  const jwtUid = decodeUserIdFromJwt(tok);
  if (jwtUid) return jwtUid;

  try {
    const res = await api.get("/auth/check");
    const payload = res?.data?.data ?? res?.data ?? {};
    const user = payload?.user ?? payload;
    const rawId = user?._id ?? user?.id ?? payload?.userId ?? null;
    return typeof rawId === "string" && rawId.trim() ? rawId.trim() : null;
  } catch {
    return null;
  }
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const segments = useSegments();
  const [authed, setAuthed] = useState<boolean | null>(authState.get());
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const [e2eeStatus, setE2eeStatus] = useState<MobileE2EEStatus>(
    mobileE2EEManager.status,
  );
  const [linkDeniedNotice, setLinkDeniedNotice] = useState<string | null>(
    mobileE2EEManager.linkDeniedNotice,
  );
  const handledUrlRef = useRef<string | null>(null);
  const pendingProtectedRouteRef = useRef<string | null>(null);
  const realtimeStartedForUidRef = useRef<string | null>(null);
  const {
    isConfigured: appLockConfigured,
    isLocked: appLockLocked,
    inBackgroundShield: appLockShield,
  } = useAppLock();
  const appLockLockedRef = useRef(appLockLocked);
  useEffect(() => {
    appLockLockedRef.current = appLockLocked;
  }, [appLockLocked]);

  useScreenPrivacyProtection(
    Boolean(
      authed === true && appLockConfigured && (appLockLocked || appLockShield),
    ),
    "app-lock",
  );

  useEffect(() => {
    let alive = true;
    authApi.check().then((ok) => {
      if (alive) setAuthed(ok);
    });
    const unsubAuth = authState.subscribe((v) => setAuthed(v));
    const unsubE2ee = mobileE2EEManager.subscribe((nextStatus) => {
      if (alive) setE2eeStatus(nextStatus);
    });
    const unsubDeviceLink = mobileE2EEManager.subscribeDeviceLink(() => {
      if (alive) setLinkDeniedNotice(mobileE2EEManager.linkDeniedNotice);
    });
    const unsubLinkBridge = startDeviceLinkRealtimeBridge();
    setUnauthorizedHandler(() => {
      if (mobileE2EEManager.linkDeniedNotice) {
        return;
      }
      toast.warning("Your session expired. Please sign in again.");
      router.replace("/auth/login" as never);
    });

    const handleIncomingUrl = (url: string | null) => {
      if (!url || handledUrlRef.current === url) return;
      const resetToken = extractResetTokenFromDeepLink(url);
      if (resetToken) {
        handledUrlRef.current = url;
        router.replace({
          pathname: "/auth/new-password",
          params: { token: resetToken },
        } as never);
        return;
      }

      const protectedRoute = extractProtectedRouteFromDeepLink(url);
      if (protectedRoute) {
        handledUrlRef.current = url;
        if (
          authState.get() === true &&
          mobileE2EEManager.status === E2EE_STATUS.READY &&
          !appLockLockedRef.current
        ) {
          router.replace(protectedRoute as never);
        } else {
          pendingProtectedRouteRef.current = protectedRoute;
        }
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
      unsubAuth();
      unsubE2ee();
      unsubDeviceLink();
      unsubLinkBridge();
      linkSub.remove();
    };
  }, [router]);

  useEffect(() => {
    callingStore.setCurrentUserId(authed === true ? activeUserId || null : null);
    groupCallingStore.setCurrentUserId(authed === true ? activeUserId || null : null);
  }, [activeUserId, authed]);

  // Attach native notification-tap handlers only once authenticated, safely degrading
  // to Socket.IO device-link events if native notification modules are absent.
  useEffect(() => {
    if (authed !== true) return;
    let unsubPushTap = () => {};
    try {
      unsubPushTap = attachDeviceLinkPushHandlers({
        isAuthenticated: true,
        userId: activeUserId,
        onApprovalNotificationTap: () => {
          if (
            authState.get() === true &&
            mobileE2EEManager.status === E2EE_STATUS.READY
          ) {
            void mobileE2EEManager.refreshPendingApprovalRequests();
          }
        },
        onCallNotificationTap: (data, actionIdentifier) => {
          if (authState.get() !== true) return;
          const callId = String(data.callId || "").trim();
          if (!callId) return;
          const callerId = String(data.callerId || data.peerId || "").trim();
          const callerName = String(data.callerName || data.peerName || "Incoming caller").trim() || "Incoming caller";
          const callerAvatar = String(data.callerAvatar || data.peerAvatar || "").trim();
          const rawType = String(data.callType || data.type || "").toLowerCase();
          const isVideo =
            rawType === "video" ||
            rawType === "call_incoming_video" ||
            data.isVideo === true ||
            data.isVideo === "true";
          const normalizedAction =
            actionIdentifier === "answer"
              ? "accept"
              : actionIdentifier === "decline"
                ? "reject"
                : "open";
          void callingStore.restoreIncoming(
            callId,
            {
              id: callerId,
              name: callerName,
              avatar: callerAvatar,
            },
            isVideo ? "video" : "audio",
            normalizedAction,
          );
        },
      });
    } catch {
      unsubPushTap = () => {};
    }
    return () => {
      unsubPushTap();
    };
  }, [authed, activeUserId]);

  const path = (segments as string[]).join("/");
  const isPublic = segments[0] === "auth" || PUBLIC_PATHS.includes(path);
  const isMfaEnrollmentScreen = path === "settings/admin-mfa-enroll";
  const isE2EEReady = e2eeStatus === E2EE_STATUS.READY;

  const startE2eeForUser = useCallback(async (): Promise<string | null> => {
    const uid = await resolveAuthenticatedUserId();
    setActiveUserId(uid);
    void initAppLockForUser(uid);
    if (!uid) {
      mobileE2EEManager.failSessionResolution();
      return null;
    }
    if (
      mobileE2EEManager.currentUserId &&
      mobileE2EEManager.currentUserId !== uid
    ) {
      mobileE2EEManager.clear();
    }
    if (
      mobileE2EEManager.status === E2EE_STATUS.IDLE ||
      mobileE2EEManager.currentUserId !== uid
    ) {
      void mobileE2EEManager.init(uid).catch(() => {});
    }
    return uid;
  }, []);

  // Initialize E2EE & AppLock on authentication / restart / account switch;
  // Reset all user state & in-memory E2EE keys on logout without wiping SecureStore keys.
  useEffect(() => {
    let cancelled = false;
    if (authed === true) {
      void recoverCurrentSessionLocation().catch(() => {
        console.warn("Current session location recovery was unavailable.");
      });
      mobileE2EEManager.clearLinkDeniedNotice();
      notificationSocket.connect();
      void Promise.resolve()
        .then(() => startE2eeForUser())
        .then(() => {
          if (cancelled) return;
        })
        .catch(() => {
          if (!cancelled) {
            setActiveUserId(null);
            void initAppLockForUser(null);
            mobileE2EEManager.failSessionResolution();
          }
        });
    } else if (authed === false) {
      realtimeStartedForUidRef.current = null;
      pendingProtectedRouteRef.current = null;
      void unregisterDevicePushOnLogout();
      notificationSocket.disconnect();
      notificationStore.reset();
      notificationSettingsStore.reset({ clearStorage: true });
      privacyStore.reset({ clearStorage: true });
      contactsStore.reset({ clearStorage: true });
      messagesStore.reset({ clearCacheForUser: true });
      groupsStore.reset();
      mobileE2EEManager.clear();
      clearAllGroupKeyCache();
      savedMessagesStore.reset();
      scheduledStore.reset();
      chatLockManager.reset();
      void resetAppLock({ clearStorage: true });
      twoFactorStore.reset();
      badgesStore.reset();
      stickersStore.reset();
      giftsStore.reset();
      toastService.reset();
      Promise.resolve().then(() => {
        if (!cancelled) setActiveUserId(null);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [authed, startE2eeForUser]);

  // Start chat/contact/notification realtime stores ONLY after E2EE is READY.
  useEffect(() => {
    if (authed !== true || !isE2EEReady || !activeUserId) return;
    if (realtimeStartedForUidRef.current === activeUserId) return;
    realtimeStartedForUidRef.current = activeUserId;

    void contactsStore.startRealtime(activeUserId);
    void messagesStore.startRealtime(activeUserId);
    notificationStore.startRealtime();
    notificationSettingsStore.startRealtime();
    void registerDevicePushIfPermitted(activeUserId);
    privacyStore.startRealtime();
    stickersStore.startRealtime();
    badgesStore.startRealtime(activeUserId);
    giftsStore.startRealtime();
    appearancePreferencesStore.startRealtime();
    void privacyStore.fetchPrivacy({ refresh: false });
  }, [authed, isE2EEReady, activeUserId]);

  // Refresh Expo push registration on foreground return in case permission/token updated.
  useEffect(() => {
    if (authed !== true || !isE2EEReady || !activeUserId) return;
    if (!AppState?.addEventListener) return;
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        void registerDevicePushIfPermitted(activeUserId);
      }
    });
    return () => sub?.remove?.();
  }, [authed, isE2EEReady, activeUserId]);

  // Central navigation guard:
  // - Unauthenticated users on protected routes -> /auth/login
  // - Authenticated users are NEVER redirected to /chats or deep-linked routes until E2EE is READY
  useEffect(() => {
    if (authed === null) return;

    if (!authed && !isPublic && !linkDeniedNotice) {
      router.replace("/auth/login" as never);
      return;
    }

    if (authed && isE2EEReady && !isMfaEnrollmentScreen && !appLockLocked) {
      const queuedRoute = pendingProtectedRouteRef.current;
      if (queuedRoute) {
        pendingProtectedRouteRef.current = null;
        router.replace(queuedRoute as never);
        return;
      }
      if (isPublic && !ALLOW_WHEN_AUTHED_PUBLIC_PATHS.includes(path)) {
        router.replace("/chats" as never);
      }
    }
  }, [
    authed,
    isE2EEReady,
    isMfaEnrollmentScreen,
    isPublic,
    linkDeniedNotice,
    appLockLocked,
    path,
    router,
  ]);

  // Full Application Gate:
  // - Checking auth -> BrandedLoadingScreen (never mount <AppTabs /> prematurely)
  // - Unauthenticated on protected path -> BrandedLoadingScreen while redirecting
  // - Authenticated & E2EE not READY (outside MFA enrollment backup step) -> E2EEGateScreen ONLY (hides <AppTabs /> completely)
  if (authed === null) {
    return <BrandedLoadingScreen />;
  }

  if (!authed && !isPublic && !linkDeniedNotice) {
    return <BrandedLoadingScreen />;
  }

  if (authed === true && !isE2EEReady && !isMfaEnrollmentScreen) {
    return (
      <View style={{ flex: 1 }}>
        <E2EEGateScreen
          key={activeUserId || "anon"}
          userId={activeUserId}
          onResolveUserId={startE2eeForUser}
          deniedNotice={linkDeniedNotice}
          onClearDeniedNotice={() => {
            mobileE2EEManager.clearLinkDeniedNotice();
            setLinkDeniedNotice(null);
          }}
        />
        <AppLockScreen />
      </View>
    );
  }

  if (linkDeniedNotice) {
    return (
      <View style={{ flex: 1 }}>
        <E2EEGateScreen
          key={activeUserId || "denied"}
          userId={activeUserId}
          onResolveUserId={startE2eeForUser}
          deniedNotice={linkDeniedNotice}
          onClearDeniedNotice={() => {
            mobileE2EEManager.clearLinkDeniedNotice();
            setLinkDeniedNotice(null);
          }}
        />
        <AppLockScreen />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      {children}
      {authed === true ? <AppLockScreen /> : null}
      {authed === true ? <DeviceLinkApprovalModal /> : null}
      {authed === true ? <ChatUnlockModal /> : null}
      {authed === true ? <LiveLocationTrackingBridge /> : null}
      {authed === true ? <CallOverlay /> : null}
      {authed === true ? <GroupCallOverlay /> : null}
      {authed === true ? <StoryViewerModal /> : null}
      {authed === true ? <StoryCreatorModal /> : null}
      {authed === true ? <MyStoriesSheet /> : null}
      {authed === true ? <StoryViewersSheet /> : null}
      {authed === true ? <AchievementUnlockModal /> : null}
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
    maxWidth: 420,
    height: BAR_HEIGHT,
    paddingHorizontal: BAR_PAD,
    borderRadius: RADIUS.global,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
    elevation: 14,
    shadowColor: t.colors.primary,
    shadowOpacity: 0.18,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
  },
  indicator: {
    position: "absolute",
    // absolute child border ke andar se start hota hai
    left: BAR_PAD + 3,
    top: 7,
    height: BAR_HEIGHT - 16,
    borderRadius: RADIUS.global,
    backgroundColor: t.colors.primaryLight,
    alignItems: "center",
  },
  indicatorBar: {
    width: 18,
    height: 3.5,
    borderBottomLeftRadius: RADIUS.full,
    borderBottomRightRadius: RADIUS.full,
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
    borderRadius: RADIUS.full,
    backgroundColor: t.colors.primary,
    borderWidth: 1.5,
    borderColor: t.colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: t.colors.white,
    fontSize: 9.5,
    lineHeight: 13,
    fontFamily: t.fonts.bold,
    includeFontPadding: false,
  },
  orb: {
    width: 50,
    height: 50,
    borderRadius: 18,
    backgroundColor: t.colors.primary,
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
    shadowColor: t.colors.primary,
    shadowOpacity: 0.4,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
  },
  orbBadge: {
    top: -5,
    right: -5,
    backgroundColor: t.colors.surface,
    borderColor: t.colors.primary,
  },
  orbBadgeText: {
    color: t.colors.primary,
  },
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
    alignItems: "center",
  },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    width: "100%",
    maxWidth: 480,
    paddingHorizontal: 16,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: t.colors.border,
  },
  handleArea: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 14,
  },
  handle: {
    width: 42,
    height: 5,
    borderRadius: RADIUS.full,
    backgroundColor: t.colors.border,
  },
  sheetTitle: {
    alignSelf: "flex-start",
    marginTop: 14,
    fontSize: 18,
    fontFamily: t.fonts.bold,
    color: t.colors.primary,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  cardWrap: {
    width: "48.5%",
    marginBottom: 10,
  },
  card: {
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: t.colors.border,
  },
  cardActive: {
    backgroundColor: t.colors.primaryLight,
    borderColor: t.colors.primary,
  },
  cardIcon: {
    width: 42,
    height: 42,
    marginBottom: 10,
    borderRadius: 14,
    backgroundColor: t.colors.primaryLight,
    alignItems: "center",
    justifyContent: "center",
  },
  cardIconActive: {
    backgroundColor: t.colors.surface,
  },
  cardTitle: {
    fontSize: 14,
    fontFamily: t.fonts.semiBold,
    color: t.colors.primary,
  },
  cardSubtitle: {
    marginTop: 2,
    fontSize: 11,
    fontFamily: t.fonts.medium,
    color: t.colors.mutedText,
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
  const [lift] = useState(() => new Animated.Value(focused ? 1 : 0));
  const [press] = useState(() => new Animated.Value(1));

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
              <SairaText style={styles.badgeText}>{badge}</SairaText>
            </View>
          )}
        </Animated.View>

        <SairaText
          numberOfLines={1}
          style={[styles.label, focused && styles.labelActive]}
        >
          {cfg?.title ?? routeName}
        </SairaText>
      </Animated.View>
    </Pressable>
  );
}

function MoreButton({
  activeName,
  open,
  badge,
  onPress,
}: {
  activeName: string | null;
  open: boolean;
  badge?: number | string;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [spin] = useState(() => new Animated.Value(0));
  const [press] = useState(() => new Animated.Value(1));
  const cfg = activeName ? TAB_ICONS[activeName] : undefined;

  useEffect(() => {
    Animated.spring(spin, {
      toValue: open ? 1 : 0,
      useNativeDriver: true,
      friction: 6,
      tension: 120,
    }).start();
  }, [open, spin]);

  const pressTo = (v: number) =>
    Animated.spring(press, {
      toValue: v,
      useNativeDriver: true,
      friction: 6,
      tension: 200,
    }).start();

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "90deg"],
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={cfg ? `More, ${cfg.title} selected` : "More"}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      onPressIn={() => pressTo(0.88)}
      onPressOut={() => pressTo(1)}
      style={styles.tab}
    >
      <Animated.View style={{ transform: [{ scale: press }] }}>
        <View style={styles.orb}>
          <Animated.View style={{ transform: [{ rotate }] }}>
            <Ionicons
              name={open ? "close" : (cfg?.on ?? "grid")}
              size={24}
              color={colors.white}
            />
          </Animated.View>
        </View>
        {badge != null && (
          <View style={[styles.badge, styles.orbBadge]}>
            <SairaText style={[styles.badgeText, styles.orbBadgeText]}>
              {badge}
            </SairaText>
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

type MoreItem = {
  key: string;
  name: string;
  focused: boolean;
  badge?: number | string;
};

function MoreSheet({
  items,
  onSelect,
  onLongSelect,
  onClose,
}: {
  items: MoreItem[];
  onSelect: (item: MoreItem) => void;
  onLongSelect: (item: MoreItem) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [y] = useState(() => new Animated.Value(SHEET_OFFSET));
  const [cards] = useState(() => items.map(() => new Animated.Value(0)));

  const springOpen = useCallback(() => {
    Animated.spring(y, {
      toValue: 0,
      useNativeDriver: true,
      friction: 10,
      tension: 80,
    }).start();
  }, [y]);

  useEffect(() => {
    springOpen();
    // Cards ek-ek karke aate hain
    Animated.stagger(
      45,
      cards.map((v) =>
        Animated.spring(v, {
          toValue: 1,
          useNativeDriver: true,
          friction: 7,
          tension: 90,
        }),
      ),
    ).start();
  }, [springOpen, cards]);

  const close = useCallback(
    (after?: () => void) => {
      Animated.timing(y, {
        toValue: SHEET_OFFSET,
        duration: 180,
        useNativeDriver: true,
      }).start(() => {
        onClose();
        after?.();
      });
    },
    [y, onClose],
  );

  // Neeche swipe karke band karo
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => g.dy > 4,
        onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 80 || g.vy > 0.8) close();
          else springOpen();
        },
        onPanResponderTerminate: springOpen,
      }),
    [y, close, springOpen],
  );

  const backdropOpacity = y.interpolate({
    inputRange: [0, SHEET_OFFSET],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  return (
    <Modal
      transparent
      visible
      statusBarTranslucent
      animationType="none"
      onRequestClose={() => close()}
    >
      <View style={styles.modalRoot}>
        <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
          <Pressable
            accessibilityLabel="Close menu"
            style={{ flex: 1 }}
            onPress={() => close()}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            {
              paddingBottom: getBottomSafeAreaPadding(insets.bottom) + 8,
              transform: [{ translateY: y }],
            },
          ]}
        >
          <View style={styles.handleArea} {...pan.panHandlers}>
            <View style={styles.handle} />
            <SairaText style={styles.sheetTitle}>More</SairaText>
          </View>

          <View style={styles.grid}>
            {items.map((item, i) => {
              const cfg = TAB_ICONS[item.name];
              const anim = cards[i];
              return (
                <Animated.View
                  key={item.key}
                  style={[
                    styles.cardWrap,
                    anim && {
                      opacity: anim,
                      transform: [
                        {
                          translateY: anim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [18, 0],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={cfg.title}
                    accessibilityState={{ selected: item.focused }}
                    onPress={() => close(() => onSelect(item))}
                    onLongPress={() => onLongSelect(item)}
                    style={({ pressed }) => [
                      styles.card,
                      item.focused && styles.cardActive,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <View
                      style={[
                        styles.cardIcon,
                        item.focused && styles.cardIconActive,
                      ]}
                    >
                      <Ionicons
                        name={item.focused ? cfg.on : cfg.off}
                        size={22}
                        color={colors.primary}
                      />
                      {item.badge != null && (
                        <View style={styles.badge}>
                          <SairaText style={styles.badgeText}>
                            {item.badge}
                          </SairaText>
                        </View>
                      )}
                    </View>
                    <SairaText numberOfLines={1} style={styles.cardTitle}>
                      {cfg.title}
                    </SairaText>
                    <SairaText numberOfLines={1} style={styles.cardSubtitle}>
                      {MORE_TABS[item.name]}
                    </SairaText>
                  </Pressable>
                </Animated.View>
              );
            })}
          </View>
        </Animated.View>
      </View>
    </Modal>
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
  // Jis route par sheet khuli thi; route badalte hi sheet band
  const [moreOpenFor, setMoreOpenFor] = useState<string | null>(null);
  const [x] = useState(() => new Animated.Value(0));

  const activeRoute = state.routes[state.index];
  const activeKey = activeRoute?.key;
  const activeName = activeRoute?.name ?? "";
  const activeSlot = (DOCK_SLOTS as readonly string[]).indexOf(activeName);
  const activeInMore = activeName in MORE_TABS;
  const moreOpen = moreOpenFor !== null && moreOpenFor === activeKey;
  const closeMore = useCallback(() => setMoreOpenFor(null), []);

  const tabW = barW > 0 ? (barW - BAR_PAD * 2) / DOCK_SLOTS.length : 0;

  useEffect(() => {
    if (!tabW || activeSlot < 0) return;
    Animated.spring(x, {
      toValue: activeSlot * tabW,
      useNativeDriver: true,
      friction: 9,
      tension: 120,
    }).start();
  }, [activeSlot, tabW, x]);

  useEffect(() => {
    const showEvt =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const a = Keyboard.addListener(showEvt, () => {
      setKeyboardOpen(true);
      setMoreOpenFor(null);
    });
    const b = Keyboard.addListener(hideEvt, () => setKeyboardOpen(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  // App background me jaye to sheet band, taaki AppLock ke upar na rahe
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next !== "active") setMoreOpenFor(null);
    });
    return () => sub.remove();
  }, []);

  if (keyboardOpen || (activeSlot < 0 && !activeInMore)) return null;

  const onLayout = (e: LayoutChangeEvent) =>
    setBarW(e.nativeEvent.layout.width);

  const pressRoute = (key: string, focused: boolean) => {
    const event = emitter.emit({
      type: "tabPress",
      target: key,
      canPreventDefault: true,
    });
    if (!focused && !event.defaultPrevented) {
      navigateToTab(key);
    }
  };

  const longPressRoute = (key: string) => {
    emitter.emit({ type: "tabLongPress", target: key });
  };

  const moreItems: MoreItem[] = state.routes
    .filter((r) => r.name in MORE_TABS)
    .map((r) => ({
      key: r.key,
      name: r.name,
      focused: r.key === activeKey,
      badge: formatDockBadge(descriptors[r.key].options.tabBarBadge),
    }));

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        { paddingBottom: getBottomSafeAreaPadding(insets.bottom) },
      ]}
    >
      <View style={styles.bar} onLayout={onLayout}>
        {tabW > 0 && activeSlot >= 0 && (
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

        {DOCK_SLOTS.map((slot) => {
          if (slot === "more") {
            return (
              <MoreButton
                key="more"
                activeName={activeInMore ? activeName : null}
                open={moreOpen}
                badge={sumBadges(moreItems.map((item) => item.badge))}
                onPress={() => setMoreOpenFor(activeKey ?? null)}
              />
            );
          }

          const route = state.routes.find((r) => r.name === slot);
          if (!route) return <View key={slot} style={styles.tab} />;
          const focused = route.key === activeKey;

          return (
            <TabItem
              key={route.key}
              routeName={route.name}
              focused={focused}
              badge={formatDockBadge(
                descriptors[route.key].options.tabBarBadge,
              )}
              onPress={() => pressRoute(route.key, focused)}
              onLongPress={() => longPressRoute(route.key)}
            />
          );
        })}
      </View>

      {moreOpen && (
        <MoreSheet
          items={moreItems}
          onSelect={(item) => pressRoute(item.key, item.focused)}
          onLongSelect={(item) => longPressRoute(item.key)}
          onClose={closeMore}
        />
      )}
    </View>
  );
}

function AppTabs() {
  const { totalUnread } = useContactChats({ autoFetch: false });
  const { incomingCount } = useContactRequests();
  const { unseenUsersCount } = useStoriesFeed();
  const { totalUnread: totalGroupUnread } = useGroupsList();
  const { missedUnseenCount } = useCallHistory();
  const unreadNotifications = useNotificationUnreadCount();
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      backBehavior="history"
      screenOptions={{ headerShown: false }}
    >
      {/* Main tabs */}
      <Tabs.Screen
        name="chats"
        options={{
          title: "Chats",
          tabBarBadge: totalUnread > 0 ? totalUnread : undefined,
        }}
      />
      <Tabs.Screen
        name="stories"
        options={{
          title: "Stories",
          tabBarBadge: unseenUsersCount > 0 ? unseenUsersCount : undefined,
        }}
      />
      <Tabs.Screen
        name="groups"
        options={{
          title: "Groups",
          tabBarBadge: totalGroupUnread > 0 ? totalGroupUnread : undefined,
        }}
      />
      <Tabs.Screen
        name="calls"
        options={{
          title: "Calls",
          tabBarBadge: missedUnseenCount > 0 ? missedUnseenCount : undefined,
        }}
      />
      <Tabs.Screen name="favorites" options={{ title: "Favorites" }} />
      <Tabs.Screen name="new-chat" options={{ title: "Contacts" }} />
      <Tabs.Screen
        name="requests"
        options={{
          title: "Requests",
          tabBarBadge: incomingCount > 0 ? incomingCount : undefined,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Settings",
          tabBarBadge:
            unreadNotifications > 0
              ? formatUnreadBadge(unreadNotifications)
              : undefined,
        }}
      />

      {/* Settings sub-screens */}
      <Tabs.Screen name="settings/security" options={{ title: "Security" }} />
      <Tabs.Screen name="settings/privacy" options={{ title: "Privacy" }} />
      <Tabs.Screen
        name="settings/privacy-last-seen"
        options={{ title: "Last Seen" }}
      />
      <Tabs.Screen
        name="settings/privacy-profile-photo"
        options={{ title: "Profile Photo" }}
      />
      <Tabs.Screen
        name="settings/privacy-about"
        options={{ title: "About Me" }}
      />
      <Tabs.Screen
        name="settings/privacy-status"
        options={{ title: "Status Updates" }}
      />
      <Tabs.Screen
        name="settings/privacy-contacts"
        options={{ title: "Select Contacts" }}
      />
      <Tabs.Screen
        name="settings/privacy-badges"
        options={{ title: "Badge Visibility" }}
      />
      <Tabs.Screen
        name="settings/privacy-groups"
        options={{ title: "Groups Privacy" }}
      />
      <Tabs.Screen
        name="settings/privacy-blocked"
        options={{ title: "Blocked Contacts" }}
      />
      <Tabs.Screen
        name="settings/privacy-messaging"
        options={{ title: "Messaging Privacy" }}
      />
      <Tabs.Screen name="settings/app-lock" options={{ title: "AppLock" }} />
      <Tabs.Screen
        name="settings/app-lock-pin"
        options={{ title: "AppLockPin" }}
      />
      <Tabs.Screen
        name="settings/app-lock-biometrics"
        options={{ title: "Biometrics" }}
      />
      <Tabs.Screen
        name="settings/app-lock-auto-lock"
        options={{ title: "AutoLock" }}
      />
      <Tabs.Screen
        name="settings/appearance"
        options={{ title: "Appearance" }}
      />
      <Tabs.Screen
        name="settings/chat-settings"
        options={{ title: "ChatSettings" }}
      />
      <Tabs.Screen name="settings/ai-tools" options={{ title: "AITools" }} />
      <Tabs.Screen
        name="settings/notifications-settings"
        options={{ title: "Notifications" }}
      />
      <Tabs.Screen name="settings/profile" options={{ title: "Profile" }} />
      <Tabs.Screen
        name="settings/profile-photo"
        options={{ title: "ProfilePhoto" }}
      />
      <Tabs.Screen name="settings/sessions" options={{ title: "Sessions" }} />
      <Tabs.Screen
        name="settings/trusted-devices"
        options={{ title: "TrustedDevices" }}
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
      <Tabs.Screen name="settings/help" options={{ title: "HelpSupport" }} />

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
      <Tabs.Screen
        name="chat-thread/[messageId]"
        options={{ title: "ChatThread" }}
      />
      <Tabs.Screen name="group/[id]" options={{ title: "GroupScreen" }} />
      <Tabs.Screen name="group-info/[id]" options={{ title: "GroupInfo" }} />
      <Tabs.Screen
        name="group-thread/[messageId]"
        options={{ title: "GroupThread" }}
      />
      <Tabs.Screen
        name="forward/[messageId]"
        options={{ title: "ForwardMessage" }}
      />
      <Tabs.Screen name="scheduled" options={{ title: "ScheduledMessages" }} />
      <Tabs.Screen name="saved" options={{ title: "SavedMessages" }} />
      <Tabs.Screen name="gifts" options={{ title: "GiftStore" }} />
      <Tabs.Screen name="wallet" options={{ title: "Wallets" }} />
      <Tabs.Screen name="stickers" options={{ title: "StickerMarketplace" }} />
      <Tabs.Screen name="ai" options={{ title: "AiStudio" }} />
      <Tabs.Screen name="badges" options={{ title: "Badges" }} />

      <Tabs.Screen
        name="badges/featured"
        options={{ title: "FeaturedBadgePicker" }}
      />
      <Tabs.Screen
        name="badges/user/[userId]"
        options={{ title: "UserBadges" }}
      />
      <Tabs.Screen name="badge/[badgeId]" options={{ title: "BadgeDetail" }} />
      <Tabs.Screen
        name="gift-collection/[userId]"
        options={{ title: "GiftCollection", href: null }}
      />
      <Tabs.Screen
        name="contact/[userId]"
        options={{ title: "ContactProfile" }}
      />
      <Tabs.Screen
        name="contact-requests"
        options={{ title: "ContactRequests", href: null }}
      />
      <Tabs.Screen name="call/[id]" options={{ title: "CallDetail" }} />
      <Tabs.Screen name="video-call/[id]" options={{ title: "VideoCall" }} />
      <Tabs.Screen name="new-group" options={{ title: "NewGroup" }} />
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Notifications",
          tabBarBadge:
            unreadNotifications > 0
              ? formatUnreadBadge(unreadNotifications)
              : undefined,
        }}
      />
    </Tabs>
  );
}

export default function RootLayout() {
  const [loaded, fontError] = useFonts(APP_FONT_ASSETS);
  const [themeReady, setThemeReady] = useState(false);
  const markThemeReady = useCallback(() => setThemeReady(true), []);

  useEffect(() => {
    if ((loaded || fontError) && themeReady) SplashScreen.hideAsync();
  }, [loaded, fontError, themeReady]);

  if (!loaded && !fontError) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider onReady={markThemeReady}>
        <ToastProvider>
          <AuthGate>
            <AppTabs />
          </AuthGate>
        </ToastProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
