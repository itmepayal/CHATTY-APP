import { requireOptionalNativeModule } from "expo-modules-core";

export const MLS_PROTOCOL_VERSION = "mls-v3" as const;

export type ChattyMlsEngineStatus =
  | "uninitialized"
  | "native_module_missing"
  | "ready"
  | "error";

export interface MlsEngineInitResult {
  initialized: boolean;
  engine: string;
  rfc: string;
  ciphersuite: number;
  protocolVersion: typeof MLS_PROTOCOL_VERSION;
}

export interface MlsKeyPackageBatchResult {
  signatureKey: string;
  ciphersuite: number;
  packages: {
    keyPackageRef: string;
    keyPackage: string;
    ciphersuite: number;
    isLastResort: boolean;
  }[];
}

export interface MlsCommitResult {
  mlsGroupId: string;
  epoch: number;
  commitPayload: string;
  welcomes: {
    targetUserId: string;
    targetDeviceId: string;
    payload: string;
    keyPackageRef?: string;
  }[];
}

export interface ChattyMlsNativeBridge {
  getEngineInfo(): Promise<{
    engine: string;
    rfc: string;
    ciphersuite: number;
    rustCoreCompiled: boolean;
  }>;
  initEngine(params: {
    userId: string;
    deviceId: string;
    ciphersuite?: number;
  }): Promise<MlsEngineInitResult>;
  createKeyPackages(params: {
    userId: string;
    deviceId: string;
    count: number;
    includeLastResort: boolean;
  }): Promise<MlsKeyPackageBatchResult>;
  createGroup(params: {
    userId: string;
    deviceId: string;
    mlsGroupId?: string;
    ciphersuite?: number;
  }): Promise<{ mlsGroupId: string; epoch: number; ciphersuite: number }>;
  addMembers(params: {
    mlsGroupId: string;
    keyPackages: {
      userId: string;
      deviceId: string;
      keyPackage: string;
      keyPackageRef?: string;
    }[];
  }): Promise<MlsCommitResult>;
  processWelcome(params: {
    welcomePayload: string;
    ratchetTree?: string;
  }): Promise<{ mlsGroupId: string; epoch: number }>;
  processProposal(params: {
    mlsGroupId: string;
    proposalPayload: string;
    epoch: number;
  }): Promise<{ buffered: boolean; epoch: number }>;
  processCommit(params: {
    mlsGroupId: string;
    commitPayload: string;
    epoch: number;
  }): Promise<{ epoch: number }>;
  removeMembers(params: {
    mlsGroupId: string;
    memberIdentities: { userId: string; deviceId: string }[];
  }): Promise<MlsCommitResult>;
  encryptMessage(params: {
    mlsGroupId: string;
    plaintextUtf8: string;
  }): Promise<{ mlsGroupId: string; epoch: number; ciphertextPayload: string }>;
  decryptMessage(params: {
    mlsGroupId: string;
    ciphertextPayload: string;
    epoch: number;
  }): Promise<{ plaintextUtf8: string; senderUserId?: string; senderDeviceId?: string }>;
  getGroupEpoch(params: { mlsGroupId: string }): Promise<{ epoch: number }>;
  validateProtocolState(params: { mlsGroupId?: string }): Promise<{
    valid: boolean;
    groupCount: number;
  }>;
  exportStateSnapshot(params: {
    userId: string;
    deviceId: string;
  }): Promise<string>;
  importStateSnapshot(params: {
    userId: string;
    deviceId: string;
    snapshotB64: string;
  }): Promise<boolean>;
}

const nativeBridge =
  requireOptionalNativeModule<ChattyMlsNativeBridge>("ChattyCrypto");

export class ChattyNativeCryptoUnavailableError extends Error {
  code = "NATIVE_MLS_MODULE_NOT_COMPILED" as const;
  constructor(method: string) {
    super(
      `ChattyCrypto native Rust/OpenMLS module is not compiled into this binary (invoked '${method}'). Build with Android NDK + cargo-ndk via Expo Prebuild / EAS.`,
    );
    this.name = "ChattyNativeCryptoUnavailableError";
  }
}

export function getChattyCryptoNativeModule(): ChattyMlsNativeBridge | null {
  return nativeBridge ?? null;
}

export function probeNativeMlsReadiness(): {
  available: boolean;
  status: ChattyMlsEngineStatus;
  reason: string | null;
} {
  if (!nativeBridge) {
    return {
      available: false,
      status: "native_module_missing",
      reason:
        "ChattyCrypto Expo native module (Rust OpenMLS core) is not compiled into this runtime.",
    };
  }
  return {
    available: true,
    status: "ready",
    reason: null,
  };
}

export function requireChattyCryptoNativeModule(
  method = "unknown",
): ChattyMlsNativeBridge {
  if (!nativeBridge) {
    throw new ChattyNativeCryptoUnavailableError(method);
  }
  return nativeBridge;
}

export const chattyCryptoMlsBridge = {
  probe: probeNativeMlsReadiness,
  initEngine: (params: Parameters<ChattyMlsNativeBridge["initEngine"]>[0]) =>
    requireChattyCryptoNativeModule("initEngine").initEngine(params),
  createKeyPackages: (
    params: Parameters<ChattyMlsNativeBridge["createKeyPackages"]>[0],
  ) => requireChattyCryptoNativeModule("createKeyPackages").createKeyPackages(params),
  createGroup: (params: Parameters<ChattyMlsNativeBridge["createGroup"]>[0]) =>
    requireChattyCryptoNativeModule("createGroup").createGroup(params),
  addMembers: (params: Parameters<ChattyMlsNativeBridge["addMembers"]>[0]) =>
    requireChattyCryptoNativeModule("addMembers").addMembers(params),
  processWelcome: (params: Parameters<ChattyMlsNativeBridge["processWelcome"]>[0]) =>
    requireChattyCryptoNativeModule("processWelcome").processWelcome(params),
  processProposal: (
    params: Parameters<ChattyMlsNativeBridge["processProposal"]>[0],
  ) => requireChattyCryptoNativeModule("processProposal").processProposal(params),
  processCommit: (params: Parameters<ChattyMlsNativeBridge["processCommit"]>[0]) =>
    requireChattyCryptoNativeModule("processCommit").processCommit(params),
  removeMembers: (params: Parameters<ChattyMlsNativeBridge["removeMembers"]>[0]) =>
    requireChattyCryptoNativeModule("removeMembers").removeMembers(params),
  encryptMessage: (params: Parameters<ChattyMlsNativeBridge["encryptMessage"]>[0]) =>
    requireChattyCryptoNativeModule("encryptMessage").encryptMessage(params),
  decryptMessage: (params: Parameters<ChattyMlsNativeBridge["decryptMessage"]>[0]) =>
    requireChattyCryptoNativeModule("decryptMessage").decryptMessage(params),
  getGroupEpoch: (params: Parameters<ChattyMlsNativeBridge["getGroupEpoch"]>[0]) =>
    requireChattyCryptoNativeModule("getGroupEpoch").getGroupEpoch(params),
  validateProtocolState: (
    params: Parameters<ChattyMlsNativeBridge["validateProtocolState"]>[0],
  ) =>
    requireChattyCryptoNativeModule("validateProtocolState").validateProtocolState(
      params,
    ),
  exportStateSnapshot: (
    params: Parameters<ChattyMlsNativeBridge["exportStateSnapshot"]>[0],
  ) =>
    requireChattyCryptoNativeModule("exportStateSnapshot").exportStateSnapshot(
      params,
    ),
  importStateSnapshot: (
    params: Parameters<ChattyMlsNativeBridge["importStateSnapshot"]>[0],
  ) =>
    requireChattyCryptoNativeModule("importStateSnapshot").importStateSnapshot(
      params,
    ),
};
