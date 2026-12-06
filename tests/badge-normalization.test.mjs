import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, it } from "node:test";

const appDir = path.resolve(import.meta.dirname, "..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "chatty-badge-normalization-"));
const appRequire = Module.createRequire(path.join(appDir, "package.json"));
const ts = appRequire("typescript");
const outputPath = path.join(outDir, "badges.api.js");
const sourcePath = path.join(appDir, "src/lib/api/badges.api.ts");
const transpiled = ts.transpileModule(fs.readFileSync(sourcePath, "utf8"), {
  fileName: sourcePath,
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
fs.writeFileSync(outputPath, transpiled.outputText);

let responseData;
let originalLoad;
let badgesApi;
let normalizeEarnedBadgeCollection;

before(() => {
  originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "./client" && parent?.filename === outputPath) {
      return { api: { get: async () => ({ data: { data: responseData } }) } };
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  const module = appRequire(outputPath);
  badgesApi = module.badgesApi;
  normalizeEarnedBadgeCollection = module.normalizeEarnedBadgeCollection;
});

after(() => {
  Module._load = originalLoad;
  fs.rmSync(outDir, { recursive: true, force: true });
});

it("keeps featured earned badges in one deduplicated earned collection", () => {
  const firstWords = {
    _id: "badge-1",
    slug: "first_words",
    name: "First Words",
    imageUrl: "https://example.test/first-words.png",
    isFeatured: true,
  };
  const records = normalizeEarnedBadgeCollection([
    { ...firstWords, badgeId: firstWords._id },
    {
      _id: "award-duplicate",
      badge: { ...firstWords },
      badgeId: firstWords._id,
      badgeSlug: firstWords.slug,
      isFeatured: true,
    },
  ]);

  assert.equal(records.length, 1);
  assert.equal(records[0].badge.name, "First Words");
  assert.equal(records[0].award.isFeatured, true);
});

it("preserves the safe visible-versus-hidden badge collection state", async () => {
  responseData = { badges: [], featuredBadge: null, visibility: "hidden" };
  const hidden = await badgesApi.getUserBadges("selected-user");
  assert.equal(hidden.visibility, "hidden");
  assert.deepEqual(hidden.badges, []);

  responseData = { badges: [], featuredBadge: null, visibility: "visible" };
  const visibleEmpty = await badgesApi.getUserBadges("selected-user");
  assert.equal(visibleEmpty.visibility, "visible");
  assert.deepEqual(visibleEmpty.badges, []);
});

it("renders awards that identify their badge only through badgeId and badgeSlug", () => {
  const [record] = normalizeEarnedBadgeCollection([
    {
      badgeId: "badge-first-message",
      badgeSlug: "first_message",
      name: "First Message",
      description: "Send your first message.",
      icon: "MessageCircle",
      unlockedAt: "2026-12-01T10:00:00.000Z",
    },
  ]);

  assert.ok(record);
  assert.equal(record.badge._id, "badge-first-message");
  assert.equal(record.badge.slug, "first_message");
  assert.equal(record.badge.name, "First Message");
  assert.equal(record.award.unlockedAt, "2026-12-01T10:00:00.000Z");
});

it("derives earned, in-progress, locked and completion from unique normalized achievements", async () => {
  const firstWords = {
    _id: "badge-1",
    slug: "first_words",
    name: "First Words",
    isUnlocked: true,
    isFeatured: true,
    unlockedAt: "2026-12-01T10:00:00.000Z",
    currentProgress: 1,
    targetProgress: 1,
    percentage: 100,
  };
  responseData = {
    achievements: [
      firstWords,
      { ...firstWords, _id: "duplicate-id" },
      {
        _id: "badge-2",
        slug: "in_progress",
        name: "In Progress",
        isUnlocked: false,
        currentProgress: 3,
        targetProgress: 10,
        percentage: 30,
      },
      {
        _id: "badge-3",
        slug: "locked",
        name: "Locked",
        isUnlocked: false,
        currentProgress: 0,
        targetProgress: 5,
        percentage: 0,
      },
    ],
    // Deliberately send the legacy server shape; normalization ignores these
    // duplicated/inaccurate aggregate arrays and derives them from achievements.
    achieved: [],
    inProgress: [firstWords],
    stats: {
      totalBadges: 99,
      unlockedCount: 0,
      inProgressCount: 99,
      completionPercentage: 0,
      streak: 5,
    },
  };

  const result = await badgesApi.getMyAchievements();
  assert.equal(result.achievements.length, 3);
  assert.deepEqual(result.achieved.map((item) => item.slug), ["first_words"]);
  assert.deepEqual(result.inProgress.map((item) => item.slug), ["in_progress"]);
  assert.deepEqual(result.stats, {
    totalBadges: 3,
    unlockedCount: 1,
    inProgressCount: 1,
    lockedCount: 1,
    completionPercentage: 33,
    streak: 5,
  });
});
