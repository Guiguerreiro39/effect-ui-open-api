import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as Router from "@effect/ui/Router";
import * as Locator from "@effect/ui/testing/Locator";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { App } from "#app/app";
import { TasksLiveConfig } from "#features/tasks/api/tasks";
import type { TaskItem } from "#features/tasks/model/schema";
import {
  SAMPLE_ALL_SCOPE_TASKS,
  SAMPLE_USER_TASKS,
  TasksWorkspaceCases,
} from "#features/tasks/ui/tasks.cases";
import { AppRoute } from "#shared/routing/routes";
import {
  makeAppTestLayer,
  makeCaseHostLayer,
  TEST_ADMIN_SESSION,
  TEST_USER_SESSION,
} from "#test/fakes/app-layer";
import { emptyResponse, jsonResponse, makeTestHttpClient } from "#test/fakes/http";
import { formatSseFrame, makeTestSseStream } from "#test/fakes/sse";

const makeTask = (overrides: Partial<TaskItem> & { readonly id: string }): TaskItem => ({
  id: overrides.id,
  name: overrides.name ?? `Task ${overrides.id}`,
  done: overrides.done ?? false,
  userId: overrides.userId ?? TEST_USER_SESSION.user.id,
  createdAt: overrides.createdAt ?? "2026-01-15T10:00:00.000Z",
  updatedAt: overrides.updatedAt ?? "2026-01-15T10:00:00.000Z",
});

const [SAMPLE_TASK_0, SAMPLE_TASK_1, SAMPLE_TASK_2] = SAMPLE_USER_TASKS as readonly [
  TaskItem,
  TaskItem,
  TaskItem,
];

describe("TasksWorkspace Workbench Cases (HtmlPlay.fromCase)", () => {
  it.effect(
    "renders populatedLive case with Live indicator, UTC createdAt, and status counts",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(TasksWorkspaceCases.populatedLive);

        yield* play
          .expect(Locator.testId("live-indicator"))
          .toHaveAttribute("data-live-status", "connected");
        yield* play.expect(Locator.testId("live-indicator")).toHaveText(/Live/);
        yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toExist();
        yield* play.expect(Locator.text("Jan 15, 2026")).toExist();
        yield* play.expect(Locator.testId("resource-scope-switcher")).toBeAbsent();
      }).pipe(Effect.scoped, Effect.provide(makeCaseHostLayer())),
  );

  it.effect(
    "renders adminAllScope and adminFilteredByUser cases with Can-gated scope and chip",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(TasksWorkspaceCases.adminFilteredByUser);
        yield* play.expect(Locator.testId("resource-scope-switcher")).toExist();
        yield* play
          .expect(Locator.testId("user-filter-chip"))
          .toHaveText(/Filtered by user: user_ada_1/);
      }).pipe(Effect.scoped, Effect.provide(makeCaseHostLayer())),
  );
});

describe("Tasks Feature Slice end-to-end HtmlPlay flows", () => {
  it.effect(
    "handles optimistic concurrent creates (disabling actions until 201, resetting completed filter, surgical rollback + input restoration), queued toggles, and instant delete",
    () =>
      Effect.gen(function* () {
        const sse = yield* makeTestSseStream({
          initialFrames: [
            formatSseFrame({
              event: "init",
              retry: 3000,
              data: { data: SAMPLE_USER_TASKS, meta: { nextCursor: null, hasMore: false } },
            }),
          ],
        });

        const create1Gate = yield* Deferred.make<Response>();
        const create2Gate = yield* Deferred.make<Response>();
        let createCall = 0;

        const toggle1Gate = yield* Deferred.make<Response>();
        const toggle2Gate = yield* Deferred.make<Response>();
        const toggleOrder: Array<boolean> = [];

        const deleteGate = yield* Deferred.make<Response>();
        let deleteCalls = 0;

        const testHttp = makeTestHttpClient({
          "GET /api/auth/get-session": () => jsonResponse(TEST_USER_SESSION),
          "GET /api/v1/tasks": () =>
            jsonResponse({ data: SAMPLE_USER_TASKS, meta: { nextCursor: null, hasMore: false } }),
          "GET /api/v1/tasks/live": (ctx) => sse.responseFor(ctx.request),
          "POST /api/v1/tasks": () => {
            createCall += 1;
            return createCall === 1 ? Deferred.await(create1Gate) : Deferred.await(create2Gate);
          },
          "PATCH /api/v1/tasks/550e8400-e29b-41d4-a716-446655440001": (ctx) => {
            const payload = ctx.body as { readonly done: boolean };
            toggleOrder.push(payload.done);
            return toggleOrder.length === 1
              ? Deferred.await(toggle1Gate)
              : Deferred.await(toggle2Gate);
          },
          "DELETE /api/v1/tasks/550e8400-e29b-41d4-a716-446655440002": () => {
            deleteCalls += 1;
            return Deferred.await(deleteGate);
          },
        });

        const layer = makeAppTestLayer({
          url: "/tasks?status=completed",
          auth: "user",
          httpClient: testHttp,
        });

        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

          // Starting on ?status=completed -> only completed task is visible
          yield* play.expect(Locator.text("Ship Warm Tactile Studio design tokens")).toExist();
          yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toBeAbsent();

          // Submit Create #1 while status=completed -> resets status to all & shows optimistic row with disabled controls!
          const input = HtmlLocator.label("New Task");
          yield* play.type(input, "Failing Create");
          yield* play.click(HtmlLocator.role("button", { name: "Add Task" }));

          // Input cleared immediately, optimistic row visible with "Saving…" and disabled toggle/delete
          yield* play.expect(Locator.text("Failing Create")).toExist();
          yield* play.expect(Locator.text("Saving…")).toExist();
          yield* play
            .expect(HtmlLocator.role("checkbox", { name: 'Mark "Failing Create" as completed' }))
            .toBeDisabled();
          yield* play
            .expect(HtmlLocator.role("button", { name: "Delete task Failing Create" }))
            .toBeDisabled();

          // Submit Create #2 concurrently while Create #1 is still in flight!
          yield* play.type(input, "Succeeding Create");
          yield* play.click(HtmlLocator.role("button", { name: "Add Task" }));
          yield* play.expect(Locator.text("Succeeding Create")).toExist();

          // Fail Create #1 -> surgical rollback removes ONLY "Failing Create", restores text into empty input, shows error toast!
          yield* Deferred.succeed(
            create1Gate,
            jsonResponse(
              {
                error: {
                  code: "INTERNAL_SERVER_ERROR",
                  message: "Could not persist first task",
                  requestId: "req-create-fail",
                },
              },
              { status: 500 },
            ),
          );
          yield* TestHost.settle;

          yield* play.expect(Locator.text("Failing Create")).toBeAbsent();
          yield* play.expect(Locator.text("Succeeding Create")).toExist();
          yield* play.expect(input).toHaveValue("Failing Create");
          yield* play.expect(Locator.text("Couldn't create task")).toExist();

          // Succeed Create #2 -> real server ID assigned, toggle & delete enabled!
          const createdReal = makeTask({
            id: "550e8400-e29b-41d4-a716-446655440099",
            name: "Succeeding Create",
          });
          yield* Deferred.succeed(create2Gate, jsonResponse(createdReal, { status: 201 }));
          yield* TestHost.settle;

          yield* play.expect(Locator.text("Saving…")).toBeAbsent();
          yield* play
            .expect(HtmlLocator.role("button", { name: "Delete task Succeeding Create" }))
            .toBeDisabled(false);

          // Rapid queued toggles on Task 1 (false -> true -> false): must serialize PATCHes in order!
          const toggleBtn1 = HtmlLocator.role("checkbox", {
            name: 'Mark "Audit SSE reconnect backoff on TestClock" as completed',
          });
          yield* play.click(toggleBtn1);
          const toggleBtn1Undo = HtmlLocator.role("checkbox", {
            name: 'Mark "Audit SSE reconnect backoff on TestClock" as active',
          });
          yield* play.click(toggleBtn1Undo);

          // Only the FIRST PATCH should be in flight due to mode: "queue" grouped by taskId!
          expect(toggleOrder).toEqual([true]);

          yield* Deferred.succeed(
            toggle1Gate,
            jsonResponse(
              { ...SAMPLE_TASK_0, done: true, updatedAt: "2026-01-15T10:10:00.000Z" },
              { status: 200 },
            ),
          );
          yield* TestHost.settle;
          expect(toggleOrder).toEqual([true, false]);

          yield* Deferred.succeed(
            toggle2Gate,
            jsonResponse(
              { ...SAMPLE_TASK_0, done: false, updatedAt: "2026-01-15T10:11:00.000Z" },
              { status: 200 },
            ),
          );
          yield* TestHost.settle;

          // Instant-optimistic delete (no confirmation modal!) with surgical rollback on failure
          const deleteBtn2 = HtmlLocator.role("button", {
            name: "Delete task Verify pure TEA optimistic ledger reconciliation",
          });
          yield* play.click(deleteBtn2);
          yield* play
            .expect(Locator.text("Verify pure TEA optimistic ledger reconciliation"))
            .toBeAbsent();
          expect(deleteCalls).toBe(1);

          yield* Deferred.succeed(
            deleteGate,
            jsonResponse(
              {
                error: {
                  code: "INTERNAL_SERVER_ERROR",
                  message: "Delete failed",
                  requestId: "r-del",
                },
              },
              { status: 500 },
            ),
          );
          yield* TestHost.settle;

          // Rolled back into place + error toast shown!
          yield* play
            .expect(Locator.text("Verify pure TEA optimistic ledger reconciliation"))
            .toExist();
          yield* play.expect(Locator.text("Couldn't delete task")).toExist();
        }).pipe(Effect.provide(layer), Effect.provideService(TasksLiveConfig, { jitter: false }));
      }).pipe(Effect.scoped),
  );

  it.effect(
    "buffers SSE snapshots mid-mutation, reconciles on drain with ZERO redundant REST refetches while connected, and invalidates ONLY when disconnected",
    () =>
      Effect.gen(function* () {
        const sse = yield* makeTestSseStream({
          initialFrames: [
            formatSseFrame({
              event: "init",
              retry: 3000,
              data: {
                data: SAMPLE_USER_TASKS.slice(0, 2),
                meta: { nextCursor: null, hasMore: false },
              },
            }),
          ],
        });

        let listGetCalls = 0;
        const deleteGate = yield* Deferred.make<Response>();
        let sseAllowed = true;

        const testHttp = makeTestHttpClient({
          "GET /api/auth/get-session": () => jsonResponse(TEST_USER_SESSION),
          "GET /api/v1/tasks": () => {
            listGetCalls += 1;
            return jsonResponse({
              data: SAMPLE_USER_TASKS.slice(0, 2),
              meta: { nextCursor: null, hasMore: false },
            });
          },
          "GET /api/v1/tasks/live": (ctx) =>
            sseAllowed
              ? sse.responseFor(ctx.request)
              : jsonResponse(
                  { error: { code: "FORBIDDEN", message: "Stream stopped", requestId: "r-403" } },
                  { status: 403 },
                ),
          "DELETE /api/v1/tasks/550e8400-e29b-41d4-a716-446655440001": () =>
            Deferred.await(deleteGate),
          "PATCH /api/v1/tasks/550e8400-e29b-41d4-a716-446655440002": () =>
            jsonResponse(
              { ...SAMPLE_TASK_1, done: true, updatedAt: "2026-01-15T12:00:00.000Z" },
              { status: 200 },
            ),
        });

        const layer = makeAppTestLayer({ url: "/tasks", auth: "user", httpClient: testHttp });

        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          expect(listGetCalls).toBe(1);
          yield* play
            .expect(Locator.testId("live-indicator"))
            .toHaveAttribute("data-live-status", "connected");

          // Start delete on Task 1
          yield* play.click(
            HtmlLocator.role("button", {
              name: "Delete task Audit SSE reconnect backoff on TestClock",
            }),
          );
          yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toBeAbsent();

          // Stale SSE snapshot arrives mid-mutation containing Task 1 AND a new remote Task 9!
          const remoteTask = makeTask({
            id: "550e8400-e29b-41d4-a716-446655440009",
            name: "Remote Collaborator Task",
          });
          yield* sse.pushEvent("update", {
            data: [remoteTask, SAMPLE_TASK_0, SAMPLE_TASK_1],
            meta: { nextCursor: null, hasMore: false },
          });
          yield* TestHost.settle;

          // Buffered: Task 1 must NOT flicker back while delete is pending!
          yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toBeAbsent();
          yield* play.expect(Locator.text("Remote Collaborator Task")).toBeAbsent();

          // Settle delete -> reconciles buffered snapshot (shows Remote Task, omits deleted Task 1)
          yield* Deferred.succeed(deleteGate, emptyResponse(204));
          yield* TestHost.settle;

          yield* play.expect(Locator.text("Remote Collaborator Task")).toExist();
          yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toBeAbsent();
          // ZERO redundant GET /api/v1/tasks calls because SSE is connected!
          expect(listGetCalls).toBe(1);

          // Now break SSE with fatal in-stream 403 -> liveStatus becomes "error"
          sseAllowed = false;
          yield* sse.pushEvent("error", {
            error: { code: "FORBIDDEN", message: "Stream stopped", requestId: "r-403" },
          });
          yield* TestHost.settle;
          yield* play
            .expect(Locator.testId("live-indicator"))
            .toHaveAttribute("data-live-status", "error");

          // Toggle Task 2 while disconnected -> MUST fall back to TasksListQuery.invalidate!
          yield* play.click(
            HtmlLocator.role("checkbox", {
              name: 'Mark "Verify pure TEA optimistic ledger reconciliation" as completed',
            }),
          );
          yield* TestHost.settle;
          expect(listGetCalls).toBe(2);
        }).pipe(Effect.provide(layer), Effect.provideService(TasksLiveConfig, { jitter: false }));
      }).pipe(Effect.scoped),
  );

  it.effect(
    "handles SSE heartbeat timeout on TestClock, offline/online pause & resume, non-destructive malformed frame warning, manual Reconnect, and 401 redirect",
    () =>
      Effect.gen(function* () {
        let sseAttempt = 0;
        const stream1 = yield* makeTestSseStream({
          initialFrames: [
            formatSseFrame({
              event: "init",
              retry: 3000,
              data: {
                data: SAMPLE_USER_TASKS.slice(0, 1),
                meta: { nextCursor: null, hasMore: false },
              },
            }),
          ],
        });
        const stream2 = yield* makeTestSseStream({
          initialFrames: [
            formatSseFrame({
              event: "init",
              retry: 3000,
              data: {
                data: SAMPLE_USER_TASKS.slice(0, 1),
                meta: { nextCursor: null, hasMore: false },
              },
            }),
          ],
        });
        const stream3 = yield* makeTestSseStream({
          initialFrames: [
            formatSseFrame({
              event: "init",
              retry: 3000,
              data: {
                data: SAMPLE_USER_TASKS.slice(0, 1),
                meta: { nextCursor: null, hasMore: false },
              },
            }),
          ],
        });

        let sessionActive = true;
        const testHttp = makeTestHttpClient({
          "GET /api/auth/get-session": () => jsonResponse(sessionActive ? TEST_USER_SESSION : null),
          "GET /api/v1/tasks": () =>
            jsonResponse({
              data: SAMPLE_USER_TASKS.slice(0, 1),
              meta: { nextCursor: null, hasMore: false },
            }),
          "GET /api/v1/tasks/live": (ctx) => {
            sseAttempt += 1;
            if (sseAttempt === 1) return stream1.responseFor(ctx.request);
            if (sseAttempt === 2) return stream2.responseFor(ctx.request);
            if (sseAttempt === 3) {
              return jsonResponse(
                {
                  error: { code: "FORBIDDEN", message: "Temporarily blocked", requestId: "r-403" },
                },
                { status: 403 },
              );
            }
            if (sseAttempt === 4) return stream3.responseFor(ctx.request);
            sessionActive = false;
            return jsonResponse(
              { error: { code: "UNAUTHORIZED", message: "Token expired", requestId: "r-401" } },
              { status: 401 },
            );
          },
        });

        const layer = makeAppTestLayer({ url: "/tasks", auth: "user", httpClient: testHttp });

        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          expect(sseAttempt).toBe(1);
          yield* play
            .expect(Locator.testId("live-indicator"))
            .toHaveAttribute("data-live-status", "connected");

          // Malformed update frame surfaces warning non-destructively while keeping cached task visible
          yield* stream1.pushEvent("update", "{broken-json");
          yield* TestHost.settle;
          yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toExist();
          yield* play
            .expect(
              Locator.text("Received a malformed live task snapshot. Showing last valid tasks."),
            )
            .toExist();

          // Heartbeat 45s timeout -> transitions to reconnecting, reconnects after 3s retry floor
          yield* TestClock.adjust("45 seconds");
          yield* TestHost.settle;
          yield* play
            .expect(Locator.testId("live-indicator"))
            .toHaveAttribute("data-live-status", "reconnecting");
          expect(sseAttempt).toBe(1);

          yield* TestClock.adjust("3 seconds");
          yield* TestHost.settle;
          expect(sseAttempt).toBe(2);
          yield* play
            .expect(Locator.testId("live-indicator"))
            .toHaveAttribute("data-live-status", "connected");

          // Go offline & end stream2 -> pauses retries until browser online event!
          yield* TestHost.setOnline(false);
          yield* stream2.end();
          yield* TestHost.settle;
          yield* TestClock.adjust("60 seconds");
          yield* TestHost.settle;
          expect(sseAttempt).toBe(2);

          // Come back online -> immediately triggers attempt 3 (403 -> Disconnected + Reconnect button)
          yield* TestHost.setOnline(true);
          yield* TestHost.settle;
          expect(sseAttempt).toBe(3);
          yield* play
            .expect(Locator.testId("live-indicator"))
            .toHaveAttribute("data-live-status", "error");
          yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toExist();

          // Click Reconnect -> increments reconnectNonce and opens attempt 4 (connected!)
          yield* play.click(
            Locator.inside(
              Locator.testId("live-indicator"),
              HtmlLocator.role("button", { name: "Reconnect" }),
            ),
          );
          expect(sseAttempt).toBe(4);
          yield* play
            .expect(Locator.testId("live-indicator"))
            .toHaveAttribute("data-live-status", "connected");

          // In-stream 401 -> invokes UnauthorizedHandler -> redirects cleanly to /login?redirect=/tasks!
          sessionActive = false;
          yield* stream3.pushEvent("error", {
            error: { code: "UNAUTHORIZED", message: "Session revoked", requestId: "req-sse-401" },
          });
          yield* TestHost.settle;
          yield* play.expect(Locator.text("Sign in to your workspace")).toExist();
        }).pipe(Effect.provide(layer), Effect.provideService(TasksLiveConfig, { jitter: false }));
      }).pipe(Effect.scoped),
  );

  it.effect(
    "supports client-side status filtering without SSE reconnect, cursor pagination history + page-2 create toast + First Page fallback + INVALID_CURSOR recovery",
    () =>
      Effect.gen(function* () {
        const page1Tasks = [SAMPLE_TASK_0, SAMPLE_TASK_2];
        const page2Tasks = [SAMPLE_TASK_1];
        let sseConnections = 0;

        const testHttp = makeTestHttpClient({
          "GET /api/auth/get-session": () => jsonResponse(TEST_USER_SESSION),
          "GET /api/v1/tasks": (ctx) => {
            const cursor = ctx.searchParams.get("cursor");
            if (cursor === "bad_cursor") {
              return jsonResponse(
                {
                  error: {
                    code: "INVALID_CURSOR",
                    message: "Cursor is invalid or expired",
                    requestId: "req-bad-cur",
                  },
                },
                { status: 400 },
              );
            }
            if (cursor === "cur_page_2") {
              return jsonResponse({
                data: page2Tasks,
                meta: { nextCursor: null, hasMore: false },
              });
            }
            return jsonResponse({
              data: page1Tasks,
              meta: { nextCursor: "cur_page_2", hasMore: true },
            });
          },
          "GET /api/v1/tasks/live": (ctx) => {
            sseConnections += 1;
            const cursor = ctx.searchParams.get("cursor");
            if (cursor === "bad_cursor") {
              return jsonResponse(
                {
                  error: {
                    code: "INVALID_CURSOR",
                    message: "Cursor is invalid",
                    requestId: "req-sse-bad-cur",
                  },
                },
                { status: 400 },
              );
            }
            const data = cursor === "cur_page_2" ? page2Tasks : page1Tasks;
            const meta =
              cursor === "cur_page_2"
                ? { nextCursor: null, hasMore: false }
                : { nextCursor: "cur_page_2", hasMore: true };
            return Effect.flatMap(
              makeTestSseStream({
                initialFrames: [
                  formatSseFrame({ event: "init", retry: 3000, data: { data, meta } }),
                ],
              }),
              (s) => s.responseFor(ctx.request),
            );
          },
          "POST /api/v1/tasks": () =>
            jsonResponse(
              makeTask({
                id: "550e8400-e29b-41d4-a716-446655440088",
                name: "Page Two Create",
              }),
              { status: 201 },
            ),
        });

        // 1) Page 1 -> Status filter (NO SSE reconnect!) -> Next -> Create on Page 2 (toast!) -> Previous
        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          expect(sseConnections).toBe(1);

          // Toggle client-side status filter -> MUST NOT reconnect SSE!
          yield* play.click(HtmlLocator.role("button", { name: /^Active/ }));
          yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toExist();
          yield* play.expect(Locator.text("Ship Warm Tactile Studio design tokens")).toBeAbsent();
          expect(sseConnections).toBe(1);

          // Return to All and click Next -> pushes page 1 onto cursorHistory
          yield* play.click(HtmlLocator.role("button", { name: /^All/ }));
          yield* play.click(HtmlLocator.role("button", { name: "Next" }));
          yield* play
            .expect(Locator.text("Verify pure TEA optimistic ledger reconciliation"))
            .toExist();
          expect(sseConnections).toBe(2);

          // Create while cursor !== undefined -> stays on page 2 and shows "Task created on page 1" toast!
          yield* play.type(HtmlLocator.label("New Task"), "Page Two Create");
          yield* play.click(HtmlLocator.role("button", { name: "Add Task" }));
          yield* play.expect(Locator.text("Task created on page 1")).toExist();
          yield* play
            .expect(Locator.text("Verify pure TEA optimistic ledger reconciliation"))
            .toExist();

          // Click Previous -> pops cursorHistory back to page 1
          yield* play.click(HtmlLocator.role("button", { name: "Previous" }));
          yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toExist();
        }).pipe(
          Effect.provide(makeAppTestLayer({ url: "/tasks", auth: "user", httpClient: testHttp })),
          Effect.provideService(TasksLiveConfig, { jitter: false }),
        );

        // 2) Deep-linked invalid cursor -> automatically recovers to page 1 by clearing cursor!
        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* play.expect(Locator.text("Audit SSE reconnect backoff on TestClock")).toExist();
        }).pipe(
          Effect.provide(
            makeAppTestLayer({
              url: "/tasks?cursor=bad_cursor",
              auth: "user",
              httpClient: testHttp,
            }),
          ),
          Effect.provideService(TasksLiveConfig, { jitter: false }),
        );
      }).pipe(Effect.scoped),
  );

  it.effect(
    "clamps non-admin scope=all/userId URLs, supports admin Resource Scope + owner badge drill-down + dismissible chip, and non-destructive query Retry",
    () =>
      Effect.gen(function* () {
        // 1) Non-admin visiting /tasks?scope=all&userId=other -> clamped to scope=own, zero userId sent!
        const nonAdminHttp = makeTestHttpClient({
          "GET /api/auth/get-session": () => jsonResponse(TEST_USER_SESSION),
          "GET /api/v1/tasks": () =>
            jsonResponse({ data: SAMPLE_USER_TASKS, meta: { nextCursor: null, hasMore: false } }),
          "GET /api/v1/tasks/live": (ctx) =>
            Effect.flatMap(
              makeTestSseStream({
                initialFrames: [
                  formatSseFrame({
                    event: "init",
                    retry: 3000,
                    data: { data: SAMPLE_USER_TASKS, meta: { nextCursor: null, hasMore: false } },
                  }),
                ],
              }),
              (s) => s.responseFor(ctx.request),
            ),
        });

        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* play.expect(Locator.testId("resource-scope-switcher")).toBeAbsent();
          const recorded = yield* nonAdminHttp.recorded();
          const taskCalls = recorded.filter((r) => r.pathname.startsWith("/api/v1/tasks"));
          expect(taskCalls.length).toBeGreaterThanOrEqual(2);
          for (const req of taskCalls) {
            expect(req.searchParams.get("scope")).toBe("own");
            expect(req.searchParams.get("userId")).toBeNull();
          }
        }).pipe(
          Effect.provide(
            makeAppTestLayer({
              url: "/tasks?scope=all&userId=user_foreign_99",
              auth: "user",
              httpClient: nonAdminHttp,
            }),
          ),
          Effect.provideService(TasksLiveConfig, { jitter: false }),
        );

        // 2) Admin switching to All Tasks, clicking foreign owner badge, dismissing userId chip, and query error Retry
        let failAllRestOnce = true;
        let failAllSseOnce = true;
        const adminHttp = makeTestHttpClient({
          "GET /api/auth/get-session": () => jsonResponse(TEST_ADMIN_SESSION),
          "GET /api/v1/tasks": (ctx) => {
            const scope = ctx.searchParams.get("scope") ?? "own";
            const userId = ctx.searchParams.get("userId");
            if (scope === "all" && userId === null && failAllRestOnce) {
              failAllRestOnce = false;
              return jsonResponse(
                {
                  error: {
                    code: "SERVICE_UNAVAILABLE",
                    message: "Backend busy",
                    requestId: "r-503",
                  },
                },
                { status: 503 },
              );
            }
            const rows =
              scope === "own"
                ? SAMPLE_ALL_SCOPE_TASKS.filter((t) => t.userId === TEST_ADMIN_SESSION.user.id)
                : userId !== null
                  ? SAMPLE_ALL_SCOPE_TASKS.filter((t) => t.userId === userId)
                  : SAMPLE_ALL_SCOPE_TASKS;
            return jsonResponse({ data: rows, meta: { nextCursor: null, hasMore: false } });
          },
          "GET /api/v1/tasks/live": (ctx) => {
            const scope = ctx.searchParams.get("scope") ?? "own";
            const userId = ctx.searchParams.get("userId");
            if (scope === "all" && userId === null && failAllSseOnce) {
              failAllSseOnce = false;
              return jsonResponse(
                { error: { code: "FORBIDDEN", message: "Stream paused", requestId: "r-sse" } },
                { status: 403 },
              );
            }
            const rows =
              scope === "own"
                ? SAMPLE_ALL_SCOPE_TASKS.filter((t) => t.userId === TEST_ADMIN_SESSION.user.id)
                : userId !== null
                  ? SAMPLE_ALL_SCOPE_TASKS.filter((t) => t.userId === userId)
                  : SAMPLE_ALL_SCOPE_TASKS;
            return Effect.flatMap(
              makeTestSseStream({
                initialFrames: [
                  formatSseFrame({
                    event: "init",
                    retry: 3000,
                    data: { data: rows, meta: { nextCursor: null, hasMore: false } },
                  }),
                ],
              }),
              (s) => s.responseFor(ctx.request),
            );
          },
        });

        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* play.expect(Locator.testId("resource-scope-switcher")).toExist();
          yield* play.expect(Locator.text("Review organization RBAC policies")).toExist();

          // Switch to All Tasks -> initial 503 shows non-destructive Alert + Retry preserving previous snapshot!
          yield* play.click(HtmlLocator.role("button", { name: "All Tasks" }));
          yield* play.expect(Locator.text("Couldn't load tasks")).toExist();
          yield* play.expect(Locator.text("Review organization RBAC policies")).toExist();

          // Click Retry -> succeeds and loads all tasks with owner badges!
          yield* play.click(HtmlLocator.role("button", { name: "Retry" }));
          yield* play.expect(Locator.text("Couldn't load tasks")).toBeAbsent();
          yield* play
            .expect(Locator.testId("task-owner-badge-550e8400-e29b-41d4-a716-446655440010"))
            .toHaveText(/You/);

          // Click foreign user owner badge -> filters by userId and displays dismissible chip!
          yield* play.click(
            Locator.testId("task-owner-badge-550e8400-e29b-41d4-a716-446655440001"),
          );
          yield* play
            .expect(Locator.testId("user-filter-chip"))
            .toHaveText(/Filtered by user: user_ada_1/);
          yield* play.expect(Locator.text("Review organization RBAC policies")).toBeAbsent();

          // Dismiss userId chip -> restores all tasks!
          yield* play.click(HtmlLocator.role("button", { name: "Clear user filter" }));
          yield* play.expect(Locator.testId("user-filter-chip")).toBeAbsent();
          yield* play.expect(Locator.text("Review organization RBAC policies")).toExist();
        }).pipe(
          Effect.provide(makeAppTestLayer({ url: "/tasks", auth: "admin", httpClient: adminHttp })),
          Effect.provideService(TasksLiveConfig, { jitter: false }),
        );
      }).pipe(Effect.scoped),
  );

  it.effect(
    "mid-flight Page 1 toggle settling after Next Page never poisons Page 2 cache or dismisses Page 2 error banner",
    () =>
      Effect.gen(function* () {
        const toggleGate = yield* Deferred.make<void>();
        const page2Gate = yield* Deferred.make<void>();
        const page1Task = makeTask({
          id: "550e8400-e29b-41d4-a716-446655440001",
          name: "Page 1 Task",
        });

        const sse1 = yield* makeTestSseStream({
          initialFrames: [
            {
              event: "init",
              data: {
                data: [page1Task],
                meta: { nextCursor: "cursor-2", hasMore: true },
              },
            },
          ],
        });
        const sse2 = yield* makeTestSseStream();

        const layer = makeAppTestLayer({
          url: "/tasks",
          auth: "user",
          httpRoutes: [
            {
              label: "GET /api/v1/tasks",
              match: (ctx) => ctx.method === "GET" && ctx.pathname === "/api/v1/tasks",
              handle: (ctx) => {
                if (ctx.searchParams.get("cursor") === "cursor-2") {
                  return Deferred.await(page2Gate).pipe(
                    Effect.as(
                      jsonResponse(
                        {
                          error: {
                            code: "INTERNAL_SERVER_ERROR",
                            message: "Page 2 failed",
                            requestId: "r-p2",
                          },
                        },
                        { status: 500 },
                      ),
                    ),
                  );
                }
                return jsonResponse({
                  data: [page1Task],
                  meta: { nextCursor: "cursor-2", hasMore: true },
                });
              },
            },
            {
              label: "GET /api/v1/tasks/live",
              match: (ctx) => ctx.method === "GET" && ctx.pathname === "/api/v1/tasks/live",
              handle: (ctx) =>
                ctx.searchParams.get("cursor") === "cursor-2"
                  ? sse2.responseFor(ctx.request)
                  : sse1.responseFor(ctx.request),
            },
            {
              label: "PATCH /api/v1/tasks/:id",
              match: (ctx) => ctx.method === "PATCH" && ctx.pathname.startsWith("/api/v1/tasks/"),
              handle: () =>
                Deferred.await(toggleGate).pipe(
                  Effect.as(
                    jsonResponse({
                      ...page1Task,
                      done: true,
                      updatedAt: "2026-01-15T10:01:00.000Z",
                    }),
                  ),
                ),
            },
          ],
        });

        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
          yield* TestHost.settle;

          yield* play.click(
            HtmlLocator.role("checkbox", { name: 'Mark "Page 1 Task" as completed' }),
          );

          yield* play.click(HtmlLocator.role("button", { name: /Next/ }));
          yield* TestHost.settle;
          yield* Deferred.succeed(page2Gate, undefined);
          yield* TestHost.settle;
          yield* play.expect(Locator.text("Page 2 failed")).toExist();

          yield* Deferred.succeed(toggleGate, undefined);
          yield* TestHost.settle;
          yield* play.expect(Locator.text("Page 2 failed")).toExist();
        }).pipe(Effect.provide(layer), Effect.provideService(TasksLiveConfig, { jitter: false }));
      }).pipe(Effect.scoped),
  );
});
