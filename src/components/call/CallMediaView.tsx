import React from "react";
import { RTCView } from "react-native-webrtc";
import type { MediaStream } from "react-native-webrtc";
import type { StyleProp, ViewStyle } from "react-native";

export function CallMediaView({
  stream,
  style,
  mirror,
}: {
  stream: MediaStream;
  style: StyleProp<ViewStyle>;
  mirror?: boolean;
}) {
  return (
    <RTCView
      streamURL={stream.toURL()}
      style={style}
      objectFit="cover"
      mirror={mirror}
    />
  );
}

export default CallMediaView;
