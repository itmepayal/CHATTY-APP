import { RADIUS } from "../../theme/radius";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { BadgeArtwork } from "../../components/badges/BadgeArtwork";
import {
  Screen,
  fonts,
  usePalette,
} from "../../components/ui";
import { ScreenHeader, SectionTitle, Setting, SettingsGroup } from "../../components/settings/settings";
import { SairaText } from "../../components/ui/SairaText";
import { useToast } from "../../hooks/useToast";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";

export default function FeaturedBadgePickerScreen() {
  const p = usePalette();
  const router = useRouter();
  const toast = useToast();
  const state = useBadgesStore();
  const [saving, setSaving] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(() => badgesStore.loadMine(true), []);

  useFocusEffect(
    useCallback(() => {
      void badgesStore.loadMine().catch(() => {});
    }, []),
  );

  const goBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/badges" as never);
    }
  }, [router]);

  const badges = state.myBadges
    .filter((item) => item && typeof item === "object")
    .map((item) => item.badge ?? item)
    .filter((badge) => badge && typeof badge === "object");

  const select = async (badgeId: string | null) => {
    if (saving) return;
    setSaving(true);
    try {
      await badgesStore.setFeatured(badgeId);
      if (!mountedRef.current) return;
      toast.success(
        badgeId ? "Featured badge updated." : "Featured badge removed.",
      );
      goBack();
    } catch (error) {
      if (mountedRef.current) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not update your featured badge.",
        );
      }
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader icon="star-outline" title="Featured Badge" subtitle="Choose an earned badge for your profile" onBack={goBack} />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={
          <RefreshControl
            refreshing={state.loadingMine}
            onRefresh={() => void refresh()}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {state.loadingMine && !state.myBadges.length ? (
          <View style={s.center}>
            <ActivityIndicator color={p.primary} />
          </View>
        ) : state.errors.mine && !state.myBadges.length ? (
          <View
            style={[
              s.center,
              { backgroundColor: p.card, borderColor: p.line },
            ]}
          >
            <Ionicons name="cloud-offline-outline" size={26} color={p.danger} />
            <SairaText style={{ color: p.text2, textAlign: "center" }}>
              {state.errors.mine}
            </SairaText>
            <Pressable onPress={() => void refresh()}>
              <SairaText
                style={{ color: p.primary, fontFamily: fonts.semiBold }}
              >
                Retry
              </SairaText>
            </Pressable>
          </View>
        ) : badges.length ? (
          <>
            {state.featuredBadge ? (
              <SettingsGroup compact>
                <Setting
                  icon="close-circle-outline"
                  label="Remove current featured badge"
                  disabled={saving}
                  onPress={() => void select(null)}
                  last
                  right={saving ? <ActivityIndicator size="small" color={p.primary} /> : null}
                />
              </SettingsGroup>
            ) : null}
            <SectionTitle title="Your earned badges" icon="ribbon-outline" />
            {badges.map((badge, index) => {
              const id = badge.slug || badge._id;
              if (!id) return null;
              const current =
                state.featuredBadge?._id === badge._id ||
                state.featuredBadge?.slug === badge.slug;
              return (
                <SettingsGroup compact key={String(badge._id || badge.slug || index)} style={current ? { borderColor: p.primary } : undefined}>
                  <Setting
                    leading={<BadgeArtwork badge={badge} size={44} isFeatured={current} />}
                    label={typeof badge.name === "string" ? badge.name : "Badge"}
                    sub={typeof badge.description === "string" ? badge.description : undefined}
                    subNumberOfLines={2}
                    disabled={saving}
                    onPress={() => void select(String(id))}
                    accessibilityLabel={`Feature ${badge.name || "badge"}`}
                    last
                    right={(
                      <Ionicons
                        name={current ? "checkmark-circle" : "radio-button-off"}
                        size={18}
                        color={current ? p.primary : p.muted}
                      />
                    )}
                  />
                </SettingsGroup>
              );
            })}
          </>
        ) : (
          <View
            style={[
              s.center,
              { backgroundColor: p.card, borderColor: p.line },
            ]}
          >
            <Ionicons name="ribbon-outline" size={28} color={p.muted} />
            <SairaText style={{ color: p.muted, textAlign: "center" }}>
              Earn a badge before choosing one to feature.
            </SairaText>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 10 },
  center: {
    minHeight: 190,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    padding: 20,
  },
});
