# effect-ui-open-api

Full-stack, zero-React frontend starter built on Feature-Sliced Design (`app` → `routes` → `features` → `shared`), Effect v4, `@effect/ui` + `@effect/ui-kit`, Tailwind CSS v4, and OpenAPI contracts, paired 1:1 with [`hono-open-api`](https://github.com/Guiguerreiro39/hono-open-api).

## Architecture & Docs

- Domain vocabulary: [`GLOSSARY.md`](./GLOSSARY.md)
- Design system tokens & presets: [`DESIGN.md`](./DESIGN.md)
- Development & full-stack E2E guide: [`docs/development.md`](./docs/development.md)
- Deployment & Coolify Compose guide: [`docs/deployment.md`](./docs/deployment.md)
- Architectural decisions: [`docs/adr/`](./docs/adr/) (`0001`–`0011`)
- Runtime verification skill: [`.agents/skills/verify-effect-ui-open-api/SKILL.md`](./.agents/skills/verify-effect-ui-open-api/SKILL.md)

## Quickstart

```bash
cp .env.example .env
pnpm install --frozen-lockfile
pnpm dev
```

The dev server listens on `http://localhost:3000` (with `@effect/ui-devtools` MCP at `http://127.0.0.1:4774/mcp` and `/__workbench/`). Set `API_INTERNAL_URL` (default `http://localhost:9999`) to point at a live `hono-open-api` backend.

## Scripts

| Command | Purpose |
| :--- | :--- |
| `pnpm dev` | Start Vite 8 dev server + Effect `HttpRouter` SSR/proxy + DevTools (`:3000` / `:4774`) |
| `pnpm build` | Two-step Vite 8 build (`dist/client` + executable `dist/server/index.js`) |
| `pnpm start` | Launch production Node server (`node dist/server/index.js`) |
| `pnpm typecheck` | Run `tsc --noEmit` with `@effect/language-service` |
| `pnpm lint` / `pnpm lint:fix` | Run Biome 2.6+ checks & GritQL plugins |
| `pnpm test` / `pnpm test:fuzz` | Run Vitest 5 suite (`queued`, plus deterministic `first`/`last` render-timing fuzzing) |
| `pnpm generate:api` / `pnpm sync:openapi` | Generate OpenAPI HTTP client from `openapi.json` + `openapi.patch.json` (or fetch from live backend `/doc`) |
| `pnpm sync:openapi:dump` | Port-free Contract Dump sync from `API_DIR` (default `../hono-open-api`) + regenerate Effect `HttpClient` |
| `pnpm verify:replay <wire-log.json>` | Replay DevTools wire logs offline via `Story.fromLog` on Node 24+ |
| `pnpm upgrade:effect-ui <sha>` | Atomically bump `pkg.pr.new`-pinned `@effect/ui*` snapshots |
| `pnpm setup:ruleset` | Apply `docs/github-ruleset.json` to GitHub via `gh` CLI |

## Docker

```bash
docker compose config --quiet
docker compose up --build
```

The 5-stage `node:24-slim` non-root (`USER node`) `Dockerfile` strips all `.map` files before runtime, embeds 0 bytes of `@effect/ui-devtools`, and serves `/health`, conditional `/otlp`, `/assets`, `/api/*` + `/_storage/*` streaming proxy, and per-request SSR on port `3000`. See [`docs/deployment.md`](./docs/deployment.md) for Coolify Compose integration and opt-in webhook deployment via `.github/workflows/deploy-coolify.yml`.
