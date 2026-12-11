import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import { fonts, usePalette, type UiPalette } from "../../components/ui";
import { SairaText } from "../../components/ui/SairaText";
import {
  Banner,
  Gap,
  HeaderPill,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  useSettingsStyles,
} from "../../components/settings/settings";
import { getGiftErrorMessage, giftsApi, type GiftHistoryItem, type GiftRecord } from "../../lib/api/gifts.api";
import { BASE_URL } from "../../lib/api/client";
import { RADIUS } from "../../theme/radius";
import { getBottomContentPadding } from "../../theme/layout";
import { alpha } from "../../theme/theme";
import { GiftSkeletonBlock } from "../../components/gifts/GiftSkeletonBlock";
import { GiftArtwork } from "../../components/gifts/GiftArtwork";

const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");
const imageUrl = (value?: string) =>
  !value
    ? undefined
    : /^https?:\/\//i.test(value)
      ? value
      : `${ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;

export default function GiftCollectionScreen() {
  const { userId: rawId } = useLocalSearchParams<{ userId: string }>();
  const userId = Array.isArray(rawId) ? rawId[0] : rawId;
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const settingsStyles = useSettingsStyles();
  const s = useMemo(() => makeStyles(p), [p]);

  const [collection, setCollection] = useState<{
    totalReceived: number;
    pinnedGifts: GiftHistoryItem[];
    recentGifts: GiftHistoryItem[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    if (!userId) return;
    giftsApi
      .collection(userId)
      .then((data) => {
        if (alive) setCollection(data);
      })
      .catch((err: unknown) => {
        if (alive) {
          setError(getGiftErrorMessage(err, "This gift collection is unavailable."));
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const collectionError = error || (!userId ? "No user was selected." : "");
  const entries = collection?.pinnedGifts?.length
    ? collection.pinnedGifts
    : collection?.recentGifts || [];

  const columns = windowWidth < 340 ? 2 : 3;
  const cardWidth = Math.floor(
    (Math.min(windowWidth, 640) - 32 - 10 * (columns - 1)) / columns,
  );

  return (
    <SafeAreaView style={settingsStyles.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        sairaOnly
        icon="gift-outline"
        title="Gift collection"
        subtitle="Public gifts received"
        onBack={() =>
          router.canGoBack() ? router.back() : router.replace("/chats" as never)
        }
        right={
          collection ? (
            <HeaderPill
              icon="gift-outline"
              label={`${collection.totalReceived || 0}`}
            />
          ) : undefined
        }
      />

      <ScrollView
        contentContainerStyle={[
          settingsStyles.content,
          {
            paddingTop: 12,
            paddingBottom: getBottomContentPadding(insets.bottom, 24, 48),
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {loading && userId ? (
          <>
            <SectionTitle title="Collection" icon="gift-outline" sairaOnly />
            <View style={s.grid}>
              {[0, 1, 2].map((idx) => (
                <View key={idx} style={[s.card, { width: cardWidth }]}>
                  <GiftSkeletonBlock style={s.skeletonArt} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />
                  <GiftSkeletonBlock style={s.skeletonLine} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />
                </View>
              ))}
            </View>
          </>
        ) : collectionError ? (
          <>
            <Banner tone="warn" text={collectionError} sairaOnly />
            <Gap size={12} />
            <SettingsGroup compact>
              <Setting
                sairaOnly
                icon="lock-closed-outline"
                label="Collection unavailable"
                sub="This user's gift showcase is private or unavailable."
                last
              />
            </SettingsGroup>
          </>
        ) : !entries.length ? (
          <SettingsGroup compact>
            <Setting
              sairaOnly
              icon="gift-outline"
              label="No public gifts yet"
              sub="Public gifts received by this user will appear here."
              last
            />
          </SettingsGroup>
        ) : (
          <>
            <SectionTitle
              title="Public gifts"
              icon="gift-outline"
              hint={`${collection?.totalReceived || 0} received`}
              sairaOnly
            />
            <View style={s.grid}>
              {entries.map((entry, index) => {
                const gift = (entry.gift || {}) as GiftRecord;
                return (
                  <View
                    key={entry.id || `${gift.slug}-${index}`}
                    style={[s.card, { width: cardWidth }]}
                  >
                    <View style={s.artBox}>
                      <GiftArtwork sourceUri={imageUrl(gift.image)} style={s.image} fallbackStyle={s.emoji} fallback={gift.icon || "🎁"} />
                    </View>
                    <SairaText style={s.name} numberOfLines={1}>
                      {gift.name || "Gift"}
                    </SairaText>
                    {entry.personalMessage ? (
                      <SairaText style={s.message} numberOfLines={2}>
                        {entry.personalMessage}
                      </SairaText>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function makeStyles(p: UiPalette) {
  return StyleSheet.create({
    grid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
    },
    card: {
      alignItems: "center",
      padding: 10,
      borderWidth: 1,
      borderColor: p.line,
      borderRadius: RADIUS.global,
      backgroundColor: p.card,
      gap: 6,
    },
    artBox: {
      width: 60,
      height: 60,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    image: {
      width: 48,
      height: 48,
    },
    emoji: {
      fontSize: 32,
      lineHeight: 40,
    },
    name: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: p.text,
      textAlign: "center",
    },
    message: {
      fontFamily: fonts.regular,
      fontSize: 11,
      color: p.muted,
      textAlign: "center",
    },
    skeletonArt: {
      width: 56,
      height: 56,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    skeletonLine: {
      width: "75%",
      height: 11,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
  });
}
