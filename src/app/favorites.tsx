import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { RADIUS } from "../theme/radius";
import {
  ActionSheet,
  Avatar,
  SheetAction,
  usePalette,
  listContentStyle,
} from "../components/ui";
import { SairaText } from "../components/ui/SairaText";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  Setting,
  SettingsGroup,
  useSettingsStyles,
} from "../components/settings/settings";
import { SettingsHeader } from "../components/settings/SettingHeader";
import { privacyStore, usePrivacyStore } from "../lib/privacy/privacyStore";
import { getAvatarTint } from "../lib/contacts/contactHelpers";
import { useContactsStore } from "../hooks/useContacts";
import { alpha } from "../theme/theme";
import AppAlert from "../components/common/AppAlert";

type Target = { id: string; name: string };

type FavoriteUser = {
  id: string | number;
  fullName?: string;
  username?: string;
  avatar?: string | null;
  lastSeen?: string | number | Date | null;
  showOnlineStatus?: boolean;
  isOnlineRestricted?: boolean;
  isLastSeenRestricted?: boolean;
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Short "Last seen" text so the subtitle never gets cut off. */
function formatLastSeen(value: string | number | Date): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const startOfDay = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
  if (diffDays <= 0) return "Last seen today";
  if (diffDays === 1) return "Last seen yesterday";
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `Last seen ${
    d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`
  }`;
}

const AVATAR = 40;
const ROW_PAD_X = 14;
const ROW_GAP = 12;

type FavoriteRowProps = {
  item: FavoriteUser;
  online: boolean;
  last: boolean;
  onOpenProfile: (id: string) => void;
  onOpenChat: (id: string) => void;
  onMore: (target: Target) => void;
};

function FavoriteRow({
  item,
  online,
  last,
  onOpenProfile,
  onOpenChat,
  onMore,
}: FavoriteRowProps) {
  const p = usePalette();
  const styles = useSettingsStyles();
  const id = String(item.id);
  const name = item.fullName || item.username || "User";
  const presence = online
    ? "Online"
    : !item.isLastSeenRestricted && item.lastSeen
      ? formatLastSeen(item.lastSeen)
      : "";
  const sub = [item.username ? `@${item.username}` : "", presence]
    .filter(Boolean)
    .join(" · ");

  return (
    <View>
      <Pressable
        onPress={() => onOpenProfile(id)}
        accessibilityRole="button"
        accessibilityLabel={`View ${name}'s profile`}
        android_ripple={{ color: alpha(p.primary, 0.08) }}
        style={({ pressed }) => [
          local.row,
          pressed && { backgroundColor: alpha(p.primary, 0.06) },
        ]}
      >
        <Avatar
          name={name}
          uri={item.avatar}
          tint={getAvatarTint(id)}
          size={AVATAR}
          online={online}
        />

        <View style={local.textWrap}>
          <SairaText numberOfLines={1} style={styles.settingLabel}>
            {name}
          </SairaText>
          {!!sub && (
            <SairaText
              numberOfLines={1}
              style={[styles.settingSub, online && { color: p.primary }]}
            >
              {sub}
            </SairaText>
          )}
        </View>

        <Pressable
          onPress={() => onOpenChat(id)}
          accessibilityRole="button"
          accessibilityLabel={`Message ${name}`}
          hitSlop={6}
          style={local.iconBtn}
        >
          <Ionicons
            name="chatbubble-ellipses-outline"
            size={20}
            color={p.primary}
          />
        </Pressable>

        <Pressable
          onPress={() => onMore({ id, name })}
          accessibilityRole="button"
          accessibilityLabel={`More actions for ${name}`}
          hitSlop={6}
          style={local.iconBtn}
        >
          <Ionicons name="ellipsis-vertical" size={19} color={p.muted} />
        </Pressable>
      </Pressable>

      {/* Inset divider, starts at the text like the Settings rows */}
      {!last && <View style={[local.divider, { backgroundColor: p.line }]} />}
    </View>
  );
}

export default function FavoritesScreen() {
  const router = useRouter();
  const p = usePalette();
  const styles = useSettingsStyles();
  const state = usePrivacyStore();
  const onlineUserIds = useContactsStore().onlineUserIds;

  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [actionTarget, setActionTarget] = useState<Target | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Target | null>(null);

  useEffect(() => {
    void privacyStore.fetchFavorites();
  }, []);

  const favorites = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.favoriteContacts.filter(
      (u) =>
        !q || `${u.fullName} ${u.username || ""}`.toLowerCase().includes(q),
    );
  }, [query, state.favoriteContacts]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await privacyStore.fetchFavorites(true);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const openChat = (id: string) =>
    router.push(`/chat/${encodeURIComponent(id)}` as never);
  const openProfile = (id: string) =>
    router.push(`/contact/${encodeURIComponent(id)}` as never);
  const openChatInfo = (id: string) =>
    router.push(`/chat-info/${encodeURIComponent(id)}` as never);

  const confirmRemove = async () => {
    if (!removeTarget) return;
    const target = removeTarget;
    setRemoveTarget(null);
    await privacyStore.setUserFavorite(target.id, false);
  };

  const total = state.favoriteContacts.length;
  const showSkeleton = state.loadingFavorites && !state.favoritesLoaded;
  const showError = !!state.favoritesError && total === 0;
  const summarySub =
    total === 0
      ? "No one pinned yet"
      : total === 1
        ? "1 person pinned for quick access"
        : `${total} people pinned for quick access`;

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <SettingsHeader
        title="Favorites"
        subtitle="Your favorite people, all in one place."
        query={query}
        onChangeQuery={setQuery}
        onBell={() => router.push("/notifications" as never)}
        searchPlaceholder="Search favorites"
        searchAccessibilityLabel="Search favorites"
        sairaOnly
      />

      <ScrollView
        contentContainerStyle={[styles.content, listContentStyle]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || state.loadingFavorites}
            onRefresh={refresh}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {/* Summary card (same look as the top card in Settings) */}
        <SettingsGroup>
          <Setting
            icon="star"
            label="Your favorites"
            sub={summarySub}
            last
            right={<HeaderPill icon="star" label={String(total)} />}
          />
        </SettingsGroup>

        <Gap size={20} />

        {/* Section label (same style as "ACCOUNT" in Settings) */}
        <View style={local.labelRow}>
          <SairaText style={styles.sectionLabel}>Favorite contacts</SairaText>
          <SairaText style={styles.sectionLabel}>{total}</SairaText>
        </View>

        {showSkeleton ? (
          <SettingsGroup>
            {[0, 1, 2, 3].map((n) => (
              <View key={n}>
                <View style={local.skelRow}>
                  <View
                    style={[local.skelCircle, { backgroundColor: p.surface }]}
                  />
                  <View style={local.skelLines}>
                    <View
                      style={[local.skelLine, { backgroundColor: p.surface }]}
                    />
                    <View
                      style={[local.skelShort, { backgroundColor: p.surface }]}
                    />
                  </View>
                </View>
                {n < 3 && (
                  <View style={[local.divider, { backgroundColor: p.line }]} />
                )}
              </View>
            ))}
          </SettingsGroup>
        ) : showError ? (
          <>
            <Banner tone="danger" text={state.favoritesError as string} />
            <View style={local.retry}>
              <ActionButton
                label="Try again"
                icon="refresh-outline"
                variant="ghost"
                onPress={() => void refresh()}
              />
            </View>
          </>
        ) : favorites.length === 0 ? (
          <SettingsGroup>
            <Setting
              icon={query ? "search-outline" : "star-outline"}
              label={query ? "No matching favorites" : "No favorites yet"}
              sub={
                query
                  ? "Try another name or username."
                  : "Add people you chat with often for quick access."
              }
              last
            />
            {!query && (
              <View style={local.emptyAction}>
                <ActionButton
                  label="Explore Contacts"
                  icon="people-outline"
                  onPress={() => router.push("/new-chat" as never)}
                />
              </View>
            )}
          </SettingsGroup>
        ) : (
          <SettingsGroup>
            {favorites.map((item, index) => {
              const id = String(item.id);
              const online = Boolean(
                item.showOnlineStatus &&
                !item.isOnlineRestricted &&
                onlineUserIds[id],
              );
              return (
                <FavoriteRow
                  key={id}
                  item={item as FavoriteUser}
                  online={online}
                  last={index === favorites.length - 1}
                  onOpenProfile={openProfile}
                  onOpenChat={openChat}
                  onMore={setActionTarget}
                />
              );
            })}
          </SettingsGroup>
        )}

        <ActionSheet
          visible={!!actionTarget}
          onClose={() => setActionTarget(null)}
          title={actionTarget?.name}
        >
          {!!actionTarget && (
            <>
              <SheetAction
                icon="chatbubble-outline"
                label="Open conversation"
                primary
                onPress={() => {
                  const id = actionTarget.id;
                  setActionTarget(null);
                  openChat(id);
                }}
              />
              <SheetAction
                icon="person-outline"
                label="View contact profile"
                onPress={() => {
                  const id = actionTarget.id;
                  setActionTarget(null);
                  openProfile(id);
                }}
              />
              <SheetAction
                icon="information-circle-outline"
                label="Chat info"
                onPress={() => {
                  const id = actionTarget.id;
                  setActionTarget(null);
                  openChatInfo(id);
                }}
              />
              <SheetAction
                icon="star-outline"
                label="Remove from Favorites"
                danger
                onPress={() => {
                  setRemoveTarget(actionTarget);
                  setActionTarget(null);
                }}
              />
            </>
          )}
        </ActionSheet>

        <AppAlert
          visible={!!removeTarget}
          type="warning"
          title="Remove from Favorites?"
          message={
            removeTarget
              ? `${removeTarget.name} will no longer appear in your Favorites list.`
              : undefined
          }
          onClose={() => setRemoveTarget(null)}
          buttons={[
            { text: "Cancel", variant: "secondary" },
            {
              text: "Remove",
              variant: "primary",
              onPress: () => void confirmRemove(),
            },
          ]}
        />
      </ScrollView>
    </View>
  );
}

const local = StyleSheet.create({
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    marginBottom: 8,
  },

  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: ROW_GAP,
    paddingHorizontal: ROW_PAD_X,
    paddingVertical: 12,
  },
  textWrap: { flex: 1, minWidth: 0 },
  iconBtn: {
    width: 34,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: ROW_PAD_X + AVATAR + ROW_GAP,
    marginRight: ROW_PAD_X,
  },

  skelRow: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: ROW_GAP,
    paddingHorizontal: ROW_PAD_X,
    paddingVertical: 12,
  },
  skelCircle: { width: AVATAR, height: AVATAR, borderRadius: RADIUS.full },
  skelLines: { flex: 1, gap: 8 },
  skelLine: { width: "55%", height: 12, borderRadius: RADIUS.full },
  skelShort: { width: "32%", height: 9, borderRadius: RADIUS.full },

  emptyAction: { paddingHorizontal: ROW_PAD_X, paddingBottom: 14 },
  retry: { marginTop: 8, alignSelf: "flex-start" },
});
