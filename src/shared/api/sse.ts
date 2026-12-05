import * as Query from "@effect/ui/Query";
import * as Arr from "effect/Array";
import * as Channel from "effect/Channel";
import * as Data from "effect/Data";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Sse from "effect/encoding/Sse";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as Pull from "effect/Pull";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import {
  type AnyApiError,
  normalizeClientFailure,
  normalizeHttpResponseError,
  UnknownError,
} from "#shared/api/errors";
import { ApiHttpClient } from "#shared/api/http-client";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import {
  logExpectedDomainError,
  reportDomainOrDefectError,
} from "#shared/observability/error-reporting";

export const DEFAULT_SSE_HEARTBEAT_TIMEOUT: Duration.Duration = Duration.seconds(45);
export const SSE_BACKOFF_BASE: Duration.Duration = Duration.seconds(1);
export const SSE_BACKOFF_CAP: Duration.Duration = Duration.seconds(30);

export interface SseConnectivitySignal {
  readonly get: () => boolean;
  readonly subscribe: (listener: (online: boolean) => void) => () => void;
}

export class SseStreamEndedError extends Data.TaggedError("SseStreamEndedError")<{
  readonly path: string;
}> {
  override get message(): string {
    return `SSE stream ended unexpectedly (${this.path})`;
  }
}

export class SseHeartbeatTimeoutError extends Data.TaggedError("SseHeartbeatTimeoutError")<{
  readonly path: string;
  readonly timeoutMs: number;
}> {
  override get message(): string {
    return `SSE heartbeat timed out after ${this.timeoutMs}ms (${this.path})`;
  }
}

export type SseReconnectReason =
  | AnyApiError
  | SseStreamEndedError
  | SseHeartbeatTimeoutError
  | Sse.SseError;

export type SseStreamItem =
  | { readonly _tag: "Connecting"; readonly attempt: number }
  | { readonly _tag: "Event"; readonly event: Sse.Event }
  | {
      readonly _tag: "Reconnecting";
      readonly reason: SseReconnectReason;
      readonly attempt: number;
    }
  | { readonly _tag: "Offline" }
  | { readonly _tag: "FatalError"; readonly error: AnyApiError };

/**
 * Custom WHATWG SSE parser channel wrapping `effect/encoding/Sse.makeParser` (`ADR-0004`).
 * Records server `retry:` hints into `retryMsRef` without failing or disconnecting the stream
 * (avoiding `effect/encoding/Sse.decode()`'s disconnect on `hono-open-api`'s `retry: 3000`).
 */
export const decodeSseEvents = <IE, Done>(
  retryMsRef: Ref.Ref<number | undefined>,
  options?: Sse.DecodeOptions,
): Channel.Channel<
  Arr.NonEmptyReadonlyArray<Sse.Event>,
  IE | Sse.SseError,
  Done,
  Arr.NonEmptyReadonlyArray<string>,
  IE,
  Done
> =>
  Channel.fromTransform((upstream) =>
    Effect.sync(() => {
      let buffer: Array<Sse.Event> = [];
      let failure: Sse.SseError | undefined;
      let pendingRetryMs: number | undefined;

      const parser = Sse.makeParser((event) => {
        if (event._tag === "Retry") {
          pendingRetryMs = Duration.toMillis(event.duration);
        } else {
          buffer.push(event);
        }
      }, options);

      const pump = Effect.flatMap(upstream, (chunks) =>
        Effect.suspend(() => {
          for (let i = 0; i < chunks.length; i++) {
            const chunk = chunks[i];
            if (chunk === undefined) {
              continue;
            }
            const err = parser.feed(chunk);
            if (err !== undefined) {
              failure = err;
              break;
            }
          }
          const retryMs = pendingRetryMs;
          pendingRetryMs = undefined;
          return retryMs !== undefined ? Ref.set(retryMsRef, retryMs) : Effect.void;
        }),
      );

      return Effect.suspend(function loop(): Pull.Pull<
        Arr.NonEmptyReadonlyArray<Sse.Event>,
        IE | Sse.SseError,
        Done
      > {
        if (Arr.isArrayNonEmpty(buffer)) {
          const out = buffer;
          buffer = [];
          return Effect.succeed(out);
        }
        if (failure !== undefined) {
          return Effect.fail(failure);
        }
        return Effect.flatMap(pump, loop);
      });
    }),
  );

/**
 * Classifies whether an SSE connection failure should be retried (`ADR-0004`).
 * Retries `429`, `502`, `503`, `504`, transport `UnknownError`, clean EOF, and
 * heartbeat timeouts. Halts immediately on non-retryable `4xx` (`400`, `401`, `403`,
 * `404`, `422`) and `SchemaDecodeError`.
 */
export function isRetryableSseError(error: unknown): boolean {
  if (error instanceof SseStreamEndedError || error instanceof SseHeartbeatTimeoutError) {
    return true;
  }
  if (typeof error !== "object" || error === null || !("_tag" in error)) {
    return false;
  }
  switch (error._tag) {
    case "RateLimitedError":
    case "ServiceUnavailableError":
      return true;
    case "UnknownError": {
      const status =
        "status" in error && typeof error.status === "number" ? error.status : undefined;
      return (
        status === undefined || status === 429 || status === 502 || status === 503 || status === 504
      );
    }
    default:
      return false;
  }
}

/**
 * Exponential backoff (`1s`–`30s`) floored by server `retry:` hints (`retryMsRef`)
 * with optional jitter (`ADR-0004`).
 */
export function makeSseBackoffSchedule(
  retryMsRef: Ref.Ref<number | undefined>,
  options?: { readonly jitter?: boolean | undefined },
) {
  const base = Schedule.min([
    Schedule.exponential(SSE_BACKOFF_BASE),
    Schedule.spaced(SSE_BACKOFF_CAP),
  ]).pipe(
    Schedule.modifyDelay(({ duration }) =>
      Effect.map(Ref.get(retryMsRef), (serverMs) =>
        serverMs !== undefined && Duration.toMillis(duration) < serverMs
          ? Duration.millis(serverMs)
          : duration,
      ),
    ),
  );

  return options?.jitter === false ? base : Schedule.jittered(base);
}

function waitUntilOnline(signal: SseConnectivitySignal): Effect.Effect<void> {
  if (signal.get()) {
    return Effect.void;
  }
  return Effect.callback<void>((resume) => {
    if (signal.get()) {
      resume(Effect.void);
      return;
    }
    const unsubscribe = signal.subscribe((online) => {
      if (online) {
        unsubscribe();
        resume(Effect.void);
      }
    });
    return Effect.sync(unsubscribe);
  });
}

function waitForOnlineEdge(signal: SseConnectivitySignal): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    let sawOffline = !signal.get();
    const unsubscribe = signal.subscribe((online) => {
      if (!online) {
        sawOffline = true;
      } else if (sawOffline) {
        unsubscribe();
        resume(Effect.void);
      }
    });
    return Effect.sync(unsubscribe);
  });
}

function toUrlParamsInput(
  params: Readonly<Record<string, string | number | boolean | undefined>> | undefined,
): Record<string, string> {
  const result: Record<string, string> = {};
  if (params === undefined) {
    return result;
  }
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && key !== "token") {
      result[key] = String(value);
    }
  }
  return result;
}

export interface ResilientSseStreamOptions {
  readonly path: string;
  readonly params?: Readonly<Record<string, string | number | boolean | undefined>> | undefined;
  readonly bearerToken?: string | undefined;
  readonly heartbeatTimeout?: Duration.Input | undefined;
  readonly jitter?: boolean | undefined;
  readonly connectivity?: SseConnectivitySignal | undefined;
}

/**
 * Single unified authenticated Effect `Stream` SSE transport over `ApiHttpClient` (`ADR-0004`).
 * - Supports Cookie (`credentials: "include"`) and optional `Authorization: Bearer` header (never `?token=`).
 * - Decodes pre-stream non-2xx JSON errors through `normalizeHttpResponseError`.
 * - Routes `401 UnauthorizedError` to `UnauthorizedHandler` and halts retries on non-retryable `4xx`.
 * - Retries `429`, `502`, `503`, `504`, transport `UnknownError`, clean EOF, and configurable
 *   `45s` heartbeat timeout with jittered `1s`–`30s` backoff floored by server `retry:` hints.
 * - Pauses offline and reconnects immediately when connectivity transitions back online.
 */
export function createResilientSseStream(
  options: ResilientSseStreamOptions,
): Stream.Stream<SseStreamItem, never, ApiHttpClient | UnauthorizedHandler> {
  const heartbeatTimeout = Duration.fromInputUnsafe(
    options.heartbeatTimeout ?? DEFAULT_SSE_HEARTBEAT_TIMEOUT,
  );
  const heartbeatTimeoutMs = Duration.toMillis(heartbeatTimeout);

  return Stream.callback<SseStreamItem, never, ApiHttpClient | UnauthorizedHandler>((outQueue) =>
    Effect.gen(function* () {
      const httpClient = yield* ApiHttpClient;
      const unauthorizedHandler = yield* UnauthorizedHandler;
      const ambientConnectivity = yield* Query.Connectivity;
      const connectivity = options.connectivity ?? ambientConnectivity;

      const retryMsRef = yield* Ref.make<number | undefined>(undefined);
      const schedule = makeSseBackoffSchedule(retryMsRef, { jitter: options.jitter });
      const emit = (item: SseStreamItem) => Effect.asVoid(Queue.offer(outQueue, item));

      let attempt = 0;
      let nextDelayStep = yield* Schedule.toStep(schedule);

      const resetBackoff = Effect.gen(function* () {
        attempt = 0;
        nextDelayStep = yield* Schedule.toStep(schedule);
      });

      const buildRequest = (): HttpClientRequest.HttpClientRequest => {
        let req = HttpClientRequest.get(options.path).pipe(
          HttpClientRequest.setHeader("Accept", "text/event-stream"),
          HttpClientRequest.setUrlParams(toUrlParamsInput(options.params)),
        );
        if (options.bearerToken !== undefined && options.bearerToken.trim().length > 0) {
          req = HttpClientRequest.bearerToken(req, options.bearerToken.trim());
        }
        return req;
      };

      const runSingleAttempt = (): Effect.Effect<never, SseReconnectReason> =>
        Effect.scoped(
          Effect.gen(function* () {
            const response = yield* httpClient
              .execute(buildRequest())
              .pipe(
                Effect.catch((raw) =>
                  Effect.flatMap(normalizeClientFailure(raw, options.path), Effect.fail),
                ),
              );

            if (response.status < 200 || response.status >= 300) {
              const apiError = yield* normalizeHttpResponseError(response);
              return yield* Effect.fail(apiError);
            }

            let sawEvent = false;
            const eventStream = response.stream.pipe(
              Stream.catch((raw) =>
                Stream.unwrap(
                  Effect.map(normalizeClientFailure(raw, options.path), (err) => Stream.fail(err)),
                ),
              ),
              Stream.decodeText(),
              Stream.pipeThroughChannel(decodeSseEvents(retryMsRef)),
              Stream.concat(Stream.fail(new SseStreamEndedError({ path: options.path }))),
              Stream.timeoutOrElse({
                duration: heartbeatTimeout,
                orElse: () =>
                  Stream.fail(
                    new SseHeartbeatTimeoutError({
                      path: options.path,
                      timeoutMs: heartbeatTimeoutMs,
                    }),
                  ),
              }),
            );

            yield* Stream.runForEach(eventStream, (event) =>
              Effect.gen(function* () {
                if (!sawEvent) {
                  sawEvent = true;
                  yield* resetBackoff;
                }
                yield* emit({ _tag: "Event", event });
              }),
            );

            return yield* Effect.fail(new SseStreamEndedError({ path: options.path }));
          }),
        );

      yield* Effect.forkScoped(
        Effect.gen(function* () {
          while (true) {
            if (!connectivity.get()) {
              yield* emit({ _tag: "Offline" });
              yield* waitUntilOnline(connectivity);
            }

            yield* emit({ _tag: "Connecting", attempt });

            const exit = yield* Effect.result(runSingleAttempt());
            if (exit._tag === "Success") {
              continue;
            }

            const error = exit.failure;

            if (error._tag === "UnauthorizedError") {
              yield* logExpectedDomainError(error, { operation: `SSE ${options.path}` });
              yield* unauthorizedHandler.onUnauthorized(error);
              yield* emit({ _tag: "FatalError", error });
              yield* Queue.end(outQueue);
              return;
            }

            if (!isRetryableSseError(error)) {
              const fatalError: AnyApiError =
                error._tag === "SseError" ||
                error._tag === "SseStreamEndedError" ||
                error._tag === "SseHeartbeatTimeoutError"
                  ? new UnknownError({ message: error.message, cause: error })
                  : error;
              yield* reportDomainOrDefectError(fatalError, { operation: `SSE ${options.path}` });
              yield* emit({ _tag: "FatalError", error: fatalError });
              yield* Queue.end(outQueue);
              return;
            }

            attempt += 1;
            yield* emit({ _tag: "Reconnecting", reason: error, attempt });

            if (!connectivity.get()) {
              yield* emit({ _tag: "Offline" });
              yield* waitUntilOnline(connectivity);
              continue;
            }

            const stepResult = yield* Effect.result(
              Effect.clockWith((clock) =>
                nextDelayStep(clock.currentTimeMillisUnsafe(), undefined),
              ),
            );
            const delay = stepResult._tag === "Success" ? stepResult.success[1] : SSE_BACKOFF_BASE;

            yield* Effect.raceFirst(Effect.sleep(delay), waitForOnlineEdge(connectivity));

            if (!connectivity.get()) {
              yield* emit({ _tag: "Offline" });
              yield* waitUntilOnline(connectivity);
            }
          }
        }),
      );
    }),
  );
}
