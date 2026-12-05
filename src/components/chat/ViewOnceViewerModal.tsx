import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { GroupChatMessage } from "../../lib/groups/groupsStore";
import type { ChatMessage } from "../../lib/messages/messagesStore";
import { fonts, secondaryFonts} from "../../theme/themes";

type Props = {
  visible: boolean;
  message: ChatMessage | GroupChatMessage | null;
  onOpenedOnce: (messageId: string) => void;
  onClose: () => void;
};

export function ViewOnceViewerModal({
  visible,
  message,
  onOpenedOnce,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const mediaUri = message?.image?.url || message?.video?.url || null;

  useEffect(() => {
    if (visible && message && !message.viewOnceExpired) {
      onOpenedOnce(message.id);
    }
  }, [visible, message, onOpenedOnce]);

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        style={[
          s.root,
          { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 },
        ]}
      >
        <View style={s.header}>
          <View style={s.badge}>
            <Ionicons name="timer-outline" size={16} color="#FFFFFF" />
            <SairaText style={s.badgeText}>View Once</SairaText>
          </View>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close view once viewer"
            style={s.closeBtn}
          >
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
        </View>

        <View style={s.body}>
          {mediaUri ? (
            <Image
              source={{ uri: mediaUri }}
              style={s.image}
              contentFit="contain"
              cachePolicy="none"
            />
          ) : (
            <View style={s.expiredCard}>
              <Ionicons name="eye-off-outline" size={40} color="#CBD5E1" />
              <SairaText style={s.expiredTitle}>Opened</SairaText>
              <SairaText style={s.expiredSub}>
                This view-once media has expired and was removed.
              </SairaText>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#05070B",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    height: 52,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },
  badgeText: {
    color: "#FFFFFF",
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  image: {
    width: "100%",
    height: "100%",
  },
  expiredCard: {
    alignItems: "center",
    gap: 8,
    padding: 24,
  },
  expiredTitle: {
    color: "#FFFFFF",
    fontFamily: fonts.bold,
    fontSize: 18,
  },
  expiredSub: {
    color: "#94A3B8",
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    textAlign: "center",
  },
});
