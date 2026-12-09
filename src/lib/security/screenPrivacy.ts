import { useEffect } from "react";
import { Platform } from "react-native";

type ScreenCaptureModule = {
  preventScreenCaptureAsync?: (key?: string) => Promise<void>;
  allowScreenCaptureAsync?: (key?: string) => Promise<void>;
};

let activeLocks = 0;

function getScreenCapture(): ScreenCaptureModule | null {
  if (Platform.OS === "web") return null;
  try {
    const mod = "expo-screen-capture";
    return require(mod) as ScreenCaptureModule;
  } catch {
    return null;
  }
}

export async function acquireScreenPrivacyLock(
  tag = "chatty-privacy",
): Promise<boolean> {
  const sc = getScreenCapture();
  if (!sc || typeof sc.preventScreenCaptureAsync !== "function") {
    return false;
  }
  activeLocks += 1;
  try {
    await sc.preventScreenCaptureAsync(tag);
    return true;
  } catch {
    return false;
  }
}

export async function releaseScreenPrivacyLock(
  tag = "chatty-privacy",
): Promise<void> {
  const sc = getScreenCapture();
  if (!sc || typeof sc.allowScreenCaptureAsync !== "function") {
    return;
  }
  activeLocks = Math.max(0, activeLocks - 1);
  if (activeLocks === 0) {
    try {
      await sc.allowScreenCaptureAsync(tag);
    } catch {}
  }
}

export function useScreenPrivacyProtection(
  enabled: boolean,
  tag = "chatty-privacy",
): void {
  useEffect(() => {
    if (!enabled) return;
    let released = false;
    void acquireScreenPrivacyLock(tag);
    return () => {
      if (!released) {
        released = true;
        void releaseScreenPrivacyLock(tag);
      }
    };
  }, [enabled, tag]);
}
