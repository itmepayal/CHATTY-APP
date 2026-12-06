import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("primary tabs are Chats, Favorites, Contacts, Requests, and Settings", async () => {
  const layout = await readFile(path.join(appRoot, "src/app/_layout.tsx"), "utf8");
  assert.match(layout, /favorites:\s*\{\s*on:\s*"star"\s*,\s*off:\s*"star-outline"\s*,\s*title:\s*"Favorites"/);
  const mainTabNames = [...layout.matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((name) => ["chats", "favorites", "new-chat", "requests", "settings"].includes(name))
    .slice(0, 5);
  assert.deepEqual(mainTabNames, ["chats", "favorites", "new-chat", "requests", "settings"]);
  assert.match(layout, /name="calls" options=\{\{ title: "Calls", href: null \}\}/);
});

test("Calls and Groups remain reachable from the Chats header", async () => {
  const chats = await readFile(path.join(appRoot, "src/app/chats.tsx"), "utf8");
  assert.match(chats, /label="Calls"[\s\S]*?go\("\/calls"\)/);
  assert.match(chats, /label="Groups"[\s\S]*?go\("\/groups"\)/);
});

test("Favorites screen uses the existing favorites API and contact routes", async () => {
  const screen = await readFile(path.join(appRoot, "src/app/favorites.tsx"), "utf8");
  assert.match(screen, /privacyStore\.fetchFavorites/);
  assert.match(screen, /privacyStore\.setUserFavorite/);
  assert.match(screen, /label="Search favorites"/);
  assert.match(screen, /\/contact\//);
  assert.match(screen, /\/chat\//);
  assert.match(screen, /\/chat-info\//);
  assert.match(screen, /No Favorites Yet/);
  assert.match(screen, /\/new-chat/);
});
