import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import ts from "typescript";

const APP_ROOT = path.resolve(import.meta.dirname, "..");

function readAppFile(relPath) {
  return fs.readFileSync(path.join(APP_ROOT, relPath), "utf8");
}

const NOTIFICATION_FILES = [
  "src/app/notifications.tsx",
  "src/app/settings/notifications-settings.tsx",
  "src/components/notifications/NotificationCard.tsx",
  "src/components/notifications/NotificationSkeletons.tsx",
];

test("Notification screens and components use Saira only and eliminate generic ActivityIndicator loaders", () => {
  for (const relPath of NOTIFICATION_FILES) {
    const src = readAppFile(relPath);
    assert.equal(/Poppins/i.test(src), false, `${relPath} must not reference Poppins`);
    assert.equal(
      /\bActivityIndicator\b/.test(src),
      false,
      `${relPath} must not use ActivityIndicator`,
    );
  }

  for (const relPath of [
    "src/app/notifications.tsx",
    "src/components/notifications/NotificationCard.tsx",
    "src/components/notifications/NotificationSkeletons.tsx",
  ]) {
    const src = readAppFile(relPath);
    assert.equal(
      /\bsecondaryFonts\b/.test(src),
      false,
      `${relPath} should use explicit Saira fonts instead of secondaryFonts`,
    );
  }
});

test("notifications.tsx matches Account & Security design and fixes initial skeleton vs background refresh", () => {
  const notifSrc = readAppFile("src/app/notifications.tsx");
  assert.ok(notifSrc.includes('edges={["top"]}'));
  assert.ok(notifSrc.includes("ScreenHeader"));
  assert.ok(notifSrc.includes("HeaderPill"));
  assert.ok(notifSrc.includes("SectionTitle"));
  assert.ok(notifSrc.includes("SettingsGroup compact"));
  assert.ok(notifSrc.includes("sairaOnly"));
  assert.ok(notifSrc.includes("PrivacyFootnote"));
  assert.ok(notifSrc.includes("<NotificationScreenSkeleton />"));
  assert.ok(notifSrc.includes("<NotificationPaginationSkeleton />"));
  assert.ok(notifSrc.includes("refresh: hasExisting"));
  assert.ok(notifSrc.includes("getBottomContentPadding"));

  const settingsSrc = readAppFile("src/app/settings/notifications-settings.tsx");
  assert.ok(settingsSrc.includes("<NotificationSettingsSkeleton />"));
  assert.ok(settingsSrc.includes("<NotificationSkeletons"));
});

test("NotificationSkeletons.tsx reuses Account & Security header, shimmer, and section cards", () => {
  const skelSrc = readAppFile("src/components/notifications/NotificationSkeletons.tsx");
  assert.ok(skelSrc.includes("PrivacyHeaderSkeleton"));
  assert.ok(skelSrc.includes("SkeletonBone"));
  assert.ok(skelSrc.includes("SkeletonSectionTitle"));
  assert.ok(skelSrc.includes("SkeletonSettingRow"));
  assert.ok(skelSrc.includes("SettingsGroup compact"));
  assert.ok(skelSrc.includes('edges={["top"]}'));
  assert.ok(skelSrc.includes("getBottomContentPadding"));
});

test("no Notification TSX file renders raw text or unguarded primitives outside Text", () => {
  const TEXT_TAGS = new Set(["Text", "SairaText", "Animated.Text"]);
  const violations = [];

  for (const relPath of NOTIFICATION_FILES) {
    const src = readAppFile(relPath);
    const sf = ts.createSourceFile(
      relPath,
      src,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );

    const visit = (node) => {
      if (ts.isJsxElement(node)) {
        const tag = node.openingElement.tagName.getText(sf);
        if (!TEXT_TAGS.has(tag)) {
          for (const ch of node.children) {
            if (ts.isJsxText(ch) && ch.getText(sf).trim().length > 0) {
              const lc = sf.getLineAndCharacterOfPosition(ch.getStart(sf));
              violations.push(`${relPath}:${lc.line + 1} raw JSX text in <${tag}>`);
            } else if (ts.isJsxExpression(ch) && ch.expression) {
              const e = ch.expression;
              const lc = sf.getLineAndCharacterOfPosition(ch.getStart(sf));
              if (
                ts.isStringLiteral(e) ||
                ts.isNoSubstitutionTemplateLiteral(e) ||
                ts.isTemplateExpression(e) ||
                ts.isNumericLiteral(e)
              ) {
                violations.push(`${relPath}:${lc.line + 1} unwrapped literal in <${tag}>`);
              } else if (
                ts.isBinaryExpression(e) &&
                e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
                ts.isStringLiteral(e.right)
              ) {
                violations.push(`${relPath}:${lc.line + 1} conditional string in <${tag}>`);
              }
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  assert.deepEqual(violations, []);
});

test("Account & Security reference file (src/app/settings/security.tsx) remains unmodified", () => {
  const diff = execSync("git diff -- src/app/settings/security.tsx", {
    cwd: APP_ROOT,
    encoding: "utf8",
  });
  assert.equal(diff.trim(), "");
});
