import * as Config from "effect/Config";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import type * as LogLevel from "effect/LogLevel";
import * as Option from "effect/Option";
import { stripTrailingSlashes } from "./client.ts";

export interface ServerConfigShape {
  readonly host: string;
  readonly port: number;
  readonly apiInternalUrl: string;
  readonly ssrRenderBudgetMs: number;
  readonly logLevel: LogLevel.LogLevel;
  readonly devtoolsLogUrl: Option.Option<string>;
  readonly otelExporterOtlpEndpoint: Option.Option<string>;
  readonly otelServiceName: string;
  readonly otelExporterOtlpHeaders: Option.Option<string>;
}

const DEFAULT_API_INTERNAL_URL = "http://localhost:9999";

function sanitizeEnvRecord(
  record: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  const sanitized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(record)) {
    sanitized[key] = value === "" ? undefined : value;
  }
  return sanitized;
}

const serverConfigDefinition = Config.all({
  host: Config.NonEmptyString("HOST").pipe(Config.withDefault("0.0.0.0")),
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
  rawApiInternalUrl: Config.option(Config.NonEmptyString("API_INTERNAL_URL")),
  rawViteApiUrl: Config.option(Config.NonEmptyString("VITE_API_URL")),
  ssrRenderBudgetMs: Config.Int("SSR_RENDER_BUDGET_MS").pipe(Config.withDefault(500)),
  logLevel: Config.LogLevel("LOG_LEVEL").pipe(
    Config.withDefault(process.env.NODE_ENV === "production" ? "Info" : "Debug"),
  ),
  devtoolsLogUrl: Config.option(Config.NonEmptyString("DEVTOOLS_LOG_URL")),
  otelExporterOtlpEndpoint: Config.option(
    Config.NonEmptyString("OTEL_EXPORTER_OTLP_ENDPOINT"),
  ).pipe(Config.map(Option.map(stripTrailingSlashes))),
  otelServiceName: Config.NonEmptyString("OTEL_SERVICE_NAME").pipe(
    Config.withDefault("effect-ui-open-api-web"),
  ),
  otelExporterOtlpHeaders: Config.option(Config.NonEmptyString("OTEL_EXPORTER_OTLP_HEADERS")),
}).pipe(
  Config.map((raw): ServerConfigShape => {
    const resolvedApiUrl = Option.getOrElse(
      Option.orElse(raw.rawApiInternalUrl, () => raw.rawViteApiUrl),
      () => DEFAULT_API_INTERNAL_URL,
    );
    return {
      host: raw.host,
      port: raw.port,
      apiInternalUrl: stripTrailingSlashes(resolvedApiUrl),
      ssrRenderBudgetMs: raw.ssrRenderBudgetMs,
      logLevel: raw.logLevel,
      devtoolsLogUrl: raw.devtoolsLogUrl,
      otelExporterOtlpEndpoint: raw.otelExporterOtlpEndpoint,
      otelServiceName: raw.otelServiceName,
      otelExporterOtlpHeaders: raw.otelExporterOtlpHeaders,
    };
  }),
);

function buildNodeEnvProvider(): Effect.Effect<
  ConfigProvider.ConfigProvider,
  never,
  FileSystem.FileSystem
> {
  return Effect.gen(function* () {
    const envProvider = ConfigProvider.fromEnvRecord(sanitizeEnvRecord(process.env));
    const dotEnvProvider = yield* ConfigProvider.fromDotEnv({ path: ".env" }).pipe(
      Effect.catch(() => Effect.succeed(ConfigProvider.fromEnvRecord({}))),
    );
    return ConfigProvider.orElse(envProvider, dotEnvProvider);
  });
}

export class ServerConfig extends Context.Service<ServerConfig, ServerConfigShape>()(
  "@app/ServerConfig",
) {
  static readonly layerFromRecord = (
    env: Readonly<Record<string, string | undefined>>,
  ): Layer.Layer<ServerConfig, Config.ConfigError> =>
    Layer.effect(
      ServerConfig,
      serverConfigDefinition.pipe(
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord(sanitizeEnvRecord(env)))),
      ),
    );

  static readonly layerNode: Layer.Layer<ServerConfig, Config.ConfigError, FileSystem.FileSystem> =
    Layer.effect(
      ServerConfig,
      Effect.gen(function* () {
        const provider = yield* buildNodeEnvProvider();
        return yield* serverConfigDefinition.pipe(Effect.provide(ConfigProvider.layer(provider)));
      }),
    );
}
