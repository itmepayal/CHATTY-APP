import { RADIUS } from "../../theme/radius";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { IconName, fonts, secondaryFonts, usePalette } from "../ui";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import { aiApi } from "../../lib/api/ai.api";
import { alpha } from "../../theme/theme";
import { aiSettingsStore, useAiSettings } from "../../lib/ai/aiSettingsStore";

export type AiMode = "correct" | "rewrite" | "hinglish";

export const TONES = [
  { key: "friendly", label: "Friendly", emoji: "😊" },
  { key: "casual", label: "Casual", emoji: "😎" },
  { key: "formal", label: "Formal", emoji: "🎩" },
  { key: "professional", label: "Professional", emoji: "💼" },
  { key: "persuasive", label: "Persuasive", emoji: "📝" },
  { key: "humorous", label: "Humorous", emoji: "😄" },
  { key: "concise", label: "Concise", emoji: "✨" },
  { key: "shorter", label: "Shorter", emoji: "↘️" },
  { key: "expand", label: "Detailed", emoji: "↗️" },
] as const;

type ToneKey = (typeof TONES)[number]["key"];

const MODES: {
  key: AiMode;
  label: string;
  short: string;
  icon: IconName;
  hint: string;
  cta: string;
}[] = [
  {
    key: "correct",
    label: "Fix grammar",
    short: "Fix",
    icon: "checkmark-done",
    hint: "Fixes spelling, grammar, and punctuation via backend AI",
    cta: "Fix my text",
  },
  {
    key: "rewrite",
    label: "Rewrite",
    short: "Rewrite",
    icon: "create-outline",
    hint: "Rewrites your message in your chosen tone",
    cta: "Rewrite",
  },
  {
    key: "hinglish",
    label: "Hinglish to English",
    short: "Hinglish",
    icon: "language",
    hint: "Converts Hinglish phrases to clear English",
    cta: "Translate to English",
  },
];

async function callAi(
  mode: AiMode,
  text: string,
  tone: ToneKey,
  signal?: AbortSignal,
): Promise<string> {
  if (mode === "correct") {
    const data = await aiApi.correct(text, signal);
    const out = data?.corrected;
    if (typeof out === "string" && out.trim()) return out.trim();
  } else if (mode === "rewrite") {
    const data = await aiApi.rewrite(text, tone, signal);
    const out = data?.rewritten;
    if (typeof out === "string" && out.trim()) return out.trim();
  } else {
    const data = await aiApi.hinglish(text, signal);
    const out = data?.translated;
    if (typeof out === "string" && out.trim()) return out.trim();
  }
  throw new Error("AI did not return a usable response. Try again.");
}

function normalizeAiAssistError(err: unknown): string {
  const e = err as {
    response?: { status?: number; data?: { message?: unknown } };
    message?: string;
    code?: string;
  };
  const status = e?.response?.status;
  const serverMsg =
    typeof e?.response?.data?.message === "string" &&
    e.response.data.message.trim()
      ? e.response.data.message.trim()
      : "";
  if (status === 401) return "Session expired. Sign in again to use AI Assist.";
  if (status === 429) return serverMsg || "AI is busy. Wait a moment and retry.";
  if (typeof status === "number" && status >= 500) {
    return "AI service is temporarily unavailable. Try again.";
  }
  if (!e?.response && e?.code === "ERR_NETWORK") {
    return "No internet connection. Check your network and retry.";
  }
  return serverMsg || e?.message || "Something went wrong. Please try again.";
}

type Props = {
  initialText?: string;
  initialMode?: AiMode;
  onApply: (text: string) => void;
  onCopy?: (text: string) => void;
  authToken?: string;
};

export default function AiAssistSheet({
  initialText = "",
  initialMode = "correct",
  onApply,
  onCopy,
}: Props) {
  const p = usePalette();
  const { settings: aiSettings, loaded: aiSettingsLoaded } = useAiSettings();
  const s = useMemo(() => makeStyles(p), [p]);
  const [mode, setMode] = useState<AiMode>(initialMode);
  const [input, setInput] = useState(initialText);
  const [toneOverride, setToneOverride] = useState<ToneKey | null>(null);
  const tone = toneOverride ?? aiSettings.defaultTone as ToneKey;
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reqId = useRef(0);
  const mounted = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => { if (!aiSettingsLoaded) void aiSettingsStore.load(); }, [aiSettingsLoaded]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const current = MODES.find((m) => m.key === mode)!;
  const canRun = !!input.trim() && !loading;
  const unchanged =
    result !== null && result.trim() === input.trim() && mode === "correct";

  const run = useCallback(async () => {
    const t = input.trim();
    if (!t) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const out = await callAi(mode, t, tone, controller.signal);
      if (!mounted.current || id !== reqId.current || controller.signal.aborted) {
        return;
      }
      setResult(out);
    } catch (e: unknown) {
      if (!mounted.current || id !== reqId.current || controller.signal.aborted) {
        return;
      }
      setError(normalizeAiAssistError(e));
    } finally {
      if (mounted.current && id === reqId.current) setLoading(false);
    }
  }, [input, mode, tone]);

  const switchMode = (m: AiMode) => {
    if (m === mode) return;
    reqId.current += 1;
    abortRef.current?.abort();
    setMode(m);
    setResult(null);
    setError(null);
    setLoading(false);
  };

  return (
    <View>
      <View style={s.titleRow}>
        <View style={s.titleIcon}>
          <Ionicons name="sparkles" size={15} color={p.primary} />
        </View>
        <SairaText style={s.title}>AI Assist</SairaText>
      </View>

      <View style={s.tabs}>
        {MODES.map((m) => {
          const on = m.key === mode;
          return (
            <Pressable
              key={m.key}
              onPress={() => switchMode(m.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={m.label}
              style={[s.tab, on && s.tabOn]}
            >
              <Ionicons
                name={m.icon}
                size={15}
                color={on ? p.onPrimary : p.primary}
              />
              <SairaText style={[s.tabText, on && { color: p.onPrimary }]}>
                {m.short}
              </SairaText>
            </Pressable>
          );
        })}
      </View>
      <SairaText style={s.hint}>{current.hint}</SairaText>

      <View style={s.inputBox}>
        <SairaTextInput
          value={input}
          onChangeText={(v) => {
            setInput(v);
            if (result || error) {
              setResult(null);
              setError(null);
            }
          }}
          placeholder={
            mode === "hinglish"
              ? "e.g. Kal meeting 4 baje hai, please join on time"
              : "Type or paste your message here"
          }
          placeholderTextColor={p.muted}
          multiline
          style={s.input}
          accessibilityLabel="Text for AI"
        />
        {!!input && (
          <Pressable
            onPress={() => {
              setInput("");
              setResult(null);
              setError(null);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear text"
            style={s.clearBtn}
          >
            <Ionicons name="close-circle" size={18} color={p.muted} />
          </Pressable>
        )}
      </View>

      {mode === "rewrite" && (
        <View style={{ marginTop: 10 }}>
          <SairaText style={s.label}>Tone</SairaText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.chips}
            keyboardShouldPersistTaps="handled"
          >
            {TONES.map((t) => {
              const on = t.key === tone;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => {
                    setToneOverride(t.key);
                    setResult(null);
                    setError(null);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  style={[s.chip, on && s.chipOn]}
                >
                  <SairaText style={s.chipEmoji}>{t.emoji}</SairaText>
                  <SairaText style={[s.chipText, on && { color: p.primary }]}>
                    {t.label}
                  </SairaText>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      <Pressable
        onPress={canRun ? () => void run() : undefined}
        accessibilityRole="button"
        accessibilityLabel={current.cta}
        accessibilityState={{ disabled: !canRun }}
        style={({ pressed }) => [
          s.runBtn,
          !canRun && { opacity: 0.45 },
          pressed && canRun && { transform: [{ scale: 0.98 }] },
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={p.onPrimary} />
        ) : (
          <Ionicons name="sparkles" size={16} color={p.onPrimary} />
        )}
        <SairaText style={s.runText}>{loading ? "Thinking..." : current.cta}</SairaText>
      </Pressable>

      {!!error && (
        <View style={s.errorBox}>
          <Ionicons name="alert-circle" size={18} color={p.danger} />
          <SairaText style={s.errorText}>{error}</SairaText>
          <Pressable
            onPress={() => void run()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Retry"
          >
            <SairaText style={s.retry}>Retry</SairaText>
          </Pressable>
        </View>
      )}

      {result !== null && !error && (
        <View style={s.resultBox}>
          <View style={s.resultHead}>
            <Ionicons
              name={unchanged ? "checkmark-circle" : "sparkles"}
              size={14}
              color={unchanged ? p.online : p.primary}
            />
            <SairaText style={[s.resultLabel, unchanged && { color: p.online }]}>
              {unchanged
                ? "No changes needed"
                : mode === "correct"
                  ? "Corrected"
                  : mode === "rewrite"
                    ? `Rewritten · ${TONES.find((t) => t.key === tone)?.label}`
                    : "English"}
            </SairaText>
          </View>

          {mode === "correct" ? <View>
            <SairaText style={[s.resultText, { color: p.muted, textDecorationLine: "line-through", marginBottom: 6 }]} selectable>{input}</SairaText>
            <SairaText style={s.resultText} selectable>
              {aiSettings.highlightChanges ? result.split(/(\s+)/).map((part, index) => <SairaText key={index} style={{ color: input.includes(part.trim()) || !part.trim() ? p.text : p.online }}>{part}</SairaText>) : result}
            </SairaText>
          </View> : <SairaText style={s.resultText} selectable>{result}</SairaText>}

          <View style={s.resultActions}>
            <Pressable
              onPress={() => void run()}
              accessibilityRole="button"
              accessibilityLabel="Try again"
              style={s.ghostBtn}
            >
              <Ionicons name="refresh" size={15} color={p.primary} />
              <SairaText style={s.ghostText}>Try again</SairaText>
            </Pressable>

            {!!onCopy && (
              <Pressable
                onPress={() => onCopy(result)}
                accessibilityRole="button"
                accessibilityLabel="Copy result"
                style={s.ghostBtn}
              >
                <Ionicons name="copy-outline" size={15} color={p.primary} />
                <SairaText style={s.ghostText}>Copy</SairaText>
              </Pressable>
            )}

            <Pressable
              onPress={() => onApply(result)}
              accessibilityRole="button"
              accessibilityLabel="Use this text"
              style={s.useBtn}
            >
              <Ionicons name="checkmark" size={16} color={p.onPrimary} />
              <SairaText style={s.useText}>Use this</SairaText>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function makeStyles(p: ReturnType<typeof usePalette>) {
  return StyleSheet.create({
    titleRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      marginBottom: 12,
    },
    titleIcon: {
      width: 28,
      height: 28,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.14),
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 20,
      color: p.text,
      includeFontPadding: false,
    },
    tabs: { flexDirection: "row", gap: 8, marginHorizontal: 12 },
    tab: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      height: 40,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.12),
    },
    tabOn: { backgroundColor: p.primary },
    tabText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      lineHeight: 17,
      color: p.primary,
      includeFontPadding: false,
    },
    hint: {
      marginHorizontal: 14,
      marginTop: 8,
      marginBottom: 10,
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },
    inputBox: {
      marginHorizontal: 12,
      minHeight: 84,
      maxHeight: 150,
      paddingHorizontal: 14,
      paddingRight: 36,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
    },
    input: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13.5,
      lineHeight: 19,
      color: p.text,
      paddingVertical: 12,
      includeFontPadding: false,
    },
    clearBtn: { position: "absolute", right: 10, top: 10 },
    label: {
      marginHorizontal: 14,
      marginBottom: 6,
      fontFamily: fonts.semiBold,
      fontSize: 11,
      lineHeight: 15,
      color: p.text2,
      includeFontPadding: false,
    },
    chips: { paddingHorizontal: 12, gap: 8 },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      height: 36,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1.5,
      borderColor: "transparent",
    },
    chipOn: {
      backgroundColor: alpha(p.primary, 0.12),
      borderColor: p.primary,
    },
    chipEmoji: { fontSize: 14, lineHeight: 19 },
    chipText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 17,
      color: p.text2,
      includeFontPadding: false,
    },
    runBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      height: 48,
      marginTop: 14,
      marginHorizontal: 12,
      borderRadius: RADIUS.global,
      backgroundColor: p.primary,
    },
    runText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.onPrimary,
      includeFontPadding: false,
    },
    errorBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginHorizontal: 12,
      marginTop: 12,
      padding: 12,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.danger, 0.12),
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: alpha(p.danger, 0.3),
    },
    errorText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 17,
      color: p.danger,
      includeFontPadding: false,
    },
    retry: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      lineHeight: 17,
      color: p.danger,
      includeFontPadding: false,
    },
    resultBox: {
      marginHorizontal: 12,
      marginTop: 14,
      padding: 14,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: alpha(p.primary, 0.25),
    },
    resultHead: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginBottom: 8,
    },
    resultLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      lineHeight: 15,
      color: p.primary,
      includeFontPadding: false,
    },
    resultText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 14,
      lineHeight: 21,
      color: p.text,
      includeFontPadding: false,
    },
    resultActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginTop: 14,
    },
    ghostBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 12,
      height: 38,
      borderRadius: RADIUS.global,
      backgroundColor: p.card,
      borderWidth: 1,
      borderColor: alpha(p.primary, 0.25),
    },
    ghostText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      lineHeight: 17,
      color: p.primary,
      includeFontPadding: false,
    },
    useBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      height: 38,
      borderRadius: RADIUS.global,
      backgroundColor: p.primary,
    },
    useText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      lineHeight: 18,
      color: p.onPrimary,
      includeFontPadding: false,
    },
  });
}
