import React from "react";
import {
  Circle,
  G,
  Line,
  Path,
  Polygon,
  Rect,
  Text as SvgText,
  Ellipse,
} from "react-native-svg";
import { alpha } from "../../theme/theme";

export type BadgeArtworkColors = {
  outer: [string, string, string];
  inner: [string, string, string];
  accent: string;
  dark: string;
  glow: string;
  ribbon: [string, string];
};

export type BadgeArtworkSpec = {
  slug: string;
  name: string;
  shape: string;
  colors: BadgeArtworkColors;
  renderFrame: (ctx: { idPrefix: string; colors: BadgeArtworkColors }) => React.ReactNode;
  renderTexture?: (ctx: { idPrefix: string; colors: BadgeArtworkColors }) => React.ReactNode;
  renderEmblem: (ctx: { idPrefix: string; colors: BadgeArtworkColors }) => React.ReactNode;
};

export const BADGE_ARTWORK_REGISTRY: Record<string, BadgeArtworkSpec> = {
  first_message: {
    slug: "first_message",
    name: "First Words",
    shape: "coin_ribbon",
    colors: {
      outer: ["#cbd5e1", "#64748b", "#94a3b8"],
      inner: ["#334155", "#1e293b", "#0f172a"],
      accent: "#f1f5f9",
      dark: "#0f172a",
      glow: alpha("#94a3b8", 0.4),
      ribbon: ["#64748b", "#475569"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M36 60 L24 92 L34 85 L44 92 L42 60 Z"
          fill={`url(#${idPrefix}-ribbon)`}
          stroke={colors.outer[1]}
          strokeWidth={1.2}
        />
        <Path
          d="M64 60 L58 92 L68 85 L78 92 L66 60 Z"
          fill={`url(#${idPrefix}-ribbon)`}
          stroke={colors.outer[1]}
          strokeWidth={1.2}
        />
        <Circle cx={50} cy={46} r={38} fill={`url(#${idPrefix}-outer)`} stroke={colors.accent} strokeWidth={1.5} />
        <Circle cx={50} cy={46} r={35} fill="none" stroke={colors.accent} strokeWidth={1.5} strokeDasharray="3 3.5" opacity={0.7} />
        <Circle cx={50} cy={46} r={31} fill={`url(#${idPrefix}-inner)`} stroke={colors.outer[0]} strokeWidth={1.2} />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.25}>
        <Circle cx={50} cy={46} r={12} fill="none" stroke={colors.accent} strokeWidth={1} strokeDasharray="2 3" />
        <Circle cx={50} cy={46} r={20} fill="none" stroke={colors.accent} strokeWidth={1} strokeDasharray="3 4" />
        <Circle cx={50} cy={46} r={27} fill="none" stroke={colors.accent} strokeWidth={1} strokeDasharray="4 5" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={28} y={24}>
        <Path
          d="M6 14 C6 7.5, 13 4, 22 4 C31 4, 38 7.5, 38 14 C38 20.5, 31 24, 22 24 C18 24, 14.5 23, 11.5 21.5 L5 24 L6.8 19 C6.3 17.5, 6 15.8, 6 14 Z"
          fill="none"
          stroke={colors.accent}
          strokeWidth={2.8}
          strokeLinejoin="round"
        />
        <Path
          d="M16 34 L34 12 C36 10, 39 10.5, 39 13 C39 18, 34 29, 25 35 L16 37 L17.5 33 Z"
          fill={colors.accent}
          fillOpacity={0.95}
        />
        <Line x1={19} y1={33} x2={33} y2={15} stroke={colors.dark} strokeWidth={1.2} strokeLinecap="round" />
        <Circle cx={15} cy={14} r={1.8} fill={colors.accent} />
        <Circle cx={21} cy={14} r={1.8} fill={colors.accent} />
        <Circle cx={27} cy={14} r={1.8} fill={colors.accent} />
      </G>
    ),
  },

  chat_enthusiast: {
    slug: "chat_enthusiast",
    name: "Chat Enthusiast",
    shape: "hex_shield",
    colors: {
      outer: ["#34d399", "#059669", "#10b981"],
      inner: ["#064e3b", "#022c22", "#064e3b"],
      accent: "#a7f3d0",
      dark: "#022c22",
      glow: alpha("#10b981", 0.5),
      ribbon: ["#10b981", "#047857"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Polygon
          points="50,6 88,26 88,70 50,90 12,70 12,26"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <Circle cx={50} cy={11} r={2.2} fill={colors.dark} stroke={colors.accent} strokeWidth={1} />
        <Circle cx={83} cy={28} r={2.2} fill={colors.dark} stroke={colors.accent} strokeWidth={1} />
        <Circle cx={83} cy={68} r={2.2} fill={colors.dark} stroke={colors.accent} strokeWidth={1} />
        <Circle cx={50} cy={85} r={2.2} fill={colors.dark} stroke={colors.accent} strokeWidth={1} />
        <Circle cx={17} cy={68} r={2.2} fill={colors.dark} stroke={colors.accent} strokeWidth={1} />
        <Circle cx={17} cy={28} r={2.2} fill={colors.dark} stroke={colors.accent} strokeWidth={1} />
        <Polygon
          points="50,14 81,31 81,66 50,82 19,66 19,31"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
          strokeDasharray="4 2"
          opacity={0.85}
        />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.3}>
        <Line x1={32} y1={58} x2={32} y2={44} stroke={colors.accent} strokeWidth={2} strokeLinecap="round" />
        <Line x1={38} y1={62} x2={38} y2={40} stroke={colors.accent} strokeWidth={2} strokeLinecap="round" />
        <Line x1={44} y1={65} x2={44} y2={36} stroke={colors.accent} strokeWidth={2} strokeLinecap="round" />
        <Line x1={50} y1={68} x2={50} y2={34} stroke={colors.accent} strokeWidth={2} strokeLinecap="round" />
        <Line x1={56} y1={65} x2={56} y2={37} stroke={colors.accent} strokeWidth={2} strokeLinecap="round" />
        <Line x1={62} y1={61} x2={62} y2={41} stroke={colors.accent} strokeWidth={2} strokeLinecap="round" />
        <Line x1={68} y1={57} x2={68} y2={45} stroke={colors.accent} strokeWidth={2} strokeLinecap="round" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Path
          d="M8 14 C8 8, 14 5, 23 5 C32 5, 38 8, 38 14 C38 20, 32 23, 23 23 C19 23, 16 22.2, 13.5 20.8 L7 23 L9 18 C8.4 16.8, 8 15.4, 8 14 Z"
          fill="none"
          stroke={colors.accent}
          strokeWidth={2.8}
          strokeLinejoin="round"
        />
        <Path
          d="M27 21 C29.5 21, 33 21.6, 35 23 L39 25 L37.5 21.5 C38.5 20.5, 39 19, 39 17.5 C39 13.5, 34 11, 27 11"
          fill="none"
          stroke={colors.accent}
          strokeWidth={2}
          strokeDasharray="2.5 1.5"
          strokeLinecap="round"
        />
        <Circle cx={17} cy={14} r={2.2} fill={colors.accent} />
        <Circle cx={23} cy={14} r={2.2} fill={colors.accent} />
        <Circle cx={29} cy={14} r={2.2} fill={colors.accent} />
      </G>
    ),
  },

  chat_master: {
    slug: "chat_master",
    name: "Chat Master",
    shape: "starburst_shield",
    colors: {
      outer: ["#c084fc", "#7e22ce", "#a855f7"],
      inner: ["#581c87", "#3b0764", "#2e1065"],
      accent: "#f3e8ff",
      dark: "#2e1065",
      glow: alpha("#a855f7", 0.65),
      ribbon: ["#9333ea", "#6b21a8"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Polygon
          points="50,4 62,24 86,24 74,44 92,62 70,68 64,92 50,76 36,92 30,68 8,62 26,44 14,24 38,24"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <Polygon
          points="50,15 72,28 80,50 72,72 50,77 28,72 20,50 28,28"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.4}
        />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.35}>
        <Line x1={50} y1={18} x2={50} y2={74} stroke={colors.accent} strokeWidth={0.8} strokeDasharray="3 3" />
        <Line x1={22} y1={50} x2={78} y2={50} stroke={colors.accent} strokeWidth={0.8} strokeDasharray="3 3" />
        <Circle cx={35} cy={35} r={1.5} fill="#22d3ee" />
        <Circle cx={65} cy={35} r={1.5} fill="#22d3ee" />
        <Circle cx={65} cy={65} r={1.5} fill="#22d3ee" />
        <Circle cx={35} cy={65} r={1.5} fill="#22d3ee" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={27} y={24}>
        <Polygon
          points="27,2 15,22 24,22 18,42 33,19 24,19"
          fill={colors.accent}
          stroke="#22d3ee"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        <Polygon points="9,14 11,18 15,18 12,20 13,24 10,21 7,24 8,20 5,18 9,18" fill="#22d3ee" />
        <Polygon points="36,14 38,18 42,18 39,20 40,24 37,21 34,24 35,20 32,18 36,18" fill="#22d3ee" />
      </G>
    ),
  },

  social_butterfly: {
    slug: "social_butterfly",
    name: "Social Butterfly",
    shape: "butterfly_cartouche",
    colors: {
      outer: ["#38bdf8", "#0284c7", "#0ea5e9"],
      inner: ["#0c4a6e", "#082f49", "#0369a1"],
      accent: "#bae6fd",
      dark: "#082f49",
      glow: alpha("#0ea5e9", 0.55),
      ribbon: ["#0284c7", "#0369a1"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M50 10 C65 6, 85 14, 90 32 C94 45, 84 60, 88 74 C90 84, 76 92, 50 88 C24 92, 10 84, 12 74 C16 60, 6 45, 10 32 C15 14, 35 6, 50 10 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
        />
        <Path
          d="M50 17 C62 14, 78 20, 82 35 C85 46, 76 58, 80 69 C81 77, 70 82, 50 79 C30 82, 19 77, 20 69 C24 58, 15 46, 18 35 C22 20, 38 14, 50 17 Z"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
        />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.3}>
        <Line x1={28} y1={36} x2={50} y2={28} stroke={colors.accent} strokeWidth={1} strokeDasharray="2 2" />
        <Line x1={72} y1={36} x2={50} y2={28} stroke={colors.accent} strokeWidth={1} strokeDasharray="2 2" />
        <Line x1={28} y1={36} x2={32} y2={65} stroke={colors.accent} strokeWidth={1} strokeDasharray="2 2" />
        <Line x1={72} y1={36} x2={68} y2={65} stroke={colors.accent} strokeWidth={1} strokeDasharray="2 2" />
        <Line x1={32} y1={65} x2={50} y2={72} stroke={colors.accent} strokeWidth={1} strokeDasharray="2 2" />
        <Line x1={68} y1={65} x2={50} y2={72} stroke={colors.accent} strokeWidth={1} strokeDasharray="2 2" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={25} y={25}>
        <Line x1={25} y1={8} x2={25} y2={38} stroke={colors.accent} strokeWidth={2.6} strokeLinecap="round" />
        <Path d="M25 10 Q20 3, 14 5 M25 10 Q30 3, 36 5" stroke={colors.accent} strokeWidth={1.8} fill="none" strokeLinecap="round" />
        <Path
          d="M24 14 Q10 8, 5 20 Q2 29, 14 31 Q6 38, 11 42 Q19 44, 24 33"
          fill="none"
          stroke={colors.accent}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
        <Path
          d="M26 14 Q40 8, 45 20 Q48 29, 36 31 Q44 38, 39 42 Q31 44, 26 33"
          fill="none"
          stroke={colors.accent}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
        <Circle cx={25} cy={9} r={2.8} fill={colors.accent} />
        <Circle cx={8} cy={20} r={2.2} fill={colors.accent} />
        <Circle cx={42} cy={20} r={2.2} fill={colors.accent} />
        <Circle cx={12} cy={40} r={2} fill={colors.accent} />
        <Circle cx={38} cy={40} r={2} fill={colors.accent} />
      </G>
    ),
  },

  group_creator: {
    slug: "group_creator",
    name: "Group Architect",
    shape: "drafting_tile",
    colors: {
      outer: ["#2dd4bf", "#0d9488", "#14b8a6"],
      inner: ["#134e4a", "#042f2e", "#115e59"],
      accent: "#ccfbf1",
      dark: "#042f2e",
      glow: alpha("#14b8a6", 0.5),
      ribbon: ["#0d9488", "#115e59"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Polygon
          points="24,8 76,8 92,24 92,76 76,92 24,92 8,76 8,24"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
        />
        <Polygon
          points="27,15 73,15 85,27 85,73 73,85 27,85 15,73 15,27"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
        />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.25}>
        <Line x1={15} y1={35} x2={85} y2={35} stroke={colors.accent} strokeWidth={0.8} strokeDasharray="3 3" />
        <Line x1={15} y1={50} x2={85} y2={50} stroke={colors.accent} strokeWidth={0.8} strokeDasharray="3 3" />
        <Line x1={15} y1={65} x2={85} y2={65} stroke={colors.accent} strokeWidth={0.8} strokeDasharray="3 3" />
        <Line x1={35} y1={15} x2={35} y2={85} stroke={colors.accent} strokeWidth={0.8} strokeDasharray="3 3" />
        <Line x1={50} y1={15} x2={50} y2={85} stroke={colors.accent} strokeWidth={0.8} strokeDasharray="3 3" />
        <Line x1={65} y1={15} x2={65} y2={85} stroke={colors.accent} strokeWidth={0.8} strokeDasharray="3 3" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Path d="M24 6 L12 38 M24 6 L36 38" stroke={colors.accent} strokeWidth={2.4} strokeLinecap="round" />
        <Circle cx={24} cy={6} r={3.5} fill={colors.accent} />
        <Path d="M16 26 Q24 22, 32 26" stroke={colors.accent} strokeWidth={1.8} fill="none" />
        <Circle cx={24} cy={18} r={3.2} fill={colors.accent} />
        <Circle cx={12} cy={38} r={3.5} fill={colors.accent} />
        <Circle cx={36} cy={38} r={3.5} fill={colors.accent} />
        <Circle cx={24} cy={38} r={3} fill="#0d9488" stroke={colors.accent} strokeWidth={1.5} />
      </G>
    ),
  },

  community_builder: {
    slug: "community_builder",
    name: "Community Pillar",
    shape: "acropolis_pediment",
    colors: {
      outer: ["#c084fc", "#7c3aed", "#9333ea"],
      inner: ["#581c87", "#3b0764", "#4c1d95"],
      accent: "#fae8ff",
      dark: "#3b0764",
      glow: alpha("#9333ea", 0.65),
      ribbon: ["#7c3aed", "#581c87"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M50 6 L88 28 L88 88 L12 88 L12 28 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <Path
          d="M50 14 L81 33 L81 82 L19 82 L19 33 Z"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
        />
        <Line x1={16} y1={31} x2={84} y2={31} stroke={colors.accent} strokeWidth={1.8} />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.3}>
        <Line x1={30} y1={42} x2={30} y2={78} stroke={colors.accent} strokeWidth={1} strokeDasharray="2 3" />
        <Line x1={50} y1={42} x2={50} y2={78} stroke={colors.accent} strokeWidth={1} strokeDasharray="2 3" />
        <Line x1={70} y1={42} x2={70} y2={78} stroke={colors.accent} strokeWidth={1} strokeDasharray="2 3" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Rect x={4} y={38} width={40} height={4} rx={1.5} fill={colors.accent} />
        <Rect x={6} y={12} width={36} height={3.5} rx={1} fill={colors.accent} />
        <Line x1={12} y1={15} x2={12} y2={38} stroke={colors.accent} strokeWidth={3} strokeLinecap="round" />
        <Line x1={24} y1={15} x2={24} y2={38} stroke={colors.accent} strokeWidth={3} strokeLinecap="round" />
        <Line x1={36} y1={15} x2={36} y2={38} stroke={colors.accent} strokeWidth={3} strokeLinecap="round" />
        <Polygon points="24,2 30,9 18,9" fill={colors.accent} />
        <Circle cx={24} cy={6} r={1.5} fill="#581c87" />
      </G>
    ),
  },

  story_creator: {
    slug: "story_creator",
    name: "Storyteller",
    shape: "open_grimoire",
    colors: {
      outer: ["#60a5fa", "#1d4ed8", "#2563eb"],
      inner: ["#1e1b4b", "#0f172a", "#1e3a8a"],
      accent: "#fef08a",
      dark: "#0f172a",
      glow: alpha("#2563eb", 0.55),
      ribbon: ["#1d4ed8", "#1e1b4b"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M50 14 C65 8, 85 10, 92 18 L92 82 C85 76, 65 74, 50 80 C35 74, 15 76, 8 82 L8 18 C15 10, 35 8, 50 14 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
        />
        <Path
          d="M50 20 C63 15, 80 16, 86 23 L86 76 C80 71, 63 69, 50 74 C37 69, 20 71, 14 76 L14 23 C20 16, 37 15, 50 20 Z"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
        />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.3}>
        <Circle cx={26} cy={34} r={1.5} fill={colors.accent} />
        <Circle cx={36} cy={46} r={1.5} fill={colors.accent} />
        <Circle cx={24} cy={58} r={1.5} fill={colors.accent} />
        <Line x1={26} y1={34} x2={36} y2={46} stroke={colors.accent} strokeWidth={0.8} />
        <Circle cx={74} cy={34} r={1.5} fill={colors.accent} />
        <Circle cx={64} cy={46} r={1.5} fill={colors.accent} />
        <Circle cx={76} cy={58} r={1.5} fill={colors.accent} />
        <Line x1={74} y1={34} x2={64} y2={46} stroke={colors.accent} strokeWidth={0.8} />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={25}>
        <Path
          d="M24 4 L27 16 L39 19 L27 22 L24 34 L21 22 L9 19 L21 16 Z"
          fill={colors.accent}
          stroke="#1d4ed8"
          strokeWidth={1.2}
        />
        <Circle cx={24} cy={19} r={3.5} fill="#1e1b4b" stroke={colors.accent} strokeWidth={1} />
        <Path d="M12 36 Q24 31, 36 36" stroke={colors.accent} strokeWidth={2} fill="none" strokeLinecap="round" />
        <Path d="M12 40 Q24 35, 36 40" stroke={colors.accent} strokeWidth={1.6} fill="none" strokeLinecap="round" />
      </G>
    ),
  },

  streak_master: {
    slug: "streak_master",
    name: "Streak Master",
    shape: "flame_sunburst",
    colors: {
      outer: ["#fbbf24", "#d97706", "#f59e0b"],
      inner: ["#78350f", "#451a03", "#7c2d12"],
      accent: "#fef3c7",
      dark: "#451a03",
      glow: alpha("#f59e0b", 0.7),
      ribbon: ["#f59e0b", "#b45309"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M50 4 Q72 16, 76 34 Q82 30, 88 44 Q94 60, 82 76 Q70 92, 50 94 Q30 92, 18 76 Q6 60, 12 44 Q18 30, 24 34 Q28 16, 50 4 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={2}
        />
        <Path
          d="M50 14 Q66 24, 70 38 Q74 34, 79 46 Q84 59, 74 72 Q64 84, 50 86 Q36 84, 26 72 Q16 59, 21 46 Q26 34, 30 38 Q34 24, 50 14 Z"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.4}
        />
      </G>
    ),
    renderTexture: () => (
      <G opacity={0.4}>
        <Circle cx={36} cy={62} r={1.8} fill="#ef4444" />
        <Circle cx={64} cy={58} r={1.8} fill="#facc15" />
        <Circle cx={48} cy={74} r={2.2} fill="#ef4444" />
        <Circle cx={56} cy={30} r={1.4} fill="#fef08a" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={24}>
        <Path d="M24 3 Q33 13, 33 22 Q33 34, 24 39 Q15 34, 15 22 Q15 15, 24 3 Z" fill={colors.accent} />
        <Path d="M24 14 Q29 20, 29 25 Q29 33, 24 36 Q19 33, 19 25 Q19 20, 24 14 Z" fill="#d97706" />
        <Path d="M24 23 Q26.5 26, 26.5 29 Q26.5 33, 24 35 Q21.5 33, 21.5 29 Q21.5 26, 24 23 Z" fill="#ef4444" />
      </G>
    ),
  },

  generous_heart: {
    slug: "generous_heart",
    name: "Generous Heart",
    shape: "heart_shield",
    colors: {
      outer: ["#fb7185", "#e11d48", "#f43f5e"],
      inner: ["#881337", "#4c0519", "#701a75"],
      accent: "#ffe4e6",
      dark: "#4c0519",
      glow: alpha("#f43f5e", 0.6),
      ribbon: ["#e11d48", "#be123c"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M50 26 C50 26, 36 6, 20 6 C8 6, 4 18, 4 28 C4 48, 28 68, 50 90 C72 68, 96 48, 96 28 C96 18, 92 6, 80 6 C64 6, 50 26, 50 26 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
        />
        <Path
          d="M50 32 C50 32, 38 14, 24 14 C14 14, 11 23, 11 31 C11 48, 32 64, 50 82 C68 64, 89 48, 89 31 C89 23, 86 14, 76 14 C62 14, 50 32, 50 32 Z"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
        />
      </G>
    ),
    renderTexture: () => (
      <G opacity={0.3}>
        <Circle cx={34} cy={30} r={1.5} fill="#fef08a" />
        <Circle cx={66} cy={30} r={1.5} fill="#fef08a" />
        <Circle cx={50} cy={52} r={2} fill="#fef08a" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={24}>
        <Path
          d="M24 8 C24 8, 17 2, 11 2 C6 2, 3 6, 3 11 C3 20, 15 28, 24 35 C33 28, 45 20, 45 11 C45 6, 42 2, 37 2 C31 2, 24 8, 24 8 Z"
          fill={colors.accent}
          stroke="#e11d48"
          strokeWidth={1.5}
        />
        <Path d="M10 26 Q17 22, 24 26 Q31 22, 38 26" stroke="#fbbf24" strokeWidth={2.4} fill="none" strokeLinecap="round" />
        <Line x1={24} y1={24} x2={24} y2={38} stroke="#fbbf24" strokeWidth={2.4} strokeLinecap="round" />
        <Circle cx={24} cy={24} r={3} fill="#fbbf24" />
      </G>
    ),
  },

  sticker_collector: {
    slug: "sticker_collector",
    name: "Sticker Collector",
    shape: "peeled_stamp",
    colors: {
      outer: ["#34d399", "#059669", "#10b981"],
      inner: ["#064e3b", "#022c22", "#064e3b"],
      accent: "#a7f3d0",
      dark: "#022c22",
      glow: alpha("#10b981", 0.5),
      ribbon: ["#10b981", "#047857"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M12 28 L50 8 L72 20 L72 32 L88 48 L88 72 L50 92 L12 72 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
        />
        <Polygon points="72,20 88,48 72,48" fill="#cbd5e1" stroke={colors.accent} strokeWidth={1.2} />
        <Path
          d="M18 32 L48 16 L66 26 L66 44 L82 56 L82 68 L50 84 L18 68 Z"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
        />
      </G>
    ),
    renderTexture: () => (
      <G opacity={0.3}>
        <Line x1={24} y1={36} x2={68} y2={76} stroke="#38bdf8" strokeWidth={2} strokeOpacity={0.4} />
        <Line x1={30} y1={32} x2={74} y2={72} stroke="#f43f5e" strokeWidth={2} strokeOpacity={0.4} />
        <Line x1={36} y1={28} x2={80} y2={68} stroke="#facc15" strokeWidth={2} strokeOpacity={0.4} />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Rect x={6} y={8} width={22} height={22} rx={5} fill={colors.accent} stroke="#059669" strokeWidth={1.5} />
        <Circle cx={13} cy={16} r={2} fill="#064e3b" />
        <Path d="M19 14 L23 18 M23 14 L19 18" stroke="#064e3b" strokeWidth={1.8} strokeLinecap="round" />
        <Path d="M13 23 Q17 27, 21 23" stroke="#064e3b" strokeWidth={1.8} fill="none" strokeLinecap="round" />
        <Polygon points="34,18 36,23 41,23 37,26 39,31 34,28 29,31 31,26 27,23 32,23" fill="#facc15" stroke="#ca8a04" strokeWidth={1} />
      </G>
    ),
  },

  early_adopter: {
    slug: "early_adopter",
    name: "Pioneer",
    shape: "astrolabe_rose",
    colors: {
      outer: ["#38bdf8", "#0284c7", "#0ea5e9"],
      inner: ["#0c4a6e", "#082f49", "#0369a1"],
      accent: "#bae6fd",
      dark: "#082f49",
      glow: alpha("#0ea5e9", 0.55),
      ribbon: ["#0284c7", "#0369a1"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Circle cx={50} cy={50} r={42} fill={`url(#${idPrefix}-outer)`} stroke={colors.accent} strokeWidth={1.8} />
        <Circle cx={50} cy={50} r={38} fill="none" stroke={colors.accent} strokeWidth={1.4} strokeDasharray="2 3" opacity={0.8} />
        <Circle cx={50} cy={50} r={33} fill={`url(#${idPrefix}-inner)`} stroke={colors.accent} strokeWidth={1.2} />
        <SvgText x={50} y={18} textAnchor="middle" fill={colors.accent} fontSize={7} fontWeight="bold">N</SvgText>
        <SvgText x={84} y={52} textAnchor="middle" fill={colors.accent} fontSize={7} fontWeight="bold">E</SvgText>
        <SvgText x={50} y={86} textAnchor="middle" fill={colors.accent} fontSize={7} fontWeight="bold">S</SvgText>
        <SvgText x={16} y={52} textAnchor="middle" fill={colors.accent} fontSize={7} fontWeight="bold">W</SvgText>
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.3}>
        <Line x1={24} y1={24} x2={76} y2={76} stroke={colors.accent} strokeWidth={0.8} />
        <Line x1={76} y1={24} x2={24} y2={76} stroke={colors.accent} strokeWidth={0.8} />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Polygon points="24,4 28,20 24,24" fill={colors.accent} />
        <Polygon points="24,4 20,20 24,24" fill="#0284c7" />
        <Polygon points="24,44 28,28 24,24" fill="#0284c7" />
        <Polygon points="24,44 20,28 24,24" fill={colors.accent} />
        <Polygon points="44,24 28,28 24,24" fill={colors.accent} />
        <Polygon points="44,24 28,20 24,24" fill="#0284c7" />
        <Polygon points="4,24 20,28 24,24" fill="#0284c7" />
        <Polygon points="4,24 20,20 24,24" fill={colors.accent} />
        <Circle cx={24} cy={24} r={3.2} fill="#facc15" stroke="#854d0e" strokeWidth={1} />
      </G>
    ),
  },

  verified_official: {
    slug: "verified_official",
    name: "Verified Official",
    shape: "heavy_knight_aegis",
    colors: {
      outer: ["#f43f5e", "#a855f7", "#ec4899"],
      inner: ["#881337", "#4c0519", "#581c87"],
      accent: "#ffe4e6",
      dark: "#4c0519",
      glow: alpha("#f43f5e", 0.7),
      ribbon: ["#e11d48", "#9333ea"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M50 4 L86 14 C86 46, 74 74, 50 94 C26 74, 14 46, 14 14 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={2}
        />
        <Circle cx={50} cy={11} r={2.4} fill="#06b6d4" stroke={colors.accent} strokeWidth={1} />
        <Circle cx={80} cy={22} r={2} fill="#06b6d4" stroke={colors.accent} strokeWidth={1} />
        <Circle cx={76} cy={56} r={2} fill="#06b6d4" stroke={colors.accent} strokeWidth={1} />
        <Circle cx={24} cy={56} r={2} fill="#06b6d4" stroke={colors.accent} strokeWidth={1} />
        <Circle cx={20} cy={22} r={2} fill="#06b6d4" stroke={colors.accent} strokeWidth={1} />
        <Path
          d="M50 14 L78 22 C78 48, 68 70, 50 85 C32 70, 22 48, 22 22 Z"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.4}
        />
      </G>
    ),
    renderTexture: () => (
      <G opacity={0.35}>
        <Line x1={30} y1={28} x2={70} y2={28} stroke="#06b6d4" strokeWidth={0.8} />
        <Line x1={28} y1={44} x2={72} y2={44} stroke="#06b6d4" strokeWidth={0.8} />
        <Line x1={32} y1={60} x2={68} y2={60} stroke="#06b6d4" strokeWidth={0.8} />
        <Line x1={40} y1={20} x2={40} y2={75} stroke="#06b6d4" strokeWidth={0.8} />
        <Line x1={60} y1={20} x2={60} y2={75} stroke="#06b6d4" strokeWidth={0.8} />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Path
          d="M12 24 L20 32 L36 14"
          fill="none"
          stroke={colors.accent}
          strokeWidth={4.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M12 24 L20 32 L36 14"
          fill="none"
          stroke="#06b6d4"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </G>
    ),
  },

  vip_member: {
    slug: "vip_member",
    name: "VIP Elite",
    shape: "imperial_coronet",
    colors: {
      outer: ["#fbbf24", "#d97706", "#fef08a"],
      inner: ["#78350f", "#451a03", "#7c2d12"],
      accent: "#fef9c3",
      dark: "#451a03",
      glow: alpha("#f59e0b", 0.75),
      ribbon: ["#f59e0b", "#b45309"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M14 68 L16 34 L32 48 L50 20 L68 48 L84 34 L86 68 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <Rect x={12} y={70} width={76} height={14} rx={4} fill={`url(#${idPrefix}-outer)`} stroke={colors.accent} strokeWidth={1.8} />
        <Circle cx={24} cy={77} r={3} fill="#ef4444" stroke={colors.accent} strokeWidth={1} />
        <Circle cx={37} cy={77} r={3} fill="#10b981" stroke={colors.accent} strokeWidth={1} />
        <Circle cx={50} cy={77} r={3.5} fill="#3b82f6" stroke={colors.accent} strokeWidth={1} />
        <Circle cx={63} cy={77} r={3} fill="#10b981" stroke={colors.accent} strokeWidth={1} />
        <Circle cx={76} cy={77} r={3} fill="#ef4444" stroke={colors.accent} strokeWidth={1} />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.35}>
        <Polygon points="50,38 52,44 48,44" fill={colors.accent} />
        <Polygon points="34,54 36,60 32,60" fill={colors.accent} />
        <Polygon points="66,54 68,60 64,60" fill={colors.accent} />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={20}>
        <Circle cx={2} cy={14} r={3.2} fill="#fef08a" stroke="#b45309" strokeWidth={1} />
        <Circle cx={24} cy={2} r={4.2} fill="#fef08a" stroke="#b45309" strokeWidth={1.2} />
        <Circle cx={46} cy={14} r={3.2} fill="#fef08a" stroke="#b45309" strokeWidth={1} />
        <Line x1={8} y1={42} x2={40} y2={18} stroke={colors.accent} strokeWidth={2.2} strokeLinecap="round" />
        <Line x1={40} y1={42} x2={8} y2={18} stroke={colors.accent} strokeWidth={2.2} strokeLinecap="round" />
        <Polygon points="24,20 28,26 24,32 20,26" fill="#fef08a" stroke="#b45309" strokeWidth={1} />
      </G>
    ),
  },

  friendly_face: {
    slug: "friendly_face",
    name: "Friendly Face",
    shape: "sunburst_squircle",
    colors: {
      outer: ["#cbd5e1", "#64748b", "#94a3b8"],
      inner: ["#334155", "#1e293b", "#0f172a"],
      accent: "#f1f5f9",
      dark: "#0f172a",
      glow: alpha("#94a3b8", 0.4),
      ribbon: ["#64748b", "#475569"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M50 8 C62 8, 72 12, 80 20 C88 28, 92 38, 92 50 C92 62, 88 72, 80 80 C72 88, 62 92, 50 92 C38 92, 28 88, 20 80 C12 72, 8 62, 8 50 C8 38, 12 28, 20 20 C28 12, 38 8, 50 8 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
        />
        <Circle cx={50} cy={50} r={34} fill={`url(#${idPrefix}-inner)`} stroke={colors.accent} strokeWidth={1.2} />
      </G>
    ),
    renderTexture: () => (
      <G opacity={0.3}>
        <Circle cx={50} cy={50} r={28} fill="none" stroke="#f59e0b" strokeWidth={1} strokeDasharray="3 4" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Circle cx={24} cy={24} r={16} fill="none" stroke={colors.accent} strokeWidth={2.4} />
        <Circle cx={18} cy={20} r={2.2} fill={colors.accent} />
        <Circle cx={30} cy={20} r={2.2} fill={colors.accent} />
        <Path d="M16 26 Q24 33, 32 26" stroke={colors.accent} strokeWidth={2.4} fill="none" strokeLinecap="round" />
        <Path d="M12 12 Q24 6, 36 12" stroke="#f59e0b" strokeWidth={2} fill="none" strokeLinecap="round" />
      </G>
    ),
  },

  reply_champion: {
    slug: "reply_champion",
    name: "Reply Champion",
    shape: "chevron_speed",
    colors: {
      outer: ["#38bdf8", "#0284c7", "#2563eb"],
      inner: ["#1e3a8a", "#0f172a", "#172554"],
      accent: "#dbeafe",
      dark: "#0f172a",
      glow: alpha("#0284c7", 0.55),
      ribbon: ["#0284c7", "#1d4ed8"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Polygon
          points="50,6 92,28 78,56 92,86 50,96 8,86 22,56 8,28"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <Polygon
          points="50,15 82,33 70,56 82,79 50,87 18,79 30,56 18,33"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
        />
      </G>
    ),
    renderTexture: () => (
      <G opacity={0.35}>
        <Line x1={30} y1={40} x2={50} y2={30} stroke="#38bdf8" strokeWidth={1.5} strokeLinecap="round" />
        <Line x1={30} y1={56} x2={70} y2={56} stroke="#38bdf8" strokeWidth={1.5} strokeLinecap="round" />
        <Line x1={30} y1={72} x2={50} y2={82} stroke="#38bdf8" strokeWidth={1.5} strokeLinecap="round" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Path
          d="M12 18 L24 8 L24 14 C34 14, 38 18, 38 28 C34 22, 30 20, 24 20 L24 26 Z"
          fill={colors.accent}
        />
        <Polygon points="34,10 36,15 41,15 37,18 39,23 34,20 29,23 31,18 27,15 32,15" fill="#facc15" />
      </G>
    ),
  },

  group_leader: {
    slug: "group_leader",
    name: "Group Leader",
    shape: "captain_crest",
    colors: {
      outer: ["#38bdf8", "#0284c7", "#0369a1"],
      inner: ["#0c4a6e", "#082f49", "#082f49"],
      accent: "#bae6fd",
      dark: "#082f49",
      glow: alpha("#0369a1", 0.55),
      ribbon: ["#0284c7", "#075985"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Polygon
          points="50,6 90,26 78,88 22,88 10,26"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <Polygon
          points="50,15 82,31 72,80 28,80 18,31"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
        />
        <Path d="M28 72 L50 82 L72 72" stroke={colors.accent} strokeWidth={2.4} fill="none" strokeLinecap="round" />
        <Path d="M32 64 L50 72 L68 64" stroke={colors.accent} strokeWidth={2.4} fill="none" strokeLinecap="round" />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.3}>
        <Circle cx={50} cy={46} r={18} fill="none" stroke={colors.accent} strokeWidth={1} strokeDasharray="3 3" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={24}>
        <Polygon
          points="24,6 29,18 42,18 31,26 35,38 24,30 13,38 17,26 6,18 19,18"
          fill={colors.accent}
          stroke="#0284c7"
          strokeWidth={1.5}
        />
        <Circle cx={24} cy={22} r={3} fill="#0c4a6e" />
      </G>
    ),
  },

  story_star: {
    slug: "story_star",
    name: "Story Star",
    shape: "cinema_star",
    colors: {
      outer: ["#c084fc", "#d946ef", "#a855f7"],
      inner: ["#4c1d95", "#3b0764", "#581c87"],
      accent: "#fae8ff",
      dark: "#3b0764",
      glow: alpha("#a855f7", 0.65),
      ribbon: ["#a855f7", "#7e22ce"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Polygon
          points="50,4 64,22 86,16 80,38 98,50 80,62 86,84 64,78 50,96 36,78 14,84 20,62 2,50 20,38 14,16 36,22"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <Circle cx={50} cy={50} r={28} fill={`url(#${idPrefix}-inner)`} stroke={colors.accent} strokeWidth={1.4} />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.35}>
        <Line x1={50} y1={22} x2={32} y2={44} stroke={colors.accent} strokeWidth={1.4} />
        <Line x1={72} y1={36} x2={52} y2={60} stroke={colors.accent} strokeWidth={1.4} />
        <Line x1={68} y1={68} x2={40} y2={66} stroke={colors.accent} strokeWidth={1.4} />
        <Line x1={50} y1={78} x2={68} y2={56} stroke={colors.accent} strokeWidth={1.4} />
        <Line x1={28} y1={64} x2={48} y2={40} stroke={colors.accent} strokeWidth={1.4} />
        <Line x1={32} y1={32} x2={60} y2={34} stroke={colors.accent} strokeWidth={1.4} />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Polygon
          points="24,2 29,15 43,15 32,24 36,37 24,29 12,37 16,24 5,15 19,15"
          fill={colors.accent}
          stroke="#d946ef"
          strokeWidth={1.5}
        />
        <Circle cx={24} cy={20} r={3.5} fill="#fef08a" />
      </G>
    ),
  },

  sticker_lover: {
    slug: "sticker_lover",
    name: "Sticker Lover",
    shape: "artist_palette",
    colors: {
      outer: ["#34d399", "#059669", "#10b981"],
      inner: ["#064e3b", "#022c22", "#064e3b"],
      accent: "#a7f3d0",
      dark: "#022c22",
      glow: alpha("#10b981", 0.5),
      ribbon: ["#10b981", "#047857"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Path
          d="M50 8 C74 8, 92 24, 92 48 C92 70, 78 88, 58 88 C48 88, 44 80, 36 80 C28 80, 24 88, 16 88 C8 88, 8 72, 8 50 C8 24, 26 8, 50 8 Z"
          fill={`url(#${idPrefix}-outer)`}
          stroke={colors.accent}
          strokeWidth={1.8}
        />
        <Ellipse cx={68} cy={68} rx={6} ry={8} fill={colors.dark} stroke={colors.accent} strokeWidth={1.2} />
        <Path
          d="M50 14 C70 14, 85 28, 85 48 C85 64, 76 76, 62 78 C56 64, 72 54, 76 60 C78 64, 76 68, 72 70 C60 76, 44 74, 38 74 C30 74, 26 82, 18 82 C14 82, 14 68, 14 50 C14 28, 28 14, 50 14 Z"
          fill={`url(#${idPrefix}-inner)`}
          stroke={colors.accent}
          strokeWidth={1.2}
        />
      </G>
    ),
    renderTexture: () => (
      <G opacity={0.4}>
        <Circle cx={28} cy={24} r={4} fill="#ef4444" />
        <Circle cx={48} cy={22} r={4} fill="#facc15" />
        <Circle cx={68} cy={28} r={4} fill="#38bdf8" />
        <Circle cx={24} cy={44} r={4} fill="#a855f7" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={26}>
        <Path d="M12 36 Q24 24, 36 28" stroke={colors.accent} strokeWidth={3} fill="none" strokeLinecap="round" />
        <Circle cx={24} cy={20} r={3} fill="#facc15" stroke="#ca8a04" strokeWidth={1} />
        <Path d="M22 20 L26 20" stroke="#000000" strokeWidth={1.2} strokeLinecap="round" />
      </G>
    ),
  },

  default: {
    slug: "default",
    name: "Achievement Medal",
    shape: "laureled_star",
    colors: {
      outer: ["#cbd5e1", "#64748b", "#94a3b8"],
      inner: ["#334155", "#1e293b", "#0f172a"],
      accent: "#f1f5f9",
      dark: "#0f172a",
      glow: alpha("#94a3b8", 0.4),
      ribbon: ["#64748b", "#475569"],
    },
    renderFrame: ({ idPrefix, colors }) => (
      <G>
        <Circle cx={50} cy={46} r={38} fill={`url(#${idPrefix}-outer)`} stroke={colors.accent} strokeWidth={1.5} />
        <Circle cx={50} cy={46} r={32} fill={`url(#${idPrefix}-inner)`} stroke={colors.accent} strokeWidth={1.2} />
      </G>
    ),
    renderTexture: ({ colors }) => (
      <G opacity={0.3}>
        <Circle cx={50} cy={46} r={22} fill="none" stroke={colors.accent} strokeWidth={1} strokeDasharray="3 3" />
      </G>
    ),
    renderEmblem: ({ colors }) => (
      <G x={26} y={22}>
        <Polygon points="24,6 29,18 42,18 31,26 35,38 24,30 13,38 17,26 6,18 19,18" fill={colors.accent} />
        <Circle cx={24} cy={22} r={4} fill="#0f172a" />
      </G>
    ),
  },
};

export function getBadgeArtwork(slug?: string | null): {
  spec: BadgeArtworkSpec;
  hasDedicated: boolean;
} {
  const key = String(slug || "").trim().toLowerCase();
  if (key === "storyteller") {
    return { spec: BADGE_ARTWORK_REGISTRY.story_creator, hasDedicated: true };
  }
  const dedicated = BADGE_ARTWORK_REGISTRY[key];
  if (dedicated && key !== "default") {
    return { spec: dedicated, hasDedicated: true };
  }
  return { spec: BADGE_ARTWORK_REGISTRY.default, hasDedicated: false };
}
