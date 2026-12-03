import type { TextStyle } from "react-native";
import type {
  StoryBackground,
  StoryFont,
  StoryTextSize,
} from "../../lib/api/stories.api";
import { fonts, secondaryFonts } from "../../theme/themes";

export type GradientPreset = {
  id: string;
  label: string;
  type: "gradient" | "color";
  value: string;
  colors: [string, string, ...string[]];
  textColor: string;
};

export const STORY_GRADIENTS: GradientPreset[] = [
  {
    id: "purple-pink",
    label: "Aurora",
    type: "gradient",
    value: "linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)",
    colors: ["#6366f1", "#a855f7", "#ec4899"],
    textColor: "#FFFFFF",
  },
  {
    id: "blue-cyan",
    label: "Ocean",
    type: "gradient",
    value: "linear-gradient(135deg, #2563eb 0%, #06b6d4 100%)",
    colors: ["#2563eb", "#06b6d4"],
    textColor: "#FFFFFF",
  },
  {
    id: "amber-rose",
    label: "Sunset",
    type: "gradient",
    value: "linear-gradient(135deg, #f59e0b 0%, #ef4444 50%, #db2777 100%)",
    colors: ["#f59e0b", "#ef4444", "#db2777"],
    textColor: "#FFFFFF",
  },
  {
    id: "emerald-teal",
    label: "Emerald",
    type: "gradient",
    value: "linear-gradient(135deg, #10b981 0%, #0d9488 100%)",
    colors: ["#10b981", "#0d9488"],
    textColor: "#FFFFFF",
  },
  {
    id: "violet-indigo",
    label: "Midnight",
    type: "gradient",
    value: "linear-gradient(135deg, #4338ca 0%, #1e1b4b 100%)",
    colors: ["#4338ca", "#1e1b4b"],
    textColor: "#FFFFFF",
  },
  {
    id: "fuchsia-purple",
    label: "Berry",
    type: "gradient",
    value: "linear-gradient(135deg, #d946ef 0%, #7e22ce 100%)",
    colors: ["#d946ef", "#7e22ce"],
    textColor: "#FFFFFF",
  },
  {
    id: "solid-dark",
    label: "Obsidian",
    type: "color",
    value: "#0f172a",
    colors: ["#0f172a", "#0f172a"],
    textColor: "#FFFFFF",
  },
  {
    id: "solid-crimson",
    label: "Crimson",
    type: "color",
    value: "#881337",
    colors: ["#881337", "#881337"],
    textColor: "#FFFFFF",
  },
];

export const STORY_TEXT_COLORS = [
  "#FFFFFF",
  "#1e293b",
  "#facc15",
  "#22d3ee",
  "#f43f5e",
  "#4ade80",
] as const;

export const STORY_TEXT_SIZES: Record<StoryTextSize, { fontSize: number; lineHeight: number }> = {
  sm: { fontSize: 17, lineHeight: 24 },
  md: { fontSize: 22, lineHeight: 30 },
  lg: { fontSize: 28, lineHeight: 37 },
  xl: { fontSize: 36, lineHeight: 44 },
};

export const STORY_FONTS: Record<StoryFont, { label: string; style: TextStyle }> = {
  sans: { label: "Saira", style: { fontFamily: fonts.bold } },
  serif: { label: "Saira Bold", style: { fontFamily: secondaryFonts.bold } },
  mono: { label: "Saira Spaced", style: { fontFamily: fonts.medium, letterSpacing: 1.5 } },
  cursive: { label: "Saira Italic", style: { fontFamily: fonts.semiBold, fontStyle: "italic" } },
  handwriting: { label: "Saira Slanted", style: { fontFamily: secondaryFonts.semiBold, fontStyle: "italic", letterSpacing: 0.3 } },
};

export const STORY_QUICK_REACTIONS = [
  "❤️",
  "😂",
  "😍",
  "🔥",
  "👏",
  "😢",
  "😮",
  "👍",
] as const;

export const STORY_STICKER_EMOJIS = [
  "🔥",
  "❤️",
  "😂",
  "😍",
  "🥳",
  "🎉",
  "💯",
  "✨",
  "🙌",
  "👏",
  "🤩",
  "😎",
] as const;

/** Extract hex colors safely from backend CSS gradient strings or solid hex values. */
export function resolveGradientColors(
  bg?: Partial<StoryBackground> | null,
): [string, string, ...string[]] {
  const val = bg?.value || "";
  const preset = STORY_GRADIENTS.find((g) => g.value === val);
  if (preset) return preset.colors;
  const matches = val.match(/#[0-9a-fA-F]{3,8}/g);
  if (matches && matches.length >= 2) {
    return matches as [string, string, ...string[]];
  }
  if (matches && matches.length === 1) {
    return [matches[0], matches[0]];
  }
  return ["#6366f1", "#a855f7", "#ec4899"];
}
