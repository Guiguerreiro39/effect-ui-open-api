import { describe, expect, expectTypeOf, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import { ApiClient } from "#shared/api/client";
import {
  BadRequestError,
  ForbiddenError,
  type InternalServerError,
  isInvalidCursorError,
  type RateLimitedError,
  SchemaDecodeError,
  ServiceUnavailableError,
  UnauthorizedError,
  type UnknownError,
  ValidationError,
} from "#shared/api/errors";
import { ApiHttpClient } from "#shared/api/http-client";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { ClientConfig } from "#shared/config/client";
import {
  binaryResponse,
  emptyResponse,
  jsonResponse,
  makeTestHttpClient,
  transportError,
} from "#test/fakes/http";
import { makeTestErrorReporter } from "#test/fakes/observability";

function makeClientTestLayer(
  routes: Parameters<typeof makeTestHttpClient>[0],
  unauthorizedHandlerLayer: Layer.Layer<UnauthorizedHandler> = UnauthorizedHandler.layerNoop,
) {
  const fake = makeTestHttpClient(routes);
  const apiHttpLayer = ApiHttpClient.layerClient.pipe(
    Layer.provide(fake.httpClientLayer),
    Layer.provide(ClientConfig.layerFromRecord({ VITE_API_URL: "" })),
  );
  const apiClientLayer = ApiClient.layer.pipe(
    Layer.provide(apiHttpLayer),
    Layer.provide(unauthorizedHandlerLayer),
  );
  return { fake, layer: apiClientLayer };
}

describe("shared/api/client", () => {
  it.effect(
    "omits incompatible generated liveSse method and exposes REST + binary operations",
    () =>
      Effect.gen(function* () {
        const { layer } = makeClientTestLayer({
          "GET /health": () =>
            jsonResponse({ status: "ok", timestamp: "2026-12-05T00:00:00.000Z" }),
          "GET /api/v1/files/file-1/download": () => binaryResponse(new Uint8Array([1, 2, 3, 4])),
          "DELETE /api/v1/tasks/task-1": () => emptyResponse(204),
        });

        yield* Effect.gen(function* () {
          const api = yield* ApiClient;
          expect("liveSse" in api).toBe(false);
          expect("live" in api).toBe(false);
          expect("httpClient" in api).toBe(false);

          const health = yield* api.getHealth();
          expect(health.status).toBe("ok");

          const bytes = yield* api.downloadFile("file-1");
          expect(Array.from(bytes)).toEqual([1, 2, 3, 4]);

          const chunks = yield* Stream.runCollect(api.downloadFileStream("file-1"));
          const combined = chunks.flatMap((chunk) => Array.from(chunk));
          expect(combined).toEqual([1, 2, 3, 4]);

          yield* api.deleteTask("task-1");
        }).pipe(Effect.provide(layer));
      }),
  );

  it.effect("invokes UnauthorizedHandler on 401 while letting 403 propagate untouched", () =>
    Effect.gen(function* () {
      const unauthorizedEvents = yield* Ref.make<ReadonlyArray<UnauthorizedError>>([]);
      const handlerLayer = UnauthorizedHandler.layer((err) =>
        Ref.update(unauthorizedEvents, (prev) => [...prev, err]),
      );

      const { layer } = makeClientTestLayer(
        {
          "GET /api/v1/me": () =>
            jsonResponse(
              {
                error: {
                  code: "UNAUTHORIZED",
                  message: "Session expired",
                  requestId: "req-401-me",
                },
              },
              { status: 401 },
            ),
          "GET /api/v1/tasks": () =>
            jsonResponse(
              {
                error: {
                  code: "FORBIDDEN",
                  message: "Admin scope required",
                  requestId: "req-403-tasks",
                },
              },
              { status: 403 },
            ),
        },
        handlerLayer,
      );

      const err401 = yield* Effect.gen(function* () {
        const api = yield* ApiClient;
        return yield* api.getMe();
      }).pipe(Effect.provide(layer), Effect.flip);

      expect(err401).toBeInstanceOf(UnauthorizedError);
      expect(err401._tag).toBe("UnauthorizedError");
      if (err401._tag === "UnauthorizedError") {
        expect(err401.requestId).toBe("req-401-me");
      }

      const err403 = yield* Effect.gen(function* () {
        const api = yield* ApiClient;
        return yield* api.listTasks({ params: { scope: "all" } });
      }).pipe(Effect.provide(layer), Effect.flip);

      expect(err403).toBeInstanceOf(ForbiddenError);
      expect(err403._tag).toBe("ForbiddenError");

      const events = yield* Ref.get(unauthorizedEvents);
      expect(events).toHaveLength(1);
      expect(events[0]?.requestId).toBe("req-401-me");
    }),
  );

  it.effect(
    "preserves GET /ready 503 checks payload, 422 validation issues, 400 invalid cursor, and SchemaDecodeError",
    () =>
      Effect.gen(function* () {
        const readyUnhealthy = {
          status: "unhealthy",
          timestamp: "2026-12-05T00:00:00.000Z",
          checks: {
            db: { status: "error", message: "timeout" },
            redis: { status: "ok", latencyMs: 2 },
          },
        };

        const { layer } = makeClientTestLayer({
          "GET /ready": () => jsonResponse(readyUnhealthy, { status: 503 }),
          "POST /api/v1/tasks": () =>
            jsonResponse(
              {
                error: {
                  code: "VALIDATION_ERROR",
                  message: "Validation failed",
                  requestId: "req-val-1",
                  details: [{ code: "too_small", path: ["name"], message: "Required" }],
                },
              },
              { status: 422 },
            ),
          "GET /api/v1/tasks": () =>
            jsonResponse(
              {
                error: {
                  code: "INVALID_CURSOR",
                  message: "Malformed cursor",
                  requestId: "req-cur-1",
                },
              },
              { status: 400 },
            ),
          "GET /api/v1/me": () => jsonResponse({ invalidShape: true }, { status: 200 }),
        });

        yield* Effect.gen(function* () {
          const api = yield* ApiClient;

          const readyErr = yield* Effect.flip(api.getReady());
          expect(readyErr).toBeInstanceOf(ServiceUnavailableError);
          if (readyErr._tag === "ServiceUnavailableError") {
            expect(readyErr.data).toEqual(readyUnhealthy);
          }

          const valErr = yield* Effect.flip(api.createTask({ payload: { name: "" } }));
          expect(valErr).toBeInstanceOf(ValidationError);
          if (valErr._tag === "ValidationError") {
            expect(valErr.issues).toEqual([
              { code: "too_small", path: ["name"], message: "Required" },
            ]);
          }

          const curErr = yield* Effect.flip(api.listTasks({ params: { cursor: "bad" } }));
          expect(curErr).toBeInstanceOf(BadRequestError);
          expect(isInvalidCursorError(curErr)).toBe(true);

          const decodeErr = yield* Effect.flip(api.getMe());
          expect(decodeErr).toBeInstanceOf(SchemaDecodeError);
        }).pipe(Effect.provide(layer));
      }),
  );

  it("preserves narrow per-endpoint error unions at compile time via MapOpenApiError", () => {
    type Api = typeof ApiClient.Service;
    type GetMeError = Effect.Error<ReturnType<Api["getMe"]>>;
    type GetReadyError = Effect.Error<ReturnType<Api["getReady"]>>;
    type ListTasksError = Effect.Error<ReturnType<Api["listTasks"]>>;

    expectTypeOf<GetMeError>().toEqualTypeOf<
      | UnauthorizedError
      | ForbiddenError
      | RateLimitedError
      | InternalServerError
      | ServiceUnavailableError
      | SchemaDecodeError
      | UnknownError
    >();
    expectTypeOf<GetReadyError>().toEqualTypeOf<
      | RateLimitedError
      | InternalServerError
      | ServiceUnavailableError
      | SchemaDecodeError
      | UnknownError
    >();
    expectTypeOf<ListTasksError>().toEqualTypeOf<
      | BadRequestError
      | UnauthorizedError
      | ForbiddenError
      | ValidationError
      | RateLimitedError
      | InternalServerError
      | ServiceUnavailableError
      | SchemaDecodeError
      | UnknownError
    >();
  });

  it.effect(
    "handles runtime 503, 429, and undeclared HTTP statuses soundly in exhaustive Match.valueTags",
    () =>
      Effect.gen(function* () {
        let callCount = 0;
        const { layer } = makeClientTestLayer({
          "GET /api/v1/tasks": () => {
            callCount += 1;
            if (callCount === 1) {
              return jsonResponse(
                { error: { code: "SERVICE_UNAVAILABLE", message: "DB down", requestId: "r-503" } },
                { status: 503 },
              );
            }
            if (callCount === 2) {
              return jsonResponse(
                {
                  error: { code: "RATE_LIMIT_EXCEEDED", message: "Slow down", requestId: "r-429" },
                },
                { status: 429 },
              );
            }
            return jsonResponse(
              { error: { code: "NOT_FOUND", message: "Proxy 404", requestId: "r-404" } },
              { status: 404 },
            );
          },
        });

        const runAndMatch = Effect.gen(function* () {
          const api = yield* ApiClient;
          return yield* api.listTasks().pipe(
            Effect.catch((err) =>
              Effect.sync(() =>
                Match.valueTags(err, {
                  BadRequestError: () => "400",
                  UnauthorizedError: () => "401",
                  ForbiddenError: () => "403",
                  ValidationError: () => "422",
                  RateLimitedError: () => "429",
                  InternalServerError: () => "500",
                  ServiceUnavailableError: () => "503",
                  SchemaDecodeError: () => "decode",
                  UnknownError: (e) => `unknown:${e.status ?? "net"}`,
                }),
              ),
            ),
          );
        });

        const results = yield* Effect.all([runAndMatch, runAndMatch, runAndMatch]).pipe(
          Effect.provide(layer),
        );
        expect(results).toEqual(["503", "429", "unknown:404"]);
      }),
  );

  it.effect(
    "reports 5xx, transport, and decode defects to ErrorReporter while ignoring expected 4xx",
    () =>
      Effect.gen(function* () {
        const reporter = makeTestErrorReporter({ mergeWithExisting: false });
        let meCalls = 0;
        const { layer } = makeClientTestLayer({
          "GET /api/v1/tasks": () =>
            jsonResponse(
              { error: { code: "INTERNAL_SERVER_ERROR", message: "DB crash", requestId: "r-500" } },
              { status: 500 },
            ),
          "GET /api/v1/files": ({ request }) => transportError(request, "socket hang up"),
          "GET /api/v1/me": () => {
            meCalls += 1;
            if (meCalls === 1) {
              return jsonResponse({ invalidShape: true }, { status: 200 });
            }
            return jsonResponse(
              { error: { code: "FORBIDDEN", message: "Denied", requestId: "r-403" } },
              { status: 403 },
            );
          },
        });

        yield* Effect.gen(function* () {
          const api = yield* ApiClient;
          yield* Effect.flip(api.listTasks());
          yield* Effect.flip(api.listFiles());
          yield* Effect.flip(api.getMe());
          yield* Effect.flip(api.getMe());
        }).pipe(Effect.provide(Layer.mergeAll(layer, reporter.layer)));

        // 500 + transport + SchemaDecodeError = 3 reported defects; 403 ignored!
        expect(reporter.reports()).toHaveLength(3);
      }),
  );
});
