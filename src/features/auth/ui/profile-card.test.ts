import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as Router from "@effect/ui/Router";
import * as Locator from "@effect/ui/testing/Locator";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { App } from "#app/app";
import { ProfileCardCases } from "#features/auth/ui/auth.cases";
import { AppRoute } from "#shared/routing/routes";
import {
  makeAppTestLayer,
  makeCaseHostLayer,
  TEST_ADMIN_SESSION,
  TEST_USER_SESSION,
} from "#test/fakes/app-layer";
import { jsonResponse, makeTestHttpClient } from "#test/fakes/http";

function makeProfile(
  overrides: {
    readonly id?: string;
    readonly name?: string;
    readonly email?: string;
    readonly image?: string | null;
    readonly role?: string | null;
  } = {},
) {
  return {
    id: overrides.id ?? TEST_USER_SESSION.user.id,
    name: overrides.name ?? TEST_USER_SESSION.user.name,
    email: overrides.email ?? TEST_USER_SESSION.user.email,
    emailVerified: true,
    image: overrides.image !== undefined ? overrides.image : "https://example.com/ada.png",
    role: overrides.role !== undefined ? overrides.role : "user",
    createdAt: "2026-01-15T10:00:00.000Z",
    updatedAt: "2026-01-15T10:00:00.000Z",
  };
}

describe("ProfileCard & Dashboard / HtmlPlay flows (Ticket #24)", () => {
  it.effect(
    "edits profile inline on /, normalizes whitespace-only image to null, and immediately refreshes UserMenu",
    () => {
      let currentName = "Ada Lovelace";
      let currentImage: string | null = "https://example.com/ada.png";
      const patchBodies: Array<unknown> = [];

      const testHttp = makeTestHttpClient({
        "GET /api/auth/get-session": () =>
          jsonResponse({
            ...TEST_USER_SESSION,
            session: { ...TEST_USER_SESSION.session, token: "hidden-token" },
            user: {
              ...TEST_USER_SESSION.user,
              name: currentName,
              image: currentImage,
            },
          }),
        "GET /api/v1/me": () =>
          jsonResponse(makeProfile({ name: currentName, image: currentImage })),
        "PATCH /api/v1/me": ({ body }) => {
          const payload = body as { name?: string; image?: string | null };
          patchBodies.push(payload);
          if (payload.name !== undefined) {
            currentName = payload.name;
          }
          if ("image" in payload) {
            currentImage = payload.image ?? null;
          }
          return jsonResponse(makeProfile({ name: currentName, image: currentImage }));
        },
      });

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // Dashboard renders quick-launch cards and initial ProfileCard + UserMenu
        yield* play.expect(HtmlLocator.role("link", { name: /Open Tasks/ })).toExist();
        yield* play.expect(HtmlLocator.role("link", { name: /Open Files/ })).toExist();
        yield* play.expect(HtmlLocator.role("link", { name: /Explore Showcase/ })).toExist();
        yield* play.expect(Locator.testId("profile-display-name")).toHaveText("Ada Lovelace");
        yield* play.expect(Locator.testId("profile-scope-badge")).toHaveText("Personal scope");
        yield* play
          .expect(HtmlLocator.role("button", { name: /Account menu for Ada Lovelace/ }))
          .toExist();

        // Open inline edit form, update display name and clear avatar URL with whitespace
        yield* play.click(HtmlLocator.role("button", { name: "Edit Profile" }));
        yield* play.type(HtmlLocator.label("Display Name"), "Ada Byron");
        yield* play.type(HtmlLocator.label("Avatar URL"), "   ");
        yield* play.click(HtmlLocator.role("button", { name: "Save Changes" }));

        yield* TestHost.settle;

        // Verified PATCH payload normalized whitespace-only image -> null (never "")
        expect(patchBodies).toEqual([{ name: "Ada Byron", image: null }]);

        // ProfileCard updated and returned to view mode
        yield* play.expect(Locator.testId("profile-display-name")).toHaveText("Ada Byron");
        yield* play.expect(HtmlLocator.role("button", { name: "Edit Profile" })).toExist();

        // UserMenu refreshed immediately via [MeTag, AuthSessionTag] invalidation
        yield* play
          .expect(HtmlLocator.role("button", { name: /Account menu for Ada Byron/ }))
          .toExist();
      }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ url: "/", httpClient: testHttp })));
    },
  );

  it.effect("renders 422 field validation issues inline on ProfileCard edit form", () => {
    const testHttp = makeTestHttpClient({
      "GET /api/auth/get-session": () => jsonResponse(TEST_USER_SESSION),
      "GET /api/v1/me": () => jsonResponse(makeProfile()),
      "PATCH /api/v1/me": () =>
        jsonResponse(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid profile fields",
              requestId: "req-profile-422",
              details: [{ path: ["image"], message: "Avatar URL must use https" }],
            },
          },
          { status: 422 },
        ),
    });

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

      yield* play.click(HtmlLocator.role("button", { name: "Edit Profile" }));
      yield* play.type(HtmlLocator.label("Avatar URL"), "ftp://insecure.example/avatar.png");
      yield* play.click(HtmlLocator.role("button", { name: "Save Changes" }));

      yield* play.expect(Locator.text("Avatar URL must use https")).toExist();
      yield* play.expect(HtmlLocator.label("Avatar URL")).toHaveAttribute("aria-invalid", "true");
      // Remains in edit mode so the user can fix the invalid value
      yield* play.expect(HtmlLocator.role("button", { name: "Save Changes" })).toExist();
    }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ url: "/", httpClient: testHttp })));
  });

  it.effect(
    "renders a non-destructive query error Alert + Retry banner preserving prior profile data, then recovers on Retry",
    () => {
      let failMe = true;
      const testHttp = makeTestHttpClient({
        "GET /api/auth/get-session": () => jsonResponse(TEST_ADMIN_SESSION),
        "GET /api/v1/me": () => {
          if (failMe) {
            return jsonResponse(
              {
                error: {
                  code: "INTERNAL_SERVER_ERROR",
                  message: "Profile service temporarily unavailable",
                  requestId: "req-me-fail-1",
                },
              },
              { status: 500 },
            );
          }
          return jsonResponse(
            makeProfile({
              id: TEST_ADMIN_SESSION.user.id,
              name: "Admiral Grace Hopper",
              email: TEST_ADMIN_SESSION.user.email,
              role: "admin",
              image: null,
            }),
          );
        },
      });

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // Non-destructive error Alert + Retry shown while session fallback data stays visible
        yield* play.expect(HtmlLocator.role("alert")).toExist();
        yield* play.expect(Locator.text("Profile service temporarily unavailable")).toExist();
        yield* play.expect(Locator.testId("profile-display-name")).toHaveText("Grace Hopper");
        yield* play.expect(Locator.testId("profile-scope-badge")).toHaveText("All workspaces");

        // Recover on Retry click
        failMe = false;
        yield* play.click(HtmlLocator.role("button", { name: "Retry" }));
        yield* TestHost.settle;

        yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
        yield* play
          .expect(Locator.testId("profile-display-name"))
          .toHaveText("Admiral Grace Hopper");
      }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ url: "/", httpClient: testHttp })));
    },
  );

  it.effect(
    "cancels inline edits without issuing PATCH and normalizes empty string image to null",
    () => {
      const patchBodies: Array<unknown> = [];
      let currentImage: string | null = "https://example.com/ada.png";

      const testHttp = makeTestHttpClient({
        "GET /api/auth/get-session": () =>
          jsonResponse({
            ...TEST_USER_SESSION,
            user: { ...TEST_USER_SESSION.user, image: currentImage },
          }),
        "GET /api/v1/me": () => jsonResponse(makeProfile({ image: currentImage })),
        "PATCH /api/v1/me": ({ body }) => {
          const payload = body as { name?: string; image?: string | null };
          patchBodies.push(payload);
          if ("image" in payload) currentImage = payload.image ?? null;
          return jsonResponse(makeProfile({ image: currentImage }));
        },
      });

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));

        // Cancel discards unsaved draft without calling PATCH
        yield* play.click(HtmlLocator.role("button", { name: "Edit Profile" }));
        yield* play.type(HtmlLocator.label("Display Name"), "Temporary Draft");
        yield* play.click(HtmlLocator.role("button", { name: "Cancel" }));
        yield* play.expect(Locator.testId("profile-display-name")).toHaveText("Ada Lovelace");
        expect(patchBodies).toHaveLength(0);

        // Re-open, clear image to empty string "", save -> sends image: null
        yield* play.click(HtmlLocator.role("button", { name: "Edit Profile" }));
        yield* play.type(HtmlLocator.label("Avatar URL"), "");
        yield* play.click(HtmlLocator.role("button", { name: "Save Changes" }));
        yield* TestHost.settle;

        expect(patchBodies).toEqual([{ name: "Ada Lovelace", image: null }]);
      }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ url: "/", httpClient: testHttp })));
    },
  );

  it.effect(
    "reuses ProfileCard Workbench Cases (standardUser, admin, queryError) via HtmlPlay.fromCase",
    () =>
      Effect.gen(function* () {
        const userPlay = yield* HtmlPlay.fromCase(ProfileCardCases.standardUser);
        yield* userPlay.expect(Locator.testId("profile-display-name")).toHaveText("Ada Lovelace");
        yield* userPlay.expect(Locator.testId("profile-scope-badge")).toHaveText("Personal scope");

        const adminPlay = yield* HtmlPlay.fromCase(ProfileCardCases.admin);
        yield* adminPlay.expect(Locator.testId("profile-display-name")).toHaveText("Grace Hopper");
        yield* adminPlay.expect(Locator.testId("profile-scope-badge")).toHaveText("All workspaces");

        const errorPlay = yield* HtmlPlay.fromCase(ProfileCardCases.queryError);
        yield* errorPlay.expect(HtmlLocator.role("alert")).toExist();
        yield* errorPlay.expect(HtmlLocator.role("button", { name: "Retry" })).toExist();
        yield* errorPlay.expect(Locator.testId("profile-display-name")).toHaveText("Ada Lovelace");
      }).pipe(Effect.scoped, Effect.provide(makeCaseHostLayer())),
  );

  it.effect(
    "StartedEdit preserves null profile.image as empty Avatar URL instead of resurrecting stale session.user.image",
    () => {
      const staleSession = {
        ...TEST_USER_SESSION,
        user: {
          ...TEST_USER_SESSION.user,
          image: "https://old.example.com/stale-avatar.png",
        },
      };

      const testHttp = makeTestHttpClient({
        "GET /api/auth/get-session": () => jsonResponse(staleSession),
        "GET /api/v1/me": () => jsonResponse(makeProfile({ image: null })),
      });

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute));
        yield* TestHost.settle;

        yield* play.click(HtmlLocator.role("button", { name: "Edit Profile" }));
        yield* TestHost.settle;

        yield* play.expect(HtmlLocator.label("Avatar URL")).toHaveValue("");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeAppTestLayer({
            url: "/",
            auth: { session: staleSession },
            httpClient: testHttp,
          }),
        ),
      );
    },
  );
});
