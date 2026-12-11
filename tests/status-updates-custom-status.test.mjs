import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const APP_DIR = path.resolve(import.meta.dirname, "..");

test("Mobile Status Updates & Custom Status Privacy Consolidation", async (t) => {
  const privacyScreenSrc = fs.readFileSync(
    path.join(APP_DIR, "src/app/settings/privacy.tsx"),
    "utf8",
  );
  const privacyApiSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/api/privacy.api.ts"),
    "utf8",
  );
  const privacyStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"),
    "utf8",
  );
  const contactDetailSrc = fs.readFileSync(
    path.join(APP_DIR, "src/app/contact/[userId].tsx"),
    "utf8",
  );
  const chatInfoSrc = fs.readFileSync(
    path.join(APP_DIR, "src/app/chat-info/[id].tsx"),
    "utf8",
  );

  const privacyStatusSrc = fs.readFileSync(
    path.join(APP_DIR, "src/app/settings/privacy-status.tsx"),
    "utf8",
  );
  const privacyConfigSrc = fs.readFileSync(
    path.join(APP_DIR, "src/components/privacy/privacyConfig.ts"),
    "utf8",
  );
  const privacyPhotoSrc = fs.readFileSync(
    path.join(APP_DIR, "src/app/settings/privacy-profile-photo.tsx"),
    "utf8",
  );
  const privacyAboutSrc = fs.readFileSync(
    path.join(APP_DIR, "src/app/settings/privacy-about.tsx"),
    "utf8",
  );

  await t.test("1. Privacy screen removes duplicate Custom Status row and preserves Profile visibility + Status Updates", () => {
    assert.equal(privacyScreenSrc.includes("customStatusVisibility"), false);
    assert.equal(privacyScreenSrc.includes("customStatusExceptions"), false);
    assert.match(privacyScreenSrc, /\/settings\/privacy-profile-photo/);
    assert.match(privacyScreenSrc, /\/settings\/privacy-about/);
    assert.match(privacyScreenSrc, /\/settings\/privacy-status/);
    assert.match(privacyPhotoSrc, /privacyKey="profilePhotoVisibility"/);
    assert.match(privacyAboutSrc, /privacyKey="aboutVisibility"/);
    assert.match(privacyStatusSrc, /title="Status updates"/);
    assert.match(privacyConfigSrc, /value:\s*"contacts"/);
    assert.match(privacyConfigSrc, /value:\s*"contacts_except"/);
    assert.match(privacyConfigSrc, /value:\s*"only_share_with"/);
    assert.match(privacyStatusSrc, /"statusExceptions"/);
    assert.match(privacyStatusSrc, /"statusIncluded"/);
  });

  await t.test("2. privacy.api.ts and privacyStore.ts remove obsolete customStatusVisibility/Exceptions and normalize statusVisibility", () => {
    assert.equal(privacyApiSrc.includes("customStatusVisibility"), false);
    assert.equal(privacyApiSrc.includes("customStatusExceptions"), false);
    assert.equal(privacyStoreSrc.includes("customStatusExceptions"), false);

    // Transpile and run normalizePrivacySettings from privacy.api.ts
    const outDir = path.join(os.tmpdir(), `chatty-privacy-api-test-${process.pid}`);
    fs.rmSync(outDir, { recursive: true, force: true });
    try {
      execFileSync(
        path.join(APP_DIR, "node_modules/.bin/tsc"),
        [
          "--ignoreConfig",
          "--outDir",
          outDir,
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
          path.join(APP_DIR, "src/lib/api/privacy.api.ts"),
        ],
        { cwd: APP_DIR },
      );

      const originalLoad = Module._load;
      const req = createRequire(import.meta.url);
      Module._load = function patched(request, parent, isMain) {
        if (request === "react-native") return { Platform: { OS: "android" } };
        if (request.endsWith("/client") || request === "./client") return { api: {} };
        if (request.endsWith("/appLockStorage") || request.includes("appLockStorage")) {
          return { appLockStorage: { getOrCreateDeviceId: async () => "dev-1" } };
        }
        return originalLoad.call(this, request, parent, isMain);
      };
      try {
        const mod = req(path.join(outDir, "lib/api/privacy.api.js"));
        const normalized = mod.normalizePrivacySettings({
          aboutVisibility: "nobody",
          statusVisibility: "only_share_with",
          statusIncluded: ["u1", "u2"],
          statusExceptions: ["u3"],
          customStatusVisibility: "everyone",
          customStatusExceptions: ["u4"],
        });
        assert.equal(normalized.aboutVisibility, "nobody");
        assert.equal(normalized.statusVisibility, "only_share_with");
        assert.deepEqual(normalized.statusIncluded, ["u1", "u2"]);
        assert.deepEqual(normalized.statusExceptions, ["u3"]);
        assert.equal("customStatusVisibility" in normalized, false);
        assert.equal("customStatusExceptions" in normalized, false);
      } finally {
        Module._load = originalLoad;
      }
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });

  await t.test("3. Contact Info & Chat Info handle all Custom Status visibility states cleanly", () => {
    assert.match(contactDetailSrc, /ContactSectionTitle title="Status"/);
    assert.match(contactDetailSrc, /Status information is unavailable\./);
    assert.match(contactDetailSrc, /No custom status available\./);
    assert.match(contactDetailSrc, /Loading status…/);
    assert.match(contactDetailSrc, /Could not load status\./);
    assert.match(chatInfoSrc, /isCustomStatusRestricted/);
  });
});
