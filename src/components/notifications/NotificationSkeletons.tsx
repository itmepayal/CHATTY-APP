import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Gap, SettingsGroup, useSettingsStyles } from "../settings/settings";
import { usePalette } from "../ui";
import {
  PrivacyHeaderSkeleton,
  SkeletonBone,
  SkeletonIntroCard,
  SkeletonSectionTitle,
  SkeletonSettingRow,
} from "../privacy/PrivacySkeletons";
import { getBottomContentPadding } from "../../theme/layout";
import { RADIUS } from "../../theme/radius";

export function NotificationRowSkeleton({ last = false }: { last?: boolean }) {
  const s = useSettingsStyles();
  return (
    <View style={[s.setting, s.settingCompact, !last && s.settingDivider]}>
      <View style={st.rowTop}>
        <SkeletonBone width={36} height={36} radius={RADIUS.global} />
        <View style={st.rowBody}>
          <View style={st.titleRow}>
            <SkeletonBone width="62%" height={14} radius={5} />
            <SkeletonBone width={28} height={28} radius={RADIUS.global} />
          </View>
          <SkeletonBone width="86%" height={11} radius={4} />
          <View style={st.metaRow}>
            <SkeletonBone width={58} height={16} radius={RADIUS.full} />
            <SkeletonBone width={44} height={11} radius={4} />
          </View>
        </View>
      </View>
    </View>
  );
}

/** Grouped skeleton rows used for section-matched placeholders and pagination. */
export function NotificationSkeletons({ count = 4 }: { count?: number }) {
  return (
    <SettingsGroup compact>
      {Array.from({ length: count }, (_, idx) => (
        <NotificationRowSkeleton key={idx} last={idx === count - 1} />
      ))}
    </SettingsGroup>
  );
}

/** Pagination skeleton matching grouped notification rows when loading older items. */
export function NotificationPaginationSkeleton() {
  return (
    <View
      style={st.paginationWrap}
      accessibilityLabel="Loading older notifications"
      accessibilityState={{ busy: true }}
    >
      <SkeletonSectionTitle width={96} />
      <NotificationSkeletons count={2} />
    </View>
  );
}

/** 100% screen-matched skeleton for initial Notifications load (matches Account & Security). */
export function NotificationScreenSkeleton() {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <PrivacyHeaderSkeleton
        hasPill
        titleWidth={128}
        subtitleWidth={146}
        accessibilityLabel="Loading notifications"
      />

      {/* Category filter strip skeleton matching filterBar height */}
      <View
        style={[
          st.filterBar,
          { borderBottomColor: p.line, backgroundColor: p.bg },
        ]}
      >
        {[52, 74, 62, 54, 68].map((w, idx) => (
          <SkeletonBone
            key={idx}
            width={w}
            height={32}
            radius={RADIUS.global}
          />
        ))}
      </View>

      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View
          accessibilityLabel="Loading notifications"
          accessibilityState={{ busy: true }}
        >
          <SkeletonSectionTitle width={96} />
          <SettingsGroup compact>
            <SkeletonSettingRow trailing="pill" />
            <SkeletonSettingRow trailing="chevron" last />
          </SettingsGroup>

          <Gap size={20} />

          <SkeletonSectionTitle width={132} hasHint />
          <NotificationSkeletons count={5} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** 100% screen-matched skeleton for Sounds & Notifications preferences screen. */
export function NotificationSettingsSkeleton() {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <PrivacyHeaderSkeleton
        hasPill
        titleWidth={178}
        subtitleWidth={224}
        accessibilityLabel="Loading notification preferences"
      />
      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <SkeletonIntroCard />

        <Gap size={20} />

        <SkeletonSectionTitle width={124} />
        <SettingsGroup compact>
          <SkeletonSettingRow trailing="toggle" />
          <SkeletonSettingRow trailing="toggle" />
          <SkeletonSettingRow trailing="chevron" last />
        </SettingsGroup>

        <Gap size={20} />

        <SkeletonSectionTitle width={138} />
        <SettingsGroup compact>
          <SkeletonSettingRow trailing="toggle" />
          <SkeletonSettingRow trailing="toggle" />
          <SkeletonSettingRow trailing="toggle" last />
        </SettingsGroup>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  rowTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  filterBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  paginationWrap: {
    marginTop: 4,
  },
});
