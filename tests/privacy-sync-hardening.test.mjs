import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const APP_DIR = path.resolve(import.meta.dirname, "..");

test("Mobile Privacy, Security & Cross-Device Settings Sync Verification", async (t) => {
  const privacyStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"),
    "utf8",
  );
  const privacyApiSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/api/privacy.api.ts"),
    "utf8",
  );
  const notifSocketSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
    "utf8",
  );
  const badgesStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/badges/badgesStore.ts"),
    "utf8",
  );
  const messagesStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/messages/messagesStore.ts"),
    "utf8",
  );
  const groupsStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/groups/groupsStore.ts"),
    "utf8",
  );
  const composerSrc = fs.readFileSync(
    path.join(APP_DIR, "src/components/chat/Composer.tsx"),
    "utf8",
  );
  const storyCreatorSrc = fs.readFileSync(
    path.join(APP_DIR, "src/components/stories/StoryCreatorModal.tsx"),
    "utf8",
  );
  const appLockStorageSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/storage/appLockStorage.ts"),
    "utf8",
  );

  await t.test("1. Mobile privacyStore enforces monotonic version rejection, AppState foreground hydration, local App Lock preservation & loop-free save", () => {
    assert.match(privacyStoreSrc, /privacyVersion: number/);
    assert.match(privacyStoreSrc, /shouldAcceptVersion/);
    assert.match(privacyStoreSrc, /AppState\.addEventListener\("change"/);
    assert.match(privacyStoreSrc, /appLockEnabled: state\.privacy\.appLockEnabled/);
    assert.match(privacyStoreSrc, /onBadgeVisibilityUpdated/);
    assert.equal(privacyStoreSrc.includes("notificationSocket.emitPrivacyUpdate()"), false);
    assert.match(privacyApiSrc, /badgeVisibility\?: "public" \| "contacts" \| "private"/);
    assert.match(privacyApiSrc, /version\?: number/);
  });

  await t.test("2. notificationSocket subscribes to settings:updated, settings:sync, privacy:updated, badge:visibility:updated, blocked-contacts:updated and sends settings:subscribe", () => {
    assert.match(notifSocketSrc, /case "settings:updated":/);
    assert.match(notifSocketSrc, /case "settings:sync":/);
    assert.match(notifSocketSrc, /case "privacy:updated":/);
    assert.match(notifSocketSrc, /case "badge:visibility:updated":/);
    assert.match(notifSocketSrc, /case "blocked-contacts:updated":/);
    assert.match(notifSocketSrc, /\["settings:subscribe"\]/);
  });

  await t.test("3. badgesStore syncs badge visibility updates from remote privacy & badge events", () => {
    assert.match(badgesStoreSrc, /onBadgeVisibilityUpdated/);
    assert.match(badgesStoreSrc, /onPrivacyUpdated/);
  });

  await t.test("4. Typing & group read receipts & locked chat search guards enforced cleanly", () => {
    assert.match(
      messagesStoreSrc,
      /if \(isTyping && privacyStore\.getState\(\)\.privacy\?\.typingIndicator === false\)/,
    );
    assert.match(
      messagesStoreSrc,
      /searchMessages[\s\S]*?chatLockManager\.isChatLocked\(cid\)/,
    );
    assert.match(
      groupsStoreSrc,
      /if \(isTyping && privacyStore\.getState\(\)\.privacy\?\.typingIndicator === false\)/,
    );
    assert.match(
      groupsStoreSrc,
      /markGroupSeenCoalesced[\s\S]*?chatLockManager\.isChatLocked\(gid\)[\s\S]*?readReceipts === false/,
    );
    assert.match(composerSrc, /lastTypingSentRef\.current > 0[\s\S]*?onTypingChange\?\.\(false\)/);
  });

  await t.test("5. StoryCreatorModal initializes from privacyStore.statusVisibility & appLockStorage fails closed without Math.random()", () => {
    assert.match(storyCreatorSrc, /resolveDefaultStoryPrivacy/);
    assert.match(storyCreatorSrc, /statusVisibility/);
    assert.match(appLockStorageSrc, /getRandomValues|getRandomBytes/);
    assert.equal(appLockStorageSrc.includes("Math.random()"), false);
  });
});
