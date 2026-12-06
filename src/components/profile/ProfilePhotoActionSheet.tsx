import React from "react";
import { ActionSheet, Avatar, SheetAction, usePalette } from "../ui";
import { alpha } from "../../theme/theme";

type ProfilePhotoActionSheetProps = {
  visible: boolean;
  name: string;
  hasPhoto: boolean;
  busy?: boolean;
  onClose: () => void;
  onChoosePhoto: () => void;
  onRemovePhoto: () => void;
};

/** Profile photo actions presented through Chatty's shared animated bottom sheet. */
export function ProfilePhotoActionSheet({
  visible,
  name,
  hasPhoto,
  busy = false,
  onClose,
  onChoosePhoto,
  onRemovePhoto,
}: ProfilePhotoActionSheetProps) {
  const palette = usePalette();

  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      title="Profile Photo"
      subtitle="Manage your profile picture"
      avatar={
        <Avatar
          name={name}
          tint={[alpha(palette.primary, 0.14), palette.primary]}
          size={42}
        />
      }
    >
      <SheetAction
        icon="images-outline"
        label="Choose from Gallery"
        sub="Select a photo from your device"
        primary
        disabled={busy}
        onPress={onChoosePhoto}
      />
      {hasPhoto ? (
        <SheetAction
          icon="trash-outline"
          label="Remove Photo"
          sub="Remove your current profile picture"
          danger
          disabled={busy}
          onPress={onRemovePhoto}
        />
      ) : null}
      <SheetAction
        icon="close-outline"
        label="Cancel"
        disabled={busy}
        onPress={onClose}
      />
    </ActionSheet>
  );
}
