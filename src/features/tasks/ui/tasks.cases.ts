import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as Case from "@effect/ui/testing/Case";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type { TaskItem } from "#features/tasks/model/schema";
import { TasksWorkspace, TasksWorkspaceProps } from "#features/tasks/ui/tasks-workspace";
import { SessionProvider, SessionProviderLayer } from "#shared/auth/session-provider";
import { ThemeProvider, ThemeProviderLayer } from "#shared/ui/theme-provider";
import { AppToastProvider } from "#shared/ui/toast";
import { TooltipProvider } from "#shared/ui/tooltip";
import { makeAppServicesLayer, TEST_ADMIN_SESSION, TEST_USER_SESSION } from "#test/fakes/app-layer";
import { jsonResponse } from "#test/fakes/http";
import { makeStaticSseResponse } from "#test/fakes/sse";

export const SAMPLE_USER_TASKS: ReadonlyArray<TaskItem> = [
  {
    id: "550e8400-e29b-41d4-a716-446655440001",
    name: "Audit SSE reconnect backoff on TestClock",
    done: false,
    userId: TEST_USER_SESSION.user.id,
    createdAt: "2026-01-15T10:00:00.000Z",
    updatedAt: "2026-01-15T10:00:00.000Z",
  },
  {
    id: "550e8400-e29b-41d4-a716-446655440002",
    name: "Verify pure TEA optimistic ledger reconciliation",
    done: false,
    userId: TEST_USER_SESSION.user.id,
    createdAt: "2026-01-14T14:30:00.000Z",
    updatedAt: "2026-01-14T14:30:00.000Z",
  },
  {
    id: "550e8400-e29b-41d4-a716-446655440003",
    name: "Ship Warm Tactile Studio design tokens",
    done: true,
    userId: TEST_USER_SESSION.user.id,
    createdAt: "2026-01-12T08:15:00.000Z",
    updatedAt: "2026-01-13T09:00:00.000Z",
  },
];

export const SAMPLE_ALL_SCOPE_TASKS: ReadonlyArray<TaskItem> = [
  {
    id: "550e8400-e29b-41d4-a716-446655440010",
    name: "Review organization RBAC policies",
    done: false,
    userId: TEST_ADMIN_SESSION.user.id,
    createdAt: "2026-01-16T09:00:00.000Z",
    updatedAt: "2026-01-16T09:00:00.000Z",
  },
  ...SAMPLE_USER_TASKS,
];

const TasksWorkspaceHarness = Component.provide(
  Html.component({
    name: "TasksWorkspaceCaseHarness",
    props: TasksWorkspaceProps,
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      ThemeProvider(h, {
        view: () =>
          AppToastProvider(h, {
            children: TooltipProvider(h, {
              view: () =>
                SessionProvider(h, {
                  view: () =>
                    h.div
                      .class("mx-auto max-w-4xl p-6")
                      .children(TasksWorkspace(h, { props: h.props })),
                }),
            }),
          }),
      }),
  }),
  Layer.mergeAll(ThemeProviderLayer, SessionProviderLayer),
);

export const TasksWorkspaceCases = Case.make(TasksWorkspaceHarness, {
  populatedLive: {
    props: {
      user: TEST_USER_SESSION.user,
    },
    layer: makeAppServicesLayer({
      url: "/tasks",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/tasks": () =>
          jsonResponse({
            data: SAMPLE_USER_TASKS,
            meta: { nextCursor: null, hasMore: false },
          }),
        "GET /api/v1/tasks/live": (ctx) =>
          makeStaticSseResponse(ctx.request, [
            {
              event: "init",
              retry: 3000,
              data: {
                data: SAMPLE_USER_TASKS,
                meta: { nextCursor: null, hasMore: false },
              },
            },
            {
              event: "ping",
              data: { timestamp: 1768471200000 },
            },
          ]),
      },
    }),
  },
  empty: {
    props: {
      user: TEST_USER_SESSION.user,
    },
    layer: makeAppServicesLayer({
      url: "/tasks",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/tasks": () =>
          jsonResponse({
            data: [],
            meta: { nextCursor: null, hasMore: false },
          }),
        "GET /api/v1/tasks/live": (ctx) =>
          makeStaticSseResponse(ctx.request, [
            {
              event: "init",
              retry: 3000,
              data: { data: [], meta: { nextCursor: null, hasMore: false } },
            },
          ]),
      },
    }),
  },
  adminAllScope: {
    props: {
      scope: "all",
      user: TEST_ADMIN_SESSION.user,
    },
    layer: makeAppServicesLayer({
      url: "/tasks?scope=all",
      auth: "admin",
      httpRoutes: {
        "GET /api/v1/tasks": () =>
          jsonResponse({
            data: SAMPLE_ALL_SCOPE_TASKS,
            meta: { nextCursor: null, hasMore: false },
          }),
        "GET /api/v1/tasks/live": (ctx) =>
          makeStaticSseResponse(ctx.request, [
            {
              event: "init",
              retry: 3000,
              data: {
                data: SAMPLE_ALL_SCOPE_TASKS,
                meta: { nextCursor: null, hasMore: false },
              },
            },
          ]),
      },
    }),
  },
  adminFilteredByUser: {
    props: {
      scope: "all",
      userId: TEST_USER_SESSION.user.id,
      user: TEST_ADMIN_SESSION.user,
    },
    layer: makeAppServicesLayer({
      url: `/tasks?scope=all&userId=${TEST_USER_SESSION.user.id}`,
      auth: "admin",
      httpRoutes: {
        "GET /api/v1/tasks": () =>
          jsonResponse({
            data: SAMPLE_USER_TASKS,
            meta: { nextCursor: null, hasMore: false },
          }),
        "GET /api/v1/tasks/live": (ctx) =>
          makeStaticSseResponse(ctx.request, [
            {
              event: "init",
              retry: 3000,
              data: {
                data: SAMPLE_USER_TASKS,
                meta: { nextCursor: null, hasMore: false },
              },
            },
          ]),
      },
    }),
  },
  queryErrorWithRetry: {
    props: {
      user: TEST_USER_SESSION.user,
    },
    layer: makeAppServicesLayer({
      url: "/tasks",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/tasks": () =>
          jsonResponse(
            {
              error: {
                code: "SERVICE_UNAVAILABLE",
                message: "Tasks database temporarily unreachable",
                requestId: "req-case-tasks-503",
              },
            },
            { status: 503 },
          ),
        "GET /api/v1/tasks/live": () =>
          jsonResponse(
            {
              error: {
                code: "FORBIDDEN",
                message: "Live stream unavailable",
                requestId: "req-case-sse-403",
              },
            },
            { status: 403 },
          ),
      },
    }),
  },
  sseErrorWithReconnect: {
    props: {
      user: TEST_USER_SESSION.user,
    },
    layer: makeAppServicesLayer({
      url: "/tasks",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/tasks": () =>
          jsonResponse({
            data: SAMPLE_USER_TASKS,
            meta: { nextCursor: null, hasMore: false },
          }),
        "GET /api/v1/tasks/live": () =>
          jsonResponse(
            {
              error: {
                code: "FORBIDDEN",
                message: "Live updates revoked for this workspace",
                requestId: "req-case-live-403",
              },
            },
            { status: 403 },
          ),
      },
    }),
  },
  deepLinkedPage: {
    props: {
      cursor: "cursor_page_2",
      user: TEST_USER_SESSION.user,
    },
    layer: makeAppServicesLayer({
      url: "/tasks?cursor=cursor_page_2",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/tasks": () =>
          jsonResponse({
            data: SAMPLE_USER_TASKS.slice(0, 2),
            meta: { nextCursor: "cursor_page_3", hasMore: true },
          }),
        "GET /api/v1/tasks/live": (ctx) =>
          makeStaticSseResponse(ctx.request, [
            {
              event: "init",
              retry: 3000,
              data: {
                data: SAMPLE_USER_TASKS.slice(0, 2),
                meta: { nextCursor: "cursor_page_3", hasMore: true },
              },
            },
          ]),
      },
    }),
  },
});
