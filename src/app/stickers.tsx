import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { fonts, usePalette, type UiPalette } from "../components/ui";
import { SairaText, SairaTextInput } from "../components/ui/SairaText";
import {
  ActionButton,
  Banner,
  DANGER,
  Gap,
  HeaderPill,
  NavRow,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  SUCCESS,
  useSettingsStyles,
} from "../components/settings/settings";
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
import { RADIUS } from "../theme/radius";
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
type MarketSort =
  | ""
  | "popular"
  | "trending"
  | "newest"
  | "name"
  | "stickers_count";
type IconName = React.ComponentProps<typeof Ionicons>["name"];

const TABS: { key: Tab; label: string; icon: IconName }[] = [
  { key: "Marketplace", label: "Marketplace", icon: "storefront-outline" },
  { key: "Library", label: "Library", icon: "albums-outline" },
  { key: "Favorites", label: "Saved", icon: "heart-outline" },
  { key: "Recent", label: "Recent", icon: "time-outline" },
  { key: "Creator", label: "Creator", icon: "color-wand-outline" },
];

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
  { value: "", label: "Recommended" },
  { value: "popular", label: "Most Installed" },
  { value: "trending", label: "Trending" },
  { value: "newest", label: "Recent" },
  { value: "name", label: "A-Z" },
  { value: "stickers_count", label: "Most Stickers" },
];

const categoryIconName = (name: string): IconName => {
  switch (name.trim().toLowerCase()) {
    case "trending":
      return "trending-up-outline";
    case "popular":
      return "flame-outline";
    case "animated":
      return "sparkles-outline";
    case "emoji":
      return "happy-outline";
    case "love":
      return "heart-outline";
    case "funny":
      return "sunny-outline";
    case "reactions":
      return "chatbubble-ellipses-outline";
    default:
      return "pricetag-outline";
  }
};

function PackArtwork({
  pack,
  size = 56,
  p,
}: {
  pack: StickerPack;
  size?: number;
  p: UiPalette;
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
        <Ionicons
          name="happy-outline"
          size={Math.round(size * 0.46)}
          color={p.primary}
        />
      </View>
    );
  }

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: RADIUS.global,
        backgroundColor: p.surface,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <Image
        source={{ uri }}
        style={{ width: Math.round(size * 0.82), height: Math.round(size * 0.82) }}
        contentFit="contain"
        cachePolicy="memory-disk"
        onError={() => setFailed(true)}
      />
    </View>
  );
}

function StickerTile({
  sticker,
  favorite,
  tileWidth,
  p,
  styles,
  onPress,
  onToggleFavorite,
}: {
  sticker: Sticker;
  favorite: boolean;
  tileWidth: number;
  p: UiPalette;
  styles: ReturnType<typeof makeStyles>;
  onPress?: () => void;
  onToggleFavorite: (sticker: Sticker) => void;
}) {
  const [failed, setFailed] = useState(false);
  const uri = resolveStickerUrl(sticker.thumbnailUrl || sticker.url);
  return (
    <Pressable
      onPress={onPress || (() => onToggleFavorite(sticker))}
      style={[
        styles.stickerTile,
        { width: tileWidth, height: tileWidth, backgroundColor: p.card, borderColor: p.line },
      ]}
      accessibilityRole="button"
      accessibilityLabel={sticker.name || "Sticker"}
    >
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={styles.stickerImg}
          contentFit="contain"
          cachePolicy="memory-disk"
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
        style={[styles.favCorner, { backgroundColor: p.surface }]}
        accessibilityRole="button"
        accessibilityLabel={favorite ? "Remove from saved" : "Save sticker"}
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
  const settingsStyles = useSettingsStyles();
  const s = useMemo(() => makeStyles(p), [p]);
  const router = useRouter();
  const toast = useToast();
  const state = useStickers();
  const { width: windowWidth } = useWindowDimensions();

  const mountedRef = useRef(true);
  const detailAbortRef = useRef<AbortController | null>(null);

  const [tab, setTab] = useState<Tab>("Marketplace");
  const [category, setCategory] = useState("all");
  const [filter, setFilter] = useState<MarketFilter>("all");
  const [sort, setSort] = useState<MarketSort>("");

  // Pack detail modal state
  const [selectedPack, setSelectedPack] = useState<StickerPack | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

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

  const packColumns = windowWidth < 310 ? 1 : 2;
  const contentWidth = Math.min(windowWidth, 640) - 32;
  const packCardWidth = Math.floor(
    (contentWidth - 10 * (packColumns - 1)) / packColumns,
  );
  const stickerColumns = windowWidth < 340 ? 3 : 4;
  const stickerTileWidth = Math.floor(
    (contentWidth - 10 * (stickerColumns - 1)) / stickerColumns,
  );
  const detailTileWidth = Math.floor(
    (Math.min(windowWidth - 32, 560) - 32 - 8 * (stickerColumns - 1)) /
      stickerColumns,
  );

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

  const { ensureMarketplaceLoaded, loadCreatorPacks } = state;

  // Automatic initial loading + silent background revalidation when returning to Sticker Marketplace.
  useFocusEffect(
    useCallback(() => {
      void ensureMarketplaceLoaded({ packParams: currentBrowseParams });
      void loadCreatorPacks().catch(() => {});
    }, [ensureMarketplaceLoaded, loadCreatorPacks, currentBrowseParams]),
  );

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/settings" as never);
    }
  }, [router]);

  const closePackDetails = useCallback(() => {
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    setSelectedPack(null);
    setDetailError("");
  }, []);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (selectedPack) {
          closePackDetails();
          return true;
        }
        goBack();
        return true;
      });
      return () => sub.remove();
    }, [closePackDetails, goBack, selectedPack]),
  );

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
        "Remove sticker pack",
        `Remove "${pack.name || "this pack"}" from your library?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Remove",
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
                        : "Could not remove pack.",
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
          `This pack costs ${coinPrice} Coins, and your balance is ${latestBalance} Coins.`,
        );
        return;
      }
      Alert.alert(
        "Confirm purchase",
        `Purchase "${pack.name || "this pack"}" for ${coinPrice} Coins?${
          latestBalance !== null ? `\nCurrent balance: ${latestBalance} Coins` : ""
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
      toast.success(`Installed "${pack.name || "Sticker Pack"}". Ready in chat composer.`);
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
        toast.info(nowFav ? "Saved to Favorites." : "Removed from Favorites.");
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

  const applyBrowseQuery = (
    nextCategory: string,
    nextFilter: MarketFilter,
    nextSort: MarketSort,
  ) => {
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
      const uploaded = await stickersApi.upload(targetPackId, files, (pct) => {
        if (mountedRef.current) setUploadProgress(pct);
      });
      if (!mountedRef.current) return;
      const updatedList = await state.loadCreatorPacks().catch(() => state.creatorPacks);
      const refreshedPack = updatedList.find(
        (item) => getPackId(item) === targetPackId,
      );
      setActiveCreatorPack((prev) =>
        refreshedPack ||
        (prev
          ? {
              ...prev,
              stickersCount: (prev.stickersCount || 0) + uploaded.length,
            }
          : prev),
      );
      toast.success(
        `Uploaded ${uploaded.length} sticker${uploaded.length === 1 ? "" : "s"}.`,
      );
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
    state.storeError ||
    "";

  const discoverRails: { title: string; icon: IconName; data: StickerPack[] }[] = [
    { title: "Featured packs", icon: "sparkles-outline", data: state.discover.featured },
    { title: "Trending now", icon: "trending-up-outline", data: state.discover.trending },
    { title: "Popular packs", icon: "flame-outline", data: state.discover.popular },
    { title: "New arrivals", icon: "star-outline", data: state.discover.newest },
  ];

  const creatorCategories =
    state.categories.length > 0
      ? state.categories
          .map((c) => c.slug || c.name || "reactions")
          .filter(Boolean)
      : ["reactions", "animals", "memes", "greetings"];

  const selectedPackInstalled = selectedPack
    ? Boolean(
        selectedPack.isInstalled || installedIds.has(getPackId(selectedPack)),
      )
    : false;
  const selectedPackId = getPackId(selectedPack);
  const selectedPackBusy = Boolean(
    selectedPackId && state.busyPackIds[selectedPackId],
  );
  const selectedPackIsPaid = Boolean(
    selectedPack?.isPremium && Number(selectedPack?.coinPrice || 0) > 0,
  );

  const renderPackCard = (
    pack: StickerPack,
    cardWidth: number = packCardWidth,
  ) => {
    const id = getPackId(pack);
    const installed = Boolean(pack.isInstalled || installedIds.has(id));
    const busy = Boolean(id && state.busyPackIds[id]);
    const isPaid = Boolean(pack.isPremium && Number(pack.coinPrice || 0) > 0);
    const priceLabel = isPaid ? `${Number(pack.coinPrice)} Coins` : "Free";
    const stickerCount = pack.stickersCount ?? pack.stickers?.length ?? 0;

    return (
      <View key={id || pack.slug || pack.name} style={[s.packCard, { width: cardWidth }]}>
        <Pressable
          onPress={() => void openPackDetails(pack)}
          style={s.packCardBody}
          accessibilityRole="button"
          accessibilityLabel={`${pack.name || "Sticker pack"} details`}
        >
          <View style={s.packTopRow}>
            <PackArtwork pack={pack} size={50} p={p} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <SairaText style={s.packTitle} numberOfLines={1}>
                {pack.name || "Sticker Pack"}
              </SairaText>
              <SairaText style={s.packMeta} numberOfLines={1}>
                {stickerCount} stickers
                {pack.creatorName ? ` · ${pack.creatorName}` : ""}
              </SairaText>
            </View>
          </View>

          <View style={s.packPillRow}>
            {pack.category ? (
              <View style={s.miniPill}>
                <SairaText style={s.miniPillText} numberOfLines={1}>
                  {pack.category}
                </SairaText>
              </View>
            ) : null}
            <View
              style={[
                s.miniPill,
                {
                  backgroundColor: alpha(
                    isPaid ? p.primary : SUCCESS,
                    0.12,
                  ),
                },
              ]}
            >
              <SairaText
                style={[
                  s.miniPillText,
                  {
                    color: isPaid ? p.primary : SUCCESS,
                    fontFamily: fonts.semiBold,
                  },
                ]}
                numberOfLines={1}
              >
                {priceLabel}
              </SairaText>
            </View>
          </View>
        </Pressable>

        <Pressable
          onPress={() => void handlePackAction(pack, installed)}
          disabled={busy}
          style={({ pressed }) => [
            s.packActionBtn,
            installed
              ? {
                  backgroundColor: alpha(SUCCESS, 0.14),
                  borderColor: alpha(SUCCESS, 0.3),
                }
              : { backgroundColor: p.primary, borderColor: p.primary },
            busy && { opacity: 0.65 },
            pressed && !busy && { opacity: 0.82 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            installed
              ? `Installed ${pack.name || "pack"}`
              : isPaid && !pack.isOwned
                ? `Buy ${pack.name || "pack"}`
                : `Install ${pack.name || "pack"}`
          }
        >
          {busy ? (
            <ActivityIndicator
              size="small"
              color={installed ? SUCCESS : p.onPrimary}
            />
          ) : (
            <>
              <Ionicons
                name={installed ? "checkmark-circle" : "download-outline"}
                size={14}
                color={installed ? SUCCESS : p.onPrimary}
              />
              <SairaText
                style={[
                  s.packActionText,
                  { color: installed ? SUCCESS : p.onPrimary },
                ]}
                numberOfLines={1}
              >
                {installed
                  ? "Installed"
                  : isPaid && !pack.isOwned
                    ? `Buy · ${Number(pack.coinPrice)}`
                    : "Install"}
              </SairaText>
            </>
          )}
        </Pressable>
      </View>
    );
  };

  const renderMarketplaceSkeleton = () => (
    <View>
      <SectionTitle title="Featured packs" icon="sparkles-outline" sairaOnly />
      <View style={s.skeletonRow}>
        {[0, 1].map((idx) => (
          <View key={idx} style={[s.skeletonCard, { width: packCardWidth }]}>
            <View style={s.skeletonTop}>
              <View style={s.skeletonArt} />
              <View style={{ flex: 1, gap: 6 }}>
                <View style={s.skeletonLineWide} />
                <View style={s.skeletonLineShort} />
              </View>
            </View>
            <View style={s.skeletonBtn} />
          </View>
        ))}
      </View>

      <Gap size={20} />
      <SectionTitle title="Categories" icon="pricetags-outline" sairaOnly />
      <View style={s.skeletonChips}>
        {[76, 92, 86, 78].map((w, idx) => (
          <View key={idx} style={[s.skeletonChip, { width: w }]} />
        ))}
      </View>

      <Gap size={20} />
      <SectionTitle title="All sticker packs" icon="apps-outline" sairaOnly />
      <View style={s.skeletonGrid}>
        {[0, 1, 2, 3].map((idx) => (
          <View key={idx} style={[s.skeletonCard, { width: packCardWidth }]}>
            <View style={s.skeletonTop}>
              <View style={s.skeletonArt} />
              <View style={{ flex: 1, gap: 6 }}>
                <View style={s.skeletonLineWide} />
                <View style={s.skeletonLineShort} />
              </View>
            </View>
            <View style={s.skeletonBtn} />
          </View>
        ))}
      </View>
    </View>
  );

  const renderMarketplaceHeader = () => (
    <View>
      <SectionTitle
        title="Marketplace summary"
        icon="albums-outline"
        hint={state.revalidating ? "Syncing" : `${state.library.length} installed`}
        sairaOnly
      />
      <SettingsGroup compact>
        <NavRow
          sairaOnly
          icon="albums-outline"
          label="My sticker library"
          sub={
            state.library.length
              ? `${state.library.length} pack${state.library.length === 1 ? "" : "s"} synced with chat composer`
              : "Install sticker packs below to use them in chats"
          }
          value={`${state.library.length}`}
          onPress={() => setTab("Library")}
          last
        />
      </SettingsGroup>

      {!!activeError && (
        <>
          <Gap size={16} />
          <Banner tone="danger" text={activeError} sairaOnly />
          <View style={s.retryWrap}>
            <ActionButton
              label="Try again"
              icon="arrow-redo-outline"
              variant="ghost"
              onPress={() =>
                void ensureMarketplaceLoaded({
                  force: true,
                  packParams: currentBrowseParams,
                })
              }
            />
          </View>
        </>
      )}

      {state.initialLoading &&
      !state.packs.length &&
      !state.discover.featured.length ? (
        <>
          <Gap size={20} />
          {renderMarketplaceSkeleton()}
        </>
      ) : (
        <>
          {state.categories.length > 0 && (
            <>
              <Gap size={20} />
              <SectionTitle
                title="Categories"
                icon="pricetags-outline"
                hint={`${state.categories.length}`}
                sairaOnly
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.chipScrollRow}
              >
                <Pressable
                  onPress={() => applyBrowseQuery("all", filter, sort)}
                  style={[
                    s.filterChip,
                    category === "all" && s.filterChipActive,
                  ]}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name="apps-outline"
                    size={14}
                    color={category === "all" ? p.onPrimary : p.primary}
                  />
                  <SairaText
                    style={[
                      s.filterChipText,
                      category === "all" && s.filterChipTextActive,
                    ]}
                  >
                    All
                  </SairaText>
                </Pressable>
                {state.categories.map((item) => {
                  const slug = String(
                    item.slug || item.id || item._id || item.name || "",
                  );
                  const active = category === slug;
                  const count =
                    item.publishedPacksCount ??
                    item.packsCount ??
                    item.packCount ??
                    item.count ??
                    0;
                  return (
                    <Pressable
                      key={slug}
                      onPress={() =>
                        applyBrowseQuery(active ? "all" : slug, filter, sort)
                      }
                      style={[s.filterChip, active && s.filterChipActive]}
                      accessibilityRole="button"
                    >
                      <Ionicons
                        name={categoryIconName(item.name || slug)}
                        size={14}
                        color={active ? p.onPrimary : p.primary}
                      />
                      <SairaText
                        style={[
                          s.filterChipText,
                          active && s.filterChipTextActive,
                        ]}
                      >
                        {item.name || slug}
                        {count ? ` (${count})` : ""}
                      </SairaText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          )}

          {!isFilteringMarketplace &&
            discoverRails.map((rail) =>
              rail.data.length > 0 ? (
                <View key={rail.title}>
                  <Gap size={20} />
                  <SectionTitle
                    title={rail.title}
                    icon={rail.icon}
                    hint={`${rail.data.length}`}
                    sairaOnly
                  />
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={s.featuredRow}
                  >
                    {rail.data.slice(0, 8).map((pack) =>
                      renderPackCard(pack, Math.max(packCardWidth, 162)),
                    )}
                  </ScrollView>
                </View>
              ) : null,
            )}

          <Gap size={20} />
          <SectionTitle
            title={state.query.trim() ? "Matching packs" : "All sticker packs"}
            icon="apps-outline"
            hint={
              state.loading.packs || state.loading.search
                ? "Updating"
                : state.pagination.total > 0
                  ? `${state.packs.length} of ${state.pagination.total}`
                  : `${state.packs.length} packs`
            }
            sairaOnly
          />

          <View style={s.searchBox}>
            <Ionicons name="search-outline" size={18} color={p.muted} />
            <SairaTextInput
              value={state.query}
              onChangeText={state.setQuery}
              placeholder="Search sticker packs or stickers"
              placeholderTextColor={p.muted}
              style={s.searchInput}
              returnKeyType="search"
            />
            {state.loading.search ? (
              <ActivityIndicator size="small" color={p.primary} />
            ) : state.query ? (
              <Pressable
                onPress={() => state.setQuery("")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={18} color={p.muted} />
              </Pressable>
            ) : null}
          </View>

          {!state.query.trim() && (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.chipScrollRow}
              >
                {FILTER_OPTIONS.map((opt) => {
                  const active = filter === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => applyBrowseQuery(category, opt.value, sort)}
                      style={[s.sortChip, active && s.sortChipActive]}
                    >
                      <SairaText
                        style={[
                          s.sortChipText,
                          active && s.sortChipTextActive,
                        ]}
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
                contentContainerStyle={s.chipScrollRow}
              >
                {SORT_OPTIONS.map((opt) => {
                  const active = sort === opt.value;
                  return (
                    <Pressable
                      key={opt.value || "default"}
                      onPress={() => applyBrowseQuery(category, filter, opt.value)}
                      style={[s.sortChip, active && s.sortChipActive]}
                    >
                      <SairaText
                        style={[
                          s.sortChipText,
                          active && s.sortChipTextActive,
                        ]}
                      >
                        {opt.label}
                      </SairaText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          )}

          {state.query.trim() && state.searchStickers.length > 0 && (
            <View style={{ marginBottom: 14 }}>
              <SectionTitle
                title="Matching stickers"
                icon="happy-outline"
                hint={`${state.searchStickers.length}`}
                sairaOnly
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.featuredRow}
              >
                {state.searchStickers.map((stk, idx) => (
                  <StickerTile
                    key={getStickerId(stk) || `search-stk-${idx}`}
                    sticker={stk}
                    favorite={favoriteIds.has(getStickerId(stk))}
                    tileWidth={78}
                    p={p}
                    styles={s}
                    onToggleFavorite={handleToggleFavorite}
                  />
                ))}
              </ScrollView>
            </View>
          )}
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView style={settingsStyles.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />

      <ScreenHeader
        sairaOnly
        icon="sparkles-outline"
        title="Sticker Marketplace"
        subtitle={`${state.library.length} installed · ${state.favorites.length} saved`}
        onBack={goBack}
        right={
          state.initialLoading && state.walletBalance === null ? (
            <ActivityIndicator size="small" color={p.primary} />
          ) : (
            <HeaderPill
              icon="wallet-outline"
              label={
                state.walletBalance !== null
                  ? `${state.walletBalance.toLocaleString()}`
                  : "—"
              }
              color={state.walletBalance !== null ? p.primary : p.muted}
              onPress={() => router.push("/wallet" as never)}
              accessibilityLabel={`Wallet balance ${state.walletBalance ?? "unavailable"} Coins`}
            />
          )
        }
      />

      {/* Segment-style tab strip matching Gift Store */}
      <View style={s.tabBarWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.tabBarRow}
        >
          {TABS.map((item) => {
            const active = tab === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setTab(item.key)}
                style={[s.tabItem, active && s.tabItemActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Ionicons
                  name={item.icon}
                  size={15}
                  color={active ? p.text : p.muted}
                />
                <SairaText
                  style={[
                    s.tabItemText,
                    active && { color: p.text, fontFamily: fonts.semiBold },
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </SairaText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {tab === "Marketplace" ? (
        <FlatList
          key={`packs-cols-${packColumns}`}
          data={
            state.initialLoading &&
            !state.packs.length &&
            !state.discover.featured.length
              ? []
              : state.packs
          }
          keyExtractor={(item) => getPackId(item) || item.slug || String(item.name)}
          numColumns={packColumns}
          columnWrapperStyle={packColumns > 1 ? s.gridRow : undefined}
          contentContainerStyle={[settingsStyles.content, s.compactContent]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderMarketplaceHeader()}
          renderItem={({ item }) => renderPackCard(item, packCardWidth)}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (
              state.pagination.hasMore &&
              !state.loading.packs &&
              !state.loading.packsMore &&
              !state.query.trim()
            ) {
              void state.loadMorePacks();
            }
          }}
          ListEmptyComponent={
            state.initialLoading ? undefined : (
              <SettingsGroup compact>
                <Setting
                  sairaOnly
                  icon="sparkles-outline"
                  label="No sticker packs found"
                  sub="Try another search keyword or clear your category and filter selection."
                  last
                />
              </SettingsGroup>
            )
          }
          ListFooterComponent={
            <>
              {state.loading.packsMore ||
              (state.loading.packs && state.packs.length > 0) ? (
                <ActivityIndicator
                  color={p.primary}
                  style={{ marginVertical: 16 }}
                />
              ) : undefined}
              {state.pagination.hasMore &&
              !state.query.trim() &&
              !state.loading.packsMore ? (
                <View style={{ marginTop: 12 }}>
                  <ActionButton
                    label="Load more packs"
                    icon="chevron-down-outline"
                    variant="ghost"
                    onPress={() => void state.loadMorePacks()}
                  />
                </View>
              ) : undefined}
            </>
          }
        />
      ) : (
        <ScrollView
          contentContainerStyle={[settingsStyles.content, s.compactContent]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {!!activeError && (
            <>
              <Banner tone="danger" text={activeError} sairaOnly />
              <Gap size={12} />
            </>
          )}

          {tab === "Library" && (
            <>
              <SectionTitle
                title="Installed sticker packs"
                icon="albums-outline"
                hint={`${state.library.length}`}
                sairaOnly
              />
              {state.loading.library && !state.library.length ? (
                <SettingsGroup compact>
                  {[0, 1, 2].map((idx) => (
                    <View
                      key={idx}
                      style={[s.skeletonListRow, idx < 2 && s.rowDivider]}
                    >
                      <View style={s.skeletonIconTile} />
                      <View style={{ flex: 1, gap: 6 }}>
                        <View style={s.skeletonLineWide} />
                        <View style={s.skeletonLineShort} />
                      </View>
                    </View>
                  ))}
                </SettingsGroup>
              ) : !state.library.length ? (
                <SettingsGroup compact>
                  <Setting
                    sairaOnly
                    icon="albums-outline"
                    label="Your sticker library is empty"
                    sub="Install packs from Marketplace to send stickers in any chat."
                    last
                  />
                </SettingsGroup>
              ) : (
                <>
                  <Banner
                    tone="info"
                    sairaOnly
                    text="Pack order stays synchronized with the chat composer sticker picker."
                  />
                  <Gap size={12} />
                  <SettingsGroup compact>
                    {state.library.map((pack, idx) => {
                      const id = getPackId(pack);
                      const busy = Boolean(id && state.busyPackIds[id]);
                      return (
                        <Setting
                          key={id || idx}
                          sairaOnly
                          leading={<PackArtwork pack={pack} size={42} p={p} />}
                          label={pack.name || "Sticker Pack"}
                          sub={`${pack.stickersCount ?? pack.stickers?.length ?? 0} stickers`}
                          onPress={() => void openPackDetails(pack)}
                          last={idx === state.library.length - 1}
                          right={
                            <View style={s.libActions}>
                              <Pressable
                                onPress={() => void handleMoveLibraryPack(idx, -1)}
                                disabled={idx === 0}
                                style={[
                                  s.iconMini,
                                  idx === 0 && { opacity: 0.35 },
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel="Move pack up"
                              >
                                <Ionicons name="arrow-up" size={15} color={p.text} />
                              </Pressable>
                              <Pressable
                                onPress={() => void handleMoveLibraryPack(idx, 1)}
                                disabled={idx === state.library.length - 1}
                                style={[
                                  s.iconMini,
                                  idx === state.library.length - 1 && { opacity: 0.35 },
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel="Move pack down"
                              >
                                <Ionicons name="arrow-down" size={15} color={p.text} />
                              </Pressable>
                              <Pressable
                                onPress={() => void handlePackAction(pack, true)}
                                disabled={busy}
                                style={[
                                  s.iconMini,
                                  { backgroundColor: alpha(DANGER, 0.14) },
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel="Remove pack"
                              >
                                {busy ? (
                                  <ActivityIndicator size="small" color={DANGER} />
                                ) : (
                                  <Ionicons name="trash-outline" size={15} color={DANGER} />
                                )}
                              </Pressable>
                            </View>
                          }
                        />
                      );
                    })}
                  </SettingsGroup>
                </>
              )}
            </>
          )}

          {tab === "Favorites" && (
            <>
              <SectionTitle
                title="Saved stickers"
                icon="heart-outline"
                hint={`${state.favorites.length}`}
                sairaOnly
              />
              {state.loading.favorites && !state.favorites.length ? (
                <View style={s.tileGrid}>
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                    <View
                      key={i}
                      style={[
                        s.skeletonTile,
                        { width: stickerTileWidth, height: stickerTileWidth },
                      ]}
                    />
                  ))}
                </View>
              ) : !state.favorites.length ? (
                <SettingsGroup compact>
                  <Setting
                    sairaOnly
                    icon="heart-outline"
                    label="No saved stickers yet"
                    sub="Open a pack or tap a heart on any sticker to save it here."
                    last
                  />
                </SettingsGroup>
              ) : (
                <View style={s.tileGrid}>
                  {state.favorites.map((item, idx) => (
                    <StickerTile
                      key={getStickerId(item) || `fav-${idx}`}
                      sticker={item}
                      favorite
                      tileWidth={stickerTileWidth}
                      p={p}
                      styles={s}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </View>
              )}
            </>
          )}

          {tab === "Recent" && (
            <>
              <SectionTitle
                title="Recently used"
                icon="time-outline"
                hint={`${state.recent.length}`}
                sairaOnly
              />
              {state.loading.recent && !state.recent.length ? (
                <View style={s.tileGrid}>
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                    <View
                      key={i}
                      style={[
                        s.skeletonTile,
                        { width: stickerTileWidth, height: stickerTileWidth },
                      ]}
                    />
                  ))}
                </View>
              ) : !state.recent.length ? (
                <SettingsGroup compact>
                  <Setting
                    sairaOnly
                    icon="time-outline"
                    label="No recently used stickers"
                    sub="Stickers sent in conversations appear here automatically."
                    last
                  />
                </SettingsGroup>
              ) : (
                <>
                  <View style={s.tileGrid}>
                    {state.recent.map((item, idx) => (
                      <StickerTile
                        key={getStickerId(item) || `rec-${idx}`}
                        sticker={item}
                        favorite={favoriteIds.has(getStickerId(item))}
                        tileWidth={stickerTileWidth}
                        p={p}
                        styles={s}
                        onToggleFavorite={handleToggleFavorite}
                      />
                    ))}
                  </View>
                  <Gap size={14} />
                  <ActionButton
                    label="Clear recent stickers"
                    icon="trash-outline"
                    variant="ghost"
                    onPress={handleClearRecent}
                  />
                </>
              )}
            </>
          )}

          {tab === "Creator" && (
            <>
              <SectionTitle
                title="Create sticker pack"
                icon="color-wand-outline"
                sairaOnly
              />
              <SettingsGroup compact>
                <View style={s.creatorForm}>
                  <SairaTextInput
                    value={packName}
                    onChangeText={setPackName}
                    placeholder="Pack name (required)"
                    placeholderTextColor={p.muted}
                    style={s.creatorInput}
                  />
                  <SairaTextInput
                    value={packDescription}
                    onChangeText={setPackDescription}
                    placeholder="Short description (optional)"
                    placeholderTextColor={p.muted}
                    style={s.creatorInput}
                  />
                  <SairaTextInput
                    value={packTags}
                    onChangeText={setPackTags}
                    placeholder="Tags, comma-separated (e.g. cute, vibe)"
                    placeholderTextColor={p.muted}
                    style={s.creatorInput}
                  />

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={s.chipScrollRow}
                  >
                    {creatorCategories.map((cat) => {
                      const active = packCategory === cat;
                      return (
                        <Pressable
                          key={cat}
                          onPress={() => setPackCategory(cat)}
                          style={[s.sortChip, active && s.sortChipActive]}
                        >
                          <SairaText
                            style={[
                              s.sortChipText,
                              { textTransform: "capitalize" },
                              active && s.sortChipTextActive,
                            ]}
                          >
                            {cat}
                          </SairaText>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <View style={s.switchRow}>
                    <View style={{ flex: 1 }}>
                      <SairaText style={s.packTitle}>Premium pack</SairaText>
                      <SairaText style={s.packMeta}>
                        Charge Coins when users unlock this pack
                      </SairaText>
                    </View>
                    <Switch
                      value={packPremium}
                      onValueChange={setPackPremium}
                      trackColor={{ false: p.line, true: p.primary }}
                      thumbColor={p.onPrimary}
                    />
                  </View>

                  {packPremium ? (
                    <SairaTextInput
                      value={packCoinPrice}
                      onChangeText={setPackCoinPrice}
                      keyboardType="number-pad"
                      placeholder="Coin price"
                      placeholderTextColor={p.muted}
                      style={s.creatorInput}
                    />
                  ) : null}

                  <ActionButton
                    label="Create draft pack"
                    icon="add-circle-outline"
                    loading={creatingPack}
                    disabled={creatingPack}
                    onPress={() => void handleCreateCreatorPack()}
                  />
                </View>
              </SettingsGroup>

              {activeCreatorPack ? (
                <>
                  <Gap size={20} />
                  <SectionTitle
                    title="Active draft"
                    icon="cloud-upload-outline"
                    hint={activeCreatorPack.status || "draft"}
                    sairaOnly
                  />
                  <SettingsGroup compact>
                    <Setting
                      sairaOnly
                      icon="images-outline"
                      label={activeCreatorPack.name || "Draft Pack"}
                      sub={`${
                        activeCreatorPack.stickersCount ??
                        activeCreatorPack.stickers?.length ??
                        0
                      } stickers uploaded (minimum 3 to submit)`}
                      last
                    >
                      {uploadingStickers ? (
                        <View style={{ gap: 6, marginTop: 10 }}>
                          <SairaText style={s.packMeta}>
                            Uploading stickers... {uploadProgress}%
                          </SairaText>
                          <View style={s.progressTrack}>
                            <View
                              style={[
                                s.progressFill,
                                { width: `${uploadProgress}%` },
                              ]}
                            />
                          </View>
                        </View>
                      ) : null}
                      <View style={[s.modalActions, { marginTop: 10 }]}>
                        <ActionButton
                          flex={1}
                          label="Upload"
                          icon="images-outline"
                          variant="ghost"
                          disabled={
                            uploadingStickers ||
                            activeCreatorPack.status === "pending" ||
                            activeCreatorPack.status === "published"
                          }
                          onPress={() => void handleUploadStickers()}
                        />
                        <ActionButton
                          flex={1}
                          label={
                            activeCreatorPack.status === "pending"
                              ? "In review"
                              : activeCreatorPack.status === "published"
                                ? "Published"
                                : "Submit"
                          }
                          icon="checkmark-done-outline"
                          loading={submittingPack}
                          disabled={
                            submittingPack ||
                            activeCreatorPack.status === "pending" ||
                            activeCreatorPack.status === "published"
                          }
                          onPress={() => void handleSubmitCreatorPack()}
                        />
                      </View>
                    </Setting>
                  </SettingsGroup>
                </>
              ) : null}

              <Gap size={20} />
              <SectionTitle
                title="My creator packs"
                icon="folder-outline"
                hint={`${state.creatorPacks.length}`}
                sairaOnly
              />
              {!state.creatorPacks.length ? (
                <SettingsGroup compact>
                  <Setting
                    sairaOnly
                    icon="color-wand-outline"
                    label="No creator packs yet"
                    sub="Create a draft pack above, upload PNG, WebP, GIF, or SVG stickers (up to 5 MB each), and submit for review."
                    last
                  />
                </SettingsGroup>
              ) : (
                <SettingsGroup compact>
                  {state.creatorPacks.map((pack, idx) => {
                    const id = getPackId(pack);
                    const statusTone =
                      pack.status === "published"
                        ? SUCCESS
                        : pack.status === "rejected" || pack.status === "disabled"
                          ? DANGER
                          : p.primary;
                    return (
                      <Setting
                        key={id || idx}
                        sairaOnly
                        leading={<PackArtwork pack={pack} size={42} p={p} />}
                        label={pack.name || "Draft Pack"}
                        sub={[
                          `${pack.stickersCount ?? pack.stickers?.length ?? 0} stickers`,
                          pack.status === "rejected" && pack.rejectionReason
                            ? `Reason: ${pack.rejectionReason}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        onPress={() => setActiveCreatorPack(pack)}
                        last={idx === state.creatorPacks.length - 1}
                        right={
                          <HeaderPill
                            icon="ellipse"
                            label={pack.status || "draft"}
                            color={statusTone}
                          />
                        }
                      />
                    );
                  })}
                </SettingsGroup>
              )}
            </>
          )}
        </ScrollView>
      )}

      {/* Pack Details Modal matching Gift Store details */}
      <Modal
        visible={Boolean(selectedPack)}
        transparent
        animationType="fade"
        onRequestClose={closePackDetails}
      >
        <View style={s.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closePackDetails}
          />
          {selectedPack && (
            <View style={s.modalCard}>
              <View style={s.modalHeaderRow}>
                <PackArtwork pack={selectedPack} size={50} p={p} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <SairaText style={s.modalTitle} numberOfLines={1}>
                    {selectedPack.name || "Sticker Pack"}
                  </SairaText>
                  <SairaText style={s.packMeta} numberOfLines={1}>
                    {selectedPack.creatorName || "Chatty Studio"} ·{" "}
                    {selectedPack.stickersCount ??
                      selectedPack.stickers?.length ??
                      0}{" "}
                    stickers
                  </SairaText>
                </View>
                <Pressable
                  onPress={closePackDetails}
                  style={s.modalCloseBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Close sticker pack details"
                >
                  <Ionicons name="close" size={20} color={p.text} />
                </Pressable>
              </View>

              <View style={s.detailMetaRow}>
                <HeaderPill
                  icon={selectedPackIsPaid ? "disc-outline" : "checkmark-circle-outline"}
                  label={
                    selectedPackIsPaid
                      ? `${Number(selectedPack.coinPrice)} Coins`
                      : "Free pack"
                  }
                  color={selectedPackIsPaid ? p.primary : SUCCESS}
                />
                <HeaderPill
                  icon={
                    selectedPackInstalled
                      ? "checkmark-circle"
                      : "download-outline"
                  }
                  label={selectedPackInstalled ? "Installed" : "Not installed"}
                  color={selectedPackInstalled ? SUCCESS : p.muted}
                />
                {selectedPack.category ? (
                  <HeaderPill
                    icon="pricetag-outline"
                    label={selectedPack.category}
                  />
                ) : null}
              </View>

              {selectedPack.description ? (
                <SairaText style={s.detailDesc}>
                  {selectedPack.description}
                </SairaText>
              ) : null}

              {detailError ? (
                <View style={{ width: "100%", marginTop: 10, gap: 8 }}>
                  <Banner tone="danger" text={detailError} sairaOnly />
                  <ActionButton
                    label="Retry details"
                    icon="arrow-redo-outline"
                    variant="ghost"
                    onPress={() => void openPackDetails(selectedPack)}
                  />
                </View>
              ) : null}

              {detailLoading ? (
                <View style={s.detailSkeletonGrid}>
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                    <View
                      key={i}
                      style={[
                        s.skeletonTile,
                        { width: detailTileWidth, height: detailTileWidth },
                      ]}
                    />
                  ))}
                </View>
              ) : (
                <ScrollView
                  style={{ width: "100%", maxHeight: 280, marginTop: 12 }}
                  contentContainerStyle={s.detailGrid}
                  showsVerticalScrollIndicator={false}
                >
                  {(
                    selectedPack.stickers ||
                    selectedPack.previewStickers ||
                    []
                  ).map((stk, i) => (
                    <StickerTile
                      key={getStickerId(stk) || `detail-stk-${i}`}
                      sticker={stk}
                      favorite={favoriteIds.has(getStickerId(stk))}
                      tileWidth={detailTileWidth}
                      p={p}
                      styles={s}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </ScrollView>
              )}

              <Gap size={14} />
              <ActionButton
                label={
                  selectedPackInstalled
                    ? "Remove pack"
                    : selectedPackIsPaid && !selectedPack.isOwned
                      ? `Purchase · ${Number(selectedPack.coinPrice)} Coins`
                      : "Install pack"
                }
                icon={
                  selectedPackInstalled ? "trash-outline" : "download-outline"
                }
                variant={selectedPackInstalled ? "danger" : "primary"}
                loading={selectedPackBusy}
                disabled={selectedPackBusy}
                onPress={() =>
                  void handlePackAction(selectedPack, selectedPackInstalled)
                }
              />
            </View>
          )}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function makeStyles(p: UiPalette) {
  return StyleSheet.create({
    compactContent: { paddingTop: 12, paddingBottom: 32 },
    tabBarWrap: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 6,
      backgroundColor: p.bg,
    },
    tabBarRow: {
      flexGrow: 1,
      flexDirection: "row",
      padding: 3,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      gap: 4,
    },
    tabItem: {
      flex: 1,
      minWidth: 74,
      height: 36,
      borderRadius: RADIUS.global,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingHorizontal: 10,
    },
    tabItemActive: {
      backgroundColor: p.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
    },
    tabItemText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },
    retryWrap: { marginTop: 8 },
    featuredRow: { gap: 10, paddingBottom: 4 },
    chipScrollRow: { gap: 8, paddingBottom: 10 },
    filterChip: {
      minHeight: 38,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    filterChipActive: {
      backgroundColor: p.primary,
      borderColor: p.primary,
    },
    filterChipText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: p.text2,
      includeFontPadding: false,
    },
    filterChipTextActive: {
      color: p.onPrimary,
      fontFamily: fonts.semiBold,
    },
    sortChip: {
      minHeight: 34,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
      justifyContent: "center",
    },
    sortChipActive: {
      backgroundColor: p.primary,
      borderColor: p.primary,
    },
    sortChipText: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      color: p.text2,
      includeFontPadding: false,
    },
    sortChipTextActive: {
      color: p.onPrimary,
      fontFamily: fonts.semiBold,
    },
    searchBox: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
      marginBottom: 10,
    },
    searchInput: {
      flex: 1,
      fontFamily: fonts.regular,
      fontSize: 13.5,
      color: p.text,
      paddingVertical: 8,
    },
    gridRow: { gap: 10, marginBottom: 10 },
    packCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      padding: 12,
      gap: 10,
      justifyContent: "space-between",
    },
    packCardBody: { gap: 8 },
    packTopRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    packTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      lineHeight: 18,
      color: p.text,
    },
    packMeta: {
      fontFamily: fonts.regular,
      fontSize: 11.5,
      lineHeight: 15,
      color: p.muted,
    },
    packPillRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
    },
    miniPill: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    miniPillText: {
      fontFamily: fonts.medium,
      fontSize: 10.5,
      lineHeight: 14,
      color: p.text2,
      textTransform: "capitalize",
    },
    packActionBtn: {
      minHeight: 36,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 10,
    },
    packActionText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      includeFontPadding: false,
    },
    tileGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
    },
    stickerTile: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 6,
      position: "relative",
    },
    stickerImg: { width: "80%", height: "80%" },
    favCorner: {
      position: "absolute",
      top: 4,
      right: 4,
      width: 22,
      height: 22,
      borderRadius: RADIUS.full,
      alignItems: "center",
      justifyContent: "center",
    },
    libActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    iconMini: {
      width: 32,
      height: 32,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    creatorForm: {
      paddingVertical: 12,
      gap: 10,
    },
    creatorInput: {
      minHeight: 44,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
      paddingHorizontal: 12,
      fontFamily: fonts.regular,
      fontSize: 13,
      color: p.text,
    },
    switchRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    progressTrack: {
      height: 6,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
      overflow: "hidden",
    },
    progressFill: {
      height: 6,
      borderRadius: RADIUS.full,
      backgroundColor: p.primary,
    },
    skeletonRow: { flexDirection: "row", gap: 10 },
    skeletonGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    skeletonCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      padding: 12,
      gap: 10,
    },
    skeletonTop: { flexDirection: "row", alignItems: "center", gap: 10 },
    skeletonArt: {
      width: 50,
      height: 50,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    skeletonLineWide: {
      width: "82%",
      height: 11,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    skeletonLineShort: {
      width: "54%",
      height: 9,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    skeletonBtn: {
      width: "100%",
      height: 34,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    skeletonChips: { flexDirection: "row", gap: 8 },
    skeletonChip: {
      height: 34,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
    },
    skeletonListRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 12,
    },
    skeletonIconTile: {
      width: 42,
      height: 42,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    skeletonTile: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
    },
    rowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
    },
    modalBackdrop: {
      flex: 1,
      justifyContent: "center",
      padding: 16,
      backgroundColor: alpha(p.text, 0.45),
    },
    modalCard: {
      backgroundColor: p.card,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      padding: 16,
      alignItems: "center",
    },
    modalHeaderRow: {
      width: "100%",
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    modalTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 17,
      lineHeight: 22,
      color: p.text,
    },
    modalCloseBtn: {
      width: 36,
      height: 36,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
    },
    detailMetaRow: {
      width: "100%",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      marginTop: 12,
    },
    detailDesc: {
      width: "100%",
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.muted,
      marginTop: 10,
    },
    detailSkeletonGrid: {
      width: "100%",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      marginTop: 12,
    },
    detailGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    modalActions: {
      width: "100%",
      flexDirection: "row",
      gap: 10,
    },
  });
}
