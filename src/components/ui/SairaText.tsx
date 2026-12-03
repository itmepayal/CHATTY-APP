import React, { forwardRef } from "react";
import {
  Text as NativeText,
  TextInput as NativeTextInput,
  TextInputProps,
  TextProps,
  TextStyle,
} from "react-native";
import { fonts } from "../../theme/typography";

const DEFAULT_SAIRA_STYLE: TextStyle = {
  fontFamily: fonts.regular,
  writingDirection: "auto",
};

export const SairaText = ({ style, ...props }: TextProps) => (
  <NativeText {...props} style={[DEFAULT_SAIRA_STYLE, style]} />
);

export const SairaTextInput = forwardRef<React.ElementRef<typeof NativeTextInput>, TextInputProps>(
  ({ style, ...props }, ref) => (
    <NativeTextInput
      ref={ref}
      {...props}
      style={[DEFAULT_SAIRA_STYLE, style]}
    />
  ),
);

SairaTextInput.displayName = "SairaTextInput";
