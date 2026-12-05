import { describe, expect, it } from "@effect/vitest";
import * as Chunk from "effect/Chunk";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import type { UnauthorizedError } from "#shared/api/errors";
import { ApiHttpClient } from "#shared/api/http-client";
import {
  createResilientSseStream,
  DEFAULT_SSE_HEARTBEAT_TIMEOUT,
  decodeSseEvents,
  isRetryableSseError,
  type SseConnectivitySignal,
  type SseStreamItem,
} from "#shared/api/sse";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { ClientConfig } from "#shared/config/client";
import { jsonResponse, makeTestHttpClient, transportError } from "#test/fakes/http";
import { formatSseFrame, makeTestSseStream } from "#test/fakes/sse";

function makeTestConnectivity(initial = true): {
  readonly signal: SseConnectivitySignal;
  readonly setOnline: (online: boolean) => void;
} {
  let online = initial;
  const listeners = new Set<(value: boolean) => void>();
  return {
    signal: {
      get: () => online,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    setOnline: (next) => {
      if (next === online) {
        return;
      }
      online = next;
      for (const listener of listeners) {
        listener(online);
      }
    },
  };
}

function makeSseTestEnv(
  testHttp: ReturnType<typeof makeTestHttpClient>,
  onUnauthorized?: (error: UnauthorizedError) => Effect.Effect<void>,
) {
  const configLayer = ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie);
  const apiHttpLayer = ApiHttpClient.layerClient.pipe(
    Layer.provide(testHttp.httpClientLayer),
    Layer.provide(configLayer),
  );
  const unauthorizedLayer =
    onUnauthorized !== undefined
      ? UnauthorizedHandler.layer(onUnauthorized)
      : UnauthorizedHandler.live;
  return Layer.mergeAll(configLayer, apiHttpLayer, unauthorizedLayer);
}

describe("decodeSseEvents", () => {
  it.effect(
    "parses split multi-chunk SSE frames and records retry: 3000 in Ref without disconnecting",
    () =>
      Effect.gen(function* () {
        const retryMsRef = yield* Ref.make<number | undefined>(undefined);
        const chunks = [
          'event: init\nretry: 3000\ndata: {"data":[',
          '{"id":"t1"}],"meta":{"nextCursor":null,"hasMore":false}}\n\n',
          'event: ping\ndata: {"timestamp":1700000000000}\n\n',
          'event: update\ndata: {"data":[],"meta":{"nextCursor":null,"hasMore":false}}\n\n',
        ];

        const events = yield* Stream.fromIterable(chunks).pipe(
          Stream.pipeThroughChannel(decodeSseEvents(retryMsRef)),
          Stream.runCollect,
        );

        expect(yield* Ref.get(retryMsRef)).toBe(3000);
        expect(events).toHaveLength(3);
        expect(events[0]?.event).toBe("init");
        expect(events[1]?.event).toBe("ping");
        expect(events[2]?.event).toBe("update");
      }),
  );
});

describe("createResilientSseStream", () => {
  it.effect(
    "authenticates over ApiHttpClient (Bearer header or cookie, never ?token=), streams init/retry/ping/update, and passes traceparent without b3",
    () =>
      Effect.gen(function* () {
        const sse = yield* makeTestSseStream({ requestId: "req-sse-1" });
        const testHttp = makeTestHttpClient({
          "GET /api/v1/tasks/live": (ctx) => sse.responseFor(ctx.request),
        });

        const collected = yield* Queue.unbounded<SseStreamItem>();
        const fiber = yield* createResilientSseStream({
          path: "/api/v1/tasks/live",
          params: { scope: "own", limit: 25 },
          bearerToken: "bearer-secret-token",
        }).pipe(
          Stream.runForEach((item) => Effect.asVoid(Queue.offer(collected, item))),
          Effect.provide(makeSseTestEnv(testHttp)),
          Effect.forkScoped,
        );

        yield* sse.pushEvent(
          "init",
          { data: [], meta: { nextCursor: null, hasMore: false } },
          { retry: 3000 },
        );
        yield* sse.pushEvent("ping", { timestamp: 1700000000000 });
        yield* sse.pushEvent("update", { data: [], meta: { nextCursor: null, hasMore: false } });

        const item1 = yield* Queue.take(collected);
        const item2 = yield* Queue.take(collected);
        const item3 = yield* Queue.take(collected);
        const item4 = yield* Queue.take(collected);

        expect(item1._tag).toBe("Connecting");
        expect(item2._tag).toBe("Event");
        if (item2._tag === "Event") {
          expect(item2.event.event).toBe("init");
        }
        expect(item3._tag).toBe("Event");
        if (item3._tag === "Event") {
          expect(item3.event.event).toBe("ping");
        }
        expect(item4._tag).toBe("Event");
        if (item4._tag === "Event") {
          expect(item4.event.event).toBe("update");
        }

        const recorded = yield* testHttp.recorded();
        expect(recorded).toHaveLength(1);
        const req = recorded[0];
        expect(req).toBeDefined();
        if (req === undefined) {
          return;
        }
        expect(req.pathname).toBe("/api/v1/tasks/live");
        expect(req.searchParams.get("scope")).toBe("own");
        expect(req.searchParams.get("limit")).toBe("25");
        expect(req.searchParams.get("token")).toBeNull();
        expect(req.headers.accept).toBe("text/event-stream");
        expect(req.headers.authorization).toBe("Bearer bearer-secret-token");
        expect(req.headers["x-request-id"]).toMatch(/^req_/);
        expect(req.headers.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
        expect(req.headers.b3).toBeUndefined();

        yield* Fiber.interrupt(fiber);
        expect(yield* sse.isClosed()).toBe(true);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "retries 429, 502, 503, 504, transport UnknownError, and clean EOF with backoff floored by server retry: 3000ms on TestClock",
    () =>
      Effect.gen(function* () {
        let attempt = 0;
        const firstStream = yield* makeTestSseStream({
          initialFrames: [
            formatSseFrame({
              event: "init",
              retry: 3000,
              data: { data: [], meta: { nextCursor: null, hasMore: false } },
            }),
          ],
        });
        const finalStream = yield* makeTestSseStream({
          initialFrames: [
            formatSseFrame({
              event: "init",
              retry: 3000,
              data: { data: [], meta: { nextCursor: null, hasMore: false } },
            }),
          ],
        });

        const testHttp = makeTestHttpClient({
          "GET /api/v1/tasks/live": (ctx) => {
            attempt += 1;
            if (attempt === 1) {
              return firstStream.responseFor(ctx.request);
            }
            if (attempt === 2) {
              return jsonResponse(
                { error: { code: "RATE_LIMIT_EXCEEDED", message: "Slow down", requestId: "r2" } },
                { status: 429 },
              );
            }
            if (attempt === 3) {
              return jsonResponse(
                { error: { code: "BAD_GATEWAY", message: "Upstream 502", requestId: "r3" } },
                { status: 502 },
              );
            }
            if (attempt === 4) {
              return jsonResponse(
                { error: { code: "SERVICE_UNAVAILABLE", message: "Busy", requestId: "r4" } },
                { status: 503 },
              );
            }
            if (attempt === 5) {
              return jsonResponse(
                { error: { code: "GATEWAY_TIMEOUT", message: "Timeout 504", requestId: "r5" } },
                { status: 504 },
              );
            }
            if (attempt === 6) {
              return transportError(ctx.request, "Connection reset by peer");
            }
            return finalStream.responseFor(ctx.request);
          },
        });

        const collected = yield* Queue.unbounded<SseStreamItem>();
        const fiber = yield* createResilientSseStream({
          path: "/api/v1/tasks/live",
          jitter: false,
        }).pipe(
          Stream.runForEach((item) => Effect.asVoid(Queue.offer(collected, item))),
          Effect.provide(makeSseTestEnv(testHttp)),
          Effect.forkScoped,
        );

        // First connection emits Connecting + init (which sets retryMsRef = 3000)
        expect((yield* Queue.take(collected))._tag).toBe("Connecting");
        expect((yield* Queue.take(collected))._tag).toBe("Event");

        // Trigger clean EOF -> Reconnecting, must respect retry: 3000ms floor (NOT 1000ms)
        yield* firstStream.end();
        const reconnectAfterEof = yield* Queue.take(collected);
        expect(reconnectAfterEof._tag).toBe("Reconnecting");

        // At +2s, attempt 2 MUST NOT have fired yet because retry: 3000ms floors 1s exponential
        yield* TestClock.adjust("2 seconds");
        expect(attempt).toBe(1);

        // At +1s more (=3s total), attempt 2 (429) fires -> Reconnecting
        yield* TestClock.adjust("1 second");
        expect(attempt).toBe(2);
        expect((yield* Queue.take(collected))._tag).toBe("Connecting");
        expect((yield* Queue.take(collected))._tag).toBe("Reconnecting");

        // Backoff progression with server retry: 3000ms floor:
        // attempt 2 (429): exponential 2s -> floored to 3s -> attempt 3 (502)
        yield* TestClock.adjust("3 seconds");
        expect(attempt).toBe(3);

        // attempt 3 (502): exponential 4s -> attempt 4 (503)
        yield* TestClock.adjust("4 seconds");
        expect(attempt).toBe(4);

        // attempt 4 (503): exponential 8s -> attempt 5 (504)
        yield* TestClock.adjust("8 seconds");
        expect(attempt).toBe(5);

        // attempt 5 (504): exponential 16s -> attempt 6 (transport error)
        yield* TestClock.adjust("16 seconds");
        expect(attempt).toBe(6);

        // attempt 6 (transport): exponential 32s capped at 30s -> attempt 7 (healthy stream)
        yield* TestClock.adjust("29 seconds");
        expect(attempt).toBe(6);
        yield* TestClock.adjust("1 second");
        expect(attempt).toBe(7);

        // Drain queue and verify final Event arrived cleanly
        const remaining = yield* Queue.takeAll(collected);
        const events = remaining.filter((item) => item._tag === "Event");
        expect(events.length).toBeGreaterThanOrEqual(1);

        yield* Fiber.interrupt(fiber);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "triggers configurable 45s heartbeat watchdog timeout on TestClock and reconnects",
    () =>
      Effect.gen(function* () {
        expect(Duration.toMillis(DEFAULT_SSE_HEARTBEAT_TIMEOUT)).toBe(45_000);
        let attempt = 0;
        const stream1 = yield* makeTestSseStream({
          initialFrames: [
            formatSseFrame({
              event: "init",
              retry: 3000,
              data: { data: [], meta: { nextCursor: null, hasMore: false } },
            }),
          ],
        });
        const stream2 = yield* makeTestSseStream({
          initialFrames: [
            formatSseFrame({
              event: "init",
              retry: 3000,
              data: { data: [], meta: { nextCursor: null, hasMore: false } },
            }),
          ],
        });

        const testHttp = makeTestHttpClient({
          "GET /api/v1/tasks/live": (ctx) => {
            attempt += 1;
            return attempt === 1
              ? stream1.responseFor(ctx.request)
              : stream2.responseFor(ctx.request);
          },
        });

        const collected = yield* Queue.unbounded<SseStreamItem>();
        const fiber = yield* createResilientSseStream({
          path: "/api/v1/tasks/live",
          heartbeatTimeout: "45 seconds",
          jitter: false,
        }).pipe(
          Stream.runForEach((item) => Effect.asVoid(Queue.offer(collected, item))),
          Effect.provide(makeSseTestEnv(testHttp)),
          Effect.forkScoped,
        );

        expect((yield* Queue.take(collected))._tag).toBe("Connecting");
        expect((yield* Queue.take(collected))._tag).toBe("Event");

        // Send a ping at 40s -> resets watchdog!
        yield* TestClock.adjust("40 seconds");
        yield* stream1.pushEvent("ping", { timestamp: 1700000040000 });
        const pingItem = yield* Queue.take(collected);
        expect(pingItem._tag).toBe("Event");
        expect(attempt).toBe(1);

        // Advance another 40s (still under 45s since ping) -> still attempt 1
        yield* TestClock.adjust("40 seconds");
        expect(attempt).toBe(1);

        // Advance 5 more seconds (=45s silence) -> heartbeat timeout triggers Reconnecting
        yield* TestClock.adjust("5 seconds");
        const timeoutItem = yield* Queue.take(collected);
        expect(timeoutItem._tag).toBe("Reconnecting");
        if (timeoutItem._tag === "Reconnecting") {
          expect(timeoutItem.reason._tag).toBe("SseHeartbeatTimeoutError");
        }

        // Advance 3 seconds (server retry floor) -> reconnects as attempt 2
        yield* TestClock.adjust("3 seconds");
        expect(attempt).toBe(2);
        expect((yield* Queue.take(collected))._tag).toBe("Connecting");
        expect((yield* Queue.take(collected))._tag).toBe("Event");

        yield* Fiber.interrupt(fiber);
      }).pipe(Effect.scoped),
  );

  it.effect("pauses retries while offline and reconnects immediately on browser online event", () =>
    Effect.gen(function* () {
      let attempt = 0;
      const connectivity = makeTestConnectivity(true);
      const stream1 = yield* makeTestSseStream({
        initialFrames: [
          formatSseFrame({
            event: "init",
            retry: 3000,
            data: { data: [], meta: { nextCursor: null, hasMore: false } },
          }),
        ],
      });
      const stream2 = yield* makeTestSseStream({
        initialFrames: [
          formatSseFrame({
            event: "init",
            retry: 3000,
            data: { data: [], meta: { nextCursor: null, hasMore: false } },
          }),
        ],
      });

      const testHttp = makeTestHttpClient({
        "GET /api/v1/tasks/live": (ctx) => {
          attempt += 1;
          return attempt === 1
            ? stream1.responseFor(ctx.request)
            : stream2.responseFor(ctx.request);
        },
      });

      const collected = yield* Queue.unbounded<SseStreamItem>();
      const fiber = yield* createResilientSseStream({
        path: "/api/v1/tasks/live",
        connectivity: connectivity.signal,
        jitter: false,
      }).pipe(
        Stream.runForEach((item) => Effect.asVoid(Queue.offer(collected, item))),
        Effect.provide(makeSseTestEnv(testHttp)),
        Effect.forkScoped,
      );

      expect((yield* Queue.take(collected))._tag).toBe("Connecting");
      expect((yield* Queue.take(collected))._tag).toBe("Event");

      // Go offline and drop the connection
      connectivity.setOnline(false);
      yield* stream1.end();

      const itemAfterDrop = yield* Queue.take(collected);
      expect(itemAfterDrop._tag).toBe("Reconnecting");
      const offlineItem = yield* Queue.take(collected);
      expect(offlineItem._tag).toBe("Offline");

      // Even after 60 seconds while offline, MUST NOT retry!
      yield* TestClock.adjust("60 seconds");
      expect(attempt).toBe(1);

      // Come back online -> reconnects immediately without waiting for backoff!
      connectivity.setOnline(true);
      const reconnectedConnecting = yield* Queue.take(collected);
      expect(reconnectedConnecting._tag).toBe("Connecting");
      const reconnectedInit = yield* Queue.take(collected);
      expect(reconnectedInit._tag).toBe("Event");
      expect(attempt).toBe(2);

      yield* Fiber.interrupt(fiber);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "halts retries immediately on non-retryable 4xx and invokes UnauthorizedHandler only on 401",
    () =>
      Effect.gen(function* () {
        const unauthorizedSeen: Array<UnauthorizedError> = [];

        // 1) 401 -> invokes UnauthorizedHandler and halts after 1 attempt
        let attempts401 = 0;
        const http401 = makeTestHttpClient({
          "GET /api/v1/tasks/live": () => {
            attempts401 += 1;
            return jsonResponse(
              { error: { code: "UNAUTHORIZED", message: "Session expired", requestId: "req-401" } },
              { status: 401 },
            );
          },
        });

        const items401 = yield* createResilientSseStream({
          path: "/api/v1/tasks/live",
        }).pipe(
          Stream.runCollect,
          Effect.provide(
            makeSseTestEnv(http401, (err) =>
              Effect.sync(() => {
                unauthorizedSeen.push(err);
              }),
            ),
          ),
        );

        expect(attempts401).toBe(1);
        expect(unauthorizedSeen).toHaveLength(1);
        expect(unauthorizedSeen[0]?.requestId).toBe("req-401");
        const fatal401 = items401.find((item) => item._tag === "FatalError");
        expect(fatal401?._tag).toBe("FatalError");
        if (fatal401?._tag === "FatalError") {
          expect(fatal401.error._tag).toBe("UnauthorizedError");
        }

        // 2) 403 -> halts after 1 attempt and does NOT trigger UnauthorizedHandler
        let attempts403 = 0;
        const http403 = makeTestHttpClient({
          "GET /api/v1/tasks/live": () => {
            attempts403 += 1;
            return jsonResponse(
              { error: { code: "FORBIDDEN", message: "Admin scope denied", requestId: "req-403" } },
              { status: 403 },
            );
          },
        });

        const items403 = yield* createResilientSseStream({
          path: "/api/v1/tasks/live",
        }).pipe(
          Stream.runCollect,
          Effect.provide(
            makeSseTestEnv(http403, (err) =>
              Effect.sync(() => {
                unauthorizedSeen.push(err);
              }),
            ),
          ),
        );

        expect(attempts403).toBe(1);
        expect(unauthorizedSeen).toHaveLength(1); // still 1, NOT incremented by 403
        const fatal403 = items403.find((item) => item._tag === "FatalError");
        expect(fatal403?._tag).toBe("FatalError");
        if (fatal403?._tag === "FatalError") {
          expect(fatal403.error._tag).toBe("ForbiddenError");
        }

        // 3) 400 INVALID_CURSOR -> halts after 1 attempt
        let attempts400 = 0;
        const http400 = makeTestHttpClient({
          "GET /api/v1/tasks/live": () => {
            attempts400 += 1;
            return jsonResponse(
              {
                error: { code: "INVALID_CURSOR", message: "Invalid cursor", requestId: "req-400" },
              },
              { status: 400 },
            );
          },
        });

        const items400 = yield* createResilientSseStream({
          path: "/api/v1/tasks/live",
        }).pipe(Stream.runCollect, Effect.provide(makeSseTestEnv(http400)));

        expect(attempts400).toBe(1);
        const fatal400 = items400.find((item) => item._tag === "FatalError");
        expect(fatal400?._tag).toBe("FatalError");
        if (fatal400?._tag === "FatalError") {
          expect(fatal400.error._tag).toBe("BadRequestError");
        }

        // Verify pure retryability classification helper
        expect(
          isRetryableSseError(fatal401?._tag === "FatalError" ? fatal401.error : undefined),
        ).toBe(false);
        expect(Chunk.fromIterable(items400).length).toBeGreaterThanOrEqual(2);
      }).pipe(Effect.scoped),
  );
});
