import React, { useCallback } from "react";
import { BackHandler } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { HeaderButton, Screen, ScreenTop, useScrolled } from "../components/ui";
import { ContactRequestsView } from "../components/contacts/ContactRequestsView";
import { useContactRequests } from "../hooks/useContacts";

export default function ContactRequestsScreen() {
  const router = useRouter();
  const { scrolled, onScroll } = useScrolled();
  const { incomingCount, outgoingCount } = useContactRequests();

  const handleBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace("/chats" as never);
    }
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler?.addEventListener?.("hardwareBackPress", handleBack);
      return () => sub?.remove?.();
    }, [handleBack]),
  );

  return (
    <Screen>
      <ScreenTop
        title="Contact Requests"
        subtitle={`${incomingCount} incoming · ${outgoingCount} sent`}
        scrolled={scrolled}
        actions={
          <HeaderButton icon="chevron-back" label="Go back" onPress={handleBack} />
        }
      />
      <ContactRequestsView onScroll={onScroll} />
    </Screen>
  );
}
