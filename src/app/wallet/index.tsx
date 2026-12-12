import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  Share,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { usePalette, fonts, type UiPalette } from "../../components/ui";
import { getBottomContentPadding } from "../../theme/layout";
import { SairaText } from "../../components/ui/SairaText";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  NavRow,
  Setting,
  ScreenHeader,
  SectionTitle,
  SettingsGroup,
  useSettingsStyles,
} from "../../components/settings/settings";
import { GiftSkeletonBlock } from "../../components/gifts/GiftSkeletonBlock";
import { WalletOverviewSkeleton, WalletSkeletonRow } from "../../components/wallet/WalletSkeletons";
import {
  giftsStore,
  useGiftsStore,
  type GiftTxFilter,
} from "../../lib/gifts/giftsStore";
import { giftsApi, type GiftTransaction } from "../../lib/api/gifts.api";
import { useToast } from "../../hooks/useToast";
import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];
type Rewards = Awaited<ReturnType<typeof giftsApi.rewards>>;

const ACHIEVEMENT_PREVIEW = 4;

const TX_FILTERS: { key: GiftTxFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "credits", label: "Credits" },
  { key: "debits", label: "Debits" },
  { key: "gift_sent", label: "Gift purchases" },
  { key: "refunds", label: "Refunds" },
];

const CREDIT_TYPES = new Set([
  "bonus",
  "admin_credit",
  "gift_received",
  "refund",
  "daily_login",
  "daily_checkin",
  "referral_reward",
  "campaign_reward",
  "achievement_reward",
]);

const TX_META: Record<string, { label: string; icon: IconName }> = {
  bonus: { label: "Welcome Coins", icon: "sparkles-outline" },
  admin_credit: { label: "Admin reward", icon: "shield-checkmark-outline" },
  admin_debit: { label: "Admin adjustment", icon: "shield-outline" },
  gift_received: { label: "Gift received", icon: "gift-outline" },
  gift_sent: { label: "Gift purchase", icon: "gift-outline" },
  refund: { label: "Refund", icon: "return-down-back-outline" },
  daily_login: { label: "Daily login reward", icon: "log-in-outline" },
  daily_checkin: { label: "Daily check-in reward", icon: "calendar-outline" },
  referral_reward: { label: "Referral reward", icon: "people-outline" },
  campaign_reward: { label: "Campaign reward", icon: "megaphone-outline" },
  achievement_reward: { label: "Achievement reward", icon: "ribbon-outline" },
  sticker_purchase: { label: "Sticker purchase", icon: "happy-outline" },
};

const txLabel = (tx: GiftTransaction) => {
  if (tx.giftName)
    return tx.type === "gift_sent"
      ? `Gift purchase · ${tx.giftName}`
      : `Gift · ${tx.giftName}`;
  return TX_META[tx.type]?.label || tx.type.replace(/_/g, " ");
};

const formatDateTime = (value: string | number | Date) =>
  new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const errorMessage = (error: unknown, fallback: string) =>
  (error as { message?: string })?.message || fallback;

export default function WalletScreen() {
  const router = useRouter();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const s = useSettingsStyles();
  const ui = makeStyles(p);
  const toast = useToast();
  const state = useGiftsStore();

  const [filter, setFilter] = useState<GiftTxFilter>("all");
  const [claiming, setClaiming] = useState(false);
  const [campaignClaiming, setCampaignClaiming] = useState<string | null>(null);
  const [rewardData, setRewardData] = useState<Rewards | null>(null);
  const [rewardsLoading, setRewardsLoading] = useState(true);
  const [pulling, setPulling] = useState(false);

  const claimLock = useRef(false);
  const campaignLock = useRef(false);
  // Refs keep the focus effect stable, so a filter change fetches only once.
  const filterRef = useRef<GiftTxFilter>("all");
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  const loadWallet = useCallback(
    () => giftsStore.loadWalletTab({ txType: filterRef.current }),
    [],
  );

  const loadRewards = useCallback(async () => {
    setRewardsLoading(true);
    try {
      setRewardData(await giftsApi.rewards());
    } catch (error) {
      toastRef.current.error(
        errorMessage(error, "Could not load earning opportunities."),
      );
    } finally {
      setRewardsLoading(false);
    }
  }, []);

  const refreshAll = useCallback(
    () => Promise.all([loadWallet(), loadRewards()]),
    [loadWallet, loadRewards],
  );

  useFocusEffect(
    useCallback(() => {
      void refreshAll();
    }, [refreshAll]),
  );

  const onPullRefresh = async () => {
    setPulling(true);
    try {
      await refreshAll();
    } finally {
      setPulling(false);
    }
  };

  const selectFilter = (next: GiftTxFilter) => {
    if (next === filterRef.current) return;
    filterRef.current = next;
    setFilter(next);
    void loadWallet();
  };

  const claimCheckIn = async () => {
    if (!rewardData?.wallet.canClaimDailyCheckIn || claimLock.current) return;
    claimLock.current = true;
    setClaiming(true);
    try {
      const result = await giftsApi.claimCheckIn();
      await refreshAll();
      toast.success(result.message || `Added ${result.claimedAmount} Coins.`);
    } catch (error) {
      toast.error(errorMessage(error, "Could not claim the daily bonus."));
    } finally {
      claimLock.current = false;
      setClaiming(false);
    }
  };

  const claimCampaign = async (id: string) => {
    if (campaignLock.current) return;
    campaignLock.current = true;
    setCampaignClaiming(id);
    try {
      const result = await giftsApi.claimCampaign(id);
      toast.success(
        result.processing
          ? "Reward is processing."
          : `Added ${result.amount} Coins.`,
      );
      await refreshAll();
    } catch (error) {
      toast.error(errorMessage(error, "Could not claim this campaign reward."));
    } finally {
      campaignLock.current = false;
      setCampaignClaiming(null);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await Clipboard.setStringAsync(code);
      toast.success("Referral code copied.");
    } catch {
      toast.error("Could not copy the code.");
    }
  };

  const shareInvite = async (code: string, url?: string | null) => {
    try {
      await Share.share({
        message: url || `Join me on Chatty with referral code ${code}`,
      });
    } catch {
      toast.error("Could not open sharing.");
    }
  };

  const wallet = state.wallet;
  const balance = wallet ? (wallet.availableBalance ?? wallet.balance) : null;
  const earned = wallet
    ? (wallet.totalCredits ?? wallet.totalReceived ?? null)
    : null;
  const spent = wallet
    ? (wallet.totalDebits ?? wallet.totalSpent ?? null)
    : null;
  const initialWalletLoading = state.tabLoading && !wallet && state.transactions.length === 0;

  const config = rewardData?.config;
  const enabled = Boolean(config?.enabled);
  const streak = Number(rewardData?.wallet.dailyCheckInStreak || 0);
  const canCheckIn = Boolean(rewardData?.wallet.canClaimDailyCheckIn);
  const milestones = config?.dailyCheckIn?.enabled
    ? [...(config.dailyCheckIn.streakRewards || [])].sort(
        (a, b) => a.day - b.day,
      )
    : [];
  const reached = milestones.filter((item) => streak + 1 >= item.day);
  const checkInAmount =
    reached[reached.length - 1]?.amount ??
    config?.dailyCheckIn?.baseAmount ??
    0;

  const achievements = enabled ? (rewardData?.achievements ?? []) : [];
  const visibleAchievements = achievements.slice(0, ACHIEVEMENT_PREVIEW);
  const campaigns = enabled ? (rewardData?.campaigns ?? []) : [];
  const nothingToEarn =
    Boolean(rewardData) &&
    (!enabled ||
      (!config?.dailyLogin?.enabled &&
        !config?.dailyCheckIn?.enabled &&
        !config?.referral?.enabled &&
        !achievements.length &&
        !campaigns.length));

  const completedClaims = (rewardData?.claims ?? []).filter(
    (claim) => claim.status === "completed",
  );

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <ScreenHeader
        sairaOnly
        icon="wallet-outline"
        title="Wallet"
        subtitle="Your Chatty Coins"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh wallet"
            hitSlop={10}
            disabled={state.tabLoading || rewardsLoading}
            onPress={() => void refreshAll()}
            style={({ pressed }) => [ui.headerAction, pressed && ui.pressed]}
          >
            {state.tabLoading || rewardsLoading ? (
              <ActivityIndicator size="small" color={p.primary} />
            ) : (
              <Ionicons name="refresh-outline" size={19} color={p.primary} />
            )}
          </Pressable>
        }
      />

      <ScrollView
        contentContainerStyle={[
          s.content,
          ui.content,
          { paddingBottom: getBottomContentPadding(insets.bottom) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => void onPullRefresh()}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {!!state.error && (
          <View style={ui.errorBlock}>
            <Banner tone="danger" text={state.error} sairaOnly />
            <ActionButton
              label="Try again"
              icon="refresh-outline"
              variant="ghost"
              onPress={() => void refreshAll()}
            />
          </View>
        )}

        {initialWalletLoading ? <WalletOverviewSkeleton p={p} /> : <>

        <SectionTitle sairaOnly title="Wallet overview" icon="wallet-outline" />
        <SettingsGroup compact>
          <Setting
            sairaOnly
            icon="disc-outline"
            label="Available balance"
            sub="Coins ready to use"
            right={
              balance === null && state.tabLoading ? (
                <Skeleton p={p} style={ui.balanceSkeleton} />
              ) : (
                <SairaText
                  style={[s.settingValue, ui.balanceValue]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {balance === null ? "—" : balance.toLocaleString()} Coins
                </SairaText>
              )
            }
          />
          <Setting
            sairaOnly
            icon="trending-up-outline"
            label="Total earned"
            sub="Coins credited to your wallet"
            right={
              <SairaText style={s.settingValue}>
                {earned === null ? "—" : earned.toLocaleString()}
              </SairaText>
            }
          />
          <Setting
            sairaOnly
            icon="bag-handle-outline"
            label="Total spent"
            sub="Coins used for purchases"
            right={
              <SairaText style={s.settingValue}>
                {spent === null ? "—" : spent.toLocaleString()}
              </SairaText>
            }
            last
          />
        </SettingsGroup>

        <Gap size={20} />
        <SectionTitle sairaOnly title="Earn Coins" icon="sparkles-outline" />
        {rewardsLoading && !rewardData ? (
          <SettingsGroup compact>
            {[0, 1, 2].map((i) => (
              <WalletSkeletonRow key={i} p={p} last={i === 2} />
            ))}
          </SettingsGroup>
        ) : null}
        {!rewardsLoading && !rewardData ? (
          <SettingsGroup compact>
            <Setting
              sairaOnly
              icon="cloud-offline-outline"
              label="Rewards unavailable"
              sub="We couldn’t load earning opportunities. Tap to retry."
              onPress={() => void loadRewards()}
              right={
                <Ionicons name="refresh-outline" size={17} color={p.primary} />
              }
              last
            />
          </SettingsGroup>
        ) : null}
        {nothingToEarn ? (
          <SettingsGroup compact>
            <Setting
              sairaOnly
              icon="gift-outline"
              label="No rewards available"
              sub="Check back later for new ways to earn Coins."
              last
            />
          </SettingsGroup>
        ) : null}
        {enabled &&
        (config?.dailyLogin?.enabled ||
          config?.dailyCheckIn?.enabled ||
          config?.referral?.enabled) ? (
          <SettingsGroup compact>
            {config?.dailyLogin?.enabled && (
              <Setting
                sairaOnly
                icon="log-in-outline"
                label="Daily login reward"
                sub={
                  rewardData?.wallet.dailyLoginClaimed
                    ? "Claimed today"
                    : "Added automatically on your first login each day"
                }
                right={
                  <SairaText
                    style={s.settingValue}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    +{config.dailyLogin.amount.toLocaleString()}
                  </SairaText>
                }
                last={
                  !config.dailyCheckIn?.enabled && !config.referral?.enabled
                }
              />
            )}
            {config?.dailyCheckIn?.enabled && (
              <Setting
                sairaOnly
                icon="calendar-outline"
                label="Daily check-in"
                sub={
                  canCheckIn
                    ? `Day ${streak + 1} · +${checkInAmount.toLocaleString()} Coins`
                    : "Done for today. Come back tomorrow."
                }
                onPress={canCheckIn ? () => void claimCheckIn() : undefined}
                disabled={!canCheckIn || claiming}
                right={
                  claiming ? (
                    <ActivityIndicator size="small" color={p.primary} />
                  ) : (
                    <HeaderPill
                      icon={
                        canCheckIn
                          ? "arrow-down-circle-outline"
                          : "checkmark-circle-outline"
                      }
                      label={canCheckIn ? "Check in" : "Claimed"}
                      color={canCheckIn ? p.primary : p.muted}
                    />
                  )
                }
                last={!config.referral?.enabled}
              />
            )}
            {config?.referral?.enabled && rewardData && (
              <>
                <NavRow
                  sairaOnly
                  icon="people-outline"
                  label="Invite friends"
                  sub={`${rewardData.referral.rewarded} rewarded · Invitees earn ${config.referral.inviteeAmount} Coins`}
                  value={`+${config.referral.inviterAmount}`}
                  onPress={() =>
                    void shareInvite(
                      rewardData.referral.code || "",
                      rewardData.referral.inviteUrl,
                    )
                  }
                />
                {rewardData.referral.code ? (
                  <Setting
                    sairaOnly
                    icon="ticket-outline"
                    label="Your referral code"
                    sub="Tap to copy and share with friends"
                    onPress={() =>
                      void copyCode(rewardData.referral.code || "")
                    }
                    right={
                      <SairaText style={s.settingValue}>
                        {rewardData.referral.code}
                      </SairaText>
                    }
                    last
                  />
                ) : null}
              </>
            )}
          </SettingsGroup>
        ) : null}

        {enabled && milestones.length > 0 && (
          <>
            <Gap size={20} />
            <SectionTitle
              sairaOnly
              title="Streak Rewards"
              icon="flame-outline"
            />
            <SettingsGroup compact>
              {milestones.map((item, index) => (
                <Setting
                  sairaOnly
                  key={`streak-${item.day}`}
                  icon={
                    streak >= item.day
                      ? "checkmark-circle-outline"
                      : "flame-outline"
                  }
                  label={`Day ${item.day} streak reward`}
                  sub={
                    streak >= item.day
                      ? "Milestone reached"
                      : `${Math.max(0, item.day - streak)} check-ins to go`
                  }
                  right={
                    <SairaText
                      style={s.settingValue}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      +{Number(item.amount).toLocaleString()} Coins
                    </SairaText>
                  }
                  last={index === milestones.length - 1}
                />
              ))}
            </SettingsGroup>
          </>
        )}

        {campaigns.length > 0 && (
          <>
            <Gap size={20} />
            <SectionTitle
              sairaOnly
              title="Special events"
              icon="megaphone-outline"
            />
            <SettingsGroup compact>
              {campaigns.map((campaign, index) => {
                const full =
                  campaign.maxClaims > 0 &&
                  campaign.claimedCount >= campaign.maxClaims;
                const label = campaign.claimed
                  ? "Claimed"
                  : campaign.eligible
                    ? "Claim reward"
                    : full
                      ? "Fully claimed"
                      : "Not eligible";
                const available =
                  !campaign.claimed && campaign.eligible && !full;
                return (
                  <Setting
                    sairaOnly
                    key={campaign.id}
                    icon="megaphone-outline"
                    label={campaign.title}
                    sub={`${campaign.description} · Ends ${new Date(campaign.endsAt).toLocaleDateString()}${!campaign.claimed && !campaign.eligible && !full ? ` · Requires ${campaign.minAccountAgeDays}+ day account` : ""}`}
                    onPress={
                      available
                        ? () => void claimCampaign(campaign.id)
                        : undefined
                    }
                    disabled={!available || campaignClaiming !== null}
                    right={
                      campaignClaiming === campaign.id ? (
                        <ActivityIndicator size="small" color={p.primary} />
                      ) : (
                        <SairaText style={s.settingValue}>
                          {label} · +
                          {Number(campaign.rewardAmount).toLocaleString()}
                        </SairaText>
                      )
                    }
                    last={index === campaigns.length - 1}
                  />
                );
              })}
            </SettingsGroup>
          </>
        )}

        {achievements.length > 0 && (
          <>
            <Gap size={20} />
            <SectionTitle
              sairaOnly
              title="Achievements"
              icon="ribbon-outline"
              hint={`${achievements.filter((a) => a.isUnlocked).length}/${achievements.length}`}
            />
            <SettingsGroup compact>
              {visibleAchievements.map((item, index) => (
                <NavRow
                  sairaOnly
                  key={item.slug}
                  icon={item.isUnlocked ? "trophy-outline" : "ribbon-outline"}
                  label={item.name}
                  sub={
                    item.isUnlocked
                      ? "Awarded"
                      : `${item.description || "Achievement progress"} · ${item.currentProgress}/${item.targetProgress}`
                  }
                  value={`+${Number(item.rewardCoins).toLocaleString()}`}
                  onPress={() => router.push("/badges" as never)}
                  last={
                    index === visibleAchievements.length - 1 &&
                    achievements.length <= ACHIEVEMENT_PREVIEW
                  }
                />
              ))}
              {achievements.length > ACHIEVEMENT_PREVIEW && (
                <NavRow
                  sairaOnly
                  icon="list-outline"
                  label={`Show all ${achievements.length} achievements`}
                  sub="View the complete achievement list and progress"
                  last
                  onPress={() => router.push("/wallet/achievements" as never)}
                />
              )}
            </SettingsGroup>
          </>
        )}

        <Gap size={20} />
        <SectionTitle
          sairaOnly
          title="Transaction history"
          icon="receipt-outline"
          hint={
            state.transactions.length
              ? `${state.transactions.length}`
              : undefined
          }
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={ui.filters}
        >
          {TX_FILTERS.map((item) => {
            const selected = filter === item.key;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                hitSlop={6}
                onPress={() => selectFilter(item.key)}
                style={[ui.chip, selected && ui.chipActive]}
              >
                <SairaText style={[ui.chipText, selected && ui.chipTextActive]}>
                  {item.label}
                </SairaText>
              </Pressable>
            );
          })}
        </ScrollView>

        <SettingsGroup compact>
          {state.tabLoading && !state.transactions.length ? (
            [0, 1, 2].map((i) => (
              <WalletSkeletonRow key={i} p={p} last={i === 2} transaction />
            ))
          ) : state.transactions.length === 0 ? (
            <Setting
              sairaOnly
              icon={state.error ? "cloud-offline-outline" : "receipt-outline"}
              label={
                state.error ? "History unavailable" : "No transactions yet"
              }
              sub={
                state.error
                  ? "Tap to retry loading your wallet activity."
                  : "Rewards, purchases and refunds will appear here."
              }
              onPress={state.error ? () => void loadWallet() : undefined}
              right={
                state.error ? (
                  <Ionicons
                    name="refresh-outline"
                    size={17}
                    color={p.primary}
                  />
                ) : undefined
              }
              last
            />
          ) : (
            state.transactions.map((tx, index) => {
              const credit = tx.direction
                ? tx.direction === "credit"
                : CREDIT_TYPES.has(tx.type);
              const color = credit ? p.primary : p.text2;
              const txIcon =
                TX_META[tx.type]?.icon ??
                (credit ? "arrow-down-outline" : "arrow-up-outline");
              return (
                <Setting
                  sairaOnly
                  key={tx.id || tx._id || `${tx.type}-${index}`}
                  icon={txIcon}
                  tint={[alpha(color, 0.12), color]}
                  label={txLabel(tx)}
                  sub={`${tx.createdAt ? formatDateTime(tx.createdAt) : "Date unavailable"} · ${tx.status || "unknown"}`}
                  right={
                    <SairaText style={[s.settingValue, { color }]}>
                      {credit ? "+" : "−"}
                      {tx.amount.toLocaleString()}
                    </SairaText>
                  }
                  last={false}
                />
              );
            })
          )}
          {state.txHasMore && (
            <Setting
              sairaOnly
              icon="chevron-down-outline"
              label="Load more transactions"
              sub="Show older wallet activity"
              onPress={() =>
                void giftsStore.loadWalletTab({
                  txType: filterRef.current,
                  page: state.txPage + 1,
                  append: true,
                })
              }
              disabled={state.loadingMore}
              right={
                state.loadingMore ? (
                  <ActivityIndicator size="small" color={p.primary} />
                ) : (
                  <Ionicons name="chevron-forward" size={16} color={p.muted} />
                )
              }
            />
          )}
          <NavRow
            sairaOnly
            icon="receipt-outline"
            label="View all transactions"
            sub="Open complete wallet history"
            last
            onPress={() => router.push("/wallet/transactions" as never)}
          />
        </SettingsGroup>

        {completedClaims.length > 0 && (
          <>
            <Gap size={20} />
            <SectionTitle
              sairaOnly
              title="Reward history"
              icon="time-outline"
            />
            <SettingsGroup compact>
              {completedClaims.slice(0, 8).map((claim, index, rows) => (
                <Setting
                  sairaOnly
                  key={claim.claimKey}
                  icon="sparkles-outline"
                  label={String(claim.reason || claim.category).replace(
                    /_/g,
                    " ",
                  )}
                  sub={formatDateTime(claim.createdAt)}
                  right={
                    <SairaText style={[s.settingValue, { color: p.primary }]}>
                      +{Number(claim.amount).toLocaleString()}
                    </SairaText>
                  }
                  last={index === rows.length - 1}
                />
              ))}
            </SettingsGroup>
          </>
        )}

        <Gap size={20} />
        <SectionTitle
          sairaOnly
          title="Coin information"
          icon="information-circle-outline"
        />
        <SettingsGroup compact>
          <Setting
            sairaOnly
            icon="disc-outline"
            label="How Coins Work"
            sub="Chatty Coins are in-app wallet credits used across Chatty."
          />
          <Setting
            sairaOnly
            icon="gift-outline"
            label="Reward Rules"
            sub="Daily login and check-in, referrals, achievements, campaigns, received gifts and admin rewards are credited when enabled."
          />
          <Setting
            sairaOnly
            icon="bag-handle-outline"
            label="Spending Coins"
            sub="Use Coins for gifts and eligible Sticker Marketplace items."
          />
          <Setting
            sairaOnly
            icon="wallet-outline"
            label="Coin Earning Policy"
            sub={
              config?.policies
                ? `${config.policies.coinExpiryDays === 0 ? "Coins do not expire" : `Coins expire after ${config.policies.coinExpiryDays} days`} · Transfers ${config.policies.transfersEnabled ? "enabled" : "disabled"}. Spend on gifts and eligible Sticker Marketplace items.`
                : "Policy unavailable · Spend on gifts and eligible Sticker Marketplace items."
            }
            last
          />
        </SettingsGroup>
        </>}
      </ScrollView>
    </SafeAreaView>
  );
}

function Skeleton({
  p,
  style,
}: {
  p: UiPalette;
  style: React.ComponentProps<typeof GiftSkeletonBlock>["style"];
}) {
  return (
    <GiftSkeletonBlock
      style={style}
      baseColor={p.surface}
      shimmerColor={alpha(p.text, 0.08)}
    />
  );
}

function makeStyles(p: UiPalette) {
  return StyleSheet.create({
    content: { paddingTop: 12, paddingBottom: 32 },
    pressed: { opacity: 0.6 },
    errorBlock: { gap: 10, marginBottom: 12 },
    headerAction: {
      width: 40,
      height: 40,
      marginLeft: 8,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
    },
    balanceValue: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.text,
    },
    balanceSkeleton: { width: 92, height: 14, borderRadius: 5 },
    rowSkeleton: { width: 58, height: 13, borderRadius: 5 },
    filters: { gap: 8, paddingBottom: 10 },
    chip: {
      minHeight: 34,
      justifyContent: "center",
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
    },
    chipActive: { backgroundColor: p.primary, borderColor: p.primary },
    chipText: { fontFamily: fonts.medium, fontSize: 12, color: p.text2 },
    chipTextActive: { fontFamily: fonts.semiBold, color: p.onPrimary },
  });
}
