import type * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as HttpClientError from "effect/http/HttpClientError";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";

const textEncoder = new TextEncoder();

export interface SseFrameInput {
  readonly event?: string | undefined;
  readonly data?: unknown;
  readonly id?: string | undefined;
  readonly retry?: number | undefined;
  readonly comment?: string | undefined;
}

/**
 * Formats a raw WHATWG Server-Sent Event frame matching `hono-open-api`'s wire syntax.
 */
export function formatSseFrame(frame: SseFrameInput): string {
  const lines: Array<string> = [];
  if (frame.comment !== undefined) {
    lines.push(`: ${frame.comment}`);
  }
  if (frame.id !== undefined) {
    lines.push(`id: ${frame.id}`);
  }
  if (frame.event !== undefined) {
    lines.push(`event: ${frame.event}`);
  }
  if (frame.retry !== undefined) {
    lines.push(`retry: ${frame.retry}`);
  }
  if (frame.data !== undefined) {
    const serialized = typeof frame.data === "string" ? frame.data : JSON.stringify(frame.data);
    for (const dataLine of serialized.split(/\r?\n/)) {
      lines.push(`data: ${dataLine}`);
    }
  }
  return `${lines.join("\n")}\n\n`;
}

export interface TestSseStreamOptions {
  readonly requestId?: string | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly initialFrames?: ReadonlyArray<SseFrameInput | string> | undefined;
}

export interface TestSseStreamHandle {
  readonly responseFor: (
    request: HttpClientRequest.HttpClientRequest,
  ) => Effect.Effect<HttpClientResponse.HttpClientResponse>;
  readonly pushRaw: (chunk: string) => Effect.Effect<void>;
  readonly pushEvent: (
    event: string,
    data: unknown,
    options?: { readonly id?: string | undefined; readonly retry?: number | undefined },
  ) => Effect.Effect<void>;
  readonly end: () => Effect.Effect<void>;
  readonly failTransport: (description?: string) => Effect.Effect<void>;
  readonly isClosed: () => Effect.Effect<boolean>;
  readonly openCount: () => Effect.Effect<number>;
}

function makeQueueBackedSseResponse(
  request: HttpClientRequest.HttpClientRequest,
  queue: Queue.Queue<Uint8Array, HttpClientError.HttpClientError | Cause.Done>,
  options: {
    readonly requestId?: string | undefined;
    readonly headers?: Readonly<Record<string, string>> | undefined;
    readonly onFinalized?: () => Effect.Effect<void>;
  },
): HttpClientResponse.HttpClientResponse {
  const headers = new Headers(options.headers);
  if (!headers.has("content-type")) {
    headers.set("content-type", "text/event-stream; charset=utf-8");
  }
  if (!headers.has("cache-control")) {
    headers.set("cache-control", "no-cache");
  }
  if (options.requestId !== undefined && !headers.has("x-request-id")) {
    headers.set("x-request-id", options.requestId);
  }

  const base = HttpClientResponse.fromWeb(request, new Response(null, { status: 200, headers }));
  const baseStream = Stream.fromQueue(queue);
  const trackedStream =
    options.onFinalized !== undefined
      ? Stream.ensuring(baseStream, options.onFinalized())
      : baseStream;

  return Object.create(base, {
    stream: {
      enumerable: true,
      get: () => trackedStream,
    },
  }) as HttpClientResponse.HttpClientResponse;
}

/**
 * Browser-safe, `Queue`-backed SSE stream fake (`ADR-0007`).
 * Runs directly on Effect's `Stream.fromQueue` under `TestExecutor` and `TestClock`
 * with zero global `EventSource` monkey-patching and deterministic flush ordering.
 */
export function makeTestSseStream(
  options: TestSseStreamOptions = {},
): Effect.Effect<TestSseStreamHandle> {
  return Effect.gen(function* () {
    const queue = yield* Queue.unbounded<
      Uint8Array,
      HttpClientError.HttpClientError | Cause.Done
    >();
    const closedRef = yield* Ref.make(false);
    const openCountRef = yield* Ref.make(0);
    const lastRequestRef = yield* Ref.make<HttpClientRequest.HttpClientRequest | undefined>(
      undefined,
    );

    if (options.initialFrames !== undefined) {
      for (const frame of options.initialFrames) {
        const raw = typeof frame === "string" ? frame : formatSseFrame(frame);
        yield* Queue.offer(queue, textEncoder.encode(raw));
      }
    }

    return {
      responseFor: Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
        yield* Ref.set(lastRequestRef, request);
        yield* Ref.set(closedRef, false);
        yield* Ref.update(openCountRef, (n) => n + 1);
        return makeQueueBackedSseResponse(request, queue, {
          requestId: options.requestId,
          headers: options.headers,
          onFinalized: () => Ref.set(closedRef, true),
        });
      }),
      pushRaw: (chunk) =>
        Queue.offer(queue, textEncoder.encode(chunk)).pipe(
          Effect.flatMap(() => Effect.yieldNow),
          Effect.asVoid,
        ),
      pushEvent: (event, data, eventOptions) =>
        Queue.offer(
          queue,
          textEncoder.encode(
            formatSseFrame({
              event,
              data,
              id: eventOptions?.id,
              retry: eventOptions?.retry,
            }),
          ),
        ).pipe(
          Effect.flatMap(() => Effect.yieldNow),
          Effect.asVoid,
        ),
      end: () =>
        Queue.end(queue).pipe(
          Effect.flatMap(() => Effect.yieldNow),
          Effect.asVoid,
        ),
      failTransport: (description = "SSE stream transport failure") =>
        Effect.flatMap(Ref.get(lastRequestRef), (request) =>
          (request !== undefined
            ? Queue.fail(
                queue,
                new HttpClientError.HttpClientError({
                  reason: new HttpClientError.TransportError({ request, description }),
                }),
              )
            : Queue.end(queue)
          ).pipe(
            Effect.flatMap(() => Effect.yieldNow),
            Effect.asVoid,
          ),
        ),
      isClosed: () => Ref.get(closedRef),
      openCount: () => Ref.get(openCountRef),
    };
  });
}

/**
 * Browser-safe helper for `/__workbench/` `Case`s: enqueues initial SSE frames
 * (such as `init` + `retry: 3000`) and keeps the stream open without closing.
 */
export function makeStaticSseResponse(
  request: HttpClientRequest.HttpClientRequest,
  frames: ReadonlyArray<SseFrameInput | string>,
  options?: {
    readonly requestId?: string | undefined;
    readonly headers?: Readonly<Record<string, string>> | undefined;
  },
): Effect.Effect<HttpClientResponse.HttpClientResponse> {
  return Effect.gen(function* () {
    const queue = yield* Queue.unbounded<
      Uint8Array,
      HttpClientError.HttpClientError | Cause.Done
    >();
    for (const frame of frames) {
      const raw = typeof frame === "string" ? frame : formatSseFrame(frame);
      yield* Queue.offer(queue, textEncoder.encode(raw));
    }
    return makeQueueBackedSseResponse(request, queue, {
      requestId: options?.requestId,
      headers: options?.headers,
    });
  });
}
