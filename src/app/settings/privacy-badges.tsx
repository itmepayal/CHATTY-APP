import React, { useCallback, useState } from "react";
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
import { BadgeVisibilitySkeleton } from "../../components/privacy/PrivacySkeletons";
import { BADGE_VISIBILITY_OPTIONS } from "../../components/privacy/privacyConfig";
import type { BadgeVisibility } from "../../lib/api/badges.api";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";
import { getBottomContentPadding } from "../../theme/layout";

export default function PrivacyBadgesScreen() {
  const router = useRouter();
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const {
    visibility,
    loadingMine,
    updatingVisibility,
    loadedAt,
    errors,
  } = useBadgesStore();
  const [refreshing, setRefreshing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedFlash, flashSaved] = useFlash(1800);

  const isLoaded = loadedAt.mine > 0;
  const initialLoading = loadingMine && !isLoaded && !errors.mine;

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/privacy" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      void badgesStore.loadMine(true);
      const sub = BackHandler.addEventListener("hardwareBackPress", handleBack);
      return () => sub.remove();
    }, [handleBack]),
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await badgesStore.loadMine(true);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleSelect = useCallback(
    async (next: BadgeVisibility) => {
      if (updatingVisibility || next === visibility) return;
      setSaveError(null);
      try {
        await badgesStore.setVisibility(next);
        flashSaved();
      } catch (err) {
        setSaveError(
          err instanceof Error
            ? err.message
            : "Could not update badge visibility.",
        );
      }
    },
    [flashSaved, updatingVisibility, visibility],
  );

  if (initialLoading) {
    return <BadgeVisibilitySkeleton />;
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        title="Badge visibility"
        subtitle="Control who sees your achievement badges"
        icon="ribbon-outline"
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
            onRefresh={() => void handleRefresh()}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {errors.mine || saveError ? (
          <>
            <Banner
              tone="danger"
              text={saveError || errors.mine || "Failed to load badge privacy."}
              sairaOnly
            />
            {!isLoaded ? (
              <View style={localStyles.retryWrap}>
                <ActionButton
                  label="Retry"
                  icon="refresh-outline"
                  variant="ghost"
                  onPress={() => void handleRefresh()}
                />
              </View>
            ) : null}
            <Gap size={16} />
          </>
        ) : null}

        <IntroCard
          icon="medal-outline"
          title="Achievement showcase"
          text="Your featured and earned badges appear on your profile and Contact Info according to this setting."
        />

        <Gap size={20} />

        <SectionTitle
          icon="eye-outline"
          title="Who can view badges"
          sairaOnly
        />
        <SettingsGroup compact>
          {BADGE_VISIBILITY_OPTIONS.map((opt, idx) => (
            <OptionRow
              key={opt.value}
              icon={opt.icon}
              label={opt.label}
              sub={opt.description}
              selected={visibility === opt.value}
              disabled={updatingVisibility}
              onPress={() => void handleSelect(opt.value)}
              last={idx === BADGE_VISIBILITY_OPTIONS.length - 1}
            />
          ))}
        </SettingsGroup>

        <PrivacyFootnote text="Changing badge visibility immediately updates what contacts and visitors see on your profile." />
      </ScrollView>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  retryWrap: {
    marginTop: 10,
  },
});
