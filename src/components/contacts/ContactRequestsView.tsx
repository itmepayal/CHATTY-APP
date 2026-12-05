import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { memo, useCallback, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { alpha } from "../../theme/theme";
import { secondaryFonts } from "../../theme/typography";
import {
  Avatar,
  EmptyState,
  PrimaryButton,
  TabPills,
  Text,
  UiPalette,
  fonts,
  listContentStyle,
  radius,
  space,
  usePalette,
} from "../ui";
import AppAlert from "../common/AppAlert";
import { RequestCardSkeletons } from "./ContactSkeletons";
import type {
  ContactRequestHistoryItem,
  ContactRequestStatus,
  IncomingContactRequest,
  OutgoingContactRequest,
} from "../../lib/api/contacts.api";
import {
  useAcceptRequest,
  useCancelRequest,
  useContactRequestHistory,
  useContactRequests,
  useContactsStore,
  useRejectRequest,
} from "../../hooks/useContacts";
import { useAppLock } from "../../hooks/useAppLock";
import { useToast } from "../../hooks/useToast";
import {
  formatRelativeTime,
  getAvatarTint,
  getContactDisplayName,
  groupHistoryByDate,
} from "../../lib/contacts/contactHelpers";

type RequestSubTab = "incoming" | "outgoing" | "history";

type HistoryFilter = "All" | "Accepted" | "Rejected" | "Cancelled";
const HISTORY_FILTERS: readonly HistoryFilter[] = [
  "All",
  "Accepted",
  "Rejected",
  "Cancelled",
];

type ConfirmAction =
  | null
  | { type: "reject"; request: IncomingContactRequest }
  | { type: "cancel"; request: OutgoingContactRequest };

type RequestListRow =
  | { kind: "historyFilters"; id: string }
  | { kind: "incoming"; id: string; item: IncomingContactRequest }
  | { kind: "outgoing"; id: string; item: OutgoingContactRequest }
  | { kind: "historyDate"; id: string; title: string }
  | { kind: "history"; id: string; item: ContactRequestHistoryItem };

const IncomingRow = memo(function IncomingRow({
  item,
  p,
  s,
  accepting,
  rejecting,
  onPressProfile,
  onAccept,
  onReject,
}: {
  item: IncomingContactRequest;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
  accepting: boolean;
  rejecting: boolean;
  onPressProfile: (userId: string) => void;
  onAccept: (item: IncomingContactRequest) => void;
  onReject: (item: IncomingContactRequest) => void;
}) {
  const busy = accepting || rejecting;
  const name = getContactDisplayName(item.sender);
  const tint = getAvatarTint(item.sender.id);
  const avatarUri = !item.sender.isPhotoRestricted ? item.sender.avatar?.url : null;

  return (
    <View style={s.card}>
      <Pressable
        onPress={() => onPressProfile(item.sender.id)}
        accessibilityRole="button"
        accessibilityLabel={`View ${name} profile`}
        style={({ pressed }) => [s.cardTop, pressed && { opacity: 0.78 }]}
      >
        <Avatar name={name} uri={avatarUri} tint={tint} size={46} />
        <View style={s.cardInfo}>
          <View style={s.cardTitleRow}>
            <SairaText style={s.name} numberOfLines={1}>
              {name}
            </SairaText>
            <SairaText style={s.time}>{formatRelativeTime(item.createdAt)}</SairaText>
          </View>
          {!!item.sender.username && (
            <SairaText style={s.handle} numberOfLines={1}>
              @{item.sender.username}
              {item.mutualCount > 0 ? ` · ${item.mutualCount} mutual` : ""}
            </SairaText>
          )}
          {!!item.note && (
            <View style={s.noteBox}>
              <SairaText style={s.noteText} numberOfLines={2}>
                “{item.note}”
              </SairaText>
            </View>
          )}
        </View>
      </Pressable>

      <View style={s.cardActions}>
        <Pressable
          onPress={() => onReject(item)}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`Reject request from ${name}`}
          style={({ pressed }) => [
            s.actionBtn,
            s.rejectBtn,
            busy && s.disabledBtn,
            pressed && { opacity: 0.8 },
          ]}
        >
          {rejecting ? (
            <ActivityIndicator size="small" color={p.danger} />
          ) : (
            <SairaText style={s.rejectBtnText}>Reject</SairaText>
          )}
        </Pressable>

        <Pressable
          onPress={() => onAccept(item)}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`Accept request from ${name}`}
          style={({ pressed }) => [
            s.actionBtn,
            s.acceptBtn,
            busy && s.disabledBtn,
            pressed && { opacity: 0.85 },
          ]}
        >
          {accepting ? (
            <ActivityIndicator size="small" color={p.onPrimary} />
          ) : (
            <SairaText style={s.acceptBtnText}>Accept</SairaText>
          )}
        </Pressable>
      </View>
    </View>
  );
});

const OutgoingRow = memo(function OutgoingRow({
  item,
  p,
  s,
  cancelling,
  onPressProfile,
  onCancel,
}: {
  item: OutgoingContactRequest;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
  cancelling: boolean;
  onPressProfile: (userId: string) => void;
  onCancel: (item: OutgoingContactRequest) => void;
}) {
  const name = getContactDisplayName(item.recipient);
  const tint = getAvatarTint(item.recipient.id);
  const avatarUri = !item.recipient.isPhotoRestricted ? item.recipient.avatar?.url : null;

  return (
    <View style={s.card}>
      <View style={s.outgoingRow}>
        <Pressable
          onPress={() => onPressProfile(item.recipient.id)}
          accessibilityRole="button"
          accessibilityLabel={`View ${name} profile`}
          style={({ pressed }) => [s.outgoingMain, pressed && { opacity: 0.78 }]}
        >
          <Avatar name={name} uri={avatarUri} tint={tint} size={44} />
          <View style={s.cardInfo}>
            <SairaText style={s.name} numberOfLines={1}>
              {name}
            </SairaText>
            <SairaText style={s.handle} numberOfLines={1}>
              {item.recipient.username ? `@${item.recipient.username} · ` : ""}
              Sent {formatRelativeTime(item.createdAt)}
            </SairaText>
            {!!item.note && (
              <SairaText style={s.noteInline} numberOfLines={1}>
                Note: {item.note}
              </SairaText>
            )}
          </View>
        </Pressable>

        <Pressable
          onPress={() => onCancel(item)}
          disabled={cancelling}
          accessibilityRole="button"
          accessibilityLabel={`Cancel request to ${name}`}
          style={({ pressed }) => [
            s.cancelChip,
            cancelling && s.disabledBtn,
            pressed && { opacity: 0.75 },
          ]}
        >
          {cancelling ? (
            <ActivityIndicator size="small" color={p.danger} />
          ) : (
            <SairaText style={s.cancelChipText}>Cancel</SairaText>
          )}
        </Pressable>
      </View>
    </View>
  );
});

const HistoryRow = memo(function HistoryRow({
  item,
  currentUserId,
  p,
  s,
  onPressProfile,
}: {
  item: ContactRequestHistoryItem;
  currentUserId: string | null;
  p: UiPalette;
  s: ReturnType<typeof makeStyles>;
  onPressProfile: (userId: string) => void;
}) {
  const isOutgoing = Boolean(currentUserId && item.senderId === currentUserId);
  const peer = isOutgoing ? item.recipient : item.sender;
  const peerId = isOutgoing ? item.recipientId : item.senderId;
  const name = getContactDisplayName(peer);
  const tint = getAvatarTint(peerId || item.id);
  const avatarUri = !peer?.isPhotoRestricted ? peer?.avatar?.url : null;

  const statusTone =
    item.status === "accepted"
      ? { bg: alpha("#16A34A", 0.14), text: "#16A34A", label: "Accepted" }
      : item.status === "rejected"
        ? { bg: alpha(p.danger, 0.14), text: p.danger, label: "Rejected" }
        : { bg: p.surface, text: p.muted, label: "Cancelled" };

  return (
    <Pressable
      onPress={() => peerId && onPressProfile(peerId)}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${statusTone.label}`}
      style={({ pressed }) => [s.historyRow, pressed && { opacity: 0.78 }]}
    >
      <Avatar name={name} uri={avatarUri} tint={tint} size={40} />
      <View style={s.cardInfo}>
        <SairaText style={s.name} numberOfLines={1}>
          {name}
        </SairaText>
        <SairaText style={s.handle} numberOfLines={1}>
          {isOutgoing ? "Sent request" : "Received request"} ·{" "}
          {formatRelativeTime(item.respondedAt || item.createdAt)}
        </SairaText>
      </View>
      <View style={[s.statusPill, { backgroundColor: statusTone.bg }]}>
        <SairaText style={[s.statusPillText, { color: statusTone.text }]}>
          {statusTone.label}
        </SairaText>
      </View>
    </Pressable>
  );
});

export function ContactRequestsView({
  onScroll,
}: {
  onScroll?: (e: any) => void;
}) {
  const router = useRouter();
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const toast = useToast();
  const { isLocked, isConfigured } = useAppLock();
  const { activeUserId } = useContactsStore();

  const [subTab, setSubTab] = useState<RequestSubTab>("incoming");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("All");
  const [confirm, setConfirm] = useState<ConfirmAction>(null);

  const statusParam: Exclude<ContactRequestStatus, "pending"> | undefined =
    historyFilter === "All"
      ? undefined
      : (historyFilter.toLowerCase() as Exclude<ContactRequestStatus, "pending">);

  const {
    incoming,
    outgoing,
    loading: loadingReqs,
    refreshing: refreshingReqs,
    offline: reqOffline,
    error: reqError,
    refresh: refreshReqs,
  } = useContactRequests();

  const {
    items: historyItems,
    hasMore: historyHasMore,
    loading: loadingHistory,
    refreshing: refreshingHistory,
    loadingMore: loadingMoreHistory,
    error: historyError,
    refresh: refreshHistory,
    loadMore: loadMoreHistory,
  } = useContactRequestHistory({
    autoFetch: subTab === "history",
    status: statusParam,
  });

  const { acceptRequest, isAccepting } = useAcceptRequest();
  const { rejectRequest, isRejecting } = useRejectRequest();
  const { cancelRequest, isCancelling } = useCancelRequest();

  const handleRefresh = useCallback(async () => {
    if (subTab === "history") {
      await Promise.all([refreshReqs(), refreshHistory()]);
    } else {
      await refreshReqs();
    }
  }, [subTab, refreshReqs, refreshHistory]);

  const handleOpenProfile = useCallback(
    (userId: string) => {
      router.push(`/contact/${encodeURIComponent(userId)}` as never);
    },
    [router],
  );

  const handleAccept = useCallback(
    async (item: IncomingContactRequest) => {
      try {
        await acceptRequest(item.requestId);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        toast.success(`You and ${getContactDisplayName(item.sender)} are now contacts.`);
      } catch (err: any) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        toast.error(err?.message || "Failed to accept contact request.");
      }
    },
    [acceptRequest, toast],
  );

  const executeConfirm = useCallback(async () => {
    if (!confirm) return;
    const action = confirm;
    setConfirm(null);
    if (action.type === "reject") {
      try {
        await rejectRequest(action.request.requestId);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        toast.info("Contact request declined.");
      } catch (err: any) {
        toast.error(err?.message || "Failed to reject request.");
      }
      return;
    }

    try {
      await cancelRequest(action.request.requestId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      toast.info("Contact request cancelled.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to cancel request.");
    }
  }, [confirm, rejectRequest, cancelRequest, toast]);

  const rows = useMemo<RequestListRow[]>(() => {
    if (subTab === "incoming") {
      return incoming.map((item) => ({
        kind: "incoming",
        id: `in-${item.requestId}`,
        item,
      }));
    }

    if (subTab === "outgoing") {
      return outgoing.map((item) => ({
        kind: "outgoing",
        id: `out-${item.requestId}`,
        item,
      }));
    }

    const out: RequestListRow[] = [{ kind: "historyFilters", id: "history-filters" }];
    const grouped = groupHistoryByDate(historyItems);
    for (const group of grouped) {
      out.push({
        kind: "historyDate",
        id: `date-${group.title}`,
        title: group.title,
      });
      for (const item of group.data) {
        out.push({ kind: "history", id: `hist-${item.id}`, item });
      }
    }

    return out;
  }, [subTab, incoming, outgoing, historyItems]);

  if (isLocked && isConfigured) {
    return (
      <View style={s.lockedWrap}>
        <EmptyState
          icon="lock-closed-outline"
          title="Requests Hidden"
          subtitle="Unlock Chatty to view your contact requests."
        />
      </View>
    );
  }

  const initialLoading =
    subTab === "history"
      ? loadingHistory && historyItems.length === 0
      : loadingReqs && incoming.length === 0 && outgoing.length === 0;

  const combinedError = subTab === "history" ? historyError : reqError;

  const subTabsHeader = (
    <View style={s.subTabWrap}>
      <View style={s.subTabTrack}>
        {(
          [
            { key: "incoming", label: "Incoming", count: incoming.length },
            { key: "outgoing", label: "Outgoing", count: outgoing.length },
            { key: "history", label: "History", count: 0 },
          ] as const
        ).map((t) => {
          const active = subTab === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => setSubTab(t.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={
                t.count > 0 ? `${t.label}, ${t.count}` : t.label
              }
              style={[s.subTabBtn, active && s.subTabBtnActive]}
            >
              <SairaText style={[s.subTabText, active && s.subTabTextActive]}>
                {t.label}
              </SairaText>
              {t.count > 0 && (
                <View
                  style={[
                    s.subTabBadge,
                    {
                      backgroundColor:
                        t.key === "incoming" ? p.primary : alpha(p.muted, 0.25),
                    },
                  ]}
                >
                  <SairaText
                    style={[
                      s.subTabBadgeText,
                      { color: t.key === "incoming" ? p.onPrimary : p.text },
                    ]}
                  >
                    {t.count > 99 ? "99+" : t.count}
                  </SairaText>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <>
      {subTabsHeader}

      {initialLoading ? (
        <RequestCardSkeletons count={5} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(row) => row.id}
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={listContentStyle}
          refreshControl={
            <RefreshControl
              refreshing={subTab === "history" ? refreshingHistory : refreshingReqs}
              onRefresh={() => void handleRefresh()}
              tintColor={p.primary}
              colors={[p.primary]}
            />
          }
          onEndReachedThreshold={0.35}
          onEndReached={() => {
            if (subTab === "history" && historyHasMore && !loadingMoreHistory) {
              void loadMoreHistory();
            }
          }}
          ListHeaderComponent={
            reqOffline || combinedError ? (
              <View style={s.bannerWrap}>
                {reqOffline ? (
                  <View style={[s.banner, { backgroundColor: alpha("#F59E0B", 0.14) }]}>
                    <Ionicons name="cloud-offline-outline" size={16} color="#D97706" />
                    <SairaText style={[s.bannerText, { color: p.text }]}>
                      You’re offline. Showing cached requests.
                    </SairaText>
                  </View>
                ) : combinedError ? (
                  <View style={[s.banner, { backgroundColor: p.dangerBg }]}>
                    <Ionicons name="alert-circle-outline" size={16} color={p.danger} />
                    <SairaText style={[s.bannerText, { color: p.danger }]} numberOfLines={2}>
                      {combinedError}
                    </SairaText>
                    <Pressable
                      onPress={() => void handleRefresh()}
                      accessibilityRole="button"
                      accessibilityLabel="Retry loading requests"
                      style={s.retryChip}
                    >
                      <SairaText style={[s.retryText, { color: p.primary }]}>Retry</SairaText>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ) : undefined
          }
          renderItem={({ item }) => {
            if (item.kind === "historyFilters") {
              return (
                <View style={s.filterWrap}>
                  <TabPills
                    tabs={HISTORY_FILTERS}
                    active={historyFilter}
                    onChange={setHistoryFilter}
                  />
                </View>
              );
            }
            if (item.kind === "historyDate") {
              return <SairaText style={s.dateLabel}>{item.title}</SairaText>;
            }
            if (item.kind === "incoming") {
              return (
                <IncomingRow
                  item={item.item}
                  p={p}
                  s={s}
                  accepting={isAccepting(item.item.requestId)}
                  rejecting={isRejecting(item.item.requestId)}
                  onPressProfile={handleOpenProfile}
                  onAccept={(req) => void handleAccept(req)}
                  onReject={(req) => setConfirm({ type: "reject", request: req })}
                />
              );
            }
            if (item.kind === "outgoing") {
              return (
                <OutgoingRow
                  item={item.item}
                  p={p}
                  s={s}
                  cancelling={isCancelling(item.item.requestId)}
                  onPressProfile={handleOpenProfile}
                  onCancel={(req) => setConfirm({ type: "cancel", request: req })}
                />
              );
            }
            return (
              <HistoryRow
                item={item.item}
                currentUserId={activeUserId}
                p={p}
                s={s}
                onPressProfile={handleOpenProfile}
              />
            );
          }}
          ListFooterComponent={
            <View style={s.footer}>
              {subTab === "incoming" && incoming.length === 0 && (
                <EmptyState
                  icon="mail-open-outline"
                  title="No incoming requests"
                  subtitle="When someone sends you a contact request, it will appear here."
                  action={
                    <PrimaryButton
                      label="Find people"
                      icon="search"
                      onPress={() => router.push("/new-chat" as never)}
                      style={s.emptyCta}
                    />
                  }
                />
              )}
              {subTab === "outgoing" && outgoing.length === 0 && (
                <EmptyState
                  icon="paper-plane-outline"
                  title="No outgoing requests"
                  subtitle="Requests you send to other users will appear here until accepted."
                  action={
                    <PrimaryButton
                      label="Find people"
                      icon="search"
                      onPress={() => router.push("/new-chat" as never)}
                      style={s.emptyCta}
                    />
                  }
                />
              )}
              {subTab === "history" && historyItems.length === 0 && (
                <EmptyState
                  icon="time-outline"
                  title="No request history"
                  subtitle="Accepted, rejected, and cancelled contact requests will appear here."
                />
              )}
              {subTab === "history" && historyHasMore && (
                <Pressable
                  onPress={() => void loadMoreHistory()}
                  disabled={loadingMoreHistory}
                  accessibilityRole="button"
                  accessibilityLabel="Load more request history"
                  style={({ pressed }) => [s.loadMoreBtn, pressed && { opacity: 0.75 }]}
                >
                  {loadingMoreHistory ? (
                    <ActivityIndicator size="small" color={p.primary} />
                  ) : (
                    <SairaText style={s.loadMoreText}>Load more history</SairaText>
                  )}
                </Pressable>
              )}
            </View>
          }
        />
      )}

      <AppAlert
        visible={Boolean(confirm)}
        type="warning"
        title={
          confirm?.type === "reject"
            ? "Reject contact request?"
            : "Cancel contact request?"
        }
        message={
          confirm?.type === "reject"
            ? `Decline the request from ${getContactDisplayName(confirm.request.sender)}?`
            : confirm?.type === "cancel"
              ? `Withdraw your pending request to ${getContactDisplayName(confirm.request.recipient)}?`
              : undefined
        }
        onClose={() => setConfirm(null)}
        buttons={[
          { text: "Keep", variant: "secondary" },
          {
            text: confirm?.type === "reject" ? "Reject" : "Cancel Request",
            variant: "primary",
            onPress: () => void executeConfirm(),
          },
        ]}
      />
    </>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    subTabWrap: {
      paddingHorizontal: space.screen,
      paddingTop: 6,
      paddingBottom: 6,
    },
    subTabTrack: {
      flexDirection: "row",
      padding: 4,
      borderRadius: radius.control,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      gap: 4,
    },
    subTabBtn: {
      flex: 1,
      minHeight: 40,
      borderRadius: RADIUS.global,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
    },
    subTabBtnActive: {
      backgroundColor: p.card,
      shadowColor: "#000",
      shadowOpacity: 0.05,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    subTabText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: p.muted,
      includeFontPadding: false,
    },
    subTabTextActive: {
      fontFamily: fonts.semiBold,
      color: p.text,
    },
    subTabBadge: {
      minWidth: 18,
      height: 18,
      paddingHorizontal: 5,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
    },
    subTabBadgeText: {
      fontFamily: fonts.bold,
      fontSize: 10,
      includeFontPadding: false,
    },
    lockedWrap: {
      flex: 1,
      justifyContent: "center",
    },
    bannerWrap: {
      paddingHorizontal: space.screen,
      paddingTop: 10,
    },
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.control,
    },
    bannerText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 17,
      includeFontPadding: false,
    },
    retryChip: {
      minHeight: 36,
      paddingHorizontal: 10,
      justifyContent: "center",
    },
    retryText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      includeFontPadding: false,
    },
    card: {
      marginHorizontal: space.screen,
      marginBottom: 10,
      padding: 12,
      borderRadius: radius.card,
      backgroundColor: p.card,
      borderWidth: 1,
      borderColor: p.line,
      gap: 10,
    },
    cardTop: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
    },
    cardInfo: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    cardTitleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    name: {
      flex: 1,
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 20,
      color: p.text,
      includeFontPadding: false,
    },
    time: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11,
      color: p.muted,
      includeFontPadding: false,
    },
    handle: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: p.muted,
      includeFontPadding: false,
    },
    noteBox: {
      marginTop: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: p.surface,
    },
    noteText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: p.text2,
      includeFontPadding: false,
    },
    noteInline: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      color: p.text2,
      includeFontPadding: false,
    },
    cardActions: {
      flexDirection: "row",
      gap: 10,
    },
    actionBtn: {
      flex: 1,
      minHeight: 44,
      borderRadius: radius.control,
      alignItems: "center",
      justifyContent: "center",
    },
    rejectBtn: {
      backgroundColor: p.dangerBg,
    },
    rejectBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: p.danger,
      includeFontPadding: false,
    },
    acceptBtn: {
      backgroundColor: p.primary,
    },
    acceptBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: p.onPrimary,
      includeFontPadding: false,
    },
    disabledBtn: {
      opacity: 0.55,
    },
    outgoingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    outgoingMain: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      minWidth: 0,
    },
    cancelChip: {
      minHeight: 44,
      minWidth: 74,
      paddingHorizontal: 12,
      borderRadius: radius.control,
      backgroundColor: p.dangerBg,
      alignItems: "center",
      justifyContent: "center",
    },
    cancelChipText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: p.danger,
      includeFontPadding: false,
    },
    filterWrap: {
      paddingBottom: 6,
    },
    dateLabel: {
      paddingHorizontal: space.screen,
      paddingTop: 10,
      paddingBottom: 6,
      fontFamily: fonts.semiBold,
      fontSize: 11,
      color: p.muted,
      includeFontPadding: false,
    },
    historyRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      marginHorizontal: space.screen,
      marginBottom: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.control,
      backgroundColor: p.card,
      borderWidth: 1,
      borderColor: p.line,
    },
    statusPill: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: RADIUS.full,
    },
    statusPillText: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      includeFontPadding: false,
    },
    footer: {
      paddingBottom: 24,
    },
    emptyCta: {
      marginTop: 18,
    },
    loadMoreBtn: {
      marginHorizontal: space.screen,
      marginTop: 8,
      minHeight: 44,
      borderRadius: radius.control,
      backgroundColor: p.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    loadMoreText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: p.primary,
      includeFontPadding: false,
    },
  });
