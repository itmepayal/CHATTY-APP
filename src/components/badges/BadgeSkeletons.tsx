import React from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { GiftSkeletonBlock } from "../gifts/GiftSkeletonBlock";
import { SectionTitle, SettingsGroup } from "../settings/settings";
import type { UiPalette } from "../ui";

function Block({
  p,
  style,
}: {
  p: UiPalette;
  style: React.ComponentProps<typeof GiftSkeletonBlock>["style"];
}) {
  return (
    <GiftSkeletonBlock
      style={style}
      baseColor={p.surface}
      shimmerColor={alpha(p.text, 0.08)}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  Building blocks that mirror the Badges screen                              */
/* -------------------------------------------------------------------------- */

function SectionTitleSkeleton({
  p,
  width = 128,
}: {
  p: UiPalette;
  width?: number;
}) {
  return (
    <View style={s.sectionTitle}>
      <View style={s.sectionTitleLeft}>
        <Block p={p} style={s.sectionIcon} />
        <Block p={p} style={{ width, height: 14, borderRadius: 6 }} />
      </View>
      <Block p={p} style={{ width: 48, height: 10, borderRadius: 5 }} />
    </View>
  );
}

/** One placeholder for a Setting row: leading tile, text lines and a value pill. */
function SettingRowSkeleton({
  p,
  last,
  sub = true,
  progress,
  pill = true,
}: {
  p: UiPalette;
  last?: boolean;
  sub?: boolean;
  progress?: boolean;
  pill?: boolean;
}) {
  return (
    <View
      style={[
        s.settingRow,
        !last && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: p.line,
        },
      ]}
    >
      <Block p={p} style={s.settingIcon} />
      <View style={s.settingCopy}>
        <Block p={p} style={{ width: "52%", height: 12, borderRadius: 5 }} />
        {sub ? (
          <Block p={p} style={{ width: "76%", height: 10, borderRadius: 5 }} />
        ) : null}
        {progress ? <Block p={p} style={s.settingProgress} /> : null}
      </View>
      {pill ? (
        <Block p={p} style={s.settingPill} />
      ) : (
        <Block p={p} style={s.settingChevron} />
      )}
    </View>
  );
}

function ChipRowSkeleton({
  p,
  widths,
  height = 34,
}: {
  p: UiPalette;
  widths: number[];
  height?: number;
}) {
  return (
    <View style={s.chipRow}>
      {widths.map((width, index) => (
        <Block
          key={index}
          p={p}
          style={{ width, height, borderRadius: RADIUS.global }}
        />
      ))}
    </View>
  );
}

function CategoriesSkeleton({ p }: { p: UiPalette }) {
  return (
    <View style={s.section}>
      <SectionTitleSkeleton p={p} width={92} />
      <ChipRowSkeleton p={p} widths={[62, 108, 84, 96]} height={38} />
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Shared exports                                                             */
/* -------------------------------------------------------------------------- */

export function BadgesHeaderSkeleton({ p }: { p: UiPalette }) {
  return (
    <View
      style={[
        s.headerBar,
        { backgroundColor: p.bg, borderBottomColor: p.line },
      ]}
    >
      <Block p={p} style={s.headerBack} />
      <Block p={p} style={s.headerIcon} />
      <View style={s.headerTextCol}>
        <Block p={p} style={s.headerTitle} />
        <Block p={p} style={s.headerSubtitle} />
      </View>
      <Block p={p} style={s.headerPill} />
    </View>
  );
}

export function BadgesCategoryTabsSkeleton({ p }: { p: UiPalette }) {
  return (
    <View
      style={[s.tabsBar, { backgroundColor: p.surface, borderColor: p.line }]}
    >
      {[84, 78, 86, 68, 92].map((width, idx) => (
        <Block key={idx} p={p} style={[s.tabChip, { width }]} />
      ))}
    </View>
  );
}

export function FeaturedBadgeSkeleton({ p }: { p: UiPalette }) {
  return (
    <View style={s.section}>
      <SectionTitleSkeleton p={p} width={112} />
      <SettingsGroup compact style={s.group}>
        <SettingRowSkeleton p={p} />
        <SettingRowSkeleton p={p} sub={false} pill={false} last />
      </SettingsGroup>
    </View>
  );
}

export function BadgeSummaryDashboardSkeleton({ p }: { p: UiPalette }) {
  return (
    <SettingsGroup
      compact
      style={[s.summaryCard, { backgroundColor: p.card, borderColor: p.line }]}
    >
      <View style={s.summaryTop}>
        <Block p={p} style={{ width: 132, height: 14, borderRadius: 6 }} />
        <Block
          p={p}
          style={{ width: 58, height: 22, borderRadius: RADIUS.full }}
        />
      </View>
      <View style={s.statsGrid}>
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <Block key={idx} p={p} style={s.statTile} />
        ))}
      </View>
      <Block p={p} style={s.progressBar} />
      <View style={s.summaryFooter}>
        <Block p={p} style={{ width: "56%", height: 11, borderRadius: 5 }} />
        <Block
          p={p}
          style={{ width: 64, height: 18, borderRadius: RADIUS.full }}
        />
      </View>
    </SettingsGroup>
  );
}

/** Mirrors the 3-column badge card grid (2 columns on very small screens). */
export function BadgeGridSkeleton({
  p,
  cardWidth,
  count = 6,
}: {
  p: UiPalette;
  cardWidth?: number;
  count?: number;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const columns = windowWidth < 340 ? 2 : 3;
  const width =
    cardWidth ??
    Math.floor(
      (Math.min(windowWidth, 640) - 32 - 10 * (columns - 1)) / columns,
    );

  return (
    <View
      style={s.badgeGrid}
      accessibilityLabel="Loading badges"
      accessibilityState={{ busy: true }}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={[
            s.badgeCard,
            { width, backgroundColor: p.card, borderColor: p.line },
          ]}
        >
          <Block p={p} style={s.badgeArt} />
          <Block p={p} style={{ width: "80%", height: 13, borderRadius: 5 }} />
          <Block p={p} style={{ width: "44%", height: 12, borderRadius: 5 }} />
          <Block
            p={p}
            style={{ width: "58%", height: 18, borderRadius: RADIUS.full }}
          />
        </View>
      ))}
    </View>
  );
}

export function AchievementCardsSkeleton({
  p,
  cardWidth,
  count = 4,
}: {
  p: UiPalette;
  cardWidth?: number;
  count?: number;
}) {
  return (
    <View style={s.grid}>
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={[
            s.achievementCard,
            cardWidth ? { width: cardWidth } : { width: "48%" },
            { backgroundColor: p.card, borderColor: p.line },
          ]}
        >
          <Block p={p} style={s.gridArtBox} />
          <Block
            p={p}
            style={{ width: "80%", height: 12, borderRadius: RADIUS.full }}
          />
          <Block
            p={p}
            style={{ width: "92%", height: 10, borderRadius: RADIUS.full }}
          />
          <View style={s.gridPills}>
            <Block
              p={p}
              style={{ width: 52, height: 18, borderRadius: RADIUS.full }}
            />
            <Block
              p={p}
              style={{ width: 54, height: 18, borderRadius: RADIUS.full }}
            />
          </View>
          <Block
            p={p}
            style={{ width: "100%", height: 4, borderRadius: RADIUS.full }}
          />
          <View style={s.achievementFoot}>
            <Block p={p} style={{ width: 42, height: 10, borderRadius: 5 }} />
            <Block p={p} style={{ width: 44, height: 10, borderRadius: 5 }} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Full content placeholder for the dedicated achievements collection screen. */
export function AchievementsScreenSkeleton({
  p,
  cardWidth,
  count = 6,
}: {
  p: UiPalette;
  cardWidth?: number;
  count?: number;
}) {
  return (
    <View
      style={s.achievementsScreen}
      accessibilityLabel="Loading achievements"
      accessibilityState={{ busy: true }}
    >
      <SettingsGroup
        compact
        style={[
          s.achievementSummary,
          { backgroundColor: p.card, borderColor: p.line },
        ]}
      >
        <View style={s.summaryTop}>
          <View style={s.achievementSummaryTitle}>
            <Block p={p} style={s.summaryIcon} />
            <Block p={p} style={{ width: 96, height: 14, borderRadius: 6 }} />
          </View>
          <Block
            p={p}
            style={{ width: 72, height: 30, borderRadius: RADIUS.global }}
          />
        </View>
        <View style={s.achievementStats}>
          {[0, 1, 2, 3].map((item) => (
            <View
              key={item}
              style={[
                s.achievementStat,
                { backgroundColor: p.surface, borderColor: p.line },
              ]}
            >
              <Block p={p} style={{ width: 24, height: 12, borderRadius: 5 }} />
              <Block p={p} style={{ width: 36, height: 9, borderRadius: 5 }} />
            </View>
          ))}
        </View>
        <Block p={p} style={s.achievementProgress} />
        <Block p={p} style={{ width: "58%", height: 11, borderRadius: 5 }} />
      </SettingsGroup>

      <View style={s.achievementSectionTitle}>
        <Block p={p} style={s.sectionIcon} />
        <Block p={p} style={{ width: 116, height: 14, borderRadius: 6 }} />
      </View>
      <Block p={p} style={s.searchField} />
      <ChipRowSkeleton p={p} widths={[58, 86, 104, 72]} height={36} />
      <ChipRowSkeleton p={p} widths={[94, 62, 76, 82]} height={32} />
      <View style={s.achievementGrid}>
        {Array.from({ length: count }).map((_, index) => (
          <View
            key={index}
            style={[
              s.achievementGridCard,
              cardWidth ? { width: cardWidth } : { width: "48%" },
              { backgroundColor: p.card, borderColor: p.line },
            ]}
          >
            <View style={s.achievementCardTop}>
              <Block p={p} style={s.achievementArt} />
              <Block
                p={p}
                style={{ width: 56, height: 18, borderRadius: RADIUS.full }}
              />
            </View>
            <View style={s.achievementCardBody}>
              <Block
                p={p}
                style={{ width: "80%", height: 12, borderRadius: 5 }}
              />
              <Block
                p={p}
                style={{ width: "96%", height: 11, borderRadius: 5 }}
              />
              <Block
                p={p}
                style={{ width: "74%", height: 11, borderRadius: 5 }}
              />
            </View>
            <View style={s.gridPills}>
              <Block
                p={p}
                style={{ width: 48, height: 18, borderRadius: RADIUS.full }}
              />
              <Block
                p={p}
                style={{ width: 54, height: 18, borderRadius: RADIUS.full }}
              />
            </View>
            <View style={[s.achievementCardFooter, { borderTopColor: p.line }]}>
              <Block
                p={p}
                style={{ width: "100%", height: 5, borderRadius: RADIUS.full }}
              />
              <View style={s.achievementFooterMeta}>
                <Block
                  p={p}
                  style={{ width: 48, height: 10, borderRadius: 5 }}
                />
                <Block
                  p={p}
                  style={{ width: 36, height: 10, borderRadius: 5 }}
                />
              </View>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

export function AchievementsOverviewSkeleton({
  p,
  cardWidth,
}: {
  p: UiPalette;
  cardWidth?: number;
}) {
  return (
    <View
      style={s.achievementsOverview}
      accessibilityLabel="Loading achievements overview"
      accessibilityState={{ busy: true }}
    >
      <BadgeSummaryDashboardSkeleton p={p} />
      <SectionTitle
        title="Featured milestones"
        icon="sparkles-outline"
        sairaOnly
      />
      <AchievementCardsSkeleton p={p} cardWidth={cardWidth} count={4} />
      <Block p={p} style={s.ctaSkeleton} />
    </View>
  );
}

/** Mirrors the Achievements tab on the Badges screen. */
export function AchievementListSkeleton({ p }: { p: UiPalette }) {
  return (
    <View
      style={s.screen}
      accessibilityLabel="Loading achievement progress"
      accessibilityState={{ busy: true }}
    >
      <View style={s.section}>
        <SectionTitleSkeleton p={p} width={156} />
        <SettingsGroup compact style={s.group}>
          <SettingRowSkeleton p={p} progress />
          <SettingRowSkeleton p={p} sub={false} />
          <SettingRowSkeleton p={p} sub={false} last />
        </SettingsGroup>
      </View>

      <CategoriesSkeleton p={p} />

      <View style={s.section}>
        <Block p={p} style={s.searchField} />
        <ChipRowSkeleton p={p} widths={[92, 72, 86, 58, 64]} />
      </View>

      {[0, 1].map((item) => (
        <View key={item} style={s.section}>
          <SectionTitleSkeleton p={p} width={item === 0 ? 92 : 108} />
          <SettingsGroup compact style={s.group}>
            <SettingRowSkeleton p={p} progress last />
          </SettingsGroup>
        </View>
      ))}
    </View>
  );
}

export function AchievementDetailSkeleton({ p }: { p: UiPalette }) {
  return (
    <View
      style={s.detailWrap}
      accessibilityLabel="Loading achievement details"
      accessibilityState={{ busy: true }}
    >
      <SettingsGroup
        compact
        style={[
          s.detailHeroCard,
          { backgroundColor: p.card, borderColor: p.line },
        ]}
      >
        <View
          style={[
            s.detailHeroArt,
            { backgroundColor: p.surface, borderColor: p.line },
          ]}
        >
          <Block p={p} style={s.detailArt} />
        </View>
        <View style={s.detailBody}>
          <Block p={p} style={{ width: "62%", height: 20, borderRadius: 8 }} />
          <View style={s.gridPills}>
            {[62, 82, 74].map((width, idx) => (
              <Block
                key={idx}
                p={p}
                style={{ width, height: 24, borderRadius: RADIUS.full }}
              />
            ))}
          </View>
          <Block p={p} style={{ width: "92%", height: 12, borderRadius: 6 }} />
          <Block p={p} style={{ width: "74%", height: 12, borderRadius: 6 }} />
        </View>
      </SettingsGroup>

      <SettingsGroup
        compact
        style={[
          s.detailSectionCard,
          { backgroundColor: p.card, borderColor: p.line },
        ]}
      >
        <Block p={p} style={{ width: "78%", height: 12, borderRadius: 6 }} />
        <View
          style={[
            s.detailProgressBox,
            { backgroundColor: p.surface, borderColor: p.line },
          ]}
        >
          <Block p={p} style={{ width: "44%", height: 11, borderRadius: 5 }} />
          <Block
            p={p}
            style={{ width: "100%", height: 7, borderRadius: RADIUS.full }}
          />
          <Block p={p} style={{ width: "68%", height: 11, borderRadius: 5 }} />
        </View>
      </SettingsGroup>

      <View style={s.detailSectionTitle}>
        <Block p={p} style={s.detailSectionIcon} />
        <Block p={p} style={{ width: 112, height: 14, borderRadius: 6 }} />
      </View>
      <SettingsGroup
        compact
        style={[
          s.detailSectionCard,
          { backgroundColor: p.card, borderColor: p.line },
        ]}
      >
        <Block p={p} style={{ width: "92%", height: 12, borderRadius: 5 }} />
        <Block p={p} style={{ width: "82%", height: 12, borderRadius: 5 }} />
        <Block p={p} style={{ width: "66%", height: 12, borderRadius: 5 }} />
        <View style={s.detailRequirementRow}>
          <Block p={p} style={s.detailRowIcon} />
          <Block p={p} style={{ flex: 1, height: 12, borderRadius: 5 }} />
        </View>
      </SettingsGroup>

      <View style={s.detailSectionTitle}>
        <Block p={p} style={s.detailSectionIcon} />
        <Block p={p} style={{ width: 72, height: 14, borderRadius: 6 }} />
      </View>
      <View style={s.detailRewards}>
        {[0, 1, 2].map((item) => (
          <View
            key={item}
            style={[
              s.detailRewardTile,
              { backgroundColor: p.card, borderColor: p.line },
            ]}
          >
            <Block p={p} style={s.detailRewardIcon} />
            <Block
              p={p}
              style={{ width: "68%", height: 13, borderRadius: 5 }}
            />
            <Block
              p={p}
              style={{ width: "78%", height: 10, borderRadius: 5 }}
            />
          </View>
        ))}
      </View>

      <View style={s.detailSectionTitle}>
        <Block p={p} style={s.detailSectionIcon} />
        <Block p={p} style={{ width: 64, height: 14, borderRadius: 6 }} />
      </View>

      <SettingsGroup compact>
        {[0, 1, 2, 3].map((item) => (
          <View
            key={item}
            style={[
              s.detailRow,
              item < 3 && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: p.line,
              },
            ]}
          >
            <Block p={p} style={s.detailRowIcon} />
            <View style={s.detailRowText}>
              <Block
                p={p}
                style={{ width: "36%", height: 11, borderRadius: 5 }}
              />
              <Block
                p={p}
                style={{ width: "64%", height: 12, borderRadius: 5 }}
              />
            </View>
          </View>
        ))}
      </SettingsGroup>
    </View>
  );
}

export function BadgeDetailHeaderSkeleton({
  p,
  onBack,
}: {
  p: UiPalette;
  onBack: () => void;
}) {
  return (
    <View
      style={[
        s.detailHeader,
        { backgroundColor: p.bg, borderBottomColor: p.line },
      ]}
    >
      <Pressable
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel="Go back"
        style={[
          s.detailHeaderIcon,
          { backgroundColor: p.surface, borderColor: p.line },
        ]}
      >
        <Ionicons name="chevron-back" size={22} color={p.text} />
      </Pressable>
      <View
        style={[
          s.detailHeaderIconPlaceholder,
          { backgroundColor: alpha(p.primary, 0.12) },
        ]}
      >
        <Block p={p} style={s.detailHeaderIconBlock} />
      </View>
      <View style={s.detailHeaderText}>
        <Block p={p} style={{ width: "62%", height: 18, borderRadius: 6 }} />
        <Block p={p} style={{ width: "78%", height: 11, borderRadius: 5 }} />
      </View>
    </View>
  );
}

export function BadgeDetailActionSkeleton({
  p,
  bottomInset = 0,
}: {
  p: UiPalette;
  bottomInset?: number;
}) {
  return (
    <View
      style={[
        s.detailActionFooter,
        {
          backgroundColor: p.bg,
          borderTopColor: p.line,
          paddingBottom: Math.max(bottomInset, 12),
        },
      ]}
      accessibilityLabel="Loading badge actions"
      accessibilityState={{ busy: true }}
    >
      <Block p={p} style={s.detailActionButton} />
    </View>
  );
}

/** Mirrors the initial layout of the Badges screen, in the same order. */
export function BadgesOverviewSkeleton({
  p,
  cardWidth,
  showHeader = false,
}: {
  p: UiPalette;
  cardWidth?: number;
  showHeader?: boolean;
}) {
  return (
    <View
      style={s.screen}
      accessibilityLabel="Loading badges and achievements"
      accessibilityState={{ busy: true }}
    >
      {showHeader ? <BadgesHeaderSkeleton p={p} /> : null}

      <View style={s.section}>
        <SectionTitleSkeleton p={p} width={142} />
        <SettingsGroup compact style={s.group}>
          <SettingRowSkeleton p={p} progress />
          <SettingRowSkeleton p={p} />
          <SettingRowSkeleton p={p} />
          <SettingRowSkeleton p={p} />
          <SettingRowSkeleton p={p} last />
        </SettingsGroup>
      </View>

      <FeaturedBadgeSkeleton p={p} />
      <CategoriesSkeleton p={p} />

      <View style={s.section}>
        <SectionTitleSkeleton p={p} width={122} />
        <Block p={p} style={s.searchField} />
        <ChipRowSkeleton p={p} widths={[104, 98, 62, 108]} />
        <ChipRowSkeleton p={p} widths={[92, 72, 86, 58, 64]} />
        <BadgeGridSkeleton p={p} cardWidth={cardWidth} count={6} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  /* badges screen layout */
  screen: { gap: 20 },
  section: { gap: 10 },
  sectionTitle: {
    minHeight: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitleLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionIcon: { width: 16, height: 16, borderRadius: 5 },
  group: { paddingHorizontal: 12 },
  settingRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
  },
  settingIcon: { width: 34, height: 34, borderRadius: RADIUS.global },
  settingCopy: { flex: 1, minWidth: 0, gap: 6 },
  settingProgress: {
    width: "100%",
    height: 6,
    marginTop: 4,
    borderRadius: RADIUS.full,
  },
  settingPill: { width: 54, height: 26, borderRadius: RADIUS.full },
  settingChevron: { width: 16, height: 16, borderRadius: 5 },
  chipRow: { flexDirection: "row", gap: 8, overflow: "hidden" },
  searchField: { width: "100%", height: 44, borderRadius: RADIUS.global },
  badgeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  badgeCard: {
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 10,
    alignItems: "center",
    gap: 7,
  },
  badgeArt: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.global,
    marginTop: 4,
  },

  /* header and tabs */
  headerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  headerBack: { width: 40, height: 40, borderRadius: RADIUS.global },
  headerIcon: { width: 40, height: 40, borderRadius: RADIUS.global },
  headerTextCol: { flex: 1, gap: 6 },
  headerTitle: { width: 156, height: 16, borderRadius: 6 },
  headerSubtitle: { width: 132, height: 11, borderRadius: 5 },
  headerPill: { width: 64, height: 32, borderRadius: RADIUS.global },
  tabsBar: {
    flexDirection: "row",
    alignItems: "center",
    padding: 3,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    gap: 4,
    overflow: "hidden",
  },
  tabChip: { height: 36, borderRadius: RADIUS.global },

  /* achievements */
  achievementsOverview: { gap: 14 },
  achievementsScreen: { gap: 12, marginBottom: 12 },
  achievementSummary: { padding: 12, gap: 10 },
  achievementSummaryTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  summaryIcon: { width: 16, height: 16, borderRadius: 5 },
  achievementStats: { flexDirection: "row", gap: 6 },
  achievementStat: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  achievementProgress: { width: "100%", height: 5, borderRadius: RADIUS.full },
  achievementSectionTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 20,
  },
  achievementGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  achievementGridCard: {
    minHeight: 192,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 11,
    gap: 8,
    justifyContent: "space-between",
  },
  achievementCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  achievementArt: { width: 42, height: 42, borderRadius: RADIUS.global },
  achievementCardBody: { gap: 6, minHeight: 65, justifyContent: "center" },
  achievementCardFooter: {
    paddingTop: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  achievementFooterMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  summaryCard: { padding: 12, gap: 10 },
  summaryTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 8,
  },
  statTile: { width: "31.8%", height: 54, borderRadius: RADIUS.global },
  progressBar: { width: "100%", height: 6, borderRadius: RADIUS.full },
  summaryFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  gridArtBox: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.global,
    marginTop: 2,
  },
  gridPills: { flexDirection: "row", gap: 6, justifyContent: "center" },
  achievementCard: {
    minHeight: 192,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 10,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 7,
  },
  achievementFoot: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  ctaSkeleton: { width: "100%", height: 46, borderRadius: RADIUS.global },

  /* badge detail */
  detailWrap: { gap: 12 },
  detailHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  detailHeaderIcon: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  detailHeaderIconPlaceholder: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  detailHeaderIconBlock: { width: 20, height: 20, borderRadius: 6 },
  detailHeaderText: { flex: 1, minWidth: 0, gap: 4 },
  detailHeroCard: { padding: 16, alignItems: "center", gap: 8 },
  detailHeroArt: {
    width: 112,
    height: 112,
    borderWidth: 1,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  detailArt: { width: 84, height: 84, borderRadius: RADIUS.global },
  detailBody: { width: "100%", alignItems: "center", gap: 8 },
  detailSectionCard: { padding: 14, gap: 12 },
  detailProgressBox: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
  },
  detailRowIcon: { width: 34, height: 34, borderRadius: RADIUS.global },
  detailRowText: { flex: 1, gap: 6 },
  detailSectionTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 20,
  },
  detailSectionIcon: { width: 16, height: 16, borderRadius: 5 },
  detailRequirementRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
  },
  detailRewards: { flexDirection: "row", gap: 8 },
  detailRewardTile: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    gap: 7,
    padding: 10,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  detailRewardIcon: { width: 36, height: 36, borderRadius: RADIUS.global },
  detailActionFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  detailActionButton: { height: 46, borderRadius: RADIUS.global },
});
