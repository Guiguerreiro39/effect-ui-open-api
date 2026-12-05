// @vitest-environment happy-dom
import * as Router from "@effect/ui/Router";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { App } from "#app/app";
import { SAMPLE_ADMIN_FILE, SAMPLE_USER_FILE } from "#features/files/ui/files.cases";
import { SAMPLE_ALL_SCOPE_TASKS, SAMPLE_USER_TASKS } from "#features/tasks/ui/tasks.cases";
import { LazyShowcasePage } from "#routes/showcase";
import { AppRoute } from "#shared/routing/routes";
import { makeAppTestLayer } from "#test/fakes/app-layer";
import { jsonResponse } from "#test/fakes/http";
import { makeStaticSseResponse } from "#test/fakes/sse";
import { ssr } from "#test/ssr";

describe("App SSR & hydration invariants", () => {
  it.effect(
    "hydrates /login cleanly passing all 8 SsrError invariants with zero session.token in serialized props",
    () =>
      Effect.gen(function* () {
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("Sign in to your workspace");
        expect(result.html).toContain("Sign In");
        expect(result.html).toContain("Create Account");
        expect(result.html).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain('"token"');

        expect(
          result.head.meta.some((m) => m.name === "color-scheme" && m.content === "light dark"),
        ).toBe(true);
        expect(result.head.html.class).toEqual([]);
        expect(result.head.html.data).toEqual({});

        yield* TestHost.settle;
        expect(result.document.documentElement.getAttribute("data-theme")).toBe("warm-tactile");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/login",
            auth: "unauthenticated",
            theme: { mode: "light", preset: "warm-tactile", systemDark: false },
          }),
        ),
      ),
  );

  it.effect(
    "hydrates authenticated Dashboard / cleanly passing all 8 SsrError invariants with ProfileCard, quick-launch cards, Can scope, and zero session.token leakage",
    () =>
      Effect.gen(function* () {
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("Effect UI Studio");
        expect(result.html).toContain("Welcome back, Ada Lovelace");
        expect(result.html).toContain("Workspace Destinations");
        expect(result.html).toContain("Open Tasks");
        expect(result.html).toContain("Open Files");
        expect(result.html).toContain("Explore Showcase");
        expect(result.html).toContain("Your Profile");
        expect(result.html).toContain("Personal scope");
        expect(result.html).toContain("Jan 15, 2026");
        expect(result.html).toContain("Skip to main content");
        expect(result.html).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain('"token"');
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/",
            auth: "user",
            theme: { mode: "dark", preset: "neo-brutalist", systemDark: false },
          }),
        ),
      ),
  );

  it.effect(
    "hydrates admin Dashboard / with Can-gated All workspaces badges and zero SsrError invariants violated",
    () =>
      Effect.gen(function* () {
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("Welcome back, Grace Hopper");
        expect(result.html).toContain("All workspaces");
        expect(result.html).toContain("admin");
        expect(result.html).not.toContain("secret-wire-token");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/",
            auth: "admin",
            theme: { mode: "light", preset: "warm-tactile", systemDark: false },
          }),
        ),
      ),
  );

  it.effect("hydrates NotFound route cleanly with zero SsrError invariants violated", () =>
    Effect.gen(function* () {
      const result = yield* ssr(App, Router.props(AppRoute));

      expect(result.html).toContain("Page Not Found");
      expect(result.html).toContain("/unknown-path");
      expect(
        result.head.meta.some((m) => m.name === "color-scheme" && m.content === "light dark"),
      ).toBe(true);
      expect(result.head.html.class).toEqual([]);
      expect(result.head.html.data).toEqual({});

      // Post-adoption ThemeProvider sync applies persisted theme declaratively
      yield* TestHost.settle;
      expect(result.document.documentElement.getAttribute("data-theme")).toBe("editorial-slate");
      expect(result.document.documentElement.classList.contains("dark")).toBe(true);
    }).pipe(
      Effect.scoped,
      Effect.provide(
        makeAppTestLayer({
          url: "/unknown-path",
          auth: "unauthenticated",
          theme: { mode: "dark", preset: "editorial-slate", systemDark: false },
        }),
      ),
    ),
  );

  it.effect(
    "hydrates authenticated /tasks cleanly passing all 8 SsrError invariants (UTC createdAt parity, browser-only SSE, zero spurious refetches, zero token leak)",
    () => {
      let restListCalls = 0;
      let sseCalls = 0;

      return Effect.gen(function* () {
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("Audit SSE reconnect backoff on TestClock");
        expect(result.html).toContain("Jan 15, 2026");
        expect(result.html).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain('"token"');
        // SSR hydrated TasksListQuery once with staleTime: "Infinity" -> zero client refetch!
        expect(restListCalls).toBe(1);
        // Browser-only SSE Subscription starts post-hydration (never during SSR prerender)
        yield* TestHost.settle;
        expect(sseCalls).toBe(1);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/tasks",
            auth: "user",
            theme: { mode: "light", preset: "warm-tactile", systemDark: false },
            httpRoutes: {
              "GET /api/v1/tasks": () => {
                restListCalls += 1;
                return jsonResponse({
                  data: SAMPLE_USER_TASKS,
                  meta: { nextCursor: null, hasMore: false },
                });
              },
              "GET /api/v1/tasks/live": (ctx) => {
                sseCalls += 1;
                return makeStaticSseResponse(ctx.request, [
                  {
                    event: "init",
                    retry: 3000,
                    data: {
                      data: SAMPLE_USER_TASKS,
                      meta: { nextCursor: null, hasMore: false },
                    },
                  },
                ]);
              },
            },
          }),
        ),
      );
    },
  );

  it.effect(
    "hydrates admin /tasks?scope=all cleanly with Can-gated Resource Scope and owner badges",
    () =>
      Effect.gen(function* () {
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("Review organization RBAC policies");
        expect(result.html).toContain("All Tasks");
        expect(result.html).toContain("You");
        expect(result.html).not.toContain("secret-wire-token");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/tasks?scope=all",
            auth: "admin",
            theme: { mode: "dark", preset: "editorial-slate", systemDark: false },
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
        ),
      ),
  );

  it.effect(
    "hydrates /files cleanly passing all 8 SsrError invariants with UTC-deterministic timestamps and zero session.token leakage",
    () =>
      Effect.gen(function* () {
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("Files &amp; Object Storage");
        expect(result.html).toContain("architecture-spec.pdf");
        expect(result.html).toContain("Jan 15, 2026, 10:30 UTC");
        expect(result.html).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain('"token"');
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/files",
            auth: "user",
            theme: { mode: "light", preset: "warm-tactile", systemDark: false },
            httpRoutes: {
              "GET /api/v1/files": () =>
                jsonResponse({
                  data: [SAMPLE_USER_FILE],
                  meta: { nextCursor: null, hasMore: false },
                }),
            },
          }),
        ),
      ),
  );

  it.effect(
    "hydrates admin /files?scope=all cleanly with Can-gated Resource Scope switcher and owner badges",
    () =>
      Effect.gen(function* () {
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("All Workspaces");
        expect(result.html).toContain("release-metrics.csv");
        expect(result.html).toContain("architecture-spec.pdf");
        expect(result.html).toContain("Jan 16, 2026, 14:15 UTC");
        expect(result.html).not.toContain("secret-wire-token");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/files?scope=all",
            auth: "admin",
            theme: { mode: "dark", preset: "editorial-slate", systemDark: false },
            httpRoutes: {
              "GET /api/v1/files": () =>
                jsonResponse({
                  data: [SAMPLE_ADMIN_FILE, SAMPLE_USER_FILE],
                  meta: { nextCursor: null, hasMore: false },
                }),
            },
          }),
        ),
      ),
  );

  it.effect(
    "hydrates public guest /showcase cleanly with eager AppShell, Sign In slot, lazy ShowcasePage, SSR-native SVG chart, and zero SsrError invariants violated",
    () =>
      Effect.gen(function* () {
        yield* Effect.promise(() => LazyShowcasePage.preload());
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("Effect UI Studio");
        expect(result.html).toContain("Sign In");
        expect(result.html).toContain("Design System &amp; Component Showcase");
        expect(result.html).toContain("OKLCH Palette &amp; Surface Tiers");
        expect(result.html).toContain("Route Telemetry Table &amp; SSR-Native SVG Chart");
        expect(result.html).toContain("Jun 20, 2026");
        expect(result.html).toContain("Fail-Closed RBAC Guard");
        expect(result.html).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain('"token"');

        expect(
          result.head.meta.some((m) => m.name === "color-scheme" && m.content === "light dark"),
        ).toBe(true);
        expect(result.head.html.class).toEqual([]);
        expect(result.head.html.data).toEqual({});

        yield* TestHost.settle;
        expect(result.document.documentElement.getAttribute("data-theme")).toBe("warm-tactile");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/showcase",
            auth: "unauthenticated",
            theme: { mode: "light", preset: "warm-tactile", systemDark: false },
          }),
        ),
      ),
  );

  it.effect(
    "hydrates authenticated admin /showcase cleanly with UserMenu, 4-link nav, Admin Scope Unlocked, and zero SsrError invariants violated",
    () =>
      Effect.gen(function* () {
        yield* Effect.promise(() => LazyShowcasePage.preload());
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("Grace Hopper");
        expect(result.html).toContain("Admin Scope Unlocked");
        expect(result.html).toContain("Design System &amp; Component Showcase");
        expect(result.html).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain("secret-wire-token");
        expect(JSON.stringify(result.state)).not.toContain('"token"');

        yield* TestHost.settle;
        expect(result.document.documentElement.getAttribute("data-theme")).toBe("neo-brutalist");
        expect(result.document.documentElement.classList.contains("dark")).toBe(true);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/showcase",
            auth: "admin",
            theme: { mode: "dark", preset: "neo-brutalist", systemDark: false },
          }),
        ),
      ),
  );
});
