import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import { fonts, usePalette, type UiPalette } from "../ui";
import {
  ActionButton,
  Banner,
  SectionTitle,
  Setting,
  SettingsGroup,
} from "../settings/settings";
import { getGiftErrorMessage, giftsApi, type GiftRecord } from "../../lib/api/gifts.api";
import { BASE_URL } from "../../lib/api/client";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { giftsStore, useGiftsStore } from "../../lib/gifts/giftsStore";
import GiftStoreDialog, { type GiftDialogConfig } from "../gifts/GiftStoreDialog";
import { GiftArtwork } from "../gifts/GiftArtwork";
import { GiftSkeletonBlock } from "../gifts/GiftSkeletonBlock";

export type GiftData = GiftRecord;

interface Props {
  visible: boolean;
  onClose: () => void;
  recipientId?: string;
  recipientName?: string;
  groupId?: string;
  isGroup?: boolean;
  onGiftSent?: (
    gift: GiftData,
    note?: string,
    result?: Awaited<ReturnType<typeof giftsApi.send>>,
  ) => void;
}

const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");
const uri = (value?: string) =>
  !value
    ? undefined
    : /^https?:\/\//i.test(value)
      ? value
      : `${ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;
const keyFor = (gift: GiftData) => String(gift.id || gift._id || gift.slug);

export default function GiftStoreModal({
  visible,
  onClose,
  recipientId,
  recipientName = "Friend",
  groupId,
  isGroup = false,
  onGiftSent,
}: Props) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const s = useMemo(
    () => makeStyles(p, insets.top, insets.bottom),
    [p, insets.top, insets.bottom],
  );

  const store = useGiftsStore();
  const {
    catalog,
    categories,
    favorites,
    wallet,
    initialLoading,
    catalogLoading,
    categoriesLoading,
    loadingMore,
    hasMore,
    page,
    error,
  } = store;

  const [selectedCategory, setSelectedCategory] = useState("");
  const [search, setSearch] = useState("");
  const [selectedGift, setSelectedGift] = useState<GiftData | null>(null);
  const [giftNote, setGiftNote] = useState("");
  const [sending, setSending] = useState(false);
  const [dialog, setDialog] = useState<GiftDialogConfig | null>(null);

  const sendingRef = useRef(false);
  const pendingIdempotencyKey = useRef<{ signature: string; key: string } | null>(null);
  const skipInitialSearchEffect = useRef(true);
  const baseQueryRef = useRef({ category: selectedCategory, search });
  useEffect(() => {
    baseQueryRef.current = { category: selectedCategory, search };
  }, [selectedCategory, search]);

  const showGiftDialog = useCallback((title: string, message: string, buttons?: { text: string; style?: string; onPress?: () => void }[]) => {
    const normalized = title.toLowerCase();
    const tone: GiftDialogConfig["tone"] = /sent|claimed|success/.test(normalized) ? "success" : /failed|error|favorite/.test(normalized) ? "error" : /insufficient|wallet|daily bonus|invalid|recipient/.test(normalized) ? "warning" : /confirm/.test(normalized) ? "confirm" : "info";
    setDialog({ title, message, tone, actions: buttons?.map((button, index) => ({ label: button.text, kind: button.style === "cancel" || index === 0 && buttons.length > 1 ? "secondary" : "primary", onPress: button.onPress })) });
  }, []);

  const numColumns = windowWidth < 340 ? 2 : 3;
  const cardWidth = Math.floor(
    (Math.min(windowWidth, 640) - 32 - 10 * (numColumns - 1)) / numColumns,
  );

  useEffect(() => {
    if (!visible) {
      skipInitialSearchEffect.current = true;
      return;
    }
    giftsStore.startRealtime();
    void giftsStore.ensureBaseLoaded(baseQueryRef.current);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    if (skipInitialSearchEffect.current) {
      skipInitialSearchEffect.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void giftsStore.queryCatalog({
        category: selectedCategory,
        search,
        page: 1,
        append: false,
      });
    }, 280);
    return () => clearTimeout(timer);
  }, [visible, search, selectedCategory]);

  const walletBalance =
    wallet !== null ? (wallet.availableBalance ?? wallet.balance) : null;
  const toggleFavorite = useCallback(
    async (gift: GiftData) => {
      try {
        const next = await giftsStore.toggleFavorite(gift);
        setSelectedGift((prev) =>
          prev && keyFor(prev) === keyFor(gift)
            ? { ...prev, isFavorited: next }
            : prev,
        );
      } catch (err: unknown) {
        const msg = getGiftErrorMessage(err, "Could not update favorites.");
        showGiftDialog("Favorites", msg);
      }
    },
    [showGiftDialog],
  );

  const sendGift = async () => {
    if (!selectedGift || sending || sendingRef.current || walletBalance === null) {
      return;
    }
    if (!isGroup && !recipientId) {
      showGiftDialog("Invalid recipient", "This conversation has no valid recipient.");
      return;
    }
    if (isGroup && !groupId) {
      showGiftDialog("Invalid group", "This group has no valid ID.");
      return;
    }
    if (selectedGift.coinPrice > walletBalance) {
      setDialog({ title: "Insufficient Coins", message: `This gift costs ${selectedGift.coinPrice} Coins. Your available balance is ${walletBalance} Coins.`, tone: "warning", gift: { name: selectedGift.name, price: selectedGift.coinPrice, icon: selectedGift.icon } });
      return;
    }

    sendingRef.current = true;
    setSending(true);
    try {
      const signature = `${keyFor(selectedGift)}:${isGroup ? groupId : recipientId}:${giftNote.trim()}`;
      if (pendingIdempotencyKey.current?.signature !== signature) {
        // Reuse the key for identical retries; changed payloads require a fresh key.
        pendingIdempotencyKey.current = {
          signature,
          // eslint-disable-next-line react-hooks/purity
          key: `gift_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
        };
      }
      const result = await giftsStore.sendGift({
        ...(isGroup ? { groupId } : { recipientId }),
        giftId: selectedGift.id || selectedGift._id || selectedGift.slug,
        giftSlug: selectedGift.slug,
        personalMessage: giftNote.trim(),
        chatType: isGroup ? "group" : "direct",
        idempotencyKey: pendingIdempotencyKey.current.key,
      });
      onGiftSent?.(result.gift || selectedGift, giftNote.trim(), result);
      pendingIdempotencyKey.current = null;
      setDialog({ title: "Gift Sent!", message: "Your gift is on its way.", tone: "success", gift: { name: result.gift?.name || selectedGift.name, icon: (result.gift || selectedGift).icon }, recipient: recipientName, actions: [{ label: "Done", onPress: onClose }] });
      setSelectedGift(null);
      setGiftNote("");
    } catch (err: unknown) {
      const msg = getGiftErrorMessage(err, "Could not send this gift. Check your balance and try again.");
      showGiftDialog("Gift sending failed", msg, [{ text: "Close", style: "cancel" }, { text: "Retry", onPress: () => void sendGift() }]);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const confirmSendGift = () => {
    if (!selectedGift || sending) return;
    if (walletBalance === null) {
      showGiftDialog("Balance loading", "Please wait for your coin balance to load.");
      return;
    }
    if (selectedGift.coinPrice > walletBalance) {
      setDialog({ title: "Insufficient Coins", message: `This gift costs ${selectedGift.coinPrice} Coins. Your available balance is ${walletBalance} Coins.`, tone: "warning", gift: { name: selectedGift.name, price: selectedGift.coinPrice, icon: selectedGift.icon } });
      return;
    }
    setDialog({ title: "Confirm Gift", message: `Send this gift for ${selectedGift.coinPrice} Coins? You’ll have ${walletBalance - selectedGift.coinPrice} Coins remaining.`, tone: "confirm", gift: { name: selectedGift.name, price: selectedGift.coinPrice, icon: selectedGift.icon }, recipient: recipientName, actions: [{ label: "Cancel", kind: "secondary" }, { label: "Send Gift", onPress: () => void sendGift() }] });
  };

  const close = () => {
    setSelectedGift(null);
    setGiftNote("");
    onClose();
  };

  const chooseGift = (gift: GiftData) => {
    setSelectedGift(gift);
  };

  const filtered = useMemo(
    () =>
      catalog.filter(
        (gift) =>
          (!search.trim() ||
            `${gift.name} ${gift.description || ""} ${gift.slug}`
              .toLowerCase()
              .includes(search.toLowerCase())) &&
          (!selectedCategory ||
            gift.category?.toLowerCase() === selectedCategory.toLowerCase() ||
            gift.category?.toLowerCase() ===
              categories
                .find((c) => c.id === selectedCategory)
                ?.name.toLowerCase()),
      ),
    [catalog, search, selectedCategory, categories],
  );

  return (
    <>
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        style={s.root}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Header matching Settings / Account & Security */}
        <View style={s.header}>
          <Pressable
            onPress={close}
            style={({ pressed }) => [s.closeBtn, pressed && { opacity: 0.6 }]}
            accessibilityRole="button"
            accessibilityLabel="Close gift store"
          >
            <Ionicons name="close" size={20} color={p.text} />
          </Pressable>
          <View style={s.headerIcon}>
            <Ionicons name="gift-outline" size={20} color={p.primary} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <SairaText style={s.title} numberOfLines={1}>
              Send a gift
            </SairaText>
            <SairaText style={s.subtitle} numberOfLines={1}>
              To {recipientName}
            </SairaText>
          </View>
        </View>

        <FlatList
          key={`modal-cols-${numColumns}`}
          data={initialLoading && !catalog.length ? [] : filtered}
          keyExtractor={(item) => keyFor(item)}
          numColumns={numColumns}
          columnWrapperStyle={s.gridRow}
          contentContainerStyle={s.listContent}
          keyboardShouldPersistTaps="handled"
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (hasMore && !loadingMore && !catalogLoading) {
              void giftsStore.queryCatalog({
                category: selectedCategory,
                search,
                page: page + 1,
                append: true,
              });
            }
          }}
          ListHeaderComponent={
            <View>
              {!!error && (
                <View style={{ marginTop: 12 }}>
                  <Banner tone="danger" text={error} sairaOnly />
                </View>
              )}

              <View style={{ marginTop: 16 }}>
                <SectionTitle
                  title="Browse gifts"
                  icon="gift-outline"
                  hint={filtered.length ? `${filtered.length}` : undefined}
                  sairaOnly
                />
              </View>

              <View style={s.search}>
                <Ionicons name="search-outline" size={17} color={p.muted} />
                <SairaTextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search gifts"
                  placeholderTextColor={p.muted}
                  style={s.searchInput}
                />
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.categories}
              >
                {[{ id: "", name: "All" }, ...categories].map((item) => {
                  const active = selectedCategory === item.id;
                  return (
                    <Pressable
                      key={item.id || "all"}
                      onPress={() => setSelectedCategory(item.id)}
                      style={[s.category, active && s.selectedCategory]}
                    >
                      <SairaText
                        style={[
                          s.categoryText,
                          active && s.selectedCategoryText,
                        ]}
                      >
                        {item.name}
                        {item.id ? ` (${item.itemCount ?? item.count ?? 0})` : ""}
                      </SairaText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {categoriesLoading && !categories.length ? (
                <View style={[s.categories, { flexDirection: "row" }]}>
                  {[76, 88, 72, 84].map((width, index) => (
                    <GiftSkeletonBlock
                      key={index}
                      style={{ width, height: 36, borderRadius: RADIUS.global }}
                      baseColor={p.surface}
                      shimmerColor={alpha(p.text, 0.08)}
                    />
                  ))}
                </View>
              ) : null}

              {!!error && (
                <View style={{ marginTop: 8 }}>
                  <ActionButton
                    label="Try again"
                    icon="arrow-redo-outline"
                    variant="ghost"
                    onPress={() => void giftsStore.queryCatalog({ category: selectedCategory, search, page: 1 })}
                  />
                </View>
              )}

              {initialLoading && !catalog.length ? (
                <View style={s.skeletonGrid}>
                  {[0, 1, 2, 3, 4, 5].map((idx) => (
                    <View
                      key={idx}
                      style={[s.skeletonCard, { width: cardWidth }]}
                    >
                      <GiftSkeletonBlock style={s.skeletonArt} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />
                      <GiftSkeletonBlock style={s.skeletonLine} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          }
          ListEmptyComponent={
            initialLoading ? undefined : (
              <SettingsGroup compact>
                <Setting
                  sairaOnly
                  icon="gift-outline"
                  label="No gifts found"
                  sub="Try another keyword or category."
                  last
                />
              </SettingsGroup>
            )
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={s.skeletonGrid}>
                {[0, 1, 2].map((idx) => <View key={idx} style={[s.skeletonCard, { width: cardWidth }]}>
                  <GiftSkeletonBlock style={s.skeletonArt} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />
                  <GiftSkeletonBlock style={s.skeletonLine} baseColor={p.surface} shimmerColor={alpha(p.text, 0.08)} />
                </View>)}
              </View>
            ) : undefined
          }
          renderItem={({ item }) => {
            const active =
              keyFor(selectedGift || ({} as GiftData)) === keyFor(item);
            const fav =
              favorites.some((gift) => keyFor(gift) === keyFor(item)) ||
              Boolean(item.isFavorited);
            return (
              <View
                style={[
                  s.gift,
                  { width: cardWidth },
                  active && s.giftSelected,
                ]}
              >
                <Pressable
                  onPress={() => chooseGift(item)}
                  style={s.giftSelect}
                >
                  <View style={s.giftArt}>
                    <GiftArtwork sourceUri={uri(item.image)} style={s.giftImage} fallbackStyle={s.emoji} fallback={item.icon || "🎁"} />
                  </View>
                  <SairaText style={s.giftName} numberOfLines={1}>
                    {item.name}
                  </SairaText>
                  <SairaText style={s.price}>◉ {item.coinPrice}</SairaText>
                </Pressable>
                <Pressable
                  onPress={() => void toggleFavorite(item)}
                  style={s.heart}
                  hitSlop={8}
                >
                  <Ionicons
                    name={fav ? "heart" : "heart-outline"}
                    size={16}
                    color={fav ? p.danger : p.muted}
                  />
                </Pressable>
              </View>
            );
          }}
        />

        {selectedGift && (
          <View
            style={[s.selected, { paddingBottom: Math.max(insets.bottom, 12) }]}
          >
            <View style={s.selectedTop}>
              <GiftArtwork sourceUri={uri(selectedGift.image)} style={s.selectedImage} fallbackStyle={s.selectedEmoji} fallback={selectedGift.icon || "🎁"} />
              <View style={{ flex: 1 }}>
                <SairaText style={s.selectedName}>
                  {selectedGift.name}
                </SairaText>
                <SairaText style={s.subtitle}>
                  {selectedGift.category || "Gift"} · {selectedGift.coinPrice} Coins
                </SairaText>
              </View>
              <Pressable onPress={() => void toggleFavorite(selectedGift)}>
                <Ionicons
                  name={selectedGift.isFavorited ? "heart" : "heart-outline"}
                  size={20}
                  color={p.primary}
                />
              </Pressable>
            </View>
            <SairaTextInput
              value={giftNote}
              onChangeText={setGiftNote}
              placeholder="Add a message (optional)"
              placeholderTextColor={p.muted}
              maxLength={160}
              style={s.note}
            />
            <ActionButton
              label={
                walletBalance !== null &&
                selectedGift.coinPrice > walletBalance
                  ? `Need ${selectedGift.coinPrice - walletBalance} more Coins`
                  : `Send gift · ${selectedGift.coinPrice} Coins`
              }
              icon="paper-plane-outline"
              loading={sending}
              disabled={
                sending ||
                walletBalance === null
              }
              onPress={confirmSendGift}
            />
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
    <GiftStoreDialog config={dialog} onDismiss={() => setDialog(null)} />
    </>
  );
}

function makeStyles(p: UiPalette, top: number, _bottom: number) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: p.bg,
      paddingTop: Math.max(top, 8),
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 14,
      backgroundColor: p.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
    },
    closeBtn: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
    },
    headerIcon: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.14),
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      fontFamily: fonts.semiBold,
      fontSize: 18,
      lineHeight: 23,
      color: p.text,
    },
    subtitle: {
      fontFamily: fonts.regular,
      fontSize: 12,
      color: p.muted,
      marginTop: 1,
    },
    listContent: {
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 24,
    },
    search: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
    },
    searchInput: {
      flex: 1,
      color: p.text,
      fontFamily: fonts.regular,
      fontSize: 13,
      paddingVertical: 8,
    },
    categories: {
      gap: 8,
      paddingVertical: 12,
    },
    category: {
      minHeight: 36,
      borderWidth: 1,
      borderColor: p.line,
      borderRadius: RADIUS.global,
      paddingHorizontal: 12,
      backgroundColor: p.card,
      justifyContent: "center",
    },
    selectedCategory: {
      borderColor: p.primary,
      backgroundColor: p.primary,
    },
    categoryText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: p.text2,
    },
    selectedCategoryText: {
      color: p.onPrimary,
      fontFamily: fonts.semiBold,
    },
    gridRow: {
      gap: 10,
      marginBottom: 10,
    },
    gift: {
      borderWidth: 1,
      borderColor: p.line,
      borderRadius: RADIUS.global,
      backgroundColor: p.card,
      position: "relative",
      alignItems: "center",
      padding: 9,
    },
    giftSelected: {
      borderColor: p.primary,
      borderWidth: 2,
    },
    giftSelect: {
      alignItems: "center",
      width: "100%",
      gap: 4,
    },
    giftArt: {
      width: 56,
      height: 56,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    giftImage: {
      width: 44,
      height: 44,
    },
    emoji: {
      fontSize: 30,
      lineHeight: 38,
    },
    giftName: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      color: p.text,
      textAlign: "center",
      width: "100%",
    },
    price: {
      fontFamily: fonts.bold,
      fontSize: 11.5,
      color: p.primary,
    },
    heart: {
      position: "absolute",
      top: 5,
      right: 5,
      padding: 4,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    skeletonGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
      marginTop: 4,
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
    skeletonArt: {
      width: 52,
      height: 52,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    skeletonLine: {
      width: "75%",
      height: 11,
      borderRadius: RADIUS.full,
      backgroundColor: p.surface,
    },
    selected: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.line,
      backgroundColor: p.card,
      paddingHorizontal: 16,
      paddingTop: 12,
      gap: 10,
    },
    selectedTop: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    selectedImage: {
      width: 44,
      height: 44,
    },
    selectedEmoji: {
      fontSize: 32,
      width: 44,
      textAlign: "center",
    },
    selectedName: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.text,
    },
    note: {
      minHeight: 42,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.surface,
      borderRadius: RADIUS.global,
      paddingHorizontal: 12,
      color: p.text,
      fontFamily: fonts.regular,
      fontSize: 12.5,
    },
  });
}
