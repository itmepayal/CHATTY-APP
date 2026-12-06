import React, {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform, TextStyle, ViewStyle } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SystemUI from "expo-system-ui";
import {
  AppColors,
  ThemeName,
  defaultTheme,
  fontFamilies,
  fonts,
  getTheme,
  primaryFonts,
  secondaryFonts,
  themes,
} from "./themes";
import { radius } from "./radius";
import { appearanceApi, normalizeAppearance } from "../lib/api/appearance.api";
import { authState } from "../lib/storage/authState";
import { tokenStorage } from "../lib/storage/tokenStorage";
import { notificationSocket } from "../lib/realtime/notificationSocket";

export { fontFamilies, fonts, primaryFonts, secondaryFonts };

export const spacing = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export { radius } from "./radius";

export const fontSize = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 18,
  xl: 22,
  xxl: 28,
  xxxl: 34,
} as const;

export const typography = {
  display: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 44 },
  h1: { fontFamily: fonts.bold, fontSize: fontSize.xxxl, lineHeight: 42 },
  h2: { fontFamily: fonts.bold, fontSize: fontSize.xxl, lineHeight: 36 },
  h3: { fontFamily: fonts.semiBold, fontSize: fontSize.xl, lineHeight: 30 },
  title: { fontFamily: fonts.semiBold, fontSize: fontSize.lg, lineHeight: 26 },
  subtitle: {
    fontFamily: secondaryFonts.medium,
    fontSize: fontSize.sm,
    lineHeight: 20,
  },
  bodyLarge: { fontFamily: secondaryFonts.regular, fontSize: fontSize.lg, lineHeight: 26 },
  body: { fontFamily: secondaryFonts.regular, fontSize: fontSize.md, lineHeight: 24 },
  bodyMedium: {
    fontFamily: secondaryFonts.medium,
    fontSize: fontSize.md,
    lineHeight: 24,
  },
  bodySmall: { fontFamily: secondaryFonts.regular, fontSize: fontSize.sm, lineHeight: 20 },
  label: { fontFamily: fonts.medium, fontSize: fontSize.sm, lineHeight: 19 },
  description: {
    fontFamily: secondaryFonts.regular,
    fontSize: fontSize.sm,
    lineHeight: 20,
  },
  helper: {
    fontFamily: secondaryFonts.regular,
    fontSize: fontSize.xs,
    lineHeight: 17,
  },
  small: {
    fontFamily: secondaryFonts.regular,
    fontSize: fontSize.sm,
    lineHeight: 20,
  },
  caption: {
    fontFamily: secondaryFonts.regular,
    fontSize: fontSize.xs,
    lineHeight: 16,
  },
  button: { fontFamily: fonts.semiBold, fontSize: fontSize.md, lineHeight: 22 },
  input: { fontFamily: secondaryFonts.regular, fontSize: fontSize.md, lineHeight: 22 },
} satisfies Record<string, TextStyle>;

export const sizes = {
  icon: { sm: 16, md: 20, lg: 24, xl: 32 },
  avatar: { sm: 32, md: 44, lg: 64, xl: 96 },
  button: { sm: 36, md: 48, lg: 56 },
  input: 48,
  headerHeight: 56,
  hitSlop: { top: 8, bottom: 8, left: 8, right: 8 },
} as const;

const makeShadows = (c: AppColors) => {
  const base = (
    offsetY: number,
    opacity: number,
    blur: number,
    elevation: number,
  ): ViewStyle =>
    Platform.select<ViewStyle>({
      ios: {
        shadowColor: c.shadow,
        shadowOffset: { width: 0, height: offsetY },
        shadowOpacity: opacity,
        shadowRadius: blur,
      },
      default: { elevation, shadowColor: c.shadow },
    })!;

  return {
    none: {} as ViewStyle,
    sm: base(1, 0.08, 2, 1),
    md: base(4, 0.12, 8, 4),
    lg: base(8, 0.18, 16, 8),
  };
};

export type Theme = {
  name: ThemeName;
  colors: AppColors;
  spacing: typeof spacing;
  radius: typeof radius;
  fontSize: typeof fontSize;
  fonts: typeof fonts;
  secondaryFonts: typeof secondaryFonts;
  typography: typeof typography;
  sizes: typeof sizes;
  shadows: ReturnType<typeof makeShadows>;
};

export const buildTheme = (name: ThemeName): Theme => {
  const colors = getTheme(name);
  return {
    name,
    colors,
    spacing,
    radius,
    fontSize,
    fonts,
    secondaryFonts,
    typography,
    sizes,
    shadows: makeShadows(colors),
  };
};

type Ctx = Theme & { setTheme: (n: ThemeName) => void };
const ThemeContext = createContext<Ctx>(null as unknown as Ctx);

const CACHE_PREFIX = "app-theme:";
const PENDING_PREFIX = "app-theme-pending:";

function jwtUserId(token: string | null): string | null {
  try {
    const encoded = token?.split(".")[1];
    if (!encoded) return null;
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
    const id = payload?.userId ?? payload?.sub ?? payload?.id ?? payload?._id;
    return typeof id === "string" && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

export function ThemeProvider({
  children,
  onReady,
}: {
  children: React.ReactNode;
  onReady?: () => void;
}) {
  const [name, setName] = useState<ThemeName>(defaultTheme);
  const [initialized, setInitialized] = useState(false);
  const userIdRef = useRef<string | null>(null);
  const loadGeneration = useRef(0);
  const confirmedTheme = useRef<ThemeName>(defaultTheme);
  const pendingTheme = useRef<{ userId: string; theme: ThemeName } | null>(null);

  useEffect(() => {
    let active = true;
    let identityInitialized = false;
    const applyServerAppearance = (raw: unknown, expectedUserId: string) => {
      const appearance = normalizeAppearance(raw);
      if (!appearance || !active || userIdRef.current !== expectedUserId) return;
      confirmedTheme.current = appearance.theme;
      setName(appearance.theme);
      AsyncStorage.setItem(`${CACHE_PREFIX}${expectedUserId}`, appearance.theme).catch(() => {});
    };

    const syncIdentity = async (authed = authState.get() !== false) => {
      let generation: number | null = null;
      try {
        const token = authed ? await tokenStorage.get() : null;
        const userId = jwtUserId(token);
        if (!active) return;
        if (identityInitialized && userIdRef.current === userId) return;
        generation = ++loadGeneration.current;
        const previousUserId = userIdRef.current;
        if (generation !== loadGeneration.current) return;

        if (previousUserId !== userId) {
          userIdRef.current = userId;
          pendingTheme.current = null;
          if (previousUserId) {
            await Promise.all([
              AsyncStorage.removeItem(`${CACHE_PREFIX}${previousUserId}`),
              AsyncStorage.removeItem(`${PENDING_PREFIX}${previousUserId}`),
            ]).catch(() => {});
          }
          confirmedTheme.current = defaultTheme;
          setName(defaultTheme);
        }
        if (!userId) {
          setName(defaultTheme);
          identityInitialized = true;
          setInitialized(true);
          onReady?.();
          return;
        }

        const cacheKey = `${CACHE_PREFIX}${userId}`;
        const saved = await AsyncStorage.getItem(cacheKey).catch(() => null);
        if (active && generation === loadGeneration.current && userIdRef.current === userId && saved && saved in themes) {
          confirmedTheme.current = saved as ThemeName;
          setName(saved as ThemeName);
        }
        const pending = await AsyncStorage.getItem(`${PENDING_PREFIX}${userId}`).catch(() => null);
        if (pending && pending in themes) {
          pendingTheme.current = { userId, theme: pending as ThemeName };
          setName(pending as ThemeName);
          try {
            const savedAppearance = await appearanceApi.update(pending as ThemeName);
            if (userIdRef.current === userId) {
              pendingTheme.current = null;
              await AsyncStorage.removeItem(`${PENDING_PREFIX}${userId}`).catch(() => {});
              applyServerAppearance(savedAppearance, userId);
            }
          } catch (error) {
            const serverRejected = Boolean(error && typeof error === "object" && "response" in error && error.response);
            if (serverRejected) {
              pendingTheme.current = null;
              await AsyncStorage.removeItem(`${PENDING_PREFIX}${userId}`).catch(() => {});
              setName(confirmedTheme.current);
              await AsyncStorage.setItem(`${CACHE_PREFIX}${userId}`, confirmedTheme.current).catch(() => {});
            }
          }
          identityInitialized = true;
          return;
        }
        try {
          const remote = await appearanceApi.get();
          applyServerAppearance(remote, userId);
        } catch {
          // Keep the account-scoped cached value when the server is offline.
        }
        identityInitialized = true;
      } finally {
        if (active && generation !== null && generation === loadGeneration.current) {
          setInitialized(true);
          onReady?.();
        }
      }
    };

    void syncIdentity();
    const unsubscribeToken = tokenStorage.subscribe(() => { void syncIdentity(); });
    const unsubscribeAuth = authState.subscribe((authed) => {
      if (authed === false) void syncIdentity(false);
      else if (authed === true) void syncIdentity(true);
    });
    const unsubscribeSocket = notificationSocket.subscribe({
      onConnected: () => {
        const userId = userIdRef.current;
        if (!userId) return;
        const pending = pendingTheme.current;
        if (pending?.userId === userId) {
          void appearanceApi.update(pending.theme).then(async (appearance) => {
            if (userIdRef.current !== userId || pendingTheme.current?.theme !== pending.theme) return;
            pendingTheme.current = null;
            await AsyncStorage.removeItem(`${PENDING_PREFIX}${userId}`).catch(() => {});
            applyServerAppearance(appearance, userId);
          }).catch(() => {});
        } else {
          void appearanceApi.get().then((appearance) => applyServerAppearance(appearance, userId)).catch(() => {});
        }
      },
      onAppearanceUpdated: (payload) => {
        const userId = userIdRef.current;
        if (userId && (!payload?.userId || payload.userId === userId) && pendingTheme.current?.userId !== userId) {
          applyServerAppearance(payload?.appearance, userId);
        }
      },
    });
    return () => {
      active = false;
      unsubscribeToken();
      unsubscribeAuth();
      unsubscribeSocket();
    };
  }, [onReady]);

  const setTheme = useCallback(async (n: ThemeName) => {
    if (!(n in themes)) return;
    const previous = confirmedTheme.current;
    setName(n);
    const userId = userIdRef.current;
    if (!userId) return;
    const generation = loadGeneration.current;
    try {
      const saved = await appearanceApi.update(n);
      if (loadGeneration.current !== generation || userIdRef.current !== userId) return;
      confirmedTheme.current = saved.theme;
      pendingTheme.current = null;
      setName(saved.theme);
      await AsyncStorage.setItem(`${CACHE_PREFIX}${userId}`, saved.theme).catch(() => {});
      await AsyncStorage.removeItem(`${PENDING_PREFIX}${userId}`).catch(() => {});
    } catch (error) {
      if (loadGeneration.current === generation && userIdRef.current === userId) {
        const serverRejected = Boolean(error && typeof error === "object" && "response" in error && error.response);
        if (serverRejected) {
          pendingTheme.current = null;
          setName(previous);
          await AsyncStorage.setItem(`${CACHE_PREFIX}${userId}`, previous).catch(() => {});
          await AsyncStorage.removeItem(`${PENDING_PREFIX}${userId}`).catch(() => {});
          return;
        }
        pendingTheme.current = { userId, theme: n };
        await Promise.all([
          AsyncStorage.setItem(`${CACHE_PREFIX}${userId}`, n),
          AsyncStorage.setItem(`${PENDING_PREFIX}${userId}`, n),
        ]).catch(() => {});
      }
    }
  }, []);

  const value = useMemo(() => ({ ...buildTheme(name), setTheme }), [name, setTheme]);

  useEffect(() => {
    // Keep native areas exposed behind the React tree in sync with the
    // selected app theme (for example during keyboard and modal transitions).
    void SystemUI.setBackgroundColorAsync(value.colors.background).catch(
      () => {},
    );
  }, [value.colors.background]);

  if (!initialized) return null;

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);

export function makeUseStyles<T extends Record<string, ViewStyle | TextStyle>>(
  factory: (theme: Theme) => T,
) {
  return function useStyles(): T {
    const { setTheme, ...theme } = useTheme();
    // The provider memoizes the full theme by its name and stable setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => factory(theme as Theme), [theme.name]);
  };
}

export const alpha = (hex: string, a: number): string => {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
};
