import React, { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { Screen, ScreenTop, BottomSheet, usePalette, space } from "../components/ui";
import { SairaText, SairaTextInput } from "../components/ui/SairaText";
import { useStickers } from "../hooks/useStickers";
import { stickersApi, Sticker, StickerPack } from "../lib/api/stickers.api";
import { BASE_URL } from "../lib/api/client";
import { giftsApi } from "../lib/api/gifts.api";

type Tab = "Discover" | "Library" | "Favorites" | "Recent" | "Creator";
const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");
const imageUrl = (value?: string) => !value ? "" : /^https?:\/\//i.test(value) ? value : `${ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;
const keyOf = (value: { _id?: string; id?: string; stickerId?: string }) => String(value._id || value.id || value.stickerId || "");
const errorMessage = (error: unknown, fallback: string) => {
  if (error && typeof error === "object") {
    const message = (error as { response?: { data?: { message?: unknown } } }).response?.data?.message;
    if (typeof message === "string") return message;
  }
  return error instanceof Error ? error.message : fallback;
};

export default function StickersScreen() {
  const p = usePalette();
  const s = useMemo(() => styles(p), [p]);
  const state = useStickers();
  const { refresh, loadCreatorPacks } = state;
  const [tab, setTab] = useState<Tab>("Discover");
  const [category, setCategory] = useState("");
  const [selected, setSelected] = useState<StickerPack | null>(null);
  const [previewSticker, setPreviewSticker] = useState<Sticker | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [packName, setPackName] = useState("");
  const [description, setDescription] = useState("");
  const [packCategory, setPackCategory] = useState("custom");
  const [tags, setTags] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [isPremium, setIsPremium] = useState(false);
  const [coinPrice, setCoinPrice] = useState("0");
  const [creatorPack, setCreatorPack] = useState<StickerPack | null>(null);
  const [pickedFiles, setPickedFiles] = useState<{ uri: string; name: string; type: string; size?: number }[]>([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [working, setWorking] = useState(false);
  const mounted = useRef(true);
  const detailRequest = useRef<AbortController | null>(null);

  const load = useCallback(async () => { await refresh(); await loadCreatorPacks().catch(() => {}); }, [refresh, loadCreatorPacks]);
  React.useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      detailRequest.current?.abort();
      detailRequest.current = null;
    };
  }, [load]);
  const openPack = async (pack: StickerPack) => {
    const id = keyOf(pack);
    if (!id) return;
    detailRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    setDetailLoading(true);
    setSelected(pack);
    try {
      const details = await stickersApi.details(id, controller.signal);
      if (!mounted.current || controller.signal.aborted) return;
      setSelected(details);
      setWalletBalance(null);
      if (details.isPremium) {
        void giftsApi.wallet().then((wallet) => {
          if (mounted.current && !controller.signal.aborted) setWalletBalance(wallet.balance);
        }).catch(() => {});
      }
    } catch (error) {
      if (mounted.current && !controller.signal.aborted) {
        Alert.alert("Sticker pack", errorMessage(error, "Could not open this pack."));
      }
    } finally {
      if (detailRequest.current === controller) {
        detailRequest.current = null;
        if (mounted.current) setDetailLoading(false);
      }
    }
  };
  const refreshLibraryState = async () => { await Promise.allSettled([state.loadLibrary(), state.loadPacks({ limit: 30 })]); };
  const reorderPack = async (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= state.library.length) return;
    const previous = state.library;
    const reordered = [...previous];
    [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
    state.setLibrary(reordered);
    try { await stickersApi.reorder(reordered.map((pack) => keyOf(pack)).filter(Boolean)); }
    catch (error) {
      if (mounted.current) {
        state.setLibrary(previous);
        Alert.alert("Sticker library", errorMessage(error, "Could not save pack order."));
      }
    }
  };
  const actOnPack = (pack: StickerPack) => {
    const id = keyOf(pack); if (!id || working) return;
    if (pack.isInstalled) {
      Alert.alert("Remove pack?", `Remove ${pack.name || "this pack"} from your library?`, [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => { setWorking(true); void stickersApi.uninstall(id).then(refreshLibraryState).catch((error) => { if (mounted.current) Alert.alert("Stickers", errorMessage(error, "Could not remove this pack.")); }).finally(() => { if (mounted.current) setWorking(false); }); } }]);
      return;
    }
    const isPurchase = Boolean(pack.isPremium && Number(pack.coinPrice) > 0);
    const install = () => { setWorking(true); const action = isPurchase ? stickersApi.purchase(id) : stickersApi.install(id); void action.then(async () => { await refreshLibraryState(); if (!mounted.current) return; if (isPurchase) { const wallet = await giftsApi.wallet().catch(() => null); if (wallet && mounted.current) setWalletBalance(wallet.balance); } if (mounted.current) setSelected((x) => x ? { ...x, isInstalled: true } : x); }).catch((error: unknown) => { if (mounted.current) Alert.alert("Stickers", errorMessage(error, "Could not install this pack.")); }).finally(() => { if (mounted.current) setWorking(false); }); };
    if (pack.isPremium && Number(pack.coinPrice) > 0) Alert.alert("Purchase sticker pack", `Purchase ${pack.name || "this pack"} for ${pack.coinPrice} coins? The server will verify your balance.`, [{ text: "Cancel", style: "cancel" }, { text: "Purchase", onPress: install }]); else install();
  };
  const loadCreator = async () => { await state.loadCreatorPacks().catch(() => {}); };
  const createPack = async () => {
    if (!packName.trim()) { Alert.alert("Create pack", "Enter a pack name to continue."); return; }
    setWorking(true);
    try { const pack = await stickersApi.createPack({ name: packName.trim(), description: description.trim(), category: packCategory.trim() || "custom", tags: tags.split(",").map((t) => t.trim()).filter(Boolean), ...(coverUrl.trim() ? { coverUrl: coverUrl.trim() } : {}), isPremium, coinPrice: isPremium ? Math.max(0, Number(coinPrice) || 0) : 0 }); if (!mounted.current) return; setCreatorPack(pack); setPackName(""); setDescription(""); setTags(""); setCoverUrl(""); await loadCreator(); }
    catch (error: unknown) { if (mounted.current) Alert.alert("Creator Studio", errorMessage(error, "Could not create draft.")); }
    finally { if (mounted.current) setWorking(false); }
  };
  const pickStickers = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, quality: 1, selectionLimit: 30 });
      if (result.canceled) return;
      const selectedFiles = result.assets.map((a, i) => ({ uri: a.uri, name: a.fileName || `sticker-${Date.now()}-${i}.png`, type: a.mimeType || "image/png", size: a.fileSize }));
      const allowed = selectedFiles.filter((f) => ["image/png", "image/webp", "image/gif", "image/svg+xml"].includes(f.type) && (!f.size || f.size <= 5 * 1024 * 1024));
      if (allowed.length !== selectedFiles.length && mounted.current) Alert.alert("Some files were skipped", "Sticker files must be PNG, WebP, GIF, or SVG and no larger than 5 MB.");
      if (mounted.current) setPickedFiles((prev) => [...prev, ...allowed].slice(0, 30));
    } catch { if (mounted.current) Alert.alert("Sticker upload", "Could not open the image library."); }
  };
  const upload = async () => {
    if (!creatorPack || pickedFiles.length === 0 || working) return;
    setWorking(true); setUploadProgress(0);
    try { await stickersApi.upload(keyOf(creatorPack), pickedFiles, (value) => { if (mounted.current) setUploadProgress(value); }); if (!mounted.current) return; setPickedFiles([]); Alert.alert("Upload complete", "Sticker files were uploaded to your draft."); await loadCreator(); }
    catch (error: unknown) { if (mounted.current) Alert.alert("Sticker upload", errorMessage(error, "Upload failed. Check the file format and size.")); }
    finally { if (mounted.current) setWorking(false); }
  };
  const submit = (pack: StickerPack) => Alert.alert("Submit for review?", "Packs need at least 3 stickers before they can be submitted.", [{ text: "Cancel", style: "cancel" }, { text: "Submit", onPress: () => { setWorking(true); void stickersApi.submit(keyOf(pack)).then(loadCreator).catch((error: unknown) => { if (mounted.current) Alert.alert("Creator Studio", errorMessage(error, "Could not submit this pack.")); }).finally(() => { if (mounted.current) setWorking(false); }); } }]);
  const toggleFavorite = async (sticker: Sticker) => { try { await state.toggleFavorite(sticker); } catch (e: any) { Alert.alert("Favorites", e?.response?.data?.message || "Could not update favorite."); } };
  const tabs: Tab[] = ["Discover", "Library", "Favorites", "Recent", "Creator"];
  const packs = tab === "Library" ? state.library : tab === "Creator" ? state.creatorPacks : state.packs;
  const stickerItems = tab === "Favorites" ? state.favorites : state.recent;
  const sections: [string, StickerPack[]][] = [["Featured", state.discover.featured], ["Trending", state.discover.trending], ["Popular", state.discover.popular], ["New arrivals", state.discover.newest]];
  return <Screen>
    <ScreenTop title="Stickers" subtitle="Discover packs, build your library" scrolled={false} actions={<Pressable onPress={() => { state.setQuery(""); setTab("Discover"); }} style={s.iconBtn}><Ionicons name="search" size={19} color={p.text} /></Pressable>} />
    <View style={s.tabs}>{tabs.map((x) => <Pressable key={x} onPress={() => setTab(x)} style={[s.tab, tab === x && s.tabActive]}><SairaText style={[s.tabText, tab === x && { color: p.primary }]}>{x}</SairaText></Pressable>)}</View>
    {tab === "Discover" && <View style={s.searchRow}><Ionicons name="search" size={17} color={p.muted} /><SairaTextInput value={state.query} onChangeText={state.setQuery} placeholder="Search stickers, packs, creators" placeholderTextColor={p.muted} style={s.search} /><Pressable onPress={() => { state.setQuery(""); setCategory(""); }}><Ionicons name="close-circle" size={18} color={p.muted} /></Pressable></View>}
    {tab === "Discover" && <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={Boolean(state.loading.discover)} onRefresh={() => void load()} tintColor={p.primary} />}>
      {!state.query.trim() && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}><Pressable onPress={() => { setCategory(""); void state.loadPacks({ limit: 30 }); }} style={[s.chip, !category && s.chipActive]}><SairaText style={s.chipText}>All</SairaText></Pressable>{state.categories.map((c) => <Pressable key={c.slug || c.id || c.name} onPress={() => { const value = c.slug || c.name || ""; setCategory(value); void state.loadPacks({ category: value, limit: 30 }); }} style={[s.chip, category === (c.slug || c.name) && s.chipActive]}><SairaText style={s.chipText}>{c.name || "Category"}{typeof (c.publishedPacksCount ?? c.packCount ?? c.packsCount) === "number" ? ` · ${c.publishedPacksCount ?? c.packCount ?? c.packsCount}` : ""}</SairaText></Pressable>)}</ScrollView>}
      {state.errors.categories && <ErrorBlock message={state.errors.categories} retry={() => void state.loadCategories().catch(() => {})} p={p} s={s} />}
      {state.query.trim() || category ? <><SairaText style={s.sectionTitle}>{state.query.trim() ? "Search results" : category}</SairaText>{state.errors.search || (!state.query.trim() && state.errors.packs) ? <ErrorBlock message={state.errors.search || state.errors.packs} retry={() => void (state.query.trim() ? state.search(state.query.trim()) : state.loadPacks({ category, limit: 30 })).catch(() => {})} p={p} s={s} /> : state.loading.search || state.loading.packs ? <ActivityIndicator color={p.primary} /> : packs.length || state.searchStickers.length ? <>{packs.length > 0 && <PackGrid packs={packs} onOpen={openPack} p={p} s={s} />}{state.query.trim() && state.searchStickers.length > 0 && <><SairaText style={s.sectionTitle}>Matching stickers</SairaText><View style={s.stickerGrid}>{state.searchStickers.map((sticker, i) => <View key={keyOf(sticker) || i} style={{ width: "23%" }}><StickerTile sticker={sticker} p={p} s={s} onPress={() => setPreviewSticker(sticker)} onFavorite={() => void toggleFavorite(sticker)} /></View>)}</View></>}</> : <Empty title="No sticker packs found" subtitle="Try a different search or category." p={p} />}</> : state.loading.discover && !sections.some(([, list]) => list.length) ? <ActivityIndicator color={p.primary} /> : sections.map(([title, list]) => list.length > 0 && <View key={title}><SairaText style={s.sectionTitle}>{title}</SairaText><FlatList horizontal data={list} keyExtractor={(x, i) => keyOf(x) || `${title}-${i}`} renderItem={({ item }) => <PackCard pack={item} onPress={() => void openPack(item)} p={p} s={s} compact />} showsHorizontalScrollIndicator={false} contentContainerStyle={s.horizontal} /></View>)}
      {!!state.errors.discover && <ErrorBlock message={state.errors.discover} retry={() => void load()} p={p} s={s} />}
    </ScrollView>}
    {tab === "Library" && <View style={s.flex}><FlatList data={state.library} keyExtractor={(x, i) => keyOf(x) || `lib-${i}`} numColumns={2} contentContainerStyle={s.grid} columnWrapperStyle={s.gridRow} refreshControl={<RefreshControl refreshing={Boolean(state.loading.library)} onRefresh={() => void state.loadLibrary().catch(() => {})} tintColor={p.primary} />} renderItem={({ item, index }) => <View style={{ width: "48%" }}><PackCard pack={{ ...item, isInstalled: true }} onPress={() => void openPack(item)} p={p} s={s} /><View style={[s.buttonRow, { justifyContent: "flex-end", marginTop: -5, marginBottom: 7 }]}><Pressable accessibilityLabel="Move pack up" onPress={() => void reorderPack(index, -1)} style={s.orderButton}><Ionicons name="chevron-up" size={16} color={p.primary} /></Pressable><Pressable accessibilityLabel="Move pack down" onPress={() => void reorderPack(index, 1)} style={s.orderButton}><Ionicons name="chevron-down" size={16} color={p.primary} /></Pressable></View></View>} ListEmptyComponent={<Empty title="Your library is empty" subtitle="Install a pack from Discover to start collecting." p={p} />} />{!!state.errors.library && <ErrorBlock message={state.errors.library} retry={() => void state.loadLibrary().catch(() => {})} p={p} s={s} />}</View>}
    {(tab === "Favorites" || tab === "Recent") && <View style={s.flex}><FlatList data={stickerItems} keyExtractor={(x, i) => keyOf(x) || `${tab}-${i}`} numColumns={4} contentContainerStyle={s.stickerGrid} refreshControl={<RefreshControl refreshing={Boolean(state.loading[tab === "Favorites" ? "favorites" : "recent"])} onRefresh={() => void (tab === "Favorites" ? state.loadFavorites() : state.loadRecent()).catch(() => {})} tintColor={p.primary} />} renderItem={({ item }) => <StickerTile sticker={item} p={p} s={s} onPress={() => setPreviewSticker(item)} onFavorite={tab === "Favorites" ? () => void toggleFavorite(item) : undefined} />} ListHeaderComponent={tab === "Recent" && state.recent.length > 0 ? <Pressable onPress={() => Alert.alert("Clear recent stickers?", "This removes your recent sticker history.", [{ text: "Cancel", style: "cancel" }, { text: "Clear", style: "destructive", onPress: () => void state.clearRecent().catch((e: any) => Alert.alert("Stickers", e?.message || "Could not clear recents.")) }])} style={s.clear}><SairaText style={{ color: p.danger }}>Clear recent</SairaText></Pressable> : undefined} ListEmptyComponent={<Empty title={tab === "Favorites" ? "No favorite stickers yet" : "No recent stickers"} subtitle={tab === "Favorites" ? "Save stickers with the heart button." : "Stickers you send will show up here."} p={p} />} /></View>}
    {tab === "Creator" && <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={Boolean(state.loading.creator)} onRefresh={() => void loadCreator()} tintColor={p.primary} />}>
      <SairaText style={s.sectionTitle}>Creator Studio</SairaText><SairaText style={s.help}>Create a draft pack, upload stickers, then submit it for review.</SairaText>
      {!creatorPack && <View style={s.form}><Field label="Pack name" value={packName} onChange={setPackName} placeholder="A name for your pack" p={p} s={s} /><Field label="Description" value={description} onChange={setDescription} placeholder="Tell people about your stickers" p={p} s={s} multiline /><Field label="Category" value={packCategory} onChange={setPackCategory} placeholder="custom" p={p} s={s} /><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{state.categories.map((c) => <Pressable key={c.slug || c.id || c.name} onPress={() => setPackCategory(c.slug || c.name || "custom")} style={[s.chip, packCategory === (c.slug || c.name) && s.chipActive]}><SairaText style={s.chipText}>{c.name || "Category"}</SairaText></Pressable>)}</ScrollView><Field label="Cover artwork URL (optional)" value={coverUrl} onChange={setCoverUrl} placeholder="https://…" p={p} s={s} /><Pressable onPress={() => setIsPremium((x) => !x)} style={s.secondaryBtn}><Ionicons name={isPremium ? "checkbox" : "square-outline"} size={18} color={p.primary} /><SairaText style={{ color: p.text }}>Premium pack</SairaText></Pressable>{isPremium && <Field label="Coin price" value={coinPrice} onChange={setCoinPrice} placeholder="0" p={p} s={s} />}<Field label="Tags (comma separated)" value={tags} onChange={setTags} placeholder="cute, funny, cats" p={p} s={s} /><Pressable disabled={working} onPress={() => void createPack()} style={s.primaryBtn}>{working ? <ActivityIndicator color={p.onPrimary} /> : <SairaText style={{ color: p.onPrimary }}>Create draft</SairaText>}</Pressable></View>}
      {creatorPack && <View style={s.form}><SairaText style={s.packTitle}>{creatorPack.name || "Draft pack"} · {creatorPack.status || "draft"}</SairaText><SairaText style={s.help}>Upload PNG, WebP, GIF, or SVG files up to 5 MB each. Select up to 30 files per upload.</SairaText><View style={s.buttonRow}><Pressable style={s.secondaryBtn} onPress={() => void pickStickers()}><Ionicons name="images-outline" size={18} color={p.primary} /><SairaText style={{ color: p.primary }}>Choose stickers</SairaText></Pressable><Pressable disabled={!pickedFiles.length || working} style={[s.primaryBtn, { flex: 1 }]} onPress={() => void upload()}>{working ? <SairaText style={{ color: p.onPrimary }}>Uploading {uploadProgress}%</SairaText> : <SairaText style={{ color: p.onPrimary }}>Upload {pickedFiles.length || ""}</SairaText>}</Pressable></View><SairaText style={s.help}>{pickedFiles.length} selected · {creatorPack.stickersCount || 0} uploaded</SairaText><View style={s.selectedPreview}>{pickedFiles.map((f, i) => <View key={`${f.uri}-${i}`} style={s.selectedSticker}>{f.type === "image/svg+xml" ? <Ionicons name="image-outline" size={25} color={p.muted} /> : <Image source={{ uri: f.uri }} style={s.selectedStickerImage} contentFit="contain" />}</View>)}</View><Pressable disabled={working} onPress={() => submit(creatorPack)} style={s.secondaryBtn}><SairaText style={{ color: p.primary }}>Submit for review</SairaText></Pressable><Pressable onPress={() => setCreatorPack(null)} style={s.linkBtn}><SairaText style={{ color: p.muted }}>Create another pack</SairaText></Pressable></View>}
      <SairaText style={s.sectionTitle}>My packs</SairaText>{state.creatorPacks.map((pack, i) => <Pressable key={keyOf(pack) || i} onPress={() => setCreatorPack(pack)} style={s.creatorRow}><View style={s.flex}><SairaText style={s.packTitle}>{pack.name || "Untitled pack"}</SairaText><SairaText style={s.help}>{pack.status || "draft"}{pack.rejectionReason ? ` · ${pack.rejectionReason}` : ""}</SairaText></View><Ionicons name="chevron-forward" size={18} color={p.muted} /></Pressable>)}
    </ScrollView>}
    {!!state.errors[tab.toLowerCase()] && <ErrorBlock message={state.errors[tab.toLowerCase()]} retry={() => void (tab === "Library" ? state.loadLibrary() : tab === "Favorites" ? state.loadFavorites() : tab === "Recent" ? state.loadRecent() : loadCreator())} p={p} s={s} />}
    <BottomSheet visible={Boolean(selected)} onClose={() => setSelected(null)}>
      {detailLoading ? <ActivityIndicator color={p.primary} /> : selected && <ScrollView style={{ maxHeight: "85%" }} contentContainerStyle={s.detail}>
        <View style={s.detailCover}>{imageUrl(selected.coverUrl) ? <SafeImage uri={imageUrl(selected.coverUrl)} style={StyleSheet.absoluteFill} contentFit="cover" fallbackColor={p.muted} /> : <Ionicons name="sparkles" size={45} color={p.primary} />}</View>
        <SairaText style={s.detailTitle}>{selected.name || "Sticker pack"}</SairaText><SairaText style={s.help}>{selected.creatorName || "Creator"} · {selected.stickersCount || selected.stickers?.length || 0} stickers · {selected.isPremium ? `${selected.coinPrice || 0} coins` : "Free"}</SairaText>{selected.isPremium && walletBalance !== null && <SairaText style={s.help}>Your wallet: {walletBalance} coins</SairaText>}<SairaText style={s.help}>{selected.description || ""}</SairaText>
        <Pressable onPress={() => actOnPack(selected)} disabled={working} style={s.primaryBtn}>{working ? <ActivityIndicator color={p.onPrimary} /> : <SairaText style={{ color: p.onPrimary }}>{selected.isInstalled ? "Remove from library" : selected.isPremium && Number(selected.coinPrice) > 0 ? `Purchase · ${selected.coinPrice} coins` : "Install pack"}</SairaText>}</Pressable>
        <View style={s.stickerGrid}>{(selected.stickers || []).map((sticker, i) => <View key={keyOf(sticker) || i} style={{ width: "25%" }}><StickerTile sticker={sticker} p={p} s={s} onPress={() => setPreviewSticker(sticker)} onFavorite={() => void toggleFavorite(sticker)} /></View>)}</View>
      </ScrollView>}
    </BottomSheet>
    <BottomSheet visible={Boolean(previewSticker)} onClose={() => setPreviewSticker(null)}>{previewSticker && <View style={s.preview}><View style={s.previewImage}>{imageUrl(previewSticker.url) ? <SafeImage uri={imageUrl(previewSticker.url)} style={{ width: 180, height: 180 }} contentFit="contain" fallbackColor={p.muted} /> : <Ionicons name="image-outline" size={36} color={p.muted} />}</View><SairaText style={s.detailTitle}>{previewSticker.name || "Sticker"}</SairaText><SairaText style={s.help}>{previewSticker.packName || "Sticker pack"}</SairaText><Pressable style={s.secondaryBtn} onPress={() => void toggleFavorite(previewSticker)}><Ionicons name="heart-outline" size={18} color={p.primary} /><SairaText style={{ color: p.primary }}>Toggle favorite</SairaText></Pressable></View>}</BottomSheet>
  </Screen>;
}

function PackGrid({ packs, onOpen, p, s }: any) { return <View style={s.grid}>{packs.map((pack: StickerPack, i: number) => <View key={keyOf(pack) || i} style={{ width: "48%" }}><PackCard pack={pack} onPress={() => onOpen(pack)} p={p} s={s} /></View>)}</View>; }
function PackCard({ pack, onPress, p, s, compact }: any) { return <Pressable onPress={onPress} style={[s.packCard, compact && s.compactCard]}><View style={s.packCover}>{imageUrl(pack.coverUrl) ? <SafeImage uri={imageUrl(pack.coverUrl)} style={StyleSheet.absoluteFill} contentFit="cover" fallbackColor={p.primary} /> : <Ionicons name="sparkles" size={34} color={p.primary} />}</View><SairaText numberOfLines={1} style={s.packTitle}>{pack.name || "Sticker pack"}</SairaText><SairaText numberOfLines={1} style={s.help}>{pack.creatorName || "Creator"} · {pack.stickersCount || 0} stickers</SairaText><SairaText style={s.meta}>{pack.isPremium ? `${pack.coinPrice || 0} coins` : pack.isInstalled ? "In your library" : "Free"}</SairaText></Pressable>; }
function StickerTile({ sticker, p, s, onPress, onFavorite }: any) { const uri = imageUrl(sticker.thumbnailUrl || sticker.url); return <View style={s.stickerWrap}><Pressable onPress={onPress} style={s.stickerTile}>{uri ? <SafeImage uri={uri} style={s.stickerImage} contentFit="contain" fallbackColor={p.muted} /> : <Ionicons name="image-outline" size={25} color={p.muted} />}</Pressable>{onFavorite && <Pressable onPress={onFavorite} style={s.heart}><Ionicons name="heart" size={16} color={p.danger} /></Pressable>}</View>; }
function SafeImage({ uri, style, contentFit, fallbackColor }: { uri: string; style: any; contentFit: "cover" | "contain"; fallbackColor: string }) { const [failed, setFailed] = useState(false); if (!uri || failed) return <View style={[style, { alignItems: "center", justifyContent: "center" }]}><Ionicons name="image-outline" size={24} color={fallbackColor} /></View>; return <Image source={{ uri }} style={style} contentFit={contentFit} onError={() => setFailed(true)} />; }
function Empty({ title, subtitle, p }: any) { return <View style={{ padding: 34, alignItems: "center" }}><Ionicons name="file-tray-outline" size={32} color={p.muted} /><SairaText style={{ color: p.text, marginTop: 10 }}>{title}</SairaText><SairaText style={{ color: p.muted, textAlign: "center", marginTop: 5 }}>{subtitle}</SairaText></View>; }
function ErrorBlock({ message, retry, p, s }: any) { return <View style={s.error}><SairaText style={{ color: p.danger, flex: 1 }}>{message}</SairaText><Pressable onPress={retry}><SairaText style={{ color: p.primary }}>Retry</SairaText></Pressable></View>; }
function Field({ label, value, onChange, placeholder, multiline, p, s }: any) { return <View><SairaText style={s.label}>{label}</SairaText><SairaTextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={p.muted} multiline={multiline} style={[s.input, multiline && { minHeight: 72, textAlignVertical: "top" }]} /></View>; }
function styles(p: any) { return StyleSheet.create({ flex: { flex: 1 }, tabs: { flexDirection: "row", paddingHorizontal: space.screen, gap: 8, paddingBottom: 10 }, tab: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 16, backgroundColor: p.surface }, tabActive: { backgroundColor: `${p.primary}20` }, tabText: { color: p.text2, fontSize: 12 }, searchRow: { marginHorizontal: 16, marginBottom: 9, flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 14, backgroundColor: p.surface, paddingHorizontal: 12, height: 42 }, search: { flex: 1, color: p.text, padding: 0 }, content: { padding: 16, gap: 14, paddingBottom: 40 }, chips: { gap: 7 }, chip: { borderRadius: 15, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: p.surface }, chipActive: { backgroundColor: `${p.primary}20` }, chipText: { color: p.text, fontSize: 12 }, sectionTitle: { color: p.text, fontSize: 17, marginTop: 9, marginBottom: 8 }, horizontal: { gap: 11, paddingBottom: 5 }, packCard: { width: "100%", borderRadius: 16, backgroundColor: p.card, borderWidth: 1, borderColor: p.line, padding: 10, marginBottom: 10 }, compactCard: { width: 168, marginBottom: 0 }, packCover: { height: 116, borderRadius: 12, backgroundColor: p.surface, overflow: "hidden", alignItems: "center", justifyContent: "center", marginBottom: 9 }, packTitle: { color: p.text, fontSize: 14 }, help: { color: p.muted, fontSize: 11, marginTop: 3 }, meta: { color: p.primary, fontSize: 11, marginTop: 5 }, grid: { flexDirection: "row", flexWrap: "wrap", gap: 9, padding: 16 }, gridRow: { justifyContent: "space-between" }, section: { marginBottom: 8 }, error: { flexDirection: "row", gap: 10, alignItems: "center", padding: 14, margin: 14, borderRadius: 12, backgroundColor: p.dangerBg }, stickerGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingVertical: 12 }, stickerWrap: { width: "100%", aspectRatio: 1, padding: 3 }, stickerTile: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: p.surface }, stickerImage: { width: "82%", height: "82%" }, heart: { position: "absolute", right: 2, top: 2, padding: 3 }, clear: { alignSelf: "flex-end", padding: 12 }, form: { padding: 14, gap: 10, borderRadius: 16, backgroundColor: p.card, borderWidth: 1, borderColor: p.line }, label: { color: p.text2, fontSize: 12, marginBottom: 5 }, input: { borderRadius: 11, paddingHorizontal: 11, paddingVertical: 9, color: p.text, backgroundColor: p.surface }, primaryBtn: { minHeight: 42, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, backgroundColor: p.primary, flexDirection: "row", gap: 7 }, secondaryBtn: { minHeight: 40, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 12, borderWidth: 1, borderColor: p.line }, buttonRow: { flexDirection: "row", gap: 9 }, creatorRow: { padding: 13, borderRadius: 13, backgroundColor: p.card, borderWidth: 1, borderColor: p.line, flexDirection: "row", alignItems: "center", marginBottom: 8 }, selectedPreview: { flexDirection: "row", flexWrap: "wrap", gap: 7 }, selectedSticker: { width: 56, height: 56, borderRadius: 9, backgroundColor: p.surface, alignItems: "center", justifyContent: "center", overflow: "hidden" }, selectedStickerImage: { width: 48, height: 48 }, fileRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 8, borderRadius: 9, backgroundColor: p.surface }, fileName: { color: p.text, flex: 1, fontSize: 12 }, linkBtn: { alignItems: "center", padding: 9 }, orderButton: { width: 28, height: 28, borderRadius: 9, backgroundColor: p.surface, alignItems: "center", justifyContent: "center" }, preview: { padding: 18, alignItems: "center", gap: 8 }, previewImage: { width: 220, height: 220, borderRadius: 18, backgroundColor: p.surface, alignItems: "center", justifyContent: "center" }, detail: { padding: 16, gap: 8 }, detailCover: { height: 180, borderRadius: 17, backgroundColor: p.surface, overflow: "hidden", alignItems: "center", justifyContent: "center" }, detailTitle: { color: p.text, fontSize: 21 }, iconBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: p.surface, alignItems: "center", justifyContent: "center" } }); }
