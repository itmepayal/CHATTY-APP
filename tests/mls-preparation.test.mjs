import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module, { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import nodeCrypto from "node:crypto";

const APP_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT_DIR = `/tmp/chatty-mls-prep-${process.pid}`;

function compileMlsPrepModules() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  const tscBin = path.join(APP_ROOT, "node_modules/.bin/tsc");
  const files = [
    "src/lib/polyfills/crypto.ts",
    "src/lib/e2ee/e2eeCrypto.ts",
    "src/lib/e2ee/mlsStateStore.ts",
    "modules/chatty-crypto/src/ChattyCryptoModule.ts",
    "modules/chatty-crypto/index.ts",
  ].map((rel) => path.join(APP_ROOT, rel));

  execFileSync(
    tscBin,
    [
      "--ignoreConfig",
      "--outDir",
      OUT_DIR,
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
      ...files,
    ],
    { cwd: APP_ROOT, stdio: "pipe" },
  );
  fs.symlinkSync(path.join(APP_ROOT, "node_modules"), path.join(OUT_DIR, "node_modules"));
}

describe("Expo Mobile MLS Preparation: Native Boundary & SecureStore State Sealing", () => {
  let originalLoad;
  let chattyCrypto;
  let mlsStateStore;
  const asyncWrites = [];

  before(() => {
    compileMlsPrepModules();

    if (!globalThis.crypto?.getRandomValues) {
      globalThis.crypto = {
        getRandomValues: (arr) => nodeCrypto.randomFillSync(arr),
      };
    }

    const req = createRequire(import.meta.url);
    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "expo-modules-core") {
        return { requireOptionalNativeModule: () => null };
      }
      if (request === "expo-secure-store") {
        return {
          WHEN_UNLOCKED: 1,
          isAvailableAsync: async () => true,
          getItemAsync: async () => null,
          setItemAsync: async () => {},
          deleteItemAsync: async () => {},
        };
      }
      if (request === "expo-file-system") {
        return {
          Directory: class {},
          File: class {},
          Paths: { document: "/tmp" },
        };
      }
      if (request === "expo-crypto") {
        return {
          getRandomValues: (arr) => nodeCrypto.randomFillSync(arr),
          randomUUID: () => nodeCrypto.randomUUID(),
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        return {
          setItem: async (k, v) => {
            asyncWrites.push({ k, v });
          },
          getItem: async () => null,
          removeItem: async () => {},
        };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    chattyCrypto = req(path.join(OUT_DIR, "modules/chatty-crypto/index.js"));
    mlsStateStore = req(path.join(OUT_DIR, "src/lib/e2ee/mlsStateStore.js"));
  });

  after(() => {
    if (originalLoad) Module._load = originalLoad;
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  it("1. Fails closed on all 14 ChattyCrypto native Rust methods when uncompiled", () => {
    const probe = chattyCrypto.probeNativeMlsReadiness();
    assert.equal(probe.available, false);
    assert.equal(probe.status, "native_module_missing");

    assert.throws(
      () => chattyCrypto.requireChattyCryptoNativeModule("createKeyPackages"),
      (err) => err.code === "NATIVE_MLS_MODULE_NOT_COMPILED",
    );

    const bridgeCalls = [
      () => chattyCrypto.chattyCryptoMlsBridge.initEngine({ userId: "u1", deviceId: "d1" }),
      () => chattyCrypto.chattyCryptoMlsBridge.createKeyPackages({ userId: "u1", deviceId: "d1", count: 5, includeLastResort: true }),
      () => chattyCrypto.chattyCryptoMlsBridge.createGroup({ userId: "u1", deviceId: "d1" }),
      () => chattyCrypto.chattyCryptoMlsBridge.addMembers({ mlsGroupId: "g1", keyPackages: [] }),
      () => chattyCrypto.chattyCryptoMlsBridge.processWelcome({ welcomePayload: "abc" }),
      () => chattyCrypto.chattyCryptoMlsBridge.processProposal({ mlsGroupId: "g1", proposalPayload: "abc", epoch: 0 }),
      () => chattyCrypto.chattyCryptoMlsBridge.processCommit({ mlsGroupId: "g1", commitPayload: "abc", epoch: 0 }),
      () => chattyCrypto.chattyCryptoMlsBridge.removeMembers({ mlsGroupId: "g1", memberIdentities: [] }),
      () => chattyCrypto.chattyCryptoMlsBridge.encryptMessage({ mlsGroupId: "g1", plaintextUtf8: "hi" }),
      () => chattyCrypto.chattyCryptoMlsBridge.decryptMessage({ mlsGroupId: "g1", ciphertextPayload: "abc", epoch: 0 }),
      () => chattyCrypto.chattyCryptoMlsBridge.getGroupEpoch({ mlsGroupId: "g1" }),
      () => chattyCrypto.chattyCryptoMlsBridge.validateProtocolState({ mlsGroupId: "g1" }),
      () => chattyCrypto.chattyCryptoMlsBridge.exportStateSnapshot({ userId: "u1", deviceId: "d1" }),
      () => chattyCrypto.chattyCryptoMlsBridge.importStateSnapshot({ userId: "u1", deviceId: "d1", snapshotB64: "abc" }),
    ];
    for (const invoke of bridgeCalls) {
      assert.throws(invoke, (err) => err.code === "NATIVE_MLS_MODULE_NOT_COMPILED");
    }
  });

  it("2. Refuses SecureStore unavailability without falling back to AsyncStorage", async () => {
    const unavailableKeyDriver = {
      isAvailable: async () => false,
      getItem: async () => null,
      setItem: async () => {},
      deleteItem: async () => {},
    };

    await assert.rejects(
      async () =>
        mlsStateStore.getOrCreateMlsSealingKey("u1", "dev1", unavailableKeyDriver),
      /unavailable/i,
    );
    assert.equal(asyncWrites.length, 0);
  });

  it("3. Seals MLS state with SecureStore key, verifies read-after-write, isolates accounts/devices, and detects tampering", async () => {
    const secureMap = new Map();
    const blobMap = new Map();

    const keyDriver = {
      isAvailable: async () => true,
      getItem: async (k) => (secureMap.has(k) ? secureMap.get(k) : null),
      setItem: async (k, v) => {
        secureMap.set(k, v);
      },
      deleteItem: async (k) => {
        secureMap.delete(k);
      },
    };
    const blobDriver = {
      write: async (k, data) => {
        blobMap.set(k, data);
      },
      read: async (k) => (blobMap.has(k) ? blobMap.get(k) : null),
      remove: async (k) => {
        blobMap.delete(k);
      },
    };

    const plaintextSnapshot = JSON.stringify({
      mlsGroupId: "group-123",
      epoch: 7,
      epochSecret: "do-not-store-unencrypted",
    });

    const saved = await mlsStateStore.saveSealedMlsState(
      "alice-1",
      "android-1",
      plaintextSnapshot,
      { keyDriver, blobDriver },
    );
    assert.equal(saved.persisted, true);
    assert.equal(secureMap.size, 1);
    assert.equal(blobMap.size, 1);
    assert.equal(asyncWrites.length, 0, "AsyncStorage must NEVER receive MLS key material");

    const storedEnvelopeStr = [...blobMap.values()][0];
    assert.equal(storedEnvelopeStr.includes("do-not-store-unencrypted"), false);

    // Authorized read succeeds
    const loaded = await mlsStateStore.loadSealedMlsState("alice-1", "android-1", {
      asText: true,
      keyDriver,
      blobDriver,
    });
    assert.equal(loaded, plaintextSnapshot);

    // Cross-account / cross-device isolation
    const bobRead = await mlsStateStore.loadSealedMlsState("bob-2", "android-1", {
      asText: true,
      keyDriver,
      blobDriver,
    });
    assert.equal(bobRead, null);

    // Tampered ciphertext rejected
    const blobKey = [...blobMap.keys()][0];
    const parsed = JSON.parse(blobMap.get(blobKey));
    const bytes = Buffer.from(parsed.ciphertext, "base64");
    bytes[0] ^= 0xff;
    parsed.ciphertext = bytes.toString("base64");
    blobMap.set(blobKey, JSON.stringify(parsed));

    await assert.rejects(
      async () =>
        mlsStateStore.loadSealedMlsState("alice-1", "android-1", {
          asText: true,
          keyDriver,
          blobDriver,
        }),
    );

    // Clear removes sealed blob & SecureStore key
    await mlsStateStore.clearSealedMlsState("alice-1", "android-1", {
      keyDriver,
      blobDriver,
    });
    assert.equal(secureMap.size, 0);
    assert.equal(blobMap.size, 0);
  });
});
