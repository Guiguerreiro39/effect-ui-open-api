import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import {
  createTasksLiveEventStream,
  type TasksLiveEvent,
  toTasksApiError,
} from "#features/tasks/api/tasks";
import { ApiClient } from "#shared/api/client";
import { BadRequestError, isInvalidCursorError, ValidationError } from "#shared/api/errors";
import { ApiHttpClient } from "#shared/api/http-client";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { ClientConfig } from "#shared/config/client";
import { jsonResponse, makeTestHttpClient } from "#test/fakes/http";
import { makeTestSseStream } from "#test/fakes/sse";

const SAMPLE_TASK = {
  id: "550e8400-e29b-41d4-a716-446655440001",
  name: "Wire SSE live stream",
  done: false,
  userId: "user_ada_1",
  createdAt: "2026-01-15T10:00:00.000Z",
  updatedAt: "2026-01-15T10:00:00.000Z",
};

function makeApiTestLayer(testHttp: ReturnType<typeof makeTestHttpClient>) {
  const configLayer = ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie);
  const apiHttpLayer = ApiHttpClient.layerClient.pipe(
    Layer.provide(testHttp.httpClientLayer),
    Layer.provide(configLayer),
  );
  const unauthorizedLayer = UnauthorizedHandler.live;
  const apiClientLayer = ApiClient.layer.pipe(
    Layer.provide(apiHttpLayer),
    Layer.provide(unauthorizedLayer),
  );
  return Layer.mergeAll(configLayer, apiHttpLayer, unauthorizedLayer, apiClientLayer);
}

describe("tasks API & live SSE event stream", () => {
  it("preserves INVALID_CURSOR and 422 issues when mapping to TasksApiError", () => {
    const invalidCursor = toTasksApiError(
      new BadRequestError({
        status: 400,
        code: "INVALID_CURSOR",
        message: "Cursor expired",
        requestId: "req-1",
      }),
    );
    expect(isInvalidCursorError(invalidCursor)).toBe(true);

    const validation = toTasksApiError(
      new ValidationError({
        status: 422,
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        requestId: "req-2",
        issues: [{ path: ["name"], message: "Task name is too long" }],
      }),
    );
    expect(validation.status).toBe(422);
    expect(validation.issues).toEqual([{ path: ["name"], message: "Task name is too long" }]);
  });

  it.effect(
    "decodes init/retry/ping/update frames and surfaces malformed frames and in-stream 5xx non-destructively without closing stream",
    () =>
      Effect.gen(function* () {
        const sse = yield* makeTestSseStream({ requestId: "req-live-1" });
        const testHttp = makeTestHttpClient({
          "GET /api/v1/tasks/live": (ctx) => sse.responseFor(ctx.request),
        });

        const events = yield* Queue.unbounded<TasksLiveEvent>();
        const fiber = yield* createTasksLiveEventStream(
          { scope: "own", limit: 25 },
          { jitter: false },
        ).pipe(
          Stream.runForEach((event) => Effect.asVoid(Queue.offer(events, event))),
          Effect.provide(makeApiTestLayer(testHttp)),
          Effect.forkScoped,
        );

        expect((yield* Queue.take(events))._tag).toBe("Connecting");

        // Valid init with retry: 3000
        yield* sse.pushEvent(
          "init",
          { data: [SAMPLE_TASK], meta: { nextCursor: null, hasMore: false } },
          { retry: 3000 },
        );
        const initEvent = yield* Queue.take(events);
        expect(initEvent._tag).toBe("Init");
        if (initEvent._tag === "Init") {
          expect(initEvent.page.data).toHaveLength(1);
          expect(initEvent.page.data[0]?.id).toBe(SAMPLE_TASK.id);
        }

        // Malformed update payload -> StreamWarning (isDecodeError: true), stream STAYS OPEN!
        yield* sse.pushEvent("update", "{not-valid-json");
        const badJsonEvent = yield* Queue.take(events);
        expect(badJsonEvent._tag).toBe("StreamWarning");
        if (badJsonEvent._tag === "StreamWarning") {
          expect(badJsonEvent.isDecodeError).toBe(true);
        }

        // Schema-invalid update payload -> StreamWarning (isDecodeError: true), stream STAYS OPEN!
        yield* sse.pushEvent("update", { data: [{ id: 123 }], meta: {} });
        const badSchemaEvent = yield* Queue.take(events);
        expect(badSchemaEvent._tag).toBe("StreamWarning");
        if (badSchemaEvent._tag === "StreamWarning") {
          expect(badSchemaEvent.isDecodeError).toBe(true);
        }

        // In-stream transient 5xx error frame -> StreamWarning (non-destructive), stream STAYS OPEN!
        yield* sse.pushEvent("error", {
          error: {
            code: "INTERNAL_SERVER_ERROR",
            message: "Transient upstream timeout",
            requestId: "req-err-500",
          },
        });
        const inStream5xx = yield* Queue.take(events);
        expect(inStream5xx._tag).toBe("StreamWarning");
        if (inStream5xx._tag === "StreamWarning") {
          expect(inStream5xx.isDecodeError).toBe(false);
          expect(inStream5xx.code).toBe("INTERNAL_SERVER_ERROR");
        }

        // Subsequent ping + valid update STILL arrive on the SAME open stream!
        yield* sse.pushEvent("ping", { timestamp: 1700000015000 });
        const pingEvent = yield* Queue.take(events);
        expect(pingEvent).toEqual({ _tag: "Ping", timestamp: 1700000015000 });

        yield* sse.pushEvent("update", {
          data: [{ ...SAMPLE_TASK, done: true }],
          meta: { nextCursor: null, hasMore: false },
        });
        const updateEvent = yield* Queue.take(events);
        expect(updateEvent._tag).toBe("Update");
        if (updateEvent._tag === "Update") {
          expect(updateEvent.page.data[0]?.done).toBe(true);
        }

        expect(yield* sse.openCount()).toBe(1);
        yield* Fiber.interrupt(fiber);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "emits StreamFatal on in-stream INVALID_CURSOR and pre-stream 403 without retrying",
    () =>
      Effect.gen(function* () {
        const sse = yield* makeTestSseStream();
        const httpInStream = makeTestHttpClient({
          "GET /api/v1/tasks/live": (ctx) => sse.responseFor(ctx.request),
        });

        const events = yield* Queue.unbounded<TasksLiveEvent>();
        const fiber = yield* createTasksLiveEventStream(
          { scope: "own", cursor: "bad-cursor" },
          { jitter: false },
        ).pipe(
          Stream.runForEach((event) => Effect.asVoid(Queue.offer(events, event))),
          Effect.provide(makeApiTestLayer(httpInStream)),
          Effect.forkScoped,
        );

        expect((yield* Queue.take(events))._tag).toBe("Connecting");
        yield* sse.pushEvent("error", {
          error: {
            code: "INVALID_CURSOR",
            message: "Invalid pagination cursor",
            requestId: "req-cur",
          },
        });
        const fatal = yield* Queue.take(events);
        expect(fatal._tag).toBe("StreamFatal");
        if (fatal._tag === "StreamFatal") {
          expect(isInvalidCursorError(fatal.error)).toBe(true);
        }
        yield* Fiber.interrupt(fiber);

        // Pre-stream 403
        const http403 = makeTestHttpClient({
          "GET /api/v1/tasks/live": () =>
            jsonResponse(
              { error: { code: "FORBIDDEN", message: "Scope forbidden", requestId: "req-403" } },
              { status: 403 },
            ),
        });
        const items403 = yield* createTasksLiveEventStream({ scope: "all" }).pipe(
          Stream.runCollect,
          Effect.provide(makeApiTestLayer(http403)),
        );
        const fatal403 = items403.find((e) => e._tag === "StreamFatal");
        expect(fatal403?._tag).toBe("StreamFatal");
        if (fatal403?._tag === "StreamFatal") {
          expect(fatal403.error.status).toBe(403);
        }
      }).pipe(Effect.scoped),
  );
});
