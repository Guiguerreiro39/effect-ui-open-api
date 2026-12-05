import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as Case from "@effect/ui/testing/Case";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { SignInValidation, SignUpValidation } from "#features/auth/model/validation";
import { ProfileCard } from "#features/auth/ui/profile-card";
import { SignInForm } from "#features/auth/ui/sign-in-form";
import { SignUpForm } from "#features/auth/ui/sign-up-form";
import { UserMenu } from "#features/auth/ui/user-menu";
import { SessionProvider, SessionProviderLayer } from "#shared/auth/session-provider";
import { cardClass, cardContentClass, cardHeaderClass, cardTitleClass } from "#shared/ui/card";
import { ThemeProvider, ThemeProviderLayer } from "#shared/ui/theme-provider";
import { AppToastProvider } from "#shared/ui/toast";
import { TooltipProvider } from "#shared/ui/tooltip";
import { makeAppServicesLayer } from "#test/fakes/app-layer";
import { jsonResponse } from "#test/fakes/http";

const SignInHarness = Component.provide(
  Html.component({
    name: "SignInCaseHarness",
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
                h.div
                  .class("mx-auto max-w-md p-6")
                  .children(
                    h.div
                      .class(cardClass())
                      .children(
                        h.div
                          .class(cardHeaderClass())
                          .children(h.h2.class(cardTitleClass()).children("Sign In")),
                        h.div.class(cardContentClass()).children(SignInForm(h, {})),
                      ),
                  ),
            }),
          }),
      }),
  }),
  ThemeProviderLayer,
);

const SignUpHarness = Component.provide(
  Html.component({
    name: "SignUpCaseHarness",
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
                h.div
                  .class("mx-auto max-w-md p-6")
                  .children(
                    h.div
                      .class(cardClass())
                      .children(
                        h.div
                          .class(cardHeaderClass())
                          .children(h.h2.class(cardTitleClass()).children("Create Account")),
                        h.div.class(cardContentClass()).children(SignUpForm(h, {})),
                      ),
                  ),
            }),
          }),
      }),
  }),
  ThemeProviderLayer,
);

const UserMenuHarness = Component.provide(
  Html.component({
    name: "UserMenuCaseHarness",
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
                  view: () => h.div.class("flex justify-end p-6").children(UserMenu(h, {})),
                }),
            }),
          }),
      }),
  }),
  ThemeProviderLayer.pipe((l) => l),
);

export const SignInFormCases = Case.make(SignInHarness, {
  empty: {
    props: {},
    layer: makeAppServicesLayer({ url: "/login", auth: "unauthenticated" }),
  },
});

export const SignInFormStateCases = Case.make(SignInForm, {
  serverRejected422: {
    props: {},
    model: {
      form: SignInValidation.reject(
        SignInValidation.submit(
          SignInValidation.init({
            email: "ada@example.com",
            password: Redacted.make("secret123"),
          }),
        ),
        { email: ["Account is locked"] },
      ),
      submitting: false,
      formError: Option.some("Please verify your credentials and try again."),
    },
    layer: makeAppServicesLayer({ url: "/login", auth: "unauthenticated" }),
  },
});

export const SignUpFormCases = Case.make(SignUpHarness, {
  empty: {
    props: {},
    layer: makeAppServicesLayer({ url: "/login", auth: "unauthenticated" }),
  },
});

export const SignUpFormStateCases = Case.make(SignUpForm, {
  shortPasswordError: {
    props: {},
    model: {
      form: SignUpValidation.submit(
        SignUpValidation.init({
          name: "Ada Lovelace",
          email: "ada@example.com",
          password: Redacted.make("short"),
        }),
      ),
      submitting: false,
      formError: Option.none(),
    },
    layer: makeAppServicesLayer({ url: "/login", auth: "unauthenticated" }),
  },
});

export const UserMenuCases = Case.make(Component.provide(UserMenuHarness, SessionProviderLayer), {
  standardUser: {
    props: {},
    layer: makeAppServicesLayer({ url: "/", auth: "user" }),
  },
  admin: {
    props: {},
    layer: makeAppServicesLayer({ url: "/", auth: "admin" }),
  },
});

const ProfileCardHarness = Component.provide(
  Html.component({
    name: "ProfileCardCaseHarness",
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
                  view: () => h.div.class("mx-auto max-w-lg p-6").children(ProfileCard(h, {})),
                }),
            }),
          }),
      }),
  }),
  Layer.mergeAll(ThemeProviderLayer, SessionProviderLayer),
);

export const ProfileCardCases = Case.make(ProfileCardHarness, {
  standardUser: {
    props: {},
    layer: makeAppServicesLayer({ url: "/", auth: "user" }),
  },
  admin: {
    props: {},
    layer: makeAppServicesLayer({ url: "/", auth: "admin" }),
  },
  queryError: {
    props: {},
    layer: makeAppServicesLayer({
      url: "/",
      auth: "user",
      httpRoutes: {
        "GET /api/v1/me": () =>
          jsonResponse(
            {
              error: {
                code: "SERVICE_UNAVAILABLE",
                message: "Profile service temporarily unavailable",
                requestId: "req-case-me-503",
              },
            },
            { status: 503 },
          ),
      },
    }),
  },
});
