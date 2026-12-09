import { RADIUS } from "../theme/radius";
import { alpha, useTheme } from "../theme/theme";
import type { AppColors } from "../theme/themes";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Screen, fonts, space, usePalette, type UiPalette } from "../components/ui";
import { SairaText, SairaTextInput } from "../components/ui/SairaText";
import { giftsApi, GiftHistoryItem, GiftRecord, GiftTransaction } from "../lib/api/gifts.api";
import { BASE_URL } from "../lib/api/client";
import { notificationSocket } from "../lib/realtime/notificationSocket";
import { contactsStore } from "../lib/contacts/contactsStore";
import type { ContactUser } from "../lib/api/contacts.api";

type Tab = "store" | "wallet" | "sent" | "received" | "favorites";
const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");
const imageUrl = (value?: string) => !value ? undefined : /^https?:\/\//i.test(value) ? value : `${ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;
const giftKey = (gift: GiftRecord) => String(gift.id || gift._id || gift.slug);

type TxFilter = "all" | "credits" | "debits" | "gift_sent" | "bonus" | "refund";

const VALID_TABS: Tab[] = ["store", "wallet", "sent", "received", "favorites"];

export default function GiftsScreen({ initialTab }: { initialTab?: Tab }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const resolvedInitialTab: Tab =
    initialTab && VALID_TABS.includes(initialTab)
      ? initialTab
      : params.tab && VALID_TABS.includes(params.tab as Tab)
        ? (params.tab as Tab)
        : "store";
  const p = usePalette();
  const { colors } = useTheme();
  const s = useMemo(() => ({ palette: p, colors, ...makeStyles(p, colors) }), [p, colors]);
  const [tab, setTab] = useState<Tab>(resolvedInitialTab);
  const [catalog, setCatalog] = useState<GiftRecord[]>([]);
  const [categories, setCategories] = useState<{id:string;name:string;count?:number;itemCount?:number}[]>([]);
  const [featured, setFeatured] = useState<Record<string, GiftRecord[]>>({});
  const [wallet, setWallet] = useState<Awaited<ReturnType<typeof giftsApi.wallet>> | null>(null);
  const [transactions, setTransactions] = useState<GiftTransaction[]>([]);
  const [txFilter, setTxFilter] = useState<TxFilter>("all");
  const [selectedTx, setSelectedTx] = useState<GiftTransaction | null>(null);
  const [items, setItems] = useState<GiftHistoryItem[]>([]);
  const [favorites, setFavorites] = useState<GiftRecord[]>([]);
  const [contacts, setContacts] = useState<ContactUser[]>(() => contactsStore.getState().contacts || []);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string>("");
  const [personalNote, setPersonalNote] = useState("");
  const [sendingGift, setSendingGift] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [sortBy, setSortBy] = useState("default");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<GiftRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const sendingGiftRef = useRef(false);
  const pendingSendKeyRef = useRef<{ sig: string; key: string } | null>(null);

  const visibleCatalog = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return catalog;
    return catalog.filter((gift) => [gift.name, gift.description, gift.category, gift.subcategory, gift.slug]
      .some((value) => typeof value === "string" && value.toLocaleLowerCase().includes(term)));
  }, [catalog, search]);
  const catalogRequestId = useRef(0);
  const skipInitialSearchEffect = useRef(true);
  const favoriteRequests = useRef(new Set<string>());

  const loadBase = useCallback(async () => {
    const requestId = ++catalogRequestId.current;
    setLoading(true);
    setLoadError("");
    try {
      const [cat, highlights, pageData, walletData, favs] = await Promise.all([
        giftsApi.categories(), giftsApi.featured(), giftsApi.catalog({ page: 1, limit: 30 }), giftsApi.wallet(), giftsApi.favorites(),
      ]);
      setCategories(cat || []); setFeatured(highlights || {}); setWallet(walletData); setFavorites(favs || []);
      if (requestId === catalogRequestId.current) { setCatalog(pageData.items || pageData.gifts || []); setPage(pageData.pagination?.page || 1); setHasMore(Boolean(pageData.pagination?.hasMore)); }
      if (!contactsStore.getState().contacts.length) {
        void contactsStore.fetchContacts({ refresh: false }).then((list) => {
          if (Array.isArray(list)) setContacts(list);
        }).catch(() => {});
      } else {
        setContacts(contactsStore.getState().contacts);
      }
    } catch (error: any) {
      if (requestId === catalogRequestId.current) {
        setLoadError(error?.response?.data?.message || "Could not load the gift store. Try again.");
      }
    } finally { if (requestId === catalogRequestId.current) setLoading(false); }
  }, []);

  const loadTab = useCallback(async (nextTab: Tab, overrideFilter?: TxFilter) => {
    setLoadError("");
    if (nextTab === "wallet") {
      const filterType = overrideFilter ?? txFilter;
      const params: Record<string, string | number> = { page: 1, limit: 30 };
      if (filterType && filterType !== "all") params.type = filterType;
      const [w, tx] = await Promise.all([giftsApi.wallet(), giftsApi.transactions(params)]);
      setWallet(w); setTransactions(tx.items || []); setHistoryPage(tx.pagination?.page || 1); setHistoryHasMore(Boolean(tx.pagination?.hasMore));
    } else if (nextTab === "sent") {
      const data = await giftsApi.sent({ page: 1, limit: 30 }); setItems(data.items || []); setHistoryPage(data.pagination?.page || 1); setHistoryHasMore(Boolean(data.pagination?.hasMore));
    } else if (nextTab === "received") {
      const data = await giftsApi.received({ page: 1, limit: 30 }); setItems(data.items || []); setHistoryPage(data.pagination?.page || 1); setHistoryHasMore(Boolean(data.pagination?.hasMore));
    }
    else if (nextTab === "favorites") setFavorites(await giftsApi.favorites());
  }, [txFilter]);

  useFocusEffect(useCallback(() => {
    void loadBase();
    const activeInitial =
      params.tab && VALID_TABS.includes(params.tab as Tab)
        ? (params.tab as Tab)
        : initialTab && VALID_TABS.includes(initialTab)
          ? initialTab
          : null;
    if (activeInitial) {
      Promise.resolve().then(() => {
        setTab(activeInitial);
      });
      if (activeInitial !== "store") {
        void loadTab(activeInitial).catch(() => {});
      }
    } else if (tab !== "store") {
      void loadTab(tab).catch(() => {});
    }
  }, [loadBase, loadTab, initialTab, params.tab, tab]));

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

  useFocusEffect(useCallback(() => notificationSocket.subscribe({
      onConnected: () => {
        void giftsApi.wallet().then(setWallet).catch(() => {});
        if (tab !== "store") void loadTab(tab).catch(() => {});
      },
      onGiftWalletUpdated: (payload) => setWallet((previous) => previous ? { ...previous, ...payload } : previous),
      onWalletTransactionCreated: (payload) => {
        const tx = payload?.transaction;
        if (tx?.id || tx?._id) {
          const txId = String(tx.id || tx._id);
          setTransactions((prev) =>
            prev.some((item) => String(item.id || item._id) === txId)
              ? prev
              : [tx, ...prev],
          );
        }
        if (payload?.wallet) {
          setWallet((prev) => (prev ? { ...prev, ...payload.wallet } : prev));
        }
      },
      onGiftSent: () => {
        void giftsApi.wallet().then(setWallet).catch(() => {});
        if (tab === "sent") void loadTab("sent").catch(() => {});
      },
      onGiftReceived: () => {
        void giftsApi.wallet().then(setWallet).catch(() => {});
        if (tab === "received") void loadTab("received").catch(() => {});
      },
    }), [loadTab, tab]));

  const changeTab = (next: Tab) => {
    setTab(next);
    void loadTab(next).catch((error: any) => setLoadError(error?.response?.data?.message || "Could not load this section."));
  };

  const refresh = async () => {
    setRefreshing(true);
    try { if (tab === "store") await loadBase(); else await loadTab(tab); }
    finally { setRefreshing(false); }
  };

  const queryCatalog = useCallback(async (category = selectedCategory, term = search, sorting = sortBy) => {
    const requestId = ++catalogRequestId.current;
    setLoading(true); setPage(1);
    try {
      const result = await giftsApi.catalog({ page: 1, limit: 30, ...(category ? { category } : {}), ...(term.trim() ? { search: term.trim() } : {}), ...(sorting !== "default" ? { sortBy: sorting } : {}) });
      if (requestId !== catalogRequestId.current) return;
      setCatalog(result.items || result.gifts || []); setHasMore(Boolean(result.pagination?.hasMore)); setPage(result.pagination?.page || 1);
    } catch (error: any) { if (requestId === catalogRequestId.current) Alert.alert("Gift Store", error?.response?.data?.message || "Could not filter gifts."); }
    finally { if (requestId === catalogRequestId.current) setLoading(false); }
  }, [selectedCategory, search, sortBy]);

  // Search is debounced so rapid typing never floods the API. Category and sort
  // selections still take effect immediately through their explicit handlers.
  useEffect(() => {
    if (skipInitialSearchEffect.current) { skipInitialSearchEffect.current = false; return; }
    const timer = setTimeout(() => { void queryCatalog(selectedCategory, search, sortBy); }, 300);
    return () => clearTimeout(timer);
  }, [search, queryCatalog, selectedCategory, sortBy]);

  const loadMore = async () => {
    if (loading || !hasMore) return;
    setLoading(true);
    try {
      const next = page + 1;
      const result = await giftsApi.catalog({ page: next, limit: 30, ...(selectedCategory ? { category: selectedCategory } : {}), ...(search.trim() ? { search: search.trim() } : {}), ...(sortBy !== "default" ? { sortBy } : {}) });
      setCatalog((prev) => [...prev, ...(result.items || result.gifts || [])]); setPage(result.pagination?.page || next); setHasMore(Boolean(result.pagination?.hasMore));
    } catch (error: any) { Alert.alert("Gift Store", error?.response?.data?.message || "Could not load more gifts."); }
    finally { setLoading(false); }
  };

  const loadMoreHistory = async () => {
    if (!historyHasMore || loading) return;
    setLoading(true);
    try {
      const next = historyPage + 1;
      if (tab === "wallet") {
        const params: Record<string, string | number> = { page: next, limit: 30 };
        if (txFilter && txFilter !== "all") params.type = txFilter;
        const data = await giftsApi.transactions(params);
        setTransactions((previous) => [...previous, ...(data.items || [])]);
        setHistoryPage(data.pagination?.page || next); setHistoryHasMore(Boolean(data.pagination?.hasMore));
      } else if (tab === "sent" || tab === "received") {
        const data = tab === "sent" ? await giftsApi.sent({ page: next, limit: 30 }) : await giftsApi.received({ page: next, limit: 30 });
        setItems((previous) => [...previous, ...(data.items || [])]);
        setHistoryPage(data.pagination?.page || next); setHistoryHasMore(Boolean(data.pagination?.hasMore));
      }
    } catch (error: any) { Alert.alert("Gifts", error?.response?.data?.message || "Could not load more history."); }
    finally { setLoading(false); }
  };

  const toggleFavorite = async (gift: GiftRecord) => {
    const key = giftKey(gift);
    if (favoriteRequests.current.has(key)) return;
    favoriteRequests.current.add(key);
    const wasFavorite = favorites.some((g) => giftKey(g) === key) || Boolean(gift.isFavorited);
    const nextFavorite = !wasFavorite;
    const updateFavorite = (value: boolean) => {
      setFavorites((prev) => value ? (prev.some((g) => giftKey(g) === key) ? prev : [{ ...gift, isFavorited: true }, ...prev]) : prev.filter((g) => giftKey(g) !== key));
      setCatalog((prev) => prev.map((g) => giftKey(g) === key ? { ...g, isFavorited: value } : g));
      setSelected((prev) => prev && giftKey(prev) === key ? { ...prev, isFavorited: value } : prev);
    };
    updateFavorite(nextFavorite);
    try {
      const result = await giftsApi.toggleFavorite(gift.slug || key);
      updateFavorite(Boolean(result?.isFavorited));
    } catch (error: any) { updateFavorite(wasFavorite); Alert.alert("Favorites", error?.response?.data?.message || "Could not update favorites."); }
    finally { favoriteRequests.current.delete(key); }
  };

  const claim = async () => {
    if (!wallet?.canClaimDailyBonus || claiming) return;
    setClaiming(true);
    try {
      const result = await giftsApi.claimDailyBonus();
      setWallet(await giftsApi.wallet());
      if (tab === "wallet") setTransactions((await giftsApi.transactions({ page: 1, limit: 30 })).items || []);
      Alert.alert("Bonus claimed", result.message || `Added ${result.claimedAmount} coins.`);
    } catch (error: any) { Alert.alert("Daily bonus", error?.response?.data?.message || "Could not claim the bonus."); }
    finally { setClaiming(false); }
  };

  const openDetail = async (gift: GiftRecord) => {
    setSelected(gift);
    setPersonalNote("");
    if (!contacts.length) {
      void contactsStore.fetchContacts({ refresh: false }).then((list) => {
        if (Array.isArray(list)) setContacts(list);
      }).catch(() => {});
    }
    try { setSelected(await giftsApi.detail(gift.slug || giftKey(gift))); }
    catch { /* retain the already fetched catalog record */ }
  };

  const executeSendGift = async () => {
    if (!selected || !selectedRecipientId || sendingGift || sendingGiftRef.current) return;
    const balance = wallet?.balance ?? null;
    if (balance === null) {
      Alert.alert("Wallet", "Wait for your wallet balance to load.");
      return;
    }
    if (selected.coinPrice > balance) {
      Alert.alert("Insufficient coins", `This gift costs ${selected.coinPrice} coins, and your balance is ${balance}.`);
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
      const result = await giftsApi.send({
        recipientId: selectedRecipientId,
        giftId: selected.id || selected._id || selected.slug,
        giftSlug: selected.slug,
        personalMessage: personalNote.trim(),
        chatType: "direct",
        idempotencyKey: key,
      });
      pendingSendKeyRef.current = null;
      setWallet(await giftsApi.wallet());
      if (result.transaction) {
        setTransactions((prev) => [result.transaction, ...prev]);
      }
      const targetUser = contacts.find((c) => c.id === selectedRecipientId);
      Alert.alert("Gift sent", `Sent ${selected.name} to ${targetUser?.fullName || "your contact"}!`);
      setSelected(null);
      setPersonalNote("");
    } catch (error: any) {
      Alert.alert("Send gift", error?.response?.data?.message || "Could not send this gift.");
    } finally {
      sendingGiftRef.current = false;
      setSendingGift(false);
    }
  };

  const confirmStoreGiftSend = () => {
    if (!selected || sendingGift) return;
    if (!selectedRecipientId) {
      Alert.alert("Select recipient", "Choose a contact to send this gift to.");
      return;
    }
    const balance = wallet?.balance ?? 0;
    if (selected.coinPrice > balance) {
      Alert.alert("Insufficient coins", `This gift costs ${selected.coinPrice} coins. Your balance is ${balance}.`);
      return;
    }
    const targetUser = contacts.find((c) => c.id === selectedRecipientId);
    Alert.alert(
      "Confirm purchase",
      `Send ${selected.name} to ${targetUser?.fullName || "this contact"} for ${selected.coinPrice} Coins? Remaining balance: ${balance - selected.coinPrice} Coins.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Confirm & Send", onPress: () => void executeSendGift() },
      ],
    );
  };

  const renderGift = (gift: GiftRecord) => {
    const favorite = favorites.some((g) => giftKey(g) === giftKey(gift)) || Boolean(gift.isFavorited);
    const tag = gift.isLimitedEdition ? "Limited" : gift.isNewArrival ? "New" : gift.isAnimated ? "Animated" : "";
    return <View key={giftKey(gift)} style={s.giftCard}>
      <Pressable onPress={() => void openDetail(gift)} style={s.giftOpen} accessibilityRole="button" accessibilityLabel={`${gift.name}, ${gift.coinPrice} coins`}>
        {gift.image ? <Image source={{ uri: imageUrl(gift.image) }} style={s.giftImage} contentFit="contain" /> : <SairaText style={s.giftEmoji}>{gift.icon || "🎁"}</SairaText>}
        <SairaText style={s.giftName} numberOfLines={1}>{gift.name}</SairaText>
        <SairaText style={s.price}>◉ {gift.coinPrice}</SairaText>
        {!!tag && <SairaText style={s.giftTag}>{tag}</SairaText>}
      </Pressable>
      <Pressable onPress={() => void toggleFavorite(gift)} style={s.favorite} accessibilityRole="button" accessibilityLabel={favorite ? "Remove favorite" : "Add favorite"}>
        <Ionicons name={favorite ? "heart" : "heart-outline"} color={favorite ? p.danger : p.muted} size={19} />
      </Pressable>
    </View>;
  };

  const tabs: {key: Tab; title: string}[] = [
    {key:"store", title:"Store"}, {key:"wallet", title:"Wallet"}, {key:"sent", title:"Sent"}, {key:"received", title:"Received"}, {key:"favorites", title:"Saved"},
  ];

  return <Screen>
    <View style={s.header}>
      <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back" style={s.iconButton}><Ionicons name="arrow-back" size={21} color={p.text} /></Pressable>
      <View style={{flex:1}}><SairaText style={s.title}>{tab === "wallet" ? "Wallets" : "Gift Store"}</SairaText><SairaText style={s.subtitle}>{tab === "wallet" ? "Balance, daily bonus and transactions" : "Gifts, coins and your collection"}</SairaText></View>
      <Pressable onPress={() => changeTab("wallet")} style={s.balanceButton} accessibilityRole="button" accessibilityLabel={`Wallet balance ${wallet?.balance ?? "loading"}`}><SairaText style={s.balance}>◉ {wallet?.balance ?? "—"}</SairaText></Pressable>
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabRow}>
      {tabs.map((item) => <Pressable key={item.key} onPress={() => changeTab(item.key)} style={[s.tab, tab === item.key && s.activeTab]}><SairaText style={[s.tabText, tab === item.key && s.activeTabText]}>{item.title}</SairaText></Pressable>)}
    </ScrollView>
    <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={p.primary} colors={[p.primary]} />} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" onScroll={({nativeEvent}) => { const {contentOffset, contentSize, layoutMeasurement} = nativeEvent; if (tab === "store" && contentOffset.y + layoutMeasurement.height > contentSize.height - 320) void loadMore(); }} scrollEventThrottle={300}>
      {!!loadError && <View style={s.errorCard}>
        <SairaText style={s.errorText}>{loadError}</SairaText>
        <Pressable onPress={() => void refresh()} style={s.retryBtn}><SairaText style={s.retryBtnText}>Retry</SairaText></Pressable>
      </View>}
      {tab === "store" && <>
        <View style={s.searchBox}><Ionicons name="search" size={18} color={p.muted}/><SairaTextInput value={search} onChangeText={setSearch} placeholder="Search gifts" placeholderTextColor={p.muted} style={s.searchInput} returnKeyType="search" /></View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.sortRow}>
          {[{key:"default",label:"Recommended"},{key:"trending",label:"Trending"},{key:"popular",label:"Popular"},{key:"cheapest",label:"Lowest price"},{key:"expensive",label:"Highest price"},{key:"newest",label:"Newest"}].map((choice) => <Pressable key={choice.key} onPress={() => setSortBy(choice.key)} style={[s.sortChip,sortBy===choice.key&&s.sortChipActive]}><SairaText style={[s.sortText,sortBy===choice.key&&s.sortTextActive]}>{choice.label}</SairaText></Pressable>)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.categoryRow}>
          <CategoryChip label="All" selected={!selectedCategory} onPress={() => setSelectedCategory("")} style={s} />
          {categories.map((item) => <CategoryChip key={item.id} label={`${item.name}${item.itemCount ?? item.count ? ` · ${item.itemCount ?? item.count}` : ""}`} selected={selectedCategory === item.id} onPress={() => setSelectedCategory(item.id)} style={s}/>) }
        </ScrollView>
        {!search && !selectedCategory && Object.entries(featured).filter(([, gifts]) => gifts?.length).map(([name, gifts]) => <View key={name}>
          <SairaText style={s.sectionTitle}>{name.replace(/([A-Z])/g," $1")}</SairaText><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.featuredRow}>{gifts.slice(0,8).map(renderGift)}</ScrollView>
        </View>)}
        <SairaText style={s.sectionTitle}>All gifts</SairaText>
        <View style={s.grid}>{visibleCatalog.map(renderGift)}</View>
        {loading && <ActivityIndicator color={p.primary} style={{marginVertical:16}}/>}
        {!loading && visibleCatalog.length === 0 && <Empty label="No gifts found" text="Try another search or category." style={s}/>}
        {hasMore && <Pressable onPress={() => void loadMore()} style={s.loadMore}><SairaText style={s.loadMoreText}>Load more gifts</SairaText></Pressable>}
      </>}
      {tab === "wallet" && <>
        <View style={s.walletCard}>
          <SairaText style={s.walletLabel}>AVAILABLE BALANCE ({wallet?.currency || "COINS"})</SairaText>
          <SairaText style={s.walletAmount}>◉ {wallet ? (wallet.availableBalance ?? wallet.balance).toLocaleString() : "—"}</SairaText>
          <View style={s.walletStats}>
            <SairaText style={s.stat}>Credits {wallet?.totalCredits ?? wallet?.totalReceived ?? 0}</SairaText>
            <SairaText style={s.stat}>Debits {wallet?.totalDebits ?? wallet?.totalSpent ?? 0}</SairaText>
            <SairaText style={s.stat}>Gift Credits {wallet?.totalReceived ?? 0}</SairaText>
          </View>
        </View>
        <View style={s.bonusCard}><View style={{flex:1}}><SairaText style={s.cardTitle}>Daily bonus</SairaText><SairaText style={s.subtitle}>{wallet?.canClaimDailyBonus ? "Your daily coins are ready to claim." : wallet?.nextClaimAvailableAt ? `Available ${new Date(wallet.nextClaimAvailableAt).toLocaleString()}` : "Not available yet."}</SairaText></View><Pressable disabled={!wallet?.canClaimDailyBonus || claiming} onPress={() => void claim()} style={[s.claimButton, (!wallet?.canClaimDailyBonus || claiming) && {opacity:.55}]}>{claiming ? <ActivityIndicator color={p.onPrimary}/> : <SairaText style={s.claimText}>Claim</SairaText>}</Pressable></View>
        <View style={s.rechargeCard}>
          <Ionicons name="information-circle-outline" size={18} color={p.muted} />
          <View style={{flex:1}}>
            <SairaText style={s.listTitle}>Paid coin recharge unavailable</SairaText>
            <SairaText style={s.subtitle}>External payment orders are not integrated yet. Earn Coins from daily bonuses, received gifts, and admin credits.</SairaText>
          </View>
        </View>
        <SairaText style={s.sectionTitle}>Transactions</SairaText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.sortRow}>
          {([
            {key:"all",label:"All"},
            {key:"credits",label:"Credits"},
            {key:"debits",label:"Debits"},
            {key:"gift_sent",label:"Purchases"},
            {key:"bonus",label:"Bonuses"},
            {key:"refund",label:"Refunds"},
          ] as {key:TxFilter;label:string}[]).map((choice) => (
            <Pressable
              key={choice.key}
              onPress={() => {
                setTxFilter(choice.key);
                void loadTab("wallet", choice.key).catch((e:any)=>setLoadError(e?.response?.data?.message || "Could not filter transactions."));
              }}
              style={[s.sortChip, txFilter === choice.key && s.sortChipActive]}
            >
              <SairaText style={[s.sortText, txFilter === choice.key && s.sortTextActive]}>{choice.label}</SairaText>
            </Pressable>
          ))}
        </ScrollView>
        {transactions.map((tx) => <TransactionRow key={tx.id} tx={tx} onPress={() => setSelectedTx(tx)} style={s}/>)}
        {!transactions.length && !loading && <Empty label="No transactions yet" text="Wallet activity will appear here." style={s}/>}
        {historyHasMore && <Pressable onPress={() => void loadMoreHistory()} style={s.loadMore}><SairaText style={s.loadMoreText}>Load more transactions</SairaText></Pressable>}
      </>}
      {(tab === "sent" || tab === "received") && <>
        <SairaText style={s.sectionTitle}>{tab === "sent" ? "Gifts you sent" : "Gifts you received"}</SairaText>
        {items.map((item) => <HistoryRow key={item.id} item={item} kind={tab} style={s}/>)}
        {!items.length && !loading && <Empty label={tab === "sent" ? "No gifts sent" : "No gifts received"} text="Your gift history will appear here." style={s}/>}
        {historyHasMore && <Pressable onPress={() => void loadMoreHistory()} style={s.loadMore}><SairaText style={s.loadMoreText}>Load more gifts</SairaText></Pressable>}
      </>}
      {tab === "favorites" && <>
        <SairaText style={s.sectionTitle}>Favorite gifts</SairaText><View style={s.grid}>{favorites.map(renderGift)}</View>
        {!favorites.length && <Empty label="No saved gifts" text="Tap a heart on any gift to save it here." style={s}/>}
      </>}
      <Pressable onPress={() => void refresh()} style={s.refreshButton} accessibilityRole="button"><Ionicons name="refresh" size={16} color={p.primary}/><SairaText style={s.refreshText}>{refreshing ? "Refreshing…" : "Refresh"}</SairaText></Pressable>
    </ScrollView>
    {selected && <View style={s.detailOverlay}><Pressable style={StyleSheet.absoluteFill} onPress={() => !sendingGift && setSelected(null)}/><ScrollView contentContainerStyle={s.detailScroll}><View style={s.detailCard}>
      <Pressable onPress={() => !sendingGift && setSelected(null)} style={s.detailClose}><Ionicons name="close" size={20} color={p.text}/></Pressable>
      {selected.image ? <Image source={{uri:imageUrl(selected.image)}} style={s.detailImage} contentFit="contain"/> : <SairaText style={s.detailEmoji}>{selected.icon || "🎁"}</SairaText>}
      <SairaText style={s.detailTitle}>{selected.name}</SairaText><SairaText style={s.detailMeta}>{selected.category || ""}{selected.rarity ? ` · ${selected.rarity}` : ""} · ◉ {selected.coinPrice}</SairaText>
      {typeof selected.isActive === "boolean" && <SairaText style={[s.detailDescription,{color:selected.isActive?colors.success:p.danger}]}>{selected.isActive ? "Available" : "Unavailable"}</SairaText>}
      <SairaText style={s.detailDescription}>{selected.description || ""}</SairaText>
      <View style={s.recipientSection}>
        <SairaText style={s.recipientLabel}>Send to contact</SairaText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.recipientRow}>
          {contacts.map((c) => {
            const active = selectedRecipientId === c.id;
            return (
              <Pressable key={c.id} onPress={() => setSelectedRecipientId(c.id)} style={[s.recipientChip, active && s.recipientChipActive]}>
                <SairaText style={[s.recipientChipText, active && s.recipientChipTextActive]} numberOfLines={1}>{c.fullName || c.username}</SairaText>
              </Pressable>
            );
          })}
          {!contacts.length && <SairaText style={s.subtitle}>No contacts found yet.</SairaText>}
        </ScrollView>
        <SairaTextInput
          value={personalNote}
          onChangeText={setPersonalNote}
          placeholder="Add a personal greeting (optional)"
          placeholderTextColor={p.muted}
          maxLength={160}
          style={s.noteInput}
        />
      </View>
      {wallet && selected.coinPrice > wallet.balance ? (
        <View style={s.insufficientRow}>
          <SairaText style={s.insufficientText}>Need {selected.coinPrice - wallet.balance} more Coins.</SairaText>
          {wallet.canClaimDailyBonus ? (
            <Pressable onPress={() => void claim()} disabled={claiming} style={s.inlineClaimBtn}>
              <SairaText style={s.inlineClaimText}>{claiming ? "Claiming..." : "Claim +100 Bonus"}</SairaText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <Pressable onPress={() => void toggleFavorite(selected)} style={s.detailFavorite}><Ionicons name={selected.isFavorited ? "heart" : "heart-outline"} size={18} color={p.primary}/><SairaText style={s.detailFavoriteText}>{selected.isFavorited ? "Remove from favorites" : "Add to favorites"}</SairaText></Pressable>
      <Pressable
        onPress={confirmStoreGiftSend}
        disabled={sendingGift || (wallet !== null && selected.coinPrice > wallet.balance)}
        style={[s.detailSend, (sendingGift || (wallet !== null && selected.coinPrice > wallet.balance)) && {opacity:.55}]}
      >
        {sendingGift ? <ActivityIndicator color={p.onPrimary} /> : <SairaText style={s.detailSendText}>{!selectedRecipientId ? "Select a contact to send" : `Send gift · ◉ ${selected.coinPrice}`}</SairaText>}
      </Pressable>
    </View></ScrollView></View>}
    <Modal visible={Boolean(selectedTx)} transparent animationType="fade" onRequestClose={() => setSelectedTx(null)}>
      <View style={s.detailOverlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setSelectedTx(null)} />
        {selectedTx && (
          <View style={s.detailCard}>
            <Pressable onPress={() => setSelectedTx(null)} style={s.detailClose}><Ionicons name="close" size={20} color={p.text}/></Pressable>
            <SairaText style={s.detailTitle}>{selectedTx.giftName || selectedTx.type.replace(/_/g, " ")}</SairaText>
            <SairaText style={s.subtitle}>{selectedTx.reference || selectedTx.id}</SairaText>
            <View style={s.txMetaList}>
              <View style={s.txMetaRow}><SairaText style={s.subtitle}>Status</SairaText><SairaText style={s.listTitle}>{selectedTx.status || "completed"}</SairaText></View>
              <View style={s.txMetaRow}><SairaText style={s.subtitle}>Amount</SairaText><SairaText style={s.listTitle}>{selectedTx.amount} Coins</SairaText></View>
              <View style={s.txMetaRow}><SairaText style={s.subtitle}>Balance after</SairaText><SairaText style={s.listTitle}>{selectedTx.balanceAfter} Coins</SairaText></View>
              <View style={s.txMetaRow}><SairaText style={s.subtitle}>Date</SairaText><SairaText style={s.listTitle}>{selectedTx.createdAt ? new Date(selectedTx.createdAt).toLocaleString() : "—"}</SairaText></View>
              {selectedTx.sender?.fullName ? <View style={s.txMetaRow}><SairaText style={s.subtitle}>Sender</SairaText><SairaText style={s.listTitle}>{selectedTx.sender.fullName}</SairaText></View> : null}
              {selectedTx.recipient?.fullName ? <View style={s.txMetaRow}><SairaText style={s.subtitle}>Recipient</SairaText><SairaText style={s.listTitle}>{selectedTx.recipient.fullName}</SairaText></View> : null}
              {typeof selectedTx.metadata?.reason === "string" && selectedTx.metadata.reason ? <View style={s.txMetaRow}><SairaText style={s.subtitle}>Note</SairaText><SairaText style={s.listTitle}>{selectedTx.metadata.reason}</SairaText></View> : null}
            </View>
            <Pressable onPress={() => setSelectedTx(null)} style={s.detailSend}><SairaText style={s.detailSendText}>Close</SairaText></Pressable>
          </View>
        )}
      </View>
    </Modal>
  </Screen>;
}

function CategoryChip({label,selected,onPress,style}:any){return <Pressable onPress={onPress} style={[style.categoryChip,selected&&style.categoryChipActive]}><SairaText style={[style.categoryText,selected&&style.categoryTextActive]}>{label}</SairaText></Pressable>;}
function Empty({label,text,style}:any){return <View style={style.empty}><Ionicons name="gift-outline" size={28} color={style.palette.muted}/><SairaText style={style.cardTitle}>{label}</SairaText><SairaText style={style.subtitle}>{text}</SairaText></View>;}
function TransactionRow({tx,onPress,style}:any){const plus=["bonus","admin_credit","gift_received","refund"].includes(tx.type);const details=[tx.status,tx.reference,tx.createdAt?new Date(tx.createdAt).toLocaleDateString():""].filter(Boolean).join(" · ");return <Pressable onPress={onPress} style={style.listRow} accessibilityRole="button"><View style={style.listIcon}><Ionicons name={plus?"arrow-down":"arrow-up"} size={17} color={plus?style.colors.success:style.palette.primary}/></View><View style={{flex:1}}><SairaText style={style.listTitle}>{tx.giftName || tx.type.replace(/_/g," ")}</SairaText><SairaText style={style.subtitle}>{details}{Number.isFinite(tx.balanceAfter)?` · Bal ${tx.balanceAfter}`:""}</SairaText></View><SairaText style={[style.txAmount,{color:plus?style.colors.success:style.palette.text}]}>{plus?"+":"−"}{tx.amount}</SairaText></Pressable>;}
function HistoryRow({item,kind,style}:any){const gift=item.gift || ({} as GiftRecord);return <View style={style.listRow}>{gift.image?<Image source={{uri:imageUrl(gift.image)}} style={style.historyImage} contentFit="contain"/>:<SairaText style={style.historyEmoji}>{gift.icon||"🎁"}</SairaText>}<View style={{flex:1}}><SairaText style={style.listTitle}>{gift.name||"Gift"}</SairaText><SairaText style={style.subtitle}>{kind==="sent"?`To ${item.recipient?.fullName||"group"}`:`From ${item.sender?.fullName||"someone"}`}{item.createdAt?` · ${new Date(item.createdAt).toLocaleDateString()}`:""}</SairaText>{item.personalMessage?<SairaText style={style.subtitle} numberOfLines={1}>{item.personalMessage}</SairaText>:null}</View><SairaText style={style.txAmount}>◉ {gift.coinPrice??"—"}</SairaText></View>;}

function makeStyles(p:UiPalette, colors:AppColors){return StyleSheet.create({header:{flexDirection:"row",alignItems:"center",gap:12,paddingHorizontal:space.screen,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.line},iconButton:{width:38,height:38,borderRadius:RADIUS.global,backgroundColor:p.surface,alignItems:"center",justifyContent:"center"},title:{fontFamily:fonts.bold,fontSize:20,lineHeight:26,color:p.text},subtitle:{fontSize:12,lineHeight:17,color:p.muted},balanceButton:{paddingHorizontal:11,paddingVertical:8,borderRadius:RADIUS.global,backgroundColor:p.surface},balance:{fontFamily:fonts.bold,color:p.primary,fontSize:13},tabRow:{gap:7,paddingHorizontal:space.screen,paddingVertical:10},tab:{paddingHorizontal:13,paddingVertical:8,borderRadius:RADIUS.global,backgroundColor:p.surface},activeTab:{backgroundColor:p.primary},tabText:{fontSize:12,color:p.text2},activeTabText:{color:p.onPrimary,fontFamily:fonts.semiBold},content:{paddingHorizontal:space.screen,paddingBottom:32},errorCard:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10,padding:12,marginTop:8,borderRadius:RADIUS.global,borderWidth:1,borderColor:p.danger,backgroundColor:alpha(p.danger,0.1)},errorText:{flex:1,fontSize:12,color:p.danger},retryBtn:{paddingHorizontal:10,paddingVertical:6,borderRadius:RADIUS.global,backgroundColor:p.danger},retryBtnText:{fontSize:11,fontFamily:fonts.semiBold,color:p.onPrimary},searchBox:{flexDirection:"row",alignItems:"center",gap:8,borderRadius:RADIUS.global,paddingHorizontal:12,backgroundColor:p.surface,marginBottom:12},searchInput:{flex:1,color:p.text,fontSize:14,paddingVertical:11},sortRow:{gap:7,paddingBottom:10},sortChip:{paddingHorizontal:10,paddingVertical:6,borderRadius:RADIUS.global,backgroundColor:p.surface},sortChipActive:{backgroundColor:p.primary},sortText:{fontSize:11,color:p.text2},sortTextActive:{color:p.onPrimary},categoryRow:{gap:8,paddingBottom:14},categoryChip:{paddingHorizontal:12,paddingVertical:7,borderRadius:RADIUS.global,borderWidth:1,borderColor:p.line},categoryChipActive:{backgroundColor:p.primary,borderColor:p.primary},categoryText:{fontSize:12,color:p.text2},categoryTextActive:{color:p.onPrimary},sectionTitle:{fontFamily:fonts.bold,fontSize:17,color:p.text,marginTop:12,marginBottom:10,textTransform:"capitalize"},featuredRow:{gap:9,paddingBottom:4},grid:{flexDirection:"row",flexWrap:"wrap",gap:9},giftCard:{width:"30%",minHeight:132,borderRadius:RADIUS.global,borderWidth:1,borderColor:p.line,backgroundColor:p.card,padding:8,alignItems:"center",position:"relative"},giftOpen:{alignItems:"center",width:"100%"},giftImage:{width:64,height:64},giftEmoji:{fontSize:38,height:64,textAlignVertical:"center"},giftName:{fontSize:12,color:p.text,fontFamily:fonts.semiBold,textAlign:"center",width:"100%"},price:{fontSize:11,color:p.primary,fontFamily:fonts.bold,marginTop:3},giftTag:{fontSize:9,color:p.muted,marginTop:2},favorite:{position:"absolute",right:5,top:5,padding:3,backgroundColor:p.card,borderRadius:RADIUS.global},walletCard:{backgroundColor:p.primary,borderRadius:RADIUS.global,padding:20,marginTop:10},walletLabel:{fontSize:11,color:p.onPrimary,letterSpacing:1},walletAmount:{fontFamily:fonts.bold,fontSize:32,color:p.onPrimary,marginVertical:8},walletStats:{flexDirection:"row",justifyContent:"space-between",gap:8,flexWrap:"wrap"},stat:{fontSize:12,color:p.onPrimary},bonusCard:{flexDirection:"row",alignItems:"center",gap:10,padding:15,marginTop:13,borderWidth:1,borderColor:p.line,borderRadius:RADIUS.global,backgroundColor:p.card},rechargeCard:{flexDirection:"row",alignItems:"flex-start",gap:10,padding:13,marginTop:10,borderWidth:1,borderColor:p.line,borderRadius:RADIUS.global,backgroundColor:p.surface},cardTitle:{fontFamily:fonts.semiBold,fontSize:14,color:p.text,marginTop:4},claimButton:{paddingHorizontal:14,paddingVertical:9,backgroundColor:p.primary,borderRadius:RADIUS.global},claimText:{fontFamily:fonts.semiBold,fontSize:12,color:p.onPrimary},listRow:{flexDirection:"row",alignItems:"center",gap:11,paddingVertical:11,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.line},listIcon:{width:36,height:36,borderRadius: RADIUS.full,backgroundColor:p.surface,alignItems:"center",justifyContent:"center"},listTitle:{fontFamily:fonts.semiBold,fontSize:13,color:p.text},txAmount:{fontFamily:fonts.bold,fontSize:13,color:p.text},historyImage:{width:42,height:42},historyEmoji:{fontSize:29,width:42,textAlign:"center"},empty:{alignItems:"center",paddingVertical:32,gap:5},loadMore:{alignItems:"center",paddingVertical:14},loadMoreText:{fontFamily:fonts.semiBold,color:p.primary},refreshButton:{alignSelf:"center",flexDirection:"row",alignItems:"center",gap:6,padding:12,marginTop:12},refreshText:{fontSize:12,color:p.primary},detailOverlay:{...StyleSheet.absoluteFill,justifyContent:"center",padding:20,backgroundColor:alpha(p.text,0.55)},detailScroll:{flexGrow:1,justifyContent:"center"},detailCard:{backgroundColor:p.card,borderRadius:RADIUS.global,padding:20,alignItems:"center",borderWidth:1,borderColor:p.line,width:"100%"},detailClose:{alignSelf:"flex-end",padding:4},detailImage:{width:120,height:120},detailEmoji:{fontSize:80},detailTitle:{fontFamily:fonts.bold,fontSize:20,color:p.text,textAlign:"center",marginTop:8},detailMeta:{fontFamily:fonts.semiBold,fontSize:13,color:p.primary,marginTop:4},detailDescription:{fontSize:13,lineHeight:19,color:p.text2,textAlign:"center",marginTop:8},recipientSection:{width:"100%",marginTop:14,gap:8},recipientLabel:{fontFamily:fonts.semiBold,fontSize:12,color:p.text},recipientRow:{gap:7},recipientChip:{paddingHorizontal:12,paddingVertical:7,borderRadius:RADIUS.global,borderWidth:1,borderColor:p.line,backgroundColor:p.surface,maxWidth:160},recipientChipActive:{borderColor:p.primary,backgroundColor:p.primary},recipientChipText:{fontSize:12,color:p.text},recipientChipTextActive:{color:p.onPrimary,fontFamily:fonts.semiBold},noteInput:{height:40,borderWidth:1,borderColor:p.line,borderRadius:RADIUS.global,paddingHorizontal:10,color:p.text,fontSize:12,backgroundColor:p.surface},insufficientRow:{width:"100%",flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginTop:10,gap:8},insufficientText:{fontSize:12,color:p.danger,fontFamily:fonts.medium},inlineClaimBtn:{paddingHorizontal:10,paddingVertical:5,borderRadius:RADIUS.global,backgroundColor:colors.warning},inlineClaimText:{fontSize:11,fontFamily:fonts.semiBold,color:p.onPrimary},detailFavorite:{flexDirection:"row",alignItems:"center",gap:8,marginTop:12,padding:8},detailFavoriteText:{fontSize:13,color:p.primary},detailSend:{width:"100%",alignItems:"center",padding:12,backgroundColor:p.primary,borderRadius:RADIUS.global,marginTop:6},detailSendText:{fontFamily:fonts.semiBold,color:p.onPrimary,fontSize:13},txMetaList:{width:"100%",marginTop:14,marginBottom:12,gap:8,borderTopWidth:StyleSheet.hairlineWidth,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:p.line,paddingVertical:12},txMetaRow:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:12}});}
