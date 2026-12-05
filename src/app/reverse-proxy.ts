import * as Effect from "effect/Effect";
import * as Headers from "effect/http/Headers";
import * as HttpClient from "effect/http/HttpClient";
import type * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpMethod from "effect/http/HttpMethod";
import * as HttpRouter from "effect/http/HttpRouter";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import { applyApiHttpClientMiddleware } from "#shared/api/http-client";
import { ServerConfig } from "#shared/config/server";

const HOP_BY_HOP_HEADERS: ReadonlyArray<string> = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

const METHODS_WITHOUT_BODY = new Set(["GET", "HEAD", "OPTIONS"]);

function resolveRequestId(request: HttpServerRequest.HttpServerRequest): string {
  const incoming = request.headers["x-request-id"];
  if (typeof incoming === "string" && incoming.trim().length > 0) {
    return incoming.trim();
  }
  return `req_${crypto.randomUUID()}`;
}

function buildUpstreamRequestHeaders(
  incomingHeaders: Headers.Headers,
  targetHost: string,
  requestId: string,
): Headers.Headers {
  let headers = Headers.removeMany(incomingHeaders, [
    ...HOP_BY_HOP_HEADERS,
    "host",
    "b3",
    "content-length",
  ]);
  headers = Headers.set(headers, "host", targetHost);
  headers = Headers.set(headers, "x-request-id", requestId);
  return headers;
}

function buildDownstreamResponseHeaders(upstreamHeaders: Headers.Headers): {
  readonly headers: Headers.Headers;
  readonly isEventStream: boolean;
} {
  // Strip hop-by-hop headers AND `set-cookie` (comma-joined by Headers.fromInput);
  // discrete Set-Cookie headers are forwarded via `cookies: upstreamRes.cookies`.
  let headers = Headers.removeMany(upstreamHeaders, [...HOP_BY_HOP_HEADERS, "set-cookie"]);
  const contentType = upstreamHeaders["content-type"] ?? "";
  const isEventStream = contentType.toLowerCase().includes("text/event-stream");

  if (isEventStream) {
    headers = Headers.remove(headers, "content-length");
    headers = Headers.set(headers, "x-accel-buffering", "no");
    headers = Headers.set(headers, "cache-control", "no-cache");
  }

  return { headers, isEventStream };
}

function parseContentLength(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^\d+$/.test(raw)) {
    return undefined;
  }
  return Number(raw);
}

function shouldStreamRequestBody(request: HttpServerRequest.HttpServerRequest): boolean {
  if (METHODS_WITHOUT_BODY.has(request.method)) {
    return false;
  }
  const contentLength = parseContentLength(request.headers["content-length"]);
  const hasTransferEncoding = request.headers["transfer-encoding"] !== undefined;
  if (contentLength === 0 && !hasTransferEncoding) {
    return false;
  }
  if (request.method === "DELETE" && contentLength === undefined && !hasTransferEncoding) {
    return false;
  }
  return true;
}

const SUPPORTED_METHODS: ReadonlySet<HttpMethod.HttpMethod> = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "QUERY",
]);

function toHttpMethod(method: string): HttpMethod.HttpMethod {
  const upper = method.toUpperCase() as HttpMethod.HttpMethod;
  return SUPPORTED_METHODS.has(upper) ? upper : "GET";
}

function hasPathTraversalSegment(rawPath: string): boolean {
  const pathnameOnly = rawPath.split("?")[0]?.split("#")[0] ?? rawPath;
  if (pathnameOnly.includes("\\")) {
    return true;
  }
  const rawSegments = pathnameOnly.split("/");
  for (const segment of rawSegments) {
    if (segment === "." || segment === "..") {
      return true;
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return true;
    }
    if (decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) {
      return true;
    }
  }
  return false;
}

function isAllowedProxyPathname(pathname: string, basePrefix: string): boolean {
  const apiPrefix = `${basePrefix}/api`;
  const storagePrefix = `${basePrefix}/_storage`;
  return (
    pathname === apiPrefix ||
    pathname.startsWith(`${apiPrefix}/`) ||
    pathname === storagePrefix ||
    pathname.startsWith(`${storagePrefix}/`)
  );
}

function resolveValidatedTargetUrl(requestUrl: string, upstreamBaseUrl: URL): URL | undefined {
  if (!requestUrl.startsWith("/") || hasPathTraversalSegment(requestUrl)) {
    return undefined;
  }

  const basePrefix = upstreamBaseUrl.pathname.replace(/\/+$/, "");
  let targetUrl: URL;
  try {
    targetUrl = new URL(`${upstreamBaseUrl.origin}${basePrefix}${requestUrl}`);
  } catch {
    return undefined;
  }

  if (targetUrl.origin !== upstreamBaseUrl.origin) {
    return undefined;
  }

  if (!isAllowedProxyPathname(targetUrl.pathname, basePrefix)) {
    return undefined;
  }

  return targetUrl;
}

function proxyRequest(
  request: HttpServerRequest.HttpServerRequest,
  upstreamBaseUrl: URL,
  proxyClient: HttpClient.HttpClient.With<HttpClientError.HttpClientError, Scope.Scope>,
): Effect.Effect<HttpServerResponse.HttpServerResponse, never, Scope.Scope> {
  return Effect.gen(function* () {
    const requestId = resolveRequestId(request);
    const targetUrl = resolveValidatedTargetUrl(request.url, upstreamBaseUrl);
    if (targetUrl === undefined) {
      return HttpServerResponse.jsonUnsafe(
        {
          error: {
            code: "BAD_REQUEST",
            message: "Invalid proxy request path",
            requestId,
          },
        },
        {
          status: 400,
          headers: {
            "cache-control": "no-store",
            "x-request-id": requestId,
          },
        },
      );
    }

    const requestHeaders = buildUpstreamRequestHeaders(request.headers, targetUrl.host, requestId);

    let upstreamRequest = HttpClientRequest.make(toHttpMethod(request.method))(
      targetUrl.toString(),
    ).pipe(HttpClientRequest.setHeaders(requestHeaders));

    if (shouldStreamRequestBody(request)) {
      const contentType = request.headers["content-type"];
      const contentLength = parseContentLength(request.headers["content-length"]);
      upstreamRequest = HttpClientRequest.bodyStream(upstreamRequest, request.stream, {
        ...(contentType !== undefined ? { contentType } : {}),
        ...(contentLength !== undefined ? { contentLength } : {}),
      });
    }

    const upstreamRes = yield* proxyClient.execute(upstreamRequest);
    const { headers } = buildDownstreamResponseHeaders(upstreamRes.headers);

    if (request.method === "HEAD" || upstreamRes.status === 204 || upstreamRes.status === 304) {
      return HttpServerResponse.empty({
        status: upstreamRes.status,
        headers,
        cookies: upstreamRes.cookies,
      });
    }

    return HttpServerResponse.stream(upstreamRes.stream, {
      status: upstreamRes.status,
      headers,
      cookies: upstreamRes.cookies,
    });
  }).pipe(
    Effect.catchTag("HttpClientError", () => {
      const requestId = resolveRequestId(request);
      return Effect.succeed(
        HttpServerResponse.jsonUnsafe(
          {
            error: {
              code: "BAD_GATEWAY",
              message: "Upstream service unreachable",
              requestId,
            },
          },
          {
            status: 502,
            headers: {
              "cache-control": "no-store",
              "x-request-id": requestId,
            },
          },
        ),
      );
    }),
  );
}

const PROXY_PATHS = ["/api", "/api/*", "/_storage", "/_storage/*"] as const;

/**
 * Unbuffered streaming reverse proxy routes (`/api`, `/api/*`, `/_storage`, `/_storage/*`)
 * backed by `NodeHttpClient.layerUndici` (`ADR-0006`):
 * - Preserves discrete `Set-Cookie` headers via `cookies: upstreamRes.cookies`
 * - Emits proxy child `client` span with W3C `traceparent` only (`b3` stripped)
 * - Sets `X-Accel-Buffering: no` and `Cache-Control: no-cache` on `text/event-stream`
 * - Propagates `ClientAbort` fiber interruption via request `Scope` (`HttpClient.withScope`)
 * - Returns structured `502 Bad Gateway` JSON with `requestId` on transport failure
 */
export function makeReverseProxyRoutes(): Layer.Layer<
  never,
  never,
  HttpRouter.HttpRouter | ServerConfig | HttpClient.HttpClient
> {
  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* ServerConfig;
      const baseClient = yield* HttpClient.HttpClient;
      const tracedClient = HttpClient.withScope(
        applyApiHttpClientMiddleware(baseClient, { baseUrl: "" }),
      );

      const upstreamBaseUrl = new URL(config.apiInternalUrl);
      const routeLayers = PROXY_PATHS.map((path) =>
        HttpRouter.add("*", path, (request) =>
          proxyRequest(request, upstreamBaseUrl, tracedClient),
        ),
      );

      return Layer.mergeAll(routeLayers[0], routeLayers[1], routeLayers[2], routeLayers[3]);
    }),
  );
}
