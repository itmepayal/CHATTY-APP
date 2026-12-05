import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, BackHandler, FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { alpha } from "../theme/theme";
import { Text, UiPalette, fonts, radius, usePalette, secondaryFonts} from "../components/ui";
import AppAlert from "../components/common/AppAlert";
import { ActionButton, Banner, DANGER } from "../components/settings/settings";
import { NotificationCard } from "../components/notifications/NotificationCard";
import { NotificationSkeletons } from "../components/notifications/NotificationSkeletons";
import type { NotificationItem } from "../lib/api/notifications.api";
import {
  NOTIFICATION_CATEGORY_FILTERS,
  formatUnreadBadge,
  getCategoryLabel,
  resolveNotificationDestination,
} from "../lib/notifications/notificationHelpers";
import {
  notificationStore,
  useNotificationStore,
} from "../lib/notifications/notificationStore";
import { useToast } from "../hooks/useToast";
import { StoryViewerModal } from "../components/stories/StoryViewerModal";
import { StoryViewersSheet } from "../components/stories/StoryViewersSheet";
import { storiesStore } from "../lib/stories/storiesStore";

type ConfirmCleanup = null | { mode: "clear_read" | "clear_all" } | { mode: "delete_one"; item: NotificationItem };

export default function Notifications() {
  const p = usePalette();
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
    mutatingBulk,
    pendingIds,
    error,
    actionError,
  } = useNotificationStore();

  const [itemMenu, setItemMenu] = useState<NotificationItem | null>(null);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const [confirmCleanup, setConfirmCleanup] = useState<ConfirmCleanup>(null);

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
      void notificationStore.fetchNotifications({ page: 1, refresh: true });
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
      if (!item.isRead) {
        void notificationStore.markAsRead(item.id);
      }
      if (item.category === "story" && item.type !== "story_reply") {
        const storyId =
          typeof item.data?.storyId === "string" ? item.data.storyId : undefined;
        if (
          item.type === "story_reaction" ||
          item.type === "story_view" ||
          item.type === "story_viewed"
        ) {
          await storiesStore.fetchMyStories({ silent: true });
          const hasStory =
            storiesStore.getState().myStories.some((st) => st._id === storyId) ||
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
        router.push(dest as never);
      }
    },
    [router],
  );

  const handleMarkAllRead = async () => {
    if (mutatingBulk) return;
    const ok = await notificationStore.markAllAsRead(selectedCategory);
    if (ok) {
      showToast(
        selectedCategory === "all"
          ? "All notifications marked as read."
          : `All ${getCategoryLabel(selectedCategory).toLowerCase()} notifications marked as read.`,
      );
    }
  };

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
      : categoryCounts[selectedCategory] ??
        items.filter((x) => !x.isRead && x.category === selectedCategory).length;

  const isFiltered = selectedCategory !== "all" || unreadOnly;

  const renderItem = useCallback(
    ({ item }: { item: NotificationItem }) => (
      <NotificationCard
        item={item}
        pending={Boolean(pendingIds[item.id])}
        onPress={handleOpenNotification}
        onOpenActions={setItemMenu}
      />
    ),
    [handleOpenNotification, pendingIds],
  );

  const keyExtractor = useCallback((item: NotificationItem) => item.id, []);

  return (
    <SafeAreaView style={st.safe} edges={["top", "bottom"]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />

      {/* Header */}
      <View style={st.header}>
        <Pressable
          onPress={handleBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          style={({ pressed }) => [st.iconBtn, pressed && { opacity: 0.65 }]}
        >
          <Ionicons name="chevron-back" size={22} color={p.text} />
        </Pressable>

        <View style={st.headerTitleWrap}>
          <SairaText style={st.headerTitle} accessibilityRole="header">
            Notifications
          </SairaText>
          <SairaText style={st.headerSub}>
            {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
          </SairaText>
        </View>

        <Pressable
          onPress={handleMarkAllRead}
          disabled={mutatingBulk || activeCategoryUnread === 0}
          accessibilityRole="button"
          accessibilityLabel="Mark all notifications as read"
          hitSlop={6}
          style={({ pressed }) => [
            st.markAllBtn,
            (mutatingBulk || activeCategoryUnread === 0) && { opacity: 0.45 },
            pressed && { opacity: 0.72 },
          ]}
        >
          {mutatingBulk ? (
            <ActivityIndicator size="small" color={p.primary} />
          ) : (
            <Ionicons
              name="checkmark-done-outline"
              size={18}
              color={p.primary}
            />
          )}
          <SairaText style={st.markAllText}>Read all</SairaText>
        </Pressable>

        <Pressable
          onPress={() => setOptionsMenuOpen(true)}
          disabled={mutatingBulk}
          accessibilityRole="button"
          accessibilityLabel="Notification cleanup options"
          hitSlop={8}
          style={({ pressed }) => [st.iconBtn, pressed && { opacity: 0.65 }]}
        >
          <Ionicons name="ellipsis-horizontal" size={20} color={p.text} />
        </Pressable>
      </View>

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
              cat.key === "all"
                ? unreadCount
                : (categoryCounts[cat.key] ?? 0);
            const badgeText = formatUnreadBadge(catCount);

            return (
              <Pressable
                key={cat.key}
                onPress={() => notificationStore.setCategory(cat.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[st.filterChip, active && st.filterChipActive]}
              >
                <SairaText style={[st.filterText, active && st.filterTextActive]}>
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
            <SairaText style={[st.filterText, unreadOnly && st.filterTextActive]}>
              Unread only
            </SairaText>
          </Pressable>
        </ScrollView>
      </View>

      {/* Error Banner */}
      {actionError ? (
        <View style={st.bannerWrap}>
          <Banner tone="danger" text={actionError} />
        </View>
      ) : null}

      {/* Content */}
      {loading && items.length === 0 ? (
        <View style={st.listPad}>
          <NotificationSkeletons />
        </View>
      ) : error && items.length === 0 ? (
        <View style={st.stateCenter}>
          <View
            style={[st.stateIcon, { backgroundColor: alpha(DANGER, 0.14) }]}
          >
            <Ionicons name="cloud-offline-outline" size={28} color={DANGER} />
          </View>
          <SairaText style={st.stateTitle}>Couldn&apos;t load notifications</SairaText>
          <SairaText style={st.stateDesc}>{error}</SairaText>
          <View style={st.stateAction}>
            <ActionButton
              label="Retry"
              icon="refresh-outline"
              onPress={() =>
                void notificationStore.fetchNotifications({
                  page: 1,
                  refresh: true,
                })
              }
            />
          </View>
        </View>
      ) : items.length === 0 ? (
        <View style={st.stateCenter}>
          <View style={st.stateIcon}>
            <Ionicons
              name={isFiltered ? "filter-outline" : "notifications-off-outline"}
              size={28}
              color={p.primary}
            />
          </View>
          <SairaText style={st.stateTitle}>
            {isFiltered ? "No matching notifications" : "You're all caught up"}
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
      ) : (
        <FlatList
          data={items}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          contentContainerStyle={st.listPad}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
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
          onEndReachedThreshold={0.35}
          onEndReached={() => {
            void notificationStore.loadMore();
          }}
          ListFooterComponent={
            loadingMore ? (
              <View style={st.footerLoader}>
                <ActivityIndicator size="small" color={p.primary} />
                <SairaText style={st.footerLoaderText}>Loading more...</SairaText>
              </View>
            ) : undefined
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
    safe: { flex: 1, backgroundColor: p.bg },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 12,
      backgroundColor: p.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: p.line,
    },
    iconBtn: {
      width: 38,
      height: 38,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
      alignItems: "center",
      justifyContent: "center",
    },
    headerTitleWrap: { flex: 1, minWidth: 0 },
    headerTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 18,
      lineHeight: 23,
      color: p.text,
      includeFontPadding: false,
    },
    headerSub: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      lineHeight: 16,
      color: p.muted,
      includeFontPadding: false,
    },
    markAllBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      height: 36,
      paddingHorizontal: 11,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.1),
    },
    markAllText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      color: p.primary,
      includeFontPadding: false,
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
      paddingHorizontal: 13,
      borderRadius: radius.pill,
      backgroundColor: p.surface,
    },
    filterChipActive: {
      backgroundColor: p.primary,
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
    bannerWrap: {
      paddingHorizontal: 16,
      paddingTop: 12,
    },
    listPad: {
      padding: 16,
      paddingBottom: 28,
    },
    footerLoader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 16,
    },
    footerLoaderText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      color: p.muted,
    },
    stateCenter: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 28,
      gap: 8,
    },
    stateIcon: {
      width: 60,
      height: 60,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(p.primary, 0.12),
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    stateTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 16,
      color: p.text,
      textAlign: "center",
    },
    stateDesc: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      lineHeight: 19,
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
