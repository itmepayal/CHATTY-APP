import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { BadgeArtwork } from "../../components/badges/BadgeArtwork";
import { BadgeDetailHeaderSkeleton } from "../../components/badges/BadgeSkeletons";
import {
  formatCategoryLabel,
  getBadgePoints,
  getRarityToken,
} from "../../components/badges/badgeTokens";
import { fonts, usePalette, type UiPalette } from "../../components/ui";
import {
  ActionButton,
  Banner,
  ScreenHeader,
  SectionTitle,
  useSettingsStyles,
} from "../../components/settings/settings";
import { SairaText, SairaTextInput } from "../../components/ui/SairaText";
import { GiftSkeletonBlock } from "../../components/gifts/GiftSkeletonBlock";
import { useToast } from "../../hooks/useToast";
import type { BadgeItem } from "../../lib/api/badges.api";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

// Search is only useful once the list is long enough to scroll.
const SEARCH_THRESHOLD = 6;

type PendingAction = "save" | "remove" | null;

const isSameBadge = (
  a?: { _id?: string; slug?: string } | null,
  b?: { _id?: string; slug?: string } | null,
) =>
  Boolean(
    a && b && ((a._id && a._id === b._id) || (a.slug && a.slug === b.slug)),
  );

/* -------------------------------------------------------------------------- */
/*  Presentational pieces                                                      */
/* -------------------------------------------------------------------------- */

function Chip({
  label,
  color,
  background,
  border,
}: {
  label: string;
  color: string;
  background: string;
  border: string;
}) {
  return (
    <View
      style={[s.chip, { backgroundColor: background, borderColor: border }]}
    >
      <SairaText style={[s.chipText, { color }]} numberOfLines={1}>
        {label}
      </SairaText>
    </View>
  );
}

function SkeletonBlock({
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

function BadgeChips({ badge, p }: { badge: BadgeItem; p: UiPalette }) {
  const rt = getRarityToken(badge.rarity);
  return (
    <View style={s.chipRow}>
      <Chip
        label={rt.label}
        color={p.isDarkBg ? rt.textDark : rt.textLight}
        background={p.isDarkBg ? rt.surfaceDark : rt.surfaceLight}
        border={p.isDarkBg ? rt.borderDark : rt.borderLight}
      />
      {badge.category ? (
        <Chip
          label={formatCategoryLabel(badge.category)}
          color={p.text2}
          background={p.surface}
          border={p.line}
        />
      ) : null}
      <Chip
        label={`+${getBadgePoints(badge)} pts`}
        color={p.primary}
        background={alpha(p.primary, 0.1)}
        border={alpha(p.primary, 0.24)}
      />
    </View>
  );
}

function BadgeCard({
  badge,
  selected,
  current,
  disabled,
  width,
  onPress,
  p,
}: {
  badge: BadgeItem;
  selected: boolean;
  current: boolean;
  disabled: boolean;
  width: number;
  onPress: () => void;
  p: UiPalette;
}) {
  const accent = getRarityToken(badge.rarity).accent || p.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityLabel={`${badge.name || "Badge"}${current ? ", currently featured" : ""}`}
      accessibilityState={{ checked: selected, disabled }}
      style={({ pressed }) => [
        s.badgeCard,
        {
          width,
          backgroundColor: p.card,
          borderColor: selected ? p.primary : p.line,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <View style={[s.cardArt, { backgroundColor: alpha(accent, 0.08) }]}>
        <BadgeArtwork badge={badge} size={46} isFeatured={current} />
      </View>
      <SairaText style={[s.cardName, { color: p.text }]} numberOfLines={2}>
        {badge.name || "Badge"}
      </SairaText>
      {badge.description ? (
        <SairaText style={[s.cardDesc, { color: p.muted }]} numberOfLines={2}>
          {badge.description}
        </SairaText>
      ) : (
        <View style={s.cardDescPlaceholder} />
      )}
      <View style={s.cardMeta}>
        <BadgeChips badge={badge} p={p} />
        <SairaText
          style={[s.cardStatus, { color: current ? p.primary : p.muted }]}
          numberOfLines={1}
        >
          {current ? "Currently featured" : "Earned badge"}
        </SairaText>
      </View>

      <View
        style={[
          s.cardSelect,
          { backgroundColor: p.surface, borderColor: p.line },
        ]}
      >
        <Ionicons
          name={selected ? "checkmark-circle" : "ellipse-outline"}
          size={18}
          color={selected ? p.primary : p.muted}
        />
      </View>
    </Pressable>
  );
}

/* -------------------------------------------------------------------------- */
/*  Screen                                                                     */
/* -------------------------------------------------------------------------- */

export default function FeaturedBadgePickerScreen() {
  const p = usePalette();
  const { width: windowWidth } = useWindowDimensions();
  const settingsStyles = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const state = useBadgesStore();
  const [pending, setPending] = useState<PendingAction>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const mountedRef = useRef(true);
  const saving = pending !== null;
  const numColumns = windowWidth >= 640 ? 3 : 2;
  const cardWidth = Math.floor(
    (Math.min(windowWidth, 640) - 32 - 10 * (numColumns - 1)) / numColumns,
  );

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
    .filter((badge) => badge && typeof badge === "object") as BadgeItem[];

  const currentBadge = state.featuredBadge
    ? (badges.find((badge) => isSameBadge(badge, state.featuredBadge)) ??
      state.featuredBadge)
    : null;
  const selectedBadge = selectedId
    ? badges.find((badge) => (badge.slug || badge._id) === selectedId)
    : undefined;
  const previewBadge = selectedBadge ?? currentBadge;
  const hasChange = Boolean(
    selectedBadge && !isSameBadge(selectedBadge, currentBadge),
  );

  const normalizedQuery = query.trim().toLowerCase();
  const visibleBadges = normalizedQuery
    ? badges.filter((badge) =>
        [badge.name, badge.category, badge.description].some((value) =>
          value?.toLowerCase().includes(normalizedQuery),
        ),
      )
    : badges;

  const submit = async (badgeId: string | null) => {
    if (saving) return;
    setPending(badgeId ? "save" : "remove");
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
      if (mountedRef.current) setPending(null);
    }
  };

  const previewAccent = previewBadge
    ? getRarityToken(previewBadge.rarity).accent || p.primary
    : p.primary;

  const renderPreview = () => (
    <View style={[s.hero, { backgroundColor: p.card, borderColor: p.line }]}>
      <SairaText style={[s.heroLabel, { color: p.muted }]}>
        {hasChange ? "Preview" : "Currently featured"}
      </SairaText>

      <View
        style={[
          s.heroArt,
          {
            backgroundColor: alpha(previewAccent, 0.1),
            borderColor: alpha(previewAccent, 0.3),
          },
        ]}
      >
        {previewBadge ? (
          <BadgeArtwork badge={previewBadge} size={72} isFeatured />
        ) : (
          <Ionicons name="trophy-outline" size={36} color={p.primary} />
        )}
      </View>

      <SairaText style={[s.heroName, { color: p.text }]} numberOfLines={1}>
        {previewBadge?.name || "No featured badge"}
      </SairaText>
      <SairaText style={[s.heroDesc, { color: p.muted }]} numberOfLines={2}>
        {previewBadge?.description ||
          "Select a badge below to show it on your profile."}
      </SairaText>
      {previewBadge ? <BadgeChips badge={previewBadge} p={p} /> : null}

      {currentBadge && !hasChange ? (
        <Pressable
          onPress={() => void submit(null)}
          disabled={saving}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Remove featured badge"
          style={({ pressed }) => [
            s.removeButton,
            { borderTopColor: p.line, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          {pending === "remove" ? (
            <ActivityIndicator size="small" color={p.primary} />
          ) : (
            <>
              <Ionicons name="close-circle-outline" size={16} color={p.muted} />
              <SairaText style={[s.removeText, { color: p.muted }]}>
                Remove from profile
              </SairaText>
            </>
          )}
        </Pressable>
      ) : null}
    </View>
  );

  const initialLoading = state.loadingMine && badges.length === 0;
  const listBadges = visibleBadges.filter((badge) => badge.slug || badge._id);

  const renderSearch = () =>
    badges.length >= SEARCH_THRESHOLD ? (
      <View
        style={[
          s.searchBox,
          { backgroundColor: p.surface, borderColor: p.line },
        ]}
      >
        <Ionicons name="search-outline" size={18} color={p.muted} />
        <SairaTextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search your badges"
          placeholderTextColor={p.muted}
          style={[s.searchInput, { color: p.text }]}
          returnKeyType="search"
          accessibilityLabel="Search your badges"
        />
        {query ? (
          <Pressable
            onPress={() => setQuery("")}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Ionicons name="close-circle" size={18} color={p.muted} />
          </Pressable>
        ) : null}
      </View>
    ) : null;

  const renderListHeader = () => (
    <View style={s.listHeader}>
      {state.errors.mine ? (
        <View style={s.errorBlock}>
          <Banner tone="danger" sairaOnly text={state.errors.mine} />
          <ActionButton
            label="Try again"
            icon="refresh-outline"
            variant="ghost"
            onPress={() => void refresh()}
          />
        </View>
      ) : null}
      {renderPreview()}
      <SectionTitle
        sairaOnly
        title="Your earned badges"
        icon="ribbon-outline"
        hint={`${visibleBadges.length}`}
      />
      {renderSearch()}
    </View>
  );

  const renderEmptyState = () => {
    if (state.errors.mine) {
      return (
        <View style={s.errorBlock}>
          <Banner tone="danger" sairaOnly text={state.errors.mine} />
          <ActionButton
            label="Try again"
            icon="refresh-outline"
            variant="ghost"
            onPress={() => void refresh()}
          />
        </View>
      );
    }
    if (badges.length && query.trim()) {
      return (
        <View style={s.searchEmpty}>
          <SairaText style={[s.emptyText, { color: p.muted }]}>
            No badges match your search.
          </SairaText>
        </View>
      );
    }
    return (
      <View style={[s.empty, { backgroundColor: p.card, borderColor: p.line }]}>
        <View style={[s.emptyIcon, { backgroundColor: alpha(p.primary, 0.1) }]}>
          <Ionicons name="ribbon-outline" size={30} color={p.primary} />
        </View>
        <SairaText style={[s.emptyTitle, { color: p.text }]}>
          No earned badges yet
        </SairaText>
        <SairaText style={[s.emptyText, { color: p.muted }]}>
          Earn a badge before choosing one to feature.
        </SairaText>
      </View>
    );
  };

  const renderInitialSkeleton = () => (
    <View
      style={s.initialSkeleton}
      accessibilityLabel="Loading featured badges"
      accessibilityState={{ busy: true }}
    >
      <View style={[s.hero, { backgroundColor: p.card, borderColor: p.line }]}>
        <SkeletonBlock
          p={p}
          style={{ width: 104, height: 12, borderRadius: RADIUS.full }}
        />
        <SkeletonBlock p={p} style={s.heroArt} />
        <SkeletonBlock
          p={p}
          style={{ width: "58%", height: 20, borderRadius: 6 }}
        />
        <SkeletonBlock
          p={p}
          style={{ width: "86%", height: 12, borderRadius: 5 }}
        />
        <View style={s.skeletonChips}>
          {[52, 68, 56].map((width, index) => (
            <SkeletonBlock
              key={index}
              p={p}
              style={{ width, height: 18, borderRadius: RADIUS.full }}
            />
          ))}
        </View>
      </View>
      <View style={s.skeletonSectionTitle}>
        <SkeletonBlock
          p={p}
          style={{ width: 16, height: 16, borderRadius: 5 }}
        />
        <SkeletonBlock
          p={p}
          style={{ width: 132, height: 14, borderRadius: 6 }}
        />
      </View>
      <SkeletonBlock p={p} style={s.skeletonSearch} />
      <View style={s.skeletonGrid}>
        {Array.from({ length: numColumns * 2 }, (_, index) => (
          <View
            key={index}
            style={[
              s.badgeCard,
              {
                width: cardWidth,
                backgroundColor: p.card,
                borderColor: p.line,
              },
            ]}
          >
            <SkeletonBlock p={p} style={s.cardArt} />
            <SkeletonBlock p={p} style={s.cardNameSkeleton} />
            <SkeletonBlock p={p} style={s.cardDescSkeleton} />
            <View style={s.cardMeta}>
              <View style={s.skeletonChips}>
                {[48, 52, 42].map((width, chipIndex) => (
                  <SkeletonBlock
                    key={chipIndex}
                    p={p}
                    style={{ width, height: 18, borderRadius: RADIUS.full }}
                  />
                ))}
              </View>
              <SkeletonBlock p={p} style={s.cardStatusSkeleton} />
            </View>
            <SkeletonBlock p={p} style={s.cardSelectSkeleton} />
          </View>
        ))}
      </View>
    </View>
  );

  const saveDisabled = !hasChange || saving;

  return (
    <SafeAreaView style={settingsStyles.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      {initialLoading ? (
        <BadgeDetailHeaderSkeleton p={p} onBack={goBack} />
      ) : (
        <ScreenHeader
          sairaOnly
          icon="star-outline"
          title="Featured Badge"
          subtitle="Choose an earned badge for your profile"
          onBack={goBack}
        />
      )}

      {initialLoading ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[
            s.content,
            { paddingBottom: insets.bottom + 28 },
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={state.loadingMine}
              onRefresh={() => void refresh()}
              tintColor={p.primary}
              colors={[p.primary]}
            />
          }
        >
          {renderInitialSkeleton()}
        </ScrollView>
      ) : (
        <FlatList
          key={`featured-columns-${numColumns}`}
          data={listBadges}
          keyExtractor={(badge, index) =>
            String(badge._id || badge.slug || index)
          }
          numColumns={numColumns}
          columnWrapperStyle={listBadges.length ? s.gridRow : undefined}
          contentContainerStyle={[
            s.content,
            !badges.length && {
              flexGrow: 1,
              paddingBottom: insets.bottom + 28,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={state.loadingMine}
              onRefresh={() => void refresh()}
              tintColor={p.primary}
              colors={[p.primary]}
            />
          }
          ListHeaderComponent={badges.length ? renderListHeader() : undefined}
          renderItem={({ item: badge }) => {
            const id = String(badge.slug || badge._id || "");
            const current = isSameBadge(badge, currentBadge);
            return (
              <BadgeCard
                badge={badge}
                width={cardWidth}
                current={current}
                selected={selectedId ? selectedId === id : current}
                disabled={saving}
                onPress={() => setSelectedId(id)}
                p={p}
              />
            );
          }}
          ListEmptyComponent={renderEmptyState()}
          extraData={{
            selectedId,
            currentBadge,
            saving,
            query,
            error: state.errors.mine,
          }}
        />
      )}

      {badges.length ? (
        <View
          style={[
            s.footer,
            {
              backgroundColor: p.bg,
              borderTopColor: p.line,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          <Pressable
            onPress={() => void submit(selectedId)}
            disabled={saveDisabled}
            accessibilityRole="button"
            accessibilityState={{
              disabled: saveDisabled,
              busy: pending === "save",
            }}
            style={({ pressed }) => [
              s.saveButton,
              {
                backgroundColor: hasChange ? p.primary : p.surface,
                borderColor: hasChange ? p.primary : p.line,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            {pending === "save" ? (
              <ActivityIndicator size="small" color={p.onPrimary} />
            ) : (
              <SairaText
                style={[
                  s.saveText,
                  { color: hasChange ? p.onPrimary : p.muted },
                ]}
              >
                {hasChange ? "Set as featured" : "Select a different badge"}
              </SairaText>
            )}
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                     */
/* -------------------------------------------------------------------------- */

const s = StyleSheet.create({
  content: { padding: 16, gap: 10 },

  /* preview */
  hero: {
    alignItems: "center",
    gap: 8,
    padding: 16,
    borderWidth: 1,
    borderRadius: RADIUS.global,
    marginBottom: 6,
  },
  heroLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: false,
  },
  heroArt: {
    width: 108,
    height: 108,
    borderWidth: 1,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  heroName: {
    fontFamily: fonts.bold,
    fontSize: 18,
    lineHeight: 24,
    textAlign: "center",
    includeFontPadding: false,
  },
  heroDesc: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    includeFontPadding: false,
  },
  removeButton: {
    alignSelf: "stretch",
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  removeText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    includeFontPadding: false,
  },

  /* search */
  searchBox: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 13.5,
    paddingVertical: 8,
  },

  listHeader: { gap: 10, marginBottom: 10 },
  errorBlock: { gap: 8 },
  searchEmpty: { paddingVertical: 20 },
  gridRow: { gap: 10, marginBottom: 10 },
  initialSkeleton: { gap: 14 },
  skeletonSectionTitle: { flexDirection: "row", alignItems: "center", gap: 8 },
  skeletonSearch: { height: 44, borderRadius: RADIUS.global },
  skeletonChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 5,
  },
  skeletonGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },

  badgeCard: {
    minHeight: 198,
    position: "relative",
    alignItems: "center",
    gap: 5,
    padding: 9,
    paddingTop: 7,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  cardArt: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 1,
  },
  cardName: {
    width: "100%",
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
    lineHeight: 17,
    minHeight: 34,
    textAlign: "center",
    includeFontPadding: false,
  },
  cardDesc: {
    width: "100%",
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 14,
    minHeight: 28,
    textAlign: "center",
    includeFontPadding: false,
  },
  cardDescPlaceholder: { minHeight: 28 },
  cardMeta: { width: "100%", alignItems: "center", gap: 3 },
  cardStatus: {
    fontFamily: fonts.medium,
    fontSize: 9.5,
    lineHeight: 13,
    textAlign: "center",
    includeFontPadding: false,
  },
  cardSelect: {
    position: "absolute",
    top: 5,
    right: 5,
    width: 30,
    height: 30,
    borderWidth: 1,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  cardNameSkeleton: { width: "78%", height: 30, borderRadius: 6 },
  cardDescSkeleton: { width: "92%", height: 25, borderRadius: 5 },
  cardStatusSkeleton: { width: 76, height: 11, borderRadius: 5 },
  cardSelectSkeleton: {
    position: "absolute",
    top: 5,
    right: 5,
    width: 30,
    height: 30,
    borderRadius: RADIUS.full,
  },

  /* chips */
  chipRow: {
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 5,
  },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipText: {
    fontFamily: fonts.semiBold,
    fontSize: 10,
    lineHeight: 13,
    includeFontPadding: false,
  },

  /* empty */
  empty: {
    minHeight: 220,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 24,
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    lineHeight: 21,
    includeFontPadding: false,
  },
  emptyText: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    includeFontPadding: false,
  },

  /* footer */
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  saveButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: RADIUS.global,
  },
  saveText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    lineHeight: 18,
    includeFontPadding: false,
  },
});
