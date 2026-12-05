import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { alpha } from "../../theme/theme";
import {
  Avatar,
  EmptyState,
  HeaderButton,
  Screen,
  SectionHeader,
  Text,
  UiPalette,
  fonts,
  radius,
  space,
  usePalette,
  useScrolled,
  secondaryFonts,
} from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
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
import { BadgeArtwork } from "../../components/badges/BadgeArtwork";
import { badgesStore, useBadgesStore } from "../../lib/badges/badgesStore";

type ConfirmModal =
  | null
  | { kind: "remove" }
  | { kind: "reject"; requestId: string }
  | { kind: "cancel"; requestId: string }
  | { kind: "block" }
  | { kind: "unblock" };

export default function ContactProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const p = usePalette();
  const s = useMemo(() => makeStyles(p), [p]);
  const toast = useToast();
  const { scrolled, onScroll } = useScrolled();
  const { isLocked, isConfigured } = useAppLock();
  const { activeUserId } = useContactsStore();
  const privacyState = usePrivacyStore();

  const { userId: rawUserId } = useLocalSearchParams<{ userId: string }>();
  const userId = (Array.isArray(rawUserId) ? rawUserId[0] : rawUserId ?? "").trim();

  const {
    contact,
    profile,
    mutualContacts,
    isContact,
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

  const [nicknameTarget, setNicknameTarget] = useState<EditNicknameTarget | null>(null);
  const [confirm, setConfirm] = useState<ConfirmModal>(null);
  const badgeState = useBadgesStore();
  const { loadingUserStories, storiesDisabled } = useStoriesStore();

  useFocusEffect(useCallback(() => {
    if (userId) void badgesStore.loadUser(userId, true).catch(() => {});
    if (userId) void privacyStore.fetchMyRelations();
  }, [userId]));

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
      const sub = BackHandler?.addEventListener?.("hardwareBackPress", handleBack);
      return () => sub?.remove?.();
    }, [handleBack]),
  );

  const isSelf = Boolean(activeUserId && userId && activeUserId === userId);
  const isFavorite = privacyState.favoriteUserIds.includes(userId);
  const isSavingFavorite = privacyState.savingFavoriteIds.includes(userId);
  const person = contact ?? profile;
  const publicBadgeData = badgeState.users[userId];
  const loadingBadges = badgeState.loadingUsers[userId];
  const badgesError = badgeState.userErrors[userId];
  const fullName = person?.fullName || "Unknown User";
  const nickname = contact?.nickname ?? null;
  const displayName = getContactDisplayName(person, nickname);
  const username = person?.username || "";
  const avatarUrl = !person?.isPhotoRestricted ? person?.avatar?.url ?? null : null;
  const bio = !person?.isAboutRestricted ? person?.bio || "" : "";
  const tint = getAvatarTint(userId || displayName);
  const presenceLabel = formatLastSeenLabel(
    isOnline,
    person?.lastSeen,
    person?.isLastSeenRestricted,
  );

  const relationshipMeta = useMemo(() => {
    if (isSelf) return { label: "You", bg: p.surface, color: p.text2 };
    switch (relationship) {
      case "connected":
        return { label: "In contacts", bg: alpha("#16A34A", 0.14), color: "#16A34A" };
      case "request_sent":
        return { label: "Request sent", bg: alpha(p.primary, 0.14), color: p.primary };
      case "incoming_request":
        return { label: "Wants to connect", bg: alpha("#F59E0B", 0.16), color: "#D97706" };
      case "blocked":
        return { label: "Blocked", bg: p.dangerBg, color: p.danger };
      default:
        return { label: "Not in contacts", bg: p.surface, color: p.muted };
    }
  }, [isSelf, relationship, p]);

  const busy =
    isAdding(userId) ||
    isRemoving(userId) ||
    isSending(userId) ||
    (requestId ? isAccepting(requestId) || isRejecting(requestId) || isCancelling(requestId) : false);

  const handleSendRequest = async () => {
    if (!userId || busy) return;
    try {
      const res = await sendRequest(userId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      toast.success(`${fullName} added to contacts.`);
    } catch (err: any) {
      toast.error(err?.message || "Could not add contact.");
    }
  };

  const handleAccept = async () => {
    if (!requestId || busy) return;
    try {
      await acceptRequest(requestId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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

  if (isLocked && isConfigured) {
    return (
      <Screen>
        <View style={s.header}>
          <HeaderButton icon="chevron-back" label="Go back" onPress={handleBack} />
          <SairaText style={s.headerTitle}>Contact info</SairaText>
          <View style={s.headerSpacer} />
        </View>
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
      <View style={[s.header, scrolled && s.headerScrolled]}>
        <HeaderButton icon="chevron-back" label="Go back" onPress={handleBack} />
        <SairaText style={s.headerTitle} numberOfLines={1}>
          Contact info
        </SairaText>
        <HeaderButton
          icon="refresh-outline"
          label="Refresh profile"
          onPress={() => void refresh()}
        />
      </View>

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
              <Pressable
                onPress={() => void refresh()}
                accessibilityRole="button"
                accessibilityLabel="Retry loading profile"
                style={s.retryBtn}
              >
                <SairaText style={s.retryBtnText}>Retry</SairaText>
              </Pressable>
            }
          />
        </View>
      ) : (
        <ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            s.scrollContent,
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
            <View style={[s.offlineBanner, { backgroundColor: alpha("#F59E0B", 0.14) }]}>
              <Ionicons name="cloud-offline-outline" size={16} color="#D97706" />
              <SairaText style={s.offlineText}>Offline — showing cached profile</SairaText>
            </View>
          )}

          {/* Hero */}
          <View style={s.hero}>
            <View style={[s.banner, { backgroundColor: tint[0] }]} />
            <View style={[s.avatarRing, { borderColor: p.bg }]}>
              <Avatar
                name={displayName}
                uri={avatarUrl}
                tint={tint}
                size={92}
                online={isOnline}
              />
            </View>

            <SairaText style={s.name}>{displayName}</SairaText>
            {nickname && nickname !== fullName ? (
              <SairaText style={s.realName}>Real name: {fullName}</SairaText>
            ) : null}
            {!!username && <SairaText style={s.handle}>@{username}</SairaText>}

            <View style={s.pillsRow}>
              <View style={[s.pill, { backgroundColor: relationshipMeta.bg }]}>
                <SairaText style={[s.pillText, { color: relationshipMeta.color }]}>
                  {relationshipMeta.label}
                </SairaText>
              </View>
              {!!presenceLabel && (
                <View
                  style={[
                    s.pill,
                    {
                      backgroundColor: isOnline
                        ? alpha("#16A34A", 0.14)
                        : p.surface,
                    },
                  ]}
                >
                  {isOnline && <View style={s.onlineDotSmall} />}
                  <SairaText
                    style={[
                      s.pillText,
                      { color: isOnline ? "#16A34A" : p.text2 },
                    ]}
                  >
                    {presenceLabel}
                  </SairaText>
                </View>
              )}
            </View>
          </View>

          {/* Relationship Actions */}
          {!isSelf && (
            <View style={s.actionsSection}>
              {relationship === "connected" && (
                <>
                  <View style={s.actionRow}>
                    <Pressable
                      onPress={() =>
                        router.push(`/chat/${encodeURIComponent(userId)}` as never)
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`Message ${displayName}`}
                      style={({ pressed }) => [
                        s.primaryBtn,
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <Ionicons
                        name="chatbubble-ellipses"
                        size={18}
                        color={p.onPrimary}
                      />
                      <SairaText style={s.primaryBtnText}>Message</SairaText>
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        setNicknameTarget({
                          userId,
                          fullName,
                          username,
                          avatarUrl,
                          currentNickname: nickname,
                          tint,
                        })
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Edit nickname"
                      style={({ pressed }) => [
                        s.secondaryBtn,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Ionicons name="create-outline" size={18} color={p.text} />
                      <SairaText style={s.secondaryBtnText}>Edit nickname</SairaText>
                    </Pressable>
                  </View>

                  <Pressable
                    onPress={() => setConfirm({ kind: "remove" })}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${displayName} from contacts`}
                    style={({ pressed }) => [
                      s.dangerOutlineBtn,
                      busy && s.disabledBtn,
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    {isRemoving(userId) ? (
                      <ActivityIndicator size="small" color={p.danger} />
                    ) : (
                      <>
                        <Ionicons name="person-remove-outline" size={17} color={p.danger} />
                        <SairaText style={s.dangerBtnText}>Remove contact</SairaText>
                      </>
                    )}
                  </Pressable>
                </>
              )}

              {relationship === "incoming_request" && requestId && (
                <View style={s.card}>
                  <SairaText style={s.reqBannerTitle}>
                    {fullName} sent you a contact request
                  </SairaText>
                  {!!incomingRequest?.note && (
                    <SairaText style={s.reqNote}>“{incomingRequest.note}”</SairaText>
                  )}
                  <View style={s.actionRow}>
                    <Pressable
                      onPress={() => setConfirm({ kind: "reject", requestId })}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel="Reject contact request"
                      style={({ pressed }) => [
                        s.dangerOutlineBtn,
                        { flex: 1 },
                        busy && s.disabledBtn,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <SairaText style={s.dangerBtnText}>Reject</SairaText>
                    </Pressable>
                    <Pressable
                      onPress={() => void handleAccept()}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel="Accept contact request"
                      style={({ pressed }) => [
                        s.primaryBtn,
                        busy && s.disabledBtn,
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      {isAccepting(requestId) ? (
                        <ActivityIndicator size="small" color={p.onPrimary} />
                      ) : (
                        <SairaText style={s.primaryBtnText}>Accept</SairaText>
                      )}
                    </Pressable>
                  </View>
                </View>
              )}

              {relationship === "request_sent" && requestId && (
                <View style={s.actionRow}>
                  <View style={[s.secondaryBtn, { opacity: 0.75 }]}>
                    <Ionicons name="time-outline" size={18} color={p.primary} />
                    <SairaText style={[s.secondaryBtnText, { color: p.primary }]}>
                      Request sent
                    </SairaText>
                  </View>
                  <Pressable
                    onPress={() => setConfirm({ kind: "cancel", requestId })}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel contact request"
                    style={({ pressed }) => [
                      s.dangerOutlineBtn,
                      { flex: 1 },
                      busy && s.disabledBtn,
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <SairaText style={s.dangerBtnText}>Cancel</SairaText>
                  </Pressable>
                </View>
              )}

              {relationship === "blocked" && (
                <Pressable
                  onPress={() => setConfirm({ kind: "unblock" })}
                  accessibilityRole="button"
                  accessibilityLabel={`Unblock ${fullName}`}
                  style={({ pressed }) => [
                    s.secondaryBtn,
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Ionicons name="checkmark-circle-outline" size={18} color={p.primary} />
                  <SairaText style={[s.secondaryBtnText, { color: p.primary }]}>
                    Unblock user
                  </SairaText>
                </Pressable>
              )}

              {!isSelf && relationship !== "blocked" && (
                <Pressable
                  onPress={() => void privacyStore.setUserFavorite(userId, !isFavorite)}
                  disabled={isSavingFavorite || !userId}
                  accessibilityRole="button"
                  accessibilityLabel={isFavorite ? `Remove ${fullName} from favorites` : `Add ${fullName} to favorites`}
                  accessibilityState={{ disabled: isSavingFavorite || !userId, selected: isFavorite }}
                  style={({ pressed }) => [
                    s.secondaryBtn,
                    (isSavingFavorite || !userId) && s.disabledBtn,
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  {isSavingFavorite ? (
                    <ActivityIndicator size="small" color={p.primary} />
                  ) : (
                    <Ionicons name={isFavorite ? "heart" : "heart-outline"} size={18} color={isFavorite ? p.danger : p.primary} />
                  )}
                  <SairaText style={[s.secondaryBtnText, { color: p.primary }]}>
                    {isFavorite ? "Remove from favorites" : "Add to favorites"}
                  </SairaText>
                </Pressable>
              )}

              {relationship === "none" && (
                <>
                  <View style={s.actionRow}>
                    <Pressable
                      onPress={() => void handleSendRequest()}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel={`Send contact request to ${fullName}`}
                      style={({ pressed }) => [
                        s.primaryBtn,
                        busy && s.disabledBtn,
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      {isSending(userId) ? (
                        <ActivityIndicator size="small" color={p.onPrimary} />
                      ) : (
                        <>
                          <Ionicons name="paper-plane-outline" size={17} color={p.onPrimary} />
                          <SairaText style={s.primaryBtnText}>Send request</SairaText>
                        </>
                      )}
                    </Pressable>

                    <Pressable
                      onPress={() => void handleDirectAdd()}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${fullName} to contacts`}
                      style={({ pressed }) => [
                        s.secondaryBtn,
                        busy && s.disabledBtn,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      {isAdding(userId) ? (
                        <ActivityIndicator size="small" color={p.text} />
                      ) : (
                        <>
                          <Ionicons name="person-add-outline" size={17} color={p.text} />
                          <SairaText style={s.secondaryBtnText}>Add contact</SairaText>
                        </>
                      )}
                    </Pressable>
                  </View>

                  <Pressable
                    onPress={() =>
                      router.push(`/chat/${encodeURIComponent(userId)}` as never)
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Message ${fullName}`}
                    style={({ pressed }) => [
                      s.secondaryBtn,
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Ionicons name="chatbubble-outline" size={17} color={p.text} />
                    <SairaText style={s.secondaryBtnText}>Message</SairaText>
                  </Pressable>
                </>
              )}

              {relationship !== "blocked" && !storiesDisabled && (
                <Pressable
                  onPress={async () => {
                    if (!userId || loadingUserStories) return;
                    const opened = await storiesStore.openUserStories(userId, {
                      fullName: displayName,
                      username,
                      avatar: avatarUrl,
                    });
                    if (!opened) {
                      toast.info(`${displayName} has no active stories`);
                    }
                  }}
                  disabled={loadingUserStories}
                  accessibilityRole="button"
                  accessibilityLabel={`View stories from ${displayName}`}
                  style={({ pressed }) => [
                    s.secondaryBtn,
                    loadingUserStories && s.disabledBtn,
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  {loadingUserStories ? (
                    <ActivityIndicator size="small" color={p.text} />
                  ) : (
                    <>
                      <Ionicons name="aperture-outline" size={17} color={p.text} />
                      <SairaText style={s.secondaryBtnText}>View Stories</SairaText>
                    </>
                  )}
                </Pressable>
              )}
            </View>
          )}

          {/* About / Bio */}
          {relationship !== "blocked" && (
            <Pressable
              onPress={() => router.push(`/gift-collection/${encodeURIComponent(userId)}` as never)}
              accessibilityRole="button"
              accessibilityLabel={`View ${fullName}'s public gift collection`}
              style={({ pressed }) => [s.card, s.mutualRow, pressed && { opacity: 0.75 }]}
            >
              <Ionicons name="gift-outline" size={20} color={p.primary} />
              <View style={{ flex: 1 }}>
                <SairaText style={s.mutualName}>Gift collection</SairaText>
                <SairaText style={s.mutualHandle}>View public gifts received</SairaText>
              </View>
              <Ionicons name="chevron-forward" size={16} color={p.muted} />
            </Pressable>
          )}

          {(bio || person?.isAboutRestricted) && (
            <>
              <SectionHeader title="About" />
              <View style={s.card}>
                <SairaText style={s.aboutText}>
                  {person?.isAboutRestricted
                    ? "Hidden by user’s privacy settings."
                    : bio}
                </SairaText>
              </View>
            </>
          )}

          {/* Profile Info */}
          {(profile?.location || profile?.website) && (
            <>
              <SectionHeader title="Details" />
              <View style={s.card}>
                {!!profile.location && (
                  <View style={s.infoLine}>
                    <Ionicons name="location-outline" size={16} color={p.muted} />
                    <SairaText style={s.infoText}>{profile.location}</SairaText>
                  </View>
                )}
                {!!profile.website && (
                  <View style={s.infoLine}>
                    <Ionicons name="link-outline" size={16} color={p.muted} />
                    <SairaText style={s.infoText}>{profile.website}</SairaText>
                  </View>
                )}
              </View>
            </>
          )}

          {relationship !== "blocked" && publicBadgeData?.badges?.length ? (
            <>
              <SectionHeader title="Badges & achievements" count={publicBadgeData.badges.length} />
              <View style={[s.card, { padding: 14, gap: 12 }]}>
                {publicBadgeData.featuredBadge ? (
                  <Pressable
                    onPress={() => router.push({ pathname: "/badge/[badgeId]", params: { badgeId: String(publicBadgeData.featuredBadge!.slug || publicBadgeData.featuredBadge!._id), userId } })}
                    style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel={`View featured badge ${publicBadgeData.featuredBadge.name}`}
                  >
                    <BadgeArtwork badge={publicBadgeData.featuredBadge} size={48} />
                    <View style={{ flex: 1 }}>
                      <SairaText style={{ color: p.primary, fontFamily: "Saira_600SemiBold", fontSize: 10, letterSpacing: 0.7 }}>FEATURED BADGE</SairaText>
                      <SairaText style={{ color: p.text, fontFamily: "Saira_600SemiBold" }}>{publicBadgeData.featuredBadge.name}</SairaText>
                      <SairaText style={{ color: p.muted, fontSize: 12 }} numberOfLines={2}>{publicBadgeData.featuredBadge.description}</SairaText>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={p.muted} />
                  </Pressable>
                ) : null}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                  {publicBadgeData.badges.slice(0, 6).map((award) => {
                    const badge = award.badge ?? award;
                    const id = String(badge.slug || badge._id || award.badgeId || "");
                    if (!id) return null;
                    return (
                      <Pressable
                        key={String(award._id || id)}
                        onPress={() => router.push({ pathname: "/badge/[badgeId]", params: { badgeId: id, userId } })}
                        style={{ width: 86, alignItems: "center", gap: 5 }}
                        accessibilityRole="button"
                        accessibilityLabel={`View badge ${badge.name || id}`}
                      >
                        <BadgeArtwork badge={badge} size={46} />
                        <SairaText style={{ color: p.text2, fontSize: 11, textAlign: "center" }} numberOfLines={2}>{badge.name || "Badge"}</SairaText>
                      </Pressable>
                    );
                  })}
                </View>
                <Pressable onPress={() => router.push({ pathname: "/badges/user/[userId]", params: { userId } })} accessibilityRole="button" style={{ minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
                  <SairaText style={{ color: p.primary, fontFamily: "Saira_600SemiBold", fontSize: 12 }}>View all public badges</SairaText>
                  <Ionicons name="chevron-forward" size={15} color={p.primary} />
                </Pressable>
              </View>
            </>
          ) : loadingBadges && relationship !== "blocked" ? (
            <View style={[s.card, { padding: 14, flexDirection: "row", alignItems: "center", gap: 9 }]}><ActivityIndicator size="small" color={p.primary} /><SairaText style={{ color: p.muted }}>Loading badges…</SairaText></View>
          ) : badgesError && relationship !== "blocked" ? (
            <View style={[s.card, { padding: 14, flexDirection: "row", alignItems: "center", gap: 9 }]}><Ionicons name="alert-circle-outline" size={18} color={p.danger} /><SairaText style={{ color: p.text2, flex: 1 }}>{badgesError}</SairaText><Pressable onPress={() => void badgesStore.loadUser(userId, true).catch(() => {})}><SairaText style={{ color: p.primary, fontFamily: "Saira_600SemiBold" }}>Retry</SairaText></Pressable></View>
          ) : null}

          {/* Mutual contacts */}
          {mutualContacts.length > 0 && (
            <>
              <SectionHeader title="Mutual Contacts" count={mutualContacts.length} />
              <View style={s.card}>
                {mutualContacts.map((m, idx) => (
                  <React.Fragment key={m.id}>
                    {idx > 0 && <View style={s.divider} />}
                    <Pressable
                      onPress={() =>
                        router.push(`/contact/${encodeURIComponent(m.id)}` as never)
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`View mutual contact ${m.fullName}`}
                      style={({ pressed }) => [s.mutualRow, pressed && { opacity: 0.75 }]}
                    >
                      <Avatar
                        name={m.fullName}
                        uri={!m.isPhotoRestricted ? m.avatar?.url : null}
                        tint={getAvatarTint(m.id)}
                        size={36}
                      />
                      <View style={{ flex: 1 }}>
                        <SairaText style={s.mutualName} numberOfLines={1}>
                          {m.fullName}
                        </SairaText>
                        {!!m.username && (
                          <SairaText style={s.mutualHandle} numberOfLines={1}>
                            @{m.username}
                          </SairaText>
                        )}
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={p.muted} />
                    </Pressable>
                  </React.Fragment>
                ))}
              </View>
            </>
          )}

          {/* Privacy */}
          {!isSelf && relationship !== "blocked" && (
            <>
              <SectionHeader title="Privacy" />
              <View style={s.card}>
                <Pressable
                  onPress={() => setConfirm({ kind: "block" })}
                  accessibilityRole="button"
                  accessibilityLabel={`Block ${fullName}`}
                  style={({ pressed }) => [s.privacyBtn, pressed && { opacity: 0.75 }]}
                >
                  <Ionicons name="ban-outline" size={18} color={p.danger} />
                  <SairaText style={s.dangerBtnText}>Block {fullName}</SairaText>
                </Pressable>
              </View>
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

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: space.screen,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: "transparent",
    },
    headerScrolled: {
      borderBottomColor: p.line,
    },
    headerTitle: {
      flex: 1,
      textAlign: "center",
      fontFamily: fonts.semiBold,
      fontSize: 15,
      color: p.text,
      includeFontPadding: false,
    },
    headerSpacer: {
      width: 38,
    },
    centerWrap: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
    },
    retryBtn: {
      marginTop: 14,
      minHeight: 44,
      paddingHorizontal: 22,
      borderRadius: radius.control,
      backgroundColor: p.primary,
      justifyContent: "center",
    },
    retryBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.onPrimary,
      includeFontPadding: false,
    },
    scrollContent: {
      paddingHorizontal: space.screen,
    },
    offlineBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: radius.control,
      marginBottom: 8,
    },
    offlineText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: p.text,
      includeFontPadding: false,
    },
    hero: {
      alignItems: "center",
      paddingBottom: 16,
    },
    banner: {
      alignSelf: "stretch",
      height: 96,
      borderRadius: RADIUS.global,
    },
    avatarRing: {
      marginTop: -46,
      borderWidth: 4,
      borderRadius: RADIUS.global,
    },
    name: {
      marginTop: 10,
      fontFamily: fonts.bold,
      fontSize: 20,
      lineHeight: 27,
      color: p.text,
      textAlign: "center",
      includeFontPadding: false,
    },
    realName: {
      marginTop: 2,
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: p.text2,
      includeFontPadding: false,
    },
    handle: {
      marginTop: 2,
      fontFamily: secondaryFonts.regular,
      fontSize: 12.5,
      color: p.muted,
      includeFontPadding: false,
    },
    pillsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      gap: 8,
      marginTop: 10,
    },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: RADIUS.full,
    },
    pillText: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      includeFontPadding: false,
    },
    onlineDotSmall: {
      width: 7,
      height: 7,
      borderRadius: RADIUS.full,
      backgroundColor: "#16A34A",
    },
    actionsSection: {
      gap: 10,
      marginBottom: 8,
    },
    actionRow: {
      flexDirection: "row",
      gap: 10,
    },
    primaryBtn: {
      flex: 1,
      minHeight: 46,
      borderRadius: radius.control,
      backgroundColor: p.primary,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingHorizontal: 14,
    },
    primaryBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.onPrimary,
      includeFontPadding: false,
    },
    secondaryBtn: {
      flex: 1,
      minHeight: 46,
      borderRadius: radius.control,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.line,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingHorizontal: 14,
    },
    secondaryBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.text,
      includeFontPadding: false,
    },
    dangerOutlineBtn: {
      minHeight: 46,
      borderRadius: radius.control,
      backgroundColor: p.dangerBg,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingHorizontal: 14,
    },
    dangerBtnText: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.danger,
      includeFontPadding: false,
    },
    disabledBtn: {
      opacity: 0.55,
    },
    card: {
      backgroundColor: p.card,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: p.line,
      padding: 14,
      gap: 10,
    },
    reqBannerTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: p.text,
      includeFontPadding: false,
    },
    reqNote: {
      fontFamily: secondaryFonts.regular,
      fontSize: 12.5,
      color: p.text2,
      includeFontPadding: false,
    },
    aboutText: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13.5,
      lineHeight: 20,
      color: p.text,
      includeFontPadding: false,
    },
    infoLine: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    infoText: {
      flex: 1,
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      color: p.text2,
      includeFontPadding: false,
    },
    mutualRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      minHeight: 44,
    },
    mutualName: {
      fontFamily: fonts.medium,
      fontSize: 13.5,
      color: p.text,
      includeFontPadding: false,
    },
    mutualHandle: {
      fontFamily: secondaryFonts.regular,
      fontSize: 11.5,
      color: p.muted,
      includeFontPadding: false,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: p.line,
    },
    privacyBtn: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
  });
