import {
  b64ToBytes,
  bytesToB64,
  decryptMediaBytes,
  encryptMediaBytes,
  randomBytes,
  type EncryptedMediaMetadata,
} from "./e2eeCrypto";
import type { ReactNativeUploadFile } from "../api/messages.api";

const decryptedMediaUriCache = new Map<string, string>();

export function clearDecryptedMediaCache(): void {
  decryptedMediaUriCache.clear();
}

function getExpoFileSystem(): {
  File?: new (pathOrUri: string, ...subpaths: string[]) => {
    uri: string;
    bytes: () => Promise<Uint8Array>;
    create: (opts?: { overwrite?: boolean }) => void;
    write: (data: Uint8Array | string) => Promise<void> | void;
    delete: () => void;
  };
  Paths?: { cache?: string };
} | null {
  try {
    // Dynamic require so Node unit tests without Expo native modules still load stores cleanly.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-file-system");
  } catch {
    return null;
  }
}

export async function readUploadAttachmentBytes(
  attachment: ReactNativeUploadFile | Blob,
): Promise<Uint8Array> {
  if (typeof (attachment as Blob)?.arrayBuffer === "function") {
    const ab = await (attachment as Blob).arrayBuffer();
    return new Uint8Array(ab);
  }
  const uri = (attachment as ReactNativeUploadFile)?.uri;
  if (!uri) {
    throw new Error("ATTACHMENT_URI_MISSING");
  }
  const fsMod = getExpoFileSystem();
  if (fsMod?.File) {
    const f = new fsMod.File(uri);
    if (typeof f.bytes === "function") {
      return await f.bytes();
    }
  }
  if (typeof fetch === "function") {
    const res = await fetch(uri);
    const ab = await res.arrayBuffer();
    return new Uint8Array(ab);
  }
  throw new Error("UNABLE_TO_READ_ATTACHMENT_BYTES");
}

export interface PreparedEncryptedMobileUpload {
  uploadFile: ReactNativeUploadFile | Blob;
  metadataString: string;
  meta: EncryptedMediaMetadata;
  cleanup: () => Promise<void>;
}

export async function prepareEncryptedMobileUpload(params: {
  attachment: ReactNativeUploadFile | Blob;
  duration?: number;
  isVoice?: boolean;
  isVideo?: boolean;
  caption?: string;
}): Promise<PreparedEncryptedMobileUpload> {
  const { attachment, duration, isVoice, isVideo, caption } = params;
  const rnFile = attachment as ReactNativeUploadFile;
  const blobFile = attachment as Blob & { name?: string };
  const mimeType =
    rnFile?.type || blobFile?.type || "application/octet-stream";
  const fileName = rnFile?.name || blobFile?.name || "attachment";
  const kind = isVoice
    ? "voice"
    : isVideo
      ? "video"
      : mimeType.startsWith("image/")
        ? "image"
        : "file";

  const plainBytes = await readUploadAttachmentBytes(attachment);
  const { encryptedBytes, metadataString, meta } = encryptMediaBytes(plainBytes, {
    mimeType,
    fileName,
    duration: duration ?? null,
    kind,
    caption: caption ?? "",
  });

  const fsMod = getExpoFileSystem();
  if (fsMod?.File && fsMod?.Paths?.cache) {
    const suffix = Array.from(randomBytes(6), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const encFile = new fsMod.File(
      fsMod.Paths.cache,
      `chatty-enc-${Date.now()}-${suffix}.enc`,
    );
    encFile.create({ overwrite: true });
    await encFile.write(encryptedBytes);
    return {
      uploadFile: {
        uri: encFile.uri,
        type: "application/octet-stream",
        name: "encrypted-media.enc",
        size: encryptedBytes.byteLength,
      },
      metadataString,
      meta,
      cleanup: async () => {
        try {
          encFile.delete();
        } catch {
          // ignore cleanup failure on cache temp file
        }
      },
    };
  }

  if (typeof Blob !== "undefined") {
    const blob = new Blob([encryptedBytes as unknown as BlobPart], {
      type: "application/octet-stream",
    });
    return {
      uploadFile: blob,
      metadataString,
      meta,
      cleanup: async () => {},
    };
  }

  // Fallback for Node test mocks passing raw RN file objects without Blob or expo-file-system
  return {
    uploadFile: {
      uri: `data:application/octet-stream;base64,${bytesToB64(encryptedBytes)}`,
      type: "application/octet-stream",
      name: "encrypted-media.enc",
      size: encryptedBytes.byteLength,
    },
    metadataString,
    meta,
    cleanup: async () => {},
  };
}

export function applyMobileDecryptedMediaUrl<T extends Record<string, any>>(
  msg: T,
  uri: string,
  meta: EncryptedMediaMetadata,
): T {
  const mimeType = meta.mimeType || "application/octet-stream";
  const kind =
    meta.kind ||
    (mimeType.startsWith("image/")
      ? "image"
      : mimeType.startsWith("video/")
        ? "video"
        : mimeType.startsWith("audio/")
          ? "voice"
          : "file");
  const out: Record<string, any> = { ...msg };
  if (kind === "image") {
    out.image = {
      url: uri,
      mimeType,
      name: meta.fileName || "image",
      size: meta.size || 0,
    };
    out.file = null;
  } else if (kind === "video") {
    out.video = {
      url: uri,
      mimeType,
      duration: meta.duration || 0,
      name: meta.fileName || "video",
      size: meta.size || 0,
    };
    out.file = null;
  } else if (kind === "voice") {
    out.audio = {
      url: uri,
      mimeType,
      duration: meta.duration || 0,
      name: meta.fileName || "voice",
      size: meta.size || 0,
    };
    out.file = null;
  } else {
    out.file = {
      url: uri,
      mimeType,
      name: meta.fileName || "attachment",
      size: meta.size || 0,
    };
  }
  return out as T;
}

export async function hydrateMobileEncryptedMedia<T extends Record<string, any>>(
  msg: T,
): Promise<T> {
  if (!msg || !msg.encryptedMedia || !msg.encryptedMediaMeta) return msg;
  const meta = msg.encryptedMediaMeta as EncryptedMediaMetadata;
  const currentUrl =
    msg.image?.url || msg.video?.url || msg.audio?.url || msg.file?.url || "";
  if (
    typeof currentUrl === "string" &&
    (currentUrl.startsWith("data:") || currentUrl.startsWith("file:"))
  ) {
    return msg;
  }
  const encUrl =
    msg.file?.url || msg.image?.url || msg.audio?.url || msg.video?.url || "";
  if (!encUrl) return msg;

  const cacheKey = `${encUrl}:${meta.cipherSha256 || ""}`;
  const cached = decryptedMediaUriCache.get(cacheKey);
  if (cached) {
    return applyMobileDecryptedMediaUrl(msg, cached, meta);
  }

  try {
    let cipherBytes: Uint8Array;
    if (encUrl.startsWith("data:") && encUrl.includes(",")) {
      cipherBytes = b64ToBytes(encUrl.split(",")[1]);
    } else if (typeof fetch === "function") {
      const resp = await fetch(encUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const ab = await resp.arrayBuffer();
      cipherBytes = new Uint8Array(ab);
    } else {
      return msg;
    }

    const { bytes, mimeType } = decryptMediaBytes(cipherBytes, meta);
    const dataUri = `data:${mimeType};base64,${bytesToB64(bytes)}`;
    decryptedMediaUriCache.set(cacheKey, dataUri);
    return applyMobileDecryptedMediaUrl(msg, dataUri, meta);
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.warn("[Mobile E2EE Media] Failed to decrypt attachment:", errMsg);
    return {
      ...msg,
      image: null,
      video: null,
      audio: null,
      file: msg.file
        ? {
            ...msg.file,
            url: null,
            name: meta.fileName || msg.file.name || "Encrypted attachment",
            encryptedMediaLocked: true,
          }
        : null,
    } as T;
  }
}
