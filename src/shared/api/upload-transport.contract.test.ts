// @vitest-environment happy-dom
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import {
  SchemaDecodeError,
  StorageUploadError,
  UnauthorizedError,
  UploadAbortedError,
} from "#shared/api/errors";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { UploadFileRegistry } from "#shared/api/upload-file-registry";
import {
  type MultipartUploadEvent,
  makeXhrUploadTransport,
  type PresignedPutEvent,
  type UploadXhrLike,
} from "#shared/api/upload-transport";
import { ClientConfig } from "#shared/config/client";
import { BrowserDownload } from "#shared/lib/browser-download";
import { makeTestBrowserDownload } from "#test/fakes/browser-download";

class FakeXhr implements UploadXhrLike {
  method = "";
  url = "";
  asyncFlag = true;
  withCredentials = false;
  timeout = -1;
  status = 0;
  responseText = "";
  aborted = false;
  sentBody: Document | XMLHttpRequestBodyInit | null = null;
  readonly requestHeaders: Record<string, string> = {};
  responseHeadersText = "";

  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  readonly upload: {
    onprogress: ((event: ProgressEvent) => void) | null;
  } = {
    onprogress: null,
  };

  open(method: string, url: string, async?: boolean): void {
    this.method = method;
    this.url = url;
    this.asyncFlag = async ?? true;
  }

  setRequestHeader(name: string, value: string): void {
    this.requestHeaders[name.toLowerCase()] = value;
  }

  getAllResponseHeaders(): string {
    return this.responseHeadersText;
  }

  send(body?: Document | XMLHttpRequestBodyInit | null): void {
    this.sentBody = body ?? null;
  }

  abort(): void {
    this.aborted = true;
    this.onabort?.();
  }

  emitProgress(loaded: number, total: number, lengthComputable = true): void {
    this.upload.onprogress?.({
      loaded,
      total,
      lengthComputable,
    } as ProgressEvent);
  }

  complete(status: number, responseText: string, responseHeadersText = ""): void {
    this.status = status;
    this.responseText = responseText;
    this.responseHeadersText = responseHeadersText;
    this.onload?.();
  }

  failNetwork(): void {
    this.onerror?.();
  }
}

const VALID_FILE_PAYLOAD = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "user_ada_1",
  originalName: "report.pdf",
  mimeType: "application/pdf",
  sizeBytes: 2048,
  checksumSha256: null,
  status: "ready" as const,
  expiresAt: null,
  createdAt: "2026-01-15T10:00:00.000Z",
  updatedAt: "2026-01-15T10:00:00.000Z",
};

describe("makeXhrUploadTransport wire contract (happy-dom, ADR-0009)", () => {
  it.effect(
    "uploadMultipart enforces ApiHttpClient parity (withCredentials, X-Request-Id, W3C traceparent zero b3), deduplicates integer progress 0..100, and decodes FileRecord",
    () =>
      Effect.gen(function* () {
        const created: Array<FakeXhr> = [];
        const transport = yield* makeXhrUploadTransport(() => {
          const xhr = new FakeXhr();
          created.push(xhr);
          return xhr;
        });

        const file = new File(["hello pdf"], "report.pdf", { type: "application/pdf" });
        const stream = transport.uploadMultipart({ file, requestId: "req-upload-parity-1" });

        const fiber = yield* Stream.runCollect(stream).pipe(
          Effect.withSpan("test.uploadMultipart"),
          Effect.forkChild,
        );
        yield* Effect.yieldNow;

        expect(created).toHaveLength(1);
        const xhr = created[0];
        if (!xhr) throw new Error("Expected XHR");

        expect(xhr.method).toBe("POST");
        expect(xhr.url).toBe("https://api.example.test/api/v1/files");
        expect(xhr.withCredentials).toBe(true);
        expect(xhr.timeout).toBe(0);
        expect(xhr.requestHeaders["x-request-id"]).toBe("req-upload-parity-1");
        expect(xhr.requestHeaders.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/);
        expect(xhr.requestHeaders.b3).toBeUndefined();
        expect(xhr.sentBody).toBeInstanceOf(FormData);

        // Duplicate 25% integer emissions should deduplicate to one Progress event
        xhr.emitProgress(250, 1000);
        xhr.emitProgress(254, 1000);
        xhr.emitProgress(500, 1000);
        xhr.emitProgress(1000, 1000);
        xhr.emitProgress(1000, 1000);
        xhr.complete(201, JSON.stringify(VALID_FILE_PAYLOAD), "x-request-id: req-resp-1\r\n");

        const events = yield* Fiber.join(fiber);
        const progressEvents = events.filter(
          (e): e is Extract<MultipartUploadEvent, { _tag: "Progress" }> => e._tag === "Progress",
        );
        expect(progressEvents.map((e) => e.percentage)).toEqual([25, 50, 100]);

        const completed = events.find((e) => e._tag === "Completed");
        expect(completed).toEqual({
          _tag: "Completed",
          file: VALID_FILE_PAYLOAD,
        });
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            ClientConfig.layerFromRecord({ VITE_API_URL: "https://api.example.test/" }).pipe(
              Layer.orDie,
            ),
            UnauthorizedHandler.layerNoop,
          ),
        ),
      ),
  );

  it.effect(
    "uploadMultipart invokes UnauthorizedHandler on 401 and fails with SchemaDecodeError on malformed 201 JSON",
    () => {
      const unauthorizedCalls: Array<UnauthorizedError> = [];
      return Effect.gen(function* () {
        const created: Array<FakeXhr> = [];
        const transport = yield* makeXhrUploadTransport(() => {
          const xhr = new FakeXhr();
          created.push(xhr);
          return xhr;
        });

        const file = new File(["data"], "doc.txt", { type: "text/plain" });

        // 401 -> UnauthorizedError + UnauthorizedHandler invoked
        const fiber401 = yield* Stream.runCollect(transport.uploadMultipart({ file })).pipe(
          Effect.exit,
          Effect.forkChild,
        );
        yield* Effect.yieldNow;
        created[0]?.complete(
          401,
          JSON.stringify({
            error: {
              code: "UNAUTHORIZED",
              message: "Session expired",
              requestId: "req-401-xhr",
            },
          }),
        );
        const exit401 = yield* Fiber.join(fiber401);
        expect(Exit.isFailure(exit401)).toBe(true);
        if (Exit.isFailure(exit401)) {
          const err = exit401.cause.reasons[0];
          expect(err?._tag).toBe("Fail");
          if (err?._tag === "Fail") {
            expect(err.error).toBeInstanceOf(UnauthorizedError);
          }
        }
        expect(unauthorizedCalls).toHaveLength(1);
        expect(unauthorizedCalls[0]?.requestId).toBe("req-401-xhr");

        // Malformed 201 -> SchemaDecodeError
        const fiberDrift = yield* Stream.runCollect(transport.uploadMultipart({ file })).pipe(
          Effect.exit,
          Effect.forkChild,
        );
        yield* Effect.yieldNow;
        created[1]?.complete(201, JSON.stringify({ unexpected: true }));
        const exitDrift = yield* Fiber.join(fiberDrift);
        expect(Exit.isFailure(exitDrift)).toBe(true);
        if (Exit.isFailure(exitDrift)) {
          const err = exitDrift.cause.reasons[0];
          expect(err?._tag).toBe("Fail");
          if (err?._tag === "Fail") {
            expect(err.error).toBeInstanceOf(SchemaDecodeError);
          }
        }
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie),
            UnauthorizedHandler.layer((err) =>
              Effect.sync(() => {
                unauthorizedCalls.push(err);
              }),
            ),
          ),
        ),
      );
    },
  );

  it.effect(
    "putPresigned enforces strict header isolation (withCredentials=false, Content-Type ONLY, zero cookies/X-Request-Id/traceparent/b3) and parses S3 XML StorageUploadError",
    () =>
      Effect.gen(function* () {
        const created: Array<FakeXhr> = [];
        const transport = yield* makeXhrUploadTransport(() => {
          const xhr = new FakeXhr();
          created.push(xhr);
          return xhr;
        });

        const file = new File(["binary-payload"], "photo.png", { type: "image/png" });
        const signedUrl = "https://r2.example.test/bucket/obj?X-Amz-Signature=top-secret-sig";

        // Success case
        const fiberOk = yield* Stream.runCollect(
          transport.putPresigned({
            uploadUrl: signedUrl,
            file,
            contentType: "image/png",
          }),
        ).pipe(Effect.withSpan("test.putPresigned"), Effect.forkChild);
        yield* Effect.yieldNow;

        const xhrOk = created[0];
        if (!xhrOk) throw new Error("Expected XHR");
        expect(xhrOk.method).toBe("PUT");
        expect(xhrOk.url).toBe(signedUrl);
        expect(xhrOk.withCredentials).toBe(false);
        expect(xhrOk.timeout).toBe(0);
        expect(Object.keys(xhrOk.requestHeaders)).toEqual(["content-type"]);
        expect(xhrOk.requestHeaders["content-type"]).toBe("image/png");
        expect(xhrOk.requestHeaders["x-request-id"]).toBeUndefined();
        expect(xhrOk.requestHeaders.traceparent).toBeUndefined();
        expect(xhrOk.requestHeaders.b3).toBeUndefined();

        xhrOk.emitProgress(40, 100);
        xhrOk.emitProgress(40, 100);
        xhrOk.emitProgress(100, 100);
        xhrOk.complete(200, "");

        const okEvents = yield* Fiber.join(fiberOk);
        expect(okEvents).toEqual<ReadonlyArray<PresignedPutEvent>>([
          { _tag: "Progress", loaded: 40, total: 100, percentage: 40 },
          { _tag: "Progress", loaded: 100, total: 100, percentage: 100 },
          { _tag: "PutCompleted" },
        ]);

        // S3/R2 XML 403 error case
        const fiber403 = yield* Stream.runCollect(
          transport.putPresigned({
            uploadUrl: signedUrl,
            file,
            contentType: "image/png",
          }),
        ).pipe(Effect.exit, Effect.forkChild);
        yield* Effect.yieldNow;
        created[1]?.complete(
          403,
          "<Error><Code>AccessDenied</Code><Message>Signature expired</Message></Error>",
        );
        const exit403 = yield* Fiber.join(fiber403);
        expect(Exit.isFailure(exit403)).toBe(true);
        if (Exit.isFailure(exit403)) {
          const reason = exit403.cause.reasons[0];
          expect(reason?._tag).toBe("Fail");
          if (reason?._tag === "Fail") {
            const err = reason.error;
            expect(err).toBeInstanceOf(StorageUploadError);
            if (err instanceof StorageUploadError) {
              expect(err.status).toBe(403);
              expect(err.code).toBe("AccessDenied");
              expect(ErrorReporter.isIgnored(err)).toBe(true);
              expect(JSON.stringify(err[ErrorReporter.attributes])).not.toContain("top-secret-sig");
              expect(JSON.stringify(err[ErrorReporter.attributes])).not.toContain("photo.png");
            }
          }
        }
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie),
            UnauthorizedHandler.layerNoop,
          ),
        ),
      ),
  );

  it.effect(
    "calls xhr.abort() on fiber interruption and maps external onabort to non-Defect UploadAbortedError",
    () =>
      Effect.gen(function* () {
        const created: Array<FakeXhr> = [];
        const transport = yield* makeXhrUploadTransport(() => {
          const xhr = new FakeXhr();
          created.push(xhr);
          return xhr;
        });

        const file = new File(["payload"], "notes.txt", { type: "text/plain" });

        // Fiber interruption -> calls xhr.abort()
        const interruptFiber = yield* Stream.runCollect(
          transport.putPresigned({
            uploadUrl: "https://storage.test/upload",
            file,
            contentType: "text/plain",
          }),
        ).pipe(Effect.forkChild);
        yield* Effect.yieldNow;
        expect(created[0]?.aborted).toBe(false);
        yield* Fiber.interrupt(interruptFiber);
        expect(created[0]?.aborted).toBe(true);

        // External onabort (without fiber interrupt) -> typed UploadAbortedError (non-Defect)
        const externalAbortFiber = yield* Stream.runCollect(
          transport.putPresigned({
            uploadUrl: "https://storage.test/upload",
            file,
            contentType: "text/plain",
          }),
        ).pipe(Effect.exit, Effect.forkChild);
        yield* Effect.yieldNow;
        created[1]?.onabort?.();
        const abortExit = yield* Fiber.join(externalAbortFiber);
        expect(Exit.isFailure(abortExit)).toBe(true);
        if (Exit.isFailure(abortExit)) {
          const reason = abortExit.cause.reasons[0];
          expect(reason?._tag).toBe("Fail");
          if (reason?._tag === "Fail") {
            expect(reason.error).toBeInstanceOf(UploadAbortedError);
            expect(ErrorReporter.isIgnored(reason.error)).toBe(true);
          }
        }
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie),
            UnauthorizedHandler.layerNoop,
          ),
        ),
      ),
  );
});

describe("UploadFileRegistry & BrowserDownload boundaries", () => {
  it.effect("isolates UploadFileRegistry per scoped Layer without module globals", () =>
    Effect.gen(function* () {
      const file = new File(["abc"], "a.txt", { type: "text/plain" });

      const sizeInFirst = yield* Effect.gen(function* () {
        const reg = yield* UploadFileRegistry;
        yield* reg.set("up-1", file);
        const found = yield* reg.get("up-1");
        expect(Option.isSome(found)).toBe(true);
        return yield* reg.size();
      }).pipe(Effect.scoped, Effect.provide(UploadFileRegistry.layer));

      expect(sizeInFirst).toBe(1);

      const foundInSecond = yield* Effect.gen(function* () {
        const reg = yield* UploadFileRegistry;
        return yield* reg.get("up-1");
      }).pipe(Effect.scoped, Effect.provide(UploadFileRegistry.layer));

      expect(Option.isNone(foundInSecond)).toBe(true);
    }),
  );

  it.effect(
    "BrowserDownload records opens in test fake and uses detached rel=noopener anchor in browser",
    () =>
      Effect.gen(function* () {
        const fake = makeTestBrowserDownload();
        yield* Effect.flatMap(BrowserDownload, (dl) =>
          dl.openSignedUrl("https://storage.test/signed-1", { newTab: true }),
        ).pipe(Effect.provide(fake.layer));

        expect(yield* fake.recorded()).toEqual([
          { url: "https://storage.test/signed-1", newTab: true },
        ]);

        // Server layer is a clean no-op
        yield* Effect.flatMap(BrowserDownload, (dl) =>
          dl.openSignedUrl("https://storage.test/signed-ssr"),
        ).pipe(Effect.provide(BrowserDownload.layerServer));

        // Browser layer creates a detached anchor with rel="noopener noreferrer"
        const clickedAnchors: Array<{ href: string; rel: string; target: string }> = [];
        const origCreateElement = document.createElement.bind(document);
        const createSpy = (tagName: string) => {
          const el = origCreateElement(tagName);
          if (tagName.toLowerCase() === "a") {
            const anchor = el as HTMLAnchorElement;
            anchor.click = () => {
              clickedAnchors.push({
                href: anchor.getAttribute("href") ?? "",
                rel: anchor.rel,
                target: anchor.target,
              });
            };
          }
          return el;
        };
        document.createElement = createSpy as typeof document.createElement;
        try {
          yield* Effect.flatMap(BrowserDownload, (dl) =>
            dl.openSignedUrl("https://storage.test/signed-browser", { newTab: true }),
          ).pipe(Effect.provide(BrowserDownload.layerBrowser));
        } finally {
          document.createElement = origCreateElement;
        }

        expect(clickedAnchors).toEqual([
          {
            href: "https://storage.test/signed-browser",
            rel: "noopener noreferrer",
            target: "_blank",
          },
        ]);
      }),
  );
});
