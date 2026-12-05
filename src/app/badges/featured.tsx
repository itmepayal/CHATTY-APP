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
  HeaderButton,
  Screen,
  ScreenTop,
  fonts,
  usePalette,
  useScrolled,
} from "../../components/ui";
import { SairaText } from "../../components/ui/SairaText";
import { useToast } from "../../hooks/useToast";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";

export default function FeaturedBadgePickerScreen() {
  const p = usePalette();
  const router = useRouter();
  const toast = useToast();
  const state = useBadgesStore();
  const { scrolled, onScroll } = useScrolled();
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
      <ScreenTop
        title="Choose featured badge"
        subtitle="Show an earned badge on your profile"
        scrolled={scrolled}
        actions={
          <HeaderButton icon="arrow-back" label="Go back" onPress={goBack} />
        }
      />
      <ScrollView
        contentContainerStyle={s.content}
        onScroll={onScroll}
        scrollEventThrottle={16}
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
              <Pressable
                disabled={saving}
                onPress={() => void select(null)}
                style={[
                  s.clear,
                  { backgroundColor: p.card, borderColor: p.line },
                ]}
              >
                <Ionicons
                  name="close-circle-outline"
                  size={19}
                  color={p.muted}
                />
                <SairaText style={{ color: p.text2, flex: 1 }}>
                  Remove current featured badge
                </SairaText>
                {saving ? (
                  <ActivityIndicator size="small" color={p.primary} />
                ) : null}
              </Pressable>
            ) : null}
            {badges.map((badge, index) => {
              const id = badge.slug || badge._id;
              if (!id) return null;
              const current =
                state.featuredBadge?._id === badge._id ||
                state.featuredBadge?.slug === badge.slug;
              return (
                <Pressable
                  key={String(badge._id || badge.slug || index)}
                  disabled={saving}
                  onPress={() => void select(String(id))}
                  style={[
                    s.row,
                    {
                      backgroundColor: p.card,
                      borderColor: current ? p.primary : p.line,
                    },
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: current }}
                >
                  <BadgeArtwork badge={badge} size={48} />
                  <View style={{ flex: 1 }}>
                    <SairaText
                      style={{ color: p.text, fontFamily: fonts.semiBold }}
                    >
                      {typeof badge.name === "string" ? badge.name : "Badge"}
                    </SairaText>
                    <SairaText
                      style={{ color: p.muted, fontSize: 12 }}
                      numberOfLines={2}
                    >
                      {typeof badge.description === "string"
                        ? badge.description
                        : ""}
                    </SairaText>
                  </View>
                  <Ionicons
                    name={current ? "radio-button-on" : "radio-button-off"}
                    size={20}
                    color={current ? p.primary : p.muted}
                  />
                </Pressable>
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
  clear: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    paddingHorizontal: 12,
  },
  row: {
    minHeight: 74,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderWidth: 1,
    borderRadius: RADIUS.global,
    padding: 12,
  },
});
