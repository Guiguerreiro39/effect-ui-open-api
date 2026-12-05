import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import { ApiHttpClient, applyApiHttpClientMiddleware } from "#shared/api/http-client";
import { ClientConfig } from "#shared/config/client";
import { ServerConfig } from "#shared/config/server";
import { jsonResponse, makeTestHttpClient } from "#test/fakes/http";

const W3C_TRACEPARENT_PATTERN = /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;

describe("shared/api/http-client and TestHttpClient", () => {
  it.effect("prepends stripped baseUrl for relative URLs while preserving absolute URLs", () =>
    Effect.gen(function* () {
      const fake = makeTestHttpClient({
        "GET /api/v1/tasks": () => jsonResponse({ ok: true }),
        "GET /external": () => jsonResponse({ external: true }),
      });

      const client = applyApiHttpClientMiddleware(fake.client, {
        baseUrl: "http://api.internal:9999///",
      });

      yield* client.execute(HttpClientRequest.get("/api/v1/tasks"));
      yield* client.execute(HttpClientRequest.get("https://other.example.com/external"));

      const recorded = yield* fake.recorded();
      expect(recorded).toHaveLength(2);
      expect(recorded[0]?.url).toBe("http://api.internal:9999/api/v1/tasks");
      expect(recorded[1]?.url).toBe("https://other.example.com/external");
    }),
  );

  it.effect("generates X-Request-Id when absent and preserves existing X-Request-Id", () =>
    Effect.gen(function* () {
      const fake = makeTestHttpClient({
        "GET /health": () => jsonResponse({ status: "ok" }),
      });

      const client = applyApiHttpClientMiddleware(fake.client, { baseUrl: "" });

      yield* client.execute(HttpClientRequest.get("/health"));
      yield* client.execute(
        HttpClientRequest.get("/health").pipe(
          HttpClientRequest.setHeader("X-Request-Id", "req-custom-123"),
        ),
      );

      const recorded = yield* fake.recorded();
      expect(recorded[0]?.headers["x-request-id"]).toMatch(/^req_/);
      expect(recorded[1]?.headers["x-request-id"]).toBe("req-custom-123");
    }),
  );

  it.effect("propagates W3C traceparent only and strips b3 even if supplied on input", () =>
    Effect.gen(function* () {
      const fake = makeTestHttpClient({
        "GET /api/v1/me": () => jsonResponse({ id: "u1" }),
      });

      const client = applyApiHttpClientMiddleware(fake.client, { baseUrl: "" });

      yield* client.execute(
        HttpClientRequest.get("/api/v1/me").pipe(
          HttpClientRequest.setHeader("b3", "11111111111111111111111111111111-2222222222222222-1"),
        ),
      );

      const recorded = yield* fake.recorded();
      const headers = recorded[0]?.headers;
      expect(headers?.traceparent).toMatch(W3C_TRACEPARENT_PATTERN);
      expect(headers?.b3).toBeUndefined();
    }),
  );

  it.effect("forwards per-request cookie, authorization, origin, and x-request-id on SSR", () =>
    Effect.gen(function* () {
      const fake = makeTestHttpClient({
        "GET /api/v1/me": () => jsonResponse({ id: "u1" }),
      });

      const ssrLayer = ApiHttpClient.layerServerRequest({
        cookie: "better-auth.session_token=secret-cookie",
        authorization: "Bearer tok-123",
        origin: "https://app.example.com",
        requestId: "req-ssr-99",
      }).pipe(
        Layer.provide(fake.httpClientLayer),
        Layer.provide(ServerConfig.layerFromRecord({ API_INTERNAL_URL: "http://127.0.0.1:9999/" })),
      );

      yield* Effect.gen(function* () {
        const client = yield* ApiHttpClient;
        yield* client.execute(HttpClientRequest.get("/api/v1/me"));
      }).pipe(Effect.provide(ssrLayer));

      const recorded = yield* fake.recorded();
      expect(recorded[0]?.url).toBe("http://127.0.0.1:9999/api/v1/me");
      expect(recorded[0]?.headers.cookie).toBe("better-auth.session_token=secret-cookie");
      expect(recorded[0]?.headers.authorization).toBe("Bearer tok-123");
      expect(recorded[0]?.headers.origin).toBe("https://app.example.com");
      expect(recorded[0]?.headers["x-request-id"]).toBe("req-ssr-99");
      expect(recorded[0]?.headers.traceparent).toMatch(W3C_TRACEPARENT_PATTERN);
      expect(recorded[0]?.headers.b3).toBeUndefined();
    }),
  );

  it.effect("fails closed loudly on unregistered METHOD /path in TestHttpClient", () =>
    Effect.gen(function* () {
      const fake = makeTestHttpClient({
        "GET /health": () => jsonResponse({ status: "ok" }),
      });

      const layer = ApiHttpClient.layerClient.pipe(
        Layer.provide(fake.httpClientLayer),
        Layer.provide(ClientConfig.layerFromRecord({ VITE_API_URL: "" })),
      );

      const err = yield* Effect.gen(function* () {
        const client = yield* ApiHttpClient;
        return yield* client.execute(HttpClientRequest.post("/api/v1/tasks"));
      }).pipe(Effect.provide(layer), Effect.flip);

      expect(err._tag).toBe("HttpClientError");
      expect(err.message).toContain("POST /api/v1/tasks");
      expect(err.message).toContain("GET /health");
    }),
  );
});
