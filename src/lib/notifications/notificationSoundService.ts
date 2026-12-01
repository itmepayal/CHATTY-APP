import { Platform } from "react-native";
import * as Haptics from "expo-haptics";
import type { PreviewPrivacy } from "../api/notifications.api";
import type {
  CallRingtoneId,
  MessageRingtoneId,
} from "./notificationLocalPrefs";

export const MESSAGE_RINGTONES: readonly {
  id: MessageRingtoneId;
  name: string;
  desc: string;
}[] = [
  { id: "default", name: "Default Chime", desc: "Balanced two-tone alert" },
  { id: "soft_bell", name: "Soft Bell", desc: "Gentle warm bell chime" },
  { id: "crisp_pulse", name: "Crisp Pulse", desc: "Bright quick confirmation" },
  { id: "subtle_ding", name: "Subtle Ding", desc: "Minimal soft ping" },
] as const;

export const CALL_RINGTONES: readonly {
  id: CallRingtoneId;
  name: string;
  desc: string;
}[] = [
  { id: "classic_ring", name: "Classic Ring", desc: "Traditional incoming call ring" },
  { id: "modern_pulse", name: "Modern Pulse", desc: "Clean rhythmic tone" },
  { id: "gentle_melody", name: "Gentle Melody", desc: "Soft ascending call cadence" },
] as const;

type ActiveAudioCleanup = () => void;

let activeCleanup: ActiveAudioCleanup | null = null;
let previewStopTimer: ReturnType<typeof setTimeout> | null = null;

const clearPreviewTimer = () => {
  if (previewStopTimer) {
    clearTimeout(previewStopTimer);
    previewStopTimer = null;
  }
};

/**
 * Stops any active sound preview immediately to prevent overlapping playback
 * and releases audio resources cleanly on navigation or unmount.
 */
export function stopPreviewAudio(): void {
  clearPreviewTimer();
  if (activeCleanup) {
    const fn = activeCleanup;
    activeCleanup = null;
    try {
      fn();
    } catch {}
  }
}

const getExpoAudioModule = (): {
  createAudioPlayer?: (source: unknown) => {
    volume: number;
    loop: boolean;
    play: () => void;
    pause: () => void;
    seekTo?: (sec: number) => Promise<void>;
    remove: () => void;
  };
  setAudioModeAsync?: (mode: {
    playsInSilentMode?: boolean;
    shouldPlayInBackground?: boolean;
  }) => Promise<void>;
} | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-audio");
  } catch {
    return null;
  }
};

const getMessageAsset = (ringtone: MessageRingtoneId): number | null => {
  try {
    if (ringtone === "crisp_pulse" || ringtone === "subtle_ding") {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require("../../../assets/sounds/ding.wav");
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("../../../assets/sounds/message.mp3");
  } catch {
    return null;
  }
};

const getCallAsset = (ringtone: CallRingtoneId): number | null => {
  try {
    if (ringtone === "modern_pulse") {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require("../../../assets/sounds/calling.mp3");
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("../../../assets/sounds/receiving.mp3");
  } catch {
    return null;
  }
};

const playWebTone = (
  freqA: number,
  freqB: number,
  volumeFraction: number,
  durationSec = 0.35,
): boolean => {
  try {
    if (typeof window === "undefined") return false;
    const AudioCtx =
      (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return false;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const level = Math.max(0.01, Math.min(1, volumeFraction)) * 0.35;

    gain.gain.setValueAtTime(level, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc1.type = "sine";
    osc1.frequency.setValueAtTime(freqA, now);
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(freqB, now + 0.08);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc1.stop(now + durationSec * 0.6);
    osc2.start(now + 0.08);
    osc2.stop(now + durationSec);

    activeCleanup = () => {
      try {
        osc1.stop();
      } catch {}
      try {
        osc2.stop();
      } catch {}
      try {
        ctx.close();
      } catch {}
    };

    previewStopTimer = setTimeout(() => {
      stopPreviewAudio();
    }, Math.round(durationSec * 1000) + 60);

    return true;
  } catch {
    return false;
  }
};

const playNativeAsset = async (
  asset: number | null,
  volumeFraction: number,
  maxDurationMs: number,
  playbackRate = 1.0,
): Promise<boolean> => {
  if (asset == null) return false;
  const expoAudio = getExpoAudioModule();
  if (!expoAudio?.createAudioPlayer) return false;

  try {
    await expoAudio.setAudioModeAsync?.({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
    });
    const player = expoAudio.createAudioPlayer(asset) as {
      volume: number;
      loop: boolean;
      playbackRate?: number;
      play: () => void;
      pause: () => void;
      remove: () => void;
    };
    player.loop = false;
    player.volume = Math.max(0, Math.min(1, volumeFraction));
    if (typeof player.playbackRate === "number") {
      player.playbackRate = playbackRate;
    }

    activeCleanup = () => {
      try {
        player.pause();
      } catch {}
      try {
        player.remove();
      } catch {}
    };

    player.play();
    previewStopTimer = setTimeout(() => {
      stopPreviewAudio();
    }, maxDurationMs);

    return true;
  } catch {
    stopPreviewAudio();
    return false;
  }
};

export async function playMessagePreview({
  ringtone = "default",
  volume = 60,
}: {
  ringtone?: MessageRingtoneId;
  volume?: number;
} = {}): Promise<boolean> {
  stopPreviewAudio();
  const fraction = Math.max(0, Math.min(100, Number(volume) || 0)) / 100;
  if (fraction <= 0) return false;

  if (Platform.OS === "web") {
    const tones: Record<MessageRingtoneId, [number, number]> = {
      default: [740, 987],
      soft_bell: [620, 830],
      crisp_pulse: [920, 1240],
      subtle_ding: [1046, 1318],
    };
    const [a, b] = tones[ringtone] ?? tones.default;
    return playWebTone(a, b, fraction, 0.35);
  }

  const rateMap: Record<MessageRingtoneId, number> = {
    default: 1.0,
    soft_bell: 0.88,
    crisp_pulse: 1.12,
    subtle_ding: 0.95,
  };
  const volScale = ringtone === "subtle_ding" ? 0.72 : 1.0;
  return playNativeAsset(
    getMessageAsset(ringtone),
    fraction * volScale,
    1800,
    rateMap[ringtone] ?? 1.0,
  );
}

export async function playCallRingtonePreview({
  callRingtone = "classic_ring",
  volume = 60,
}: {
  callRingtone?: CallRingtoneId;
  volume?: number;
} = {}): Promise<boolean> {
  stopPreviewAudio();
  const fraction = Math.max(0, Math.min(100, Number(volume) || 0)) / 100;
  if (fraction <= 0) return false;

  if (Platform.OS === "web") {
    const tones: Record<CallRingtoneId, [number, number]> = {
      classic_ring: [440, 480],
      modern_pulse: [520, 660],
      gentle_melody: [587, 784],
    };
    const [a, b] = tones[callRingtone] ?? tones.classic_ring;
    return playWebTone(a, b, fraction, 0.75);
  }

  const rateMap: Record<CallRingtoneId, number> = {
    classic_ring: 1.0,
    modern_pulse: 1.08,
    gentle_melody: 0.9,
  };
  return playNativeAsset(
    getCallAsset(callRingtone),
    fraction,
    2500,
    rateMap[callRingtone] ?? 1.0,
  );
}

export async function triggerNotificationHaptic(): Promise<boolean> {
  try {
    if (Platform.OS === "web") {
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.vibrate === "function"
      ) {
        navigator.vibrate([150, 80, 150]);
        return true;
      }
      return false;
    }

    if (typeof Haptics?.notificationAsync === "function") {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return true;
    }
    if (typeof Haptics?.impactAsync === "function") {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function formatNotificationPreview({
  senderName = "Alex Rivera",
  text = "Hey, are you free for the design sync?",
  showPreview = true,
  previewPrivacy = "full",
}: {
  senderName?: string;
  text?: string;
  showPreview?: boolean;
  previewPrivacy?: PreviewPrivacy;
}): { title: string; body: string; showAvatarInitial: boolean } {
  if (!showPreview || previewPrivacy === "hidden") {
    return {
      title: "Chatty",
      body: showPreview ? "New notification" : "New message",
      showAvatarInitial: false,
    };
  }

  if (previewPrivacy === "sender_only") {
    return {
      title: senderName.trim() || "Chatty",
      body: "New message",
      showAvatarInitial: true,
    };
  }

  const cleanBody = text.trim();
  return {
    title: senderName.trim() || "Chatty",
    body:
      cleanBody.length > 100
        ? `${cleanBody.slice(0, 97)}…`
        : cleanBody || "New message",
    showAvatarInitial: true,
  };
}
