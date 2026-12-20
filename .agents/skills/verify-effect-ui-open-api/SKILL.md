---
name: verify-effect-ui-open-api
description: Two-stage runtime verification for effect-ui-open-api across live hono-open-api (:9999), Stage A causal DevTools MCP + /__workbench/ + offline Story.fromLog replay (vite dev on :3000), and Stage B uninstrumented production parity (node dist/server/index.js on :3000). Use before opening a PR or marking a feature or bugfix complete.
---

# Runtime Verification: `effect-ui-open-api`

Run this 5-phase, two-stage verification loop (`Launch` → `Doctor` → `Drive` [Stage A + Stage B] → `Evidence` → `Cleanup`) using the Bash 3.2-safe executable **Verification Harness** (`.agents/skills/verify-effect-ui-open-api/verify.sh`) against a live `hono-open-api` backend (`127.0.0.1:9999`) before opening a PR or claiming a feature works. Timestamped evidence bundles live under `.verification/` (`.gitignore`d) and survive `cleanup`, while transient PIDs/PGIDs and private `0600` cookie jars stay strictly inside private `0700` state storage (`.verification/.state/` by default) and are removed on `cleanup`.

## Quick Start (Scripted Verification Harness)

```bash
HARNESS=".agents/skills/verify-effect-ui-open-api/verify.sh"

# Stage A (vite dev + @effect/ui-devtools MCP; set VERIFY_REQUIRE_API=1 when hono-open-api is live on :9999)
VERIFY_REQUIRE_API=1 "$HARNESS" launch stage-a
VERIFY_REQUIRE_API=1 "$HARNESS" doctor stage-a
VERIFY_REQUIRE_API=1 "$HARNESS" drive stage-a
"$HARNESS" cleanup

# Stage B (uninstrumented production build smoke + 0-byte devtools assertion)
pnpm build
VERIFY_REQUIRE_API=1 "$HARNESS" launch stage-b
VERIFY_REQUIRE_API=1 "$HARNESS" doctor stage-b
VERIFY_REQUIRE_API=1 "$HARNESS" drive stage-b
"$HARNESS" cleanup

# Or run the full Stage A -> Stage B harness sequence in one command:
"$HARNESS" drive all
```

Configurable environment variables: `WEB_HOST` (`127.0.0.1`), `WEB_PORT` (`3000`), `DEVTOOLS_PORT` (`4774`, always bound on loopback `127.0.0.1`), `API_URL` (`http://127.0.0.1:9999`), `VERIFY_REQUIRE_API` (`0` default; set `1` to fail fast if `hono-open-api` is offline), `VERIFY_EVIDENCE_DIR` (`.verification`), `VERIFY_STATE_DIR` (`.verification/.state`), `VERIFY_TIMEOUT_SECONDS` (`30`).

## Phase 1: Launch (Fail Fast on Offline Backend & Busy Ports)

1. **Require live `hono-open-api` on `:9999`** (set `VERIFY_REQUIRE_API=1` for full-stack runs; never substitute MSW or mock servers):

   ```bash
   if ! curl -fsS http://127.0.0.1:9999/health > /dev/null; then
     echo "BLOCKED: hono-open-api is offline on http://127.0.0.1:9999/health." >&2
     echo "Start hono-open-api in its workspace (e.g. 'pnpm dev' or 'docker compose up') on port 9999 and re-run." >&2
     exit 1
   fi
   ```

2. **Refuse busy ports & start Stage A in a detached process group** (`verify.sh launch stage-a` refuses to double-drive if `WEB_PORT` or `DEVTOOLS_PORT` is already in use, launches `DEVTOOLS_LOG_URL=ws://127.0.0.1:4774 pnpm dev` in a detached process group, records `server.pid`/`server.pgid` inside `0700` state storage, and polls `/health` + `/mcp` readiness with log tails on timeout):

   ```bash
   VERIFY_REQUIRE_API=1 .agents/skills/verify-effect-ui-open-api/verify.sh launch stage-a
   ```

Completion criterion: `http://127.0.0.1:9999/health`, `http://127.0.0.1:3000/health`, and `http://127.0.0.1:4774/mcp` all respond and the detached server PGID is recorded in `.verification/.state/`.

## Phase 2: Doctor (Strictly Read-Only Pre-Flight)

1. **Run the read-only Verification Harness doctor** (probes recorded PID/PGID, `GET /health` `200` + `cache-control: no-cache, no-store, must-revalidate`, `GET /showcase` SSR HTML, `API_URL/health`, and DevTools MCP `initialize` + `list_sessions` without ever mutating state or restarting servers):

   ```bash
   VERIFY_REQUIRE_API=1 .agents/skills/verify-effect-ui-open-api/verify.sh doctor stage-a
   ```

2. **Browser + DevTools MCP Doctor (`http://127.0.0.1:4774/mcp`)**:
   - Open `http://127.0.0.1:3000/showcase` in the browser harness.
   - Using native `@effect/ui-devtools` MCP (configured in `.mcp.json` as `effect-ui`) OR the Streamable HTTP JSON-RPC fallback below:
     - Call `list_sessions` and verify both an SSR session (`host: "server"`) and a live browser session (`host: "browser"`) appear.
     - Call `count_entries` on both sessions and assert `Failed === 0`, `LayerFailed === 0`, `CommandDropped === 0`, and `SendDropped === 0`.

### Streamable HTTP JSON-RPC Fallback (When Native MCP Tooling Is Unavailable)

Do **not** send an `Origin` header (`/mcp` rejects requests with `Origin` by design):

```bash
# 1. Initialize MCP session and capture Mcp-Session-Id header
MCP_SESSION=$(curl -sS -D - -o /dev/null \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"verify-cli","version":"1.0.0"}}}' \
  http://127.0.0.1:4774/mcp | awk 'tolower($1)=="mcp-session-id:" {gsub("\r",""); print $2}')

# 2. Call any DevTools MCP tool (example: list_sessions)
curl -sS \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H "Mcp-Session-Id: ${MCP_SESSION}" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_sessions","arguments":{}}}' \
  http://127.0.0.1:4774/mcp
```

Completion criterion: `verify.sh doctor` exits `0` without mutating state, and DevTools `count_entries` reports zero `Failed`, `LayerFailed`, `CommandDropped`, or `SendDropped` entries.

## Phase 3: Drive

### Stage A — Causal Dev Verification (`vite dev` on `:3000` + MCP on `:4774`)

Run the scripted Stage A harness checks (writing a timestamped evidence bundle under `.verification/<timestamp>-stage-a/` with `summary.tsv` and `summary.md` while isolating cookie jars in `.verification/.state/cookies.txt`):

```bash
VERIFY_REQUIRE_API=1 .agents/skills/verify-effect-ui-open-api/verify.sh drive stage-a
```

Read [features/README.md](./features/README.md) and execute every mapped flow in order (each feature name is also accepted directly by `verify.sh drive <feature>`):

1. [`features/showcase-and-theming.md`](./features/showcase-and-theming.md): `/showcase`, all 3 `Theme Preset`s (`warm-tactile`, `editorial-slate`, `neo-brutalist`), and `/__workbench/` isolated `Workbench Case` sweeps across all 3 presets.
2. [`features/auth-and-rbac.md`](./features/auth-and-rbac.md): `/login` credentials, SSR cookie/auth forwarding, `AuthSessionQuery` caching, `LoggedInShell` route guards, `Can` RBAC, `401` vs `403`, and `Schema.Redacted` `{ "~redacted": true }` hygiene.
3. [`features/live-tasks.md`](./features/live-tasks.md): `/tasks`, `set_recording` silencing `LivePingReceived`, SSE `Live Query`, pure TEA optimistic ledger + `get_chain` proof, and `Resource Scope`.
4. [`features/files-upload-and-download.md`](./features/files-upload-and-download.md): `/files`, direct multipart + 3-step `Presigned Upload` with determinate progress, `CommandInterrupted` cancellation, paired downloads, and `AlertDialog` deletion.
5. [`features/observability-and-headers.md`](./features/observability-and-headers.md): W3C `traceparent` (zero `b3`), `X-Request-Id` correlation via DevTools `fields`, expected `4xx` breadcrumbs vs `5xx` `Defect` capture, and `/otlp` `OtlpProxy`.

**Offline `Story.fromLog` Replay Gate (End of Stage A)**:
Export the recorded browser session frames (`list_entries` + `get_entry` covering `TasksWorkspace` and `FilesWorkspace`) to `.verification/wire-log.json` and run:

```bash
pnpm verify:replay .verification/wire-log.json --require-all | tee .verification/replay-report.txt
```

Assert exit code `0` and `divergence: none` for both `TasksWorkspaceNoDeps` and `FilesWorkspaceNoDeps`.

**Stop Stage A cleanly before Stage B** (terminates only the recorded PGID and clears private state while preserving evidence bundles):

```bash
.agents/skills/verify-effect-ui-open-api/verify.sh cleanup
```

### Stage B — Production Black-Box Parity (`node dist/server/index.js` on `:3000`)

1. **Build and launch uninstrumented production server via the harness**:

   ```bash
   pnpm build
   VERIFY_REQUIRE_API=1 .agents/skills/verify-effect-ui-open-api/verify.sh launch stage-b
   VERIFY_REQUIRE_API=1 .agents/skills/verify-effect-ui-open-api/verify.sh doctor stage-b
   ```

2. **Drive Stage B parity checks** (`verify.sh drive stage-b` asserts 0 bytes of `@effect/ui-devtools`, `DevToolsVite`, `DevToolsServer`, or `/__workbench/` across `dist/client` and `dist/server`, plus HTTP/SSR/proxy/`/__workbench/` `404`/`/otlp` `404`/`/tasks` redirect checks):

   ```bash
   VERIFY_REQUIRE_API=1 .agents/skills/verify-effect-ui-open-api/verify.sh drive stage-b
   ```

3. **Additional browser & offline-upstream parity checks**:
   - `GET /health` → `200`, `{"status":"ok",...}`, `cache-control: no-cache, no-store, must-revalidate`.
   - `GET /showcase` → `200`, `<!doctype html>`, `cache-control: private, no-store`, echoed `x-request-id`, zero `session.token`.
   - `GET /tasks` (unauthenticated) → `302` to `/login?redirect=%2Ftasks` with `cache-control: no-store`.
   - `POST /otlp/v1/traces` (unconfigured) → `404`.
   - `GET /api/health` → `200` proxied to live `hono-open-api` (or `502` `"code":"BAD_GATEWAY"` when API is offline).
   - Authenticated browser check on `/`, `/tasks` (SSE `X-Accel-Buffering: no`), and `/files` confirming full hydration and zero console errors.
   - Optional offline-upstream check on an unused port (e.g. `WEB_PORT=3099 API_URL=http://127.0.0.1:19999 .agents/skills/verify-effect-ui-open-api/verify.sh launch stage-b` against `node dist/server/index.js`): `GET http://127.0.0.1:3099/api/health` → `502` JSON with `"code":"BAD_GATEWAY"`.

Completion criterion: All 5 Stage A flows, `/__workbench/` across all 3 `Theme Preset`s, `pnpm verify:replay --require-all`, 0-byte devtools check, and Stage B production parity checks pass with zero unexamined failures.

## Phase 4: Evidence

Verify `.verification/` contains timestamped evidence bundles (`.verification/<YYYYMMDDTHHMMSSZ>-<feature>/`) with durable proof of both actions and resulting states (and zero cookie jars or raw `Set-Cookie` secrets):

- `summary.tsv` and `summary.md` structured summary rows (`timestamp`, `stage`, `feature`, `check`, `status`, `detail`, `artifact`)
- `health.json`, redacted `health.headers`, `showcase.headers`, `workbench.html`, `api-health.json`, and `devtools-zero-bytes.txt`
- `mcp-sessions.txt` and `mcp-counts.txt` (`count_entries` output proving zero `Failed`/`LayerFailed`/`CommandDropped`/`SendDropped`)
- `.verification/wire-log.json` and `.verification/replay-report.txt` (`Story.fromLog` zero-divergence proof)
- Screenshots and causal `get_chain` excerpts for each exercised flow

## Phase 5: Cleanup

Resume any paused DevTools time-travel session (`resume`), delete any test tasks/files created during verification, and invoke `verify.sh cleanup` (terminates strictly recorded PGIDs via `kill -TERM -- -<pgid>`, never uses `pkill`/`killall`, deletes `.verification/.state/` including private cookie jars, and preserves all timestamped evidence bundles under `.verification/`):

```bash
.agents/skills/verify-effect-ui-open-api/verify.sh cleanup
ls -la .verification/
```
