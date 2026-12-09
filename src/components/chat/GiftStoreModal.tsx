import { RADIUS } from "../../theme/radius";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import { fonts, usePalette } from "../ui";
import { giftsApi, GiftRecord } from "../../lib/api/gifts.api";
import { BASE_URL } from "../../lib/api/client";
import { notificationSocket } from "../../lib/realtime/notificationSocket";

export type GiftData = GiftRecord;
interface Props { visible: boolean; onClose: () => void; recipientId?: string; recipientName?: string; groupId?: string; isGroup?: boolean; onGiftSent?: (gift: GiftData, note?: string, result?: Awaited<ReturnType<typeof giftsApi.send>>) => void; }
const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");
const uri = (value?: string) => !value ? undefined : /^https?:\/\//i.test(value) ? value : `${ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;
const keyFor = (gift: GiftData) => String(gift.id || gift._id || gift.slug);

export default function GiftStoreModal({ visible, onClose, recipientId, recipientName = "Friend", groupId, isGroup = false, onGiftSent }: Props) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const s = useMemo(() => makeStyles(p, insets.top, insets.bottom), [p, insets.top, insets.bottom]);
  const [catalog, setCatalog] = useState<GiftData[]>([]);
  const [categories, setCategories] = useState<{id:string;name:string;count?:number;itemCount?:number}[]>([]);
  const [favorites, setFavorites] = useState<GiftData[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [search, setSearch] = useState("");
  const [selectedGift, setSelectedGift] = useState<GiftData | null>(null);
  const [giftNote, setGiftNote] = useState("");
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [canClaimBonus, setCanClaimBonus] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const sendingRef = useRef(false);
  const pendingIdempotencyKey = useRef<string | null>(null);
  const catalogRequestId = useRef(0);
  const favoriteRequests = useRef(new Set<string>());
  const skipInitialSearchEffect = useRef(true);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    const requestId = ++catalogRequestId.current;
    Promise.all([giftsApi.catalog({page:1,limit:60}), giftsApi.categories(), giftsApi.wallet(), giftsApi.favorites()])
      .then(([result, cats, wallet, favs]) => { if (!alive) return; if (requestId === catalogRequestId.current) { setLoadError(""); setCatalog(result.items || result.gifts || []); setPage(result.pagination?.page || 1); setHasMore(Boolean(result.pagination?.hasMore)); } setCategories(cats || []); setWalletBalance(wallet.balance); setCanClaimBonus(wallet.canClaimDailyBonus); setFavorites(favs || []); })
      .catch((error:any) => { if(alive && requestId === catalogRequestId.current) setLoadError(error?.response?.data?.message || "Could not load the gift store."); })
      .finally(() => { if(alive && requestId === catalogRequestId.current) setLoading(false); });
    const unsubscribe = notificationSocket.subscribe({
      onConnected: () => {
        if (alive) {
          void giftsApi.wallet().then((wallet) => {
            setWalletBalance(wallet.balance);
            setCanClaimBonus(wallet.canClaimDailyBonus);
          }).catch(() => {});
        }
      },
      onGiftWalletUpdated: (payload) => { if (alive && typeof payload.balance === "number") setWalletBalance(payload.balance); },
      onWalletTransactionCreated: (payload) => {
        if (alive && typeof payload?.wallet?.balance === "number") {
          setWalletBalance(payload.wallet.balance);
        }
      },
      onGiftSent: (payload) => {
        if (alive && typeof payload?.wallet?.balance === "number") {
          setWalletBalance(payload.wallet.balance);
        }
      },
      onGiftReceived: () => { if (alive) void giftsApi.wallet().then((wallet) => setWalletBalance(wallet.balance)).catch(() => {}); },
    });
    return () => { alive = false; unsubscribe(); };
  }, [visible]);

  const fetchCatalog = useCallback(async (category = selectedCategory, term = search, nextPage = 1, append = false) => {
    const requestId = ++catalogRequestId.current;
    setLoading(true); setLoadError("");
    try {
      const result = await giftsApi.catalog({ page:nextPage, limit:60, ...(category ? {category} : {}), ...(term.trim()?{search:term.trim()}: {}) });
      const list = result.items || result.gifts || [];
      if (requestId !== catalogRequestId.current) return;
      setCatalog((previous) => append ? [...previous, ...list] : list);
      setPage(result.pagination?.page || nextPage); setHasMore(Boolean(result.pagination?.hasMore));
    } catch (error:any) { if (requestId === catalogRequestId.current) setLoadError(error?.response?.data?.message || "Could not load gifts."); }
    finally { if (requestId === catalogRequestId.current) setLoading(false); }
  }, [selectedCategory, search]);

  useEffect(() => {
    if (!visible) { skipInitialSearchEffect.current = true; return; }
    if (skipInitialSearchEffect.current) { skipInitialSearchEffect.current = false; return; }
    const timer = setTimeout(() => { void fetchCatalog(selectedCategory, search); }, 300);
    return () => clearTimeout(timer);
  }, [visible, search, selectedCategory, fetchCatalog]);

  const claimBonus = async () => {
    if (!canClaimBonus || claiming) return;
    setClaiming(true);
    try { const res = await giftsApi.claimDailyBonus(); setWalletBalance(res.balance); setCanClaimBonus(false); Alert.alert("Bonus claimed", res.message); }
    catch(error:any) {
      Alert.alert("Daily bonus", error?.response?.data?.message || "Could not claim bonus.");
      try { const wallet = await giftsApi.wallet(); setWalletBalance(wallet.balance); setCanClaimBonus(wallet.canClaimDailyBonus); } catch { /* Keep the last server-confirmed wallet state. */ }
    }
    finally { setClaiming(false); }
  };

  const toggleFavorite = async (gift: GiftData) => {
    const key = keyFor(gift);
    if (favoriteRequests.current.has(key)) return;
    favoriteRequests.current.add(key);
    const wasFavorite = favorites.some((item) => keyFor(item) === key) || Boolean(gift.isFavorited);
    const updateFavorite = (value: boolean) => {
      setCatalog((prev) => prev.map((item) => keyFor(item) === key ? {...item,isFavorited:value} : item));
      setFavorites((prev) => value ? (prev.some((item)=>keyFor(item)===key)?prev:[{...gift,isFavorited:true},...prev]) : prev.filter((item)=>keyFor(item)!==key));
      setSelectedGift((prev) => prev && keyFor(prev) === key ? {...prev,isFavorited:value} : prev);
    };
    updateFavorite(!wasFavorite);
    try {
      const result = await giftsApi.toggleFavorite(gift.slug || keyFor(gift));
      const isFavorited = Boolean(result.isFavorited);
      updateFavorite(isFavorited);
    } catch(error:any) { updateFavorite(wasFavorite); Alert.alert("Favorites",error?.response?.data?.message||"Could not update favorites."); }
    finally { favoriteRequests.current.delete(key); }
  };

  const sendGift = async () => {
    if (!selectedGift || sending || sendingRef.current || walletBalance === null) return;
    if (!isGroup && !recipientId) { Alert.alert("Send gift", "This conversation has no valid recipient."); return; }
    if (isGroup && !groupId) { Alert.alert("Send gift", "This group has no valid ID."); return; }
    if (selectedGift.coinPrice > walletBalance) { Alert.alert("Insufficient coins", `This gift costs ${selectedGift.coinPrice} coins. Your wallet has ${walletBalance}.`); return; }
    sendingRef.current = true;
    setSending(true);
    try {
      if (!pendingIdempotencyKey.current) {
        pendingIdempotencyKey.current = `gift_${Date.now()}_${Math.random().toString(36).slice(2,10)}`;
      }
      const result = await giftsApi.send({
        ...(isGroup ? {groupId} : {recipientId}),
        giftId: selectedGift.id || selectedGift._id || selectedGift.slug,
        giftSlug: selectedGift.slug,
        personalMessage: giftNote.trim(),
        chatType: isGroup ? "group" : "direct",
        idempotencyKey: pendingIdempotencyKey.current,
      });
      // Balance and message are accepted only from the server response. The chat's existing
      // socket/message pipeline receives the authoritative gift message as well.
      setWalletBalance(result.wallet.balance);
      onGiftSent?.(result.gift || selectedGift, giftNote.trim(), result);
      pendingIdempotencyKey.current = null;
      Alert.alert("Gift sent", `Sent ${result.gift?.name || selectedGift.name} to ${recipientName}.`);
      setSelectedGift(null); setGiftNote(""); onClose();
    } catch(error:any) { Alert.alert("Send gift",error?.response?.data?.message||"Could not send this gift."); }
    finally { sendingRef.current = false; setSending(false); }
  };

  const confirmSendGift = () => {
    if (!selectedGift || sending) return;
    if (walletBalance === null) { Alert.alert("Wallet loading", "Please wait for your coin balance to load."); return; }
    if (selectedGift.coinPrice > (walletBalance ?? 0)) {
      Alert.alert("Insufficient coins", `This gift costs ${selectedGift.coinPrice} coins. Your wallet has ${walletBalance ?? 0}.`);
      return;
    }
    Alert.alert(
      "Confirm gift",
      `Send ${selectedGift.name} to ${recipientName} for ${selectedGift.coinPrice} coins? You will have about ${walletBalance - selectedGift.coinPrice} coins left.`,
      [{ text: "Cancel", style: "cancel" }, { text: "Send gift", onPress: () => void sendGift() }],
    );
  };

  const close = () => { setSelectedGift(null); setGiftNote(""); onClose(); };
  const chooseGift = (gift: GiftData) => {
    if (selectedGift && keyFor(selectedGift) !== keyFor(gift)) pendingIdempotencyKey.current = null;
    setSelectedGift(gift);
  };

  const filtered = useMemo(() => catalog.filter((gift) => (!search.trim() || `${gift.name} ${gift.description||""} ${gift.slug}`.toLowerCase().includes(search.toLowerCase())) && (!selectedCategory || gift.category?.toLowerCase()===selectedCategory.toLowerCase() || gift.category?.toLowerCase()===categories.find(c=>c.id===selectedCategory)?.name.toLowerCase())), [catalog,search,selectedCategory,categories]);

  return <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS==="ios"?"padding":undefined}>
      <View style={s.header}><View style={{flex:1}}><SairaText style={s.title}>Send a Gift</SairaText><SairaText style={s.subtitle}>To {recipientName}</SairaText></View><Pressable onPress={close} style={s.close} accessibilityRole="button" accessibilityLabel="Close gifts"><Ionicons name="close" size={22} color={p.text}/></Pressable></View>
      <View style={s.wallet}><View style={{flex:1}}><SairaText style={s.walletLabel}>YOUR COINS</SairaText><SairaText style={s.walletValue}>{walletBalance === null ? "—" : `◉ ${walletBalance}`}</SairaText></View><Pressable disabled={!canClaimBonus||claiming} onPress={()=>void claimBonus()} style={[s.claim,!canClaimBonus&&s.disabled]}>{claiming?<ActivityIndicator size="small" color={p.onPrimary}/>:<SairaText style={s.claimText}>{canClaimBonus?"Claim daily bonus":"Bonus claimed"}</SairaText>}</Pressable></View>
      <View style={s.search}><Ionicons name="search" size={17} color={p.muted}/><SairaTextInput value={search} onChangeText={setSearch} placeholder="Search gifts" placeholderTextColor={p.muted} style={s.searchInput}/></View>
      <FlatList horizontal data={[{id:"",name:"All"},...categories]} keyExtractor={(item)=>item.id} showsHorizontalScrollIndicator={false} contentContainerStyle={s.categories} renderItem={({item})=><Pressable onPress={()=>setSelectedCategory(item.id)} style={[s.category,selectedCategory===item.id&&s.selectedCategory]}><SairaText style={[s.categoryText,selectedCategory===item.id&&s.selectedCategoryText]}>{item.name}{item.id?` · ${item.itemCount??item.count??0}`:""}</SairaText></Pressable>}/>
      {loadError?<View style={s.state}><SairaText style={s.error}>{loadError}</SairaText><Pressable onPress={()=>void fetchCatalog()}><SairaText style={s.retry}>Retry</SairaText></Pressable></View>:loading&&catalog.length===0?<ActivityIndicator color={p.primary} style={{marginTop:28}}/>:<FlatList data={filtered} keyExtractor={(item)=>keyFor(item)} numColumns={3} contentContainerStyle={s.grid} columnWrapperStyle={s.gridRow} onEndReachedThreshold={0.5} onEndReached={()=>{if(hasMore&&!loading)void fetchCatalog(selectedCategory,search,page+1,true)}} ListEmptyComponent={<View style={s.state}><Ionicons name="gift-outline" size={38} color={p.muted}/><SairaText style={s.emptyText}>No gifts found</SairaText></View>} ListFooterComponent={loading?<ActivityIndicator color={p.primary} style={{margin:14}}/>:undefined} renderItem={({item})=>{const active=keyFor(selectedGift||({} as GiftData))===keyFor(item);const fav=favorites.some((gift)=>keyFor(gift)===keyFor(item))||Boolean(item.isFavorited);return <View style={[s.gift,active&&s.giftSelected]}><Pressable onPress={()=>chooseGift(item)} style={s.giftSelect}>{item.image?<Image source={{uri:uri(item.image)}} style={s.giftImage} contentFit="contain"/>:<SairaText style={s.emoji}>{item.icon||"🎁"}</SairaText>}<SairaText style={s.giftName} numberOfLines={1}>{item.name}</SairaText><SairaText style={s.price}>◉ {item.coinPrice}</SairaText></Pressable><Pressable onPress={()=>void toggleFavorite(item)} style={s.heart}><Ionicons name={fav?"heart":"heart-outline"} size={17} color={fav?p.danger:p.muted}/></Pressable></View>}}/>}
      {selectedGift&&<View style={[s.selected,{paddingBottom:Math.max(insets.bottom,12)}]}>
        <View style={s.selectedTop}>{selectedGift.image?<Image source={{uri:uri(selectedGift.image)}} style={s.selectedImage} contentFit="contain"/>:<SairaText style={s.selectedEmoji}>{selectedGift.icon||"🎁"}</SairaText>}<View style={{flex:1}}><SairaText style={s.selectedName}>{selectedGift.name}</SairaText><SairaText style={s.subtitle}>{selectedGift.category||"Gift"} · ◉ {selectedGift.coinPrice}</SairaText></View><Pressable onPress={()=>void toggleFavorite(selectedGift)}><Ionicons name={selectedGift.isFavorited?"heart":"heart-outline"} size={20} color={p.primary}/></Pressable></View>
        <SairaTextInput value={giftNote} onChangeText={setGiftNote} placeholder="Add a message (optional)" placeholderTextColor={p.muted} maxLength={160} style={s.note}/>
        <Pressable disabled={sending||walletBalance===null} onPress={confirmSendGift} style={[s.send, (sending||walletBalance===null||selectedGift.coinPrice>walletBalance)&&s.disabled]}>{sending?<ActivityIndicator color={p.onPrimary}/>:<SairaText style={s.sendText}>{selectedGift.coinPrice>(walletBalance??0)?`Need ${selectedGift.coinPrice} coins`:`Send gift · ◉ ${selectedGift.coinPrice}`}</SairaText>}</Pressable>
      </View>}
    </KeyboardAvoidingView>
  </Modal>;
}

function makeStyles(p:any,top:number,bottom:number){return StyleSheet.create({root:{flex:1,backgroundColor:p.bg,paddingTop:Math.max(top,12)},header:{flexDirection:"row",alignItems:"center",paddingHorizontal:16,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.line},title:{fontFamily:fonts.bold,fontSize:19,color:p.text},subtitle:{fontSize:12,color:p.muted,marginTop:2},close:{padding:7},wallet:{flexDirection:"row",alignItems:"center",margin:14,padding:13,borderRadius:RADIUS.global,backgroundColor:p.surface},walletLabel:{fontSize:10,color:p.muted,letterSpacing:.7},walletValue:{fontFamily:fonts.bold,fontSize:18,color:p.primary,marginTop:2},claim:{paddingHorizontal:11,paddingVertical:9,borderRadius:RADIUS.global,backgroundColor:p.primary},claimText:{fontSize:11,color:p.onPrimary,fontFamily:fonts.semiBold},disabled:{opacity:.55},search:{height:42,flexDirection:"row",alignItems:"center",gap:8,marginHorizontal:14,paddingHorizontal:11,borderRadius:RADIUS.global,backgroundColor:p.surface},searchInput:{flex:1,color:p.text,fontSize:13,paddingVertical:7},categories:{gap:7,paddingHorizontal:14,paddingVertical:12},category:{borderWidth:1,borderColor:p.line,borderRadius:RADIUS.global,paddingHorizontal:11,paddingVertical:7},selectedCategory:{borderColor:p.primary,backgroundColor:p.primary},categoryText:{fontSize:11,color:p.text2},selectedCategoryText:{color:p.onPrimary},grid:{paddingHorizontal:14,paddingBottom:12},gridRow:{gap:8},gift:{flex:1,marginBottom:8,minHeight:121,borderWidth:1,borderColor:p.line,borderRadius:RADIUS.global,backgroundColor:p.card,position:"relative",alignItems:"center",padding:7},giftSelected:{borderColor:p.primary,borderWidth:2},giftSelect:{alignItems:"center",width:"100%"},giftImage:{width:60,height:58},emoji:{height:58,fontSize:36,textAlignVertical:"center"},giftName:{fontFamily:fonts.semiBold,fontSize:11,color:p.text,textAlign:"center",width:"100%"},price:{fontSize:11,color:p.primary,fontFamily:fonts.bold,marginTop:2},heart:{position:"absolute",top:4,right:4,padding:2},state:{alignItems:"center",padding:28,gap:8},error:{fontSize:13,color:p.danger,textAlign:"center"},retry:{color:p.primary,fontFamily:fonts.semiBold},emptyText:{fontSize:13,color:p.muted},selected:{borderTopWidth:1,borderTopColor:p.line,backgroundColor:p.card,paddingHorizontal:15,paddingTop:10,gap:9},selectedTop:{flexDirection:"row",alignItems:"center",gap:10},selectedImage:{width:45,height:45},selectedEmoji:{fontSize:34,width:45,textAlign:"center"},selectedName:{fontFamily:fonts.semiBold,fontSize:14,color:p.text},note:{height:41,borderWidth:1,borderColor:p.line,borderRadius:RADIUS.global,paddingHorizontal:10,color:p.text,fontSize:12},send:{alignItems:"center",padding:12,borderRadius:RADIUS.global,backgroundColor:p.primary},sendText:{fontFamily:fonts.semiBold,color:p.onPrimary,fontSize:13}});}
