import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BackHandler,
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import GiftStoreDialog, {
  type GiftDialogConfig,
} from "../components/gifts/GiftStoreDialog";
import { GiftArtwork } from "../components/gifts/GiftArtwork";
import { GiftSkeletonBlock as SkeletonBlock } from "../components/gifts/GiftSkeletonBlock";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { fonts, usePalette, type UiPalette } from "../components/ui";
import { SairaText, SairaTextInput } from "../components/ui/SairaText";
import {
  ActionButton,
  Banner,
  DANGER,
  Gap,
  HeaderPill,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  SUCCESS,
  useSettingsStyles,
  WARN,
} from "../components/settings/settings";
import { alpha, useTheme } from "../theme/theme";
import { RADIUS } from "../theme/radius";
import { getBottomContentPadding } from "../theme/layout";
import type { AppColors } from "../theme/themes";
import {
  getGiftErrorMessage,
  giftsApi,
  type GiftCategory,
  type GiftRecord,
  type GiftTransaction,
} from "../lib/api/gifts.api";
import { BASE_URL } from "../lib/api/client";
import { contactsStore } from "../lib/contacts/contactsStore";
import type { ContactUser } from "../lib/api/contacts.api";
import {
  giftsStore,
  useGiftsStore,
  type GiftTxFilter,
} from "../lib/gifts/giftsStore";

type Tab = "store" | "wallet" | "sent" | "received" | "favorites";
type IconName = React.ComponentProps<typeof Ionicons>["name"];

const VALID_TABS: Tab[] = ["store", "wallet", "sent", "received", "favorites"];
const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");

const imageUrl = (value?: string) =>
  !value
    ? undefined
    : /^https?:\/\//i.test(value)
      ? value
      : `${ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;

const giftKey = (gift: GiftRecord) => String(gift.id || gift._id || gift.slug);

const TABS: { key: Tab; label: string; icon: IconName }[] = [
  { key: "store", label: "Store", icon: "storefront-outline" },
  { key: "sent", label: "Sent", icon: "paper-plane-outline" },
  { key: "received", label: "Received", icon: "gift-outline" },
  { key: "favorites", label: "Saved", icon: "heart-outline" },
];
const WALLET_TAB: { key: Tab; label: string; icon: IconName } = {
  key: "wallet",
  label: "Wallet",
  icon: "wallet-outline",
};

const SORT_OPTIONS: { key: string; label: string }[] = [
  { key: "default", label: "Recommended" },
  { key: "trending", label: "Trending" },
  { key: "popular", label: "Popular" },
  { key: "cheapest", label: "Lowest price" },
  { key: "expensive", label: "Highest price" },
  { key: "newest", label: "Newest" },
];

const TX_FILTERS: { key: GiftTxFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "credits", label: "Credits" },
  { key: "debits", label: "Debits" },
  { key: "gift_sent", label: "Purchases" },
  { key: "bonus", label: "Bonuses" },
  { key: "refund", label: "Refunds" },
];

const FEATURED_ORDER = [
  "popular",
  "animated",
  "premium",
  "trending",
  "limited",
  "limitedEdition",
  "newArrivals",
  "new",
  "luxury",
];

const FEATURED_LABELS: Record<string, string> = {
  popular: "Popular",
  animated: "Animated",
  premium: "Premium",
  trending: "Trending",
  limited: "Limited",
  limitedEdition: "Limited",
  newArrivals: "New",
  new: "New",
  luxury: "Luxury",
};

const categoryIconName = (name: string): IconName => {
  switch (name.trim().toLowerCase()) {
    case "popular":
      return "flame-outline";
    case "animated":
      return "sparkles-outline";
    case "premium":
      return "diamond-outline";
    case "seasonal":
      return "calendar-outline";
    case "limited":
      return "ribbon-outline";
    case "trending":
      return "trending-up-outline";
    default:
      return "gift-outline";
  }
};

function rarityTone(
  rarity: string | undefined,
  p: UiPalette,
  colors: AppColors,
) {
  switch ((rarity || "").toLowerCase()) {
    case "legendary":
      return colors.warning;
    case "epic":
      return p.primary;
    case "rare":
      return colors.success;
    default:
      return p.muted;
  }
}

function prettyRarity(value?: string): string {
  if (!value) return "";
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

export default function GiftsScreen({ initialTab }: { initialTab?: Tab }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const contentBottomPadding = getBottomContentPadding(insets.bottom);

  const p = usePalette();
  const { colors } = useTheme();
  const settingsStyles = useSettingsStyles();
  const s = useMemo(() => makeStyles(p, colors), [p, colors]);

  const store = useGiftsStore();
  const {
    catalog,
    categories,
    featured,
    wallet,
    favorites,
    transactions,
    sentHistory,
    receivedHistory,
    page,
    hasMore,
    txPage,
    txHasMore,
    sentPage,
    sentHasMore,
    receivedPage,
    receivedHasMore,
    categoriesLoading,
    featuredLoading,
    catalogLoading,
    tabLoading,
    loadingMore,
    error,
  } = store;

  const resolvedInitialTab: Tab =
    initialTab && VALID_TABS.includes(initialTab)
      ? initialTab
      : params.tab && VALID_TABS.includes(params.tab as Tab)
        ? (params.tab as Tab)
        : "store";

  const visibleTabs = useMemo(
    () =>
      initialTab === "wallet" || params.tab === "wallet"
        ? [...TABS, WALLET_TAB]
        : TABS,
    [initialTab, params.tab],
  );

  const [tab, setTab] = useState<Tab>(resolvedInitialTab);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [sortBy, setSortBy] = useState("default");
  const [search, setSearch] = useState("");
  const [txFilter, setTxFilter] = useState<GiftTxFilter>("all");
  const [selected, setSelected] = useState<GiftRecord | null>(null);
  const [selectedTx, setSelectedTx] = useState<GiftTransaction | null>(null);
  const [contacts, setContacts] = useState<ContactUser[]>(
    () => contactsStore.getState().contacts || [],
  );
  const [selectedRecipientId, setSelectedRecipientId] = useState("");
  const [personalNote, setPersonalNote] = useState("");
  const [sendingGift, setSendingGift] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [dialog, setDialog] = useState<GiftDialogConfig | null>(null);

  const sendingGiftRef = useRef(false);
  const pendingSendKeyRef = useRef<{ sig: string; key: string } | null>(null);
  const skipSearchEffectRef = useRef(true);
  const detailRequestRef = useRef(0);
  const historyPageLoadingRef = useRef(false);
  const baseQueryRef = useRef({ category: selectedCategory, search, sortBy });
  useEffect(() => {
    baseQueryRef.current = { category: selectedCategory, search, sortBy };
  }, [selectedCategory, search, sortBy]);

  const showGiftDialog = useCallback(
    (
      title: string,
      message: string,
      buttons?: { text: string; style?: string; onPress?: () => void }[],
    ) => {
      const normalized = title.toLowerCase();
      const tone: GiftDialogConfig["tone"] = /sent|claimed|success/.test(
        normalized,
      )
        ? "success"
        : /failed|error|favorite/.test(normalized)
          ? "error"
          : /insufficient|unavailable|daily bonus|validation|select recipient/.test(
                normalized,
              )
            ? "warning"
            : /confirm/.test(normalized)
              ? "confirm"
              : "info";
      setDialog({
        title,
        message,
        tone,
        actions: buttons?.map((button, index) => ({
          label: button.text,
          kind:
            button.style === "cancel" || (index === 0 && buttons.length > 1)
              ? "secondary"
              : "primary",
          onPress: button.onPress,
        })),
      });
    },
    [],
  );

  const numColumns = windowWidth < 340 ? 2 : 3;
  const cardGap = 10;
  const horizontalPad = 16;
  const gridCardWidth = Math.floor(
    (Math.min(windowWidth, 640) -
      horizontalPad * 2 -
      cardGap * (numColumns - 1)) /
      numColumns,
  );

  // Automatic initial loading + stale-while-revalidate when returning to Gift Store.
  useFocusEffect(
    useCallback(() => {
      void giftsStore.ensureBaseLoaded(baseQueryRef.current);
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      const targetTab =
        initialTab === "wallet"
          ? "wallet"
          : params.tab &&
              params.tab !== "wallet" &&
              VALID_TABS.includes(params.tab as Tab)
            ? (params.tab as Tab)
            : initialTab && VALID_TABS.includes(initialTab)
              ? initialTab
              : null;

      if (targetTab) {
        Promise.resolve().then(() => setTab(targetTab));
      }

      giftsStore.startRealtime();

      const activeTab = targetTab ?? tab;
      if (activeTab === "wallet") {
        void giftsStore.loadWalletTab({ txType: txFilter });
      } else if (activeTab === "sent") {
        void giftsStore.loadHistoryTab("sent");
      } else if (activeTab === "received") {
        void giftsStore.loadHistoryTab("received");
      } else if (activeTab === "favorites") {
        void giftsStore.loadFavorites();
      }

      if (!contactsStore.getState().contacts.length) {
        void contactsStore
          .fetchContacts({ refresh: false })
          .then((list) => {
            if (Array.isArray(list)) setContacts(list);
          })
          .catch(() => {});
      } else {
        setContacts(contactsStore.getState().contacts);
      }
    }, [initialTab, params.tab, tab, txFilter]),
  );

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/settings" as never);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (selectedTx) {
          setSelectedTx(null);
          return true;
        }
        if (selected) {
          if (!sendingGift) setSelected(null);
          return true;
        }
        goBack();
        return true;
      });
      return () => sub.remove();
    }, [goBack, selected, selectedTx, sendingGift]),
  );

  useEffect(() => {
    if (skipSearchEffectRef.current) {
      skipSearchEffectRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void giftsStore.queryCatalog({
        category: selectedCategory,
        search,
        sortBy,
        page: 1,
        append: false,
      });
    }, 280);
    return () => clearTimeout(timer);
  }, [search, selectedCategory, sortBy]);

  const changeTab = (next: Tab) => {
    setTab(next);
    if (next === "wallet") {
      void giftsStore.loadWalletTab({ txType: txFilter });
    } else if (next === "sent") {
      void giftsStore.loadHistoryTab("sent");
    } else if (next === "received") {
      void giftsStore.loadHistoryTab("received");
    } else if (next === "favorites") {
      void giftsStore.loadFavorites();
    }
  };

  const visibleCatalog = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return catalog;
    return catalog.filter((gift) =>
      [
        gift.name,
        gift.description,
        gift.category,
        gift.subcategory,
        gift.slug,
      ].some((v) => typeof v === "string" && v.toLowerCase().includes(term)),
    );
  }, [catalog, search]);

  const featuredList = useMemo(() => {
    const rank = (name: string) => {
      const idx = FEATURED_ORDER.indexOf(name);
      return idx === -1 ? FEATURED_ORDER.length : idx;
    };
    const queues = Object.entries(featured)
      .sort(([a], [b]) => rank(a) - rank(b))
      .map(([key, list]) => ({ key, items: [...(list || [])] }));
    const seen = new Set<string>();
    const out: { gift: GiftRecord; tag: string }[] = [];
    while (queues.some((q) => q.items.length > 0)) {
      queues.forEach(({ key, items: queue }) => {
        let gift = queue.shift();
        while (gift && seen.has(giftKey(gift))) gift = queue.shift();
        if (!gift) return;
        seen.add(giftKey(gift));
        out.push({
          gift,
          tag:
            FEATURED_LABELS[key] ||
            (gift.isLimitedEdition
              ? "Limited"
              : gift.isAnimated
                ? "Animated"
                : gift.isNewArrival
                  ? "New"
                  : ""),
        });
      });
    }
    return out;
  }, [featured]);

  const favoriteIds = useMemo(
    () => new Set(favorites.map((item) => giftKey(item))),
    [favorites],
  );

  const openDetail = async (gift: GiftRecord) => {
    const requestId = ++detailRequestRef.current;
    setSelected(gift);
    setPersonalNote("");
    if (!contacts.length) {
      void contactsStore
        .fetchContacts({ refresh: false })
        .then((list) => {
          if (Array.isArray(list)) setContacts(list);
        })
        .catch(() => {});
    }
    try {
      const full = await giftsApi.detail(gift.slug || giftKey(gift));
      if (requestId === detailRequestRef.current) setSelected(full);
    } catch {
      // Keep cached catalog entry on transient detail fetch error.
    }
  };

  const handleToggleFavorite = async (gift: GiftRecord) => {
    try {
      const next = await giftsStore.toggleFavorite(gift);
      if (selected && giftKey(selected) === giftKey(gift)) {
        setSelected((prev) => (prev ? { ...prev, isFavorited: next } : prev));
      }
    } catch (err: unknown) {
      const msg = getGiftErrorMessage(err, "Could not update favorites.");
      showGiftDialog("Favorites", msg);
    }
  };

  const claimBonus = async () => {
    if (!wallet?.canClaimDailyBonus || claiming) return;
    setClaiming(true);
    try {
      const res = await giftsStore.claimDailyBonus();
      showGiftDialog(
        "Bonus claimed",
        res.message || `Added ${res.claimedAmount} Coins.`,
      );
    } catch (err: unknown) {
      const msg = getGiftErrorMessage(err, "Could not claim the daily bonus.");
      showGiftDialog("Daily bonus", msg);
    } finally {
      setClaiming(false);
    }
  };

  const executeSendGift = async () => {
    if (
      !selected ||
      !selectedRecipientId ||
      sendingGift ||
      sendingGiftRef.current
    ) {
      return;
    }
    if (selected.isActive === false) {
      showGiftDialog("Unavailable", "This gift is currently unavailable.");
      return;
    }
    const balance = wallet?.availableBalance ?? wallet?.balance ?? null;
    if (balance === null) {
      showGiftDialog("Balance unavailable", "Wait for your balance to load.");
      return;
    }
    if (selected.coinPrice > balance) {
      setDialog({
        title: "Insufficient Coins",
        message: `This gift costs ${selected.coinPrice} Coins. Your available balance is ${balance} Coins.`,
        tone: "warning",
        gift: {
          name: selected.name,
          price: selected.coinPrice,
          icon: selected.icon,
        },
      });
      return;
    }

    sendingGiftRef.current = true;
    setSendingGift(true);
    const sig = `${giftKey(selected)}:${selectedRecipientId}:${personalNote.trim()}`;
    const key =
      pendingSendKeyRef.current?.sig === sig
        ? pendingSendKeyRef.current.key
        : `gift_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    pendingSendKeyRef.current = { sig, key };

    try {
      await giftsStore.sendGift({
        recipientId: selectedRecipientId,
        giftId: selected.id || selected._id || selected.slug,
        giftSlug: selected.slug,
        personalMessage: personalNote.trim(),
        chatType: "direct",
        idempotencyKey: key,
      });
      pendingSendKeyRef.current = null;
      const recipient = contacts.find((c) => c.id === selectedRecipientId);
      setDialog({
        title: "Gift Sent!",
        message: "Your gift is on its way.",
        tone: "success",
        gift: { name: selected.name, icon: selected.icon },
        recipient: recipient?.fullName || recipient?.username || "your contact",
      });
      detailRequestRef.current += 1;
      setSelected(null);
      setPersonalNote("");
    } catch (err: unknown) {
      const msg = getGiftErrorMessage(
        err,
        "Could not send this gift. Check your balance and try again.",
      );
      showGiftDialog("Gift sending failed", msg);
    } finally {
      sendingGiftRef.current = false;
      setSendingGift(false);
    }
  };

  const confirmSendGift = () => {
    if (!selected || sendingGift) return;
    if (selected.isActive === false) {
      showGiftDialog("Unavailable", "This gift is currently unavailable.");
      return;
    }
    if (!selectedRecipientId) {
      setDialog({
        title: "Select Recipient",
        message: "Choose a contact to receive this gift.",
        tone: "info",
        gift: {
          name: selected.name,
          price: selected.coinPrice,
          icon: selected.icon,
        },
      });
      return;
    }
    const balance = wallet?.availableBalance ?? wallet?.balance ?? null;
    if (balance === null) {
      showGiftDialog(
        "Balance unavailable",
        "Your coin balance is still loading.",
      );
      return;
    }
    if (selected.coinPrice > balance) {
      setDialog({
        title: "Insufficient Coins",
        message: `This gift costs ${selected.coinPrice} Coins. Your available balance is ${balance} Coins.`,
        tone: "warning",
        gift: {
          name: selected.name,
          price: selected.coinPrice,
          icon: selected.icon,
        },
      });
      return;
    }
    const recipient = contacts.find((c) => c.id === selectedRecipientId);
    setDialog({
      title: "Confirm Gift",
      message: `Send this gift for ${selected.coinPrice} Coins?`,
      tone: "confirm",
      gift: {
        name: selected.name,
        price: selected.coinPrice,
        icon: selected.icon,
      },
      recipient: recipient?.fullName || recipient?.username || "this contact",
      actions: [
        { label: "Cancel", kind: "secondary" },
        { label: "Send Gift", onPress: () => void executeSendGift() },
      ],
    });
  };

  const renderGiftCard = (
    gift: GiftRecord,
    opts?: { tag?: string; cardWidth?: number },
  ) => {
    const key = giftKey(gift);
    const isFav = favoriteIds.has(key) || Boolean(gift.isFavorited);
    const unavailable = gift.isActive === false;
    const tone = rarityTone(gift.rarity, p, colors);
    const tag =
      opts?.tag ||
      (gift.isLimitedEdition
        ? "Limited"
        : gift.isAnimated
          ? "Animated"
          : gift.isNewArrival
            ? "New"
            : "");

    return (
      <View
        key={key}
        style={[
          s.giftCard,
          { width: opts?.cardWidth ?? gridCardWidth },
          unavailable && { opacity: 0.6 },
        ]}
      >
        <Pressable
          onPress={() => void openDetail(gift)}
          style={s.giftCardBody}
          accessibilityRole="button"
          accessibilityLabel={`${gift.name}, ${gift.coinPrice} Coins`}
        >
          <View style={s.giftArtBox}>
            <GiftArtwork
              sourceUri={imageUrl(gift.image)}
              style={s.giftImage}
              fallbackStyle={s.giftEmoji}
              fallback={gift.icon || "🎁"}
            />
          </View>

          <SairaText style={s.giftName} numberOfLines={1}>
            {gift.name}
          </SairaText>

          <View style={s.giftPriceRow}>
            <Ionicons name="disc-outline" size={12} color={p.primary} />
            <SairaText style={s.giftPrice}>{gift.coinPrice}</SairaText>
          </View>

          {gift.rarity || tag ? (
            <View
              style={[s.giftTagPill, { backgroundColor: alpha(tone, 0.12) }]}
            >
              <SairaText
                style={[s.giftTagText, { color: tone }]}
                numberOfLines={1}
              >
                {unavailable ? "Unavailable" : tag || prettyRarity(gift.rarity)}
              </SairaText>
            </View>
          ) : null}
        </Pressable>

        <Pressable
          onPress={() => void handleToggleFavorite(gift)}
          hitSlop={8}
          style={s.favoriteBtn}
          accessibilityRole="button"
          accessibilityLabel={isFav ? "Remove favorite" : "Add favorite"}
        >
          <Ionicons
            name={isFav ? "heart" : "heart-outline"}
            size={16}
            color={isFav ? p.danger : p.muted}
          />
        </Pressable>
      </View>
    );
  };

  const renderStoreSkeleton = () => (
    <View>
      <View style={s.skeletonGrid}>
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <View key={idx} style={[s.skeletonCard, { width: gridCardWidth }]}>
            <SkeletonBlock
              style={s.skeletonArt}
              baseColor={p.surface}
              shimmerColor={alpha(p.text, 0.08)}
            />
            <SkeletonBlock
              style={s.skeletonLineWide}
              baseColor={p.surface}
              shimmerColor={alpha(p.text, 0.08)}
            />
            <SkeletonBlock
              style={s.skeletonLineShort}
              baseColor={p.surface}
              shimmerColor={alpha(p.text, 0.08)}
            />
          </View>
        ))}
      </View>
    </View>
  );

  const renderStoreHeader = () => (
    <View>
      {!!error && (
        <>
          <Gap size={16} />
          <Banner tone="danger" text={error} sairaOnly />
          <View style={s.retryWrap}>
            <ActionButton
              label="Try again"
              icon="arrow-redo-outline"
              variant="ghost"
              onPress={() =>
                void giftsStore.ensureBaseLoaded({
                  ...baseQueryRef.current,
                  force: true,
                })
              }
            />
          </View>
        </>
      )}

      {!search &&
        !selectedCategory &&
        featuredLoading &&
        !featuredList.length && (
          <>
            <SectionTitle
              title="Featured gifts"
              icon="sparkles-outline"
              sairaOnly
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.featuredRow}
            >
              {[0, 1, 2].map((idx) => (
                <View
                  key={idx}
                  style={[
                    s.skeletonCard,
                    { width: Math.max(gridCardWidth, 108) },
                  ]}
                >
                  <SkeletonBlock
                    style={s.skeletonArt}
                    baseColor={p.surface}
                    shimmerColor={alpha(p.text, 0.08)}
                  />
                  <SkeletonBlock
                    style={s.skeletonLineWide}
                    baseColor={p.surface}
                    shimmerColor={alpha(p.text, 0.08)}
                  />
                  <SkeletonBlock
                    style={s.skeletonLineShort}
                    baseColor={p.surface}
                    shimmerColor={alpha(p.text, 0.08)}
                  />
                </View>
              ))}
            </ScrollView>
          </>
        )}
      {!search && !selectedCategory && featuredList.length > 0 && (
        <>
          <SectionTitle
            title="Featured gifts"
            icon="sparkles-outline"
            hint={`${featuredList.length} picks`}
            sairaOnly
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.featuredRow}
          >
            {featuredList.slice(0, 8).map(({ gift, tag }) =>
              renderGiftCard(gift, {
                tag,
                cardWidth: Math.max(gridCardWidth, 108),
              }),
            )}
          </ScrollView>
        </>
      )}

      {categoriesLoading && !categories.length && (
        <>
          <Gap size={20} />
          <SectionTitle title="Categories" icon="pricetags-outline" sairaOnly />
          <View style={s.skeletonChips}>
            {[78, 92, 84, 74].map((w, i) => (
              <SkeletonBlock
                key={i}
                style={[s.skeletonChip, { width: w }]}
                baseColor={p.surface}
                shimmerColor={alpha(p.text, 0.08)}
              />
            ))}
          </View>
        </>
      )}
      {categories.length > 0 && (
        <>
          <Gap size={20} />
          <SectionTitle
            title="Categories"
            icon="pricetags-outline"
            hint={`${categories.length}`}
            sairaOnly
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.chipScrollRow}
          >
            <Pressable
              onPress={() => setSelectedCategory("")}
              style={[s.filterChip, !selectedCategory && s.filterChipActive]}
              accessibilityRole="button"
            >
              <Ionicons
                name="apps-outline"
                size={14}
                color={!selectedCategory ? p.onPrimary : p.primary}
              />
              <SairaText
                style={[
                  s.filterChipText,
                  !selectedCategory && s.filterChipTextActive,
                ]}
              >
                All
              </SairaText>
            </Pressable>
            {categories.map((cat: GiftCategory) => {
              const active = selectedCategory === cat.id;
              const count = cat.itemCount ?? cat.count;
              return (
                <Pressable
                  key={cat.id}
                  onPress={() =>
                    setSelectedCategory((prev) =>
                      prev === cat.id ? "" : cat.id,
                    )
                  }
                  style={[s.filterChip, active && s.filterChipActive]}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name={categoryIconName(cat.name)}
                    size={14}
                    color={active ? p.onPrimary : p.primary}
                  />
                  <SairaText
                    style={[s.filterChipText, active && s.filterChipTextActive]}
                  >
                    {cat.name}
                    {count ? ` (${count})` : ""}
                  </SairaText>
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      )}

      <Gap size={20} />
      <SectionTitle
        title="All gifts"
        icon="gift-outline"
        hint={
          catalogLoading
            ? "Updating"
            : `${visibleCatalog.length} ${visibleCatalog.length === 1 ? "gift" : "gifts"}`
        }
        sairaOnly
      />

      <View style={s.searchBox}>
        <Ionicons name="search-outline" size={18} color={p.muted} />
        <SairaTextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search gifts by name or category"
          placeholderTextColor={p.muted}
          style={s.searchInput}
          returnKeyType="search"
        />
        {!!search && (
          <Pressable
            onPress={() => setSearch("")}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Ionicons name="close-circle" size={18} color={p.muted} />
          </Pressable>
        )}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.chipScrollRow}
      >
        {SORT_OPTIONS.map((choice) => {
          const active = sortBy === choice.key;
          return (
            <Pressable
              key={choice.key}
              onPress={() => setSortBy(choice.key)}
              style={[s.sortChip, active && s.sortChipActive]}
              accessibilityRole="button"
            >
              <SairaText
                style={[s.sortChipText, active && s.sortChipTextActive]}
              >
                {choice.label}
              </SairaText>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <SafeAreaView style={settingsStyles.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />

      <ScreenHeader
        sairaOnly
        icon={tab === "wallet" ? "wallet-outline" : "gift-outline"}
        title={tab === "wallet" ? "Wallets" : "Gift Store"}
        subtitle={
          tab === "wallet"
            ? "Balance, bonuses and transactions"
            : "Browse gifts and send with Coins"
        }
        onBack={goBack}
        right={
          tab === "wallet" ? (
            <HeaderPill
              icon="wallet-outline"
              label={
                wallet
                  ? `${(wallet.availableBalance ?? wallet.balance).toLocaleString()}`
                  : "—"
              }
              color={wallet ? p.primary : p.muted}
              accessibilityLabel={`Wallet balance ${wallet?.balance ?? "unavailable"} Coins`}
            />
          ) : undefined
        }
      />

      {/* Segment-style tab strip matching Account & Security surfaces */}
      <View style={s.tabBarWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.tabBarRow}
        >
          {visibleTabs.map((item) => {
            const active = tab === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => changeTab(item.key)}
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

      {tab === "store" ? (
        <FlatList
          key={`store-cols-${numColumns}`}
          data={catalogLoading && !catalog.length ? [] : visibleCatalog}
          keyExtractor={(item) => giftKey(item)}
          numColumns={numColumns}
          columnWrapperStyle={s.gridRow}
          contentContainerStyle={[
            settingsStyles.content,
            s.compactContent,
            { paddingBottom: contentBottomPadding },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderStoreHeader()}
          renderItem={({ item }) => renderGiftCard(item)}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (hasMore && !loadingMore && !catalogLoading) {
              void giftsStore.queryCatalog({
                category: selectedCategory,
                search,
                sortBy,
                page: page + 1,
                append: true,
              });
            }
          }}
          ListEmptyComponent={
            catalogLoading ? (
              <View style={s.catalogLoadingSkeleton}>
                {renderStoreSkeleton()}
              </View>
            ) : (
              <SettingsGroup compact>
                <Setting
                  sairaOnly
                  icon="gift-outline"
                  label="No gifts found"
                  sub="Adjust your search or select another category to view more gifts."
                  last
                />
              </SettingsGroup>
            )
          }
          ListFooterComponent={
            <>
              {loadingMore ? (
                <View style={[s.skeletonGrid, { marginTop: 14 }]}>
                  {[0, 1, 2].map((idx) => (
                    <View
                      key={idx}
                      style={[s.skeletonCard, { width: gridCardWidth }]}
                    >
                      <SkeletonBlock
                        style={s.skeletonArt}
                        baseColor={p.surface}
                        shimmerColor={alpha(p.text, 0.08)}
                      />
                      <SkeletonBlock
                        style={s.skeletonLineWide}
                        baseColor={p.surface}
                        shimmerColor={alpha(p.text, 0.08)}
                      />
                      <SkeletonBlock
                        style={s.skeletonLineShort}
                        baseColor={p.surface}
                        shimmerColor={alpha(p.text, 0.08)}
                      />
                    </View>
                  ))}
                </View>
              ) : null}
            </>
          }
        />
      ) : (
        <ScrollView
          contentContainerStyle={[
            settingsStyles.content,
            s.compactContent,
            { paddingBottom: contentBottomPadding },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onScroll={(event) => {
            if (tab !== "sent" && tab !== "received") return;
            const { contentOffset, contentSize, layoutMeasurement } =
              event.nativeEvent;
            const nearBottom =
              contentOffset.y + layoutMeasurement.height >=
              contentSize.height - 200;
            const hasMoreHistory =
              tab === "sent" ? sentHasMore : receivedHasMore;
            if (
              !nearBottom ||
              !hasMoreHistory ||
              loadingMore ||
              historyPageLoadingRef.current
            )
              return;

            historyPageLoadingRef.current = true;
            void giftsStore
              .loadHistoryTab(tab, {
                page: (tab === "sent" ? sentPage : receivedPage) + 1,
                append: true,
              })
              .finally(() => {
                historyPageLoadingRef.current = false;
              });
          }}
          scrollEventThrottle={200}
        >
          {!!error && (
            <>
              <Banner tone="danger" text={error} sairaOnly />
              <Gap size={12} />
            </>
          )}

          {tab === "wallet" && (
            <>
              <SectionTitle
                title="Balance overview"
                icon="wallet-outline"
                hint={wallet?.currency || "Coins"}
                sairaOnly
              />
              <SettingsGroup compact>
                <Setting
                  sairaOnly
                  icon="wallet-outline"
                  label="Available balance"
                  sub="Ready to spend on gifts and marketplace items"
                  right={
                    <HeaderPill
                      icon="disc-outline"
                      label={
                        wallet
                          ? `${(wallet.availableBalance ?? wallet.balance).toLocaleString()} Coins`
                          : "Checking"
                      }
                      color={wallet ? p.primary : p.muted}
                    />
                  }
                />
                <Setting
                  sairaOnly
                  icon="arrow-down-circle-outline"
                  label="Total credits"
                  sub="Bonuses, received gifts and wallet credits"
                  right={
                    <HeaderPill
                      icon="add-circle-outline"
                      label={`${wallet?.totalCredits ?? wallet?.totalReceived ?? 0}`}
                      color={SUCCESS}
                    />
                  }
                />
                <Setting
                  sairaOnly
                  icon="arrow-up-circle-outline"
                  label="Total debits"
                  sub="Coins spent across gifts"
                  right={
                    <HeaderPill
                      icon="remove-circle-outline"
                      label={`${wallet?.totalDebits ?? wallet?.totalSpent ?? 0}`}
                      color={p.muted}
                    />
                  }
                />
                <Setting
                  sairaOnly
                  icon="gift-outline"
                  label="Gift credits earned"
                  sub="Value from gifts sent to you"
                  right={
                    <HeaderPill
                      icon="sparkles-outline"
                      label={`${wallet?.totalReceived ?? 0}`}
                      color={WARN}
                    />
                  }
                  last
                />
              </SettingsGroup>

              <Gap size={20} />
              <SectionTitle
                title="Daily reward"
                icon="gift-outline"
                sairaOnly
              />
              <SettingsGroup compact>
                <Setting
                  sairaOnly
                  icon="sunny-outline"
                  label="Daily coin bonus"
                  sub={
                    wallet?.canClaimDailyBonus
                      ? "Your daily bonus is ready to claim now."
                      : wallet?.nextClaimAvailableAt
                        ? `Next claim ${new Date(wallet.nextClaimAvailableAt).toLocaleString()}`
                        : "Already claimed for today."
                  }
                  last
                >
                  <View style={{ marginTop: 10 }}>
                    <ActionButton
                      label={
                        wallet?.canClaimDailyBonus
                          ? "Claim daily bonus"
                          : "Bonus claimed"
                      }
                      icon="gift-outline"
                      loading={claiming}
                      disabled={!wallet?.canClaimDailyBonus || claiming}
                      onPress={() => void claimBonus()}
                    />
                  </View>
                </Setting>
              </SettingsGroup>

              <Gap size={16} />
              <Banner
                tone="info"
                sairaOnly
                text="Paid coin recharge is not enabled yet. Earn Coins from daily bonuses, received gifts, and admin credits."
              />

              <Gap size={20} />
              <SectionTitle
                title="Transactions"
                icon="receipt-outline"
                hint={
                  transactions.length ? `${transactions.length}` : undefined
                }
                sairaOnly
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.chipScrollRow}
              >
                {TX_FILTERS.map((choice) => {
                  const active = txFilter === choice.key;
                  return (
                    <Pressable
                      key={choice.key}
                      onPress={() => {
                        setTxFilter(choice.key);
                        void giftsStore.loadWalletTab({ txType: choice.key });
                      }}
                      style={[s.sortChip, active && s.sortChipActive]}
                    >
                      <SairaText
                        style={[s.sortChipText, active && s.sortChipTextActive]}
                      >
                        {choice.label}
                      </SairaText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {tabLoading && !transactions.length ? (
                <SettingsGroup compact>
                  {[0, 1, 2].map((i) => (
                    <View
                      key={i}
                      style={[s.skeletonListRow, i < 2 && s.rowDivider]}
                    >
                      <View style={s.skeletonIconTile} />
                      <View style={{ flex: 1, gap: 6 }}>
                        <View style={s.skeletonLineWide} />
                        <View style={s.skeletonLineShort} />
                      </View>
                    </View>
                  ))}
                </SettingsGroup>
              ) : transactions.length === 0 ? (
                <SettingsGroup compact>
                  <Setting
                    sairaOnly
                    icon="receipt-outline"
                    label="No transactions yet"
                    sub="Wallet credits, bonuses, and gift purchases will appear here."
                    last
                  />
                </SettingsGroup>
              ) : (
                <SettingsGroup compact>
                  {transactions.map((tx, idx) => {
                    const isCredit = [
                      "bonus",
                      "admin_credit",
                      "gift_received",
                      "refund",
                    ].includes(tx.type);
                    const metaParts = [
                      tx.status,
                      tx.reference,
                      tx.createdAt
                        ? new Date(tx.createdAt).toLocaleDateString()
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <Setting
                        key={tx.id || tx._id || idx}
                        sairaOnly
                        icon={
                          isCredit ? "arrow-down-outline" : "arrow-up-outline"
                        }
                        tint={
                          isCredit ? [SUCCESS, alpha(SUCCESS, 0.14)] : undefined
                        }
                        label={tx.giftName || tx.type.replace(/_/g, " ")}
                        sub={`${metaParts}${Number.isFinite(tx.balanceAfter) ? ` · Bal ${tx.balanceAfter}` : ""}`}
                        onPress={() => setSelectedTx(tx)}
                        last={idx === transactions.length - 1}
                        right={
                          <SairaText
                            style={[
                              s.amountText,
                              { color: isCredit ? SUCCESS : p.text },
                            ]}
                          >
                            {isCredit ? "+" : "−"}
                            {tx.amount}
                          </SairaText>
                        }
                      />
                    );
                  })}
                </SettingsGroup>
              )}

              {txHasMore && (
                <View style={{ marginTop: 12 }}>
                  <ActionButton
                    label="Load more transactions"
                    icon="chevron-down-outline"
                    variant="ghost"
                    loading={loadingMore}
                    disabled={loadingMore}
                    onPress={() =>
                      void giftsStore.loadWalletTab({
                        txType: txFilter,
                        page: txPage + 1,
                        append: true,
                      })
                    }
                  />
                </View>
              )}
            </>
          )}

          {(tab === "sent" || tab === "received") && (
            <>
              <SectionTitle
                title={tab === "sent" ? "Gifts you sent" : "Gifts you received"}
                icon={tab === "sent" ? "paper-plane-outline" : "gift-outline"}
                sairaOnly
              />
              {(() => {
                const list = tab === "sent" ? sentHistory : receivedHistory;
                const hasMoreList =
                  tab === "sent" ? sentHasMore : receivedHasMore;
                if (tabLoading && !list.length) {
                  return (
                    <SettingsGroup compact>
                      {[0, 1, 2].map((i) => (
                        <View
                          key={i}
                          style={[s.skeletonListRow, i < 2 && s.rowDivider]}
                        >
                          <View style={s.skeletonIconTile} />
                          <View style={{ flex: 1, gap: 6 }}>
                            <View style={s.skeletonLineWide} />
                            <View style={s.skeletonLineShort} />
                          </View>
                        </View>
                      ))}
                    </SettingsGroup>
                  );
                }
                if (!list.length) {
                  return (
                    <SettingsGroup compact>
                      <Setting
                        sairaOnly
                        icon="gift-outline"
                        label={
                          tab === "sent"
                            ? "No gifts sent yet"
                            : "No gifts received yet"
                        }
                        sub="Your sent and received gift history appears here automatically."
                        last
                      />
                    </SettingsGroup>
                  );
                }
                return (
                  <>
                    <SettingsGroup compact>
                      {list.map((entry, idx) => {
                        const g = entry.gift || ({} as GiftRecord);
                        return (
                          <Setting
                            key={entry.id || idx}
                            sairaOnly
                            leading={
                              <View style={s.historyLeading}>
                                <GiftArtwork
                                  sourceUri={imageUrl(g.image)}
                                  style={s.historyImg}
                                  fallbackStyle={{ fontSize: 22 }}
                                  fallback={g.icon || "🎁"}
                                />
                              </View>
                            }
                            label={g.name || "Gift"}
                            sub={[
                              tab === "sent"
                                ? `To ${entry.recipient?.fullName || "group"}`
                                : `From ${entry.sender?.fullName || "someone"}`,
                              entry.createdAt
                                ? new Date(entry.createdAt).toLocaleDateString()
                                : "",
                              entry.personalMessage
                                ? `“${entry.personalMessage}”`
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            last={idx === list.length - 1}
                            right={
                              <HeaderPill
                                icon="disc-outline"
                                label={`${g.coinPrice ?? "—"}`}
                              />
                            }
                          />
                        );
                      })}
                    </SettingsGroup>
                    {hasMoreList && loadingMore ? (
                      <View
                        style={{ alignItems: "center", paddingVertical: 16 }}
                      >
                        <ActivityIndicator size="small" color={p.primary} />
                      </View>
                    ) : null}
                  </>
                );
              })()}
            </>
          )}

          {tab === "favorites" && (
            <>
              <SectionTitle
                title="Saved gifts"
                icon="heart-outline"
                hint={favorites.length ? `${favorites.length}` : undefined}
                sairaOnly
              />
              {!favorites.length ? (
                <SettingsGroup compact>
                  <Setting
                    sairaOnly
                    icon="heart-outline"
                    label="No saved gifts yet"
                    sub="Tap the heart icon on any gift to bookmark it here."
                    last
                  />
                </SettingsGroup>
              ) : (
                <View style={s.favoritesGrid}>
                  {favorites.map((gift) => renderGiftCard(gift))}
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}

      {/* Gift Details Modal */}
      <Modal
        visible={Boolean(selected)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!sendingGift) {
            detailRequestRef.current += 1;
            setSelected(null);
          }
        }}
      >
        <View style={s.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (sendingGift) return;
              detailRequestRef.current += 1;
              setSelected(null);
            }}
          />
          {selected && (
            <ScrollView
              contentContainerStyle={s.modalScroll}
              keyboardShouldPersistTaps="handled"
            >
              <View style={s.modalCard}>
                <View style={s.modalHeaderRow}>
                  <SairaText style={s.modalTitle} numberOfLines={1}>
                    {selected.name}
                  </SairaText>
                  <Pressable
                    onPress={() => {
                      if (sendingGift) return;
                      detailRequestRef.current += 1;
                      setSelected(null);
                    }}
                    style={s.modalCloseBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Close gift details"
                  >
                    <Ionicons name="close" size={20} color={p.text} />
                  </Pressable>
                </View>

                <View style={s.detailArtWrap}>
                  <GiftArtwork
                    sourceUri={imageUrl(selected.image)}
                    style={s.detailImage}
                    fallbackStyle={s.detailEmoji}
                    fallback={selected.icon || "🎁"}
                  />
                </View>

                <View style={s.detailMetaRow}>
                  <HeaderPill
                    icon="disc-outline"
                    label={`${selected.coinPrice} Coins`}
                  />
                  {selected.rarity ? (
                    <HeaderPill
                      icon="sparkles-outline"
                      label={prettyRarity(selected.rarity)}
                      color={rarityTone(selected.rarity, p, colors)}
                    />
                  ) : null}
                  {typeof selected.isActive === "boolean" ? (
                    <HeaderPill
                      icon={
                        selected.isActive
                          ? "checkmark-circle-outline"
                          : "close-circle-outline"
                      }
                      label={selected.isActive ? "Available" : "Unavailable"}
                      color={selected.isActive ? SUCCESS : DANGER}
                    />
                  ) : null}
                </View>

                {!!selected.description && (
                  <SairaText style={s.detailDesc}>
                    {selected.description}
                  </SairaText>
                )}

                <Gap size={14} />
                <View style={{ width: "100%", gap: 8 }}>
                  <SairaText style={s.fieldLabel}>Send to contact</SairaText>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={s.recipientRow}
                  >
                    {contacts.map((c) => {
                      const active = selectedRecipientId === c.id;
                      return (
                        <Pressable
                          key={c.id}
                          onPress={() => setSelectedRecipientId(c.id)}
                          style={[
                            s.recipientChip,
                            active && s.recipientChipActive,
                          ]}
                        >
                          <SairaText
                            style={[
                              s.recipientChipText,
                              active && {
                                color: p.onPrimary,
                                fontFamily: fonts.semiBold,
                              },
                            ]}
                            numberOfLines={1}
                          >
                            {c.fullName || c.username}
                          </SairaText>
                        </Pressable>
                      );
                    })}
                    {!contacts.length && (
                      <SairaText style={s.mutedText}>
                        No contacts available yet.
                      </SairaText>
                    )}
                  </ScrollView>

                  <SairaTextInput
                    value={personalNote}
                    onChangeText={setPersonalNote}
                    placeholder="Personal message (optional)"
                    placeholderTextColor={p.muted}
                    maxLength={160}
                    style={s.noteInput}
                  />
                </View>

                <Gap size={14} />
                <View style={s.modalActions}>
                  <ActionButton
                    flex={1}
                    label={selected.isFavorited ? "Saved" : "Save"}
                    icon={selected.isFavorited ? "heart" : "heart-outline"}
                    variant="ghost"
                    onPress={() => void handleToggleFavorite(selected)}
                  />
                  <ActionButton
                    flex={2}
                    label={
                      !selectedRecipientId
                        ? "Select contact"
                        : `Send · ${selected.coinPrice} Coins`
                    }
                    icon="paper-plane-outline"
                    loading={sendingGift}
                    disabled={sendingGift || selected.isActive === false}
                    onPress={confirmSendGift}
                  />
                </View>
              </View>
            </ScrollView>
          )}
        </View>
      </Modal>

      {/* Transaction Detail Modal */}
      <Modal
        visible={Boolean(selectedTx)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedTx(null)}
      >
        <View style={s.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setSelectedTx(null)}
          />
          {selectedTx && (
            <View style={s.modalCard}>
              <View style={s.modalHeaderRow}>
                <SairaText style={s.modalTitle} numberOfLines={1}>
                  {selectedTx.giftName || selectedTx.type.replace(/_/g, " ")}
                </SairaText>
                <Pressable
                  onPress={() => setSelectedTx(null)}
                  style={s.modalCloseBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Close transaction details"
                >
                  <Ionicons name="close" size={20} color={p.text} />
                </Pressable>
              </View>
              <SairaText style={[s.mutedText, { marginBottom: 12 }]}>
                {selectedTx.reference || selectedTx.id}
              </SairaText>

              <SettingsGroup compact style={{ width: "100%" }}>
                <Setting
                  sairaOnly
                  label="Status"
                  right={
                    <HeaderPill
                      icon="checkmark-circle-outline"
                      label={selectedTx.status || "completed"}
                      color={SUCCESS}
                    />
                  }
                />
                <Setting
                  sairaOnly
                  label="Amount"
                  right={
                    <SairaText style={s.amountText}>
                      {selectedTx.amount} Coins
                    </SairaText>
                  }
                />
                <Setting
                  sairaOnly
                  label="Balance after"
                  right={
                    <SairaText style={s.amountText}>
                      {selectedTx.balanceAfter} Coins
                    </SairaText>
                  }
                />
                <Setting
                  sairaOnly
                  label="Date"
                  sub={
                    selectedTx.createdAt
                      ? new Date(selectedTx.createdAt).toLocaleString()
                      : "—"
                  }
                  last={
                    !selectedTx.sender?.fullName &&
                    !selectedTx.recipient?.fullName
                  }
                />
                {selectedTx.sender?.fullName ? (
                  <Setting
                    sairaOnly
                    label="Sender"
                    sub={selectedTx.sender.fullName}
                    last={!selectedTx.recipient?.fullName}
                  />
                ) : null}
                {selectedTx.recipient?.fullName ? (
                  <Setting
                    sairaOnly
                    label="Recipient"
                    sub={selectedTx.recipient.fullName}
                    last
                  />
                ) : null}
              </SettingsGroup>

              <Gap size={14} />
              <ActionButton label="Close" onPress={() => setSelectedTx(null)} />
            </View>
          )}
        </View>
      </Modal>
      <GiftStoreDialog config={dialog} onDismiss={() => setDialog(null)} />
    </SafeAreaView>
  );
}

function makeStyles(p: UiPalette, _colors: AppColors) {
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
      minWidth: 68,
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
    retryWrap: {
      marginTop: 8,
    },
    featuredRow: {
      gap: 10,
      paddingBottom: 4,
    },
    chipScrollRow: {
      gap: 8,
      paddingBottom: 10,
    },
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
    gridRow: {
      gap: 10,
      marginBottom: 10,
    },
    favoritesGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
    },
    giftCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      padding: 10,
      position: "relative",
    },
    giftCardBody: {
      alignItems: "center",
      gap: 5,
    },
    giftArtBox: {
      width: 60,
      height: 60,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 4,
    },
    giftImage: {
      width: 48,
      height: 48,
    },
    giftEmoji: {
      fontSize: 32,
      lineHeight: 40,
    },
    giftName: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      lineHeight: 17,
      color: p.text,
      textAlign: "center",
      width: "100%",
    },
    giftPriceRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    giftPrice: {
      fontFamily: fonts.bold,
      fontSize: 12,
      color: p.primary,
    },
    giftTagPill: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: RADIUS.full,
    },
    giftTagText: {
      fontFamily: fonts.semiBold,
      fontSize: 10,
      lineHeight: 14,
    },
    favoriteBtn: {
      position: "absolute",
      top: 6,
      right: 6,
      padding: 4,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    amountText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: p.text,
    },
    historyLeading: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    historyImg: {
      width: 32,
      height: 32,
    },
    skeletonRow: {
      flexDirection: "row",
      gap: 10,
    },
    skeletonGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
    },
    skeletonCard: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      padding: 10,
      alignItems: "center",
      gap: 8,
    },
    catalogLoadingSkeleton: { paddingTop: 16 },
    skeletonArt: {
      width: 56,
      height: 56,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    skeletonLineWide: {
      width: "80%",
      height: 11,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    skeletonLineShort: {
      width: "48%",
      height: 9,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    skeletonChips: {
      flexDirection: "row",
      gap: 8,
    },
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
      width: 40,
      height: 40,
      borderRadius: RADIUS.global,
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
    modalScroll: {
      flexGrow: 1,
      justifyContent: "center",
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
      justifyContent: "space-between",
      gap: 10,
      marginBottom: 8,
    },
    modalTitle: {
      flex: 1,
      fontFamily: fonts.semiBold,
      fontSize: 18,
      lineHeight: 24,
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
    detailArtWrap: {
      width: 112,
      height: 112,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
      marginVertical: 8,
    },
    detailImage: {
      width: 92,
      height: 92,
    },
    detailEmoji: {
      fontSize: 64,
    },
    detailMetaRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      gap: 8,
      marginTop: 4,
    },
    detailDesc: {
      fontFamily: fonts.regular,
      fontSize: 13,
      lineHeight: 19,
      color: p.muted,
      textAlign: "center",
      marginTop: 10,
    },
    fieldLabel: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: p.text,
    },
    recipientRow: {
      gap: 8,
    },
    recipientChip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
      maxWidth: 160,
    },
    recipientChipActive: {
      backgroundColor: p.primary,
      borderColor: p.primary,
    },
    recipientChipText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: p.text,
    },
    mutedText: {
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.muted,
    },
    noteInput: {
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
    modalActions: {
      width: "100%",
      flexDirection: "row",
      gap: 10,
    },
  });
}
