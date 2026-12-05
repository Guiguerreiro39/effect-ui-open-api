import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as UrlParams from "effect/http/UrlParams";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";

export interface RecordedHttpRequest {
  readonly method: string;
  readonly url: string;
  readonly pathname: string;
  readonly searchParams: URLSearchParams;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

export interface TestHttpRequestContext extends RecordedHttpRequest {
  readonly request: HttpClientRequest.HttpClientRequest;
}

export type TestHttpResponseResult =
  | Response
  | HttpClientResponse.HttpClientResponse
  | Effect.Effect<
      Response | HttpClientResponse.HttpClientResponse,
      HttpClientError.HttpClientError
    >;

function isHttpClientResponse(
  value: Response | HttpClientResponse.HttpClientResponse,
): value is HttpClientResponse.HttpClientResponse {
  return HttpClientResponse.TypeId in value;
}

export type TestHttpRouteHandler = (context: TestHttpRequestContext) => TestHttpResponseResult;

export interface TestHttpRouteRule {
  readonly label: string;
  readonly match: (context: TestHttpRequestContext) => boolean;
  readonly handle: TestHttpRouteHandler;
}

export type TestHttpRoutes =
  | Readonly<Record<string, TestHttpRouteHandler>>
  | ReadonlyArray<TestHttpRouteRule>;

export interface TestHttpRecorderShape {
  readonly recorded: () => Effect.Effect<ReadonlyArray<RecordedHttpRequest>>;
  readonly clear: () => Effect.Effect<void>;
}

export class TestHttpRecorder extends Context.Service<TestHttpRecorder, TestHttpRecorderShape>()(
  "@test/TestHttpRecorder",
) {}

export interface TestHttpClientHandle {
  readonly client: HttpClient.HttpClient;
  readonly httpClientLayer: Layer.Layer<HttpClient.HttpClient>;
  readonly recorderLayer: Layer.Layer<TestHttpRecorder>;
  readonly recorded: () => Effect.Effect<ReadonlyArray<RecordedHttpRequest>>;
  readonly clear: () => Effect.Effect<void>;
  readonly addRoute: (
    keyOrRule: string | TestHttpRouteRule,
    handler?: TestHttpRouteHandler,
  ) => void;
}

function parseBody(body: HttpBody.HttpBody): unknown {
  switch (body._tag) {
    case "Empty":
      return undefined;
    case "Uint8Array": {
      const text = new TextDecoder().decode(body.body);
      if (body.contentType.includes("json")) {
        try {
          return JSON.parse(text);
        } catch {
          return text;
        }
      }
      return text;
    }
    case "FormData":
      return body.formData;
    case "Raw":
      return body.body;
    case "Stream":
      return body.stream;
  }
}

function parseRequestUrl(request: HttpClientRequest.HttpClientRequest): {
  readonly url: string;
  readonly pathname: string;
  readonly searchParams: URLSearchParams;
} {
  const parsed = new URL(request.url, "http://test.local");
  const paramString = UrlParams.toString(request.urlParams);
  if (paramString.length > 0) {
    const extra = new URLSearchParams(paramString);
    extra.forEach((value, key) => {
      parsed.searchParams.append(key, value);
    });
  }

  const isRelative = !/^https?:\/\//i.test(request.url);
  const query = parsed.search;
  const fullUrl = isRelative ? `${parsed.pathname}${query}` : parsed.toString();

  return {
    url: fullUrl,
    pathname: parsed.pathname,
    searchParams: parsed.searchParams,
  };
}

function normalizeRules(routes: TestHttpRoutes | undefined): Array<TestHttpRouteRule> {
  if (routes === undefined) {
    return [];
  }
  if (Array.isArray(routes)) {
    return [...routes];
  }
  return Object.entries(routes).map(([key, handle]) => routeKeyToRule(key, handle));
}

function routeKeyToRule(key: string, handle: TestHttpRouteHandler): TestHttpRouteRule {
  const trimmed = key.trim();
  const spaceIdx = trimmed.indexOf(" ");
  if (spaceIdx === -1) {
    return {
      label: trimmed,
      match: (ctx) => ctx.pathname === trimmed,
      handle,
    };
  }
  const method = trimmed.slice(0, spaceIdx).toUpperCase();
  const expectedPath = trimmed.slice(spaceIdx + 1).trim();
  return {
    label: `${method} ${expectedPath}`,
    match: (ctx) => ctx.method.toUpperCase() === method && ctx.pathname === expectedPath,
    handle,
  };
}

export function jsonResponse(body: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new Response(JSON.stringify(body), {
    ...init,
    status: init?.status ?? 200,
    headers,
  });
}

export function textResponse(body: string, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type")) {
    headers.set("content-type", "text/plain; charset=utf-8");
  }
  return new Response(body, {
    ...init,
    status: init?.status ?? 200,
    headers,
  });
}

export function emptyResponse(status = 204, headers?: HeadersInit): Response {
  return new Response(null, { status, ...(headers !== undefined ? { headers } : {}) });
}

export function binaryResponse(bytes: Uint8Array, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type")) {
    headers.set("content-type", "application/octet-stream");
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Response(copy, {
    ...init,
    status: init?.status ?? 200,
    headers,
  });
}

export function transportError(
  request: HttpClientRequest.HttpClientRequest,
  description: string,
): Effect.Effect<never, HttpClientError.HttpClientError> {
  return Effect.fail(
    new HttpClientError.HttpClientError({
      reason: new HttpClientError.TransportError({ request, description }),
    }),
  );
}

/**
 * Browser-safe, fail-closed `TestHttpClient` (`ADR-0007`).
 * Plugs underneath `ApiHttpClient`'s real middleware so tests execute real URL resolution,
 * `X-Request-Id`, W3C `traceparent` (zero `b3`), `ApiClient`, and error normalization
 * while failing loudly on any unregistered `METHOD /path`.
 */
export function makeTestHttpClient(initialRoutes?: TestHttpRoutes): TestHttpClientHandle {
  const rules = normalizeRules(initialRoutes);
  const recordedRef = Ref.makeUnsafe<ReadonlyArray<RecordedHttpRequest>>([]);

  const client: HttpClient.HttpClient = HttpClient.makeWith<
    never,
    never,
    HttpClientError.HttpClientError,
    never
  >(
    (requestEffect) =>
      Effect.flatMap(requestEffect, (request) =>
        Effect.gen(function* () {
          const { url, pathname, searchParams } = parseRequestUrl(request);
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(request.headers)) {
            if (typeof v === "string") {
              headers[k.toLowerCase()] = v;
            }
          }

          const record: RecordedHttpRequest = {
            method: request.method,
            url,
            pathname,
            searchParams,
            headers,
            body: parseBody(request.body),
          };

          yield* Ref.update(recordedRef, (prev) => [...prev, record]);

          const context: TestHttpRequestContext = { ...record, request };
          const matched = rules.find((rule) => rule.match(context));
          if (matched === undefined) {
            const registered =
              rules.length > 0 ? rules.map((r) => r.label).join(", ") : "(none registered)";
            return yield* transportError(
              request,
              `Unhandled TestHttpClient request: ${request.method} ${pathname}. Registered routes: ${registered}`,
            );
          }

          const result = matched.handle(context);
          const resolved = Effect.isEffect(result) ? yield* result : result;
          return isHttpClientResponse(resolved)
            ? resolved
            : HttpClientResponse.fromWeb(request, resolved);
        }),
      ),
    Effect.succeed,
  );

  const recorded = () => Ref.get(recordedRef);
  const clear = () => Ref.set(recordedRef, []);

  return {
    client,
    httpClientLayer: Layer.succeed(HttpClient.HttpClient, client),
    recorderLayer: Layer.succeed(TestHttpRecorder, { recorded, clear }),
    recorded,
    clear,
    addRoute: (keyOrRule, handler) => {
      if (typeof keyOrRule === "string") {
        if (handler === undefined) {
          throw new Error(`addRoute("${keyOrRule}") requires a handler function.`);
        }
        rules.unshift(routeKeyToRule(keyOrRule, handler));
      } else {
        rules.unshift(keyOrRule);
      }
    },
  };
}
