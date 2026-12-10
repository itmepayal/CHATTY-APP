import { RADIUS } from "../../theme/radius";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { BottomSheet, fonts, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import {
  getPackId,
  getStickerId,
  resolveStickerUrl,
  type Sticker,
} from "../../lib/api/stickers.api";
import {
  stickersStore,
  useStickersStore,
} from "../../lib/stickers/stickersStore";
import { alpha } from "../../theme/theme";
import { GiftSkeletonBlock } from "../gifts/GiftSkeletonBlock";

type Props = {
  visible: boolean;
  onClose: () => void;
  onSelect: (sticker: Sticker, packName?: string) => void;
};
type PickerTab = "Recent" | "Favorites" | "Packs";

export function StickerPickerSheet({ visible, onClose, onSelect }: Props) {
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const router = useRouter();
  const store = useStickersStore();

  const [tab, setTab] = useState<PickerTab>("Packs");
  const [packId, setPackId] = useState("");
  const [filterText, setFilterText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const mountedRef = useRef(true);
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, []);

  const loadData = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const currentData = stickersStore.getState();
    const hasCached =
      currentData.library.length > 0 ||
      currentData.favorites.length > 0 ||
      currentData.recent.length > 0;
    if (!hasCached) setLoading(true);
    setError("");
    try {
      const results = await Promise.allSettled([
        stickersStore.loadLibrary(controller.signal),
        stickersStore.loadFavorites(controller.signal),
        stickersStore.loadRecent(controller.signal),
      ]);
      if (controller.signal.aborted || !mountedRef.current) return;
      if (results.every((r) => r.status === "rejected")) {
        setError(
          "Could not load stickers. Check your connection and try again.",
        );
      }
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        if (!controller.signal.aborted && mountedRef.current) {
          setLoading(false);
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => void loadData(), 0);
    return () => {
      clearTimeout(timer);
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [visible, loadData]);

  const activePack =
    store.library.find((item) => getPackId(item) === packId) ||
    store.library[0];
  const activePackId = getPackId(activePack);

  const favoriteIds = useMemo(
    () => new Set(store.favorites.map((item) => getStickerId(item))),
    [store.favorites],
  );

  const rawStickers = useMemo(() => {
    if (tab === "Recent") return store.recent;
    if (tab === "Favorites") return store.favorites;
    return activePack?.stickers || [];
  }, [tab, store.recent, store.favorites, activePack]);

  const visibleStickers = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return rawStickers;
    return rawStickers.filter((item) => {
      const hay = [
        item.name,
        item.altText,
        item.packName,
        ...(Array.isArray(item.keywords) ? item.keywords : []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rawStickers, filterText]);

  const send = (item: Sticker) => {
    if (!item?.url) {
      Alert.alert(
        "Sticker unavailable",
        "This sticker does not have an image URL.",
      );
      return;
    }
    const payload: Sticker = {
      ...item,
      stickerId: getStickerId(item),
      packId: item.packId || activePack?._id || activePack?.id,
      packName: item.packName || activePack?.name || "Sticker",
    };
    stickersStore.recordLocalStickerUsage(payload);
    onSelect(payload, payload.packName);
    onClose();
  };

  const handleToggleFavorite = async (item: Sticker) => {
    try {
      await stickersStore.toggleFavorite(item);
    } catch (err) {
      Alert.alert(
        "Favorites",
        err instanceof Error ? err.message : "Could not update favorite.",
      );
    }
  };

  const openMarketplace = () => {
    onClose();
    router.push("/stickers");
  };

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <View style={s.root}>
        <View style={s.header}>
          <View>
            <SairaText style={s.title}>Stickers</SairaText>
            <SairaText style={s.sub}>
              Tap to send, hold heart to save to favorites
            </SairaText>
          </View>
          <Pressable
            onPress={onClose}
            style={s.close}
            accessibilityRole="button"
            accessibilityLabel="Close sticker picker"
          >
            <Ionicons name="close" size={19} color={p.text} />
          </Pressable>
        </View>

        {loading ? (
          <View accessibilityLabel="Loading stickers">
            <View style={s.tabs}>
              {[0, 1, 2].map((i) => (
                <GiftSkeletonBlock key={i} style={[s.tabSkeleton, { width: [88, 82, 96][i] }]} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />
              ))}
            </View>
            <View style={s.searchBox}>
              <GiftSkeletonBlock style={s.searchSkeletonIcon} baseColor={p.muted} shimmerColor={alpha(p.text, 0.12)} />
              <GiftSkeletonBlock style={s.searchSkeletonText} baseColor={p.muted} shimmerColor={alpha(p.text, 0.12)} />
            </View>
            {tab === "Packs" && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.packs}>
                {[0, 1, 2].map((i) => (
                  <GiftSkeletonBlock key={i} style={[s.packSkeleton, { width: [112, 92, 126][i] }]} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />
                ))}
              </ScrollView>
            )}
            <ScrollView contentContainerStyle={s.grid}>
              {Array.from({ length: 12 }, (_, i) => (
                <GiftSkeletonBlock key={i} style={s.tile} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />
              ))}
            </ScrollView>
          </View>
        ) : (
          <>
            <View style={s.tabs}>
              {(["Packs", "Recent", "Favorites"] as PickerTab[]).map((x) => {
                const count =
                  x === "Packs"
                    ? store.library.length
                    : x === "Recent"
                      ? store.recent.length
                      : store.favorites.length;
                const active = tab === x;
                return (
                  <Pressable
                    key={x}
                    onPress={() => setTab(x)}
                    style={[s.tab, active && s.active]}
                    accessibilityRole="button"
                  >
                    <SairaText
                      style={[
                        s.tabText,
                        active && { color: p.primary, fontFamily: fonts.semiBold },
                      ]}
                    >
                      {x} ({count})
                    </SairaText>
                  </Pressable>
                );
              })}
            </View>

            <View style={s.searchBox}>
              <Ionicons name="search-outline" size={16} color={p.muted} />
              <TextInput
                value={filterText}
                onChangeText={setFilterText}
                placeholder="Filter stickers..."
                placeholderTextColor={p.muted}
                style={s.searchInput}
              />
              {filterText ? (
                <Pressable
                  onPress={() => setFilterText("")}
                  hitSlop={8}
                  accessibilityLabel="Clear filter"
                >
                  <Ionicons name="close-circle" size={16} color={p.muted} />
                </Pressable>
              ) : null}
            </View>
          </>
        )}

        {!loading && tab === "Packs" && store.library.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.packs}
          >
            {store.library.map((item) => {
              const id = getPackId(item);
              const selected = id === activePackId;
              const coverUri = resolveStickerUrl(
                item.coverUrl || item.stickers?.[0]?.thumbnailUrl || item.stickers?.[0]?.url,
              );
              return (
                <Pressable
                  onPress={() => setPackId(id)}
                  key={id}
                  style={[s.pack, selected && s.active]}
                >
                  {coverUri ? (
                    <Image
                      source={{ uri: coverUri }}
                      style={s.packThumb}
                      contentFit="contain"
                    />
                  ) : null}
                  <SairaText
                    numberOfLines={1}
                    style={[
                      s.packText,
                      selected && {
                        color: p.primary,
                        fontFamily: fonts.semiBold,
                      },
                    ]}
                  >
                    {item.name || "Pack"}
                  </SairaText>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {!loading && error && rawStickers.length === 0 ? (
          <View style={s.center}>
            <SairaText style={{ color: p.danger, textAlign: "center" }}>
              {error}
            </SairaText>
            <Pressable
              onPress={() => void loadData()}
              style={[s.retryBtn, { backgroundColor: alpha(p.primary, 0.14) }]}
            >
              <SairaText style={{ color: p.primary, fontFamily: fonts.semiBold }}>
                Retry
              </SairaText>
            </Pressable>
          </View>
        ) : !loading ? (
          <ScrollView contentContainerStyle={s.grid}>
            {visibleStickers.length ? (
              visibleStickers.map((item, i) => {
                const sid = getStickerId(item);
                const uri = resolveStickerUrl(item.thumbnailUrl || item.url);
                const fav = favoriteIds.has(sid);
                return (
                  <Pressable
                    onPress={() => send(item)}
                    onLongPress={() => void handleToggleFavorite(item)}
                    key={sid || `sticker-${i}`}
                    style={s.tile}
                    accessibilityRole="button"
                    accessibilityLabel={item.name || "Send sticker"}
                  >
                    {uri ? (
                      <Image
                        source={{ uri }}
                        style={s.image}
                        contentFit="contain"
                      />
                    ) : (
                      <Ionicons
                        name="image-outline"
                        size={26}
                        color={p.muted}
                      />
                    )}
                    <Pressable
                      onPress={() => void handleToggleFavorite(item)}
                      hitSlop={8}
                      style={[
                        s.favDot,
                        { backgroundColor: alpha(p.card, 0.9) },
                      ]}
                      accessibilityLabel={
                        fav ? "Remove from favorites" : "Add to favorites"
                      }
                    >
                      <Ionicons
                        name={fav ? "heart" : "heart-outline"}
                        size={12}
                        color={fav ? p.danger : p.muted}
                      />
                    </Pressable>
                  </Pressable>
                );
              })
            ) : (
              <View style={s.center}>
                <SairaText style={{ color: p.muted, textAlign: "center" }}>
                  {filterText.trim()
                    ? "No stickers match your filter."
                    : tab === "Packs" && !store.library.length
                      ? "Install a sticker pack from the Marketplace to get started."
                      : tab === "Favorites"
                        ? "Tap the heart on any sticker to save it here."
                        : "Recently sent stickers will appear here."}
                </SairaText>
              </View>
            )}
          </ScrollView>
        ) : null}

        <Pressable
          onPress={openMarketplace}
          style={s.market}
          accessibilityRole="button"
          accessibilityLabel="Browse sticker marketplace"
        >
          <Ionicons name="storefront-outline" size={17} color={p.primary} />
          <SairaText style={{ color: p.primary, fontFamily: fonts.semiBold }}>
            Browse sticker marketplace
          </SairaText>
        </Pressable>
      </View>
    </BottomSheet>
  );
}

function makeStyles(p: ReturnType<typeof usePalette>) {
  return StyleSheet.create({
    root: { paddingHorizontal: 17, paddingBottom: 10, height: 500 },
    header: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 10,
    },
    title: { color: p.text, fontSize: 19, fontFamily: fonts.bold },
    sub: { color: p.muted, fontSize: 11 },
    close: { padding: 8, backgroundColor: p.surface, borderRadius: RADIUS.global },
    tabs: { flexDirection: "row", gap: 8 },
    tabSkeleton: { height: 32, borderRadius: RADIUS.global },
    tab: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    active: { backgroundColor: alpha(p.primary, 0.14) },
    tabText: { color: p.text2, fontSize: 12 },
    searchBox: {
      marginTop: 8,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: p.surface,
      borderRadius: RADIUS.global,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    searchInput: {
      flex: 1,
      color: p.text,
      fontFamily: fonts.regular,
      fontSize: 13,
      paddingVertical: 2,
    },
    searchSkeletonIcon: { width: 16, height: 16, borderRadius: RADIUS.full },
    searchSkeletonText: { width: "42%", height: 12, borderRadius: RADIUS.full },
    packs: { gap: 7, paddingVertical: 8 },
    pack: {
      maxWidth: 138,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    packThumb: { width: 18, height: 18 },
    packSkeleton: { height: 32, borderRadius: RADIUS.global },
    packText: { color: p.text, fontSize: 11 },
    grid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 9,
      paddingVertical: 8,
    },
    tile: {
      width: "22%",
      aspectRatio: 1,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    image: { width: "78%", height: "78%" },
    favDot: {
      position: "absolute",
      top: 4,
      right: 4,
      width: 20,
      height: 20,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    center: {
      minHeight: 150,
      width: "100%",
      alignItems: "center",
      justifyContent: "center",
      padding: 18,
    },
    retryBtn: {
      marginTop: 10,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: RADIUS.global,
    },
    market: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.line,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingTop: 10,
    },
  });
}
