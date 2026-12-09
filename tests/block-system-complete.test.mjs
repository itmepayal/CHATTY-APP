import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const APP_DIR = path.resolve(import.meta.dirname, "..");

test("Mobile Complete Block System: Contact Removal, Privacy Caches & Real-Time Sync Suite", async (t) => {
  const notifSocketSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/realtime/notificationSocket.ts"),
    "utf8",
  );
  const privacyStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/privacy/privacyStore.ts"),
    "utf8",
  );
  const contactsStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/contacts/contactsStore.ts"),
    "utf8",
  );
  const storiesStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/stories/storiesStore.ts"),
    "utf8",
  );
  const badgesStoreSrc = fs.readFileSync(
    path.join(APP_DIR, "src/lib/badges/badgesStore.ts"),
    "utf8",
  );
  const useContactsSrc = fs.readFileSync(
    path.join(APP_DIR, "src/hooks/useContacts.ts"),
    "utf8",
  );

  await t.test("1. notificationSocket supports contact:relationship-invalidated alongside contact:blocked & contact:removed", () => {
    assert.match(notifSocketSrc, /case "contact:relationship-invalidated":/);
    assert.match(notifSocketSrc, /onRelationshipInvalidated\?\.\(\{ userId \}\)/);
  });

  await t.test("2. contactsStore.purgeRelationshipCache scrubs profile caches, requests, chats, contacts & persists AsyncStorage cache", () => {
    assert.match(contactsStoreSrc, /purgeRelationshipCache\(/);
    assert.match(contactsStoreSrc, /incomingRequests:\s*prev\.incomingRequests\.filter/);
    assert.match(contactsStoreSrc, /outgoingRequests:\s*prev\.outgoingRequests\.filter/);
    assert.match(contactsStoreSrc, /isAboutRestricted:\s*true/);
    assert.match(contactsStoreSrc, /void saveUserCache\(state\.activeUserId\)/);
    assert.match(contactsStoreSrc, /onRelationshipInvalidated\(\{ userId \}\)/);
  });

  await t.test("3. privacyStore, storiesStore, badgesStore & useContacts search results purge blocked peers immediately", () => {
    assert.match(privacyStoreSrc, /contactsStore\.purgeRelationshipCache/);
    assert.match(privacyStoreSrc, /storiesStore\.removeUserFromFeed/);
    assert.match(privacyStoreSrc, /badgesStore\.clearUserBadges/);
    assert.match(storiesStoreSrc, /removeUserFromFeed\(userId: string\)/);
    assert.match(storiesStoreSrc, /onRelationshipInvalidated:/);
    assert.match(badgesStoreSrc, /clearUserBadges\(userId: string\)/);
    assert.match(badgesStoreSrc, /onRelationshipInvalidated\(/);
    assert.match(useContactsSrc, /onRelationshipInvalidated:\s*\(\{ userId \}\)\s*=>\s*purgeResult\(userId\)/);
  });
});
