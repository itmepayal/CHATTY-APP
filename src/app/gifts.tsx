import { RADIUS } from "../theme/radius";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { Screen, fonts, space, usePalette } from "../components/ui";
import { SairaText, SairaTextInput } from "../components/ui/SairaText";
import { giftsApi, GiftHistoryItem, GiftRecord, GiftTransaction } from "../lib/api/gifts.api";
import { BASE_URL } from "../lib/api/client";
import { notificationSocket } from "../lib/realtime/notificationSocket";

type Tab = "store" | "wallet" | "sent" | "received" | "favorites";
const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");
const imageUrl = (value?: string) => !value ? undefined : /^https?:\/\//i.test(value) ? value : `${ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;
const giftKey = (gift: GiftRecord) => String(gift.id || gift._id || gift.slug);

export default function GiftsScreen() {
  const router = useRouter();
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const [tab, setTab] = useState<Tab>("store");
  const [catalog, setCatalog] = useState<GiftRecord[]>([]);
  const [categories, setCategories] = useState<{id:string;name:string;count?:number;itemCount?:number}[]>([]);
  const [featured, setFeatured] = useState<Record<string, GiftRecord[]>>({});
  const [wallet, setWallet] = useState<Awaited<ReturnType<typeof giftsApi.wallet>> | null>(null);
  const [transactions, setTransactions] = useState<GiftTransaction[]>([]);
  const [items, setItems] = useState<GiftHistoryItem[]>([]);
  const [favorites, setFavorites] = useState<GiftRecord[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [sortBy, setSortBy] = useState("default");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<GiftRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [claiming, setClaiming] = useState(false);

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
    try {
      const [cat, highlights, pageData, walletData, favs] = await Promise.all([
        giftsApi.categories(), giftsApi.featured(), giftsApi.catalog({ page: 1, limit: 30 }), giftsApi.wallet(), giftsApi.favorites(),
      ]);
      setCategories(cat || []); setFeatured(highlights || {}); setWallet(walletData); setFavorites(favs || []);
      if (requestId === catalogRequestId.current) { setCatalog(pageData.items || pageData.gifts || []); setPage(pageData.pagination?.page || 1); setHasMore(Boolean(pageData.pagination?.hasMore)); }
    } catch (error: any) {
      if (requestId === catalogRequestId.current) Alert.alert("Gift Store", error?.response?.data?.message || "Could not load the gift store. Try again.");
    } finally { if (requestId === catalogRequestId.current) setLoading(false); }
  }, []);

  const loadTab = useCallback(async (nextTab: Tab) => {
    if (nextTab === "wallet") {
      const [w, tx] = await Promise.all([giftsApi.wallet(), giftsApi.transactions({ page: 1, limit: 30 })]);
      setWallet(w); setTransactions(tx.items || []); setHistoryPage(tx.pagination?.page || 1); setHistoryHasMore(Boolean(tx.pagination?.hasMore));
    } else if (nextTab === "sent") {
      const data = await giftsApi.sent({ page: 1, limit: 30 }); setItems(data.items || []); setHistoryPage(data.pagination?.page || 1); setHistoryHasMore(Boolean(data.pagination?.hasMore));
    } else if (nextTab === "received") {
      const data = await giftsApi.received({ page: 1, limit: 30 }); setItems(data.items || []); setHistoryPage(data.pagination?.page || 1); setHistoryHasMore(Boolean(data.pagination?.hasMore));
    }
    else if (nextTab === "favorites") setFavorites(await giftsApi.favorites());
  }, []);

  useFocusEffect(useCallback(() => { void loadBase(); }, [loadBase]));

  useFocusEffect(useCallback(() => notificationSocket.subscribe({
      onGiftWalletUpdated: (payload) => setWallet((previous) => previous ? { ...previous, ...payload } : previous),
      onGiftReceived: () => {
        void giftsApi.wallet().then(setWallet).catch(() => {});
        if (tab === "received") void loadTab("received").catch(() => {});
      },
    }), [loadTab, tab]));

  const changeTab = (next: Tab) => {
    setTab(next);
    void loadTab(next).catch((error: any) => Alert.alert("Gifts", error?.response?.data?.message || "Could not load this section."));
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
        const data = await giftsApi.transactions({ page: next, limit: 30 });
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
    try { setSelected(await giftsApi.detail(gift.slug || giftKey(gift))); }
    catch { /* retain the already fetched catalog record */ }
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
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Go back" style={s.iconButton}><Ionicons name="arrow-back" size={21} color={p.text} /></Pressable>
      <View style={{flex:1}}><SairaText style={s.title}>Gift Store</SairaText><SairaText style={s.subtitle}>Gifts, coins and your collection</SairaText></View>
      <Pressable onPress={() => changeTab("wallet")} style={s.balanceButton} accessibilityRole="button" accessibilityLabel={`Wallet balance ${wallet?.balance ?? "loading"}`}><SairaText style={s.balance}>◉ {wallet?.balance ?? "—"}</SairaText></Pressable>
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabRow}>
      {tabs.map((item) => <Pressable key={item.key} onPress={() => changeTab(item.key)} style={[s.tab, tab === item.key && s.activeTab]}><SairaText style={[s.tabText, tab === item.key && s.activeTabText]}>{item.title}</SairaText></Pressable>)}
    </ScrollView>
    <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={p.primary} colors={[p.primary]} />} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" onScroll={({nativeEvent}) => { const {contentOffset, contentSize, layoutMeasurement} = nativeEvent; if (tab === "store" && contentOffset.y + layoutMeasurement.height > contentSize.height - 320) void loadMore(); }} scrollEventThrottle={300}>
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
        <View style={s.walletCard}><SairaText style={s.walletLabel}>AVAILABLE COINS</SairaText><SairaText style={s.walletAmount}>◉ {wallet?.balance ?? "—"}</SairaText><View style={s.walletStats}><SairaText style={s.stat}>Spent {wallet?.totalSpent ?? 0}</SairaText><SairaText style={s.stat}>Received {wallet?.totalReceived ?? 0}</SairaText></View></View>
        <View style={s.bonusCard}><View style={{flex:1}}><SairaText style={s.cardTitle}>Daily bonus</SairaText><SairaText style={s.subtitle}>{wallet?.canClaimDailyBonus ? "Your daily coins are ready to claim." : wallet?.nextClaimAvailableAt ? `Available ${new Date(wallet.nextClaimAvailableAt).toLocaleString()}` : "Not available yet."}</SairaText></View><Pressable disabled={!wallet?.canClaimDailyBonus || claiming} onPress={() => void claim()} style={[s.claimButton, (!wallet?.canClaimDailyBonus || claiming) && {opacity:.55}]}>{claiming ? <ActivityIndicator color={p.onPrimary}/> : <SairaText style={s.claimText}>Claim</SairaText>}</Pressable></View>
        <SairaText style={s.sectionTitle}>Transactions</SairaText>
        {transactions.map((tx) => <TransactionRow key={tx.id} tx={tx} style={s}/>)}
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
    {selected && <View style={s.detailOverlay}><Pressable style={StyleSheet.absoluteFill} onPress={() => setSelected(null)}/><View style={s.detailCard}>
      <Pressable onPress={() => setSelected(null)} style={s.detailClose}><Ionicons name="close" size={20} color={p.text}/></Pressable>
      {selected.image ? <Image source={{uri:imageUrl(selected.image)}} style={s.detailImage} contentFit="contain"/> : <SairaText style={s.detailEmoji}>{selected.icon || "🎁"}</SairaText>}
      <SairaText style={s.detailTitle}>{selected.name}</SairaText><SairaText style={s.detailMeta}>{selected.category || ""}{selected.rarity ? ` · ${selected.rarity}` : ""} · ◉ {selected.coinPrice}</SairaText>
      {typeof selected.isActive === "boolean" && <SairaText style={[s.detailDescription,{color:selected.isActive?"#16A34A":p.danger}]}>{selected.isActive ? "Available" : "Unavailable"}</SairaText>}
      <SairaText style={s.detailDescription}>{selected.description || ""}</SairaText>
      <Pressable onPress={() => void toggleFavorite(selected)} style={s.detailFavorite}><Ionicons name={selected.isFavorited ? "heart" : "heart-outline"} size={18} color={p.primary}/><SairaText style={s.detailFavoriteText}>{selected.isFavorited ? "Remove from favorites" : "Add to favorites"}</SairaText></Pressable>
      <Pressable onPress={() => {setSelected(null); router.replace("/chats" as never);}} style={s.detailSend}><SairaText style={s.detailSendText}>Choose a chat to send</SairaText></Pressable>
    </View></View>}
  </Screen>;
}

function CategoryChip({label,selected,onPress,style}:any){return <Pressable onPress={onPress} style={[style.categoryChip,selected&&style.categoryChipActive]}><SairaText style={[style.categoryText,selected&&style.categoryTextActive]}>{label}</SairaText></Pressable>;}
function Empty({label,text,style}:any){return <View style={style.empty}><Ionicons name="gift-outline" size={28} color={style.palette.muted}/><SairaText style={style.cardTitle}>{label}</SairaText><SairaText style={style.subtitle}>{text}</SairaText></View>;}
function TransactionRow({tx,style}:any){const plus=["bonus","admin_credit","gift_received","refund"].includes(tx.type);const details=[tx.metadata?.reason,tx.status,tx.createdAt?new Date(tx.createdAt).toLocaleDateString():""].filter(Boolean).join(" · ");return <View style={style.listRow}><View style={style.listIcon}><Ionicons name={plus?"arrow-down":"arrow-up"} size={17} color={plus?"#16A34A":style.palette.primary}/></View><View style={{flex:1}}><SairaText style={style.listTitle}>{tx.giftName || tx.type.replace(/_/g," ")}</SairaText><SairaText style={style.subtitle}>{details}{Number.isFinite(tx.balanceAfter)?` · Balance ${tx.balanceAfter}`:""}</SairaText></View><SairaText style={[style.txAmount,{color:plus?"#16A34A":style.palette.text}]}>{plus?"+":"−"}{tx.amount}</SairaText></View>;}
function HistoryRow({item,kind,style}:any){const gift=item.gift || ({} as GiftRecord);return <View style={style.listRow}>{gift.image?<Image source={{uri:imageUrl(gift.image)}} style={style.historyImage} contentFit="contain"/>:<SairaText style={style.historyEmoji}>{gift.icon||"🎁"}</SairaText>}<View style={{flex:1}}><SairaText style={style.listTitle}>{gift.name||"Gift"}</SairaText><SairaText style={style.subtitle}>{kind==="sent"?`To ${item.recipient?.fullName||"group"}`:`From ${item.sender?.fullName||"someone"}`}{item.createdAt?` · ${new Date(item.createdAt).toLocaleDateString()}`:""}</SairaText>{item.personalMessage?<SairaText style={style.subtitle} numberOfLines={1}>{item.personalMessage}</SairaText>:null}</View><SairaText style={style.txAmount}>◉ {gift.coinPrice??"—"}</SairaText></View>;}

function makeStyles(p:any){return StyleSheet.create({palette:p,header:{flexDirection:"row",alignItems:"center",gap:12,paddingHorizontal:space.screen,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.line},iconButton:{width:38,height:38,borderRadius:RADIUS.global,backgroundColor:p.surface,alignItems:"center",justifyContent:"center"},title:{fontFamily:fonts.bold,fontSize:20,lineHeight:26,color:p.text},subtitle:{fontSize:12,lineHeight:17,color:p.muted},balanceButton:{paddingHorizontal:11,paddingVertical:8,borderRadius:RADIUS.global,backgroundColor:p.surface},balance:{fontFamily:fonts.bold,color:p.primary,fontSize:13},tabRow:{gap:7,paddingHorizontal:space.screen,paddingVertical:10},tab:{paddingHorizontal:13,paddingVertical:8,borderRadius:RADIUS.global,backgroundColor:p.surface},activeTab:{backgroundColor:p.primary},tabText:{fontSize:12,color:p.text2},activeTabText:{color:p.onPrimary,fontFamily:fonts.semiBold},content:{paddingHorizontal:space.screen,paddingBottom:32},searchBox:{flexDirection:"row",alignItems:"center",gap:8,borderRadius:RADIUS.global,paddingHorizontal:12,backgroundColor:p.surface,marginBottom:12},searchInput:{flex:1,color:p.text,fontSize:14,paddingVertical:11},sortRow:{gap:7,paddingBottom:10},sortChip:{paddingHorizontal:10,paddingVertical:6,borderRadius:RADIUS.global,backgroundColor:p.surface},sortChipActive:{backgroundColor:p.primary},sortText:{fontSize:11,color:p.text2},sortTextActive:{color:p.onPrimary},categoryRow:{gap:8,paddingBottom:14},categoryChip:{paddingHorizontal:12,paddingVertical:7,borderRadius:RADIUS.global,borderWidth:1,borderColor:p.line},categoryChipActive:{backgroundColor:p.primary,borderColor:p.primary},categoryText:{fontSize:12,color:p.text2},categoryTextActive:{color:p.onPrimary},sectionTitle:{fontFamily:fonts.bold,fontSize:17,color:p.text,marginTop:12,marginBottom:10,textTransform:"capitalize"},featuredRow:{gap:9,paddingBottom:4},grid:{flexDirection:"row",flexWrap:"wrap",gap:9},giftCard:{width:"30%",minHeight:132,borderRadius:RADIUS.global,borderWidth:1,borderColor:p.line,backgroundColor:p.card,padding:8,alignItems:"center",position:"relative"},giftOpen:{alignItems:"center",width:"100%"},giftImage:{width:64,height:64},giftEmoji:{fontSize:38,height:64,textAlignVertical:"center"},giftName:{fontSize:12,color:p.text,fontFamily:fonts.semiBold,textAlign:"center",width:"100%"},price:{fontSize:11,color:p.primary,fontFamily:fonts.bold,marginTop:3},giftTag:{fontSize:9,color:p.muted,marginTop:2},favorite:{position:"absolute",right:5,top:5,padding:3,backgroundColor:p.card,borderRadius:RADIUS.global},walletCard:{backgroundColor:p.primary,borderRadius:RADIUS.global,padding:20,marginTop:10},walletLabel:{fontSize:11,color:p.onPrimary,letterSpacing:1},walletAmount:{fontFamily:fonts.bold,fontSize:32,color:p.onPrimary,marginVertical:8},walletStats:{flexDirection:"row",justifyContent:"space-between"},stat:{fontSize:12,color:p.onPrimary},bonusCard:{flexDirection:"row",alignItems:"center",gap:10,padding:15,marginTop:13,borderWidth:1,borderColor:p.line,borderRadius:RADIUS.global,backgroundColor:p.card},cardTitle:{fontFamily:fonts.semiBold,fontSize:14,color:p.text,marginTop:4},claimButton:{paddingHorizontal:14,paddingVertical:9,backgroundColor:p.primary,borderRadius:RADIUS.global},claimText:{fontFamily:fonts.semiBold,fontSize:12,color:p.onPrimary},listRow:{flexDirection:"row",alignItems:"center",gap:11,paddingVertical:11,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.line},listIcon:{width:36,height:36,borderRadius: RADIUS.full,backgroundColor:p.surface,alignItems:"center",justifyContent:"center"},listTitle:{fontFamily:fonts.semiBold,fontSize:13,color:p.text},txAmount:{fontFamily:fonts.bold,fontSize:13,color:p.text},historyImage:{width:42,height:42},historyEmoji:{fontSize:29,width:42,textAlign:"center"},empty:{alignItems:"center",paddingVertical:32,gap:5},loadMore:{alignItems:"center",paddingVertical:14},loadMoreText:{fontFamily:fonts.semiBold,color:p.primary},refreshButton:{alignSelf:"center",flexDirection:"row",alignItems:"center",gap:6,padding:12,marginTop:12},refreshText:{fontSize:12,color:p.primary},detailOverlay:{...StyleSheet.absoluteFill,justifyContent:"center",padding:20,backgroundColor:"rgba(0,0,0,0.45)"},detailCard:{backgroundColor:p.card,borderRadius:RADIUS.global,padding:20,alignItems:"center",borderWidth:1,borderColor:p.line},detailClose:{alignSelf:"flex-end",padding:4},detailImage:{width:150,height:150},detailEmoji:{fontSize:92},detailTitle:{fontFamily:fonts.bold,fontSize:21,color:p.text,textAlign:"center",marginTop:8},detailMeta:{fontFamily:fonts.semiBold,fontSize:13,color:p.primary,marginTop:4},detailDescription:{fontSize:13,lineHeight:19,color:p.text2,textAlign:"center",marginTop:10},detailFavorite:{flexDirection:"row",alignItems:"center",gap:8,marginTop:15,padding:9},detailFavoriteText:{fontSize:13,color:p.primary},detailSend:{width:"100%",alignItems:"center",padding:12,backgroundColor:p.primary,borderRadius:RADIUS.global,marginTop:6},detailSendText:{fontFamily:fonts.semiBold,color:p.onPrimary,fontSize:13}});}
