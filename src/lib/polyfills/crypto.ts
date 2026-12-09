/**
 * Hermes Crypto Polyfill
 *
 * Ensures `globalThis.crypto.getRandomValues` (and `randomUUID`) is defined BEFORE
 * `expo-router` or any `@noble/*` module loads.
 *
 * Primary CSPRNG: `expo-crypto` native module (`ExpoCrypto.getRandomValues` backed by
 * `java.security.SecureRandom` on Android and `SecRandomCopyBytes` on iOS).
 *
 * Strictly NO `Math.random()` fallback is ever used. If the native CSPRNG is missing
 * (for example, an outdated dev-client APK built before `expo-crypto` was linked),
 * `crypto.getRandomValues` throws and E2EE transitions to `ERROR_CRYPTO_UNAVAILABLE`.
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
const PROBE_BYTES = 16;
const POLYFILL_MARKER = Symbol.for("chatty.crypto.getRandomValues.polyfill");

export type CryptoProbeFailureCode =
  | "NATIVE_MODULE_MISSING"
  | "CSPRNG_PROBE_FAILED"
  | "GET_RANDOM_BYTES_UNTRUSTED"
  | null;

export interface CryptoDiagnostics {
  available: boolean;
  csprngSource: "expo-crypto" | "global-crypto" | "none";
  nativeModuleMissing: boolean;
  expoCryptoLoaded: boolean;
  preexistingGlobalCrypto: boolean;
  failureCode: CryptoProbeFailureCode;
  failureReason: string | null;
  runtimeEnvironment: "expo-go" | "dev-or-standalone" | "unknown";
  expoGlobalPresent: boolean;
  expoCryptoNativePresent: boolean;
}

let bootLogged = false;
let warnedMissingExpoCrypto = false;
// Tri-state cache: undefined = not probed yet, null = unavailable/broken native module
let cachedExpoCrypto: ExpoCryptoModuleLike | null | undefined = undefined;
let lastProbeFailureCode: CryptoProbeFailureCode = null;
let lastProbeFailureReason: string | null = null;
let lastCsprngSource: "expo-crypto" | "global-crypto" | "none" = "none";

function hasNonPolyfillGlobalGetRandomValues(): boolean {
  const fn = globalThis.crypto?.getRandomValues as
    | (Record<symbol, unknown> & ((...args: unknown[]) => unknown))
    | undefined;
  return typeof fn === "function" && !fn[POLYFILL_MARKER];
}

let preexistingCryptoGetRandomValues = hasNonPolyfillGlobalGetRandomValues();
let secureCsprngUnavailable = false;

function isDevRuntime(): boolean {
  return typeof __DEV__ !== "undefined"
    ? Boolean(__DEV__)
    : process.env.NODE_ENV !== "production";
}

function classifyErrorMessage(msg: string): CryptoProbeFailureCode {
  if (
    /cannot find native module/i.test(msg) ||
    /native module.*missing/i.test(msg) ||
    /ExpoCrypto/i.test(msg)
  ) {
    return "NATIVE_MODULE_MISSING";
  }
  return "CSPRNG_PROBE_FAILED";
}

function canTrustExpoGetRandomBytes(): boolean {
  // In expo-crypto, `getRandomBytes()` falls back to Math.random() when __DEV__ is true
  // and either `!global.nativeCallSyncHook` (Hermes Bridgeless) or `global.__REMOTEDEV__`.
  if (!isDevRuntime()) return true;
  const g = globalThis as unknown as {
    nativeCallSyncHook?: unknown;
    __REMOTEDEV__?: unknown;
  };
  return Boolean(g.nativeCallSyncHook) && !g.__REMOTEDEV__;
}

function probeExpoCryptoModule(mod: ExpoCryptoModuleLike | null): boolean {
  if (!mod) {
    lastProbeFailureCode = "NATIVE_MODULE_MISSING";
    lastProbeFailureReason = "expo-crypto module resolved to null";
    return false;
  }
  let getRandomValuesErr: string | null = null;
  if (typeof mod.getRandomValues === "function") {
    try {
      const probe = new Uint8Array(PROBE_BYTES);
      mod.getRandomValues(probe);
      if (probe.length === PROBE_BYTES && probe.some((b) => b !== 0)) {
        lastProbeFailureCode = null;
        lastProbeFailureReason = null;
        lastCsprngSource = "expo-crypto";
        return true;
      }
      getRandomValuesErr = "ExpoCrypto.getRandomValues produced all-zero output";
    } catch (err: unknown) {
      getRandomValuesErr =
        err instanceof Error ? err.message : String(err || "getRandomValues threw");
    }
  } else {
    getRandomValuesErr = "ExpoCrypto.getRandomValues is not a function";
  }

  if (typeof mod.getRandomBytes === "function") {
    if (!canTrustExpoGetRandomBytes()) {
      lastProbeFailureCode = getRandomValuesErr
        ? classifyErrorMessage(getRandomValuesErr)
        : "GET_RANDOM_BYTES_UNTRUSTED";
      lastProbeFailureReason =
        getRandomValuesErr ||
        "expo-crypto getRandomBytes disabled in Bridgeless/remote-debug dev mode";
      return false;
    }
    try {
      const bytes = mod.getRandomBytes(PROBE_BYTES);
      if (bytes && bytes.length === PROBE_BYTES && bytes.some((b) => b !== 0)) {
        lastProbeFailureCode = null;
        lastProbeFailureReason = null;
        lastCsprngSource = "expo-crypto";
        return true;
      }
      lastProbeFailureCode = "CSPRNG_PROBE_FAILED";
      lastProbeFailureReason = "expo-crypto getRandomBytes returned invalid output";
      return false;
    } catch (err: unknown) {
      lastProbeFailureCode = "CSPRNG_PROBE_FAILED";
      lastProbeFailureReason =
        err instanceof Error ? err.message : "expo-crypto getRandomBytes threw";
      return false;
    }
  }

  lastProbeFailureCode = getRandomValuesErr
    ? classifyErrorMessage(getRandomValuesErr)
    : "NATIVE_MODULE_MISSING";
  lastProbeFailureReason =
    getRandomValuesErr || "ExpoCrypto module exposes no native CSPRNG";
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

function tryLoadDirectExpoCryptoNative(): ExpoCryptoModuleLike | null {
  try {
    const g = globalThis as unknown as {
      expo?: { modules?: Record<string, unknown> };
    };
    const directGlobal = g.expo?.modules?.ExpoCrypto as ExpoCryptoModuleLike | undefined;
    if (directGlobal && typeof directGlobal.getRandomValues === "function") {
      return directGlobal;
    }
  } catch {
    // ignore
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expoPkg = require("expo") as {
      requireOptionalNativeModule?: (name: string) => unknown;
    };
    const opt = expoPkg?.requireOptionalNativeModule?.("ExpoCrypto") as
      | ExpoCryptoModuleLike
      | null
      | undefined;
    if (opt && typeof opt.getRandomValues === "function") {
      return opt;
    }
  } catch {
    // ignore
  }
  return null;
}

function getRuntimeDiagnosticsMetadata(): {
  runtimeEnvironment: "expo-go" | "dev-or-standalone" | "unknown";
  expoGlobalPresent: boolean;
  expoCryptoNativePresent: boolean;
} {
  const g = globalThis as unknown as {
    expo?: { modules?: Record<string, unknown> };
  };
  const expoGlobalPresent = Boolean(g.expo?.modules);
  const expoCryptoNativePresent = Boolean(g.expo?.modules?.ExpoCrypto);
  let runtimeEnvironment: "expo-go" | "dev-or-standalone" | "unknown" = "unknown";
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const constantsMod = require("expo-constants") as {
      default?: { executionEnvironment?: string; appOwnership?: string };
      executionEnvironment?: string;
      appOwnership?: string;
    };
    const c = constantsMod?.default ?? constantsMod;
    const execEnv = String(c?.executionEnvironment || "").toLowerCase();
    const ownership = String(c?.appOwnership || "").toLowerCase();
    if (execEnv === "storeclient" || ownership === "expo") {
      runtimeEnvironment = "expo-go";
    } else if (execEnv === "standalone" || execEnv === "bare" || ownership === "standalone") {
      runtimeEnvironment = "dev-or-standalone";
    }
  } catch {
    // ignore in Node/headless test runs
  }
  return { runtimeEnvironment, expoGlobalPresent, expoCryptoNativePresent };
}

function loadExpoCryptoSafe(): ExpoCryptoModuleLike | null {
  if (cachedExpoCrypto !== undefined) {
    return cachedExpoCrypto;
  }
  let barrelFailureReason: string | null = null;
  try {
    // Literal require keeps Metro static bundling while catching missing native ExpoCrypto
    // in outdated dev-client binaries or headless Node tests.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-crypto") as ExpoCryptoModuleLike;
    if (probeExpoCryptoModule(mod)) {
      cachedExpoCrypto = mod;
      return mod;
    }
    barrelFailureReason = lastProbeFailureReason;
  } catch (err: unknown) {
    barrelFailureReason =
      err instanceof Error ? err.message : "ExpoCrypto native module missing";
  }

  // Fallback: load native JSI `ExpoCrypto` directly without importing `expo-crypto/aes`,
  // so missing `ExpoCryptoAES` never blocks `ExpoCrypto.getRandomValues`.
  const directNative = tryLoadDirectExpoCryptoNative();
  if (directNative && probeExpoCryptoModule(directNative)) {
    cachedExpoCrypto = directNative;
    return directNative;
  }

  cachedExpoCrypto = null;
  const reason =
    barrelFailureReason ||
    lastProbeFailureReason ||
    "ExpoCrypto module has no working native CSPRNG";
  lastProbeFailureCode = classifyErrorMessage(reason);
  lastProbeFailureReason = reason;
  warnMissingExpoCryptoOnce(reason);
  return null;
}

export function getCachedExpoCrypto(): ExpoCryptoModuleLike | null {
  return loadExpoCryptoSafe();
}

export function isExpoCryptoAvailable(): boolean {
  return Boolean(loadExpoCryptoSafe());
}

export function isNativeCryptoModuleMissing(): boolean {
  if (isExpoCryptoAvailable()) return false;
  if (hasNonPolyfillGlobalGetRandomValues()) return false;
  return lastProbeFailureCode === "NATIVE_MODULE_MISSING" || cachedExpoCrypto === null;
}

export function getCryptoDiagnostics(): CryptoDiagnostics {
  const expoAvailable = isExpoCryptoAvailable();
  const hasGlobal = hasNonPolyfillGlobalGetRandomValues();
  const available = !secureCsprngUnavailable && (expoAvailable || hasGlobal);
  const meta = getRuntimeDiagnosticsMetadata();
  const csprngSource: "expo-crypto" | "global-crypto" | "none" = expoAvailable
    ? "expo-crypto"
    : hasGlobal
      ? "global-crypto"
      : lastCsprngSource === "expo-crypto" && available
        ? "expo-crypto"
        : "none";
  return {
    available,
    csprngSource,
    nativeModuleMissing:
      !expoAvailable && !hasGlobal && lastProbeFailureCode === "NATIVE_MODULE_MISSING",
    expoCryptoLoaded: expoAvailable,
    preexistingGlobalCrypto: hasGlobal,
    failureCode: available ? null : lastProbeFailureCode,
    failureReason: available ? null : lastProbeFailureReason,
    ...meta,
  };
}

export function isInsecureDevFallbackActive(): boolean {
  if (secureCsprngUnavailable) return true;
  if (isExpoCryptoAvailable()) return false;
  if (hasNonPolyfillGlobalGetRandomValues()) return false;
  return !preexistingCryptoGetRandomValues;
}

export function reprobeExpoCryptoAndPolyfill(): boolean {
  cachedExpoCrypto = undefined;
  warnedMissingExpoCrypto = false;
  lastProbeFailureCode = null;
  lastProbeFailureReason = null;
  lastCsprngSource = "none";
  preexistingCryptoGetRandomValues = hasNonPolyfillGlobalGetRandomValues();
  secureCsprngUnavailable = false;
  return installCryptoPolyfill();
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
    secureCsprngUnavailable = Boolean(opts.forceInsecureFallback);
  } else {
    cachedExpoCrypto = opts === undefined ? undefined : (opts as ExpoCryptoModuleLike | null);
    secureCsprngUnavailable = false;
  }
  warnedMissingExpoCrypto = false;
  lastProbeFailureCode = null;
  lastProbeFailureReason = null;
  lastCsprngSource = "none";
  if (!opts || typeof opts !== "object" || !("preExistingGetRandomValues" in opts)) {
    preexistingCryptoGetRandomValues = hasNonPolyfillGlobalGetRandomValues();
  }
}

function fillBytesFromNative(
  byteView: Uint8Array,
  mod: ExpoCryptoModuleLike,
): boolean {
  if (typeof mod.getRandomValues === "function") {
    try {
      if (
        byteView.byteOffset === 0 &&
        byteView.byteLength === byteView.buffer.byteLength &&
        byteView.byteLength <= MAX_GET_RANDOM_VALUES_BYTES
      ) {
        mod.getRandomValues(byteView);
        return true;
      }
      for (
        let offset = 0;
        offset < byteView.length;
        offset += MAX_GET_RANDOM_VALUES_BYTES
      ) {
        const len = Math.min(MAX_GET_RANDOM_VALUES_BYTES, byteView.length - offset);
        const chunk = new Uint8Array(len);
        mod.getRandomValues(chunk);
        byteView.set(chunk, offset);
      }
      return true;
    } catch (err: unknown) {
      lastProbeFailureReason =
        err instanceof Error ? err.message : "ExpoCrypto.getRandomValues failed";
      // Fall through to checked getRandomBytes
    }
  }
  if (typeof mod.getRandomBytes === "function" && canTrustExpoGetRandomBytes()) {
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
  let mod =
    expoCryptoOverride !== undefined ? expoCryptoOverride : loadExpoCryptoSafe();

  if (!mod && expoCryptoOverride === undefined && !secureCsprngUnavailable) {
    // Allow lazy recovery if native modules finished registering after initial import.
    cachedExpoCrypto = undefined;
    mod = loadExpoCryptoSafe();
  }

  if (mod && fillBytesFromNative(byteView, mod)) {
    secureCsprngUnavailable = false;
    lastProbeFailureCode = null;
    lastProbeFailureReason = null;
    return typedArray;
  }

  secureCsprngUnavailable = true;
  const reasonSuffix = lastProbeFailureReason ? ` (${lastProbeFailureReason})` : "";
  throw new Error(
    `Native expo-crypto CSPRNG is unavailable in this build${reasonSuffix}. Rebuild native app with 'npx expo run:android'.`,
  );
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

  const boundGetRandomValues = (<T extends TypedRandomArray>(arr: T): T =>
    polyfillGetRandomValues(arr, expoCryptoOverride)) as (<T extends TypedRandomArray>(
    arr: T,
  ) => T) & Record<symbol, unknown>;
  boundGetRandomValues[POLYFILL_MARKER] = true;

  if (expoCryptoOverride && probeExpoCryptoModule(expoCryptoOverride)) {
    secureCsprngUnavailable = false;
  } else if (
    targetGlobal === (globalThis as unknown as Record<string, unknown>) &&
    expoCryptoOverride === undefined
  ) {
    const mod = loadExpoCryptoSafe();
    const hasNativeGlobal = hasNonPolyfillGlobalGetRandomValues();
    if (hasNativeGlobal && !mod) {
      lastCsprngSource = "global-crypto";
    }
    secureCsprngUnavailable = !mod && !hasNativeGlobal && !preexistingCryptoGetRandomValues;
  }

  const currentGrv = cryptoObj.getRandomValues as
    | (Record<symbol, unknown> & ((...args: unknown[]) => unknown))
    | undefined;
  if (typeof currentGrv !== "function" || currentGrv[POLYFILL_MARKER]) {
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
