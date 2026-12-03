import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const OUT_DIR = "/tmp/chatty-typography-test-out";

function compileThemeModules() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  execFileSync(
    path.join(APP_DIR, "node_modules/.bin/tsc"),
    [
      "--ignoreConfig",
      "--outDir",
      OUT_DIR,
      "--rootDir",
      path.join(APP_DIR, "src"),
      "--module",
      "commonjs",
      "--target",
      "es2022",
      "--moduleResolution",
      "node",
      "--jsx",
      "react-jsx",
      "--ignoreDeprecations",
      "6.0",
      "--esModuleInterop",
      "--noCheck",
      "--skipLibCheck",
      path.join(APP_DIR, "src/theme/typography.ts"),
      path.join(APP_DIR, "src/theme/fontAssets.ts"),
      path.join(APP_DIR, "src/theme/themes.ts"),
      path.join(APP_DIR, "src/theme/theme.tsx"),
    ],
    { cwd: APP_DIR },
  );
}

function loadWithMocks(relJsPath) {
  const origLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === "react") {
      return {
        createContext: (def) => ({ Provider: () => null, _currentValue: def }),
        useContext: (ctx) => ctx._currentValue,
        useEffect: () => {},
        useState: (v) => [typeof v === "function" ? v() : v, () => {}],
        useMemo: (fn) => fn(),
        useCallback: (fn) => fn,
      };
    }
    if (request === "react/jsx-runtime") {
      return { jsx: () => null, jsxs: () => null, Fragment: "Fragment" };
    }
    if (request === "react-native") {
      return {
        Appearance: { getColorScheme: () => "light", addChangeListener: () => ({ remove() {} }) },
        StyleSheet: { create: (obj) => obj, hairlineWidth: 1 },
        useColorScheme: () => "light",
      };
    }
    if (request === "expo-system-ui") {
      return { setBackgroundColorAsync: async () => {} };
    }
    if (request === "expo-secure-store") {
      return { getItemAsync: async () => null, setItemAsync: async () => {} };
    }
    if (request === "@react-native-async-storage/async-storage") {
      return { default: { getItem: async () => null, setItem: async () => {} } };
    }
    if (request.startsWith("@expo-google-fonts/saira") || request.startsWith("@expo-google-fonts/poppins")) {
      return {
        Saira_400Regular: "saira-400.ttf",
        Saira_500Medium: "saira-500.ttf",
        Saira_600SemiBold: "saira-600.ttf",
        Saira_700Bold: "saira-700.ttf",
        Poppins_400Regular: "poppins-400.ttf",
        Poppins_500Medium: "poppins-500.ttf",
        Poppins_600SemiBold: "poppins-600.ttf",
        Poppins_700Bold: "poppins-700.ttf",
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const resolved = path.join(OUT_DIR, relJsPath);
    delete reqFromApp.cache[resolved];
    return reqFromApp(resolved);
  } finally {
    Module._load = origLoad;
  }
}

compileThemeModules();

test("primaryFonts (Saira) and secondaryFonts (Poppins) weights are mapped properly", () => {
  const { primaryFonts, secondaryFonts, fonts, fontFamilies } = loadWithMocks("theme/typography.js");
  assert.deepEqual(primaryFonts, {
    regular: "Saira_400Regular",
    medium: "Saira_500Medium",
    semiBold: "Saira_600SemiBold",
    bold: "Saira_700Bold",
  });
  assert.deepEqual(secondaryFonts, {
    regular: "Poppins_400Regular",
    medium: "Poppins_500Medium",
    semiBold: "Poppins_600SemiBold",
    bold: "Poppins_700Bold",
  });
  assert.equal(fonts, primaryFonts);
  assert.equal(fontFamilies.primary, primaryFonts);
  assert.equal(fontFamilies.secondary, secondaryFonts);
});

test("APP_FONT_ASSETS registers all Saira and Poppins weights and physical TTFs exist", () => {
  const { APP_FONT_ASSETS } = loadWithMocks("theme/fontAssets.js");
  const { primaryFonts, secondaryFonts } = loadWithMocks("theme/typography.js");
  const expectedKeys = [...Object.values(primaryFonts), ...Object.values(secondaryFonts)];
  assert.deepEqual(Object.keys(APP_FONT_ASSETS).sort(), expectedKeys.sort());

  const sairaDir = path.join(APP_DIR, "node_modules/@expo-google-fonts/saira");
  const poppinsDir = path.join(APP_DIR, "node_modules/@expo-google-fonts/poppins");
  for (const name of Object.values(primaryFonts)) {
    const weight = name.split("_")[1];
    assert.ok(fs.existsSync(path.join(sairaDir, weight, `${name}.ttf`)), `Missing ${weight}/${name}.ttf`);
  }
  for (const name of Object.values(secondaryFonts)) {
    const weight = name.split("_")[1];
    assert.ok(fs.existsSync(path.join(poppinsDir, weight, `${name}.ttf`)), `Missing ${weight}/${name}.ttf`);
  }
});

test("centralized typography tokens define display, headings, body variants, label, caption, button, input", () => {
  const { typography, fonts, secondaryFonts } = loadWithMocks("theme/theme.js");
  const requiredTokens = [
    "display",
    "h1",
    "h2",
    "h3",
    "bodyLarge",
    "bodyMedium",
    "bodySmall",
    "label",
    "caption",
    "button",
    "input",
    // legacy compatibility
    "title",
    "subtitle",
    "body",
    "description",
    "helper",
    "small",
  ];
  for (const token of requiredTokens) {
    assert.ok(typography[token], `Missing typography.${token}`);
    assert.equal(typography[token].fontWeight, undefined, `typography.${token} should not mix fontWeight with custom TTF fontFamily`);
  }

  // Primary font (Saira) tokens
  for (const k of ["display", "h1", "h2", "h3", "title", "label", "button"]) {
    assert.ok(
      Object.values(fonts).includes(typography[k].fontFamily),
      `typography.${k} should use Saira primary font, got ${typography[k].fontFamily}`,
    );
  }

  // Secondary font (Poppins) tokens
  for (const k of ["bodyLarge", "bodyMedium", "bodySmall", "body", "subtitle", "description", "helper", "small", "caption", "input"]) {
    assert.ok(
      Object.values(secondaryFonts).includes(typography[k].fontFamily),
      `typography.${k} should use Poppins secondary font, got ${typography[k].fontFamily}`,
    );
  }
});

test("RootLayout loads APP_FONT_ASSETS with fontError fallback and source has zero Inter_ leftovers", () => {
  const layoutSrc = fs.readFileSync(path.join(APP_DIR, "src/app/_layout.tsx"), "utf8");
  assert.match(layoutSrc, /useFonts\(APP_FONT_ASSETS\)/);
  assert.match(layoutSrc, /if\s*\(\!loaded\s*&&\s*\!fontError\)\s*return\s*null/);

  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|css)$/.test(entry.name)) {
        const txt = fs.readFileSync(full, "utf8");
        assert.equal(txt.includes("Inter_"), false, `Unexpected Inter_ reference in ${full}`);
      }
    }
  };
  walk(path.join(APP_DIR, "src"));
});
