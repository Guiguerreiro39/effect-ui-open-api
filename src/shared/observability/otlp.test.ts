import { describe, expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as OtlpExporter from "effect/observability/OtlpExporter";
import * as References from "effect/References";
import { ClientConfig } from "#shared/config/client";
import { ServerConfig } from "#shared/config/server";
import { effectUiCrashLoggerLayer } from "#shared/observability/error-reporting";
import {
  BROWSER_OTLP_BASE_URL,
  BROWSER_OTLP_MAX_BATCH_SIZE,
  installOtlpFlushListeners,
  makeBrowserOtlpLayer,
  makeServerLoggerLayer,
  makeServerObservabilityLayer,
  makeServerOtlpLayer,
  parseOtlpHeaders,
} from "#shared/observability/otlp";
import { emptyResponse, makeTestHttpClient } from "#test/fakes/http";
import { makeTestErrorReporter } from "#test/fakes/observability";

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
    "builds makeServerLoggerLayer preserving both consoleJson/consolePretty AND effectUiCrashLoggerLayer",
    () =>
      Effect.gen(function* () {
        const reporter = makeTestErrorReporter({ mergeWithExisting: false });
        const prodLayer = makeServerLoggerLayer({ isProduction: true }).pipe(
          Layer.provideMerge(reporter.layer),
          Layer.provide(ServerConfig.layerFromRecord({ LOG_LEVEL: "Info" }).pipe(Layer.orDie)),
        );

        yield* Effect.gen(function* () {
          const loggers = yield* Effect.withFiber((f) =>
            Effect.succeed(f.getRef(References.CurrentLoggers)),
          );
          expect(loggers.has(Logger.consoleJson)).toBe(true);
          expect(loggers.size).toBeGreaterThanOrEqual(2);

          yield* Effect.logError("boom-1", Cause.die(new Error("boom-1")));
          expect(reporter.reports().map((r) => r.error.message)).toEqual(["boom-1"]);
        }).pipe(Effect.provide(prodLayer));

        const devLayer = makeServerLoggerLayer({ isProduction: false }).pipe(
          Layer.provide(ServerConfig.layerFromRecord({ LOG_LEVEL: "Debug" }).pipe(Layer.orDie)),
        );
        yield* Effect.withFiber((f) => {
          expect(f.getRef(References.CurrentLoggers).size).toBeGreaterThanOrEqual(2);
          return Effect.void;
        }).pipe(Effect.provide(devLayer));
      }),
  );

  it.effect(
    "makeServerObservabilityLayer preserves consoleJson, crash bridge, OTLP log export, AND mounts a server ErrorReporter",
    () =>
      Effect.gen(function* () {
        const configuredHttp = makeTestHttpClient({
          "POST /v1/logs": () => emptyResponse(200),
          "POST /v1/traces": () => emptyResponse(200),
          "POST /v1/metrics": () => emptyResponse(200),
        });
        const extraReporter = makeTestErrorReporter({ mergeWithExisting: false });

        const serverObsLayer = makeServerObservabilityLayer({ isProduction: true }).pipe(
          Layer.provideMerge(extraReporter.layer),
          Layer.provide(
            ServerConfig.layerFromRecord({
              LOG_LEVEL: "Info",
              OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector.internal:4318",
            }).pipe(Layer.orDie),
          ),
          Layer.provide(configuredHttp.httpClientLayer),
        );

        yield* Effect.gen(function* () {
          const loggers = yield* Effect.withFiber((f) =>
            Effect.succeed(f.getRef(References.CurrentLoggers)),
          );
          const reporters = yield* Effect.withFiber((f) =>
            Effect.succeed(f.getRef(ErrorReporter.CurrentErrorReporters)),
          );
          expect(loggers.has(Logger.consoleJson)).toBe(true);
          // consoleJson + crashBridge + OTLP logger
          expect(loggers.size).toBeGreaterThanOrEqual(3);
          // extraReporter + production serverErrorReporterLayer
          expect(reporters.size).toBeGreaterThanOrEqual(2);

          yield* Effect.logInfo("Combined server log");
          yield* Effect.logError("Crash bridged", Cause.die(new Error("server-crash-1")));

          const flusher = yield* OtlpExporter.Flusher;
          yield* flusher.flush;
        }).pipe(Effect.provide(serverObsLayer));

        const requests = yield* configuredHttp.recorded();
        expect(requests.some((r) => r.pathname === "/v1/logs")).toBe(true);
        expect(extraReporter.reports().some((r) => r.error.message === "server-crash-1")).toBe(
          true,
        );
      }),
  );

  it.effect(
    "Tier 1 browser pipeline (effectUiCrashLoggerLayer over makeBrowserOtlpLayer) preserves BOTH OTLP export AND crash bridge",
    () =>
      Effect.gen(function* () {
        const fetchCalls: Array<string> = [];
        const fakeFetch: typeof globalThis.fetch = async (input) => {
          fetchCalls.push(
            typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
          );
          return new Response(null, { status: 200 });
        };
        const reporter = makeTestErrorReporter({ mergeWithExisting: false });
        const configLayer = ClientConfig.layerFromRecord({
          VITE_OTLP_ENABLED: "true",
        }).pipe(Layer.orDie);

        const tier1Layer = effectUiCrashLoggerLayer.pipe(
          Layer.provideMerge(
            makeBrowserOtlpLayer({ baseUrl: "http://localhost:3000/otlp" }).pipe(
              Layer.provide(configLayer),
            ),
          ),
          Layer.provideMerge(reporter.layer),
          Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fakeFetch)),
        );

        yield* Effect.gen(function* () {
          yield* Effect.logInfo("Browser Tier 1 OTLP log");
          yield* Effect.logError("Browser crash", Cause.die(new Error("browser-crash-1")));
          const flusher = yield* OtlpExporter.Flusher;
          yield* flusher.flush;
        }).pipe(Effect.provide(tier1Layer));

        expect(fetchCalls.some((url) => url.endsWith("/otlp/v1/logs"))).toBe(true);
        expect(reporter.reports().map((r) => r.error.message)).toEqual(["browser-crash-1"]);
      }),
  );
});
