import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { BottomSheet, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { stickersApi, Sticker, StickerPack } from "../../lib/api/stickers.api";
import { BASE_URL } from "../../lib/api/client";

type Props = { visible: boolean; onClose: () => void; onSelect: (sticker: Sticker, packName?: string) => void };
type PickerTab = "Recent" | "Favorites" | "Packs";
const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");
const uriOf = (value?: string) => !value ? "" : /^https?:\/\//i.test(value) ? value : `${ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;
const idOf = (item: Pick<Sticker, "_id" | "id" | "stickerId">) => String(item._id || item.id || item.stickerId || "");

export function StickerPickerSheet({ visible, onClose, onSelect }: Props) {
  const p = usePalette(); const s = useMemo(() => makeStyles(p), [p]); const router = useRouter();
  const [tab, setTab] = useState<PickerTab>("Packs"); const [library, setLibrary] = useState<StickerPack[]>([]); const [favorites, setFavorites] = useState<Sticker[]>([]); const [recent, setRecent] = useState<Sticker[]>([]); const [packId, setPackId] = useState(""); const [loading, setLoading] = useState(true); const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const loadData = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const results = await Promise.allSettled([
        stickersApi.library(controller.signal),
        stickersApi.favorites(controller.signal),
        stickersApi.recent(controller.signal),
      ]);
      if (controller.signal.aborted) return;
      const [lib, fav, rec] = results;
      if (lib.status === "fulfilled") setLibrary(lib.value);
      if (fav.status === "fulfilled") setFavorites(fav.value);
      if (rec.status === "fulfilled") setRecent(rec.value);
      if (results.some((result) => result.status === "rejected")) {
        setError("Some sticker data could not be loaded. Check your connection and retry.");
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
  }, []);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => void loadData(), 0);
    return () => {
      clearTimeout(timer);
      request.current?.abort();
      request.current = null;
    };
  }, [visible, loadData]);
  const pack = library.find((x) => String(x._id || x.id) === packId) || library[0];
  const stickers = tab === "Recent" ? recent : tab === "Favorites" ? favorites : pack?.stickers || [];
  const send = (item: Sticker) => { if (!item?.url) { Alert.alert("Sticker unavailable", "This sticker doesn't have an image URL."); return; } onSelect({ ...item, stickerId: idOf(item), packId: item.packId || pack?._id || pack?.id, packName: item.packName || pack?.name || "Sticker" }, item.packName || pack?.name); onClose(); };
  return <BottomSheet visible={visible} onClose={onClose}><View style={s.root}><View style={s.header}><View><SairaText style={s.title}>Stickers</SairaText><SairaText style={s.sub}>Choose one to send</SairaText></View><Pressable onPress={onClose} style={s.close}><Ionicons name="close" size={19} color={p.text} /></Pressable></View><View style={s.tabs}>{(["Recent", "Favorites", "Packs"] as PickerTab[]).map((x) => <Pressable key={x} onPress={() => setTab(x)} style={[s.tab, tab === x && s.active]}><SairaText style={[s.tabText, tab === x && { color: p.primary }]}>{x}</SairaText></Pressable>)}</View>{tab === "Packs" && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.packs}>{library.map((item) => { const id = String(item._id || item.id); return <Pressable onPress={() => setPackId(id)} key={id} style={[s.pack, id === packId && s.active]}><SairaText numberOfLines={1} style={s.packText}>{item.name || "Pack"}</SairaText></Pressable>; })}</ScrollView>}{loading ? <View style={s.center}><ActivityIndicator color={p.primary} /></View> : error ? <View style={s.center}><SairaText style={{ color: p.danger }}>{error}</SairaText><Pressable onPress={() => { setTab("Packs"); void loadData(); }}><SairaText style={{ color: p.primary, marginTop: 8 }}>Retry</SairaText></Pressable></View> : <ScrollView contentContainerStyle={s.grid}>{stickers.length ? stickers.map((item, i) => { const uri = uriOf(item.thumbnailUrl || item.url); return <Pressable onPress={() => send(item)} key={idOf(item) || `sticker-${i}`} style={s.tile}>{uri ? <Image source={{ uri }} style={s.image} contentFit="contain" onError={() => {}} /> : <Ionicons name="image-outline" size={26} color={p.muted} />}</Pressable>; }) : <View style={s.center}><SairaText style={{ color: p.muted }}>{tab === "Packs" && !library.length ? "Install a sticker pack from Stickers." : "No stickers here yet."}</SairaText></View>}</ScrollView>}<Pressable onPress={() => { onClose(); router.push("/stickers"); }} style={s.market}><Ionicons name="storefront-outline" size={17} color={p.primary} /><SairaText style={{ color: p.primary }}>Browse sticker marketplace</SairaText></Pressable></View></BottomSheet>;
}
function makeStyles(p: any) { return StyleSheet.create({ root: { paddingHorizontal: 17, paddingBottom: 10, height: 490 }, header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }, title: { color: p.text, fontSize: 19 }, sub: { color: p.muted, fontSize: 11 }, close: { padding: 8, backgroundColor: p.surface, borderRadius: 12 }, tabs: { flexDirection: "row", gap: 8 }, tab: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: p.surface }, active: { backgroundColor: `${p.primary}20` }, tabText: { color: p.text2, fontSize: 12 }, packs: { gap: 7, paddingVertical: 10 }, pack: { maxWidth: 125, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 13, backgroundColor: p.surface }, packText: { color: p.text, fontSize: 11 }, grid: { flexDirection: "row", flexWrap: "wrap", gap: 9, paddingVertical: 8 }, tile: { width: "22%", aspectRatio: 1, borderRadius: 12, backgroundColor: p.surface, alignItems: "center", justifyContent: "center" }, image: { width: "82%", height: "82%" }, center: { minHeight: 150, alignItems: "center", justifyContent: "center", padding: 18 }, market: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.line, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingTop: 10 } }); }
