import React from "react";
import { Modal } from "react-native";
import { PinFlowView, type PinModalMode } from "./PinFlowView";

export type { PinModalMode };

type Props = {
  mode: PinModalMode | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
};

export function AppLockSetupModal({ mode, onClose, onSuccess }: Props) {
  if (!mode) return null;

  return (
    <Modal
      visible={true}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <PinFlowView
        key={mode}
        mode={mode}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    </Modal>
  );
}
