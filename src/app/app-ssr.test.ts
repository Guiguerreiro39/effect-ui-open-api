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
          theme: { mode: "dark", preset: "editorial-slate", systemDark: false },
        }),
      ),
    ),
  );

  it.effect(
    "hydrates Home route cleanly with AppShell chrome even when dark preset is stored",
    () =>
      Effect.gen(function* () {
        const result = yield* ssr(App, Router.props(AppRoute));

        expect(result.html).toContain("Effect UI Studio");
        expect(result.html).toContain("Skip to main content");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/",
            theme: { mode: "dark", preset: "neo-brutalist", systemDark: false },
          }),
        ),
      ),
  );
});
