# Effect v4 OpenAPI Codegen, HttpClient, SSE Streaming, Config, and Better Auth Endpoints

- **Ticket**: `Guiguerreiro39/effect-ui-open-api#3`
- **Date**: 2026-11-30
- **Target Backend**: `Guiguerreiro39/hono-open-api` (`master`, Better Auth `1.6.25`, `@hono/zod-openapi@1.5.1`)
- **Baseline Frontend**: `Guiguerreiro39/tanstack-open-api` (`effect@^3.13.0`, `orval@^8.27.0`, `better-auth@^1.6.25`, `eventsource-parser@^4.1.3`, `dotenv@^16.4.7`)
- **Evaluated Packages (verified against npm & `tsc --strict`)**:
  - `effect@4.1.7`
  - `@effect/openapi-generator@4.1.7` (CLI binary: `openapigen`; peers: `effect@^4.1.7`, `@effect/platform-node@^4.1.7`)
  - `@effect/platform-node@4.1.7`
  - `orval@8.51.0` & `@orval/effect@8.51.0`

---

## Executive Summary & Recommendations

| Area | Decision | Key Surprise / Constraint |
| --- | --- | --- |
| **1. OpenAPI Codegen** | **Adopt `@effect/openapi-generator@4.1.7` (`--format httpclient`)** with an RFC 6902 `--patch` file (or upstream `operationId`s in `hono-open-api`). Drop `orval` + `@orval/effect`. | `@orval/effect@8.51.0` *does* support Effect v4 schemas, but emits validation schemas only (no `HttpClient`, no binary/SSE 200 schemas). `openapigen` generates a full Effect v4 `HttpClient` + `Schema` + typed `ClientError`s, but `hono-open-api`'s `openapi.json` lacks `operationId`s & `components.schemas` (20 naming-collision warnings without `--patch`), and `--format httpapi` skips `/api/v1/tasks/live`. |
| **2. HttpClient & Errors** | **Use `effect/http/*` (`HttpClient`, `FetchHttpClient`, `HttpTraceContext`)** + thin middleware for base URL, `X-Request-Id`, auth, and normalizing per-endpoint `ClientError`s into 11 `Schema.TaggedError` domain classes. | Effect v4 graduated HTTP modules from `@effect/platform` / `effect/unstable/http` to `effect/http/*`. **`Schema.TaggedErrorClass` does not exist in `4.1.7`** — use `Schema.TaggedError<Self>()(...)` or `Data.TaggedError(...)`. `HttpClient` automatically creates a span and injects W3C `traceparent` + `b3`; **disable `HttpClient.TracerPropagationEnabled` on presigned S3/R2 PUT uploads** so third-party CORS preflight does not reject `b3`/`traceparent`. |
| **3. Native SSE** | **Replace `eventsource-parser` with `effect/encoding/Sse`'s `Sse.makeParser`** wrapped in a ~35-line `Channel.fromTransform` + `FetchHttpClient` `response.stream` + `Stream.retry(Schedule)` for both cookie and Bearer auth. | **Critical trap avoided**: `Sse.decode()` fails the stream with `Sse.Retry` whenever it parses a `retry:` directive — and `hono-open-api` emits `retry: 3000` on the very first `init` frame! Using `Sse.decode()` or `openapigen`'s `liveSse` would disconnect immediately after `init` (and `liveSse` also fails JSON decoding because `openapi.json` types `text/event-stream` as `Schema.String`). |
| **4. Config / Env** | **Replace `dotenv` and manual `env.ts` parsing with `effect/Config` + `effect/ConfigProvider`** (`fromDotEnv` on Node SSR, explicit `fromEnvRecord(import.meta.env)` on Vite client). | **Vite build gotcha**: `ConfigProvider.fromEnv()` spreads `...import.meta?.env` inside `node_modules/effect`, which Vite does not reliably statically replace in production bundles, and `import.meta.env` includes boolean keys (`DEV`, `PROD`, `SSR`). Browser builds must explicitly construct `ConfigProvider.fromEnvRecord(...)` from app-side `import.meta.env`. |
| **5. Better Auth** | **Drop `better-auth` completely from the frontend.** Implement a lean (~120 LOC) Effect `AuthClient` service over `HttpClient` + pure-TS `rbac.ts`. | `GET /api/auth/get-session` returns `200 null` (not `401`) when unauthenticated; Better Auth errors use flat `{ code?, message }` rather than Hono's `{ error: { ... } }` envelope. `hono-open-api` exposes `/api/auth/open-api/generate-schema` (OpenAPI 3.1.1, 45 paths), which compiles with `openapigen` (2,570 LOC), but a focused Effect service is vastly cleaner for the 4 core auth calls. |

---

## 1. OpenAPI Codegen: `@effect/openapi-generator` vs `@orval/effect`

### 1.1 Baseline `hono-open-api` OpenAPI Spec Characteristics

Inspecting `Guiguerreiro39/tanstack-open-api/openapi.json` (synced from `Guiguerreiro39/hono-open-api`'s `GET /doc` via `@hono/zod-openapi@1.5.1` in `src/core/openapi.ts` and `src/app.ts`) reveals several structural traits that heavily influence codegen behavior:

- **OpenAPI version**: `3.0.0`.
- **Zero `operationId`s**: None of the 18 operations define an `operationId`.
- **Empty `components.schemas`**: All request, response, and error envelopes (`{ error: { code, message, requestId, details? } }`) are inlined on every operation (`components.schemas: {}`).
- **Non-JSON operations**:
  - `POST /api/v1/files`: `multipart/form-data` request body (`{ file: binary }`) -> `201 application/json`.
  - `GET /api/v1/files/{id}/download`: `200 application/octet-stream` (`{ type: "string", format: "binary" }`).
  - `GET /api/v1/tasks/live`: `200 text/event-stream` (`{ type: "string" }`), plus JSON error statuses `400, 401, 403, 422, 429, 503`.
  - `DELETE /api/v1/tasks/{id}` & `DELETE /api/v1/files/{id}`: `204` empty body.
  - `GET /ready`: `200` and `503` both return `{ status, timestamp, checks: { db, redis } }` (not the standard `{ error }` envelope).
- **Query params**: `GET /api/v1/tasks`, `GET /api/v1/tasks/live`, and `GET /api/v1/files` share optional `cursor`, `limit` (int 1–100, default 50), `scope` (`"own" | "all"`, default `"own"`), and `userId`.

### 1.2 Head-to-Head Evaluation (Tested Live Against `openapi.json`)

Both tools were installed in an isolated sandbox (`effect@4.1.7`, `@effect/openapi-generator@4.1.7`, `@effect/platform-node@4.1.7`, `orval@8.51.0`, `@orval/effect@8.51.0`), executed directly against `tanstack-open-api/openapi.json`, and typechecked with `tsc --noEmit --strict` against `effect@4.1.7`.

| Capability | `@effect/openapi-generator@4.1.7` (`--format httpclient`) | `@effect/openapi-generator@4.1.7` (`--format httpapi`) | `@orval/effect@8.51.0` (`client: "effect"`) |
| --- | --- | --- | --- |
| **`tsc --strict` vs `effect@4.1.7`** | Passes (`exit 0`, 867 LOC) | Passes (`exit 0`) | Passes (`exit 0`, 931 LOC) |
| **Effect v4 `Schema` syntax** | Native v4 (`Schema.Literals`, `Schema.optionalKey`, `Schema.StructWithRest`, `.check(Schema.isInt())`) | Native v4 + `effect/http-api` (`HttpApi`, `HttpApiGroup`, `HttpApiEndpoint`, `HttpApiSchema`) | Auto-detects Effect v4 via `package.json` (`override.effect.version: 4` supported); emits v4 `S.Literals`, `S.String.check(S.isPattern(...))`, `S.withDecodingDefaultType(Effect.succeed(...))` |
| **Generates HTTP Client** | **Yes** — full `make(httpClient, options?)` returning Effect methods over `effect/http/HttpClient` | **Yes** — generates `HttpApi` definition consumed via `HttpApiClient.make(Client)` | **No** — schemas only; requires a second Orval target (`fetch`/`react-query`) + manual `customFetch` + manual `defineContract` |
| **Multipart upload (`POST /api/v1/files`)** | Generates `export type __ClientMultipartFile = globalThis.File \| globalThis.Blob`, `Schema.instanceOf(globalThis.Blob)`, and `HttpClientRequest.bodyFormDataRecord(...)` | Generates `ApiV1FilesRequestFormData.pipe(HttpApiSchema.asMultipart())` | Emits `PostApiV1FilesBody = S.Struct({ file: S.instanceOf(File) })` (misses `Blob`) |
| **Binary download (`GET /api/v1/files/{id}/download`)** | Generates **both** buffered `Effect<Uint8Array>` (`decodeBinary`) and streaming `GET/api/v1/files/{id}/downloadStream` returning `Stream<Uint8Array>` | Generates `HttpApiSchema.asUint8Array()` | **Omits** `GetApiV1FilesIdDownload200Response` (only generates params + 4xx error schemas) |
| **SSE (`GET /api/v1/tasks/live`)** | Generates `GET/api/v1/tasks/liveSse` returning `Stream` via `Sse.decodeDataSchema(ApiV1TasksLive200Sse)` — **see critical caveats in §1.3 & §3.2** | **Skipped with warning** (`WARNING [sse-operation-skipped]`: requires `x-effect-stream` vendor extension) | **Omits** `GetApiV1TasksLive200Response` (only generates query params + 4xx/5xx error schemas) |
| **Query params** | Generates `ApiV1TasksParams` + `HttpClientRequest.setUrlParams(...)` (`UrlParams.fromInput` cleanly drops `undefined` entries) | Generates `HttpApiEndpoint.get(..., { query: ApiV1TasksQuery })` | Generates `GetApiV1TasksQueryParams` with `S.withDecodingDefaultType(Effect.succeed(...))` |
| **Typed HTTP errors** | Uses `HttpClientResponse.matchStatus` to decode every declared non-2xx status into `ClientError<Tag, Payload>` in the Effect error channel `E` | Declares status-annotated error schemas (`HttpApiSchema.status(401)`) on each endpoint | Emits one standalone `S.Struct` per status (`GetApiV1Tasks401Response`), requires manual `defineContract` + `decodeApiError` wiring |
| **Handling missing `operationId`s** | Falls back to string keys like `client["GET/api/v1/tasks"]` and emits **20 `WARNING [naming-collision]`** renames (`ApiV1TasksId4013`) | Same 20 naming collisions + requires `HttpApiMiddleware` implementation for `BearerAuthOrCookieAuthSecurityMiddleware` | Synthesizes unique names (`GetApiV1Tasks200Response`, `PatchApiV1TasksId200Response`) with zero collisions |

### 1.3 Real Compatibility Gaps & Mitigations for `@effect/openapi-generator@4.1.7`

1. **Missing `operationId`s cause awkward method names and 20 naming collisions**:
   - Because `hono-open-api` emits no `operationId`s and inlines error schemas, `openapigen` names methods `"GET/api/v1/tasks"` and suffixes colliding schemas (`ApiV1Me2002`, `ApiV1TasksId4013`).
   - **Verified mitigation**: `openapigen` supports `--patch <file.json>` (RFC 6902 JSON Patch) natively (`packages/tools/openapi-generator/src/OpenApiPatch.ts`). Testing a patch adding `operationId` (`listTasks`, `createTask`) produced clean `client.listTasks(...)` / `ListTasks200` identifiers and removed those collision warnings. Long-term, adding `operationId`s (and registering `ErrorResponseSchema` in `components.schemas`) upstream in `hono-open-api` fixes this at the source; until then, a checked-in `openapi.patch.json` solves it cleanly during `pnpm generate:api`.
2. **OpenAPI 3.0 `additionalProperties` default produces `Schema.StructWithRest`**:
   - Because OpenAPI 3.0 treats omitted `additionalProperties` as allowed, `openapigen` wraps object schemas in `Schema.StructWithRest(Schema.Struct(...), [Schema.Record(Schema.String, Schema.Json)])`, giving inferred types `& { readonly [x: string]: Schema.Json }`. This is structurally safe for forward-compatible API responses, though note that `exactOptionalPropertyTypes` / excess-property checks on request payloads are relaxed unless `additionalProperties: false` is set in the spec/patch.
3. **Do NOT use `openapigen`'s generated `GET/api/v1/tasks/liveSse` method**:
   - First, `openapi.json` declares `text/event-stream` as `{ type: "string" }`, so `openapigen` calls `Sse.decodeDataSchema(Schema.String)` — which runs `Schema.fromJsonString(Schema.String)` and **fails with `SchemaError`** when `hono-open-api` sends JSON object frames (`{"data":[...],"meta":{...}}`).
   - Second, `Sse.decodeDataSchema` uses `Sse.decode`, which **fails the stream on `retry: 3000`** (see §3.2).
   - Third, `executeStreamRequest` uses `HttpClient.filterStatusOk(client)`, bypassing typed JSON error decoding on `400/401/403/422/429/503`.
   - Use a dedicated `TasksLiveStream` service built on `HttpClient` + `Sse.makeParser` (§3) while using `openapigen` for all request/response REST endpoints.
4. **Per-endpoint `ClientError` tags vs unified domain errors**:
   - `openapigen` wraps every declared error response in `ClientError<"<Op><Status>", Payload>` (e.g., `ClientError<"ListTasks401", ListTasks401>`), which prevents a single `Effect.catchTag("UnauthorizedError", ...)` handler across endpoints. Wrap/map `ClientError` + `HttpClientError` + `SchemaError` at the API service boundary into the 11 unified domain errors (§2.4).
5. **Format choice**: Prefer `--format httpclient` over `--format httpapi` (which skips SSE and requires implementing `BearerAuthOrCookieAuthSecurityMiddleware` boilerplate for an external Hono server we don't implement in Effect) and over `--format httpclient-type-only` (which omits runtime `Schema` decoders).

**Citations**:
- `@effect/openapi-generator@4.1.7`: `node_modules/@effect/openapi-generator/dist/{OpenApiGenerator.js,HttpApiTransformer.js,OpenApiPatch.d.ts,bin.js}` (`https://github.com/Effect-TS/effect/tree/main/packages/tools/openapi-generator`)
- `@orval/effect@8.51.0`: `node_modules/@orval/effect/dist/{index.mjs,index.d.mts}` (`https://github.com/orval-labs/orval/tree/master/packages/effect`)
- `Guiguerreiro39/tanstack-open-api`: `openapi.json`, `orval.config.ts`, `src/shared/api/contracts.ts`

---

## 2. Effect v4 `HttpClient` Architecture, Middleware, and Typed Errors

### 2.1 Exact Effect v4 Module Paths (`effect@4.1.7`)

In Effect v4 (`effect@4.1.7`), HTTP and encoding modules are bundled directly inside `effect` — `@effect/platform` is no longer needed for HTTP clients:

- `effect/http/HttpClient` (`HttpClient`, `mapRequest`, `mapRequestEffect`, `transformResponse`, `filterStatusOk`, `retryTransient`, `TracerPropagationEnabled`, `TracerHeaderFilter`, `SpanNameGenerator`, `layerMergedContext`)
- `effect/http/HttpClientRequest` (`get`, `post`, `patch`, `del`, `prependUrl`, `setHeader`, `setHeaders`, `bearerToken`, `setUrlParams`, `bodyJson`, `bodyJsonUnsafe`, `bodyFormDataRecord`, `bodyStream`)
- `effect/http/HttpClientResponse` (`matchStatus`, `schemaBodyJson`, `filterStatusOk`, `fromWeb`, `toWeb`)
- `effect/http/HttpClientError` (`HttpClientError`, `TransportError`, `EncodeError`, `InvalidUrlError`, `StatusCodeError`, `DecodeError`, `EmptyBodyError`, `isHttpClientError`)
- `effect/http/FetchHttpClient` (`layer`, `Fetch`, `RequestInit`, `StreamBodyFallback`)
- `effect/http/HttpTraceContext` (`toHeaders`, `fromHeaders`, `w3c`, `b3`, `xb3`)
- `effect/http/Headers`, `effect/http/UrlParams`, `effect/http/HttpBody`, `effect/http/Cookies`

### 2.2 Built-in W3C `traceparent` Propagation & CORS Caveat

Reading `node_modules/effect/dist/http/HttpClient.js` and `HttpTraceContext.js` (verified by live execution with a mock `Fetch` in `effect@4.1.7`):

- Every `HttpClient.execute` call automatically creates an Effect client span and, when `HttpClient.TracerPropagationEnabled` is `true` (default), sets **both** `b3` and W3C `traceparent` headers via `HttpTraceContext.toHeaders(span)`:
  ```
  b3: <32-hex-traceId>-<16-hex-spanId>-1
  traceparent: 00-<32-hex-traceId>-<16-hex-spanId>-01
  ```
- This **completely replaces** `tanstack-open-api`'s manual `createW3CTraceparent()` (`src/shared/api/fetch.ts:61-69`) and matches `hono-open-api`'s `src/core/observability/trace.ts` (`/^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/`).
- **CORS preflight check**:
  - `FetchHttpClient.d.ts` explicitly warns: *"Trace propagation is on by default, and a browser preflight fails unless the target allows `b3` and `traceparent`."*
  - `hono-open-api` (`src/app.ts:101`) configures `cors({ origin: deps.env.CORS_ORIGINS, credentials: true })` without a fixed `allowHeaders` list, so Hono reflects the browser's `Access-Control-Request-Headers` — meaning `traceparent`, `b3`, and `X-Request-Id` all succeed against `hono-open-api`.
  - **Actionable guardrail**: For direct browser `PUT` uploads to third-party presigned S3/R2 URLs (where `Access-Control-Allow-Headers` is restricted), explicitly disable trace propagation on that client:
    ```ts
    Effect.provideService(HttpClient.TracerPropagationEnabled, false)
    ```

### 2.3 Middleware Patterns: Base URL, `X-Request-Id`, Cookies vs Bearer, SSR Forwarding

- **Cookies (`credentials: "include"`)**: Provided via the `FetchHttpClient.RequestInit` service layer:
  ```ts
  import * as FetchHttpClient from "effect/http/FetchHttpClient"
  import * as Layer from "effect/Layer"

  export const BrowserHttpLayer = FetchHttpClient.layer.pipe(
    Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { credentials: "include" })),
  )
  ```
- **Base URL, `X-Request-Id`, and Bearer / SSR header forwarding**: Composed with `HttpClient.mapRequest` and `HttpClient.mapRequestEffect`. `HttpClientRequest.bearerToken(req, token)` accepts `string | Redacted.Redacted` and automatically keeps `Redacted` tokens scrubbed from spans, logs, and error inspections:
  ```ts
  import * as Effect from "effect/Effect"
  import * as HttpClient from "effect/http/HttpClient"
  import * as HttpClientRequest from "effect/http/HttpClientRequest"

  export const makeApiHttpClient = (options: {
    readonly baseUrl: string
    readonly getAuthHeaders?: () => Effect.Effect<{
      readonly bearerToken?: string
      readonly cookie?: string
      readonly origin?: string
    }>
  }) =>
    Effect.gen(function* () {
      const base = yield* HttpClient.HttpClient
      return base.pipe(
        HttpClient.mapRequest((req) => {
          const withBase = HttpClientRequest.prependUrl(req, options.baseUrl)
          return withBase.headers["x-request-id"]
            ? withBase
            : HttpClientRequest.setHeader(withBase, "X-Request-Id", `req_${crypto.randomUUID()}`)
        }),
        HttpClient.mapRequestEffect((req) =>
          Effect.gen(function* () {
            if (!options.getAuthHeaders) return req
            const auth = yield* options.getAuthHeaders()
            let next = req
            if (auth.bearerToken) next = HttpClientRequest.bearerToken(next, auth.bearerToken)
            if (auth.cookie) next = HttpClientRequest.setHeader(next, "cookie", auth.cookie)
            if (auth.origin) next = HttpClientRequest.setHeader(next, "origin", auth.origin)
            return next
          }),
        ),
      )
    })
  ```
- **Testing**: `FetchHttpClient.Fetch` is a `Context.Reference<typeof globalThis.fetch>`, enabling zero-`vi.mock` transport injection in tests alongside or instead of MSW.

### 2.4 Error Modeling & Decoding All 11 HTTP Status Codes (`Schema.TaggedError` vs `Data.TaggedError`)

**Important v4 API verification**: `Schema.TaggedErrorClass` (seen in earlier v4 previews) **does not exist in `effect@4.1.7`**. The stable APIs in `effect@4.1.7` are:
- `Schema.TaggedError<Self>()("Tag", { ...fields })` (`effect/Schema`, `@since 3.10.0`, stable in `4.1.7`): schema-backed, serializable, yieldable in `Effect.gen`, works with `Effect.catchTag`. Use for the **11 HTTP API domain error classes** (`400 BadRequestError`, `401 UnauthorizedError`, `403 ForbiddenError`, `404 NotFoundError`, `408 RequestTimeoutError`, `409 ConflictError`, `413 PayloadTooLargeError`, `422 ValidationError` with parsed `issues`, `429 RateLimitError`, `500 InternalServerError`, `503 ServiceUnavailableError`).
- `Data.TaggedError("Tag")<{ ... }>()` (`effect/Data`): lightweight yieldable error without serialization overhead. Use for internal/transport errors holding arbitrary `cause: unknown` (`SchemaDecodeError`, `UnknownError`).

**Normalizing `hono-open-api` responses**:
- `hono-open-api` (`src/core/errors.ts`) guarantees `{ error: { code, message, requestId, details? } }` for all 11 status codes across `/api/v1/*` (with `details` carrying Zod issue arrays on `422`), **except** `GET /ready` `503` which returns `{ status: "unhealthy", timestamp, checks }` (preserve raw payload on `ServiceUnavailableError.data`).
- When wrapping `@effect/openapi-generator` calls, a single `mapToApiError(err)` function inspects:
  1. `openapigen` `ClientError` (`err.response.status`, `err.cause?.error`, fallback `err.response.headers["x-request-id"]`),
  2. `HttpClientError` (`StatusCodeError` for undeclared statuses like `408`/`500`, `TransportError` -> `UnknownError`),
  3. `Schema.SchemaError` -> `SchemaDecodeError`.
- **401 side-effect hook**: Use `HttpClient.transformResponse` (or a `tapErrorTag("UnauthorizedError", ...)` combinator at the client layer) to clear/invalidate the session atom/cache on `401` while letting `403` propagate cleanly to in-place UI refusal states.

**Citations**:
- `effect@4.1.7`: `node_modules/effect/dist/http/{HttpClient.js,HttpClient.d.ts,FetchHttpClient.js,FetchHttpClient.d.ts,HttpClientRequest.d.ts,HttpClientResponse.d.ts,HttpClientError.d.ts,HttpTraceContext.js}`
- `effect@4.1.7`: `node_modules/effect/dist/{Schema.d.ts,Data.d.ts}`
- `Guiguerreiro39/hono-open-api`: `src/app.ts`, `src/core/errors.ts`, `src/core/observability/trace.ts`

---

## 3. Effect v4 Native SSE / `Stream` Parsing & Reconnection

### 3.1 `hono-open-api` `/api/v1/tasks/live` Wire Contract

From `Guiguerreiro39/hono-open-api/src/core/realtime/sse.ts` and `src/modules/tasks/tasks.handlers.ts`:

- **Auth**: Cookie (`better-auth.session_token`) OR `Authorization: Bearer <token>` header. Never `?token=` query params.
- **Pre-stream failures**: Returned as normal JSON error envelopes (`400`, `401`, `403`, `422`, `429`, `503` when shutting down or `MAX_SSE_CONNECTIONS` exceeded).
- **Stream frames (`text/event-stream`)**:
  - `event: init` — first snapshot (`JSON.stringify({ data, meta })`) **AND `retry: 3000`** (`DEFAULT_SSE_RETRY_MS = 3_000`).
  - `event: update` — subsequent snapshots (`JSON.stringify({ data, meta })`).
  - `event: ping` — heartbeat every `15_000ms` (`DEFAULT_SSE_HEARTBEAT_MS`), `data: {"timestamp": <epochMs>}`.
  - `event: error` — sanitized in-stream error (`{"error":{"code","message","requestId"}}`).

### 3.2 Critical Discovery in `effect/encoding/Sse` (`effect@4.1.7`)

Inspecting `node_modules/effect/dist/encoding/Sse.js` (lines 66–96 & 126–135) revealed **two breaking traps** if `Sse.decode` or `Sse.decodeDataSchema` is used naively against `hono-open-api`:

1. **`Sse.decode()` fails the stream on `retry:` lines**:
   ```js
   // effect@4.1.7 dist/encoding/Sse.js:69-74, 91-93
   const parser = makeParser(event => {
     if (event._tag === "Retry") {
       failure = event; // <- terminates the Channel with Fail(Retry)!
     } else {
       buffer.push(event);
     }
   }, options);
   ```
   Because `hono-open-api` writes `retry: 3000` on the very first `init` frame (`createLiveQueryStream` -> `runFetch(initEvent, true)`), piping `/api/v1/tasks/live` through `Sse.decode()`, `Sse.decodeSchema()`, `Sse.decodeDataSchema()`, or `openapigen`'s `liveSse` will **emit `init` and immediately disconnect with `Sse.Retry`** on every connection!
2. **`Sse.decodeDataSchema(schema)` assumes every frame shares one JSON schema**:
   `hono-open-api` multiplexes `init`/`update` (task list), `ping` (`{ timestamp }`), and `error` (`{ error }`) over one stream. Decoding by `event.event` name is required.

### 3.3 Verified Effect v4 Pattern: `Sse.makeParser` + `FetchHttpClient` + `Stream.retry(Schedule)`

`effect/encoding/Sse` exports the low-level WHATWG-compliant stateful parser `Sse.makeParser(onParse, options)` (handles UTF-8 BOM stripping, CR/LF/CRLF chunk boundaries, `maxEventSize` guard defaulting to 10 MiB, `id`/`event`/`data`/`retry`). Wrapping `Sse.makeParser` in a ~35-line `Channel.fromTransform` (typechecked against `effect@4.1.7`) records `retry:` into a `Ref` without closing the stream:

```ts
import * as Arr from "effect/Array"
import * as Channel from "effect/Channel"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type * as Pull from "effect/Pull"
import * as Ref from "effect/Ref"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import * as Sse from "effect/encoding/Sse"

export const decodeSseEvents = <IE, Done>(
  retryMsRef: Ref.Ref<number | undefined>,
): Channel.Channel<
  Arr.NonEmptyReadonlyArray<Sse.Event>,
  IE | Sse.SseError,
  Done,
  Arr.NonEmptyReadonlyArray<string>,
  IE,
  Done
> =>
  Channel.fromTransform((upstream) =>
    Effect.sync(() => {
      let buffer: Array<Sse.Event> = []
      let failure: Sse.SseError | undefined
      let pendingRetryMs: number | undefined
      const parser = Sse.makeParser((event) => {
        if (event._tag === "Retry") {
          pendingRetryMs = Duration.toMillis(event.duration)
        } else {
          buffer.push(event)
        }
      })

      const pump = Effect.flatMap(upstream, (chunks) =>
        Effect.suspend(() => {
          for (let i = 0; i < chunks.length; i++) {
            const err = parser.feed(chunks[i])
            if (err !== undefined) {
              failure = err
              break
            }
          }
          const retryMs = pendingRetryMs
          pendingRetryMs = undefined
          return retryMs !== undefined ? Ref.set(retryMsRef, retryMs) : Effect.void
        }),
      )

      return Effect.suspend(function loop(): Pull.Pull<
        Arr.NonEmptyReadonlyArray<Sse.Event>,
        IE | Sse.SseError,
        Done
      > {
        if (Arr.isArrayNonEmpty(buffer)) {
          const out = buffer
          buffer = []
          return Effect.succeed(out)
        }
        if (failure !== undefined) {
          return Effect.fail(failure)
        }
        return Effect.flatMap(pump, loop)
      })
    }),
  )
```

**Unified Cookie & Bearer Transport + `Schedule` Backoff**:
- Using `FetchHttpClient` (with `credentials: "include"` and optional `HttpClientRequest.bearerToken`) handles **both** Cookie and Bearer auth through one single Effect `Stream` pipeline — eliminating `eventsource-parser`, eliminating `tanstack-open-api`'s duplicated `EventSource` vs `fetch` code paths (`use-live-query.ts:270-450`), automatically sending `Accept: text/event-stream`, `X-Request-Id`, and W3C `traceparent`, decoding non-2xx JSON errors cleanly before opening the stream, and aborting cleanly via Effect fiber interruption (`AbortSignal`).
- **Reconnection via `Stream.retry` + `Schedule`**:
  - Per `effect/Stream.d.ts`, `Stream.retry` **automatically resets the schedule as soon as the first element passes through the stream again** (replacing manual `attempt = 0`).
  - Cap exponential backoff in Effect v4 using `Schedule.min([Schedule.exponential("1 second"), Schedule.spaced("30 seconds")])` (`Schedule.either` / `Schedule.union` from v3 are replaced by `Schedule.min` / `Schedule.max` in v4), honor server `retry:` via `Schedule.modifyDelay(({ duration }) => ...)`, add jitter via `Schedule.jittered`, and halt on non-retryable 4xx (`400/401/403/404/422`) via `Schedule.while((meta) => isRetryable(meta.input))`:
    ```ts
    const sseRetrySchedule = (
      retryMsRef: Ref.Ref<number | undefined>,
      isRetryable: (error: unknown) => boolean,
    ) =>
      Schedule.min([Schedule.exponential("1 second"), Schedule.spaced("30 seconds")]).pipe(
        Schedule.modifyDelay(({ duration }) =>
          Effect.map(Ref.get(retryMsRef), (serverMs) =>
            serverMs !== undefined && Duration.toMillis(duration) < serverMs
              ? Duration.millis(serverMs)
              : duration,
          ),
        ),
        Schedule.jittered,
        Schedule.while((meta) => isRetryable(meta.input)),
      )
    ```
  - Note: Handle clean EOF (server closes stream without HTTP error, e.g. during rolling deploy) by appending `Stream.concat(Stream.fail(new StreamEndedError()))` before `Stream.retry(...)` so unexpected stream termination triggers reconnection too.

**Citations**:
- `effect@4.1.7`: `node_modules/effect/dist/encoding/{Sse.d.ts,Sse.js}`, `node_modules/effect/dist/{Stream.d.ts,Schedule.d.ts}`
- `Guiguerreiro39/hono-open-api`: `src/core/realtime/sse.ts`, `src/modules/tasks/tasks.handlers.ts`
- `Guiguerreiro39/tanstack-open-api`: `src/shared/lib/hooks/use-live-query.ts`

---

## 4. Effect v4 `Config` & `ConfigProvider` (Replacing `dotenv` + `env.ts`)

### 4.1 Built-in Capabilities in `effect@4.1.7`

Inspecting `node_modules/effect/dist/Config.d.ts` and `ConfigProvider.d.ts`:
- `effect/Config` provides typed primitives (`Config.String`, `Config.NonEmptyString`, `Config.Number`, `Config.Finite`, `Config.Int`, `Config.Port`, `Config.Boolean`, `Config.Literals`, `Config.URL`, `Config.Redacted`, `Config.Duration`, `Config.schema(Schema)`), combinators (`Config.all`, `Config.withDefault`, `Config.option`, `Config.nested`, `Config.orElse`), and typed `Config.ConfigError`.
- `effect/ConfigProvider` ships built-in providers:
  - `ConfigProvider.fromEnv(options?)` — reads `process.env` / `import.meta.env` (default provider on `ConfigProvider.ConfigProvider` `Context.Reference`).
  - `ConfigProvider.fromEnvRecord(record, options?)` — reads an explicit `Record<string, string | undefined>`. **Treats `""` as missing by default** (`preserveEmptyStrings: false`), so `VITE_API_URL=""` triggers `Config.withDefault("")`.
  - `ConfigProvider.fromDotEnv(options?)` (`Effect<ConfigProvider, PlatformError, FileSystem>`) and `ConfigProvider.fromDotEnvContents(contents, options?)` — parses `.env` files natively with optional `{ expandVariables: true }`. **Completely replaces `dotenv` on Node SSR and scripts** when paired with `NodeFileSystem.layer` from `@effect/platform-node@4.1.7`.
  - `ConfigProvider.orElse`, `ConfigProvider.layer`, `ConfigProvider.layerAdd` — compose providers cleanly in Layers and tests (`ConfigProvider.fromEnvRecord({ ... })` in unit tests without mutating `process.env`).

### 4.2 Critical Vite Browser Build Gotcha

Reading `node_modules/effect/dist/ConfigProvider.js`:
```js
export function fromEnv(options) {
  if (options?.env !== undefined) {
    return fromEnvRecord(options.env, options);
  }
  let provider;
  return make(path => Effect.suspend(() => (provider ??= fromEnvRecord({
    ...globalThis.process?.env,
    ...import.meta?.env
  }, options)).load(path)));
}
```
Two issues occur if browser code relies on default `ConfigProvider.fromEnv()`:
1. Vite's build-time `define` replacement rewrites `import.meta.env` / `import.meta.env.VITE_*` in app modules, **not** optional-chained `import.meta?.env` inside pre-bundled `node_modules/effect`.
2. Vite's `import.meta.env` object includes non-string metadata (`DEV: boolean`, `PROD: boolean`, `SSR: boolean`).

### 4.3 Recommended Dual-Environment Pattern (Vite Client + Node SSR)

1. **Define two composable `Config` objects** (mirroring `tanstack-open-api/src/shared/config/env.ts`, keeping `import.meta.env` / `process.env` isolated to `src/shared/config/env.ts`):
   - `ClientConfig`: `VITE_API_URL` (default `""`), `VITE_APP_VERSION` (default `"0.0.0"`), `VITE_SENTRY_DSN` (`Config.option`), `VITE_SENTRY_TRACES_SAMPLE_RATE` (`Config.Finite`, default `0.2`), etc.
   - `ServerConfig`: `API_INTERNAL_URL` (default `"http://localhost:9999"`), `NODE_ENV` (`Config.Literals(["development", "production", "test"])`, default `"development"`), `PORT` (`Config.Port`, default `3001`), `HOST` (default `"0.0.0.0"`).
2. **Browser `ConfigProvider` layer** (explicitly extracts string values from app-side `import.meta.env` so Vite inlines all `VITE_*` variables at build time):
   ```ts
   export const BrowserConfigProviderLayer = ConfigProvider.layer(
     ConfigProvider.fromEnvRecord(
       Object.fromEntries(
         Object.entries(import.meta.env).flatMap(([k, v]) =>
           typeof v === "string" ? [[k, v]] : [],
         ),
       ),
     ),
   )
   ```
   *(Note: If Vite tree-shaking/static replacement strips unreferenced `VITE_*` keys unless accessed explicitly in a given Vite config, verify during `vite build` or construct an explicit object literal mapping each `VITE_*` key.)*
3. **Node SSR `ConfigProvider` layer** (replaces `dotenv` completely; real `process.env` takes precedence over `.env`, missing `.env` gracefully falls back):
   ```ts
   export const ServerConfigProviderLayer = ConfigProvider.layer(
     Effect.gen(function* () {
       const dotEnv = yield* ConfigProvider.fromDotEnv({
         path: ".env",
         expandVariables: true,
       }).pipe(Effect.orElseSucceed(() => ConfigProvider.fromEnvRecord({})))
       return ConfigProvider.fromEnv().pipe(ConfigProvider.orElse(dotEnv))
     }),
   )
   ```
4. **Tests**: Swap configuration cleanly via `ConfigProvider.layer(ConfigProvider.fromEnvRecord({ ... }))` with zero global `process.env` mutation.

**Citations**:
- `effect@4.1.7`: `node_modules/effect/dist/{Config.d.ts,ConfigProvider.d.ts,ConfigProvider.js}`
- `Guiguerreiro39/tanstack-open-api`: `src/shared/config/env.ts`, `package.json`

---

## 5. Better Auth HTTP Endpoints in `hono-open-api` & Replacing `better-auth/client`

### 5.1 Backend Configuration (`Guiguerreiro39/hono-open-api`)

From `src/app.ts` and `src/infra/auth/index.ts` (`better-auth@1.6.25`):
- **Mount**: `.on(["POST", "GET"], "/api/auth/*", c => deps.auth.handler(c.req.raw))` behind `createAuthRateLimiter(deps)`.
- **Enabled features & plugins**:
  - `emailAndPassword: { enabled: true, requireEmailVerification: false }`
  - `session.cookieCache.enabled = false`
  - `rateLimit.enabled = false` (enforced by Hono middleware instead)
  - `advanced.defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure: NODE_ENV === "production" || BETTER_AUTH_URL.startsWith("https://") }`
  - `advanced.database.generateId = "uuid"`
  - `trustedOrigins`: `[...CORS_ORIGINS, new URL(BETTER_AUTH_URL).origin]`
  - Plugins: `admin({ ac, roles })`, `bearer()`, `openAPI({ disableDefaultReference: true })`
- **Cookie names**: `better-auth.session_token` (HTTP/dev) or `__Secure-better-auth.session_token` (HTTPS/prod). No `session_data` cookie is set because `cookieCache` is disabled.
- **Bearer auth**: `bearer()` plugin accepts `Authorization: Bearer <token>` on all `/api/auth/*` and `/api/v1/*` routes (`auth.api.getSession({ headers })`), and sign-up/sign-in return `token` in the JSON body (and `set-auth-token` response header).
- **OpenAPI schema endpoint**: `GET /api/auth/open-api/generate-schema` returns an OpenAPI `3.1.1` document with 45 paths (base server `.../api/auth`).

### 5.2 Exact Endpoints Used by the Frontend (Verified Against Live Better Auth Handler)

Auditing `tanstack-open-api/src/` shows only **4 Better Auth HTTP endpoints** are called at runtime (profile reads/updates already go through `/api/v1/me`):

| Operation | Method & Path | Request Body / Query | `200 OK` Response | Non-2xx / Edge Behavior |
| --- | --- | --- | --- | --- |
| **Sign Up** | `POST /api/auth/sign-up/email` | `{ name, email, password, image?, callbackURL?, rememberMe? }` | `{ token: string, user: User }` + `Set-Cookie` | `400` / `422` `{ code, message }` (e.g. validation / user exists) |
| **Sign In** | `POST /api/auth/sign-in/email` | `{ email, password, callbackURL?, rememberMe? }` | `{ redirect: false, token: string, url?: string \| null, user: User }` + `Set-Cookie` | `401` `{ code, message }` (invalid credentials), `400` validation |
| **Sign Out** | `POST /api/auth/sign-out` | Empty or `{}` (send `{}` + `Content-Type: application/json`) | `{ success: boolean }` + clears session cookie | Requires session cookie or Bearer token |
| **Get Session** | `GET /api/auth/get-session` | Optional `?disableCookieCache=true` (no-op since backend disabled cookie cache, safe to keep) | **`{ session: Session, user: User }` OR `null` when unauthenticated!** | Returns **`200 null`** (NOT `401`) when logged out |

Additional endpoints exposed by `hono-open-api` (verified via `auth.test.ts` and `/api/auth/open-api/generate-schema`) if future admin/session UIs are added:
- Session/account: `GET /api/auth/list-sessions`, `POST /api/auth/revoke-session`, `POST /api/auth/change-password`, `POST /api/auth/update-user` (redundant with `PATCH /api/v1/me`).
- Admin plugin: `GET /api/auth/admin/list-users`, `GET /api/auth/admin/get-user`, `POST /api/auth/admin/create-user`, `POST /api/auth/admin/update-user`, `POST /api/auth/admin/set-role`, `POST /api/auth/admin/ban-user`, `POST /api/auth/admin/unban-user`, `POST /api/auth/admin/impersonate-user`, `POST /api/auth/admin/stop-impersonating`, `POST /api/auth/admin/list-user-sessions`, `POST /api/auth/admin/revoke-user-session`, `POST /api/auth/admin/revoke-user-sessions`, `POST /api/auth/admin/remove-user`, `POST /api/auth/admin/has-permission`.

### 5.3 Critical Wire-Format & Security Quirks When Replacing `better-auth/client`

1. **`GET /api/auth/get-session` returns `200 null` when unauthenticated** (verified live against `better-auth@1.6.25`):
   - Schema MUST be `Schema.NullOr(AuthEnvelopeSchema)` so `null` decodes cleanly to unauthenticated state instead of throwing a `SchemaDecodeError`.
2. **Better Auth error envelope differs from Hono's API error envelope** (verified live):
   - Better Auth returns flat `{ code?: string, message: string }` (e.g. `400 {"message":"[body.password] Invalid input: expected string, received undefined","code":"VALIDATION_ERROR"}`), whereas `/api/v1/*` returns `{ error: { code, message, requestId, details? } }`.
   - The Effect `AuthClient` error decoder must accept **both** shapes (`body?.error ?? body`) and read `X-Request-Id` from response headers when absent in the JSON body.
3. **CSRF `Origin` header requirement**:
   - Better Auth validates `Origin` against `trustedOrigins` on mutating `POST` requests carrying cookies. Browsers attach `Origin` automatically; any SSR server-side `POST` to `/api/auth/*` forwarding `Cookie` must also forward `Origin` (or authenticate via `Authorization: Bearer`). `GET /api/auth/get-session` during SSR only needs `cookie` / `authorization` forwarded.
4. **Removing `better-auth` from `src/shared/lib/rbac.ts`**:
   - In `tanstack-open-api/src/shared/lib/rbac.ts`, `better-auth/plugins/access` and `better-auth/plugins/admin/access` are imported **solely** to build `accessControl` and `accessRoles` for `adminClient(...)` in `src/features/auth/api/client.ts`.
   - The actual frontend permission engine (`hasPermission`, `canAccessResource`, `normalizeRole`, `ROLE_STATEMENTS`) is already 100% pure TypeScript. Dropping `accessControl`/`accessRoles` eliminates the last import of `better-auth` from the entire frontend!

### 5.4 Verdict: Hand-Typed Effect `AuthClient` vs Codegen from `/api/auth/open-api/generate-schema`

- Running `@effect/openapi-generator@4.1.7` on `hono-open-api`'s `/api/auth/open-api/generate-schema` **does succeed and typechecks (`exit 0`)**, including `Schema.Union([..., Schema.Null])` for `GetSession200` — **but emits 2,570 lines** covering 45 endpoints (OAuth callbacks, passkeys, email verification, admin CRUD) and still needs custom error normalization for Better Auth's flat error JSON.
- **Recommendation**: **Replace `better-auth` completely with a lean, hand-typed Effect `AuthClient` service (~120 LOC)** using the shared `HttpClient` layer (`signInEmail`, `signUpEmail`, `signOut`, `getSession`), plus pure-TS `rbac.ts`. Use `/api/auth/open-api/generate-schema` only as a contract-test reference if additional auth/admin endpoints are added later.

**Citations**:
- `Guiguerreiro39/hono-open-api`: `src/app.ts`, `src/infra/auth/index.ts`, `src/infra/auth/auth.test.ts`, `src/modules/auth/auth.test.ts`, `src/core/auth/permissions.ts`, `package.json`
- `Guiguerreiro39/tanstack-open-api`: `src/features/auth/api/client.ts`, `src/features/auth/api/session.ts`, `src/shared/lib/rbac.ts`
- Live handler verification against `better-auth@1.6.25` (`/api/auth/open-api/generate-schema`, `/api/auth/get-session`, `/api/auth/sign-in/email`)
