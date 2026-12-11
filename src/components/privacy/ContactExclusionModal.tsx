import React from "react";
import { Modal } from "react-native";
import {
  ContactSelectionView,
  type ExclusionMode,
} from "./ContactSelectionView";

export type { ExclusionMode };

type Props = {
  visible: boolean;
  title: string;
  description: string;
  initialSelectedIds: string[];
  mode?: ExclusionMode;
  onClose: () => void;
  onSave: (ids: string[]) => Promise<boolean | void>;
};

export function ContactExclusionModal({
  visible,
  title,
  description,
  initialSelectedIds,
  mode = "exclude",
  onClose,
  onSave,
}: Props) {
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <ContactSelectionView
        title={title}
        description={description}
        initialSelectedIds={initialSelectedIds}
        mode={mode}
        onClose={onClose}
        onSave={onSave}
      />
    </Modal>
  );
}
