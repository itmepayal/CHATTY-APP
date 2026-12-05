import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Keyboard, LayoutChangeEvent, Platform, Pressable, View } from "react-native";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeUseStyles, useTheme } from "../../theme/theme";

type IconName = keyof typeof Ionicons.glyphMap;

export type TabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>["tabBar"]>
>[0];

export const TAB_ICONS: Record<
  string,
  { on: IconName; off: IconName; title: string }
> = {
  chats: { on: "chatbubble", off: "chatbubble-outline", title: "Chats" },
  calls: { on: "call", off: "call-outline", title: "Calls" },
  groups: { on: "people", off: "people-outline", title: "Groups" },
  communities: { on: "globe", off: "globe-outline", title: "Communities" },
  settings: { on: "settings", off: "settings-outline", title: "Settings" },
};

const BAR_PAD = 8;
const BAR_HEIGHT = 64;

const useStyles = makeUseStyles((t) => ({
  wrap: {
    alignItems: "center",
    paddingHorizontal: t.spacing.sm + 2,
    paddingTop: 6,
    backgroundColor: "transparent",
  },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    maxWidth: 380,
    height: BAR_HEIGHT,
    paddingHorizontal: BAR_PAD,
    borderRadius: RADIUS.global,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
    elevation: 8,
    shadowColor: t.colors.primary,
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  indicator: {
    position: "absolute",
    left: BAR_PAD + 4,
    top: 8,
    height: BAR_HEIGHT - 16,
    borderRadius: RADIUS.global,
    backgroundColor: t.colors.primaryLight,
    alignItems: "center",
  },
  indicatorBar: {
    width: 18,
    height: 3.5,
    borderBottomLeftRadius: RADIUS.full,
    borderBottomRightRadius: RADIUS.full,
    backgroundColor: t.colors.primary,
  },
  tab: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  tabInner: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 3,
  },
  label: {
    marginTop: 3,
    fontSize: 10.5,
    lineHeight: 14,
    fontFamily: t.fonts.medium,
    color: t.colors.mutedText,
    includeFontPadding: false,
  },
  labelActive: {
    fontFamily: t.fonts.semiBold,
    color: t.colors.primary,
  },
  badge: {
    position: "absolute",
    top: -6,
    right: -11,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: RADIUS.global,
    backgroundColor: t.colors.error,
    borderWidth: 1.5,
    borderColor: t.colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: t.colors.white,
    fontSize: 9.5,
    fontFamily: t.fonts.bold,
    includeFontPadding: false,
  },
}));

function TabItem({
  routeName,
  focused,
  badge,
  onPress,
  onLongPress,
}: {
  routeName: string;
  focused: boolean;
  badge?: number | string;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const cfg = TAB_ICONS[routeName];
  const lift = useRef(new Animated.Value(focused ? 1 : 0)).current;
  const press = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.spring(lift, {
      toValue: focused ? 1 : 0,
      useNativeDriver: true,
      friction: 6,
      tension: 140,
    }).start();
  }, [focused, lift]);

  const pressTo = (v: number) =>
    Animated.spring(press, {
      toValue: v,
      useNativeDriver: true,
      friction: 7,
      tension: 200,
    }).start();

  const iconScale = lift.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.12],
  });
  const iconLift = lift.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -1],
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={focused ? { selected: true } : {}}
      accessibilityLabel={cfg?.title ?? routeName}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => pressTo(0.9)}
      onPressOut={() => pressTo(1)}
      style={styles.tab}
    >
      <Animated.View
        style={[styles.tabInner, { transform: [{ scale: press }] }]}
      >
        <Animated.View
          style={{
            transform: [{ scale: iconScale }, { translateY: iconLift }],
          }}
        >
          <Ionicons
            name={(focused ? cfg?.on : cfg?.off) ?? "ellipse"}
            size={22}
            color={focused ? colors.primary : colors.mutedText}
          />
          {badge != null && (
            <View style={styles.badge}>
              <SairaText style={styles.badgeText}>{badge}</SairaText>
            </View>
          )}
        </Animated.View>

        <SairaText
          numberOfLines={1}
          style={[styles.label, focused && styles.labelActive]}
        >
          {cfg?.title ?? routeName}
        </SairaText>
      </Animated.View>
    </Pressable>
  );
}

export function FloatingTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
}: TabBarProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [barW, setBarW] = useState(0);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const x = useRef(new Animated.Value(0)).current;

  const visibleRoutes = state.routes.filter((r) => !!TAB_ICONS[r.name]);
  const activeKey = state.routes[state.index]?.key;
  const activeIndex = visibleRoutes.findIndex((r) => r.key === activeKey);

  const count = visibleRoutes.length;
  const tabW = barW > 0 && count > 0 ? (barW - BAR_PAD * 2) / count : 0;

  useEffect(() => {
    if (!tabW || activeIndex < 0) return;
    Animated.spring(x, {
      toValue: activeIndex * tabW,
      useNativeDriver: true,
      friction: 9,
      tension: 120,
    }).start();
  }, [activeIndex, tabW, x]);

  useEffect(() => {
    const showEvt =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const a = Keyboard.addListener(showEvt, () => setKeyboardOpen(true));
    const b = Keyboard.addListener(hideEvt, () => setKeyboardOpen(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  if (keyboardOpen || activeIndex < 0) return null;

  const onLayout = (e: LayoutChangeEvent) =>
    setBarW(e.nativeEvent.layout.width);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) }]}
    >
      <View style={styles.bar} onLayout={onLayout}>
        {tabW > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.indicator,
              { width: tabW - 8, transform: [{ translateX: x }] },
            ]}
          >
            <View style={styles.indicatorBar} />
          </Animated.View>
        )}

        {visibleRoutes.map((route, index) => {
          const focused = activeIndex === index;
          const { options } = descriptors[route.key];

          const onPress = () => {
            const event = emitter.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          const onLongPress = () => {
            emitter.emit({ type: "tabLongPress", target: route.key });
          };

          return (
            <TabItem
              key={route.key}
              routeName={route.name}
              focused={focused}
              badge={options.tabBarBadge}
              onPress={onPress}
              onLongPress={onLongPress}
            />
          );
        })}
      </View>
    </View>
  );
}
