import * as Component from "@effect/ui/Component";
import * as Story from "@effect/ui/testing/Story";
import { describe, expect, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  DeleteFileCommand,
  DownloadDirectCommand,
  DownloadPresignedCommand,
  EvictUploadFileCommand,
  type FileRecord,
  FilesQueryError,
  type StagedPickedFile,
  UploadFileCommand,
  UploadFileEventSchema,
} from "#features/files/api/files";
import { FilesWorkspaceMessage, FilesWorkspaceNoDeps } from "#features/files/ui/files-workspace";
import { SessionProvider } from "#shared/auth/session-provider";
import { AppRoute } from "#shared/routing/routes";
import { TEST_USER_SESSION } from "#test/fakes/app-layer";

const COMPLETED_FILE: FileRecord = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "user_ada_1",
  originalName: "large-report.pdf",
  mimeType: "application/pdf",
  sizeBytes: 12 * 1024 * 1024,
  checksumSha256: null,
  status: "ready",
  expiresAt: null,
  createdAt: "2026-01-15T10:00:00.000Z",
  updatedAt: "2026-01-15T10:00:00.000Z",
};

const SESSION_VALUE = {
  status: "authenticated" as const,
  session: TEST_USER_SESSION,
  user: TEST_USER_SESSION.user,
  lastTransition: null,
  signingOut: false,
};

const BASE_PROPS = {
  route: AppRoute.Files({ search: {} }),
  canReadAll: false,
};

function makeStagedFile(
  registryKey: string,
  name: string,
  type: string,
  size: number,
): StagedPickedFile {
  return { registryKey, name, type, size };
}

describe("FilesWorkspace state-space invariants (Story.make, Story.explore, Story.check)", () => {
  it.effect(
    "streams UploadFileCommand via next/end, guards Retry with incrementing attempt, resumes Step 3 directly on completing failure, discards stale events, and evicts UploadFileRegistry on Dismiss",
    () =>
      Effect.gen(function* () {
        const story = yield* Story.make(FilesWorkspaceNoDeps, BASE_PROPS);
        story
          .shared(SessionProvider, SESSION_VALUE)
          .loaded("files", { data: [], meta: { nextCursor: null, hasMore: false } });

        // Subscription registers unmount UploadFileRegistry cleanup
        expect(
          story.subscriptions.some((key) => key.startsWith("files/upload-registry-cleanup")),
        ).toBe(true);

        // Pick a 12 MiB PDF -> auto resolves to "presigned"
        const bigPdf = makeStagedFile(
          "staged-big-pdf",
          "large-report.pdf",
          "application/pdf",
          12 * 1024 * 1024,
        );
        story.send(FilesWorkspaceMessage.PickedFiles({ files: [bigPdf] }));

        const initialItem = story.model.uploadQueue[0];
        expect(initialItem?.uploadId).toBe("upload-1");
        expect(initialItem?.attempt).toBe(1);
        expect(initialItem?.resolvedStrategy).toBe("presigned");
        expect(initialItem?.status).toBe("queued");
        expect(story.pending.at(-1)?.command.args).toEqual({
          uploadId: "upload-1",
          attempt: 1,
          name: "large-report.pdf",
          mimeType: "application/pdf",
          sizeBytes: 12 * 1024 * 1024,
          resolvedStrategy: "presigned",
          registryKey: "staged-big-pdf",
        });

        // Stream Step 1 -> Step 2 -> Step 3 failure through the pending stream Command
        story
          .next(
            UploadFileCommand,
            UploadFileEventSchema.Started({
              uploadId: "upload-1",
              attempt: 1,
              stage: "presigning",
            }),
          )
          .next(
            UploadFileCommand,
            UploadFileEventSchema.Presigned({
              uploadId: "upload-1",
              attempt: 1,
              fileId: "pending-id-1",
              mimeType: "application/pdf",
            }),
          )
          .next(
            UploadFileCommand,
            UploadFileEventSchema.Progressed({
              uploadId: "upload-1",
              attempt: 1,
              loadedBytes: 6 * 1024 * 1024,
              totalBytes: 12 * 1024 * 1024,
              percentage: 50,
            }),
          )
          .next(
            UploadFileCommand,
            UploadFileEventSchema.StageChanged({
              uploadId: "upload-1",
              attempt: 1,
              stage: "completing",
            }),
          )
          .next(
            UploadFileCommand,
            UploadFileEventSchema.Failed({
              uploadId: "upload-1",
              attempt: 1,
              stage: "completing",
              message: "Temporary finalize timeout",
              canRetry: true,
              pendingFileId: Option.some("pending-id-1"),
            }),
          )
          .end(UploadFileCommand);

        expect(story.model.uploadQueue[0]?.status).toBe("failed");
        expect(story.model.uploadQueue[0]?.stage).toBe("completing");
        expect(
          Option.getOrUndefined(story.model.uploadQueue[0]?.pendingFileId ?? Option.none()),
        ).toBe("pending-id-1");

        // Retry increments attempt to 2 and issues UploadFileCommand with resumeStage="completing" and NO file arg
        story.send(FilesWorkspaceMessage.ClickedRetryUpload({ uploadId: "upload-1" }));
        const retriedItem = story.model.uploadQueue[0];
        expect(retriedItem?.attempt).toBe(2);
        expect(retriedItem?.stage).toBe("completing");
        expect(retriedItem?.progress).toBe(100);

        const retryCmd = story.pending.at(-1)?.command;
        expect(retryCmd?.name).toBe("files/UploadFile");
        expect(retryCmd?.args).toEqual({
          uploadId: "upload-1",
          attempt: 2,
          name: "large-report.pdf",
          mimeType: "application/pdf",
          sizeBytes: 12 * 1024 * 1024,
          resolvedStrategy: "presigned",
          resumeStage: "completing",
          pendingFileId: "pending-id-1",
        });

        // Late event from superseded attempt 1 MUST be discarded!
        story.send(
          FilesWorkspaceMessage.ReceivedUploadEvent({
            event: UploadFileEventSchema.Failed({
              uploadId: "upload-1",
              attempt: 1,
              stage: "uploading",
              message: "Stale attempt 1 failure",
              canRetry: false,
              pendingFileId: Option.none(),
            }),
          }),
        );
        expect(story.model.uploadQueue[0]?.status).toBe("queued");
        expect(Option.isNone(story.model.uploadQueue[0]?.error ?? Option.none())).toBe(true);

        // Complete attempt 2 via stream next + end
        story
          .next(
            UploadFileCommand,
            UploadFileEventSchema.Completed({
              uploadId: "upload-1",
              attempt: 2,
              file: COMPLETED_FILE,
            }),
          )
          .end(UploadFileCommand);

        expect(story.model.uploadQueue[0]?.status).toBe("completed");
        expect(story.model.uploadQueue[0]?.progress).toBe(100);
        expect(story.model.uploadQueue[0]?.canRetry).toBe(false);

        // Dismiss removes item and issues EvictUploadFileCommand
        story
          .send(FilesWorkspaceMessage.ClickedDismissUpload({ uploadId: "upload-1" }))
          .expectExact(EvictUploadFileCommand.make({ uploadId: "upload-1" }))
          .resolve(EvictUploadFileCommand, Component.noop);

        expect(story.model.uploadQueue).toHaveLength(0);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "interrupts grouped UploadFileCommand on Cancel and ignores subsequent late events",
    () =>
      Effect.gen(function* () {
        const story = yield* Story.make(FilesWorkspaceNoDeps, BASE_PROPS);
        story
          .shared(SessionProvider, SESSION_VALUE)
          .loaded("files", { data: [], meta: { nextCursor: null, hasMore: false } });

        const smallTxt = makeStagedFile("staged-notes-txt", "notes.txt", "text/plain", 512);
        story.send(FilesWorkspaceMessage.PickedFiles({ files: [smallTxt] }));
        story.next(
          UploadFileCommand,
          UploadFileEventSchema.Progressed({
            uploadId: "upload-1",
            attempt: 1,
            loadedBytes: 256,
            totalBytes: 512,
            percentage: 50,
          }),
        );

        // Cancel interrupts UploadFileCommand for group upload-1
        story.send(FilesWorkspaceMessage.ClickedCancelUpload({ uploadId: "upload-1" }));
        expect(story.interrupted.some((entry) => entry.name === "files/UploadFile")).toBe(true);
        expect(story.model.uploadQueue[0]?.status).toBe("canceled");

        // Late Completed event for attempt 1 after cancel MUST NOT revive item
        story.send(
          FilesWorkspaceMessage.ReceivedUploadEvent({
            event: UploadFileEventSchema.Completed({
              uploadId: "upload-1",
              attempt: 1,
              file: COMPLETED_FILE,
            }),
          }),
        );
        expect(story.model.uploadQueue[0]?.status).toBe("canceled");

        // Dismiss evicts UploadFileRegistry
        story
          .send(FilesWorkspaceMessage.ClickedDismissUpload({ uploadId: "upload-1" }))
          .expectExact(EvictUploadFileCommand.make({ uploadId: "upload-1" }))
          .resolve(EvictUploadFileCommand, Component.noop);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "evicts staged registryKey via EvictUploadFileCommand when a staged file fails client validation",
    () =>
      Effect.gen(function* () {
        const story = yield* Story.make(FilesWorkspaceNoDeps, BASE_PROPS);
        story
          .shared(SessionProvider, SESSION_VALUE)
          .loaded("files", { data: [], meta: { nextCursor: null, hasMore: false } });

        const emptyTxt = makeStagedFile("staged-empty-1", "empty.txt", "text/plain", 0);
        story
          .send(FilesWorkspaceMessage.PickedFiles({ files: [emptyTxt] }))
          .expectExact(EvictUploadFileCommand.make({ uploadId: "staged-empty-1" }))
          .resolve(EvictUploadFileCommand, Component.noop);

        expect(story.model.uploadQueue[0]?.status).toBe("failed");
        expect(story.model.uploadQueue[0]?.canRetry).toBe(false);
        expect(Option.isSome(story.model.validationAlert)).toBe(true);
      }).pipe(Effect.scoped),
  );

  it("exhaustively explores download concurrency guards and AlertDialog deletion confirmation via Story.explore", () => {
    const explored = Story.explore(FilesWorkspaceNoDeps, BASE_PROPS, {
      depth: 6,
      states: 5_000,
      messages: [
        FilesWorkspaceMessage.ClickedDownloadDirect({ file: COMPLETED_FILE }),
        FilesWorkspaceMessage.ClickedDownloadPresigned({ file: COMPLETED_FILE }),
        FilesWorkspaceMessage.RequestedDeleteFile({ file: COMPLETED_FILE }),
        FilesWorkspaceMessage.ClosedDeleteDialog(),
        FilesWorkspaceMessage.ConfirmedDeleteFile(),
      ],
      commands: [
        [
          DownloadDirectCommand,
          {
            success: [undefined],
            error: [
              new FilesQueryError({
                code: "NOT_FOUND",
                message: "File missing",
                status: 404,
              }),
            ],
          },
        ],
        [
          DownloadPresignedCommand,
          {
            success: [undefined],
            error: [
              new FilesQueryError({
                code: "NOT_FOUND",
                message: "File missing",
                status: 404,
              }),
            ],
          },
        ],
        [
          DeleteFileCommand,
          {
            success: [undefined],
            error: [
              new FilesQueryError({
                code: "FORBIDDEN",
                message: "Forbidden",
                status: 403,
              }),
            ],
          },
        ],
      ],
      transition: ({ before, message, after }) => {
        // Confirming delete always closes the AlertDialog immediately
        if (message._tag === "ConfirmedDeleteFile") {
          expect(Option.isNone(after.confirmDeleteFile)).toBe(true);
        }
        // Clicking download while already downloading or deleting is a strict no-op
        if (
          (message._tag === "ClickedDownloadDirect" ||
            message._tag === "ClickedDownloadPresigned") &&
          (message.file.id in before.downloadingById ||
            before.deletingIds.includes(message.file.id))
        ) {
          expect(after).toEqual(before);
        }
      },
      invariant: (story) => {
        const pendingDirect = story.pending.filter(
          (p) => p.command.name === "files/DownloadDirect",
        );
        const pendingPresigned = story.pending.filter(
          (p) => p.command.name === "files/DownloadPresigned",
        );
        const pendingDeletes = story.pending.filter((p) => p.command.name === "files/DeleteFile");

        // Never more than one active download per file
        expect(pendingDirect.length + pendingPresigned.length).toBeLessThanOrEqual(1);
        expect(Object.keys(story.model.downloadingById).length).toBe(
          pendingDirect.length + pendingPresigned.length,
        );

        // Never more than one concurrent delete for the same file
        expect(pendingDeletes.length).toBeLessThanOrEqual(1);
        expect(story.model.deletingIds.length).toBe(pendingDeletes.length);
      },
    });

    expect(explored.states).toBeGreaterThan(20);
  });

  it.effect(
    "verifies randomized interleavings of upload picks, progress, cancel, attempt-guarded retry, and dismiss via Story.check",
    () => {
      const sampleFile = makeStagedFile("staged-report-pdf", "report.pdf", "application/pdf", 2048);
      return Story.check(FilesWorkspaceNoDeps, BASE_PROPS, {
        runs: 60,
        messages: Arbitrary.schema(
          Schema.Literals([
            "pick",
            "progress1_25",
            "progress1_80",
            "fail1",
            "complete1",
            "cancel",
            "retry",
            "progress2_60",
            "complete2",
            "dismiss",
            "clearFinished",
          ]),
        ).pipe(
          Arbitrary.map((tag) => {
            switch (tag) {
              case "pick":
                return FilesWorkspaceMessage.PickedFiles({ files: [sampleFile] });
              case "progress1_25":
                return FilesWorkspaceMessage.ReceivedUploadEvent({
                  event: UploadFileEventSchema.Progressed({
                    uploadId: "upload-1",
                    attempt: 1,
                    loadedBytes: 512,
                    totalBytes: 2048,
                    percentage: 25,
                  }),
                });
              case "progress1_80":
                return FilesWorkspaceMessage.ReceivedUploadEvent({
                  event: UploadFileEventSchema.Progressed({
                    uploadId: "upload-1",
                    attempt: 1,
                    loadedBytes: 1638,
                    totalBytes: 2048,
                    percentage: 80,
                  }),
                });
              case "fail1":
                return FilesWorkspaceMessage.ReceivedUploadEvent({
                  event: UploadFileEventSchema.Failed({
                    uploadId: "upload-1",
                    attempt: 1,
                    stage: "uploading",
                    message: "Transient error",
                    canRetry: true,
                    pendingFileId: Option.none(),
                  }),
                });
              case "complete1":
                return FilesWorkspaceMessage.ReceivedUploadEvent({
                  event: UploadFileEventSchema.Completed({
                    uploadId: "upload-1",
                    attempt: 1,
                    file: COMPLETED_FILE,
                  }),
                });
              case "cancel":
                return FilesWorkspaceMessage.ClickedCancelUpload({ uploadId: "upload-1" });
              case "retry":
                return FilesWorkspaceMessage.ClickedRetryUpload({ uploadId: "upload-1" });
              case "progress2_60":
                return FilesWorkspaceMessage.ReceivedUploadEvent({
                  event: UploadFileEventSchema.Progressed({
                    uploadId: "upload-1",
                    attempt: 2,
                    loadedBytes: 1228,
                    totalBytes: 2048,
                    percentage: 60,
                  }),
                });
              case "complete2":
                return FilesWorkspaceMessage.ReceivedUploadEvent({
                  event: UploadFileEventSchema.Completed({
                    uploadId: "upload-1",
                    attempt: 2,
                    file: COMPLETED_FILE,
                  }),
                });
              case "clearFinished":
                return FilesWorkspaceMessage.ClickedClearFinishedUploads();
              default:
                return FilesWorkspaceMessage.ClickedDismissUpload({ uploadId: "upload-1" });
            }
          }),
        ),
        commands: [
          [
            UploadFileCommand,
            {
              success: Arbitrary.Constant(
                UploadFileEventSchema.Completed({
                  uploadId: "upload-1",
                  attempt: 2,
                  file: COMPLETED_FILE,
                }),
              ),
            },
          ],
          [EvictUploadFileCommand, { success: Arbitrary.Constant(Component.noop) }],
        ],
        transition: ({ before, message, after }) => {
          const beforeItem = before.uploadQueue.find((i) => i.uploadId === "upload-1");
          const afterItem = after.uploadQueue.find((i) => i.uploadId === "upload-1");

          if (beforeItem !== undefined && afterItem !== undefined) {
            expect(afterItem.attempt).toBeGreaterThanOrEqual(beforeItem.attempt);
            if (afterItem.attempt === beforeItem.attempt) {
              expect(afterItem.progress).toBeGreaterThanOrEqual(beforeItem.progress);
            }
          }

          if (
            message._tag === "ReceivedUploadEvent" &&
            beforeItem !== undefined &&
            message.event.attempt !== beforeItem.attempt
          ) {
            expect(after.uploadQueue).toEqual(before.uploadQueue);
          }

          if (
            message._tag === "ClickedDismissUpload" &&
            beforeItem !== undefined &&
            (beforeItem.status === "queued" || beforeItem.status === "uploading")
          ) {
            expect(afterItem).toEqual(beforeItem);
          }
        },
        invariant: (story) => {
          for (const item of story.model.uploadQueue) {
            expect(item.progress).toBeGreaterThanOrEqual(0);
            expect(item.progress).toBeLessThanOrEqual(100);
            expect(item.attempt).toBeGreaterThanOrEqual(1);
            if (item.status === "completed") {
              expect(item.progress).toBe(100);
              expect(item.canRetry).toBe(false);
              expect(Option.isSome(item.uploadedFile)).toBe(true);
              expect(Option.isNone(item.error)).toBe(true);
              expect(Option.isNone(item.pendingFileId)).toBe(true);
            }
          }
        },
      });
    },
  );
});
