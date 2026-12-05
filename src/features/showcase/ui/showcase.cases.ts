import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as Case from "@effect/ui/testing/Case";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { ShowcasePage } from "#features/showcase/ui/showcase-page";
import { SessionProvider, SessionProviderLayer } from "#shared/auth/session-provider";
import { ThemeProvider, ThemeProviderLayer } from "#shared/ui/theme-provider";
import { AppToastProvider } from "#shared/ui/toast";
import { TooltipProvider } from "#shared/ui/tooltip";
import { makeAppServicesLayer } from "#test/fakes/app-layer";

export const ShowcaseCaseHarness = Component.provide(
  Html.component({
    name: "ShowcaseCaseHarness",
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
                  view: () => ShowcasePage(h, { key: "showcase-case" }),
                }),
            }),
          }),
      }),
  }),
  Layer.mergeAll(ThemeProviderLayer, SessionProviderLayer),
);

export const ShowcasePageCases = Case.make(ShowcaseCaseHarness, {
  warmTactileGuest: {
    props: {},
    layer: makeAppServicesLayer({
      url: "/showcase",
      auth: "unauthenticated",
      theme: { mode: "light", preset: "warm-tactile", systemDark: false },
    }),
  },
  editorialSlateAdminDark: {
    props: {},
    layer: makeAppServicesLayer({
      url: "/showcase",
      auth: "admin",
      theme: { mode: "dark", preset: "editorial-slate", systemDark: false },
    }),
  },
  neoBrutalistUser: {
    props: {},
    layer: makeAppServicesLayer({
      url: "/showcase",
      auth: "user",
      theme: { mode: "light", preset: "neo-brutalist", systemDark: false },
    }),
  },
});
