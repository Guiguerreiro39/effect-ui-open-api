import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as Case from "@effect/ui/testing/Case";
import * as View from "@effect/ui/View";
import * as Schema from "effect/Schema";
import { AppRoute, AUTHENTICATED_NAV_LINKS, PUBLIC_NAV_LINKS } from "#shared/routing/routes";
import { AppRouteTagSchema, AppShell } from "#shared/ui/app-shell";
import { ThemeProvider, ThemeProviderLayer } from "#shared/ui/theme-provider";
import { AppToastProvider } from "#shared/ui/toast";
import { TooltipProvider } from "#shared/ui/tooltip";
import { makeAppServicesLayer } from "#test/fakes/app-layer";

const AppShellCaseProps = Schema.Struct({
  activeRouteTag: AppRouteTagSchema,
  currentPath: Schema.String,
  authenticated: Schema.Boolean,
  bodyLabel: Schema.String,
});

const AppShellCaseBody = Html.component({
  name: "AppShellCaseBody",
  props: AppShellCaseProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    AppShell(h, {
      props: {
        activeRouteTag: h.props.activeRouteTag,
        currentPath: h.props.currentPath,
        navLinks: h.props.authenticated ? AUTHENTICATED_NAV_LINKS : PUBLIC_NAV_LINKS,
      },
      slots: {
        userMenu: View.toNode(
          h.props.authenticated
            ? h.span
                .attr("data-testid", "user-menu-slot")
                .class("rounded-xl bg-surface-container px-3 py-1.5 text-sm font-semibold")
                .children("Ada Lovelace")
            : h.a
                .attr("href", AppRoute.Login.href())
                .attr("data-testid", "user-menu-slot")
                .class(
                  "rounded-xl bg-primary px-3 py-1.5 text-sm font-bold text-primary-foreground",
                )
                .children("Sign In"),
        ),
        children: View.toNode(
          h.div
            .attr("data-testid", "page-body-slot")
            .class("rounded-2xl border border-outline-variant/40 bg-card p-6 shadow-tactile")
            .children(h.props.bodyLabel),
        ),
      },
    }),
});

export const AppShellCaseHarness = Component.provide(
  Html.component({
    name: "AppShellCaseHarness",
    props: AppShellCaseProps,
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
              view: () => AppShellCaseBody(h, { props: h.props }),
            }),
          }),
      }),
  }),
  ThemeProviderLayer,
);

export const AppShellCases = Case.make(AppShellCaseHarness, {
  authenticatedDesktop: {
    props: {
      activeRouteTag: "Tasks",
      currentPath: "/tasks",
      authenticated: true,
      bodyLabel: "Tasks workspace body",
    },
    layer: makeAppServicesLayer({ url: "/tasks" }),
  },
  publicGuest: {
    props: {
      activeRouteTag: "Showcase",
      currentPath: "/showcase",
      authenticated: false,
      bodyLabel: "Public showcase body",
    },
    layer: makeAppServicesLayer({ url: "/showcase" }),
  },
  notFoundGuest: {
    props: {
      activeRouteTag: "NotFound",
      currentPath: "/missing",
      authenticated: false,
      bodyLabel: "Missing page fallback",
    },
    layer: makeAppServicesLayer({ url: "/missing" }),
  },
});
