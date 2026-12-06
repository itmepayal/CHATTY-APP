import {
  approveDeviceLinkApi,
  cancelDeviceLinkApi,
  getDeviceLinkStatusApi,
  getE2EEBackupApi,
  getE2EEStatusApi,
  getRegisteredDevicesApi,
  getUserPublicKeyApi,
  lookupPendingLinkSessionApi,
  registerE2EEKeysApi,
  requestDeviceLinkApi,
  resetE2EEIdentityApi,
  rotateDeviceApi,
  updateE2EEBackupApi,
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
  bytesToB64,
  bytesToUtf8,
  decryptPrivateKeyBackup,
  deriveRawEcdhAesKey,
  deriveSharedAesKey,
  encryptPrivateKeyBackup,
  generateP256KeyPair,
  isCryptoRuntimeError,
  jwkToPublicPointBytes,
  publicKeysMatch,
  randomIv,
  resetCryptoSelfTestLogForRetry,
  utf8ToBytes,
  type EcPrivateJwk,
  type EcPublicJwk,
} from "./e2eeCrypto";
import {
  clearDeviceCache,
  getDeviceId,
  getDeviceName,
  registerCurrentDevice,
  resyncCurrentDeviceKey,
  type RegisterDeviceResult,
} from "./e2eeDevice";
import {
  clearPlaintextCache,
  assertSecureStorageAvailable,
  deleteKeyRecord,
  generateRecoveryKey,
  getKeyRecord,
  getKeysHealthyFlag,
  getRecoveryKey,
  hasKeyRecord,
  rotateKeyRecord,
  saveKeyRecord,
  saveRecoveryKey,
  setKeysHealthyFlag,
  type MobileE2EEKeyRecord,
  type MobileE2EEKeyVersionEntry,
} from "./e2eeKeyStore";

export const E2EE_STATUS = {
  IDLE: "idle",
  LOADING: "loading",
  NOT_CONFIGURED: "not_configured",
  SETTING_UP: "setting_up",
  RESTORE_REQUIRED: "restore_required",
  RESTORING: "restoring",
  READY: "ready",
  ERROR: "error",
  ERROR_CRYPTO_UNAVAILABLE: "error_crypto_unavailable",
} as const;

export type MobileE2EEStatus = (typeof E2EE_STATUS)[keyof typeof E2EE_STATUS];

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
  currentUserId: string | null = null;
  me: LoadedE2EEIdentity | null = null;
  serverStatus: E2EEStatusResponse | null = null;
  isDeviceRevoked = false;
  lastError: string | null = null;
  lastErrorCode: string | null = null;
  retryable = false;
  lastSyncedAt: number | null = null;

  private initInFlight: Promise<MobileE2EEStatus> | null = null;
  private readyPromise: Promise<MobileE2EEStatus> = Promise.resolve(E2EE_STATUS.IDLE);
  private cryptoUnavailableCachedForUid: string | null = null;
  private activeLinkSession: ActiveLinkSession | null = null;
  private resyncInFlight: Promise<RegisterDeviceResult> | null = null;
  private refreshInFlight: Promise<E2EEStatusResponse | null> | null = null;
  private consumeLinkInFlight: Promise<LoadedE2EEIdentity> | null = null;
  private listeners = new Set<(status: MobileE2EEStatus) => void>();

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

  private setStatus(next: MobileE2EEStatus): MobileE2EEStatus {
    this.status = next;
    for (const fn of this.listeners) {
      try {
        fn(next);
      } catch {
        // ignore subscriber errors
      }
    }
    return next;
  }

  private requireSecureCrypto(uid?: string | null): void {
    try {
      assertCryptoReady();
    } catch (err: unknown) {
      if (err instanceof CryptoRuntimeError || isCryptoRuntimeError(err)) {
        if (uid) this.cryptoUnavailableCachedForUid = uid;
        this.lastErrorCode = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
        this.lastError =
          err instanceof Error
            ? err.message
            : "Secure crypto module missing in this app build. Rebuild the app.";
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
    this.setStatus(E2EE_STATUS.LOADING);

    const run = (async (): Promise<MobileE2EEStatus> => {
      // Always load local key record FIRST before any runtime or server setup decision.
      let localRecord: MobileE2EEKeyRecord | null = null;
      try {
        // Purge decrypted cache records from older releases before any E2EE
        // startup path can read or recreate cached plaintext.
        await clearPlaintextCache(uid);
        localRecord = await getKeyRecord(uid);
        try {
          assertCryptoReady();
        } catch (cryptoErr: unknown) {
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

        const server = await getE2EEStatusApi();
        this.serverStatus = server;
        this.lastSyncedAt = Date.now();

        const hasServerKey = Boolean(server?.hasPublicKey || server?.hasKey);
        const hasServerBackup = Boolean(server?.hasBackup);

        if (!hasServerKey) {
          if (!localRecord?.privateJwk?.d || !localRecord?.publicJwk?.x) {
            return await this.autoSetupIdentity();
          }
          // Local key exists while server has no key: upload local public key instead of generating a new pair.
          return await this.uploadExistingLocalIdentity(uid, localRecord);
        }

        if (localRecord?.privateJwk?.d && localRecord?.publicJwk?.x) {
          const [registered, devices, healthy] = await Promise.all([
            getUserPublicKeyApi(uid).catch(() => null),
            getRegisteredDevicesApi().catch(() => null),
            getKeysHealthyFlag(uid),
          ]);
          const serverKey = registered?.publicKey;
          const history = Array.isArray(localRecord.history)
            ? localRecord.history
            : [];
          const myDevId = await getDeviceId();
          const mine = Array.isArray(devices)
            ? devices.find((d) => d.deviceId === myDevId)
            : undefined;

          if (mine?.isRevoked) {
            this.isDeviceRevoked = true;
            this.me = null;
            this.lastError = "This device has been revoked.";
            this.lastErrorCode = "DEVICE_REVOKED";
            this.retryable = false;
            return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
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

          // One-time migration: if local key and server key mismatch on startup, resync device key once,
          // then mark the account as "keys healthy" in storage.
          if (matched || !serverKey || !healthy || deviceKeyMismatch) {
            const regRes = deviceKeyMismatch
              ? await resyncCurrentDeviceKey(uid, localRecord.publicJwk)
              : await registerCurrentDevice(uid, localRecord.publicJwk);

            if (regRes && "isRevoked" in regRes && regRes.isRevoked) {
              this.isDeviceRevoked = true;
              this.me = null;
              this.lastError = "This device has been revoked.";
              this.lastErrorCode = "DEVICE_REVOKED";
              this.retryable = false;
              return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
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
          }
        }

        if (hasServerBackup) {
          const vaultRecovery = await getRecoveryKey(uid);
          if (vaultRecovery) {
            try {
              return await this.restoreIdentity(vaultRecovery);
            } catch (restoreErr: unknown) {
              if (isCryptoRuntimeError(restoreErr)) {
                this.me = null;
                this.cryptoUnavailableCachedForUid = uid;
                this.lastErrorCode = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
                this.lastError =
                  restoreErr instanceof Error
                    ? restoreErr.message
                    : "Crypto runtime unavailable.";
                this.retryable = true;
                return this.setStatus(E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
              }
              // fall through to restore_required
            }
          }
          this.me = null;
          return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
        }

        this.me = null;
        return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
      } catch (err: any) {
        if (isCryptoRuntimeError(err)) {
          this.me = null;
          this.cryptoUnavailableCachedForUid = uid;
          this.lastErrorCode = CRYPTO_RUNTIME_UNAVAILABLE_CODE;
          this.lastError = err?.message || "Crypto runtime unavailable.";
          this.retryable = true;
          console.warn("[Mobile E2EE Manager] init crypto error:", this.lastError);
          return this.setStatus(E2EE_STATUS.ERROR_CRYPTO_UNAVAILABLE);
        }
        // Offline / startup fallback: still unlock local stored private key so cached/local decrypt works!
        if (localRecord?.privateJwk?.d && localRecord?.publicJwk?.x) {
          this.me = {
            userId: uid,
            privateJwk: localRecord.privateJwk,
            publicJwk: localRecord.publicJwk,
            version: localRecord.version || 1,
            history: Array.isArray(localRecord.history) ? localRecord.history : [],
          };
          return this.setStatus(E2EE_STATUS.READY);
        }
        this.lastError = err?.message || "E2EE initialization failed";
        this.lastErrorCode = "INIT_FAILED";
        this.retryable = true;
        console.warn("[Mobile E2EE Manager] init error:", err?.message);
        return this.setStatus(E2EE_STATUS.ERROR);
      } finally {
        this.initInFlight = null;
      }
    })();

    this.initInFlight = run;
    this.readyPromise = run.catch(() => this.status);
    return run;
  }

  private async uploadExistingLocalIdentity(
    uid: string,
    localRecord: MobileE2EEKeyRecord,
  ): Promise<MobileE2EEStatus> {
    this.requireSecureCrypto(uid);
    this.setStatus(E2EE_STATUS.SETTING_UP);
    try {
      let recoveryKey = await getRecoveryKey(uid);
      if (!recoveryKey) {
        recoveryKey = generateRecoveryKey();
        await saveRecoveryKey(uid, recoveryKey);
      }
      const backup = encryptPrivateKeyBackup(localRecord.privateJwk, recoveryKey);
      await registerE2EEKeysApi({
        publicKey: localRecord.publicJwk,
        encryptedPrivateKey: backup.serialized,
        backupVersion: localRecord.version || 1,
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
        return this.setStatus(E2EE_STATUS.ERROR);
      }
      this.me = {
        userId: uid,
        privateJwk: localRecord.privateJwk,
        publicJwk: localRecord.publicJwk,
        version: localRecord.version || 1,
        history: Array.isArray(localRecord.history) ? localRecord.history : [],
      };
      await setKeysHealthyFlag(uid, true);
      return this.setStatus(E2EE_STATUS.READY);
    } catch (err: any) {
      if (err?.response?.status === 409) {
        return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
      }
      this.lastError = err?.message || "Failed to upload existing local key";
      return this.setStatus(E2EE_STATUS.ERROR);
    }
  }

  async autoSetupIdentity(): Promise<MobileE2EEStatus> {
    if (!this.currentUserId) return this.setStatus(E2EE_STATUS.NOT_CONFIGURED);
    const uid = this.currentUserId;
    this.requireSecureCrypto(uid);
    await assertSecureStorageAvailable();
    this.setStatus(E2EE_STATUS.SETTING_UP);

    try {
      const { privateJwk, publicJwk } = generateP256KeyPair();
      const recoveryKey = generateRecoveryKey();
      const backup = encryptPrivateKeyBackup(privateJwk, recoveryKey);

      // Commit the only private-key copy to protected local storage before publishing
      // the public identity. A failed upload is recoverable by retrying this record.
      const saved = await saveKeyRecord(uid, {
        privateJwk,
        publicJwk,
        version: 1,
      });
      await saveRecoveryKey(uid, recoveryKey);

      await registerE2EEKeysApi({
        publicKey: publicJwk,
        encryptedPrivateKey: backup.serialized,
        backupVersion: 1,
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
        return this.setStatus(E2EE_STATUS.ERROR);
      }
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
        return this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
      }
      throw err;
    }
  }

  async setupIdentity(passphrase: string): Promise<MobileE2EEStatus> {
    if (!this.currentUserId) return this.setStatus(E2EE_STATUS.NOT_CONFIGURED);
    const cleanPassphrase = String(passphrase || "").trim();
    if (cleanPassphrase.length < 6) {
      throw new Error("Recovery password must be at least 6 characters.");
    }
    const uid = this.currentUserId;
    this.requireSecureCrypto(uid);
    await assertSecureStorageAvailable();
    this.lastError = null;
    this.lastErrorCode = null;
    this.retryable = false;
    this.setStatus(E2EE_STATUS.SETTING_UP);

    try {
      const existingLocal = await getKeyRecord(uid);
      const hasExistingPair = Boolean(
        existingLocal?.privateJwk?.d && existingLocal?.publicJwk?.x,
      );
      const pair = hasExistingPair ? null : generateP256KeyPair();
      const privateJwk = existingLocal?.privateJwk ?? pair!.privateJwk;
      const publicJwk = existingLocal?.publicJwk ?? pair!.publicJwk;
      const backup = encryptPrivateKeyBackup(privateJwk, cleanPassphrase);

      const saved = await saveKeyRecord(uid, {
        privateJwk,
        publicJwk,
        version: existingLocal?.version || 1,
      });
      await saveRecoveryKey(uid, cleanPassphrase);

      await registerE2EEKeysApi({
        publicKey: publicJwk,
        encryptedPrivateKey: backup.serialized,
        backupVersion: existingLocal?.version || 1,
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
      } else {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 409) {
          this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
        } else if (this.status === E2EE_STATUS.SETTING_UP) {
          this.setStatus(E2EE_STATUS.NOT_CONFIGURED);
        }
      }
      throw err;
    }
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
      assertCryptoReady();
      const backup = await getE2EEBackupApi();
      if (!backup?.encryptedPrivateKey) {
        this.setStatus(E2EE_STATUS.RESTORE_REQUIRED);
        throw new Error("No encrypted backup found on server.");
      }

      const rawPrivateJwk = decryptPrivateKeyBackup(backup.encryptedPrivateKey, cleanPassphrase);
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

      // Verify restored key coordinates against the server public key before saving
      const registered = await getUserPublicKeyApi(uid).catch(() => null);
      if (registered?.publicKey && !publicKeysMatch(publicJwk, registered.publicKey)) {
        throw new Error("Restored key does not match your account public key on the server.");
      }

      const saved = await saveKeyRecord(uid, {
        privateJwk,
        publicJwk,
        version: backup.backupVersion || 1,
      });
      await saveRecoveryKey(uid, cleanPassphrase);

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

      // Web client (source of truth) derives raw ECDH AES-GCM key without HKDF;
      // keep HKDF as a decrypt fallback only for older mobile approvers.
      let plainBytes: Uint8Array;
      try {
        const rawSharedKey = deriveRawEcdhAesKey(ephemeralPriv, peerEphemeralBytes);
        plainBytes = aesGcmDecrypt(rawSharedKey, ivBytes, cipherBytes);
      } catch {
        const hkdfSharedKey = deriveSharedAesKey(ephemeralPriv, peerEphemeralBytes);
        plainBytes = aesGcmDecrypt(hkdfSharedKey, ivBytes, cipherBytes);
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
    const sharedKey = deriveRawEcdhAesKey(
      eph.privateKeyBytes,
      jwkToPublicPointBytes(targetKey),
    );
    const iv = randomIv();
    const cipher = aesGcmEncrypt(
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
    );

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
    this.me = null;
    this.serverStatus = null;
    this.currentUserId = null;
    this.initInFlight = null;
    this.cryptoUnavailableCachedForUid = null;
    this.activeLinkSession = null;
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
  }
}

export const mobileE2EEManager = new MobileE2EEManager();
