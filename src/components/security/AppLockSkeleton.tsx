import React from "react";
import { StatusBar } from "expo-status-bar";
import { ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Gap, SettingsGroup, useSettingsStyles } from "../settings/settings";
import { usePalette } from "../ui";
import {
  PrivacyHeaderSkeleton,
  SkeletonIntroCard,
  SkeletonSectionTitle,
  SkeletonSettingRow,
} from "../privacy/PrivacySkeletons";
import { getBottomContentPadding } from "../../theme/layout";

export function AppLockSkeleton() {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <PrivacyHeaderSkeleton
        hasPill
        titleWidth={132}
        subtitleWidth={210}
        accessibilityLabel="Loading App Lock settings"
      />
      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View
          accessibilityLabel="Loading App Lock settings"
          accessibilityState={{ busy: true }}
        >
          <SkeletonIntroCard />

          <Gap size={20} />
          <SkeletonSectionTitle width={128} />
          <SettingsGroup compact>
            <SkeletonSettingRow trailing="pill" />
            <SkeletonSettingRow trailing="pill" />
            <SkeletonSettingRow trailing="pill" last />
          </SettingsGroup>

          <Gap size={20} />
          <SkeletonSectionTitle width={114} />
          <SettingsGroup compact>
            <SkeletonSettingRow trailing="toggle" />
            <SkeletonSettingRow />
            <SkeletonSettingRow last />
          </SettingsGroup>

          <Gap size={20} />
          <SkeletonSectionTitle width={118} />
          <SettingsGroup compact>
            <SkeletonSettingRow last />
          </SettingsGroup>

          <Gap size={20} />
          <SkeletonSectionTitle width={92} hasHint />
          <SettingsGroup compact>
            <SkeletonSettingRow last />
          </SettingsGroup>

          <Gap size={20} />
          <SkeletonSectionTitle width={104} />
          <SettingsGroup compact>
            <SkeletonSettingRow last />
          </SettingsGroup>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
