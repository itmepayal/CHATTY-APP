/**
 * Centralized typography configuration for Chatty.
 *
 * Saira is the application font for every text role. The secondary alias stays
 * available for existing style modules, with identical Saira weights.
 */
export const primaryFonts = {
  regular: "Saira_400Regular",
  medium: "Saira_500Medium",
  semiBold: "Saira_600SemiBold",
  bold: "Saira_700Bold",
} as const;

export const secondaryFonts = primaryFonts;

/** Default application font scale (Saira). */
export const fonts = primaryFonts;

export const fontFamilies = {
  primary: primaryFonts,
  secondary: secondaryFonts,
} as const;

export type FontWeightKey = keyof typeof primaryFonts;
export type PrimaryFontFamily = (typeof primaryFonts)[FontWeightKey];
export type SecondaryFontFamily = (typeof secondaryFonts)[FontWeightKey];
