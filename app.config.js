const appJson = require("./app.json");

module.exports = ({ config }) => {
  const existingPlugins = config.plugins || appJson.expo.plugins || [];
  return {
    ...appJson.expo,
    ...config,
    android: {
      ...appJson.expo.android,
      ...config.android,
    },
    ios: { ...appJson.expo.ios, ...config.ios },
    extra: { ...appJson.expo.extra, ...config.extra },
    plugins: [
      ...existingPlugins,
      ["expo-audio", {
        microphonePermission: "Allow Chatty to record voice messages and video audio.",
        recordAudioAndroid: true,
        enableBackgroundRecording: false,
        enableBackgroundPlayback: false,
      }],
      ["expo-camera", {
        cameraPermission: "Allow Chatty to record video messages.",
        microphonePermission: "Allow Chatty to record audio with video messages.",
        recordAudioAndroid: true,
      }],
    ],
  };
};
