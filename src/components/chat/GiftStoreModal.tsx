import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useEffect, useState, useMemo } from "react";
import { View, Modal, StyleSheet, Pressable, ScrollView, FlatList, TextInput, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { Text, fonts, colors, MUTED, SURFACE, LINE, BG, secondaryFonts} from "../ui";
import { api, BASE_URL } from "../../lib/api/client";
import { GiftData } from "./GiftBubble";

const SERVER_ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");

interface GiftStoreModalProps {
  visible: boolean;
  onClose: () => void;
  recipientId?: string;
  recipientName?: string;
  groupId?: string;
  isGroup?: boolean;
  onGiftSent?: (gift: GiftData, note?: string) => void;
}

const CATEGORIES = [
  { id: "all", name: "All", icon: "sparkles" },
  { id: "love-romance", name: "Love", icon: "heart" },
  { id: "flowers-nature", name: "Flowers", icon: "rose" },
  { id: "animals", name: "Animals", icon: "paw" },
  { id: "pets", name: "Pets", icon: "fish" },
  { id: "birthday-celebration", name: "Birthday", icon: "gift" },
  { id: "luxury-rich", name: "Luxury", icon: "diamond" },
  { id: "fantasy-mythical", name: "Fantasy", icon: "flame" },
  { id: "food-treats", name: "Food", icon: "pizza" },
  { id: "drinks-party", name: "Drinks", icon: "beer" },
  { id: "gaming-esports", name: "Gaming", icon: "game-controller" },
  { id: "entertainment-music", name: "Music", icon: "musical-notes" },
  { id: "friendship", name: "Friendship", icon: "people" },
  { id: "festivals-holidays", name: "Festivals", icon: "balloon" },
  { id: "travel-landmarks", name: "Travel", icon: "airplane" },
  { id: "sports-fitness", name: "Sports", icon: "football" },
  { id: "fashion-beauty", name: "Fashion", icon: "shirt" },
  { id: "cars-vehicles", name: "Cars", icon: "car-sport" },
  { id: "space-galaxy", name: "Space", icon: "planet" },
  { id: "magic-spells", name: "Magic", icon: "color-wand" },
  { id: "animated", name: "Animated", icon: "flash" },
  { id: "emotional", name: "Emotional", icon: "happy" },
  { id: "achievements-awards", name: "Awards", icon: "trophy" },
  { id: "baby-kids", name: "Kids", icon: "body" },
  { id: "seasonal", name: "Seasonal", icon: "leaf" },
  { id: "limited-edition", name: "Limited", icon: "ribbon" },
];

export default function GiftStoreModal({
  visible,
  onClose,
  recipientId,
  recipientName = "Friend",
  groupId,
  isGroup = false,
  onGiftSent,
}: GiftStoreModalProps) {
  const [catalog, setCatalog] = useState<GiftData[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedGift, setSelectedGift] = useState<GiftData | null>(null);
  const [giftNote, setGiftNote] = useState("");
  const [sending, setSending] = useState(false);
  const [walletBalance, setWalletBalance] = useState(500);
  const [canClaimBonus, setCanClaimBonus] = useState(false);
  const [claimingBonus, setClaimingBonus] = useState(false);

  useEffect(() => {
    if (visible) {
      loadCatalog();
      loadWallet();
    } else {
      setSelectedGift(null);
      setGiftNote("");
    }
  }, [visible]);

  const loadCatalog = async () => {
    try {
      setLoading(true);
      const res = await api.get("/gifts?limit=600");
      if (res.data?.success && res.data?.data?.gifts) {
        setCatalog(res.data.data.gifts);
      }
    } catch (err) {
      console.warn("Failed to fetch gifts catalog:", err);
    } finally {
      setLoading(false);
    }
  };

  const loadWallet = async () => {
    try {
      const res = await api.get("/gifts/wallet/me");
      if (res.data?.success && res.data?.data) {
        setWalletBalance(res.data.data.balance ?? 500);
        setCanClaimBonus(!!res.data.data.canClaimDailyBonus);
      }
    } catch (err) {
      console.warn("Failed to fetch wallet info:", err);
    }
  };

  const handleClaimBonus = async () => {
    try {
      setClaimingBonus(true);
      const res = await api.post("/gifts/wallet/claim-daily-bonus");
      if (res.data?.success) {
        setWalletBalance(res.data.data.balance);
        setCanClaimBonus(false);
        Alert.alert("Success! 🎉", "You claimed your 100 free daily coins!");
      }
    } catch (err: any) {
      Alert.alert(
        "Notice",
        err.response?.data?.message || "Could not claim daily bonus right now."
      );
    } finally {
      setClaimingBonus(false);
    }
  };

  const filteredGifts = useMemo(() => {
    return catalog.filter((g) => {
      const matchesCat =
        activeCategory === "all" ||
        g.category?.toLowerCase() === activeCategory.toLowerCase();
      const matchesSearch =
        !search.trim() ||
        g.name.toLowerCase().includes(search.toLowerCase()) ||
        g.slug?.toLowerCase().includes(search.toLowerCase());
      return matchesCat && matchesSearch;
    });
  }, [catalog, activeCategory, search]);

  const handleSendGift = async () => {
    if (!selectedGift) return;

    if (walletBalance < selectedGift.coinPrice) {
      Alert.alert(
        "Insufficient Coins",
        `You need ${selectedGift.coinPrice} coins to send this gift, but your current balance is ${walletBalance} coins. Claim your free daily coins or top up.`
      );
      return;
    }

    try {
      setSending(true);
      const payload: any = {
        giftId: selectedGift.id,
        giftSlug: selectedGift.slug,
        note: giftNote.trim(),
        recipientId: !isGroup ? recipientId : undefined,
        groupId: isGroup ? groupId : undefined,
      };

      const res = await api.post("/gifts/send", payload);
      if (res.data?.success) {
        setWalletBalance((prev) => Math.max(0, prev - selectedGift.coinPrice));
        onGiftSent?.(selectedGift, giftNote.trim());
        Alert.alert(
          "Gift Sent! 🎁",
          `Sent ${selectedGift.name} to ${isGroup ? "the group" : recipientName}!`
        );
        onClose();
      }
    } catch (err: any) {
      Alert.alert(
        "Send Error",
        err.response?.data?.message || "Failed to send gift. Please try again."
      );
    } finally {
      setSending(false);
    }
  };

  const getFullImageUrl = (img?: string) => {
    if (!img) return "";
    if (img.startsWith("http")) return img;
    return `${SERVER_ORIGIN}${img.startsWith("/") ? "" : "/"}${img}`;
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <SairaText style={styles.title}>Gift Marketplace</SairaText>
            <SairaText style={styles.subtitle}>
              Send to {isGroup ? "Group" : recipientName} • 500+ Unique Gifts
            </SairaText>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={8}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close gift store"
          >
            <Ionicons name="close" size={24} color="#0f172a" />
          </Pressable>
        </View>

        {/* Wallet Banner */}
        <View style={styles.walletBar}>
          <View style={styles.walletLeft}>
            <SairaText style={styles.walletCoinIcon}>🪙</SairaText>
            <View>
              <SairaText style={styles.walletLabel}>My Coin Balance</SairaText>
              <SairaText style={styles.walletValue}>{walletBalance} Coins</SairaText>
            </View>
          </View>

          {canClaimBonus && (
            <Pressable
              onPress={handleClaimBonus}
              disabled={claimingBonus}
              style={styles.bonusBtn}
            >
              {claimingBonus ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <SairaText style={styles.bonusBtnText}>+100 Daily Bonus 🎁</SairaText>
              )}
            </Pressable>
          )}
        </View>

        {/* Search Input */}
        <View style={styles.searchContainer}>
          <Ionicons name="search" size={18} color={MUTED} />
          <SairaTextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search 500+ gifts (e.g. rose, lambo, ring)..."
            placeholderTextColor={MUTED}
            style={styles.searchInput}
          />
          {!!search && (
            <Pressable onPress={() => setSearch("")} hitSlop={6}>
              <Ionicons name="close-circle" size={16} color={MUTED} />
            </Pressable>
          )}
        </View>

        {/* Category Horizontal Scroll */}
        <View style={styles.categoriesWrapper}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoriesContent}
          >
            {CATEGORIES.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => setActiveCategory(cat.id)}
                  style={[styles.categoryChip, active && styles.categoryChipActive]}
                >
                  <SairaText
                    style={[
                      styles.categoryChipText,
                      active && styles.categoryChipTextActive,
                    ]}
                  >
                    {cat.name}
                  </SairaText>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Gifts Grid */}
        {loading ? (
          <View style={styles.loaderCenter}>
            <ActivityIndicator size="large" color={colors.primary} />
            <SairaText style={styles.loaderText}>Loading 500+ gifts catalog...</SairaText>
          </View>
        ) : (
          <FlatList
            data={filteredGifts}
            keyExtractor={(item) => item.id || item.slug || item.name}
            numColumns={3}
            contentContainerStyle={styles.gridContent}
            renderItem={({ item }) => {
              const isSelected =
                selectedGift?.id === item.id || selectedGift?.slug === item.slug;
              return (
                <Pressable
                  onPress={() => setSelectedGift(item)}
                  style={[
                    styles.gridItem,
                    isSelected && styles.gridItemSelected,
                  ]}
                >
                  <View style={styles.gridImageContainer}>
                    <Image
                      source={{ uri: getFullImageUrl(item.image) }}
                      style={styles.itemImage}
                      contentFit="contain"
                    />
                  </View>
                  <SairaText style={styles.itemName} numberOfLines={1}>
                    {item.name}
                  </SairaText>
                  <View style={styles.itemPriceRow}>
                    <SairaText style={styles.itemCoinIcon}>🪙</SairaText>
                    <SairaText style={styles.itemPriceText}>{item.coinPrice}</SairaText>
                  </View>
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Ionicons name="gift-outline" size={48} color={MUTED} />
                <SairaText style={styles.emptyText}>No gifts found</SairaText>
              </View>
            }
          />
        )}

        {/* Bottom Drawer for Selected Gift */}
        {selectedGift && (
          <View style={styles.selectedDrawer}>
            <View style={styles.selectedHeader}>
              <Image
                source={{ uri: getFullImageUrl(selectedGift.image) }}
                style={styles.selectedThumb}
                contentFit="contain"
              />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <SairaText style={styles.selectedName}>{selectedGift.name}</SairaText>
                <SairaText style={styles.selectedPrice}>
                  🪙 {selectedGift.coinPrice} Coins • {selectedGift.rarity?.toUpperCase() || "GIFT"}
                </SairaText>
              </View>
              <Pressable onPress={() => setSelectedGift(null)} hitSlop={8}>
                <Ionicons name="close" size={20} color={MUTED} />
              </Pressable>
            </View>

            <SairaTextInput
              value={giftNote}
              onChangeText={setGiftNote}
              placeholder="Add a sweet message note (optional)..."
              placeholderTextColor={MUTED}
              style={styles.noteInput}
              maxLength={150}
            />

            <Pressable
              onPress={handleSendGift}
              disabled={sending}
              style={[
                styles.sendBtn,
                walletBalance < selectedGift.coinPrice && styles.sendBtnDisabled,
              ]}
            >
              {sending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <SairaText style={styles.sendBtnText}>
                  {walletBalance < selectedGift.coinPrice
                    ? "Insufficient Coins (Need " + selectedGift.coinPrice + ")"
                    : `Send Gift • 🪙 ${selectedGift.coinPrice} Coins`}
                </SairaText>
              )}
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BG,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "ios" ? 54 : 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: LINE,
  },
  title: {
    fontSize: 20,
    fontFamily: fonts.bold,
    color: "#0f172a",
  },
  subtitle: {
    fontSize: 12,
    fontFamily: secondaryFonts.regular,
    color: MUTED,
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
  },
  walletBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#fffbeb",
    borderWidth: 1,
    borderColor: "#fde68a",
    marginHorizontal: 16,
    marginVertical: 10,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  walletLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  walletCoinIcon: {
    fontSize: 22,
  },
  walletLabel: {
    fontSize: 10,
    fontFamily: fonts.medium,
    color: "#b45309",
    textTransform: "uppercase",
  },
  walletValue: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: "#78350f",
  },
  bonusBtn: {
    backgroundColor: "#d97706",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  bonusBtnText: {
    color: "#ffffff",
    fontSize: 11,
    fontFamily: fonts.bold,
  },
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: SURFACE,
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 10 : 4,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: secondaryFonts.regular,
    color: "#0f172a",
  },
  categoriesWrapper: {
    marginBottom: 8,
  },
  categoriesContent: {
    paddingHorizontal: 16,
    gap: 8,
  },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: LINE,
  },
  categoryChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryChipText: {
    fontSize: 12,
    fontFamily: fonts.medium,
    color: "#475569",
  },
  categoryChipTextActive: {
    color: "#ffffff",
    fontFamily: fonts.bold,
  },
  gridContent: {
    paddingHorizontal: 12,
    paddingBottom: 120,
  },
  gridItem: {
    flex: 1 / 3,
    margin: 4,
    backgroundColor: SURFACE,
    borderRadius: 12,
    padding: 8,
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "transparent",
  },
  gridItemSelected: {
    borderColor: colors.primary,
    backgroundColor: "#eff6ff",
  },
  gridImageContainer: {
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  itemImage: {
    width: 54,
    height: 54,
  },
  itemName: {
    fontSize: 11,
    fontFamily: fonts.medium,
    color: "#0f172a",
    textAlign: "center",
  },
  itemPriceRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
    gap: 2,
  },
  itemCoinIcon: {
    fontSize: 10,
  },
  itemPriceText: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: "#d97706",
  },
  loaderCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 50,
  },
  loaderText: {
    marginTop: 12,
    fontSize: 13,
    color: MUTED,
    fontFamily: secondaryFonts.regular,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 60,
  },
  emptyText: {
    marginTop: 8,
    fontSize: 14,
    color: MUTED,
    fontFamily: fonts.medium,
  },
  selectedDrawer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 8,
    borderTopWidth: 1,
    borderTopColor: LINE,
  },
  selectedHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  selectedThumb: {
    width: 44,
    height: 44,
  },
  selectedName: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: "#0f172a",
  },
  selectedPrice: {
    fontSize: 12,
    fontFamily: fonts.medium,
    color: "#d97706",
  },
  noteInput: {
    backgroundColor: SURFACE,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    fontFamily: secondaryFonts.regular,
    color: "#0f172a",
    marginBottom: 12,
  },
  sendBtn: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  sendBtnDisabled: {
    backgroundColor: "#94a3b8",
  },
  sendBtnText: {
    color: "#ffffff",
    fontSize: 14,
    fontFamily: fonts.bold,
  },
});
