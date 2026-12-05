import React from "react";
import { ActionSheet, SheetAction } from "../ui";

type Props = {
  visible: boolean;
  onClose: () => void;
  onPickGallery: (viewOnce?: boolean) => void;
  onOpenCamera: (viewOnce?: boolean) => void;
  onRecordVideo?: () => void;
  onCreatePoll: () => void;
  onScheduleMessage: () => void;
  onSendGift?: () => void;
  onShareLocation?: () => void;
  onPickSticker?: () => void;
  onOpenAi?: () => void;
};

export function AttachmentSheet({
  visible,
  onClose,
  onPickGallery,
  onOpenCamera,
  onRecordVideo,
  onCreatePoll,
  onScheduleMessage,
  onSendGift,
  onShareLocation,
  onPickSticker,
  onOpenAi,
}: Props) {
  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      title="Share in Chat"
      subtitle="Choose media, poll, or schedule"
    >
      <SheetAction
        icon="image-outline"
        label="Photo or Video from Library"
        onPress={() => {
          onClose();
          onPickGallery(false);
        }}
      />
      <SheetAction
        icon="camera-outline"
        label="Take Photo"
        onPress={() => {
          onClose();
          onOpenCamera(false);
        }}
      />
      {onRecordVideo && (
        <SheetAction
          icon="videocam-outline"
          label="Record Video Message"
          onPress={() => {
            onClose();
            onRecordVideo();
          }}
        />
      )}
      <SheetAction
        icon="timer-outline"
        label="Send View-Once Photo"
        onPress={() => {
          onClose();
          onPickGallery(true);
        }}
      />
      <SheetAction
        icon="stats-chart-outline"
        label="Create Poll"
        onPress={() => {
          onClose();
          onCreatePoll();
        }}
      />
      <SheetAction
        icon="calendar-outline"
        label="Schedule Message"
        onPress={() => {
          onClose();
          onScheduleMessage();
        }}
      />
      {onSendGift && (
        <SheetAction
          icon="gift-outline"
          label="Send a Gift"
          onPress={() => {
            onClose();
            onSendGift();
          }}
        />
      )}
      {onPickSticker && (
        <SheetAction icon="happy-outline" label="Send a Sticker" onPress={() => { onClose(); onPickSticker(); }} />
      )}
      {onOpenAi && <SheetAction icon="sparkles-outline" label="AI Studio" onPress={() => { onClose(); onOpenAi(); }} />}
      {onShareLocation && (
        <SheetAction
          icon="location-outline"
          label="Share Location"
          onPress={() => {
            onClose();
            onShareLocation();
          }}
        />
      )}
    </ActionSheet>
  );
}
