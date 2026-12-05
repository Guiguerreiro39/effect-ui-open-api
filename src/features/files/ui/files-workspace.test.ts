import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as TestFiles from "@effect/ui/html/testing/TestFiles";
import * as Router from "@effect/ui/Router";
import * as Locator from "@effect/ui/testing/Locator";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";
import { App } from "#app/app";
import type { FileRecord } from "#features/files/api/files";
import {
  FilesWorkspaceCases,
  SAMPLE_ADMIN_FILE,
  SAMPLE_PENDING_FILE,
  SAMPLE_USER_FILE,
} from "#features/files/ui/files.cases";
import { InternalServerError, parseStorageUploadError } from "#shared/api/errors";
import { UploadFileRegistry } from "#shared/api/upload-file-registry";
import { AppRoute } from "#shared/routing/routes";
import { makeAppTestLayer, makeCaseHostLayer } from "#test/fakes/app-layer";
import { makeTestBrowserDownload } from "#test/fakes/browser-download";
import {
  binaryResponse,
  emptyResponse,
  jsonResponse,
  makeTestHttpClient,
  TestHttpRecorder,
} from "#test/fakes/http";
import { makeTestErrorReporter } from "#test/fakes/observability";
import { makeTestUploadTransport } from "#test/fakes/upload";

function makeSizedFile(name: string, type: string, sizeBytes: number): File {
  const file = new File(["payload"], name, { type });
  Object.defineProperty(file, "size", { value: sizeBytes });
  return file;
}

describe("FilesWorkspace HtmlPlay & Workbench Case flows (Ticket #26)", () => {
  it.effect(
    "reuses all FilesWorkspaceCases (empty, populatedUser, adminAllScope, queryError) via HtmlPlay.fromCase",
    () =>
      Effect.gen(function* () {
        // 1. Empty state
        const emptyPlay = yield* HtmlPlay.fromCase(FilesWorkspaceCases.empty);
        yield* emptyPlay.expect(Locator.testId("files-empty-state")).toExist();
        yield* emptyPlay.expect(Locator.testId("files-scope-all")).toBeAbsent();

        // 2. Populated standard user
        const userPlay = yield* HtmlPlay.fromCase(FilesWorkspaceCases.populatedUser);
        yield* userPlay
          .expect(Locator.testId(`file-row-${SAMPLE_USER_FILE.id}`))
          .toHaveText(/architecture-spec\.pdf/);
        yield* userPlay
          .expect(Locator.testId(`file-row-${SAMPLE_USER_FILE.id}`))
          .toHaveText(/Jan 15, 2026, 10:30 UTC/);

        // 3. Admin all scope with owner badges & next cursor
        const adminPlay = yield* HtmlPlay.fromCase(FilesWorkspaceCases.adminAllScope);
        yield* adminPlay.expect(Locator.testId("files-scope-all")).toExist();
        yield* adminPlay
          .expect(Locator.testId(`owner-badge-${SAMPLE_ADMIN_FILE.id}`))
          .toHaveText("You");
        yield* adminPlay.expect(Locator.testId("files-next-page")).toExist();

        // 4. Query error alert + Retry button
        const errPlay = yield* HtmlPlay.fromCase(FilesWorkspaceCases.queryError);
        yield* errPlay
          .expect(Locator.testId("files-query-error"))
          .toHaveText(/Object storage metadata index temporarily unavailable/);
      }).pipe(Effect.scoped, Effect.provide(makeCaseHostLayer())),
  );

  it.effect(
    "handles mixed batch upload (valid direct + valid presigned + 0-byte rejected), live progress, cancellation, retry, dismiss, and unmount registry eviction",
    () => {
      const filesStore: Array<FileRecord> = [SAMPLE_USER_FILE];
      const uploadFake = makeTestUploadTransport({ mode: "manual" });

      const layer = makeAppTestLayer({
        url: "/files",
        auth: "user",
        uploadTransport: uploadFake,
        httpRoutes: {
          "GET /api/v1/files": () =>
            jsonResponse({ data: [...filesStore], meta: { nextCursor: null, hasMore: false } }),
          "POST /api/v1/files/presign": () =>
            jsonResponse(
              {
                file: {
                  ...SAMPLE_PENDING_FILE,
                  id: "44444444-4444-4444-8444-444444444444",
                  userId: "user_ada_1",
                  originalName: "big-diagram.png",
                  mimeType: "image/png",
                  sizeBytes: 12 * 1024 * 1024,
                },
                uploadUrl: "https://r2.test/signed-put-big",
              },
              { status: 201 },
            ),
          "POST /api/v1/files/44444444-4444-4444-8444-444444444444/complete": () => {
            const completed: FileRecord = {
              ...SAMPLE_PENDING_FILE,
              id: "44444444-4444-4444-8444-444444444444",
              userId: "user_ada_1",
              originalName: "big-diagram.png",
              mimeType: "image/png",
              sizeBytes: 12 * 1024 * 1024,
              status: "ready",
            };
            filesStore.unshift(completed);
            return jsonResponse(completed);
          },
        },
      });

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // Open file picker via FileDrop trigger button
        yield* play.click(HtmlLocator.role("button", { name: "Choose Files" }));

        const validSmall = new File(["hello"], "notes.txt", { type: "text/plain" });
        const validLarge = makeSizedFile("big-diagram.png", "image/png", 12 * 1024 * 1024);
        const zeroByte = makeSizedFile("empty.txt", "text/plain", 0);

        yield* TestFiles.choose([validSmall, validLarge, zeroByte]);
        yield* TestHost.settle;

        // Accessible role="alert" summary appears for the 0-byte file while valid files upload immediately
        yield* play
          .expect(Locator.testId("files-validation-alert"))
          .toHaveText(/1 file was rejected.*2 valid files are uploading now/);
        yield* play
          .expect(Locator.testId("upload-item-upload-3"))
          .toHaveAttribute("data-upload-status", "failed");

        // Both valid transfers started concurrently (1 multipart + 1 presigned PUT)
        expect(uploadFake.transfers).toHaveLength(2);
        const directTransfer = uploadFake.transfers.find((t) => t.kind === "multipart");
        const presignedTransfer = uploadFake.transfers.find((t) => t.kind === "presigned");
        if (!directTransfer || !presignedTransfer) {
          throw new Error("Expected both direct and presigned transfers");
        }
        expect(presignedTransfer.options.contentType).toBe("image/png");

        // Step progress on direct upload -> 45%, then fail it so we can test Retry
        directTransfer.emitProgress(45, 100, 45);
        yield* TestHost.settle;
        yield* play.expect(Locator.testId("upload-item-upload-1")).toHaveText(/45%/);

        directTransfer.fail(
          new InternalServerError({
            status: 500,
            code: "INTERNAL_SERVER_ERROR",
            message: "Upstream hiccup",
            requestId: "req-up-500",
          }),
        );
        yield* TestHost.settle;
        yield* play.expect(Locator.testId("upload-item-upload-1")).toHaveText(/Upstream hiccup/);

        // Cancel the in-flight presigned upload -> triggers fiber interruption on transfer
        yield* play.click(
          Locator.inside(
            Locator.testId("upload-item-upload-2"),
            HtmlLocator.role("button", { name: "Cancel" }),
          ),
        );
        expect(presignedTransfer.interrupted()).toBe(true);
        yield* play
          .expect(Locator.testId("upload-item-upload-2"))
          .toHaveAttribute("data-upload-status", "canceled");

        // Retry the failed direct upload -> succeeds and refreshes table
        yield* play.click(
          Locator.inside(
            Locator.testId("upload-item-upload-1"),
            HtmlLocator.role("button", { name: "Retry" }),
          ),
        );
        expect(uploadFake.transfers).toHaveLength(3);
        const retryTransfer = uploadFake.transfers[2];
        if (retryTransfer?.kind !== "multipart") {
          throw new Error("Expected retried multipart transfer");
        }
        const uploadedNotes: FileRecord = {
          ...SAMPLE_USER_FILE,
          id: "55555555-5555-4555-8555-555555555555",
          originalName: "notes.txt",
          mimeType: "text/plain",
          sizeBytes: 5,
        };
        filesStore.unshift(uploadedNotes);
        retryTransfer.complete(uploadedNotes);
        yield* TestHost.settle;

        yield* play
          .expect(Locator.testId("upload-item-upload-1"))
          .toHaveAttribute("data-upload-status", "completed");
        yield* play.expect(Locator.testId(`file-row-${uploadedNotes.id}`)).toExist();

        // Registry evicted upload-1 on Completed and staged empty.txt on validation rejection,
        // so only upload-2 (canceled, retryable) remains until unmount.
        const registry = yield* UploadFileRegistry;
        expect(Option.isNone(yield* registry.get("upload-1"))).toBe(true);
        expect(Option.isSome(yield* registry.get("upload-2"))).toBe(true);
        expect(yield* registry.size()).toBe(1);

        // Navigating away from /files unmounts FilesWorkspace and clears UploadFileRegistry!
        yield* Effect.flatMap(Router.Router, (r) => r.push(AppRoute.Home()));
        yield* TestHost.settle;
        expect(yield* registry.size()).toBe(0);
      }).pipe(Effect.scoped, Effect.provide(layer));
    },
  );

  it.effect(
    "supports paired direct download (with 409 FILE_PENDING retry + inline spinner + toast), presigned download, and AlertDialog confirmed delete",
    () => {
      let deleted = false;
      let directAttempts = 0;
      const downloadFake = makeTestBrowserDownload();

      const layer = makeAppTestLayer({
        url: "/files",
        auth: "user",
        browserDownload: downloadFake,
        httpRoutes: {
          "GET /api/v1/files": () =>
            jsonResponse({
              data: deleted ? [] : [SAMPLE_USER_FILE],
              meta: { nextCursor: null, hasMore: false },
            }),
          [`GET /api/v1/files/${SAMPLE_USER_FILE.id}/download`]: () => {
            directAttempts += 1;
            if (directAttempts === 1) {
              return jsonResponse(
                {
                  error: {
                    code: "FILE_PENDING",
                    message: "Still finalizing",
                    requestId: "req-fp-1",
                  },
                },
                { status: 409 },
              );
            }
            return binaryResponse(new TextEncoder().encode("PDF-BYTES"), {
              headers: { "content-type": "application/pdf" },
            });
          },
          [`GET /api/v1/files/${SAMPLE_USER_FILE.id}/url`]: () =>
            jsonResponse({
              url: "https://storage.test/signed-architecture-spec.pdf",
              expiresInSeconds: 120,
            }),
          [`DELETE /api/v1/files/${SAMPLE_USER_FILE.id}`]: () => {
            deleted = true;
            return emptyResponse(204);
          },
        },
      });

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // 1. Direct download: inline spinner while waiting for 409 retry on TestClock
        yield* play.click(Locator.testId(`download-direct-${SAMPLE_USER_FILE.id}`));
        yield* play
          .expect(Locator.testId(`download-direct-${SAMPLE_USER_FILE.id}`))
          .toHaveText(/Downloading…/);

        yield* TestClock.adjust("250 millis");
        yield* TestHost.settle;

        const downloads = yield* TestFiles.downloads;
        expect(downloads).toHaveLength(1);
        expect(downloads[0]?.name).toBe("architecture-spec.pdf");
        yield* play
          .expect(Locator.testId(`download-direct-${SAMPLE_USER_FILE.id}`))
          .toHaveText(/Download$/);

        // 2. Presigned download -> BrowserDownload.openSignedUrl
        yield* play.click(Locator.testId(`download-presigned-${SAMPLE_USER_FILE.id}`));
        expect(yield* downloadFake.recorded()).toEqual([
          { url: "https://storage.test/signed-architecture-spec.pdf", newTab: true },
        ]);

        // 3. Confirmed deletion via AlertDialog naming file.originalName
        yield* play.click(Locator.testId(`delete-file-${SAMPLE_USER_FILE.id}`));
        yield* play.expect(Locator.testId("delete-file-dialog")).toExist();
        yield* play
          .expect(Locator.testId("delete-file-dialog"))
          .toHaveText(/architecture-spec\.pdf/);

        // Cancel first -> does NOT delete
        yield* play.click(
          Locator.inside(
            Locator.testId("delete-file-dialog"),
            HtmlLocator.role("button", { name: "Cancel" }),
          ),
        );
        expect(deleted).toBe(false);

        // Re-open and confirm Delete File -> deletes and refreshes to empty state
        yield* play.click(Locator.testId(`delete-file-${SAMPLE_USER_FILE.id}`));
        yield* play.click(Locator.testId("confirm-delete-file-button"));
        expect(deleted).toBe(true);
        yield* play.expect(Locator.testId("files-empty-state")).toExist();
      }).pipe(Effect.scoped, Effect.provide(layer));
    },
  );

  it.effect(
    "enforces non-admin scope clamping, admin scope/userId drill-down chip, cursor pagination, and INVALID_CURSOR recovery",
    () => {
      // Part A: non-admin visiting ?scope=all&userId=other clamps to scope=own and omits userId
      const nonAdminLayer = makeAppTestLayer({
        url: "/files?scope=all&userId=user_other",
        auth: "user",
        httpRoutes: {
          "GET /api/v1/files": () =>
            jsonResponse({ data: [SAMPLE_USER_FILE], meta: { nextCursor: null, hasMore: false } }),
        },
      });

      const verifyNonAdminClamp = Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play.expect(Locator.testId("files-scope-all")).toBeAbsent();
        yield* play.expect(Locator.testId("files-user-filter-chip")).toBeAbsent();

        const recorder = yield* TestHttpRecorder;
        const filesReq = (yield* recorder.recorded()).find((r) => r.pathname === "/api/v1/files");
        expect(filesReq?.searchParams.get("scope")).toBe("own");
        expect(filesReq?.searchParams.get("userId")).toBeNull();
      }).pipe(Effect.scoped, Effect.provide(nonAdminLayer));

      // Part B: admin scope switching, owner badge click -> userId chip -> dismiss, pagination & INVALID_CURSOR recovery
      const adminHttp = makeTestHttpClient({
        "GET /api/auth/get-session": () =>
          jsonResponse({
            session: {
              id: "sess_admin",
              userId: "user_grace_admin",
              expiresAt: "2026-12-31T23:59:59.000Z",
            },
            user: {
              id: "user_grace_admin",
              name: "Grace Hopper",
              email: "grace@example.com",
              emailVerified: true,
              image: null,
              role: "admin",
            },
          }),
        "GET /api/v1/files": (ctx) => {
          const cursor = ctx.searchParams.get("cursor");
          const userId = ctx.searchParams.get("userId");
          const scope = ctx.searchParams.get("scope");

          if (cursor === "expired-cursor") {
            return jsonResponse(
              {
                error: {
                  code: "INVALID_CURSOR",
                  message: "Cursor expired",
                  requestId: "req-bad-cursor",
                },
              },
              { status: 400 },
            );
          }

          if (cursor === "page-2") {
            return jsonResponse({
              data: [SAMPLE_PENDING_FILE],
              meta: { nextCursor: null, hasMore: false },
            });
          }

          if (userId === SAMPLE_USER_FILE.userId) {
            return jsonResponse({
              data: [SAMPLE_USER_FILE],
              meta: { nextCursor: null, hasMore: false },
            });
          }

          if (scope === "all") {
            return jsonResponse({
              data: [SAMPLE_ADMIN_FILE, SAMPLE_USER_FILE],
              meta: { nextCursor: "page-2", hasMore: true },
            });
          }

          return jsonResponse({
            data: [SAMPLE_ADMIN_FILE],
            meta: { nextCursor: null, hasMore: false },
          });
        },
      });

      const adminLayer = makeAppTestLayer({
        url: "/files?cursor=expired-cursor",
        auth: "admin",
        httpClient: adminHttp,
      });

      const verifyAdminFlows = Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // INVALID_CURSOR automatically recovered by patching cursor=undefined -> shows page 1
        yield* play.expect(Locator.testId(`file-row-${SAMPLE_ADMIN_FILE.id}`)).toExist();

        // Switch to All Workspaces
        yield* play.click(Locator.testId("files-scope-all"));
        yield* play.expect(Locator.testId(`owner-badge-${SAMPLE_USER_FILE.id}`)).toExist();

        // Next page -> Previous page via cursorHistory
        yield* play.click(Locator.testId("files-next-page"));
        yield* play.expect(Locator.testId(`file-row-${SAMPLE_PENDING_FILE.id}`)).toExist();
        yield* play.click(Locator.testId("files-prev-page"));
        yield* play.expect(Locator.testId(`file-row-${SAMPLE_USER_FILE.id}`)).toExist();

        // Click owner badge -> sets ?userId=... and displays dismissible chip
        yield* play.click(Locator.testId(`owner-badge-${SAMPLE_USER_FILE.id}`));
        yield* play
          .expect(Locator.testId("files-user-filter-chip"))
          .toHaveText(/Filtered by user: user_ada_1/);
        yield* play.expect(Locator.testId(`file-row-${SAMPLE_ADMIN_FILE.id}`)).toBeAbsent();

        // Clear user filter chip -> restores all-workspaces list
        yield* play.click(Locator.testId("files-clear-user-filter"));
        yield* play.expect(Locator.testId("files-user-filter-chip")).toBeAbsent();
        yield* play.expect(Locator.testId(`file-row-${SAMPLE_ADMIN_FILE.id}`)).toExist();
      }).pipe(Effect.scoped, Effect.provide(adminLayer));

      return Effect.andThen(verifyNonAdminClamp, verifyAdminFlows);
    },
  );

  it.effect(
    "emits Finalizing eagerly during Step 3, resets progress on 409 UPLOAD_EXPIRED fallback, preserves inferred MIME on direct upload, and reports 5xx/StorageUploadError defects to ErrorReporter",
    () =>
      Effect.gen(function* () {
        // 1. Eager "Finalizing…" while Step 3 completeFileUpload is in flight
        const completeGate = yield* Deferred.make<void>();
        const autoTransport = makeTestUploadTransport({ mode: "auto" });
        const pendingRecord: FileRecord = {
          ...SAMPLE_USER_FILE,
          id: "file-pre-eager",
          originalName: "big.pdf",
          status: "pending",
        };
        const readyRecord: FileRecord = { ...pendingRecord, status: "ready" };

        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* TestHost.settle;
          yield* play.click(Locator.testId("strategy-presigned"));
          yield* play.click(HtmlLocator.role("button", { name: "Choose Files" }));
          yield* TestFiles.choose([makeSizedFile("big.pdf", "application/pdf", 2048)]);
          yield* TestHost.settle;

          yield* play.expect(Locator.testId("upload-item-upload-1")).toHaveText(/Finalizing/);
          yield* Deferred.succeed(completeGate, undefined);
          yield* TestHost.settle;
        }).pipe(
          Effect.scoped,
          Effect.provide(
            makeAppTestLayer({
              url: "/files",
              auth: "user",
              uploadTransport: autoTransport,
              httpRoutes: {
                "GET /api/v1/files": () =>
                  jsonResponse({ data: [], meta: { nextCursor: null, hasMore: false } }),
                "POST /api/v1/files/presign": () =>
                  jsonResponse(
                    { uploadUrl: "https://storage.example.com/signed-put", file: pendingRecord },
                    { status: 201 },
                  ),
                "POST /api/v1/files/file-pre-eager/complete": () =>
                  Deferred.await(completeGate).pipe(Effect.as(jsonResponse(readyRecord))),
              },
            }),
          ),
        );

        // 2. Presigned Retry falling back from 409 UPLOAD_EXPIRED resets progress from 100% -> 10%
        const retryTransport = makeTestUploadTransport({ mode: "manual" });
        let completeCalls = 0;
        const pendingRetry: FileRecord = {
          ...SAMPLE_USER_FILE,
          id: "file-pre-retry",
          originalName: "retry.pdf",
          status: "pending",
        };
        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* TestHost.settle;
          yield* play.click(Locator.testId("strategy-presigned"));
          yield* play.click(HtmlLocator.role("button", { name: "Choose Files" }));
          yield* TestFiles.choose([makeSizedFile("retry.pdf", "application/pdf", 1000)]);
          yield* TestHost.settle;

          const put1 = retryTransport.transfers[0];
          if (put1?.kind !== "presigned") throw new Error("Expected put1");
          put1.emitProgress(1000, 1000, 100);
          put1.complete();
          yield* TestHost.settle;

          yield* play.click(HtmlLocator.role("button", { name: /Retry/ }));
          yield* TestHost.settle;

          const put2 = retryTransport.transfers[1];
          if (put2?.kind !== "presigned") throw new Error("Expected put2");
          put2.emitProgress(100, 1000, 10);
          yield* TestHost.settle;

          yield* play.expect(Locator.testId("upload-item-upload-1")).toHaveText(/10%/);
          put2.complete();
          yield* TestHost.settle;
        }).pipe(
          Effect.scoped,
          Effect.provide(
            makeAppTestLayer({
              url: "/files",
              auth: "user",
              uploadTransport: retryTransport,
              httpRoutes: {
                "GET /api/v1/files": () =>
                  jsonResponse({ data: [], meta: { nextCursor: null, hasMore: false } }),
                "POST /api/v1/files/presign": () =>
                  jsonResponse(
                    { uploadUrl: "https://storage.example.com/signed-put", file: pendingRetry },
                    { status: 201 },
                  ),
                "POST /api/v1/files/file-pre-retry/complete": () => {
                  completeCalls += 1;
                  if (completeCalls === 1) {
                    return jsonResponse(
                      { error: { code: "INTERNAL_ERROR", message: "temp 500", requestId: "r1" } },
                      { status: 500 },
                    );
                  }
                  if (completeCalls === 2) {
                    return jsonResponse(
                      { error: { code: "UPLOAD_EXPIRED", message: "expired", requestId: "r2" } },
                      { status: 409 },
                    );
                  }
                  return jsonResponse({ ...pendingRetry, status: "ready" });
                },
              },
            }),
          ),
        );

        // 3. Direct multipart preserves inferred extension-to-MIME when file.type === ""
        const mimeTransport = makeTestUploadTransport({ mode: "manual" });
        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* TestHost.settle;
          yield* play.click(HtmlLocator.role("button", { name: "Choose Files" }));
          yield* TestFiles.choose([new File(["col1,col2\n1,2"], "report.csv", { type: "" })]);
          yield* TestHost.settle;

          const transfer = mimeTransport.transfers[0];
          if (transfer?.kind !== "multipart") {
            throw new Error("Expected multipart transfer");
          }
          expect(transfer.options.file.type).toBe("text/csv");
          const fd = new FormData();
          fd.append("file", transfer.options.file);
          const wireBody = yield* Effect.promise(() => new Response(fd).text());
          expect(wireBody).toContain("text/csv");
          expect(wireBody).not.toContain("application/octet-stream");
        }).pipe(
          Effect.scoped,
          Effect.provide(
            makeAppTestLayer({
              url: "/files",
              auth: "user",
              uploadTransport: mimeTransport,
              httpRoutes: {
                "GET /api/v1/files": () =>
                  jsonResponse({ data: [], meta: { nextCursor: null, hasMore: false } }),
              },
            }),
          ),
        );

        // 4. ErrorReporter receives StorageUploadError 503 AND direct multipart 500 defects
        const storageReporter = makeTestErrorReporter({ mergeWithExisting: false });
        const storageFailTransport = makeTestUploadTransport({ mode: "manual" });
        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* TestHost.settle;
          yield* play.click(Locator.testId("strategy-presigned"));
          yield* play.click(HtmlLocator.role("button", { name: "Choose Files" }));
          yield* TestFiles.choose([makeSizedFile("fail.pdf", "application/pdf", 1000)]);
          yield* TestHost.settle;

          const put = storageFailTransport.transfers[0];
          if (put?.kind !== "presigned") throw new Error("Expected presigned transfer");
          put.fail(
            parseStorageUploadError({
              status: 503,
              responseText:
                "<Error><Code>ServiceUnavailable</Code><Message>R2 outage</Message></Error>",
            }),
          );
          yield* TestHost.settle;
        }).pipe(
          Effect.scoped,
          Effect.provide(
            makeAppTestLayer({
              url: "/files",
              auth: "user",
              uploadTransport: storageFailTransport,
              errorReporter: storageReporter,
              httpRoutes: {
                "GET /api/v1/files": () =>
                  jsonResponse({ data: [], meta: { nextCursor: null, hasMore: false } }),
                "POST /api/v1/files/presign": () =>
                  jsonResponse(
                    {
                      uploadUrl: "https://storage.example.com/signed-put?X-Amz-Signature=secret",
                      file: { ...SAMPLE_USER_FILE, id: "file-503", status: "pending" },
                    },
                    { status: 201 },
                  ),
              },
            }),
          ),
        );
        expect(storageReporter.reports()).toHaveLength(1);

        const directReporter = makeTestErrorReporter({ mergeWithExisting: false });
        const directFailTransport = makeTestUploadTransport({ mode: "manual" });
        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* TestHost.settle;
          yield* play.click(HtmlLocator.role("button", { name: "Choose Files" }));
          yield* TestFiles.choose([makeSizedFile("fail-direct.txt", "text/plain", 100)]);
          yield* TestHost.settle;

          const transfer = directFailTransport.transfers[0];
          if (transfer?.kind !== "multipart") {
            throw new Error("Expected multipart transfer");
          }
          transfer.fail(
            new InternalServerError({
              status: 500,
              code: "INTERNAL_SERVER_ERROR",
              message: "API 500",
              requestId: "req-500",
            }),
          );
          yield* TestHost.settle;
        }).pipe(
          Effect.scoped,
          Effect.provide(
            makeAppTestLayer({
              url: "/files",
              auth: "user",
              uploadTransport: directFailTransport,
              errorReporter: directReporter,
              httpRoutes: {
                "GET /api/v1/files": () =>
                  jsonResponse({ data: [], meta: { nextCursor: null, hasMore: false } }),
              },
            }),
          ),
        );
        expect(directReporter.reports()).toHaveLength(1);
        // Mixed FileDrop batch (valid + invalid-type rejected by FileDrop) preserves both
        // the active upload and the rejection alert in order without leaking File handles.
        const mixedTransport = makeTestUploadTransport({ mode: "manual" });
        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* TestHost.settle;
          yield* play.click(HtmlLocator.role("button", { name: "Choose Files" }));
          yield* TestFiles.choose([
            new File(["ok"], "valid.txt", { type: "text/plain" }),
            new File(["bin"], "script.exe", { type: "application/x-msdownload" }),
          ]);
          yield* TestHost.settle;

          expect(mixedTransport.transfers).toHaveLength(1);
          yield* play
            .expect(Locator.testId("files-validation-alert"))
            .toHaveText(/1 file was rejected.*1 valid file is uploading now/);
          const registry = yield* UploadFileRegistry;
          expect(yield* registry.size()).toBe(1);
        }).pipe(
          Effect.scoped,
          Effect.provide(
            makeAppTestLayer({
              url: "/files",
              auth: "user",
              uploadTransport: mixedTransport,
              httpRoutes: {
                "GET /api/v1/files": () =>
                  jsonResponse({ data: [], meta: { nextCursor: null, hasMore: false } }),
              },
            }),
          ),
        );
      }),
  );
});
