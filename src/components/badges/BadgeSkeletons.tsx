import React from "react";
import { StyleSheet, View } from "react-native";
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
      style={[
        s.tabsBar,
        { backgroundColor: p.surface, borderColor: p.line },
      ]}
    >
      {[84, 78, 86, 68, 92].map((width, idx) => (
        <Block key={idx} p={p} style={[s.tabChip, { width }]} />
      ))}
    </View>
  );
}

export function FeaturedBadgeSkeleton({ p }: { p: UiPalette }) {
  return (
    <SettingsGroup
      compact
      style={[s.featuredCard, { backgroundColor: p.card, borderColor: p.line }]}
    >
      <View style={s.featuredTop}>
        <Block p={p} style={s.featuredArt} />
        <View style={s.featuredBody}>
          <Block p={p} style={{ width: 92, height: 10, borderRadius: RADIUS.full }} />
          <Block p={p} style={{ width: "68%", height: 14, borderRadius: 6 }} />
          <Block p={p} style={{ width: "92%", height: 11, borderRadius: 5 }} />
        </View>
        <Block p={p} style={{ width: 18, height: 18, borderRadius: RADIUS.full }} />
      </View>
      <View style={[s.featuredFooter, { borderTopColor: p.line }]}>
        <Block p={p} style={{ width: 136, height: 12, borderRadius: 5 }} />
        <Block p={p} style={{ width: 74, height: 22, borderRadius: RADIUS.full }} />
      </View>
    </SettingsGroup>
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
        <Block p={p} style={{ width: 58, height: 22, borderRadius: RADIUS.full }} />
      </View>
      <View style={s.statsGrid}>
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <Block key={idx} p={p} style={s.statTile} />
        ))}
      </View>
      <Block p={p} style={s.progressBar} />
      <View style={s.summaryFooter}>
        <Block p={p} style={{ width: "56%", height: 11, borderRadius: 5 }} />
        <Block p={p} style={{ width: 64, height: 18, borderRadius: RADIUS.full }} />
      </View>
    </SettingsGroup>
  );
}

export function BadgeGridSkeleton({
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
            s.gridCard,
            cardWidth ? { width: cardWidth } : { width: "48%" },
            { backgroundColor: p.card, borderColor: p.line },
          ]}
        >
          <Block p={p} style={s.gridArtBox} />
          <Block p={p} style={{ width: "78%", height: 13, borderRadius: RADIUS.full }} />
          <Block p={p} style={{ width: "90%", height: 10, borderRadius: RADIUS.full }} />
          <View style={s.gridPills}>
            <Block p={p} style={{ width: 52, height: 18, borderRadius: RADIUS.full }} />
            <Block p={p} style={{ width: 48, height: 18, borderRadius: RADIUS.full }} />
          </View>
          <Block p={p} style={{ width: "100%", height: 4, borderRadius: RADIUS.full }} />
          <Block p={p} style={{ width: "62%", height: 10, borderRadius: RADIUS.full }} />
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
          <Block p={p} style={{ width: "80%", height: 12, borderRadius: RADIUS.full }} />
          <Block p={p} style={{ width: "92%", height: 10, borderRadius: RADIUS.full }} />
          <View style={s.gridPills}>
            <Block p={p} style={{ width: 52, height: 18, borderRadius: RADIUS.full }} />
            <Block p={p} style={{ width: 54, height: 18, borderRadius: RADIUS.full }} />
          </View>
          <Block p={p} style={{ width: "100%", height: 4, borderRadius: RADIUS.full }} />
          <View style={s.achievementFoot}>
            <Block p={p} style={{ width: 42, height: 10, borderRadius: 5 }} />
            <Block p={p} style={{ width: 44, height: 10, borderRadius: 5 }} />
          </View>
        </View>
      ))}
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
      style={s.overviewWrap}
      accessibilityLabel="Loading achievements overview"
      accessibilityState={{ busy: true }}
    >
      <BadgeSummaryDashboardSkeleton p={p} />
      <SectionTitle title="Featured milestones" icon="sparkles-outline" sairaOnly />
      <AchievementCardsSkeleton p={p} cardWidth={cardWidth} count={4} />
      <Block p={p} style={s.ctaSkeleton} />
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
        style={[s.detailHeroCard, { backgroundColor: p.card, borderColor: p.line }]}
      >
        <View
          style={[
            s.detailHeroBanner,
            { backgroundColor: p.surface, borderBottomColor: p.line },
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
        style={[s.detailSectionCard, { backgroundColor: p.card, borderColor: p.line }]}
      >
        <Block p={p} style={{ width: "78%", height: 12, borderRadius: 6 }} />
        <View
          style={[
            s.detailProgressBox,
            { backgroundColor: p.surface, borderColor: p.line },
          ]}
        >
          <Block p={p} style={{ width: "44%", height: 11, borderRadius: 5 }} />
          <Block p={p} style={{ width: "100%", height: 7, borderRadius: RADIUS.full }} />
          <Block p={p} style={{ width: "68%", height: 11, borderRadius: 5 }} />
        </View>
      </SettingsGroup>

      <SettingsGroup compact>
        {[0, 1, 2].map((item) => (
          <View
            key={item}
            style={[
              s.detailRow,
              item < 2 && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: p.line,
              },
            ]}
          >
            <Block p={p} style={s.detailRowIcon} />
            <View style={s.detailRowText}>
              <Block p={p} style={{ width: "36%", height: 11, borderRadius: 5 }} />
              <Block p={p} style={{ width: "64%", height: 12, borderRadius: 5 }} />
            </View>
          </View>
        ))}
      </SettingsGroup>
    </View>
  );
}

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
      style={s.overviewWrap}
      accessibilityLabel="Loading badges and achievements"
      accessibilityState={{ busy: true }}
    >
      {showHeader ? <BadgesHeaderSkeleton p={p} /> : null}
      <BadgesCategoryTabsSkeleton p={p} />
      <FeaturedBadgeSkeleton p={p} />
      <BadgeSummaryDashboardSkeleton p={p} />
      <SectionTitle title="Categories" icon="pricetags-outline" sairaOnly />
      <View style={s.filterChips}>
        {[64, 88, 76, 94].map((width, idx) => (
          <Block key={idx} p={p} style={[s.filterChip, { width }]} />
        ))}
      </View>
      <SectionTitle title="Badge collection" icon="ribbon-outline" sairaOnly />
      <BadgeGridSkeleton p={p} cardWidth={cardWidth} count={4} />
    </View>
  );
}

const s = StyleSheet.create({
  overviewWrap: { gap: 14 },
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
  featuredCard: { padding: 12, gap: 10 },
  featuredTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  featuredArt: { width: 60, height: 60, borderRadius: RADIUS.global },
  featuredBody: { flex: 1, gap: 6 },
  featuredFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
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
  filterChips: {
    flexDirection: "row",
    gap: 8,
    overflow: "hidden",
  },
  filterChip: { height: 34, borderRadius: RADIUS.global },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  gridCard: {
    minHeight: 196,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 10,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 7,
  },
  gridArtBox: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.global,
    marginTop: 2,
  },
  gridPills: {
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
  },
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
  ctaSkeleton: {
    width: "100%",
    height: 46,
    borderRadius: RADIUS.global,
  },
  detailWrap: { gap: 12 },
  detailHeroCard: { padding: 0, overflow: "hidden" },
  detailHeroBanner: {
    paddingVertical: 22,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  detailArt: { width: 88, height: 88, borderRadius: RADIUS.full },
  detailBody: {
    padding: 16,
    alignItems: "center",
    gap: 10,
  },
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
});
