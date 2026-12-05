import * as Command from "@effect/ui/Command";
import * as Html from "@effect/ui/html/Html";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as TestFiles from "@effect/ui/html/testing/TestFiles";
import * as TestHost from "@effect/ui/testing/TestHost";
import * as UiSchema from "@effect/ui/UiSchema";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import {
  DeleteFileCommand,
  DownloadDirectCommand,
  DownloadPresignedCommand,
  type FileRecord,
  FilesLayer,
  FilesListQuery,
  type StagedPickedFile,
  StagePickedFilesCommand,
  UploadFileCommand,
  UploadFileEventSchema,
} from "#features/files/api/files";
import { ApiClient } from "#shared/api/client";
import { InternalServerError } from "#shared/api/errors";
import { ApiHttpClient } from "#shared/api/http-client";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { UploadFileRegistry } from "#shared/api/upload-file-registry";
import { ClientConfig } from "#shared/config/client";
import { AppToastProvider, Toaster } from "#shared/ui/toast";
import { makeTestBrowserDownload } from "#test/fakes/browser-download";
import { binaryResponse, emptyResponse, jsonResponse, makeTestHttpClient } from "#test/fakes/http";
import { makeTestUploadTransport } from "#test/fakes/upload";

const FILE_READY: FileRecord = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "user_ada_1",
  originalName: "quarterly.pdf",
  mimeType: "application/pdf",
  sizeBytes: 4096,
  checksumSha256: null,
  status: "ready",
  expiresAt: null,
  createdAt: "2026-01-15T10:00:00.000Z",
  updatedAt: "2026-01-15T10:00:00.000Z",
};

const FILE_PENDING: FileRecord = {
  ...FILE_READY,
  id: "22222222-2222-4222-8222-222222222222",
  originalName: "archive.pdf",
  status: "pending",
};

const HarnessMessage = UiSchema.TaggedEnum({
  StartUpload: {
    uploadId: Schema.String,
    attempt: Schema.Number,
    name: Schema.String,
    mimeType: Schema.String,
    sizeBytes: Schema.Number,
    resolvedStrategy: Schema.Literals(["direct", "presigned"]),
    resumeStage: Schema.optional(Schema.Literals(["completing"])),
    pendingFileId: Schema.optional(Schema.String),
    registryKey: Schema.optional(Schema.String),
    file: Schema.optional(Schema.instanceOf(File)),
  },
  StageFiles: {
    files: Schema.Array(Schema.instanceOf(File)),
  },
  StagedFiles: {
    files: Schema.Array(
      Schema.Struct({
        registryKey: Schema.String,
        name: Schema.String,
        size: Schema.Number,
        type: Schema.String,
      }),
    ),
  },
  UploadEvent: { event: UploadFileEventSchema },
  RunDirectDownload: {
    fileId: Schema.String,
    originalName: Schema.String,
    mimeType: Schema.String,
  },
  RunPresignedDownload: {
    fileId: Schema.String,
    originalName: Schema.String,
  },
  RunDelete: {
    fileId: Schema.String,
    originalName: Schema.String,
  },
  DoneAction: { tag: Schema.String },
});

const FilesApiHarness = Html.component({
  name: "FilesApiHarness",
  model: Schema.Struct({
    events: Schema.Array(UploadFileEventSchema),
    doneActions: Schema.Array(Schema.String),
    staged: Schema.Array(
      Schema.Struct({
        registryKey: Schema.String,
        name: Schema.String,
        size: Schema.Number,
        type: Schema.String,
      }),
    ),
  }),
  message: HarnessMessage,
  queries: {
    list: {
      query: FilesListQuery,
      args: () => ({}),
    },
  },
}).make({
  init: () => ({ events: [], doneActions: [], staged: [] }),
  update: {
    StageFiles: ($, { files }) =>
      $.run(
        StagePickedFilesCommand.make({ files }).pipe(
          Command.map((staged: ReadonlyArray<StagedPickedFile>) =>
            HarnessMessage.StagedFiles({ files: staged }),
          ),
        ),
      ),
    StagedFiles: ($, { files }) => $.evolve({ staged: files }),
    StartUpload: ($, args) =>
      $.run(
        UploadFileCommand.make({
          uploadId: args.uploadId,
          attempt: args.attempt,
          name: args.name,
          mimeType: args.mimeType,
          sizeBytes: args.sizeBytes,
          resolvedStrategy: args.resolvedStrategy,
          ...(args.resumeStage !== undefined ? { resumeStage: args.resumeStage } : {}),
          ...(args.pendingFileId !== undefined ? { pendingFileId: args.pendingFileId } : {}),
          ...(args.registryKey !== undefined ? { registryKey: args.registryKey } : {}),
          ...(args.file !== undefined ? { file: args.file } : {}),
        }).pipe(Command.map((event) => HarnessMessage.UploadEvent({ event }))),
      ),
    UploadEvent: ($, { event }) => $.evolve({ events: (prev) => [...prev, event] }),
    RunDirectDownload: ($, args) =>
      $.run(
        DownloadDirectCommand.make(args).pipe(
          Command.match({
            onSuccess: () => HarnessMessage.DoneAction({ tag: "direct-ok" }),
            onFailure: () => HarnessMessage.DoneAction({ tag: "direct-err" }),
          }),
        ),
      ),
    RunPresignedDownload: ($, args) =>
      $.run(
        DownloadPresignedCommand.make(args).pipe(
          Command.match({
            onSuccess: () => HarnessMessage.DoneAction({ tag: "presigned-ok" }),
            onFailure: () => HarnessMessage.DoneAction({ tag: "presigned-err" }),
          }),
        ),
      ),
    RunDelete: ($, args) =>
      $.run(
        DeleteFileCommand.make(args).pipe(
          Command.match({
            onSuccess: () => HarnessMessage.DoneAction({ tag: "deleted" }),
            onFailure: () => HarnessMessage.DoneAction({ tag: "delete-err" }),
          }),
        ),
      ),
    DoneAction: ($, { tag }) => $.evolve({ doneActions: (prev) => [...prev, tag] }),
  },
  view: (h, model) =>
    AppToastProvider(h, {
      children: h.div.attr("data-testid", "harness").children(String(model.events.length)),
    }),
});

describe("files/api/files Commands & Queries (ADR-0009)", () => {
  it.effect(
    "enforces Semaphore(3) concurrency cap, evicts UploadFileRegistry on Completed, and invalidates FilesListQuery strictly on Completed",
    () => {
      let listFetches = 0;
      const testHttp = makeTestHttpClient({
        "GET /api/v1/files": () => {
          listFetches += 1;
          return jsonResponse({ data: [FILE_READY], meta: { nextCursor: null, hasMore: false } });
        },
      });
      const uploadFake = makeTestUploadTransport({ mode: "manual" });
      const downloadFake = makeTestBrowserDownload();
      const configLayer = ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie);
      const apiHttpLayer = ApiHttpClient.layerClient.pipe(
        Layer.provide(testHttp.httpClientLayer),
        Layer.provide(configLayer),
      );
      const apiClientLayer = ApiClient.layer.pipe(
        Layer.provide(apiHttpLayer),
        Layer.provide(UnauthorizedHandler.layerNoop),
      );
      const baseServices = Layer.mergeAll(
        configLayer,
        apiHttpLayer,
        apiClientLayer,
        UnauthorizedHandler.layerNoop,
        uploadFake.layer,
        UploadFileRegistry.layer,
        downloadFake.layer,
        Toaster.layer,
      );
      const fullLayer = FilesLayer.pipe(
        Layer.provideMerge(baseServices),
        Layer.provideMerge(TestFiles.layer),
        Layer.provideMerge(TestHost.layer()),
      );

      return Effect.gen(function* () {
        const root = yield* TestHost.mount(FilesApiHarness, {});
        yield* TestHost.settle;
        expect(listFetches).toBe(1);

        // Start 4 concurrent direct uploads -> Semaphore(3) caps active transfers at 3
        for (let i = 1; i <= 4; i += 1) {
          const f = new File([`content-${i}`], `doc-${i}.txt`, { type: "text/plain" });
          root.send(
            HarnessMessage.StartUpload({
              uploadId: `up-${i}`,
              attempt: 1,
              name: f.name,
              mimeType: "text/plain",
              sizeBytes: f.size,
              resolvedStrategy: "direct",
              file: f,
            }),
          );
        }
        yield* TestHost.settle;
        expect(uploadFake.transfers).toHaveLength(3);

        // Fail transfer #1 -> must NOT invalidate FilesListQuery and MUST retain file in registry for Retry
        const t1 = uploadFake.transfers[0];
        if (t1?.kind !== "multipart") throw new Error("Expected multipart transfer 1");
        t1.fail(
          new InternalServerError({
            status: 500,
            code: "INTERNAL_SERVER_ERROR",
            message: "Transient failure",
            requestId: "req-fail-1",
          }),
        );
        yield* TestHost.settle;
        expect(listFetches).toBe(1); // zero refetch on failure!
        expect(uploadFake.transfers).toHaveLength(4); // 4th upload now acquired the freed permit!

        const reg = yield* UploadFileRegistry;
        expect(Option.isSome(yield* reg.get("up-1"))).toBe(true);

        // Complete transfer #2 -> MUST evict registry entry and invalidate FilesListQuery
        const t2 = uploadFake.transfers[1];
        if (t2?.kind !== "multipart") throw new Error("Expected multipart transfer 2");
        t2.emitProgress(50, 100, 50);
        t2.complete({ ...FILE_READY, id: "33333333-3333-4333-8333-333333333333" });
        yield* TestHost.settle;
        expect(Option.isNone(yield* reg.get("up-2"))).toBe(true);
        expect(listFetches).toBe(2);
      }).pipe(Effect.scoped, Effect.provide(fullLayer));
    },
  );

  it.effect(
    "executes 3-step presigned upload, resumes Step 3 on completing failure, and falls back to Step 1 on 409 UPLOAD_EXPIRED",
    () => {
      let presignCalls = 0;
      let completeCalls = 0;
      const testHttp = makeTestHttpClient({
        "GET /api/v1/files": () =>
          jsonResponse({ data: [], meta: { nextCursor: null, hasMore: false } }),
        "POST /api/v1/files/presign": () => {
          presignCalls += 1;
          return jsonResponse(
            {
              file: { ...FILE_PENDING, id: `22222222-2222-4222-8222-00000000000${presignCalls}` },
              uploadUrl: `https://r2.test/put-${presignCalls}`,
            },
            { status: 201 },
          );
        },
        "POST /api/v1/files/22222222-2222-4222-8222-000000000001/complete": () => {
          completeCalls += 1;
          if (completeCalls === 1) {
            return jsonResponse(
              {
                error: {
                  code: "INTERNAL_SERVER_ERROR",
                  message: "Temporary complete glitch",
                  requestId: "req-comp-1",
                },
              },
              { status: 500 },
            );
          }
          return jsonResponse(
            {
              error: {
                code: "UPLOAD_EXPIRED",
                message: "Presigned upload expired",
                requestId: "req-comp-2",
              },
            },
            { status: 409 },
          );
        },
        "POST /api/v1/files/22222222-2222-4222-8222-000000000002/complete": () => {
          completeCalls += 1;
          return jsonResponse({ ...FILE_READY, id: "22222222-2222-4222-8222-000000000002" });
        },
      });
      const uploadFake = makeTestUploadTransport({ mode: "manual" });
      const downloadFake = makeTestBrowserDownload();
      const configLayer = ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie);
      const apiHttpLayer = ApiHttpClient.layerClient.pipe(
        Layer.provide(testHttp.httpClientLayer),
        Layer.provide(configLayer),
      );
      const apiClientLayer = ApiClient.layer.pipe(
        Layer.provide(apiHttpLayer),
        Layer.provide(UnauthorizedHandler.layerNoop),
      );
      const baseServices = Layer.mergeAll(
        configLayer,
        apiHttpLayer,
        apiClientLayer,
        UnauthorizedHandler.layerNoop,
        uploadFake.layer,
        UploadFileRegistry.layer,
        downloadFake.layer,
        Toaster.layer,
      );
      const fullLayer = FilesLayer.pipe(
        Layer.provideMerge(baseServices),
        Layer.provideMerge(TestFiles.layer),
        Layer.provideMerge(TestHost.layer()),
      );

      return Effect.gen(function* () {
        const root = yield* TestHost.mount(FilesApiHarness, {});
        yield* TestHost.settle;

        const file = new File(["big-pdf-bytes"], "archive.pdf", { type: "application/pdf" });
        root.send(
          HarnessMessage.StartUpload({
            uploadId: "up-presign-1",
            attempt: 1,
            name: file.name,
            mimeType: "application/pdf",
            sizeBytes: file.size,
            resolvedStrategy: "presigned",
            file,
          }),
        );
        yield* TestHost.settle;
        expect(presignCalls).toBe(1);
        expect(uploadFake.transfers).toHaveLength(1);
        const put1 = uploadFake.transfers[0];
        if (put1?.kind !== "presigned") throw new Error("Expected presigned PUT");
        expect(put1.options.contentType).toBe("application/pdf");
        expect(put1.options.uploadUrl).toBe("https://r2.test/put-1");

        // Complete PUT -> Step 3 fails with 500
        put1.complete();
        yield* TestHost.settle;
        expect(completeCalls).toBe(1);

        // Retry with resumeStage="completing" -> Step 3 returns 409 UPLOAD_EXPIRED -> transparently falls back to Step 1!
        root.send(
          HarnessMessage.StartUpload({
            uploadId: "up-presign-1",
            attempt: 2,
            name: file.name,
            mimeType: "application/pdf",
            sizeBytes: file.size,
            resolvedStrategy: "presigned",
            resumeStage: "completing",
            pendingFileId: "22222222-2222-4222-8222-000000000001",
          }),
        );
        yield* TestHost.settle;
        expect(completeCalls).toBe(2);
        expect(presignCalls).toBe(2);
        expect(uploadFake.transfers).toHaveLength(2);

        const put2 = uploadFake.transfers[1];
        if (put2?.kind !== "presigned") throw new Error("Expected fallback presigned PUT");
        put2.complete();
        yield* TestHost.settle;
        expect(completeCalls).toBe(3);

        const lastEvent = root.model()?.events.at(-1);
        expect(lastEvent?._tag).toBe("Completed");
      }).pipe(Effect.scoped, Effect.provide(fullLayer));
    },
  );

  it.effect(
    "retries direct download on 409 FILE_PENDING up to 3 attempts on TestClock -> HtmlFiles.download, and routes presigned download to BrowserDownload",
    () => {
      let downloadAttempts = 0;
      const testHttp = makeTestHttpClient({
        "GET /api/v1/files": () =>
          jsonResponse({ data: [FILE_READY], meta: { nextCursor: null, hasMore: false } }),
        "GET /api/v1/files/11111111-1111-4111-8111-111111111111/download": () => {
          downloadAttempts += 1;
          if (downloadAttempts < 3) {
            return jsonResponse(
              {
                error: {
                  code: "FILE_PENDING",
                  message: "File is still finalizing",
                  requestId: `req-pending-${downloadAttempts}`,
                },
              },
              { status: 409 },
            );
          }
          return binaryResponse(new TextEncoder().encode("PDF-CONTENT"), {
            headers: { "content-type": "application/pdf" },
          });
        },
        "GET /api/v1/files/11111111-1111-4111-8111-111111111111/url": () =>
          jsonResponse({
            url: "https://storage.test/download/quarterly.pdf?sig=ok",
            expiresInSeconds: 300,
          }),
        "DELETE /api/v1/files/11111111-1111-4111-8111-111111111111": () => emptyResponse(204),
      });
      const uploadFake = makeTestUploadTransport({ mode: "auto" });
      const downloadFake = makeTestBrowserDownload();
      const configLayer = ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie);
      const apiHttpLayer = ApiHttpClient.layerClient.pipe(
        Layer.provide(testHttp.httpClientLayer),
        Layer.provide(configLayer),
      );
      const apiClientLayer = ApiClient.layer.pipe(
        Layer.provide(apiHttpLayer),
        Layer.provide(UnauthorizedHandler.layerNoop),
      );
      const baseServices = Layer.mergeAll(
        configLayer,
        apiHttpLayer,
        apiClientLayer,
        UnauthorizedHandler.layerNoop,
        uploadFake.layer,
        UploadFileRegistry.layer,
        downloadFake.layer,
        Toaster.layer,
      );
      const fullLayer = FilesLayer.pipe(
        Layer.provideMerge(baseServices),
        Layer.provideMerge(TestFiles.layer),
        Layer.provideMerge(TestHost.layer()),
      );

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(FilesApiHarness, {});

        // Direct download retries 2 times on 409 FILE_PENDING and succeeds on attempt 3
        play.root.send(
          HarnessMessage.RunDirectDownload({
            fileId: FILE_READY.id,
            originalName: FILE_READY.originalName,
            mimeType: FILE_READY.mimeType,
          }),
        );
        yield* TestHost.settle;
        expect(downloadAttempts).toBe(1);

        yield* TestClock.adjust("250 millis");
        yield* TestHost.settle;
        expect(downloadAttempts).toBe(2);

        yield* TestClock.adjust("500 millis");
        yield* TestHost.settle;
        expect(downloadAttempts).toBe(3);

        const downloadedFiles = yield* TestFiles.downloads;
        expect(downloadedFiles).toHaveLength(1);
        expect(downloadedFiles[0]?.name).toBe("quarterly.pdf");
        expect(downloadedFiles[0]?.type).toBe("application/pdf");

        // Presigned download opens signed URL via BrowserDownload
        play.root.send(
          HarnessMessage.RunPresignedDownload({
            fileId: FILE_READY.id,
            originalName: FILE_READY.originalName,
          }),
        );
        yield* TestHost.settle;
        expect(yield* downloadFake.recorded()).toEqual([
          { url: "https://storage.test/download/quarterly.pdf?sig=ok", newTab: true },
        ]);

        // Delete file succeeds
        play.root.send(
          HarnessMessage.RunDelete({
            fileId: FILE_READY.id,
            originalName: FILE_READY.originalName,
          }),
        );
        yield* TestHost.settle;
        expect(play.root.model()?.doneActions).toContain("deleted");
      }).pipe(Effect.scoped, Effect.provide(fullLayer));
    },
  );

  it.effect(
    "StagePickedFilesCommand stores Files under staged-<uuid> keys and UploadFileCommand moves registryKey to uploadId",
    () => {
      const testHttp = makeTestHttpClient({
        "GET /api/v1/files": () =>
          jsonResponse({ data: [], meta: { nextCursor: null, hasMore: false } }),
      });
      const uploadFake = makeTestUploadTransport({ mode: "manual" });
      const downloadFake = makeTestBrowserDownload();
      const configLayer = ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie);
      const apiHttpLayer = ApiHttpClient.layerClient.pipe(
        Layer.provide(testHttp.httpClientLayer),
        Layer.provide(configLayer),
      );
      const apiClientLayer = ApiClient.layer.pipe(
        Layer.provide(apiHttpLayer),
        Layer.provide(UnauthorizedHandler.layerNoop),
      );
      const baseServices = Layer.mergeAll(
        configLayer,
        apiHttpLayer,
        apiClientLayer,
        UnauthorizedHandler.layerNoop,
        uploadFake.layer,
        UploadFileRegistry.layer,
        downloadFake.layer,
        Toaster.layer,
      );
      const fullLayer = FilesLayer.pipe(
        Layer.provideMerge(baseServices),
        Layer.provideMerge(TestFiles.layer),
        Layer.provideMerge(TestHost.layer()),
      );

      return Effect.gen(function* () {
        const root = yield* TestHost.mount(FilesApiHarness, {});
        yield* TestHost.settle;

        const file = new File(["staged-bytes"], "staged.txt", { type: "text/plain" });
        root.send(HarnessMessage.StageFiles({ files: [file] }));
        yield* TestHost.settle;

        const staged = root.model()?.staged[0];
        expect(staged?.registryKey.startsWith("staged-")).toBe(true);
        expect(staged?.name).toBe("staged.txt");
        if (!staged) throw new Error("Expected staged file metadata");

        const reg = yield* UploadFileRegistry;
        expect(Option.isSome(yield* reg.get(staged.registryKey))).toBe(true);

        root.send(
          HarnessMessage.StartUpload({
            uploadId: "up-from-stage",
            attempt: 1,
            name: staged.name,
            mimeType: "text/plain",
            sizeBytes: staged.size,
            resolvedStrategy: "direct",
            registryKey: staged.registryKey,
          }),
        );
        yield* TestHost.settle;

        // Staged key was moved to uploadId and deleted
        expect(Option.isNone(yield* reg.get(staged.registryKey))).toBe(true);
        expect(Option.isSome(yield* reg.get("up-from-stage"))).toBe(true);
        expect(uploadFake.transfers).toHaveLength(1);
      }).pipe(Effect.scoped, Effect.provide(fullLayer));
    },
  );
});
