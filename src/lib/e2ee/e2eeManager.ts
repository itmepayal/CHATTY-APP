import {
  approveDeviceLinkApi,
  approveDeviceLinkRequestApi,
  beginE2EERecoveryApi,
  cancelDeviceLinkApi,
  cancelDeviceLinkRequestApi,
  completeDeviceLinkRequestApi,
  completeE2EERecoveryApi,
  createDeviceLinkRequestApi,
  denyDeviceLinkRequestApi,
  getDeviceLinkRequestStatusApi,
  getDeviceLinkStatusApi,
  getE2EEBackupApi,
  getE2EEStatusApi,
  getPendingDeviceLinkRequestsApi,
  getRegisteredDevicesApi,
  getTrustedDevicesWithStatusApi,
  getUserPublicKeyApi,
  issueDeviceChallengeApi,
  lookupPendingLinkSessionApi,
  registerE2EEKeysApi,
  requestDeviceLinkApi,
  resetE2EEIdentityApi,
  rotateDeviceApi,
  updateE2EEBackupApi,
  verifyDevicePossessionApi,
  type DeviceLinkV2EncryptedPayload,
  type DeviceLinkV2RequestPayload,
  type E2EEStatusResponse,
  type ResetE2EEIdentityResponse,
} from "./e2ee.api";
import {
  CRYPTO_RUNTIME_UNAVAILABLE_CODE,
  CryptoRuntimeError,
  aesGcmDecrypt,
  aesGcmEncrypt,
  assertCryptoReady,
  b64ToBytes,
  buildLinkAad,
  bytesToB64,
  bytesToUtf8,
  computeDevicePopProofMacNoble,
  decryptPrivateKeyBackup,
  decryptPrivateKeyBackupAsync,
  deriveLinkAesKeyV2,
  deriveRawEcdhAesKey,
  deriveSharedAesKey,
  encryptPrivateKeyBackup,
  encryptPrivateKeyBackupAsync,
  generateP256KeyPair,
  getMobileCryptoDiagnostics,
  isCryptoRuntimeError,
  jwkToPublicPointBytes,
  publicKeysMatch,
  randomIv,
  resetCryptoSelfTestLogForRetry,
  utf8ToBytes,
  verifyIdentityKeyUsable,
  type EcPrivateJwk,
  type EcPublicJwk,
} from "./e2eeCrypto";
import {
  clearDeviceCache,
  getDeviceId,
  getDeviceName,
  getDevicePlatform,
  registerCurrentDevice,
  resyncCurrentDeviceKey,
  type RegisterDeviceResult,
} from "./e2eeDevice";
import { ensurePersistentDeviceIdentity } from "./deviceIdentity";
import {
  decryptDeviceLinkPayloadV2,
  encryptDeviceLinkPayloadV2,
  generatePendingDeviceKeyPair,
  isValidPublicJwkV2,
} from "./keyTransferManager";
import { clearDecryptedMediaCache } from "./e2eeMedia";
import {
  clearPlaintextCache,
  assertSecureStorageAvailable,
  deleteKeyRecord,
  deletePendingLinkSessionRecord,
  generateRecoveryKey,
  getKeyRecord,
  getKeysHealthyFlag,
  getPendingLinkSessionRecord,
  getRecoveryKey,
  hasKeyRecord,
  rotateKeyRecord,
  saveKeyRecord,
  savePendingLinkSessionRecord,
  saveRecoveryKey,
  setKeysHealthyFlag,
  type MobileE2EEKeyRecord,
  type MobileE2EEKeyVersionEntry,
} from "./e2eeKeyStore";

export const E2EE_STATUS = {
  IDLE: "idle",
  LOADING: "loading",
  NOT_CONFIGURED: "not_configured",
  SETUP_REQUIRED: "setup_required",
  SETTING_UP: "setting_up",
  RESTORE_REQUIRED: "restore_required",
  RESTORING: "restoring",
  READY: "ready",
  ERROR: "error",
  ERROR_CRYPTO_UNAVAILABLE: "error_crypto_unavailable",
} as const;

export type MobileE2EEStatus = (typeof E2EE_STATUS)[keyof typeof E2EE_STATUS];

export const E2EE_GATE_STATES = {
  LOADING: "LOADING",
  NOT_CONFIGURED: "NOT_CONFIGURED",
  SETUP_REQUIRED: "SETUP_REQUIRED",
  RECOVERY_REQUIRED: "RECOVERY_REQUIRED",
  INITIALIZING: "INITIALIZING",
  VERIFYING: "VERIFYING",
  READY: "READY",
  ERROR: "ERROR",
} as const;

export type E2EEGateState = (typeof E2EE_GATE_STATES)[keyof typeof E2EE_GATE_STATES];

export const E2EE_LIFECYCLE_STATE = {
  UNINITIALIZED: "uninitialized",
  CHECKING_CRYPTO: "checking_crypto",
  CHECKING_SECURE_STORAGE: "checking_secure_storage",
  LOADING_KEYS: "loading_keys",
  GENERATING_KEYS: "generating_keys",
  REGISTERING_KEYS: "registering_keys",
  VERIFYING_KEYS: "verifying_keys",
  READY: "ready",
  ERROR: "error",
} as const;

export type MobileE2EELifecycleState =
  (typeof E2EE_LIFECYCLE_STATE)[keyof typeof E2EE_LIFECYCLE_STATE];

export const SECURE_STORAGE_UNAVAILABLE_CODE = "E2EE_SECURE_STORAGE_UNAVAILABLE";
export const SECURE_STORAGE_UNAVAILABLE_UI_MSG =
  "Secure key storage is unavailable. Your encryption keys have not been created.";

function isSecureStorageError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "");
  return msg.includes(SECURE_STORAGE_UNAVAILABLE_CODE);
}

export type CryptoProviderDiagnosticState =
  | "unchecked"
  | "available"
  | "unavailable"
  | "initialization_failed";

export type SecureStorageDiagnosticState =
  | "unchecked"
  | "available"
  | "unavailable"
  | "verification_failed";

export type LocalKeyDiagnosticState =
  | "unchecked"
  | "generated"
  | "restored"
  | "missing"
  | "invalid";

export type ServerKeyDiagnosticState =
  | "unchecked"
  | "registered"
  | "not_registered"
  | "verification_failed";

export const SECURE_STORAGE_VERIFICATION_FAILED_CODE =
  "E2EE_SECURE_STORAGE_VERIFICATION_FAILED";

function isSecureStorageVerificationError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "");
  return msg.includes(SECURE_STORAGE_VERIFICATION_FAILED_CODE);
}

export const E2EE_INIT_STEP = {
  IDLE: "idle",
  INITIALIZING: "initializing",
  VERIFYING_IDENTITY: "verifying_identity",
  REGISTERING_DEVICE: "registering_device",
  LOADING_KEYS: "loading_keys",
  READY: "ready",
  UNAVAILABLE: "unavailable",
  VERIFICATION_REQUIRED: "verification_required",
  RECOVERY_REQUIRED: "recovery_required",
} as const;

export type MobileE2EEInitStep = (typeof E2EE_INIT_STEP)[keyof typeof E2EE_INIT_STEP];

export type E2EEStatusTone = "success" | "warn" | "danger" | "muted";

export function getE2EEStatusDisplay(status: MobileE2EEStatus | string): {
  label: string;
  tone: E2EEStatusTone;
} {
  switch (status) {
    case E2EE_STATUS.READY:
      return { label: "Protection is active", tone: "success" };
    case E2EE_STATUS.RESTORE_REQUIRED:
      return { label: "Restore needed", tone: "warn" };
    case E2EE_STATUS.NOT_CONFIGURED:
    case E2EE_STATUS.SETUP_REQUIRED:
      return { label: "Setup required", tone: "warn" };
    case E2EE_STATUS.ERROR:
    case E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE:
      return { label: "Error", tone: "danger" };
    case E2EE_STATUS.IDLE:
    case E2EE_STATUS.LOADING:
    case E2EE_STATUS.SETTING_UP:
    case E2EE_STATUS.RESTORING:
    default:
      return { label: "Setting up...", tone: "muted" };
  }
}

export function resolveE2EEGateState(params: {
  status: MobileE2EEStatus | string;
  lifecycleState?: MobileE2EELifecycleState | string;
  initStep?: MobileE2EEInitStep | string;
}): E2EEGateState {
  const { status, lifecycleState, initStep } = params;
  switch (status) {
    case E2EE_STATUS.READY:
      return E2EE_GATE_STATES.READY;
    case E2EE_STATUS.NOT_CONFIGURED:
      return E2EE_GATE_STATES.NOT_CONFIGURED;
    case E2EE_STATUS.SETUP_REQUIRED:
      return E2EE_GATE_STATES.SETUP_REQUIRED;
    case E2EE_STATUS.RESTORE_REQUIRED:
      return E2EE_GATE_STATES.RECOVERY_REQUIRED;
    case E2EE_STATUS.ERROR:
    case E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE:
      return E2EE_GATE_STATES.ERROR;
    case E2EE_STATUS.SETTING_UP:
    case E2EE_STATUS.RESTORING:
      if (
        lifecycleState === E2EE_LIFECYCLE_STATE.VERIFYING_KEYS ||
        initStep === E2EE_INIT_STEP.VERIFYING_IDENTITY
      ) {
        return E2EE_GATE_STATES.VERIFYING;
      }
      return E2EE_GATE_STATES.INITIALIZING;
    case E2EE_STATUS.LOADING:
      if (
        lifecycleState === E2EE_LIFECYCLE_STATE.VERIFYING_KEYS ||
        initStep === E2EE_INIT_STEP.VERIFYING_IDENTITY
      ) {
        return E2EE_GATE_STATES.VERIFYING;
      }
      if (
        lifecycleState === E2EE_LIFECYCLE_STATE.CHECKING_CRYPTO ||
        lifecycleState === E2EE_LIFECYCLE_STATE.CHECKING_SECURE_STORAGE ||
        lifecycleState === E2EE_LIFECYCLE_STATE.LOADING_KEYS ||
        lifecycleState === E2EE_LIFECYCLE_STATE.GENERATING_KEYS ||
        lifecycleState === E2EE_LIFECYCLE_STATE.REGISTERING_KEYS
      ) {
        return E2EE_GATE_STATES.INITIALIZING;
      }
      return E2EE_GATE_STATES.LOADING;
    case E2EE_STATUS.IDLE:
    default:
      return E2EE_GATE_STATES.LOADING;
  }
}

export interface LoadedE2EEIdentity {
  userId: string;
  privateJwk: EcPrivateJwk;
  publicJwk: EcPublicJwk;
  version: number;
  history: MobileE2EEKeyVersionEntry[];
}

interface ActiveLinkSession {
  linkSessionId: string;
  linkingPin: string;
  expiresAt: string;
  ephemeralPrivateBytes: Uint8Array;
  ephemeralPublicJwk: EcPublicJwk;
}

class MobileE2EEManager {
  status: MobileE2EEStatus = E2EE_STATUS.IDLE;
  initStep: MobileE2EEInitStep = E2EE_INIT_STEP.IDLE;
  lifecycleState: MobileE2EELifecycleState = E2EE_LIFECYCLE_STATE.UNINITIALIZED;
  cryptoProviderState: CryptoProviderDiagnosticState = "unchecked";
  secureStorageState: SecureStorageDiagnosticState = "unchecked";
  localKeyState: LocalKeyDiagnosticState = "unchecked";
  serverKeyState: ServerKeyDiagnosticState = "unchecked";
  currentUserId: string | null = null;
  me: LoadedE2EEIdentity | null = null;
  serverStatus: E2EEStatusResponse | null = null;
  isDeviceRevoked = false;
  lastError: string | null = null;
  lastErrorCode: string | null = null;
  retryable = false;
  lastSyncedAt: number | null = null;
  newDeviceLinkState:
    | "idle"
    | "requesting"
    | "pending"
    | "approving"
    | "approved"
    | "denied"
    | "expired"
    | "error" = "idle";
  newDeviceLinkRequest: DeviceLinkV2RequestPayload | null = null;
  newDeviceLinkError: string | null = null;
  newDeviceLinkErrorCode: string | null = null;
  hasTrustedDevices: boolean | null = null;
  pendingApprovalRequests: DeviceLinkV2RequestPayload[] = [];
  linkDeniedNotice: string | null = null;

  private initInFlight: Promise<MobileE2EEStatus> | null = null;
  private setupInFlight: Promise<MobileE2EEStatus> | null = null;
  private readyPromise: Promise<MobileE2EEStatus> = Promise.resolve(E2EE_STATUS.IDLE);
  private cryptoUnavailableCachedForUid: string | null = null;
  private activeLinkSession: ActiveLinkSession | null = null;
  private newDeviceLinkInFlight: Promise<DeviceLinkV2RequestPayload | null> | null = null;
  private consumeV2InFlight: Promise<LoadedE2EEIdentity | null> | null = null;
  private consumedLinkRequestIds = new Set<string>();
  private resyncInFlight: Promise<RegisterDeviceResult> | null = null;
  private refreshInFlight: Promise<E2EEStatusResponse | null> | null = null;
  private consumeLinkInFlight: Promise<LoadedE2EEIdentity> | null = null;
  private listeners = new Set<(status: MobileE2EEStatus) => void>();
  private deviceLinkListeners = new Set<() => void>();

  async hasLocalKey(userId?: string | null): Promise<boolean> {
    const uid = userId || this.currentUserId;
    if (!uid) return false;
    if (this.me?.userId === String(uid) && this.me?.privateJwk?.d) return true;
    return hasKeyRecord(String(uid));
  }

  async resyncDeviceKey(): Promise<RegisterDeviceResult> {
    const uid = this.currentUserId;
    const pub = this.me?.publicJwk;
    if (!uid || !pub) return null;
    if (this.resyncInFlight) return this.resyncInFlight;

    this.resyncInFlight = (async () => {
      try {
        const res = await resyncCurrentDeviceKey(uid, pub);
        if (res && "isRevoked" in res && res.isRevoked) {
          this.isDeviceRevoked = true;
          this.me = null;
          this.lastError = "This device was revoked.";
          this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
        } else if (res && "resyncFailed" in res && res.resyncFailed) {
          this.lastError = res.reason;
          this.setStatus(E2EE_STATUS.ERROR);
        } else if (res) {
          this.lastError = null;
          await setKeysHealthyFlag(uid, true);
        }
        return res;
      } finally {
        this.resyncInFlight = null;
      }
    })();

    return this.resyncInFlight;
  }

  subscribe(fn: (status: MobileE2EEStatus) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  subscribeDeviceLink(fn: () => void): () => void {
    this.deviceLinkListeners.add(fn);
    return () => {
      this.deviceLinkListeners.delete(fn);
    };
  }

  private notifyDeviceLinkListeners() {
    for (const fn of this.deviceLinkListeners) {
      try {
        fn();
      } catch {
        // ignore listener errors
      }
    }
  }

  private notifyListeners(next: MobileE2EEStatus): void {
    for (const fn of this.listeners) {
      try {
        fn(next);
      } catch {
        // ignore subscriber errors
      }
    }
  }

  getGateState(): E2EEGateState {
    return resolveE2EEGateState({
      status: this.status,
      lifecycleState: this.lifecycleState,
      initStep: this.initStep,
    });
  }

  enterSetup(): MobileE2EEStatus {
    if (
      this.status === E2EE_STATUS.NOT_CONFIGURED ||
      this.status === E2EE_STATUS.SETUP_REQUIRED
    ) {
      this.lastError = null;
      this.lastErrorCode = null;
      return this.setStatus(E2EE_STATUS.SETUP_REQUIRED);
    }
    return this.status;
  }

  exitSetup(): MobileE2EEStatus {
    if (this.status === E2EE_STATUS.SETUP_REQUIRED) {
      this.lastError = null;
      this.lastErrorCode = null;
      return this.setStatus(E2EE_STATUS.NOT_CONFIGURED);
    }
    return this.status;
  }

  failSessionResolution(
    message = "Unable to verify your account session. Check your connection and try again.",
  ): MobileE2EEStatus {
    this.me = null;
    this.lastError = message;
    this.lastErrorCode = "SESSION_USER_UNRESOLVED";
    this.retryable = true;
    return this.setStatus(E2EE_STATUS.ERROR);
  }

  private setInitStep(step: MobileE2EEInitStep): void {
    this.initStep = step;
  }

  private setLifecycleState(state: MobileE2EELifecycleState): void {
    const changed = this.lifecycleState !== state;
    this.lifecycleState = state;
    if (
      changed &&
      (this.status === E2EE_STATUS.LOADING ||
        this.status === E2EE_STATUS.SETTING_UP ||
        this.status === E2EE_STATUS.RESTORING)
    ) {
      this.notifyListeners(this.status);
    }
  }

  private async persistAndVerifyKeyRecord(
    uid: string,
    record: {
      privateJwk: EcPrivateJwk;
      publicJwk: EcPublicJwk;
      version?: number;
      history?: MobileE2EEKeyVersionEntry[];
    },
  ): Promise<MobileE2EEKeyRecord> {
    if (!verifyIdentityKeyUsable(record.privateJwk, record.publicJwk)) {
      this.localKeyState = "invalid";
      throw new Error("E2EE_KEY_INVALID: Generated or restored keypair failed cryptographic self-check.");
    }
    const saved = await saveKeyRecord(uid, record);
    const readback = await getKeyRecord(uid);
    if (
      !readback?.privateJwk?.d ||
      !readback?.publicJwk?.x ||
      !publicKeysMatch(readback.publicJwk, record.publicJwk) ||
      !verifyIdentityKeyUsable(readback.privateJwk, readback.publicJwk)
    ) {
      this.secureStorageState = "verification_failed";
      throw new Error(
        `${SECURE_STORAGE_VERIFICATION_FAILED_CODE}: Secure storage readback verification failed after writing identity key.`,
      );
    }
    this.secureStorageState = "available";
    return saved;
  }

  private async verifyRegisteredServerPublicKey(
    uid: string,
    expectedPublicJwk: EcPublicJwk,
  ): Promise<void> {
    try {
      const registered = await getUserPublicKeyApi(uid);
      if (
        !registered?.publicKey ||
        !publicKeysMatch(expectedPublicJwk, registered.publicKey)
      ) {
        this.serverKeyState = "verification_failed";
        throw new Error(
          "SERVER_KEY_VERIFICATION_FAILED: Registered server public key fingerprint does not match local device key.",
        );
      }
      this.serverKeyState = "registered";
    } catch (err: unknown) {
      this.serverKeyState = "verification_failed";
      throw err;
    }
  }

  private setStatus(next: MobileE2EEStatus): MobileE2EEStatus {
    this.status = next;
    switch (next) {
      case E2EE_STATUS.READY:
        this.initStep = E2EE_INIT_STEP.READY;
        this.lifecycleState = E2EE_LIFECYCLE_STATE.READY;
        break;
      case E2EE_STATUS.RESTORE_REQUIRED:
      case E2EE_STATUS.NOT_CONFIGURED:
      case E2EE_STATUS.SETUP_REQUIRED:
        this.initStep = E2EE_INIT_STEP.RECOVERY_REQUIRED;
        break;
      case E2EE_STATUS.ERROR:
      case E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE:
        this.initStep = E2EE_INIT_STEP.UNAVAILABLE;
        this.lifecycleState = E2EE_LIFECYCLE_STATE.ERROR;
        break;
      case E2EE_STATUS.LOADING:
      case E2EE_STATUS.SETTING_UP:
      case E2EE_STATUS.RESTORING:
        if (
          this.initStep === E2EE_INIT_STEP.IDLE ||
          this.initStep === E2EE_INIT_STEP.READY ||
          this.initStep === E2EE_INIT_STEP.UNAVAILABLE
        ) {
          this.initStep = E2EE_INIT_STEP.INITIALIZING;
        }
        break;
      default:
        this.initStep = E2EE_INIT_STEP.IDLE;
        this.lifecycleState = E2EE_LIFECYCLE_STATE.UNINITIALIZED;
    }
    this.notifyListeners(next);
    return next;
  }

  private requireSecureCrypto(uid?: string | null): void {
    try {
      assertCryptoReady({ reprobe: true });
    } catch (err: unknown) {
      if (err instanceof CryptoRuntimeError || isCryptoRuntimeError(err)) {
        const diag = getMobileCryptoDiagnostics();
        this.cryptoProviderState =
          (err instanceof CryptoRuntimeError && err.nativeModuleMissing) ||
          diag.nativeModuleMissing
            ? "unavailable"
            : "initialization_failed";
        if (uid) this.cryptoUnavailableCachedForUid = uid;
        this.lastErrorCode = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
        this.lastError =
          err instanceof Error
            ? err.message
            : "Secure cryptography is unavailable in this app build. Install a compatible development build.";
        this.retryable = true;
        this.setStatus(E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
      }
      throw err;
    }
  }

  async whenReady(timeoutMs = 5000): Promise<MobileE2EEStatus> {
    if (this.status === E2EE_STATUS.READY && this.me?.privateJwk) {
      return this.status;
    }
    if (this.initInFlight) {
      await Promise.race([
        this.initInFlight,
        new Promise((resolve) => setTimeout(resolve, timeoutMs)),
      ]);
      return this.status;
    }
    return this.readyPromise;
  }

  async retryInit(userId?: string | null): Promise<MobileE2EEStatus> {
    const uid = userId || this.currentUserId;
    if (!uid) return this.setStatus(E2EE_STATUS.IDLE);
    if (this.initInFlight) {
      await this.initInFlight.catch(() => {});
    }
    this.cryptoUnavailableCachedForUid = null;
    this.lastError = null;
    this.lastErrorCode = null;
    this.retryable = false;
    resetCryptoSelfTestLogForRetry();
    return this.init(uid, { force: true });
  }

  async init(userId: string, opts?: { force?: boolean }): Promise<MobileE2EEStatus> {
    if (!userId) return this.setStatus(E2EE_STATUS.IDLE);
    const uid = String(userId);

    if (
      !opts?.force &&
      this.currentUserId === uid &&
      this.status === E2EE_STATUS.READY &&
      this.me?.privateJwk
    ) {
      return this.status;
    }

    if (
      !opts?.force &&
      this.currentUserId === uid &&
      this.status === E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE &&
      this.cryptoUnavailableCachedForUid === uid
    ) {
      return this.status;
    }

    if (this.initInFlight && this.currentUserId === uid) {
      return this.initInFlight;
    }

    this.currentUserId = uid;
    if (opts?.force) {
      this.cryptoUnavailableCachedForUid = null;
    }
    this.lastError = null;
    this.lastErrorCode = null;
    this.retryable = false;
    this.setInitStep(E2EE_INIT_STEP.INITIALIZING);
    this.setStatus(E2EE_STATUS.LOADING);

    let runSettled = false;
    const run = (async (): Promise<MobileE2EEStatus> => {
      await Promise.resolve();
      let localRecord: MobileE2EEKeyRecord | null = null;
      try {
        // Step 1: Verify cryptographic runtime (re-probing native expo-crypto cleanly).
        this.setLifecycleState(E2EE_LIFECYCLE_STATE.CHECKING_CRYPTO);
        try {
          assertCryptoReady({ reprobe: true });
          this.cryptoProviderState = "available";
        } catch (cryptoErr: unknown) {
          const diag = getMobileCryptoDiagnostics();
          this.cryptoProviderState =
            (cryptoErr instanceof CryptoRuntimeError && cryptoErr.nativeModuleMissing) ||
            diag.nativeModuleMissing
              ? "unavailable"
              : "initialization_failed";
          this.me = null;
          this.cryptoUnavailableCachedForUid = uid;
          this.lastErrorCode = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
          this.lastError =
            cryptoErr instanceof Error
              ? cryptoErr.message
              : "Crypto runtime unavailable.";
          this.retryable = true;
          console.warn("[Mobile E2EE Manager] Crypto runtime self-test failed:", this.lastError);
          return this.setStatus(E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
        }

        // Step 2: Fail closed if hardware-backed / native SecureStore is unavailable.
        this.setLifecycleState(E2EE_LIFECYCLE_STATE.CHECKING_SECURE_STORAGE);
        await assertSecureStorageAvailable();
        this.secureStorageState = "available";

        // Step 3: Purge legacy plaintext caches and load stored identity keys.
        this.setLifecycleState(E2EE_LIFECYCLE_STATE.LOADING_KEYS);
        await clearPlaintextCache(uid);
        this.setInitStep(E2EE_INIT_STEP.VERIFYING_IDENTITY);
        localRecord = await getKeyRecord(uid);
        if (!localRecord?.privateJwk?.d || !localRecord?.publicJwk?.x) {
          this.localKeyState = "missing";
        } else if (
          !verifyIdentityKeyUsable(localRecord.privateJwk, localRecord.publicJwk)
        ) {
          this.localKeyState = "invalid";
          this.me = null;
          this.lastErrorCode = "IDENTITY_KEY_CORRUPTED";
          this.lastError =
            "Stored local encryption key pair is corrupted. Restore using your recovery key or link another device.";
          this.retryable = false;
          localRecord = null;
          return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
        } else {
          this.localKeyState = "restored";
        }

        this.setLifecycleState(E2EE_LIFECYCLE_STATE.VERIFYING_KEYS);
        let server: E2EEStatusResponse;
        try {
          server = await getE2EEStatusApi();
        } catch (statusErr) {
          this.serverKeyState = "verification_failed";
          throw statusErr;
        }
        this.serverStatus = server;
        this.lastSyncedAt = Date.now();

        const hasServerKey = Boolean(server?.hasPublicKey || server?.hasKey);
        const hasServerBackup = Boolean(server?.hasBackup);
        this.serverKeyState = hasServerKey ? "registered" : "not_registered";

        if (!hasServerKey) {
          if (!localRecord?.privateJwk?.d || !localRecord?.publicJwk?.x) {
            return await this.autoSetupIdentity();
          }
          // Incomplete onboarding or existing local key while server has no key:
          // upload the existing local public key without generating a second identity.
          return await this.uploadExistingLocalIdentity(uid, localRecord);
        }

        if (localRecord?.privateJwk?.d && localRecord?.publicJwk?.x) {
          const myDevId = await getDeviceId();
          const [registered, devicesStatus, devices] = await Promise.all([
            getUserPublicKeyApi(uid).catch(() => null),
            getTrustedDevicesWithStatusApi(myDevId).catch(() => null),
            getRegisteredDevicesApi().catch(() => null),
          ]);
          const serverKey = registered?.publicKey;
          const history = Array.isArray(localRecord.history)
            ? localRecord.history
            : [];
          const mine = Array.isArray(devices)
            ? devices.find((d) => d.deviceId === myDevId)
            : undefined;
          const currentTrust = devicesStatus?.currentDeviceTrustStatus || null;

          if (mine?.isRevoked || currentTrust === "revoked") {
            await this.handleDeviceRevocation(myDevId);
            return this.status;
          }

          if (currentTrust === "pending_verification") {
            try {
              const ch = await issueDeviceChallengeApi({
                deviceId: myDevId,
                purpose: "device_verify",
              });
              const proofMac = computeDevicePopProofMacNoble({
                privateJwk: localRecord.privateJwk,
                serverEphemeralPublicKey: ch.serverEphemeralPublicKey,
                nonce: ch.nonce,
                userId: uid,
                deviceId: myDevId,
                challengeId: ch.challengeId,
                purpose: "device_verify",
              });
              await verifyDevicePossessionApi({
                deviceId: myDevId,
                challengeId: ch.challengeId,
                proofMac,
              });
            } catch (popErr: any) {
              const errCode =
                popErr?.response?.data?.code || popErr?.response?.data?.errorCode || "";
              if (errCode === "DEVICE_REVOKED") {
                await this.handleDeviceRevocation(myDevId);
                return this.status;
              }
              this.me = null;
              this.lastError =
                popErr?.response?.data?.message ||
                "Verify this device from one of your other trusted devices to continue.";
              this.lastErrorCode = "DEVICE_VERIFICATION_REQUIRED";
              this.retryable = false;
              return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
            }
          }

          let matched = Boolean(
            serverKey && publicKeysMatch(localRecord.publicJwk, serverKey),
          );
          if (!matched && serverKey) {
            matched = history.some((h) => publicKeysMatch(h?.publicJwk, serverKey));
          }
          if (!matched && mine && !mine.isRevoked && mine.publicKey) {
            matched = publicKeysMatch(localRecord.publicJwk, mine.publicKey);
          }

          const deviceKeyMismatch = Boolean(
            mine &&
              !mine.isRevoked &&
              mine.publicKey &&
              !publicKeysMatch(localRecord.publicJwk, mine.publicKey),
          );

          if (matched || !serverKey || deviceKeyMismatch) {
            this.setInitStep(E2EE_INIT_STEP.REGISTERING_DEVICE);
            this.setLifecycleState(E2EE_LIFECYCLE_STATE.REGISTERING_KEYS);
            const regRes = deviceKeyMismatch
              ? await resyncCurrentDeviceKey(uid, localRecord.publicJwk)
              : await registerCurrentDevice(uid, localRecord.publicJwk);

            if (regRes && "isRevoked" in regRes && regRes.isRevoked) {
              await this.handleDeviceRevocation(myDevId);
              return this.status;
            }
            if (regRes && "resyncFailed" in regRes && regRes.resyncFailed) {
              this.me = null;
              this.lastError = regRes.reason;
              this.lastErrorCode = "DEVICE_RESYNC_FAILED";
              this.retryable = true;
              console.warn("[Mobile E2EE Manager] Device key resync failed:", regRes.reason);
              return this.setStatus(E2EE_STATUS.ERROR);
            }

            if (matched || !serverKey || (regRes && !("resyncFailed" in regRes))) {
              this.setLifecycleState(E2EE_LIFECYCLE_STATE.VERIFYING_KEYS);
              this.me = {
                userId: uid,
                privateJwk: localRecord.privateJwk,
                publicJwk: localRecord.publicJwk,
                version: localRecord.version || 1,
                history,
              };
              this.isDeviceRevoked = false;
              this.lastError = null;
              this.lastErrorCode = null;
              this.retryable = false;
              this.lastSyncedAt = Date.now();
              await setKeysHealthyFlag(uid, true);
              return this.setStatus(E2EE_STATUS.READY);
            }
          } else if (serverKey && !matched) {
            this.serverKeyState = "verification_failed";
            this.lastError =
              "Local encryption key does not match your registered account key. Restore or link your active device.";
            this.lastErrorCode = "IDENTITY_MISMATCH";
          }
        }

        // Local identity missing or mismatched: enter RESTORE_REQUIRED (One-Tap Approval / explicit recovery).
        // Never auto-bypass verification via cached vault recovery keys.
        this.me = null;
        return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
      } catch (err: any) {
        if (isCryptoRuntimeError(err)) {
          const diag = getMobileCryptoDiagnostics();
          this.cryptoProviderState =
            (err instanceof CryptoRuntimeError && err.nativeModuleMissing) ||
            diag.nativeModuleMissing
              ? "unavailable"
              : "initialization_failed";
          this.me = null;
          this.cryptoUnavailableCachedForUid = uid;
          this.lastErrorCode = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
          this.lastError = err?.message || "Crypto runtime unavailable.";
          this.retryable = true;
          console.warn("[Mobile E2EE Manager] init crypto error:", this.lastError);
          return this.setStatus(E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
        }
        if (isSecureStorageVerificationError(err)) {
          this.secureStorageState = "verification_failed";
          this.me = null;
          this.lastErrorCode = SECURE_STORAGE_VERIFICATION_FAILED_CODE;
          this.lastError =
            err instanceof Error
              ? err.message
              : "Secure key storage verification failed.";
          this.retryable = true;
          return this.setStatus(E2EE_STATUS.ERROR);
        }
        if (isSecureStorageError(err)) {
          this.secureStorageState = "unavailable";
          this.me = null;
          this.lastErrorCode = SECURE_STORAGE_UNAVAILABLE_CODE;
          this.lastError = SECURE_STORAGE_UNAVAILABLE_UI_MSG;
          this.retryable = true;
          console.warn("[Mobile E2EE Manager] Secure storage unavailable during init.");
          return this.setStatus(E2EE_STATUS.ERROR);
        }
        // Offline / startup fallback: unlock local stored key ONLY if previously verified healthy!
        // Never bypass incomplete onboarding registration when offline.
        const healthyOffline =
          localRecord?.privateJwk?.d &&
          localRecord?.publicJwk?.x &&
          (await getKeysHealthyFlag(uid).catch(() => false));
        if (
          healthyOffline &&
          localRecord?.privateJwk?.d &&
          localRecord?.publicJwk?.x &&
          verifyIdentityKeyUsable(localRecord.privateJwk, localRecord.publicJwk)
        ) {
          this.me = {
            userId: uid,
            privateJwk: localRecord.privateJwk,
            publicJwk: localRecord.publicJwk,
            version: localRecord.version || 1,
            history: Array.isArray(localRecord.history) ? localRecord.history : [],
          };
          return this.setStatus(E2EE_STATUS.READY);
        }
        const serverMsg =
          err?.response?.data?.message || err?.message || "E2EE initialization failed";
        this.lastError = serverMsg;
        this.lastErrorCode = err?.response?.status
          ? `INIT_HTTP_${err.response.status}`
          : "INIT_FAILED";
        this.retryable = true;
        console.warn("[Mobile E2EE Manager] init error:", serverMsg);
        return this.setStatus(E2EE_STATUS.ERROR);
      } finally {
        runSettled = true;
        this.initInFlight = null;
      }
    })();

    if (!runSettled) {
      this.initInFlight = run;
    }
    this.readyPromise = run.catch(() => this.status);
    return run;
  }

  private async uploadExistingLocalIdentity(
    uid: string,
    localRecord: MobileE2EEKeyRecord,
  ): Promise<MobileE2EEStatus> {
    this.requireSecureCrypto(uid);
    this.setStatus(E2EE_STATUS.SETTING_UP);
    this.setLifecycleState(E2EE_LIFECYCLE_STATE.REGISTERING_KEYS);
    try {
      let recoveryKey = await getRecoveryKey(uid);
      if (!recoveryKey) {
        recoveryKey = generateRecoveryKey();
        await saveRecoveryKey(uid, recoveryKey);
      }
      const backup = await encryptPrivateKeyBackupAsync(localRecord.privateJwk, recoveryKey);
      await registerE2EEKeysApi({
        publicKey: localRecord.publicJwk,
        encryptedPrivateKey: backup.serialized,
        backupVersion: localRecord.version || 1,
        deviceId: await getDeviceId().catch(() => undefined),
        deviceName: getDeviceName(),
        platform: getDevicePlatform(),
      });
      const regRes = await registerCurrentDevice(uid, localRecord.publicJwk);
      if (regRes && "isRevoked" in regRes && regRes.isRevoked) {
        this.isDeviceRevoked = true;
        this.me = null;
        return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
      }
      if (regRes && "resyncFailed" in regRes && regRes.resyncFailed) {
        this.me = null;
        this.lastError = regRes.reason;
        this.lastErrorCode = "DEVICE_RESYNC_FAILED";
        this.retryable = true;
        return this.setStatus(E2EE_STATUS.ERROR);
      }
      this.setLifecycleState(E2EE_LIFECYCLE_STATE.VERIFYING_KEYS);
      await this.verifyRegisteredServerPublicKey(uid, localRecord.publicJwk);
      this.me = {
        userId: uid,
        privateJwk: localRecord.privateJwk,
        publicJwk: localRecord.publicJwk,
        version: localRecord.version || 1,
        history: Array.isArray(localRecord.history) ? localRecord.history : [],
      };
      this.isDeviceRevoked = false;
      this.lastError = null;
      this.lastErrorCode = null;
      this.retryable = false;
      this.lastSyncedAt = Date.now();
      await setKeysHealthyFlag(uid, true);
      return this.setStatus(E2EE_STATUS.READY);
    } catch (err: any) {
      if (err?.response?.status === 409) {
        return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
      }
      this.lastError =
        err?.response?.data?.message ||
        err?.message ||
        "Failed to complete encryption setup";
      this.lastErrorCode = err?.response?.status
        ? `SETUP_HTTP_${err.response.status}`
        : "SETUP_FAILED";
      this.retryable = true;
      return this.setStatus(E2EE_STATUS.ERROR);
    }
  }

  async autoSetupIdentity(): Promise<MobileE2EEStatus> {
    if (!this.currentUserId) return this.setStatus(E2EE_STATUS.NOT_CONFIGURED);
    if (this.setupInFlight) return this.setupInFlight;
    const uid = this.currentUserId;

    const run = (async (): Promise<MobileE2EEStatus> => {
      this.setLifecycleState(E2EE_LIFECYCLE_STATE.CHECKING_CRYPTO);
      this.requireSecureCrypto(uid);
      this.setLifecycleState(E2EE_LIFECYCLE_STATE.CHECKING_SECURE_STORAGE);
      await assertSecureStorageAvailable();
      this.lastError = null;
      this.lastErrorCode = null;
      this.retryable = false;
      this.isDeviceRevoked = false;
      this.setStatus(E2EE_STATUS.SETTING_UP);
      this.setLifecycleState(E2EE_LIFECYCLE_STATE.GENERATING_KEYS);

      try {
        const { privateJwk, publicJwk } = generateP256KeyPair();
        const recoveryKey = generateRecoveryKey();
        const backup = await encryptPrivateKeyBackupAsync(privateJwk, recoveryKey);

        // Commit the only private-key copy to protected local storage + readback verify
        // before publishing the public identity.
        const saved = await this.persistAndVerifyKeyRecord(uid, {
          privateJwk,
          publicJwk,
          version: 1,
        });
        this.localKeyState = "generated";
        await saveRecoveryKey(uid, recoveryKey);

        this.setLifecycleState(E2EE_LIFECYCLE_STATE.REGISTERING_KEYS);
        this.setInitStep(E2EE_INIT_STEP.REGISTERING_DEVICE);
        await registerE2EEKeysApi({
          publicKey: publicJwk,
          encryptedPrivateKey: backup.serialized,
          backupVersion: 1,
          deviceId: await getDeviceId().catch(() => undefined),
          deviceName: getDeviceName(),
          platform: getDevicePlatform(),
        });

        this.me = {
          userId: uid,
          privateJwk,
          publicJwk,
          version: saved.version,
          history: saved.history || [],
        };
        const regRes = await registerCurrentDevice(uid, publicJwk);
        if (regRes && "isRevoked" in regRes && regRes.isRevoked) {
          this.isDeviceRevoked = true;
          this.me = null;
          return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
        }
        if (regRes && "resyncFailed" in regRes && regRes.resyncFailed) {
          this.me = null;
          this.lastError = regRes.reason;
          this.lastErrorCode = "DEVICE_REGISTRATION_FAILED";
          this.retryable = true;
          return this.setStatus(E2EE_STATUS.ERROR);
        }
        this.setLifecycleState(E2EE_LIFECYCLE_STATE.VERIFYING_KEYS);
        this.setInitStep(E2EE_INIT_STEP.VERIFYING_IDENTITY);
        await this.verifyRegisteredServerPublicKey(uid, publicJwk);
        await setKeysHealthyFlag(uid, true);
        try {
          this.serverStatus = await getE2EEStatusApi();
        } catch {
          // non-fatal
        }
        this.lastSyncedAt = Date.now();
        return this.setStatus(E2EE_STATUS.READY);
      } catch (err: any) {
        if (err?.response?.status === 409) {
          await deleteKeyRecord(uid).catch(() => {});
          await setKeysHealthyFlag(uid, false).catch(() => {});
          this.me = null;
          return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
        }
        throw err;
      } finally {
        this.setupInFlight = null;
      }
    })();

    this.setupInFlight = run;
    this.readyPromise = run.catch(() => this.status);
    return run;
  }

  async setupIdentity(
    passphrase: string,
    options?: { recoveryKey?: string },
  ): Promise<MobileE2EEStatus> {
    if (!this.currentUserId) return this.setStatus(E2EE_STATUS.NOT_CONFIGURED);
    if (this.setupInFlight) return this.setupInFlight;

    const cleanPassphrase = String(passphrase || "").trim();
    if (cleanPassphrase.length < 6) {
      throw new Error("Recovery password must be at least 6 characters.");
    }
    const cleanRecoveryKey = options?.recoveryKey?.trim() || undefined;
    const uid = this.currentUserId;

    const run = (async (): Promise<MobileE2EEStatus> => {
      this.setLifecycleState(E2EE_LIFECYCLE_STATE.CHECKING_CRYPTO);
      this.requireSecureCrypto(uid);
      this.setLifecycleState(E2EE_LIFECYCLE_STATE.CHECKING_SECURE_STORAGE);
      await assertSecureStorageAvailable();
      this.lastError = null;
      this.lastErrorCode = null;
      this.retryable = false;
      this.setStatus(E2EE_STATUS.SETTING_UP);
      this.setLifecycleState(E2EE_LIFECYCLE_STATE.GENERATING_KEYS);

      try {
        const existingLocal = await getKeyRecord(uid);
        const hasExistingPair = Boolean(
          existingLocal?.privateJwk?.d && existingLocal?.publicJwk?.x,
        );
        const pair = hasExistingPair ? null : generateP256KeyPair();
        const privateJwk = existingLocal?.privateJwk ?? pair!.privateJwk;
        const publicJwk = existingLocal?.publicJwk ?? pair!.publicJwk;
        const backup = await encryptPrivateKeyBackupAsync(privateJwk, cleanPassphrase, {
          recoveryKey: cleanRecoveryKey,
        });

        const saved = await this.persistAndVerifyKeyRecord(uid, {
          privateJwk,
          publicJwk,
          version: existingLocal?.version || 1,
        });
        this.localKeyState = hasExistingPair ? "restored" : "generated";
        await saveRecoveryKey(uid, cleanRecoveryKey || cleanPassphrase);

        this.setLifecycleState(E2EE_LIFECYCLE_STATE.REGISTERING_KEYS);
        this.setInitStep(E2EE_INIT_STEP.REGISTERING_DEVICE);
        await registerE2EEKeysApi({
          publicKey: publicJwk,
          encryptedPrivateKey: backup.serialized,
          backupVersion: existingLocal?.version || 1,
        });

        const regRes = await registerCurrentDevice(uid, publicJwk);
        if (regRes && "isRevoked" in regRes && regRes.isRevoked) {
          this.isDeviceRevoked = true;
          this.me = null;
          this.lastError = "This device has been revoked.";
          this.lastErrorCode = "DEVICE_REVOKED";
          this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
          throw new Error("This device has been revoked.");
        }
        if (regRes && "resyncFailed" in regRes && regRes.resyncFailed) {
          this.me = null;
          this.lastError = regRes.reason;
          this.lastErrorCode = "DEVICE_RESYNC_FAILED";
          this.retryable = true;
          this.setStatus(E2EE_STATUS.ERROR);
          throw new Error(regRes.reason);
        }

        this.setLifecycleState(E2EE_LIFECYCLE_STATE.VERIFYING_KEYS);
        this.setInitStep(E2EE_INIT_STEP.VERIFYING_IDENTITY);
        await this.verifyRegisteredServerPublicKey(uid, publicJwk);

        this.me = {
          userId: uid,
          privateJwk,
          publicJwk,
          version: saved.version,
          history: saved.history || [],
        };

        try {
          this.serverStatus = await getE2EEStatusApi();
        } catch {
          // non-fatal
        }
        await setKeysHealthyFlag(uid, true);
        clearDeviceCache(uid);
        this.isDeviceRevoked = false;
        this.lastSyncedAt = Date.now();
        this.readyPromise = Promise.resolve(E2EE_STATUS.READY);
        return this.setStatus(E2EE_STATUS.READY);
      } catch (err: unknown) {
        if (isCryptoRuntimeError(err)) {
          this.cryptoUnavailableCachedForUid = uid;
          this.lastErrorCode = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
          this.lastError = err instanceof Error ? err.message : "Crypto runtime unavailable.";
          this.retryable = true;
          this.setStatus(E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
        } else if (isSecureStorageVerificationError(err)) {
          this.secureStorageState = "verification_failed";
          this.lastErrorCode = SECURE_STORAGE_VERIFICATION_FAILED_CODE;
          this.lastError =
            err instanceof Error
              ? err.message
              : "Secure key storage verification failed.";
          this.retryable = true;
          this.setStatus(E2EE_STATUS.ERROR);
        } else if (isSecureStorageError(err)) {
          this.secureStorageState = "unavailable";
          this.lastErrorCode = SECURE_STORAGE_UNAVAILABLE_CODE;
          this.lastError = SECURE_STORAGE_UNAVAILABLE_UI_MSG;
          this.retryable = true;
          this.setStatus(E2EE_STATUS.ERROR);
        } else {
          const status = (err as { response?: { status?: number } })?.response?.status;
          if (status === 409) {
            this.lastError = "An encryption identity already exists for this account. Please restore it.";
            this.lastErrorCode = "IDENTITY_CONFLICT";
            this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
          } else if (this.status === E2EE_STATUS.SETTING_UP) {
            const msg =
              (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
              (err instanceof Error ? err.message : "Failed to enable encryption.");
            this.lastError = msg;
            this.lastErrorCode = status ? `SETUP_HTTP_${status}` : "SETUP_FAILED";
            this.retryable = true;
            this.setStatus(E2EE_STATUS.ERROR);
          }
        }
        throw err;
      } finally {
        this.setupInFlight = null;
      }
    })();

    this.setupInFlight = run;
    return run;
  }

  async changePassphrase(
    currentPassphrase: string,
    newPassphrase: string,
  ): Promise<{ hasBackup?: boolean; backupVersion?: number; backupUpdatedAt?: string }> {
    this.requireSecureCrypto(this.currentUserId);
    if (this.status !== E2EE_STATUS.READY || !this.currentUserId) {
      throw new Error("Encryption must be active before changing your recovery password.");
    }
    const cleanCurrent = String(currentPassphrase || "").trim();
    const cleanNew = String(newPassphrase || "").trim();
    if (!cleanCurrent) {
      throw new Error("Please enter your current recovery password.");
    }
    if (cleanNew.length < 6) {
      throw new Error("New recovery password must be at least 6 characters.");
    }

    const uid = this.currentUserId;
    await assertSecureStorageAvailable();
    const backupData = await getE2EEBackupApi();
    if (!backupData?.encryptedPrivateKey) {
      throw new Error("No encrypted key backup found on server.");
    }

    // Throws if current recovery password is wrong; nothing is modified
    const privateJwk = decryptPrivateKeyBackup(backupData.encryptedPrivateKey, cleanCurrent);
    const reEncrypted = encryptPrivateKeyBackup(privateJwk, cleanNew);
    const nextVersion = (backupData.backupVersion || 1) + 1;

    const updated = await updateE2EEBackupApi({
      encryptedPrivateKey: reEncrypted.serialized,
      backupVersion: nextVersion,
    });

    if (this.me) {
      await saveKeyRecord(uid, {
        privateJwk: this.me.privateJwk,
        publicJwk: this.me.publicJwk,
        version: nextVersion,
        history: this.me.history,
      });
      this.me.version = nextVersion;
    }
    await saveRecoveryKey(uid, cleanNew);
    try {
      this.serverStatus = await getE2EEStatusApi();
    } catch {
      // non-fatal
    }
    this.lastSyncedAt = Date.now();
    this.setStatus(this.status);
    return (updated as { hasBackup?: boolean; backupVersion?: number; backupUpdatedAt?: string }) || {};
  }

  async getStoredRecoveryKey(): Promise<string | null> {
    if (!this.currentUserId) return null;
    return getRecoveryKey(this.currentUserId);
  }

  async verifyRecoveryPassword(passphrase: string): Promise<boolean> {
    const clean = String(passphrase || "").trim();
    if (!clean || !this.currentUserId) return false;
    const stored = await getRecoveryKey(this.currentUserId).catch(() => null);
    if (stored && stored === clean) {
      return true;
    }
    try {
      const backup = await getE2EEBackupApi();
      if (!backup?.encryptedPrivateKey) return false;
      decryptPrivateKeyBackup(backup.encryptedPrivateKey, clean);
      return true;
    } catch {
      return false;
    }
  }

  async refreshServerStatus(): Promise<E2EEStatusResponse | null> {
    if (!this.currentUserId) return null;
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = (async () => {
      try {
        this.serverStatus = await getE2EEStatusApi();
        this.lastSyncedAt = Date.now();
        this.setStatus(this.status);
        return this.serverStatus;
      } catch {
        return this.serverStatus;
      } finally {
        this.refreshInFlight = null;
      }
    })();

    return this.refreshInFlight;
  }

  async restoreIdentity(passphrase: string): Promise<MobileE2EEStatus> {
    if (!this.currentUserId) {
      throw new Error("Session is still initializing. Please try again.");
    }
    const cleanPassphrase = String(passphrase || "").trim();
    if (!cleanPassphrase) {
      throw new Error("Recovery passphrase is required.");
    }
    const uid = this.currentUserId;
    await assertSecureStorageAvailable();
    this.lastError = null;
    this.lastErrorCode = null;
    this.retryable = false;
    this.setStatus(E2EE_STATUS.RESTORING);

    try {
      assertCryptoReady({ reprobe: true });
      const deviceId = await getDeviceId();
      let recoveryBegin: Awaited<ReturnType<typeof beginE2EERecoveryApi>> | null = null;
      let backup: {
        encryptedPrivateKey: string;
        backupVersion: number;
        publicKey?: EcPublicJwk;
      } | null = null;
      try {
        recoveryBegin = await beginE2EERecoveryApi(deviceId);
        if (recoveryBegin?.encryptedPrivateKey) {
          backup = recoveryBegin;
        } else {
          recoveryBegin = null;
          backup = await getE2EEBackupApi();
        }
      } catch (beginErr: any) {
        if (beginErr?.response?.status === 404) {
          backup = await getE2EEBackupApi();
        } else {
          throw beginErr;
        }
      }
      if (!backup?.encryptedPrivateKey) {
        this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
        throw new Error("No encrypted backup found on server.");
      }

      const rawPrivateJwk = await decryptPrivateKeyBackupAsync(
        backup.encryptedPrivateKey,
        cleanPassphrase,
      );
      const privateJwk: EcPrivateJwk = {
        kty: "EC",
        crv: "P-256",
        d: rawPrivateJwk.d,
        x: rawPrivateJwk.x,
        y: rawPrivateJwk.y,
      };
      const publicJwk: EcPublicJwk = {
        kty: "EC",
        crv: "P-256",
        x: privateJwk.x,
        y: privateJwk.y,
      };

      if (recoveryBegin?.challengeId && recoveryBegin?.serverEphemeralPublicKey && recoveryBegin?.nonce) {
        if (recoveryBegin.publicKey && !publicKeysMatch(publicJwk, recoveryBegin.publicKey)) {
          this.serverKeyState = "verification_failed";
          throw new Error("Restored key does not match your account public key on the server.");
        }
        const proofMac = computeDevicePopProofMacNoble({
          privateJwk,
          serverEphemeralPublicKey: recoveryBegin.serverEphemeralPublicKey,
          nonce: recoveryBegin.nonce,
          userId: uid,
          deviceId,
          challengeId: recoveryBegin.challengeId,
          purpose: "recovery",
        });
        await completeE2EERecoveryApi({
          deviceId,
          challengeId: recoveryBegin.challengeId,
          proofMac,
          publicKey: publicJwk,
          deviceName: getDeviceName(),
          platform: getDevicePlatform(),
        });
      } else {
        // Fallback when mock adapters don't implement /e2ee/recovery/begin
        const registered = await getUserPublicKeyApi(uid).catch(() => null);
        if (registered?.publicKey && !publicKeysMatch(publicJwk, registered.publicKey)) {
          this.serverKeyState = "verification_failed";
          throw new Error("Restored key does not match your account public key on the server.");
        }
        if (registered?.publicKey) {
          this.serverKeyState = "registered";
        }
      }

      const saved = await this.persistAndVerifyKeyRecord(uid, {
        privateJwk,
        publicJwk,
        version: backup.backupVersion || 1,
      });
      this.localKeyState = "restored";
      await saveRecoveryKey(uid, cleanPassphrase);

      this.me = {
        userId: uid,
        privateJwk,
        publicJwk,
        version: saved.version,
        history: saved.history || [],
      };
      if (!recoveryBegin) {
        const regRes = await registerCurrentDevice(uid, publicJwk);
        if (regRes && "isRevoked" in regRes && regRes.isRevoked) {
          await this.handleDeviceRevocation(deviceId);
          throw new Error("This device has been revoked.");
        }
        if (regRes && "resyncFailed" in regRes && regRes.resyncFailed) {
          this.me = null;
          this.lastError = regRes.reason;
          this.lastErrorCode = "DEVICE_RESYNC_FAILED";
          this.retryable = true;
          this.setStatus(E2EE_STATUS.ERROR);
          throw new Error(regRes.reason);
        }
      }
      try {
        this.serverStatus = await getE2EEStatusApi();
      } catch {
        // non-fatal
      }
      await setKeysHealthyFlag(uid, true);
      clearDeviceCache(uid);
      this.isDeviceRevoked = false;
      this.lastError = null;
      this.lastErrorCode = null;
      this.retryable = false;
      this.lastSyncedAt = Date.now();
      this.readyPromise = Promise.resolve(E2EE_STATUS.READY);
      return this.setStatus(E2EE_STATUS.READY);
    } catch (err: unknown) {
      if (err instanceof CryptoRuntimeError || isCryptoRuntimeError(err)) {
        this.lastErrorCode = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
        this.lastError = err instanceof Error ? err.message : "Crypto runtime unavailable.";
        this.retryable = true;
        this.setStatus(E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
      } else if (this.status === E2EE_STATUS.RESTORING) {
        this.lastError = err instanceof Error ? err.message : "Restore failed.";
        this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
      }
      throw err;
    }
  }

  /**
   * Rotates current device's keypair while retaining old private keys in keyHistory.
   */
  async rotateCurrentDeviceKey(): Promise<LoadedE2EEIdentity> {
    this.requireSecureCrypto(this.currentUserId);
    if (!this.currentUserId || !this.me) {
      throw new Error("Cannot rotate key before E2EE identity is ready.");
    }
    const uid = this.currentUserId;
    const deviceId = await getDeviceId();
    const { privateJwk, publicJwk } = generateP256KeyPair();

    const res = await rotateDeviceApi({
      deviceId,
      newPublicKey: publicJwk,
      deviceName: getDeviceName(),
    });
    const nextVersion =
      typeof res?.keyVersion === "number" && res.keyVersion >= 1
        ? res.keyVersion
        : (this.me.version || 1) + 1;

    const updated = await rotateKeyRecord(uid, {
      privateJwk,
      publicJwk,
      nextVersion,
    });

    this.me = {
      userId: uid,
      privateJwk,
      publicJwk,
      version: updated.version,
      history: updated.history || [],
    };
    clearDeviceCache();
    return this.me;
  }

  async initiateDeviceLink() {
    this.requireSecureCrypto(this.currentUserId);
    if (!this.currentUserId) throw new Error("No authenticated user.");
    const deviceId = await getDeviceId();
    const pair = generateP256KeyPair();

    const res = await requestDeviceLinkApi({
      ephemeralPublicKey: pair.publicJwk,
      deviceId,
      deviceName: getDeviceName(),
    });

    this.activeLinkSession = {
      linkSessionId: res.linkSessionId,
      linkingPin: res.linkingPin,
      expiresAt: res.expiresAt,
      ephemeralPrivateBytes: pair.privateKeyBytes,
      ephemeralPublicJwk: pair.publicJwk,
    };

    return res;
  }

  hasActiveLinkSession(): boolean {
    return Boolean(this.activeLinkSession?.ephemeralPrivateBytes);
  }

  /**
   * Decrypts the linking payload received via socket or status polling and imports keys securely.
   */
  async consumeDeviceLinkPayload(encryptedPayload: {
    ephemeralPublicKey: EcPublicJwk;
    iv: string;
    ciphertext: string;
    linkVersion?: number;
  }): Promise<LoadedE2EEIdentity> {
    if (this.consumeLinkInFlight) return this.consumeLinkInFlight;
    if (!this.currentUserId) throw new Error("No authenticated user.");
    if (!this.activeLinkSession?.ephemeralPrivateBytes) {
      throw new Error("No active device linking session on this device.");
    }
    const uid = this.currentUserId;
    const ephemeralPriv = this.activeLinkSession.ephemeralPrivateBytes;

    this.consumeLinkInFlight = (async (): Promise<LoadedE2EEIdentity> => {
      const peerEphemeralBytes = jwkToPublicPointBytes(encryptedPayload.ephemeralPublicKey);
      const ivBytes = b64ToBytes(encryptedPayload.iv);
      const cipherBytes = b64ToBytes(encryptedPayload.ciphertext);
      const linkVersion = Number(encryptedPayload.linkVersion || 1);

      let plainBytes: Uint8Array;
      if (linkVersion === 2) {
        const v2Key = deriveLinkAesKeyV2(ephemeralPriv, peerEphemeralBytes);
        try {
          plainBytes = aesGcmDecrypt(v2Key, ivBytes, cipherBytes, buildLinkAad(uid));
        } finally {
          v2Key.fill(0);
        }
      } else {
        // Legacy v1 fallback: raw ECDH or HKDF v1 without AAD
        try {
          const rawSharedKey = deriveRawEcdhAesKey(ephemeralPriv, peerEphemeralBytes);
          plainBytes = aesGcmDecrypt(rawSharedKey, ivBytes, cipherBytes);
        } catch {
          const hkdfSharedKey = deriveSharedAesKey(ephemeralPriv, peerEphemeralBytes);
          plainBytes = aesGcmDecrypt(hkdfSharedKey, ivBytes, cipherBytes);
        }
      }
      const parsed = JSON.parse(bytesToUtf8(plainBytes)) as {
        privateJwk: EcPrivateJwk;
        recoveryKey?: string;
        keyVersion?: number;
        history?: MobileE2EEKeyVersionEntry[];
      };

      if (!parsed?.privateJwk?.d || !parsed?.privateJwk?.x || !parsed?.privateJwk?.y) {
        throw new Error("Invalid private key material received from approver.");
      }

      const privateJwk: EcPrivateJwk = {
        kty: "EC",
        crv: "P-256",
        d: parsed.privateJwk.d,
        x: parsed.privateJwk.x,
        y: parsed.privateJwk.y,
      };
      const publicJwk: EcPublicJwk = {
        kty: "EC",
        crv: "P-256",
        x: privateJwk.x,
        y: privateJwk.y,
      };

      const registered = await getUserPublicKeyApi(uid).catch(() => null);
      if (registered?.publicKey) {
        const matchesActiveOrHistory =
          publicKeysMatch(publicJwk, registered.publicKey) ||
          (Array.isArray(parsed.history) &&
            parsed.history.some((h) => publicKeysMatch(h?.publicJwk, registered.publicKey)));
        if (!matchesActiveOrHistory) {
          throw new Error("Linked key does not match your account public key on the server.");
        }
      }

      const saved = await saveKeyRecord(uid, {
        privateJwk,
        publicJwk,
        version: parsed.keyVersion || 1,
        ...(Array.isArray(parsed.history) ? { history: parsed.history } : {}),
      });

      if (parsed.recoveryKey) {
        await saveRecoveryKey(uid, parsed.recoveryKey);
      }

      this.activeLinkSession = null;
      this.me = {
        userId: uid,
        privateJwk,
        publicJwk,
        version: saved.version,
        history: saved.history || [],
      };
      const regRes = await registerCurrentDevice(uid, publicJwk);
      if (regRes && "isRevoked" in regRes && regRes.isRevoked) {
        this.isDeviceRevoked = true;
        this.me = null;
        this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
        throw new Error("This device has been revoked.");
      }
      if (regRes && "resyncFailed" in regRes && regRes.resyncFailed) {
        this.me = null;
        this.lastError = regRes.reason;
        this.setStatus(E2EE_STATUS.ERROR);
        throw new Error(regRes.reason);
      }
      await setKeysHealthyFlag(uid, true);
      try {
        this.serverStatus = await getE2EEStatusApi();
      } catch {
        // non-fatal
      }
      this.isDeviceRevoked = false;
      this.lastError = null;
      this.lastErrorCode = null;
      this.retryable = false;
      this.lastSyncedAt = Date.now();
      this.setStatus(E2EE_STATUS.READY);
      this.readyPromise = Promise.resolve(E2EE_STATUS.READY);
      clearDeviceCache();
      return this.me;
    })().finally(() => {
      this.consumeLinkInFlight = null;
    });

    return this.consumeLinkInFlight;
  }

  async pollDeviceLinkStatus(linkSessionId?: string) {
    const id = linkSessionId || this.activeLinkSession?.linkSessionId;
    if (!id) throw new Error("No active device link session.");
    const res = await getDeviceLinkStatusApi(id);
    if (res?.status === "approved" && res?.encryptedPayload) {
      await this.consumeDeviceLinkPayload(res.encryptedPayload);
      return { ready: true, status: "approved" };
    }
    return { ready: false, status: res?.status || "pending" };
  }

  async cancelDeviceLink(linkSessionId?: string) {
    const id = linkSessionId || this.activeLinkSession?.linkSessionId;
    this.activeLinkSession = null;
    if (id) {
      await cancelDeviceLinkApi(id).catch(() => {});
    }
  }

  async approveDeviceLink(params: {
    linkSessionId?: string;
    linkingPin?: string;
    targetEphemeralPublicKey?: EcPublicJwk;
    passphrase?: string;
  }) {
    if (!this.currentUserId) throw new Error("No authenticated user.");
    const uid = this.currentUserId;

    let sessionId = params.linkSessionId;
    let targetKey = params.targetEphemeralPublicKey;
    if (!targetKey && params.linkingPin) {
      const session = await lookupPendingLinkSessionApi(params.linkingPin);
      targetKey = session.ephemeralPublicKey;
      sessionId = session.linkSessionId;
    }
    if (!targetKey) throw new Error("Missing target ephemeral public key.");

    let privateJwk = this.me?.privateJwk;
    let history = this.me?.history || [];
    let keyVersion = this.me?.version || 1;
    let recoveryKey = params.passphrase || (await getRecoveryKey(uid));
    if (!privateJwk) {
      const localRec = await getKeyRecord(uid).catch(() => null);
      if (localRec?.privateJwk) {
        privateJwk = localRec.privateJwk;
        history = localRec.history || [];
        keyVersion = localRec.version || 1;
      }
    }
    if (!privateJwk && recoveryKey) {
      const backup = await getE2EEBackupApi();
      privateJwk = decryptPrivateKeyBackup(backup.encryptedPrivateKey, recoveryKey);
    }
    if (!privateJwk) {
      throw new Error("Private key unavailable on this device to approve link.");
    }

    const eph = generateP256KeyPair();
    const sharedKey = deriveLinkAesKeyV2(
      eph.privateKeyBytes,
      jwkToPublicPointBytes(targetKey),
    );
    const iv = randomIv();
    let cipher: Uint8Array;
    try {
      cipher = aesGcmEncrypt(
        sharedKey,
        iv,
        utf8ToBytes(
          JSON.stringify({
            privateJwk,
            recoveryKey,
            keyVersion,
            history,
          }),
        ),
        buildLinkAad(uid),
      );
    } finally {
      sharedKey.fill(0);
      eph.privateKeyBytes.fill(0);
    }

    const cleanPin = params.linkingPin
      ? String(params.linkingPin).trim().replace(/[\s-]+/g, "")
      : undefined;

    return approveDeviceLinkApi({
      linkSessionId: sessionId,
      linkingPin: cleanPin,
      encryptedPayload: {
        ephemeralPublicKey: eph.publicJwk,
        iv: bytesToB64(iv),
        ciphertext: bytesToB64(cipher),
        linkVersion: 2,
      },
      approverDeviceId: await getDeviceId(),
    });
  }

  /**
   * Atomically resets the user's E2EE identity:
   *   1. Call server reset (if this fails, local keys & plaintext cache remain untouched)
   *   2. Wipe local keys, recovery key vault, and plaintext cache
   *   3. Provision a fresh identity and register the current device
   * If post-reset provisioning fails, lands cleanly in recoverable NOT_CONFIGURED with retryable=true.
   */
  async resetIdentity(password: string): Promise<ResetE2EEIdentityResponse> {
    if (!this.currentUserId) {
      throw new Error("No authenticated user.");
    }
    const cleanPassword = String(password || "");
    if (!cleanPassword) {
      throw new Error("Account password is required to reset your encryption identity.");
    }

    this.requireSecureCrypto(this.currentUserId);
    await assertSecureStorageAvailable();
    const uid = this.currentUserId;

    // 1. Server reset MUST succeed before touching local keys or plaintext cache
    const res = await resetE2EEIdentityApi({
      password: cleanPassword,
      confirm: "RESET_E2EE_IDENTITY",
    });

    // 2. Wipe local keys and plaintext cache
    await deleteKeyRecord(uid);
    await clearPlaintextCache(uid);
    clearDeviceCache();
    this.me = null;
    this.serverStatus = null;
    this.isDeviceRevoked = false;

    // 3. Provision a new identity & register this device immediately
    try {
      await this.autoSetupIdentity();
      this.lastError = null;
      this.lastErrorCode = null;
      this.retryable = false;
      this.lastSyncedAt = Date.now();
      return res;
    } catch (setupErr: unknown) {
      await deleteKeyRecord(uid).catch(() => {});
      const msg =
        setupErr instanceof Error
          ? setupErr.message
          : "Identity was reset on server, but setting up the new key failed.";
      this.me = null;
      this.lastError = msg;
      this.lastErrorCode = "POST_RESET_SETUP_FAILED";
      this.retryable = true;
      this.setStatus(E2EE_STATUS.NOT_CONFIGURED);
      this.readyPromise = Promise.resolve(E2EE_STATUS.NOT_CONFIGURED);
      throw setupErr;
    }
  }

  async handleRemoteReset(): Promise<void> {
    const uid = this.currentUserId;
    if (uid) {
      await deleteKeyRecord(uid).catch(() => {});
      await clearPlaintextCache(uid).catch(() => {});
    }
    clearDeviceCache();
    this.me = null;
    this.serverStatus = null;
    this.activeLinkSession = null;
    this.isDeviceRevoked = false;
    this.lastError = null;
    this.lastErrorCode = null;
    this.retryable = false;
    this.lastSyncedAt = Date.now();
    this.setStatus(E2EE_STATUS.NOT_CONFIGURED);
    this.readyPromise = Promise.resolve(E2EE_STATUS.NOT_CONFIGURED);
  }

  /* ------------------------------------------------------------------ */
  /*  V2 One-Tap Device Linking & Revocation Lifecycle                  */
  /* ------------------------------------------------------------------ */

  clearLinkDeniedNotice() {
    this.linkDeniedNotice = null;
    if (this.newDeviceLinkState === "denied") {
      this.newDeviceLinkState = "idle";
      this.newDeviceLinkError = null;
      this.newDeviceLinkErrorCode = null;
    }
    this.notifyDeviceLinkListeners();
  }

  async handleDeviceRevocation(revokedDeviceId?: string): Promise<boolean> {
    clearDeviceCache();
    const currentId = await getDeviceId().catch(() => null);
    if (revokedDeviceId && currentId && revokedDeviceId !== currentId) {
      return false;
    }
    this.me = null;
    this.isDeviceRevoked = true;
    this.pendingApprovalRequests = [];
    this.newDeviceLinkRequest = null;
    this.newDeviceLinkState = "idle";
    this.lastError = "This device was removed from your trusted devices. Sign back in to continue.";
    this.lastErrorCode = "DEVICE_REVOKED";
    this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
    this.notifyDeviceLinkListeners();

    const uid = this.currentUserId;
    if (uid) {
      await deletePendingLinkSessionRecord(uid).catch(() => {});
      await deleteKeyRecord(uid).catch(() => {});
      await setKeysHealthyFlag(uid, false).catch(() => {});
      await clearPlaintextCache(uid).catch(() => {});
    }
    clearDecryptedMediaCache();
    return true;
  }

  async initiateNewDeviceLinkRequest(opts?: {
    force?: boolean;
  }): Promise<DeviceLinkV2RequestPayload | null> {
    if (!this.currentUserId) {
      throw new Error("Please sign in again to approve this phone.");
    }
    if (this.status === E2EE_STATUS.READY && this.me?.privateJwk?.d) {
      return null;
    }
    if (this.newDeviceLinkInFlight) {
      return this.newDeviceLinkInFlight;
    }

    const uid = this.currentUserId;
    const force = Boolean(opts?.force);

    const run = (async (): Promise<DeviceLinkV2RequestPayload | null> => {
      try {
        this.requireSecureCrypto(uid);
        await assertSecureStorageAvailable();
        const identity = await ensurePersistentDeviceIdentity();

        this.newDeviceLinkState = "requesting";
        this.newDeviceLinkError = null;
        this.newDeviceLinkErrorCode = null;
        this.notifyDeviceLinkListeners();

        if (!force) {
          const existing = await getPendingLinkSessionRecord(uid).catch(() => null);
          const expiresMs = existing?.expiresAt
            ? new Date(existing.expiresAt).getTime()
            : 0;
          if (
            existing?.requestId &&
            existing?.privateJwk?.d &&
            expiresMs > Date.now() + 5000
          ) {
            try {
              const statusRes = await getDeviceLinkRequestStatusApi(
                existing.requestId,
                identity.deviceId,
              );
              if (
                statusRes?.status === "approved" &&
                statusRes?.encryptedPayload
              ) {
                await this.consumeNewDeviceApproval(
                  existing.requestId,
                  statusRes.encryptedPayload,
                );
                return this.newDeviceLinkRequest;
              }
              if (statusRes?.status === "denied") {
                await this.handleNewDeviceLinkDenied();
                return null;
              }
              if (statusRes?.status === "pending") {
                const reused: DeviceLinkV2RequestPayload = {
                  id: statusRes.id || existing.requestId,
                  requestId: statusRes.requestId || existing.requestId,
                  deviceId: identity.deviceId,
                  deviceName: identity.deviceName,
                  platform: identity.platform,
                  status: "pending",
                  expiresAt: statusRes.expiresAt || existing.expiresAt,
                  hasTrustedDevices: existing.hasTrustedDevices,
                  trustedDeviceCount: existing.trustedDeviceCount,
                };
                this.newDeviceLinkRequest = reused;
                if (typeof existing.hasTrustedDevices === "boolean") {
                  this.hasTrustedDevices = existing.hasTrustedDevices;
                }
                this.newDeviceLinkState = "pending";
                this.notifyDeviceLinkListeners();
                return reused;
              }
            } catch (statusErr: any) {
              const httpStatus = statusErr?.response?.status;
              if (httpStatus === 404 || httpStatus === 410) {
                await deletePendingLinkSessionRecord(uid).catch(() => {});
              } else {
                throw statusErr;
              }
            }
          }
        } else {
          await deletePendingLinkSessionRecord(uid).catch(() => {});
        }

        const pair = generatePendingDeviceKeyPair();
        const created = await createDeviceLinkRequestApi({
          deviceId: identity.deviceId,
          newDevicePublicKey: pair.publicJwk,
          deviceName: identity.deviceName,
          platform: identity.platform,
        });

        const requestId = created?.requestId || created?.id;
        if (!requestId) {
          throw new Error("Could not create the device approval request.");
        }

        await savePendingLinkSessionRecord(uid, {
          requestId,
          userId: uid,
          deviceId: identity.deviceId,
          privateJwk: pair.privateJwk,
          publicJwk: pair.publicJwk,
          expiresAt: created.expiresAt,
          hasTrustedDevices: created.hasTrustedDevices,
          trustedDeviceCount: created.trustedDeviceCount,
          createdAt: created.createdAt || new Date().toISOString(),
        });

        this.newDeviceLinkRequest = created;
        this.hasTrustedDevices =
          typeof created.hasTrustedDevices === "boolean"
            ? created.hasTrustedDevices
            : null;
        this.newDeviceLinkState = "pending";
        this.newDeviceLinkError = null;
        this.newDeviceLinkErrorCode = null;
        this.notifyDeviceLinkListeners();
        return created;
      } catch (err: any) {
        const httpStatus = err?.response?.status;
        if (httpStatus === 429) {
          this.newDeviceLinkErrorCode = "RATE_LIMITED";
          this.newDeviceLinkError =
            err?.response?.data?.message ||
            "Too many approval requests. Please wait a minute and try again.";
        } else if (httpStatus === 401 || httpStatus === 403) {
          this.newDeviceLinkErrorCode = "UNAUTHORIZED";
          this.newDeviceLinkError =
            err?.response?.data?.message ||
            "Your session is no longer valid. Please sign in again.";
        } else if (isSecureStorageError(err)) {
          this.newDeviceLinkErrorCode = SECURE_STORAGE_UNAVAILABLE_CODE;
          this.newDeviceLinkError = SECURE_STORAGE_UNAVAILABLE_UI_MSG;
        } else {
          this.newDeviceLinkErrorCode = "REQUEST_FAILED";
          this.newDeviceLinkError =
            err?.response?.data?.message ||
            err?.message ||
            "Unable to reach the server. Check your connection and try again.";
        }
        this.newDeviceLinkState = "error";
        this.notifyDeviceLinkListeners();
        throw err;
      } finally {
        this.newDeviceLinkInFlight = null;
      }
    })();

    this.newDeviceLinkInFlight = run;
    return run;
  }

  async pollNewDeviceLinkStatus(
    requestIdOverride?: string,
  ): Promise<DeviceLinkV2RequestPayload | { status: string } | null> {
    if (!this.currentUserId) return null;
    if (this.status === E2EE_STATUS.READY && this.me?.privateJwk?.d) {
      return { status: "approved" };
    }

    const uid = this.currentUserId;
    const deviceId = await getDeviceId().catch(() => undefined);
    let requestId =
      requestIdOverride ||
      this.newDeviceLinkRequest?.requestId ||
      this.newDeviceLinkRequest?.id;

    if (!requestId) {
      const stored = await getPendingLinkSessionRecord(uid).catch(() => null);
      requestId = stored?.requestId;
    }
    if (!requestId) return null;

    try {
      const res = await getDeviceLinkRequestStatusApi(requestId, deviceId);
      if (res?.status === "approved" && res?.encryptedPayload) {
        await this.consumeNewDeviceApproval(
          requestId,
          res.encryptedPayload,
          res.challengeNonce || null,
        );
      } else if (res?.status === "denied") {
        await this.handleNewDeviceLinkDenied();
      } else if (res?.status === "expired") {
        await this.handleNewDeviceLinkExpired();
      }
      return res;
    } catch (err: any) {
      const httpStatus = err?.response?.status;
      if (httpStatus === 410 || httpStatus === 404) {
        await this.handleNewDeviceLinkExpired();
        return { status: "expired" };
      }
      if (httpStatus === 401 || httpStatus === 403) {
        this.newDeviceLinkErrorCode = "UNAUTHORIZED";
        this.newDeviceLinkError =
          err?.response?.data?.message ||
          "This device is not authorized for that request.";
        this.newDeviceLinkState = "error";
        this.notifyDeviceLinkListeners();
      }
      throw err;
    }
  }

  async consumeNewDeviceApproval(
    requestId: string,
    encryptedPayloadArg?: DeviceLinkV2EncryptedPayload | null,
    challengeNonceArg?: string | null,
  ): Promise<LoadedE2EEIdentity | null> {
    if (!this.currentUserId) {
      throw new Error("No authenticated user.");
    }
    if (this.status === E2EE_STATUS.READY && this.me?.privateJwk?.d) {
      return this.me;
    }
    if (this.consumeV2InFlight) {
      return this.consumeV2InFlight;
    }

    const uid = this.currentUserId;

    const run = (async (): Promise<LoadedE2EEIdentity | null> => {
      try {
        this.newDeviceLinkState = "approving";
        this.newDeviceLinkError = null;
        this.newDeviceLinkErrorCode = null;
        this.notifyDeviceLinkListeners();

        if (requestId && this.consumedLinkRequestIds.has(requestId)) {
          throw new Error("This approval response has already been used.");
        }

        const pendingSession = await getPendingLinkSessionRecord(uid);
        if (!pendingSession?.privateJwk?.d) {
          throw new Error(
            "Verification state on this phone expired. Please request approval again.",
          );
        }
        if (requestId && pendingSession.requestId !== requestId) {
          throw new Error("Approval did not match this phone's pending request.");
        }

        const deviceId = await getDeviceId();
        if (pendingSession.deviceId && pendingSession.deviceId !== deviceId) {
          throw new Error("Approval does not belong to this device.");
        }
        if (
          pendingSession.expiresAt &&
          new Date(pendingSession.expiresAt).getTime() <= Date.now()
        ) {
          await deletePendingLinkSessionRecord(uid).catch(() => {});
          await this.handleNewDeviceLinkExpired();
          return null;
        }
        let payload = encryptedPayloadArg ?? null;
        let challengeNonce = challengeNonceArg ?? null;
        if (!payload && requestId) {
          const statusRes = await getDeviceLinkRequestStatusApi(
            requestId,
            deviceId,
          );
          if (statusRes?.status === "denied") {
            await this.handleNewDeviceLinkDenied();
            return null;
          }
          if (statusRes?.status === "expired") {
            await this.handleNewDeviceLinkExpired();
            return null;
          }
          payload = statusRes?.encryptedPayload ?? null;
          challengeNonce = challengeNonce || statusRes?.challengeNonce || null;
        }

        if (!payload) {
          throw new Error("Approval payload was missing or already used.");
        }

        const decrypted = decryptDeviceLinkPayloadV2({
          encryptedPayload: payload,
          recipientPrivateJwk: pendingSession.privateJwk,
          userId: uid,
        });

        const registered = await getUserPublicKeyApi(uid).catch(() => null);
        if (registered?.publicKey) {
          const matchesActiveOrHistory =
            publicKeysMatch(decrypted.publicJwk, registered.publicKey) ||
            decrypted.history.some((h) =>
              publicKeysMatch(h?.publicJwk, registered.publicKey),
            );
          if (!matchesActiveOrHistory) {
            throw new Error(
              "Transferred credentials did not match your account.",
            );
          }
        }

        // Complete server-validated cryptographic Proof-of-Possession before activating device
        let completedOnServer = false;
        try {
          const ch = await issueDeviceChallengeApi({
            deviceId,
            purpose: "link_complete",
            requestId,
          });
          if (ch?.challengeId && ch?.serverEphemeralPublicKey && ch?.nonce) {
            const proofMac = computeDevicePopProofMacNoble({
              privateJwk: decrypted.privateJwk,
              serverEphemeralPublicKey: ch.serverEphemeralPublicKey,
              nonce: ch.nonce,
              userId: uid,
              deviceId,
              challengeId: ch.challengeId,
              purpose: "link_complete",
              requestId,
            });
            await completeDeviceLinkRequestApi(requestId, {
              deviceId,
              challengeId: ch.challengeId,
              proofMac,
              challengeNonce,
              publicKey: decrypted.publicJwk,
              deviceName: getDeviceName(),
              platform: getDevicePlatform(),
            });
            completedOnServer = true;
          }
        } catch (completeErr: any) {
          if (completeErr?.response?.status !== 404) {
            throw completeErr;
          }
        }

        if (!registered?.publicKey && !completedOnServer) {
          throw new Error("Could not verify device identity with server.");
        }

        const saved = await this.persistAndVerifyKeyRecord(uid, {
          privateJwk: decrypted.privateJwk,
          publicJwk: decrypted.publicJwk,
          version: decrypted.keyVersion,
          history: decrypted.history,
        });

        if (decrypted.recoveryKey) {
          await saveRecoveryKey(uid, decrypted.recoveryKey);
        }

        if (!completedOnServer) {
          const regRes = await registerCurrentDevice(uid, decrypted.publicJwk);
          if (regRes && "isRevoked" in regRes && regRes.isRevoked) {
            await this.handleDeviceRevocation(deviceId);
            throw new Error("This device has been revoked.");
          }
          if (regRes && "resyncFailed" in regRes && regRes.resyncFailed) {
            this.me = null;
            throw new Error(regRes.reason);
          }
        }

        await deletePendingLinkSessionRecord(uid).catch(() => {});
        if (requestId) {
          this.consumedLinkRequestIds.add(requestId);
        }
        await setKeysHealthyFlag(uid, true);

        this.me = {
          userId: uid,
          privateJwk: decrypted.privateJwk,
          publicJwk: decrypted.publicJwk,
          version: saved.version,
          history: saved.history || [],
        };
        try {
          this.serverStatus = await getE2EEStatusApi();
        } catch {
          // non-fatal
        }

        this.isDeviceRevoked = false;
        this.lastError = null;
        this.lastErrorCode = null;
        this.retryable = false;
        this.lastSyncedAt = Date.now();
        this.newDeviceLinkRequest = null;
        this.newDeviceLinkState = "approved";
        this.newDeviceLinkError = null;
        this.newDeviceLinkErrorCode = null;
        this.linkDeniedNotice = null;
        this.setStatus(E2EE_STATUS.READY);
        this.readyPromise = Promise.resolve(E2EE_STATUS.READY);
        clearDeviceCache();
        this.notifyDeviceLinkListeners();
        return this.me;
      } catch (err: any) {
        this.newDeviceLinkState = "error";
        this.newDeviceLinkErrorCode = "CONSUME_FAILED";
        this.newDeviceLinkError =
          err?.message || "Could not finish setting up this device.";
        this.notifyDeviceLinkListeners();
        throw err;
      } finally {
        this.consumeV2InFlight = null;
      }
    })();

    this.consumeV2InFlight = run;
    return run;
  }

  async cancelNewDeviceLinkRequest(): Promise<void> {
    const uid = this.currentUserId;
    const deviceId = await getDeviceId().catch(() => undefined);
    const stored = uid
      ? await getPendingLinkSessionRecord(uid).catch(() => null)
      : null;
    const requestId =
      this.newDeviceLinkRequest?.requestId ||
      this.newDeviceLinkRequest?.id ||
      stored?.requestId;

    if (uid) {
      await deletePendingLinkSessionRecord(uid).catch(() => {});
    }
    if (requestId) {
      await cancelDeviceLinkRequestApi(requestId, deviceId).catch(() => {});
    }
    this.newDeviceLinkRequest = null;
    this.newDeviceLinkState = "idle";
    this.newDeviceLinkError = null;
    this.newDeviceLinkErrorCode = null;
    this.notifyDeviceLinkListeners();
  }

  async handleNewDeviceLinkDenied(message?: string): Promise<void> {
    const uid = this.currentUserId;
    if (uid) {
      await deletePendingLinkSessionRecord(uid).catch(() => {});
      await deleteKeyRecord(uid).catch(() => {});
      await setKeysHealthyFlag(uid, false).catch(() => {});
      await clearPlaintextCache(uid).catch(() => {});
    }
    clearDecryptedMediaCache();
    this.me = null;
    this.newDeviceLinkRequest = null;
    this.newDeviceLinkState = "denied";
    this.newDeviceLinkErrorCode = "DENIED";
    const resolvedMsg =
      message || "Request was denied from your other device.";
    this.newDeviceLinkError = resolvedMsg;
    this.linkDeniedNotice = resolvedMsg;
    this.notifyDeviceLinkListeners();
  }

  async handleNewDeviceLinkExpired(): Promise<void> {
    const uid = this.currentUserId;
    if (uid) {
      await deletePendingLinkSessionRecord(uid).catch(() => {});
    }
    this.newDeviceLinkRequest = null;
    this.newDeviceLinkState = "expired";
    this.newDeviceLinkErrorCode = "EXPIRED";
    this.newDeviceLinkError = "This approval request timed out.";
    this.notifyDeviceLinkListeners();
  }

  enqueuePendingApprovalRequest(request: DeviceLinkV2RequestPayload): void {
    if (this.status !== E2EE_STATUS.READY || !this.me?.privateJwk?.d) {
      return;
    }
    const requestId = request?.requestId || request?.id;
    if (!requestId || !isValidPublicJwkV2(request?.newDevicePublicKey)) {
      return;
    }

    const exists = this.pendingApprovalRequests.some(
      (item) => (item.requestId || item.id) === requestId,
    );
    this.pendingApprovalRequests = exists
      ? this.pendingApprovalRequests.map((item) =>
          (item.requestId || item.id) === requestId
            ? { ...item, ...request }
            : item,
        )
      : [request, ...this.pendingApprovalRequests];
    this.notifyDeviceLinkListeners();
  }

  removePendingApprovalRequest(requestId?: string | null): void {
    if (!requestId) return;
    const next = this.pendingApprovalRequests.filter(
      (item) => (item.requestId || item.id) !== requestId,
    );
    if (next.length !== this.pendingApprovalRequests.length) {
      this.pendingApprovalRequests = next;
      this.notifyDeviceLinkListeners();
    }
  }

  async refreshPendingApprovalRequests(): Promise<DeviceLinkV2RequestPayload[]> {
    if (this.status !== E2EE_STATUS.READY || !this.me?.privateJwk?.d) {
      return [];
    }
    try {
      const currentDeviceId = await getDeviceId();
      const requests = await getPendingDeviceLinkRequestsApi(currentDeviceId);
      const valid = (Array.isArray(requests) ? requests : []).filter(
        (req) =>
          req &&
          (req.requestId || req.id) &&
          req.deviceId !== currentDeviceId &&
          isValidPublicJwkV2(req.newDevicePublicKey),
      );
      this.pendingApprovalRequests = valid;
      this.notifyDeviceLinkListeners();
      return valid;
    } catch {
      return this.pendingApprovalRequests;
    }
  }

  async approveNewDeviceRequest(request: DeviceLinkV2RequestPayload) {
    if (
      this.status !== E2EE_STATUS.READY ||
      !this.me?.privateJwk?.d ||
      !this.currentUserId
    ) {
      throw new Error("This device is not ready to approve new logins.");
    }
    const requestId = request?.requestId || request?.id;
    if (!requestId) {
      throw new Error("Missing request identifier.");
    }
    if (!isValidPublicJwkV2(request?.newDevicePublicKey)) {
      throw new Error("The requesting device details are incomplete.");
    }

    const currentDeviceId = await getDeviceId();
    if (request?.deviceId && request.deviceId === currentDeviceId) {
      throw new Error("A device cannot approve itself.");
    }

    const uid = this.currentUserId;
    const recoveryKey = await getRecoveryKey(uid);

    const encryptedPayload = encryptDeviceLinkPayloadV2({
      keyMaterial: {
        privateJwk: this.me.privateJwk,
        recoveryKey: recoveryKey ?? null,
        keyVersion: this.me.version || 1,
        history: this.me.history || [],
      },
      recipientPublicJwk: request.newDevicePublicKey!,
      userId: uid,
    });

    const result = await approveDeviceLinkRequestApi(requestId, {
      approverDeviceId: currentDeviceId,
      encryptedPayload,
    });

    this.removePendingApprovalRequest(requestId);
    return result;
  }

  async denyNewDeviceRequest(
    requestOrId: DeviceLinkV2RequestPayload | string,
  ) {
    const requestId =
      typeof requestOrId === "string"
        ? requestOrId
        : requestOrId?.requestId || requestOrId?.id;
    if (!requestId) {
      throw new Error("Missing request identifier.");
    }

    const currentDeviceId = await getDeviceId();
    const result = await denyDeviceLinkRequestApi(requestId, {
      approverDeviceId: currentDeviceId,
    });
    this.removePendingApprovalRequest(requestId);
    return result;
  }

  async resetLocalForUser(userId?: string) {
    const uid = userId || this.currentUserId;
    if (uid) {
      await deleteKeyRecord(uid);
      await clearPlaintextCache(uid);
    }
    this.clear();
  }

  /**
   * Clears in-memory session state on logout WITHOUT deleting hardware-backed private keys.
   */
  clear() {
    const previousUserId = this.currentUserId;
    if (previousUserId) {
      void clearPlaintextCache(previousUserId).catch(() => {});
    }
    this.status = E2EE_STATUS.IDLE;
    this.initStep = E2EE_INIT_STEP.IDLE;
    this.lifecycleState = E2EE_LIFECYCLE_STATE.UNINITIALIZED;
    this.cryptoProviderState = "unchecked";
    this.secureStorageState = "unchecked";
    this.localKeyState = "unchecked";
    this.serverKeyState = "unchecked";
    this.me = null;
    this.serverStatus = null;
    this.currentUserId = null;
    this.initInFlight = null;
    this.setupInFlight = null;
    this.cryptoUnavailableCachedForUid = null;
    this.activeLinkSession = null;
    this.newDeviceLinkRequest = null;
    this.newDeviceLinkState = "idle";
    this.newDeviceLinkError = null;
    this.newDeviceLinkErrorCode = null;
    this.hasTrustedDevices = null;
    this.pendingApprovalRequests = [];
    this.newDeviceLinkInFlight = null;
    this.consumeV2InFlight = null;
    this.resyncInFlight = null;
    this.refreshInFlight = null;
    this.consumeLinkInFlight = null;
    this.isDeviceRevoked = false;
    this.lastError = null;
    this.lastErrorCode = null;
    this.retryable = false;
    this.lastSyncedAt = null;
    this.readyPromise = Promise.resolve(E2EE_STATUS.IDLE);
    clearDeviceCache();
    clearDecryptedMediaCache();
    this.notifyListeners(E2EE_STATUS.IDLE);
    this.notifyDeviceLinkListeners();
  }
}

export const mobileE2EEManager = new MobileE2EEManager();
