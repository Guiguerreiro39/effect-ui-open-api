import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as Otlp from "effect/observability/Otlp";
import * as OtlpExporter from "effect/observability/OtlpExporter";
import * as References from "effect/References";
import { ClientConfig } from "#shared/config/client";
import { ServerConfig } from "#shared/config/server";
import {
  consoleErrorReporterLayer,
  effectUiCrashLoggerLayer,
  serverErrorReporterLayer,
} from "#shared/observability/error-reporting";

export const BROWSER_OTLP_BASE_URL = "/otlp";
export const BROWSER_OTLP_MAX_BATCH_SIZE = 64;

/**
 * Parses OTel `OTEL_EXPORTER_OTLP_HEADERS` (`key1=val1,key2=val2`, URI-component decoded)
 * into a header record. Returns `undefined` when empty or unset.
 */
export function parseOtlpHeaders(
  raw: string | undefined,
): Readonly<Record<string, string>> | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const headers: Record<string, string> = {};
  let count = 0;
  for (const segment of trimmed.split(",")) {
    const eqIndex = segment.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = segment.slice(0, eqIndex).trim();
    const rawValue = segment.slice(eqIndex + 1).trim();
    if (key.length === 0) {
      continue;
    }
    try {
      headers[key] = decodeURIComponent(rawValue);
    } catch {
      headers[key] = rawValue;
    }
    count += 1;
  }
  return count > 0 ? headers : undefined;
}

export interface ServerLoggerOptions {
  readonly isProduction: boolean;
}

/**
 * Tier-1 server `Logger` Layer (`ADR-0006`):
 * - JSON structured logs in production (`Logger.consoleJson`)
 * - Pretty logs in development (`Logger.consolePretty`)
 * - Minimum log level from `ServerConfig.logLevel`
 * - `@effect/ui` crash bridge (`effectUiCrashLoggerLayer`)
 */
export function makeServerLoggerLayer(
  options: ServerLoggerOptions,
): Layer.Layer<never, never, ServerConfig> {
  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* ServerConfig;
      const baseLogger = options.isProduction
        ? Logger.layer([Logger.consoleJson])
        : Logger.layer([Logger.consolePretty()]);
      const baseAndLevel = Layer.mergeAll(
        baseLogger,
        Layer.succeed(References.MinimumLogLevel, config.logLevel),
      );
      return effectUiCrashLoggerLayer.pipe(Layer.provideMerge(baseAndLevel));
    }),
  );
}

/**
 * Composed server observability Layer (`ADR-0006`) chaining:
 * 1. `makeServerLoggerLayer` (`consoleJson`/`consolePretty` + `MinimumLogLevel` + `effectUiCrashLoggerLayer`)
 * 2. `makeServerOtlpLayer` via `Layer.provideMerge` (preserving console + crash bridge loggers)
 * 3. Production `serverErrorReporterLayer` or dev `consoleErrorReporterLayer` via `Layer.provideMerge`
 */
export function makeServerObservabilityLayer(
  options: ServerLoggerOptions,
): Layer.Layer<OtlpExporter.Flusher, never, ServerConfig | HttpClient.HttpClient> {
  const loggerLayer = makeServerLoggerLayer(options);
  const withOtlp = makeServerOtlpLayer.pipe(Layer.provideMerge(loggerLayer));
  const reporterLayer = options.isProduction
    ? serverErrorReporterLayer({ mergeWithExisting: true })
    : consoleErrorReporterLayer({ mergeWithExisting: true });
  return reporterLayer.pipe(Layer.provideMerge(withOtlp));
}

/**
 * Tier-1 server `Otlp.layerJson` exporter (`ADR-0006`).
 * Activates automatically whenever `OTEL_EXPORTER_OTLP_ENDPOINT` is configured
 * (avoiding `Otlp.layerFromConfig`'s silent no-op without `OTEL_*_EXPORTER=otlp`).
 * Disables outbound span creation on the OTLP transport client to prevent span loops.
 */
export const makeServerOtlpLayer: Layer.Layer<
  OtlpExporter.Flusher,
  never,
  ServerConfig | HttpClient.HttpClient
> = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig;
    if (Option.isNone(config.otelExporterOtlpEndpoint)) {
      return OtlpExporter.layerFlusher;
    }

    const baseHttpClient = yield* HttpClient.HttpClient;
    const untracedClient = baseHttpClient.pipe(
      HttpClient.transformResponse(
        Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
      ),
    );
    const headers = parseOtlpHeaders(Option.getOrUndefined(config.otelExporterOtlpHeaders));

    return Otlp.layerJson({
      baseUrl: config.otelExporterOtlpEndpoint.value,
      ...(headers !== undefined ? { headers } : {}),
      resource: {
        serviceName: config.otelServiceName,
      },
      loggerMergeWithExisting: true,
    }).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, untracedClient)));
  }),
);

export interface VisibilityDocumentTarget extends EventTarget {
  readonly visibilityState?: string | undefined;
}

export interface InstallOtlpFlushListenersOptions {
  readonly flusher: typeof OtlpExporter.Flusher.Service;
  readonly services: Context.Context<never>;
  readonly documentTarget?: VisibilityDocumentTarget | undefined;
  readonly windowTarget?: EventTarget | undefined;
}

/**
 * Registers browser `visibilitychange` (`hidden`) and `pagehide` listeners
 * draining `OtlpExporter.Flusher.flush` before page unload (`ADR-0006`).
 */
export function installOtlpFlushListeners(options: InstallOtlpFlushListenersOptions): () => void {
  const docTarget =
    options.documentTarget ?? (typeof document !== "undefined" ? document : undefined);
  const winTarget = options.windowTarget ?? (typeof window !== "undefined" ? window : undefined);

  const triggerFlush = () => {
    try {
      Effect.runForkWith(options.services)(options.flusher.flush);
    } catch {
      // Never throw during pagehide/visibilitychange.
    }
  };

  const onVisibilityChange = () => {
    if (docTarget?.visibilityState === "hidden") {
      triggerFlush();
    }
  };

  const onPageHide = () => {
    triggerFlush();
  };

  docTarget?.addEventListener("visibilitychange", onVisibilityChange);
  winTarget?.addEventListener("pagehide", onPageHide);

  return () => {
    docTarget?.removeEventListener("visibilitychange", onVisibilityChange);
    winTarget?.removeEventListener("pagehide", onPageHide);
  };
}

export interface BrowserOtlpLayerOptions {
  readonly baseUrl?: string | undefined;
  readonly httpClientLayer?: Layer.Layer<HttpClient.HttpClient> | undefined;
  readonly documentTarget?: VisibilityDocumentTarget | undefined;
  readonly windowTarget?: EventTarget | undefined;
}

function resolveBrowserOtlpBaseUrl(override?: string): string {
  if (override !== undefined) {
    return override;
  }
  if (
    typeof window !== "undefined" &&
    typeof window.location?.origin === "string" &&
    window.location.origin.startsWith("http")
  ) {
    return `${window.location.origin}${BROWSER_OTLP_BASE_URL}`;
  }
  return BROWSER_OTLP_BASE_URL;
}

/**
 * Tier-1 browser `Otlp.layerJson` exporter (`ADR-0006`).
 * Opt-in strictly via `VITE_OTLP_ENABLED=true`:
 * - Targets same-origin `/otlp` (`OtlpProxy`)
 * - Sends requests with `{ keepalive: true }` and `maxBatchSize: 64` (64 KiB keepalive cap)
 * - Registers `visibilitychange` / `pagehide` flush listeners cleaned up on `Scope` close
 */
export function makeBrowserOtlpLayer(
  options: BrowserOtlpLayerOptions = {},
): Layer.Layer<OtlpExporter.Flusher, never, ClientConfig> {
  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* ClientConfig;
      if (!config.otlpEnabled) {
        return OtlpExporter.layerFlusher;
      }

      const activeFetch = yield* FetchHttpClient.Fetch;
      const fetchClientLayer = options.httpClientLayer ?? FetchHttpClient.layer;

      const untracedBrowserClientLayer = Layer.effect(
        HttpClient.HttpClient,
        Effect.gen(function* () {
          const client = yield* HttpClient.HttpClient;
          return client.pipe(
            HttpClient.transformResponse(
              Effect.provideService(FetchHttpClient.RequestInit, { keepalive: true }),
            ),
            HttpClient.transformResponse(Effect.provideService(FetchHttpClient.Fetch, activeFetch)),
            HttpClient.transformResponse(
              Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
            ),
          );
        }),
      ).pipe(Layer.provide(fetchClientLayer));

      const otlpLayer = Otlp.layerJson({
        baseUrl: resolveBrowserOtlpBaseUrl(options.baseUrl),
        maxBatchSize: BROWSER_OTLP_MAX_BATCH_SIZE,
        resource: {
          serviceName: config.ddService,
          serviceVersion: config.appVersion,
        },
        loggerMergeWithExisting: true,
      }).pipe(Layer.provide(untracedBrowserClientLayer));

      const flushHooksLayer = Layer.effectDiscard(
        Effect.gen(function* () {
          const flusher = yield* OtlpExporter.Flusher;
          const services = yield* Effect.context<never>();
          yield* Effect.acquireRelease(
            Effect.sync(() =>
              installOtlpFlushListeners({
                flusher,
                services,
                documentTarget: options.documentTarget,
                windowTarget: options.windowTarget,
              }),
            ),
            (dispose) => Effect.sync(dispose),
          );
        }),
      );

      return flushHooksLayer.pipe(Layer.provideMerge(otlpLayer));
    }),
  );
}
