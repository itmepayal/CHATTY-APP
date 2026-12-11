import React from "react";
import { StatusBar } from "expo-status-bar";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { GiftSkeletonBlock } from "../gifts/GiftSkeletonBlock";
import { Gap, SettingsGroup, useSettingsStyles } from "../settings/settings";
import { usePalette } from "../ui";
import { getBottomContentPadding } from "../../theme/layout";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

export function SkeletonBone({
  width,
  height,
  radius = RADIUS.global,
  style,
}: {
  width: number | `${number}%`;
  height: number;
  radius?: number;
  style?: object;
}) {
  const p = usePalette();
  return (
    <GiftSkeletonBlock
      style={[{ width, height, borderRadius: radius }, style]}
      baseColor={alpha(p.muted, p.isDarkBg ? 0.2 : 0.14)}
      shimmerColor={alpha(p.text, p.isDarkBg ? 0.1 : 0.08)}
    />
  );
}

/** Exact structural match to ScreenHeader from settings.tsx (used in Account & Security). */
export function PrivacyHeaderSkeleton({
  hasPill = false,
  titleWidth = 148,
  subtitleWidth = 188,
  accessibilityLabel = "Loading screen",
}: {
  hasPill?: boolean;
  titleWidth?: number;
  subtitleWidth?: number;
  accessibilityLabel?: string;
}) {
  const s = useSettingsStyles();
  return (
    <View
      style={s.header}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy: true }}
    >
      <View style={s.backBtn}>
        <SkeletonBone width={16} height={16} radius={RADIUS.full} />
      </View>
      <View style={s.headerIcon}>
        <SkeletonBone width={20} height={20} radius={6} />
      </View>
      <View style={[s.headerText, { gap: 5 }]}>
        <SkeletonBone width={titleWidth} height={18} radius={6} />
        <SkeletonBone width={subtitleWidth} height={12} radius={5} />
      </View>
      {hasPill ? <SkeletonBone width={84} height={32} radius={RADIUS.global} /> : null}
    </View>
  );
}

export function SkeletonSectionTitle({
  width = 132,
  hasHint = false,
}: {
  width?: number;
  hasHint?: boolean;
}) {
  const s = useSettingsStyles();
  return (
    <View style={s.sectionRow}>
      <View style={s.sectionLeft}>
        <SkeletonBone width={15} height={15} radius={4} />
        <SkeletonBone width={width} height={14} radius={5} />
      </View>
      {hasHint ? <SkeletonBone width={54} height={11} radius={4} /> : null}
    </View>
  );
}

export function SkeletonSettingRow({
  last = false,
  trailing = "chevron",
  showIcon = true,
  hasSubtitle = true,
  compact = true,
}: {
  last?: boolean;
  trailing?: "chevron" | "toggle" | "radio" | "pill" | "none";
  showIcon?: boolean;
  hasSubtitle?: boolean;
  compact?: boolean;
}) {
  const s = useSettingsStyles();
  return (
    <View
      style={[
        s.setting,
        compact && s.settingCompact,
        !last && s.settingDivider,
      ]}
    >
      <View style={s.settingHead}>
        {showIcon ? <SkeletonBone width={34} height={34} radius={RADIUS.global} /> : null}
        <View style={[s.settingText, { gap: hasSubtitle ? 6 : 0 }]}>
          <SkeletonBone width={hasSubtitle ? "54%" : "46%"} height={14} radius={5} />
          {hasSubtitle ? <SkeletonBone width="82%" height={11} radius={4} /> : null}
        </View>
        {trailing === "toggle" ? (
          <SkeletonBone width={50} height={30} radius={RADIUS.full} />
        ) : trailing === "radio" ? (
          <SkeletonBone width={20} height={20} radius={RADIUS.global} />
        ) : trailing === "pill" ? (
          <SkeletonBone width={68} height={26} radius={RADIUS.global} />
        ) : trailing === "chevron" ? (
          <View style={st.trailingChevron}>
            <SkeletonBone width={46} height={12} radius={4} />
            <SkeletonBone width={10} height={14} radius={4} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function SkeletonIntroCard() {
  const s = useSettingsStyles();
  return (
    <SettingsGroup>
      <View style={s.intro}>
        <SkeletonBone width={42} height={42} radius={RADIUS.global} />
        <View style={[s.introBody, { gap: 7 }]}>
          <SkeletonBone width="52%" height={14} radius={5} />
          <SkeletonBone width="90%" height={12} radius={4} />
        </View>
      </View>
    </SettingsGroup>
  );
}

/** Main Privacy screen skeleton matching Account & Security layout 1:1. */
export function PrivacyScreenSkeleton() {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <PrivacyHeaderSkeleton
        hasPill
        titleWidth={92}
        subtitleWidth={198}
        accessibilityLabel="Loading privacy settings"
      />
      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <SkeletonSectionTitle width={128} />
        <SettingsGroup compact>
          <SkeletonSettingRow trailing="pill" last />
        </SettingsGroup>

        <Gap size={20} />
        <SkeletonSectionTitle width={118} hasHint />
        <SettingsGroup compact>
          <SkeletonSettingRow />
          <SkeletonSettingRow />
          <SkeletonSettingRow />
          <SkeletonSettingRow />
          <SkeletonSettingRow last />
        </SettingsGroup>

        <Gap size={20} />
        <SkeletonSectionTitle width={114} />
        <SettingsGroup compact>
          <SkeletonSettingRow last />
        </SettingsGroup>

        <Gap size={20} />
        <SkeletonSectionTitle width={92} />
        <SettingsGroup compact>
          <SkeletonSettingRow trailing="toggle" />
          <SkeletonSettingRow trailing="toggle" last />
        </SettingsGroup>

        <Gap size={20} />
        <SkeletonSectionTitle width={142} />
        <SettingsGroup compact>
          <SkeletonSettingRow />
          <SkeletonSettingRow last />
        </SettingsGroup>

        <Gap size={20} />
        <SkeletonSectionTitle width={84} />
        <SettingsGroup compact>
          <SkeletonSettingRow trailing="pill" />
          <SkeletonSettingRow />
          <SkeletonSettingRow last />
        </SettingsGroup>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Screen-specific skeleton for audience option screens (Last Seen, Photo, About, Groups, Messaging). */
export function PrivacyDetailSkeleton({
  optionCount = 4,
  hasSecondaryCard = false,
  secondaryOptionCount = 2,
  titleWidth = 140,
  subtitleWidth = 196,
}: {
  optionCount?: number;
  hasSecondaryCard?: boolean;
  secondaryOptionCount?: number;
  titleWidth?: number;
  subtitleWidth?: number;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <PrivacyHeaderSkeleton
        hasPill
        titleWidth={titleWidth}
        subtitleWidth={subtitleWidth}
        accessibilityLabel="Loading privacy detail"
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
        <SkeletonSectionTitle width={132} hasHint />
        <SettingsGroup compact>
          {Array.from({ length: optionCount }, (_, i) => (
            <SkeletonSettingRow
              key={i}
              trailing="radio"
              compact={false}
              last={i === optionCount - 1}
            />
          ))}
        </SettingsGroup>

        {hasSecondaryCard ? (
          <>
            <Gap size={20} />
            <SkeletonSectionTitle width={120} />
            <SettingsGroup compact>
              {Array.from({ length: secondaryOptionCount }, (_, i) => (
                <SkeletonSettingRow
                  key={i}
                  trailing="radio"
                  compact={false}
                  last={i === secondaryOptionCount - 1}
                />
              ))}
            </SettingsGroup>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Screen-specific skeleton for Status Updates Privacy screen. */
export function StatusUpdatesSkeleton() {
  return (
    <PrivacyDetailSkeleton
      optionCount={3}
      hasSecondaryCard
      secondaryOptionCount={1}
      titleWidth={136}
      subtitleWidth={210}
    />
  );
}

/** Screen-specific skeleton for Badge Visibility screen. */
export function BadgeVisibilitySkeleton() {
  return (
    <PrivacyDetailSkeleton
      optionCount={3}
      titleWidth={134}
      subtitleWidth={204}
    />
  );
}

/** Screen-specific skeleton for Excluded / Selected Contacts selection screen & modal. */
export function ContactSelectionSkeleton({
  includeHeader = true,
  rowCount = 6,
}: {
  includeHeader?: boolean;
  rowCount?: number;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();

  const body = (
    <>
      <View style={[st.controls, { borderBottomColor: p.line }]}>
        <SkeletonBone width="100%" height={48} radius={RADIUS.global} />
        <View style={st.metaRow}>
          <SkeletonBone width={132} height={28} radius={RADIUS.full} />
          <View style={st.metaBtns}>
            <SkeletonBone width={84} height={44} radius={RADIUS.full} />
            <SkeletonBone width={92} height={44} radius={RADIUS.full} />
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <SkeletonSectionTitle width={120} hasHint />
        <SettingsGroup compact>
          {Array.from({ length: rowCount }, (_, i) => (
            <View
              key={i}
              style={[
                s.setting,
                s.settingCompact,
                i < rowCount - 1 && s.settingDivider,
              ]}
            >
              <View style={s.settingHead}>
                <SkeletonBone width={42} height={42} radius={RADIUS.global} />
                <View style={[s.settingText, { gap: 6 }]}>
                  <SkeletonBone width={i % 2 === 0 ? "58%" : "46%"} height={14} radius={5} />
                  <SkeletonBone width="36%" height={11} radius={4} />
                </View>
                <SkeletonBone width={24} height={24} radius={RADIUS.global} />
              </View>
            </View>
          ))}
        </SettingsGroup>
      </ScrollView>

      {includeHeader ? (
        <View style={[s.footer, { flexDirection: "row", paddingBottom: Math.max(insets.bottom, 12) }]}>
          <SkeletonBone width="44%" height={48} radius={RADIUS.global} />
          <SkeletonBone width="52%" height={48} radius={RADIUS.global} />
        </View>
      ) : null}
    </>
  );

  if (!includeHeader) {
    return (
      <View style={{ flex: 1 }} accessibilityLabel="Loading contacts" accessibilityState={{ busy: true }}>
        {body}
      </View>
    );
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <PrivacyHeaderSkeleton
        titleWidth={168}
        subtitleWidth={210}
        accessibilityLabel="Loading contact selection"
      />
      {body}
    </SafeAreaView>
  );
}

/** Screen-specific skeleton for Blocked Contacts screen & modal. */
export function BlockedContactsSkeleton({
  includeHeader = true,
  includeControls = true,
  rowCount = 4,
}: {
  includeHeader?: boolean;
  includeControls?: boolean;
  rowCount?: number;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();

  const body = (
    <>
      {includeControls ? (
        <View style={[st.controls, { borderBottomColor: p.line }]}>
          <SkeletonSectionTitle width={116} hasHint />
          <SkeletonBone width="100%" height={44} radius={RADIUS.global} />
          <SkeletonBone width="100%" height={44} radius={RADIUS.global} />
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <SettingsGroup compact>
          {Array.from({ length: rowCount }, (_, i) => (
            <View
              key={i}
              style={[
                s.setting,
                s.settingCompact,
                i < rowCount - 1 && s.settingDivider,
              ]}
            >
              <View style={s.settingHead}>
                <SkeletonBone width={42} height={42} radius={RADIUS.global} />
                <View style={[s.settingText, { gap: 6 }]}>
                  <SkeletonBone width={i % 2 === 0 ? "58%" : "48%"} height={14} radius={5} />
                  <SkeletonBone width="40%" height={11} radius={4} />
                </View>
                <SkeletonBone width={84} height={38} radius={RADIUS.global} />
              </View>
            </View>
          ))}
        </SettingsGroup>
      </ScrollView>
    </>
  );

  if (!includeHeader) {
    return (
      <View style={{ flex: 1 }} accessibilityLabel="Loading blocked contacts" accessibilityState={{ busy: true }}>
        {body}
      </View>
    );
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <PrivacyHeaderSkeleton
        hasPill
        titleWidth={146}
        subtitleWidth={184}
        accessibilityLabel="Loading blocked contacts"
      />
      {body}
    </SafeAreaView>
  );
}

/** Screen-specific skeleton for PIN Setup / Change PIN / Disable PIN. */
export function PinSetupSkeleton({ includeHeader = true }: { includeHeader?: boolean }) {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      {includeHeader ? (
        <PrivacyHeaderSkeleton
          hasPill
          titleWidth={136}
          subtitleWidth={186}
          accessibilityLabel="Loading PIN setup"
        />
      ) : null}
      <View
        style={[
          st.pinWrap,
          { paddingBottom: getBottomContentPadding(insets.bottom, 20, 24) },
        ]}
        accessibilityLabel="Loading PIN keypad"
        accessibilityState={{ busy: true }}
      >
        <View style={st.pinCenter}>
          <SkeletonBone width={84} height={84} radius={RADIUS.global} />
          <SkeletonBone width={180} height={21} radius={6} style={{ marginTop: 14 }} />
          <SkeletonBone width={236} height={13} radius={5} style={{ marginTop: 8 }} />
          <View style={st.dotsRow}>
            {[0, 1, 2, 3].map((idx) => (
              <SkeletonBone key={idx} width={52} height={58} radius={RADIUS.global} />
            ))}
          </View>
        </View>

        <View style={st.keypad}>
          {[0, 1, 2, 3].map((row) => (
            <View key={row} style={st.keyRow}>
              {[0, 1, 2].map((col) => (
                <SkeletonBone
                  key={col}
                  width={84}
                  height={62}
                  radius={RADIUS.global}
                />
              ))}
            </View>
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
}

/** Screen-specific skeleton for App Lock PIN Verification screen. */
export function PinVerificationSkeleton() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView
      style={[
        st.pinWrap,
        {
          backgroundColor: p.bg,
          paddingTop: 28,
          paddingBottom: getBottomContentPadding(insets.bottom, 20, 24),
        },
      ]}
      edges={["top", "bottom"]}
      accessibilityLabel="Verifying App Lock PIN"
      accessibilityState={{ busy: true }}
    >
      <View style={st.pinCenter}>
        <SkeletonBone width={76} height={76} radius={RADIUS.global} />
        <SkeletonBone width={172} height={22} radius={6} style={{ marginTop: 16 }} />
        <SkeletonBone width={244} height={14} radius={5} style={{ marginTop: 8 }} />
        <View style={st.dotsRow}>
          {[0, 1, 2, 3].map((idx) => (
            <SkeletonBone key={idx} width={52} height={58} radius={RADIUS.global} />
          ))}
        </View>
      </View>

      <View style={st.keypad}>
        {[0, 1, 2, 3].map((row) => (
          <View key={row} style={st.keyRow}>
            {[0, 1, 2].map((col) => (
              <SkeletonBone
                key={col}
                width={76}
                height={68}
                radius={RADIUS.global}
              />
            ))}
          </View>
        ))}
      </View>

      <SkeletonBone width={96} height={16} radius={5} />
    </SafeAreaView>
  );
}

/** Screen-specific skeleton for Biometric Authentication settings. */
export function BiometricSettingsSkeleton() {
  return (
    <PrivacyDetailSkeleton
      optionCount={2}
      titleWidth={164}
      subtitleWidth={210}
    />
  );
}

/** Screen-specific skeleton for Auto-Lock Preferences screen. */
export function AutoLockSkeleton() {
  return (
    <PrivacyDetailSkeleton
      optionCount={6}
      titleWidth={144}
      subtitleWidth={198}
    />
  );
}

const st = StyleSheet.create({
  trailingChevron: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  controls: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  metaBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  pinWrap: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
    justifyContent: "space-between",
    alignItems: "center",
  },
  pinCenter: {
    alignItems: "center",
    width: "100%",
  },
  dotsRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 22,
  },
  keypad: {
    width: "100%",
    maxWidth: 320,
    gap: 10,
  },
  keyRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
  },
});
