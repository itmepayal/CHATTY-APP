import React, { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";
import {
  Gap,
  SectionTitle,
  SettingsGroup,
  ToggleRow,
} from "../settings/settings";
import { SairaText } from "../ui/SairaText";
import {
  AppLockSetupModal,
  type PinModalMode,
} from "../security/AppLockSetupModal";
import { useToast } from "../../hooks/useToast";
import { notificationSettingsStore, useNotificationSettingsStore } from "../../lib/notifications/notificationSettingsStore";
import { privacyStore, usePrivacyStore } from "../../lib/privacy/privacyStore";
import { chatLockManager } from "../../lib/messages/chatLockManager";
import { mobileE2EEManager } from "../../lib/e2ee/e2eeManager";
import { getUserPublicKeyApi } from "../../lib/e2ee/e2ee.api";
import { computeKeyFingerprint, computeSafetyNumber, type EcPublicJwk } from "../../lib/e2ee/e2eeCrypto";
import {
  acceptPeerKeyChange,
  markPeerVerified,
  verifyPeerIdentityKey,
} from "../../lib/e2ee/e2eeDevice";
import { useChatTokens } from "./chatTokens";
import { fonts } from "../../theme/themes";
import { RADIUS } from "../../theme/radius";

type Props = {
  conversationId: string;
  type?: "user" | "group";
  standardSectionHeading?: boolean;
};

/** Per-conversation controls backed by the existing privacy and notification APIs. */
export function ChatPrivacySecuritySection({
  conversationId,
  type = "user",
  standardSectionHeading = false,
}: Props) {
  const id = String(conversationId || "").trim();
  const tokens = useChatTokens();
  const toast = useToast();
  const privacyState = usePrivacyStore();
  const notificationState = useNotificationSettingsStore();
  const [lockBusy, setLockBusy] = useState(false);
  const [muteBusy, setMuteBusy] = useState(false);
  const [pinMode, setPinMode] = useState<PinModalMode | null>(null);
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [safetyUnavailable, setSafetyUnavailable] = useState(false);
  const [peerPubKey, setPeerPubKey] = useState<EcPublicJwk | null>(null);
  const [safetyData, setSafetyData] = useState<{
    safetyNumber: string;
    blocks: string[];
    qrPayload: string;
  } | null>(null);
  const [peerTrust, setPeerTrust] = useState<{
    status: string;
    changed: boolean;
    verified: boolean;
  }>({ status: "unconfigured", changed: false, verified: false });

  useEffect(() => {
    let alive = true;
    const me = mobileE2EEManager.me;
    void (async () => {
      await Promise.resolve();
      if (!alive) return;
      setSafetyData(null);
      setSafetyUnavailable(false);
      setPeerPubKey(null);
      setPeerTrust({ status: "unconfigured", changed: false, verified: false });
      if (type !== "user") return;
      if (!id || !me?.userId || !me?.publicJwk) {
        setSafetyUnavailable(true);
        return;
      }
      try {
        const [ownRes, res] = await Promise.all([
          getUserPublicKeyApi(me.userId), getUserPublicKeyApi(id),
        ]);
        if (!alive) return;
        if (String(ownRes?.userId) !== String(me.userId) || String(res?.userId) !== id) {
          setSafetyUnavailable(true);
          return;
        }
        const ownPub = ownRes?.publicKey as EcPublicJwk | null;
        const pub = res?.publicKey as EcPublicJwk | null;
        if (!ownPub?.x || !ownPub?.y || !pub?.x || !pub?.y || !computeKeyFingerprint(ownPub) || !computeKeyFingerprint(pub)) {
          setSafetyUnavailable(true);
          return;
        }
        if (computeKeyFingerprint(ownPub) !== computeKeyFingerprint(me.publicJwk)) {
          setPeerTrust({ status: "key_changed", changed: true, verified: false });
          setSafetyUnavailable(true);
          return;
        }
        setPeerPubKey(pub);
        const trust = await verifyPeerIdentityKey(me.userId, id, pub);
        const safety = computeSafetyNumber(me.userId, ownPub, id, pub);
        if (!alive) return;
        setPeerTrust({
          status: trust.status,
          changed: trust.changed,
          verified: trust.verified,
        });
        setSafetyData(safety);
        setSafetyUnavailable(!safety);
      } catch {
        if (alive) setSafetyUnavailable(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, type]);

  const handleMarkPeerVerified = async () => {
    const uid = mobileE2EEManager.me?.userId;
    if (!uid || !id || !peerPubKey) return;
    await markPeerVerified(uid, id, peerPubKey);
    setPeerTrust({ status: "verified", changed: false, verified: true });
    toast.success("Identity verified and pinned on this device.");
  };

  const handleAcceptPeerKeyChange = async () => {
    const uid = mobileE2EEManager.me?.userId;
    if (!uid || !id || !peerPubKey) return;
    await acceptPeerKeyChange(uid, id, peerPubKey);
    setPeerTrust({ status: "pinned", changed: false, verified: false });
    toast.info("Updated contact key accepted. Compare Safety Numbers to verify.");
  };

  useEffect(() => {
    if (!privacyState.isLoaded) void privacyStore.fetchPrivacy({ refresh: false });
    if (!notificationState.isLoaded) {
      void notificationSettingsStore.loadSettings({ refresh: false });
    }
  }, [privacyState.isLoaded, notificationState.isLoaded]);

  const isLocked = privacyState.privacy.lockedChats.includes(id);
  const mutedIds = type === "group"
    ? notificationState.preferences.mutedGroups
    : notificationState.preferences.mutedConversations;
  const isMuted = mutedIds.includes(id);
  const pinConfigured = Boolean(privacyState.privacy.chatLockEnabled);

  const lockedIds = useMemo(
    () => privacyState.privacy.lockedChats.map(String),
    [privacyState.privacy.lockedChats],
  );

  const saveLockState = async (next: boolean, unlockToken?: string) => {
    if (!id) return false;
    const nextIds = next
      ? Array.from(new Set([...lockedIds, id]))
      : lockedIds.filter((chatId) => chatId !== id);
    const ok = await privacyStore.setPrivacy({
      lockedChats: nextIds,
      ...(unlockToken ? { unlockToken } : {}),
    });
    if (!ok) return false;
    chatLockManager.lockChat(id);
    if (next) {
      toast.success("Conversation locked. A PIN is required to open it.");
    } else {
      toast.success("Conversation unlocked.");
    }
    return true;
  };

  const handleLockChange = async (next: boolean) => {
    if (!id || lockBusy) return;
    setLockBusy(true);
    try {
      if (next && !pinConfigured) {
        setLockBusy(false);
        setPinMode("CHAT_SETUP");
        return;
      }
      const token = await chatLockManager.requestUnlock(id);
      if (!token) return;
      await saveLockState(next, token);
    } catch (error: any) {
      toast.error(error?.message || "Could not update conversation lock.");
    } finally {
      setLockBusy(false);
    }
  };

  const handleMuteChange = async (next: boolean) => {
    if (!id || muteBusy) return;
    setMuteBusy(true);
    const ok = next
      ? await notificationSettingsStore.muteTarget(id, type)
      : await notificationSettingsStore.unmuteTarget(id, type);
    setMuteBusy(false);
    if (ok) {
      toast.success(next ? "Notifications muted for this conversation." : "Notifications unmuted.");
    } else {
      toast.error(notificationSettingsStore.getState().mutedError || "Could not update notification settings.");
    }
  };

  const handlePinSetupSuccess = () => {
    setPinMode(null);
    privacyStore.applyExternalPrivacyPatch({ chatLockEnabled: true });
    setLockBusy(true);
    void saveLockState(true).finally(() => setLockBusy(false));
  };

  return (
    <>
      <View>
        {standardSectionHeading ? (
          <>
            <Gap />
            <SectionTitle title="Privacy & security" icon="shield-outline" />
          </>
        ) : (
          <SairaText
            style={{
              color: tokens.muted,
              fontSize: 11,
              fontFamily: fonts.semiBold,
              letterSpacing: 1.1,
              marginTop: 18,
              marginBottom: 9,
            }}
          >
            PRIVACY &amp; SECURITY
          </SairaText>
        )}
        <SettingsGroup>
          <ToggleRow
            icon="lock-closed-outline"
            label="Lock Conversation"
            sub={`${lockBusy ? "Updating…" : isLocked ? "Active" : "Inactive"} · Require PIN to open this chat`}
            value={isLocked}
            disabled={lockBusy || !id}
            onValueChange={(value) => void handleLockChange(value)}
          />
          <ToggleRow
            icon="notifications-off-outline"
            label="Mute notifications"
            sub="Silence alerts for this chat"
            value={isMuted}
            disabled={muteBusy || !id || notificationState.loading}
            last={type !== "user" || !safetyData}
            onValueChange={(value) => void handleMuteChange(value)}
          />
          {type === "user" && (safetyData || peerTrust.changed || safetyUnavailable) ? (
            <Pressable
              onPress={() => setSafetyModalOpen(true)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 13,
                paddingHorizontal: 14,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 11, flex: 1 }}>
                <Ionicons
                  name={peerTrust.changed ? "warning-outline" : "shield-checkmark-outline"}
                  size={20}
                  color={
                    peerTrust.changed
                      ? tokens.danger
                      : peerTrust.verified
                        ? tokens.primary
                        : tokens.text
                  }
                />
                <View style={{ flex: 1 }}>
                  <SairaText
                    style={{
                      color: tokens.text,
                      fontSize: 15,
                      fontFamily: fonts.medium,
                    }}
                  >
                    Encryption &amp; Safety Number
                  </SairaText>
                  <SairaText
                    style={{
                      color: peerTrust.changed ? tokens.danger : tokens.muted,
                      fontSize: 12,
                      fontFamily: fonts.regular,
                    }}
                  >
                    {safetyUnavailable && !peerTrust.changed
                      ? "Safety Number unavailable — identity key missing or invalid"
                      : peerTrust.changed
                      ? "Security key changed — tap to verify"
                      : peerTrust.verified
                        ? "Verified identity"
                        : "Tap to compare Safety Number"}
                  </SairaText>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color={tokens.muted} />
            </Pressable>
          ) : null}
        </SettingsGroup>
      </View>

      {safetyData || peerTrust.changed || safetyUnavailable ? (
        <Modal
          visible={safetyModalOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setSafetyModalOpen(false)}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: "rgba(0,0,0,0.6)",
              justifyContent: "center",
              padding: 20,
            }}
          >
            <View
              style={{
                backgroundColor: tokens.surface,
                borderRadius: RADIUS.lg,
                borderWidth: 1,
                borderColor: tokens.border,
                padding: 18,
              }}
              >
              {peerTrust.changed ? (
                <SairaText style={{ color: tokens.danger, fontSize: 12, fontFamily: fonts.medium, marginBottom: 12 }}>
                  The account identity key changed or does not match this device. Verification is unavailable until the account keys are reconciled and compared again.
                </SairaText>
              ) : null}
              {safetyUnavailable && !peerTrust.changed ? (
                <SairaText style={{ color: tokens.danger, fontSize: 12, fontFamily: fonts.medium, marginBottom: 12 }}>
                  Safety Number verification is unavailable because a valid account identity key could not be confirmed. No verification code is shown.
                </SairaText>
              ) : null}
              {safetyData ? <>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 10,
                }}
              >
                <SairaText
                  style={{ color: tokens.text, fontSize: 16, fontFamily: fonts.semiBold }}
                >
                  Safety Number
                </SairaText>
                <Pressable onPress={() => setSafetyModalOpen(false)}>
                  <Ionicons name="close" size={22} color={tokens.muted} />
                </Pressable>
              </View>

              <View style={{ marginBottom: 12 }}>
                <SairaText style={{ color: tokens.muted, fontSize: 11, fontFamily: fonts.medium }}>
                  Your identity fingerprint · {computeKeyFingerprint(mobileE2EEManager.me?.publicJwk)}
                </SairaText>
                <SairaText style={{ color: tokens.muted, fontSize: 11, fontFamily: fonts.medium }}>
                  Contact identity fingerprint · {computeKeyFingerprint(peerPubKey)}
                </SairaText>
              </View>

              {peerTrust.changed ? (
                <View
                  style={{
                    backgroundColor: `${tokens.danger}22`,
                    borderRadius: RADIUS.md,
                    padding: 10,
                    marginBottom: 12,
                  }}
                >
                  <SairaText style={{ color: tokens.danger, fontSize: 12, fontFamily: fonts.medium }}>
                    Security key changed. Confirm this Safety Number with your contact before marking verified.
                  </SairaText>
                  <Pressable
                    onPress={() => void handleAcceptPeerKeyChange()}
                    style={{ marginTop: 6 }}
                  >
                    <SairaText style={{ color: tokens.danger, fontSize: 12, fontFamily: fonts.semiBold, textDecorationLine: "underline" }}>
                      Accept New Key
                    </SairaText>
                  </Pressable>
                </View>
              ) : null}

              <View
                style={{
                  alignItems: "center",
                  padding: 14,
                  backgroundColor: "#ffffff",
                  borderRadius: RADIUS.md,
                  marginBottom: 12,
                }}
              >
                <QRCode value={safetyData.qrPayload} size={156} />
              </View>

              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  backgroundColor: tokens.bg,
                  borderRadius: RADIUS.md,
                  padding: 10,
                  marginBottom: 14,
                }}
              >
                {safetyData.blocks.map((blk, idx) => (
                  <SairaText
                    key={idx}
                    style={{
                      width: "25%",
                      textAlign: "center",
                      color: tokens.text,
                      fontSize: 12,
                      fontFamily: fonts.semiBold,
                      paddingVertical: 3,
                    }}
                  >
                    {blk}
                  </SairaText>
                ))}
              </View>

              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable
                  onPress={() => {
                    void Clipboard.setStringAsync(safetyData.safetyNumber);
                    toast.success("Safety Number copied");
                  }}
                  style={{
                    flex: 1,
                    borderWidth: 1,
                    borderColor: tokens.border,
                    borderRadius: RADIUS.md,
                    paddingVertical: 10,
                    alignItems: "center",
                  }}
                >
                  <SairaText style={{ color: tokens.text, fontSize: 13, fontFamily: fonts.semiBold }}>
                    Copy Code
                  </SairaText>
                </Pressable>
                {!peerTrust.verified && !peerTrust.changed ? (
                  <Pressable
                    onPress={() => void handleMarkPeerVerified()}
                    style={{
                      flex: 1,
                      backgroundColor: tokens.primary,
                      borderRadius: RADIUS.md,
                      paddingVertical: 10,
                      alignItems: "center",
                    }}
                  >
                    <SairaText style={{ color: "#ffffff", fontSize: 13, fontFamily: fonts.semiBold }}>
                      Mark Verified
                    </SairaText>
                  </Pressable>
                ) : null}
              </View>
              </> : null}
            </View>
          </View>
        </Modal>
      ) : null}
      <AppLockSetupModal
        mode={pinMode}
        onClose={() => setPinMode(null)}
        onSuccess={handlePinSetupSuccess}
      />
    </>
  );
}
