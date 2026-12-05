import * as Component from "@effect/ui/Component";
import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as View from "@effect/ui/View";
import * as Schema from "effect/Schema";
import { UserMenu } from "#features/auth/ui/user-menu";
import { SessionProvider } from "#shared/auth/session-provider";
import { cn } from "#shared/lib/cn";
import { AppRoute, AUTHENTICATED_NAV_LINKS, PUBLIC_NAV_LINKS } from "#shared/routing/routes";
import { AppShell } from "#shared/ui/app-shell";
import { buttonVariants } from "#shared/ui/button";
import { cardClass } from "#shared/ui/card";
import { Skeleton } from "#shared/ui/skeleton";

/**
 * Code-split `/showcase` feature bundle (`ADR-0008`).
 * Keeps showcase-only `@effect/ui-kit` primitives out of core `/`, `/tasks`, `/files`, and `/login` bundles.
 */
export const LazyShowcasePage = Component.lazy("ShowcasePage", () =>
  import("#features/showcase/ui/showcase-page").then((mod) => mod.ShowcasePage),
);

function ShowcaseBentoFallback<Msg>(h: Html.H<Msg>) {
  return h.div
    .attr("data-testid", "showcase-loading-fallback")
    .attr("aria-busy", "true")
    .attr("aria-label", "Loading showcase")
    .class("space-y-6")
    .children(
      h.div
        .class(cardClass("rounded-3xl p-6 lg:p-8 space-y-4"))
        .children(
          Skeleton(h, "h-9 w-80 max-w-full"),
          Skeleton(h, "h-5 w-xl max-w-full"),
          h.div
            .class("grid gap-3 sm:grid-cols-3 pt-2")
            .children(
              Skeleton(h, "h-28 rounded-2xl"),
              Skeleton(h, "h-28 rounded-2xl"),
              Skeleton(h, "h-28 rounded-2xl"),
            ),
        ),
      h.div
        .class("grid gap-6 lg:grid-cols-2")
        .children(
          h.div
            .class(cardClass("rounded-3xl p-6 space-y-4"))
            .children(Skeleton(h, "h-6 w-56"), Skeleton(h, "h-44 rounded-2xl")),
          h.div
            .class(cardClass("rounded-3xl p-6 space-y-4"))
            .children(Skeleton(h, "h-6 w-48"), Skeleton(h, "h-44 rounded-2xl")),
        ),
    );
}

const ShowcaseLazyOutlet = Html.component({
  name: "ShowcaseLazyOutlet",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    LazyShowcasePage(h, {
      key: "showcase-page",
      fallback: () => ShowcaseBentoFallback(h),
    }),
});

/**
 * Public `/showcase` route wrapper (`ADR-0008`, `ADR-0010`):
 * Renders `AppShell` eagerly (session-aware `UserMenu` or `Sign In` `Named Slot` +
 * working `ThemeSwitcher`) around `LazyShowcasePage` with a `<Skeleton>` Bento grid
 * fallback so header chrome never flashes.
 */
export const ShowcaseRoutePage = Html.component({
  name: "ShowcaseRoutePage",
  model: Schema.Null,
  message: Schema.Never,
  reads: { session: SessionProvider },
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Design System Showcase")],
  view: (h) => {
    const isAuthenticated = h.reads.session.session !== null;
    return AppShell(h, {
      props: {
        activeRouteTag: "Showcase",
        currentPath: AppRoute.Showcase.href(),
        navLinks: isAuthenticated ? AUTHENTICATED_NAV_LINKS : PUBLIC_NAV_LINKS,
      },
      slots: {
        userMenu: View.toNode(
          isAuthenticated
            ? UserMenu(h, {})
            : h.a
                .attr("href", AppRoute.Login.href())
                .class(cn(buttonVariants({ variant: "default", size: "sm" })))
                .children("Sign In"),
        ),
        children: View.toNode(ShowcaseLazyOutlet(h, { key: "showcase-outlet" })),
      },
    });
  },
});
