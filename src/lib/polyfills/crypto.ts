/**
 * Hermes Crypto Polyfill
 *
 * Ensures `globalThis.crypto.getRandomValues` (and `randomUUID`) is defined BEFORE
 * `expo-router` or any `@noble/*` module loads.
 *
 * Primary CSPRNG: `expo-crypto` native module (`ExpoCrypto.getRandomValues` / `getRandomBytes`).
 * Fallback (strictly `__DEV__` only): if the installed dev-client binary predates `expo-crypto`,
 * falls back to `Math.random()` with a loud warning so development testing can proceed while
 * awaiting a native rebuild (`npx expo run:android`). NEVER active in release builds.
 */

type TypedRandomArray =
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array;

type ExpoCryptoModuleLike = {
  getRandomValues?: <T extends TypedRandomArray>(typedArray: T) => T;
  getRandomBytes?: (byteCount: number) => Uint8Array;
  randomUUID?: () => string;
};

const MAX_GET_RANDOM_VALUES_BYTES = 65_536;
const MAX_EXPO_RANDOM_BYTES_CHUNK = 1024;

let bootLogged = false;
let warnedDevInsecureFallback = false;
let warnedMissingExpoCrypto = false;
// Tri-state cache: undefined = not probed yet, null = unavailable/broken native module
let cachedExpoCrypto: ExpoCryptoModuleLike | null | undefined = undefined;
let preexistingCryptoGetRandomValues =
  typeof globalThis.crypto?.getRandomValues === "function";
let insecureDevFallbackActive = false;

function isDevRuntime(): boolean {
  return typeof __DEV__ !== "undefined"
    ? Boolean(__DEV__)
    : process.env.NODE_ENV !== "production";
}

function probeExpoCryptoModule(mod: ExpoCryptoModuleLike | null): boolean {
  if (!mod) return false;
  const probe = new Uint8Array(1);
  if (typeof mod.getRandomValues === "function") {
    try {
      mod.getRandomValues(probe);
      return true;
    } catch {
      // Fall through to getRandomBytes
    }
  }
  if (typeof mod.getRandomBytes === "function") {
    try {
      const bytes = mod.getRandomBytes(1);
      return Boolean(bytes && bytes.length === 1);
    } catch {
      return false;
    }
  }
  return false;
}

function warnMissingExpoCryptoOnce(reason?: string): void {
  if (!isDevRuntime() || warnedMissingExpoCrypto) return;
  warnedMissingExpoCrypto = true;
  const detail = reason ? ` (${reason})` : "";
  console.warn(
    `[Crypto Polyfill] Native expo-crypto unavailable${detail}. Rebuild app with 'npx expo run:android'.`,
  );
}

function loadExpoCryptoSafe(): ExpoCryptoModuleLike | null {
  if (cachedExpoCrypto !== undefined) {
    return cachedExpoCrypto;
  }
  try {
    // Literal require keeps Metro static bundling while catching missing native ExpoCrypto
    // in outdated dev-client binaries or headless Node tests.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-crypto") as ExpoCryptoModuleLike;
    if (probeExpoCryptoModule(mod)) {
      cachedExpoCrypto = mod;
      return mod;
    }
    cachedExpoCrypto = null;
    warnMissingExpoCryptoOnce("ExpoCrypto module has no working CSPRNG");
  } catch (err: unknown) {
    cachedExpoCrypto = null;
    const reason = err instanceof Error ? err.message : "ExpoCrypto native module missing";
    warnMissingExpoCryptoOnce(reason);
  }
  return null;
}

export function getCachedExpoCrypto(): ExpoCryptoModuleLike | null {
  return loadExpoCryptoSafe();
}

export function isExpoCryptoAvailable(): boolean {
  return Boolean(loadExpoCryptoSafe());
}

export function isInsecureDevFallbackActive(): boolean {
  if (insecureDevFallbackActive) return true;
  if (isExpoCryptoAvailable()) return false;
  return !preexistingCryptoGetRandomValues;
}

export function resetExpoCryptoCacheForTest(
  opts?:
    | ExpoCryptoModuleLike
    | null
    | {
        override?: ExpoCryptoModuleLike | null;
        preExistingGetRandomValues?: boolean;
        forceInsecureFallback?: boolean;
      },
): void {
  if (
    opts &&
    typeof opts === "object" &&
    ("override" in opts ||
      "preExistingGetRandomValues" in opts ||
      "forceInsecureFallback" in opts)
  ) {
    cachedExpoCrypto = opts.override === undefined ? undefined : opts.override;
    if ("preExistingGetRandomValues" in opts) {
      preexistingCryptoGetRandomValues = Boolean(opts.preExistingGetRandomValues);
    }
    insecureDevFallbackActive = Boolean(opts.forceInsecureFallback);
  } else {
    cachedExpoCrypto = opts === undefined ? undefined : opts;
    insecureDevFallbackActive = false;
  }
  warnedDevInsecureFallback = false;
  warnedMissingExpoCrypto = false;
}

function fillBytesFromNative(
  byteView: Uint8Array,
  mod: ExpoCryptoModuleLike,
): boolean {
  if (typeof mod.getRandomValues === "function") {
    try {
      for (
        let offset = 0;
        offset < byteView.length;
        offset += MAX_GET_RANDOM_VALUES_BYTES
      ) {
        const slice = byteView.subarray(
          offset,
          Math.min(byteView.length, offset + MAX_GET_RANDOM_VALUES_BYTES),
        );
        mod.getRandomValues(slice);
      }
      return true;
    } catch {
      // Fall through to getRandomBytes / dev fallback if native module is unlinked
    }
  }
  if (typeof mod.getRandomBytes === "function") {
    try {
      for (
        let offset = 0;
        offset < byteView.length;
        offset += MAX_EXPO_RANDOM_BYTES_CHUNK
      ) {
        const len = Math.min(MAX_EXPO_RANDOM_BYTES_CHUNK, byteView.length - offset);
        const chunk = mod.getRandomBytes(len);
        byteView.set(chunk.subarray(0, len), offset);
      }
      return true;
    } catch {
      // Fall through
    }
  }
  return false;
}

function fillBytesDevInsecureFallback(byteView: Uint8Array): void {
  if (!isDevRuntime()) {
    throw new Error(
      "Native expo-crypto module is unavailable in this build. Rebuild native app with 'npx expo run:android'.",
    );
  }
  insecureDevFallbackActive = true;
  if (!warnedDevInsecureFallback && process.env.NODE_ENV !== "test") {
    warnedDevInsecureFallback = true;
    console.warn(
      "[Crypto Polyfill][DEV-ONLY INSECURE FALLBACK] Native ExpoCrypto module is unavailable in this binary. " +
        "Using Math.random() ONLY for non-secret __DEV__ runtime calls — E2EE key generation is disabled until rebuilt ('npx expo run:android').",
    );
  }
  for (let i = 0; i < byteView.length; i++) {
    byteView[i] = Math.floor(Math.random() * 256);
  }
}

export function polyfillGetRandomValues<T extends TypedRandomArray>(
  typedArray: T,
  expoCryptoOverride?: ExpoCryptoModuleLike | null,
): T {
  if (!typedArray || !ArrayBuffer.isView(typedArray)) {
    throw new TypeError("Expected an integer TypedArray for crypto.getRandomValues.");
  }

  const byteView = new Uint8Array(
    typedArray.buffer,
    typedArray.byteOffset,
    typedArray.byteLength,
  );
  const mod = expoCryptoOverride !== undefined ? expoCryptoOverride : loadExpoCryptoSafe();

  if (mod && fillBytesFromNative(byteView, mod)) {
    return typedArray;
  }

  fillBytesDevInsecureFallback(byteView);
  return typedArray;
}

function polyfillRandomUUID(
  getRandomValuesFn: <T extends TypedRandomArray>(arr: T) => T,
  expoCryptoOverride?: ExpoCryptoModuleLike | null,
): string {
  const mod = expoCryptoOverride !== undefined ? expoCryptoOverride : loadExpoCryptoSafe();
  if (typeof mod?.randomUUID === "function") {
    try {
      return mod.randomUUID();
    } catch {
      // Fall through to RFC4122 v4 generator backed by getRandomValues
    }
  }
  const bytes = getRandomValuesFn(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function installCryptoPolyfill(
  targetGlobal: Record<string, unknown> = globalThis as unknown as Record<string, unknown>,
  expoCryptoOverride?: ExpoCryptoModuleLike | null,
): boolean {
  let cryptoObj = targetGlobal.crypto as
    | (Record<string, unknown> & {
        getRandomValues?: unknown;
        randomUUID?: unknown;
      })
    | undefined;

  if (!cryptoObj || typeof cryptoObj !== "object") {
    cryptoObj = {};
    try {
      targetGlobal.crypto = cryptoObj;
    } catch {
      Object.defineProperty(targetGlobal, "crypto", {
        value: cryptoObj,
        configurable: true,
        enumerable: true,
        writable: true,
      });
    }
  }

  const boundGetRandomValues = <T extends TypedRandomArray>(arr: T): T =>
    polyfillGetRandomValues(arr, expoCryptoOverride);

  if (expoCryptoOverride && probeExpoCryptoModule(expoCryptoOverride)) {
    insecureDevFallbackActive = false;
  } else if (
    targetGlobal === (globalThis as unknown as Record<string, unknown>) &&
    expoCryptoOverride === undefined
  ) {
    const mod = loadExpoCryptoSafe();
    insecureDevFallbackActive = !mod && !preexistingCryptoGetRandomValues;
  }

  if (typeof cryptoObj.getRandomValues !== "function") {
    try {
      cryptoObj.getRandomValues = boundGetRandomValues;
    } catch {
      Object.defineProperty(cryptoObj, "getRandomValues", {
        value: boundGetRandomValues,
        configurable: true,
        enumerable: true,
        writable: true,
      });
    }
  }

  if (typeof cryptoObj.randomUUID !== "function") {
    const grv = cryptoObj.getRandomValues as <T extends TypedRandomArray>(arr: T) => T;
    const boundRandomUUID = (): string => polyfillRandomUUID(grv, expoCryptoOverride);
    try {
      cryptoObj.randomUUID = boundRandomUUID;
    } catch {
      Object.defineProperty(cryptoObj, "randomUUID", {
        value: boundRandomUUID,
        configurable: true,
        enumerable: true,
        writable: true,
      });
    }
  }

  return typeof cryptoObj.getRandomValues === "function";
}

const beforePolyfill = {
  typeofCrypto: typeof globalThis.crypto,
  typeofGetRandomValues: typeof globalThis.crypto?.getRandomValues,
};

installCryptoPolyfill();

if (isDevRuntime() && !bootLogged && process.env.NODE_ENV !== "test") {
  bootLogged = true;
  const expoMod = loadExpoCryptoSafe();
  console.info("[Crypto Polyfill Boot]", {
    before: beforePolyfill,
    after: {
      typeofCrypto: typeof globalThis.crypto,
      typeofGetRandomValues: typeof globalThis.crypto?.getRandomValues,
      typeofRandomUUID: typeof globalThis.crypto?.randomUUID,
    },
    expoCryptoLoaded: Boolean(expoMod?.getRandomValues || expoMod?.getRandomBytes),
  });
}
