# Testing & Runtime Verification Research: `@effect/ui`, `@effect/vitest` v4, Transport Boundaries, and `@effect/ui-devtools`

> **Ticket**: [`Guiguerreiro39/effect-ui-open-api#6`](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/6)  
> **Research Date**: 2026-11-30  
> **Status**: Complete (primary-source verified)

## Executive Summary & Key Surprises

1. **Vitest Version Blocker/Surprise — `@effect/vitest` v4 Stable Requires Vitest 5 (Not Vitest 4)**:
   - Stable `@effect/vitest@4.0.0` through `4.1.7` declare `"peerDependencies": { "effect": "^4.1.7", "vitest": ">=5.0.0 <6.0.0" }`. Vitest 4 (`>=4.1.0 <5.0.0`) was only supported in pre-release beta builds (e.g., `4.0.0-beta.107`).
   - `Effect-TS/ui` itself pins `vitest@^5.1.1`, `vite@^8.3.6`, `effect@^4.1.6`, `@effect/vitest@^4.1.6`, and `happy-dom@^21.0.4`.
   - **Action**: `effect-ui-open-api` must target **Vitest 5 (`^5.1.x`)** alongside `effect@^4.1.x` and `@effect/vitest@^4.1.x`.
2. **Package Distribution Surprise — `@effect/ui` and `@effect/ui-devtools` Are Not Yet on npm**:
   - Both packages return `404` on the public npm registry (`version: "0.0.0"` in `Effect-TS/ui`). Per `Effect-TS/ui/README.md`, they are experimental and distributed via `pkg.pr.new` snapshots.
3. **Plain-Object `TestHost` Eliminates Global DOM Overhead for Most Tests**:
   - Unlike React Testing Library + `happy-dom` in `tanstack-open-api`, `@effect/ui`'s `Story`, `Scene`/`HtmlScene`, and `TestHost` + `Play`/`HtmlPlay` run in **pure Node** on a deterministic plain-object host with a controlled scheduler (`TestExecutor`) and `TestClock`. Only `ssr()`, `BrowserHost`, and `DevTools` overlay tests need a per-file `// @vitest-environment happy-dom` pragma.
4. **Effect `Layer` Substitution Beats Global MSW as the Primary Transport Boundary**:
   - Swapping Effect's `HttpClient` (plus dedicated `LiveStreamTransport` and `UploadTransport` services and `@effect/ui`'s `TestFiles`) via per-test `Layer`s (`it.layer(..., { buildPerTest: true })`) composes under `TestHost.layer()`'s scheduler, runs deterministically on `TestClock`, stays safe under Vitest 5 `sequence: { concurrent: true }`, and eliminates `tanstack-open-api`'s global monkey-patches (`globalThis.EventSource = MockEventSource`, `window.XMLHttpRequest = MockXMLHttpRequest`).
   - Reserve real wire-level testing (local `node:http` / MSW v3 or Playwright) for thin adapter contract tests (`FetchHttpClient`, `XhrUploadTransportLive`, reverse-proxy `server.mjs`).
5. **`@effect/ui-devtools` Transforms `verify-effect-ui-open-api` from DOM Scraping to Causal Verification**:
   - `@effect/ui-devtools` ships a Streamable HTTP MCP server (`127.0.0.1:4774/mcp`) exposing **16 tools** (plus browser-native WebMCP `effect_ui_*` tools and a `/__workbench/` viewer for `Case`s). Agents can deterministically `wait` for Command runs, inspect causal chains (`get_chain`), verify `Schema.Redacted` hygiene, inspect SSR sessions via `MessageLog.socket`, and replay captured live Wire logs offline through `Story.fromLog`.

---

## 1. `@effect/ui` Test Harnesses & `@effect/vitest` v4

### 1.1 `@effect/vitest` v4 (`4.1.7`) Capabilities & Compatibility

**Primary sources**:
- `npm view @effect/vitest@4.1.7` / `npm view @effect/vitest@4.0.0` / `npm view @effect/vitest@4.0.0-beta.107`
- [`Effect-TS/effect/packages/vitest/package.json`](https://github.com/Effect-TS/effect/blob/main/packages/vitest/package.json)
- [`Effect-TS/effect/packages/vitest/src/index.ts`](https://github.com/Effect-TS/effect/blob/main/packages/vitest/src/index.ts)
- [`Effect-TS/effect/packages/vitest/src/internal/internal.ts`](https://github.com/Effect-TS/effect/blob/main/packages/vitest/src/internal/internal.ts)
- [`Effect-TS/effect/packages/vitest/src/utils.ts`](https://github.com/Effect-TS/effect/blob/main/packages/vitest/src/utils.ts)

| Aspect | Verified Primary-Source Fact |
| :--- | :--- |
| **Latest version & peer deps** | `@effect/vitest@4.1.7` requires `effect: "^4.1.7"` and `vitest: ">=5.0.0 <6.0.0"`. All stable `4.0.0`–`4.1.7` releases require Vitest 5; only pre-releases (e.g., `4.0.0-beta.107`) targeted `vitest: ">=4.1.0 <5.0.0"`. |
| **`it.effect`** | Runs a scoped Effect (`Scope.Scope`) provided with `TestEnv = Layer.mergeAll(TestConsole.layer, TestClock.layer())` (`internal.ts:886,1291`). Automatically logs `Cause.prettyErrors` on failure and hooks `ctx.signal` (`settleOnAbort`) so Vitest awaits Effect finalizers even on timeout/abort (`internal.ts:864-881`). |
| **`it.live`** | Runs a scoped Effect with live `Clock` and `Console` (`internal.ts:1292`). Used for real HTTP, MCP, WebMCP, and real-timer tests. |
| **`it.layer(layer, options?)`** | Shares a `Layer` across tests in a named or anonymous block (`index.ts:276-381`). Supports `buildPerTest: true` (forks `Layer.MemoMap` per test so enclosing layers remain shared while the block's own stateful fakes reset per test), `concurrent`, `timeout`, `memoMap`, and `excludeTestServices`. |
| **Property testing** | `it.effect.prop` and synchronous `it.prop` accept arrays or keyed records of `Schema.Schema` or `effect/Arbitrary` inputs, shrink on any non-interruption failure or `false` return, and interrupt shrinking cleanly on Vitest timeout (`index.ts:104-194`, `internal.ts:916-953`). |
| **Scoped lifecycle hooks** | `beforeAll` and `beforeEach` re-exported from `@effect/vitest` accept `Effect<..., Scope.Scope>` callbacks and close their `Scope` in Vitest cleanup, even if setup timed out (`index.ts:229-256`, `internal.ts:961-1015`). |
| **Vitest 5 fixtures & equality** | `makeMethods(test.extend(...))` preserves Vitest fixture destructuring via `withFixturesOf` (`index.ts:413-449`). Call `addEqualityTesters()` in `vitest.setup.ts` (`Effect-TS/ui/vitest.setup.ts`). `@effect/vitest/utils` provides typed assertions for `Equal.equals`, `Option`, `Result`, and `Exit`. |

### 1.2 `@effect/ui` Four-Tier Testing Architecture

**Primary sources**:
- [`Effect-TS/ui/ai-docs/src/10_ui/50_testing.ts`](https://github.com/Effect-TS/ui/blob/main/ai-docs/src/10_ui/50_testing.ts)
- [`Effect-TS/ui/packages/ui/src/testing/`](https://github.com/Effect-TS/ui/tree/main/packages/ui/src/testing) (`TestHost.ts`, `Story.ts`, `Scene.ts`, `Play.ts`, `Case.ts`, `TestQuery.ts`, `Steps.ts`, `Locator.ts`)
- [`Effect-TS/ui/packages/ui/src/html/testing/`](https://github.com/Effect-TS/ui/tree/main/packages/ui/src/html/testing) (`HtmlPlay.ts`, `HtmlScene.ts`, `BrowserCase.ts`, `Ssr.ts`, `HtmlLocator.ts`, `TestFiles.ts`, `TestAnimationFrames.ts`, `TestGlobalEvents.ts`, `TestMediaQueries.ts`)
- [`Effect-TS/ui/packages/ui/src/Router.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/Router.ts)

`@effect/ui` splits testing into four clean tiers, ordered from fastest/closest-to-cause to fullest integration:

| Tier | Modules | Runtime / Layers / DOM | Primary Purpose |
| :--- | :--- | :--- | :--- |
| **1. `Story`** | `@effect/ui/testing` (`Story`) | None (pure `update`) | Unit logic, Command issuance/resolution, Subscription keys, property-based state checks (`Story.check`), exhaustive state-space BFS (`Story.explore`), deterministic log replay (`Story.fromLog`). |
| **2. `Scene` / `HtmlScene`** | `@effect/ui/testing` (`Scene`, `Locator`), `@effect/ui/html/testing` (`HtmlScene`, `HtmlLocator`) | None (pure `view` + `update`) | Single-component user interactions (`click`, `type`, `keydown`, `submit`, `drop`), ARIA role/label assertions, inline style/attribute/value checks, slot placement, `loaded` query states, `childEmit`. |
| **3. `TestHost` + `Play` / `HtmlPlay` + `Case`** | `@effect/ui/testing` (`TestHost`, `Play`, `Case`, `TestQuery`), `@effect/ui/html/testing` (`HtmlPlay`, `BrowserCase`, `TestFiles`, `TestAnimationFrames`, `TestGlobalEvents`, `TestMediaQueries`) | Full Effect runtime & `Layer`s, **plain-object host (pure Node)** | Multi-component integration, real Commands/Subscriptions/Queries, `Router.memory`, `TestClock` timers/debounces/autosave, render-timing fuzzing (`Flush`), reusable `Case`s shared with `/__workbench/`. |
| **4. `ssr()`** | `@effect/ui/html/testing` (`ssr`, `SsrError`) | Full server prerender + real-DOM hydration (`happy-dom` or browser) | Proves server HTML, serialized state, head tags, query cache entries, and client hydration match with zero mismatches or spurious refetches. |

#### Tier 1: `Story` (`packages/ui/src/testing/Story.ts`)
- **`Story.make(Component, props)`** (scoped Effect, runs end check on scope close unless test already failed) and **`Story.start(Component, props)`** (no end check; used to assert a step throws).
- **Strict effect accounting**: Every step (`send`, `receive`) throws if a racing Command is still pending (Commands with `mode: "switch"`, `mode: "queue"`, or streams may overlap, or explicit `keepPending`), a query awaits a result, or an emitted event/send hasn't been acknowledged (`emitted(...)`, `expectExact(...)`, `resolve(...)`, `fail(...)`). Scope close fails if anything remains unacknowledged (`50_testing.ts:62-102`).
- **Subscriptions**: Because nothing executes in a Story, Subscriptions are asserted declaratively by key (`s.subscriptions`, e.g. `["autosave:1"]`).
- **`Story.check(Component, props, options)`**: Property-based testing powered by `effect/Arbitrary` (`Story.ts:1879-2014`). Generates interleaved message sends and pending Command/query settlements, validates the Model Schema after every step, checks `transition({ before, after, message })` and `invariant(story)`, and shrinks failing sequences into reproducible Story steps with a replay token.
- **`Story.explore(Component, props, options)`**: Bounded breadth-first state-space model checker up to `depth` (`Story.ts:2028-2235`, `50_testing.ts:104-168`). Exhaustively tries every ordering of messages and Command settlement outcomes, throws the shortest failing path as Story steps on `invariant` or `transition` violation, and returns `{ closed: boolean }` indicating whether the entire reachable state graph was exhausted.
- **`Story.fromLog(Component, entries, { path? })`**: Deterministically replays either live `MessageLog.Entry` or serialized `MessageLog.Wire` frames for an instance through `update` (comparing Models/events via `Schema.toEquivalence` and Commands by Wire encoding) and reports the first `Divergence` if any (`Story.ts:2362-2476`).

#### Tier 2: `Scene` & `HtmlScene` (`Scene.ts`, `HtmlScene.ts`, `HtmlLocator.ts`)
- Pure view-driven testing with **no Model reads** — interacts strictly through locators (`HtmlLocator.role`, `HtmlLocator.label`, `HtmlLocator.placeholder`, `Locator.text`, `Locator.testId`, `Locator.attr`, `Locator.className`, `Locator.tag`, combinators `inside`, `and`, `not`).
- Models real browser semantics purely on virtual view trees (`50_testing.ts:170-316`):
  - `type`, `change`, `keydown`, `submit`, `click`, `fire`, `drop` (validating accepted MIME types and throwing on refused drops).
  - Tracks `s.defaultPrevented` (e.g., verifying `Ctrl+S` cancels browser save).
  - Handles `<button popovertarget>` toggles, `<dialog>` `cancel` (Escape) and hidden-from-role semantics for closed popovers/dialogs, form field serialization on submit buttons, and disabled-control guards.
  - Supports `slots: (h) => ({ ... })`, `loaded("queryName", value)` for query states, `childEmit(Child, key, event)` for child interactions, and rich matchers (`toExist`, `toBeAbsent`, `toHaveText`, `toHaveValue`, `toHaveStyle`, `toHaveAttributes`, `toBeDisabled`, `toHaveAttribute`).

#### Tier 3: `TestHost`, `HtmlPlay`, `Case`, `Router.memory`, and Deterministic `TestClock`
- **Plain-Object Host (`TestHost.ts`)**: `TestHost.layer({ budget?, logSize?, flush? })` provides:
  1. `TestHost` + `Renderer.Renderer` backed by an in-memory `TestElement`/`TestText` tree (`makeHost()`), running in **pure Node** without `jsdom` or `happy-dom`.
  2. `Executor.TestExecutor` + `Scheduler.Scheduler` so Commands, Subscriptions, Layer builds, render flushes, and fibers forked by app Layers all queue on the same deterministic scheduler (`TestHost.ts:658-775`).
  3. `MessageLog.makeMemory({ size: logSize ?? Infinity })` accessible via `root.log()`, plus `TestHost.formatLog(entries)` and `TestHost.formatTimeline(entries)` (prints causal fact → indented consequence timelines, `TestHost.ts:1259-1400`).
  4. Settable `Query.Visibility` (`TestHost.setVisible(bool)`) and `Query.Connectivity` (`TestHost.setOnline(bool)`), plus a `Query.Problems` collector where any unconsumed problem fails `TestHost.settle` and scope teardown with `TestQuery.ProblemsError` unless explicitly consumed via `TestHost.expectProblem(tag)`.
- **Critical Layer Wiring Rule (`TestHost.ts:649-652`, `50_testing.ts:365-373`)**:
  - Always place `TestHost.layer()` **beneath** app/test Layers using `Layer.provideMerge(TestHost.layer())`:
    ```ts
    const AppTest = Layer.mergeAll(
      Router.memory({ routes: AppRoute, url: "/tasks" }),
      ApiFake
    ).pipe(Layer.provideMerge(TestHost.layer()))
    ```
  - If `TestHost.layer()` is merged *beside* a Layer via `Layer.mergeAll`, fibers spawned during that Layer's build run on the default scheduler instead of `TestHost`'s scheduler, so `TestHost.settle` can return before background workers publish.
- **Async Fiber Settlement & `TestClock` (`TestHost.ts:693-723, 1056-1148`)**:
  - `TestHost.mount` wraps the ambient `TestClock` (provided by `@effect/vitest`'s `it.effect`) in a `drainingClock`: whenever `TestClock.adjust("2 seconds")` wakes a sleeping fiber, the clock observer immediately drains `TestExecutor` (up to `budget = 100_000` tasks, throwing `DrainExhausted` on infinite loops).
  - `TestHost.settle` drains all queued tasks, then grants 1 quiet macrotask (`setTimeout(..., 0)` unwrapping Sinon fake timers) after scheduler work — or up to 3 quiet macrotasks while Commands/fetches are pending — and waits unconditionally for `Component.lazy` loads. Fibers parked on a `Queue` or `TestClock` never hang `settle`; advance `TestClock` or push to the `Queue` from the test.
  - `HtmlPlay` (`HtmlPlay.make`, `HtmlPlay.fromCase`) wraps `TestHost.mount` with full HTML event sequences (`pointerdown` → `mousedown` → settle → `pointerup` → `mouseup` → `click` → browser defaults, controlled-input revert on settle if Model refused an edit) and automatically calls `TestHost.settle` before and after every step and on scope close (`HtmlPlay.ts:1-60`, `50_testing.ts:349-401`).
- **Render-Timing Fuzzing (`Flush`)**:
  - `TestHost.layer({ flush })` accepts `"queued"` (default), `"first"`, `"last"`, or `{ seed: number }`, or reads `EFFECT_UI_TEST_FLUSH` from the environment (`TestHost.ts:610-674`). Running a suite under multiple `Flush` policies proves component updates never depend on browser render timing.
- **In-Memory Routing (`Router.ts:2329-2399`)**:
  - `Router.memory({ routes, url, history? })` + `Router.props(AppRoute)` provides full programmatic navigation, redirects, and back/forward history (`Router.memoryHistory` exposes `.entries()`, `.index()`, `.loaded()`) with no `window.location` required (demonstrated in `examples/auth/src/App.play.test.ts`).
- **Browser Capability Fakes (`@effect/ui/html/testing`)**:
  - `TestFiles.layer` (`TestFiles.choose`, `TestFiles.dismiss`, `TestFiles.downloads`) fakes `HtmlFiles.Files` in pure Node.
  - `TestAnimationFrames.layer`, `TestGlobalEvents.layer`, `TestMediaQueries.layer` (`TestMediaQueries.set("(prefers-color-scheme: dark)", true)`) fake `requestAnimationFrame`, `window`/`document` events, and `matchMedia` without a browser window.
- **Shared `Case`s (`Case.ts`, `BrowserCase.ts`)**:
  - `Case.make(Component, { clean: { props, layer }, edited: { props, messages, layer }, failed: { props, model, layer } })` defines component states once for both `HtmlPlay.fromCase(Cases.edited)` unit/integration tests and `DevToolsVite`'s `/__workbench/` visual browser preview (`50_testing.ts:471-511`).

#### Tier 4: `ssr()` Hydration Verification (`packages/ui/src/html/testing/Ssr.ts`)
- Runs `runtime.prerender` on the server, serializes via `HtmlServer.serializeState` + `JSON.parse`, and hydrates in a fresh DOM document (`HtmlHydrate`).
- **Two strict requirements**:
  1. **DOM environment**: requires `// @vitest-environment happy-dom` (or a real browser). Note: if a popover or modal dialog is open at server render time, `ssr()` hydrates inside an off-screen iframe (`Ssr.ts:1663-1666, 1914-1918`).
  2. **`TestClock` required**: `ssr()` explicitly asserts `typeof clock.setTime === "function"` and dies if run outside `it.effect` / `TestClock` (`Ssr.ts:1954-1960`). It automatically steps `TestClock` to each sleeper wake up to `budget` (default `"500 millis"`).
- **Fails with `SsrError` on 8 invariants (`Ssr.ts:1582-1600`)**:
  1. Any server-rendered instance fails to adopt its Model or re-encodes differently after adoption.
  2. Any non-deferred DOM node is rebuilt instead of adopted, or a hydration comment marker leaks.
  3. Server vs. client merged `<head>` differs (canonical JSON-LD, `class` set, `data-*` attrs).
  4. Head sync emits warnings about the server document.
  5. Any shipped query entry fails decode/encode round-trip (including args key) through `serializeState` + `JSON.parse`.
  6. Client refetches a hydrated query entry during the fetch-free window (unless `static: true`).
  7. An instance is still waiting for its Layer after budget exhaustion.
  8. Any `Query.Problem` or `Command.ServerCommandIssued` occurs on either side.

### 1.3 Vitest 5 Configuration Pattern (vs. `tanstack-open-api`)

Comparing `tanstack-open-api/vitest.config.ts` (global `environment: "happy-dom"`, `globals: true`, global MSW + `MockEventSource` setup) with `Effect-TS/ui/vitest.config.ts`:
- Default to **Node** environment (fast, no happy-dom boot per worker) and use per-file `// @vitest-environment happy-dom` strictly for `ssr()`, `BrowserHost`, `XhrUploadTransportLive`, and `DevTools` tests.
- Register `addEqualityTesters()` in `vitest.setup.ts`.
- Enable `sequence: { concurrent: true }` (safe because Effect `Layer`s are scoped per test rather than mutating globals) and optionally `isolate: !isNode` to reuse the Effect module graph across Node test files (`Effect-TS/ui/vitest.config.ts:86-88`).

---

## 2. Boundary-Only Transport Interception: Effect `Layer`s vs. MSW v2/v3

### 2.1 Reference Baseline in `tanstack-open-api`

In `tanstack-open-api/src/test/`, boundary-only testing relies on three global monkey-patches initialized in `src/test/setup.ts`:
1. **`msw-server.ts`**: `setupServer(...defaultHandlers)` with `onUnhandledRequest: "error"`, requiring boilerplate handlers for Google Fonts, Vite CSS URLs on ports `3000`/`3001`, and duplicated `/api/auth/get-session` handlers across 4 origins (`localhost:9999`, `localhost:3000`, `localhost:3001`, relative `/`).
2. **`mock-event-source.ts`**: `Object.defineProperty(globalThis, "EventSource", { value: MockEventSource })` because Node has no native `EventSource` and `use-live-query.ts` uses `new EventSource(url, { withCredentials: true })` for cookie-mode SSE.
3. **`mock-xml-http-request.ts`** (306 LOC): Manually replaces `window.XMLHttpRequest` and `globalThis.XMLHttpRequest` per test (`MockXMLHttpRequest.install()` / `restore()`) because `files/api/upload.ts` needs byte-level `xhr.upload.onprogress` and `xhr.abort()` control for direct multipart and 3-step presigned PUT uploads.

### 2.2 Primary-Source Transport Capabilities in Effect 4.1 & MSW v2/v3

**Primary sources**:
- [`Effect-TS/effect/packages/effect/src/http/FetchHttpClient.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/http/FetchHttpClient.ts)
- [`Effect-TS/effect/packages/effect/src/encoding/Sse.ts`](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/encoding/Sse.ts)
- [`Effect-TS/ui/packages/ui/src/Query.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/src/Query.ts) (`Query.StreamService`) & [`packages/ui/test/StreamQuery.test.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui/test/StreamQuery.test.ts)
- [`Effect-TS/ui/ai-docs/src/10_ui/50_testing.ts:516-541`](https://github.com/Effect-TS/ui/blob/main/ai-docs/src/10_ui/50_testing.ts#L516-L541)
- [`mswjs/msw`](https://github.com/mswjs/msw) (`package.json` v3.0.8, `src/sse/sse.ts`, `src/node/index.ts`) & `npm view msw@^2` (`2.15.0`)
- [`mswjs/interceptors/src/interceptors/XMLHttpRequest/xml-http-request-controller.ts`](https://github.com/mswjs/interceptors/blob/main/src/interceptors/XMLHttpRequest/xml-http-request-controller.ts)

Key primary-source facts:
1. **Effect 4.1 `effect/http` (`HttpClient`)**:
   - `effect/http` is now a first-party subpath of `effect` (`4.1.7`), not `@effect/platform`.
   - `HttpClient.HttpClient` is a `Context.Service`; `Effect-TS/ui`'s canonical whole-app test pattern (`50_testing.ts:516-541`) replaces `FetchHttpClient.layer` with `Layer.sync(HttpClient.HttpClient, () => HttpClient.make((request, url) => Effect.sync(() => HttpClientResponse.fromWeb(request, ...))))` provided **above** `TestHost.layer()`.
   - Even when testing `FetchHttpClient` itself, `FetchHttpClient.Fetch` is a `Context.Reference<typeof globalThis.fetch>` (`FetchHttpClient.ts:34`), allowing scoped fetch injection without mutating `globalThis.fetch`.
   - `FetchHttpClient` cannot report browser upload byte progress (the Web Fetch spec has no `onUploadProgress` callback; `StreamBodyFallback` only controls duplex streaming).
2. **Effect 4.1 `effect/encoding/Sse` + `@effect/ui` `Query.StreamService`**:
   - Effect 4.1 ships native SSE parsing/encoding in `effect/encoding/Sse` (`Sse.decode`, `Sse.decodeSchema`, `Sse.decodeDataSchema`, `Sse.makeParser`, `Sse.encode`, `Sse.Retry`), removing the need for third-party `eventsource-parser` in Bearer-token fetch SSE streams.
   - `@effect/ui` ships `Query.StreamService`, which natively supports live `Stream`-backed queries with optimistic patches (`Query.patch`) that survive incoming stream pushes while mutations are in flight and cleanly restart/confirm once all overlapping mutations settle (`packages/ui/test/StreamQuery.test.ts`).
3. **MSW v2 (`2.15.0`) & v3 (`3.0.8`) Actual Behavior**:
   - MSW now ships a dedicated `sse()` handler (`msw/sse` in v3; `sse` in v2.10+) returning `text/event-stream` responses, and MSW v3 adds `AsyncHandlersController` for async handler isolation.
   - **XHR upload progress nuance (`xml-http-request-controller.ts:255-297`)**: Contrary to older JSDOM folklore, current `@mswjs/interceptors` (`^0.41.3`) *does* fire `loadstart`, chunked `progress`, `load`, and `loadend` on `this.request.upload` by reading `this[kFetchRequest].body.getReader()`. **However**, it drains the `ReadableStream` in an immediate unthrottled loop — tests **cannot** deterministically pause an upload at 40%, assert an intermediate progress bar, and then trigger `Command.interrupt` / `xhr.abort()` mid-flight.
   - **Global state & concurrency friction**: MSW's `setupServer` patches `globalThis.fetch`, `http.request`, and `XMLHttpRequest` process-wide. Under Vitest 5 `sequence: { concurrent: true }`, `server.use(...)` mutations bleed across concurrent tests unless explicitly scoped (e.g., MSW v3 `AsyncHandlersController`), and real network/macrotask interception runs outside `TestHost`'s `TestExecutor` scheduler.

### 2.3 Trade-Off Comparison Matrix

| Dimension | Effect Test `Layer` Substitution (`HttpClient` + Transport Ports) | MSW v2/v3 (`setupServer` at `fetch`/XHR boundary) |
| :--- | :--- | :--- |
| **Zero `vi.mock()` compliance** | 100% — swaps only outermost Effect `Context.Service` ports via `Layer`, keeping all app `Component`s, `Command`s, `Query`s, `Schema` decoders, and middleware real. | 100% — intercepts at `fetch` / `node:http` / `XMLHttpRequest` boundary. |
| **Vitest 5 `concurrent: true` isolation** | **Native** — each test receives its own `Layer` via `it.layer(..., { buildPerTest: true })`; zero global mutation. | **Requires workarounds** — global `server.use()` races across concurrent tests unless using MSW v3 `AsyncHandlersController` or disabling concurrency. |
| **`TestHost` scheduler & `TestClock` sync** | **Deterministic** — `Layer.provideMerge(TestHost.layer())` runs fake HTTP/SSE/upload fibers on `TestExecutor` + `TestClock`. Zero macrotask flakiness. | **Outside `TestExecutor`** — resolves through Node/undici Promises & timers; `TestHost.settle`'s 3-macrotask grace can race slow streams or `delay()`. |
| **Pure Node (no DOM)** | **Yes** — works identically in `Story`, `Scene`, `HtmlPlay`, and `ssr()`. No CSS/font handler boilerplate. | Partial — `EventSource` does not exist natively in Node; `XMLHttpRequest` requires `happy-dom`/`jsdom`. |
| **REST JSON, headers (`X-Request-Id`, `traceparent`, `Cookie`), status codes** | Inspects `HttpClientRequest` headers/URL/body directly and returns `HttpClientResponse.fromWeb(...)` or `HttpClientError` (`TransportError`, `ResponseError`). | Exercises full `FetchHttpClient` serialization (`Request`, `Headers`, `FormData`, `AbortSignal`) down to `fetch`. |
| **SSE streams (`/api/v1/tasks/live`)** | **Superior** — `Queue`/`PubSub`-backed `Stream` (or streaming `HttpClientResponse` piped through `Sse.decode`) pushes `init`/`update`/`ping`/`error` frames on demand, tests reconnect backoff via `TestClock.adjust`, and drives `Query.StreamService` optimistic buffering deterministically. | Works for `fetch`-based SSE (`ReadableStream`), but cookie-mode `EventSource` still needs a polyfill/mock in Node/`happy-dom`, and real timers fight `TestClock`. |
| **Browser XHR byte-progress uploads** | **Superior for UI & cancellation** — an explicit `UploadTransport` `Context.Service` port lets tests step `0% → 45% → 100%` via `Deferred`/`Queue`, assert mid-upload progress UI, test `Command.interrupt` cancellation, and verify `withCredentials: false` intent without `MockXMLHttpRequest` globals. | `@mswjs/interceptors` drains `body.getReader()` in one burst — cannot deterministically pause mid-upload to assert intermediate UI or race abort. |
| **Coverage of browser/wire adapters** | Does **not** execute `FetchHttpClient`'s actual `fetch()` call or `XhrUploadTransportLive`'s `XMLHttpRequest` wiring. | **Does** exercise `FetchHttpClient` and third-party non-Effect SDKs (e.g., Better Auth's `authClient` if it calls `globalThis.fetch` directly). |

### 2.4 Recommended Boundary Strategy for `effect-ui-open-api`

Adopt a **Layer-First, Thin-Wire-Contract** architecture (zero `vi.mock()`, zero global `MockEventSource`/`MockXMLHttpRequest` in `vitest.setup.ts`):

1. **Standard OpenAPI / Auth / REST endpoints (95% of tests)**:
   - Route all API calls (including Better Auth session fetches, or wrap Better Auth behind an `AuthClient` / `HttpClient` adapter) through Effect's `HttpClient.HttpClient`.
   - Provide a typed in-memory `HttpClient` test `Layer` (`HttpClient.make((req, url) => ...)` returning `HttpClientResponse.fromWeb`) under `Layer.provideMerge(TestHost.layer())` with `it.layer(..., { buildPerTest: true })`.
   - Assert outbound `X-Request-Id`, W3C `traceparent`, `Cookie`, and `Authorization` headers directly on `HttpClientRequest` inside the test `HttpClient` handler!
2. **SSE live streams (`/api/v1/tasks/live`)**:
   - Define a `LiveStreamTransport` port (`Context.Service`) with two live adapters:
     - Cookie mode: browser `EventSource(..., { withCredentials: true })` wrapped in `Stream.asyncScoped` (closing `source.close()` on scope/fiber interruption).
     - Bearer mode: `HttpClient.execute` streaming `response.stream` piped through Effect's built-in `Sse.decode` / `Sse.decodeDataSchema` (`effect/encoding/Sse`), with Effect `Schedule` exponential backoff (driven by `Clock` so `TestClock.adjust` tests reconnect delays deterministically!).
   - In `HtmlPlay` / `Query.StreamService` tests, either provide a `Queue`-backed `LiveStreamTransport` test Layer OR (for Bearer/parser fidelity) provide a streaming `HttpClient` test Layer whose `Response` body is a `ReadableStream` pushed from an Effect `Queue`, exercising the real `Sse.decode` pipeline in pure Node!
3. **File Picker, Downloads, and Byte-Progress XHR Uploads**:
   - Use `@effect/ui/html`'s `HtmlFiles` + `@effect/ui/html/testing`'s `TestFiles.layer` for file selection and download assertions.
   - Define an `UploadTransport` port (`Context.Service`) with `uploadMultipart(file, opts)` and `putPresigned(url, file, opts)` emitting progress updates (via callback/Queue or `Stream<UploadEvent>`) and returning `Effect<FileRecord | void, UploadError>`.
   - Production browser adapter (`XhrUploadTransportLive`): wraps `XMLHttpRequest` in `Effect.callback`, sets `xhr.withCredentials = false` on presigned `PUT`, attaches `X-Request-Id`/`traceparent` on direct multipart `POST`, wires `xhr.upload.onprogress`, and returns `Effect.sync(() => xhr.abort())` as the Effect interruption finalizer (so `@effect/ui`'s `Command.interrupt` / `mode: "switch"` aborts the browser XHR automatically!).
   - Test Layer (`UploadTransportTest`): controlled via `Deferred`/`Queue` to emit exact progress percentages (`25%`, `75%`), pause mid-flight to test cancel/interrupt UI, and verify `withCredentials` flags in pure Node.
4. **Thin Wire-Level Adapter Tests (No Global Suite Pollution)**:
   - Write targeted adapter tests for `FetchHttpClient` middleware (`X-Request-Id` / `traceparent` / `401` / `500`), `server.mjs` proxy, and `XhrUploadTransportLive` against either an ephemeral `node:http` server (`it.live`, matching `Effect-TS/ui/packages/ui-devtools/test/DevToolsServer.test.ts`), scoped `FetchHttpClient.Fetch`, or a single Playwright real-browser check (matching `Effect-TS/ui/packages/ui/test/browser/check-ssr.mjs`). Avoid installing MSW globally in `vitest.setup.ts` unless an external non-Effect SDK requires `globalThis.fetch` interception.

---

## 3. `@effect/ui-devtools` for Automated Runtime Verification (`verify-effect-ui-open-api`)

### 3.1 Architecture & Exact Surfaces

**Primary sources**:
- [`Effect-TS/ui/packages/ui-devtools/package.json`](https://github.com/Effect-TS/ui/blob/main/packages/ui-devtools/package.json)
- [`Effect-TS/ui/packages/ui-devtools/src/DevTools.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui-devtools/src/DevTools.ts)
- [`Effect-TS/ui/packages/ui-devtools/src/DevToolsHeadless.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui-devtools/src/DevToolsHeadless.ts)
- [`Effect-TS/ui/packages/ui-devtools/src/node/DevToolsServer.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui-devtools/src/node/DevToolsServer.ts)
- [`Effect-TS/ui/packages/ui-devtools/src/node/DevToolsVite.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui-devtools/src/node/DevToolsVite.ts)
- [`Effect-TS/ui/packages/ui-devtools/src/node/internal/bin.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui-devtools/src/node/internal/bin.ts)
- [`Effect-TS/ui/packages/ui-devtools/src/internal/mcp.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui-devtools/src/internal/mcp.ts)
- [`Effect-TS/ui/packages/ui-devtools/src/internal/tools.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui-devtools/src/internal/tools.ts)
- [`Effect-TS/ui/packages/ui-devtools/src/internal/webmcp.ts`](https://github.com/Effect-TS/ui/blob/main/packages/ui-devtools/src/internal/webmcp.ts)

`@effect/ui-devtools` turns `@effect/ui`'s `MessageLog` into a live, structured, agent-readable verification plane:

- **Vite Plugin (`DevToolsVite.plugin(options)`)**:
  - Starts `DevToolsServer` on `127.0.0.1:4774` alongside `vite dev` (no app entry code changes needed).
  - Auto-mounts the isolated iframe overlay (`MessageLog.noop`, immune to page CSS and global DOM listeners).
  - Preserves compatible component Models & query caches across Vite reloads (`hot: true`).
  - Serves **`/__workbench/<Component>/<case>`** when `workbench: { cases: "/src/**/*.cases.ts", setup?: "/src/styles/theme.css" }` is configured, rendering every exported `Case` in isolation (`DevToolsVite.ts:1012-1040`).
- **Standalone Server & Headless / SSR Streaming**:
  - `effect-ui-devtools [--port <n>] [--size <n>] [--keep <n>] [--dispatch] [--field <name>]...` (or `DevToolsServer.layer`) runs the same server outside Vite (e.g., against a built preview / SSR Node server).
  - **SSR sessions appear in MCP too**: any Node server render can stream its `MessageLog` to `/log` via `MessageLog.socket` (`DevToolsServer.ts:765-767`), and headless runtimes can use `DevToolsHeadless.layer`.
  - Read tools answer from the server's in-memory `Inspector` ring buffer (default 1,000 entries per session, keeping 5 closed sessions), so **logs survive tab reloads, redirects, and crashes**.
- **Dual MCP Surfaces**:
  1. **Streamable HTTP MCP (`http://127.0.0.1:4774/mcp`)**: serves MCP protocols `2025-11-25`, `2025-06-18`, and `2025-03-26` (`internal/mcp.ts:1400-1414`). Configured in `.mcp.json` as `{ "mcpServers": { "effect-ui": { "type": "http", "url": "http://127.0.0.1:4774/mcp" } } }`.
  2. **WebMCP (`document.modelContext.registerTool`)**: automatically registers every tool as `effect_ui_<name>` directly inside WebMCP-capable browsers (`internal/webmcp.ts:2356-2416`), enabling browser subagents to inspect component state without an external MCP server hop.
- **Built-in Security & Token-Budget Guardrails**:
  - Loopback-only (`127.0.0.1`), `/mcp` rejects any request carrying an `Origin` header, WebSockets accept loopback origins only (`DevToolsServer.ts:891-895`).
  - `Schema.Redacted` fields are encoded as `{ "~redacted": true }` placeholders in Wire frames and `get_message_schema` templates (`DevTools.ts:36-38`, `tools.ts:1679`).
  - Responses exceeding **24,000 bytes** automatically return a compact `{ "~outline": ... }` with `path` drill-down instructions (`tools.ts:1487, 1832-1840`), keeping agent context windows clean.

### 3.2 Complete Catalog of All 16 `@effect/ui-devtools` MCP Tools

Verified directly from `packages/ui-devtools/src/internal/tools.ts:1518-1779` (note: `tools.ts` registers **3 additional tools** beyond the 13 listed in `DevToolsServer.ts`'s JSDoc table: `set_recording`, `find_instances`, and `get_picked`):

| Tool | Category | What It Enables for Automated Verification |
| :--- | :--- | :--- |
| `list_sessions` | Read | Enumerates live + closed sessions (browser page loads AND SSR server renders), connection/controllable/paused status, and active exclusion rules. |
| `list_instances` | Read | Lists every mounted component instance (`instance` id, path like `/App/TasksPage/TaskList`, `Mounted`/`Unmounted` seq, active Command run statuses). |
| `list_entries` | Read | Paginated log timeline (`filter: "messages" \| "commands" \| "all"`, `instance`, `tag`, `after`, `field` exact match on declared top-level fields, `limit` up to 500). |
| `count_entries` | Read | Aggregates counts by entry `_tag` (`Update`, `Failed`, `LayerFailed`, `CommandEnded`, `CommandDropped`, `SendDropped`, `FetchStarted`, etc.) and message `_tag`. |
| `get_entry` | Read | Returns a single entry's full Wire frame (with `path` drill-down and redacted placeholders). |
| `get_chain` | Read | Returns the full **causal graph** of an entry: what triggered its message, every Command issued, when each started/ended, and every follow-up message emitted. |
| `get_state` | Read | Reads an instance's Model, props, and query results live or at any historical `seq` (`at`), with `path` drill-down. |
| `diff_state` | Read | Computes exact Model diffs caused by an `Update`/`Mounted`/`Waiting` entry (or between `from` and `seq`). |
| `get_message_schema` | Read | Returns dispatch JSON Schema + ready-to-send per-tag examples for an instance (flagging redacted fields). |
| `find_instances` | Read | Maps a CSS selector (`document.querySelectorAll`) to the exact `@effect/ui` component instances that rendered those DOM elements. |
| `get_picked` | Read | Returns the last element picked via the DevTools UI Pick button (`tag`, `instance`, `path`, `component`). |
| `wait` | Read | **Deterministic settlement**: blocks until Command runs issued after `since` (scoped by `instance` or `{ seq, index }` so long-lived SSE streams don't block it) finish, or returns open runs on `timeout` (default 5s, max 60s). |
| `show_entry` | Control | Time-travel inspection: pauses the visible page and paints the DOM as it was at `seq` beside the live hidden tree (reports `fellBack` and `skipped` mounts). |
| `resume` | Control | Exits time-travel preview and restores the live page. |
| `set_recording` | Control | Dynamically silences/resumes noisy message `_tag`s (e.g. high-frequency SSE `ping` or pointer/progress events), component names, or subtrees without losing Model diffs. |
| `dispatch` | Write | Schema-validates and dispatches up to 100 messages to an instance (requires `dispatch: true`; atomic schema decode before sending; stops on first non-updating message). |

### 3.3 Concrete Upgrade Blueprint for `verify-effect-ui-open-api`

Mapping the 5-phase verification loop from `.agents/skills/verify-tanstack-open-api/SKILL.md` to `verify-effect-ui-open-api` with `@effect/ui-devtools`:

1. **Phase 1 — Launch**:
   - Start upstream `hono-open-api` (`:9999`) and `effect-ui-open-api` dev server with `DevToolsVite.plugin({ dispatch: true, fields: ["requestId", "taskId", "uploadId"], workbench: { cases: "/src/**/*.cases.ts", setup: "/src/styles/theme.css" } })` (or start `effect-ui-devtools --dispatch --field requestId --field taskId --field uploadId` beside the built preview/SSR server).
   - Wire `MessageLog.socket` on the SSR server in dev/verification mode so server-rendered sessions stream into `127.0.0.1:4774/log`.
2. **Phase 2 — Doctor**:
   - Keep `GET /health`, SSR HTML smoke check, and `/api/health` proxy check.
   - Add **DevTools Doctor**: call `list_sessions` to verify both the SSR render session and the hydrated browser session are registered, then call `count_entries` to assert **`Failed === 0`**, **`LayerFailed === 0`**, **`CommandDropped === 0`**, and **`SendDropped === 0`** on initial load.
3. **Phase 3 — Drive (5 Core Feature Flows Strengthened by MCP)**:
   - **Zero flaky sleeps**: after every browser click/form submit, record the latest `seq` and call `wait({ since, instance })` (scoped to the feature instance so the live SSE stream never blocks settlement).
   - **Showcase & Theming**: visit `/__workbench/<Component>/<case>` routes for every exported `Case` across theme presets (`warm-tactile`, `editorial-slate`, `neo-brutalist`), using `find_instances` to verify rendered DOM ownership.
   - **Auth & RBAC**: after login, call `get_state` on the auth/session instance and assert (a) authenticated session + role are populated, (b) SSR session in `list_sessions` showed no unauthenticated redirect bounce for authenticated requests, and (c) sensitive tokens/cookies typed with `Schema.Redacted` appear strictly as `{ "~redacted": true }` in `get_entry`.
   - **Live Tasks & SSE**: call `set_recording({ tag: "ReceivedSsePing", recording: false })` to avoid buffer churn from heartbeats; toggle/create a task, then call `get_chain` on the click `Update` to prove the exact causal sequence (DOM click → optimistic Model patch → Command run → server response + SSE `QueryChanged` without optimistic clobbering). Optionally use `show_entry` at the intermediate optimistic `seq` to screenshot the in-flight state, then `resume`.
   - **Files Upload & Download**: filter `list_entries({ field: { name: "uploadId", value: "..." } })` and `get_chain` to verify 3-step presigned upload (`POST /presign` → XHR `PUT` progress updates → `POST /complete`) and cancellation via `CommandInterrupted`.
   - **Observability & Headers**: verify `X-Request-Id` / `traceparent` in network/proxy logs AND cross-correlate `requestId` against `list_entries` declared `fields`; trigger a 4xx vs 5xx response and verify via `get_chain` + `count_entries` that expected 4xx maps cleanly to domain error state (no `Failed` defect), while 5xx triggers defect capture.
4. **Phase 4 — Evidence (Including Offline `Story.fromLog` Proof)**:
   - Save `count_entries` JSON, key `get_chain` outputs, and screenshots into `.verification/`.
   - **Bonus regression gate**: fetch the session's Wire frames (`list_entries` + `get_entry` or exported log) and run `Story.fromLog(Component, wireFrames)` to mechanically prove every recorded state transition in the live browser reproduces identically under pure `update` replay (`replay.divergence === undefined`).
5. **Phase 5 — Cleanup**:
   - Call `resume` on any paused session, then gracefully terminate frontend, backend, and standalone `effect-ui-devtools` processes.

---

## Primary Sources Cited

- **Effect v4 & `@effect/vitest` v4**:
  - `npm` registry metadata for `effect@4.1.7`, `@effect/vitest@4.1.7`, `@effect/vitest@4.0.0`, `@effect/vitest@4.0.0-beta.107`
  - `Effect-TS/effect`: `packages/vitest/package.json`, `packages/vitest/src/index.ts`, `packages/vitest/src/internal/internal.ts`, `packages/vitest/src/utils.ts`
  - `Effect-TS/effect`: `packages/effect/package.json`, `packages/effect/src/http/FetchHttpClient.ts`, `packages/effect/src/encoding/Sse.ts`
- **`@effect/ui` & `@effect/ui-devtools`**:
  - `Effect-TS/ui`: `README.md`, `package.json`, `vitest.config.ts`, `vitest.setup.ts`
  - `Effect-TS/ui`: `ai-docs/src/10_ui/50_testing.ts`, `ai-docs/src/10_ui/28_files.ts`, `ai-docs/src/10_ui/40_server-rendering.ts`, `ai-docs/src/10_ui/45_hydration.ts`
  - `Effect-TS/ui`: `packages/ui/package.json`, `packages/ui/src/testing/{TestHost,Story,Scene,Play,Case,TestQuery,Steps,Locator}.ts`
  - `Effect-TS/ui`: `packages/ui/src/html/testing/{HtmlPlay,HtmlScene,BrowserCase,Ssr,HtmlLocator,TestFiles,TestAnimationFrames,TestGlobalEvents,TestMediaQueries}.ts`
  - `Effect-TS/ui`: `packages/ui/src/{Router,Query,MessageLog}.ts`, `packages/ui/src/html/HtmlFiles.ts`, `packages/ui/test/StreamQuery.test.ts`, `packages/ui/test/browser/check-ssr.mjs`, `examples/auth/src/App.play.test.ts`
  - `Effect-TS/ui`: `packages/ui-devtools/package.json`, `packages/ui-devtools/src/{DevTools,DevToolsHeadless,Inspector}.ts`, `packages/ui-devtools/src/node/{DevToolsServer,DevToolsVite,internal/bin}.ts`, `packages/ui-devtools/src/internal/{mcp,tools,webmcp}.ts`, `packages/ui-devtools/test/{DevToolsServer,WebMcp}.test.ts`
- **MSW & Interceptors**:
  - `npm` registry metadata for `msw@3.0.8` and `msw@2.15.0`
  - `mswjs/msw`: `package.json`, `src/sse/sse.ts`, `src/node/index.ts`
  - `mswjs/interceptors`: `src/interceptors/XMLHttpRequest/xml-http-request-controller.ts`
- **Reference App (`tanstack-open-api`)**:
  - `tanstack-open-api/vitest.config.ts`, `src/test/{setup,msw-server,mock-event-source,mock-xml-http-request,render}.ts`
  - `tanstack-open-api/src/shared/lib/hooks/use-live-query.ts`, `src/features/files/api/upload.ts`
  - `tanstack-open-api/.agents/skills/verify-tanstack-open-api/SKILL.md`
