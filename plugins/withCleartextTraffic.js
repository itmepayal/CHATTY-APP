const { withAndroidManifest } = require("expo/config-plugins");

/**
 * Allows HTTP (cleartext) requests to local dev / LAN servers (e.g. 10.0.2.2:8080 or LAN IP)
 * on Android 9+ (API 28+) where cleartext is blocked by default.
 */
module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app && app.$) {
      app.$["android:usesCleartextTraffic"] = "true";
    }
    return cfg;
  });
};
