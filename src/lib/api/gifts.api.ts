import { api } from "./client";

export type GiftRecord = {
  id?: string;
  _id?: string;
  slug: string;
  name: string;
  description?: string;
  category?: string;
  subcategory?: string;
  icon?: string;
  image?: string;
  thumbnail?: string;
  animationAsset?: string;
  assetType?: string;
  coinPrice: number;
  rarity?: string;
  badge?: string;
  isAnimated?: boolean;
  isPremium?: boolean;
  isTrending?: boolean;
  isPopular?: boolean;
  isLimitedEdition?: boolean;
  isNewArrival?: boolean;
  isActive?: boolean;
  isFavorited?: boolean;
  [key: string]: unknown;
};

export type GiftPage<T> = {
  items: T[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
};

export type GiftCategory = { id: string; name: string; count?: number; itemCount?: number; icon?: string };

const dataOf = <T>(response: { data?: { data?: T } }): T =>
  response.data?.data as T;

export function getGiftErrorMessage(error: unknown, fallback: string): string {
  const status = (error as { response?: { status?: number } })?.response?.status;
  if (!status) return "Unable to connect. Check your internet connection and try again.";
  if (status === 401 || status === 403) return "Please sign in again to continue.";
  if (status === 404) return "This gift information is no longer available.";
  if (status >= 500) return "The Gift Store is temporarily unavailable. Try again shortly.";
  return fallback;
}

export const giftsApi = {
  async catalog(params: Record<string, string | number | boolean | undefined> = {}) {
    return dataOf<{ items: GiftRecord[]; gifts: GiftRecord[]; pagination: GiftPage<GiftRecord>["pagination"] }>(
      await api.get("/gifts", { params }),
    );
  },
  async categories() {
    return dataOf<GiftCategory[]>(
      await api.get("/gifts/categories"),
    );
  },
  async featured() {
    return dataOf<Record<string, GiftRecord[]>>(await api.get("/gifts/featured"));
  },
  async detail(idOrSlug: string) {
    return dataOf<GiftRecord>(await api.get(`/gifts/${encodeURIComponent(idOrSlug)}`));
  },
  async collection(userId: string) {
    return dataOf<{ totalReceived: number; pinnedGifts: GiftHistoryItem[]; recentGifts: GiftHistoryItem[] }>(
      await api.get(`/gifts/collection/${encodeURIComponent(userId)}`),
    );
  },
  async wallet() {
    return dataOf<{
      balance: number;
      availableBalance?: number;
      currency?: string;
      totalSpent: number;
      totalDebits?: number;
      totalReceived: number;
      totalCredits?: number;
      giftSpent?: number;
      giftReceivedCredits?: number;
      rechargeSupported?: boolean;
      canClaimDailyBonus: boolean;
      nextClaimAvailableAt?: string | null;
      lastDailyBonusClaim?: string | null;
    }>(await api.get("/gifts/wallet/me"));
  },
  async claimDailyBonus() {
    return dataOf<{
      message: string;
      claimedAmount: number;
      balance: number;
      availableBalance?: number;
      currency?: string;
      nextClaimAvailableAt: string;
      transaction?: GiftTransaction;
    }>(await api.post("/gifts/wallet/claim-daily-bonus"));
  },
  async rewards() {
    return dataOf<{
      config: { enabled: boolean; dailyLogin?: { enabled: boolean; amount: number }; dailyCheckIn?: { enabled: boolean; baseAmount: number; streakRewards: { day: number; amount: number }[] }; referral?: { enabled: boolean; inviterAmount: number; inviteeAmount: number }; policies?: { coinExpiryDays: number; transfersEnabled: boolean } };
      wallet: Record<string, any> & { dailyLoginClaimed?: boolean; canClaimDailyCheckIn?: boolean; dailyCheckInStreak?: number };
      referral: { code: string | null; inviteUrl: string; pending: number; rewarded: number };
      campaigns: { id: string; slug: string; title: string; description: string; rewardAmount: number; endsAt: string; maxClaims: number; claimedCount: number; claimed: boolean; eligible: boolean; minAccountAgeDays: number }[];
      achievements: { slug: string; name: string; description: string; rewardCoins: number; isUnlocked: boolean; currentProgress: number; targetProgress: number }[];
      claims: Record<string, any>[];
    }>(await api.get("/gifts/wallet/rewards"));
  },
  async claimCheckIn() {
    return dataOf<{ message: string; claimedAmount: number; balance: number; streak: number }>(await api.post("/gifts/wallet/check-in"));
  },
  async claimCampaign(id: string) {
    return dataOf<{ amount: number; balance: number; campaign: string; processing?: boolean }>(await api.post(`/gifts/wallet/campaigns/${encodeURIComponent(id)}/claim`));
  },
  async transactions(params: Record<string, string | number> = {}) {
    return dataOf<GiftPage<GiftTransaction>>(await api.get("/gifts/wallet/transactions", { params }));
  },
  async transactionDetail(id: string) {
    return dataOf<GiftTransaction>(await api.get(`/gifts/wallet/transactions/${encodeURIComponent(id)}`));
  },
  async send(payload: {
    recipientId?: string;
    groupId?: string;
    giftId?: string;
    giftSlug?: string;
    personalMessage?: string;
    chatType: "direct" | "group";
    idempotencyKey: string;
    parentMessageId?: string;
  }) {
    return dataOf<{ gift: GiftRecord; wallet: { balance: number; totalSpent: number; totalReceived: number }; transaction: GiftTransaction; message: Record<string, any>; isGroup: boolean }>(
      await api.post("/gifts/send", payload),
    );
  },
  async sent(params: Record<string, string | number> = {}) {
    return dataOf<GiftPage<GiftHistoryItem>>(await api.get("/gifts/history/sent", { params }));
  },
  async received(params: Record<string, string | number> = {}) {
    return dataOf<GiftPage<GiftHistoryItem>>(await api.get("/gifts/history/received", { params }));
  },
  async favorites() {
    return dataOf<GiftRecord[]>(await api.get("/gifts/favorites"));
  },
  async toggleFavorite(idOrSlug: string) {
    // The web client uses /favorites/toggle/:idOrSlug. The other route is an alias
    // to the same controller and service; call only the primary route.
    return dataOf<{ isFavorited: boolean; gift?: GiftRecord }>(
      await api.post(`/gifts/favorites/toggle/${encodeURIComponent(idOrSlug)}`),
    );
  },
};

export type GiftTransaction = {
  id?: string;
  _id?: string;
  type: string;
  direction?: "credit" | "debit";
  amount: number;
  balanceAfter: number;
  currency?: string;
  reference?: string;
  giftId?: string | null;
  giftName?: string;
  giftIcon?: string;
  giftImage?: string;
  chatType?: string;
  sender?: { id?: string; fullName?: string; username?: string } | null;
  recipient?: { id?: string; fullName?: string; username?: string } | null;
  status?: string;
  createdAt?: string;
  metadata?: Record<string, unknown>;
};

export type GiftHistoryItem = {
  id?: string;
  gift?: GiftRecord;
  personalMessage?: string;
  chatType?: string;
  sender?: { id?: string; fullName?: string; username?: string } | null;
  recipient?: { id?: string; fullName?: string; username?: string } | null;
  createdAt?: string;
};
