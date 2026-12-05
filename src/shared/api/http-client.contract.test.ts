import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import { ApiClient } from "#shared/api/client";
import { ForbiddenError, UnauthorizedError, UnknownError } from "#shared/api/errors";
import { ApiHttpClient } from "#shared/api/http-client";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { ClientConfig } from "#shared/config/client";
import { makeAppTestLayer } from "#test/fakes/app-layer";
import { jsonResponse, TestHttpRecorder } from "#test/fakes/http";

const W3C_TRACEPARENT_PATTERN = /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;

interface CapturedFetchCall {
  readonly url: string;
  readonly method: string | undefined;
  readonly credentials: RequestCredentials | undefined;
  readonly headers: Headers;
}

describe("FetchHttpClient + ApiHttpClient wire-level contract (scoped FetchHttpClient.Fetch)", () => {
  it.effect(
    "sends credentials: include, X-Request-Id, W3C traceparent (zero b3), resolves baseUrl, and triggers UnauthorizedHandler on 401 only",
    () =>
      Effect.gen(function* () {
        const calls: Array<CapturedFetchCall> = [];
        const unauthorizedRef = yield* Ref.make<ReadonlyArray<UnauthorizedError>>([]);

        const scopedFetch: typeof globalThis.fetch = async (input, init) => {
          const url =
            typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
          const headers = new Headers(init?.headers);
          calls.push({
            url,
            method: init?.method,
            credentials: init?.credentials,
            headers,
          });

          if (url.endsWith("/api/v1/me")) {
            return new Response(
              JSON.stringify({
                error: {
                  code: "UNAUTHORIZED",
                  message: "Invalid session",
                  requestId: "req-wire-401",
                },
              }),
              { status: 401, headers: { "content-type": "application/json" } },
            );
          }

          if (url.endsWith("/api/v1/tasks")) {
            return new Response(
              JSON.stringify({
                error: {
                  code: "FORBIDDEN",
                  message: "Not allowed",
                  requestId: "req-wire-403",
                },
              }),
              { status: 403, headers: { "content-type": "application/json" } },
            );
          }

          return new Response(
            JSON.stringify({ status: "ok", timestamp: "2026-12-05T00:00:00.000Z" }),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          );
        };

        const configLayer = ClientConfig.layerFromRecord({
          VITE_API_URL: "http://api.local:9999///",
        }).pipe(Layer.orDie);

        const fetchLayer = Layer.succeed(FetchHttpClient.Fetch, scopedFetch);
        const apiHttpLayer = ApiHttpClient.layerBrowser.pipe(Layer.provide(configLayer));
        const unauthorizedLayer = UnauthorizedHandler.layer((err) =>
          Ref.update(unauthorizedRef, (prev) => [...prev, err]),
        );
        const apiClientLayer = ApiClient.layer.pipe(
          Layer.provide(apiHttpLayer),
          Layer.provide(unauthorizedLayer),
        );

        const fullLayer = Layer.mergeAll(apiHttpLayer, apiClientLayer, fetchLayer);

        yield* Effect.gen(function* () {
          const api = yield* ApiClient;
          const http = yield* ApiHttpClient;

          // 1. Standard REST call through ApiClient
          const health = yield* api.getHealth();
          expect(health.status).toBe("ok");

          // 2. Preserved X-Request-Id + absolute URL preservation + b3 stripping
          yield* http.execute(
            HttpClientRequest.get("https://absolute.example.test/health").pipe(
              HttpClientRequest.setHeader("X-Request-Id", "req-explicit-wire"),
              HttpClientRequest.setHeader(
                "b3",
                "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-1",
              ),
            ),
          );

          // 3. 401 triggers UnauthorizedHandler
          const err401 = yield* Effect.flip(api.getMe());
          expect(err401).toBeInstanceOf(UnauthorizedError);

          // 4. 403 propagates without invoking UnauthorizedHandler
          const err403 = yield* Effect.flip(api.listTasks());
          expect(err403).toBeInstanceOf(ForbiddenError);
        }).pipe(Effect.provide(fullLayer));

        expect(calls).toHaveLength(4);

        // Verify call 1: GET http://api.local:9999/health
        expect(calls[0]?.url).toBe("http://api.local:9999/health");
        expect(calls[0]?.credentials).toBe("include");
        expect(calls[0]?.headers.get("x-request-id")).toMatch(/^req_/);
        expect(calls[0]?.headers.get("traceparent")).toMatch(W3C_TRACEPARENT_PATTERN);
        expect(calls[0]?.headers.get("b3")).toBeNull();

        // Verify call 2: absolute URL preserved, explicit X-Request-Id preserved, b3 stripped
        expect(calls[1]?.url).toBe("https://absolute.example.test/health");
        expect(calls[1]?.credentials).toBe("include");
        expect(calls[1]?.headers.get("x-request-id")).toBe("req-explicit-wire");
        expect(calls[1]?.headers.get("traceparent")).toMatch(W3C_TRACEPARENT_PATTERN);
        expect(calls[1]?.headers.get("b3")).toBeNull();

        // Verify UnauthorizedHandler called strictly once (for 401, not 403)
        const unauthorizedEvents = yield* Ref.get(unauthorizedRef);
        expect(unauthorizedEvents).toHaveLength(1);
        expect(unauthorizedEvents[0]?.requestId).toBe("req-wire-401");
      }),
  );

  it.effect(
    "makeAppTestLayer plugs fail-closed TestHttpClient underneath real ApiHttpClient middleware and ApiClient",
    () =>
      Effect.gen(function* () {
        const testLayer = makeAppTestLayer({
          clientEnv: { VITE_API_URL: "http://test-api.local/" },
          httpRoutes: {
            "GET /health": () =>
              jsonResponse({ status: "ok", timestamp: "2026-12-05T00:00:00.000Z" }),
          },
        });

        yield* Effect.gen(function* () {
          const api = yield* ApiClient;
          const recorder = yield* TestHttpRecorder;

          const health = yield* api.getHealth();
          expect(health.status).toBe("ok");

          // Unregistered endpoint fails closed loudly through ApiClient -> UnknownError
          const unhandled = yield* Effect.flip(api.getMe());
          expect(unhandled).toBeInstanceOf(UnknownError);
          if (unhandled._tag === "UnknownError") {
            expect(unhandled.message).toContain("GET /api/v1/me");
          }

          const recorded = yield* recorder.recorded();
          expect(recorded).toHaveLength(2);
          expect(recorded[0]?.url).toBe("http://test-api.local/health");
          expect(recorded[0]?.headers["x-request-id"]).toMatch(/^req_/);
          expect(recorded[0]?.headers.traceparent).toMatch(W3C_TRACEPARENT_PATTERN);
          expect(recorded[0]?.headers.b3).toBeUndefined();
        }).pipe(Effect.provide(testLayer));
      }),
  );
});
