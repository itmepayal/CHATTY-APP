import { RADIUS } from "../../theme/radius";
import { SairaText, SairaTextInput } from "../ui/SairaText";
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Animated, KeyboardAvoidingView, Platform, Pressable, RefreshControlProps, ScrollView, StyleSheet, Switch, TextInputProps, View, type AccessibilityState, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { alpha } from "../../theme/theme";
import { secondaryFonts } from "../../theme/typography";
import { fonts, usePalette, UiPalette } from "./../ui";

const CompactSettingsContext = React.createContext(false);

export type IconName = keyof typeof Ionicons.glyphMap;
export type Tint = readonly [string, string];
export type SettingsStyles = ReturnType<typeof makeSettingsStyles>;
export type Tone = "primary" | "success" | "warn" | "danger";

export const DANGER = "#DC2626";
export const SUCCESS = "#16A34A";
export const WARN = "#D97706";
export const INFO = "#7C3AED";

const toneColor = (t: Tone, p: UiPalette) =>
  t === "danger"
    ? DANGER
    : t === "warn"
      ? WARN
      : t === "success"
        ? SUCCESS
        : p.primary;

export function useSettingsStyles() {
  const p = usePalette();
  return useMemo(() => makeSettingsStyles(p), [p]);
}

export function useFlash(ms = 2400) {
  const [on, setOn] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback(() => {
    setOn(true);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setOn(false), ms);
  }, [ms]);
  useEffect(
    () => () => {
      if (t.current) clearTimeout(t.current);
    },
    [],
  );
  return [on, show] as const;
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

export function ScreenHeader({
  icon,
  title,
  subtitle,
  right,
  onBack,
  sairaOnly = false,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onBack?: () => void;
  sairaOnly?: boolean;
}) {
  const router = useRouter();
  const p = usePalette();
  const s = useSettingsStyles();
  return (
    <View style={s.header}>
      <Pressable
        onPress={() => (onBack ? onBack() : router.back())}
        accessibilityRole="button"
        accessibilityLabel="Go back"
        hitSlop={8}
        style={({ pressed }) => [s.backBtn, pressed && { opacity: 0.6 }]}
      >
        <Ionicons name="chevron-back" size={22} color={p.text} />
      </Pressable>

      {icon ? (
        <View style={s.headerIcon}>
          <Ionicons name={icon} size={20} color={p.primary} />
        </View>
      ) : null}

      <View style={s.headerText}>
        <SairaText
          style={s.headerTitle}
          numberOfLines={1}
          accessibilityRole="header"
        >
          {title}
        </SairaText>
        {subtitle ? (
          <SairaText
            style={[s.headerSub, sairaOnly && { fontFamily: fonts.regular }]}
            numberOfLines={1}
          >
            {subtitle}
          </SairaText>
        ) : null}
      </View>

      {right}
    </View>
  );
}

export function Page({
  title,
  subtitle,
  icon,
  right,
  onBack,
  refreshControl,
  children,
  footer,
  compact = false,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  right?: React.ReactNode;
  onBack?: () => void;
  refreshControl?: React.ReactElement<RefreshControlProps>;
  children: React.ReactNode;
  footer?: React.ReactNode;
  compact?: boolean;
}) {
  const s = useSettingsStyles();
  return (
    <View style={s.safe}>
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1 }}>
        <ScreenHeader
          icon={icon}
          title={title}
          subtitle={subtitle}
          right={right}
          onBack={onBack}
        />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScrollView
            contentContainerStyle={[s.content, compact && s.contentCompact]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={refreshControl}
          >
            {children}
          </ScrollView>
          {footer ? <View style={s.footer}>{footer}</View> : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

/** Shared bottom action region for sticky settings actions. */
export function SettingsFooter({ children }: { children: React.ReactNode }) {
  const s = useSettingsStyles();
  return (
    <View style={[s.footer, { flexDirection: "row", alignItems: "center" }]}>
      {children}
    </View>
  );
}

export function HeaderPill({
  icon,
  label,
  color,
  onPress,
  accessibilityLabel,
}: {
  icon: IconName;
  label: string;
  color?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const c = color ?? p.primary;
  const body = (
    <>
      <Ionicons name={icon} size={13} color={c} />
      <SairaText style={[s.pillText, { color: c }]}>{label}</SairaText>
    </>
  );
  const bg = { backgroundColor: alpha(c, color ? 0.14 : 0.12) };

  if (!onPress) {
    return (
      <View
        style={[s.pill, bg]}
        accessibilityLabel={accessibilityLabel ?? label}
      >
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={8}
      style={({ pressed }) => [s.pill, bg, pressed && { opacity: 0.6 }]}
    >
      {body}
    </Pressable>
  );
}

export function SectionTitle({
  title,
  icon,
  hint,
  danger,
  sairaOnly = false,
}: {
  title: string;
  icon: IconName;
  hint?: string;
  danger?: boolean;
  sairaOnly?: boolean;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  return (
    <View style={s.sectionRow}>
      <View style={s.sectionLeft}>
        <Ionicons name={icon} size={15} color={danger ? DANGER : p.primary} />
        <SairaText style={[s.sectionTitle, danger && { color: DANGER }]}>
          {title}
        </SairaText>
      </View>
      {!!hint && (
        <SairaText style={[s.sectionHint, sairaOnly && { fontFamily: fonts.regular }]}>
          {hint}
        </SairaText>
      )}
    </View>
  );
}

export const SettingsHeader = ScreenHeader;
export const SettingsSection = SectionTitle;

export function SectionLabel({ children }: { children: string }) {
  const s = useSettingsStyles();
  return <SairaText style={s.sectionLabel}>{children}</SairaText>;
}

export function Body({ children }: { children: React.ReactNode }) {
  const s = useSettingsStyles();
  return <SairaText style={s.body}>{children}</SairaText>;
}

export function Gap({ size = 28 }: { size?: number }) {
  const s = useSettingsStyles();
  return <View style={[s.gap, { height: size }]} />;
}

export function Divider() {
  const s = useSettingsStyles();
  return <View style={s.divider} />;
}

export const SettingsDivider = Divider;

export function SettingsGroup({
  danger,
  compact = false,
  style,
  children,
}: {
  danger?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const s = useSettingsStyles();
  return (
    <CompactSettingsContext.Provider value={compact}>
      <View style={[s.group, danger && s.groupDanger, style]}>{children}</View>
    </CompactSettingsContext.Provider>
  );
}

export const SettingsCard = SettingsGroup;

export const Card = SettingsGroup;

/* ------------------------------------------------------------------ */
/* New: Hero, IntroCard, StepProgress, OtpInput                        */
/* ------------------------------------------------------------------ */

/** Centered, large icon + title + description. Use at the top of focused flows. */
export function Hero({
  icon,
  title,
  text,
  tone = "primary",
}: {
  icon: IconName;
  title: string;
  text?: string;
  tone?: Tone;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const c = toneColor(tone, p);
  return (
    <View style={s.hero}>
      <View style={[s.heroRing, { backgroundColor: alpha(c, 0.08) }]}>
        <View style={[s.heroCore, { backgroundColor: alpha(c, 0.16) }]}>
          <Ionicons name={icon} size={30} color={c} />
        </View>
      </View>
      <SairaText style={s.heroTitle} accessibilityRole="header">
        {title}
      </SairaText>
      {!!text && <SairaText style={s.heroText}>{text}</SairaText>}
    </View>
  );
}

/** Compact card with a tinted icon tile, title and description. */
export function IntroCard({
  icon,
  title,
  text,
  tone = "primary",
}: {
  icon: IconName;
  title: string;
  text?: string;
  tone?: Tone;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const c = toneColor(tone, p);
  return (
    <SettingsGroup>
      <View style={s.intro}>
        <View style={[s.introIcon, { backgroundColor: alpha(c, 0.14) }]}>
          <Ionicons name={icon} size={20} color={c} />
        </View>
        <View style={s.introBody}>
          <SairaText style={s.introTitle}>{title}</SairaText>
          {!!text && <SairaText style={s.introText}>{text}</SairaText>}
        </View>
      </View>
    </SettingsGroup>
  );
}

/** Numbered stepper with labels: ● ─ ● ─ ○ */
export function StepProgress({
  step,
  labels,
}: {
  step: number;
  labels: string[];
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  return (
    <View
      style={s.stepper}
      accessibilityLabel={`Step ${step} of ${labels.length}`}
    >
      {labels.map((l, i) => {
        const n = i + 1;
        const done = n < step;
        const on = n === step;
        return (
          <React.Fragment key={l}>
            {i > 0 && (
              <View
                style={[
                  s.stepLine,
                  n <= step && { backgroundColor: p.primary },
                ]}
              />
            )}
            <View style={s.stepItem}>
              <View
                style={[
                  s.stepDot,
                  (done || on) && {
                    backgroundColor: p.primary,
                    borderColor: p.primary,
                  },
                ]}
              >
                {done ? (
                  <Ionicons name="checkmark" size={14} color={p.onPrimary} />
                ) : (
                  <SairaText style={[s.stepNum, on && { color: p.onPrimary }]}>
                    {n}
                  </SairaText>
                )}
              </View>
              <SairaText
                style={[s.stepLabel, (on || done) && { color: p.text }]}
                numberOfLines={1}
              >
                {l}
              </SairaText>
            </View>
          </React.Fragment>
        );
      })}
    </View>
  );
}

/** Segmented one-time-code input: one box per digit, one hidden real input. */
export function OtpInput({
  value,
  onChange,
  length = 6,
  error,
  hint,
  autoFocus,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  error?: string;
  hint?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const [focus, setFocus] = useState(false);
  const cells = Array.from({ length }, (_, i) => i);
  const activeIdx = Math.min(value.length, length - 1);

  return (
    <View style={{ gap: 10 }}>
      <View style={s.otpRow}>
        {cells.map((i) => {
          const ch = value[i];
          const active = focus && i === activeIdx && !disabled;
          return (
            <View
              key={i}
              style={[
                s.otpCell,
                !!ch && { borderColor: alpha(p.primary, 0.45) },
                active && {
                  borderColor: p.primary,
                  backgroundColor: alpha(p.primary, 0.06),
                },
                !!error && { borderColor: DANGER },
              ]}
            >
              <SairaText style={s.otpChar}>{ch ?? ""}</SairaText>
            </View>
          );
        })}
        <SairaTextInput
          value={value}
          onChangeText={(t) => onChange(t.replace(/\D/g, "").slice(0, length))}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          keyboardType="number-pad"
          maxLength={length}
          autoFocus={autoFocus}
          editable={!disabled}
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          caretHidden
          selectionColor="transparent"
          accessibilityLabel={`${length}-digit code`}
          style={s.otpHidden}
        />
      </View>
      {error ? (
        <View style={s.otpMsg}>
          <Ionicons name="alert-circle" size={14} color={DANGER} />
          <SairaText style={s.error}>{error}</SairaText>
        </View>
      ) : hint ? (
        <SairaText style={[s.hint, { textAlign: "center" }]}>{hint}</SairaText>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Rows                                                                */
/* ------------------------------------------------------------------ */

export function IconTile({
  icon,
  danger,
  tint,
}: {
  icon: IconName;
  danger?: boolean;
  tint?: Tint;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const color = tint ? tint[1] : danger ? DANGER : p.primary;
  const bg = tint ? tint[0] : alpha(color, 0.12);
  return (
    <View style={[s.iconTile, { backgroundColor: bg }]}>
      <Ionicons name={icon} size={17} color={color} />
    </View>
  );
}

export const SettingsIconContainer = IconTile;

export function Setting({
  icon,
  leading,
  tint,
  label,
  sub,
  right,
  danger,
  disabled,
  last,
  onPress,
  accessibilityLabel,
  children,
  labelNumberOfLines,
  subNumberOfLines,
  subStyle,
  sairaOnly = false,
}: {
  icon?: IconName;
  leading?: React.ReactNode;
  tint?: Tint;
  label: string;
  sub?: string;
  right?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  last?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  children?: React.ReactNode;
  labelNumberOfLines?: number;
  subNumberOfLines?: number;
  subStyle?: StyleProp<TextStyle>;
  sairaOnly?: boolean;
}) {
  const s = useSettingsStyles();
  const compact = useContext(CompactSettingsContext);
  const inner = (
    <>
      <View style={[s.settingHead, disabled && { opacity: 0.58 }]}>
        {leading ?? (icon ? <IconTile icon={icon} danger={danger} tint={tint} /> : null)}
        <View style={s.settingText}>
          <SairaText numberOfLines={labelNumberOfLines} style={[s.settingLabel, danger && { color: DANGER }]}>
            {label}
          </SairaText>
          {!!sub && <SairaText numberOfLines={subNumberOfLines} style={[s.settingSub, sairaOnly && { fontFamily: fonts.regular }, subStyle]}>{sub}</SairaText>}
        </View>
        {right}
      </View>
      {children}
    </>
  );

  if (!onPress) {
    return <View style={[s.setting, compact && s.settingCompact, !last && s.settingDivider]}>{inner}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        s.setting,
        compact && s.settingCompact,
        !last && s.settingDivider,
        pressed && !disabled && { opacity: 0.6 },
      ]}
    >
      {inner}
    </Pressable>
  );
}

export const SettingsRow = Setting;

export function NavRow({
  icon,
  tint,
  label,
  sub,
  value,
  danger,
  last,
  sairaOnly = false,
  onPress,
}: {
  icon?: IconName;
  tint?: Tint;
  label: string;
  sub?: string;
  value?: string;
  danger?: boolean;
  last?: boolean;
  sairaOnly?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  return (
    <Setting
      icon={icon}
      tint={tint}
      label={label}
      sub={sub}
      danger={danger}
      last={last}
      sairaOnly={sairaOnly}
      onPress={onPress}
      accessibilityLabel={`${label}${sub ? `. ${sub}` : ""}${value ? `. ${value}` : ""}`}
      right={
        <>
          {!!value && <SairaText style={s.settingValue}>{value}</SairaText>}
          <Ionicons
            name="chevron-forward"
            size={16}
            color={danger ? alpha(DANGER, 0.6) : p.muted}
          />
        </>
      }
    />
  );
}

export function ToggleRow({
  icon,
  tint,
  label,
  sub,
  value,
  onValueChange,
  disabled,
  last,
}: {
  icon?: IconName;
  tint?: Tint;
  label: string;
  sub?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
  last?: boolean;
}) {
  const p = usePalette();
  return (
    <Setting
      icon={icon}
      tint={tint}
      label={label}
      sub={sub}
      disabled={disabled}
      last={last}
      right={
        <Switch
          value={value}
          disabled={disabled}
          onValueChange={onValueChange}
          trackColor={{ false: p.line, true: p.primary }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={p.line}
          accessibilityLabel={label}
        />
      }
    />
  );
}

export const SettingsToggle = ToggleRow;

export function OptionRow({
  icon,
  tint,
  label,
  sub,
  selected,
  onPress,
  last,
  disabled = false,
}: {
  icon?: IconName;
  tint?: Tint;
  label: string;
  sub?: string;
  selected: boolean;
  onPress: () => void;
  last?: boolean;
  disabled?: boolean;
}) {
  const s = useSettingsStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        s.setting,
        !last && s.settingDivider,
        disabled && { opacity: 0.58 },
        pressed && { opacity: 0.6 },
      ]}
    >
      <View style={s.settingHead}>
        {icon ? <IconTile icon={icon} tint={tint} /> : null}
        <View style={s.settingText}>
          <SairaText style={s.settingLabel}>{label}</SairaText>
          {!!sub && <SairaText style={s.settingSub}>{sub}</SairaText>}
        </View>
        <View style={[s.radio, selected && s.radioOn]}>
          {selected && <View style={s.radioDot} />}
        </View>
      </View>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  accentThumb = false,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  accentThumb?: boolean;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const [w, setW] = useState(0);
  const idx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const [pos] = useState(() => new Animated.Value(idx));

  useEffect(() => {
    Animated.spring(pos, {
      toValue: idx,
      useNativeDriver: true,
      speed: 22,
      bounciness: 4,
    }).start();
  }, [idx, pos]);

  const thumbW = w > 0 ? (w - 6) / options.length : 0;
  const translateX = pos.interpolate({
    inputRange: [0, Math.max(1, options.length - 1)],
    outputRange: [0, thumbW * Math.max(1, options.length - 1)],
  });

  return (
    <View
      style={[s.seg, accentThumb && { borderWidth: StyleSheet.hairlineWidth, borderColor: p.line }]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
    >
      {thumbW > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            s.segThumb,
            accentThumb && { backgroundColor: p.primary },
            { width: thumbW, transform: [{ translateX }] },
          ]}
        />
      )}
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            style={s.segItem}
          >
            <SairaText
              style={[
                s.segText,
                on && {
                  color: accentThumb ? p.onPrimary : p.text,
                  fontFamily: fonts.semiBold,
                },
              ]}
              numberOfLines={1}
            >
              {o.label}
            </SairaText>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Inputs & buttons                                                    */
/* ------------------------------------------------------------------ */

export function Field({
  label,
  error,
  hint,
  secure,
  icon,
  iconTint,
  right,
  ...rest
}: {
  label: string;
  error?: string;
  hint?: string;
  secure?: boolean;
  icon?: IconName;
  iconTint?: Tint;
  right?: React.ReactNode;
} & TextInputProps) {
  const p = usePalette();
  const s = useSettingsStyles();
  const [hidden, setHidden] = useState(!!secure);
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <SairaText style={s.fieldLabel}>{label}</SairaText>
      <View
        style={[
          s.input,
          focus && { borderColor: p.primary },
          !!error && { borderColor: DANGER },
        ]}
      >
        {icon ? <IconTile icon={icon} tint={iconTint} /> : null}
        <SairaTextInput
          {...rest}
          secureTextEntry={secure && hidden}
          placeholderTextColor={p.muted}
          onFocus={(e) => {
            setFocus(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocus(false);
            rest.onBlur?.(e);
          }}
          accessibilityLabel={label}
          style={[
            s.inputText,
            rest.multiline && {
              minHeight: 84,
              textAlignVertical: "top",
              paddingTop: 12,
            },
          ]}
        />
        {secure ? (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={hidden ? "Show password" : "Hide password"}
          >
            <Ionicons
              name={hidden ? "eye-outline" : "eye-off-outline"}
              size={19}
              color={p.muted}
            />
          </Pressable>
        ) : null}
        {right}
      </View>
      {error ? (
        <SairaText style={s.error}>{error}</SairaText>
      ) : hint ? (
        <SairaText style={s.hint}>{hint}</SairaText>
      ) : null}
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = "primary",
  icon,
  disabled,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "danger" | "ghost";
  icon?: IconName;
  disabled?: boolean;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const bg =
    variant === "primary"
      ? p.primary
      : variant === "danger"
        ? DANGER
        : p.surface;
  const fg = variant === "ghost" ? p.text : "#fff";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        s.button,
        { backgroundColor: bg },
        variant === "ghost" && { borderWidth: 1, borderColor: p.line },
        disabled && { opacity: 0.45 },
        pressed && { opacity: 0.85 },
      ]}
    >
      {icon ? <Ionicons name={icon} size={17} color={fg} /> : null}
      <SairaText style={[s.buttonText, { color: fg }]}>{label}</SairaText>
    </Pressable>
  );
}

export const SettingsButton = Button;

export type SettingsCategoryItem = {
  label: string;
  path: string;
  icon: IconName;
};

/** Horizontally scrollable settings route selector for narrow screens. */
export function SettingsCategorySelector({
  items,
  activePath,
  onSelect,
}: {
  items: readonly SettingsCategoryItem[];
  activePath: string;
  onSelect: (path: string) => void;
}) {
  const p = usePalette();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 10 }}
      accessibilityRole="tablist"
    >
      {items.map((item) => {
        const active = item.path === activePath;
        return (
          <Pressable
            key={item.path}
            onPress={() => !active && onSelect(item.path)}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              {
                minHeight: 40,
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                borderWidth: 1,
                borderColor: active ? p.primary : p.line,
                backgroundColor: active ? alpha(p.primary, 0.12) : p.card,
                paddingHorizontal: 13,
                borderRadius: RADIUS.global,
              },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Ionicons name={item.icon} size={15} color={active ? p.primary : p.muted} />
            <SairaText style={{ color: active ? p.primary : p.text2, fontSize: 13 }}>
              {item.label}
            </SairaText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Footer button (Cancel / primary / danger) with loading spinner. */
export function ActionButton({
  label,
  onPress,
  icon,
  variant = "primary",
  loading = false,
  disabled = false,
  flex,
  accessibilityState,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  variant?: "primary" | "danger" | "ghost";
  loading?: boolean;
  disabled?: boolean;
  flex?: number;
  accessibilityState?: AccessibilityState;
  accessibilityLabel?: string;
}) {
  const p = usePalette();
  const s = useSettingsStyles();
  const ghost = variant === "ghost";
  const bg = variant === "danger" ? DANGER : p.primary;
  const fg = ghost ? p.text : "#FFFFFF";
  const off = disabled && !loading;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{
        ...accessibilityState,
        disabled: disabled || loading,
        busy: loading,
      }}
      style={({ pressed }) => [
        s.actionBtn,
        ghost ? s.actionBtnGhost : { backgroundColor: bg },
        flex !== undefined && { flex },
        off && { opacity: 0.45 },
        pressed && !off && !loading && { opacity: ghost ? 0.7 : 0.88 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <Ionicons name={icon} size={16} color={fg} />
      ) : null}
      <SairaText style={[s.actionBtnText, { color: fg }]} numberOfLines={1}>
        {label}
      </SairaText>
    </Pressable>
  );
}

const TONES = {
  info: { color: INFO, icon: "information-circle" },
  success: { color: SUCCESS, icon: "shield-checkmark" },
  warn: { color: WARN, icon: "warning" },
  danger: { color: DANGER, icon: "alert-circle" },
} as const;

export function Banner({
  tone = "info",
  text,
  sairaOnly = false,
}: {
  tone?: keyof typeof TONES;
  text: string;
  sairaOnly?: boolean;
}) {
  const s = useSettingsStyles();
  const t = TONES[tone];
  return (
    <View
      style={[
        s.banner,
        {
          backgroundColor: alpha(t.color, 0.1),
          borderColor: alpha(t.color, 0.3),
        },
      ]}
      accessibilityRole="alert"
    >
      <View style={[s.bannerIcon, { backgroundColor: alpha(t.color, 0.16) }]}>
        <Ionicons name={t.icon as IconName} size={16} color={t.color} />
      </View>
      <SairaText style={[s.bannerText, sairaOnly && { fontFamily: fonts.medium }]}>
        {text}
      </SairaText>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

export const makeSettingsStyles = (p: UiPalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: p.bg },
    content: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 48 },
    contentCompact: { paddingTop: 12, paddingBottom: 28 },
    gap: { height: 28 },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: p.line },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 12,
      gap: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: p.line,
      backgroundColor: p.bg,
    },

    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 14,
      backgroundColor: p.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
    },
    headerIcon: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.14),
      alignItems: "center",
      justifyContent: "center",
    },
    headerText: { flex: 1, minWidth: 0 },
    headerTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 18,
      lineHeight: 23,
      color: p.text,
      letterSpacing: -0.3,
      includeFontPadding: false,
    },
    headerSub: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      height: 32,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
    },
    pillText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      lineHeight: 16,
      includeFontPadding: false,
    },

    sectionRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 10,
      paddingHorizontal: 2,
    },
    sectionLeft: { flexDirection: "row", alignItems: "center", gap: 6 },
    sectionTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 19,
      color: p.text,
      includeFontPadding: false,
    },
    sectionHint: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 15,
      color: p.muted,
      includeFontPadding: false,
    },
    sectionLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      lineHeight: 16,
      letterSpacing: 0.6,
      textTransform: "uppercase",
      color: p.muted,
      marginBottom: 8,
      marginLeft: 4,
      includeFontPadding: false,
    },
    body: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      lineHeight: 20,
      color: p.muted,
      includeFontPadding: false,
    },

    group: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
      paddingHorizontal: 14,
      overflow: "hidden",
    },
    groupDanger: {
      borderColor: alpha(DANGER, 0.3),
      backgroundColor: alpha(DANGER, 0.03),
    },
    setting: { paddingVertical: 14, gap: 12 },
    settingCompact: { paddingVertical: 10, gap: 8 },
    settingDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
    },
    settingHead: { flexDirection: "row", alignItems: "center", gap: 12 },
    settingText: { flex: 1, minWidth: 0 },
    iconTile: {
      width: 34,
      height: 34,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    settingLabel: {
      fontFamily: fonts.medium,
      fontSize: 14,
      lineHeight: 19,
      color: p.text,
      includeFontPadding: false,
    },
    settingSub: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
      marginTop: 1,
      includeFontPadding: false,
    },
    settingValue: {
      fontFamily: secondaryFonts.medium,
      fontSize: 12.5,
      lineHeight: 17,
      color: p.muted,
      includeFontPadding: false,
    },

    /* hero */
    hero: { alignItems: "center", gap: 8, paddingVertical: 4 },
    heroRing: {
      width: 96,
      height: 96,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 6,
    },
    heroCore: {
      width: 68,
      height: 68,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    heroTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 21,
      lineHeight: 27,
      letterSpacing: -0.4,
      color: p.text,
      textAlign: "center",
      includeFontPadding: false,
    },
    heroText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      lineHeight: 19,
      color: p.muted,
      textAlign: "center",
      maxWidth: 320,
      includeFontPadding: false,
    },

    /* intro card */
    intro: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 14,
    },
    introIcon: {
      width: 42,
      height: 42,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    introBody: { flex: 1, minWidth: 0 },
    introTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 19,
      color: p.text,
      includeFontPadding: false,
    },
    introText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: p.muted,
      marginTop: 2,
      includeFontPadding: false,
    },

    /* stepper */
    stepper: { flexDirection: "row", alignItems: "flex-start" },
    stepItem: { width: 72, alignItems: "center", gap: 6 },
    stepDot: {
      width: 30,
      height: 30,
      borderRadius: RADIUS.global,
      borderWidth: 1.5,
      borderColor: p.line,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    stepNum: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: p.muted,
      includeFontPadding: false,
    },
    stepLabel: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      lineHeight: 15,
      color: p.muted,
      includeFontPadding: false,
    },
    stepLine: {
      flex: 1,
      height: 2,
      borderRadius: RADIUS.full,
      marginTop: 14,
      backgroundColor: p.line,
    },

    /* otp */
    otpRow: { flexDirection: "row", gap: 8, justifyContent: "center" },
    otpCell: {
      flex: 1,
      maxWidth: 52,
      height: 60,
      borderRadius: RADIUS.global,
      borderWidth: 1.5,
      borderColor: p.line,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    otpChar: {
      fontFamily: fonts.semiBold,
      fontSize: 24,
      lineHeight: 30,
      color: p.text,
      includeFontPadding: false,
    },
    otpHidden: { ...StyleSheet.absoluteFill, opacity: 0 },
    otpMsg: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },

    radio: {
      width: 20,
      height: 20,
      borderRadius: RADIUS.global,
      borderWidth: 2,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
    },
    radioOn: { borderColor: p.primary },
    radioDot: {
      width: 10,
      height: 10,
      borderRadius: RADIUS.full,
      backgroundColor: p.primary,
    },

    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 14,
      borderRadius: RADIUS.global,
      borderWidth: 1,
    },
    bannerIcon: {
      width: 30,
      height: 30,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    bannerText: {
      flex: 1,
      fontFamily: secondaryFonts.medium,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.text,
      includeFontPadding: false,
    },

    seg: {
      flexDirection: "row",
      padding: 3,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    segThumb: {
      position: "absolute",
      top: 3,
      bottom: 3,
      left: 3,
      borderRadius: RADIUS.global,
      backgroundColor: p.card,
      shadowColor: "#000",
      shadowOpacity: 0.08,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    segItem: {
      flex: 1,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
    },
    segText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 16,
      color: p.text2,
      includeFontPadding: false,
    },

    fieldLabel: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.text,
      includeFontPadding: false,
    },
    input: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: p.surface,
      borderRadius: RADIUS.global,
      borderWidth: 1.5,
      borderColor: "transparent",
      paddingHorizontal: 14,
    },
    inputText: {
      flex: 1,
      minHeight: 48,
      fontFamily: secondaryFonts.regular,
      fontSize: 14,
      color: p.text,
      includeFontPadding: false,
    },
    error: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 16,
      color: DANGER,
      includeFontPadding: false,
    },
    hint: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },

    button: {
      height: 50,
      borderRadius: RADIUS.global,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    buttonText: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      lineHeight: 20,
      includeFontPadding: false,
    },

    actionBtn: {
      minWidth: 0,
      height: 48,
      borderRadius: RADIUS.global,
      paddingHorizontal: 14,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
    },
    actionBtnGhost: {
      backgroundColor: "transparent",
      borderWidth: 1,
      borderColor: p.line,
    },
    actionBtnText: {
      flexShrink: 1,
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      lineHeight: 18,
      includeFontPadding: false,
    },
  });
