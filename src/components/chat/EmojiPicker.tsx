import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import emojiCatalog from "rn-emoji-keyboard/src/assets/emojis.json";
import {
  IconName,
  SURFACE,
  TEXT_2,
  MUTED,
  LINE,
  colors,
  secondaryFonts,
} from "../ui";

type CatKey =
  | "recent"
  | "smileys"
  | "gestures"
  | "hearts"
  | "nature"
  | "objects";

const CATEGORIES: { key: CatKey; icon: IconName; label: string }[] = [
  { key: "recent", icon: "time-outline", label: "Recent" },
  { key: "smileys", icon: "happy-outline", label: "Smileys" },
  { key: "gestures", icon: "hand-right-outline", label: "Gestures" },
  { key: "hearts", icon: "heart-outline", label: "Hearts" },
  { key: "nature", icon: "paw-outline", label: "Nature & food" },
  { key: "objects", icon: "bulb-outline", label: "Objects" },
];

const DATA: Record<Exclude<CatKey, "recent">, string[]> = {
  smileys: [
    "😀",
    "😃",
    "😄",
    "😁",
    "😆",
    "😅",
    "😂",
    "🤣",
    "😊",
    "😇",
    "🙂",
    "🙃",
    "😉",
    "😌",
    "😍",
    "🥰",
    "😘",
    "😗",
    "😙",
    "😚",
    "😋",
    "😛",
    "😜",
    "🤪",
    "😝",
    "🤑",
    "🤗",
    "🤭",
    "🤫",
    "🤔",
    "🤐",
    "🤨",
    "😐",
    "😑",
    "😶",
    "😏",
    "😒",
    "🙄",
    "😬",
    "🤥",
    "😎",
    "🤓",
    "🥳",
    "😴",
    "😢",
    "😭",
    "😤",
    "😡",
    "🤯",
    "😱",
    "😳",
    "🥺",
    "😔",
    "😞",
    "😟",
    "😕",
  ],
  gestures: [
    "👍",
    "👎",
    "👌",
    "✌️",
    "🤞",
    "🤟",
    "🤘",
    "🤙",
    "👈",
    "👉",
    "👆",
    "👇",
    "☝️",
    "👋",
    "🤚",
    "🖐️",
    "✋",
    "🖖",
    "👏",
    "🙌",
    "👐",
    "🤲",
    "🤝",
    "🙏",
    "💪",
    "✍️",
    "💅",
    "🤳",
    "👀",
    "👂",
    "👃",
    "🧠",
  ],
  hearts: [
    "❤️",
    "🧡",
    "💛",
    "💚",
    "💙",
    "💜",
    "🖤",
    "🤍",
    "🤎",
    "💔",
    "❣️",
    "💕",
    "💞",
    "💓",
    "💗",
    "💖",
    "💘",
    "💝",
    "💟",
    "✨",
    "🔥",
    "💯",
    "💥",
    "💫",
    "⭐",
    "🌟",
    "🎉",
    "🎊",
    "🎈",
    "🎂",
    "🎁",
    "🌈",
  ],
  nature: [
    "🐶",
    "🐱",
    "🐭",
    "🐹",
    "🐰",
    "🦊",
    "🐻",
    "🐼",
    "🐨",
    "🐯",
    "🦁",
    "🐮",
    "🐷",
    "🐸",
    "🐵",
    "🐔",
    "🐧",
    "🐦",
    "🦋",
    "🌸",
    "🌹",
    "🌻",
    "🌴",
    "🌞",
    "🍎",
    "🍌",
    "🍉",
    "🍇",
    "🍓",
    "🍕",
    "🍔",
    "🍟",
    "🌭",
    "🍿",
    "🍩",
    "🍪",
    "☕",
    "🍺",
    "🥤",
    "🍫",
  ],
  objects: [
    "⚽",
    "🏀",
    "🏈",
    "⚾",
    "🎾",
    "🏏",
    "🎮",
    "🎯",
    "🎲",
    "🎸",
    "🎤",
    "🎧",
    "🎬",
    "📷",
    "📱",
    "💻",
    "⌚",
    "💡",
    "📚",
    "✏️",
    "📌",
    "🔑",
    "🏆",
    "🚗",
    "✈️",
    "🏠",
    "⏰",
    "💰",
    "📞",
    "✉️",
    "🔔",
    "🔒",
  ],
};

const normalizeSearchText = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const SEARCHABLE_EMOJIS = emojiCatalog.flatMap((category) =>
  category.data.map((item) => ({
    emoji: item.emoji,
    searchText: normalizeSearchText(`${category.title} ${item.name} ${(item.keywords || []).join(" ")}`),
  })),
);

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

type Props = {
  recent: string[];
  /** composer ka current text, upar ek chhota preview dikhane ke liye */
  preview?: string;
  onPick: (emoji: string) => void;
  onBackspace: () => void;
};

export default function EmojiPicker({
  recent,
  preview,
  onPick,
  onBackspace,
}: Props) {
  const [cat, setCat] = useState<CatKey>(recent.length ? "recent" : "smileys");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!searchOpen) return;
    const focusTimer = setTimeout(() => searchInputRef.current?.focus(), 60);
    return () => clearTimeout(focusTimer);
  }, [searchOpen]);

  const openSearch = useCallback(() => {
    if (searchOpen) {
      setSearchOpen(false);
      setSearchQuery("");
      Keyboard.dismiss();
      return;
    }
    setSearchOpen(true);
  }, [searchOpen]);

  const closeSearch = useCallback(() => {
    setSearchQuery("");
    setSearchOpen(false);
    Keyboard.dismiss();
  }, []);

  const selectCategory = useCallback((category: CatKey) => {
    setCat(category);
    setSearchQuery("");
    setSearchOpen(false);
    Keyboard.dismiss();
  }, []);

  const list = useMemo(
    () => (cat === "recent" ? recent : DATA[cat]),
    [cat, recent],
  );

  const searchResults = useMemo(() => {
    const query = normalizeSearchText(searchQuery.trim());
    if (!query) return [];
    return SEARCHABLE_EMOJIS.filter((item) => item.searchText.includes(query)).map((item) => item.emoji);
  }, [searchQuery]);

  const visibleList = searchOpen && searchQuery.trim() ? searchResults : list;

  return (
    <View>
      {/* Typed text preview */}
      <View style={s.previewRow}>
        <SairaText
          style={[s.previewText, !preview && { color: MUTED }]}
          numberOfLines={1}
        >
          {preview || "Emoji chuno, message me add ho jayega"}
        </SairaText>
        <Pressable
          onPress={onBackspace}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Delete last character"
          style={s.backBtn}
        >
          <Ionicons name="backspace-outline" size={20} color={TEXT_2} />
        </Pressable>
      </View>

      {/* Category tabs */}
      <View style={s.tabs}>
        {CATEGORIES.map((c) => {
          const on = c.key === cat;
          const disabled = c.key === "recent" && recent.length === 0;
          return (
            <Pressable
              key={c.key}
              onPress={() => !disabled && selectCategory(c.key)}
              accessibilityRole="tab"
              accessibilityLabel={c.label}
              accessibilityState={{ selected: on, disabled }}
              style={[s.tab, on && s.tabOn, disabled && { opacity: 0.3 }]}
            >
              <Ionicons
                name={c.icon}
                size={19}
                color={on ? colors.primary : MUTED}
              />
            </Pressable>
          );
        })}
        <Pressable
          onPress={openSearch}
          accessibilityRole="tab"
          accessibilityLabel={searchOpen ? "Close emoji search" : "Search emojis"}
          accessibilityState={{ selected: searchOpen }}
          style={[s.tab, searchOpen && s.tabOn]}
        >
          <Ionicons
            name={searchOpen ? "close" : "search-outline"}
            size={19}
            color={searchOpen ? colors.primary : MUTED}
          />
        </Pressable>
      </View>

      {searchOpen && (
        <View style={s.searchWrap}>
          <Ionicons name="search-outline" size={17} color={MUTED} />
          <TextInput
            ref={searchInputRef}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search emojis"
            placeholderTextColor={MUTED}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search emojis by name or keyword"
            style={s.searchInput}
          />
          {!!searchQuery && (
            <Pressable
              onPress={closeSearch}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear emoji search"
              style={s.clearSearch}
            >
              <Ionicons name="close-circle" size={18} color={MUTED} />
            </Pressable>
          )}
        </View>
      )}

      {/* Grid */}
      <ScrollView
        style={{ maxHeight: 250 }}
        contentContainerStyle={s.grid}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {visibleList.length ? visibleList.map((e, i) => (
          <Pressable
            key={`${e}-${i}`}
            onPress={() => { Keyboard.dismiss(); onPick(e); }}
            accessibilityRole="button"
            accessibilityLabel={`Emoji ${e}`}
            style={({ pressed }) => [
              s.cell,
              pressed && { backgroundColor: SURFACE },
            ]}
          >
            <SairaText style={s.emoji}>{e}</SairaText>
          </Pressable>
        )) : searchOpen && searchQuery.trim() ? (
          <View style={s.emptySearch}>
            <Ionicons name="search-outline" size={22} color={MUTED} />
            <SairaText style={s.emptySearchText}>No emojis found</SairaText>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  previewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 12,
    marginBottom: 10,
    paddingLeft: 14,
    paddingRight: 8,
    height: 44,
    borderRadius: RADIUS.global,
    backgroundColor: SURFACE,
  },
  previewText: {
    flex: 1,
    fontFamily: secondaryFonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: "#111827",
    includeFontPadding: false,
  },
  backBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  tabs: {
    flexDirection: "row",
    justifyContent: "space-around",
    marginHorizontal: 6,
    marginBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: LINE,
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    height: 42,
    marginHorizontal: 12,
    marginBottom: 8,
    paddingHorizontal: 12,
    borderRadius: RADIUS.global,
    backgroundColor: SURFACE,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: "100%",
    paddingVertical: 0,
    color: TEXT_2,
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
  },
  clearSearch: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  emptySearch: {
    width: "100%",
    minHeight: 110,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  emptySearchText: {
    color: MUTED,
    fontFamily: secondaryFonts.medium,
    fontSize: 13,
  },
  tab: {
    flex: 1,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabOn: { borderBottomColor: colors.primary },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 6,
    paddingBottom: 6,
  },
  cell: {
    width: `${100 / 8}%`,
    height: 44,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  emoji: { fontSize: 25, lineHeight: 32 },
});
