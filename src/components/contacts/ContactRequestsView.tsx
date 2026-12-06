import React, { useCallback, useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";

import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { EmptyState, fonts, listContentStyle, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  Segmented,
  Setting,
  SettingsGroup,
  useSettingsStyles,
} from "../settings/settings";
import AppAlert from "../common/AppAlert";
import { AddContactSheet } from "./AddContactSheet";
import { IconAction, PersonRow, PillAction, SkeletonRows } from "./PersonRow";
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

const SECTION_TITLES: Record<RequestSubTab, string> = {
  incoming: "Received requests",
  outgoing: "Sent requests",
  history: "Request history",
};

export function ContactRequestsView({ query = "" }: { query?: string }) {
  const router = useRouter();
  const p = usePalette();
  const styles = useSettingsStyles();
  const toast = useToast();
  const { isLocked, isConfigured } = useAppLock();
  const { activeUserId } = useContactsStore();

  const [subTab, setSubTab] = useState<RequestSubTab>("incoming");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("All");
  const [confirm, setConfirm] = useState<ConfirmAction>(null);
  const [addOpen, setAddOpen] = useState(false);

  const {
    incoming,
    outgoing,
    loading: loadingReqs,
    refreshing: refreshingReqs,
    offline,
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
    status:
      historyFilter === "All"
        ? undefined
        : (historyFilter.toLowerCase() as Exclude<
            ContactRequestStatus,
            "pending"
          >),
  });

  const { acceptRequest, isAccepting } = useAcceptRequest();
  const { rejectRequest, isRejecting } = useRejectRequest();
  const { cancelRequest, isCancelling } = useCancelRequest();

  /* ---------- Filtering ---------- */

  const q = query.trim().toLocaleLowerCase();
  const matches = useCallback(
    (value: string) => value.toLocaleLowerCase().includes(q),
    [q],
  );

  const filteredIncoming = useMemo(
    () =>
      incoming.filter((item) =>
        matches(
          `${getContactDisplayName(item.sender)} ${item.sender.username ?? ""} ${item.note ?? ""}`,
        ),
      ),
    [incoming, matches],
  );

  const filteredOutgoing = useMemo(
    () =>
      outgoing.filter((item) =>
        matches(
          `${getContactDisplayName(item.recipient)} ${item.recipient.username ?? ""} ${item.note ?? ""}`,
        ),
      ),
    [outgoing, matches],
  );

  const historyGroups = useMemo(
    () =>
      groupHistoryByDate(
        historyItems.filter((item) => {
          const peer =
            activeUserId && item.senderId === activeUserId
              ? item.recipient
              : item.sender;
          return matches(
            `${getContactDisplayName(peer)} ${peer?.username ?? ""}`,
          );
        }),
      ),
    [activeUserId, historyItems, matches],
  );

  /* ---------- Actions ---------- */

  const refresh = useCallback(async () => {
    if (subTab === "history")
      await Promise.all([refreshReqs(), refreshHistory()]);
    else await refreshReqs();
  }, [subTab, refreshReqs, refreshHistory]);

  const openProfile = (id: string) =>
    router.push(`/contact/${encodeURIComponent(id)}` as never);
  const openChat = (id: string) =>
    router.push(`/chat/${encodeURIComponent(id)}` as never);

  const closeAddSheet = () => {
    setAddOpen(false);
    void refreshReqs();
  };

  const accept = async (item: IncomingContactRequest) => {
    try {
      await acceptRequest(item.requestId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      toast.success(
        `You and ${getContactDisplayName(item.sender)} are now contacts.`,
      );
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {},
      );
      toast.error(err?.message || "Failed to accept contact request.");
    }
  };

  const executeConfirm = async () => {
    if (!confirm) return;
    const action = confirm;
    setConfirm(null);
    const rejecting = action.type === "reject";
    try {
      if (rejecting) await rejectRequest(action.request.requestId);
      else await cancelRequest(action.request.requestId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      toast.info(
        rejecting ? "Contact request declined." : "Contact request cancelled.",
      );
    } catch (err: any) {
      toast.error(
        err?.message || `Failed to ${rejecting ? "reject" : "cancel"} request.`,
      );
    }
  };

  /* ---------- Render ---------- */

  if (isLocked && isConfigured) {
    return (
      <View style={local.locked}>
        <EmptyState
          icon="lock-closed-outline"
          title="Requests Hidden"
          subtitle="Unlock Chatty to view your contact requests."
          sairaOnly
        />
      </View>
    );
  }

  const isHistory = subTab === "history";
  const showSkeleton = isHistory
    ? loadingHistory && historyItems.length === 0
    : loadingReqs && incoming.length === 0 && outgoing.length === 0;
  const error = isHistory ? historyError : reqError;
  const sourceCount = isHistory
    ? historyItems.length
    : subTab === "incoming"
      ? incoming.length
      : outgoing.length;
  const visibleCount = isHistory
    ? historyGroups.reduce((sum, group) => sum + group.data.length, 0)
    : subTab === "incoming"
      ? filteredIncoming.length
      : filteredOutgoing.length;

  const summarySub =
    incoming.length === 0
      ? "No requests waiting for you"
      : incoming.length === 1
        ? "1 person is waiting for your reply"
        : `${incoming.length} people are waiting for your reply`;

  const renderHistoryRow = (item: ContactRequestHistoryItem, last: boolean) => {
    const sent = Boolean(activeUserId && item.senderId === activeUserId);
    const peer = sent ? item.recipient : item.sender;
    const peerId = sent ? item.recipientId : item.senderId;
    const status =
      item.status === "accepted"
        ? { label: "Accepted", color: p.online }
        : item.status === "rejected"
          ? { label: "Rejected", color: p.danger }
          : { label: "Cancelled", color: p.muted };

    return (
      <PersonRow
        key={item.id}
        id={String(peerId)}
        name={getContactDisplayName(peer)}
        uri={peer?.isPhotoRestricted ? null : peer?.avatar?.url}
        sub={`${sent ? "Sent" : "Received"} · ${formatRelativeTime(item.respondedAt || item.createdAt)}`}
        last={last}
        onPress={() => peerId && openProfile(peerId)}
        right={
          <View
            style={[
              local.status,
              { backgroundColor: alpha(status.color, 0.14) },
            ]}
          >
            <SairaText style={[local.statusText, { color: status.color }]}>
              {status.label}
            </SairaText>
          </View>
        }
      />
    );
  };

  const renderList = () => {
    if (showSkeleton) {
      return (
        <SettingsGroup>
          <SkeletonRows />
        </SettingsGroup>
      );
    }

    if (error && sourceCount === 0) {
      return (
        <View style={local.retry}>
          <ActionButton
            label="Try again"
            icon="refresh-outline"
            variant="ghost"
            onPress={() => void refresh()}
          />
        </View>
      );
    }

    if (visibleCount === 0) {
      const empty = q
        ? {
            icon: "search-outline" as const,
            label: "No matching requests",
            sub: "Try another name or username.",
          }
        : subTab === "incoming"
          ? {
              icon: "mail-open-outline" as const,
              label: "You’re all caught up",
              sub: "New requests will appear here.",
            }
          : subTab === "outgoing"
            ? {
                icon: "paper-plane-outline" as const,
                label: "No pending requests",
                sub: "Requests you send will appear here.",
              }
            : {
                icon: "time-outline" as const,
                label: "No history yet",
                sub: "Past requests will appear here.",
              };

      return (
        <SettingsGroup>
          <Setting icon={empty.icon} label={empty.label} sub={empty.sub} last />
        </SettingsGroup>
      );
    }

    if (isHistory) {
      return historyGroups.map((group) => (
        <View key={group.title} style={local.group}>
          <View style={local.dateHeader}>
            <SairaText
              style={[
                local.date,
                {
                  color: p.text2,
                  backgroundColor: p.surface,
                  borderColor: p.line,
                },
              ]}
            >
              {group.title}
            </SairaText>
            <View style={[local.dateDivider, { backgroundColor: p.line }]} />
          </View>
          <SettingsGroup>
            {group.data.map((item, index) =>
              renderHistoryRow(item, index === group.data.length - 1),
            )}
          </SettingsGroup>
        </View>
      ));
    }

    if (subTab === "incoming") {
      return (
        <SettingsGroup>
          {filteredIncoming.map((item, index) => {
            const name = getContactDisplayName(item.sender);
            const accepting = isAccepting(item.requestId);
            const rejecting = isRejecting(item.requestId);
            return (
              <PersonRow
                key={item.requestId}
                id={item.sender.id}
                name={name}
                uri={
                  item.sender.isPhotoRestricted ? null : item.sender.avatar?.url
                }
                sub={[
                  item.sender.username ? `@${item.sender.username}` : "",
                  formatRelativeTime(item.createdAt),
                  item.mutualCount > 0 ? `${item.mutualCount} mutual` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
                note={item.note}
                last={index === filteredIncoming.length - 1}
                onPress={() => openProfile(item.sender.id)}
                right={
                  <>
                    <IconAction
                      icon="close"
                      label={`Decline request from ${name}`}
                      loading={rejecting}
                      disabled={accepting}
                      onPress={() =>
                        setConfirm({ type: "reject", request: item })
                      }
                    />
                    <IconAction
                      icon="checkmark"
                      label={`Accept request from ${name}`}
                      filled
                      loading={accepting}
                      disabled={rejecting}
                      onPress={() => void accept(item)}
                    />
                  </>
                }
              />
            );
          })}
        </SettingsGroup>
      );
    }

    return (
      <SettingsGroup>
        {filteredOutgoing.map((item, index) => {
          const name = getContactDisplayName(item.recipient);
          return (
            <PersonRow
              key={item.requestId}
              id={item.recipient.id}
              name={name}
              uri={
                item.recipient.isPhotoRestricted
                  ? null
                  : item.recipient.avatar?.url
              }
              sub={[
                item.recipient.username ? `@${item.recipient.username}` : "",
                `Sent ${formatRelativeTime(item.createdAt)}`,
              ]
                .filter(Boolean)
                .join(" · ")}
              note={item.note}
              last={index === filteredOutgoing.length - 1}
              onPress={() => openProfile(item.recipient.id)}
              right={
                <PillAction
                  text="Cancel"
                  label={`Cancel request to ${name}`}
                  loading={isCancelling(item.requestId)}
                  onPress={() => setConfirm({ type: "cancel", request: item })}
                />
              }
            />
          );
        })}
      </SettingsGroup>
    );
  };

  return (
    <>
      <ScrollView
        contentContainerStyle={[styles.content, listContentStyle]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isHistory ? refreshingHistory : refreshingReqs}
            onRefresh={() => void refresh()}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {/* Summary card, same as Favorites */}
        <SettingsGroup>
          <Setting
            icon="person-add"
            label="Contact requests"
            sub={summarySub}
            last
            right={
              <HeaderPill icon="mail-unread" label={String(incoming.length)} />
            }
          />
        </SettingsGroup>

        <Gap size={12} />
        <ActionButton
          label="Add new contact"
          icon="person-add-outline"
          onPress={() => setAddOpen(true)}
        />
        <Gap size={20} />

        <Segmented
          value={subTab}
          onChange={setSubTab}
          options={[
            { value: "incoming", label: "Received" },
            { value: "outgoing", label: "Sent" },
            { value: "history", label: "History" },
          ]}
        />
        {isHistory && (
          <>
            <Gap size={10} />
            <Segmented
              value={historyFilter}
              onChange={setHistoryFilter}
              options={HISTORY_FILTERS.map((filter) => ({
                value: filter,
                label: filter,
              }))}
            />
          </>
        )}
        <Gap size={20} />

        <View style={local.labelRow}>
          <SairaText style={styles.sectionLabel}>
            {SECTION_TITLES[subTab]}
          </SairaText>
          <SairaText style={styles.sectionLabel}>{visibleCount}</SairaText>
        </View>

        {offline ? (
          <>
            <SettingsGroup>
              <Setting
                icon="cloud-offline-outline"
                label="You’re offline"
                sub="Showing cached requests."
                last
              />
            </SettingsGroup>
            <Gap size={10} />
          </>
        ) : error ? (
          <>
            <Banner tone="danger" text={error} />
            <Gap size={10} />
          </>
        ) : null}

        {renderList()}

        {isHistory && historyHasMore && !showSkeleton && (
          <>
            <Gap size={10} />
            <ActionButton
              label="Load more history"
              icon="chevron-down"
              variant="ghost"
              loading={loadingMoreHistory}
              onPress={() => void loadMoreHistory()}
            />
          </>
        )}
        <Gap size={24} />
      </ScrollView>

      <AddContactSheet
        visible={addOpen}
        outgoing={outgoing}
        onClose={closeAddSheet}
        onOpenProfile={(id) => {
          closeAddSheet();
          openProfile(id);
        }}
        onOpenChat={(id) => {
          closeAddSheet();
          openChat(id);
        }}
      />

      <AppAlert
        visible={Boolean(confirm)}
        type="warning"
        title={
          confirm?.type === "reject"
            ? "Decline contact request?"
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
            text: confirm?.type === "reject" ? "Decline" : "Cancel Request",
            variant: "primary",
            onPress: () => void executeConfirm(),
          },
        ]}
        sairaOnly
      />
    </>
  );
}

const local = StyleSheet.create({
  locked: { flex: 1, justifyContent: "center" },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    marginBottom: 8,
  },
  retry: { alignSelf: "flex-start" },
  group: { marginBottom: 24 },
  dateHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  date: {
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    includeFontPadding: false,
  },
  dateDivider: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    marginLeft: 10,
  },
  status: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  statusText: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
});
