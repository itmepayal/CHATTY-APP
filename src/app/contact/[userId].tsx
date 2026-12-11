import { SairaText } from "../../components/ui/SairaText";
import { RADIUS } from "../../theme/radius";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import * as Linking from "expo-linking";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import {
  Avatar,
  BottomSheet,
  EmptyState,
  Screen,
  UiPalette,
  fonts,
  usePalette,
  useScrolled,
  secondaryFonts,
} from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import {
  ActionButton,
  Banner,
  Gap,
  HeaderPill,
  NavRow,
  ScreenHeader,
  SectionTitle,
  Setting,
  SettingsGroup,
  useSettingsStyles,
} from "../../components/settings/settings";
import {
  EditNicknameSheet,
  type EditNicknameTarget,
} from "../../components/contacts/EditNicknameSheet";
import {
  useAcceptRequest,
  useAddContact,
  useCancelRequest,
  useContact,
  useContactsStore,
  useRejectRequest,
  useRemoveContact,
  useSendRequest,
} from "../../hooks/useContacts";
import { useAppLock } from "../../hooks/useAppLock";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import { useToast } from "../../hooks/useToast";
import { StoryViewerModal } from "../../components/stories/StoryViewerModal";
import { useStoriesStore } from "../../hooks/useStories";
import { storiesStore } from "../../lib/stories/storiesStore";
import {
  formatLastSeenLabel,
  getAvatarTint,
  getContactDisplayName,
} from "../../lib/contacts/contactHelpers";
import { BadgeCollectionCard } from "../../components/badges/BadgeCollectionCard";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";

type ConfirmModal =
  | null
  | { kind: "remove" }
  | { kind: "reject"; requestId: string }
  | { kind: "cancel"; requestId: string }
  | { kind: "block" }
  | { kind: "unblock" };

const BADGE_CARD_WIDTH = 248;
const BADGE_CARD_GAP = 10;
const BADGE_PREVIEW_LIMIT = 6;

function ContactSectionTitle({
  title,
  count,
}: {
  title: string;
  count?: number;
}) {
  const icon =
    title === "About"
      ? "information-circle-outline"
      : title === "Status"
        ? "sparkles-outline"
        : title === "Details"
          ? "list-outline"
          : title === "Badges & achievements"
            ? "ribbon-outline"
            : title === "Mutual Contacts"
              ? "people-outline"
              : "shield-outline";
  return (
    <>
      <Gap />
      <SectionTitle
        title={title}
        icon={icon}
        hint={count === undefined ? undefined : String(count)}
      />
    </>
  );
}

/** App-style circular quick action (icon on top, label below). */
function QuickAction({
  icon,
  label,
  onPress,
  accessibilityLabel,
  disabled = false,
  active = false,
  loading = false,
  danger = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  accessibilityLabel: string;
  disabled?: boolean;
  active?: boolean;
  loading?: boolean;
  danger?: boolean;
}) {
  const p = usePalette();
  const tone = danger ? p.danger : p.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: disabled || loading }}
      style={({ pressed }) => [
        quickStyles.item,
        disabled && { opacity: 0.5 },
        pressed && !disabled && { opacity: 0.7 },
      ]}
    >
      <View
        style={[
          quickStyles.circle,
          {
            backgroundColor: active ? tone : p.surface,
            borderColor: active ? tone : p.line,
          },
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={active ? p.onPrimary : tone} />
        ) : (
          <Ionicons name={icon} size={22} color={active ? p.onPrimary : tone} />
        )}
      </View>
      <SairaText
        style={[quickStyles.label, { color: p.text2 }]}
        numberOfLines={1}
      >
        {label}
      </SairaText>
    </Pressable>
  );
}

/** Small icon-in-circle used by badge header + state rows. */
function BadgeIconCircle({
  icon,
  color,
  size = 38,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  size?: number;
}) {
  const p = usePalette();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: p.surface,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: p.line,
      }}
    >
      <Ionicons name={icon} size={size * 0.5} color={color} />
    </View>
  );
}

/** Badges & achievements section (loading / error / preview / hidden / empty). */
function BadgesSection({
  userId,
  loading,
  error,
  data,
  onRetry,
  onOpenBadge,
  onViewAll,
}: {
  userId: string;
  loading: boolean;
  error?: string | null;
  data: any;
  onRetry: () => void;
  onOpenBadge: (badgeId: string) => void;
  onViewAll: () => void;
}) {
  const p = usePalette();
  const b = useMemo(() => makeBadgeStyles(p), [p]);

  const awards: any[] = useMemo(() => {
    const list: any[] = Array.isArray(data?.badges) ? data.badges : [];
    const featuredBadge = data?.featuredBadge;
    const isFeatured = (award: any) => {
      const badge = award.badge ?? award;
      return Boolean(
        award.isFeatured ||
        (featuredBadge?._id && featuredBadge._id === badge._id) ||
        (featuredBadge?.slug && featuredBadge.slug === badge.slug),
      );
    };
    return [...list]
      .map((award) => ({ award, featured: isFeatured(award) }))
      .sort((a, c) => Number(c.featured) - Number(a.featured))
      .map((x) => ({ ...x.award, __featured: x.featured }));
  }, [data]);

  // ---- Loading ----
  if (loading) {
    return (
      <>
        <ContactSectionTitle title="Badges & achievements" />
        <SettingsGroup style={[b.stateCard]}>
          <ActivityIndicator size="small" color={p.primary} />
          <SairaText style={[b.stateText, { color: p.muted }]}>
            Loading badges…
          </SairaText>
        </SettingsGroup>
      </>
    );
  }

  // ---- Error ----
  if (error) {
    return (
      <>
        <ContactSectionTitle title="Badges & achievements" />
        <SettingsGroup style={[b.stateCard]}>
          <BadgeIconCircle icon="alert-circle-outline" color={p.danger} />
          <SairaText
            style={[b.stateText, { color: p.text2 }]}
            numberOfLines={2}
          >
            {error}
          </SairaText>
          <Pressable
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel="Retry loading badges"
            hitSlop={8}
            style={({ pressed }) => [
              b.pill,
              { borderColor: p.primary },
              pressed && { opacity: 0.7 },
            ]}
          >
            <SairaText style={[b.pillText, { color: p.primary }]}>
              Retry
            </SairaText>
          </Pressable>
        </SettingsGroup>
      </>
    );
  }

  if (!data) return null;

  // ---- Hidden / empty ----
  if (awards.length === 0) {
    const hidden = data.visibility === "hidden";
    return (
      <>
        <ContactSectionTitle title="Badges & achievements" />
        <SettingsGroup style={[b.stateCard]}>
          <BadgeIconCircle
            icon={hidden ? "eye-off-outline" : "ribbon-outline"}
            color={p.muted}
          />
          <View style={{ flex: 1 }}>
            <SairaText style={[b.stateTitle, { color: p.text }]}>
              {hidden ? "Badges are private" : "No badges yet"}
            </SairaText>
            <SairaText style={[b.stateText, { color: p.muted }]}>
              {hidden
                ? "This user's badges aren't visible to you."
                : "Achievements they earn will show up here."}
            </SairaText>
          </View>
        </SettingsGroup>
      </>
    );
  }

  // ---- Preview carousel ----
  const total = awards.length;
  const preview = awards.slice(0, BADGE_PREVIEW_LIMIT);
  const remaining = total - preview.length;
  const hasFeatured = preview.some((a) => a.__featured);

  return (
    <>
      <ContactSectionTitle title="Badges & achievements" />
      <SettingsGroup style={b.card}>
        {/* Header */}
        <View style={b.header}>
          <BadgeIconCircle icon="ribbon" color={p.primary} />
          <View style={{ flex: 1 }}>
            <SairaText style={[b.headerTitle, { color: p.text }]}>
              {total} {total === 1 ? "badge" : "badges"} earned
            </SairaText>
            <SairaText
              style={[b.headerSub, { color: p.muted }]}
              numberOfLines={1}
            >
              {hasFeatured
                ? "Featured badge shown first"
                : "Latest achievements"}
            </SairaText>
          </View>
          <Pressable
            onPress={onViewAll}
            accessibilityRole="button"
            accessibilityLabel="View all badges"
            hitSlop={8}
            style={({ pressed }) => [
              b.pill,
              { borderColor: p.primary },
              pressed && { opacity: 0.7 },
            ]}
          >
            <SairaText style={[b.pillText, { color: p.primary }]}>
              View all
            </SairaText>
            <Ionicons name="chevron-forward" size={13} color={p.primary} />
          </Pressable>
        </View>

        {/* Carousel */}
        <ScrollView
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={BADGE_CARD_WIDTH + BADGE_CARD_GAP}
          snapToAlignment="start"
          contentContainerStyle={b.carousel}
          accessibilityLabel="Badge previews"
        >
          {preview.map((award) => {
            const badge = award.badge ?? award;
            const id = String(badge.slug || badge._id || award.badgeId || "");
            if (!id) return null;
            const earnedDate =
              award.unlockedAt && Number.isFinite(Date.parse(award.unlockedAt))
                ? new Date(award.unlockedAt).toLocaleDateString()
                : null;
            return (
              <BadgeCollectionCard
                key={String(award._id || id)}
                badge={badge}
                owned
                width={BADGE_CARD_WIDTH}
                compact
                earnedDate={earnedDate}
                featured={Boolean(award.__featured)}
                onPress={() => onOpenBadge(id)}
              />
            );
          })}

          {remaining > 0 && (
            <Pressable
              onPress={onViewAll}
              accessibilityRole="button"
              accessibilityLabel={`View ${remaining} more badges`}
              style={({ pressed }) => [
                b.moreTile,
                pressed && { opacity: 0.75 },
              ]}
            >
              <View style={b.moreCircle}>
                <SairaText style={[b.moreCount, { color: p.primary }]}>
                  +{remaining}
                </SairaText>
              </View>
              <SairaText style={[b.moreLabel, { color: p.text2 }]}>
                See all
              </SairaText>
            </Pressable>
          )}
        </ScrollView>
      </SettingsGroup>
    </>
  );
}

export default function ContactProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const settingsStyles = useSettingsStyles();
  const toast = useToast();
  const { onScroll } = useScrolled();
  const { isLocked, isConfigured } = useAppLock();
  const { activeUserId } = useContactsStore();
  const privacyState = usePrivacyStore();

  const { userId: rawUserId } = useLocalSearchParams<{ userId: string }>();
  const userId = (
    Array.isArray(rawUserId) ? rawUserId[0] : (rawUserId ?? "")
  ).trim();

  const {
    contact,
    profile,
    mutualContacts,
    relationship,
    requestId,
    incomingRequest,
    isOnline,
    loading,
    error,
    offline,
    refresh,
  } = useContact(userId);

  const { addContact, isAdding } = useAddContact();
  const { removeContact, isRemoving } = useRemoveContact();
  const { sendRequest, isSending } = useSendRequest();
  const { acceptRequest, isAccepting } = useAcceptRequest();
  const { rejectRequest, isRejecting } = useRejectRequest();
  const { cancelRequest, isCancelling } = useCancelRequest();

  const [nicknameTarget, setNicknameTarget] =
    useState<EditNicknameTarget | null>(null);
  const [confirm, setConfirm] = useState<ConfirmModal>(null);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const badgeState = useBadgesStore();
  const { loadingUserStories, storiesDisabled } = useStoriesStore();

  useFocusEffect(
    useCallback(() => {
      if (userId) void badgesStore.loadUser(userId, true).catch(() => {});
      if (userId) void privacyStore.fetchMyRelations();
    }, [userId]),
  );

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/chats" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler?.addEventListener?.(
        "hardwareBackPress",
        handleBack,
      );
      return () => sub?.remove?.();
    }, [handleBack]),
  );

  const isSelf = Boolean(activeUserId && userId && activeUserId === userId);
  const isFavorite = privacyState.favoriteUserIds.includes(userId);
  const isSavingFavorite = privacyState.savingFavoriteIds.includes(userId);
  // The public profile is the authoritative, viewer-filtered source for
  // private fields and their restriction flags. Keep contact-only fields
  // (such as nickname) while preferring the profile response when present.
  const person = contact || profile
    ? { ...contact, ...profile }
    : null;
  const publicBadgeData = badgeState.users[userId];
  const loadingBadges = badgeState.loadingUsers[userId];
  const badgesError = badgeState.userErrors[userId];
  const fullName = person?.fullName || "Unknown User";
  const nickname = contact?.nickname ?? null;
  const displayName = getContactDisplayName(person, nickname);
  const username = person?.username || "";
  const avatarUrl = !person?.isPhotoRestricted
    ? (person?.avatar?.url ?? null)
    : null;
  const bio = !person?.isAboutRestricted ? person?.bio || "" : "";
  const isCustomStatusRestricted =
    relationship === "blocked" || Boolean(person?.isCustomStatusRestricted);
  const customStatus = !isCustomStatusRestricted
    ? String((person as any)?.customStatus || "").trim()
    : "";
  const hasStatusFields =
    profile !== null ||
    person?.isCustomStatusRestricted !== undefined ||
    (person as any)?.customStatus !== undefined;
  const tint = getAvatarTint(userId || displayName);
  const presenceLabel = formatLastSeenLabel(
    isOnline,
    person?.lastSeen,
    person?.isLastSeenRestricted,
  );

  const relationshipMeta = useMemo(() => {
    if (isSelf) return { label: "You", color: p.text2 };
    switch (relationship) {
      case "connected":
        return { label: "In contacts", color: p.online };
      case "request_sent":
        return { label: "Request sent", color: p.primary };
      case "incoming_request":
        return { label: "Wants to connect", color: p.primary };
      case "blocked":
        return { label: "Blocked", color: p.danger };
      default:
        return { label: "Not in contacts", color: p.muted };
    }
  }, [isSelf, relationship, p]);

  const busy =
    isAdding(userId) ||
    isRemoving(userId) ||
    isSending(userId) ||
    (requestId
      ? isAccepting(requestId) ||
        isRejecting(requestId) ||
        isCancelling(requestId)
      : false);

  // Only render the actions block when it actually has something to show.
  // (An empty block still added margin/gap and caused the extra vertical space.)
  const hasPrimaryActions =
    !isSelf &&
    ((relationship === "incoming_request" && !!requestId) ||
      (relationship === "request_sent" && !!requestId) ||
      relationship === "blocked" ||
      relationship === "none");

  const handleSendRequest = async () => {
    if (!userId || busy) return;
    try {
      const res = await sendRequest(userId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      toast.success(
        res.status === "accepted"
          ? `${fullName} added to your contacts.`
          : `Contact request sent to ${fullName}.`,
      );
    } catch (err: any) {
      toast.error(err?.message || "Could not send contact request.");
    }
  };

  const handleDirectAdd = async () => {
    if (!userId || busy) return;
    try {
      await addContact(userId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      toast.success(`${fullName} added to contacts.`);
    } catch (err: any) {
      toast.error(err?.message || "Could not add contact.");
    }
  };

  const handleAccept = async () => {
    if (!requestId || busy) return;
    try {
      await acceptRequest(requestId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      toast.success(`${fullName} added to your contacts.`);
    } catch (err: any) {
      toast.error(err?.message || "Could not accept request.");
    }
  };

  const executeConfirm = async () => {
    if (!confirm || !userId) return;
    const action = confirm;
    setConfirm(null);

    if (action.kind === "remove") {
      try {
        await removeContact(userId);
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
        toast.info(`${displayName} removed from contacts.`);
      } catch (err: any) {
        toast.error(err?.message || "Could not remove contact.");
      }
      return;
    }

    if (action.kind === "reject") {
      try {
        await rejectRequest(action.requestId);
        toast.info("Contact request declined.");
        await refresh();
      } catch (err: any) {
        toast.error(err?.message || "Could not reject request.");
      }
      return;
    }

    if (action.kind === "cancel") {
      try {
        await cancelRequest(action.requestId);
        toast.info("Contact request cancelled.");
        await refresh();
      } catch (err: any) {
        toast.error(err?.message || "Could not cancel request.");
      }
      return;
    }

    if (action.kind === "block") {
      const ok = await privacyStore.blockUser(userId, {
        id: userId,
        fullName,
        username,
        avatar: avatarUrl ?? "",
      });
      if (ok) await refresh();
      return;
    }

    if (action.kind === "unblock") {
      const ok = await privacyStore.unblockUser(userId);
      if (ok) await refresh();
    }
  };

  const openWebsite = async (website: string) => {
    const target = website.trim();
    if (!target) return;
    const url = /^https?:\/\//i.test(target) ? target : `https://${target}`;
    try {
      await Linking.openURL(url);
    } catch {
      toast.error("Could not open this website.");
    }
  };

  const handleViewStories = async () => {
    if (!userId || loadingUserStories) return;
    const opened = await storiesStore.openUserStories(userId, {
      fullName: displayName,
      username,
      avatar: avatarUrl,
    });
    if (!opened) toast.info(`${displayName} has no active stories`);
  };

  const openNicknameSheet = () =>
    setNicknameTarget({
      userId,
      fullName,
      username,
      avatarUrl,
      currentNickname: nickname,
      tint,
    });

  const toggleFavorite = () => {
    if (isSavingFavorite) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    void privacyStore.setUserFavorite(userId, !isFavorite);
  };

  if (isLocked && isConfigured) {
    return (
      <Screen>
        <ScreenHeader
          icon="person-outline"
          title="Contact info"
          subtitle="Profile and contact details"
          onBack={handleBack}
        />
        <View style={s.centerWrap}>
          <EmptyState
            icon="lock-closed-outline"
            title="Contact Hidden"
            subtitle="Unlock Chatty to view contact details."
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader
        icon="person-outline"
        title="Contact info"
        subtitle="Profile and contact details"
        onBack={handleBack}
        right={
          <HeaderPill
            icon="refresh-outline"
            label="Refresh"
            onPress={() => void refresh()}
            accessibilityLabel="Refresh profile"
          />
        }
      />

      {loading && !person ? (
        <View style={s.centerWrap}>
          <ActivityIndicator size="large" color={p.primary} />
        </View>
      ) : !person && error ? (
        <View style={s.centerWrap}>
          <EmptyState
            icon="person-outline"
            title="Could not load profile"
            subtitle={error}
            action={
              <ActionButton
                label="Retry"
                icon="refresh-outline"
                onPress={() => void refresh()}
              />
            }
          />
        </View>
      ) : (
        <ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            settingsStyles.content,
            { paddingBottom: Math.max(insets.bottom, 20) + 32 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={() => void refresh()}
              tintColor={p.primary}
              colors={[p.primary]}
            />
          }
        >
          {offline && (
            <Banner tone="warn" text="Offline — showing cached profile" />
          )}

          {/* Hero: centered avatar + name (app style) */}
          <SettingsGroup style={s.fullWidthCard}>
            <View style={s.hero}>
              <View style={s.heroAvatarRing}>
                <Avatar
                  name={displayName}
                  uri={avatarUrl}
                  tint={tint}
                  size={104}
                  online={isOnline}
                />
              </View>
              <SairaText style={s.heroName} numberOfLines={2}>
                {displayName}
              </SairaText>
              {!!username && (
                <SairaText style={s.heroUsername} numberOfLines={1}>
                  @{username}
                </SairaText>
              )}
              {nickname && nickname !== fullName && (
                <SairaText style={s.heroRealName} numberOfLines={1}>
                  Real name · {fullName}
                </SairaText>
              )}
              <View style={s.heroChipsRow}>
                <View
                  style={[
                    s.chip,
                    { backgroundColor: p.surface, borderColor: p.line },
                  ]}
                >
                  <View
                    style={[
                      s.chipDot,
                      { backgroundColor: relationshipMeta.color },
                    ]}
                  />
                  <SairaText
                    style={[s.chipText, { color: relationshipMeta.color }]}
                    numberOfLines={1}
                  >
                    {relationshipMeta.label}
                  </SairaText>
                </View>
                {!!presenceLabel && (
                  <View
                    style={[
                      s.chip,
                      { backgroundColor: p.surface, borderColor: p.line },
                    ]}
                  >
                    <Ionicons
                      name={isOnline ? "radio-button-on" : "time-outline"}
                      size={12}
                      color={isOnline ? p.online : p.muted}
                    />
                    <SairaText
                      style={[
                        s.chipText,
                        { color: isOnline ? p.online : p.muted },
                      ]}
                      numberOfLines={1}
                    >
                      {presenceLabel}
                    </SairaText>
                  </View>
                )}
              </View>
            </View>
          </SettingsGroup>

          {/* Quick actions: circle-width items spread edge-to-edge */}
          {!isSelf && relationship !== "blocked" && (
            <>
              <View style={s.gapSm} />
              <SettingsGroup style={s.fullWidthCard}>
                <View style={s.quickRow}>
                  <QuickAction
                    icon="chatbubble-ellipses"
                    label="Message"
                    accessibilityLabel={`Message ${displayName}`}
                    onPress={() =>
                      router.push(
                        `/chat/${encodeURIComponent(userId)}` as never,
                      )
                    }
                  />
                  <QuickAction
                    icon={isFavorite ? "heart" : "heart-outline"}
                    label="Favorite"
                    accessibilityLabel={
                      isFavorite ? "Remove from favorites" : "Add to favorites"
                    }
                    active={isFavorite}
                    loading={isSavingFavorite}
                    onPress={toggleFavorite}
                  />
                  {!storiesDisabled && (
                    <QuickAction
                      icon="aperture-outline"
                      label="Stories"
                      accessibilityLabel={`View stories from ${displayName}`}
                      loading={loadingUserStories}
                      onPress={() => void handleViewStories()}
                    />
                  )}
                  <QuickAction
                    icon="ellipsis-horizontal"
                    label="More"
                    accessibilityLabel="More contact actions"
                    onPress={() => setMoreActionsOpen(true)}
                  />
                </View>
              </SettingsGroup>
            </>
          )}

          {/* Relationship-specific primary actions (rendered only when needed) */}
          {hasPrimaryActions && (
            <View style={s.actionsSection}>
              {relationship === "incoming_request" && requestId && (
                <SettingsGroup style={s.cardContent}>
                  <SairaText style={s.reqBannerTitle}>
                    {fullName} sent you a contact request
                  </SairaText>
                  {!!incomingRequest?.note && (
                    <SairaText style={s.reqNote}>
                      “{incomingRequest.note}”
                    </SairaText>
                  )}
                  <View style={s.actionRow}>
                    <ActionButton
                      label="Reject"
                      variant="danger"
                      flex={1}
                      onPress={() => setConfirm({ kind: "reject", requestId })}
                      disabled={busy}
                    />
                    <ActionButton
                      label="Accept"
                      flex={1}
                      loading={isAccepting(requestId)}
                      onPress={() => void handleAccept()}
                      disabled={busy}
                    />
                  </View>
                </SettingsGroup>
              )}

              {relationship === "request_sent" && requestId && (
                <View style={s.actionRow}>
                  <ActionButton
                    label="Request sent"
                    icon="time-outline"
                    variant="ghost"
                    flex={1}
                    disabled
                    onPress={() => {}}
                  />
                  <ActionButton
                    label="Cancel"
                    icon="close-outline"
                    variant="danger"
                    flex={1}
                    onPress={() => setConfirm({ kind: "cancel", requestId })}
                    disabled={busy}
                  />
                </View>
              )}

              {relationship === "blocked" && (
                <ActionButton
                  label="Unblock user"
                  accessibilityLabel={`Unblock ${fullName}`}
                  icon="checkmark-circle-outline"
                  variant="ghost"
                  onPress={() => setConfirm({ kind: "unblock" })}
                />
              )}

              {relationship === "none" && (
                <View style={s.actionRow}>
                  <ActionButton
                    label="Send request"
                    accessibilityLabel={`Send contact request to ${fullName}`}
                    icon="paper-plane-outline"
                    flex={1}
                    loading={isSending(userId)}
                    onPress={() => void handleSendRequest()}
                    disabled={busy}
                  />
                  <ActionButton
                    label="Add contact"
                    accessibilityLabel={`Add ${fullName} to contacts`}
                    icon="person-add-outline"
                    variant="ghost"
                    flex={1}
                    loading={isAdding(userId)}
                    onPress={() => void handleDirectAdd()}
                    disabled={busy}
                  />
                </View>
              )}
            </View>
          )}

          {/* Gift collection */}
          {relationship !== "blocked" && (
            <>
              <Gap />
              <SettingsGroup>
                <NavRow
                  icon="gift-outline"
                  label="Gift collection"
                  sub="View public gifts received"
                  last
                  onPress={() =>
                    router.push(
                      `/gift-collection/${encodeURIComponent(userId)}` as never,
                    )
                  }
                />
              </SettingsGroup>
            </>
          )}

          {/* About / Bio */}
          {(bio || person?.isAboutRestricted) && (
            <>
              <ContactSectionTitle title="About" />
              <SettingsGroup style={s.aboutCard}>
                <SairaText
                  style={s.aboutText}
                  numberOfLines={aboutExpanded ? undefined : 4}
                >
                  {person?.isAboutRestricted
                    ? "Hidden by user’s privacy settings."
                    : bio}
                </SairaText>
                {bio.length > 150 && !person?.isAboutRestricted && (
                  <Pressable
                    onPress={() => setAboutExpanded((value) => !value)}
                    accessibilityRole="button"
                    accessibilityLabel={
                      aboutExpanded ? "Show less about" : "Read more about"
                    }
                    hitSlop={8}
                    style={s.aboutMoreButton}
                  >
                    <SairaText style={s.aboutMoreText}>
                      {aboutExpanded ? "Read less" : "Read more"}
                    </SairaText>
                  </Pressable>
                )}
              </SettingsGroup>
            </>
          )}

          {/* Custom Status (controlled by Status Updates privacy) */}
          <ContactSectionTitle title="Status" />
          <SettingsGroup>
            <Setting
              icon="sparkles-outline"
              label={
                isCustomStatusRestricted
                  ? "Status information is unavailable."
                  : loading && !hasStatusFields
                    ? "Loading status…"
                    : error && !hasStatusFields
                      ? "Could not load status."
                      : customStatus || "No custom status available."
              }
              last
            />
          </SettingsGroup>

          {/* Profile Info */}
          {(profile?.location || profile?.website) && (
            <>
              <ContactSectionTitle title="Details" />
              <SettingsGroup>
                {!!profile.location && (
                  <Setting
                    icon="location-outline"
                    label={profile.location}
                    last={!profile.website}
                  />
                )}
                {!!profile.website && (
                  <Setting
                    icon="link-outline"
                    label="Website"
                    sub={profile.website}
                    right={
                      <Ionicons name="open-outline" size={16} color={p.muted} />
                    }
                    last
                    onPress={() => void openWebsite(profile.website!)}
                    accessibilityLabel={`Open website ${profile.website}`}
                  />
                )}
              </SettingsGroup>
            </>
          )}

          {/* Badges & achievements */}
          {relationship !== "blocked" && (
            <BadgesSection
              userId={userId}
              loading={Boolean(loadingBadges)}
              error={badgesError}
              data={publicBadgeData}
              onRetry={() =>
                void badgesStore.loadUser(userId, true).catch(() => {})
              }
              onOpenBadge={(badgeId) =>
                router.push({
                  pathname: "/badge/[badgeId]",
                  params: { badgeId, userId },
                })
              }
              onViewAll={() =>
                router.push({
                  pathname: "/badges/user/[userId]",
                  params: { userId },
                })
              }
            />
          )}

          {/* Mutual contacts */}
          {relationship !== "blocked" &&
            (!loading || mutualContacts.length > 0) && (
              <>
                <ContactSectionTitle
                  title="Mutual Contacts"
                  count={mutualContacts.length}
                />
                {mutualContacts.length > 0 ? (
                  <SettingsGroup style={s.cardContent}>
                    {mutualContacts.map((m, idx) => (
                      <React.Fragment key={m.id}>
                        {idx > 0 && <View style={s.divider} />}
                        <Pressable
                          onPress={() =>
                            router.push(
                              `/contact/${encodeURIComponent(m.id)}` as never,
                            )
                          }
                          accessibilityRole="button"
                          accessibilityLabel={`View mutual contact ${m.fullName}`}
                          style={({ pressed }) => [
                            s.mutualRow,
                            pressed && { opacity: 0.75 },
                          ]}
                        >
                          <Avatar
                            name={m.fullName}
                            uri={!m.isPhotoRestricted ? m.avatar?.url : null}
                            tint={getAvatarTint(m.id)}
                            size={40}
                          />
                          <View style={{ flex: 1 }}>
                            <SairaText style={s.mutualName} numberOfLines={1}>
                              {m.fullName}
                            </SairaText>
                            {!!m.username && (
                              <SairaText
                                style={s.mutualHandle}
                                numberOfLines={1}
                              >
                                @{m.username}
                              </SairaText>
                            )}
                          </View>
                          <Ionicons
                            name="chevron-forward"
                            size={16}
                            color={p.muted}
                          />
                        </Pressable>
                      </React.Fragment>
                    ))}
                  </SettingsGroup>
                ) : (
                  <SettingsGroup style={[s.cardContent, s.mutualEmpty]}>
                    <Ionicons name="people-outline" size={20} color={p.muted} />
                    <SairaText style={s.mutualHandle}>
                      No mutual contacts yet.
                    </SairaText>
                  </SettingsGroup>
                )}
              </>
            )}

          {/* Privacy */}
          {!isSelf && relationship !== "blocked" && (
            <>
              <ContactSectionTitle title="Privacy" />
              <SettingsGroup>
                {relationship === "connected" && (
                  <Setting
                    label="Remove contact"
                    sub={
                      isRemoving(userId)
                        ? "Removing contact…"
                        : "Remove this person from your contacts"
                    }
                    icon="person-remove-outline"
                    danger
                    disabled={busy}
                    right={
                      isRemoving(userId) ? (
                        <ActivityIndicator size="small" color={p.danger} />
                      ) : undefined
                    }
                    onPress={() => setConfirm({ kind: "remove" })}
                  />
                )}
                <NavRow
                  label={`Block ${fullName}`}
                  sub="Prevent messages and contact requests"
                  icon="ban-outline"
                  danger
                  last
                  onPress={() => setConfirm({ kind: "block" })}
                />
              </SettingsGroup>
            </>
          )}
        </ScrollView>
      )}

      <EditNicknameSheet
        visible={Boolean(nicknameTarget)}
        target={nicknameTarget}
        onClose={() => setNicknameTarget(null)}
        onSuccess={() => void refresh()}
      />

      <BottomSheet
        visible={moreActionsOpen}
        onClose={() => setMoreActionsOpen(false)}
      >
        <SairaText style={s.moreActionsTitle}>Contact actions</SairaText>
        <SettingsGroup>
          {relationship === "connected" && (
            <NavRow
              icon="create-outline"
              label="Edit nickname"
              sub={
                nickname
                  ? `Current: ${nickname}`
                  : "Set a custom name for this contact"
              }
              onPress={() => {
                setMoreActionsOpen(false);
                openNicknameSheet();
              }}
            />
          )}
          <NavRow
            icon="ban-outline"
            label={`Block ${fullName}`}
            sub="Prevent messages and contact requests"
            danger
            last
            onPress={() => {
              setMoreActionsOpen(false);
              setConfirm({ kind: "block" });
            }}
          />
        </SettingsGroup>
      </BottomSheet>

      <AppAlert
        visible={Boolean(confirm)}
        type={confirm?.kind === "unblock" ? "info" : "warning"}
        title={
          confirm?.kind === "remove"
            ? "Remove contact?"
            : confirm?.kind === "reject"
              ? "Reject request?"
              : confirm?.kind === "cancel"
                ? "Cancel request?"
                : confirm?.kind === "block"
                  ? `Block ${fullName}?`
                  : `Unblock ${fullName}?`
        }
        message={
          confirm?.kind === "remove"
            ? `${displayName} will be removed from your contacts list.`
            : confirm?.kind === "reject"
              ? `Decline the contact request from ${fullName}?`
              : confirm?.kind === "cancel"
                ? `Withdraw your pending contact request to ${fullName}?`
                : confirm?.kind === "block"
                  ? "Blocked users cannot send you messages or contact requests."
                  : "They will be able to contact you again."
        }
        onClose={() => setConfirm(null)}
        buttons={[
          { text: "Cancel", variant: "secondary" },
          {
            text:
              confirm?.kind === "remove"
                ? "Remove"
                : confirm?.kind === "reject"
                  ? "Reject"
                  : confirm?.kind === "cancel"
                    ? "Cancel Request"
                    : confirm?.kind === "block"
                      ? "Block"
                      : "Unblock",
            variant: "primary",
            onPress: () => void executeConfirm(),
          },
        ]}
      />

      <StoryViewerModal />
    </Screen>
  );
}

const makeBadgeStyles = (p: UiPalette) =>
  StyleSheet.create({
    card: {
      paddingVertical: 14,
      gap: 14,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    headerTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      lineHeight: 19,
      includeFontPadding: false,
    },
    headerSub: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      includeFontPadding: false,
    },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 2,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: StyleSheet.hairlineWidth,
    },
    pillText: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      lineHeight: 16,
      includeFontPadding: false,
    },
    carousel: {
      gap: BADGE_CARD_GAP,
      paddingRight: 4,
    },
    moreTile: {
      width: 96,
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderRadius: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderStyle: "dashed",
      borderColor: p.line,
      backgroundColor: p.surface,
      paddingVertical: 16,
    },
    moreCircle: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: p.line,
    },
    moreCount: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      includeFontPadding: false,
    },
    moreLabel: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      includeFontPadding: false,
    },
    stateCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 14,
      minHeight: 64,
    },
    stateTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      lineHeight: 18,
      includeFontPadding: false,
    },
    stateText: {
      flex: 1,
      fontFamily: secondaryFonts.regular,
      fontSize: 12.5,
      lineHeight: 17,
      includeFontPadding: false,
    },
  });

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    centerWrap: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
    },
    fullWidthCard: {
      alignSelf: "stretch",
      width: "100%",
      marginHorizontal: 0,
    },
    gapSm: { height: 10 },

    // Hero
    hero: {
      alignItems: "center",
      alignSelf: "stretch",
      paddingTop: 18,
      paddingBottom: 16,
      gap: 4,
    },
    heroAvatarRing: {
      padding: 4,
      borderRadius: 999,
      borderWidth: 2,
      borderColor: p.primary,
      marginBottom: 10,
    },
    heroName: {
      fontFamily: fonts.semiBold,
      fontSize: 22,
      lineHeight: 28,
      color: p.text,
      textAlign: "center",
      alignSelf: "stretch",
      includeFontPadding: false,
    },
    heroUsername: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13.5,
      lineHeight: 18,
      color: p.muted,
      textAlign: "center",
      alignSelf: "stretch",
      includeFontPadding: false,
    },
    heroRealName: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12,
      color: p.muted,
      textAlign: "center",
      alignSelf: "stretch",
      includeFontPadding: false,
    },
    heroChipsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      alignItems: "center",
      gap: 8,
      marginTop: 10,
    },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      borderWidth: StyleSheet.hairlineWidth,
    },
    chipDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    chipText: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      lineHeight: 16,
      includeFontPadding: false,
    },

    quickRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      alignSelf: "stretch",
      paddingVertical: 12,
    },

    actionsSection: {
      gap: 8,
      marginTop: 12,
    },
    actionRow: {
      flexDirection: "row",
      gap: 10,
    },
    cardContent: {
      paddingVertical: 14,
      gap: 10,
    },
    aboutCard: { paddingVertical: 14, gap: 8 },
    aboutText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13.5,
      lineHeight: 20,
      color: p.text2,
      includeFontPadding: false,
    },
    aboutMoreButton: {
      alignSelf: "flex-start",
      minHeight: 32,
      justifyContent: "center",
    },
    aboutMoreText: {
      color: p.primary,
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
    },
    moreActionsTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      color: p.text,
      marginHorizontal: 12,
      marginBottom: 12,
    },
    reqBannerTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      lineHeight: 19,
      color: p.text,
      includeFontPadding: false,
    },
    reqNote: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      lineHeight: 16,
      color: p.text2,
      includeFontPadding: false,
    },
    mutualRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      minHeight: 48,
    },
    mutualName: {
      fontFamily: fonts.medium,
      fontSize: 14,
      color: p.text,
      includeFontPadding: false,
    },
    mutualHandle: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      color: p.muted,
      includeFontPadding: false,
    },
    mutualEmpty: {
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      minHeight: 56,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: p.line,
    },
  });

const quickStyles = StyleSheet.create({
  item: {
    width: 52,
    alignItems: "center",
    gap: 6,
  },
  circle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: {
    alignSelf: "stretch",
    marginHorizontal: -12,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: "center",
    includeFontPadding: false,
  },
});
