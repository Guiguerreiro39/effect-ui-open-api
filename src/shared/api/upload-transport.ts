import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpTraceContext from "effect/http/HttpTraceContext";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as References from "effect/References";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Tracer from "effect/Tracer";
import {
  type AnyApiError,
  normalizeStatusError,
  parseStorageUploadError,
  SchemaDecodeError,
  type StorageUploadError,
  UnknownError,
  UploadAbortedError,
} from "#shared/api/errors";
import {
  UnauthorizedHandler,
  type UnauthorizedHandlerShape,
} from "#shared/api/unauthorized-handler";
import { ClientConfig, stripTrailingSlashes } from "#shared/config/client";

export const UploadedFileSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  originalName: Schema.String,
  mimeType: Schema.String,
  sizeBytes: Schema.Number,
  checksumSha256: Schema.NullOr(Schema.String),
  status: Schema.Literals(["pending", "ready"]),
  expiresAt: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type UploadedFile = typeof UploadedFileSchema.Type;

export interface UploadProgressEvent {
  readonly _tag: "Progress";
  readonly loaded: number;
  readonly total: number;
  readonly percentage: number;
}

export interface MultipartCompletedEvent {
  readonly _tag: "Completed";
  readonly file: UploadedFile;
}

export interface PresignedPutCompletedEvent {
  readonly _tag: "PutCompleted";
}

export type MultipartUploadEvent = UploadProgressEvent | MultipartCompletedEvent;
export type PresignedPutEvent = UploadProgressEvent | PresignedPutCompletedEvent;
export type UploadTransferEvent = MultipartUploadEvent | PresignedPutCompletedEvent;

export interface UploadMultipartOptions {
  readonly file: File;
  readonly requestId?: string | undefined;
}

export interface PutPresignedOptions {
  readonly uploadUrl: string;
  readonly file: File;
  readonly contentType: string;
}

export interface UploadTransportShape {
  readonly uploadMultipart: (
    options: UploadMultipartOptions,
  ) => Stream.Stream<MultipartUploadEvent, AnyApiError | UploadAbortedError>;
  readonly putPresigned: (
    options: PutPresignedOptions,
  ) => Stream.Stream<PresignedPutEvent, StorageUploadError | UploadAbortedError>;
}

/**
 * Minimal structural subset of `XMLHttpRequest` used by `makeXhrUploadTransport`
 * so browser wire contract tests can inject a file-local XHR factory without mutating globals.
 */
export interface UploadXhrLike {
  withCredentials: boolean;
  timeout: number;
  readonly status: number;
  readonly responseText: string;
  onload: ((this: never, ev: ProgressEvent<EventTarget>) => unknown) | null;
  onerror: ((this: never, ev: ProgressEvent<EventTarget>) => unknown) | null;
  onabort: ((this: never, ev: ProgressEvent<EventTarget>) => unknown) | null;
  readonly upload: {
    onprogress: ((this: never, event: ProgressEvent) => unknown) | null;
  };
  open(method: string, url: string, async?: boolean): void;
  setRequestHeader(name: string, value: string): void;
  getAllResponseHeaders(): string;
  send(body?: Document | XMLHttpRequestBodyInit | null): void;
  abort(): void;
}

export type CreateUploadXhr = () => UploadXhrLike;

function parseRawResponseHeaders(raw: string): Readonly<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (!raw) {
    return headers;
  }
  for (const line of raw.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) {
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key.length > 0) {
      headers[key] = value;
    }
  }
  return headers;
}

function parseJsonOrText(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

function computeProgressPercentage(loaded: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((loaded / total) * 100)));
}

function makeProgressEmitter<E>(
  queue: Queue.Queue<UploadProgressEvent, E | Cause.Done>,
  fallbackTotal: number,
): (event: ProgressEvent) => void {
  let lastPercentage = -1;
  let emittedComplete = false;

  return (event: ProgressEvent) => {
    const total = event.lengthComputable && event.total > 0 ? event.total : fallbackTotal;
    if (total <= 0) {
      return;
    }
    const loaded = Math.min(total, Math.max(0, event.loaded));
    const rawPercentage = computeProgressPercentage(loaded, total);
    const percentage =
      lastPercentage >= 0 ? Math.max(lastPercentage, rawPercentage) : rawPercentage;
    const isFinal = loaded >= total;

    if (percentage === lastPercentage && (!isFinal || emittedComplete)) {
      return;
    }

    lastPercentage = percentage;
    if (isFinal) {
      emittedComplete = true;
    }

    Queue.offerUnsafe(queue, {
      _tag: "Progress",
      loaded,
      total,
      percentage,
    });
  };
}

function resolveTraceparentHeader(): Effect.Effect<string | undefined> {
  return Effect.withFiber((fiber) => {
    const tracerDisabled =
      !fiber.getRef(References.TracerEnabled) || fiber.getRef(Tracer.DisablePropagation);
    if (tracerDisabled) {
      return Effect.succeed(undefined);
    }
    return Effect.useSpan("POST /api/v1/files", { kind: "client" }, (span) => {
      span.attribute("http.request.method", "POST");
      span.attribute("url.full", "/api/v1/files");
      const { traceparent } = HttpTraceContext.toHeaders(span);
      return Effect.succeed(traceparent);
    });
  });
}

function makeXhrUploadTransportWithDeps(
  createXhr: CreateUploadXhr,
  apiUrl: string,
  unauthorizedHandler: UnauthorizedHandlerShape,
): UploadTransportShape {
  const normalizedBaseUrl = stripTrailingSlashes(apiUrl);
  const multipartUrl =
    normalizedBaseUrl.length > 0 ? `${normalizedBaseUrl}/api/v1/files` : "/api/v1/files";

  return {
    uploadMultipart: ({ file, requestId: providedRequestId }) => {
      const requestId =
        providedRequestId !== undefined && providedRequestId.trim().length > 0
          ? providedRequestId.trim()
          : `req_${crypto.randomUUID()}`;

      const baseStream: Stream.Stream<MultipartUploadEvent, AnyApiError | UploadAbortedError> =
        Stream.callback<MultipartUploadEvent, AnyApiError | UploadAbortedError>((queue) =>
          Effect.gen(function* () {
            const traceparent = yield* resolveTraceparentHeader();
            const xhr = createXhr();
            let settled = false;
            let interrupted = false;

            const emitProgress = makeProgressEmitter(
              queue as Queue.Queue<
                UploadProgressEvent,
                AnyApiError | UploadAbortedError | Cause.Done
              >,
              file.size,
            );

            xhr.open("POST", multipartUrl, true);
            xhr.withCredentials = true;
            xhr.timeout = 0;
            xhr.setRequestHeader("X-Request-Id", requestId);
            if (traceparent !== undefined) {
              xhr.setRequestHeader("traceparent", traceparent);
            }

            xhr.upload.onprogress = emitProgress;

            xhr.onload = () => {
              if (settled) {
                return;
              }
              settled = true;

              const responseHeaders = parseRawResponseHeaders(xhr.getAllResponseHeaders());
              const parsedBody = parseJsonOrText(xhr.responseText);

              if (xhr.status >= 200 && xhr.status < 300) {
                const decoded = Schema.decodeUnknownOption(UploadedFileSchema)(parsedBody);
                if (decoded._tag === "Some") {
                  Queue.offerUnsafe(queue, { _tag: "Completed", file: decoded.value });
                  Queue.endUnsafe(queue);
                  return;
                }

                Queue.failCauseUnsafe(
                  queue,
                  Cause.fail(
                    new SchemaDecodeError({
                      path: "POST /api/v1/files",
                      cause: parsedBody,
                      requestId: responseHeaders["x-request-id"] ?? requestId,
                    }),
                  ),
                );
                return;
              }

              const normalized = normalizeStatusError({
                status: xhr.status,
                body: parsedBody,
                responseHeaders,
                requestHeaders: { "x-request-id": requestId },
              });
              Queue.failCauseUnsafe(queue, Cause.fail(normalized));
            };

            xhr.onerror = () => {
              if (settled) {
                return;
              }
              settled = true;
              Queue.failCauseUnsafe(
                queue,
                Cause.fail(
                  new UnknownError({
                    code: "NETWORK_ERROR",
                    message: "Network error while uploading file.",
                    requestId,
                  }),
                ),
              );
            };

            xhr.onabort = () => {
              if (settled || interrupted) {
                return;
              }
              settled = true;
              Queue.failCauseUnsafe(
                queue,
                Cause.fail(new UploadAbortedError({ message: "File upload was aborted." })),
              );
            };

            yield* Effect.addFinalizer(() =>
              Effect.sync(() => {
                if (!settled) {
                  interrupted = true;
                  settled = true;
                  xhr.abort();
                }
              }),
            );

            const formData = new FormData();
            formData.append("file", file);
            xhr.send(formData);
          }),
        );

      return baseStream.pipe(
        Stream.catchTag("UnauthorizedError", (err) =>
          Stream.unwrap(Effect.as(unauthorizedHandler.onUnauthorized(err), Stream.fail(err))),
        ),
      );
    },

    putPresigned: ({ uploadUrl, file, contentType }) =>
      Stream.callback<PresignedPutEvent, StorageUploadError | UploadAbortedError>((queue) =>
        Effect.gen(function* () {
          const xhr = createXhr();
          let settled = false;
          let interrupted = false;

          const emitProgress = makeProgressEmitter(
            queue as Queue.Queue<
              UploadProgressEvent,
              StorageUploadError | UploadAbortedError | Cause.Done
            >,
            file.size,
          );

          xhr.open("PUT", uploadUrl, true);
          // Strict presigned PUT isolation (ADR-0002, ADR-0009):
          // zero cookies, zero X-Request-Id, zero traceparent/b3, strictly Content-Type only.
          xhr.withCredentials = false;
          xhr.timeout = 0;
          xhr.setRequestHeader("Content-Type", contentType);

          xhr.upload.onprogress = emitProgress;

          xhr.onload = () => {
            if (settled) {
              return;
            }
            settled = true;

            if (xhr.status >= 200 && xhr.status < 300) {
              Queue.offerUnsafe(queue, { _tag: "PutCompleted" });
              Queue.endUnsafe(queue);
              return;
            }

            Queue.failCauseUnsafe(
              queue,
              Cause.fail(
                parseStorageUploadError({
                  status: xhr.status,
                  responseText: xhr.responseText,
                  isNetworkError: false,
                }),
              ),
            );
          };

          xhr.onerror = () => {
            if (settled) {
              return;
            }
            settled = true;
            Queue.failCauseUnsafe(
              queue,
              Cause.fail(
                parseStorageUploadError({
                  status: null,
                  isNetworkError: true,
                }),
              ),
            );
          };

          xhr.onabort = () => {
            if (settled || interrupted) {
              return;
            }
            settled = true;
            Queue.failCauseUnsafe(
              queue,
              Cause.fail(new UploadAbortedError({ message: "Storage upload was aborted." })),
            );
          };

          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (!settled) {
                interrupted = true;
                settled = true;
                xhr.abort();
              }
            }),
          );

          xhr.send(file);
        }),
      ),
  };
}

/**
 * Constructs a browser `XMLHttpRequest`-backed `UploadTransport` using an injectable
 * `createXhr` factory (`ADR-0009`), avoiding global `window.XMLHttpRequest` monkey-patching.
 */
export function makeXhrUploadTransport(
  createXhr: CreateUploadXhr = () => new XMLHttpRequest(),
): Effect.Effect<UploadTransportShape, never, ClientConfig | UnauthorizedHandler> {
  return Effect.gen(function* () {
    const config = yield* ClientConfig;
    const unauthorizedHandler = yield* UnauthorizedHandler;
    return makeXhrUploadTransportWithDeps(createXhr, config.apiUrl, unauthorizedHandler);
  });
}

const serverUnsupportedUploadTransport: UploadTransportShape = {
  uploadMultipart: () =>
    Stream.fail(
      new UnknownError({
        code: "SSR_UPLOAD_UNSUPPORTED",
        message: "File uploads are only supported in the browser.",
      }),
    ),
  putPresigned: () =>
    Stream.fail(
      parseStorageUploadError({
        status: null,
        isNetworkError: true,
        fallbackMessage: "Presigned storage uploads are only supported in the browser.",
      }),
    ),
};

/**
 * `Stream`-native `UploadTransport` Effect `Service` (`ADR-0009`).
 */
export class UploadTransport extends Context.Service<UploadTransport, UploadTransportShape>()(
  "@app/UploadTransport",
) {
  static readonly layerXhr = (
    createXhr: CreateUploadXhr = () => new XMLHttpRequest(),
  ): Layer.Layer<UploadTransport, never, ClientConfig | UnauthorizedHandler> =>
    Layer.effect(UploadTransport, makeXhrUploadTransport(createXhr));

  static readonly layerBrowser: Layer.Layer<
    UploadTransport,
    never,
    ClientConfig | UnauthorizedHandler
  > = UploadTransport.layerXhr();

  static readonly layerServer: Layer.Layer<UploadTransport> = Layer.succeed(
    UploadTransport,
    serverUnsupportedUploadTransport,
  );
}

export const XhrUploadTransportLive = UploadTransport.layerBrowser;
