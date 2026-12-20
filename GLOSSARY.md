# Effect UI OpenAPI Starter

A reusable full-stack, zero-React frontend starter built on Feature-Sliced Design, Effect v4, Effect UI, OpenAPI contracts, and Tailwind v4, paired 1:1 with `hono-open-api`.

## Language

### Architecture & Composition

**FSD Layer**:
One of the four top-level horizontal architectural tiers in the Feature-Sliced Design hierarchy (`app`, `routes`, `features`, `shared`), ordered strictly by responsibility and downward-only import rules.
_Avoid_: Layer (reserved for Effect's dependency-injection primitive), tier, bucket, package

**Feature Slice**:
A self-contained vertical capability (`auth`, `tasks`, `files`, `showcase`) inside the `features` FSD Layer that owns the user-facing workflows, API operations, domain rules, and UI state for one domain area.
_Avoid_: Feature module, domain module, plugin, service

**Segment**:
A technical grouping inside a `Feature Slice` (`api`, `model`, `ui`) or inside the `shared` FSD Layer (`routing`, `ui`, `api`, `auth`, `config`, `observability`, `lib`) that organizes code by technical role rather than domain concept.
_Avoid_: Subfolder, category, layer

**Composition Root**:
The single side-effect-free assembly boundary where platform and cross-cutting Effect Layers are wired once per browser boot, per SSR request, or per test run without global singletons.
_Avoid_: Bootstrap, global singleton, container, managed runtime

**Shared Owner**:
A root-mounted ancestor component defined in `shared` that exposes cross-cutting application state (such as active session identity, theme, or global notifications) to descendant `Feature Slice`s without violating slice isolation.
_Avoid_: Global store, React context, singleton state, event bus

**Named Slot**:
A typed placeholder on a `shared` layout component populated from `routes` so feature-owned chrome (such as a user menu or page body) renders inside shared layouts without upward imports from `shared` to `features`.
_Avoid_: Render prop, upward component import, global portal

### Domain & Workflows

**Resource Scope**:
The visibility and action boundary (`own` vs `all`, governed by resource ownership versus `:any` role permissions) applied to user-owned domain entities (`tasks` and `files`).
_Avoid_: Access level, visibility mode, ownership tier

**Live Query**:
A server-backed read model initially loaded over HTTP and kept synchronized through a server-sent event (`SSE`) stream of validated `init` and `update` snapshots rather than polling.
_Avoid_: Polling query, websocket channel, raw event stream

**Presigned Upload**:
A three-step file transfer workflow in which the API issues a temporary signed storage URL for a pending file record, the client uploads raw bytes directly to object storage without API credentials, and the API verifies the stored object before promoting it to ready.
_Avoid_: Two-step upload, chunked upload, direct S3 upload

**Contract Dump**:
A port-free OpenAPI specification export produced by `hono-open-api`'s `openapi:dump` command and consumed by `pnpm sync:openapi:dump` (`scripts/sync-openapi-dump.sh`) to atomically update `./openapi.json` and regenerate the typed Effect `HttpClient` without starting a live backend server.
_Avoid_: Live schema scrape, manual spec copy, mock OpenAPI spec

### Design System & UI

**Design Token**:
A semantic visual variable representing a visual role (surface level, emphasis, status, typography scale, radius, or elevation) referenced by UI components instead of literal colors, fonts, or shadows.
_Avoid_: Hardcoded hex, magic value, arbitrary color utility

**Theme Preset**:
A self-contained bundle of `Design Token` values (palette, typography, corner radius, and elevation style) that restyles the entire application at runtime without modifying component markup.
_Avoid_: Skin, component theme prop, stylesheet fork

**Field Primitive**:
A reusable form control pairing schema-driven validation state with post-interaction accessibility semantics (invalid state, error linking, and focus management) across feature forms.
_Avoid_: RHF controller, raw input wrapper, form field hook

### Observability & Verification

**Defect**:
An unexpected runtime failure (uncaught exception, `5xx` server or storage outage, network failure, schema decode mismatch, or UI component crash—whether raised as a typed failure or an untyped runtime crash) reported to error tracking, as distinct from an expected `4xx` domain error recorded only as a redacted breadcrumb.
_Avoid_: Generic error, expected failure, validation error, `Cause.Die`-only

**Test Harness**:
A boundary-only verification environment that composes real application modules with deterministic in-memory fakes at external transport and platform boundaries, replacing internal module mocking.
_Avoid_: Mock suite, MSW setup, test stubs

**Workbench Case**:
A named, declarative component state fixture shared between automated integration tests and the interactive isolated component preview workbench.
_Avoid_: Storybook story, mock fixture, preview stub

**Coding Standards**:
The repository's human-judgement review checklist (`CODING_STANDARDS.md`) capturing stateful TEA and Effect UI correctness rules—such as route/param identity transitions, deferred-mutation undo stores, modal and keyboard stacking, listbox pointer focus, and Effect stream or command cancellation—that automated linters cannot enforce.
_Avoid_: Style guide, linter rules, formatting rules

**Verification Harness**:
The Bash 3.2-safe executable runtime verification script (`.agents/skills/verify-effect-ui-open-api/verify.sh`) exposing `launch`, `doctor`, `drive <feature>`, and `cleanup` across Stage A (`vite dev` + `@effect/ui-devtools` MCP) and Stage B (`node dist/server/index.js`), enforcing busy-port refusal, detached PID-group teardown, strictly read-only health probes, private cookie-jar isolation, timestamped evidence bundles, and zero `@effect/ui-devtools` bytes in production artifacts.
_Avoid_: Smoke script, ad-hoc curl checklist, manual verification commands
