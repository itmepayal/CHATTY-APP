import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, { useRef, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  LayoutAnimation,
  Platform,
  Pressable,
  UIManager,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePalette } from "../ui";
import { useTheme } from "../../theme/theme";
import { s } from "../../styles/settings/setting-header.styles";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Props = {
  title: string;
  subtitle: string;
  query: string;
  onChangeQuery: (v: string) => void;
  onBell: () => void;
  bellDot?: boolean;
  bellCount?: number;
  searchPlaceholder?: string;
  searchAccessibilityLabel?: string;
  sairaOnly?: boolean;
  showSearch?: boolean;
  showBell?: boolean;
  onBack?: () => void;
};

export function SettingsHeader({
  title,
  subtitle,
  query,
  onChangeQuery,
  onBell,
  bellDot,
  bellCount,
  searchPlaceholder = "Search settings",
  searchAccessibilityLabel = "Search settings",
  sairaOnly = false,
  showSearch = true,
  showBell = true,
  onBack,
}: Props) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const palette = usePalette();
  const [searchOpen, setSearchOpen] = useState(Boolean(query));
  const [reduceMotion, setReduceMotion] = useState(false);
  const inputRef = useRef<React.ElementRef<typeof SairaTextInput>>(null);

  React.useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const toggleSearch = () => {
    if (!reduceMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    if (searchOpen) {
      setSearchOpen(false);
      onChangeQuery("");
      Keyboard.dismiss();
    } else {
      setSearchOpen(true);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const hasCount = typeof bellCount === "number" && bellCount > 0;
  const badgeLabel = hasCount
    ? bellCount > 99
      ? "99+"
      : String(Math.floor(bellCount))
    : "";

  return (
    <View
      style={[
        s.wrap,
        {
          paddingTop: insets.top + 6,
          backgroundColor: colors.background,
          borderBottomColor: colors.hairline,
        },
      ]}
    >
      <View style={s.topRow}>
        {onBack && (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={6}
            style={({ pressed }) => [
              s.iconBtn,
              {
                backgroundColor: pressed ? palette.pressed : palette.surface,
                borderColor: colors.hairline,
                marginRight: 12,
              },
            ]}
          >
            <Ionicons name="chevron-back" size={20} color={palette.text} />
          </Pressable>
        )}
        <View style={s.titleBlock}>
          <SairaText
            style={[s.title, { color: palette.text }]}
            numberOfLines={1}
            accessibilityRole="header"
          >
            {title}
          </SairaText>
          <SairaText
            style={[s.subtitle, sairaOnly && { fontFamily: "Saira_400Regular" }, { color: palette.muted }]}
            numberOfLines={1}
          >
            {subtitle}
          </SairaText>
        </View>

        <View style={s.actions}>
          {showSearch && (
          <Pressable
            onPress={toggleSearch}
            accessibilityRole="button"
            accessibilityLabel={searchOpen ? `Close ${searchAccessibilityLabel.toLowerCase()}` : searchAccessibilityLabel}
            hitSlop={6}
            style={({ pressed }) => [
              s.iconBtn,
              {
                backgroundColor: pressed ? palette.pressed : palette.surface,
                borderColor: colors.hairline,
              },
            ]}
          >
            <Ionicons
              name={searchOpen ? "close" : "search"}
              size={19}
              color={palette.text}
            />
          </Pressable>
          )}
          {showBell && (
          <Pressable
            onPress={onBell}
            accessibilityRole="button"
            accessibilityLabel={
              hasCount
                ? `Notifications, ${badgeLabel} unread`
                : bellDot
                  ? "Notifications, new activity"
                  : "Notifications"
            }
            hitSlop={6}
            style={({ pressed }) => [
              s.iconBtn,
              {
                backgroundColor: pressed ? palette.pressed : palette.surface,
                borderColor: colors.hairline,
              },
            ]}
          >
            <Ionicons
              name="notifications-outline"
              size={19}
              color={palette.text}
            />
            {hasCount ? (
              <View
                style={[
                  s.badge,
                  { backgroundColor: colors.error, borderColor: colors.background },
                ]}
              >
                <SairaText style={s.badgeText}>{badgeLabel}</SairaText>
              </View>
            ) : bellDot ? (
              <View
                style={[
                  s.dot,
                  { backgroundColor: colors.error, borderColor: colors.background },
                ]}
              />
            ) : null}
          </Pressable>
          )}
        </View>
      </View>

      {searchOpen && (
        <View
          style={[
            s.search,
            {
              backgroundColor: colors.input,
              borderColor: colors.hairline,
            },
          ]}
        >
          <Ionicons name="search" size={17} color={palette.muted} />
          <SairaTextInput
            ref={inputRef}
            value={query}
            onChangeText={onChangeQuery}
            placeholder={searchPlaceholder}
            placeholderTextColor={palette.muted}
            selectionColor={palette.primary}
            cursorColor={palette.primary}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            accessibilityLabel={searchAccessibilityLabel}
            style={[s.input, sairaOnly && { fontFamily: "Saira_400Regular" }, { color: palette.text }]}
          />
          {query.length > 0 && (
            <Pressable
              onPress={() => onChangeQuery("")}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={palette.muted} />
            </Pressable>
          )}
        </View>
      )}

    </View>
  );
}
