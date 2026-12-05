import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as Locator from "@effect/ui/testing/Locator";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { SignInFormCases, SignUpFormCases, UserMenuCases } from "#features/auth/ui/auth.cases";
import { SignInForm } from "#features/auth/ui/sign-in-form";
import { SignUpForm } from "#features/auth/ui/sign-up-form";
import { makeAppTestLayer, makeCaseHostLayer, TEST_USER_SESSION } from "#test/fakes/app-layer";
import { jsonResponse, makeTestHttpClient } from "#test/fakes/http";

describe("auth Feature Slice UI & Workbench Cases", () => {
  it.effect(
    "renders SignInForm cases and submits credentials without logging password name",
    () => {
      let signedIn = false;
      const testHttp = makeTestHttpClient({
        "GET /api/auth/get-session": () =>
          jsonResponse(
            signedIn
              ? {
                  ...TEST_USER_SESSION,
                  session: { ...TEST_USER_SESSION.session, token: "hidden-token" },
                }
              : null,
          ),
        "POST /api/auth/sign-in/email": () => {
          signedIn = true;
          return jsonResponse({
            redirect: false,
            token: "hidden-token",
            user: TEST_USER_SESSION.user,
          });
        },
      });

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SignInForm, {});

        // Password input must never carry `name`
        const pw = HtmlLocator.label("Password");
        yield* play.expect(Locator.and(pw, Locator.attr("name"))).toBeAbsent();

        // Empty submit triggers client validation
        yield* play.click(HtmlLocator.role("button", { name: "Sign In" }));
        yield* play.expect(Locator.text("Email is required")).toExist();
        yield* play.expect(Locator.text("Password is required")).toExist();

        // Valid submission hits sign-in/email AND refetches get-session
        yield* play.type(HtmlLocator.label("Email"), "ada@example.com");
        yield* play.type(pw, "correct-password");
        yield* play.click(HtmlLocator.role("button", { name: "Sign In" }));

        const recorded = yield* testHttp.recorded();
        expect(
          recorded.some((r) => r.method === "POST" && r.pathname === "/api/auth/sign-in/email"),
        ).toBe(true);
        expect(
          recorded.some((r) => r.method === "GET" && r.pathname === "/api/auth/get-session"),
        ).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ httpClient: testHttp })));
    },
  );

  it.effect("renders 422 field validation errors and formError banner on SignInForm", () => {
    const testHttp = makeTestHttpClient({
      "GET /api/auth/get-session": () => jsonResponse(null),
      "POST /api/auth/sign-in/email": () =>
        jsonResponse(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: "Validation failed",
              requestId: "req-422-signin",
              details: [{ path: ["email"], message: "Account is locked" }],
            },
          },
          { status: 422 },
        ),
    });

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SignInForm, {});
      yield* play.type(HtmlLocator.label("Email"), "ada@example.com");
      yield* play.type(HtmlLocator.label("Password"), "secret1234");
      yield* play.click(HtmlLocator.role("button", { name: "Sign In" }));

      yield* play.expect(Locator.text("Account is locked")).toExist();
      yield* play.expect(HtmlLocator.label("Email")).toHaveAttribute("aria-invalid", "true");
    }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ httpClient: testHttp })));
  });

  it.effect("enforces minLength 8 password rule and 422 errors on SignUpForm", () => {
    const testHttp = makeTestHttpClient({
      "GET /api/auth/get-session": () => jsonResponse(null),
      "POST /api/auth/sign-up/email": () =>
        jsonResponse(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: "Validation failed",
              requestId: "req-422-signup",
              details: [{ path: ["email"], message: "Email already in use" }],
            },
          },
          { status: 422 },
        ),
    });

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SignUpForm, {});
      yield* play.type(HtmlLocator.label("Full Name"), "Ada Lovelace");
      yield* play.type(HtmlLocator.label("Email"), "ada@example.com");
      yield* play.type(HtmlLocator.label("Password"), "short");
      yield* play.click(HtmlLocator.role("button", { name: "Create Account" }));

      // Client minLength: 8 blocks submission
      yield* play.expect(Locator.text("Password must be at least 8 characters")).toExist();
      expect(yield* testHttp.recorded()).toHaveLength(0);

      // Fix password -> submits and displays server 422 error on email
      yield* play.type(HtmlLocator.label("Password"), "long-enough-8");
      yield* play.click(HtmlLocator.role("button", { name: "Create Account" }));
      yield* play.expect(Locator.text("Email already in use")).toExist();
    }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ httpClient: testHttp })));
  });

  it.effect("reuses auth Workbench Cases cleanly via HtmlPlay.fromCase", () =>
    Effect.gen(function* () {
      const adminMenuPlay = yield* HtmlPlay.fromCase(UserMenuCases.admin);
      yield* adminMenuPlay.click(HtmlLocator.role("button", { name: /Grace Hopper/ }));
      yield* adminMenuPlay.expect(Locator.text("grace@example.com")).toExist();
      yield* adminMenuPlay.expect(Locator.text("admin")).toExist();
    }).pipe(Effect.scoped, Effect.provide(makeCaseHostLayer())),
  );

  it.effect("reuses SignInForm, SignUpForm, and standardUser UserMenu Workbench Cases", () =>
    Effect.gen(function* () {
      const signInPlay = yield* HtmlPlay.fromCase(SignInFormCases.empty);
      yield* signInPlay.expect(HtmlLocator.role("button", { name: "Sign In" })).toExist();
    }).pipe(Effect.scoped, Effect.provide(makeCaseHostLayer())),
  );

  it.effect("reuses SignUpForm Workbench Case", () =>
    Effect.gen(function* () {
      const signUpPlay = yield* HtmlPlay.fromCase(SignUpFormCases.empty);
      yield* signUpPlay.expect(HtmlLocator.role("button", { name: "Create Account" })).toExist();
    }).pipe(Effect.scoped, Effect.provide(makeCaseHostLayer())),
  );

  it.effect("reuses standardUser UserMenu Workbench Case", () =>
    Effect.gen(function* () {
      const userMenuPlay = yield* HtmlPlay.fromCase(UserMenuCases.standardUser);
      yield* userMenuPlay.click(HtmlLocator.role("button", { name: /Ada Lovelace/ }));
      yield* userMenuPlay.expect(Locator.text("ada@example.com")).toExist();
      yield* userMenuPlay.expect(Locator.text("user")).toExist();
    }).pipe(Effect.scoped, Effect.provide(makeCaseHostLayer())),
  );
});
