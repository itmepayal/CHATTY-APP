"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.chattyCryptoMlsBridge = exports.ChattyNativeCryptoUnavailableError = exports.MLS_PROTOCOL_VERSION = void 0;
exports.getChattyCryptoNativeModule = getChattyCryptoNativeModule;
exports.probeNativeMlsReadiness = probeNativeMlsReadiness;
exports.requireChattyCryptoNativeModule = requireChattyCryptoNativeModule;
const expo_modules_core_1 = require("expo-modules-core");
exports.MLS_PROTOCOL_VERSION = "mls-v3";
const nativeBridge = (0, expo_modules_core_1.requireOptionalNativeModule)("ChattyCrypto");
class ChattyNativeCryptoUnavailableError extends Error {
    code = "NATIVE_MLS_MODULE_NOT_COMPILED";
    constructor(method) {
        super(`ChattyCrypto native Rust/OpenMLS module is not compiled into this binary (invoked '${method}'). Build with Android NDK + cargo-ndk via Expo Prebuild / EAS.`);
        this.name = "ChattyNativeCryptoUnavailableError";
    }
}
exports.ChattyNativeCryptoUnavailableError = ChattyNativeCryptoUnavailableError;
function getChattyCryptoNativeModule() {
    return nativeBridge ?? null;
}
function probeNativeMlsReadiness() {
    if (!nativeBridge) {
        return {
            available: false,
            status: "native_module_missing",
            reason: "ChattyCrypto Expo native module (Rust OpenMLS core) is not compiled into this runtime.",
        };
    }
    return {
        available: true,
        status: "ready",
        reason: null,
    };
}
function requireChattyCryptoNativeModule(method = "unknown") {
    if (!nativeBridge) {
        throw new ChattyNativeCryptoUnavailableError(method);
    }
    return nativeBridge;
}
exports.chattyCryptoMlsBridge = {
    probe: probeNativeMlsReadiness,
    initEngine: (params) => requireChattyCryptoNativeModule("initEngine").initEngine(params),
    createKeyPackages: (params) => requireChattyCryptoNativeModule("createKeyPackages").createKeyPackages(params),
    createGroup: (params) => requireChattyCryptoNativeModule("createGroup").createGroup(params),
    addMembers: (params) => requireChattyCryptoNativeModule("addMembers").addMembers(params),
    processWelcome: (params) => requireChattyCryptoNativeModule("processWelcome").processWelcome(params),
    processProposal: (params) => requireChattyCryptoNativeModule("processProposal").processProposal(params),
    processCommit: (params) => requireChattyCryptoNativeModule("processCommit").processCommit(params),
    removeMembers: (params) => requireChattyCryptoNativeModule("removeMembers").removeMembers(params),
    encryptMessage: (params) => requireChattyCryptoNativeModule("encryptMessage").encryptMessage(params),
    decryptMessage: (params) => requireChattyCryptoNativeModule("decryptMessage").decryptMessage(params),
    getGroupEpoch: (params) => requireChattyCryptoNativeModule("getGroupEpoch").getGroupEpoch(params),
    validateProtocolState: (params) => requireChattyCryptoNativeModule("validateProtocolState").validateProtocolState(params),
    exportStateSnapshot: (params) => requireChattyCryptoNativeModule("exportStateSnapshot").exportStateSnapshot(params),
    importStateSnapshot: (params) => requireChattyCryptoNativeModule("importStateSnapshot").importStateSnapshot(params),
};
