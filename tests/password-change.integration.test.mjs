import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-app-pwchange-test-${process.pid}`);
const requireFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = requireFromApp("axios");

const makeJwt = (payload) => {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

const waitTick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

describe("Password Change Frontend Integration & Token Rotation", () => {
  let server;
  let state;
  let calls = [];
  let tokenStorage;
  let authState;
  let authApi;
  let clientMod;
  let unauthorizedCount = 0;

  before(async () => {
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
        path.join(APP_DIR, "src/lib/sessions/deviceInfo.ts"),
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/api/auth.api.ts"),
      ],
      { stdio: "inherit" },
    );

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = raw ? JSON.parse(raw) : {};
      calls.push({ method: req.method, path: url.pathname, body, headers: req.headers });

      const send = (status, payload) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      const checkBearer = () => {
        const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
        return token === state.validAccessToken;
      };

      if (url.pathname === "/api/v1/auth/change-password" && req.method === "PATCH") {
        if (!checkBearer()) {
          return send(401, { success: false, message: "Session invalidated. Please sign in again." });
        }
        if (body.currentPassword !== state.password) {
          return send(401, { success: false, message: "Current password is incorrect." });
        }
        state.password = body.newPassword;
        state.tokenVersion += 1;
        state.sessions = state.sessions.filter((s) => s.current);
        if (state.omitReplacementTokens) {
          return send(200, { statusCode: 200, success: true, data: null, message: "Password changed successfully." });
        }
        state.validAccessToken = makeJwt({
          id: "u1",
          sessionId: state.currentSessionId,
          tokenVersion: state.tokenVersion,
        });
        state.validRefreshToken = `refresh-v${state.tokenVersion}`;
        return send(200, {
          statusCode: 200,
          success: true,
          message: "Password changed successfully.",
          data: {
            token: {
              accessToken: state.validAccessToken,
              refreshToken: state.validRefreshToken,
            },
          },
        });
      }

      if (url.pathname === "/api/v1/auth/refresh" && req.method === "POST") {
        const rt = body.refreshToken || req.headers["x-refresh-token"];
        if (!rt || rt !== state.validRefreshToken) {
          return send(401, { success: false, message: "Session invalidated. Please sign in again." });
        }
        state.refreshSeq += 1;
        state.validAccessToken = makeJwt({
          id: "u1",
          sessionId: state.currentSessionId,
          tokenVersion: state.tokenVersion,
          seq: state.refreshSeq,
        });
        state.validRefreshToken = `refresh-v${state.tokenVersion}-r${state.refreshSeq}`;
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            token: {
              accessToken: state.validAccessToken,
              refreshToken: state.validRefreshToken,
            },
          },
        });
      }

      if (!checkBearer()) {
        return send(401, { success: false, message: "Session invalidated. Please sign in again." });
      }

      if (url.pathname === "/api/v1/auth/check" && req.method === "GET") {
        return send(200, {
          statusCode: 200,
          success: true,
          data: {
            id: "u1",
            twoFactorEnabled: true,
            loginAlerts: true,
            account: { id: "u1", twoFactorEnabled: true },
          },
        });
      }

      if (url.pathname === "/api/v1/auth/sessions" && req.method === "GET") {
        return send(200, {
          statusCode: 200,
          success: true,
          data: { sessions: state.sessions },
        });
      }

      return send(404, { success: false, message: "Not found" });
    });

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${server.address().port}/api/v1`;

    const secureMap = new Map();
    const asyncMap = new Map();
    const originalLoad = Module._load;
    Module._load = function (request) {
      if (request === "react-native") return { Platform: { OS: "ios" } };
      if (request === "expo-device") {
        return {
          manufacturer: "Apple",
          modelName: "iPhone",
          deviceName: "iPhone",
          osName: "iOS",
          osVersion: "18.0",
          deviceType: 1,
          DeviceType: { UNKNOWN: 0, PHONE: 1, TABLET: 2, DESKTOP: 3, TV: 4 },
        };
      }
      if (request === "expo-constants") {
        return { default: { expoConfig: { version: "1.0.0" } }, __esModule: true };
      }
      if (request === "expo-secure-store") {
        return {
          getItemAsync: async (k) => secureMap.get(k) ?? null,
          setItemAsync: async (k, v) => {
            secureMap.set(k, v);
          },
          deleteItemAsync: async (k) => {
            secureMap.delete(k);
          },
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        return {
          default: {
            getItem: async (k) => asyncMap.get(k) ?? null,
            setItem: async (k, v) => {
              asyncMap.set(k, v);
            },
            removeItem: async (k) => {
              asyncMap.delete(k);
            },
          },
        };
      }
      if (request === "axios") return axiosMod;
      return originalLoad.apply(this, arguments);
    };

    const req = createRequire(import.meta.url);
    tokenStorage = req(path.join(OUT_DIR, "lib/storage/tokenStorage.js")).tokenStorage;
    authState = req(path.join(OUT_DIR, "lib/storage/authState.js")).authState;
    clientMod = req(path.join(OUT_DIR, "lib/api/client.js"));
    authApi = req(path.join(OUT_DIR, "lib/api/auth.api.js")).authApi;

    clientMod.setUnauthorizedHandler(() => {
      unauthorizedCount += 1;
    });
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    calls = [];
    const sid = "507f1f77bcf86cd799439021";
    const access = makeJwt({ id: "u1", sessionId: sid, tokenVersion: 0 });
    state = {
      password: "Password123!",
      currentSessionId: sid,
      tokenVersion: 0,
      refreshSeq: 0,
      omitReplacementTokens: false,
      validAccessToken: access,
      validRefreshToken: "refresh-v0",
      sessions: [
        { id: sid, device: "iPhone", current: true },
        { id: "507f1f77bcf86cd799439022", device: "Web Chrome", current: false },
      ],
    };
    await tokenStorage.setTokens({
      accessToken: state.validAccessToken,
      refreshToken: state.validRefreshToken,
    });
    authState.set(true);
  });

  it("saves replacement tokens on changePassword and keeps subsequent getSecurityStatus & getSessions authenticated", async () => {
    const oldAccess = await tokenStorage.get();
    const oldRefresh = await tokenStorage.getRefreshToken();
    const unauthBefore = unauthorizedCount;

    const res = await authApi.changePassword({
      currentPassword: "Password123!",
      newPassword: "Password456!",
      confirmPassword: "Password456!",
    });

    assert.equal(res.reauthRequired, false);
    assert.equal(authState.get(), true);
    assert.equal(unauthorizedCount, unauthBefore);

    const newAccess = await tokenStorage.get();
    const newRefresh = await tokenStorage.getRefreshToken();
    assert.notEqual(newAccess, oldAccess);
    assert.notEqual(newRefresh, oldRefresh);

    const [sec, sessions] = await Promise.all([
      authApi.getSecurityStatus(),
      authApi.getSessions(),
    ]);
    assert.equal(sec.twoFactorEnabled, true);
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].current, true);
    assert.equal(calls.filter((c) => c.path === "/api/v1/auth/refresh").length, 0);
  });

  it("preserves session on 401 wrong current password, and rotates concurrent requests with new refresh token", async () => {
    const unauthBefore = unauthorizedCount;
    await assert.rejects(
      () =>
        authApi.changePassword({
          currentPassword: "WrongPassword!",
          newPassword: "Password456!",
          confirmPassword: "Password456!",
        }),
      (e) => e?.response?.status === 401,
    );
    assert.equal(unauthorizedCount, unauthBefore);
    assert.equal(authState.get(), true);

    // Valid password change followed by expired access token -> concurrent requests rotate with NEW refresh token
    await authApi.changePassword({
      currentPassword: "Password123!",
      newPassword: "Password456!",
      confirmPassword: "Password456!",
    });
    await tokenStorage.set("expired-after-pwchange");

    const [sec, sessions] = await Promise.all([
      authApi.getSecurityStatus(),
      authApi.getSessions(),
    ]);
    await waitTick(10);
    assert.equal(sec.twoFactorEnabled, true);
    assert.equal(sessions.length, 1);
    assert.equal(calls.filter((c) => c.path === "/api/v1/auth/refresh").length, 1);
    assert.equal(authState.get(), true);
  });

  it("marks reauthRequired and clears credentials cleanly when a backend omits replacement tokens", async () => {
    state.omitReplacementTokens = true;
    const res = await authApi.changePassword({
      currentPassword: "Password123!",
      newPassword: "Password456!",
      confirmPassword: "Password456!",
    });
    assert.equal(res.reauthRequired, true);
    assert.equal(authState.get(), false);
    assert.equal(await tokenStorage.get(), null);
    assert.equal(await tokenStorage.getRefreshToken(), null);
  });
});
