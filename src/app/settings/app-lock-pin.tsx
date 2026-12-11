import React, { useCallback } from "react";
import { BackHandler } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  PinFlowView,
  type PinModalMode,
} from "../../components/security/PinFlowView";

const VALID_MODES = new Set<string>(["SETUP", "CHAT_SETUP", "CHANGE", "DISABLE"]);

export default function AppLockPinScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();

  const rawMode = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const mode: PinModalMode =
    rawMode && VALID_MODES.has(rawMode) ? (rawMode as PinModalMode) : "SETUP";

  const handleClose = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/app-lock" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", handleClose);
      return () => sub.remove();
    }, [handleClose]),
  );

  const handleSuccess = useCallback(
    (message: string) => {
      router.replace({
        pathname: "/settings/app-lock" as never,
        params: { statusMessage: message },
      });
    },
    [router],
  );

  return (
    <PinFlowView
      key={mode}
      mode={mode}
      onClose={handleClose}
      onSuccess={handleSuccess}
    />
  );
}
