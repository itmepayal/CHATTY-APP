import React from "react";
import { Modal } from "react-native";
import { BlockedContactsView } from "./BlockedContactsView";

type Props = {
  visible: boolean;
  onClose: () => void;
};

export function BlockedContactsModal({ visible, onClose }: Props) {
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <BlockedContactsView onBack={onClose} />
    </Modal>
  );
}
