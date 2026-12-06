import React, { useCallback, useState } from "react";
import { BackHandler, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { usePalette } from "../components/ui";
import { SettingsHeader } from "../components/settings/SettingHeader";
import { ContactRequestsView } from "../components/contacts/ContactRequestsView";

export default function ContactRequestsScreen() {
  const router = useRouter();
  const p = usePalette();
  const [query, setQuery] = useState("");

  const handleBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/chats" as never);
    return true;
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        handleBack,
      );
      return () => subscription.remove();
    }, [handleBack]),
  );

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <SettingsHeader
        title="Contact Requests"
        subtitle="Manage who can connect with you."
        query={query}
        onChangeQuery={setQuery}
        onBell={() => router.push("/notifications" as never)}
        searchPlaceholder="Search requests"
        searchAccessibilityLabel="Search requests"
        sairaOnly
      />
      <ContactRequestsView query={query} />
    </View>
  );
}
