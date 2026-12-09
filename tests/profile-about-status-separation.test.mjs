import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const APP_DIR = path.resolve(import.meta.dirname, "..");

test("Mobile App About vs Custom Status Data Separation & Real-Time Sync Suite", async (t) => {
  const userApiSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/api/user.api.ts"),
    "utf8",
  );
  const profileScreenSrc = fs.readFileSync(
    path.join(APP_DIR, "src/app/settings/profile.tsx"),
    "utf8",
  );
  const settingsScreenSrc = fs.readFileSync(
    path.join(APP_DIR, "src/app/settings.tsx"),
    "utf8",
  );
  const notifSocketSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
    "utf8",
  );
  const contactsStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/contacts/contactsStore.ts"),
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

  await t.test("1. user.api.ts NEVER aliases status into bio and preserves explicit empty cleared values", () => {
    // Regression check for root cause: bio mapping must NOT contain "status"
    assert.equal(/bio:\s*\[[^\]]*"status"/.test(userApiSrc), false);
    assert.match(userApiSrc, /bio:\s*\["bio", "about", "description"\]/);
    assert.match(userApiSrc, /customStatus:\s*\["customStatus", "custom_status"\]/);
    assert.match(userApiSrc, /"customStatus"/);
    assert.match(userApiSrc, /allowExplicitClear/);
    assert.match(userApiSrc, /mergeDefined\(fullProfile, u, true\)/);
  });

  await t.test("2. profile.tsx separates About (bio) and Status (customStatus) state, validation, UI, and live socket refresh", () => {
    assert.match(profileScreenSrc, /bio:\s*string;/);
    assert.match(profileScreenSrc, /customStatus:\s*string;/);
    assert.match(profileScreenSrc, /const STATUS_MAX = 120/);
    assert.match(profileScreenSrc, /label="About me"/);
    assert.match(profileScreenSrc, /label="Custom status"/);
    assert.match(profileScreenSrc, /onUserProfileUpdated/);
  });

  await t.test("3. notificationSocket, settings.tsx, contactsStore, contact/[userId], and chat-info separate About and Status cleanly", () => {
    assert.match(notifSocketSrc, /case "user:profile-updated":/);
    assert.match(notifSocketSrc, /onUserProfileUpdated\?\.\(\{ userId \}\)/);
    assert.match(settingsScreenSrc, /onUserProfileUpdated/);
    assert.match(contactsStoreSrc, /onUserProfileUpdated\(\{ userId \}\)/);
    assert.match(contactDetailSrc, /ContactSectionTitle title="About"/);
    assert.match(contactDetailSrc, /ContactSectionTitle title="Status"/);
    assert.match(chatInfoSrc, /peer\.bio/);
    assert.match(chatInfoSrc, /peer\.customStatus/);
  });
});
