# Live Tasks & Unified SSE (`live-tasks`)

Verifies `/tasks` cursor pagination, status filtering, `Resource Scope` toggling, unified Effect `HttpClient` SSE `Live Query` synchronization (`/api/v1/tasks/live`), pure TEA optimistic ledger reconciliation, and offline `Story.fromLog` replay.

## Sub-features

- `sse-live-connection`: `/tasks` opens a streaming `GET /api/v1/tasks/live` (`text/event-stream`, `X-Accel-Buffering: no`) and transitions `[data-testid="live-indicator"]` to connected.
- `optimistic-crud-and-reconciliation`: Creating, toggling, and deleting a task updates the UI immediately through `TasksWorkspace`'s pure TEA optimistic ledger without SSE clobbering while mutations are in flight.
- `multi-tab-sse-sync`: Mutations in Tab A propagate to Tab B via SSE `update` frames without manual refresh.
- `scope-and-filtering`: Status filter (`All`, `Active`, `Completed`), cursor pagination, and admin `Resource Scope` (`own` / `all` + owner chip `[data-testid="user-filter-chip"]`) stay synced with URL search params.
- `offline-story-replay`: Recorded `TasksWorkspace` wire frames replay with `divergence === undefined` under `pnpm verify:replay`.

## How to get to it (user POV)

- Sign in and click **Tasks** in the navigation bar (or open `http://127.0.0.1:3000/tasks`).
- Use the `Create a new task` form, status filter buttons (`Filter tasks by status`), task completion checkboxes, and `Delete task <name>` buttons.

## Driving it with Stage A (Browser + DevTools MCP) & Stage B

Preconditions: Stage A on `:3000`, live `hono-open-api` on `:9999`, authenticated browser session.

- **Silence heartbeat noise before driving**: Call DevTools MCP `set_recording({ tag: "LivePingReceived", recording: false })` so periodic SSE heartbeats do not crowd the 1,000-entry ring buffer.
- **Verify SSE stream & live indicator**: Navigate to `/tasks`. Assert Network shows `GET /api/v1/tasks/live` with `200`, `content-type: text/event-stream`, and `x-accel-buffering: no`, and `[data-testid="live-indicator"]` shows live/connected state.
- **Create task + causal `get_chain` proof**: Record the latest `seq` from MCP `list_entries`. Fill the `Create a new task` form with `"Verify SSE task"` and submit. Call `wait({ since, instance })` scoped to the `TasksWorkspace` instance id (never unscoped, because the SSE subscription stays open). Call `get_chain` on the submit `Update` entry and assert the causal sequence: DOM submit → optimistic ledger enqueue → `CreateTaskCommand` → settled server task row `[data-testid^="task-row-"]` with `Failed === 0`.
- **Two-tab realtime sync**: Open a second tab on `/tasks`, toggle `"Verify SSE task"` in Tab A, and assert Tab B updates automatically via `LiveSnapshotReceived` without reloading.
- **Filter & cleanup**: Switch status filter to `Completed`, confirm `"Verify SSE task"` appears, switch back to `All`, then click `Delete task Verify SSE task` and confirm removal in both tabs.
- **Export wire frames for replay**: Capture `TasksWorkspace` wire frames from the browser session into `.verification/wire-log.json` and run `pnpm verify:replay .verification/wire-log.json --component TasksWorkspace`. Assert exit code `0` and `divergence: none`.
- **Stage B parity**: Against `node dist/server/index.js` on `:3000`, open `/tasks`, confirm `/api/v1/tasks/live` streams with `x-accel-buffering: no`, create and delete one smoke task, and verify zero console errors.

## Gotchas

- Never call MCP `wait` without scoping `instance` or `{ seq, index }` on `/tasks`; unscoped waits can stall on unrelated background work.
- Remember to call `set_recording({ tag: "LivePingReceived", recording: true })` (or start a fresh session) if you specifically want to inspect SSE heartbeat timestamps.
- Always delete tasks created during verification so the live backend stays clean.
