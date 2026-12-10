import React from "react";
import { StyleSheet, View } from "react-native";
import { GiftSkeletonBlock } from "../../components/gifts/GiftSkeletonBlock";
import type { UiPalette } from "../../components/ui";
import { Gap, SectionTitle, SettingsGroup } from "../../components/settings/settings";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

function Block({ p, style }: { p: UiPalette; style: React.ComponentProps<typeof GiftSkeletonBlock>["style"] }) {
  return <GiftSkeletonBlock style={style} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />;
}

export function WalletOverviewSkeleton({ p }: { p: UiPalette }) {
  return <View accessibilityLabel="Loading wallet" accessibilityState={{ busy: true }}>
    <SectionTitle sairaOnly title="Wallet overview" icon="wallet-outline" />
    <SettingsGroup compact>{[0, 1, 2].map((i) => <WalletSkeletonRow key={i} p={p} last={i === 2} />)}</SettingsGroup>
    <Gap size={20} />
    <SectionTitle sairaOnly title="Earn Coins" icon="sparkles-outline" />
    <SettingsGroup compact>{[0, 1, 2].map((i) => <WalletSkeletonRow key={i} p={p} last={i === 2} />)}</SettingsGroup>
    <Gap size={20} />
    <SectionTitle sairaOnly title="Transaction history" icon="receipt-outline" />
    <View style={styles.filters}>{[42, 58, 92, 76].map((width, i) => <Block key={i} p={p} style={[styles.filter, { width }]} />)}</View>
    <SettingsGroup compact>{[0, 1, 2].map((i) => <WalletSkeletonRow key={i} p={p} last={i === 2} transaction />)}</SettingsGroup>
  </View>;
}

export function WalletSkeletonRow({ p, last, transaction = false }: { p: UiPalette; last: boolean; transaction?: boolean }) {
  return <View style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: p.line }]}>
    <Block p={p} style={styles.rowIcon} />
    <View style={styles.rowText}><Block p={p} style={styles.rowTitle} /><Block p={p} style={styles.rowSub} /></View>
    <View style={styles.rowAmount}><Block p={p} style={styles.amount} />{transaction && <Block p={p} style={styles.status} />}</View>
  </View>;
}

export function WalletTransactionsSkeleton({ p }: { p: UiPalette }) {
  return <View accessibilityLabel="Loading transaction history" accessibilityState={{ busy: true }}>
    <SectionTitle sairaOnly title="Wallet activity" icon="time-outline" />
    <View style={styles.filters}>{[42, 58, 76, 86, 62].map((width, i) => <Block key={i} p={p} style={[styles.filter, { width }]} />)}</View>
    <SettingsGroup compact>{[0, 1, 2, 3, 4, 5].map((i) => <WalletSkeletonRow key={i} p={p} last={i === 5} transaction />)}</SettingsGroup>
  </View>;
}

const styles = StyleSheet.create({
  filters: { flexDirection: "row", gap: 8, paddingBottom: 10, overflow: "hidden" },
  filter: { height: 34, borderRadius: RADIUS.full },
  row: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  rowIcon: { width: 34, height: 34, borderRadius: RADIUS.global },
  rowText: { flex: 1, gap: 7 },
  rowTitle: { height: 12, width: "64%", borderRadius: 5 },
  rowSub: { height: 10, width: "82%", borderRadius: 5 },
  rowAmount: { alignItems: "flex-end", gap: 6 },
  amount: { height: 12, width: 55, borderRadius: 5 },
  status: { height: 10, width: 42, borderRadius: RADIUS.full },
});
