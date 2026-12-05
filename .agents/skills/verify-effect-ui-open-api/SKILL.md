---
name: verify-effect-ui-open-api
description: Two-stage runtime verification for effect-ui-open-api across live hono-open-api (:9999), Stage A causal DevTools MCP + /__workbench/ + offline Story.fromLog replay (vite dev on :3000), and Stage B uninstrumented production parity (node dist/server/index.js on :3000). Use before opening a PR or marking a feature or bugfix complete.
---

# Runtime Verification: `effect-ui-open-api`

Run this 5-phase, two-stage verification loop (`Launch` → `Doctor` → `Drive` [Stage A + Stage B] → `Evidence` → `Cleanup`) against a live `hono-open-api` backend (`127.0.0.1:9999`) before opening a PR or claiming a feature works. Proof artifacts live in `.verification/` (`.gitignore`d) and survive cleanup.

## Phase 1: Launch (Fail Fast on Offline Backend)

1. **Require live `hono-open-api` on `:9999`**. Fail fast if offline—never substitute MSW or mock servers:

   ```bash
   mkdir -p .verification
   if ! curl -fsS http://127.0.0.1:9999/health > .verification/backend-health.json; then
     echo "BLOCKED: hono-open-api is offline on http://127.0.0.1:9999/health." >&2
     echo "Start hono-open-api in its workspace (e.g. 'pnpm dev' or 'docker compose up') on port 9999 and re-run." >&2
     exit 1
   fi
   ```

2. **Ensure port `3000` and port `4774` are free** so you never drive a pre-existing instance started outside this run.
3. **Start Stage A (`vite dev` + `@effect/ui-devtools` on `:4774` + SSR `MessageLog.socket`)**:

   ```bash
   DEVTOOLS_LOG_URL=ws://127.0.0.1:4774 pnpm dev > .verification/stage-a-dev.log 2>&1 &
   STAGE_A_PID=$!
   for i in $(seq 1 30); do
     if curl -fsS http://127.0.0.1:3000/health >/dev/null 2>&1; then break; fi
     sleep 1
   done
   ```

Completion criterion: `http://127.0.0.1:9999/health`, `http://127.0.0.1:3000/health`, and `http://127.0.0.1:4774/mcp` all respond and `STAGE_A_PID` is owned by this run.

## Phase 2: Doctor (Read-Only Pre-Flight)

1. **HTTP & Proxy Doctor**:

   ```bash
   curl -fsS -D .verification/doctor-health.headers http://localhost:3000/health | tee .verification/doctor-health.json
   curl -fsS http://localhost:3000/showcase | grep -qi "<!doctype html>"
   curl -fsS http://localhost:3000/api/auth/get-session > .verification/doctor-api-session.json
   ```

   Assert `/health` returns HTTP `200` with `{"status":"ok",...}` and `cache-control: no-cache, no-store, must-revalidate`, `/showcase` returns SSR HTML, and `/api/auth/get-session` proxies cleanly to `hono-open-api` (`200` with `null` when unauthenticated).

2. **DevTools MCP Doctor (`http://127.0.0.1:4774/mcp`)**:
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

Completion criterion: HTTP/proxy probes pass and DevTools `count_entries` reports zero `Failed`, `LayerFailed`, `CommandDropped`, or `SendDropped` entries.

## Phase 3: Drive

### Stage A — Causal Dev Verification (`vite dev` on `:3000` + MCP on `:4774`)

Read [features/README.md](./features/README.md) and execute every mapped flow in order:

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

**Stop Stage A cleanly before Stage B** (both stages bind port `3000`):

```bash
kill "$STAGE_A_PID" 2>/dev/null || true
wait "$STAGE_A_PID" 2>/dev/null || true
unset STAGE_A_PID
```

### Stage B — Production Black-Box Parity (`node dist/server/index.js` on `:3000`)

1. **Build and assert 0 bytes of `@effect/ui-devtools` in `dist/`**:

   ```bash
   pnpm build
   ! grep -rnE '@effect/ui-devtools|DevToolsVite|DevToolsServer|/__workbench/' dist/client dist/server
   ```

2. **Launch uninstrumented production server on port `3000`**:

   ```bash
   NODE_ENV=production PORT=3000 API_INTERNAL_URL=http://127.0.0.1:9999 \
     node dist/server/index.js > .verification/stage-b-prod.log 2>&1 &
   STAGE_B_PID=$!
   for i in $(seq 1 20); do
     if curl -fsS http://127.0.0.1:3000/health >/dev/null 2>&1; then break; fi
     sleep 1
   done
   ```

3. **Run black-box HTTP/SSR/proxy/SSE/`502` parity checks**:
   - `GET /health` → `200`, `{"status":"ok",...}`, `cache-control: no-cache, no-store, must-revalidate`.
   - `GET /showcase` → `200`, `<!doctype html>`, `cache-control: private, no-store`, echoed `x-request-id`, zero `session.token`.
   - `GET /tasks` (unauthenticated) → `302` to `/login?redirect=%2Ftasks` with `cache-control: no-store`.
   - `POST /otlp/v1/traces` (unconfigured) → `404`.
   - `GET /api/health` → `200` proxied to live `hono-open-api`.
   - Authenticated browser check on `/`, `/tasks` (SSE `X-Accel-Buffering: no`), and `/files` confirming full hydration and zero console errors.
   - Optional offline-upstream check (ephemeral port e.g. `PORT=3099 API_INTERNAL_URL=http://127.0.0.1:19999 node dist/server/index.js`): `GET http://127.0.0.1:3099/api/health` → `502` JSON with `"code":"BAD_GATEWAY"`.

Completion criterion: All 5 Stage A flows, `/__workbench/` across all 3 `Theme Preset`s, `pnpm verify:replay --require-all`, 0-byte devtools check, and Stage B production parity checks pass with zero unexamined failures.

## Phase 4: Evidence

Verify `.verification/` contains durable proof of both actions and resulting states:

- `.verification/backend-health.json`, `.verification/doctor-health.json`, `.verification/doctor-api-health.json`
- `.verification/devtools-counts.json` (`count_entries` output proving zero `Failed`/`LayerFailed`/`CommandDropped`/`SendDropped`)
- `.verification/wire-log.json` and `.verification/replay-report.txt` (`Story.fromLog` zero-divergence proof)
- Screenshots and causal `get_chain` excerpts for each exercised flow
- `.verification/stage-b-prod.log` and Stage B HTTP status checks

## Phase 5: Cleanup

Resume any paused DevTools time-travel session (`resume`), delete any test tasks/files created during verification, and stop only the PIDs this run started (never `pkill` by process name, and never delete `.verification/`):

```bash
for pid in "${STAGE_A_PID:-}" "${STAGE_B_PID:-}"; do
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
done
ls -la .verification/
```
