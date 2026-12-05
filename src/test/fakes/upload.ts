import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import type { AnyApiError, StorageUploadError, UploadAbortedError } from "#shared/api/errors";
import {
  type MultipartUploadEvent,
  type PresignedPutEvent,
  type PutPresignedOptions,
  type UploadedFile,
  type UploadMultipartOptions,
  UploadTransport,
} from "#shared/api/upload-transport";

export interface ControlledMultipartTransfer {
  readonly kind: "multipart";
  readonly options: UploadMultipartOptions;
  readonly interrupted: () => boolean;
  readonly emitProgress: (loaded: number, total: number, percentage?: number) => void;
  readonly complete: (file: UploadedFile) => void;
  readonly fail: (error: AnyApiError | UploadAbortedError) => void;
}

export interface ControlledPresignedTransfer {
  readonly kind: "presigned";
  readonly options: PutPresignedOptions;
  readonly interrupted: () => boolean;
  readonly emitProgress: (loaded: number, total: number, percentage?: number) => void;
  readonly complete: () => void;
  readonly fail: (error: StorageUploadError | UploadAbortedError) => void;
}

export type ControlledUploadTransfer = ControlledMultipartTransfer | ControlledPresignedTransfer;

export interface TestUploadTransportOptions {
  /**
   * When `"manual"` (default for deterministic unit/integration tests), each transfer stays open
   * until controlled via `nextTransfer()` / `transfers`.
   * When `"auto"`, transfers emit progress (`50% -> 100%`) and complete immediately (ideal for Workbench cases).
   */
  readonly mode?: "manual" | "auto" | undefined;
  readonly makeAutoFile?: ((file: File, index: number) => UploadedFile) | undefined;
}

export interface TestUploadTransportHandle {
  readonly layer: Layer.Layer<UploadTransport>;
  readonly transfers: ReadonlyArray<ControlledUploadTransfer>;
  readonly nextTransfer: () => Effect.Effect<ControlledUploadTransfer>;
  readonly waitForTransferCount: (count: number) => Effect.Effect<void>;
}

function defaultAutoFile(file: File, index: number): UploadedFile {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    userId: "user_ada_1",
    originalName: file.name,
    mimeType: file.type || "application/octet-stream",
    sizeBytes: file.size,
    checksumSha256: null,
    status: "ready",
    expiresAt: null,
    createdAt: "2026-01-15T10:00:00.000Z",
    updatedAt: "2026-01-15T10:00:00.000Z",
  };
}

/**
 * Deterministic `Queue`/`Deferred`-driven `UploadTransport` fake (`ADR-0007`, `ADR-0009`).
 * Zero `vitest` or Node-only imports so it is shareable across Vitest tests and `/__workbench/` `Case`s.
 */
export function makeTestUploadTransport(
  options: TestUploadTransportOptions = {},
): TestUploadTransportHandle {
  const mode = options.mode ?? "manual";
  const makeAutoFile = options.makeAutoFile ?? defaultAutoFile;
  const transfers: Array<ControlledUploadTransfer> = [];
  const arrivalBuffer: Array<ControlledUploadTransfer> = [];
  const nextWaiters: Array<Deferred.Deferred<ControlledUploadTransfer>> = [];
  const waiters: Array<{ readonly count: number; readonly deferred: Deferred.Deferred<void> }> = [];
  let autoSeq = 0;

  const notifyArrival = (transfer: ControlledUploadTransfer) => {
    transfers.push(transfer);
    const nextWaiter = nextWaiters.shift();
    if (nextWaiter !== undefined) {
      Deferred.doneUnsafe(nextWaiter, Exit.succeed(transfer));
    } else {
      arrivalBuffer.push(transfer);
    }
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      const waiter = waiters[i];
      if (waiter !== undefined && transfers.length >= waiter.count) {
        waiters.splice(i, 1);
        Deferred.doneUnsafe(waiter.deferred, Exit.void);
      }
    }
  };

  const layer = Layer.succeed(UploadTransport, {
    uploadMultipart: (opts) => {
      if (mode === "auto") {
        autoSeq += 1;
        const fileRecord = makeAutoFile(opts.file, autoSeq);
        const total = Math.max(1, opts.file.size);
        return Stream.fromIterable<MultipartUploadEvent>([
          { _tag: "Progress", loaded: Math.floor(total / 2), total, percentage: 50 },
          { _tag: "Progress", loaded: total, total, percentage: 100 },
          { _tag: "Completed", file: fileRecord },
        ]);
      }

      return Stream.callback<MultipartUploadEvent, AnyApiError | UploadAbortedError>((queue) =>
        Effect.gen(function* () {
          let wasInterrupted = false;
          let settled = false;

          const control: ControlledMultipartTransfer = {
            kind: "multipart",
            options: opts,
            interrupted: () => wasInterrupted,
            emitProgress: (loaded, total, percentage) => {
              if (settled) return;
              const pct =
                percentage ?? (total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0);
              Queue.offerUnsafe(queue, { _tag: "Progress", loaded, total, percentage: pct });
            },
            complete: (file) => {
              if (settled) return;
              settled = true;
              Queue.offerUnsafe(queue, { _tag: "Completed", file });
              Queue.endUnsafe(queue);
            },
            fail: (error) => {
              if (settled) return;
              settled = true;
              Queue.failCauseUnsafe(queue, Cause.fail(error));
            },
          };

          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (!settled) {
                wasInterrupted = true;
                settled = true;
              }
            }),
          );

          notifyArrival(control);
        }),
      );
    },

    putPresigned: (opts) => {
      if (mode === "auto") {
        const total = Math.max(1, opts.file.size);
        return Stream.fromIterable<PresignedPutEvent>([
          { _tag: "Progress", loaded: Math.floor(total / 2), total, percentage: 50 },
          { _tag: "Progress", loaded: total, total, percentage: 100 },
          { _tag: "PutCompleted" },
        ]);
      }

      return Stream.callback<PresignedPutEvent, StorageUploadError | UploadAbortedError>((queue) =>
        Effect.gen(function* () {
          let wasInterrupted = false;
          let settled = false;

          const control: ControlledPresignedTransfer = {
            kind: "presigned",
            options: opts,
            interrupted: () => wasInterrupted,
            emitProgress: (loaded, total, percentage) => {
              if (settled) return;
              const pct =
                percentage ?? (total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0);
              Queue.offerUnsafe(queue, { _tag: "Progress", loaded, total, percentage: pct });
            },
            complete: () => {
              if (settled) return;
              settled = true;
              Queue.offerUnsafe(queue, { _tag: "PutCompleted" });
              Queue.endUnsafe(queue);
            },
            fail: (error) => {
              if (settled) return;
              settled = true;
              Queue.failCauseUnsafe(queue, Cause.fail(error));
            },
          };

          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (!settled) {
                wasInterrupted = true;
                settled = true;
              }
            }),
          );

          notifyArrival(control);
        }),
      );
    },
  });

  return {
    layer,
    transfers,
    nextTransfer: () =>
      Effect.suspend(() => {
        const buffered = arrivalBuffer.shift();
        if (buffered !== undefined) {
          return Effect.succeed(buffered);
        }
        const deferred = Deferred.makeUnsafe<ControlledUploadTransfer>();
        nextWaiters.push(deferred);
        return Deferred.await(deferred);
      }),
    waitForTransferCount: (count) =>
      Effect.suspend(() => {
        if (transfers.length >= count) {
          return Effect.void;
        }
        const deferred = Deferred.makeUnsafe<void>();
        waiters.push({ count, deferred });
        return Deferred.await(deferred);
      }),
  };
}
