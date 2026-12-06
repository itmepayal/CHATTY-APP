import { api } from "./client";
import { themes, type ThemeName } from "../../theme/themes";

export type AppearancePreferences = { theme: ThemeName };

export function normalizeAppearance(raw: unknown): AppearancePreferences | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const theme = value.theme;
  return typeof theme === "string" && theme in themes
    ? { theme: theme as ThemeName }
    : null;
}

function extractAppearance(response: any): unknown {
  return response?.data?.data?.appearance ?? response?.data?.appearance ?? response?.data?.data ?? response?.data;
}

export const appearanceApi = {
  async get(): Promise<AppearancePreferences> {
    const response = await api.get("/users/appearance");
    const appearance = normalizeAppearance(extractAppearance(response));
    if (!appearance) throw new Error("The server returned an unsupported theme.");
    return appearance;
  },
  async update(theme: ThemeName): Promise<AppearancePreferences> {
    const response = await api.patch("/users/appearance", { theme });
    const appearance = normalizeAppearance(extractAppearance(response));
    if (!appearance) throw new Error("The server returned an unsupported theme.");
    return appearance;
  },
};
