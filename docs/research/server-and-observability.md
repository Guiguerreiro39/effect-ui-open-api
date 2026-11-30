# Research: Effect v4 `HttpServer` SSR Reverse Proxy & Effect-Native Observability

> **Scope**: Primary-source investigation for replacing `tanstack-open-api`'s hand-rolled Node production server (`server.mjs`), Docker runtime (`Dockerfile`), React 19 error hooks (`src/client.tsx`), and imperative `ObservabilityPort` (`src/shared/observability/*`) with Effect v4 (`4.1.7`) and `@effect/ui` primitives.
>
> **Status**: Wayfinder Research ([Guiguerreiro39/effect-ui-open-api#5](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/5))

---

## Executive Summary & Key Surprises

1. **Effect v4 is GA (`4.1.7`) in `Effect-TS/effect`, and HTTP + OTLP moved into `effect` core**:
   - `effect`, `@effect/platform-node`, and `@effect/opentelemetry` are all published at `4.1.7` from [`Effect-TS/effect`](https://github.com/Effect-TS/effect) (`Effect-TS/effect-smol` stopped at `4.0.0-beta.98`).
   - HTTP server/client modules are **no longer** at `effect/unstable/httpserver`; they live at **`effect/http`** (`HttpServer`, `HttpRouter`, `HttpStaticServer`, `HttpMiddleware`, `HttpClient`, `HttpTraceContext`, `HttpEffect`).
   - Effect v4 ships **zero-OTel-SDK OTLP exporters AND a built-in same-origin browser OTLP proxy** inside **`effect/observability`** (`Otlp`, `OtlpTracer`, `OtlpLogger`, `OtlpMetrics`, `OtlpProxy`, `OtlpExporter`, `PrometheusMetrics`), plus a core **`effect/ErrorReporter`** module automatically wired into `HttpEffect`.
   - `@effect/opentelemetry@4.1.7` targets OpenTelemetry JS SDK **v3** (`@opentelemetry/sdk-trace >=3.0.0`, unified across `NodeSdk` and `WebSdk`).
2. **`@effect/ui` is not published to npm yet** (`npm view @effect/ui` returns `404`; `packages/ui/package.json` in [`Effect-TS/ui`](https://github.com/Effect-TS/ui) is at `0.0.0`, peer-depending on `effect: "^4.1.4"`).
3. **Critical SSR isolation gotcha**: `@effect/ui/html/HtmlServerHttp`'s `layerHttp` captures provided services **once at server startup** and shares them across all requests. Authenticated SSR (forwarding per-request `cookie`/`authorization` headers) **must** call `HtmlServer.renderToHtml` inside a custom per-request `HttpRouter` handler rather than `layerHttp`.
4. **Critical reverse-proxy gotchas**:
   - Use **`NodeHttpClient.layerUndici`** (which sets `bodyTimeout: 0` for SSE and does **not** auto-decompress), **never** `FetchHttpClient.layer` (whose auto-decompression leaves stale `content-length` headers that fail `NodeHttpServer`'s `strictContentLength = true`).
   - Strip `set-cookie` from forwarded `HttpClientResponse.headers` (which comma-joins repeated headers) and pass `cookies: upstreamResponse.cookies` to `HttpServerResponse.stream` to preserve multiple `Set-Cookie` headers intact.
5. **Critical `@effect/ui` error-hook gap**: `@effect/ui` does **not** wire `effect/ErrorReporter` or browser `window.onerror`/`unhandledrejection`. Component defects route through `Effect.logError("${path} failed in ${where}", cause)` (plus `Rendered.failures` during SSR) and framework warnings route through `Query.Problems`. Bridging `Effect.logError` causes into `ErrorReporter` + inspecting `Rendered.failures` + attaching global browser listeners gives complete defect coverage.
6. **Recommended observability architecture**: Make **Effect-native observability** (`Logger`, `Tracer`, `Metric`, `ErrorReporter`, `effect/observability` `Otlp` + server-side `OtlpProxy` at `/otlp`) the canonical default, and retain **lazy-loaded optional browser adapters** for Sentry/Datadog strictly for capabilities OTLP lacks (Session Replay, minified stack source-map symbolication, and turnkey RUM/Web Vitals).

---

## 1. Package & Version Baseline (Primary Sources)

Verified against the npm registry (`npm view`) and upstream source repositories:

| Package | Latest npm Version | Source Repo & Directory | Notes |
| --- | --- | --- | --- |
| `effect` | `4.1.7` | [`Effect-TS/effect/packages/effect`](https://github.com/Effect-TS/effect/blob/main/packages/effect/package.json) | Exports `./http`, `./http-api`, `./observability`, `./ErrorReporter`, `./Cause`, `./Logger`, `./Tracer`, `./Metric`. |
| `@effect/platform-node` | `4.1.7` | [`Effect-TS/effect/packages/platform/node`](https://github.com/Effect-TS/effect/tree/main/packages/platform/node) | Exports `NodeHttpServer`, `NodeHttpClient` (`layerUndici`, `layerNodeHttp`, `layerFetch`), `NodeRuntime`, `NodeServices`. Requires `node >= 22.19.0`. |
| `@effect/opentelemetry` | `4.1.7` | [`Effect-TS/effect/packages/opentelemetry`](https://github.com/Effect-TS/effect/blob/main/packages/opentelemetry/package.json) | Bridges Effect to OTel JS SDK **v3** (`@opentelemetry/sdk-trace >=3.0.0`, `sdk-logs >=3.0.0`, `sdk-metrics >=3.0.0`, `resources >=3.0.0`) via `NodeSdk` and `WebSdk`. |
| `@effect/ui` | *Not on npm (`404`)* | [`Effect-TS/ui/packages/ui`](https://github.com/Effect-TS/ui/blob/main/packages/ui/package.json) | `version: "0.0.0"`, `peerDependencies: { effect: "^4.1.4" }`. Exports `.`, `./html`, `./html/HtmlServerHttp`, `./html/HtmlServerVite`, `./testing`, `./html/testing`. |

---

## 2. Replacing `server.mjs` with Effect v4 `NodeHttpServer` (`effect/http` + `@effect/platform-node`)

In `tanstack-open-api`, [`server.mjs`](https://github.com/Guiguerreiro39/tanstack-open-api/blob/main/server.mjs) implements five responsibilities in 358 lines of raw `node:http`:
1. `GET /health` JSON readiness probe (`no-cache, no-store, must-revalidate`)
2. Streaming reverse proxy for `/api/*` and `/_storage/*` to `API_INTERNAL_URL` (preserving headers, multi-`Set-Cookie`, binary uploads/downloads, abort propagation, `502 Bad Gateway`, and `X-Accel-Buffering: no` for `text/event-stream`)
3. Static file serving from `dist/client` with directory-traversal protection, immutable `Cache-Control` for `/assets/*`, and `no-cache` for root static files
4. SSR fallback rendering per request
5. Graceful `SIGTERM`/`SIGINT` connection draining (10s grace period)

Effect v4's `effect/http` + `@effect/platform-node` covers all five declaratively, with several important primary-source caveats documented below.

### 2.1 Per-Request `@effect/ui/html` SSR with Zero Cross-Request Leakage

Primary sources:
- [`Effect-TS/ui/packages/ui/src/html/HtmlServer.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/html/HtmlServer.ts)
- [`Effect-TS/ui/packages/ui/src/html/HtmlServerHttp.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/html/HtmlServerHttp.ts)
- [`Effect-TS/ui/packages/ui/src/html/HtmlServerVite.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/html/HtmlServerVite.ts)
- [`Effect-TS/ui/packages/ui/src/Renderer.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/Renderer.ts)
- [`Effect-TS/ui/ai-docs/src/10_ui/40_server-rendering.ts`](https://github.com/Effect-TS/ui/blob/main/ai-docs/src/10_ui/40_server-rendering.ts)

**How `HtmlServer.renderToHtml` works**:
- Calls `runtime.prerender(...)` with a fresh **per-request query cache** and fresh root `Scope`.
- Runs `init`, `update`, `view`, builds component-provided Layers (unless opted out with `Component.provide(C, layer, { server: false })`), and executes query-watch Subscriptions once per key up to `budget` (default `"500 millis"`).
- Runs **zero `Command`s**, zero non-query `Subscription`s, and zero `onMount` work on the server.
- Waits until no Layer/query is in flight or `budget` expires (interrupting overdue fetches so the client fetches them), serializes the DOM and settled cache once, **closes every Scope**, and returns `Rendered<Model>`:
  ```ts
  interface Rendered<out Model> {
    readonly html: string
    readonly state: Renderer.State
    readonly model: Model | undefined
    readonly failures: ReadonlyArray<Renderer.ServerFailure>
    readonly head: string
    readonly htmlAttributes: string
    readonly bodyAttributes: string
  }
  ```
- `HtmlServer.document(template, rendered)` injects `htmlAttributes`, `bodyAttributes`, `head`, `<!--app-html-->`, and `<script type="application/json" id="state">${HtmlServer.serializeState(state)}</script>` (escaping `<`, `\u2028`, `\u2029`).

**Critical Isolation Finding (`layerHttp` vs custom per-request handler)**:
- `HtmlServerHttp.layerHttp` (`HtmlServerHttp.ts:154-166`) captures `yield* Effect.context()` **once when the server Layer is built** and reuses those exact service instances on every request:
  > **Gotchas** (`HtmlServerHttp.ts:74-76`): *"A service provided to the Layer is shared by every request. Render with `HtmlServer.renderToHtml` in your own handler when a service belongs to the request, such as the current user."*
- Because our app has authenticated SSR (replacing `tanstack-open-api`'s `authSessionQueryOptions` forwarding `cookie` and `authorization`), we **cannot** use `HtmlServerHttp.layerHttp` as-is for authenticated routes. Instead, our `HttpRouter` SSR handler must construct a **request-scoped `HttpClient`** (wrapping the shared pooled `NodeHttpClient` via `HttpClient.mapRequest`) that:
  1. Prepends `API_INTERNAL_URL` for relative `/api/*` paths.
  2. Forwards only the current `HttpServerRequest`'s `cookie`, `authorization`, and `x-request-id` headers (never leaking headers across fibers).
  3. Inherits the current request fiber's active `ParentSpan`, so `HttpClient` automatically propagates the W3C `traceparent` header to `hono-open-api`.
- Provide `Router.static({ routes: AppRoute, url: request.url })` and that request-scoped `HttpClient` directly to `HtmlServer.renderToHtml(...)` per request.
- Handle route resolution (`AppRoute.resolve(request.url)`) identically to `HtmlServerHttp.ts:166-196` (404 on `Option.none()`, `301`/`302` on redirects or dropped invalid search params, `500` when `rendered.failures.length > 0`, and `302` auth redirect when SSR session/route guards reject unauthenticated requests).
- **State leakage guardrail (`Renderer.ts:364-371`)**: Every settled query's success, error, and args are serialized into `~query` in the HTML `<script id="state">` even if no view renders them. Wrap sensitive fields in `Schema.Redacted` (which forces `@effect/ui` to defer that instance to the client and exclude it from serialized state), and never expose secrets in SSR queries.
- **Vite build integration (`HtmlServerVite.ts`)**: `HtmlServerVite.plugin({ entry, serverOutDir })` handles `vite dev` HMR + production builds, reading `dist/client/index.html` into `virtual:@effect/ui/document`. Note that `HtmlServerVite` expects the server entry to export a `default` `HttpRouter` Layer, and emits `handler` + `dispose` via `HttpRouter.toWebHandler`—for our custom `NodeHttpServer` container runtime, we can import the compiled `App` + `AppRoute` + built `dist/client/index.html` directly into our Effect Node server entry (avoiding the Node <-> Web `Request`/`Response` double conversion of `toWebHandler`).

### 2.2 Static Assets from `dist/client` (`HttpStaticServer`)

Primary source: [`Effect-TS/effect/packages/effect/src/http/HttpStaticServer.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpStaticServer.ts)

`HttpStaticServer` provides:
- Safe path resolution via `path.resolveWithin(root, relativePath)` rejecting directory traversal and null bytes (`HttpStaticServer.ts:366-380`).
- Built-in MIME types (`defaultMimeTypes`, including `.js`, `.mjs`, `.css`, `.webp`, `.avif`, `.woff2`, `.svg`, `.webmanifest`), `Accept-Ranges: bytes` + `206 Partial Content`, `ETag` + `If-None-Match`/`If-Modified-Since` (`304 Not Modified`), and `cacheControl`.

**Router Collision Gotcha (`HttpStaticServer.ts:266-288`)**:
- `HttpStaticServer.layer` without `prefix` registers `GET /*` and converts `RouteNotFound` into a `404` response (`Effect.catch(HttpServerRespondable.toResponse)`), so it **cannot** coexist at `/` with a catch-all `GET *` SSR route.
- **Recommended composition**:
  1. Mount Vite's content-hashed assets at `/assets`:
     ```ts
     HttpStaticServer.layer({
       root: path.join(clientDir, "assets"),
       prefix: "/assets",
       index: undefined,
       cacheControl: "public, max-age=31536000, immutable",
     })
     ```
  2. Construct a root static handler with `HttpStaticServer.make({ root: clientDir, index: undefined, cacheControl: "no-cache" })` (for `favicon.ico`, `robots.txt`, `manifest.webmanifest`, etc.) and run it first inside the `GET *` fallback route, catching `HttpServerError` where `reason._tag === "RouteNotFound"` to fall through to SSR (`HtmlServer.renderToHtml`).

### 2.3 Health Check Probe (`/health`)

Register `HttpRouter.add("GET", "/health", ...)` returning `HttpServerResponse.jsonUnsafe({ status: "ok", timestamp: new Date().toISOString() }, { headers: { "cache-control": "no-cache, no-store, must-revalidate" } })`.
Disable noisy traces for `/health` via `Layer.succeed(HttpMiddleware.TracerDisabledWhen, (req) => req.url === "/health")` ([`HttpMiddleware.ts:272-275`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpMiddleware.ts)).

### 2.4 Streaming Reverse Proxy for `/api/*` and `/_storage/*`

Primary sources:
- [`Effect-TS/effect/packages/platform/node/src/NodeHttpClient.ts`](https://github.com/Effect-TS/effect/blob/main/packages/platform/node/src/NodeHttpClient.ts)
- [`Effect-TS/effect/packages/platform/node/src/NodeHttpServer.ts`](https://github.com/Effect-TS/effect/blob/main/packages/platform/node/src/NodeHttpServer.ts)
- [`Effect-TS/effect/packages/effect/src/http/HttpServerResponse.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpServerResponse.ts)
- [`Effect-TS/effect/packages/effect/src/http/Headers.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/Headers.ts)
- [`Effect-TS/effect/packages/effect/src/http/HttpClient.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpClient.ts)

To faithfully replace `server.mjs:87-159` inside Effect `HttpRouter` (`router.add("*", "/api/*", ...)` + `"/api"` + `"/_storage/*"` + `"/_storage"`), five primary-source mechanics are critical:

1. **Transport selection — use `NodeHttpClient.layerUndici` (or `layerNodeHttp`), NOT `FetchHttpClient.layer`**:
   - `NodeHttpClient.makeUndici` (`NodeHttpClient.ts:208-223`) configures `headersTimeout: 60 * 60 * 1000` and **`bodyTimeout: 0`** — preventing Undici from killing idle long-lived SSE streams (`/api/v1/tasks/live`).
   - Unlike Web `fetch`, Undici's `dispatcher.request()` (and `node:http`) does **not** auto-decompress upstream `gzip`/`br` bodies. Using `FetchHttpClient` + forwarding upstream headers causes a `content-length` mismatch crash because `NodeHttpServer.ts:1030` sets `nodeResponse.strictContentLength = true` (explicitly warned in `HttpServerResponse.ts:1545-1547`).
2. **Preserving multiple `Set-Cookie` headers (`Headers.ts:159-161`, `NodeHttpServer.ts:991-998`)**:
   - `HttpClientResponse.headers` calls `Headers.fromInput(...)`, which **comma-joins** array headers — corrupting multiple `Set-Cookie` headers (such as Better Auth session + CSRF cookies).
   - `NodeHttpClient`'s `response.cookies` (`NodeHttpClient.ts:412-418`, `614-620`) parses raw `this.source.headers["set-cookie"]` via `Cookies.fromSetCookie(header)`.
   - Therefore, the proxy **must** remove `"set-cookie"` (plus hop-by-hop headers: `connection`, `keep-alive`, `transfer-encoding`, `proxy-connection`, `upgrade`) from `upstreamRes.headers` and pass `cookies: upstreamRes.cookies` to `HttpServerResponse.stream(...)`. `NodeHttpServer.ts:991-998` then serializes `response.cookies` back as an array of discrete `Set-Cookie` headers.
3. **Request header & body streaming**:
   - Copy incoming `request.headers`, delete hop-by-hop headers (`connection`, `keep-alive`, `transfer-encoding`, `upgrade`), and set `host: targetUrl.host`. This preserves `cookie`, `authorization`, `x-request-id`, `traceparent`, `content-type`, `content-length`, and `range`.
   - For methods with bodies (`POST`, `PUT`, `PATCH`, `DELETE`, `QUERY`), stream the body without buffering via `HttpClientRequest.bodyStream(request.stream, { contentType, contentLength })` (`NodeHttpClient.ts:360-362` converts `Stream` directly to a Node `Readable`).
   - Decide tracing behavior explicitly: either let `HttpClient` create a child `client` span (which rewrites `traceparent` to the proxy span ID, linking Browser -> SSR Proxy -> `hono-open-api`), OR set `HttpClient.TracerPropagationEnabled` to `false` if you want transparent pass-through of the browser's exact `traceparent`. Propagating the proxy child span is standard W3C/OTel practice because it preserves the same `traceId` while making proxy latency visible.
4. **Unbuffered SSE chunking & `X-Accel-Buffering: no`**:
   - If `upstreamRes.headers["content-type"]?.includes("text/event-stream")`, add `"x-accel-buffering": "no"` and `"cache-control": "no-cache"` (and omit any `content-length`).
   - Return `HttpServerResponse.stream(upstreamRes.stream, { status: upstreamRes.status, headers: responseHeaders, cookies: upstreamRes.cookies })` (or `HttpServerResponse.empty` for `HEAD`/204/304).
   - `NodeHttpServer.ts:1091-1109` calls `writeHead(..., streaming = true)` immediately and writes each `Uint8Array` chunk straight to `nodeResponse.write(chunk)` with backpressure (`Latch`) and `Effect.interruptible`. No intermediate buffering occurs.
   - If `HttpMiddleware.compress` is enabled on the router, note it skips non-compressible types (`text/event-stream`) and responses carrying `Content-Encoding`, or scope compression only to SSR/static routes so proxy bytes pass through untouched.
5. **Client abort propagation & `502 Bad Gateway`**:
   - `HttpRouter` routes are **interruptible** by default (`HttpServer.ts:87-92`). When the browser closes an SSE connection, `NodeHttpServer.ts:388-392` interrupts the request fiber with `ClientAbort.annotation`.
   - `HttpClient.ts:748-750` intercepts `Cause.hasInterrupts(cause)` and calls `controller.abort()`, immediately destroying the upstream Undici / `node:http` request — matching `server.mjs:129-138` with zero manual socket event wiring.
   - Catch `HttpClientError` (`TransportError` / connection errors) and return `502 Bad Gateway` JSON (`{ error: { code: "BAD_GATEWAY", message: "Upstream service unreachable" } }`).

### 2.5 Graceful Shutdown & Docker Container Runtime

Primary sources:
- [`Effect-TS/effect/packages/platform/node/src/NodeHttpServer.ts`](https://github.com/Effect-TS/effect/blob/main/packages/platform/node/src/NodeHttpServer.ts) (`lines 125-327`)
- [`Effect-TS/effect/packages/platform/node-shared/src/NodeRuntime.ts`](https://github.com/Effect-TS/effect/blob/main/packages/platform/node-shared/src/NodeRuntime.ts)
- [`tanstack-open-api/Dockerfile`](https://github.com/Guiguerreiro39/tanstack-open-api/blob/main/Dockerfile)

- Launching the server with `Layer.launch(Main).pipe(NodeRuntime.runMain)` registers `SIGINT` and `SIGTERM` handlers (`NodeRuntime.ts:43-59`) that interrupt the main fiber and run all Scope finalizers in reverse dependency order:
  1. `NodeHttpServer` stops accepting new connections (`server.close`), sends WebSocket close `1001` / closes idle HTTP/2 sessions, and waits up to `gracefulShutdownTimeout` (default `"20 seconds"`; set `"10 seconds"` to match `server.mjs:352`) for active connections to drain (`NodeHttpServer.ts:213-235`, `309-327`).
  2. After the timeout, remaining interruptible request fibers (including open SSE proxy streams) are interrupted, cleaning up upstream requests.
  3. Telemetry Scope finalizers (`OtlpExporter` / `NodeSdk`) flush buffered spans/logs/metrics up to `shutdownTimeout` (default `3s`) before process exit.
- **Node `requestTimeout` gotcha (`NodeHttpServer.ts:164-187`)**: Node's `http.createServer()` defaults to `requestTimeout: 300_000` (5 min), which counts a request as received only after its full body is read. Pass `() => createServer({ requestTimeout: 0, headersTimeout: 60_000 })` (or a generous limit) if large streaming uploads could exceed 5 minutes; `server.timeout` is off by default so quiet SSE response streams are never cut once request headers arrive.
- **Dockerfile impact**: Retain the 5-stage `node:24-slim` non-root (`USER node`) multi-stage `Dockerfile` from `tanstack-open-api`, replacing `COPY server.mjs` + `CMD ["node", "server.mjs"]` with the compiled Effect server bundle (`CMD ["node", "dist/server/index.js"]`). Because Effect v4 runs natively on Node 24 (`engines: ">=22.19.0"`), no extra runtime dependencies or framework adapters are required.

---

## 3. Effect v4 Observability Across Browser & Node SSR

### 3.1 Two Official OTLP Paths in Effect v4.1.7

Effect v4 provides **two** first-party OpenTelemetry integrations — understanding their difference is crucial:

| Dimension | Path A: `effect/observability` (Core Built-in OTLP) | Path B: `@effect/opentelemetry@4.1.7` (OTel JS SDK v3 Bridge) |
| --- | --- | --- |
| **Primary source** | [`packages/effect/src/observability/`](https://github.com/Effect-TS/effect/tree/main/packages/effect/src/observability) (`Otlp`, `OtlpTracer`, `OtlpLogger`, `OtlpMetrics`, `OtlpProxy`, `OtlpExporter`, `OtlpSerialization`, `PrometheusMetrics`) | [`packages/opentelemetry/src/`](https://github.com/Effect-TS/effect/tree/main/packages/opentelemetry/src) (`NodeSdk`, `WebSdk`, `OtelTracer`, `OtelLogger`, `OtelMetrics`, `Resource`) |
| **External SDK deps** | **Zero** (uses Effect `HttpClient` + built-in JSON/Protobuf serializers) | Requires `@opentelemetry/api`, `@opentelemetry/resources >=3.0.0`, `@opentelemetry/sdk-trace >=3.0.0`, `@opentelemetry/sdk-logs >=3.0.0`, `@opentelemetry/sdk-metrics >=3.0.0`, plus OTLP exporters |
| **Browser OTLP proxy** | **Built-in `OtlpProxy.layer` / `OtlpProxy.layerFromConfig`** mounts `POST /v1/{traces,logs,metrics}` on `HttpRouter` | Not included (must configure CORS + collector proxy manually) |
| **Server/Browser parity** | Identical API (`Otlp.layerJson` / `Otlp.layerProtobuf` + `FetchHttpClient` in browser, `NodeHttpClient` in Node) | Separate `NodeSdk.layer` (reads env vars) and `WebSdk.layer` (explicit config) |
| **3rd-party OTel auto-instrumentations** | No (only instruments Effect fibers, `HttpClient`, `HttpServer`, `Sql`, etc.) | **Yes** (integrates with global `TracerProvider` and OTel JS auto-instrumentations) |
| **Explicit flushing** | `OtlpExporter.Flusher` service drains all 3 signals concurrently (`OtlpExporter.ts:74-105`) | Manual `provider.forceFlush()` on Scope shutdown (`shutdownTimeout: 3000ms`) |
| **Env-var config gotcha** | `Otlp.layerFromConfig` requires **both** `OTEL_EXPORTER_OTLP_ENDPOINT` AND explicit `OTEL_{TRACES,METRICS,LOGS}_EXPORTER=otlp` (`Otlp.ts:132-142` — no default exporter!) | `NodeSdk.layer` reads OTel resource env vars; processors/readers are passed in code |

**Verdict**: For `effect-ui-open-api`, **Path A (`effect/observability`)** is strictly superior for both browser and Node SSR unless third-party non-Effect Node auto-instrumentation is explicitly required. Its `OtlpProxy` eliminates the #1 browser OTLP deployment blocker (CORS + leaking vendor ingestion keys into client bundles).

### 3.2 Native `Logger`, `Tracer`, `Metric`, and W3C `traceparent` Propagation

Primary sources:
- [`Effect-TS/effect/packages/effect/src/http/HttpTraceContext.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpTraceContext.ts)
- [`Effect-TS/effect/packages/effect/src/http/HttpClient.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpClient.ts) (`lines 756-795`)
- [`Effect-TS/effect/packages/effect/src/http/HttpMiddleware.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpMiddleware.ts) (`lines 272-385`)
- [`Effect-TS/effect/packages/effect/src/observability/OtlpLogger.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/OtlpLogger.ts) (`lines 250-300`)
- [`Effect-TS/effect/packages/effect/src/observability/OtlpMetrics.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/OtlpMetrics.ts)

- **W3C `traceparent` propagation (zero custom `createW3CTraceparent()` needed)**:
  - **Inbound (Node SSR / Proxy)**: `HttpEffect.toHandled` automatically wraps requests in `HttpMiddleware.tracer`, which extracts W3C `traceparent` (falling back to B3) via `HttpTraceContext.fromHeaders(request.headers)` into a `Tracer.ExternalSpan`, creates a `server` span, and binds `ParentSpan` on the request fiber.
  - **Outbound (Browser & Node `HttpClient`)**: Every `HttpClient.execute` automatically creates a `client` span and injects `HttpTraceContext.toHeaders(span)` (`traceparent: 00-<32-hex>-<16-hex>-<flags>` and `b3`) when `HttpClient.TracerPropagationEnabled` is `true` (default).
  - **Gotcha for `hono-open-api` parity**:
    1. `HttpTraceContext.toHeaders` emits **both** `traceparent` and `b3`. If strict CORS rules or downstream proxies reject `b3`, strip `b3` in a thin `HttpClient.mapRequest` layer (or configure `Access-Control-Allow-Headers` when cross-origin).
    2. `X-Request-Id` is not generated by `HttpClient` automatically — add a 5-line `HttpClient.mapRequest` middleware to attach `X-Request-Id: crypto.randomUUID()` when absent, preserving full correlation parity with `hono-open-api`.
    3. SSE via native `EventSource` cannot send custom headers; for Bearer-auth or header-correlated SSE (using `fetch` + `eventsource-parser`, as in `tanstack-open-api`'s `useLiveQuery`), routing the `fetch` through Effect's `HttpClient` automatically attaches `traceparent` and `X-Request-Id`.
- **Structured `Logger`**:
  - `OtlpLogger` (`OtlpLogger.ts:250-296`) automatically attaches `traceId` and `spanId` from the active fiber span, `effect.fiberId`, `CurrentLogAnnotations`, `effect.log_span.<label>` durations, and `exception.{type,message,stacktrace}` from `Cause.prettyErrors(cause, { includeCauseInStack: true })`.
  - User context (`user.id`, redacted/optional `user.email`) can be attached via `Effect.annotateLogs` / `Effect.annotateCurrentSpan` or a shared `TelemetryUser` `Context.Reference` read by a custom `Logger` / `ErrorReporter` wrapper.
- **`Metric`**:
  - Effect `Metric` (`counter`, `gauge`, `histogram`, `frequency`, `summary`) exports via `OtlpMetrics` with configurable `temporality: "cumulative" | "delta"` (`"delta"` for Datadog/Dynatrace, `"cumulative"` for Prometheus/Grafana) and optional `/metrics` scraping via `PrometheusMetrics`.
- **Browser Flush Caveat (`OtlpExporter.ts:130-240`)**:
  - `OtlpExporter` batches on `exportInterval` (default `5s` for traces/logs) and drains on `Scope` finalization — it does **not** automatically hook browser `pagehide`/`visibilitychange` or `navigator.sendBeacon`.
  - In the browser entrypoint, register a `visibilitychange` (`document.visibilityState === "hidden"`) / `pagehide` listener that runs `flusher.flush` (using `FetchHttpClient.RequestInit` with `{ keepalive: true }` and a conservative `maxBatchSize` so payloads stay under the browser's 64 KiB `keepalive` limit).

### 3.3 `Cause`-Based Separation of Unexpected `Defect`s vs Expected `4xx` Domain Errors

Primary sources:
- [`Effect-TS/effect/packages/effect/src/Cause.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/Cause.ts)
- [`Effect-TS/effect/packages/effect/src/ErrorReporter.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/ErrorReporter.ts)
- [`Effect-TS/effect/packages/effect/src/http/HttpEffect.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpEffect.ts) (`lines 232-248`)
- [`Effect-TS/effect/packages/effect/src/observability/OtlpTracer.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/OtlpTracer.ts) (`lines 420-455`)
- [`tanstack-open-api/src/shared/observability/port.ts`](https://github.com/Guiguerreiro39/tanstack-open-api/blob/main/src/shared/observability/port.ts)

**Effect v4 `Cause` model**:
- Unlike v3's nested tree, Effect v4 `Cause<E>` is a flat structure with `readonly reasons: ReadonlyArray<Reason<E>>` where each `Reason` is `Fail<E>` (`_tag === "Fail"`, `.error`), `Die` (`_tag === "Die"`, `.defect`), or `Interrupt` (`_tag === "Interrupt"`). Guards: `Cause.hasDies`, `Cause.hasFails`, `Cause.hasInterruptsOnly`, `Cause.findError`, `Cause.findDefect`.

**Effect v4 `ErrorReporter` (first-class replacement for `ObservabilityPort.captureDefect`)**:
- `effect/ErrorReporter` provides `ErrorReporter.make(({ cause, error, attributes, severity, fiber, timestamp }) => void)`, `ErrorReporter.layer([...])`, `ErrorReporter.report(cause)`, and `Effect.withErrorReporting`.
- Built-in guarantees (`ErrorReporter.ts:146-171`):
  - **Automatic deduplication** via `WeakSet<Cause | object>` (the exact same error/cause is never double-reported across layers!).
  - **Automatic `Interrupt` suppression** (skips `reason._tag === "Interrupt"`).
  - **Declarative `ErrorReporter.Reportable` annotations on error classes** (`ErrorReporter.ts:335-360`):
    - `[ErrorReporter.ignore]: true` — suppresses error reporting entirely.
    - `[ErrorReporter.severity]: "Error" | "Fatal" | "Warn" | "Info" | ...` — sets alert severity.
    - `[ErrorReporter.attributes]: Record<string, unknown>` — attaches structured metadata (`requestId`, `traceId`, `status`, `code`, `path`).
- **How this maps cleanly onto our error taxonomy** (replacing `isExpectedDomainError` / `isDefect` heuristics in `tanstack-open-api/src/shared/observability/port.ts`):
  - **Expected `4xx` domain errors** (`BadRequestError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `ValidationError`, `RateLimitError`, `RequestTimeoutError`, `PayloadTooLargeError`): remain typed `Fail<E>` values with `readonly [ErrorReporter.ignore] = true`. Record them as PII-redacted `Effect.logWarning` breadcrumbs (redacting `password`, `rawInput`, `token`, `secret`, `authorization`, `cookie`).
  - **Unexpected `Defect`s**:
    - Uncaught exceptions / runtime bugs (`Reason._tag === "Die"`): automatically reported by `ErrorReporter` (not ignored).
    - Unexpected API/decode failures (`InternalServerError` `500`, `ServiceUnavailableError` `503`, `UnknownError`, `SchemaDecodeError`): either promoted to defects or annotated with `readonly [ErrorReporter.severity] = "Error"` and `readonly [ErrorReporter.attributes] = { source, status, code, requestId, traceId }` so `ErrorReporter` alerts with full correlation context.
- **Important OTel span-status nuance**:
  - `HttpMiddleware.tracer` (`HttpMiddleware.ts:277-356`) marks **server** spans as `Error` **only** for `5xx` responses or interrupts (matching OTel HTTP semantic conventions), and `HttpEffect.ts:234-248` automatically skips `ErrorReporter` for unmapped `400`/`404` `SchemaError`/`NoSuchElementError`.
  - Conversely, `HttpClient.ts:783-788` marks **client** spans as `Error` for both `4xx` and `5xx`, and `OtlpTracer.ts:435-455` / `OtelTracer.ts:440-455` record exceptions on spans for any non-interrupt `Exit.Failure`.
  - **Design rule**: Drive alerting/issue-tracking from **`ErrorReporter`** (and server `5xx` metrics), not raw client-span `StatusCode.Error`, so expected `4xx` flows never page engineers.

### 3.4 `@effect/ui` Uncaught Error & Defect Hooks

Primary sources:
- [`Effect-TS/ui/packages/ui/src/internal/runtime.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/internal/runtime.ts) (`lines 203-212`, `738-748`)
- [`Effect-TS/ui/packages/ui/src/Renderer.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/Renderer.ts) (`lines 431-456`, `667-732`, `830-905`)
- [`Effect-TS/ui/packages/ui/src/Component.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/Component.ts) (`lines 1450-1492`)
- [`Effect-TS/ui/packages/ui/src/MessageLog.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/MessageLog.ts) (`lines 92-115`)
- [`Effect-TS/ui/packages/ui/src/internal/queryCore.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/internal/queryCore.ts) (`lines 300-306`)

**Key Finding**: `@effect/ui` has **no React `onUncaughtError`/`onCaughtError`/`onRecoverableError` equivalent**, does **not** call `effect/ErrorReporter` internally, and does **not** install global browser `window.onerror`/`unhandledrejection` listeners. Instead, `@effect/ui` exposes five distinct seams:

1. **Component & Root Failure Boundaries**:
   - Every child component call is automatically an isolated failure boundary (`fallback: (result: AsyncResult.Failure<never, unknown>) => ...` + `onFailure`).
   - `Renderer.mount` and `HtmlHydrate.hydrate` accept a root `fallback` (`Renderer.ts:896-901`) rendered when the root component crashes.
2. **Centralized Runtime Crash Reporting (`runtime.ts:203-212`)**:
   - Every failure in any lifecycle phase (`FailedIn`: `"init" | "update" | "view" | "event" | "mount" | "command" | "subscription" | "layer" | "fallback" | "onEmit" | "onFailure" | "head" | "send" | "shares" | "shared"`) invokes `reportTo(ctx, server?.failures)`:
     ```ts
     (path, where, cause) => {
       failures?.push({ path, in: where, cause })
       Effect.runForkWith(ctx)(Effect.logError(`${path} failed in ${where}`, cause))
     }
     ```
   - Because this logs on the mounted tree's Effect `Context` with the full `Cause`, installing a lightweight Effect `Logger` layer that forwards `Error`/`Fatal` logs carrying a non-empty `Cause` into `ErrorReporter.report(cause)` captures **100% of `@effect/ui` component crashes** (both browser and SSR) with component `path` and lifecycle `where`!
3. **SSR `Rendered.failures` (`Renderer.ts:439-455`)**:
   - `HtmlServer.renderToHtml` collects every `ServerFailure` (`{ path, in: FailedIn, cause }`) in `rendered.failures` without throwing. The Node SSR handler must inspect `rendered.failures`: return HTTP `500` (if the root or a critical boundary failed) and call `ErrorReporter.report(failure.cause)` with `{ path: failure.path, phase: failure.in }`.
4. **Framework Diagnostics (`Query.Problems`)**:
   - `Head.Conflict`, `Command.ServerCommandIssued`, and hydration/query warnings flow through the `Query.Problems` `Context.Reference` (`queryCore.ts:300`, default `console.warn`). Override it via a Layer to route warnings to `Effect.logWarning`.
5. **Render Performance Telemetry (`Renderer.slowPhases`)**:
   - `Renderer.slowPhases({ update, view, flush, onSlow })` (`Renderer.ts:667`) reports slow `update`/`view`/`flush` timings with monotonic `Clock` measurements (zero allocation when within budget) — ideal for feeding an Effect `Metric.histogram` (stripping raw `message` payloads for PII safety, sending only `_tag`).
6. **Global Browser Uncaught Listeners (app responsibility)**:
   - In the browser entrypoint (`src/client.ts`), attach `window.addEventListener("error", ...)` and `window.addEventListener("unhandledrejection", ...)` to forward non-Effect/external JS errors into `ErrorReporter.report(Cause.die(err))`.

---

## 4. Trade-Off Analysis: Pure Effect OTLP vs Thin Optional Sentry/Datadog Browser Adapters

Primary sources:
- `npm view` unpacked package sizes (`@sentry/browser`: 2.55 MB, `@datadog/browser-rum`: 1.97 MB, `@datadog/browser-logs`: 456 KB, `@effect/opentelemetry`: 428 KB, `@opentelemetry/sdk-trace`: 432 KB).
- [`Effect-TS/effect/packages/effect/src/observability/OtlpProxy.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/OtlpProxy.ts)
- [`tanstack-open-api/docs/adr/0005-frontend-observability-and-trace-correlation.md`](https://github.com/Guiguerreiro39/tanstack-open-api/blob/main/docs/adr/0005-frontend-observability-and-trace-correlation.md)
- Sentry OTLP ingestion & frontend documentation (`sentry.io` / `sentry.dev`): Sentry ingests OTLP **traces** and **logs** (`/api/{PROJECT_ID}/integration/otlp/v1/{traces,logs}`), does **not** ingest OTLP metrics or Session Replays, and recommends native Browser SDK + W3C `traceparent` for frontend replay and source maps.
- Datadog OTLP ingestion & RUM documentation (`datadoghq.com`): Datadog supports OTLP **traces, logs, and metrics** (`/v1/{traces,logs,metrics}` and DDOT), while Browser Session Replay (`rrweb`), automatic Core Web Vitals RUM, and Debug-ID source-map deobfuscation require `@datadog/browser-rum` + `datadog-ci sourcemaps upload` / Vite plugin.

### 4.1 Capability & Cost Matrix

| Capability | Pure Effect OTLP (`effect/observability` + `OtlpProxy`) | Thin Optional Sentry/Datadog Browser Adapters (on top of Effect OTLP) |
| --- | --- | --- |
| **Distributed Tracing (Browser → SSR → API)** | Native via `HttpClient` + `HttpMiddleware.tracer` + W3C `traceparent`. Single source of truth, zero dual-SDK header collisions. | Requires disabling/coordinating vendor `traceparent` injection (`propagateTraceparent: false` / omitting `allowedTracingUrls` if Effect `HttpClient` already injects `traceparent`) to prevent duplicate/overwritten headers. |
| **Browser OTLP CORS & Collector Auth** | **Solved natively by `OtlpProxy`** mounted at `/otlp` on the Effect `HttpServer` (same-origin, server-side secret headers, `413`/`415` guards, `10 MiB` body cap). | Vendor SDKs post directly to public client tokens/DSNs (Sentry DSN / Datadog `clientToken`); still exposed to browser ad-blockers unless tunnelled. |
| **Session Replay (`rrweb` DOM video)** | **Not possible via OTLP** (no OTLP wire schema for DOM mutation recordings). | **Full support** (Sentry `replayIntegration` with `maskAllText`/`maskAllInputs`, Datadog RUM Replay with `defaultPrivacyLevel: "mask-user-input"`). |
| **Minified JS Source-Map Symbolication** | **Not built-in** — OTLP exports raw minified `exception.stacktrace` strings; requires custom backend symbolication pipeline if desired. | **Turnkey** — `build.sourcemap: "hidden"` + CI-gated `@sentry/vite-plugin` or `datadog-ci sourcemaps upload` (with Debug IDs) + `rm -f dist/**/*.map` before Docker runtime stage. |
| **RUM / Core Web Vitals (LCP, INP, CLS, Long Tasks)** | Not automatic; requires ~50 lines integrating `web-vitals` into Effect `Metric` / `OtlpTracer` + `Renderer.slowPhases`. | **Turnkey** (`trackUserInteractions`, `trackResources`, `trackLongTasks`, Core Web Vitals dashboards). |
| **Client Bundle Size** | **~0 extra deps** (tree-shaken `Otlp.layerJson` + `FetchHttpClient` from `effect`, ~few KB gzipped). | Heavy if statically imported (`@sentry/browser` ~25–35 KB gz + ~45 KB gz replay; `@datadog/browser-rum` ~40–50 KB gz + replay worker). **0 bytes** for unconfigured deployments if dynamically imported (`import(...)`) behind env guards! |
| **Page-Unload Delivery Reliability** | Requires explicit `visibilitychange`/`pagehide` -> `Flusher.flush` + `FetchHttpClient.RequestInit` `{ keepalive: true }` (64 KiB cap). | Battle-tested `sendBeacon` / `keepalive` batching built into vendor browser SDKs. |
| **Testing & Local Dev Ergonomics** | Pure Effect Layers (`Logger.layer`, `ErrorReporter.layer`, in-memory spy `ErrorReporter` / `Tracer` — zero `vi.mock()`). | Same if wrapped as an `ErrorReporter` + router subscriber Layer that stays inert in `test` mode. |

### 4.2 Architectural Recommendation

Adopt a **two-tier Effect-native observability architecture**:

1. **Tier 1 — Core Effect-Native Telemetry (always on, zero vendor lock-in, Browser + Node SSR)**:
   - Replace `tanstack-open-api`'s imperative `ObservabilityPort` (`Context.Tag` with 5 methods) with Effect v4's native primitives:
     - **`Logger`** (structured logs + PII-redacted `4xx` domain breadcrumbs + `@effect/ui` crash bridge).
     - **`Tracer`** (automatic `HttpMiddleware.tracer` on Node SSR/proxy + `HttpClient` W3C `traceparent` + `X-Request-Id` middleware).
     - **`Metric`** (HTTP/SSR/query latencies + `Renderer.slowPhases` histograms + optional `web-vitals` in browser).
     - **`ErrorReporter`** (unified `Cause`-based defect alerting with `[ErrorReporter.ignore] = true` on expected `4xx` errors and `[ErrorReporter.attributes]` for `{ requestId, traceId, status, code }`).
   - Export via **`effect/observability` `Otlp.layerJson`** (or `Otlp.layerProtobuf` on Node):
     - Node SSR exports directly to `OTEL_EXPORTER_OTLP_ENDPOINT` (when configured via `Otlp.layerFromConfig`).
     - Browser exports to same-origin `/otlp` proxied by **`OtlpProxy.layerFromConfig({ prefix: "/otlp" })`** on the Effect `HttpServer` (keeping collector credentials server-side and avoiding CORS).
   - Provide a tiny in-memory `TestErrorReporter` / `TestLogger` Layer for unit/integration tests.

2. **Tier 2 — Optional Lazy-Loaded Browser RUM/Replay/Source-Map Adapters (Sentry & Datadog)**:
   - Retain optional browser-only adapters for **Sentry (`@sentry/browser`)** and **Datadog (`@datadog/browser-rum` + `@datadog/browser-logs`)**, **dynamically imported** (`await import(...)`) strictly when `VITE_SENTRY_DSN` or `VITE_DD_CLIENT_TOKEN` is set so apps that rely purely on OTLP pay **0 bytes** of client bundle overhead.
   - Implement each adapter as an Effect `Layer` that:
     - Registers an **`ErrorReporter`** (via `ErrorReporter.layer([adapter], { mergeWithExisting: true })`) forwarding deduplicated defects + `attributes` (`requestId`, `traceId`, `componentPath`, `phase`) to `Sentry.captureException` / `datadogRum.addError`.
     - Subscribes to `Logger` for `4xx` warning breadcrumbs (`Sentry.addBreadcrumb` / `datadogRum.addAction`) and to `@effect/ui` route transitions for RUM view names (`datadogRum.startView`).
     - Leaves W3C `traceparent` generation owned by Effect's `HttpClient` (disabling conflicting vendor header injection when Effect tracing is active) while preserving CI-gated hidden source-map uploads (`build.sourcemap: "hidden"` + `rm -f dist/**/*.map`).

---

## 5. Reference Architecture Sketch (Effect v4 `HttpServer` Entry)

```ts
// Conceptual composition verified against Effect v4.1.7 & @effect/ui primary sources
// (Not compiled in this research doc — verify types when implementing)

// 1. /health (untraced)
const HealthRoute = HttpRouter.add(
  "GET",
  "/health",
  HttpServerResponse.jsonUnsafe(
    { status: "ok", timestamp: new Date().toISOString() },
    { headers: { "cache-control": "no-cache, no-store, must-revalidate" } }
  )
)

// 2. Same-origin OTLP proxy (/otlp/v1/{traces,logs,metrics}) when configured
const OtlpProxyRoutes = OtlpProxy.layerFromConfig({ prefix: "/otlp" })

// 3. Immutable hashed assets (/assets/*)
const AssetsRoutes = HttpStaticServer.layer({
  root: path.join(clientDir, "assets"),
  prefix: "/assets",
  index: undefined,
  cacheControl: "public, max-age=31536000, immutable"
})

// 4. Streaming reverse proxy (/api, /api/*, /_storage, /_storage/*) using NodeHttpClient.layerUndici
//    - preserves cookie, authorization, x-request-id, traceparent
//    - strips hop-by-hop + set-cookie from headers; passes cookies: upstream.cookies
//    - sets X-Accel-Buffering: no for text/event-stream
//    - streams request.stream & upstream.stream without buffering; ClientAbort interrupts upstream

// 5. Fallback GET * : try root static file (HttpStaticServer.make, no-cache) -> on RouteNotFound,
//    run HtmlServer.renderToHtml(App, Router.props(AppRoute), { budget }) with a per-request
//    HttpClient forwarding only that request's cookie/authorization/x-request-id + Router.static.
//    Inspect rendered.failures -> ErrorReporter.report(f.cause) & status 500 when critical.

// 6. Launch with graceful SIGINT/SIGTERM shutdown via NodeRuntime.runMain:
//    NodeHttpServer.layer(() => createServer({ requestTimeout: 0, headersTimeout: 60_000 }), {
//      port, host, gracefulShutdownTimeout: "10 seconds"
//    })
```

---

## 6. Primary Sources Cited

- **Effect v4 (`4.1.7`)**:
  - [`Effect-TS/effect/packages/effect/package.json`](https://github.com/Effect-TS/effect/blob/main/packages/effect/package.json)
  - [`Effect-TS/effect/packages/effect/src/http/HttpServer.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpServer.ts)
  - [`Effect-TS/effect/packages/effect/src/http/HttpRouter.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpRouter.ts)
  - [`Effect-TS/effect/packages/effect/src/http/HttpStaticServer.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpStaticServer.ts)
  - [`Effect-TS/effect/packages/effect/src/http/HttpMiddleware.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpMiddleware.ts)
  - [`Effect-TS/effect/packages/effect/src/http/HttpEffect.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpEffect.ts)
  - [`Effect-TS/effect/packages/effect/src/http/HttpClient.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpClient.ts)
  - [`Effect-TS/effect/packages/effect/src/http/HttpServerResponse.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpServerResponse.ts)
  - [`Effect-TS/effect/packages/effect/src/http/HttpTraceContext.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/HttpTraceContext.ts)
  - [`Effect-TS/effect/packages/effect/src/http/Headers.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/Headers.ts)
  - [`Effect-TS/effect/packages/effect/src/Cause.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/Cause.ts)
  - [`Effect-TS/effect/packages/effect/src/ErrorReporter.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/ErrorReporter.ts)
  - [`Effect-TS/effect/packages/effect/src/observability/Otlp.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/Otlp.ts)
  - [`Effect-TS/effect/packages/effect/src/observability/OtlpProxy.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/OtlpProxy.ts)
  - [`Effect-TS/effect/packages/effect/src/observability/OtlpExporter.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/OtlpExporter.ts)
  - [`Effect-TS/effect/packages/effect/src/observability/OtlpTracer.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/OtlpTracer.ts)
  - [`Effect-TS/effect/packages/effect/src/observability/OtlpLogger.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/OtlpLogger.ts)
  - [`Effect-TS/effect/packages/effect/src/observability/OtlpMetrics.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/observability/OtlpMetrics.ts)
  - [`Effect-TS/effect/packages/platform/node/src/NodeHttpServer.ts`](https://github.com/Effect-TS/effect/blob/main/packages/platform/node/src/NodeHttpServer.ts)
  - [`Effect-TS/effect/packages/platform/node/src/NodeHttpClient.ts`](https://github.com/Effect-TS/effect/blob/main/packages/platform/node/src/NodeHttpClient.ts)
  - [`Effect-TS/effect/packages/platform/node-shared/src/NodeRuntime.ts`](https://github.com/Effect-TS/effect/blob/main/packages/platform/node-shared/src/NodeRuntime.ts)
  - [`Effect-TS/effect/packages/opentelemetry/package.json`](https://github.com/Effect-TS/effect/blob/main/packages/opentelemetry/package.json), [`NodeSdk.ts`](https://github.com/Effect-TS/effect/blob/main/packages/opentelemetry/src/NodeSdk.ts), [`WebSdk.ts`](https://github.com/Effect-TS/effect/blob/main/packages/opentelemetry/src/WebSdk.ts), [`OtelTracer.ts`](https://github.com/Effect-TS/effect/blob/main/packages/opentelemetry/src/OtelTracer.ts), [`OtelLogger.ts`](https://github.com/Effect-TS/effect/blob/main/packages/opentelemetry/src/OtelLogger.ts)
- **`@effect/ui` (`Effect-TS/ui`)**:
  - [`Effect-TS/ui/packages/ui/package.json`](https://github.com/Effect-TS/ui/blob/main/packages/ui/package.json)
  - [`Effect-TS/ui/packages/ui/src/html/HtmlServer.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/html/HtmlServer.ts)
  - [`Effect-TS/ui/packages/ui/src/html/HtmlServerHttp.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/html/HtmlServerHttp.ts)
  - [`Effect-TS/ui/packages/ui/src/html/HtmlServerVite.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/html/HtmlServerVite.ts)
  - [`Effect-TS/ui/packages/ui/src/Renderer.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/Renderer.ts)
  - [`Effect-TS/ui/packages/ui/src/Component.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/Component.ts)
  - [`Effect-TS/ui/packages/ui/src/MessageLog.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/MessageLog.ts)
  - [`Effect-TS/ui/packages/ui/src/internal/runtime.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/internal/runtime.ts)
  - [`Effect-TS/ui/packages/ui/src/internal/queryCore.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/internal/queryCore.ts)
  - [`Effect-TS/ui/ai-docs/src/10_ui/40_server-rendering.ts`](https://github.com/Effect-TS/ui/blob/main/ai-docs/src/10_ui/40_server-rendering.ts) & [`45_hydration.ts`](https://github.com/Effect-TS/ui/blob/main/ai-docs/src/10_ui/45_hydration.ts)
- **Baseline reference (`tanstack-open-api`)**:
  - `server.mjs`, `Dockerfile`, `src/client.tsx`, `src/shared/observability/{port,index,sentry-adapter,datadog-adapter}.ts`, `docs/adr/0005-frontend-observability-and-trace-correlation.md`, `docs/adr/0009-biome-ci-pipeline-and-container-runtime.md`
