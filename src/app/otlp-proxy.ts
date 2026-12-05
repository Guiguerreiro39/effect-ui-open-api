import * as Effect from "effect/Effect";
import type * as HttpClient from "effect/http/HttpClient";
import type * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as OtlpProxy from "effect/observability/OtlpProxy";
import { ServerConfig } from "#shared/config/server";
import { parseOtlpHeaders } from "#shared/observability/otlp";

export const OTLP_PROXY_PREFIX = "/otlp";
export const OTLP_PROXY_MAX_BODY_SIZE = "1 MiB";

/**
 * Conditional same-origin browser OTLP proxy (`ADR-0006`):
 * - Mounts `POST /otlp/v1/{traces,logs,metrics}` ONLY when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
 * - Enforces `1 MiB` max body cap (`413`) and `application/json` / `application/x-protobuf` (`415`).
 * - Applies server-side `OTEL_EXPORTER_OTLP_HEADERS` last so browser callers cannot override them.
 * - Leaves routes unmounted (`404`) when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset.
 */
export function makeOtlpProxyRoutes(): Layer.Layer<
  never,
  never,
  HttpRouter.HttpRouter | HttpClient.HttpClient | ServerConfig
> {
  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* ServerConfig;
      if (Option.isNone(config.otelExporterOtlpEndpoint)) {
        return Layer.empty;
      }

      const headers = parseOtlpHeaders(Option.getOrUndefined(config.otelExporterOtlpHeaders));

      return OtlpProxy.layer({
        baseUrl: config.otelExporterOtlpEndpoint.value,
        ...(headers !== undefined ? { headers } : {}),
        prefix: OTLP_PROXY_PREFIX,
        maxBodySize: OTLP_PROXY_MAX_BODY_SIZE,
      });
    }),
  );
}
