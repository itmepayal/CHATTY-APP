import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { usePalette, type UiPalette } from "../../components/ui";
import { getBottomContentPadding } from "../../theme/layout";
import { SairaText } from "../../components/ui/SairaText";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  useSettingsStyles,
  SUCCESS,
} from "../../components/settings/settings";
import { WalletTransactionsSkeleton } from "../../components/wallet/WalletSkeletons";
import { giftsApi, type GiftTransaction } from "../../lib/api/gifts.api";
import type { GiftTxFilter } from "../../lib/gifts/giftsStore";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const FILTERS: { key: GiftTxFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "credits", label: "Credits" },
  { key: "debits", label: "Debits" },
  { key: "gift_sent", label: "Purchases" },
  { key: "bonus", label: "Bonuses" },
  { key: "refunds", label: "Refunds" },
];

const CREDIT_TYPES = new Set([
  "bonus", "admin_credit", "gift_received", "refund", "daily_login",
  "daily_checkin", "referral_reward", "campaign_reward", "achievement_reward",
]);

const META: Record<string, { label: string; icon: IconName }> = {
  bonus: { label: "Welcome Coins", icon: "sparkles-outline" },
  admin_credit: { label: "Admin reward", icon: "shield-checkmark-outline" },
  admin_debit: { label: "Admin adjustment", icon: "shield-outline" },
  gift_received: { label: "Gift received", icon: "gift-outline" },
  gift_sent: { label: "Gift purchase", icon: "gift-outline" },
  refund: { label: "Refund", icon: "return-down-back-outline" },
  daily_login: { label: "Daily login reward", icon: "log-in-outline" },
  daily_checkin: { label: "Daily check-in reward", icon: "calendar-outline" },
  referral_reward: { label: "Referral reward", icon: "people-outline" },
  campaign_reward: { label: "Campaign reward", icon: "megaphone-outline" },
  achievement_reward: { label: "Achievement reward", icon: "ribbon-outline" },
  sticker_purchase: { label: "Sticker purchase", icon: "happy-outline" },
};

const transactionTitle = (tx: GiftTransaction) => tx.giftName
  ? `${tx.type === "gift_sent" ? "Gift purchase" : "Gift"} · ${tx.giftName}`
  : META[tx.type]?.label || tx.type.replace(/_/g, " ");

const normalizeTransaction = (value: unknown): GiftTransaction | null => {
  if (!value || typeof value !== "object") return null;
  const tx = value as Record<string, unknown>;
  if (typeof tx.type !== "string" || !Number.isFinite(Number(tx.amount))) return null;
  const person = (candidate: unknown) => {
    if (!candidate || typeof candidate !== "object") return null;
    const record = candidate as Record<string, unknown>;
    return {
      id: typeof record.id === "string" ? record.id : undefined,
      fullName: typeof record.fullName === "string" ? record.fullName : undefined,
      username: typeof record.username === "string" ? record.username : undefined,
    };
  };
  return {
    id: typeof tx.id === "string" ? tx.id : undefined,
    _id: typeof tx._id === "string" ? tx._id : undefined,
    type: tx.type,
    direction: tx.direction === "credit" || tx.direction === "debit" ? tx.direction : undefined,
    amount: Number(tx.amount),
    balanceAfter: tx.balanceAfter != null && Number.isFinite(Number(tx.balanceAfter)) ? Number(tx.balanceAfter) : Number.NaN,
    currency: typeof tx.currency === "string" ? tx.currency : undefined,
    reference: typeof tx.reference === "string" ? tx.reference : undefined,
    giftName: typeof tx.giftName === "string" ? tx.giftName : undefined,
    giftIcon: typeof tx.giftIcon === "string" ? tx.giftIcon : undefined,
    giftImage: typeof tx.giftImage === "string" ? tx.giftImage : undefined,
    sender: person(tx.sender),
    recipient: person(tx.recipient),
    status: typeof tx.status === "string" ? tx.status : undefined,
    createdAt: typeof tx.createdAt === "string" ? tx.createdAt : undefined,
  };
};

const formatDate = (value?: string) => {
  if (typeof value !== "string" || !value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString(undefined, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
};

export default function WalletTransactionsScreen() {
  const router = useRouter();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const s = useSettingsStyles();
  const ui = makeStyles(p);
  const [filter, setFilter] = useState<GiftTxFilter>("all");
  const [items, setItems] = useState<GiftTransaction[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<GiftTransaction | null>(null);
  const hasItemsRef = useRef(false);
  useEffect(() => { hasItemsRef.current = items.length > 0; }, [items.length]);
  const requestId = useRef(0);
  const pendingRequests = useRef(new Set<string>());

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/wallet" as never);
    return true;
  }, [router]);

  const load = useCallback(async (nextFilter: GiftTxFilter, nextPage = 1, append = false) => {
    const requestKey = `${nextFilter}:${nextPage}`;
    if (pendingRequests.current.has(requestKey)) {
      setRefreshing(false);
      return;
    }
    pendingRequests.current.add(requestKey);
    const id = ++requestId.current;
    if (append) setLoadingMore(true);
    else if (nextPage === 1 && !hasItemsRef.current) setLoading(true);
    setError("");
    try {
      const params: Record<string, string | number> = { page: nextPage, limit: 30 };
      if (nextFilter !== "all") params.type = nextFilter;
      const result = await giftsApi.transactions(params);
      if (id !== requestId.current) return;
      const rawItems: unknown = result?.items;
      if (!Array.isArray(rawItems)) {
        throw new Error("Wallet history returned an invalid response. Please retry.");
      }
      const validItems = rawItems.map(normalizeTransaction).filter((tx): tx is GiftTransaction => Boolean(tx));
      if (rawItems.length > 0 && validItems.length === 0) {
        throw new Error("Wallet history returned invalid transaction data. Please retry.");
      }
      setItems((current) => append ? [...current, ...validItems] : validItems);
      const responsePage = Number(result?.pagination?.page);
      setPage(Number.isFinite(responsePage) && responsePage > 0 ? responsePage : nextPage);
      setHasMore(Boolean(result?.pagination?.hasMore));
    } catch (e) {
      if (id === requestId.current) {
        setError((e as { message?: string })?.message || "Could not load wallet transactions.");
        if (!append && !hasItemsRef.current) setItems([]);
      }
    } finally {
      pendingRequests.current.delete(requestKey);
      if (id === requestId.current) {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load(filter, 1);
    const sub = BackHandler.addEventListener("hardwareBackPress", goBack);
    return () => sub.remove();
  }, [filter, goBack, load]));

  const refresh = () => {
    setRefreshing(true);
    void load(filter, 1);
  };

  const chooseFilter = (next: GiftTxFilter) => {
    if (next === filter) return;
    setFilter(next);
    setItems([]);
    setPage(1);
    setLoading(true);
  };

  const openDetail = async (tx: GiftTransaction) => {
    const id = tx.id || tx._id;
    if (!id) { setDetail(tx); return; }
    try {
      const result = await giftsApi.transactionDetail(id);
      setDetail(normalizeTransaction(result) || tx);
    }
    catch { setDetail(tx); }
  };

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader sairaOnly icon="receipt-outline" title="Transaction history" subtitle="Your complete wallet activity" onBack={goBack} />
      <ScrollView
        contentContainerStyle={[
          s.content,
          ui.content,
          { paddingBottom: getBottomContentPadding(insets.bottom) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={p.primary} colors={[p.primary]} />}
      >
        {!!error && <View style={ui.error}><Banner tone="danger" text={error} sairaOnly /><ActionButton label="Try again" icon="refresh-outline" variant="ghost" onPress={() => void load(filter, 1)} /></View>}
        {loading && items.length === 0 ? <WalletTransactionsSkeleton p={p} /> : <>
        <SectionTitle sairaOnly title="Wallet activity" icon="time-outline" hint={items.length ? `${items.length}` : undefined} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={ui.filters}>
          {FILTERS.map((item) => {
            const selected = filter === item.key;
            return <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => chooseFilter(item.key)} style={[ui.chip, selected && ui.chipActive]}>
              <SairaText style={[ui.chipText, selected && ui.chipTextActive]}>{item.label}</SairaText>
            </Pressable>;
          })}
        </ScrollView>
        <SettingsGroup compact>
          {items.length === 0 ? <Setting sairaOnly icon={error ? "cloud-offline-outline" : "receipt-outline"} label={error ? "History unavailable" : "No transactions yet"} sub={error ? "We couldn’t load wallet activity. Try again." : "Rewards, purchases and refunds will appear here."} onPress={error ? () => void load(filter, 1) : undefined} last />
            : items.map((tx, index) => {
              const credit = tx.direction ? tx.direction === "credit" : CREDIT_TYPES.has(tx.type);
              const tint = credit ? p.primary : p.text2;
              return <Setting sairaOnly key={tx.id || tx._id || `${tx.type}-${index}`} icon={META[tx.type]?.icon || (credit ? "arrow-down-outline" : "arrow-up-outline")} tint={[alpha(tint, 0.12), tint]} label={transactionTitle(tx)} sub={`${formatDate(tx.createdAt)} · ${tx.status || "unknown"}`} right={<View style={ui.amountWrap}><SairaText style={[s.settingValue, { color: tint }]}>{credit ? "+" : "−"}{Number(tx.amount).toLocaleString()}</SairaText><HeaderPill icon={credit ? "arrow-down-outline" : "arrow-up-outline"} label={credit ? "Earned" : "Spent"} color={tint} /></View>} onPress={() => void openDetail(tx)} last={index === items.length - 1 && !hasMore} />;
            })}
          {!loading && hasMore && <Setting sairaOnly icon="chevron-down-outline" label="Load more transactions" sub="Show older wallet activity" onPress={() => void load(filter, page + 1, true)} disabled={loadingMore} right={loadingMore ? <ActivityIndicator size="small" color={p.primary} /> : <Ionicons name="chevron-forward" size={16} color={p.muted} />} last />}
        </SettingsGroup>
        </>}
      </ScrollView>
      {detail && <View style={ui.detailBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setDetail(null)} /><View style={[ui.detailCard, { backgroundColor: p.card, borderColor: p.line }]}>
        <View style={ui.detailHeading}><SairaText style={ui.detailTitle} numberOfLines={1}>{transactionTitle(detail)}</SairaText><Pressable accessibilityRole="button" accessibilityLabel="Close transaction details" onPress={() => setDetail(null)}><Ionicons name="close" size={21} color={p.text} /></Pressable></View>
        <Gap size={12} /><SettingsGroup compact>
          <Setting sairaOnly label="Status" right={<HeaderPill icon="checkmark-circle-outline" label={detail.status || "completed"} color={SUCCESS} />} />
          <Setting sairaOnly label="Amount" right={<SairaText style={s.settingValue}>{Number(detail.amount).toLocaleString()} Coins</SairaText>} />
          <Setting sairaOnly label="Balance after" right={<SairaText style={s.settingValue}>{Number.isFinite(Number(detail.balanceAfter)) ? `${Number(detail.balanceAfter).toLocaleString()} Coins` : "—"}</SairaText>} />
          <Setting sairaOnly label="Reference" sub={detail.reference || detail.id || detail._id || "Unavailable"} />
          <Setting sairaOnly label="Date" sub={formatDate(detail.createdAt)} last={!detail.sender?.fullName && !detail.recipient?.fullName} />
          {detail.sender?.fullName && <Setting sairaOnly label="Sender" sub={detail.sender.fullName} last={!detail.recipient?.fullName} />}
          {detail.recipient?.fullName && <Setting sairaOnly label="Recipient" sub={detail.recipient.fullName} last />}
        </SettingsGroup>
        <Gap size={14} /><ActionButton label="Close" onPress={() => setDetail(null)} />
      </View></View>}
    </SafeAreaView>
  );
}

function makeStyles(p: UiPalette) {
  return StyleSheet.create({
    content: { paddingTop: 12, paddingBottom: 32 },
    filters: { gap: 8, paddingBottom: 10 },
    chip: { minHeight: 34, justifyContent: "center", paddingHorizontal: 12, borderRadius: RADIUS.global, borderWidth: 1, borderColor: p.line, backgroundColor: p.card },
    chipActive: { backgroundColor: p.primary, borderColor: p.primary },
    chipText: { fontSize: 12, color: p.text2 },
    chipTextActive: { color: p.onPrimary },
    skeleton: { width: 58, height: 13, borderRadius: 5 },
    error: { gap: 10, marginBottom: 12 },
    amountWrap: { alignItems: "flex-end", gap: 4 },
    detailBackdrop: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 10, backgroundColor: p.backdrop, alignItems: "center", justifyContent: "center", padding: 18 },
    detailCard: { width: "100%", maxWidth: 480, borderWidth: 1, borderRadius: RADIUS.global, padding: 16 },
    detailHeading: { flexDirection: "row", alignItems: "center", gap: 12 },
    detailTitle: { flex: 1, fontSize: 16, fontWeight: "600", color: p.text },
  });
}
