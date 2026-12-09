import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { createRequire } from "node:module";

test("E2EE v2 envelope round-trips for sender and recipient device keys", async () => {
  const require = createRequire(import.meta.url);
  const ts = require("typescript");
  const sourcePath = fileURLToPath(new URL("../src/lib/e2ee/e2eeCrypto.ts", import.meta.url));
  const polyfillPath = fileURLToPath(new URL("../src/lib/polyfills/crypto.ts", import.meta.url));
  const tempPolyfillPath = path.join(path.dirname(sourcePath), "__polyfillsCrypto.roundtrip.mjs");
  const tempPath = path.join(path.dirname(sourcePath), "__e2eeCrypto.roundtrip.mjs");
  const polySource = await readFile(polyfillPath, "utf8");
  const source = (await readFile(sourcePath, "utf8")).replace(
    /["']\.\.\/polyfills\/crypto["']/,
    '"./__polyfillsCrypto.roundtrip.mjs"',
  );
  const compiledPoly = ts.transpileModule(polySource, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  try {
    await writeFile(tempPolyfillPath, compiledPoly);
    await writeFile(tempPath, compiled);
    const crypto = await import(`${pathToFileURL(tempPath).href}?t=${Date.now()}`);
    const messageKey = crypto.randomBytes(32);
    const messageIv = crypto.randomIv();
    const plaintext = "sender and recipient both decrypt this";
    const ciphertext = crypto.aesGcmEncrypt(messageKey, messageIv, crypto.utf8ToBytes(plaintext));
    const ephemeral = crypto.generateP256KeyPair();
    const devices = [crypto.generateP256KeyPair(), crypto.generateP256KeyPair()];

    const availableVersions = [{ version: 1 }, { version: 2 }];
    assert.deepEqual(crypto.prioritizeKeyVersions(availableVersions, 2), [
      availableVersions[1], availableVersions[0],
    ]);
    // A stale version hint must still attempt every locally available key.
    assert.deepEqual(crypto.prioritizeKeyVersions(availableVersions, 99), availableVersions);

    for (const device of devices) {
      const wrapKey = crypto.deriveSharedAesKey(
        ephemeral.privateKeyBytes,
        crypto.jwkToPublicPointBytes(device.publicJwk),
      );
      const wrapIv = crypto.randomIv();
      const wrappedKey = crypto.aesGcmEncrypt(wrapKey, wrapIv, messageKey);
      const envelope = `v2:${crypto.bytesToB64(ephemeral.publicKeyRaw)}:${crypto.bytesToB64(wrappedKey)}`;
      const [, ephemeralPublic, wrapped] = envelope.split(":");
      const unwrapKey = crypto.deriveSharedAesKey(
        crypto.jwkToPrivateBytes(device.privateJwk),
        crypto.b64ToBytes(ephemeralPublic),
      );
      const unwrappedMessageKey = crypto.aesGcmDecrypt(
        unwrapKey,
        wrapIv,
        crypto.b64ToBytes(wrapped),
      );
      const recovered = crypto.bytesToUtf8(
        crypto.aesGcmDecrypt(unwrappedMessageKey, messageIv, ciphertext),
      );
      assert.equal(recovered, plaintext);
    }
  } finally {
    await rm(tempPath, { force: true });
    await rm(tempPolyfillPath, { force: true });
  }
});
