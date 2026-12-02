import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = reqFromApp("axios");
const OUT_DIR = "/tmp/chatty-api-url-test-out";

function compileClientModule() {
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
      path.join(APP_DIR, "src/lib/storage/authState.ts"),
      path.join(APP_DIR, "src/lib/storage/tokenStorage.ts"),
      path.join(APP_DIR, "src/lib/storage/appLockStorage.ts"),
      path.join(APP_DIR, "src/lib/api/client.ts"),
    ],
    { cwd: APP_DIR },
  );
}

function loadClientWithPlatform({
  os = "ios",
  isDevice = false,
  hostUri = "",
  envUrl = "",
  nodeEnv = "development",
}) {
  const savedEnvUrl = process.env.EXPO_PUBLIC_API_URL;
  const savedNodeEnv = process.env.NODE_ENV;
  const savedDev = globalThis.__DEV__;

  if (envUrl) process.env.EXPO_PUBLIC_API_URL = envUrl;
  else delete process.env.EXPO_PUBLIC_API_URL;
  process.env.NODE_ENV = nodeEnv;
  globalThis.__DEV__ = nodeEnv !== "production";

  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "react-native") {
      return { Platform: { OS: os } };
    }
    if (request === "expo-device") {
      return { isDevice };
    }
    if (request === "expo-constants") {
      return { expoConfig: { hostUri } };
    }
    if (request === "expo-secure-store") {
      return {
        getItemAsync: async () => null,
        setItemAsync: async () => {},
        deleteItemAsync: async () => {},
      };
    }
    if (request === "@react-native-async-storage/async-storage") {
      return {
        default: {
          getItem: async () => null,
          setItem: async () => {},
          removeItem: async () => {},
        },
      };
    }
    if (request === "axios") {
      return axiosMod;
    }
    return origLoad.call(this, request, parent, isMain);
  };

  try {
    const targetPath = path.join(OUT_DIR, "lib/api/client.js");
    for (const k of Object.keys(reqFromApp.cache)) {
      if (k.startsWith(OUT_DIR)) delete reqFromApp.cache[k];
    }
    delete requireCacheSafe(targetPath);
    return reqFromApp(targetPath);
  } finally {
    Module._load = origLoad;
    if (savedEnvUrl !== undefined) process.env.EXPO_PUBLIC_API_URL = savedEnvUrl;
    else delete process.env.EXPO_PUBLIC_API_URL;
    if (savedNodeEnv !== undefined) process.env.NODE_ENV = savedNodeEnv;
    else delete process.env.NODE_ENV;
    globalThis.__DEV__ = savedDev;
  }
}

function requireCacheSafe(p) {
  try {
    delete reqFromApp.cache[reqFromApp.resolve(p)];
  } catch {}
}

test("React Native API BASE_URL & credentials platform resolution", async () => {
  compileClientModule();
  try {
    const androidEmu = loadClientWithPlatform({ os: "android", isDevice: false });
    assert.equal(androidEmu.BASE_URL, "http://10.0.2.2:8080/api/v1");
    assert.equal(androidEmu.api.defaults.withCredentials, false);

    const androidLocalOverride = loadClientWithPlatform({
      os: "android",
      isDevice: false,
      envUrl: "http://localhost:8080/api/v1",
    });
    assert.equal(androidLocalOverride.BASE_URL, "http://10.0.2.2:8080/api/v1");

    const iosSim = loadClientWithPlatform({ os: "ios", isDevice: false });
    assert.equal(iosSim.BASE_URL, "http://localhost:8080/api/v1");
    assert.equal(iosSim.api.defaults.withCredentials, false);

    const physicalDev = loadClientWithPlatform({
      os: "android",
      isDevice: true,
      hostUri: "192.168.1.44:8081",
    });
    assert.equal(physicalDev.BASE_URL, "http://192.168.1.44:8080/api/v1");
    assert.equal(physicalDev.api.defaults.withCredentials, false);

    const webDev = loadClientWithPlatform({ os: "web", isDevice: false });
    assert.equal(webDev.BASE_URL, "http://localhost:8080/api/v1");
    assert.equal(webDev.api.defaults.withCredentials, true);

    const prodBuild = loadClientWithPlatform({
      os: "ios",
      isDevice: true,
      nodeEnv: "production",
    });
    assert.equal(
      prodBuild.BASE_URL,
      "https://chatty-backend-2l2t.onrender.com/api/v1",
    );

    // Verify request interceptor attaches X-Device-Id & X-Client-Platform on every request
    const capturedHeaders = [];
    for (const [osName, expectedPlat] of [
      ["android", "mobile"],
      ["ios", "mobile"],
      ["web", "web"],
    ]) {
      const mod = loadClientWithPlatform({ os: osName, isDevice: false });
      mod.api.defaults.adapter = async (cfg) => {
        capturedHeaders.push({
          os: osName,
          deviceId: cfg.headers["X-Device-Id"] ?? cfg.headers["x-device-id"],
          platform:
            cfg.headers["X-Client-Platform"] ?? cfg.headers["x-client-platform"],
        });
        return { data: { ok: true }, status: 200, statusText: "OK", headers: {}, config: cfg };
      };
      await mod.api.get("/auth/check");
      const entry = capturedHeaders[capturedHeaders.length - 1];
      assert.ok(entry.deviceId && entry.deviceId.length >= 8, `Missing X-Device-Id on ${osName}`);
      assert.equal(entry.platform, expectedPlat);
    }
  } finally {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  }
});
