const appJson = require("./app.json");

const REQUIRED_ANDROID_PERMISSIONS = [
  "android.permission.INTERNET",
  "android.permission.RECORD_AUDIO",
  "android.permission.CAMERA",
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "android.permission.BLUETOOTH_CONNECT",
  "android.permission.WAKE_LOCK",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_MICROPHONE",
  "android.permission.FOREGROUND_SERVICE_CAMERA",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.USE_FULL_SCREEN_INTENT",
];

const REQUIRED_IOS_BACKGROUND_MODES = [
  "audio",
  "voip",
  "fetch",
  "remote-notification",
];

module.exports = ({ config }) => {
  const existingPlugins = config.plugins || appJson.expo.plugins || [];
  const existingAndroidPerms =
    config.android?.permissions || appJson.expo.android?.permissions || [];
  const mergedAndroidPerms = Array.from(
    new Set([...existingAndroidPerms, ...REQUIRED_ANDROID_PERMISSIONS]),
  );

  const existingInfoPlist = {
    ...(appJson.expo.ios?.infoPlist || {}),
    ...(config.ios?.infoPlist || {}),
  };
  const existingBgModes = Array.isArray(existingInfoPlist.UIBackgroundModes)
    ? existingInfoPlist.UIBackgroundModes
    : [];
  const mergedBgModes = Array.from(
    new Set([...existingBgModes, ...REQUIRED_IOS_BACKGROUND_MODES]),
  );

  return {
    ...appJson.expo,
    ...config,
    android: {
      ...appJson.expo.android,
      ...config.android,
      permissions: mergedAndroidPerms,
    },
    ios: {
      ...appJson.expo.ios,
      ...config.ios,
      infoPlist: {
        ...existingInfoPlist,
        UIBackgroundModes: mergedBgModes,
        NSMicrophoneUsageDescription:
          existingInfoPlist.NSMicrophoneUsageDescription ||
          "Allow Chatty to access your microphone for voice and video calls.",
        NSCameraUsageDescription:
          existingInfoPlist.NSCameraUsageDescription ||
          "Allow Chatty to access your camera for video calls.",
      },
    },
    extra: { ...appJson.expo.extra, ...config.extra },
    plugins: [
      ...existingPlugins,
      ["expo-audio", {
        microphonePermission: "Allow Chatty to record voice messages and video audio.",
        recordAudioAndroid: true,
        enableBackgroundRecording: true,
        enableBackgroundPlayback: true,
      }],
      ["expo-camera", {
        cameraPermission: "Allow Chatty to record video messages.",
        microphonePermission: "Allow Chatty to record audio with video messages.",
        recordAudioAndroid: true,
      }],
      ["@config-plugins/react-native-webrtc", {
        cameraPermission: "Allow Chatty to use your camera for video calls.",
        microphonePermission: "Allow Chatty to use your microphone for calls.",
      }],
    ],
  };
};
