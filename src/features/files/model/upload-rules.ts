import * as Schema from "effect/Schema";

export const MAX_DIRECT_BYTES = 10 * 1024 * 1024;
export const MAX_PRESIGNED_BYTES = 100 * 1024 * 1024;

/**
 * Exact 8 MIME types accepted by `hono-open-api` (`ADR-0009`).
 */
export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/json",
] as const;

export type AllowedUploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];

const ALLOWED_MIME_SET: ReadonlySet<string> = new Set(ALLOWED_UPLOAD_MIME_TYPES);

export const EXTENSION_TO_MIME_TYPE: Readonly<Record<string, AllowedUploadMimeType>> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".json": "application/json",
};

export const FILE_DROP_ACCEPT: ReadonlyArray<string> = [
  ...ALLOWED_UPLOAD_MIME_TYPES,
  ...Object.keys(EXTENSION_TO_MIME_TYPE),
];

export const UploadStrategySchema = Schema.Literals(["auto", "direct", "presigned"]);
export type UploadStrategy = typeof UploadStrategySchema.Type;

export const ResolvedUploadStrategySchema = Schema.Literals(["direct", "presigned"]);
export type ResolvedUploadStrategy = typeof ResolvedUploadStrategySchema.Type;

export const UploadStatusSchema = Schema.Literals([
  "queued",
  "uploading",
  "completed",
  "failed",
  "canceled",
]);
export type UploadStatus = typeof UploadStatusSchema.Type;

export const UploadStageSchema = Schema.Literals(["presigning", "uploading", "completing"]);
export type UploadStage = typeof UploadStageSchema.Type;

export interface UploadFileCandidate {
  readonly name: string;
  readonly type: string;
  readonly size: number;
}

export type UploadValidationResult =
  | {
      readonly ok: true;
      readonly mimeType: AllowedUploadMimeType;
      readonly resolvedStrategy: ResolvedUploadStrategy;
    }
  | {
      readonly ok: false;
      readonly code: "empty-file" | "invalid-type" | "file-too-large";
      readonly message: string;
      readonly resolvedStrategy: ResolvedUploadStrategy;
    };

export function maxBytesForStrategy(strategy: UploadStrategy): number {
  return strategy === "direct" ? MAX_DIRECT_BYTES : MAX_PRESIGNED_BYTES;
}

export function resolveUploadStrategy(
  sizeBytes: number,
  strategy: UploadStrategy,
): ResolvedUploadStrategy {
  if (strategy === "direct") {
    return "direct";
  }
  if (strategy === "presigned") {
    return "presigned";
  }
  return sizeBytes <= MAX_DIRECT_BYTES ? "direct" : "presigned";
}

function extractExtension(fileName: string): string | null {
  const dotIdx = fileName.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === fileName.length - 1) {
    return null;
  }
  return fileName.slice(dotIdx).toLowerCase();
}

/**
 * Normalizes a browser-reported MIME type (stripping `;charset=...` params) and falls back
 * to `EXTENSION_TO_MIME_TYPE` when `rawType` is empty or `application/octet-stream`.
 */
export function inferUploadMimeType(
  fileName: string,
  rawType: string,
): AllowedUploadMimeType | null {
  const normalized = rawType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalized.length > 0 && ALLOWED_MIME_SET.has(normalized)) {
    return normalized as AllowedUploadMimeType;
  }
  if (normalized.length === 0 || normalized === "application/octet-stream") {
    const ext = extractExtension(fileName);
    if (ext !== null && Object.hasOwn(EXTENSION_TO_MIME_TYPE, ext)) {
      return EXTENSION_TO_MIME_TYPE[ext] ?? null;
    }
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Pure client-side validation run in TEA `update` on `Picked` (`ADR-0009`).
 * Rejects `0`-byte files, unsupported MIME types (after extension fallback),
 * and files exceeding the active strategy limit (`10 MiB` direct / `100 MiB` presigned).
 */
export function validateUploadFile(
  file: UploadFileCandidate,
  strategy: UploadStrategy,
): UploadValidationResult {
  const resolvedStrategy = resolveUploadStrategy(file.size, strategy);

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      code: "empty-file",
      message: "Empty (0-byte) files cannot be uploaded. Choose a file with content.",
      resolvedStrategy,
    };
  }

  const maxBytes = maxBytesForStrategy(strategy);
  if (file.size > maxBytes) {
    const limitLabel = strategy === "direct" ? "10 MB" : "100 MB";
    return {
      ok: false,
      code: "file-too-large",
      message:
        strategy === "direct"
          ? `File exceeds the ${limitLabel} direct upload limit (${formatFileSize(file.size)}). Switch to Auto or Presigned for files up to 100 MB.`
          : `File exceeds the ${limitLabel} maximum upload limit (${formatFileSize(file.size)}).`,
      resolvedStrategy,
    };
  }

  const mimeType = inferUploadMimeType(file.name, file.type);
  if (mimeType === null) {
    return {
      ok: false,
      code: "invalid-type",
      message:
        "Unsupported file type. Allowed types: JPEG, PNG, WebP, GIF, PDF, TXT, CSV, and JSON.",
      resolvedStrategy,
    };
  }

  return {
    ok: true,
    mimeType,
    resolvedStrategy,
  };
}

export function describeFileDropRejection(
  reason: "too-many-files" | "invalid-type" | "file-too-large",
  strategy: UploadStrategy,
  fileSize?: number,
): string {
  switch (reason) {
    case "too-many-files":
      return "Too many files selected at once.";
    case "invalid-type":
      return "Unsupported file type. Allowed types: JPEG, PNG, WebP, GIF, PDF, TXT, CSV, and JSON.";
    case "file-too-large": {
      const limitLabel = strategy === "direct" ? "10 MB" : "100 MB";
      const sizeSuffix = fileSize !== undefined ? ` (${formatFileSize(fileSize)})` : "";
      return strategy === "direct"
        ? `File exceeds the ${limitLabel} direct upload limit${sizeSuffix}. Switch to Auto or Presigned for files up to 100 MB.`
        : `File exceeds the ${limitLabel} maximum upload limit${sizeSuffix}.`;
    }
  }
}

export function summarizeBatchRejectionAlert(rejectedCount: number, acceptedCount: number): string {
  const fileWord = rejectedCount === 1 ? "file was" : "files were";
  if (acceptedCount > 0) {
    const startedWord =
      acceptedCount === 1 ? "1 valid file is" : `${acceptedCount} valid files are`;
    return `${rejectedCount} ${fileWord} rejected and cannot be uploaded; ${startedWord} uploading now.`;
  }
  return `${rejectedCount} ${fileWord} rejected. Review the queue below for details and choose supported files.`;
}
