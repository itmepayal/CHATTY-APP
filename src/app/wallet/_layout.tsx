import { Stack } from "expo-router";

export default function WalletStackLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="transactions" />
      <Stack.Screen name="achievements" />
    </Stack>
  );
}
