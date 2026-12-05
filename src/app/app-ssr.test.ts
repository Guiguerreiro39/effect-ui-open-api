// @vitest-environment happy-dom
import * as Router from "@effect/ui/Router";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { App } from "#app/app";
import { AppRoute } from "#shared/routing/routes";
import { makeAppTestLayer } from "#test/fakes/app-layer";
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
});
