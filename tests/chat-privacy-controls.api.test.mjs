import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-chat-privacy-api-${process.pid}`);
const requireFromApp = createRequire(path.join(APP_DIR, "package.json"));
const ts = requireFromApp("typescript");
const requests = [];
let originalLoad;
let privacyApi;
let notificationsApi;

const api = {
  post: (url, body, config) => request("POST", url, body, config),
  delete: (url, config) => request("DELETE", url, undefined, config),
};

function request(method, url, body, config) {
  requests.push({ method, url, body, config });
  return Promise.resolve({
    data: {
      success: true,
      data: {
        unlockToken: "test-chat-token",
        scope: body?.scope || "app",
        expiresIn: 300,
        appLockEnabled: false,
        appLockTimeout: "immediately",
        mutedConversations: url.includes("/mute") ? [body?.targetId || "user-1"] : [],
        mutedGroups: [],
      },
    },
  });
}

before(() => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const file of ["lib/api/privacy.api.ts", "lib/api/notifications.api.ts"]) {
    const source = fs.readFileSync(path.join(APP_DIR, "src", file), "utf8");
    const output = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText;
    const target = path.join(OUT_DIR, file.replace(/\.ts$/, ".js"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, output);
  }

  originalLoad = Module._load;
  Module._load = function (requestName, parent, isMain) {
    if (parent?.filename.startsWith(OUT_DIR)) {
      if (requestName === "./client") return { api };
      if (requestName === "react-native") return { Platform: { OS: "ios" } };
      if (requestName === "../storage/appLockStorage") {
        return { appLockStorage: { getOrCreateDeviceId: async () => "device-1" } };
      }
    }
    return originalLoad.call(this, requestName, parent, isMain);
  };

  const requireOut = createRequire(path.join(OUT_DIR, "package.json"));
  privacyApi = requireOut("./lib/api/privacy.api.js").privacyApi;
  notificationsApi = requireOut("./lib/api/notifications.api.js").notificationsApi;
});

after(() => {
  Module._load = originalLoad;
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
});

it("configures and verifies a conversation PIN without enabling global App Lock", async () => {
  requests.length = 0;
  const setup = await privacyApi.setupLockPin({ pin: "0427", scope: "chat" });
  assert.equal(setup.appLockEnabled, false);
  assert.equal(requests[0].url, "/users/lock/setup");
  assert.equal(requests[0].body.scope, "chat");
  assert.equal(requests[0].body.deviceId, "device-1");

  await privacyApi.verifyLockPin({ pin: "0427", scope: "app" }, { deviceScoped: false });
  assert.equal(requests[1].url, "/users/lock/verify");
  assert.equal(requests[1].body.scope, "app");
  assert.equal(requests[1].body.deviceId, undefined);
  assert.equal(requests[1].config.headers["X-Device-Id"], undefined);
});

it("mutes and unmutes only the selected user or group using the supported API", async () => {
  requests.length = 0;
  await notificationsApi.muteTarget("user-1", "user");
  await notificationsApi.muteTarget("group-1", "group");
  await notificationsApi.unmuteTarget("user-1", "user");
  await notificationsApi.unmuteTarget("group-1", "group");

  assert.deepEqual(
    requests.map(({ method, url, body, config }) => ({
      method,
      url,
      body: method === "DELETE" ? config.data : body,
    })),
    [
      { method: "POST", url: "/settings/notifications/mute", body: { targetId: "user-1", type: "user" } },
      { method: "POST", url: "/settings/notifications/mute", body: { targetId: "group-1", type: "group" } },
      { method: "DELETE", url: "/settings/notifications/mute", body: { targetId: "user-1", type: "user" } },
      { method: "DELETE", url: "/settings/notifications/mute", body: { targetId: "group-1", type: "group" } },
    ],
  );
});
