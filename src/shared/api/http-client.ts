import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { constTrue } from "effect/Function";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import type * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpTraceContext from "effect/http/HttpTraceContext";
import * as Layer from "effect/Layer";
import * as References from "effect/References";
import * as Tracer from "effect/Tracer";
import { ClientConfig, stripTrailingSlashes } from "#shared/config/client";
import { ServerConfig } from "#shared/config/server";

export interface ForwardedRequestHeaders {
  readonly cookie?: string | undefined;
  readonly authorization?: string | undefined;
  readonly origin?: string | undefined;
  readonly requestId?: string | undefined;
}

export interface ApiHttpClientMiddlewareOptions {
  readonly baseUrl: string;
  readonly forwardedHeaders?: ForwardedRequestHeaders | undefined;
}

const ABSOLUTE_URL_PATTERN = /^https?:\/\//i;

function isAbsoluteUrl(url: string): boolean {
  return ABSOLUTE_URL_PATTERN.test(url);
}

function nonEmpty(value: string | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function preprocessApiRequest(
  request: HttpClientRequest.HttpClientRequest,
  normalizedBaseUrl: string,
  forwarded: ForwardedRequestHeaders | undefined,
): HttpClientRequest.HttpClientRequest {
  let next = request;

  if (normalizedBaseUrl.length > 0 && !isAbsoluteUrl(next.url)) {
    next = HttpClientRequest.prependUrl(next, normalizedBaseUrl);
  }

  // Strip B3 propagation header per ADR-0006 (W3C traceparent only).
  next = HttpClientRequest.removeHeader(next, "b3");

  const existingRequestId = nonEmpty(next.headers["x-request-id"]);
  if (existingRequestId === undefined) {
    const requestId = nonEmpty(forwarded?.requestId) ?? `req_${crypto.randomUUID()}`;
    next = HttpClientRequest.setHeader(next, "X-Request-Id", requestId);
  }

  const cookie = nonEmpty(forwarded?.cookie);
  if (cookie !== undefined && nonEmpty(next.headers.cookie) === undefined) {
    next = HttpClientRequest.setHeader(next, "cookie", cookie);
  }

  const authorization = nonEmpty(forwarded?.authorization);
  if (authorization !== undefined && nonEmpty(next.headers.authorization) === undefined) {
    next = HttpClientRequest.setHeader(next, "authorization", authorization);
  }

  const origin = nonEmpty(forwarded?.origin);
  if (origin !== undefined && nonEmpty(next.headers.origin) === undefined) {
    next = HttpClientRequest.setHeader(next, "origin", origin);
  }

  return next;
}

/**
 * Wraps any base `HttpClient` (`FetchHttpClient`, `NodeHttpClient.layerUndici`, or `TestHttpClient`)
 * with `ADR-0002` / `ADR-0006` middleware:
 * - Prepends base URL with trailing slashes stripped (preserving absolute URLs)
 * - Preserves or generates `X-Request-Id`
 * - Forwards per-request SSR headers (`cookie`, `authorization`, `origin`) when supplied
 * - Emits a single `client` span and propagates W3C `traceparent` ONLY (`b3` stripped)
 * - Applies NO global retry and NO global request timeout
 */
export function applyApiHttpClientMiddleware<E = HttpClientError.HttpClientError, R = never>(
  baseClient: HttpClient.HttpClient.With<E, R>,
  options: ApiHttpClientMiddlewareOptions,
): HttpClient.HttpClient.With<E, R> {
  const normalizedBaseUrl = stripTrailingSlashes(options.baseUrl);
  const forwarded = options.forwardedHeaders;

  return HttpClient.makeWith<never, never, E, R>(
    (requestEffect) =>
      Effect.flatMap(requestEffect, (request) =>
        Effect.withFiber((fiber) => {
          const tracerDisabled =
            !fiber.getRef(References.TracerEnabled) ||
            fiber.getRef(Tracer.DisablePropagation) ||
            fiber.getRef(HttpClient.TracerDisabledWhen)(request);

          const executeWithoutBaseTracing = (
            finalRequest: HttpClientRequest.HttpClientRequest,
          ): Effect.Effect<HttpClientResponse.HttpClientResponse, E, R> =>
            baseClient
              .execute(finalRequest)
              .pipe(Effect.provideService(HttpClient.TracerDisabledWhen, constTrue));

          if (tracerDisabled) {
            return executeWithoutBaseTracing(HttpClientRequest.removeHeader(request, "b3"));
          }

          const spanName = fiber.getRef(HttpClient.SpanNameGenerator)(request, {
            template: undefined,
          });
          const propagateTrace = fiber.getRef(HttpClient.TracerPropagationEnabled);

          return Effect.useSpan(spanName, { kind: "client" }, (span) => {
            span.attribute("http.request.method", request.method);
            span.attribute("url.full", request.url);

            let tracedRequest = HttpClientRequest.removeHeader(request, "b3");
            if (propagateTrace) {
              const { traceparent } = HttpTraceContext.toHeaders(span);
              if (traceparent !== undefined) {
                tracedRequest = HttpClientRequest.setHeader(
                  tracedRequest,
                  "traceparent",
                  traceparent,
                );
              }
            }

            return Effect.withParentSpan(
              Effect.tap(executeWithoutBaseTracing(tracedRequest), (response) =>
                Effect.sync(() => {
                  span.attribute("http.response.status_code", response.status);
                }),
              ),
              span,
              { captureStackTrace: false },
            );
          });
        }),
      ),
    (request) => Effect.succeed(preprocessApiRequest(request, normalizedBaseUrl, forwarded)),
  );
}

/**
 * Browser `FetchHttpClient` Layer configured with `credentials: "include"`.
 */
export const BrowserFetchHttpClientLayer: Layer.Layer<HttpClient.HttpClient> =
  FetchHttpClient.layer.pipe(
    Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { credentials: "include" })),
  );

/**
 * Canonical traced `ApiHttpClient` Effect `Service` (`ADR-0002`, `ADR-0006`).
 * Used uniformly by `ApiClient`, `AuthClient`, and SSE streams.
 */
export class ApiHttpClient extends Context.Service<ApiHttpClient, HttpClient.HttpClient>()(
  "@app/ApiHttpClient",
) {
  /**
   * Wraps any provided `HttpClient.HttpClient` with `ClientConfig.apiUrl` middleware.
   * Used by both browser boot and `makeAppTestLayer` (with `TestHttpClient` underneath).
   */
  static readonly layerClient: Layer.Layer<
    ApiHttpClient,
    never,
    HttpClient.HttpClient | ClientConfig
  > = Layer.effect(
    ApiHttpClient,
    Effect.gen(function* () {
      const base = yield* HttpClient.HttpClient;
      const config = yield* ClientConfig;
      return applyApiHttpClientMiddleware(base, { baseUrl: config.apiUrl });
    }),
  );

  /**
   * Browser production Layer: `FetchHttpClient` with `credentials: "include"` +
   * `ClientConfig.apiUrl` middleware.
   */
  static readonly layerBrowser: Layer.Layer<ApiHttpClient, never, ClientConfig> =
    ApiHttpClient.layerClient.pipe(Layer.provide(BrowserFetchHttpClientLayer));

  /**
   * Per-request SSR Layer: wraps the shared pooled `HttpClient.HttpClient`
   * (`NodeHttpClient.layerUndici`) with `ServerConfig.apiInternalUrl` and strictly
   * per-request forwarded headers (`cookie`, `authorization`, `origin`, `x-request-id`).
   */
  static readonly layerServerRequest = (
    forwardedHeaders: ForwardedRequestHeaders,
  ): Layer.Layer<ApiHttpClient, never, HttpClient.HttpClient | ServerConfig> =>
    Layer.effect(
      ApiHttpClient,
      Effect.gen(function* () {
        const base = yield* HttpClient.HttpClient;
        const config = yield* ServerConfig;
        return applyApiHttpClientMiddleware(base, {
          baseUrl: config.apiInternalUrl,
          forwardedHeaders,
        });
      }),
    );
}
