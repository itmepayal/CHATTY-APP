import { RADIUS } from "../theme/radius";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import {
  BottomSheet,
  HeaderButton,
  Screen,
  ScreenTop,
  fonts,
  usePalette,
  useScrolled,
} from "../components/ui";
import { SairaText } from "../components/ui/SairaText";
import { useStickers } from "../hooks/useStickers";
import { useToast } from "../hooks/useToast";
import {
  getPackId,
  getStickerId,
  resolveStickerUrl,
  stickersApi,
  validateStickerFiles,
  type Sticker,
  type StickerPack,
  type UploadableStickerFile,
} from "../lib/api/stickers.api";
import { alpha } from "../theme/theme";

type Tab = "Marketplace" | "Library" | "Favorites" | "Recent" | "Creator";
type MarketFilter =
  | "all"
  | "featured"
  | "trending"
  | "popular"
  | "newest"
  | "free"
  | "premium";
type MarketSort = "" | "popular" | "trending" | "newest" | "name" | "stickers_count";

const TABS: Tab[] = ["Marketplace", "Library", "Favorites", "Recent", "Creator"];
const FILTER_OPTIONS: { value: MarketFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "featured", label: "Featured" },
  { value: "trending", label: "Trending" },
  { value: "popular", label: "Popular" },
  { value: "newest", label: "Newest" },
  { value: "free", label: "Free" },
  { value: "premium", label: "Premium" },
];
const SORT_OPTIONS: { value: MarketSort; label: string }[] = [
  { value: "", label: "Default" },
  { value: "popular", label: "Most Installed" },
  { value: "trending", label: "Trending" },
  { value: "newest", label: "Recent" },
  { value: "name", label: "A-Z" },
  { value: "stickers_count", label: "Most Stickers" },
];

type PaletteType = ReturnType<typeof usePalette>;

function PackArtwork({
  pack,
  size = 56,
  p,
}: {
  pack: StickerPack;
  size?: number;
  p: PaletteType;
}) {
  const [failed, setFailed] = useState(false);
  const uri = resolveStickerUrl(
    pack.coverUrl ||
      pack.previewStickers?.[0]?.thumbnailUrl ||
      pack.previewStickers?.[0]?.url ||
      pack.stickers?.[0]?.thumbnailUrl ||
      pack.stickers?.[0]?.url,
  );
  if (!uri || failed) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: RADIUS.global,
          backgroundColor: p.surface,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Ionicons name="happy-outline" size={Math.round(size * 0.45)} color={p.primary} />
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={{ width: size, height: size, borderRadius: RADIUS.global }}
      contentFit="contain"
      onError={() => setFailed(true)}
    />
  );
}

function PackSkeleton({ p }: { p: PaletteType }) {
  return (
    <View
      style={{
        width: 174,
        borderRadius: RADIUS.global,
        padding: 12,
        gap: 10,
        backgroundColor: p.card,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: p.line,
      }}
    >
      <View style={{ width: 52, height: 52, borderRadius: RADIUS.full, backgroundColor: p.surface }} />
      <View style={{ height: 14, width: "75%", borderRadius: RADIUS.full, backgroundColor: p.surface }} />
      <View style={{ height: 11, width: "55%", borderRadius: RADIUS.full, backgroundColor: p.surface }} />
      <View style={{ height: 32, borderRadius: RADIUS.global, backgroundColor: p.surface }} />
    </View>
  );
}

function PackCard({
  pack,
  installed,
  busy,
  p,
  styles,
  onOpen,
  onAction,
}: {
  pack: StickerPack;
  installed: boolean;
  busy: boolean;
  p: PaletteType;
  styles: ReturnType<typeof makeStyles>;
  onOpen: (pack: StickerPack) => void;
  onAction: (pack: StickerPack, installed: boolean) => void;
}) {
  const isPaid = Boolean(pack.isPremium && Number(pack.coinPrice || 0) > 0);
  const priceLabel = isPaid ? `${Number(pack.coinPrice)} coins` : "Free";
  return (
    <Pressable
      onPress={() => onOpen(pack)}
      style={[styles.card, { backgroundColor: p.card, borderColor: p.line }]}
      accessibilityRole="button"
      accessibilityLabel={`${pack.name || "Sticker pack"} details`}
    >
      <View style={styles.cardTopRow}>
        <PackArtwork pack={pack} size={52} p={p} />
        <View style={{ flex: 1, gap: 2 }}>
          <SairaText numberOfLines={1} style={[styles.cardTitle, { color: p.text }]}>
            {pack.name || "Sticker Pack"}
          </SairaText>
          <SairaText numberOfLines={1} style={[styles.cardMeta, { color: p.muted }]}>
            {pack.stickersCount ?? pack.stickers?.length ?? 0} stickers
            {pack.creatorName ? ` · ${pack.creatorName}` : ""}
          </SairaText>
        </View>
      </View>

      <View style={styles.pillRow}>
        {pack.category ? (
          <View style={[styles.miniPill, { backgroundColor: p.surface }]}>
            <SairaText numberOfLines={1} style={{ color: p.text2, fontSize: 10, textTransform: "capitalize" }}>
              {pack.category}
            </SairaText>
          </View>
        ) : null}
        <View
          style={[
            styles.miniPill,
            { backgroundColor: alpha(isPaid ? p.primary : p.online, 0.14) },
          ]}
        >
          <SairaText
            style={{
              color: isPaid ? p.primary : p.online,
              fontSize: 10,
              fontFamily: fonts.semiBold,
            }}
          >
            {priceLabel}
          </SairaText>
        </View>
        {pack.isAnimated ? (
          <View style={[styles.miniPill, { backgroundColor: alpha(p.primary, 0.1) }]}>
            <SairaText style={{ color: p.primary, fontSize: 10 }}>Animated</SairaText>
          </View>
        ) : null}
      </View>

      <Pressable
        onPress={(event) => {
          event.stopPropagation();
          onAction(pack, installed);
        }}
        disabled={busy}
        style={[
          styles.btn,
          {
            backgroundColor: installed ? alpha(p.online, 0.16) : p.primary,
            opacity: busy ? 0.65 : 1,
          },
        ]}
        accessibilityRole="button"
      >
        {busy ? (
          <ActivityIndicator size="small" color={installed ? p.online : p.card} />
        ) : (
          <SairaText
            style={{
              color: installed ? p.online : p.card,
              fontSize: 12,
              fontFamily: fonts.semiBold,
            }}
          >
            {installed ? "Installed" : isPaid && !pack.isOwned ? `Buy ${Number(pack.coinPrice)}` : "Install"}
          </SairaText>
        )}
      </Pressable>
    </Pressable>
  );
}

function StickerTile({
  sticker,
  favorite,
  p,
  styles,
  onPress,
  onToggleFavorite,
}: {
  sticker: Sticker;
  favorite: boolean;
  p: PaletteType;
  styles: ReturnType<typeof makeStyles>;
  onPress?: () => void;
  onToggleFavorite: (sticker: Sticker) => void;
}) {
  const [failed, setFailed] = useState(false);
  const uri = resolveStickerUrl(sticker.thumbnailUrl || sticker.url);
  return (
    <Pressable
      onPress={onPress || (() => onToggleFavorite(sticker))}
      style={[styles.stickerTile, { backgroundColor: p.surface, borderColor: p.line }]}
      accessibilityRole="button"
      accessibilityLabel={sticker.name || "Sticker"}
    >
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={styles.stickerImg}
          contentFit="contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <Ionicons name="image-outline" size={24} color={p.muted} />
      )}
      <Pressable
        onPress={(event) => {
          event.stopPropagation();
          onToggleFavorite(sticker);
        }}
        hitSlop={8}
        style={[styles.favCorner, { backgroundColor: alpha(p.card, 0.92) }]}
        accessibilityRole="button"
        accessibilityLabel={favorite ? "Remove from favorites" : "Add to favorites"}
      >
        <Ionicons
          name={favorite ? "heart" : "heart-outline"}
          size={13}
          color={favorite ? p.danger : p.muted}
        />
      </Pressable>
    </Pressable>
  );
}

export default function StickerMarketplaceScreen() {
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const router = useRouter();
  const toast = useToast();
  const state = useStickers();
  const { scrolled, onScroll } = useScrolled();
  const mountedRef = useRef(true);

  const [tab, setTab] = useState<Tab>("Marketplace");
  const [category, setCategory] = useState("all");
  const [filter, setFilter] = useState<MarketFilter>("all");
  const [sort, setSort] = useState<MarketSort>("");
  const [refreshing, setRefreshing] = useState(false);

  // Pack detail bottom sheet state
  const [selectedPack, setSelectedPack] = useState<StickerPack | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const detailAbortRef = useRef<AbortController | null>(null);

  // Creator studio state
  const [packName, setPackName] = useState("");
  const [packDescription, setPackDescription] = useState("");
  const [packCategory, setPackCategory] = useState("reactions");
  const [packTags, setPackTags] = useState("");
  const [packPremium, setPackPremium] = useState(false);
  const [packCoinPrice, setPackCoinPrice] = useState("50");
  const [activeCreatorPack, setActiveCreatorPack] = useState<StickerPack | null>(null);
  const [creatingPack, setCreatingPack] = useState(false);
  const [uploadingStickers, setUploadingStickers] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submittingPack, setSubmittingPack] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      detailAbortRef.current?.abort();
    };
  }, []);

  const currentBrowseParams = useMemo(
    () => ({
      category: category === "all" ? undefined : category,
      filter: filter === "all" ? undefined : filter,
      sort: sort || undefined,
      limit: 24,
      page: 1,
    }),
    [category, filter, sort],
  );

  const { refresh: refreshStickers, loadCreatorPacks } = state;

  useFocusEffect(
    useCallback(() => {
      void refreshStickers(currentBrowseParams);
      void loadCreatorPacks().catch(() => {});
    }, [refreshStickers, loadCreatorPacks, currentBrowseParams]),
  );

  const onPullRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([
        state.refresh(currentBrowseParams),
        state.loadCreatorPacks(),
      ]);
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  };

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/chats");
    }
  };

  const installedIds = useMemo(
    () => new Set(state.library.map((item) => getPackId(item)).filter(Boolean)),
    [state.library],
  );
  const favoriteIds = useMemo(
    () => new Set(state.favorites.map((item) => getStickerId(item)).filter(Boolean)),
    [state.favorites],
  );

  const openPackDetails = useCallback(async (pack: StickerPack) => {
    const id = getPackId(pack);
    if (!id) return;
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;

    setSelectedPack(pack);
    setDetailError("");
    setDetailLoading(true);
    try {
      const fullPack = await stickersApi.details(id, controller.signal);
      if (mountedRef.current && !controller.signal.aborted) {
        setSelectedPack(fullPack);
      }
    } catch (error) {
      if (mountedRef.current && !controller.signal.aborted) {
        setDetailError(
          error instanceof Error
            ? error.message
            : "Could not load full sticker pack details.",
        );
      }
    } finally {
      if (detailAbortRef.current === controller) {
        detailAbortRef.current = null;
        if (mountedRef.current) setDetailLoading(false);
      }
    }
  }, []);

  const closePackDetails = () => {
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    setSelectedPack(null);
    setDetailError("");
  };

  const executePurchase = async (pack: StickerPack) => {
    const id = getPackId(pack);
    try {
      const result = await state.purchasePack(pack);
      if (!mountedRef.current) return;
      if (result?.alreadyOwned) {
        toast.info(`"${pack.name || "Pack"}" is already in your library.`);
      } else {
        toast.success(`Unlocked "${pack.name || "Sticker Pack"}"!`);
      }
      setSelectedPack((current) =>
        current && getPackId(current) === id
          ? { ...current, isInstalled: true, isOwned: true }
          : current,
      );
    } catch (error) {
      if (!mountedRef.current) return;
      toast.error(
        error instanceof Error ? error.message : "Could not purchase pack.",
      );
      void state.loadWallet();
    }
  };

  const handlePackAction = async (pack: StickerPack, isInstalled: boolean) => {
    const id = getPackId(pack);
    if (!id || state.busyPackIds[id]) return;

    if (isInstalled) {
      Alert.alert(
        "Uninstall sticker pack",
        `Remove "${pack.name || "this pack"}" from your library?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Uninstall",
            style: "destructive",
            onPress: () => {
              void (async () => {
                try {
                  await state.uninstallPack(id);
                  if (!mountedRef.current) return;
                  toast.success(`Removed "${pack.name || "pack"}".`);
                  setSelectedPack((current) =>
                    current && getPackId(current) === id
                      ? { ...current, isInstalled: false }
                      : current,
                  );
                } catch (error) {
                  if (mountedRef.current) {
                    toast.error(
                      error instanceof Error
                        ? error.message
                        : "Could not uninstall pack.",
                    );
                  }
                }
              })();
            },
          },
        ],
      );
      return;
    }

    const coinPrice = Number(pack.coinPrice || 0);
    if (pack.isPremium && coinPrice > 0 && !pack.isOwned) {
      const latestBalance =
        state.walletBalance !== null
          ? state.walletBalance
          : await state.loadWallet();
      if (latestBalance !== null && latestBalance < coinPrice) {
        Alert.alert(
          "Insufficient coins",
          `This pack costs ${coinPrice} coins, and your balance is ${latestBalance} coins.`,
        );
        return;
      }
      Alert.alert(
        "Confirm purchase",
        `Purchase "${pack.name || "this pack"}" for ${coinPrice} coins?${
          latestBalance !== null ? `\nCurrent balance: ${latestBalance} coins` : ""
        }`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: `Buy (${coinPrice})`,
            onPress: () => void executePurchase(pack),
          },
        ],
      );
      return;
    }

    try {
      await state.installPack(pack);
      if (!mountedRef.current) return;
      toast.success(`Installed "${pack.name || "Sticker Pack"}".`);
      setSelectedPack((current) =>
        current && getPackId(current) === id
          ? { ...current, isInstalled: true }
          : current,
      );
    } catch (error) {
      if (mountedRef.current) {
        toast.error(
          error instanceof Error ? error.message : "Could not install pack.",
        );
      }
    }
  };

  const handleToggleFavorite = async (sticker: Sticker) => {
    try {
      const nowFav = await state.toggleFavorite(sticker);
      if (mountedRef.current) {
        toast.info(
          nowFav ? "Saved to Favorites." : "Removed from Favorites.",
        );
      }
    } catch (error) {
      if (mountedRef.current) {
        toast.error(
          error instanceof Error ? error.message : "Could not update favorite.",
        );
      }
    }
  };

  const handleMoveLibraryPack = async (index: number, delta: -1 | 1) => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= state.library.length) return;
    const reordered = [...state.library];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    const orderedIds = reordered.map((item) => getPackId(item)).filter(Boolean);
    if (!orderedIds.length) return;
    try {
      await state.reorderPacks(orderedIds);
    } catch (error) {
      if (mountedRef.current) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not save new pack order.",
        );
      }
    }
  };

  const handleClearRecent = () => {
    if (!state.recent.length) return;
    Alert.alert(
      "Clear recent stickers",
      "Remove all recently used stickers from your history?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                await state.clearRecent();
                if (mountedRef.current) toast.success("Recent stickers cleared.");
              } catch (error) {
                if (mountedRef.current) {
                  toast.error(
                    error instanceof Error
                      ? error.message
                      : "Could not clear recent stickers.",
                  );
                }
              }
            })();
          },
        },
      ],
    );
  };

  const applyBrowseQuery = (nextCategory: string, nextFilter: MarketFilter, nextSort: MarketSort) => {
    setCategory(nextCategory);
    setFilter(nextFilter);
    setSort(nextSort);
    void state
      .loadPacks({
        category: nextCategory === "all" ? undefined : nextCategory,
        filter: nextFilter === "all" ? undefined : nextFilter,
        sort: nextSort || undefined,
        limit: 24,
        page: 1,
      })
      .catch(() => {});
  };

  const handleCreateCreatorPack = async () => {
    const cleanName = packName.trim();
    if (!cleanName || creatingPack) {
      if (!cleanName) toast.error("Enter a name for your sticker pack.");
      return;
    }
    const parsedPrice = packPremium ? Math.max(1, Number(packCoinPrice) || 50) : 0;
    const tags = packTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setCreatingPack(true);
    try {
      const created = await stickersApi.createPack({
        name: cleanName,
        description: packDescription.trim() || undefined,
        category: packCategory,
        tags: tags.length ? tags : undefined,
        isPremium: packPremium,
        coinPrice: parsedPrice,
      });
      if (!mountedRef.current) return;
      setActiveCreatorPack(created);
      setPackName("");
      setPackDescription("");
      setPackTags("");
      await state.loadCreatorPacks().catch(() => {});
      toast.success(`Draft "${created.name || cleanName}" created!`);
    } catch (error) {
      if (mountedRef.current) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not create draft pack.",
        );
      }
    } finally {
      if (mountedRef.current) setCreatingPack(false);
    }
  };

  const handleUploadStickers = async () => {
    const targetPackId = getPackId(activeCreatorPack);
    if (!targetPackId || uploadingStickers) return;

    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        "Permission required",
        "Allow photo library access to choose sticker images.",
      );
      return;
    }

    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: 30,
      quality: 1,
    });
    if (picked.canceled || !picked.assets.length) return;

    const files: UploadableStickerFile[] = picked.assets.map((asset, i) => {
      const fileName =
        asset.fileName ||
        asset.uri.split("/").pop() ||
        `sticker-${i + 1}.png`;
      const mime =
        asset.mimeType ||
        (/\.webp$/i.test(fileName)
          ? "image/webp"
          : /\.gif$/i.test(fileName)
            ? "image/gif"
            : /\.svg$/i.test(fileName)
              ? "image/svg+xml"
              : "image/png");
      return {
        uri: asset.uri,
        name: fileName,
        type: mime,
        size: asset.fileSize,
      };
    });

    try {
      validateStickerFiles(files);
    } catch (validationError) {
      toast.error(
        validationError instanceof Error
          ? validationError.message
          : "Invalid sticker file selection.",
      );
      return;
    }

    setUploadingStickers(true);
    setUploadProgress(0);
    try {
      const uploaded = await stickersApi.upload(
        targetPackId,
        files,
        (pct) => {
          if (mountedRef.current) setUploadProgress(pct);
        },
      );
      if (!mountedRef.current) return;
      const updatedList = await state.loadCreatorPacks().catch(() => state.creatorPacks);
      const refreshedPack = updatedList.find((item) => getPackId(item) === targetPackId);
      setActiveCreatorPack((prev) =>
        refreshedPack ||
        (prev
          ? {
              ...prev,
              stickersCount: (prev.stickersCount || 0) + uploaded.length,
            }
          : prev),
      );
      toast.success(`Uploaded ${uploaded.length} sticker${uploaded.length === 1 ? "" : "s"}.`);
    } catch (error) {
      if (mountedRef.current) {
        toast.error(
          error instanceof Error ? error.message : "Could not upload stickers.",
        );
      }
    } finally {
      if (mountedRef.current) {
        setUploadingStickers(false);
        setUploadProgress(0);
      }
    }
  };

  const handleSubmitCreatorPack = async () => {
    const targetPackId = getPackId(activeCreatorPack);
    if (!targetPackId || submittingPack) return;
    const count =
      activeCreatorPack?.stickersCount ??
      activeCreatorPack?.stickers?.length ??
      0;
    if (count < 3) {
      Alert.alert(
        "Minimum 3 stickers required",
        `Upload at least 3 stickers before submitting (${count}/3 uploaded).`,
      );
      return;
    }

    setSubmittingPack(true);
    try {
      const submitted = await stickersApi.submit(targetPackId);
      if (!mountedRef.current) return;
      setActiveCreatorPack(submitted);
      await state.loadCreatorPacks().catch(() => {});
      toast.success("Submitted pack for admin review!");
    } catch (error) {
      if (mountedRef.current) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not submit pack for review.",
        );
      }
    } finally {
      if (mountedRef.current) setSubmittingPack(false);
    }
  };

  const isFilteringMarketplace =
    Boolean(state.query.trim()) ||
    category !== "all" ||
    filter !== "all" ||
    sort !== "";

  const activeError =
    state.errors[
      tab === "Marketplace"
        ? state.query.trim()
          ? "search"
          : "packs"
        : tab.toLowerCase()
    ] ||
    state.errors.discover ||
    "";

  const discoverRails: { title: string; data: StickerPack[] }[] = [
    { title: "Featured Packs", data: state.discover.featured },
    { title: "Trending Now", data: state.discover.trending },
    { title: "Popular Packs", data: state.discover.popular },
    { title: "New Arrivals", data: state.discover.newest },
  ];

  const creatorCategories =
    state.categories.length > 0
      ? state.categories
          .map((c) => c.slug || c.name || "reactions")
          .filter(Boolean)
      : ["reactions", "animals", "memes", "greetings"];

  const selectedPackInstalled = selectedPack
    ? Boolean(selectedPack.isInstalled || installedIds.has(getPackId(selectedPack)))
    : false;
  const selectedPackId = getPackId(selectedPack);
  const selectedPackBusy = Boolean(selectedPackId && state.busyPackIds[selectedPackId]);
  const selectedPackIsPaid = Boolean(
    selectedPack?.isPremium && Number(selectedPack?.coinPrice || 0) > 0,
  );

  return (
    <Screen>
      <ScreenTop
        title="Sticker Marketplace"
        subtitle={`${state.library.length} installed · ${state.favorites.length} favorites`}
        scrolled={scrolled}
        actions={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Pressable
              onPress={() => void state.loadWallet()}
              style={[
                s.walletPill,
                { backgroundColor: alpha(p.primary, 0.14), borderColor: alpha(p.primary, 0.25) },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Refresh coin balance"
            >
              <Ionicons name="sparkles" size={14} color={p.primary} />
              <SairaText style={{ color: p.primary, fontSize: 12, fontFamily: fonts.semiBold }}>
                {state.walletLoading
                  ? "..."
                  : state.walletBalance !== null
                    ? `${state.walletBalance}`
                    : "--"}
              </SairaText>
            </Pressable>
            <HeaderButton icon="arrow-back" label="Go back" onPress={goBack} />
          </View>
        }
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.tabs}
        style={s.tabsBar}
      >
        {TABS.map((t) => {
          const active = tab === t;
          return (
            <Pressable
              key={t}
              onPress={() => setTab(t)}
              style={[
                s.tab,
                { backgroundColor: active ? alpha(p.primary, 0.16) : p.surface },
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <SairaText
                style={{
                  color: active ? p.primary : p.text2,
                  fontSize: 13,
                  fontFamily: active ? fonts.semiBold : fonts.regular,
                }}
              >
                {t}
              </SairaText>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView
        contentContainerStyle={s.body}
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onPullRefresh()}
            tintColor={p.primary}
          />
        }
      >
        {activeError ? (
          <View
            style={[
              s.errorCard,
              {
                backgroundColor: alpha(p.danger, 0.1),
                borderColor: alpha(p.danger, 0.28),
              },
            ]}
          >
            <SairaText style={{ color: p.danger, flex: 1, fontSize: 13 }}>
              {activeError}
            </SairaText>
            <Pressable
              onPress={() => void onPullRefresh()}
              style={[s.retryPill, { backgroundColor: p.card }]}
            >
              <SairaText style={{ color: p.primary, fontSize: 12, fontFamily: fonts.semiBold }}>
                Retry
              </SairaText>
            </Pressable>
          </View>
        ) : null}

        {tab === "Marketplace" ? (
          <>
            <View style={[s.searchBox, { backgroundColor: p.surface, borderColor: p.line }]}>
              <Ionicons name="search-outline" size={18} color={p.muted} />
              <TextInput
                value={state.query}
                onChangeText={state.setQuery}
                placeholder="Search sticker packs or stickers..."
                placeholderTextColor={p.muted}
                style={[s.input, { color: p.text }]}
              />
              {state.loading.search ? (
                <ActivityIndicator size="small" color={p.primary} />
              ) : state.query ? (
                <Pressable onPress={() => state.setQuery("")} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={p.muted} />
                </Pressable>
              ) : null}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.chipRow}
            >
              <Pressable
                onPress={() => applyBrowseQuery("all", filter, sort)}
                style={[
                  s.chip,
                  {
                    backgroundColor:
                      category === "all" ? alpha(p.primary, 0.16) : p.surface,
                  },
                ]}
              >
                <SairaText
                  style={{
                    color: category === "all" ? p.primary : p.text2,
                    fontSize: 12,
                  }}
                >
                  All categories
                </SairaText>
              </Pressable>
              {state.categories.map((item) => {
                const slug = String(item.slug || item.id || item._id || item.name || "");
                const active = category === slug;
                const count =
                  item.publishedPacksCount ?? item.packsCount ?? item.packCount ?? item.count ?? 0;
                return (
                  <Pressable
                    key={slug}
                    onPress={() => applyBrowseQuery(slug, filter, sort)}
                    style={[
                      s.chip,
                      {
                        backgroundColor: active
                          ? alpha(p.primary, 0.16)
                          : p.surface,
                      },
                    ]}
                  >
                    <SairaText
                      style={{
                        color: active ? p.primary : p.text2,
                        fontSize: 12,
                      }}
                    >
                      {item.name || slug} ({count})
                    </SairaText>
                  </Pressable>
                );
              })}
            </ScrollView>

            {!state.query.trim() ? (
              <View style={{ gap: 8 }}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.chipRow}
                >
                  {FILTER_OPTIONS.map((opt) => {
                    const active = filter === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => applyBrowseQuery(category, opt.value, sort)}
                        style={[
                          s.filterChip,
                          {
                            borderColor: active ? p.primary : p.line,
                            backgroundColor: active
                              ? alpha(p.primary, 0.12)
                              : p.card,
                          },
                        ]}
                      >
                        <SairaText
                          style={{
                            color: active ? p.primary : p.text2,
                            fontSize: 11,
                          }}
                        >
                          {opt.label}
                        </SairaText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.chipRow}
                >
                  {SORT_OPTIONS.map((opt) => {
                    const active = sort === opt.value;
                    return (
                      <Pressable
                        key={opt.value || "default"}
                        onPress={() => applyBrowseQuery(category, filter, opt.value)}
                        style={[
                          s.filterChip,
                          {
                            borderColor: active ? p.primary : p.line,
                            backgroundColor: active
                              ? alpha(p.primary, 0.12)
                              : p.card,
                          },
                        ]}
                      >
                        <Ionicons
                          name="swap-vertical-outline"
                          size={12}
                          color={active ? p.primary : p.muted}
                        />
                        <SairaText
                          style={{
                            color: active ? p.primary : p.text2,
                            fontSize: 11,
                          }}
                        >
                          {opt.label}
                        </SairaText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            {(state.loading.discover || state.loading.packs) &&
            state.packs.length === 0 &&
            state.discover.featured.length === 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.rail}
              >
                <PackSkeleton p={p} />
                <PackSkeleton p={p} />
                <PackSkeleton p={p} />
              </ScrollView>
            ) : null}

            {state.query.trim() && state.searchStickers.length > 0 ? (
              <View style={{ gap: 8 }}>
                <SairaText style={[s.section, { color: p.text }]}>
                  Matching Stickers ({state.searchStickers.length})
                </SairaText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.rail}
                >
                  {state.searchStickers.map((stk, idx) => (
                    <View key={getStickerId(stk) || `search-stk-${idx}`} style={{ width: 82 }}>
                      <StickerTile
                        sticker={stk}
                        favorite={favoriteIds.has(getStickerId(stk))}
                        p={p}
                        styles={s}
                        onToggleFavorite={handleToggleFavorite}
                      />
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {!isFilteringMarketplace
              ? discoverRails.map((rail) =>
                  rail.data.length > 0 ? (
                    <View key={rail.title} style={{ gap: 8 }}>
                      <SairaText style={[s.section, { color: p.text }]}>
                        {rail.title}
                      </SairaText>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={s.rail}
                      >
                        {rail.data.map((pack) => {
                          const id = getPackId(pack);
                          const installed = Boolean(
                            pack.isInstalled || installedIds.has(id),
                          );
                          return (
                            <PackCard
                              key={id}
                              pack={pack}
                              installed={installed}
                              busy={Boolean(state.busyPackIds[id])}
                              p={p}
                              styles={s}
                              onOpen={(item) => void openPackDetails(item)}
                              onAction={(item, inst) =>
                                void handlePackAction(item, inst)
                              }
                            />
                          );
                        })}
                      </ScrollView>
                    </View>
                  ) : null,
                )
              : null}

            <View style={s.sectionHeader}>
              <SairaText style={[s.section, { color: p.text }]}>
                {state.query.trim() ? "Matching Packs" : "Browse Packs"}
              </SairaText>
              <SairaText style={{ color: p.muted, fontSize: 12 }}>
                {state.pagination.total > 0
                  ? `${state.packs.length} of ${state.pagination.total}`
                  : `${state.packs.length} packs`}
              </SairaText>
            </View>

            {state.packs.length === 0 && !state.loading.packs && !state.loading.search ? (
              <View style={[s.emptyCard, { backgroundColor: p.card, borderColor: p.line }]}>
                <Ionicons name="sparkles-outline" size={30} color={p.muted} />
                <SairaText style={{ color: p.text, fontFamily: fonts.semiBold }}>
                  No sticker packs found
                </SairaText>
                <SairaText style={{ color: p.muted, fontSize: 12, textAlign: "center" }}>
                  Try a different search term or clear your category/filter selection.
                </SairaText>
              </View>
            ) : (
              <View style={s.gridWrap}>
                {state.packs.map((pack) => {
                  const id = getPackId(pack);
                  const installed = Boolean(
                    pack.isInstalled || installedIds.has(id),
                  );
                  return (
                    <View key={id} style={s.gridCard}>
                      <PackCard
                        pack={pack}
                        installed={installed}
                        busy={Boolean(state.busyPackIds[id])}
                        p={p}
                        styles={s}
                        onOpen={(item) => void openPackDetails(item)}
                        onAction={(item, inst) =>
                          void handlePackAction(item, inst)
                        }
                      />
                    </View>
                  );
                })}
              </View>
            )}

            {state.pagination.hasMore && !state.query.trim() ? (
              <Pressable
                onPress={() => void state.loadMorePacks()}
                disabled={Boolean(state.loading.packsMore)}
                style={[
                  s.loadMoreBtn,
                  { backgroundColor: alpha(p.primary, 0.14), borderColor: alpha(p.primary, 0.25) },
                ]}
              >
                {state.loading.packsMore ? (
                  <ActivityIndicator size="small" color={p.primary} />
                ) : (
                  <SairaText style={{ color: p.primary, fontFamily: fonts.semiBold }}>
                    Load more packs
                  </SairaText>
                )}
              </Pressable>
            ) : null}
          </>
        ) : null}

        {tab === "Library" ? (
          state.loading.library && state.library.length === 0 ? (
            <ActivityIndicator color={p.primary} style={{ marginTop: 24 }} />
          ) : state.library.length === 0 ? (
            <View style={[s.emptyCard, { backgroundColor: p.card, borderColor: p.line }]}>
              <Ionicons name="albums-outline" size={32} color={p.muted} />
              <SairaText style={{ color: p.text, fontFamily: fonts.semiBold }}>
                Your sticker library is empty
              </SairaText>
              <SairaText style={{ color: p.muted, fontSize: 12, textAlign: "center" }}>
                Install sticker packs from Marketplace to use them in chats.
              </SairaText>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <SairaText style={{ color: p.muted, fontSize: 12 }}>
                Pack order here stays synchronized with your Chat Sticker Picker.
              </SairaText>
              {state.library.map((pack, index) => {
                const id = getPackId(pack);
                const busy = Boolean(state.busyPackIds[id]);
                return (
                  <Pressable
                    key={id}
                    onPress={() => void openPackDetails(pack)}
                    style={[s.libRow, { backgroundColor: p.card, borderColor: p.line }]}
                  >
                    <PackArtwork pack={pack} size={48} p={p} />
                    <View style={{ flex: 1 }}>
                      <SairaText numberOfLines={1} style={[s.cardTitle, { color: p.text }]}>
                        {pack.name || "Sticker Pack"}
                      </SairaText>
                      <SairaText style={{ color: p.muted, fontSize: 12 }}>
                        {pack.stickersCount ?? pack.stickers?.length ?? 0} stickers
                      </SairaText>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Pressable
                        onPress={() => void handleMoveLibraryPack(index, -1)}
                        disabled={index === 0}
                        style={[
                          s.iconMini,
                          {
                            backgroundColor: p.surface,
                            opacity: index === 0 ? 0.35 : 1,
                          },
                        ]}
                        accessibilityLabel="Move pack up"
                      >
                        <Ionicons name="arrow-up" size={16} color={p.text} />
                      </Pressable>
                      <Pressable
                        onPress={() => void handleMoveLibraryPack(index, 1)}
                        disabled={index === state.library.length - 1}
                        style={[
                          s.iconMini,
                          {
                            backgroundColor: p.surface,
                            opacity: index === state.library.length - 1 ? 0.35 : 1,
                          },
                        ]}
                        accessibilityLabel="Move pack down"
                      >
                        <Ionicons name="arrow-down" size={16} color={p.text} />
                      </Pressable>
                      <Pressable
                        onPress={() => void handlePackAction(pack, true)}
                        disabled={busy}
                        style={[
                          s.iconMini,
                          { backgroundColor: alpha(p.danger, 0.14) },
                        ]}
                        accessibilityLabel="Uninstall pack"
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color={p.danger} />
                        ) : (
                          <Ionicons name="trash-outline" size={16} color={p.danger} />
                        )}
                      </Pressable>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )
        ) : null}

        {tab === "Favorites" ? (
          state.loading.favorites && state.favorites.length === 0 ? (
            <ActivityIndicator color={p.primary} style={{ marginTop: 24 }} />
          ) : state.favorites.length === 0 ? (
            <View style={[s.emptyCard, { backgroundColor: p.card, borderColor: p.line }]}>
              <Ionicons name="heart-outline" size={32} color={p.muted} />
              <SairaText style={{ color: p.text, fontFamily: fonts.semiBold }}>
                No favorite stickers yet
              </SairaText>
              <SairaText style={{ color: p.muted, fontSize: 12, textAlign: "center" }}>
                Open any pack or chat sticker and tap its heart icon to save favorites.
              </SairaText>
            </View>
          ) : (
            <View style={s.stickerGrid}>
              {state.favorites.map((item, idx) => (
                <View key={getStickerId(item) || `fav-${idx}`} style={s.stickerGridCell}>
                  <StickerTile
                    sticker={item}
                    favorite
                    p={p}
                    styles={s}
                    onToggleFavorite={handleToggleFavorite}
                  />
                </View>
              ))}
            </View>
          )
        ) : null}

        {tab === "Recent" ? (
          <View style={{ gap: 12 }}>
            <View style={s.sectionHeader}>
              <SairaText style={[s.section, { color: p.text }]}>
                Recently Used ({state.recent.length})
              </SairaText>
              {state.recent.length > 0 ? (
                <Pressable
                  onPress={handleClearRecent}
                  style={[s.clearBtn, { backgroundColor: alpha(p.danger, 0.12) }]}
                >
                  <Ionicons name="trash-outline" size={14} color={p.danger} />
                  <SairaText style={{ color: p.danger, fontSize: 12, fontFamily: fonts.semiBold }}>
                    Clear recent
                  </SairaText>
                </Pressable>
              ) : null}
            </View>

            {state.loading.recent && state.recent.length === 0 ? (
              <ActivityIndicator color={p.primary} style={{ marginTop: 24 }} />
            ) : state.recent.length === 0 ? (
              <View style={[s.emptyCard, { backgroundColor: p.card, borderColor: p.line }]}>
                <Ionicons name="time-outline" size={32} color={p.muted} />
                <SairaText style={{ color: p.text, fontFamily: fonts.semiBold }}>
                  No recently used stickers
                </SairaText>
                <SairaText style={{ color: p.muted, fontSize: 12, textAlign: "center" }}>
                  Stickers you send in chats appear here automatically.
                </SairaText>
              </View>
            ) : (
              <View style={s.stickerGrid}>
                {state.recent.map((item, idx) => (
                  <View key={getStickerId(item) || `rec-${idx}`} style={s.stickerGridCell}>
                    <StickerTile
                      sticker={item}
                      favorite={favoriteIds.has(getStickerId(item))}
                      p={p}
                      styles={s}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  </View>
                ))}
              </View>
            )}
          </View>
        ) : null}

        {tab === "Creator" ? (
          <View style={{ gap: 14 }}>
            <View style={[s.creatorBox, { backgroundColor: p.card, borderColor: p.line }]}>
              <SairaText style={[s.section, { color: p.text }]}>
                Create Sticker Pack Draft
              </SairaText>
              <TextInput
                value={packName}
                onChangeText={setPackName}
                placeholder="Pack name (required)"
                placeholderTextColor={p.muted}
                style={[
                  s.creatorInput,
                  { backgroundColor: p.surface, color: p.text, borderColor: p.line },
                ]}
              />
              <TextInput
                value={packDescription}
                onChangeText={setPackDescription}
                placeholder="Short description (optional)"
                placeholderTextColor={p.muted}
                style={[
                  s.creatorInput,
                  { backgroundColor: p.surface, color: p.text, borderColor: p.line },
                ]}
              />
              <TextInput
                value={packTags}
                onChangeText={setPackTags}
                placeholder="Tags, comma-separated (e.g. cute, vibe)"
                placeholderTextColor={p.muted}
                style={[
                  s.creatorInput,
                  { backgroundColor: p.surface, color: p.text, borderColor: p.line },
                ]}
              />

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.chipRow}
              >
                {creatorCategories.map((cat) => {
                  const selected = packCategory === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setPackCategory(cat)}
                      style={[
                        s.chip,
                        {
                          backgroundColor: selected
                            ? alpha(p.primary, 0.16)
                            : p.surface,
                        },
                      ]}
                    >
                      <SairaText
                        style={{
                          color: selected ? p.primary : p.text2,
                          fontSize: 12,
                          textTransform: "capitalize",
                        }}
                      >
                        {cat}
                      </SairaText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={s.switchRow}>
                <View style={{ flex: 1 }}>
                  <SairaText style={{ color: p.text, fontFamily: fonts.semiBold }}>
                    Premium pack
                  </SairaText>
                  <SairaText style={{ color: p.muted, fontSize: 11 }}>
                    Charge coins when users unlock this pack
                  </SairaText>
                </View>
                <Switch value={packPremium} onValueChange={setPackPremium} />
              </View>

              {packPremium ? (
                <TextInput
                  value={packCoinPrice}
                  onChangeText={setPackCoinPrice}
                  keyboardType="number-pad"
                  placeholder="Coin price"
                  placeholderTextColor={p.muted}
                  style={[
                    s.creatorInput,
                    { backgroundColor: p.surface, color: p.text, borderColor: p.line },
                  ]}
                />
              ) : null}

              <Pressable
                onPress={() => void handleCreateCreatorPack()}
                disabled={creatingPack}
                style={[
                  s.btn,
                  { backgroundColor: p.primary, opacity: creatingPack ? 0.65 : 1 },
                ]}
              >
                {creatingPack ? (
                  <ActivityIndicator size="small" color={p.card} />
                ) : (
                  <SairaText style={{ color: p.card, fontFamily: fonts.semiBold }}>
                    Create Draft Pack
                  </SairaText>
                )}
              </Pressable>
            </View>

            {activeCreatorPack ? (
              <View style={[s.creatorBox, { backgroundColor: p.card, borderColor: p.primary }]}>
                <View style={s.sectionHeader}>
                  <View style={{ flex: 1 }}>
                    <SairaText style={{ color: p.text, fontFamily: fonts.bold, fontSize: 16 }}>
                      {activeCreatorPack.name}
                    </SairaText>
                    <SairaText style={{ color: p.muted, fontSize: 12 }}>
                      Status: {activeCreatorPack.status || "draft"} ·{" "}
                      {activeCreatorPack.stickersCount ??
                        activeCreatorPack.stickers?.length ??
                        0}{" "}
                      stickers uploaded (min 3 to submit)
                    </SairaText>
                  </View>
                </View>

                {uploadingStickers ? (
                  <View style={{ gap: 6 }}>
                    <SairaText style={{ color: p.primary, fontSize: 12 }}>
                      Uploading stickers... {uploadProgress}%
                    </SairaText>
                    <View style={[s.progressTrack, { backgroundColor: p.surface }]}>
                      <View
                        style={[
                          s.progressFill,
                          {
                            backgroundColor: p.primary,
                            width: `${uploadProgress}%`,
                          },
                        ]}
                      />
                    </View>
                  </View>
                ) : null}

                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Pressable
                    onPress={() => void handleUploadStickers()}
                    disabled={
                      uploadingStickers ||
                      activeCreatorPack.status === "pending" ||
                      activeCreatorPack.status === "published"
                    }
                    style={[
                      s.btn,
                      {
                        flex: 1,
                        backgroundColor: alpha(p.primary, 0.14),
                        opacity:
                          uploadingStickers ||
                          activeCreatorPack.status === "pending" ||
                          activeCreatorPack.status === "published"
                            ? 0.5
                            : 1,
                      },
                    ]}
                  >
                    <SairaText style={{ color: p.primary, fontFamily: fonts.semiBold }}>
                      Upload Stickers
                    </SairaText>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleSubmitCreatorPack()}
                    disabled={
                      submittingPack ||
                      activeCreatorPack.status === "pending" ||
                      activeCreatorPack.status === "published"
                    }
                    style={[
                      s.btn,
                      {
                        flex: 1,
                        backgroundColor: p.primary,
                        opacity:
                          submittingPack ||
                          activeCreatorPack.status === "pending" ||
                          activeCreatorPack.status === "published"
                            ? 0.5
                            : 1,
                      },
                    ]}
                  >
                    {submittingPack ? (
                      <ActivityIndicator size="small" color={p.card} />
                    ) : (
                      <SairaText style={{ color: p.card, fontFamily: fonts.semiBold }}>
                        {activeCreatorPack.status === "pending"
                          ? "Under Review"
                          : activeCreatorPack.status === "published"
                            ? "Published"
                            : "Submit for Review"}
                      </SairaText>
                    )}
                  </Pressable>
                </View>
              </View>
            ) : null}

            <SairaText style={[s.section, { color: p.text }]}>
              My Creator Packs ({state.creatorPacks.length})
            </SairaText>

            {state.creatorPacks.length === 0 ? (
              <View style={[s.emptyCard, { backgroundColor: p.card, borderColor: p.line }]}>
                <Ionicons name="color-wand-outline" size={30} color={p.muted} />
                <SairaText style={{ color: p.text, fontFamily: fonts.semiBold }}>
                  No creator packs yet
                </SairaText>
                <SairaText style={{ color: p.muted, fontSize: 12, textAlign: "center" }}>
                  Create a draft pack above, upload PNG, WebP, GIF, or SVG stickers (up to 5 MB each), and submit for review.
                </SairaText>
              </View>
            ) : (
              state.creatorPacks.map((pack) => {
                const id = getPackId(pack);
                const selected = getPackId(activeCreatorPack) === id;
                const statusTone =
                  pack.status === "published"
                    ? p.online
                    : pack.status === "rejected" || pack.status === "disabled"
                      ? p.danger
                      : p.primary;
                return (
                  <Pressable
                    key={id}
                    onPress={() => setActiveCreatorPack(pack)}
                    style={[
                      s.libRow,
                      {
                        backgroundColor: p.card,
                        borderColor: selected ? p.primary : p.line,
                      },
                    ]}
                  >
                    <PackArtwork pack={pack} size={46} p={p} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <SairaText numberOfLines={1} style={[s.cardTitle, { color: p.text }]}>
                        {pack.name || "Draft Pack"}
                      </SairaText>
                      <SairaText style={{ color: p.muted, fontSize: 12 }}>
                        {pack.stickersCount ?? pack.stickers?.length ?? 0} stickers
                      </SairaText>
                      {pack.status === "rejected" && pack.rejectionReason ? (
                        <SairaText style={{ color: p.danger, fontSize: 11 }}>
                          Reason: {pack.rejectionReason}
                        </SairaText>
                      ) : null}
                    </View>
                    <View
                      style={[
                        stylesForStatusPill.pill,
                        { backgroundColor: alpha(statusTone, 0.14) },
                      ]}
                    >
                      <SairaText
                        style={{
                          color: statusTone,
                          fontSize: 11,
                          textTransform: "capitalize",
                          fontFamily: fonts.semiBold,
                        }}
                      >
                        {pack.status || "draft"}
                      </SairaText>
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>
        ) : null}
      </ScrollView>

      <BottomSheet visible={Boolean(selectedPack)} onClose={closePackDetails}>
        {selectedPack ? (
          <View style={s.sheet}>
            <View style={s.sheetHeader}>
              <PackArtwork pack={selectedPack} size={56} p={p} />
              <View style={{ flex: 1, gap: 2 }}>
                <SairaText style={{ color: p.text, fontSize: 18, fontFamily: fonts.bold }}>
                  {selectedPack.name || "Sticker Pack"}
                </SairaText>
                <SairaText style={{ color: p.muted, fontSize: 12 }}>
                  {selectedPack.creatorName || "Chatty Studio"} ·{" "}
                  {selectedPack.stickersCount ?? selectedPack.stickers?.length ?? 0} stickers
                </SairaText>
              </View>
              <Pressable onPress={closePackDetails} hitSlop={8}>
                <Ionicons name="close" size={22} color={p.text} />
              </Pressable>
            </View>

            {selectedPack.description ? (
              <SairaText style={{ color: p.text2, fontSize: 13 }}>
                {selectedPack.description}
              </SairaText>
            ) : null}

            <View style={s.detailMetaRow}>
              <SairaText style={{ color: p.primary, fontSize: 13, fontFamily: fonts.semiBold }}>
                {selectedPackIsPaid
                  ? `${Number(selectedPack.coinPrice)} coins`
                  : "Free pack"}
              </SairaText>
              {state.walletBalance !== null ? (
                <SairaText style={{ color: p.muted, fontSize: 12 }}>
                  Your balance: {state.walletBalance} coins
                </SairaText>
              ) : null}
            </View>

            {detailError ? (
              <View style={[s.errorCard, { backgroundColor: alpha(p.danger, 0.1), borderColor: alpha(p.danger, 0.25) }]}>
                <SairaText style={{ color: p.danger, flex: 1, fontSize: 12 }}>
                  {detailError}
                </SairaText>
                <Pressable onPress={() => void openPackDetails(selectedPack)}>
                  <SairaText style={{ color: p.primary, fontSize: 12, fontFamily: fonts.semiBold }}>
                    Retry
                  </SairaText>
                </Pressable>
              </View>
            ) : null}

            {detailLoading ? (
              <ActivityIndicator color={p.primary} style={{ marginVertical: 18 }} />
            ) : (
              <ScrollView contentContainerStyle={s.sheetGrid} style={{ maxHeight: 280 }}>
                {(selectedPack.stickers || selectedPack.previewStickers || []).map((stk, i) => (
                  <View key={getStickerId(stk) || `detail-stk-${i}`} style={s.sheetTileWrap}>
                    <StickerTile
                      sticker={stk}
                      favorite={favoriteIds.has(getStickerId(stk))}
                      p={p}
                      styles={s}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  </View>
                ))}
              </ScrollView>
            )}

            <Pressable
              onPress={() => void handlePackAction(selectedPack, selectedPackInstalled)}
              disabled={selectedPackBusy}
              style={[
                s.btn,
                {
                  backgroundColor: selectedPackInstalled ? alpha(p.danger, 0.14) : p.primary,
                  opacity: selectedPackBusy ? 0.65 : 1,
                },
              ]}
            >
              {selectedPackBusy ? (
                <ActivityIndicator
                  size="small"
                  color={selectedPackInstalled ? p.danger : p.card}
                />
              ) : (
                <SairaText
                  style={{
                    color: selectedPackInstalled ? p.danger : p.card,
                    fontFamily: fonts.semiBold,
                  }}
                >
                  {selectedPackInstalled
                    ? "Uninstall Pack"
                    : selectedPackIsPaid && !selectedPack.isOwned
                      ? `Purchase for ${Number(selectedPack.coinPrice)} coins`
                      : "Install Pack"}
                </SairaText>
              )}
            </Pressable>
          </View>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}

const stylesForStatusPill = StyleSheet.create({
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
});

function makeStyles(p: PaletteType) {
  return StyleSheet.create({
    walletPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: RADIUS.full,
      borderWidth: StyleSheet.hairlineWidth,
    },
    tabsBar: { maxHeight: 46, marginBottom: 4 },
    tabs: { gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
    tab: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADIUS.global },
    body: { padding: 16, gap: 16, paddingBottom: 108 },
    errorCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 12,
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
    },
    retryPill: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: RADIUS.global,
    },
    searchBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    input: { flex: 1, fontFamily: fonts.regular, fontSize: 14, paddingVertical: 2 },
    chipRow: { gap: 8 },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: RADIUS.full },
    filterChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: RADIUS.full,
      borderWidth: StyleSheet.hairlineWidth,
    },
    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    section: { fontSize: 15, fontFamily: fonts.bold },
    rail: { gap: 10 },
    gridWrap: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    gridCard: { width: "48%" },
    card: {
      width: 174,
      maxWidth: "100%",
      borderRadius: RADIUS.global,
      padding: 12,
      gap: 9,
      borderWidth: StyleSheet.hairlineWidth,
    },
    cardTopRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    cardTitle: { fontSize: 14, fontFamily: fonts.semiBold },
    cardMeta: { fontSize: 11 },
    pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
    miniPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: RADIUS.full },
    btn: {
      borderRadius: RADIUS.global,
      paddingVertical: 10,
      paddingHorizontal: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    loadMoreBtn: {
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
      paddingVertical: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    emptyCard: {
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
      padding: 24,
      alignItems: "center",
      gap: 8,
    },
    libRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
      padding: 12,
    },
    iconMini: {
      width: 34,
      height: 34,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    clearBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: RADIUS.global,
    },
    stickerGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    stickerGridCell: { width: "22.5%" },
    stickerTile: {
      width: "100%",
      aspectRatio: 1,
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
      alignItems: "center",
      justifyContent: "center",
      padding: 6,
    },
    stickerImg: { width: "80%", height: "80%" },
    favCorner: {
      position: "absolute",
      top: 4,
      right: 4,
      width: 22,
      height: 22,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    creatorBox: {
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
      padding: 14,
      gap: 10,
    },
    creatorInput: {
      borderRadius: RADIUS.global,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontFamily: fonts.regular,
      fontSize: 13,
    },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    progressTrack: { height: 6, borderRadius: RADIUS.full, overflow: "hidden" },
    progressFill: { height: 6, borderRadius: RADIUS.full },
    sheet: { padding: 16, gap: 12 },
    sheetHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
    detailMetaRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    sheetGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 6 },
    sheetTileWrap: { width: "23%" },
  });
}
