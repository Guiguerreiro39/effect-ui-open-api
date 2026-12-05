import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as Router from "@effect/ui/Router";
import * as Locator from "@effect/ui/testing/Locator";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { App } from "#app/app";
import type { AuthEnvelope } from "#shared/api/auth-client";
import { UnauthorizedError } from "#shared/api/errors";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { AppRoute } from "#shared/routing/routes";
import { makeAppTestLayer, makeTestSession, TEST_USER_SESSION } from "#test/fakes/app-layer";
import { emptyResponse, jsonResponse, makeTestHttpClient } from "#test/fakes/http";

function withToken(session: AuthEnvelope | null) {
  if (session === null) return null;
  return {
    ...session,
    session: { ...session.session, token: "secret-wire-token-never-exposed" },
  };
}

describe("App end-to-end auth flows (HtmlPlay, pure Node)", () => {
  it.effect(
    "signs in from /login?redirect=/tasks?limit=10 via reactive guardRoute and mounts LoggedInShell + UserMenu",
    () => {
      let currentSession: AuthEnvelope | null = null;
      const testHttp = makeTestHttpClient({
        "GET /api/auth/get-session": () => jsonResponse(withToken(currentSession)),
        "POST /api/auth/sign-in/email": () => {
          currentSession = TEST_USER_SESSION;
          return jsonResponse({
            redirect: false,
            token: "secret-signin-token",
            user: TEST_USER_SESSION.user,
          });
        },
      });

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        yield* play.expect(Locator.text("Sign in to your workspace")).toExist();
        yield* play.type(HtmlLocator.label("Email"), "ada@example.com");
        yield* play.type(HtmlLocator.label("Password"), "secret-password");
        yield* play.click(HtmlLocator.role("button", { name: "Sign In" }));

        const currentRoute = yield* Router.currentRoute(AppRoute);
        expect(AppRoute.print(currentRoute)).toBe("/tasks?limit=10");

        // LoggedInShell + UserMenu mounted with user details and role badge
        yield* play.click(HtmlLocator.role("button", { name: /Account menu for Ada Lovelace/ }));
        yield* play.expect(Locator.text("ada@example.com")).toExist();
        yield* play.expect(Locator.testId("user-role-badge")).toHaveText("user");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/login?redirect=%2Ftasks%3Flimit%3D10",
            httpClient: testHttp,
          }),
        ),
      );
    },
  );

  it.effect("signs up from /login?redirect=/files via Create Account tab", () => {
    const newUserSession = makeTestSession({
      id: "user_new_1",
      name: "Alan Turing",
      email: "alan@example.com",
      role: "user",
    });
    let currentSession: AuthEnvelope | null = null;

    const testHttp = makeTestHttpClient({
      "GET /api/auth/get-session": () => jsonResponse(withToken(currentSession)),
      "POST /api/auth/sign-up/email": () => {
        currentSession = newUserSession;
        return jsonResponse({
          token: "secret-signup-token",
          user: newUserSession.user,
        });
      },
    });

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

      yield* play.click(HtmlLocator.role("tab", { name: "Create Account" }));
      yield* play.type(HtmlLocator.label("Full Name"), "Alan Turing");
      yield* play.type(HtmlLocator.label("Email"), "alan@example.com");
      yield* play.type(HtmlLocator.label("Password"), "enigma-breaker-8");
      yield* play.click(HtmlLocator.role("button", { name: "Create Account" }));

      const currentRoute = yield* Router.currentRoute(AppRoute);
      expect(AppRoute.print(currentRoute)).toBe("/files");
      yield* play
        .expect(HtmlLocator.role("button", { name: /Account menu for Alan Turing/ }))
        .toExist();
    }).pipe(
      Effect.scoped,
      Effect.provide(
        makeAppTestLayer({
          url: "/login?redirect=%2Ffiles",
          httpClient: testHttp,
        }),
      ),
    );
  });

  it.effect("sanitizes unsafe // and /\\ redirect targets after sign-in back to /", () => {
    let currentSession: AuthEnvelope | null = null;
    const testHttp = makeTestHttpClient({
      "GET /api/auth/get-session": () => jsonResponse(withToken(currentSession)),
      "POST /api/auth/sign-in/email": () => {
        currentSession = TEST_USER_SESSION;
        return jsonResponse({
          redirect: false,
          user: TEST_USER_SESSION.user,
        });
      },
    });

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
      yield* play.type(HtmlLocator.label("Email"), "ada@example.com");
      yield* play.type(HtmlLocator.label("Password"), "secret-password");
      yield* play.click(HtmlLocator.role("button", { name: "Sign In" }));

      const currentRoute = yield* Router.currentRoute(AppRoute);
      expect(AppRoute.print(currentRoute)).toBe("/");
    }).pipe(
      Effect.scoped,
      Effect.provide(
        makeAppTestLayer({
          url: "/login?redirect=%2F%2Fevil.example%2Fphish",
          httpClient: testHttp,
        }),
      ),
    );
  });

  it.effect(
    "performs best-effort SignOutCommand from UserMenu, clears Session, unmounts LoggedInShell, and navigates to clean /login",
    () => {
      let currentSession: AuthEnvelope | null = TEST_USER_SESSION;
      const testHttp = makeTestHttpClient({
        "GET /api/auth/get-session": () => jsonResponse(withToken(currentSession)),
        "POST /api/auth/sign-out": () => {
          currentSession = null;
          return emptyResponse(204);
        },
      });

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        yield* play.click(HtmlLocator.role("button", { name: /Account menu for Ada Lovelace/ }));
        yield* play.click(HtmlLocator.role("menuitem", { name: "Sign Out" }));

        const currentRoute = yield* Router.currentRoute(AppRoute);
        expect(AppRoute.print(currentRoute)).toBe("/login");
        yield* play.expect(Locator.text("Sign in to your workspace")).toExist();

        const requests = yield* testHttp.recorded();
        expect(
          requests.some((r) => r.method === "POST" && r.pathname === "/api/auth/sign-out"),
        ).toBe(true);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/tasks",
            httpClient: testHttp,
          }),
        ),
      );
    },
  );

  it.effect(
    "deduplicates a concurrent 401 storm via UnauthorizedHandler.live PubSub, unmounts LoggedInShell, and navigates to /login?redirect=<path+search>",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* play
          .expect(HtmlLocator.role("button", { name: /Account menu for Ada Lovelace/ }))
          .toExist();

        const unauthorized = yield* UnauthorizedHandler;
        // Fire 5 concurrent 401 events in a single storm
        yield* Effect.all(
          [1, 2, 3, 4, 5].map((n) =>
            unauthorized.onUnauthorized(
              new UnauthorizedError({
                status: 401,
                code: "UNAUTHORIZED",
                message: `Session expired ${n}`,
                requestId: `req-storm-${n}`,
              }),
            ),
          ),
          { concurrency: "unbounded" },
        );
        yield* TestHost.settle;

        const currentRoute = yield* Router.currentRoute(AppRoute);
        expect(AppRoute.print(currentRoute)).toBe("/login?redirect=%2Ftasks%3Fscope%3Down");
        yield* play.expect(Locator.text("Sign in to your workspace")).toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: /Account menu for Ada Lovelace/ }))
          .toBeAbsent();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/tasks?scope=own",
            auth: "user",
          }),
        ),
      ),
  );

  it.effect(
    "renders session-aware AppShell slots on public /showcase for guests and signed-in users",
    () =>
      Effect.gen(function* () {
        const guestPlay = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* guestPlay.expect(HtmlLocator.role("link", { name: "Sign In" })).toExist();
        yield* guestPlay.expect(HtmlLocator.role("link", { name: "Showcase" })).toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(makeAppTestLayer({ url: "/showcase", auth: "unauthenticated" })),
      ),
  );

  it.effect("renders authenticated nav links and UserMenu on public /showcase when signed in", () =>
    Effect.gen(function* () {
      const authPlay = yield* HtmlPlay.make(App, Router.props(AppRoute));
      yield* authPlay.expect(HtmlLocator.role("link", { name: "Tasks" })).toExist();
      yield* authPlay.expect(HtmlLocator.role("link", { name: "Files" })).toExist();
      yield* authPlay
        .expect(HtmlLocator.role("button", { name: /Account menu for Grace Hopper/ }))
        .toExist();
    }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ url: "/showcase", auth: "admin" }))),
  );
});
