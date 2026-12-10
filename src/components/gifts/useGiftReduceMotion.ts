import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

let reduceMotion = false;
let initialized = false;
const listeners = new Set<() => void>();

function updateReduceMotion(value: boolean) {
  if (reduceMotion === value) return;
  reduceMotion = value;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!initialized) {
    initialized = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(updateReduceMotion)
      .catch(() => {});
    AccessibilityInfo.addEventListener("reduceMotionChanged", updateReduceMotion);
  }
  return () => {
    listeners.delete(listener);
  };
}

export function useGiftReduceMotion() {
  return useSyncExternalStore(subscribe, () => reduceMotion, () => false);
}
