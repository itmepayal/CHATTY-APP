import React from "react";
import { StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePalette } from "../ui";
import { useSettingsStyles } from "./settings";
import { ShimmerSweep, useReduceMotion } from "../motion";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

function Placeholder({ width, height, radius = RADIUS.global }: { width: number | `${number}%`; height: number; radius?: number }) {
  const p = usePalette();
  return <View style={{ width, height, borderRadius: radius, backgroundColor: alpha(p.muted, 0.16) }} />;
}

function SkeletonRow({ last = false }: { last?: boolean }) {
  const s = useSettingsStyles();
  return (
    <View style={[s.setting, s.settingCompact, !last && s.settingDivider]}>
      <View style={s.settingHead}>
        <Placeholder width={34} height={34} />
        <View style={s.settingText}>
          <Placeholder width="58%" height={14} />
          <View style={{ height: 7 }} />
          <Placeholder width="92%" height={11} radius={5} />
          <View style={{ height: 3 }} />
          <Placeholder width="65%" height={11} radius={5} />
        </View>
        <Placeholder width={50} height={30} radius={RADIUS.full} />
      </View>
    </View>
  );
}

export default function ChatPreferencesSkeleton() {
  const p = usePalette();
  const s = useSettingsStyles();
  const reduce = useReduceMotion();
  return (
    <SafeAreaView edges={["top", "bottom"]} style={[s.safe, { backgroundColor: p.bg }]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <View style={{ flex: 1 }} accessibilityLabel="Loading chat preferences" accessibilityState={{ busy: true }}>
      <View style={s.header}>
        <View style={s.backBtn}>
          <Placeholder width={14} height={14} radius={RADIUS.full} />
        </View>
        <View style={[s.headerIcon, { alignItems: "center", justifyContent: "center" }]}>
          <Placeholder width={19} height={19} radius={RADIUS.full} />
        </View>
        <View style={[s.headerText, { gap: 6 }]}>
          <Placeholder width="62%" height={16} radius={6} />
          <Placeholder width="88%" height={12} radius={5} />
        </View>
        <View style={[s.pill, { backgroundColor: alpha(p.primary, 0.12) }]}>
          <Placeholder width={28} height={11} radius={5} />
        </View>
      </View>
      <View style={[s.content, s.contentCompact, { flex: 1 }]}>
        <View style={styles.sectionHeading}>
          <Placeholder width={210} height={15} radius={5} />
          <Placeholder width={100} height={12} radius={5} />
        </View>
        <View style={[s.group, styles.group]}>
          <SkeletonRow />
          <SkeletonRow last />
        </View>
        <View style={[s.gap, { height: 20 }]} />
        <View style={styles.sectionHeading}>
          <Placeholder width={156} height={15} radius={5} />
        </View>
        <View style={[s.group, styles.group]}>
          <SkeletonRow last />
        </View>
      </View>
      <View style={[s.footer, { flexDirection: "row" }]}>
        <Placeholder width="48%" height={44} />
        <Placeholder width="48%" height={44} />
      </View>
      <ShimmerSweep reduce={reduce} radius={0} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  sectionHeading: { gap: 8, marginBottom: 12 },
  group: { paddingVertical: 0 },
});
