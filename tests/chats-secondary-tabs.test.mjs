import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("Chats top segments are Chats, Calls, and Groups", async () => {
  const screen = await readFile(path.join(appRoot, "src/app/chats.tsx"), "utf8");
  assert.match(screen, /type Segment = "chats" \| "calls" \| "groups"/);
  assert.match(screen, /label="Chats"[\s\S]*?label="Calls"[\s\S]*?label="Groups"/);
  assert.doesNotMatch(screen, /label="Contacts"|label="Requests"/);
});

test("Calls and Groups reuse existing stores and keep their own search/filter controls", async () => {
  const screen = await readFile(path.join(appRoot, "src/app/chats.tsx"), "utf8");
  assert.match(screen, /useCallHistory\(\)/);
  assert.match(screen, /useGroupsList\(\)/);
  assert.match(screen, /placeholder="Search calls"/);
  assert.match(screen, /const CALL_FILTER_TABS = \["All", "Missed"\]/);
  assert.match(screen, /placeholder="Search groups"/);
  assert.match(screen, /const GROUP_FILTER_TABS = \["All", "Unread"\]/);
  assert.match(screen, /\/video-call\//);
  assert.match(screen, /\/call\//);
  assert.match(screen, /\/group\//);
});
