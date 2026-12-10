import React, { useEffect } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { useGiftReduceMotion } from "./useGiftReduceMotion";

export const GiftSkeletonBlock = React.memo(function GiftSkeletonBlock({
  style,
  baseColor,
  shimmerColor,
}: {
  style: StyleProp<ViewStyle>;
  baseColor: string;
  shimmerColor: string;
}) {
  const reduceMotion = useGiftReduceMotion();
  const progress = useSharedValue(-1);
  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(progress);
      progress.value = 0;
      return;
    }
    progress.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(progress);
  }, [progress, reduceMotion]);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ translateX: progress.value * 150 }] }));
  return reduceMotion ? (
    <View style={[style, { overflow: "hidden", backgroundColor: baseColor }]} />
  ) : (
    <View style={[style, { overflow: "hidden", backgroundColor: baseColor }]}>
      <Animated.View pointerEvents="none" style={[{ position: "absolute", top: 0, bottom: 0, left: 0, width: "65%" }, animatedStyle]}>
        <LinearGradient colors={["transparent", shimmerColor, "transparent"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
});
