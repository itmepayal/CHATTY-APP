import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-notif-safety-${process.pid}`);

describe("ExpoPushTokenManager Native Safety, Push Bridge & RootLayout Lifecycle", () => {
  let platformOS = "android";
  let platformVersion = 34;
  let expoGoMode = false;
  let physicalDevice = true;
  let presentNativeModules = new Set();
  let expoNotificationsRequireCount = 0;
  let throwOnRequireExpoNotifications = false;
  let listenerAdds = 0;
  let listenerRemoves = 0;
  let channelCalls = 0;
  let permissionStatusResponse = { granted: false, status: "undetermined", canAskAgain: true };
  let permissionRequestResponse = { granted: true, status: "granted", canAskAgain: true };
  let androidCheckResult = true;
  let androidRequestResult = "granted";
  let registerPushCalls = [];
  let refreshApprovalCalls = 0;

  let notificationPermissions;
  let deviceLinkPushBridge;
  let pushRegistration;
  let restoreLoad;

  before(() => {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    execFileSync(
      path.join(APP_DIR, "node_modules/.bin/tsc"),
      [
        "--ignoreConfig",
        "--outDir",
        OUT_DIR,
        "--rootDir",
        path.join(APP_DIR, "src"),
        "--module",
        "commonjs",
        "--target",
        "es2022",
        "--moduleResolution",
        "node",
        "--ignoreDeprecations",
        "6.0",
        "--esModuleInterop",
        "--noCheck",
        "--skipLibCheck",
        path.join(APP_DIR, "src/lib/notifications/notificationPermissions.ts"),
        path.join(APP_DIR, "src/lib/notifications/deviceLinkPushBridge.ts"),
        path.join(APP_DIR, "src/lib/notifications/pushRegistration.ts"),
      ],
      { stdio: "inherit" },
    );

    const origLoad = Module._load;
    restoreLoad = () => {
      Module._load = origLoad;
    };

    const mocks = {
      "react-native": {
        Platform: {
          get OS() {
            return platformOS;
          },
          get Version() {
            return platformVersion;
          },
        },
        PermissionsAndroid: {
          PERMISSIONS: { POST_NOTIFICATIONS: "android.permission.POST_NOTIFICATIONS" },
          RESULTS: { GRANTED: "granted", NEVER_ASK_AGAIN: "never_ask_again" },
          check: async () => androidCheckResult,
          request: async () => androidRequestResult,
        },
        Linking: {
          openSettings: async () => true,
        },
      },
      expo: {
        isRunningInExpoGo: () => expoGoMode,
        requireOptionalNativeModule: (name) =>
          presentNativeModules.has(name) ? { __nativeModule: name } : null,
      },
      "expo-constants": {
        default: {
          get appOwnership() {
            return expoGoMode ? "expo" : null;
          },
          get executionEnvironment() {
            return expoGoMode ? "storeClient" : "bare";
          },
          expoConfig: {
            version: "1.0.0",
            extra: { eas: { projectId: "06037fe2-2687-4b26-a3e7-d7ea4985a81d" } },
          },
        },
      },
      "expo-device": {
        get isDevice() {
          return physicalDevice;
        },
        modelName: "Pixel 8",
        deviceName: "Pixel 8",
      },
      "expo-notifications": new Proxy(
        {},
        {
          get(_target, prop) {
            if (prop === "__esModule") return true;
            if (prop === "AndroidImportance") return { HIGH: 4 };
            if (prop === "getPermissionsAsync") return async () => permissionStatusResponse;
            if (prop === "requestPermissionsAsync") return async () => permissionRequestResponse;
            if (prop === "setNotificationChannelAsync") {
              return async () => {
                channelCalls += 1;
              };
            }
            if (prop === "setNotificationHandler") return () => {};
            if (prop === "getLastNotificationResponseAsync") {
              return async () => ({
                notification: {
                  request: {
                    identifier: "cold-start-req-1",
                    content: { data: { type: "device_link_request", requestId: "req-1" } },
                  },
                },
              });
            }
            if (prop === "addNotificationResponseReceivedListener") {
              return () => {
                listenerAdds += 1;
                return {
                  remove: () => {
                    listenerRemoves += 1;
                  },
                };
              };
            }
            if (prop === "getExpoPushTokenAsync") {
              return async () => ({ data: "ExponentPushToken[test-device-token]" });
            }
            return undefined;
          },
        },
      ),
    };

    const requireFromTest = createRequire(import.meta.url);
    const reqFromOut = (relPath) => {
      const target = path.join(OUT_DIR, relPath);
      return requireFromTest(target);
    };

    Module._load = function (request, parent, isMain) {
      if (request === "expo-notifications") {
        expoNotificationsRequireCount += 1;
        if (throwOnRequireExpoNotifications) {
          throw new Error("Cannot find native module 'ExpoPushTokenManager'");
        }
        return mocks["expo-notifications"];
      }
      if (request in mocks) {
        return mocks[request];
      }
      if (request.endsWith("/e2ee/e2eeManager")) {
        return {
          E2EE_STATUS: { READY: "READY" },
          mobileE2EEManager: {
            status: "READY",
            me: { privateJwk: { d: "k" } },
            refreshPendingApprovalRequests: async () => {
              refreshApprovalCalls += 1;
            },
          },
        };
      }
      if (request.endsWith("/e2ee/e2eeDevice")) {
        return {
          getDeviceId: async () => "dev-123",
        };
      }
      if (request.endsWith("/api/notifications.api")) {
        return {
          notificationsApi: {
            getPushConfig: async () => ({}),
            registerPushEndpoint: async (payload) => {
              registerPushCalls.push(payload);
            },
            removePushEndpoint: async () => {},
          },
        };
      }
      return origLoad.call(this, request, parent, isMain);
    };

    notificationPermissions = reqFromOut("lib/notifications/notificationPermissions.js");
    deviceLinkPushBridge = reqFromOut("lib/notifications/deviceLinkPushBridge.js");
    pushRegistration = reqFromOut("lib/notifications/pushRegistration.js");
  });

  after(() => {
    restoreLoad?.();
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(() => {
    platformOS = "android";
    platformVersion = 34;
    expoGoMode = false;
    physicalDevice = true;
    presentNativeModules = new Set();
    expoNotificationsRequireCount = 0;
    throwOnRequireExpoNotifications = true;
    listenerAdds = 0;
    listenerRemoves = 0;
    channelCalls = 0;
    permissionStatusResponse = { granted: false, status: "undetermined", canAskAgain: true };
    permissionRequestResponse = { granted: true, status: "granted", canAskAgain: true };
    androidCheckResult = true;
    androidRequestResult = "granted";
    registerPushCalls = [];
    refreshApprovalCalls = 0;
    notificationPermissions.resetNotificationModuleCacheForTests();
    deviceLinkPushBridge.resetDeviceLinkPushBridgeForTests();
  });

  it("never calls require('expo-notifications') or crashes when ExpoPushTokenManager is missing", async () => {
    const avail = notificationPermissions.getNotificationAvailability();
    assert.equal(avail.available, false);
    assert.equal(avail.pushTokensAvailable, false);
    assert.equal(avail.reason, "missing_native_module");
    assert.ok(avail.missingNativeModules.includes("ExpoPushTokenManager"));

    assert.equal(notificationPermissions.getExpoNotificationsModule(), null);
    assert.equal(expoNotificationsRequireCount, 0);

    // Permissions fall back gracefully to Android 13+ PermissionsAndroid
    androidCheckResult = false;
    const permDetails = await notificationPermissions.getNativeNotificationPermissionDetails();
    assert.equal(permDetails.state, "prompt");
    assert.equal(permDetails.nativeAvailable, false);

    // deviceLinkPushBridge falls back cleanly to Socket.IO mode
    let tapCount = 0;
    const detach = deviceLinkPushBridge.attachDeviceLinkPushHandlers({
      isAuthenticated: true,
      userId: "user-1",
      onApprovalNotificationTap: () => {
        tapCount += 1;
      },
    });
    assert.equal(deviceLinkPushBridge.getDeviceLinkPushBridgeStatus().mode, "socket_fallback");
    assert.equal(tapCount, 0);
    detach();

    const deniedRegRes = await pushRegistration.registerDevicePushIfPermitted("user-1");
    assert.equal(deniedRegRes.registered, false);
    assert.equal(deniedRegRes.reason, "permission_prompt");

    androidCheckResult = true;
    const regRes = await pushRegistration.registerDevicePushIfPermitted("user-1");
    assert.equal(regRes.registered, false);
    assert.equal(regRes.reason, "missing_native_module");
  });

  it("detects Expo Go on Android cleanly and keeps app functional without native push", () => {
    expoGoMode = true;
    presentNativeModules = new Set(["ExpoNotificationPermissionsModule"]);
    const avail = notificationPermissions.getNotificationAvailability();
    assert.equal(avail.available, false);
    assert.equal(avail.isExpoGo, true);
    assert.equal(avail.reason, "expo_go_unsupported");
    assert.equal(notificationPermissions.getExpoNotificationsModule(), null);
    assert.equal(expoNotificationsRequireCount, 0);
  });

  it("handles permission denial and blocked states cleanly with structured results", async () => {
    presentNativeModules = new Set([
      "ExpoPushTokenManager",
      "ExpoNotificationPermissionsModule",
      "ExpoNotificationsEmitter",
      "ExpoNotificationsHandlerModule",
      "ExpoNotificationChannelManager",
      "ExpoNotificationScheduler",
      "NotificationsServerRegistrationModule",
      "ExpoNotificationCategoriesModule",
      "ExpoNotificationPresenter",
      "ExpoBadgeModule",
    ]);
    throwOnRequireExpoNotifications = false;

    permissionStatusResponse = { granted: false, status: "denied", canAskAgain: false };
    const checked = await notificationPermissions.getNativeNotificationPermissionDetails();
    assert.equal(checked.state, "blocked");
    assert.equal(checked.granted, false);
    assert.equal(checked.canAskAgain, false);
    assert.equal(checked.nativeAvailable, true);

    permissionRequestResponse = { granted: false, status: "denied", canAskAgain: true };
    const reqDenied = await notificationPermissions.requestNativeNotificationPermissionDetails();
    assert.equal(reqDenied.state, "denied");
    assert.equal(reqDenied.granted, false);

    permissionRequestResponse = { granted: true, status: "granted", canAskAgain: true };
    const reqGranted = await notificationPermissions.requestNativeNotificationPermissionDetails();
    assert.equal(reqGranted.state, "granted");
    assert.equal(reqGranted.granted, true);
    assert.ok(channelCalls >= 1);
  });

  it("gates push registration on physical devices & auth, prevents duplicate listeners, and cleans up", async () => {
    presentNativeModules = new Set([
      "ExpoPushTokenManager",
      "ExpoNotificationPermissionsModule",
      "ExpoNotificationsEmitter",
      "ExpoNotificationsHandlerModule",
      "ExpoNotificationChannelManager",
      "ExpoNotificationScheduler",
      "NotificationsServerRegistrationModule",
      "ExpoNotificationCategoriesModule",
      "ExpoNotificationPresenter",
      "ExpoBadgeModule",
    ]);
    throwOnRequireExpoNotifications = false;
    permissionStatusResponse = { granted: true, status: "granted", canAskAgain: true };

    // Unauthenticated call refuses listener attach
    const unauthCleanup = deviceLinkPushBridge.attachDeviceLinkPushHandlers({
      isAuthenticated: false,
      userId: null,
    });
    assert.equal(deviceLinkPushBridge.getDeviceLinkPushBridgeStatus().mode, "unauthenticated");
    assert.equal(listenerAdds, 0);
    unauthCleanup();

    // Authenticated attach registers listener ONCE even if invoked twice
    let taps = 0;
    const cleanup1 = deviceLinkPushBridge.attachDeviceLinkPushHandlers({
      isAuthenticated: true,
      userId: "user-1",
      onApprovalNotificationTap: () => {
        taps += 1;
      },
    });
    const cleanup2 = deviceLinkPushBridge.attachDeviceLinkPushHandlers({
      isAuthenticated: true,
      userId: "user-1",
      onApprovalNotificationTap: () => {
        taps += 1;
      },
    });
    assert.equal(listenerAdds, 1);
    assert.equal(deviceLinkPushBridge.getDeviceLinkPushBridgeStatus().mode, "native_push");

    // Allow microtask for cold-start getLastNotificationResponseAsync to resolve
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(taps, 1);
    assert.equal(refreshApprovalCalls, 1);

    cleanup2();
    cleanup1();
    assert.equal(listenerRemoves, 1);

    // Emulator blocks remote token registration gracefully without crashing
    physicalDevice = false;
    notificationPermissions.resetNotificationModuleCacheForTests();
    const emuReg = await pushRegistration.registerDevicePushIfPermitted("user-1");
    assert.equal(emuReg.registered, false);
    assert.equal(emuReg.reason, "physical_device_required");

    // Physical device registers push endpoint cleanly
    physicalDevice = true;
    notificationPermissions.resetNotificationModuleCacheForTests();
    const physReg = await pushRegistration.registerDevicePushIfPermitted("user-1");
    assert.equal(physReg.registered, true);
    assert.equal(physReg.provider, "expo");
    assert.equal(registerPushCalls.length, 1);
  });

  it("verifies _layout.tsx gates attachDeviceLinkPushHandlers on auth and Android manifest defines default channel", () => {
    const layoutSrc = fs.readFileSync(path.join(APP_DIR, "src/app/_layout.tsx"), "utf8");
    const appJson = JSON.parse(fs.readFileSync(path.join(APP_DIR, "app.json"), "utf8"));
    const manifest = fs.readFileSync(
      path.join(APP_DIR, "android/app/src/main/AndroidManifest.xml"),
      "utf8",
    );

    assert.match(layoutSrc, /if\s*\(authed\s*!==\s*true\)\s*return;/);
    assert.match(layoutSrc, /attachDeviceLinkPushHandlers\(\{[\s\S]*?isAuthenticated:\s*true/);
    const notifPermSrc = fs.readFileSync(
      path.join(APP_DIR, "src/lib/notifications/notificationPermissions.ts"),
      "utf8",
    );
    const pushBridgeSrc = fs.readFileSync(
      path.join(APP_DIR, "src/lib/notifications/deviceLinkPushBridge.ts"),
      "utf8",
    );
    const pushRegSrc = fs.readFileSync(
      path.join(APP_DIR, "src/lib/notifications/pushRegistration.ts"),
      "utf8",
    );
    for (const [label, src] of [
      ["notificationPermissions.ts", notifPermSrc],
      ["deviceLinkPushBridge.ts", pushBridgeSrc],
      ["pushRegistration.ts", pushRegSrc],
      ["_layout.tsx", layoutSrc],
    ]) {
      const nonLiteralRequires = [...src.matchAll(/\brequire\s*\(\s*([^'"`\s][^)]*)\)/g)];
      assert.equal(
        nonLiteralRequires.length,
        0,
        `${label} must only call require() with static string literals`,
      );
    }
    assert.ok(
      appJson.expo.plugins.some(
        (p) =>
          (Array.isArray(p) && p[0] === "expo-notifications" && p[1]?.defaultChannel === "default") ||
          p === "expo-notifications",
      ),
    );
    assert.match(
      manifest,
      /com\.google\.firebase\.messaging\.default_notification_channel_id" android:value="default"/,
    );
  });
});
