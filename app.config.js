const appJson = require("./app.json");

module.exports = ({ config }) => {
  return {
    ...appJson.expo,
    ...config,
    android: {
      ...appJson.expo.android,
      ...config.android,
    },
    ios: { ...appJson.expo.ios, ...config.ios },
    extra: { ...appJson.expo.extra, ...config.extra },
  };
};
