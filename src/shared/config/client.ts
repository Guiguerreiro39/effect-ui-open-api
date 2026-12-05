import * as Config from "effect/Config";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Option from "effect/Option";

export const CLIENT_ENV_KEYS = [
  "VITE_API_URL",
  "VITE_APP_VERSION",
  "VITE_OTLP_ENABLED",
  "VITE_SENTRY_DSN",
  "VITE_SENTRY_TRACES_SAMPLE_RATE",
  "VITE_SENTRY_REPLAY_SAMPLE_RATE",
  "VITE_DD_APPLICATION_ID",
  "VITE_DD_CLIENT_TOKEN",
  "VITE_DD_SITE",
  "VITE_DD_SERVICE",
  "VITE_DD_SESSION_SAMPLE_RATE",
  "VITE_DD_REPLAY_SAMPLE_RATE",
] as const;

export type ClientEnvKey = (typeof CLIENT_ENV_KEYS)[number];

export type ClientEnvRecord = Partial<Record<ClientEnvKey, string | undefined>>;

export interface ClientConfigShape {
  readonly apiUrl: string;
  readonly appVersion: string;
  readonly otlpEnabled: boolean;
  readonly sentryDsn: Option.Option<string>;
  readonly sentryTracesSampleRate: number;
  readonly sentryReplaySampleRate: number;
  readonly ddApplicationId: Option.Option<string>;
  readonly ddClientToken: Option.Option<string>;
  readonly ddSite: string;
  readonly ddService: string;
  readonly ddSessionSampleRate: number;
  readonly ddReplaySampleRate: number;
}

export function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

function sanitizeEnvRecord(
  record: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  const sanitized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(record)) {
    sanitized[key] = value === "" ? undefined : value;
  }
  return sanitized;
}

const clientConfigDefinition = Config.all({
  apiUrl: Config.String("VITE_API_URL").pipe(
    Config.withDefault(""),
    Config.map(stripTrailingSlashes),
  ),
  appVersion: Config.String("VITE_APP_VERSION").pipe(Config.withDefault("0.0.0")),
  otlpEnabled: Config.Boolean("VITE_OTLP_ENABLED").pipe(Config.withDefault(false)),
  sentryDsn: Config.option(Config.NonEmptyString("VITE_SENTRY_DSN")),
  sentryTracesSampleRate: Config.Number("VITE_SENTRY_TRACES_SAMPLE_RATE").pipe(
    Config.withDefault(0.2),
  ),
  sentryReplaySampleRate: Config.Number("VITE_SENTRY_REPLAY_SAMPLE_RATE").pipe(
    Config.withDefault(0.1),
  ),
  ddApplicationId: Config.option(Config.NonEmptyString("VITE_DD_APPLICATION_ID")),
  ddClientToken: Config.option(Config.NonEmptyString("VITE_DD_CLIENT_TOKEN")),
  ddSite: Config.String("VITE_DD_SITE").pipe(Config.withDefault("datadoghq.com")),
  ddService: Config.String("VITE_DD_SERVICE").pipe(Config.withDefault("effect-ui-open-api-web")),
  ddSessionSampleRate: Config.Number("VITE_DD_SESSION_SAMPLE_RATE").pipe(Config.withDefault(100)),
  ddReplaySampleRate: Config.Number("VITE_DD_REPLAY_SAMPLE_RATE").pipe(Config.withDefault(20)),
});

function readStaticViteEnv(): ClientEnvRecord {
  const read = (value: string | boolean | undefined): string | undefined =>
    typeof value === "string" ? value : typeof value === "boolean" ? String(value) : undefined;

  return {
    VITE_API_URL: read(import.meta.env.VITE_API_URL),
    VITE_APP_VERSION: read(import.meta.env.VITE_APP_VERSION),
    VITE_OTLP_ENABLED: read(import.meta.env.VITE_OTLP_ENABLED),
    VITE_SENTRY_DSN: read(import.meta.env.VITE_SENTRY_DSN),
    VITE_SENTRY_TRACES_SAMPLE_RATE: read(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE),
    VITE_SENTRY_REPLAY_SAMPLE_RATE: read(import.meta.env.VITE_SENTRY_REPLAY_SAMPLE_RATE),
    VITE_DD_APPLICATION_ID: read(import.meta.env.VITE_DD_APPLICATION_ID),
    VITE_DD_CLIENT_TOKEN: read(import.meta.env.VITE_DD_CLIENT_TOKEN),
    VITE_DD_SITE: read(import.meta.env.VITE_DD_SITE),
    VITE_DD_SERVICE: read(import.meta.env.VITE_DD_SERVICE),
    VITE_DD_SESSION_SAMPLE_RATE: read(import.meta.env.VITE_DD_SESSION_SAMPLE_RATE),
    VITE_DD_REPLAY_SAMPLE_RATE: read(import.meta.env.VITE_DD_REPLAY_SAMPLE_RATE),
  };
}

export class ClientConfig extends Context.Service<ClientConfig, ClientConfigShape>()(
  "@app/ClientConfig",
) {
  static readonly load = Effect.fnUntraced(function* () {
    return yield* clientConfigDefinition;
  });

  static readonly layerFromRecord = (
    env: ClientEnvRecord,
  ): Layer.Layer<ClientConfig, Config.ConfigError> =>
    Layer.effect(
      ClientConfig,
      clientConfigDefinition.pipe(
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord(sanitizeEnvRecord(env)))),
      ),
    );

  static readonly layerBrowser: Layer.Layer<ClientConfig, Config.ConfigError> = Layer.effect(
    ClientConfig,
    Effect.suspend(() =>
      clientConfigDefinition.pipe(
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromEnvRecord(sanitizeEnvRecord(readStaticViteEnv())),
          ),
        ),
      ),
    ),
  );
}
