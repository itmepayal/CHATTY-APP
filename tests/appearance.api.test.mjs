import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-appearance-api-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const ts = reqFromApp("typescript");
const calls = [];
let serverAppearance = {
  theme: "coffee",
  fontSize: "lg",
  bubbleStyle: "soft",
  density: "compact",
  showTimestamps: false,
  timeFormat: "24h",
  version: 3,
  updatedAt: "2026-12-11T12:00:00.000Z",
};
const api = {
  get: async (url) => {
    calls.push(["GET", url]);
    return { data: { success: true, data: { appearance: { ...serverAppearance }, version: serverAppearance.version, updatedAt: serverAppearance.updatedAt } } };
  },
  patch: async (url, body) => {
    calls.push(["PATCH", url, body]);
    serverAppearance = { ...serverAppearance, ...body, version: serverAppearance.version + 1 };
    return { data: { success: true, data: { appearance: { ...serverAppearance }, version: serverAppearance.version, updatedAt: serverAppearance.updatedAt } } };
  },
};

let originalLoad;
let appearanceApi;
let normalizeAppearance;

before(() => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const source = fs.readFileSync(path.join(APP_DIR, "src/lib/api/appearance.api.ts"), "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  fs.writeFileSync(path.join(OUT_DIR, "appearance.api.js"), output);

  originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === "./client" && parent?.filename.endsWith("appearance.api.js")) return { api };
    if (request === "../../theme/themes" && parent?.filename.endsWith("appearance.api.js")) {
      return { themes: { light: {}, coffee: {}, brand: {}, winter: {} } };
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  ({ appearanceApi, normalizeAppearance } = createRequire(path.join(OUT_DIR, "appearance.api.js"))("./appearance.api.js"));
});

after(() => {
  Module._load = originalLoad;
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
});

it("normalizes supported backend themes and rejects unknown themes", () => {
  assert.equal(normalizeAppearance({ theme: "coffee" }).theme, "coffee");
  assert.equal(normalizeAppearance({ theme: "winter" }).theme, "winter");
  assert.equal(normalizeAppearance({ theme: "missing" }), null);
});

it("reads and updates the shared account appearance endpoint", async () => {
  const initial = await appearanceApi.get();
  assert.deepEqual(
    [initial.fontSize, initial.bubbleStyle, initial.density, initial.showTimestamps, initial.timeFormat, initial.version],
    ["lg", "soft", "compact", false, "24h", 3],
  );
  const updated = await appearanceApi.update({ fontSize: "sm" });
  assert.equal(updated.fontSize, "sm");
  assert.equal(updated.bubbleStyle, "soft");
  assert.equal(updated.version, 4);
  assert.deepEqual(calls, [
    ["GET", "/users/appearance"],
    ["PATCH", "/users/appearance", { fontSize: "sm" }],
  ]);
});
