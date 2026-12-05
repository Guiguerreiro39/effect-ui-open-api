import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import { CLIENT_ENV_KEYS, ClientConfig } from "#shared/config/client";
import { ServerConfig } from "#shared/config/server";

describe("ClientConfig", () => {
  it("exposes the exact 12 canonical VITE_* keys", () => {
    expect(CLIENT_ENV_KEYS).toEqual([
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
    ]);
  });

  it.effect("loads defaults and treats empty strings as missing", () =>
    Effect.gen(function* () {
      const config = yield* ClientConfig;
      expect(config.apiUrl).toBe("");
      expect(config.appVersion).toBe("0.0.0");
      expect(config.otlpEnabled).toBe(false);
      expect(Option.isNone(config.sentryDsn)).toBe(true);
      expect(config.sentryTracesSampleRate).toBe(0.2);
      expect(config.sentryReplaySampleRate).toBe(0.1);
      expect(Option.isNone(config.ddApplicationId)).toBe(true);
      expect(Option.isNone(config.ddClientToken)).toBe(true);
      expect(config.ddSite).toBe("datadoghq.com");
      expect(config.ddService).toBe("effect-ui-open-api-web");
      expect(config.ddSessionSampleRate).toBe(100);
      expect(config.ddReplaySampleRate).toBe(20);
    }).pipe(
      Effect.provide(
        ClientConfig.layerFromRecord({
          VITE_API_URL: "",
          VITE_APP_VERSION: "",
          VITE_OTLP_ENABLED: "",
          VITE_SENTRY_DSN: "",
          VITE_DD_APPLICATION_ID: "",
          VITE_DD_CLIENT_TOKEN: "",
        }),
      ),
    ),
  );

  it.effect("strips trailing slashes from VITE_API_URL and parses explicit values", () =>
    Effect.gen(function* () {
      const config = yield* ClientConfig;
      expect(config.apiUrl).toBe("https://api.example.com");
      expect(config.appVersion).toBe("1.2.3");
      expect(config.otlpEnabled).toBe(true);
      expect(Option.getOrUndefined(config.sentryDsn)).toBe("https://public@sentry.io/123");
      expect(config.sentryTracesSampleRate).toBe(0.5);
      expect(config.ddSessionSampleRate).toBe(50);
    }).pipe(
      Effect.provide(
        ClientConfig.layerFromRecord({
          VITE_API_URL: "https://api.example.com///",
          VITE_APP_VERSION: "1.2.3",
          VITE_OTLP_ENABLED: "true",
          VITE_SENTRY_DSN: "https://public@sentry.io/123",
          VITE_SENTRY_TRACES_SAMPLE_RATE: "0.5",
          VITE_DD_SESSION_SAMPLE_RATE: "50",
        }),
      ),
    ),
  );

  it.effect("fails fast with ConfigError on malformed values", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        Effect.provide(
          ClientConfig,
          ClientConfig.layerFromRecord({
            VITE_SENTRY_TRACES_SAMPLE_RATE: "not-a-number",
          }),
        ),
      );
      expect(Exit.isFailure(exit)).toBe(true);
    }),
  );
});

describe("ServerConfig", () => {
  it.effect(
    "loads defaults and resolves API base URL via API_INTERNAL_URL -> VITE_API_URL -> localhost:9999",
    () =>
      Effect.gen(function* () {
        const config = yield* ServerConfig;
        expect(config.host).toBe("0.0.0.0");
        expect(config.port).toBe(3000);
        expect(config.apiInternalUrl).toBe("http://localhost:9999");
        expect(config.ssrRenderBudgetMs).toBe(500);
        expect(Option.isNone(config.devtoolsLogUrl)).toBe(true);
        expect(Option.isNone(config.otelExporterOtlpEndpoint)).toBe(true);
        expect(config.otelServiceName).toBe("effect-ui-open-api-web");
        expect(Option.isNone(config.otelExporterOtlpHeaders)).toBe(true);
      }).pipe(Effect.provide(ServerConfig.layerFromRecord({}))),
  );

  it.effect("prefers API_INTERNAL_URL over VITE_API_URL and strips trailing slashes", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig;
      expect(config.apiInternalUrl).toBe("http://backend:9999");
      expect(config.port).toBe(4000);
      expect(Option.getOrUndefined(config.devtoolsLogUrl)).toBe("ws://127.0.0.1:4774");
      expect(Option.getOrUndefined(config.otelExporterOtlpEndpoint)).toBe("http://otel:4318");
    }).pipe(
      Effect.provide(
        ServerConfig.layerFromRecord({
          PORT: "4000",
          API_INTERNAL_URL: "http://backend:9999/",
          VITE_API_URL: "https://public.example.com/",
          DEVTOOLS_LOG_URL: "ws://127.0.0.1:4774",
          OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel:4318/",
        }),
      ),
    ),
  );

  it.effect("falls back to VITE_API_URL when API_INTERNAL_URL is empty", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig;
      expect(config.apiInternalUrl).toBe("https://public.example.com");
    }).pipe(
      Effect.provide(
        ServerConfig.layerFromRecord({
          API_INTERNAL_URL: "",
          VITE_API_URL: "https://public.example.com//",
        }),
      ),
    ),
  );

  it.effect("fails fast on malformed PORT", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        Effect.provide(
          ServerConfig,
          ServerConfig.layerFromRecord({
            PORT: "99999",
          }),
        ),
      );
      expect(Exit.isFailure(exit)).toBe(true);
    }),
  );
});
