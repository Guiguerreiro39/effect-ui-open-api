import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as OtlpExporter from "effect/observability/OtlpExporter";
import { ClientConfig } from "#shared/config/client";
import { ServerConfig } from "#shared/config/server";
import {
  BROWSER_OTLP_BASE_URL,
  BROWSER_OTLP_MAX_BATCH_SIZE,
  installOtlpFlushListeners,
  makeBrowserOtlpLayer,
  makeServerLoggerLayer,
  makeServerOtlpLayer,
  parseOtlpHeaders,
} from "#shared/observability/otlp";
import { emptyResponse, makeTestHttpClient } from "#test/fakes/http";

describe("shared/observability/otlp", () => {
  it("parses OTEL_EXPORTER_OTLP_HEADERS key=value pairs with percent-decoding", () => {
    expect(parseOtlpHeaders(undefined)).toBeUndefined();
    expect(parseOtlpHeaders("")).toBeUndefined();
    expect(parseOtlpHeaders("   ")).toBeUndefined();
    expect(
      parseOtlpHeaders("authorization=Bearer%20secret-123, x-tenant=acme%2Fprod , empty="),
    ).toEqual({
      authorization: "Bearer secret-123",
      "x-tenant": "acme/prod",
      empty: "",
    });
  });

  it.effect(
    "makeServerOtlpLayer is a no-op when OTEL_EXPORTER_OTLP_ENDPOINT is unset and exports OTLP JSON when configured",
    () =>
      Effect.gen(function* () {
        // 1. Unconfigured -> zero HTTP requests on flush
        const unconfiguredHttp = makeTestHttpClient({});
        yield* Effect.gen(function* () {
          const flusher = yield* OtlpExporter.Flusher;
          yield* Effect.logInfo("Unconfigured server log");
          yield* flusher.flush;
        }).pipe(
          Effect.provide(
            makeServerOtlpLayer.pipe(
              Layer.provide(ServerConfig.layerFromRecord({}).pipe(Layer.orDie)),
              Layer.provide(unconfiguredHttp.httpClientLayer),
            ),
          ),
        );
        expect(yield* unconfiguredHttp.recorded()).toHaveLength(0);

        // 2. Configured -> exports OTLP JSON with server-side headers
        const configuredHttp = makeTestHttpClient({
          "POST /v1/logs": () => emptyResponse(200),
          "POST /v1/traces": () => emptyResponse(200),
          "POST /v1/metrics": () => emptyResponse(200),
        });
        yield* Effect.gen(function* () {
          const flusher = yield* OtlpExporter.Flusher;
          yield* Effect.logInfo("Configured server OTLP log");
          yield* flusher.flush;
        }).pipe(
          Effect.provide(
            makeServerOtlpLayer.pipe(
              Layer.provide(
                ServerConfig.layerFromRecord({
                  OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector.internal:4318",
                  OTEL_SERVICE_NAME: "effect-ui-test-ssr",
                  OTEL_EXPORTER_OTLP_HEADERS: "x-api-key=secret-key%2B1",
                }).pipe(Layer.orDie),
              ),
              Layer.provide(configuredHttp.httpClientLayer),
            ),
          ),
        );

        const requests = yield* configuredHttp.recorded();
        expect(requests.length).toBeGreaterThanOrEqual(1);
        const logReq = requests.find((r) => r.pathname === "/v1/logs");
        expect(logReq).toBeDefined();
        expect(logReq?.headers["x-api-key"]).toBe("secret-key+1");
        expect(logReq?.headers["content-type"]).toContain("application/json");
      }),
  );

  it.effect(
    "makeBrowserOtlpLayer stays inert by default and exports to /otlp with keepalive:true + visibilitychange/pagehide flush when VITE_OTLP_ENABLED=true",
    () =>
      Effect.gen(function* () {
        expect(BROWSER_OTLP_BASE_URL).toBe("/otlp");
        expect(BROWSER_OTLP_MAX_BATCH_SIZE).toBe(64);

        // 1. Disabled by default -> zero network calls
        const disabledHttp = makeTestHttpClient({});
        yield* Effect.gen(function* () {
          const flusher = yield* OtlpExporter.Flusher;
          yield* Effect.logInfo("Browser disabled OTLP log");
          yield* flusher.flush;
        }).pipe(
          Effect.provide(
            makeBrowserOtlpLayer({ httpClientLayer: disabledHttp.httpClientLayer }).pipe(
              Layer.provide(ClientConfig.layerFromRecord({}).pipe(Layer.orDie)),
            ),
          ),
        );
        expect(yield* disabledHttp.recorded()).toHaveLength(0);

        // 2. Enabled with VITE_OTLP_ENABLED=true -> uses keepalive:true on FetchHttpClient and targets /otlp
        const fetchCalls: Array<{ readonly url: string; readonly keepalive: boolean | undefined }> =
          [];
        const fakeFetch: typeof globalThis.fetch = async (input, init) => {
          const url =
            typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          fetchCalls.push({ url, keepalive: init?.keepalive });
          return new Response(null, { status: 200 });
        };

        const documentTarget = Object.assign(new EventTarget(), { visibilityState: "visible" });
        const windowTarget = new EventTarget();

        yield* Effect.gen(function* () {
          const flusher = yield* OtlpExporter.Flusher;
          yield* Effect.logInfo("Browser enabled OTLP log");
          yield* flusher.flush;

          // Trigger hidden visibilitychange & pagehide flush hooks
          documentTarget.visibilityState = "hidden";
          documentTarget.dispatchEvent(new Event("visibilitychange"));
          windowTarget.dispatchEvent(new Event("pagehide"));
        }).pipe(
          Effect.provide(
            makeBrowserOtlpLayer({
              baseUrl: "http://localhost:3000/otlp",
              documentTarget,
              windowTarget,
            }).pipe(
              Layer.provide(
                ClientConfig.layerFromRecord({
                  VITE_OTLP_ENABLED: "true",
                  VITE_APP_VERSION: "1.2.3",
                }).pipe(Layer.orDie),
              ),
              Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fakeFetch)),
            ),
          ),
        );

        expect(fetchCalls.length).toBeGreaterThanOrEqual(1);
        const logCall = fetchCalls.find((call) => call.url.endsWith("/otlp/v1/logs"));
        expect(logCall).toBeDefined();
        expect(logCall?.keepalive).toBe(true);
      }),
  );

  it.effect(
    "installOtlpFlushListeners triggers flush on visibilitychange(hidden) and pagehide only",
    () =>
      Effect.gen(function* () {
        let flushCount = 0;
        const flusher: typeof OtlpExporter.Flusher.Service = {
          flush: Effect.sync(() => {
            flushCount += 1;
          }),
          register: () => Effect.void,
        };
        const services = yield* Effect.context<never>();
        const docTarget = Object.assign(new EventTarget(), { visibilityState: "visible" });
        const winTarget = new EventTarget();

        const dispose = installOtlpFlushListeners({
          flusher,
          services,
          documentTarget: docTarget,
          windowTarget: winTarget,
        });

        try {
          // visible -> should NOT flush
          docTarget.dispatchEvent(new Event("visibilitychange"));
          expect(flushCount).toBe(0);

          // hidden -> flushes
          docTarget.visibilityState = "hidden";
          docTarget.dispatchEvent(new Event("visibilitychange"));
          expect(flushCount).toBe(1);

          // pagehide -> flushes
          winTarget.dispatchEvent(new Event("pagehide"));
          expect(flushCount).toBe(2);
        } finally {
          dispose();
        }

        winTarget.dispatchEvent(new Event("pagehide"));
        expect(flushCount).toBe(2);
      }),
  );

  it.effect(
    "builds makeServerLoggerLayer for both production (JSON) and development (pretty)",
    () =>
      Effect.gen(function* () {
        yield* Effect.void.pipe(
          Effect.provide(
            makeServerLoggerLayer({ isProduction: true }).pipe(
              Layer.provide(ServerConfig.layerFromRecord({ LOG_LEVEL: "Info" }).pipe(Layer.orDie)),
            ),
          ),
        );
        yield* Effect.void.pipe(
          Effect.provide(
            makeServerLoggerLayer({ isProduction: false }).pipe(
              Layer.provide(ServerConfig.layerFromRecord({ LOG_LEVEL: "Debug" }).pipe(Layer.orDie)),
            ),
          ),
        );
      }),
  );
});
