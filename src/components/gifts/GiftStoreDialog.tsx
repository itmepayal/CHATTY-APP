import React, { useEffect, useMemo, useState } from "react";
import { Animated, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette } from "../ui";
import { RADIUS } from "../../theme/radius";
import { alpha, useTheme } from "../../theme/theme";
import { useGiftReduceMotion } from "./useGiftReduceMotion";

export type GiftDialogTone = "success" | "error" | "warning" | "info" | "confirm";
export type GiftDialogAction = { label: string; onPress?: () => void; kind?: "primary" | "secondary" };
export type GiftDialogConfig = {
  title: string;
  message: string;
  tone?: GiftDialogTone;
  actions?: GiftDialogAction[];
  gift?: { name: string; price?: number; icon?: string };
  recipient?: string;
};

const ICONS: Record<GiftDialogTone, React.ComponentProps<typeof Ionicons>["name"]> = {
  success: "checkmark-circle",
  error: "alert-circle",
  warning: "warning",
  info: "gift-outline",
  confirm: "gift-outline",
};

export default function GiftStoreDialog({
  config,
  onDismiss,
}: {
  config: GiftDialogConfig | null;
  onDismiss: () => void;
}) {
  const p = usePalette();
  const reduceMotion = useGiftReduceMotion();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const [scale] = useState(() => new Animated.Value(0.94));
  const [opacity] = useState(() => new Animated.Value(0));
  const [successScale] = useState(() => new Animated.Value(1));
  const tone = config?.tone || "info";
  const styles = useMemo(() => makeStyles(p, colors), [p, colors]);
  const accent = tone === "success" ? colors.success : tone === "error" ? colors.error : tone === "warning" ? colors.warning : p.primary;

  useEffect(() => {
    if (config) {
      scale.setValue(reduceMotion ? 1 : 0.94);
      opacity.setValue(reduceMotion ? 1 : 0);
      successScale.setValue(config.tone === "success" && !reduceMotion ? 0.55 : 1);
      if (reduceMotion) return;
      const animations = [
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, damping: 18, stiffness: 220, mass: 0.8 }),
        Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      ];
      if (config.tone === "success") {
        animations.push(Animated.spring(successScale, { toValue: 1, useNativeDriver: true, damping: 12, stiffness: 260, mass: 0.55 }));
      }
      Animated.parallel(animations).start();
    }
  }, [config, opacity, reduceMotion, scale, successScale]);

  const dismissDialog = (after?: () => void) => {
    if (reduceMotion) {
      onDismiss();
      after?.();
      return;
    }
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: 130, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 0.97, duration: 130, useNativeDriver: true }),
    ]).start(() => {
      onDismiss();
      after?.();
    });
  };

  const actions = config?.actions?.length ? config.actions : [{ label: "Got it", kind: "primary" as const }];

  return (
    <Modal visible={Boolean(config)} transparent animationType="none" statusBarTranslucent onRequestClose={() => dismissDialog()}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => dismissDialog()} accessibilityLabel="Dismiss dialog" />
        <Animated.View style={[styles.card, { maxHeight: Math.min(height * 0.82, 640), width: Math.min(width - 36, 420), opacity, transform: [{ scale }] }]}>
          <LinearGradient colors={[alpha(accent, 0.15), "transparent"]} style={styles.glow} pointerEvents="none" />
          <Pressable onPress={() => dismissDialog()} accessibilityRole="button" accessibilityLabel="Close dialog" style={styles.close} hitSlop={8}>
            <Ionicons name="close" size={19} color={p.muted} />
          </Pressable>
          <Animated.View style={[styles.iconWrap, { backgroundColor: alpha(accent, 0.14), borderColor: alpha(accent, 0.28) }, tone === "success" && { transform: [{ scale: successScale }] }]}>
            <Ionicons name={ICONS[tone]} size={30} color={accent} />
          </Animated.View>
          <SairaText style={styles.title}>{config?.title}</SairaText>
          <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
          {!!config?.message && <SairaText style={styles.message}>{config.message}</SairaText>}
          {config?.gift && (
            <View style={styles.giftRow}>
              <View style={styles.giftIcon}><SairaText style={styles.giftEmoji}>{config.gift.icon || "🎁"}</SairaText></View>
              <View style={styles.giftInfo}>
                <SairaText style={styles.giftName} numberOfLines={2}>{config.gift.name}</SairaText>
                {!!config.recipient && <SairaText style={styles.recipient} numberOfLines={1}>For {config.recipient}</SairaText>}
              </View>
              {config.gift.price !== undefined && <View style={styles.price}><Ionicons name="ellipse" size={10} color={p.primary} /><SairaText style={styles.priceText}>{config.gift.price.toLocaleString()}</SairaText></View>}
            </View>
          )}
          </ScrollView>
          <View style={styles.actions}>
            {actions.map((action, index) => {
              const primary = action.kind ? action.kind === "primary" : index === actions.length - 1 || actions.length === 1;
              return (
                <Pressable key={`${action.label}-${index}`} accessibilityRole="button" onPress={() => dismissDialog(action.onPress)} style={({ pressed }) => [styles.button, primary ? styles.primary : styles.secondary, pressed && styles.pressed]}>
                  {primary ? <LinearGradient colors={[p.primary, alpha(p.primary, 0.82)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.buttonFill}><SairaText style={styles.primaryLabel}>{action.label}</SairaText></LinearGradient> : <SairaText style={styles.secondaryLabel}>{action.label}</SairaText>}
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function makeStyles(p: ReturnType<typeof usePalette>, colors: ReturnType<typeof useTheme>["colors"]) {
  return StyleSheet.create({
    backdrop: { flex: 1, alignItems: "center", justifyContent: "center", padding: 18, backgroundColor: alpha(colors.shadow, 0.72) },
    card: { overflow: "hidden", paddingHorizontal: 23, paddingTop: 28, paddingBottom: 22, alignItems: "center", borderRadius: RADIUS.global, borderWidth: 1, borderColor: alpha(p.primary, 0.32), backgroundColor: p.card, shadowColor: colors.shadow, shadowOpacity: 0.35, shadowRadius: 28, shadowOffset: { width: 0, height: 14 }, elevation: 18 },
    glow: { position: "absolute", top: 0, left: 0, right: 0, height: 150 },
    close: { position: "absolute", top: 12, right: 12, width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: RADIUS.full, backgroundColor: p.surface, zIndex: 2 },
    iconWrap: { width: 62, height: 62, alignItems: "center", justifyContent: "center", borderRadius: RADIUS.global, borderWidth: 1, marginBottom: 15 },
    title: { color: p.text, fontFamily: fonts.bold, fontSize: 21, lineHeight: 28, textAlign: "center" },
    message: { marginTop: 8, maxWidth: 340, color: p.muted, fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, textAlign: "center" },
    body: { alignSelf: "stretch", flexShrink: 1, marginTop: 8 },
    giftRow: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 12, marginTop: 18, padding: 12, borderRadius: RADIUS.global, borderWidth: 1, borderColor: p.line, backgroundColor: p.surface },
    giftIcon: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: RADIUS.global, backgroundColor: alpha(p.primary, 0.12) },
    giftEmoji: { fontSize: 26 }, giftInfo: { flex: 1 }, giftName: { color: p.text, fontFamily: fonts.semiBold, fontSize: 14 }, recipient: { marginTop: 2, color: p.muted, fontFamily: fonts.regular, fontSize: 12 },
    price: { flexDirection: "row", alignItems: "center", gap: 5 }, priceText: { color: p.text, fontFamily: fonts.bold, fontSize: 13 },
    actions: { flexDirection: "row", alignSelf: "stretch", gap: 10, marginTop: 23 },
    button: { flex: 1, minHeight: 46, overflow: "hidden", alignItems: "center", justifyContent: "center", borderRadius: RADIUS.global },
    primary: { backgroundColor: p.primary, shadowColor: p.primary, shadowOpacity: 0.22, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
    secondary: { borderWidth: 1, borderColor: p.line, backgroundColor: p.surface }, buttonFill: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
    primaryLabel: { color: p.onPrimary, fontFamily: fonts.semiBold, fontSize: 14 }, secondaryLabel: { color: p.text, fontFamily: fonts.semiBold, fontSize: 14 }, pressed: { opacity: 0.82, transform: [{ scale: 0.98 }] },
  });
}
