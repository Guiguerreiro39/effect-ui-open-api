import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as Router from "@effect/ui/Router";
import * as Locator from "@effect/ui/testing/Locator";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { ThemeStorage } from "#shared/lib/theme";
import { AppRoute } from "#shared/routing/routes";
import { AppShellCaseHarness, AppShellCases } from "#shared/ui/app-shell.cases";
import { makeAppTestLayer } from "#test/fakes/app-layer";

describe("AppShell & ThemeSwitcher", () => {
  it.effect(
    "renders desktop links, Named Slots (userMenu, children), and active route marker",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(AppShellCases.authenticatedDesktop);

        yield* play.expect(HtmlLocator.role("link", { name: "Home" })).toExist();
        yield* play.expect(HtmlLocator.role("link", { name: "Tasks" })).toExist();
        yield* play.expect(HtmlLocator.role("link", { name: "Files" })).toExist();
        yield* play.expect(HtmlLocator.role("link", { name: "Showcase" })).toExist();
        yield* play
          .expect(HtmlLocator.role("link", { name: "Tasks" }))
          .toHaveAttribute("aria-current", "page");
        yield* play.expect(Locator.testId("user-menu-slot")).toHaveText("Ada Lovelace");
        yield* play.expect(Locator.testId("page-body-slot")).toHaveText("Tasks workspace body");
      }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ url: "/tasks" }))),
  );

  it.effect("opens the mobile Sheet nav menu and auto-closes it when a nav link is clicked", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(AppShellCases.authenticatedDesktop);

      // Drawer is initially closed
      yield* play.expect(Locator.testId("mobile-nav-drawer")).toBeAbsent();

      // Open mobile nav menu
      yield* play.click(HtmlLocator.role("button", { name: "Open navigation menu" }));
      yield* play.expect(Locator.testId("mobile-nav-drawer")).toExist();

      // Clicking a mobile nav link auto-closes the drawer
      yield* play.click(
        HtmlLocator.role("link", { name: "Showcase" }).pipe(
          Locator.inside(Locator.testId("mobile-nav-drawer")),
        ),
      );
      yield* play.expect(Locator.testId("mobile-nav-drawer")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ url: "/tasks" }))),
  );

  it.effect("auto-closes the mobile Sheet nav menu when the active route changes", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AppShellCaseHarness, {
        activeRouteTag: "Tasks",
        currentPath: "/tasks",
        authenticated: true,
        bodyLabel: "Tasks workspace body",
      });

      yield* play.click(HtmlLocator.role("button", { name: "Open navigation menu" }));
      yield* play.expect(Locator.testId("mobile-nav-drawer")).toExist();

      // Programmatic route change auto-closes mobile nav drawer
      const router = yield* Router.Router;
      yield* router.push(AppRoute.Files());
      yield* TestHost.settle;

      yield* play.expect(Locator.testId("mobile-nav-drawer")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ url: "/tasks" }))),
  );

  it.effect(
    "switches Theme Presets and color modes via ThemeSwitcher and persists to ThemeStorage",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(AppShellCaseHarness, {
          activeRouteTag: "Showcase",
          currentPath: "/showcase",
          authenticated: false,
          bodyLabel: "Public showcase body",
        });

        yield* play.click(HtmlLocator.role("button", { name: "Theme settings" }));
        yield* play.click(HtmlLocator.role("menuitemradio", { name: "Dark" }));

        yield* play.click(HtmlLocator.role("button", { name: "Theme settings" }));
        yield* play.click(HtmlLocator.role("menuitemradio", { name: "Neo Brutalist" }));

        const storage = yield* ThemeStorage;
        const saved = yield* storage.read;
        expect(saved.mode).toBe("dark");
        expect(saved.preset).toBe("neo-brutalist");
      }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ url: "/showcase" }))),
  );
});
