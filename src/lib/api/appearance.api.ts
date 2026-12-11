import { api } from "./client";
import { themes, type ThemeName } from "../../theme/themes";

export type AppearancePreferences = {
  theme: ThemeName;
  fontSize: "sm" | "md" | "lg";
  bubbleStyle: "rounded" | "soft" | "sharp";
  density: "comfortable" | "compact";
  showTimestamps: boolean;
  timeFormat: "12h" | "24h";
  version: number;
  updatedAt: string | null;
};

export type AppearanceUpdate = Partial<AppearancePreferences>;

const DEFAULTS: AppearancePreferences = {
  theme: "light",
  fontSize: "md",
  bubbleStyle: "rounded",
  density: "comfortable",
  showTimestamps: true,
  timeFormat: "12h",
  version: 0,
  updatedAt: null,
};

export function normalizeAppearance(raw: unknown): AppearancePreferences | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const theme = value.theme;
  if (typeof theme !== "string" || !(theme in themes)) return null;
  const fontSize = value.fontSize ?? value.appearanceFontSize;
  const bubbleStyle = value.bubbleStyle ?? value.appearanceBubbleStyle;
  const density = value.density ?? value.appearanceDensity;
  const timeFormat = value.timeFormat ?? value.appearanceTimeFormat;
  const rawTimestamps = value.showTimestamps ?? value.appearanceTimestamps;
  const normalizedFontSize =
    fontSize === "small" ? "sm" : fontSize === "medium" ? "md" : fontSize === "large" ? "lg" : fontSize;
  const normalizedBubble =
    bubbleStyle === "round" || bubbleStyle === "modern" ? "rounded" :
      bubbleStyle === "classic" ? "soft" : bubbleStyle === "minimal" ? "sharp" : bubbleStyle;
  const normalizedDensity = density === "cozy" ? "comfortable" : density;
  const normalizedTime = timeFormat === "12-hour" ? "12h" : timeFormat === "24-hour" ? "24h" : timeFormat;
  return {
    ...DEFAULTS,
    theme: theme as ThemeName,
    fontSize: normalizedFontSize === "sm" || normalizedFontSize === "lg" ? normalizedFontSize : "md",
    bubbleStyle: normalizedBubble === "soft" || normalizedBubble === "sharp" ? normalizedBubble : "rounded",
    density: normalizedDensity === "compact" ? "compact" : "comfortable",
    showTimestamps: rawTimestamps !== false,
    timeFormat: normalizedTime === "24h" ? "24h" : "12h",
    version: Number.isFinite(Number(value.version)) ? Math.max(0, Number(value.version)) : 0,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : null,
  };
}

function extractAppearance(response: any): unknown {
  const body = response?.data?.data ?? response?.data;
  const nested = body?.appearance;
  return nested && typeof nested === "object"
    ? { ...nested, version: body.version, updatedAt: body.updatedAt }
    : body;
}

export const appearanceApi = {
  async get(): Promise<AppearancePreferences> {
    const response = await api.get("/users/appearance");
    const appearance = normalizeAppearance(extractAppearance(response));
    if (!appearance) throw new Error("The server returned an unsupported theme.");
    return appearance;
  },
  async update(patch: ThemeName | AppearanceUpdate): Promise<AppearancePreferences> {
    const response = await api.patch(
      "/users/appearance",
      typeof patch === "string" ? { theme: patch } : patch,
    );
    const appearance = normalizeAppearance(extractAppearance(response));
    if (!appearance) throw new Error("The server returned an unsupported theme.");
    return appearance;
  },
};
