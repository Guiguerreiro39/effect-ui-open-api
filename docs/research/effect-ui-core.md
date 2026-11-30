# Research: Effect UI Core, Routing, Query Cache, SSR, and Vite Integration

- **Ticket**: `Guiguerreiro39/effect-ui-open-api#2`
- **Date**: 2026-11-30
- **Primary Sources Audited**:
  - `Effect-TS/ui` commit [`6679263b0b1ee6560c71656d39a2ae559b06a27c`](https://github.com/Effect-TS/ui/tree/6679263b0b1ee6560c71656d39a2ae559b06a27c) (`README.md`, `LLMS.md`, `tsconfig.base.json`, `packages/ui/**`, `packages/ui-devtools/**`, `examples/auth/**`, `examples/domains/**`, `ai-docs/src/10_ui/**`)
  - `Effect-TS/effect` releases and npm registry metadata (`npm view`, checked 2026-11-30)
  - `pkg.pr.new` snapshot tarball verification (`https://pkg.pr.new/Effect-TS/ui/...`, checked 2026-11-30)
  - Baseline comparison: `Guiguerreiro39/tanstack-open-api` (`src/router.tsx`, `src/app/runtime.ts`)

---

## Executive Summary & Key Surprises

1. **`@effect/ui` is NOT on npm yet (snapshot-only via `pkg.pr.new`)**: `npm view @effect/ui` and `npm view @effect/ui-devtools` return `E404`. All `@effect/ui*` packages are currently pre-release (`version: "0.0.0"`, `@stability experimental`) and must be installed from `pkg.pr.new` commit-pinned snapshot URLs alongside published **Effect v4** (`effect@^4.1.4`, latest `4.1.7`).
2. **`exactOptionalPropertyTypes: true` is mandatory**: Omitting it breaks type inference on `Component.define` host requirements (widening them to `unknown`) and fails at `mount`.
3. **No React, no TanStack Router, no TanStack Query**: `@effect/ui` is a zero-dependency Elm Architecture (TEA) runtime with built-in typed routing (`Route`/`Router`), keyed data cache (`Query` with `Service`, `InfiniteService`, `StreamService`, declarative optimistic `patch`/`writes`, and SSR dehydration), and DOM/SSR/hydration (`@effect/ui/html`).
4. **Critical SSR Isolation Footgun for Auth**: `HtmlServer.renderToHtml` itself is fully isolated per call (fresh `Scope`, fresh `Query.Cache`, forked `Layer.MemoMap`), **but** `HtmlServerHttp.layerHttp` captures its Effect `Context` once at server startup. Any app with per-request services (cookies, `Authorization` headers, current user, per-request tracing) **must** call `HtmlServer.renderToHtml` inside a custom `HttpRouter` handler rather than using `layerHttp` directly.
5. **Routing has no file-based / nested route tree**: Routes are a flat `Route.union` (`Schema.TaggedUnion`). Nested/pathless layouts and auth boundaries are modeled via **`AppRoute.subset([...])`** and section components (`LoggedIn` / `LoggedOut`), with route guards executed as pure functions in `init` and `ChangedRoute` + `Router.replace` (and server-side redirect logic for SSR).
6. **First-class Agentic DevTools**: `@effect/ui-devtools` ships an isolated iframe overlay with **Time Travel**, a Node Streamable HTTP **MCP server** (`16` tools including remote `show_entry` time-travel and opt-in `dispatch`), experimental in-page **WebMCP** (`document.modelContext`), HMR state preservation via `DevToolsVite.plugin()`, and `DevToolsHeadless` for terminal/non-DOM apps.

---

## 1. Installation, Effect v4 Requirements, TypeScript Config, and Vite Setup

### 1.1 Published npm Versions vs. `pkg.pr.new` Snapshots

Verified against the public npm registry (`npm view`) and `pkg.pr.new` on 2026-11-30:

| Package | Registry Status | Verified Version / URL | Peer Requirements |
| --- | --- | --- | --- |
| `effect` | npm (`latest`) | `4.1.7` (`prev`: `3.22.5`) | — |
| `@effect/platform-node` | npm (`latest`) | `4.1.7` (`prev`: `0.108.4`) | `effect@^4.1.4` |
| `@effect/vitest` | npm (`latest`) | `4.1.7` (`prev`: `0.30.1`) | `effect` v4 |
| `@effect/language-service` | npm (`latest`) | `0.87.5` | TypeScript language plugin |
| `@effect/tsgo` | npm (`latest`) | `0.74.1` | TypeScript 7 (`tsgo`) integration |
| `typescript` | npm (`latest`) | `7.0.2` | — |
| `vite` | npm (`latest`) | `8.4.0` (upstream uses `^8.3.6`) | — |
| `@effect/ui` | **Not on npm (`E404`)** | `https://pkg.pr.new/Effect-TS/ui/@effect/ui@6679263` (HTTP 200) | `effect: "^4.1.4"` (zero 3P runtime deps) |
| `@effect/ui-kit` | **Not on npm (`E404`)** | `https://pkg.pr.new/Effect-TS/ui/@effect/ui-kit@6679263` (HTTP 200) | `effect`, `@effect/ui` |
| `@effect/ui-devtools` | **Not on npm (`E404`)** | `https://pkg.pr.new/Effect-TS/ui/@effect/ui-devtools@6679263` (HTTP 200) | `effect: "^4.1.4"`, `@effect/ui`, `@effect/ui-kit`, optional `@effect/platform-node: "^4.1.4"` |

**Installation mechanics** ([`README.md#L90-L120`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/README.md#L90-L120)):
- Pin all `@effect/ui*` packages to the **same commit short SHA** (or `@main` for rolling head; commit SHA is strongly recommended for reproducible builds):
  ```sh
  pnpm add effect \
    @effect/ui@https://pkg.pr.new/Effect-TS/ui/@effect/ui@6679263 \
    @effect/ui-kit@https://pkg.pr.new/Effect-TS/ui/@effect/ui-kit@6679263 \
    @effect/ui-devtools@https://pkg.pr.new/Effect-TS/ui/@effect/ui-devtools@6679263
  ```
- Installing `@effect/ui-kit` or `@effect/ui-devtools` without also listing `@effect/ui@https://pkg.pr.new/...` fails because pnpm tries to resolve the `@effect/ui` peer from npm.
- pnpm prints ignorable unmet-peer warnings because URL specifiers do not satisfy `^0.0.0` semver ranges.
- `@effect/ui-devtools/node` additionally requires `@effect/platform-node` ([`packages/ui-devtools/package.json#L84-L100`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/package.json#L84-L100)).
- `@effect/ui` bundles `LLMS.md` as `node_modules/@effect/ui/AGENTS.md` matching the installed snapshot ([`README.md#L139`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/README.md#L139)).

### 1.2 Package Exports Map

From [`packages/ui/package.json#L41-L58`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/package.json#L41-L58), [`packages/ui/README.md#L5-L18`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/README.md#L5-L18), and [`packages/ui-devtools/package.json#L29-L40`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/package.json#L29-L40):

- `@effect/ui`: Host-agnostic core (no DOM lib types required) — `Command`, `Component`, `Feature`, `Head`, `MessageLog`, `Mount`, `Query`, `QueryPersistence`, `Renderer`, `Route`, `Router`, `RouterStack`, `Subscription`, `UiAtom`, `UiSchema`, `UiStruct`, `Validation`, `View`, `Virtualizer`.
- `@effect/ui/testing`: Host-agnostic test harnesses (`Locator`, `Play`, `Scene`, `Steps`, `Story`, `TestHost`, `TestQuery`).
- `@effect/ui/html`: DOM vocabulary and browser/SSR runtime (`BrowserHost`, `BrowserRouter`, `Canvas`, `Html`, `HtmlCommand`, `HtmlFiles`, `HtmlHead`, `HtmlHydrate`, `HtmlImages`, `HtmlKeyboard`, `HtmlScheduler`, `HtmlServer`, `HtmlSubscription`, `Markdown`, `MarkdownParser`).
- `@effect/ui/html/HtmlServerHttp`: `layerHttp` for `effect/http` `HttpRouter` (intentionally separate from `@effect/ui/html` so browser bundles never pull in server HTTP modules).
- `@effect/ui/html/HtmlServerVite`: Vite dev/SSR/prerender/handler plugin (`plugin`).
- `@effect/ui/html/HtmlServerViteDocument`: Ambient types for `virtual:@effect/ui/document`.
- `@effect/ui/html/MarkdownVite` & `@effect/ui/html/MarkdownContent`: Build-time `.md` compilation and types.
- `@effect/ui/html/testing`: `HtmlLocator`, `HtmlPlay`, `HtmlScene`, `Ssr`, `TestAnimationFrames`, `TestFiles`, `TestGlobalEvents`, `TestImages`, `TestMediaQueries`.
- `@effect/ui-devtools`: `DevTools` overlay and `Inspector` core.
- `@effect/ui-devtools/node`: `DevToolsServer`, `DevToolsVite`, and `effect-ui-devtools` CLI bin.
- `@effect/ui-devtools/DevToolsHeadless`: WebSocket log streamer for terminal/non-DOM hosts (not re-exported from root so DOM overlay is never pulled in).

Note also conditional `#dev` and `#hot` subpath imports in `@effect/ui` (`production` vs `default`) strip dev checks and HMR hooks in production builds ([`packages/ui/package.json#L31-L39`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/package.json#L31-L39)).

### 1.3 TypeScript Configuration (`tsconfig.json`)

**Mandatory flags** ([`README.md#L75-L89`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/README.md#L75-L89)):
```json
{
  "compilerOptions": {
    "strict": true,
    "exactOptionalPropertyTypes": true
  }
}
```
Without `exactOptionalPropertyTypes: true`, component types widen too far (e.g., mounting a `Component.define` root without `elements` infers its host requirement as `unknown` and fails type-checking).

**Upstream conventions & `@effect/language-service`** ([`tsconfig.base.json#L11-L69`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/tsconfig.base.json#L11-L69), [`examples/domains/tsconfig.json`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/examples/domains/tsconfig.json)):
- `target: "ES2022"`, `module: "NodeNext"`, `moduleDetection: "force"`, `verbatimModuleSyntax: true`, `rewriteRelativeImportExtensions: true`, `erasableSyntaxOnly: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `noImplicitOverride: true`, `noFallthroughCasesInSwitch: true`, `noErrorTruncation: true`.
- `@effect/language-service` plugin configuration in `compilerOptions.plugins`:
  ```json
  {
    "name": "@effect/language-service",
    "effectFn": ["untraced"],
    "namespaceImportPackages": ["effect", "@effect/*"],
    "diagnosticSeverity": {
      "globalErrorInEffectFailure": "off",
      "unstableApiUsage": "off",
      "experimentalApiUsage": "off",
      "effectFnOpportunity": "error"
    },
    "includeSuggestionsInTsc": false,
    "ignoreEffectWarningsInTscExitCode": true,
    "ignoreEffectErrorsInTscExitCode": false
  }
  ```
- Upstream type-checks with `@effect/tsgo` (`effect-tsgo patch` in `prepare`, `effect-tsgo tsrs -b tsconfig.json`) alongside standard `tsc` ([`package.json#L6-L18`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/package.json#L6-L18)).
- For SSR with `HtmlServerVite`, add `"@effect/ui/html/HtmlServerViteDocument"` to `compilerOptions.types` (or `/// <reference types="@effect/ui/html/HtmlServerViteDocument" />` in `entry.server.ts`) alongside `"vite/client"`.
- Node/TS/Vite subpath imports (`package.json#imports`, e.g., `"#domain/*": "./src/domain/*.ts"`) are preferred over TS-only `paths` aliases so server entries run directly under plain Node without extra loader config ([`LLMS.md#L1078-L1103`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L1078-L1103)).

### 1.4 Vite Dev, Build, and SSR Integration

- **Client-only SPA**: Standard Vite `vanilla-ts` template (`vite@^8.3.6` / `8.4.0`), mounting with `BrowserHost.mount` ([`README.md#L122-L136`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/README.md#L122-L136)).
- **SSR + Static Prerender + Production Web Handler** via `@effect/ui/html/HtmlServerVite` ([`packages/ui/src/html/HtmlServerVite.ts#L1-L135`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerVite.ts#L1-L135), [`examples/domains/vite.config.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/examples/domains/vite.config.ts)):
  ```ts
  import { DevToolsVite } from "@effect/ui-devtools/node"
  import { plugin as htmlServer } from "@effect/ui/html/HtmlServerVite"
  import tailwindcss from "@tailwindcss/vite"
  import { defineConfig } from "vite"

  export default defineConfig({
    build: { outDir: "dist/client" },
    plugins: [
      tailwindcss(),
      htmlServer({
        entry: "/src/entry.server.ts",
        serverOutDir: "dist/server" // omit for static prerender-only builds
      }),
      DevToolsVite.plugin({ dispatch: true })
    ]
  })
  ```
- **How `HtmlServerVite.plugin` works** ([`HtmlServerVite.ts#L259-L556`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerVite.ts#L259-L556)):
  - Uses Vite 8's Environment API (`environments.ssr`, `buildApp`, `rolldownOptions.input`) and sets `appType: isPreview ? "mpa" : "custom"`.
  - Automatically adds `/^@effect\/ui/` and installed packages depending on `@effect/ui` to `ssr.noExternal` so component libraries share one framework instance.
  - Exposes `virtual:@effect/ui/document`, which wraps `HtmlServer.document(template, rendered)` using `index.html` (after Vite's `transformIndexHtml` in dev, or the built client `index.html` in prod). `index.html` must contain `<!--app-html-->`, `</head>`, and `</body>`.
  - Server entry exports `default` (an `HttpRouter` Layer, e.g., `Layer.mergeAll(apiLayer, pagesLayer)`) and optionally `export const prerender: ReadonlyArray<string> | Effect.Effect<ReadonlyArray<string>>`.
  - In `vite dev`, non-asset requests route through the runnable `ssr` environment (`runner.import("virtual:@effect/ui/server")`), hot-reloading and safely disposing replaced server modules once in-flight requests drain.
  - In `vite build`: builds client -> builds `ssr` -> evaluates `prerender` paths with `HtmlServer.Static = true` (writing `<path>.html`, `<path>/index.html`, or `404.html`; any non-200/404 status fails the build) -> if `serverOutDir` is set, emits `<serverOutDir>/index.js` (or `.mjs`) + `.d.ts` exporting `{ handler: (request: Request, context?: Context<never>) => Promise<Response>, dispose: () => Promise<void> }` backed by `HttpRouter.toWebHandler`.
- **Vite Gotchas**:
  - `serverOutDir` must NOT overlap client `build.outDir` (e.g., use `dist/client` and `dist/server`; throws during build if nested/overlapping) ([`HtmlServerVite.ts#L472-L484`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerVite.ts#L472-L484)).
  - `vite build --watch` is unsupported and fails before building ([`HtmlServerVite.ts#L67-L68`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerVite.ts#L67-L68)).
  - `vite build` imports the built server entry in Node to evaluate `prerender` even when empty, so non-Node targets (e.g., Cloudflare Workers) must remain Node-importable at build time ([`HtmlServerVite.ts#L70-L72`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerVite.ts#L70-L72)).
  - Do **not** group `@effect/ui` into a single `manualChunks` / `advancedChunks` vendor chunk — modules used only by `Component.lazy` pages (like `Query`) get pulled back into the initial bundle ([`LLMS.md#L1181-L1184`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L1181-L1184)).
  - With a non-root `base`, pass `import.meta.env.BASE_URL` to both `layerHttp` and `BrowserRouter.layer`; avoid relative `"./"` bases for prerendered nested routes ([`HtmlServerVite.ts#L49-L65`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerVite.ts#L49-L65)).

---

## 2. The Elm Architecture (TEA) Component Model, Composition & Effect DI

### 2.1 Component Definition & Pure Update Loop

Every component is an independent TEA program built in two steps ([`packages/ui/src/Component.ts#L1-L60`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Component.ts#L1-L60), [`README.md#L16-L50`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/README.md#L16-L50)):

1. **Define Schemas & Contracts**: `Component.define(...)` (host-neutral) or `Html.component(...)` (DOM-bound) declares `name`, `props?`, `model`, `message` (use `Schema.Never` if none), `events?`, `queries?`, `slots?`, `shares?`, `reads?`, and `restore?`.
   - Messages and events use `UiSchema.TaggedEnum({...})`. Naming convention follows Foldkit: past-tense facts (`ClickedIncrement`, `SucceededSaveNote`, `FailedSaveNote`), never imperative `Set*`/`Update*` or `Noop` tags ([`LLMS.md#L172-L284`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L172-L284)).
2. **Implement Behavior**: `.make({ init, update, view | parts, subscriptions?, head? })`:
   - `init($)` receives `{ props }` and returns initial `Model` or a step (`$.set(model).run(...)`).
   - `update` can be a function `($, message) => ...` or a tag-keyed handler record `{ ClickedIncrement: ($) => ... }`. `$` exposes `$.model`, `$.props`, `$.queries`, `$.reads`, and returns either a bare `Model` or a fluent step:
     - `$.evolve({ count: (n) => n + 1 })` (for plain structs; rejects union/class models; use `UiStruct.evolve` for nested structs) or `$.set(nextModel)` ([`LLMS.md#L382-L490`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L382-L490))
     - `.run(...commands)` — enqueue Commands
     - `.emit(...events)` — emit Events to parent
     - `.send(Owner, msg)` — send to an ancestor shared-state owner
     - `.viewTransition(...types)` — opt into browser View Transitions API ([`Component.ts#L277-L287`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Component.ts#L277-L287))
   - `view(h, model)` uses the fluent HTML/SVG builder DSL (`h.div.class(...).attr(...).on("click", msg).children(...)`), reading `h.props`, `h.queries`, `h.reads`, `h.slots`, and `h.isRunning(SaveTodo)` ([`Component.ts#L46-L54`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Component.ts#L46-L54)). Events are delegated once on `document` and handlers receive plain payloads, never raw DOM events ([`BrowserHost.ts#L5-L12`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/BrowserHost.ts#L5-L12)).
   - Reusable stateless wrappers are plain CapitalCase functions taking `h: Html.H<M>`, returning a builder directly or using `.forward(...)` / generic `C extends View.Children<M>` to preserve child service requirements `R` ([`LLMS.md#L492-L540`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L492-L540)).

### 2.2 Parent-Child Composition Patterns

| Mechanism | API | Ownership & Semantics | Source |
| --- | --- | --- | --- |
| **Direct child** | `Child(h, { key?, props, onEmit, onFailure?, fallback?, slots? })` | Props down, `events` up (`onEmit` maps events to parent messages). Parent **cannot** send messages to a child; restart by unmounting or changing `key`. Path is `Name[key]` (or `Name[]` if single unkeyed child; 2nd unkeyed fails parent). | [`LLMS.md#L35-L61`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L35-L61) |
| **Keep-alive child** | `h.keepAlive(alivePredicate?, (s) => Child(s, { key }))` | Detaches DOM nodes when unrendered while preserving Model, in-flight Commands, Subscriptions, and typed input until predicate returns `false` or author unmounts. | [`LLMS.md#L63-L170`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L63-L170) |
| **Named Slots** | `slots: ["summary", "body"]` + `h.slots.body` | Child owns frame/state; parent owns slot markup, handlers, messages, and services. Mutually exclusive with `parts`. | [`LLMS.md#L608-L645`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L608-L645) |
| **Headless (`parts`)** | `.make({ ..., parts: (p, model) => ... })` + `p.child(...)` | Component owns Model, keyboard, IDs, ARIA; consumer draws all markup via `view: (parts) => ...`. Basis of `@effect/ui-kit`. | [`LLMS.md#L646-L682`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L646-L682) |
| **Swappable Feature** | `class X extends Feature.Service<X>()("X", { props, events })` + `X.render(h, { fallback })` + `X.toLayer(Impl)` | Decouples parent from implementation (`R` only requires `X`); enables Layer-based swapping/faking. Requires `fallback` for `Initial`/`Failure`. | [`packages/ui/src/Feature.ts#L1-L133`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Feature.ts#L1-L133) |
| **Lazy Code Split** | `Component.lazy("Name", () => import(...).then(m => m.Comp))` | Splits page + its `Component.provide` Layers into a separate Vite chunk. Requires `fallback`. (Cannot wrap headless components or view functions.) | [`LLMS.md#L1137-L1200`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L1137-L1200) |
| **DOM Mounts** | `Mount.make` / `Mount.makeStream` + `h.div.onMount(...)` | Imperative host-node interop (measuring, charts, 3rd-party widgets); never runs on SSR; recorded in `TestHost`. | [`LLMS.md#L857-L876`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L857-L876) |

### 2.3 Commands and Subscriptions

- **Commands** ([`packages/ui/src/Command.ts#L1-L317`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Command.ts#L1-L317), [`#L883-L904`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Command.ts#L883-L904)):
  - `Command.make(name, opts, body)` for pure framework-service Commands (`Scope`, `Renderer.Refs`, `Query.Cache`, plus host marker augmented on `Command.FrameworkServices`).
  - `Command.Service<Self>()(key, { args?, success?, error?, stream?, mode?, group?, invalidates?, optimistic?, writes? })` for service-backed Commands. Implementations attach via `static readonly layer = this.toLayer(...)` so callers only require the Command service, never its underlying dependencies.
  - **Concurrency modes** (scoped per instance + command name + `group` fields):
    - `"concurrent"` (default): all runs overlap.
    - `"switch"`: interrupts prior runs and waits for cleanup finalizers before starting the new run; cut runs deliver nothing.
    - `"queue"`: runs sequentially FIFO.
    - (No `"drop"` mode by design — guard in `update` using Model state like `submitting: true`.)
  - **Silent commands**: omit `success`, declare `success: Component.Noop`, return `Component.noop`, or pipe through `Command.asNoop` (logs `CommandEnded` with `silent: true`, dispatches no message).
  - **Typed errors**: `$.run` rejects `Unmatched` commands; handle errors inside the body with `Effect.match` or map at call site with `Command.match` / `Command.map`.
  - **Distributed trace continuity**: every Command run gets its own Effect span; `Command.map`/`Command.match` passes `Command.SpanContext` as a 2nd argument so multi-step user workflows can store it in the Model and chain spans via `Command.withParentSpan(span)` ([`LLMS.md#L341-L380`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L341-L380)).
- **Subscriptions** ([`packages/ui/src/Subscription.ts#L1-L160`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Subscription.ts#L1-L160)):
  - `subscriptions: ({ model, props, queries }) => [...]` returns keyed `Subscription.make(name, deps?, build)` Streams (`E = never`, `R` bubbles to component).
  - Diffed by key on mount, every `update`, and every props change: removed keys close their child `Scope` first before new keys start.
  - `@effect/ui/html` adds `HtmlSubscription.onDocument`, `onWindow`, `shortcuts`, `keySequences`, and `onAnimationFrame` ([`LLMS.md#L877-L917`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L877-L917)).

### 2.4 Effect `Layer` / `Service` Dependency Injection

- Requirements (`R`) accumulate automatically across Commands, Subscriptions, Queries, child components, Feature services, and shared-state reads (`Component.Shared<"Owner">`). Missing services produce a **compile-time error at `mount` / `hydrate` / `renderToHtml`** ([`Router.ts#L9-L11`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Router.ts#L9-L11)).
- **Component-level DI via `Component.provide`** ([`Component.ts#L4658-L4760`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Component.ts#L4658-L4760), [`LLMS.md#L1116-L1135`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L1116-L1135)):
  - Convention: each page/component exports `NotePageNoDeps` (unprovided, for unit tests) and `NotePage = NotePageNoDeps.pipe(Component.provide([...]))` (domain Layers provided). Entrypoints provide only platform Layers (`BrowserRouter.layer`, `FetchHttpClient.layer`, `DevTools.layer`).
  - Supports static Layers/arrays, props-dependent `(props) => Layer`, and dynamic Model/props-keyed `{ key: (props, model) => k, layer: (k) => Layer }` (pairs with Effect's `LayerMap.Service`).
  - **Scoping & Memoization** ([`packages/ui/src/internal/layerRun.ts#L166-L190`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/internal/layerRun.ts#L166-L190)): Static Layers are memoized once per `Kernel.Env` via `Layer.CurrentMemoMap.forkOrCreate(ctx)` and closed when the last mounted user unmounts. Pass `{ local: true }` for a fresh Layer per instance, `{ server: false }` to keep browser-only Layers off SSR, and `{ onFailure }` if a Layer can fail with typed `E`.

---

## 3. Built-in Typed Routing

### 3.1 Route Definitions, Params, Search Params & URL State

- **`Route.union`** ([`packages/ui/src/Route.ts#L1-L350`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Route.ts#L1-L350), [`ai-docs/src/10_ui/fixtures/routes.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/ai-docs/src/10_ui/fixtures/routes.ts)):
  - Produces a `Schema.TaggedUnion` with bidirectional `parse`, `resolve`, `print`, `printPath`, `subset`, `match`, per-route constructors (`AppRoute.Note({ params: { id } })`), and `.href(...)`.
  - Keep `AppRoute` in its own `routes.ts` module to avoid import cycles between `App.ts` and pages; wrap with `Router.navigable(AppRoute)` only in modules that issue navigation Commands (`push`, `replace`) so link-only pages don't bundle Router Commands ([`LLMS.md#L1070-L1076`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L1070-L1076)).
- **Params & Ranking**:
  - Supports literal segments, `:name` params, and optional trailing `*` catch-all (populates `params["*"]`).
  - Decodes/encodes via `Schema.toCodecStringTree`, so `params: { id: Schema.Number }` works directly.
  - Ranking: literal > `:param` > `*`, independent of declaration order. A failed path param decode falls through (allowing `/people/:id` number and `/people/:slug` string to coexist); a failed required search field falls back to the `"/*"` catch-all (`notFound: true`).
  - Trailing slashes are stripped (except root/base Home), matching is case-sensitive.
- **Lenient Search Params & `Router.patchSearch`**:
  - Optional fields (`Schema.optional(...)`) and fields with `Schema.withDecodingDefaultKey(...)` decode leniently: invalid/repeated values are dropped, reported in `resolve().invalid`, and normalized away (302 redirect on server, history replace on client). `print` omits fields equal to their default.
  - Pages that store filter/pagination state in the URL accept their route subset as props and call `Router.patchSearch(AppRoute, route, { q, page: undefined })` (rate-limits `window.history.replaceState` to once per 200ms while updating the Model immediately) ([`BrowserRouter.ts#L116-L124`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/BrowserRouter.ts#L116-L124), [`ai-docs/src/10_ui/35_url-state.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/ai-docs/src/10_ui/35_url-state.ts)).
- **BrowserRouter ergonomics** ([`BrowserRouter.ts#L1-L202`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/BrowserRouter.ts#L1-L202)):
  - Provides `Router.Services` (`Router`, `Push`, `Replace`, `PatchSearch`, `Back`, `Forward`, `Load`) via `BrowserRouter.layer` (History API) or `BrowserRouter.layerHash` (fragment routing for static hosting); `Router.memory` for tests; `Router.static` for SSR.
  - Intercepts `<a href>` clicks and GET `<form>` submissions whose URLs parse under `routes`, manages scroll restoration, polite live-region route announcements, focus management, and automatic `history.state` component Model+query snapshot restoration on Back/Forward (configurable per component via `restore: false | (model, props) => model`) ([`LLMS.md#L969-L1018`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L969-L1018)).

### 3.2 Nested / Pathless Layouts

Unlike TanStack Router's nested route tree (`_app.tsx` + `<Outlet />`), `Route.union` is intentionally **flat**. Nested and pathless layout shells are expressed with **`AppRoute.subset([...])`** and standard component composition ([`examples/auth/src/routes.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/examples/auth/src/routes.ts), [`examples/auth/src/LoggedIn.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/examples/auth/src/LoggedIn.ts)):
- Define subsets sharing the union's base path:
  ```ts
  export const LoggedOutRoute = AppRoute.subset(["Home", "Login", "NotFound"])
  export const LoggedInRoute = AppRoute.subset(["Dashboard", "Settings", "NotFound"])
  ```
- The root `App` holds the route in its Model (seeded via `Router.props(AppRoute)` and updated via `Router.subscription(AppRoute, model.route, ...)`) and renders layout components (`LoggedIn`, `LoggedOut`) that exhaustively `match` their subset.
- Key pages with `AppRoute.printPath(route)` so changing paths remounts fresh page state while search-only updates update props in place ([`ai-docs/src/10_ui/fixtures/App.ts#L66-L85`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/ai-docs/src/10_ui/fixtures/App.ts#L66-L85)).

### 3.3 Route Guards, Redirects & Navigation Blocking

1. **Static URL Redirects**: `Route.redirect("/old/:id", (params, search) => ...)` participates in route ranking and produces `301` in `HtmlServerHttp` (or `302` if invalid search params were also dropped) ([`Route.ts#L199-L233`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Route.ts#L199-L233), [`HtmlServerHttp.ts#L182-L192`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerHttp.ts#L182-L192)).
2. **Auth / Conditional Guards** ([`examples/auth/src/App.ts#L19-L47`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/examples/auth/src/App.ts#L19-L47), [`#L115-L133`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/examples/auth/src/App.ts#L115-L133)):
   - Root props Effect (`appProps`) reads `Router.currentRoute(AppRoute)` + `SessionStore` before mount.
   - A pure `guard(route, session) => AppModel` narrows `AppRoute` into `AppModel.LoggedOut({ route: LoggedOutRoute })` or `AppModel.LoggedIn({ route: LoggedInRoute, session })`, rewriting disallowed routes to `Login` / `Dashboard`.
   - Both `init` and `ChangedRoute` run `guard`; when `model.route._tag !== route._tag`, they issue `Router.replace(AppRoute, model.route).pipe(Command.asNoop)`.
   - **SSR implication**: Because Commands do **not** run on the server (`HtmlServer.ts#L7`), an `init` `Router.replace` will not send an HTTP 302 by itself. For SSR auth redirects, inspect `rendered.model` (or check the session before calling `renderToHtml`) in the server HTTP handler and return `HttpServerResponse.redirect(...)`.
3. **Dirty-Form Navigation Guard**: `Router.blocked(key)` Subscription causes `Push`/`Replace`/`Back`/`Forward`/`Load` to return `"blocked"`, reverts browser history traversal, and wires `beforeunload` (unless `warnOnUnload: false`), while still allowing same-page `PatchSearch` ([`Router.ts#L630-L682`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Router.ts#L630-L682)).

### 3.4 Preloading (Client Intent vs. SSR)

- **Client Prefetch**: `Router.prefetch(AppRoute, { Person: ({ params }) => [Router.page(PersonPage, { id: params.id })] })` Subscription walks each target page's `init` and initial `view` on hover/focus (50ms delay), touch (immediate), and navigation push/replace (30s dedup window), prefetching declared queries into the `Query.Cache` before mount. Does **not** run on SSR ([`Router.ts#L1063-L1158`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Router.ts#L1063-L1158)).
- **SSR Data Preloading**: Built into `HtmlServer.renderToHtml` — no separate route `loader` abstraction is required. Mounting the component tree on the server builds component Layers and executes all active `queries` once per key up to the `budget` deadline (default `"500 millis"`), automatically dehydrating results into `state["~query"]` ([`HtmlServer.ts#L5-L18`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServer.ts#L5-L18)).
- **Lazy-page SSR hydration caveat**: The server awaits `Component.lazy` modules and renders the page, **but** the client does not preload lazy chunks before hydrating, so it briefly replaces server HTML with `fallback` until the chunk loads ([`LLMS.md#L1195-L1199`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L1195-L1199)).

---

## 4. Built-in Query Cache & Shared State

### 4.1 Query Types, Keys, and Caching Semantics

Defined in [`packages/ui/src/Query.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts):

1. **`Query.Service`** (`#L357-L522`): Standard keyed request/response query. Requires `success` Schema and explicit `staleTime` (`0` to `"Infinity"`). Optional `args` (Schema or fields record), `error` (default `Schema.Never`), `idleTimeToLive` (default 5 minutes), `refetchInterval` (duration or callback; bare numbers `< 1000` rejected), `tags`, `persist` (pairs with `QueryPersistence.layerKvs`), and `reactivityKeys`.
2. **`Query.InfiniteService`** (`#L820-L1160`): Cursor/page-based infinite lists with `more: Loading | ...` state and `$.loadMore` / reset operations.
3. **`Query.StreamService`** (`#L1192-L1421`): Keyed push/realtime stream query (ideal for SSE/WebSocket live queries). Every watcher for the same `(Query, args)` shares **one** open Effect `Stream`; each emission replaces the entry value. Fresh while stream is open; closes `idleTimeToLive` after the last watcher leaves. On SSR, captures the **first** element and closes the stream; the client opens the live stream after hydration's fetch-free window closes.

**Keying & Lifecycle Rules**:
- Cache key is `(queryName, canonicalJson(encodedArgs))`. Top-level `undefined` properties on an `args` struct are stripped before encoding (`{ id, page: undefined }` === `{ id }`), whereas `{ id }` !== `{ id, page: 1 }` ([`Query.ts#L397-L428`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts#L397-L428)).
- Concurrent callers share a single in-flight fetch. The cache **never retries** failures — place `Effect.retry` inside the `toLayer` fetcher ([`Query.ts#L386-L388`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts#L386-L388)).
- Refetches on host `Query.Visibility` / `Query.Connectivity` edges, first watcher of stale entry, `refetchInterval`, or invalidation.
- **Component binding** (`queries: { note: { query: GetNote, args: ({ props }) => ({ id: props.id }), debounce?, dropPrevious?, onChange? }, authors: { queryMany: GetUser, args: ... } }`): Runtime watches entries and stores `AsyncResult` alongside Model (`h.queries` / `$.queries`). When args change, keeps the previous `Success` with `waiting: true` (including during `debounce`) unless `dropPrevious: true`, and interrupts the old fetch if unshared ([`LLMS.md#L541-L588`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L541-L588)).

### 4.2 Invalidation, Optimistic Updates, and Direct Writes

- **Invalidation** ([`Query.ts#L1423-L1470`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts#L1423-L1470), [`Command.ts#L883-L903`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Command.ts#L883-L903)):
  - Targets: whole `Query` class, single `GetNote.entry(args)`, or `Query.Tag("notes")`.
  - Declared on `Command.Service` via `invalidates: (args) => [NotesTag]`, triggered imperatively via `GetNote.invalidate(args?)`, or driven by Effect's `Reactivity` service via `reactivityKeys` (choose either `reactivityKeys` or Command `invalidates` per query).
  - Refetches caused by a Command's `invalidates` inherit the Command run's Effect trace span ([`LLMS.md#L375-L380`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L375-L380)).
- **Declarative Optimistic Updates (`optimistic`)** ([`Query.ts#L302-L317`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts#L302-L317), [`#L1472-L1516`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts#L1472-L1516)):
  - Declared on `Command.Service` via `optimistic: (args) => [GetNote.patch(args, fn), ListNotes.patchAll((list, listArgs) => ...)]`.
  - While the Command is queued or running: fetches on patched entries are suppressed, and watchers see the patched value.
  - On success: patch implies invalidation and stays held until the refetched entry settles (or `writes` updates it).
  - On failure, interruption, or defect: patch rolls back immediately and automatically.
  - Purely unit-testable without a cache via `Query.applyPatches`.
  - **StreamService + Optimistic caveat**: When a command with an optimistic patch succeeds against a `StreamService`, the stream reopens and its first element drops the held patch even if it predates the write; record written versions and filter stale stream elements + write idempotent patches ([`Query.ts#L1319-L1329`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts#L1319-L1329)).
- **Direct Cache Writes (`writes`)**: Declared on `Command.Service` via `writes: (success, args) => [GetNote.set(args, success)]` to write server responses directly into cache entries.

### 4.3 SSR Dehydration & Hydration

- `cache.dehydrate()` encodes settled entries (both `Success` and typed `Failure`) into `state["~query"]`, omitting any query whose `args`, `success`, or `error` Schema contains `Schema.Redacted` ([`Query.ts#L16-L19`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts#L16-L19)).
- On client hydration, `HtmlHydrate` opens a **fetch-free window** until `root.adopted` completes or the first navigation occurs: `watch`, `get`, and `prefetch` over hydrated entries do not refetch even when `staleTime: 0`, and `StreamService` entries wait for the window to close before opening live streams ([`HtmlHydrate.ts#L850-L853`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlHydrate.ts#L850-L853), [`Query.ts#L3112-L3128`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts#L3112-L3128)).
- For static/prerendered HTML (`static: true` / `~static`), the fetch-free window is disabled and hydrated entries are immediately marked stale so they refetch once (unless `staleTime: "Infinity"`) ([`HtmlServer.ts#L168-L176`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServer.ts#L168-L176), [`Query.ts#L6765-L6767`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Query.ts#L6765-L6767)).

### 4.4 Shared State (Non-Query)

Two built-in patterns complement `Query` ([`LLMS.md#L683-L770`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/LLMS.md#L683-L770)):
1. **Component-tree shared state (`shares` / `reads`)**: A headless owner component declares `shares: ({ model, props, reads }) => value` (optionally with `receives` messages and `collects` reports). Descendants list `reads: { provider: Owner }` (or `{ owner: "self", optional: true }`) and can `$.send(Owner, msg)`. Missing required owners are compile-time errors (`Component.Shared<"Owner">` in `R`), and all transitions are logged and history-restorable.
2. **Effect Atom bridge (`UiAtom`)**: `UiAtom.share(atom, { name, schema })` and `UiAtom.family(atomFamily, { name })` expose external Effect `Atom`s to `reads`, with silent `.set()`/`.refresh()` Commands backed by `AtomRegistry`.

---

## 5. SSR (`@effect/ui/html`), Client Hydration, and Per-Request Isolation

### 5.1 Server & Hydration APIs

| API | Module | Role |
| --- | --- | --- |
| `HtmlServer.renderToHtml(App, props, { budget?, key?, static?, includeProps? })` | `@effect/ui/html` | Renders component tree to `{ html, state, model, failures, head, htmlAttributes, bodyAttributes }`. Default `budget: "500 millis"`. |
| `HtmlServer.serializeState(state)` | `@effect/ui/html` | JSON-stringifies `state` escaping `<`, `\u2028`, `\u2029` for safe embedding in `<script type="application/json">`. |
| `HtmlServer.document(template, rendered)` | `@effect/ui/html` | Injects attributes, head tags, `<!--app-html-->`, and `<script id="state">` into an `index.html` template. |
| `layerHttp(App, { routes, base?, document, budget?, static?, status? })` | `@effect/ui/html/HtmlServerHttp` | `HttpRouter` Layer for apps whose services are server-wide (no per-request auth/context). Handles 404/301/302 automatically. |
| `HtmlHydrate.hydrate(App, props, container, state, opts?)` | `@effect/ui/html` | Layer that adopts server DOM + state + `~query` in the browser. |
| `HtmlHydrate.hydrateEffect(...)` | `@effect/ui/html` | Scoped Effect returning `Root` with `root.adopted` (completes once all async Layers/decoders finish adopting). |
| `HtmlHydrate.decodeProps(App, state)` | `@effect/ui/html` | Decodes `state["~props"]` serialized via `includeProps: true` (fails with `Schema.SchemaError`, leaving server HTML intact). |

**Hydration details** ([`HtmlHydrate.ts#L810-L853`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlHydrate.ts#L810-L853), [`BrowserHost.ts#L99-L107`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/BrowserHost.ts#L99-L107)):
- Adopts matching DOM nodes in place; mismatches rebuild only from the divergence point onward.
- Replays `init` solely to recover Commands (dropping `init` events); `onMount` fires on adoption.
- Preserves pre-hydration user input in `<input>`/`<textarea>`/`<select>` and dispatches synthetic `input`/`change` events on adoption. Pre-hydration button clicks/form submits are **not** replayed automatically (an optional inline capture script can replay them after `root.adopted`, see [`ai-docs/src/10_ui/45_hydration.ts#L42-L58`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/ai-docs/src/10_ui/45_hydration.ts#L42-L58)).
- Browser-only Layers marked `Component.provide(C, layer, { server: false })` render their `fallback` on SSR and mount fresh on the client.
- Any component state or query containing `Schema.Redacted` is omitted from serialized `state`. Otherwise, **all settled queries (including typed Failures) and non-redacted Models are serialized publicly into `state`**.

### 5.2 Per-Request Isolation Guarantees & Footguns

Verified directly in [`packages/ui/src/internal/runtime.ts#L978-L1053`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/internal/runtime.ts#L978-L1053), [`#L331-L355`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/internal/runtime.ts#L331-L355), and [`packages/ui/src/internal/layerRun.ts#L172-L188`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/internal/layerRun.ts#L172-L188):

- **Guaranteed isolated per `HtmlServer.renderToHtml` call**:
  1. Wraps each render in `Effect.acquireUseRelease(Scope.make("sequential"), ..., Scope.close)`.
  2. Allocates a fresh `Query.Cache` (`makeCell(..., settleOnce: true)`) per render and disposes it when the Scope closes — zero cross-request cache leakage.
  3. Forks/creates a per-root `Layer.MemoMap` via `WeakMap<Kernel.Env, Layer.MemoMap>` (`Layer.CurrentMemoMap.forkOrCreate(ctx)`), so `Component.provide` Layers are scoped to the request and torn down at response completion.
- **Two Critical Isolation Footguns to Avoid**:
  1. **`HtmlServerHttp.layerHttp` shares services across ALL requests** ([`HtmlServerHttp.ts#L62-L67`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerHttp.ts#L62-L67), [`#L163-L165`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerHttp.ts#L163-L165)): It captures `Effect.context()` once when the router Layer is built. For authenticated SSR (forwarding request `Cookie` / `Authorization` headers, per-request `HttpClient`, current `Session`, or per-request trace IDs), **do not use `layerHttp`** — build a custom `HttpRouter` route that provides request-scoped services directly to `HtmlServer.renderToHtml(...)` per request.
  2. **`Route.Union.setBase` mutates union state** ([`Route.ts#L311-L314`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/Route.ts#L311-L314), [`HtmlServerHttp.ts#L160-L162`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui/src/html/HtmlServerHttp.ts#L160-L162)): Set base once at startup, never per-request on a shared `AppRoute` union.

### 5.3 Baseline Comparison with `tanstack-open-api`

| Concern | `tanstack-open-api` (`src/router.tsx`, `src/app/runtime.ts`) | `effect-ui-open-api` (`@effect/ui`) |
| --- | --- | --- |
| **Per-request isolation** | `getRouter(options?)` constructs fresh `QueryClient` + `createAppRuntime` (`ManagedRuntime.make`) per request. | `HtmlServer.renderToHtml` constructs fresh `Scope` + `Query.Cache` + `Layer.MemoMap` per call; **must** use custom `HttpRouter` handler (not `layerHttp`) to inject per-request `HttpClient`/auth headers. |
| **Route & layout model** | File-based route tree (`src/routes/_app.tsx` pathless guard + `<Outlet />`, `routeTree.gen.ts`). | Flat `Route.union` (`routes.ts`) + `AppRoute.subset(...)` section components + pure `guard(route, session)` (no codegen route tree!). |
| **Server/Client data sync** | `setupRouterSsrQueryIntegration` dehydrates/hydrates TanStack `QueryClient`. | Built-in `state["~query"]` dehydration + fetch-free hydration window via `HtmlHydrate.hydrateEffect`. |
| **Realtime SSE + Optimistic** | Custom `useLiveQuery` + mutation-count buffer (`["tasks", "mutation"]`) + `queueMicrotask` flush. | Native `Query.StreamService` + declarative `Command.Service` `optimistic: () => [Query.patch(...)]` (note version-gating pattern for stream reopen). |
| **DI & Testability** | `createAppRuntime(deps?)` + `renderAppRoutes` + MSW. | Component-level `R` checked at compile time, `Component.provide` + `*NoDeps`, pure `Story` / `Scene` / `Play` / `Ssr` harnesses (`TestHost`). |

---

## 6. `@effect/ui-devtools` Capabilities

Primary sources: [`packages/ui-devtools/README.md`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/README.md), [`DevTools.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/src/DevTools.ts), [`DevToolsHeadless.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/src/DevToolsHeadless.ts), [`node/DevToolsServer.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/src/node/DevToolsServer.ts), [`node/DevToolsVite.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/src/node/DevToolsVite.ts), [`internal/mcp.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/src/internal/mcp.ts), [`internal/tools.ts`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/src/internal/tools.ts).

### 6.1 In-Page Inspector Overlay & Time Travel (`DevTools.layer`)

- **Isolation**: Mounted inside a dedicated `<iframe>` with `MessageLog.noop` — app CSS cannot affect it, key/click input never leaks to app document/window listeners, and it never logs its own updates. Follows `prefers-color-scheme`; persists open state, size, and corner in `localStorage`.
- **Inspection features**:
  - **Timeline** (newest first, 1,000 entries default) with kind/instance/field filtering (`fields: ["commandId"]`) and causal chain rails (`#n` links from trigger -> message -> Command start/end).
  - **Instance tree** + **Show active instances** (surfaces failed/interrupted/running Commands first) + name/component search.
  - **Model diff** (`~`, struck-out previous value, `CHANGED` badge), message/Command/event payloads, raw Wire frames, and instance lifecycle (Layer builds, Subscriptions, Mounts, Commands).
  - **Pick** element inspector (backed by `BrowserHost.instanceAt` / `instancesAt`, adding zero attributes to app DOM).
  - **Noise control**: Static `exclude` rules (by `_tag`, `{ tag, component }`, `{ component }`, or `{ path }`) plus runtime **Stop recording** rules (persist across tab reloads, propagate to MCP server, keep Model diffs & Time Travel accurate). `Schema.Redacted` values stay redacted in Wire frames.
- **Time Travel**:
  - Clicking **Time travel** (or agent calling `show_entry`) hides the live root container (the live app keeps running unseen) and paints an `inert` copy beside it from each instance's Model, props, and query results at `#n`, with a scrubber slider.
  - Runs **no** Commands, Subscriptions, Queries, or Layer builds (feature slots requiring provided Layers show their fallback). Converts modal dialogs / auto popovers into manual popovers so the overlay remains usable. **Resume** removes the copy and restores live view.

### 6.2 Vite Dev Plugin & HMR (`DevToolsVite.plugin`)

- Runs **only in `vite dev`** (`@effect/ui-devtools/node`, requires `@effect/platform-node`):
  - Starts `DevToolsServer` on `http://127.0.0.1:4774`.
  - Auto-mounts the DevTools overlay (`overlay: true` default — no entry-file wiring needed in dev).
  - Enables **HMR state preservation** (`hot: true` default): updates edited components in place and preserves compatible component Models and query results across Vite reloads.
  - Optional `/__workbench/` page (`workbench: { cases, setup? }`) to preview component `Case` definitions interactively.

### 6.3 MCP Server & Experimental WebMCP

- **Node MCP Server** (`DevToolsServer.layer` / `effect-ui-devtools` CLI / `DevToolsVite.plugin`):
  - Serves Streamable HTTP MCP at `http://127.0.0.1:4774/mcp` (protocols `2025-11-25`, `2025-06-18`, `2025-03-26`), browser viewer at `/`, and WebSocket routes `/log`, `/control`, `/watch`.
  - Security: loopback-only (`127.0.0.1`), `/mcp` rejects any request carrying an `Origin` header, WS routes restrict to loopback origins, no auth token.
  - Server-side SSR processes can stream render sessions via `MessageLog.socket("ws://127.0.0.1:4774/log", { host: "server" })`.
  - **Exact 16 MCP Tools** (verified in [`internal/tools.ts#L103-L330`](https://github.com/Effect-TS/ui/blob/6679263b0b1ee6560c71656d39a2ae559b06a27c/packages/ui-devtools/src/internal/tools.ts#L103-L330)):
    - *Read (12)*: `list_sessions`, `list_instances`, `list_entries`, `count_entries`, `get_entry`, `get_chain`, `get_state`, `diff_state`, `get_message_schema`, `find_instances`, `get_picked`, `wait`
    - *Control (3)*: `show_entry` (remote time travel), `resume`, `set_recording`
    - *Write (1, opt-in via `dispatch: true` / `--dispatch`)*: `dispatch` (sends 1–100 Schema-validated messages to an instance, running real `update` + Commands).
- **Experimental WebMCP**: When `document.modelContext` is exposed by the browser, `DevTools.layer()` automatically registers the 15 read/control tools directly in-page as `effect_ui_*` (`debugging: true`), plus `effect_ui_dispatch` when `webMcp: { dispatch: true }` (or `webMcp: false` to disable) — zero Node server needed.

### 6.4 Terminal / Headless DevTools (`DevToolsHeadless`) & Programmatic `Inspector`

- `@effect/ui-devtools/DevToolsHeadless` provides `DevToolsHeadless.layer()` (global `WebSocket`) and `DevToolsHeadless.layerWebSocket()` (accepts `Socket.WebSocketConstructor` for JSC/QuickJS).
- Streams Wire frames to `effect-ui-devtools` (`http://127.0.0.1:4774/log`, default `host: "terminal"`), buffers last 1,000 entries for late-start replay, reconnects with backoff, and truncates oversized frames (`{ "~truncated": bytes }` via `maxEntryBytes`). Read-only in the browser viewer and MCP (no time-travel / no `dispatch`).
- `Inspector.make()` from `@effect/ui-devtools` provides the UI-free causal-chain and session query engine for custom tooling via `MessageLog.makeEncoded` / `MessageLog.fanout`.
