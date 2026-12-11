import React, { useCallback, useRef } from "react";
import {
  BackHandler,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  IntroCard,
  NavRow,
  OptionRow,
  ScreenHeader,
  SectionTitle,
  SettingsGroup,
  SUCCESS,
  useFlash,
  useSettingsStyles,
  type IconName,
} from "../settings/settings";
import { usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { getBottomContentPadding } from "../../theme/layout";
import { fonts } from "../../theme/typography";
import {
  privacyStore,
  usePrivacyStore,
} from "../../lib/privacy/privacyStore";
import {
  EXCLUSION_META,
  type AudienceOption,
  type ExclusionField,
} from "./privacyConfig";
import { PrivacyDetailSkeleton } from "./PrivacySkeletons";

type Props = {
  title: string;
  subtitle: string;
  headerIcon: IconName;
  introTitle: string;
  introText: string;
  sectionTitle: string;
  sectionIcon: IconName;
  privacyKey:
    | "profilePhotoVisibility"
    | "aboutVisibility"
    | "groupAddPermission";
  options: readonly AudienceOption[];
  exceptionField?: ExclusionField;
  footerNote?: string;
};

export function PrivacyAudienceScreen({
  title,
  subtitle,
  headerIcon,
  introTitle,
  introText,
  sectionTitle,
  sectionIcon,
  privacyKey,
  options,
  exceptionField,
  footerNote,
}: Props) {
  const router = useRouter();
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const { privacy, loading, refreshing, savingCount, isLoaded, error, saveError } =
    usePrivacyStore();
  const [savedFlash, flashSaved] = useFlash(1800);
  const navBusyRef = useRef(false);

  const initialLoading = loading && !isLoaded;
  const saving = savingCount > 0;
  const selectedValue = String(privacy[privacyKey] ?? "everyone");
  const exceptionCount = exceptionField
    ? ((privacy[exceptionField] as string[] | undefined)?.length ?? 0)
    : 0;

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/privacy" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      navBusyRef.current = false;
      void privacyStore.loadAll({ refresh: false });
      const sub = BackHandler?.addEventListener?.(
        "hardwareBackPress",
        handleBack,
      );
      return () => sub?.remove?.();
    }, [handleBack]),
  );

  const openContactsPicker = useCallback(
    (field: ExclusionField) => {
      if (navBusyRef.current) return;
      navBusyRef.current = true;
      router.push(`/settings/privacy-contacts?field=${field}` as never);
      setTimeout(() => {
        navBusyRef.current = false;
      }, 350);
    },
    [router],
  );

  const handleSelectOption = async (val: string) => {
    if (saving) return;
    if (val === selectedValue) {
      if (val === "contacts_except" && exceptionField) {
        openContactsPicker(exceptionField);
      }
      return;
    }
    const ok = await privacyStore.setPrivacy(privacyKey as never, val as never);
    if (ok) {
      flashSaved();
      if (val === "contacts_except" && exceptionField) {
        openContactsPicker(exceptionField);
      }
    }
  };

  if (initialLoading) {
    return (
      <PrivacyDetailSkeleton
        optionCount={options.length}
        hasSecondaryCard={selectedValue === "contacts_except" && Boolean(exceptionField)}
        secondaryOptionCount={1}
      />
    );
  }

  const exclusionMeta = exceptionField ? EXCLUSION_META[exceptionField] : null;

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        icon={headerIcon}
        title={title}
        subtitle={subtitle}
        onBack={handleBack}
        sairaOnly
        right={
          saving ? (
            <HeaderPill icon="sync-outline" label="Saving" color={p.primary} />
          ) : savedFlash ? (
            <HeaderPill
              icon="checkmark-circle"
              label="Saved"
              color={SUCCESS}
            />
          ) : null
        }
      />

      <ScrollView
        contentContainerStyle={[
          s.content,
          s.contentCompact,
          { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void privacyStore.loadAll({ refresh: true });
            }}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {error && !isLoaded ? (
          <View style={st.alertStack}>
            <Banner tone="danger" text={error} sairaOnly />
            <ActionButton
              label="Retry"
              icon="refresh-outline"
              variant="ghost"
              onPress={() => {
                void privacyStore.loadAll({ refresh: true });
              }}
            />
          </View>
        ) : (
          <>
            {error ? (
              <>
                <Banner tone="warn" text={error} sairaOnly />
                <Gap size={20} />
              </>
            ) : null}

            {saveError ? (
              <>
                <Banner tone="danger" text={saveError} sairaOnly />
                <Gap size={20} />
              </>
            ) : null}

            <IntroCard
              icon={headerIcon}
              title={introTitle}
              text={introText}
            />

            <Gap size={20} />
            <SectionTitle
              title={sectionTitle}
              icon={sectionIcon}
              sairaOnly
              hint={saving ? "Saving…" : undefined}
            />
            <SettingsGroup compact>
              {options.map((opt, idx) => (
                <OptionRow
                  key={opt.value}
                  icon={opt.icon}
                  label={opt.label}
                  sub={opt.hint}
                  selected={selectedValue === opt.value}
                  disabled={saving}
                  last={idx === options.length - 1}
                  onPress={() => {
                    void handleSelectOption(opt.value);
                  }}
                />
              ))}
            </SettingsGroup>

            {selectedValue === "contacts_except" &&
            exceptionField &&
            exclusionMeta ? (
              <>
                <Gap size={20} />
                <SectionTitle
                  title="Excluded contacts"
                  icon="person-remove-outline"
                  sairaOnly
                />
                <SettingsGroup compact>
                  <NavRow
                    icon="people-outline"
                    label={exclusionMeta.title}
                    sub={exclusionMeta.subtitle}
                    value={
                      exceptionCount > 0
                        ? `${exceptionCount} excluded`
                        : "None"
                    }
                    sairaOnly
                    last
                    onPress={() => openContactsPicker(exceptionField)}
                  />
                </SettingsGroup>
              </>
            ) : null}

            {footerNote ? (
              <SairaText style={[st.footerNote, { color: p.muted }]}>
                {footerNote}
              </SairaText>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  alertStack: {
    gap: 10,
  },
  footerNote: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 10,
    paddingHorizontal: 4,
  },
});
