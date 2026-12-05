import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as HtmlFiles from "@effect/ui/html/HtmlFiles";
import * as Query from "@effect/ui/Query";
import * as UiSchema from "@effect/ui/UiSchema";
import { Toaster } from "@effect/ui-kit/Toaster";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import {
  ResolvedUploadStrategySchema,
  type UploadStage,
  UploadStageSchema,
} from "#features/files/model/upload-rules";
import { ApiClient } from "#shared/api/client";
import type { AnyApiError, StorageUploadError, UploadAbortedError } from "#shared/api/errors";
import { UserScopedTag } from "#shared/api/query-tags";
import { UploadFileRegistry } from "#shared/api/upload-file-registry";
import { UploadedFileSchema, UploadTransport } from "#shared/api/upload-transport";
import { BrowserDownload } from "#shared/lib/browser-download";
import { reportDomainOrDefectError } from "#shared/observability/error-reporting";
import { ResourceScopeSchema } from "#shared/routing/routes";

export const FilesTag = Query.Tag("files");

export const FileRecordSchema = UploadedFileSchema;
export type FileRecord = typeof FileRecordSchema.Type;

export const FilesPageMetaSchema = Schema.Struct({
  nextCursor: Schema.NullOr(Schema.String),
  hasMore: Schema.Boolean,
});
export type FilesPageMeta = typeof FilesPageMetaSchema.Type;

export const FilesListResponseSchema = Schema.Struct({
  data: Schema.Array(FileRecordSchema),
  meta: FilesPageMetaSchema,
});
export type FilesListResponse = typeof FilesListResponseSchema.Type;

export const PickedFileMetaSchema = Schema.Struct({
  name: Schema.String,
  size: Schema.Number,
  type: Schema.String,
});
export type PickedFileMeta = typeof PickedFileMetaSchema.Type;

export const StagedPickedFileSchema = Schema.Struct({
  registryKey: Schema.String,
  name: Schema.String,
  size: Schema.Number,
  type: Schema.String,
});
export type StagedPickedFile = typeof StagedPickedFileSchema.Type;

export class FilesQueryError extends Schema.TaggedError<FilesQueryError>()("FilesQueryError", {
  code: Schema.String,
  message: Schema.String,
  status: Schema.optional(Schema.Number),
  requestId: Schema.optional(Schema.String),
}) {}

function toFilesQueryError(error: AnyApiError): FilesQueryError {
  switch (error._tag) {
    case "SchemaDecodeError":
      return new FilesQueryError({
        code: "SCHEMA_DECODE_ERROR",
        message: `Failed to decode files response (${error.path}).`,
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
      });
    case "UnknownError":
      return new FilesQueryError({
        code: error.code ?? "NETWORK_ERROR",
        message: error.message || "Unable to complete file request.",
        ...(error.status !== undefined ? { status: error.status } : {}),
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
      });
    default:
      return new FilesQueryError({
        code: error.code,
        message: error.message,
        status: error.status,
        requestId: error.requestId,
      });
  }
}

function formatUploadErrorMessage(error: AnyApiError | StorageUploadError): string {
  if (error._tag === "StorageUploadError") {
    return error.message || "Storage upload failed.";
  }
  if (error._tag === "SchemaDecodeError") {
    return `Unexpected server response (${error.path}).`;
  }
  return error.message || "File upload failed.";
}

function normalizeFileRecord(raw: FileRecord): FileRecord {
  return {
    id: raw.id,
    userId: raw.userId,
    originalName: raw.originalName,
    mimeType: raw.mimeType,
    sizeBytes: raw.sizeBytes,
    checksumSha256: raw.checksumSha256,
    status: raw.status,
    expiresAt: raw.expiresAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export const FilesListArgsSchema = Schema.Struct({
  cursor: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.Number),
  scope: Schema.optional(ResourceScopeSchema),
  userId: Schema.optional(Schema.String),
});
export type FilesListArgs = typeof FilesListArgsSchema.Type;

/**
 * Paginated files list query (`GET /api/v1/files`) (`ADR-0009`, `ADR-0010`).
 * Tagged `[UserScopedTag, FilesTag]` so sign-out/401 purges it alongside user data,
 * while completed uploads and confirmed deletions invalidate `FilesTag`.
 */
export class FilesListQuery extends Query.Service<FilesListQuery>()("files/ListFiles", {
  args: FilesListArgsSchema,
  success: FilesListResponseSchema,
  error: FilesQueryError,
  staleTime: "30 seconds",
  tags: [UserScopedTag, FilesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      return (args) =>
        apiClient
          .listFiles({
            params: {
              ...(args.cursor !== undefined ? { cursor: args.cursor } : {}),
              ...(args.limit !== undefined ? { limit: args.limit } : {}),
              ...(args.scope !== undefined ? { scope: args.scope } : {}),
              ...(args.userId !== undefined ? { userId: args.userId } : {}),
            },
          })
          .pipe(
            Effect.map(
              (res): FilesListResponse => ({
                data: res.data.map(normalizeFileRecord),
                meta: {
                  nextCursor: res.meta.nextCursor,
                  hasMore: res.meta.hasMore,
                },
              }),
            ),
            Effect.mapError(toFilesQueryError),
          );
    }),
  );
}

/**
 * Invalidates `FilesListQuery` on demand for the non-destructive **Retry** banner.
 */
export const RetryFilesListCommand = Command.make("files/RetryList", {}, () =>
  FilesListQuery.invalidate().pipe(Effect.as(Component.noop)),
);

/**
 * Streamed transfer events emitted by `UploadFileCommand` (`ADR-0009`).
 * Every event carries `{ uploadId, attempt }` so TEA `update` discards late events
 * from superseded attempts.
 */
export const UploadFileEventSchema = UiSchema.TaggedEnum({
  Started: {
    uploadId: Schema.String,
    attempt: Schema.Number,
    stage: UploadStageSchema,
  },
  Presigned: {
    uploadId: Schema.String,
    attempt: Schema.Number,
    fileId: Schema.String,
    mimeType: Schema.String,
  },
  Progressed: {
    uploadId: Schema.String,
    attempt: Schema.Number,
    loadedBytes: Schema.Number,
    totalBytes: Schema.Number,
    percentage: Schema.Number,
  },
  StageChanged: {
    uploadId: Schema.String,
    attempt: Schema.Number,
    stage: UploadStageSchema,
  },
  Completed: {
    uploadId: Schema.String,
    attempt: Schema.Number,
    file: FileRecordSchema,
  },
  Failed: {
    uploadId: Schema.String,
    attempt: Schema.Number,
    stage: UploadStageSchema,
    message: Schema.String,
    canRetry: Schema.Boolean,
    pendingFileId: Schema.Option(Schema.String),
  },
  Canceled: {
    uploadId: Schema.String,
    attempt: Schema.Number,
  },
});
export type UploadFileEvent = typeof UploadFileEventSchema.Type;

export const UPLOAD_CONCURRENCY_LIMIT = 3;

const RESUME_FALLBACK_CONFLICT_CODES = new Set(["UPLOAD_EXPIRED", "OBJECT_NOT_FOUND"]);

function isResumeFallbackConflict(error: AnyApiError): boolean {
  return error._tag === "ConflictError" && RESUME_FALLBACK_CONFLICT_CODES.has(error.code);
}

/**
 * Stages browser-picked `File` handles in the scoped `UploadFileRegistry` under unique
 * `staged-<uuid>` keys and returns 100% JSON-serializable metadata (`StagedPickedFile`)
 * so `FilesWorkspaceMessage` stays wire-serializable for DevTools & `Story.fromLog`.
 */
export class StagePickedFilesCommand extends Command.Service<StagePickedFilesCommand>()(
  "files/StagePickedFiles",
  {
    args: {
      files: Schema.Array(Schema.instanceOf(File)),
    },
    success: Schema.Array(StagedPickedFileSchema),
    mode: "queue",
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const registry = yield* UploadFileRegistry;
      let fallbackCounter = 0;
      return ({ files }) =>
        Effect.forEach(files, (file) =>
          Effect.gen(function* () {
            const uuid =
              typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `${Date.now()}-${++fallbackCounter}`;
            const registryKey = `staged-${uuid}`;
            yield* registry.set(registryKey, file);
            return {
              registryKey,
              name: file.name,
              size: file.size,
              type: file.type,
            } satisfies StagedPickedFile;
          }),
        );
    }),
  );
}

/**
 * Single grouped streaming upload Command (`ADR-0009`):
 * - `stream: true`, `group: ["uploadId"]`, `mode: "switch"`
 * - Gated by a Layer-scoped `Semaphore(3)` (no module globals)
 * - Moves staged `registryKey` handle (or stores optional direct `file`) into `uploadId` in the
 *   scoped `UploadFileRegistry` before acquiring a permit
 * - Omits declarative `invalidates` and explicitly invalidates `FilesListQuery` strictly on `Completed`
 * - Cancels cleanly via `Command.interrupt(UploadFileCommand, { uploadId })`
 * - Resumes Step 3 directly on `"completing"` Retry and transparently falls back to Step 1 on
 *   `409 UPLOAD_EXPIRED` / `OBJECT_NOT_FOUND`.
 */
export class UploadFileCommand extends Command.Service<UploadFileCommand>()("files/UploadFile", {
  args: {
    uploadId: Schema.String,
    attempt: Schema.Number,
    name: Schema.String,
    mimeType: Schema.String,
    sizeBytes: Schema.Number,
    resolvedStrategy: ResolvedUploadStrategySchema,
    resumeStage: Schema.optional(Schema.Literals(["completing"])),
    pendingFileId: Schema.optional(Schema.String),
    registryKey: Schema.optional(Schema.String),
    file: Schema.optional(Schema.instanceOf(File)),
  },
  success: UploadFileEventSchema,
  stream: true,
  group: ["uploadId"],
  mode: "switch",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      const uploadTransport = yield* UploadTransport;
      const registry = yield* UploadFileRegistry;
      const semaphore = yield* Semaphore.make(UPLOAD_CONCURRENCY_LIMIT);

      const failEvent = (
        uploadId: string,
        attempt: number,
        stage: UploadStage,
        message: string,
        canRetry: boolean,
        pendingFileId: Option.Option<string> = Option.none(),
      ): UploadFileEvent =>
        UploadFileEventSchema.Failed({
          uploadId,
          attempt,
          stage,
          message,
          canRetry,
          pendingFileId,
        });

      return (args) => {
        const {
          uploadId,
          attempt,
          name,
          mimeType,
          sizeBytes,
          resolvedStrategy,
          resumeStage,
          pendingFileId,
          registryKey,
          file: initialFile,
        } = args;

        const resolveFile = (): Effect.Effect<Option.Option<File>> =>
          initialFile !== undefined
            ? Effect.succeed(Option.some(initialFile))
            : registry.get(uploadId);

        const completeAndInvalidate = (
          fileId: string,
          emitStage: boolean,
        ): Stream.Stream<UploadFileEvent, never, Query.Cache> => {
          const completeStream = Stream.unwrap(
            Effect.gen(function* () {
              const result = yield* Effect.result(apiClient.completeFileUpload(fileId));
              if (result._tag === "Success") {
                const file = normalizeFileRecord(result.success);
                yield* registry.delete(uploadId);
                yield* FilesListQuery.invalidate();
                return Stream.succeed(UploadFileEventSchema.Completed({ uploadId, attempt, file }));
              }
              return Stream.succeed(
                failEvent(
                  uploadId,
                  attempt,
                  "completing",
                  formatUploadErrorMessage(result.failure),
                  true,
                  Option.some(fileId),
                ),
              );
            }),
          );
          return emitStage
            ? Stream.concat(
                Stream.succeed(
                  UploadFileEventSchema.StageChanged({ uploadId, attempt, stage: "completing" }),
                ),
                completeStream,
              )
            : completeStream;
        };

        const runFullPresigned = (): Stream.Stream<UploadFileEvent, never, Query.Cache> =>
          Stream.unwrap(
            Effect.gen(function* () {
              const fileOption = yield* resolveFile();
              if (Option.isNone(fileOption)) {
                return Stream.succeed(
                  failEvent(
                    uploadId,
                    attempt,
                    "presigning",
                    "File handle is no longer available to retry. Please select the file again.",
                    false,
                  ),
                );
              }
              const file = fileOption.value;

              return Stream.concat(
                Stream.succeed(
                  UploadFileEventSchema.Started({ uploadId, attempt, stage: "presigning" }),
                ),
                Stream.unwrap(
                  Effect.gen(function* () {
                    const presignResult = yield* Effect.result(
                      apiClient.presignFileUpload({
                        payload: {
                          originalName: name,
                          mimeType,
                          sizeBytes,
                        },
                      }),
                    );
                    if (presignResult._tag === "Failure") {
                      return Stream.succeed(
                        failEvent(
                          uploadId,
                          attempt,
                          "presigning",
                          formatUploadErrorMessage(presignResult.failure),
                          true,
                        ),
                      );
                    }

                    const presign = presignResult.success;
                    const presignedFileId = presign.file.id;
                    const signedMimeType = presign.file.mimeType;

                    const putStream = uploadTransport
                      .putPresigned({
                        uploadUrl: presign.uploadUrl,
                        file,
                        contentType: signedMimeType,
                      })
                      .pipe(
                        Stream.flatMap((ev): Stream.Stream<UploadFileEvent, never, Query.Cache> => {
                          if (ev._tag === "Progress") {
                            return Stream.succeed(
                              UploadFileEventSchema.Progressed({
                                uploadId,
                                attempt,
                                loadedBytes: ev.loaded,
                                totalBytes: ev.total,
                                percentage: ev.percentage,
                              }),
                            );
                          }
                          return completeAndInvalidate(presignedFileId, true);
                        }),
                        Stream.catch((err: StorageUploadError | UploadAbortedError) => {
                          if (err._tag === "UploadAbortedError") {
                            return Stream.succeed(
                              UploadFileEventSchema.Canceled({ uploadId, attempt }),
                            );
                          }
                          return Stream.unwrap(
                            reportDomainOrDefectError(err, {
                              operation: "PUT presigned-storage",
                            }).pipe(
                              Effect.as(
                                Stream.succeed(
                                  failEvent(
                                    uploadId,
                                    attempt,
                                    "uploading",
                                    formatUploadErrorMessage(err),
                                    true,
                                  ),
                                ),
                              ),
                            ),
                          );
                        }),
                      );

                    return Stream.concat(
                      Stream.fromIterable([
                        UploadFileEventSchema.Presigned({
                          uploadId,
                          attempt,
                          fileId: presignedFileId,
                          mimeType: signedMimeType,
                        }),
                        UploadFileEventSchema.StageChanged({
                          uploadId,
                          attempt,
                          stage: "uploading",
                        }),
                      ]),
                      putStream,
                    );
                  }),
                ),
              );
            }),
          );

        const runDirect = (): Stream.Stream<UploadFileEvent, never, Query.Cache> =>
          Stream.unwrap(
            Effect.gen(function* () {
              const fileOption = yield* resolveFile();
              if (Option.isNone(fileOption)) {
                return Stream.succeed(
                  failEvent(
                    uploadId,
                    attempt,
                    "uploading",
                    "File handle is no longer available to retry. Please select the file again.",
                    false,
                  ),
                );
              }
              const rawFile = fileOption.value;
              const file =
                rawFile.type.trim().length === 0 && mimeType.trim().length > 0
                  ? new File([rawFile], rawFile.name, {
                      type: mimeType,
                      lastModified: rawFile.lastModified,
                    })
                  : rawFile;

              const multipartStream = uploadTransport.uploadMultipart({ file }).pipe(
                Stream.mapEffect((ev): Effect.Effect<UploadFileEvent, never, Query.Cache> => {
                  if (ev._tag === "Progress") {
                    return Effect.succeed(
                      UploadFileEventSchema.Progressed({
                        uploadId,
                        attempt,
                        loadedBytes: ev.loaded,
                        totalBytes: ev.total,
                        percentage: ev.percentage,
                      }),
                    );
                  }
                  const normalized = normalizeFileRecord(ev.file);
                  return Effect.gen(function* () {
                    yield* registry.delete(uploadId);
                    yield* FilesListQuery.invalidate();
                    return UploadFileEventSchema.Completed({
                      uploadId,
                      attempt,
                      file: normalized,
                    });
                  });
                }),
                Stream.catch((err: AnyApiError | UploadAbortedError) => {
                  if (err._tag === "UploadAbortedError") {
                    return Stream.succeed(UploadFileEventSchema.Canceled({ uploadId, attempt }));
                  }
                  return Stream.unwrap(
                    reportDomainOrDefectError(err, { operation: "POST /api/v1/files" }).pipe(
                      Effect.as(
                        Stream.succeed(
                          failEvent(
                            uploadId,
                            attempt,
                            "uploading",
                            formatUploadErrorMessage(err),
                            true,
                          ),
                        ),
                      ),
                    ),
                  );
                }),
              );

              return Stream.concat(
                Stream.succeed(
                  UploadFileEventSchema.Started({ uploadId, attempt, stage: "uploading" }),
                ),
                multipartStream,
              );
            }),
          );

        const runPresigned = (): Stream.Stream<UploadFileEvent, never, Query.Cache> => {
          if (resumeStage === "completing" && pendingFileId !== undefined) {
            return Stream.concat(
              Stream.succeed(
                UploadFileEventSchema.Started({ uploadId, attempt, stage: "completing" }),
              ),
              Stream.unwrap(
                Effect.gen(function* () {
                  const result = yield* Effect.result(apiClient.completeFileUpload(pendingFileId));
                  if (result._tag === "Success") {
                    const file = normalizeFileRecord(result.success);
                    yield* registry.delete(uploadId);
                    yield* FilesListQuery.invalidate();
                    return Stream.succeed(
                      UploadFileEventSchema.Completed({ uploadId, attempt, file }),
                    );
                  }
                  if (isResumeFallbackConflict(result.failure)) {
                    // Transparently fall back to Step 1 (Presign -> PUT -> Complete)
                    return runFullPresigned();
                  }
                  return Stream.succeed(
                    failEvent(
                      uploadId,
                      attempt,
                      "completing",
                      formatUploadErrorMessage(result.failure),
                      true,
                      Option.some(pendingFileId),
                    ),
                  );
                }),
              ),
            );
          }

          return runFullPresigned();
        };

        return Stream.unwrap(
          Effect.gen(function* () {
            if (initialFile !== undefined) {
              yield* registry.set(uploadId, initialFile);
            } else if (registryKey !== undefined) {
              const stagedFile = yield* registry.get(registryKey);
              if (Option.isSome(stagedFile)) {
                yield* registry.set(uploadId, stagedFile.value);
                yield* registry.delete(registryKey);
              }
            }
            yield* semaphore.takeScoped(1);
            return resolvedStrategy === "direct" ? runDirect() : runPresigned();
          }),
        );
      };
    }),
  );
}

/**
 * Evicts a single file handle from `UploadFileRegistry` when the user dismisses a queue entry.
 */
export class EvictUploadFileCommand extends Command.Service<EvictUploadFileCommand>()(
  "files/EvictUploadFile",
  {
    args: { uploadId: Schema.String },
    success: Component.Noop,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const registry = yield* UploadFileRegistry;
      return ({ uploadId }) => registry.delete(uploadId).pipe(Effect.as(Component.noop));
    }),
  );
}

const DIRECT_DOWNLOAD_RETRY_SCHEDULE = Schedule.exponential("250 millis");

/**
 * Direct binary download (`GET /api/v1/files/{id}/download`, `ADR-0009`):
 * - Retries `409 FILE_PENDING` up to 3 total attempts (`times: 2` retries on exponential `Schedule`)
 * - Saves via `@effect/ui/html` `HtmlFiles.download`
 * - Emits a single settlement toast via `Toaster`.
 */
export class DownloadDirectCommand extends Command.Service<DownloadDirectCommand>()(
  "files/DownloadDirect",
  {
    args: {
      fileId: Schema.String,
      originalName: Schema.String,
      mimeType: Schema.String,
    },
    success: Schema.Void,
    error: FilesQueryError,
    group: ["fileId"],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      const toaster = yield* Toaster;
      return ({ fileId, originalName, mimeType }) =>
        apiClient.downloadFile(fileId).pipe(
          Effect.retry({
            schedule: DIRECT_DOWNLOAD_RETRY_SCHEDULE,
            times: 2,
            while: (err) => err._tag === "ConflictError" && err.code === "FILE_PENDING",
          }),
          Effect.flatMap((bytes) => {
            const copy = new Uint8Array(bytes.byteLength);
            copy.set(bytes);
            const blobFile = new File([copy], originalName, { type: mimeType });
            return HtmlFiles.download(blobFile);
          }),
          Effect.tap(() =>
            toaster.add({
              id: `download-direct-${fileId}`,
              title: "Download started",
              description: originalName,
              type: "success",
            }),
          ),
          Effect.mapError(toFilesQueryError),
          Effect.tapError((err) =>
            toaster.add({
              id: `download-direct-${fileId}`,
              title: "Download failed",
              description: err.message,
              type: "error",
            }),
          ),
        );
    }),
  );
}

/**
 * Presigned URL download (`GET /api/v1/files/{id}/url` -> `BrowserDownload.openSignedUrl`, `ADR-0009`).
 * Emits a single settlement toast via `Toaster`.
 */
export class DownloadPresignedCommand extends Command.Service<DownloadPresignedCommand>()(
  "files/DownloadPresigned",
  {
    args: {
      fileId: Schema.String,
      originalName: Schema.String,
    },
    success: Schema.Void,
    error: FilesQueryError,
    group: ["fileId"],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      const browserDownload = yield* BrowserDownload;
      const toaster = yield* Toaster;
      return ({ fileId, originalName }) =>
        apiClient.getFileUrl(fileId).pipe(
          Effect.flatMap(({ url }) => browserDownload.openSignedUrl(url, { newTab: true })),
          Effect.tap(() =>
            toaster.add({
              id: `download-presigned-${fileId}`,
              title: "Signed download opened",
              description: originalName,
              type: "success",
            }),
          ),
          Effect.mapError(toFilesQueryError),
          Effect.tapError((err) =>
            toaster.add({
              id: `download-presigned-${fileId}`,
              title: "Signed link failed",
              description: err.message,
              type: "error",
            }),
          ),
        );
    }),
  );
}

/**
 * Permanent file deletion (`DELETE /api/v1/files/{id}`, `ADR-0010`).
 * Non-optimistic (confirmed via controlled `AlertDialog`), invalidates `FilesTag`,
 * and emits a single settlement toast.
 */
export class DeleteFileCommand extends Command.Service<DeleteFileCommand>()("files/DeleteFile", {
  args: {
    fileId: Schema.String,
    originalName: Schema.String,
  },
  success: Schema.Void,
  error: FilesQueryError,
  invalidates: () => [FilesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      const toaster = yield* Toaster;
      return ({ fileId, originalName }) =>
        apiClient.deleteFile(fileId).pipe(
          Effect.tap(() =>
            toaster.add({
              id: `delete-file-${fileId}`,
              title: "File deleted",
              description: originalName,
              type: "success",
            }),
          ),
          Effect.mapError(toFilesQueryError),
          Effect.tapError((err) =>
            toaster.add({
              id: `delete-file-${fileId}`,
              title: "Could not delete file",
              description: err.message,
              type: "error",
            }),
          ),
        );
    }),
  );
}

export const FilesLayer = Layer.mergeAll(
  FilesListQuery.layer,
  StagePickedFilesCommand.layer,
  UploadFileCommand.layer,
  EvictUploadFileCommand.layer,
  DownloadDirectCommand.layer,
  DownloadPresignedCommand.layer,
  DeleteFileCommand.layer,
);
