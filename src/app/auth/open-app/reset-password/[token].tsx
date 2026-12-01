import React, { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { usePalette } from "../../../../components/ui";

export default function OpenAppResetPasswordRedirect() {
  const router = useRouter();
  const p = usePalette();
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = Array.isArray(params.token) ? params.token[0] : params.token;

  useEffect(() => {
    if (token) {
      router.replace({
        pathname: "/auth/new-password",
        params: { token },
      } as never);
    } else {
      router.replace("/auth/reset-password" as never);
    }
  }, [router, token]);

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: p.bg,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <ActivityIndicator size="small" color={p.primary} />
    </View>
  );
}
