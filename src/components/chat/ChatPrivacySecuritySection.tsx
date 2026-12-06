import React, { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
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
import { useChatTokens } from "./chatTokens";
import { fonts } from "../../theme/themes";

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
            last
            onValueChange={(value) => void handleMuteChange(value)}
          />
        </SettingsGroup>
      </View>
      <AppLockSetupModal
        mode={pinMode}
        onClose={() => setPinMode(null)}
        onSuccess={handlePinSetupSuccess}
      />
    </>
  );
}
