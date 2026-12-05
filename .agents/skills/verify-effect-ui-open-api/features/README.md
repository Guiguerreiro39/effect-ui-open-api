# Runtime Verification Feature Map (`effect-ui-open-api`)

Maintained verification index for `effect-ui-open-api`. Start from [`../SKILL.md`](../SKILL.md) to launch and doctor the app, then drive each feature guide below.

## Baseline Preconditions

- Live `hono-open-api` running at `http://127.0.0.1:9999` (`GET /health` returns `200`).
- Stage A running `DEVTOOLS_LOG_URL=ws://127.0.0.1:4774 pnpm dev` on `http://127.0.0.1:3000` with `@effect/ui-devtools` MCP at `http://127.0.0.1:4774/mcp`.
- Stage B running uninstrumented `node dist/server/index.js` on `http://127.0.0.1:3000` after Stage A stops cleanly.
- Seeded or registered test accounts on `hono-open-api` (one standard `user` role and one `admin` role). If a role account is absent, report the unmet precondition rather than weakening assertions.

## Driving Conventions

- Prefer accessible ARIA names and `data-testid` handles documented in each flow over DOM position.
- After every Stage A UI interaction, synchronize via DevTools MCP `wait({ since, instance })` scoped to the feature instance rather than arbitrary sleeps.
- Record proof artifacts (screenshots, `get_chain` outputs, HTTP status headers, wire logs) under `.verification/`; cleanup stops processes without removing `.verification/`.

## Feature Flow Index

| Feature Flow | Routes & Workbench | Core Capabilities Verified | Guide |
| :--- | :--- | :--- | :--- |
| **`showcase-and-theming`** | `/showcase`, `/__workbench/` | 3 OKLCH `Theme Preset`s, light/dark modes, 42-module `@effect/ui-kit` catalog, isolated `Workbench Case`s. | [`showcase-and-theming.md`](./showcase-and-theming.md) |
| **`auth-and-rbac`** | `/login`, `/`, `/tasks`, `/files` | Better Auth sign-in/up/out, SSR header forwarding, `AuthSessionQuery`, `Can` RBAC, `401` vs `403`, `Schema.Redacted` hygiene. | [`auth-and-rbac.md`](./auth-and-rbac.md) |
| **`live-tasks`** | `/tasks` | Unified SSE `Live Query`, pure TEA optimistic ledger, `get_chain` causal proof, `Resource Scope`, `Story.fromLog` replay. | [`live-tasks.md`](./live-tasks.md) |
| **`files-upload-and-download`** | `/files` | Direct multipart & 3-step `Presigned Upload`, progress + `CommandInterrupted` cancel, paired downloads, `AlertDialog` delete, `Story.fromLog` replay. | [`files-upload-and-download.md`](./files-upload-and-download.md) |
| **`observability-and-headers`** | All routes, `/otlp/*`, `/api/*` | W3C `traceparent` (zero `b3`), `X-Request-Id` correlation, `4xx` breadcrumbs vs `5xx` `Defect` capture, `OtlpProxy`, Stage B parity. | [`observability-and-headers.md`](./observability-and-headers.md) |
