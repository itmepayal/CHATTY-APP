import React, { useCallback } from "react";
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
  ScreenHeader,
  SectionTitle,
  SettingsGroup,
  SUCCESS,
  ToggleRow,
  useFlash,
  useSettingsStyles,
} from "../../components/settings/settings";
import { usePalette } from "../../components/ui";
import { PrivacyFootnote } from "../../components/privacy/PrivacyFootnote";
import { PrivacyDetailSkeleton } from "../../components/privacy/PrivacySkeletons";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import { getBottomContentPadding } from "../../theme/layout";

export default function PrivacyMessagingScreen() {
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

  const initialLoading = loading && !isLoaded;
  const saving = savingCount > 0;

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
      void privacyStore.loadAll({ refresh: false });
      const sub = BackHandler.addEventListener("hardwareBackPress", handleBack);
      return () => sub.remove();
    }, [handleBack]),
  );

  const updateToggle = useCallback(
    async (key: "readReceipts" | "typingIndicator", value: boolean) => {
      const ok = await privacyStore.setPrivacy(key, value);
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
        title="Messaging"
        subtitle="Read receipts and real-time typing activity"
        icon="chatbubble-ellipses-outline"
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
              text={saveError || error || "Failed to load messaging privacy."}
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
          icon="checkmark-done-outline"
          title="Reciprocal messaging signals"
          text="When Read receipts are turned off, you won't send or receive read checkmarks in one-to-one chats. Group chats always show read receipts."
        />

        <Gap size={20} />

        <SectionTitle
          icon="chatbubble-outline"
          title="Conversation indicators"
          sairaOnly
        />
        <SettingsGroup compact>
          <ToggleRow
            icon="checkmark-done-outline"
            label="Read receipts"
            sub="Send blue checkmarks after opening incoming direct messages"
            value={Boolean(privacy.readReceipts)}
            onValueChange={(v) => void updateToggle("readReceipts", v)}
            disabled={saving}
          />
          <ToggleRow
            icon="ellipsis-horizontal-circle-outline"
            label="Typing indicator"
            sub="Broadcast live typing indicators when composing replies"
            value={Boolean(privacy.typingIndicator)}
            onValueChange={(v) => void updateToggle("typingIndicator", v)}
            disabled={saving}
            last
          />
        </SettingsGroup>

        <PrivacyFootnote text="Changes take effect immediately across new message events." />
      </ScrollView>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  retryWrap: {
    marginTop: 10,
  },
});
