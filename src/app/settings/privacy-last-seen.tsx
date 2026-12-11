import React, { useCallback, useRef } from "react";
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
  IntroCard,
  NavRow,
  OptionRow,
  ScreenHeader,
  SectionTitle,
  SettingsGroup,
  SUCCESS,
  useFlash,
  useSettingsStyles,
} from "../../components/settings/settings";
import { usePalette } from "../../components/ui";
import { PrivacyFootnote } from "../../components/privacy/PrivacyFootnote";
import { PrivacyDetailSkeleton } from "../../components/privacy/PrivacySkeletons";
import {
  EXCLUSION_META,
  ONLINE_VISIBILITY_OPTIONS,
  STANDARD_VISIBILITY_OPTIONS,
} from "../../components/privacy/privacyConfig";
import type {
  OnlineVisibilityLevel,
  VisibilityLevel,
} from "../../lib/api/privacy.api";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import { getBottomContentPadding } from "../../theme/layout";

export default function PrivacyLastSeenScreen() {
  const router = useRouter();
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const {
    privacy,
    loading,
    refreshing,
    savingCount,
    isLoaded,
    error,
    saveError,
  } = usePrivacyStore();
  const [savedFlash, flashSaved] = useFlash(1800);
  const navBusyRef = useRef(false);

  const initialLoading = loading && !isLoaded;
  const saving = savingCount > 0;
  const lastSeenExceptionCount = privacy.lastSeenExceptions?.length ?? 0;

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/privacy" as never);
    }
    return true;
  }, [router]);

  const openExcluded = useCallback(() => {
    if (navBusyRef.current) return;
    navBusyRef.current = true;
    router.push("/settings/privacy-contacts?field=lastSeenExceptions" as never);
    setTimeout(() => {
      navBusyRef.current = false;
    }, 450);
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      void privacyStore.loadAll({ refresh: false });
      const sub = BackHandler.addEventListener("hardwareBackPress", handleBack);
      return () => sub.remove();
    }, [handleBack]),
  );

  const selectLastSeen = useCallback(
    async (value: VisibilityLevel) => {
      const ok = await privacyStore.setPrivacy("lastSeenVisibility", value);
      if (ok) flashSaved();
    },
    [flashSaved],
  );

  const selectOnline = useCallback(
    async (value: OnlineVisibilityLevel) => {
      const ok = await privacyStore.setPrivacy("onlineStatusVisibility", value);
      if (ok) flashSaved();
    },
    [flashSaved],
  );

  if (initialLoading) {
    return <PrivacyDetailSkeleton />;
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        title="Last seen & online"
        subtitle="Control activity timestamps and online presence"
        icon="time-outline"
        onBack={handleBack}
        sairaOnly
        right={
          savedFlash ? (
            <HeaderPill
              icon="checkmark-circle"
              label="Saved"
              color={SUCCESS}
            />
          ) : undefined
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
            onRefresh={() => void privacyStore.loadAll({ refresh: true })}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {error || saveError ? (
          <>
            <Banner
              tone="danger"
              text={saveError || error || "Failed to load activity privacy."}
              sairaOnly
            />
            {!isLoaded ? (
              <View style={localStyles.retryWrap}>
                <ActionButton
                  label="Retry"
                  icon="refresh-outline"
                  variant="ghost"
                  onPress={() => void privacyStore.loadAll({ refresh: true })}
                />
              </View>
            ) : null}
            <Gap size={16} />
          </>
        ) : null}

        <IntroCard
          icon="eye-off-outline"
          title="Reciprocal visibility"
          text="If you hide your Last seen timestamp from someone, you also will not see theirs."
        />

        <Gap size={20} />

        <SectionTitle
          icon="time-outline"
          title="Who can see my last seen"
          sairaOnly
        />
        <SettingsGroup compact>
          {STANDARD_VISIBILITY_OPTIONS.map((opt, idx) => (
            <OptionRow
              key={opt.value}
              icon={opt.icon}
              label={opt.label}
              sub={opt.hint}
              selected={privacy.lastSeenVisibility === opt.value}
              disabled={saving}
              onPress={() => void selectLastSeen(opt.value)}
              last={
                idx === STANDARD_VISIBILITY_OPTIONS.length - 1 &&
                privacy.lastSeenVisibility !== "contacts_except"
              }
            />
          ))}
          {privacy.lastSeenVisibility === "contacts_except" ? (
            <NavRow
              icon="people-outline"
              label="Excluded contacts"
              sub={EXCLUSION_META.lastSeenExceptions.subtitle}
              value={`${lastSeenExceptionCount} excluded`}
              onPress={openExcluded}
              last
              sairaOnly
            />
          ) : null}
        </SettingsGroup>

        <Gap size={20} />

        <SectionTitle
          icon="radio-outline"
          title="Who can see when I'm online"
          sairaOnly
        />
        <SettingsGroup compact>
          {ONLINE_VISIBILITY_OPTIONS.map((opt, idx) => (
            <OptionRow
              key={opt.value}
              icon={opt.icon}
              label={opt.label}
              sub={opt.hint}
              selected={privacy.onlineStatusVisibility === opt.value}
              disabled={saving}
              onPress={() => void selectOnline(opt.value)}
              last={idx === ONLINE_VISIBILITY_OPTIONS.length - 1}
            />
          ))}
        </SettingsGroup>

        <PrivacyFootnote text="Selecting Same as last seen matches your online indicator to the audience chosen above." />
      </ScrollView>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  retryWrap: {
    marginTop: 10,
  },
});
