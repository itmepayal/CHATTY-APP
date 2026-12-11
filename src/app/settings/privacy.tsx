import React, { useCallback, useRef, useState } from "react";
import {
  BackHandler,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  NavRow,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  ToggleRow,
  useFlash,
  useSettingsStyles,
} from "../../components/settings/settings";
import { usePalette } from "../../components/ui";
import { SairaText } from "../../components/ui/SairaText";
import { PrivacyCheckupModal } from "../../components/privacy/PrivacyCheckupModal";
import { PrivacyFootnote } from "../../components/privacy/PrivacyFootnote";
import { PrivacyScreenSkeleton } from "../../components/privacy/PrivacySkeletons";
import {
  formatBadgeVisibilitySummary,
  formatVisibilitySummary,
} from "../../components/privacy/privacyConfig";
import { useAppLock } from "../../hooks/useAppLock";
import type { PrivacySettings } from "../../lib/api/privacy.api";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import { getBottomContentPadding } from "../../theme/layout";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts } from "../../theme/typography";

export default function PrivacyScreen() {
  const router = useRouter();
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const {
    privacy,
    blockedUsers,
    loading,
    refreshing,
    savingCount,
    isLoaded,
    error,
    saveError,
  } = usePrivacyStore();
  const { visibility: badgeVisibility } = useBadgesStore();
  const { isConfigured: localAppLockConfigured } = useAppLock();

  const [checkupOpen, setCheckupOpen] = useState(false);
  const [savedFlash, flashSaved] = useFlash(1800);
  const navBusyRef = useRef(false);

  const initialLoading = loading && !isLoaded;
  const appLockEnabled = Boolean(
    localAppLockConfigured || privacy.appLockEnabled,
  );
  const lockedChatsCount = privacy.lockedChats?.length ?? 0;

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings" as never);
    }
    return true;
  }, [router]);

  const pushRoute = useCallback(
    (href: string) => {
      if (navBusyRef.current) return;
      navBusyRef.current = true;
      router.push(href as never);
      setTimeout(() => {
        navBusyRef.current = false;
      }, 450);
    },
    [router],
  );

  useFocusEffect(
    useCallback(() => {
      void privacyStore.loadAll({ refresh: false });
      void privacyStore.fetchBlockedUsers();
      void badgesStore.loadMine(true);

      const sub = BackHandler.addEventListener("hardwareBackPress", handleBack);
      return () => sub.remove();
    }, [handleBack]),
  );

  const handleRefresh = useCallback(() => {
    void Promise.all([
      privacyStore.loadAll({ refresh: true }),
      privacyStore.fetchBlockedUsers(),
      badgesStore.loadMine(true),
    ]);
  }, []);

  const handleUpdatePrivacy = useCallback(
    async <K extends keyof PrivacySettings>(
      key: K,
      value: PrivacySettings[K],
    ) => {
      const ok = await privacyStore.setPrivacy(key, value);
      if (ok) flashSaved();
      return ok;
    },
    [flashSaved],
  );

  if (initialLoading) {
    return <PrivacyScreenSkeleton />;
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        title="Privacy"
        subtitle="Visibility, messaging, and lock controls"
        icon="shield-outline"
        onBack={handleBack}
        sairaOnly
        right={
          <HeaderPill
            icon="shield-checkmark-outline"
            label="Checkup"
            onPress={() => setCheckupOpen(true)}
          />
        }
      />

      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {error || saveError ? (
          <>
            <Banner
              tone="danger"
              text={saveError || error || "Failed to load privacy settings."}
              sairaOnly
            />
            {!isLoaded ? (
              <View style={localStyles.retryWrap}>
                <ActionButton
                  label="Retry"
                  icon="refresh-outline"
                  variant="ghost"
                  onPress={handleRefresh}
                />
              </View>
            ) : null}
            <Gap size={16} />
          </>
        ) : savedFlash ? (
          <>
            <Banner tone="success" text="Privacy settings updated." sairaOnly />
            <Gap size={16} />
          </>
        ) : null}

        <SettingsGroup compact>
          <NavRow
            icon="shield-checkmark-outline"
            label="Privacy checkup"
            sub="Review profile visibility, blocked users, and app lock together"
            value="Review"
            onPress={() => setCheckupOpen(true)}
            last
            sairaOnly
          />
        </SettingsGroup>

        <Gap size={20} />

        <SectionTitle icon="eye-outline" title="Profile privacy" sairaOnly />
        <SettingsGroup compact>
          <NavRow
            icon="time-outline"
            label="Last seen"
            sub="Choose who can see when you were last active"
            value={formatVisibilitySummary(
              privacy.lastSeenVisibility,
              privacy,
              "lastSeenExceptions",
            )}
            onPress={() => pushRoute("/settings/privacy-last-seen")}
            sairaOnly
          />
          <NavRow
            icon="radio-outline"
            label="Online status"
            sub="Control who can see when you are online"
            value={formatVisibilitySummary(
              privacy.onlineStatusVisibility,
              privacy,
            )}
            onPress={() => pushRoute("/settings/privacy-last-seen")}
            sairaOnly
          />
          <NavRow
            icon="person-circle-outline"
            label="Profile photo"
            sub="Manage who can view your profile avatar"
            value={formatVisibilitySummary(
              privacy.profilePhotoVisibility,
              privacy,
              "profilePhotoExceptions",
            )}
            onPress={() => pushRoute("/settings/privacy-profile-photo")}
            sairaOnly
          />
          <NavRow
            icon="information-circle-outline"
            label="About Me"
            sub="Control who sees your About bio in contact info"
            value={formatVisibilitySummary(
              privacy.aboutVisibility,
              privacy,
              "aboutExceptions",
            )}
            onPress={() => pushRoute("/settings/privacy-about")}
            sairaOnly
          />
          <NavRow
            icon="sparkles-outline"
            label="Status updates"
            sub="Controls status updates and contact info custom status"
            value={formatVisibilitySummary(
              privacy.statusVisibility,
              privacy,
              "statusExceptions",
              "statusIncluded",
            )}
            onPress={() => pushRoute("/settings/privacy-status")}
            last
            sairaOnly
          />
        </SettingsGroup>

        <Gap size={20} />

        <SectionTitle
          icon="ribbon-outline"
          title="Badge visibility"
          sairaOnly
        />
        <SettingsGroup compact>
          <NavRow
            icon="medal-outline"
            label="Who can view badges"
            sub="Manage visibility of your earned achievement badges"
            value={formatBadgeVisibilitySummary(badgeVisibility)}
            onPress={() => pushRoute("/settings/privacy-badges")}
            last
            sairaOnly
          />
        </SettingsGroup>

        <Gap size={20} />

        <SectionTitle
          icon="chatbubble-ellipses-outline"
          title="Messaging"
          sairaOnly
        />
        <SettingsGroup compact>
          <ToggleRow
            icon="checkmark-done-outline"
            label="Read receipts"
            sub="Show when you have read incoming messages"
            value={Boolean(privacy.readReceipts)}
            onValueChange={(val) =>
              void handleUpdatePrivacy("readReceipts", val)
            }
            disabled={savingCount > 0}
          />
          <ToggleRow
            icon="ellipsis-horizontal-circle-outline"
            label="Typing indicator"
            sub="Show when you are actively typing in conversations"
            value={Boolean(privacy.typingIndicator)}
            onValueChange={(val) =>
              void handleUpdatePrivacy("typingIndicator", val)
            }
            disabled={savingCount > 0}
          />
          <NavRow
            icon="options-outline"
            label="Messaging details"
            sub="Review how read receipts and typing indicators behave"
            onPress={() => pushRoute("/settings/privacy-messaging")}
            last
            sairaOnly
          />
        </SettingsGroup>

        <Gap size={20} />

        <SectionTitle
          icon="people-outline"
          title="Contacts & groups"
          sairaOnly
        />
        <SettingsGroup compact>
          <NavRow
            icon="ban-outline"
            label="Blocked contacts"
            sub="Manage accounts prevented from messaging or viewing updates"
            value={String(blockedUsers.length)}
            onPress={() => pushRoute("/settings/privacy-blocked")}
            sairaOnly
          />
          <NavRow
            icon="chatbubbles-outline"
            label="Groups"
            sub="Choose who can add you directly to group chats"
            value={formatVisibilitySummary(
              privacy.groupAddPermission,
              privacy,
              "groupAddExceptions",
            )}
            onPress={() => pushRoute("/settings/privacy-groups")}
            last
            sairaOnly
          />
        </SettingsGroup>

        <Gap size={20} />

        <SectionTitle
          icon="lock-closed-outline"
          title="Security & locks"
          sairaOnly
        />
        <SettingsGroup compact>
          <NavRow
            icon="shield-checkmark-outline"
            label="App Lock & PIN"
            sub="Require PIN or biometrics to open Chatty"
            value={appLockEnabled ? "On" : "Off"}
            onPress={() => pushRoute("/settings/app-lock")}
            sairaOnly
          />
          <Setting
            icon="key-outline"
            label="Locked chats"
            sub="Conversations protected inside Chatty with your lock PIN"
            sairaOnly
            right={
              <View
                style={[
                  localStyles.countPill,
                  {
                    backgroundColor: alpha(p.primary, p.isDarkBg ? 0.18 : 0.1),
                    borderColor: alpha(p.primary, 0.25),
                  },
                ]}
              >
                <SairaText
                  style={[localStyles.countPillText, { color: p.primary }]}
                >
                  {lockedChatsCount}
                </SairaText>
              </View>
            }
          />
          <NavRow
            icon="phone-portrait-outline"
            label="Trusted devices"
            sub="Inspect signed-in devices and end unfamiliar sessions"
            onPress={() => pushRoute("/settings/trusted-devices")}
            last
            sairaOnly
          />
        </SettingsGroup>

        <PrivacyFootnote text="Privacy preferences sync automatically across your mobile and web Chatty sessions." />
      </ScrollView>

      <PrivacyCheckupModal
        visible={checkupOpen}
        privacy={privacy}
        appLockEnabled={appLockEnabled}
        blockedCount={blockedUsers.length}
        saving={savingCount > 0}
        onClose={() => setCheckupOpen(false)}
        onUpdatePrivacy={handleUpdatePrivacy}
        onOpenBlocked={() => {
          setCheckupOpen(false);
          pushRoute("/settings/privacy-blocked");
        }}
        onOpenAppLock={() => {
          setCheckupOpen(false);
          pushRoute("/settings/app-lock");
        }}
      />
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  retryWrap: {
    marginTop: 10,
  },
  countPill: {
    minWidth: 28,
    height: 24,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  countPillText: {
    fontSize: 12,
    fontFamily: fonts.bold,
    fontWeight: "700",
  },
});
