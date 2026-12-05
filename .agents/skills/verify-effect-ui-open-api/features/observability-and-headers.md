# Observability, Trace Headers, & Proxy Discipline (`observability-and-headers`)

Verifies W3C `traceparent` (zero `b3`) and `X-Request-Id` header propagation across browser, Effect `HttpServer` reverse proxy, and `hono-open-api`, `Cause`-based separation of expected `4xx` breadcrumbs vs `5xx` `Defect`s, conditional `/otlp` `OtlpProxy`, and zero-leak Tier 2 adapters.

## Sub-features

- `w3c-trace-and-request-id`: Every `/api/*` request emits a valid `traceparent` (`00-<32-hex>-<16-hex>-<2-hex>`) and `X-Request-Id` while stripping `b3`.
- `expected-4xx-vs-5xx-defect`: Expected `4xx` domain errors emit redacted `Effect.logWarning` breadcrumbs (`[ErrorReporter.ignore] = true`, zero `Failed` component defects); `5xx` / transport outages report `Defect`s via `ErrorReporter`.
- `conditional-otlp-proxy`: `/otlp/v1/{traces,logs,metrics}` returns `404` when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset, and enforces `1 MiB` body cap (`413`) and OTLP content-type (`415`) when configured.
- `tier2-zero-leak`: With `VITE_SENTRY_DSN` and `VITE_DD_CLIENT_TOKEN` unset, zero requests go to `sentry.io` or `datadoghq.com`, and `dist/` contains 0 bytes of `@effect/ui-devtools`.
- `bad-gateway-502`: Proxying `/api/*` to an unreachable upstream returns HTTP `502` JSON `{ error: { code: "BAD_GATEWAY", message: "Upstream service unreachable", requestId } }`.

## How to get to it (user POV)

- Trigger normal API traffic across `/`, `/tasks`, and `/files` while watching browser Network headers, server logs (`.verification/stage-a-dev.log` / `.verification/stage-b-prod.log`), and `@effect/ui-devtools` MCP entries.

## Driving it with Stage A (Browser + DevTools MCP) & Stage B

Preconditions: Stage A on `:3000`, live `hono-open-api` on `:9999`; then Stage B (`node dist/server/index.js`) on `:3000`.

- **Outbound trace & correlation headers**: Inspect any `/api/v1/*` request in browser Network tab:
  - Assert `x-request-id` is present and echoed on the response.
  - Assert `traceparent` matches `^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$`.
  - Assert `b3` header is **absent**.
  - Cross-correlate `requestId` against DevTools MCP `list_entries({ field: { name: "requestId", value: "<requestId>" } })` when surfaced in error/command payloads.
- **Expected `4xx` breadcrumb discipline**: Trigger a validation or not-found error (e.g., submit invalid credentials on `/login` for `401`/`400` or invalid payload). Call MCP `count_entries` and assert `Failed === 0`, and check `.verification/stage-a-dev.log` / browser console that no password or token appears in plaintext.
- **Conditional `/otlp` `OtlpProxy`**:
  - Unconfigured default: `curl -sS -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' -d '{}' http://127.0.0.1:3000/otlp/v1/traces` → assert `404`.
  - Assert `GET /health` and `/otlp/*` do not emit noisy trace spans (`HttpMiddleware.TracerDisabledWhen`).
- **Tier 2 zero-leak**: Inspect browser Network panel and `dist/client/assets/` — confirm zero requests to `sentry.io` or `datadoghq.com` when DSN/client token are unset, and confirm `dist/client` + `dist/server` contain 0 bytes of `@effect/ui-devtools`.
- **Stage B `502` Bad Gateway check**: Start an isolated Stage B probe on an unused port (e.g. `PORT=3099 API_INTERNAL_URL=http://127.0.0.1:19999 node dist/server/index.js`), run `curl -sS -w '\n%{http_code}\n' http://127.0.0.1:3099/api/health`, assert status `502` and body contains `"code":"BAD_GATEWAY"` plus `"requestId"`, then stop the probe PID.

## Gotchas

- `Otlp.layerJson` in the browser is opt-in via `VITE_OTLP_ENABLED=true`; do not expect browser `/otlp/v1/*` POSTs when `VITE_OTLP_ENABLED` is `false`.
- `TelemetryUser` carries strictly `{ id, role } | null`—if `email` ever appears in telemetry attributes or logs, treat it as a PII regression and fail verification.
