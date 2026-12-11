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

const REDESIGNED_SCREEN_AND_COMPONENT_FILES = [
  "src/app/settings/privacy.tsx",
  "src/app/settings/privacy-last-seen.tsx",
  "src/app/settings/privacy-profile-photo.tsx",
  "src/app/settings/privacy-about.tsx",
  "src/app/settings/privacy-status.tsx",
  "src/app/settings/privacy-contacts.tsx",
  "src/app/settings/privacy-badges.tsx",
  "src/app/settings/privacy-groups.tsx",
  "src/app/settings/privacy-blocked.tsx",
  "src/app/settings/privacy-messaging.tsx",
  "src/app/settings/app-lock.tsx",
  "src/app/settings/app-lock-pin.tsx",
  "src/app/settings/app-lock-biometrics.tsx",
  "src/app/settings/app-lock-auto-lock.tsx",
  "src/components/privacy/PrivacySkeletons.tsx",
  "src/components/privacy/PrivacyFootnote.tsx",
  "src/components/privacy/privacyConfig.ts",
  "src/components/privacy/PrivacyAudienceScreen.tsx",
  "src/components/privacy/ContactSelectionView.tsx",
  "src/components/privacy/ContactExclusionModal.tsx",
  "src/components/privacy/BlockedContactsView.tsx",
  "src/components/privacy/BlockedContactsModal.tsx",
  "src/components/privacy/PrivacyCheckupModal.tsx",
  "src/components/security/AppLockSkeleton.tsx",
  "src/components/security/PinFlowView.tsx",
  "src/components/security/AppLockSetupModal.tsx",
  "src/components/security/AppLockRecoveryModal.tsx",
  "src/components/security/AppLockScreen.tsx",
  "src/components/security/TrustedDevicesScreen.tsx",
];

test("every redesigned Privacy & Security file exists, uses Saira only, and avoids initial ActivityIndicator spinners", () => {
  for (const relPath of REDESIGNED_SCREEN_AND_COMPONENT_FILES) {
    const absPath = path.join(APP_ROOT, relPath);
    assert.ok(fs.existsSync(absPath), `Missing file: ${relPath}`);
    const src = fs.readFileSync(absPath, "utf8");
    assert.equal(
      /Poppins/i.test(src),
      false,
      `${relPath} must not reference Poppins`,
    );
    assert.equal(
      /\bActivityIndicator\b/.test(src),
      false,
      `${relPath} must not use ActivityIndicator (use screen-specific skeletons instead)`,
    );
  }
});

test("all internal Privacy and App Lock routes are registered in _layout.tsx", () => {
  const layoutSrc = readAppFile("src/app/_layout.tsx");
  const expectedRoutes = [
    "settings/privacy",
    "settings/privacy-last-seen",
    "settings/privacy-profile-photo",
    "settings/privacy-about",
    "settings/privacy-status",
    "settings/privacy-contacts",
    "settings/privacy-badges",
    "settings/privacy-groups",
    "settings/privacy-blocked",
    "settings/privacy-messaging",
    "settings/app-lock",
    "settings/app-lock-pin",
    "settings/app-lock-biometrics",
    "settings/app-lock-auto-lock",
  ];
  for (const routeName of expectedRoutes) {
    assert.ok(
      layoutSrc.includes(`name="${routeName}"`),
      `_layout.tsx is missing <Tabs.Screen name="${routeName}" />`,
    );
  }
});

test("every Privacy & App Lock screen maps to its dedicated screen-specific skeleton", () => {
  const screenSkeletonPairs = [
    ["src/app/settings/privacy.tsx", "PrivacyScreenSkeleton"],
    ["src/app/settings/privacy-last-seen.tsx", "PrivacyDetailSkeleton"],
    ["src/app/settings/privacy-messaging.tsx", "PrivacyDetailSkeleton"],
    ["src/components/privacy/PrivacyAudienceScreen.tsx", "PrivacyDetailSkeleton"],
    ["src/app/settings/privacy-status.tsx", "StatusUpdatesSkeleton"],
    ["src/app/settings/privacy-badges.tsx", "BadgeVisibilitySkeleton"],
    ["src/app/settings/privacy-contacts.tsx", "ContactSelectionSkeleton"],
    ["src/components/privacy/ContactSelectionView.tsx", "ContactSelectionSkeleton"],
    ["src/components/privacy/BlockedContactsView.tsx", "BlockedContactsSkeleton"],
    ["src/app/settings/app-lock.tsx", "AppLockSkeleton"],
    ["src/components/security/PinFlowView.tsx", "PinSetupSkeleton"],
    ["src/components/security/AppLockScreen.tsx", "PinVerificationSkeleton"],
    ["src/app/settings/app-lock-biometrics.tsx", "BiometricSettingsSkeleton"],
    ["src/app/settings/app-lock-auto-lock.tsx", "AutoLockSkeleton"],
    ["src/components/security/TrustedDevicesScreen.tsx", "TrustedDevicesSkeleton"],
  ];

  for (const [relPath, skeletonName] of screenSkeletonPairs) {
    const src = readAppFile(relPath);
    assert.ok(
      src.includes(`<${skeletonName}`),
      `${relPath} must render <${skeletonName} />`,
    );
  }

  const skeletonsSrc = readAppFile("src/components/privacy/PrivacySkeletons.tsx");
  assert.ok(
    skeletonsSrc.includes("GiftSkeletonBlock"),
    "PrivacySkeletons.tsx must reuse GiftSkeletonBlock shimmer",
  );
  assert.ok(
    skeletonsSrc.includes('edges={["top"]}'),
    "PrivacySkeletons.tsx must match SafeAreaView edges={[\"top\"]}",
  );
  assert.ok(
    skeletonsSrc.includes("getBottomContentPadding"),
    "PrivacySkeletons.tsx must match getBottomContentPadding",
  );
});

test("Privacy screens match Account & Security architecture without duplicate Custom Status privacy", () => {
  const privacySrc = readAppFile("src/app/settings/privacy.tsx");
  assert.ok(privacySrc.includes("SettingsGroup compact"));
  assert.ok(privacySrc.includes("SectionTitle"));
  assert.ok(privacySrc.includes("ScreenHeader"));
  assert.ok(privacySrc.includes("sairaOnly"));
  assert.ok(privacySrc.includes("/settings/privacy-status"));
  assert.equal(
    /customStatusVisibility|customStatusExceptions/.test(privacySrc),
    false,
    "privacy.tsx must not reintroduce duplicate custom status privacy keys",
  );

  const statusSrc = readAppFile("src/app/settings/privacy-status.tsx");
  assert.ok(statusSrc.includes("statusVisibility"));
  assert.ok(statusSrc.includes("statusExceptions"));
  assert.ok(statusSrc.includes("statusIncluded"));

  const configSrc = readAppFile("src/components/privacy/privacyConfig.ts");
  assert.equal(
    /customStatusVisibility|customStatusExceptions/.test(configSrc),
    false,
    "privacyConfig.ts must not contain duplicate custom status privacy keys",
  );
});

test("App Lock PIN & security flows preserve fail-closed storage and avoid plaintext AsyncStorage or PIN logging", () => {
  const storageSrc = readAppFile("src/lib/storage/appLockStorage.ts");
  assert.ok(storageSrc.includes("SecureStore"));
  assert.ok(storageSrc.includes("Fail closed on native platforms"));

  const pinFlowSrc = readAppFile("src/components/security/PinFlowView.tsx");
  assert.equal(/AsyncStorage/.test(pinFlowSrc), false);
  assert.equal(/console\.log/.test(pinFlowSrc), false);
  assert.ok(pinFlowSrc.includes("setupPin"));
  assert.ok(pinFlowSrc.includes("changePin"));
  assert.ok(pinFlowSrc.includes("disablePin"));

  const lockScreenSrc = readAppFile("src/components/security/AppLockScreen.tsx");
  assert.equal(/AsyncStorage/.test(lockScreenSrc), false);
  assert.equal(/console\.log/.test(lockScreenSrc), false);
  assert.ok(lockScreenSrc.includes("unlock("));
  assert.ok(lockScreenSrc.includes("unlockWithBiometrics"));

  for (const relPath of REDESIGNED_SCREEN_AND_COMPONENT_FILES) {
    const src = readAppFile(relPath);
    assert.equal(
      /privacyStore\.(loadPrivacy|updateSetting|refresh)\b/.test(src),
      false,
      `${relPath} must not call removed/non-existent privacyStore methods`,
    );
  }
});

test("Account & Security reference file (src/app/settings/security.tsx) was not modified", () => {
  const diff = execSync("git diff -- src/app/settings/security.tsx", {
    cwd: APP_ROOT,
    encoding: "utf8",
  });
  assert.equal(
    diff.trim(),
    "",
    "Reference file src/app/settings/security.tsx must remain unmodified",
  );
});

test("no redesigned Privacy, App Lock, Skeleton, or Trusted Devices component renders raw text or unguarded primitives outside Text", () => {
  const TEXT_TAGS = new Set(["Text", "SairaText", "Animated.Text"]);
  const violations = [];

  for (const relPath of REDESIGNED_SCREEN_AND_COMPONENT_FILES) {
    if (!relPath.endsWith(".tsx")) continue;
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
              violations.push(
                `${relPath}:${lc.line + 1} raw JSX text inside <${tag}>`,
              );
            } else if (ts.isJsxExpression(ch) && ch.expression) {
              const e = ch.expression;
              const lc = sf.getLineAndCharacterOfPosition(ch.getStart(sf));
              if (
                ts.isStringLiteral(e) ||
                ts.isNoSubstitutionTemplateLiteral(e) ||
                ts.isTemplateExpression(e) ||
                ts.isNumericLiteral(e)
              ) {
                violations.push(
                  `${relPath}:${lc.line + 1} unwrapped literal inside <${tag}>`,
                );
              } else if (
                ts.isBinaryExpression(e) &&
                e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
                ts.isStringLiteral(e.right)
              ) {
                violations.push(
                  `${relPath}:${lc.line + 1} conditional string inside <${tag}>`,
                );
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
