import { SairaText, SairaTextInput } from "./SairaText";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  View,
  Text as RNText,
  TextInput as RNTextInput,
  TextProps,
  TextInputProps,
  Pressable,
  ScrollView,
  Modal,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Animated,
  Easing,
  AccessibilityInfo,
  NativeSyntheticEvent,
  NativeScrollEvent,
  StyleProp,
  TextStyle,
  ViewStyle,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { Image as ExpoImage } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { makeUseStyles, useTheme } from "../../theme/theme";
import { alpha } from "../../theme/theme";
import {
  AppColors,
  colors as brandColors,
  fontFamilies,
  fonts,
  primaryFonts,
  secondaryFonts,
} from "../../theme/themes";
import { RADIUS, radius } from "../../theme/radius";

export { fontFamilies, fonts, primaryFonts, secondaryFonts };
export const colors = brandColors;
export const BG = "#FFFFFF";
export const SURFACE = "#F3F4F8";
export const TEXT = "#0F172A";
export const TEXT_2 = "#475569";
export const MUTED = "#94A3B8";
export const LINE = "#ECEEF3";
export const ONLINE = "#16A34A";
export const DANGER = "#DC2626";
export const PRESSED = "#F7F8FB";

export const space = {
  screen: 16,
  row: 12,
  gap: 8,
};

export { radius } from "../../theme/radius";

export type IconName = keyof typeof Ionicons.glyphMap;
export type Tint = [string, string];

export const readableOn = (
  hex: string,
  darkText = "#0F172A",
  lightText = "#FFFFFF",
): string => {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 150 ? darkText : lightText;
};

const buildPalette = (c: AppColors) => ({
  bg: c.background,
  card: c.card,
  surface: alpha(c.text, 0.06),
  pressed: alpha(c.text, 0.04),
  line: c.hairline,
  text: c.ink,
  text2: c.subtle,
  muted: c.muted,
  online: c.online,
  danger: c.error,
  dangerBg: alpha(c.error, 0.14),
  primary: c.primary,
  onPrimary: readableOn(c.primary, c.ink, c.white),
  onDanger: readableOn(c.error, c.ink, c.white),
  backdrop: alpha(readableOn(c.background, c.ink, c.white), 0.5),
  isDarkBg: readableOn(c.background, c.ink, c.white) === c.white,
});

export type UiPalette = ReturnType<typeof buildPalette>;

export function usePalette(): UiPalette {
  const { colors: c, name } = useTheme();
  return useMemo(() => buildPalette(c), [name]);
}

const useStyles = makeUseStyles((t) => {
  const p = buildPalette(t.colors);
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: p.bg },

    top: {
      backgroundColor: p.bg,
      paddingBottom: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: "transparent",
    },
    topCompact: { paddingBottom: 8 },
    topScrolled: { borderBottomColor: p.line },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: space.screen,
      paddingTop: 8,
      paddingBottom: 12,
    },
    headerCompact: { paddingTop: 4, paddingBottom: 8 },
    headerText: { flex: 1 },
    title: {
      fontFamily: fonts.bold,
      fontSize: 22,
      lineHeight: 30,
      color: p.text,
      letterSpacing: -0.3,
      includeFontPadding: false,
    },
    subtitle: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },
    headerActions: { flexDirection: "row", gap: space.gap },
    iconBtn: {
      width: 38,
      height: 38,
      borderRadius: radius.control,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    iconBtnPressed: { backgroundColor: p.line },
    bellDot: {
      position: "absolute",
      top: 9,
      right: 10,
      width: 8,
      height: 8,
      borderRadius: RADIUS.full,
      backgroundColor: p.danger,
      borderWidth: 1.5,
      borderColor: p.bg,
    },
    bellBadge: {
      position: "absolute",
      top: -4,
      right: -4,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: RADIUS.global,
      backgroundColor: p.danger,
      borderWidth: 1.5,
      borderColor: p.bg,
      alignItems: "center",
      justifyContent: "center",
    },
    bellBadgeText: {
      fontFamily: fonts.bold,
      fontSize: 9.5,
      lineHeight: 12,
      color: p.onDanger,
      includeFontPadding: false,
    },

    search: {
      flexDirection: "row",
      alignItems: "center",
      marginHorizontal: space.screen,
      height: 42,
      paddingHorizontal: 12,
      borderRadius: radius.control,
      backgroundColor: p.surface,
      borderWidth: 1.5,
      borderColor: "transparent",
      gap: space.gap,
    },
    searchFocused: { backgroundColor: p.bg, borderColor: p.primary },
    searchInput: {
      flex: 1,
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      color: p.text,
      paddingVertical: 0,
      includeFontPadding: false,
    },

    tabsScroll: { flexGrow: 0 },
    tabs: {
      gap: space.gap,
      paddingHorizontal: space.screen,
      paddingTop: 12,
    },
    tab: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 14,
      height: 32,
      borderRadius: radius.pill,
      backgroundColor: p.surface,
    },
    tabOn: { backgroundColor: p.primary },
    tabText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 17,
      color: p.text2,
      includeFontPadding: false,
    },
    tabTextOn: { color: p.onPrimary, fontFamily: fonts.semiBold },
    tabCount: {
      minWidth: 18,
      height: 18,
      borderRadius: RADIUS.global,
      paddingHorizontal: 5,
      marginLeft: 6,
      backgroundColor: p.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    tabCountDanger: { backgroundColor: p.danger },
    tabCountOn: { backgroundColor: p.onPrimary },
    tabCountText: {
      fontFamily: fonts.bold,
      fontSize: 10,
      lineHeight: 14,
      color: p.onPrimary,
      includeFontPadding: false,
    },

    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      paddingHorizontal: space.screen,
      paddingTop: 16,
      paddingBottom: 6,
    },
    sectionTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 10,
      lineHeight: 14,
      color: p.muted,
      letterSpacing: 0.9,
      textTransform: "uppercase",
      includeFontPadding: false,
    },
    sectionCount: {
      fontFamily: fonts.semiBold,
      fontSize: 10,
      lineHeight: 14,
      color: p.muted,
      includeFontPadding: false,
    },

    strip: { paddingTop: 16, paddingLeft: space.screen },
    stripHeading: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingRight: space.screen,
    },
    stripRow: { paddingTop: 10, paddingRight: space.screen, gap: 14 },
    stripItem: { alignItems: "center", width: 54 },
    stripName: {
      fontFamily: fonts.medium,
      fontSize: 10.5,
      lineHeight: 15,
      color: p.text2,
      marginTop: 5,
      includeFontPadding: false,
    },

    row: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: space.screen,
      paddingVertical: space.row,
    },
    rowPressed: { backgroundColor: p.pressed },
    rowBody: { flex: 1, minWidth: 0, marginLeft: 12 },
    rowTop: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    rowBottom: { flexDirection: "row", alignItems: "center", marginTop: 2 },
    name: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 14,
      lineHeight: 20,
      color: p.text,
      marginRight: 8,
      includeFontPadding: false,
    },
    nameStrong: { fontFamily: fonts.semiBold },
    nameDanger: { color: p.danger },
    time: {
      fontFamily: secondaryFonts.regular,
      fontSize: 10.5,
      lineHeight: 15,
      color: p.muted,
      includeFontPadding: false,
    },
    timeStrong: { fontFamily: secondaryFonts.semiBold, color: p.primary },
    preview: {
      flex: 1,
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: p.muted,
      includeFontPadding: false,
    },
    previewStrong: { fontFamily: secondaryFonts.medium, color: p.text2 },
    previewAccent: { fontFamily: secondaryFonts.medium, color: p.primary },
    meta: { flexDirection: "row", alignItems: "center", marginLeft: 8, gap: 6 },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: p.line,
      marginLeft: 76,
      marginRight: space.screen,
    },
    captionLine: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      marginTop: 2,
    },
    caption: {
      fontFamily: secondaryFonts.regular,
      fontSize: 10.5,
      lineHeight: 15,
      color: p.muted,
      includeFontPadding: false,
    },
    captionOnline: { color: p.online },

    avatar: { alignItems: "center", justifyContent: "center" },
    avatarText: { fontFamily: fonts.bold, includeFontPadding: false },
    onlineDot: {
      position: "absolute",
      right: 0,
      bottom: 0,
      width: 13,
      height: 13,
      borderRadius: RADIUS.full,
      backgroundColor: p.online,
      borderWidth: 2.5,
      borderColor: p.bg,
    },

    badge: {
      minWidth: 19,
      height: 19,
      borderRadius: RADIUS.global,
      paddingHorizontal: 5,
      backgroundColor: p.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    badgeMuted: { backgroundColor: p.muted },
    badgeText: {
      fontFamily: fonts.bold,
      fontSize: 10,
      lineHeight: 14,
      color: p.onPrimary,
      includeFontPadding: false,
    },

    empty: { alignItems: "center", paddingTop: 60, paddingHorizontal: 40 },
    emptyIcon: {
      width: 64,
      height: 64,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    emptyTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      lineHeight: 21,
      color: p.text,
      marginTop: 14,
      textAlign: "center",
      includeFontPadding: false,
    },
    emptySub: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 18,
      color: p.muted,
      textAlign: "center",
      marginTop: 4,
      includeFontPadding: false,
    },

    fab: {
      position: "absolute",
      right: space.screen,
      bottom: 20,
      width: 52,
      height: 52,
      borderRadius: radius.fab,
      backgroundColor: p.primary,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: p.primary,
      shadowOpacity: 0.3,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: 7,
    },

    button: {
      height: 48,
      borderRadius: radius.control,
      backgroundColor: p.primary,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 20,
    },
    buttonText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      lineHeight: 19,
      color: p.onPrimary,
      includeFontPadding: false,
    },
    fieldLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 10,
      lineHeight: 14,
      color: p.text2,
      letterSpacing: 0.9,
      textTransform: "uppercase",
      marginBottom: 8,
      includeFontPadding: false,
    },
    field: {
      minHeight: 46,
      borderWidth: 1,
      borderColor: p.line,
      borderRadius: radius.control,
      paddingHorizontal: 12,
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      lineHeight: 18,
      color: p.text,
      backgroundColor: p.surface,
      includeFontPadding: false,
    },

    backdrop: {
      ...StyleSheet.absoluteFill,
      backgroundColor: p.backdrop,
    },
    sheetRoot: { flex: 1, justifyContent: "flex-end" },
    sheet: {
      backgroundColor: p.card,
      borderTopLeftRadius: radius.sheet,
      borderTopRightRadius: radius.sheet,
      paddingHorizontal: 8,
      paddingTop: 10,
    },
    grabber: {
      alignSelf: "center",
      width: 36,
      height: 4,
      borderRadius: RADIUS.full,
      backgroundColor: p.line,
      marginBottom: 12,
    },
    sheetHeader: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 12,
    },
    sheetHeaderText: { flex: 1, marginLeft: 12 },
    sheetName: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 20,
      color: p.text,
      includeFontPadding: false,
    },
    sheetSub: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },
    sheetDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: p.line,
      marginVertical: 10,
      marginHorizontal: 12,
    },
    action: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.control,
    },
    actionIcon: {
      width: 34,
      height: 34,
      borderRadius: radius.pill,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    actionIconPrimary: { backgroundColor: alpha(p.primary, 0.12) },
    actionIconDanger: { backgroundColor: p.dangerBg },
    actionTextWrap: { flex: 1, minWidth: 0, marginLeft: 12 },
    actionText: {
      fontFamily: fonts.medium,
      fontSize: 13.5,
      lineHeight: 20,
      color: p.text,
      includeFontPadding: false,
    },
    actionSub: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
      marginTop: 1,
      includeFontPadding: false,
    },
    actionTextDanger: { color: p.danger },
  });
});

// Shared text primitives default to the reading font; display styles opt into Saira.
const DEFAULT_TEXT_FONT: TextStyle = { fontFamily: secondaryFonts.regular };

export const Text = ({ style, ...props }: TextProps) => (
  <RNText maxFontSizeMultiplier={1.1} {...props} style={[DEFAULT_TEXT_FONT, style]} />
);

export const TextInput = ({ style, ...props }: TextInputProps) => (
  <RNTextInput
    maxFontSizeMultiplier={1.1}
    {...props}
    style={[DEFAULT_TEXT_FONT, style]}
  />
);

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();

export function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
  }, []);
  return reduce;
}

export function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = e.nativeEvent.contentOffset.y > 4;
    setScrolled((prev) => (prev === next ? prev : next));
  }, []);
  return { scrolled, onScroll };
}

export function Screen({ children }: { children: React.ReactNode }) {
  const s = useStyles();
  const p = usePalette();
  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      {children}
    </SafeAreaView>
  );
}

export function ScreenTop({
  title,
  subtitle,
  actions,
  scrolled,
  compact = false,
  children,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  scrolled: boolean;
  compact?: boolean;
  children?: React.ReactNode;
}) {
  const s = useStyles();
  return (
    <View style={[s.top, compact && s.topCompact, scrolled && s.topScrolled]}>
      <View style={[s.header, compact && s.headerCompact]}>
        <View style={s.headerText}>
          <Text style={s.title}>{title}</Text>
          <Text style={s.subtitle}>{subtitle}</Text>
        </View>
        <View style={s.headerActions}>{actions}</View>
      </View>
      {children}
    </View>
  );
}

export function HeaderButton({
  icon,
  label,
  onPress,
  color,
  dot,
  badgeCount,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  dot?: boolean;
  badgeCount?: number;
}) {
  const s = useStyles();
  const p = usePalette();
  const hasCount = typeof badgeCount === "number" && badgeCount > 0;
  const badgeLabel = hasCount
    ? badgeCount > 99
      ? "99+"
      : String(Math.floor(badgeCount))
    : "";

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={
        hasCount ? `${label}, ${badgeLabel} unread` : label
      }
      style={({ pressed }) => [s.iconBtn, pressed && s.iconBtnPressed]}
    >
      <Ionicons name={icon} size={19} color={color ?? p.text} />
      {hasCount ? (
        <View style={s.bellBadge}>
          <Text style={s.bellBadgeText}>{badgeLabel}</Text>
        </View>
      ) : dot ? (
        <View style={s.bellDot} />
      ) : null}
    </Pressable>
  );
}

export function SearchBar({
  value,
  onChangeText,
  placeholder,
  label,
  autoFocus,
  style,
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  label: string;
  autoFocus?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const s = useStyles();
  const p = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[s.search, focused && s.searchFocused, style]}>
      <Ionicons name="search" size={17} color={focused ? p.primary : p.muted} />
      <SairaTextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        placeholderTextColor={p.muted}
        style={s.searchInput}
        returnKeyType="search"
        autoCorrect={false}
        autoFocus={autoFocus}
        accessibilityLabel={label}
      />
      {value.length > 0 && (
        <Pressable
          onPress={() => onChangeText("")}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
        >
          <Ionicons name="close-circle" size={17} color={p.muted} />
        </Pressable>
      )}
    </View>
  );
}

export function TabPills<T extends string>({
  tabs,
  active,
  onChange,
  badges,
  badgeTone = "primary",
  contentContainerStyle,
}: {
  tabs: readonly T[];
  active: T;
  onChange: (t: T) => void;
  badges?: Partial<Record<T, number>>;
  badgeTone?: "primary" | "danger";
  contentContainerStyle?: StyleProp<ViewStyle>;
}) {
  const s = useStyles();
  const p = usePalette();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={s.tabsScroll}
      contentContainerStyle={[s.tabs, contentContainerStyle]}
    >
      {tabs.map((t) => {
        const on = t === active;
        const count = badges?.[t] ?? 0;
        const danger = badgeTone === "danger";
        return (
          <Pressable
            key={t}
            onPress={() => onChange(t)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[s.tab, on && s.tabOn]}
          >
            <Text style={[s.tabText, on && s.tabTextOn]}>{t}</Text>
            {count > 0 && (
              <View
                style={[
                  s.tabCount,
                  danger && s.tabCountDanger,
                  on && s.tabCountOn,
                ]}
              >
                <Text
                  style={[
                    s.tabCountText,
                    danger && { color: p.onDanger },
                    on && { color: p.primary },
                  ]}
                >
                  {count}
                </Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export const listContentStyle = { paddingBottom: 100, flexGrow: 1 };

export function SectionHeader({
  title,
  count,
}: {
  title: string;
  count?: number;
}) {
  const s = useStyles();
  return (
    <View style={s.sectionHeader}>
      <Text style={s.sectionTitle}>{title}</Text>
      {count !== undefined && <Text style={s.sectionCount}>{count}</Text>}
    </View>
  );
}

export const Separator = () => {
  const s = useStyles();
  return <View style={s.separator} />;
};

export function StripSection({
  title,
  right,
  sectionStyle,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  sectionStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const s = useStyles();
  return (
    <View style={[s.strip, sectionStyle]}>
      <View style={s.stripHeading}>
        <Text style={s.sectionTitle}>{title}</Text>
        {right}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.stripRow}
      >
        {children}
      </ScrollView>
    </View>
  );
}

export function StripItem({
  avatar,
  label,
  labelStyle,
  onPress,
  accessibilityLabel,
}: {
  avatar: React.ReactNode;
  label: string;
  labelStyle?: StyleProp<TextStyle>;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  const s = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={s.stripItem}
    >
      {avatar}
      <Text style={[s.stripName, labelStyle]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Avatar({
  name,
  uri,
  icon,
  tint,
  size = 48,
  online,
  sairaOnly = false,
}: {
  name?: string;
  uri?: string | null;
  icon?: IconName;
  tint: Tint;
  size?: number;
  online?: boolean;
  sairaOnly?: boolean;
}) {
  const s = useStyles();
  const [imgFailed, setImgFailed] = useState(false);
  const cleanUri = typeof uri === "string" && uri.trim() ? uri.trim() : null;

  useEffect(() => {
    setImgFailed(false);
  }, [cleanUri]);

  return (
    <View>
      <View
        style={[
          s.avatar,
          {
            width: size,
            height: size,
            borderRadius: RADIUS.full,
            backgroundColor: tint[0],
            overflow: "hidden",
          },
        ]}
      >
        {cleanUri && !imgFailed ? (
          <ExpoImage
            source={{ uri: cleanUri }}
            style={{ width: size, height: size }}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={150}
            onError={() => setImgFailed(true)}
            accessibilityLabel={name ? `${name} avatar` : "User avatar"}
          />
        ) : icon ? (
          <Ionicons name={icon} size={size * 0.42} color={tint[1]} />
        ) : (
          sairaOnly ? (
            <SairaText
              style={[
                s.avatarText,
                {
                  fontSize: size * 0.32,
                  lineHeight: size * 0.44,
                  color: tint[1],
                },
              ]}
            >
              {initials(name ?? "")}
            </SairaText>
          ) : <Text
            style={[
              s.avatarText,
              {
                fontSize: size * 0.32,
                lineHeight: size * 0.44,
                color: tint[1],
              },
            ]}
          >
            {initials(name ?? "")}
          </Text>
        )}
      </View>
      {online && (
        <View
          style={[
            s.onlineDot,
            size < 48 && { width: 11, height: 11, borderRadius: RADIUS.full },
          ]}
        />
      )}
    </View>
  );
}

export function FadeIn({
  index,
  reduceMotion,
  children,
}: {
  index: number;
  reduceMotion: boolean;
  children: React.ReactNode;
}) {
  const v = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      v.setValue(1);
      return;
    }
    const anim = Animated.timing(v, {
      toValue: 1,
      duration: 320,
      delay: Math.min(index, 6) * 45,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [index, reduceMotion, v]);

  return (
    <Animated.View
      style={{
        opacity: v,
        transform: [
          {
            translateY: v.interpolate({
              inputRange: [0, 1],
              outputRange: [10, 0],
            }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

export function ListRow({
  index = 0,
  reduceMotion = false,
  avatar,
  title,
  titleStrong,
  titleDanger,
  time,
  timeStrong,
  metaLine,
  onPress,
  onLongPress,
  accessibilityLabel,
  accessibilityHint,
  children,
}: {
  index?: number;
  reduceMotion?: boolean;
  avatar: React.ReactNode;
  title: string;
  titleStrong?: boolean;
  titleDanger?: boolean;
  time?: string;
  timeStrong?: boolean;
  metaLine?: React.ReactNode;
  onPress: () => void;
  onLongPress?: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  children?: React.ReactNode;
}) {
  const s = useStyles();
  return (
    <FadeIn index={index} reduceMotion={reduceMotion}>
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={250}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        style={({ pressed }) => [s.row, pressed && s.rowPressed]}
      >
        {avatar}
        <View style={s.rowBody}>
          <View style={s.rowTop}>
            <Text
              style={[
                s.name,
                titleStrong && s.nameStrong,
                titleDanger && s.nameDanger,
              ]}
              numberOfLines={1}
            >
              {title}
            </Text>
            {!!time && (
              <Text style={[s.time, timeStrong && s.timeStrong]}>{time}</Text>
            )}
          </View>
          {metaLine}
          <View style={s.rowBottom}>{children}</View>
        </View>
      </Pressable>
    </FadeIn>
  );
}

export function PreviewText({
  children,
  strong,
  accent,
  fontSize,
}: {
  children: React.ReactNode;
  strong?: boolean;
  accent?: boolean;
  fontSize?: number;
}) {
  const s = useStyles();
  const style: StyleProp<TextStyle> = [
    s.preview,
    strong && s.previewStrong,
    accent && s.previewAccent,
    fontSize ? { fontSize } : undefined,
  ];
  return (
    <Text style={style} numberOfLines={1}>
      {children}
    </Text>
  );
}

export const rowIconStyle = { marginRight: 4 };

export function RowMeta({ children }: { children: React.ReactNode }) {
  const s = useStyles();
  return <View style={s.meta}>{children}</View>;
}

export function Badge({ count, muted }: { count: number; muted?: boolean }) {
  const s = useStyles();
  return (
    <View style={[s.badge, muted && s.badgeMuted]}>
      <Text style={s.badgeText}>{count > 99 ? "99+" : count}</Text>
    </View>
  );
}

export function CaptionLine({ children }: { children: React.ReactNode }) {
  const s = useStyles();
  return <View style={s.captionLine}>{children}</View>;
}

export function Caption({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone?: "online";
}) {
  const s = useStyles();
  return (
    <Text style={[s.caption, tone === "online" && s.captionOnline]}>
      {children}
    </Text>
  );
}

export function EmptyState({
  icon,
  title,
  subtitle,
  action,
  sairaOnly = false,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
  sairaOnly?: boolean;
}) {
  const s = useStyles();
  const p = usePalette();
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}>
        <Ionicons name={icon} size={26} color={p.primary} />
      </View>
      {sairaOnly ? (
        <>
          <SairaText style={[s.emptyTitle, { fontFamily: fonts.semiBold }]}>{title}</SairaText>
          <SairaText style={[s.emptySub, { fontFamily: fonts.regular }]}>{subtitle}</SairaText>
        </>
      ) : (
        <>
          <Text style={s.emptyTitle}>{title}</Text>
          <Text style={s.emptySub}>{subtitle}</Text>
        </>
      )}
      {action}
    </View>
  );
}

export function Fab({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const s = useStyles();
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        s.fab,
        pressed && { transform: [{ scale: 0.95 }] },
      ]}
    >
      <Ionicons name={icon} size={22} color={p.onPrimary} />
    </Pressable>
  );
}

export function PrimaryButton({
  label,
  icon,
  onPress,
  style,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const s = useStyles();
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [s.button, pressed && { opacity: 0.85 }, style]}
    >
      {icon && <Ionicons name={icon} size={18} color={p.onPrimary} />}
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function FieldLabel({
  children,
  style,
}: {
  children: string;
  style?: StyleProp<TextStyle>;
}) {
  const s = useStyles();
  return <Text style={[s.fieldLabel, style]}>{children}</Text>;
}

export function Field(props: TextInputProps) {
  const s = useStyles();
  const p = usePalette();
  return (
    <SairaTextInput
      placeholderTextColor={p.muted}
      {...props}
      style={[s.field, props.style]}
    />
  );
}

export function BottomSheet({
  visible,
  onClose,
  children,
  sheetStyle,
  bottomInset,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  sheetStyle?: StyleProp<ViewStyle>;
  bottomInset?: number;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={s.sheetRoot}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable
          style={s.backdrop}
          onPress={onClose}
          accessibilityLabel="Close menu"
        />
        <View
          style={[
            s.sheet,
            { paddingBottom: bottomInset ?? insets.bottom + 16 },
            sheetStyle,
          ]}
        >
          <View style={s.grabber} />
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function ActionSheet({
  visible,
  onClose,
  avatar,
  title,
  subtitle,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  avatar?: React.ReactNode;
  title?: string;
  subtitle?: string;
  children?: React.ReactNode;
}) {
  const s = useStyles();
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      {!!title && (
        <>
          <View style={s.sheetHeader}>
            {avatar}
            <View style={s.sheetHeaderText}>
              <Text style={s.sheetName} numberOfLines={1}>
                {title}
              </Text>
              {!!subtitle && (
                <Text style={s.sheetSub} numberOfLines={1}>
                  {subtitle}
                </Text>
              )}
            </View>
          </View>
          <View style={s.sheetDivider} />
        </>
      )}
      {children}
    </BottomSheet>
  );
}

export function SheetAction({
  icon,
  label,
  sub,
  onPress,
  danger,
  primary,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  sub?: string;
  onPress: () => void;
  danger?: boolean;
  primary?: boolean;
  disabled?: boolean;
}) {
  const s = useStyles();
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${label}. ${sub}` : label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [s.action, disabled && { opacity: 0.55 }, pressed && !disabled && s.rowPressed]}
    >
      <View style={[s.actionIcon, primary && s.actionIconPrimary, danger && s.actionIconDanger]}>
        <Ionicons name={icon} size={17} color={danger ? p.danger : primary ? p.primary : p.text2} />
      </View>
      <View style={s.actionTextWrap}>
        <Text style={[s.actionText, danger && s.actionTextDanger]}>{label}</Text>
        {!!sub && <Text style={s.actionSub}>{sub}</Text>}
      </View>
    </Pressable>
  );
}
