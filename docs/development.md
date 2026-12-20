# Development Guide

This guide covers local development, port-free OpenAPI **Contract Dump** syncing, and the reference pattern for graduating to full-stack Docker Compose + Playwright E2E testing when pairing `effect-ui-open-api` with `hono-open-api`.

## Prerequisites & Local Setup

- **Node.js 24** (pinned in `.node-version`) and **pnpm** (pinned in `package.json#packageManager`).
- In offline sandboxes or isolated git worktrees where Corepack cannot reach the npm registry, use the pre-installed `pnpm` binary directly (`COREPACK_ENABLE_NETWORK=0` and `pnpm install --offline --frozen-lockfile`).

```bash
cp .env.example .env
pnpm install --frozen-lockfile
pnpm dev
```

Common local verification commands:

- `pnpm typecheck` — `tsc --noEmit` with `@effect/language-service` diagnostics.
- `pnpm lint` — Biome check with `--error-on-warnings` and `biome-plugins/` GritQL rules.
- `pnpm test` / `pnpm test:fuzz` — Vitest 5 suite plus deterministic `first`/`last` render-timing fuzzing.
- `pnpm build` — Two-step Vite 8 build (`dist/client` + executable `dist/server/index.js`).

## OpenAPI Contract Sync

`effect-ui-open-api` commits `./openapi.json`, `./openapi.patch.json`, and the generated Effect `HttpClient` (`src/shared/api/generated/client.ts`). Two sync workflows keep them aligned with `hono-open-api`:

### 1. Port-Free Contract Dump Sync (`pnpm sync:openapi:dump`) — Recommended Offline / Sandbox Path

When you have a sibling checkout of `hono-open-api` on disk, sync without starting a backend HTTP server or opening any sockets:

```bash
# Defaults to API_DIR=../hono-open-api
pnpm sync:openapi:dump

# Or point at a custom backend checkout / worktree
API_DIR=/path/to/hono-open-api pnpm sync:openapi:dump
```

`scripts/sync-openapi-dump.sh` runs `pnpm --silent --dir "$API_DIR" run openapi:dump`, validates that stdout is a non-empty OpenAPI JSON document, atomically replaces `./openapi.json` (leaving the existing file untouched on any error), and regenerates `src/shared/api/generated/client.ts` via `pnpm run generate:api`.

### 2. Live HTTP Sync (`pnpm sync:openapi`)

When `hono-open-api` is already running locally (default `http://localhost:9999`), fetch `/doc` directly over HTTP:

```bash
API_INTERNAL_URL=http://127.0.0.1:9999 pnpm sync:openapi
```

## Full-Stack Compose + Playwright E2E Reference Pattern

Inside this standalone starter repository, automated verification stays fast and self-contained using the Effect `Layer` **Test Harness** (`TestHost`, `HtmlPlay`, `Story`, `ssr()`), wire-level server contract tests, and the two-stage runtime verification skill (`.agents/skills/verify-effect-ui-open-api/SKILL.md`).

When you adopt `effect-ui-open-api` and `hono-open-api` inside a full-stack product repository, graduate to browser E2E tests by running the real built containers under Docker Compose and pointing Playwright at the frontend's public port (`:3000`).

### 1. Ephemeral Full-Stack Compose Topology (`compose.e2e.yml`)

Boot the full stack (database, object storage, `hono-open-api`, and the production `effect-ui-open-api` image) with healthcheck gates so tests never race startup:

```yaml
services:
  postgres:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app
      POSTGRES_DB: app_e2e
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d app_e2e"]
      interval: 3s
      timeout: 3s
      retries: 15

  api:
    build: ./apps/api
    environment:
      NODE_ENV: test
      PORT: "9999"
      DATABASE_URL: postgres://app:app@postgres:5432/app_e2e
      BETTER_AUTH_URL: http://127.0.0.1:3000
    depends_on:
      postgres:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:9999/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
      interval: 3s
      timeout: 3s
      retries: 20

  web:
    build:
      context: ./apps/web
      args:
        VITE_API_URL: ""
        VITE_APP_VERSION: e2e
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
      PORT: "3000"
      HOST: "0.0.0.0"
      API_INTERNAL_URL: http://api:9999
    depends_on:
      api:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
      interval: 3s
      timeout: 3s
      retries: 20
```

### 2. Playwright Configuration & High-Value Cross-Boundary Journeys

Keep Playwright focused on real cross-boundary flows that unit tests cannot cover end-to-end (leaving detailed TEA state transitions to Effect `HtmlPlay` / `Story` tests):

```ts
// e2e/playwright.config.ts
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
```

Recommended E2E specs:

1. **Auth & SSR Hydration**: Unauthenticated visit to `/tasks` redirects `302` → `/login?redirect=%2Ftasks`; signing in sets cookies through the `/api/*` reverse proxy and survives a full page reload with SSR hydration intact.
2. **Realtime `Live Query` (`SSE`)**: Open two Playwright browser contexts on `/tasks`, create or toggle a task in context A, and assert context B updates live over `/api/v1/tasks/live` without reloading.
3. **`Presigned Upload` & Download**: Upload a file on `/files`, verify completion across `/api/v1/files/*` and object storage, and assert download returns the exact uploaded bytes.
4. **`Theme Preset` Anti-FOUC**: Switch presets on `/showcase`, reload, and verify SSR + persisted cookie/storage render with zero flash of unstyled content.

### 3. CI Execution Flow

```bash
docker compose -f compose.e2e.yml up -d --build --wait
pnpm --dir e2e exec playwright test
docker compose -f compose.e2e.yml down -v --remove-orphans
```

Always upload `e2e/playwright-report` and `e2e/test-results` on failure (`if: failure()`) and tear down with `down -v` in an `if: always()` step so ephemeral database volumes never leak across runs.
