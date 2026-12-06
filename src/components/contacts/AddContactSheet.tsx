import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RADIUS } from "../../theme/radius";
import { alpha } from "../../theme/theme";
import { fonts, usePalette } from "../ui";
import { SairaText } from "../ui/SairaText";
import { Banner, Setting, SettingsGroup } from "../settings/settings";
import { IconAction, PersonRow, PillAction, SkeletonRows } from "./PersonRow";
import type {
  OutgoingContactRequest,
  SearchedUser,
} from "../../lib/api/contacts.api";
import {
  useAcceptRequest,
  useCancelRequest,
  useContactSearch,
  useRejectRequest,
  useSendRequest,
} from "../../hooks/useContacts";
import { getContactDisplayName } from "../../lib/contacts/contactHelpers";

export function AddContactSheet({
  visible,
  outgoing,
  onClose,
  onOpenProfile,
  onOpenChat,
}: {
  visible: boolean;
  outgoing: OutgoingContactRequest[];
  onClose: () => void;
  onOpenProfile: (userId: string) => void;
  onOpenChat: (userId: string) => void;
}) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [actionError, setActionError] = useState("");

  const { sendRequest, isSending } = useSendRequest();
  const { acceptRequest, isAccepting } = useAcceptRequest();
  const { rejectRequest, isRejecting } = useRejectRequest();
  const { cancelRequest, isCancelling } = useCancelRequest();
  const {
    setQuery,
    isSearchActive,
    results,
    loading,
    error,
    retry,
    updateResultUser,
  } = useContactSearch({ debounceMs: 300 });

  useEffect(() => {
    setQuery(text);
    setActionError("");
  }, [text, setQuery]);

  useEffect(() => {
    if (!visible) setText("");
  }, [visible]);

  const run = async (action: () => Promise<void>, fallback: string) => {
    setActionError("");
    try {
      await action();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {},
      );
      setActionError(err?.message || fallback);
    }
  };

  const send = (user: SearchedUser) =>
    run(async () => {
      const result = await sendRequest(user.id);
      const connected = result.status === "accepted";
      updateResultUser(user.id, (prev) => ({
        ...prev,
        isContact: connected,
        relationship: connected ? "connected" : "request_sent",
        requestId: result.requestId,
      }));
    }, "Failed to send contact request.");

  const accept = (user: SearchedUser, requestId: string) =>
    run(async () => {
      await acceptRequest(requestId);
      updateResultUser(user.id, (prev) => ({
        ...prev,
        isContact: true,
        relationship: "connected",
        requestId: null,
      }));
    }, "Failed to accept contact request.");

  const remove = (
    user: SearchedUser,
    requestId: string,
    mode: "reject" | "cancel",
  ) =>
    run(async () => {
      if (mode === "reject") await rejectRequest(requestId);
      else await cancelRequest(requestId);
      updateResultUser(user.id, (prev) => ({
        ...prev,
        relationship: "none",
        requestId: null,
      }));
    }, `Failed to ${mode} request.`);

  const renderAction = (user: SearchedUser, name: string) => {
    const relationship =
      user.relationship ?? (user.isContact ? "connected" : "none");
    const requestId =
      user.requestId ||
      outgoing.find((r) => r.recipient.id === user.id)?.requestId;

    if (relationship === "connected") {
      return (
        <IconAction
          icon="chatbubble-ellipses-outline"
          label={`Message ${name}`}
          onPress={() => onOpenChat(user.id)}
        />
      );
    }
    if (relationship === "blocked") return null;
    if (relationship === "request_sent") {
      return (
        <PillAction
          text="Cancel"
          label={`Cancel request to ${name}`}
          loading={Boolean(requestId && isCancelling(requestId))}
          disabled={!requestId}
          onPress={() => requestId && void remove(user, requestId, "cancel")}
        />
      );
    }
    if (relationship === "incoming_request") {
      const accepting = Boolean(requestId && isAccepting(requestId));
      const rejecting = Boolean(requestId && isRejecting(requestId));
      return (
        <>
          <IconAction
            icon="close"
            label={`Decline request from ${name}`}
            loading={rejecting}
            disabled={!requestId || accepting}
            onPress={() => requestId && void remove(user, requestId, "reject")}
          />
          <IconAction
            icon="checkmark"
            label={`Accept request from ${name}`}
            filled
            loading={accepting}
            disabled={!requestId || rejecting}
            onPress={() => requestId && void accept(user, requestId)}
          />
        </>
      );
    }
    return (
      <PillAction
        text="Add"
        label={`Add ${name} as a contact`}
        filled
        loading={isSending(user.id)}
        onPress={() => void send(user)}
      />
    );
  };

  const subtitleFor = (user: SearchedUser) => {
    const status =
      user.relationship === "request_sent"
        ? "Request sent"
        : user.relationship === "incoming_request"
          ? "Wants to connect"
          : user.relationship === "blocked"
            ? "Unavailable"
            : user.relationship === "connected" || user.isContact
              ? "In your contacts"
              : typeof user.mutualCount === "number" && user.mutualCount > 0
                ? `${user.mutualCount} mutual`
                : "";
    return [user.username ? `@${user.username}` : "", status]
      .filter(Boolean)
      .join(" · ");
  };

  const renderResults = () => {
    if (error) {
      return (
        <>
          <Banner tone="danger" text={error} />
          <View style={local.retry}>
            <PillAction
              text="Retry"
              label="Retry people search"
              onPress={retry}
            />
          </View>
        </>
      );
    }
    if (isSearchActive && results.length > 0) {
      return (
        <SettingsGroup>
          {results.map((user, index) => {
            const name = getContactDisplayName(user);
            return (
              <PersonRow
                key={user.id}
                id={user.id}
                name={name}
                uri={user.avatar?.url}
                sub={subtitleFor(user)}
                last={index === results.length - 1}
                onPress={() => onOpenProfile(user.id)}
                right={renderAction(user, name)}
              />
            );
          })}
        </SettingsGroup>
      );
    }
    if (loading) {
      return (
        <SettingsGroup>
          <SkeletonRows count={3} />
        </SettingsGroup>
      );
    }
    return (
      <SettingsGroup>
        <Setting
          icon={isSearchActive ? "search-outline" : "people-outline"}
          label={isSearchActive ? "No people found" : "Find people on Chatty"}
          sub={
            isSearchActive
              ? "Try another name or username."
              : "Type at least 2 characters to search."
          }
          last
        />
      </SettingsGroup>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView style={local.root} behavior="padding">
        <Pressable
          style={local.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <View
          style={[
            local.sheet,
            { backgroundColor: p.bg, paddingBottom: insets.bottom + 8 },
          ]}
        >
          <View style={[local.handle, { backgroundColor: p.line }]} />

          <View style={local.titleRow}>
            <View style={local.titleText}>
              <SairaText style={[local.title, { color: p.text }]}>
                Add new contact
              </SairaText>
              <SairaText style={[local.subtitle, { color: p.muted }]}>
                Search by name, username or phone.
              </SairaText>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={[local.close, { backgroundColor: p.surface }]}
            >
              <Ionicons name="close" size={18} color={p.text} />
            </Pressable>
          </View>

          <View
            style={[
              local.search,
              { backgroundColor: p.surface, borderColor: p.line },
            ]}
          >
            <Ionicons name="search" size={17} color={p.muted} />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Search people"
              placeholderTextColor={p.muted}
              selectionColor={alpha(p.primary, 0.5)}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search people"
              style={[local.input, { color: p.text }]}
            />
            {loading ? (
              <ActivityIndicator size="small" color={p.primary} />
            ) : text ? (
              <Pressable
                onPress={() => setText("")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={18} color={p.muted} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            contentContainerStyle={local.results}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {!!actionError && <Banner tone="danger" text={actionError} />}
            {renderResults()}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const local = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  sheet: { height: "82%", borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: RADIUS.full,
    marginTop: 10,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
  },
  titleText: { flex: 1 },
  title: { fontFamily: fonts.semiBold, fontSize: 18 },
  subtitle: { fontFamily: fonts.regular, fontSize: 12.5, marginTop: 2 },
  close: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 46,
    marginHorizontal: 16,
    marginBottom: 12,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    paddingVertical: 0,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  results: { paddingHorizontal: 16, paddingBottom: 16, gap: 10 },
  retry: { alignSelf: "flex-start" },
});
