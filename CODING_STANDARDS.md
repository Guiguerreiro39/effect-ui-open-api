# Coding Standards

Human-judgement review checklist for `effect-ui-open-api` used during `code-review` and `/interrogate`.

Automated static checks (Biome 2.6+ with `--error-on-warnings`, GritQL plugins, TypeScript `strict` + `exactOptionalPropertyTypes`, and FSD downward-only import rules across the `app`, `routes`, `features`, and `shared` **FSD Layer**s) enforce formatting, imports, zero-React boundaries, and token rules. This document captures stateful **TEA** (`@effect/ui` `Model` / `Msg` / `update` / `Cmd` / `Sub`) and browser-interaction correctness rules that linters cannot verify statically.

---

## 1. Route & Param Identity Transitions

When navigation changes route parameters, query filters, or active entity identity without unmounting the mounted view or `Feature Slice`:

- **Reset entity-scoped model state on identity change**: Draft form inputs, inline edit buffers, expanded accordions, pagination cursors, and active selection IDs must reset or re-key explicitly in `update` when the route identity or `Resource Scope` (`own` vs `all`) changes. Never let state from entity A leak into entity B.
- **Guard against stale async completions**: Tag in-flight commands or requests with the originating identity or monotonic request token (or cancel prior fibers via scoped subscriptions) so a slow response from the previous route or `Resource Scope` cannot overwrite the newly selected view.
- **Keep redirect targets safe and explicit**: Post-login or guard redirects must preserve safe relative paths and never loop back to `/login`.

## 2. Deferred-Mutation Undo Stores

When optimistic mutations or destructive actions support an undo grace period or queued commit:

- **Own the lifecycle inside TEA state**: Model pending optimistic entries, undo timers, and rollback snapshots explicitly in the `Model` / `Msg` transition table rather than mutating detached module variables outside `update`.
- **Flush or cancel deterministically on teardown**: Route transitions, `Resource Scope` switches, sign-out (`401` / session invalidation), and unmount must explicitly resolve (commit or roll back) pending deferred mutations so timers never fire against a stale user session or disposed view.
- **Prevent double-commit and lost rollbacks**: Clicking undo after the commit has already started—or triggering a second mutation on the same record while an undo window is open—must be handled idempotently without duplicating writes or resurrecting deleted rows.
- **Keep messages wire-serializable**: All TEA `Msg` payloads (including optimistic/undo transitions) must remain plain JSON-serializable values so `Story.fromLog` replay stays deterministic.

## 3. Modal & Keyboard Stacking

When attaching global or scoped keyboard listeners (`keydown` / `HtmlSubscription.shortcuts`) alongside overlays (`Dialog`, `AlertDialog`, `Drawer`, `Sheet`, `Popover`, `Command`, `Toast`):

- **Never hijack editable controls**: Global shortcuts must ignore events originating inside editable targets (`<input>`, `<textarea>`, `<select>`, `[contenteditable]` nodes and their descendants) unless the shortcut is explicitly scoped to that control (e.g., `Escape` or `Cmd/Ctrl+Enter`).
- **Respect modal stacking and topmost ownership**: Global hotkeys must pause while a modal dialog is open (`aria-modal="true"`), and nested modal interactions (`Escape`, focus traps, confirmation hotkeys) must act only on the **topmost** open modal dialog—never dismissing an outer modal behind an inner confirmation dialog.
- **Distinguish non-modal notifications from modals**: `@effect/ui-kit/Toast` renders `role="dialog"` / `role="alertdialog"` with `aria-modal="false"`. Modal checks must ignore `aria-modal="false"` regions so active toasts do not freeze keyboard shortcuts or trick topmost-modal detection.
- **Restore focus on close**: Closing a modal or popover must return keyboard focus to the triggering element (or a deterministic fallback if the trigger was removed by a delete action).

## 4. Listbox & Menu Pointer Focus

For custom listboxes, comboboxes, command palettes, select menus, and dropdown menus:

- **Coordinate pointer hover with roving keyboard focus**: Hovering an option with a pointer and pressing `ArrowUp`/`ArrowDown`/`Enter` immediately afterward must act on the visually highlighted option without jumping back to a stale keyboard index.
- **Avoid premature blur on `pointerdown`**: Clicking an option inside a popup attached to an input (such as a combobox or command palette) must not lose selection or close the popup before the option activation runs.
- **Keep ARIA and DOM focus synchronized**: Active items must accurately reflect `aria-selected` / `aria-activedescendant` (or roving `tabIndex`), skip disabled items during keyboard traversal, and support `Home`/`End`/`Escape` cleanly.

## 5. Effect Stream & Command Cancellation

For `Live Query` `SSE` streams, `Presigned Upload` XHR/fetch pipelines, and long-running Effect commands:

- **Interrupt superseded fibers and streams**: Re-subscribing on `Resource Scope` changes, filter changes, reconnects, or logout must interrupt the prior `Effect.Stream` / `Subscription` so duplicate `SSE` connections never coexist or interleave `init`/`update` snapshots out of order.
- **Never swallow `Cause` or silently drop `Defect`s**: Distinguish expected `4xx` domain errors (redacted breadcrumb + inline UI state) from unexpected `5xx`, transport, or schema decode `Defect`s (reported to error tracking). Never replace typed failures with silent empty fallbacks that mask broken contracts.
- **Bound retries and respect abort/interruption**: Reconnection loops and uploads must honor Effect interruption and abort signals (`AbortController` / XHR `abort()`) so cancelled work releases browser sockets and file handles immediately.
- **Keep pure `Test Harness` seams deterministic**: Every asynchronous command or stream boundary must be injectable through an Effect `Layer` at the **Composition Root** (no module mocking or global transport monkey-patching) so `TestHost`, `HtmlPlay`, `Story`, and `EFFECT_UI_TEST_FLUSH` (`first`/`last`) fuzz runs verify cancellation and ordering deterministically.
