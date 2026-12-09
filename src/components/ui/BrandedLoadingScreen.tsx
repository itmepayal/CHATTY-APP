import { RADIUS } from "../../theme/radius";
import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { SairaText } from "./SairaText";
import { getTheme } from "../../theme/themes";
import { fonts } from "../../theme/typography";

const loadingTheme = getTheme("dark");

export function BrandedLoadingScreen({
  subtitle = "Restoring your session…",
}: {
  subtitle?: string;
} = {}) {
  const [reduceMotion, setReduceMotion] = useState(false);
  const rotation = useRef(new Animated.Value(0)).current;
  const entrance = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );

    Animated.timing(entrance, {
      toValue: 1,
      duration: 300,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();

    return () => {
      mounted = false;
      subscription.remove();
      entrance.stopAnimation();
    };
  }, [entrance]);

  useEffect(() => {
    if (reduceMotion) {
      rotation.stopAnimation();
      rotation.setValue(0);
      return;
    }

    const spin = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    spin.start();
    return () => spin.stop();
  }, [reduceMotion, rotation]);

  const rotate = rotation.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <View
        pointerEvents="none"
        style={[
          styles.ambientGlow,
          { backgroundColor: loadingTheme.primary },
        ]}
      />
      <SafeAreaView style={styles.safeArea}>
        <Animated.View
          accessibilityRole="progressbar"
          accessibilityLabel={subtitle}
          style={[
            styles.content,
            {
              opacity: entrance,
              transform: [
                {
                  translateY: entrance.interpolate({
                    inputRange: [0, 1],
                    outputRange: [8, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <LinearGradient
            colors={[loadingTheme.primary, loadingTheme.secondary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.logo}
          >
            <Ionicons
              name="chatbubble-ellipses"
              size={32}
              color={loadingTheme.white}
            />
          </LinearGradient>
          <SairaText style={styles.title}>Chatty</SairaText>
          <SairaText style={styles.subtitle}>{subtitle}</SairaText>

          <View style={styles.indicatorTrack}>
            <Animated.View
              style={[
                styles.indicator,
                {
                  borderTopColor: loadingTheme.primary,
                  transform: reduceMotion ? undefined : [{ rotate }],
                },
              ]}
            />
          </View>
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flex: 1,
    backgroundColor: loadingTheme.background,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  safeArea: {
    width: "100%",
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  ambientGlow: {
    position: "absolute",
    width: 250,
    height: 250,
    borderRadius: RADIUS.full,
    opacity: 0.08,
    top: "27%",
    alignSelf: "center",
  },
  content: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  logo: {
    width: 68,
    height: 68,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 22,
  },
  title: {
    color: loadingTheme.text,
    fontSize: 28,
    lineHeight: 36,
    fontFamily: fonts.bold,
    letterSpacing: 0.2,
  },
  subtitle: {
    color: loadingTheme.muted,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 6,
  },
  indicatorTrack: {
    width: 34,
    height: 34,
    marginTop: 32,
    borderRadius: RADIUS.global,
    borderWidth: 2,
    borderColor: loadingTheme.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  indicator: {
    position: "absolute",
    width: 34,
    height: 34,
    borderRadius: RADIUS.global,
    borderWidth: 2,
    borderColor: "transparent",
  },
});
