import React, { useCallback, useMemo, useState } from "react";
import {
  BackHandler,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
  ActionButton,
  Banner,
  DANGER,
  Gap,
  HeaderPill,
  NavRow,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  SUCCESS,
  useSettingsStyles,
} from "../components/settings/settings";
import { SairaText } from "../components/ui/SairaText";
import { UiPalette, usePalette } from "../components/ui";
import AppAlert from "../components/common/AppAlert";
import { NotificationCard } from "../components/notifications/NotificationCard";
import {
  NotificationPaginationSkeleton,
  NotificationScreenSkeleton,
} from "../components/notifications/NotificationSkeletons";
import { PrivacyFootnote } from "../components/privacy/PrivacyFootnote";
import type { NotificationItem } from "../lib/api/notifications.api";
import {
  NOTIFICATION_CATEGORY_FILTERS,
  buildGroupedNotificationRows,
  formatUnreadBadge,
  getCategoryLabel,
  resolveNotificationDestination,
} from "../lib/notifications/notificationHelpers";
import {
  notificationStore,
  useNotificationStore,
} from "../lib/notifications/notificationStore";
import { E2EE_STATUS, mobileE2EEManager } from "../lib/e2ee/e2eeManager";
import { useToast } from "../hooks/useToast";
import { StoryViewerModal } from "../components/stories/StoryViewerModal";
import { StoryViewersSheet } from "../components/stories/StoryViewersSheet";
import { storiesStore } from "../lib/stories/storiesStore";
import { getBottomContentPadding } from "../theme/layout";
import { RADIUS } from "../theme/radius";
import { alpha } from "../theme/theme";
import { fonts } from "../theme/typography";

type ConfirmCleanup =
  | null
  | { mode: "clear_read" | "clear_all" }
  | { mode: "delete_one"; item: NotificationItem };

type DateGroupSection = {
  key: string;
  label: string;
  items: NotificationItem[];
};

export default function Notifications() {
  const p = usePalette();
  const s = useSettingsStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const st = useMemo(() => makeStyles(p), [p]);

  const {
    items,
    unreadCount,
    categoryCounts,
    selectedCategory,
    unreadOnly,
    loading,
    refreshing,
    loadingMore,
    hasMore,
    mutatingBulk,
    pendingIds,
    error,
    actionError,
  } = useNotificationStore();

  const [itemMenu, setItemMenu] = useState<NotificationItem | null>(null);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const [confirmCleanup, setConfirmCleanup] = useState<ConfirmCleanup>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const hasExisting = notificationStore.getState().items.length > 0;
      void notificationStore.fetchNotifications({
        page: 1,
        refresh: hasExisting,
      });
      void notificationStore.refreshUnreadCount();
      const sub = BackHandler?.addEventListener?.(
        "hardwareBackPress",
        handleBack,
      );
      return () => {
        sub?.remove?.();
      };
    }, [handleBack]),
  );

  const showToast = useCallback(
    (text: string) => {
      toast.success(text);
    },
    [toast],
  );

  const handleOpenNotification = useCallback(
    async (item: NotificationItem) => {
      if (selectionMode) {
        setSelectedIds((prev) =>
          prev.includes(item.id)
            ? prev.filter((x) => x !== item.id)
            : [...prev, item.id],
        );
        return;
      }
      void notificationStore.markOpened(item.id);
      if (item.category === "story" && item.type !== "story_reply") {
        const storyId =
          typeof item.data?.storyId === "string"
            ? item.data.storyId
            : undefined;
        if (
          item.type === "story_reaction" ||
          item.type === "story_view" ||
          item.type === "story_viewed"
        ) {
          await storiesStore.fetchMyStories({ silent: true });
          const hasStory =
            storiesStore.getState().myStories.some((x) => x._id === storyId) ||
            storiesStore.getState().myStories.length > 0;
          if (hasStory) {
            storiesStore.openMyStoryViewer(storyId);
            return;
          }
        }
        if (item.sender?.id) {
          const opened = await storiesStore.openUserStories(item.sender.id, {
            fullName: item.sender.fullName || "Story",
            username: item.sender.username,
            avatar: item.sender.avatar,
          });
          if (opened) return;
        }
      }
      const dest = resolveNotificationDestination(item);
      if (dest) {
        const requiresReadyE2ee =
          dest.pathname === "/chat/[id]" ||
          dest.pathname === "/chats" ||
          dest.pathname === "/group/[id]" ||
          dest.pathname === "/groups";
        if (
          requiresReadyE2ee &&
          mobileE2EEManager.status !== E2EE_STATUS.READY
        ) {
          toast.info("Complete encryption setup before opening chats.");
          return;
        }
        router.push(dest as never);
      }
    },
    [router, selectionMode, toast],
  );

  const handleMarkAllRead = useCallback(async () => {
    if (mutatingBulk) return;
    const ok = await notificationStore.markAllAsRead(selectedCategory);
    if (ok) {
      showToast(
        selectedCategory === "all"
          ? "All notifications marked as read."
          : `All ${getCategoryLabel(selectedCategory).toLowerCase()} notifications marked as read.`,
      );
    }
  }, [mutatingBulk, selectedCategory, showToast]);

  const executeConfirm = async () => {
    if (!confirmCleanup) return;
    const current = confirmCleanup;
    setConfirmCleanup(null);

    if (current.mode === "delete_one") {
      const ok = await notificationStore.deleteOne(current.item.id);
      if (ok) showToast("Notification deleted.");
      return;
    }

    if (current.mode === "clear_read") {
      const ok = await notificationStore.clearRead(selectedCategory);
      if (ok) showToast("Read notifications cleared.");
      return;
    }

    if (current.mode === "clear_all") {
      const ok = await notificationStore.clearAll(selectedCategory);
      if (ok) showToast("Notifications cleared.");
    }
  };

  const activeCategoryUnread =
    selectedCategory === "all"
      ? unreadCount
      : (categoryCounts[selectedCategory] ??
        items.filter((x) => !x.isRead && x.category === selectedCategory)
          .length);

  const isFiltered = selectedCategory !== "all" || unreadOnly;

  const dateSections = useMemo<DateGroupSection[]>(() => {
    const groupedRows = buildGroupedNotificationRows(items);
    const sections: DateGroupSection[] = [];
    for (const row of groupedRows) {
      if (row.kind === "header") {
        sections.push({ key: row.key, label: row.label, items: [] });
      } else {
        const current = sections[sections.length - 1];
        if (current) {
          current.items.push(row.item);
        }
      }
    }
    return sections;
  }, [items]);

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode((prev) => {
      if (prev) setSelectedIds([]);
      return !prev;
    });
  }, []);

  const handleBulkMarkRead = useCallback(async () => {
    if (selectedIds.length === 0) return;
    const ok = await notificationStore.bulkMarkRead(selectedIds);
    if (ok) {
      showToast(`Marked ${selectedIds.length} notification(s) as read.`);
      setSelectedIds([]);
      setSelectionMode(false);
    }
  }, [selectedIds, showToast]);

  const handleBulkDelete = useCallback(async () => {
    if (selectedIds.length === 0) return;
    const ok = await notificationStore.bulkDelete(selectedIds);
    if (ok) {
      showToast(`Deleted ${selectedIds.length} notification(s).`);
      setSelectedIds([]);
      setSelectionMode(false);
    }
  }, [selectedIds, showToast]);

  const renderSection = useCallback(
    ({ item: section }: { item: DateGroupSection }) => (
      <View>
        <SectionTitle
          icon="time-outline"
          title={section.label}
          hint={`${section.items.length} alert${section.items.length === 1 ? "" : "s"}`}
          sairaOnly
        />
        <SettingsGroup compact>
          {section.items.map((notif, idx) => {
            const checked = selectedIds.includes(notif.id);
            return (
              <NotificationCard
                key={notif.id}
                item={notif}
                pending={Boolean(pendingIds[notif.id])}
                onPress={handleOpenNotification}
                onOpenActions={setItemMenu}
                embedded
                last={idx === section.items.length - 1}
                leadingAccessory={
                  selectionMode ? (
                    <Pressable
                      onPress={() => void handleOpenNotification(notif)}
                      style={st.selectCheck}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                    >
                      <Ionicons
                        name={checked ? "checkbox" : "square-outline"}
                        size={20}
                        color={checked ? p.primary : p.muted}
                      />
                    </Pressable>
                  ) : undefined
                }
              />
            );
          })}
        </SettingsGroup>
        <Gap size={20} />
      </View>
    ),
    [
      handleOpenNotification,
      p.muted,
      p.primary,
      pendingIds,
      selectedIds,
      selectionMode,
      st.selectCheck,
    ],
  );

  const keyExtractor = useCallback(
    (section: DateGroupSection) => section.key,
    [],
  );

  if (loading && items.length === 0) {
    return <NotificationScreenSkeleton />;
  }

  const unreadPillColor = unreadCount > 0 ? p.primary : SUCCESS;

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />

      <ScreenHeader
        icon="notifications-outline"
        title="Notifications"
        subtitle={
          unreadCount > 0
            ? `${unreadCount} unread across inbox`
            : "All caught up"
        }
        onBack={handleBack}
        sairaOnly
        right={
          <View style={st.headerActions}>
            {activeCategoryUnread > 0 || mutatingBulk ? (
              <HeaderPill
                icon={mutatingBulk ? "sync-outline" : "checkmark-done-outline"}
                label={mutatingBulk ? "Reading…" : "Read all"}
                color={p.primary}
                onPress={() => void handleMarkAllRead()}
                accessibilityLabel="Mark all notifications as read"
              />
            ) : (
              <HeaderPill
                icon="checkmark-circle-outline"
                label="Caught up"
                color={SUCCESS}
              />
            )}
            <Pressable
              onPress={() => setOptionsMenuOpen(true)}
              disabled={mutatingBulk}
              accessibilityRole="button"
              accessibilityLabel="Notification cleanup options"
              hitSlop={8}
              style={({ pressed }) => [s.backBtn, pressed && { opacity: 0.65 }]}
            >
              <Ionicons name="ellipsis-horizontal" size={18} color={p.text} />
            </Pressable>
          </View>
        }
      />

      {/* Category Filter Strip */}
      <View style={st.filterBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={st.filterScroll}
        >
          {NOTIFICATION_CATEGORY_FILTERS.map((cat) => {
            const active = selectedCategory === cat.key;
            const catCount =
              cat.key === "all" ? unreadCount : (categoryCounts[cat.key] ?? 0);
            const badgeText = formatUnreadBadge(catCount);

            return (
              <Pressable
                key={cat.key}
                onPress={() => notificationStore.setCategory(cat.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[st.filterChip, active && st.filterChipActive]}
              >
                <SairaText
                  style={[st.filterText, active && st.filterTextActive]}
                >
                  {cat.label}
                </SairaText>
                {badgeText ? (
                  <View
                    style={[st.filterBadge, active && st.filterBadgeActive]}
                  >
                    <SairaText
                      style={[
                        st.filterBadgeText,
                        active && st.filterBadgeTextActive,
                      ]}
                    >
                      {badgeText}
                    </SairaText>
                  </View>
                ) : null}
              </Pressable>
            );
          })}

          <Pressable
            onPress={() => notificationStore.setUnreadOnly(!unreadOnly)}
            accessibilityRole="button"
            accessibilityState={{ selected: unreadOnly }}
            style={[st.filterChip, unreadOnly && st.filterChipActive]}
          >
            <Ionicons
              name={unreadOnly ? "ellipse" : "ellipse-outline"}
              size={12}
              color={unreadOnly ? p.onPrimary : p.primary}
            />
            <SairaText
              style={[st.filterText, unreadOnly && st.filterTextActive]}
            >
              Unread only
            </SairaText>
          </Pressable>
        </ScrollView>
      </View>

      {selectionMode ? (
        <View style={st.selectToolbar}>
          <SairaText style={st.selectCountText}>
            {selectedIds.length} selected
          </SairaText>
          <View style={st.selectActions}>
            <Pressable
              onPress={() => void handleBulkMarkRead()}
              disabled={selectedIds.length === 0 || mutatingBulk}
              style={st.selectActionBtn}
            >
              <SairaText style={st.selectActionText}>Mark read</SairaText>
            </Pressable>
            <Pressable
              onPress={() => void handleBulkDelete()}
              disabled={selectedIds.length === 0 || mutatingBulk}
              style={[st.selectActionBtn, { borderColor: DANGER }]}
            >
              <SairaText style={[st.selectActionText, { color: DANGER }]}>
                Delete
              </SairaText>
            </Pressable>
            <Pressable onPress={toggleSelectionMode} style={st.selectActionBtn}>
              <SairaText style={st.selectActionText}>Cancel</SairaText>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Content */}
      {error && items.length === 0 ? (
        <ScrollView
          contentContainerStyle={[
            s.content,
            s.contentCompact,
            { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <Banner tone="danger" text={error} sairaOnly />
          <Gap size={16} />
          <SettingsGroup compact>
            <View style={st.stateCardBody}>
              <View
                style={[st.stateIcon, { backgroundColor: alpha(DANGER, 0.12) }]}
              >
                <Ionicons
                  name="cloud-offline-outline"
                  size={26}
                  color={DANGER}
                />
              </View>
              <SairaText style={st.stateTitle}>
                Couldn&apos;t load notifications
              </SairaText>
              <SairaText style={st.stateDesc}>
                Check your connection and retry to sync your recent inbox
                alerts.
              </SairaText>
              <View style={st.stateAction}>
                <ActionButton
                  label="Retry"
                  icon="refresh-outline"
                  onPress={() =>
                    void notificationStore.fetchNotifications({
                      page: 1,
                      refresh: false,
                    })
                  }
                />
              </View>
            </View>
          </SettingsGroup>
        </ScrollView>
      ) : items.length === 0 ? (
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
              onRefresh={() =>
                void notificationStore.fetchNotifications({
                  page: 1,
                  refresh: true,
                })
              }
              tintColor={p.primary}
              colors={[p.primary]}
            />
          }
        >
          <SectionTitle icon="pulse-outline" title="Overview" sairaOnly />
          <SettingsGroup compact>
            <NavRow
              icon="settings-outline"
              label="Notification preferences"
              sub="Manage sound alerts, message previews, and quiet hours"
              value="Configure"
              onPress={() =>
                router.push("/settings/notifications-settings" as never)
              }
              last
              sairaOnly
            />
          </SettingsGroup>

          <Gap size={20} />

          <SettingsGroup compact>
            <View style={st.stateCardBody}>
              <View style={st.stateIcon}>
                <Ionicons
                  name={
                    isFiltered ? "filter-outline" : "notifications-off-outline"
                  }
                  size={26}
                  color={p.primary}
                />
              </View>
              <SairaText style={st.stateTitle}>
                {isFiltered
                  ? "No matching notifications"
                  : "You're all caught up"}
              </SairaText>
              <SairaText style={st.stateDesc}>
                {isFiltered
                  ? "Try switching filters to view other notifications."
                  : "New messages, security alerts, and updates will appear here."}
              </SairaText>
              {isFiltered ? (
                <View style={st.stateAction}>
                  <ActionButton
                    label="Show all notifications"
                    variant="ghost"
                    onPress={() => {
                      notificationStore.setCategory("all");
                      notificationStore.setUnreadOnly(false);
                    }}
                  />
                </View>
              ) : null}
            </View>
          </SettingsGroup>
        </ScrollView>
      ) : (
        <FlatList
          data={dateSections}
          keyExtractor={keyExtractor}
          renderItem={renderSection}
          contentContainerStyle={[
            s.content,
            s.contentCompact,
            { paddingBottom: getBottomContentPadding(insets.bottom, 24, 28) },
          ]}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <View>
              {actionError ? (
                <>
                  <Banner tone="danger" text={actionError} sairaOnly />
                  <Gap size={16} />
                </>
              ) : null}

              <SectionTitle icon="pulse-outline" title="Overview" sairaOnly />
              <SettingsGroup compact>
                <Setting
                  icon="notifications-outline"
                  label="Unread alerts"
                  sub={
                    unreadCount > 0
                      ? `${unreadCount} unread waiting in your inbox`
                      : "All notifications have been reviewed"
                  }
                  sairaOnly
                  right={
                    <View
                      style={[
                        st.statusPill,
                        {
                          backgroundColor: alpha(
                            unreadPillColor,
                            p.isDarkBg ? 0.18 : 0.12,
                          ),
                          borderColor: alpha(unreadPillColor, 0.28),
                        },
                      ]}
                    >
                      <SairaText
                        style={[st.statusPillText, { color: unreadPillColor }]}
                      >
                        {unreadCount > 0 ? `${unreadCount} unread` : "Clear"}
                      </SairaText>
                    </View>
                  }
                />
                <NavRow
                  icon="settings-outline"
                  label="Notification preferences"
                  sub="Manage sound alerts, message previews, and quiet hours"
                  onPress={() =>
                    router.push("/settings/notifications-settings" as never)
                  }
                  last
                  sairaOnly
                />
              </SettingsGroup>

              <Gap size={20} />
            </View>
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() =>
                void notificationStore.fetchNotifications({
                  page: 1,
                  refresh: true,
                })
              }
              tintColor={p.primary}
              colors={[p.primary]}
            />
          }
          onEndReachedThreshold={0.35}
          onEndReached={() => {
            void notificationStore.loadMore();
          }}
          ListFooterComponent={
            <View>
              {loadingMore ? (
                <NotificationPaginationSkeleton />
              ) : hasMore ? (
                <ActionButton
                  label="Load older notifications"
                  icon="chevron-down-outline"
                  variant="ghost"
                  onPress={() => void notificationStore.loadMore()}
                />
              ) : null}
              <PrivacyFootnote text="Real-time alerts synchronize automatically across your signed-in Chatty devices." />
            </View>
          }
        />
      )}

      {/* Single Item Actions Modal */}
      <Modal
        visible={Boolean(itemMenu)}
        transparent
        animationType="fade"
        onRequestClose={() => setItemMenu(null)}
      >
        <Pressable style={st.sheetBackdrop} onPress={() => setItemMenu(null)}>
          <View style={st.sheetCard}>
            <SairaText style={st.sheetTitle} numberOfLines={2}>
              {itemMenu?.title ?? "Notification options"}
            </SairaText>

            {itemMenu && !itemMenu.isRead ? (
              <Pressable
                style={st.sheetAction}
                accessibilityRole="button"
                accessibilityLabel="Mark as read"
                onPress={() => {
                  const target = itemMenu;
                  setItemMenu(null);
                  void notificationStore.markAsRead(target.id);
                }}
              >
                <Ionicons
                  name="checkmark-circle-outline"
                  size={20}
                  color={p.primary}
                />
                <SairaText style={st.sheetActionText}>Mark as read</SairaText>
              </Pressable>
            ) : itemMenu ? (
              <Pressable
                style={st.sheetAction}
                accessibilityRole="button"
                accessibilityLabel="Mark as unread"
                onPress={() => {
                  const target = itemMenu;
                  setItemMenu(null);
                  void notificationStore.markAsUnread(target.id);
                }}
              >
                <Ionicons
                  name="mail-unread-outline"
                  size={20}
                  color={p.primary}
                />
                <SairaText style={st.sheetActionText}>Mark as unread</SairaText>
              </Pressable>
            ) : null}

            {itemMenu ? (
              <Pressable
                style={st.sheetAction}
                accessibilityRole="button"
                accessibilityLabel="Delete notification"
                onPress={() => {
                  const target = itemMenu;
                  setItemMenu(null);
                  setConfirmCleanup({ mode: "delete_one", item: target });
                }}
              >
                <Ionicons name="trash-outline" size={20} color={DANGER} />
                <SairaText style={[st.sheetActionText, { color: DANGER }]}>
                  Delete notification
                </SairaText>
              </Pressable>
            ) : null}

            <Pressable
              style={[st.sheetAction, st.sheetCancel]}
              accessibilityRole="button"
              onPress={() => setItemMenu(null)}
            >
              <SairaText style={st.sheetCancelText}>Cancel</SairaText>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Cleanup / Bulk Options Modal */}
      <Modal
        visible={optionsMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setOptionsMenuOpen(false)}
      >
        <Pressable
          style={st.sheetBackdrop}
          onPress={() => setOptionsMenuOpen(false)}
        >
          <View style={st.sheetCard}>
            <SairaText style={st.sheetTitle}>Notification options</SairaText>

            <Pressable
              style={st.sheetAction}
              accessibilityRole="button"
              onPress={() => {
                setOptionsMenuOpen(false);
                toggleSelectionMode();
              }}
            >
              <Ionicons name="checkbox-outline" size={20} color={p.primary} />
              <SairaText style={st.sheetActionText}>
                {selectionMode ? "Exit multi-select" : "Select multiple"}
              </SairaText>
            </Pressable>

            <Pressable
              style={st.sheetAction}
              accessibilityRole="button"
              onPress={() => {
                setOptionsMenuOpen(false);
                void handleMarkAllRead();
              }}
            >
              <Ionicons
                name="checkmark-done-outline"
                size={20}
                color={p.primary}
              />
              <SairaText style={st.sheetActionText}>
                {selectedCategory === "all"
                  ? "Mark all as read"
                  : `Mark ${getCategoryLabel(selectedCategory).toLowerCase()} as read`}
              </SairaText>
            </Pressable>

            <Pressable
              style={st.sheetAction}
              accessibilityRole="button"
              onPress={() => {
                setOptionsMenuOpen(false);
                setConfirmCleanup({ mode: "clear_read" });
              }}
            >
              <Ionicons name="sparkles-outline" size={20} color={p.text} />
              <SairaText style={st.sheetActionText}>
                {selectedCategory === "all"
                  ? "Clear read notifications"
                  : `Clear read ${getCategoryLabel(selectedCategory).toLowerCase()}`}
              </SairaText>
            </Pressable>

            <Pressable
              style={st.sheetAction}
              accessibilityRole="button"
              onPress={() => {
                setOptionsMenuOpen(false);
                setConfirmCleanup({ mode: "clear_all" });
              }}
            >
              <Ionicons name="trash-outline" size={20} color={DANGER} />
              <SairaText style={[st.sheetActionText, { color: DANGER }]}>
                {selectedCategory === "all"
                  ? "Clear all notifications"
                  : `Clear all ${getCategoryLabel(selectedCategory).toLowerCase()}`}
              </SairaText>
            </Pressable>

            <Pressable
              style={[st.sheetAction, st.sheetCancel]}
              accessibilityRole="button"
              onPress={() => setOptionsMenuOpen(false)}
            >
              <SairaText style={st.sheetCancelText}>Cancel</SairaText>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Confirmation Dialog */}
      <AppAlert
        visible={Boolean(confirmCleanup)}
        type="warning"
        sairaOnly
        title={
          confirmCleanup?.mode === "delete_one"
            ? "Delete notification?"
            : confirmCleanup?.mode === "clear_read"
              ? "Clear read notifications?"
              : "Clear all notifications?"
        }
        message={
          confirmCleanup?.mode === "delete_one"
            ? `"${confirmCleanup.item.title}" will be permanently removed.`
            : confirmCleanup?.mode === "clear_read"
              ? "Read notifications will be removed while keeping your unread notifications."
              : selectedCategory === "all"
                ? "All notifications in your inbox will be permanently removed."
                : `All ${getCategoryLabel(selectedCategory).toLowerCase()} notifications will be permanently removed.`
        }
        buttons={[
          {
            text:
              confirmCleanup?.mode === "delete_one"
                ? "Delete"
                : confirmCleanup?.mode === "clear_read"
                  ? "Clear read"
                  : "Clear all",
            variant: "primary",
            onPress: executeConfirm,
          },
          {
            text: "Cancel",
            variant: "secondary",
            onPress: () => setConfirmCleanup(null),
          },
        ]}
        onClose={() => setConfirmCleanup(null)}
      />

      <StoryViewerModal />
      <StoryViewersSheet />
    </SafeAreaView>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    headerActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    filterBar: {
      backgroundColor: p.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
    },
    filterScroll: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      gap: 8,
      alignItems: "center",
    },
    filterChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      height: 32,
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
    },
    filterChipActive: {
      backgroundColor: p.primary,
      borderColor: p.primary,
    },
    filterText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 16,
      color: p.text2,
      includeFontPadding: false,
    },
    filterTextActive: {
      fontFamily: fonts.semiBold,
      color: p.onPrimary,
    },
    filterBadge: {
      minWidth: 18,
      height: 18,
      borderRadius: RADIUS.global,
      paddingHorizontal: 5,
      backgroundColor: p.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    filterBadgeActive: {
      backgroundColor: p.onPrimary,
    },
    filterBadgeText: {
      fontFamily: fonts.bold,
      fontSize: 10,
      color: p.onPrimary,
      includeFontPadding: false,
    },
    filterBadgeTextActive: {
      color: p.primary,
    },
    statusPill: {
      borderRadius: RADIUS.full,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 4,
      alignItems: "center",
      justifyContent: "center",
    },
    statusPillText: {
      fontSize: 12,
      fontFamily: fonts.bold,
      fontWeight: "700",
      letterSpacing: 0.2,
    },
    selectCheck: {
      padding: 4,
      marginTop: 4,
    },
    selectToolbar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 10,
      backgroundColor: p.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
    },
    selectActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    selectCountText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: p.text,
    },
    selectActionBtn: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
    },
    selectActionText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: p.primary,
    },
    stateCardBody: {
      paddingHorizontal: 20,
      paddingVertical: 28,
      alignItems: "center",
      gap: 8,
    },
    stateIcon: {
      width: 56,
      height: 56,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.12),
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    stateTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 15.5,
      color: p.text,
      textAlign: "center",
    },
    stateDesc: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: p.muted,
      textAlign: "center",
    },
    stateAction: {
      width: 200,
      marginTop: 10,
    },
    sheetBackdrop: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.48)",
      justifyContent: "flex-end",
      padding: 16,
    },
    sheetCard: {
      backgroundColor: p.card,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      padding: 16,
      gap: 4,
    },
    sheetTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      color: p.text,
      paddingBottom: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
      marginBottom: 4,
    },
    sheetAction: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      minHeight: 46,
      paddingHorizontal: 8,
      borderRadius: RADIUS.global,
    },
    sheetActionText: {
      fontFamily: fonts.medium,
      fontSize: 14,
      color: p.text,
    },
    sheetCancel: {
      marginTop: 6,
      justifyContent: "center",
      backgroundColor: p.surface,
    },
    sheetCancelText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: p.muted,
    },
  });
