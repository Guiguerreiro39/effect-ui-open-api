# Deployment Guide

`effect-ui-open-api` ships as a multi-architecture (`linux/amd64`, `linux/arm64`) non-root container image published to GitHub Container Registry (GHCR) with SLSA Build Provenance attestations.

## Container Runtime Overview

The 5-stage `Dockerfile` (`base` → `deps` → `build` → `prod-deps` → `runtime`) builds a hardened `node:24-slim` image that:

- Runs as non-root `USER node` on port `3000` (`CMD ["node", "dist/server/index.js"]`).
- Strips all `.map` source maps before the runtime stage and embeds `0` bytes of `@effect/ui-devtools`.
- Serves:
  - `GET /health` — liveness check returning `200` with `{"status":"ok",...}` and `cache-control: no-cache, no-store, must-revalidate`.
  - `POST /otlp/v1/traces` — same-origin OTLP browser proxy (returns `404` when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset).
  - `/api/*` and `/_storage/*` — streaming reverse proxy to `API_INTERNAL_URL` (preserves `Set-Cookie`, strips hop-by-hop headers, sets `X-Accel-Buffering: no` for SSE, and returns `502` `BAD_GATEWAY` JSON when upstream is unreachable).
  - `/assets/*` and SSR routes (`src/routes/home.ts`, `src/routes/login.ts`, `src/routes/tasks.ts`, `src/routes/files.ts`, `src/routes/showcase.ts`, `src/routes/not-found.ts`).

### Configuration Matrix

| Scope | Variable | Default | Notes |
| :--- | :--- | :--- | :--- |
| Runtime (`ServerConfig`) | `PORT` | `3000` | Listening HTTP port inside the container |
| Runtime (`ServerConfig`) | `HOST` | `0.0.0.0` | Bind interface |
| Runtime (`ServerConfig`) | `API_INTERNAL_URL` | `http://localhost:9999` | Internal URL for `hono-open-api` SSR & reverse proxy |
| Runtime (`ServerConfig`) | `SSR_RENDER_BUDGET_MS` | `500` | Per-request SSR render budget |
| Runtime (`ServerConfig`) | `OTEL_EXPORTER_OTLP_ENDPOINT` | _(empty)_ | Enables server OTLP export and `/otlp/v1/traces` proxy when set |
| Runtime (`ServerConfig`) | `OTEL_SERVICE_NAME` | `effect-ui-open-api-web` | OpenTelemetry service name |
| Runtime (`ServerConfig`) | `OTEL_EXPORTER_OTLP_HEADERS` | _(empty)_ | Optional OTLP exporter auth headers |
| Build-time (`ClientConfig`) | `VITE_API_URL`, `VITE_APP_VERSION`, `VITE_OTLP_ENABLED`, `VITE_SENTRY_*`, `VITE_DD_*` | See `.env.example` | 12 canonical keys baked into `dist/client` at Docker build time (`ARG`) |

## Coolify Docker Compose Integration

In Coolify, deploy `effect-ui-open-api` as a **Docker Compose** stack alongside `hono-open-api` so browser requests hit `effect-ui-open-api` on one origin and SSR/proxy traffic flows to `hono-open-api` over the private Compose network.

```yaml
services:
  web:
    image: ghcr.io/<owner>/effect-ui-open-api:latest
    environment:
      NODE_ENV: production
      PORT: "3000"
      HOST: "0.0.0.0"
      API_INTERNAL_URL: http://api:9999
      SSR_RENDER_BUDGET_MS: "500"
      OTEL_EXPORTER_OTLP_ENDPOINT: ${OTEL_EXPORTER_OTLP_ENDPOINT:-}
      OTEL_SERVICE_NAME: effect-ui-open-api-web
      OTEL_EXPORTER_OTLP_HEADERS: ${OTEL_EXPORTER_OTLP_HEADERS:-}
    depends_on:
      api:
        condition: service_healthy
    stop_grace_period: 15s
    healthcheck:
      test:
        [
          "CMD",
          "node",
          "-e",
          "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))",
        ]
      interval: 10s
      timeout: 3s
      retries: 5
      start_period: 10s

  api:
    image: ghcr.io/<owner>/hono-open-api:latest
    # Configure hono-open-api database, Better Auth, and S3/R2 env vars in Coolify
    healthcheck:
      test:
        [
          "CMD",
          "node",
          "-e",
          "fetch('http://127.0.0.1:9999/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))",
        ]
      interval: 10s
      timeout: 3s
      retries: 5
      start_period: 10s
```

### Coolify Reverse Proxy Notes

- **Domain & port mapping**: Do not hardcode `ports: ["3000:3000"]` in Coolify Compose stacks when Coolify manages TLS via Traefik/Caddy—assign your public domain to the `web` service on internal port `3000`.
- **SSE (`Live Query`) streaming**: `effect-ui-open-api` forwards `/api/v1/tasks/live` with `X-Accel-Buffering: no`. Ensure your ingress proxy does not buffer `text/event-stream` responses or apply short idle read timeouts to `/api/v1/tasks/live`.
- **Cookie & origin forwarding**: Keep the public domain pointed at `web` (same-origin `/api/*` proxy) so session cookies work cleanly without cross-site CORS issues, and configure `hono-open-api`'s trusted origin to match the public domain.

## Opt-In Automated Deploys (`.github/workflows/deploy-coolify.yml`)

The release pipeline (`.github/workflows/release.yml`) runs three chained jobs when Release-Please cuts a release:

1. `release` — evaluates conventional commits and publishes a GitHub Release + version tag.
2. `publish-container` — builds and pushes multi-arch GHCR images (`<version>`, `<major>.<minor>`, `latest`, `sha-<commit>`) with SLSA provenance attestation.
3. `deploy-coolify` — invokes the reusable workflow `./.github/workflows/deploy-coolify.yml` with `secrets: inherit`.

### Enabling Coolify Auto-Deploy

Add these two repository (or environment) secrets in GitHub Settings → Secrets and variables → Actions:

| Secret | Description |
| :--- | :--- |
| `COOLIFY_WEBHOOK_URL` | Coolify application/stack deploy webhook URL (e.g. `https://coolify.example.com/api/v1/deploy?uuid=<uuid>&force=false`) |
| `COOLIFY_TOKEN` | Coolify API bearer token sent via `Authorization: Bearer <token>` |

### Behavior

- **Opt-in by default**: When **both** `COOLIFY_WEBHOOK_URL` and `COOLIFY_TOKEN` are unset, `deploy-coolify.yml` logs a GitHub Actions notice + job summary and exits `0` without failing the release pipeline. When only one of the two secrets is configured, the workflow fails loudly (`::error::`, `exit 1`) so partial misconfiguration is caught immediately. Coolify webhook redeploys pull `:latest` unless the image tag is manually pinned in Coolify.
- **Loud failure on non-2xx**: When both secrets are configured, any curl transport failure or non-2xx HTTP status code from Coolify fails the job loudly (`exit 1`) with the HTTP status code and response payload.
- **Manual deploys & cache busting**: Trigger **Actions → Deploy to Coolify → Run workflow** (`workflow_dispatch`). Check the `force` boolean input to pass `force=true` on the webhook URL and force a fresh pull/redeploy without cache.

## Rollback

To roll back to a previous release:

1. Pin the `web` service image tag in Coolify Compose from `:latest` to the desired immutable semver tag (for example, `ghcr.io/<owner>/effect-ui-open-api:0.2.0`) or digest.
2. Optionally verify the image's SLSA provenance before promoting:
   ```bash
   gh attestation verify oci://ghcr.io/<owner>/effect-ui-open-api:0.2.0 --owner <owner>
   ```
3. Redeploy the stack in Coolify (or via **Deploy to Coolify** with `force: true`).
