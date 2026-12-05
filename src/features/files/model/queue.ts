import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { FileRecordSchema, type UploadFileEvent } from "#features/files/api/files";
import {
  ResolvedUploadStrategySchema,
  type UploadStage,
  UploadStageSchema,
  type UploadStatus,
  UploadStatusSchema,
  UploadStrategySchema,
} from "#features/files/model/upload-rules";

/**
 * Strictly `Schema`-serializable TEA queue item (`ADR-0009`, `ADR-0010`).
 * Never stores `File`, `AbortController`, `Error`, `Date`, `Set`, or `Map`.
 */
export const UploadQueueItemSchema = Schema.Struct({
  uploadId: Schema.String,
  attempt: Schema.Number,
  name: Schema.String,
  mimeType: Schema.String,
  sizeBytes: Schema.Number,
  strategy: UploadStrategySchema,
  resolvedStrategy: ResolvedUploadStrategySchema,
  status: UploadStatusSchema,
  stage: UploadStageSchema,
  progress: Schema.Number,
  loadedBytes: Schema.Number,
  totalBytes: Schema.Number,
  pendingFileId: Schema.Option(Schema.String),
  error: Schema.Option(Schema.String),
  uploadedFile: Schema.Option(FileRecordSchema),
  canRetry: Schema.Boolean,
});
export type UploadQueueItem = typeof UploadQueueItemSchema.Type;

export function stageLabel(status: UploadStatus, stage: UploadStage): string {
  switch (status) {
    case "queued":
      return "Queued…";
    case "uploading":
      switch (stage) {
        case "presigning":
          return "Presigning…";
        case "uploading":
          return "Uploading…";
        case "completing":
          return "Finalizing…";
      }
      break;
    case "completed":
      return "Completed";
    case "canceled":
      return "Canceled";
    case "failed":
      return "Failed";
  }
}

/**
 * Pure, attempt-guarded reducer applying a streamed `UploadFileEvent` to `uploadQueue` (`ADR-0009`).
 * - Discards any event whose `uploadId` was dismissed or whose `attempt` does not match the current attempt.
 * - Discards any late event arriving after local cancellation or completion.
 * - Guarantees monotonic progress `0..100` within an attempt.
 */
export function applyUploadFileEvent(
  queue: ReadonlyArray<UploadQueueItem>,
  event: UploadFileEvent,
): ReadonlyArray<UploadQueueItem> {
  const index = queue.findIndex((item) => item.uploadId === event.uploadId);
  if (index === -1) {
    return queue;
  }
  const current = queue[index];
  if (current === undefined) {
    return queue;
  }

  // Strict attempt guard: discard stale events from superseded attempts.
  if (current.attempt !== event.attempt) {
    return queue;
  }

  // Terminal local states never regress from late stream chunks.
  if (current.status === "completed" || current.status === "canceled") {
    return queue;
  }

  let updated: UploadQueueItem;
  switch (event._tag) {
    case "Started":
      updated = {
        ...current,
        status: "uploading",
        stage: event.stage,
        ...(event.stage === "presigning" || event.stage === "uploading"
          ? { progress: 0, loadedBytes: 0, pendingFileId: Option.none() }
          : {}),
        error: Option.none(),
      };
      break;
    case "Presigned":
      updated = {
        ...current,
        status: "uploading",
        mimeType: event.mimeType,
        pendingFileId: Option.some(event.fileId),
      };
      break;
    case "Progressed": {
      const clampedPct = Math.min(100, Math.max(current.progress, Math.round(event.percentage)));
      const clampedTotal = Math.max(current.totalBytes, event.totalBytes);
      const clampedLoaded = Math.min(
        clampedTotal,
        Math.max(current.loadedBytes, event.loadedBytes),
      );
      updated = {
        ...current,
        status: "uploading",
        stage: "uploading",
        progress: clampedPct,
        loadedBytes: clampedLoaded,
        totalBytes: clampedTotal,
      };
      break;
    }
    case "StageChanged":
      updated = {
        ...current,
        status: "uploading",
        stage: event.stage,
        progress: event.stage === "completing" ? 100 : current.progress,
      };
      break;
    case "Completed":
      updated = {
        ...current,
        status: "completed",
        stage: "completing",
        progress: 100,
        loadedBytes: current.totalBytes,
        error: Option.none(),
        pendingFileId: Option.none(),
        uploadedFile: Option.some(event.file),
        canRetry: false,
      };
      break;
    case "Failed":
      updated = {
        ...current,
        status: "failed",
        stage: event.stage,
        error: Option.some(event.message),
        pendingFileId: event.pendingFileId,
        canRetry: event.canRetry,
      };
      break;
    case "Canceled":
      updated = {
        ...current,
        status: "canceled",
        error: Option.none(),
      };
      break;
  }

  return queue.map((item, idx) => (idx === index ? updated : item));
}

/**
 * Transitions an in-flight (`"queued"` or `"uploading"`) queue item to `"canceled"`.
 */
export function markUploadCanceled(
  queue: ReadonlyArray<UploadQueueItem>,
  uploadId: string,
): ReadonlyArray<UploadQueueItem> {
  return queue.map((item) => {
    if (item.uploadId !== uploadId) {
      return item;
    }
    if (item.status !== "queued" && item.status !== "uploading") {
      return item;
    }
    return {
      ...item,
      status: "canceled",
      error: Option.none(),
    };
  });
}

/**
 * Prepares a retryable (`"failed"` or `"canceled"`, `canRetry === true`) item for a new attempt,
 * incrementing `attempt` so any late events from prior attempts are discarded.
 */
export function prepareUploadRetry(
  queue: ReadonlyArray<UploadQueueItem>,
  uploadId: string,
): {
  readonly nextQueue: ReadonlyArray<UploadQueueItem>;
  readonly retried: Option.Option<{
    readonly item: UploadQueueItem;
    readonly resumeCompleting: boolean;
    readonly pendingFileId: string | undefined;
  }>;
} {
  let retried: Option.Option<{
    readonly item: UploadQueueItem;
    readonly resumeCompleting: boolean;
    readonly pendingFileId: string | undefined;
  }> = Option.none();

  const nextQueue = queue.map((item) => {
    if (item.uploadId !== uploadId) {
      return item;
    }
    if (!item.canRetry || (item.status !== "failed" && item.status !== "canceled")) {
      return item;
    }

    const resumeCompleting =
      item.resolvedStrategy === "presigned" &&
      item.stage === "completing" &&
      Option.isSome(item.pendingFileId);
    const pendingFileId = Option.getOrUndefined(item.pendingFileId);

    const nextItem: UploadQueueItem = {
      ...item,
      attempt: item.attempt + 1,
      status: "queued",
      stage: resumeCompleting
        ? "completing"
        : item.resolvedStrategy === "presigned"
          ? "presigning"
          : "uploading",
      progress: resumeCompleting ? 100 : 0,
      loadedBytes: resumeCompleting ? item.totalBytes : 0,
      error: Option.none(),
    };

    retried = Option.some({
      item: nextItem,
      resumeCompleting,
      pendingFileId: resumeCompleting ? pendingFileId : undefined,
    });
    return nextItem;
  });

  return { nextQueue, retried };
}

export function dismissUploadItem(
  queue: ReadonlyArray<UploadQueueItem>,
  uploadId: string,
): ReadonlyArray<UploadQueueItem> {
  return queue.filter((item) => item.uploadId !== uploadId);
}

export function clearFinishedUploads(queue: ReadonlyArray<UploadQueueItem>): {
  readonly nextQueue: ReadonlyArray<UploadQueueItem>;
  readonly removedIds: ReadonlyArray<string>;
} {
  const removedIds: Array<string> = [];
  const nextQueue = queue.filter((item) => {
    const isFinished =
      item.status === "completed" || item.status === "failed" || item.status === "canceled";
    if (isFinished) {
      removedIds.push(item.uploadId);
      return false;
    }
    return true;
  });
  return { nextQueue, removedIds };
}

export function isShortOwnerId(userId: string): string {
  if (userId.length <= 12) {
    return userId;
  }
  return `${userId.slice(0, 8)}…${userId.slice(-4)}`;
}
