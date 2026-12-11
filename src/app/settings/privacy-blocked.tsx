import React, { useCallback } from "react";
import { BackHandler } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { BlockedContactsView } from "../../components/privacy/BlockedContactsView";

export default function PrivacyBlockedScreen() {
  const router = useRouter();

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/settings/privacy" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", handleBack);
      return () => sub.remove();
    }, [handleBack]),
  );

  return <BlockedContactsView onBack={handleBack} />;
}
