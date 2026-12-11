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
import { StatusUpdatesSkeleton } from "../../components/privacy/PrivacySkeletons";
import {
  EXCLUSION_META,
  STATUS_VISIBILITY_OPTIONS,
} from "../../components/privacy/privacyConfig";
import type { StatusVisibilityLevel } from "../../lib/api/privacy.api";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import { getBottomContentPadding } from "../../theme/layout";

export default function PrivacyStatusScreen() {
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
  const excludedCount = privacy.statusExceptions?.length ?? 0;
  const includedCount = privacy.statusIncluded?.length ?? 0;

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/privacy" as never);
    }
    return true;
  }, [router]);

  const openContacts = useCallback(
    (field: "statusExceptions" | "statusIncluded") => {
      if (navBusyRef.current) return;
      navBusyRef.current = true;
      router.push(`/settings/privacy-contacts?field=${field}` as never);
      setTimeout(() => {
        navBusyRef.current = false;
      }, 450);
    },
    [router],
  );

  useFocusEffect(
    useCallback(() => {
      void privacyStore.loadAll({ refresh: false });
      const sub = BackHandler.addEventListener("hardwareBackPress", handleBack);
      return () => sub.remove();
    }, [handleBack]),
  );

  const selectStatusAudience = useCallback(
    async (value: StatusVisibilityLevel) => {
      const ok = await privacyStore.setPrivacy("statusVisibility", value);
      if (ok) flashSaved();
    },
    [flashSaved],
  );

  if (initialLoading) {
    return <StatusUpdatesSkeleton />;
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        title="Status updates"
        subtitle="Audience for status stories & custom status"
        icon="sparkles-outline"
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
              text={saveError || error || "Failed to load status privacy."}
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
          icon="sparkles-outline"
          title="Single source of truth"
          text="Your Status updates audience controls who can view both your status updates and the Custom Status shown in Contact Info."
        />

        <Gap size={20} />

        <SectionTitle
          icon="people-outline"
          title="Who can see my status updates"
          sairaOnly
        />
        <SettingsGroup compact>
          {STATUS_VISIBILITY_OPTIONS.map((opt, idx) => (
            <OptionRow
              key={opt.value}
              icon={opt.icon}
              label={opt.label}
              sub={opt.hint}
              selected={privacy.statusVisibility === opt.value}
              disabled={saving}
              onPress={() => void selectStatusAudience(opt.value)}
              last={idx === STATUS_VISIBILITY_OPTIONS.length - 1}
            />
          ))}
        </SettingsGroup>

        <Gap size={20} />

        <SectionTitle icon="list-outline" title="Contact lists" sairaOnly />
        <SettingsGroup compact>
          <NavRow
            icon="person-remove-outline"
            label="Excluded contacts"
            sub={EXCLUSION_META.statusExceptions.subtitle}
            value={`${excludedCount} excluded`}
            onPress={() => openContacts("statusExceptions")}
            sairaOnly
          />
          <NavRow
            icon="checkmark-circle-outline"
            label="Selected contacts"
            sub={EXCLUSION_META.statusIncluded.subtitle}
            value={`${includedCount} selected`}
            onPress={() => openContacts("statusIncluded")}
            last
            sairaOnly
          />
        </SettingsGroup>

        <PrivacyFootnote text="Changes apply across mobile and web Contact Info without altering your saved Custom Status text." />
      </ScrollView>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  retryWrap: {
    marginTop: 10,
  },
});
