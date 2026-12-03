/**
 * Centralized typography configuration for Chatty.
 *
 * Hierarchy:
 * - Saira (Primary): Screen titles, navigation headers, usernames, group names,
 *   section headings, buttons, tab labels, counters, and prominent labels.
 * - Poppins (Secondary): Chat messages, descriptions, subtitles, input text,
 *   timestamps, last-seen status, reply previews, helper text, and settings copy.
 */
export const primaryFonts = {
  regular: "Saira_400Regular",
  medium: "Saira_500Medium",
  semiBold: "Saira_600SemiBold",
  bold: "Saira_700Bold",
} as const;

export const secondaryFonts = {
  regular: "Poppins_400Regular",
  medium: "Poppins_500Medium",
  semiBold: "Poppins_600SemiBold",
  bold: "Poppins_700Bold",
} as const;

/** Default application font scale (Saira). */
export const fonts = primaryFonts;

export const fontFamilies = {
  primary: primaryFonts,
  secondary: secondaryFonts,
} as const;

export type FontWeightKey = keyof typeof primaryFonts;
export type PrimaryFontFamily = (typeof primaryFonts)[FontWeightKey];
export type SecondaryFontFamily = (typeof secondaryFonts)[FontWeightKey];
