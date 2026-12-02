import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-calls-api-test-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = reqFromApp("axios");
const ts = reqFromApp("typescript");
const secureStore = new Map();
const requests = [];
const jwt = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.sig`;

let originalLoad;
let previousUrl;
let tokenStorage;
let callsApi;

before(async () => {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  for (const relative of [
    "lib/storage/authState.ts", "lib/storage/tokenStorage.ts", "lib/storage/appLockStorage.ts",
    "lib/api/client.ts", "lib/api/calls.api.ts",
  ]) {
    const sourcePath = path.join(APP_DIR, "src", relative);
    const outputPath = path.join(OUT_DIR, relative.replace(/\.ts$/, ".js"));
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, ts.transpileModule(fs.readFileSync(sourcePath, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText);
  }

  previousUrl = process.env.EXPO_PUBLIC_API_URL;
  process.env.EXPO_PUBLIC_API_URL = "http://127.0.0.1:9999/api/v1";

  originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "axios") return axiosMod;
    if (request === "react-native") return { Platform: { OS: "ios" }, AppState: { addEventListener: () => ({ remove() {} }) } };
    if (request === "expo-constants") return { default: { expoConfig: {} } };
    if (request === "expo-device") return { isDevice: true };
    if (request === "expo-secure-store") return { getItemAsync: async (key) => secureStore.get(key) ?? null, setItemAsync: async (key, value) => secureStore.set(key, value), deleteItemAsync: async (key) => secureStore.delete(key) };
    if (request === "@react-native-async-storage/async-storage") return { default: { getItem: async (key) => secureStore.get(key) ?? null, setItem: async (key, value) => secureStore.set(key, value), removeItem: async (key) => secureStore.delete(key) } };
    if (request === "expo-crypto") return { getRandomBytes: (length) => new Uint8Array(length) };
    if (request === "./messages.api" && parent?.filename.endsWith("calls.api.js")) return { unwrapData: (value) => value?.data ?? value };
    return originalLoad.call(this, request, parent, isMain);
  };
  const reqOut = createRequire(path.join(OUT_DIR, "package.json"));
  tokenStorage = reqOut("./lib/storage/tokenStorage.js").tokenStorage;
  callsApi = reqOut("./lib/api/calls.api.js").callsApi;
  const api = reqOut("./lib/api/client.js").api;
  api.defaults.adapter = async (config) => {
    const url = new URL(`${config.baseURL.replace(/\/+$/, "")}${config.url}`);
    const rawBody = config.data;
    const body = typeof rawBody === "string" ? JSON.parse(rawBody) : rawBody;
    requests.push({ method: config.method.toUpperCase(), path: url.pathname, query: { ...Object.fromEntries(url.searchParams), ...config.params }, body, authorization: config.headers.Authorization });
    let data = {};
    if (url.pathname === "/api/v1/calls/history") data = [{ id: "mongo-id", callId: "call-1", direction: "incoming", type: "audio", status: "missed", duration: 0, startedAt: "2026-12-02T01:00:00Z", endedAt: "2026-12-02T01:00:00Z", user: { id: "user-1", fullName: "Test User", avatar: "" } }];
    if (url.pathname === "/api/v1/calls/ice-servers") data = { iceServers: [{ urls: "stun:stun.example.test:3478" }], turnConfigured: false, turnOperational: false, credentialTtlSec: 300, warning: "TURN unavailable" };
    if (url.pathname === "/api/v1/calls/mark-seen") data = { modifiedCount: 1, remainingUnseen: 0 };
    if (url.pathname === "/api/v1/calls/call-1/telemetry") data = { recorded: true, qualitySummary: {} };
    if (url.pathname === "/api/v1/calls/translate") data = { translatedText: "Hola", provider: "test", sourceLang: "en", targetLang: "es" };
    if (url.pathname === "/api/v1/calls/history/call-1") data = { success: true, callId: "call-1" };
    if (url.pathname === "/api/v1/calls/history/bulk-delete") data = { success: true, count: 1, deletedIds: body?.callIds || [] };
    if (url.pathname === "/api/v1/calls/history/clear") data = { success: true, count: 1 };
    return { data: { success: true, data }, status: 200, statusText: "OK", headers: {}, config };
  };
  await tokenStorage.set(jwt);
});

after(async () => {
  Module._load = originalLoad;
  if (previousUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = previousUrl;
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
});

it("uses the eight primary Calls REST endpoints and normalizes server history", async () => {
  const history = await callsApi.getCallHistory({ page: 1, limit: 50 });
  assert.equal(history.items[0].id, "mongo-id");
  assert.equal(history.items[0].callId, "call-1");
  assert.equal(history.items[0].startedAt, "2026-12-02T01:00:00.000Z");
  await callsApi.deleteCallHistoryItem("call-1");
  await callsApi.bulkDeleteCallHistory(["call-1"]);
  await callsApi.clearCallHistory();
  assert.equal((await callsApi.markMissedCallsSeen()).remainingUnseen, 0);
  assert.equal((await callsApi.getIceServers())[0].urls, "stun:stun.example.test:3478");
  assert.equal((await callsApi.submitCallTelemetry("call-1", { rttMs: 42 })).recorded, true);
  assert.equal((await callsApi.translateCallCaption({ text: "Hello", sourceLang: "en", targetLang: "es" })).translatedText, "Hola");

  assert.deepEqual(requests.map(({ method, path }) => `${method} ${path}`), [
    "GET /api/v1/calls/history",
    "DELETE /api/v1/calls/history/call-1",
    "POST /api/v1/calls/history/bulk-delete",
    "DELETE /api/v1/calls/history/clear",
    "PATCH /api/v1/calls/mark-seen",
    "GET /api/v1/calls/ice-servers",
    "POST /api/v1/calls/call-1/telemetry",
    "POST /api/v1/calls/translate",
  ]);
  assert.equal(requests[0].query.page, 1);
  assert.deepEqual(requests[2].body, { callIds: ["call-1"] });
  assert.equal(requests[6].body.rttMs, 42);
  assert.equal(requests[7].body.text, "Hello");
  assert.ok(requests.every((request) => request.authorization === `Bearer ${jwt}`));
});
