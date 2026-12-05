import * as Html from "@effect/ui/html/Html";
import * as Router from "@effect/ui/Router";
import * as Subscription from "@effect/ui/Subscription";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Menu as MenuIcon, Sparkles, X } from "lucide";
import { cn } from "#shared/lib/cn";
import { AppRoute } from "#shared/routing/routes";
import { Button } from "#shared/ui/button";
import { Icon } from "#shared/ui/icon";
import {
  Sheet,
  SheetEvents,
  sheetBackdropClass,
  sheetPopupClass,
  sheetViewportClass,
} from "#shared/ui/sheet";
import { ThemeSwitcher } from "#shared/ui/theme-switcher";

export const AppRouteTagSchema = Schema.Literals([
  "Home",
  "Tasks",
  "Files",
  "Login",
  "Showcase",
  "NotFound",
]);
export type AppRouteTag = typeof AppRouteTagSchema.Type;

export const AppShellNavLinkSchema = Schema.Struct({
  id: Schema.Literals(["Home", "Tasks", "Files", "Showcase"]),
  label: Schema.String,
  href: Schema.String,
});
export type AppShellNavLink = typeof AppShellNavLinkSchema.Type;

export const AppShellProps = Schema.Struct({
  activeRouteTag: AppRouteTagSchema,
  currentPath: Schema.String,
  navLinks: Schema.Array(AppShellNavLinkSchema),
});
export type AppShellProps = typeof AppShellProps.Type;

const AppShellMessage = UiSchema.TaggedEnum({
  RequestedOpenMobileNav: {},
  RequestedCloseMobileNav: {},
  ClickedMobileNavLink: {},
  ChangedRoute: {},
});

const routerChangeSubscription = Subscription.make(
  "shared/app-shell/route-changes",
  Stream.unwrap(
    Router.Router.use((router) =>
      Effect.succeed(
        router.changes.pipe(
          Stream.drop(1),
          Stream.map(() => AppShellMessage.ChangedRoute()),
        ),
      ),
    ),
  ),
);

/**
 * Shared responsive application chrome with desktop navigation, a mobile `Sheet`/`Drawer`
 * nav menu (auto-closing on link click or route change), `ThemeSwitcher`, and `Named Slot`s
 * (`userMenu`, `children`).
 */
export const AppShell = Html.component({
  name: "AppShell",
  props: AppShellProps,
  model: Schema.Struct({
    mobileNavOpen: Schema.Boolean,
    openedAtPath: Schema.NullOr(Schema.String),
  }),
  message: AppShellMessage,
  slots: ["userMenu", "children"],
}).make({
  init: () => ({
    mobileNavOpen: false,
    openedAtPath: null,
  }),
  update: {
    RequestedOpenMobileNav: ($) =>
      $.set({
        mobileNavOpen: true,
        openedAtPath: $.props.currentPath,
      }),
    RequestedCloseMobileNav: ($) =>
      $.set({
        mobileNavOpen: false,
        openedAtPath: null,
      }),
    ClickedMobileNavLink: ($) =>
      $.set({
        mobileNavOpen: false,
        openedAtPath: null,
      }),
    ChangedRoute: ($) =>
      $.set({
        mobileNavOpen: false,
        openedAtPath: null,
      }),
  },
  subscriptions: ({ model }) => (model.mobileNavOpen ? [routerChangeSubscription] : []),
  view: (h, model) => {
    const drawerOpen = model.mobileNavOpen && model.openedAtPath === h.props.currentPath;
    const activeTag = h.props.activeRouteTag;

    return h.div.class("min-h-screen flex flex-col bg-background text-foreground").children(
      h.a
        .attr("href", "#main-content")
        .class(
          "sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-primary-foreground focus:shadow-tactile",
        )
        .children("Skip to main content"),
      h.header
        .class(
          "sticky top-0 z-40 border-b border-outline-variant/40 bg-surface/90 backdrop-blur-md",
        )
        .children(
          h.div
            .class(
              "mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8",
            )
            .children(
              h.div.class("flex items-center gap-6 min-w-0").children(
                h.a
                  .attr("href", AppRoute.Home.href())
                  .class(
                    "inline-flex items-center gap-2.5 rounded-xl py-1 text-foreground font-display text-base font-bold tracking-tight focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
                  )
                  .children(
                    h.span
                      .class(
                        "inline-flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs",
                      )
                      .children(Icon(h, Sparkles, { className: "size-4" })),
                    h.span.attr("translate", "no").children("Effect UI Studio"),
                  ),
                h.nav
                  .attr("aria-label", "Primary navigation")
                  .class("hidden md:flex items-center gap-1")
                  .children(
                    ...h.props.navLinks.map((link) => {
                      const isActive = activeTag === link.id;
                      return h.a
                        .key(link.id)
                        .attr("href", link.href)
                        .attr("aria-current", isActive ? "page" : undefined)
                        .class(
                          cn(
                            "px-3 py-2 text-sm transition-[color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35 rounded-t-lg",
                            isActive
                              ? "border-b-2 border-primary font-semibold text-foreground"
                              : "border-b-2 border-transparent text-on-surface-variant hover:text-foreground",
                          ),
                        )
                        .children(link.label);
                    }),
                  ),
              ),
              h.div.class("flex items-center gap-2.5 shrink-0").children(
                ThemeSwitcher(h, {}),
                h.div.class("flex items-center").children(h.slots.userMenu),
                Sheet(h, {
                  props: {
                    open: drawerOpen,
                    swipeDirection: "right",
                  },
                  onEmit: (event) =>
                    SheetEvents.match(event, {
                      RequestedOpen: () => AppShellMessage.RequestedOpenMobileNav(),
                      RequestedClose: () => AppShellMessage.RequestedCloseMobileNav(),
                      Settled: () => undefined,
                      Snapped: () => undefined,
                    }),
                  view: (sheet) =>
                    h.div.class("md:hidden inline-flex").children(
                      Button(h, {
                        element: sheet.trigger(h.button),
                        variant: "outline",
                        size: "icon",
                      })
                        .attr("aria-label", "Open navigation menu")
                        .children(Icon(h, MenuIcon, { className: "size-4" })),
                      sheet.mounted &&
                        sheet.portal(h.div)?.children(
                          sheet.backdrop(h.div.class(sheetBackdropClass())),
                          sheet.viewport(h.div.class(sheetViewportClass())).children(
                            sheet
                              .popup(
                                h.div
                                  .attr("data-testid", "mobile-nav-drawer")
                                  .class(sheetPopupClass("right")),
                              )
                              .children(
                                h.div.class("flex items-center justify-between gap-2").children(
                                  sheet
                                    .title(h.h2.class("text-title-md text-foreground font-display"))
                                    .children("Navigation"),
                                  Button(h, {
                                    element: sheet.close(h.button),
                                    variant: "ghost",
                                    size: "icon",
                                  })
                                    .attr("aria-label", "Close navigation menu")
                                    .children(Icon(h, X, { className: "size-4" })),
                                ),
                                sheet
                                  .description(h.p.class("text-body-sm text-on-surface-variant"))
                                  .children("Jump to a workspace view."),
                                h.nav
                                  .attr("aria-label", "Mobile navigation")
                                  .class("flex flex-col gap-1.5 pt-2")
                                  .children(
                                    ...h.props.navLinks.map((link) => {
                                      const isActive = activeTag === link.id;
                                      return h.a
                                        .key(`mobile-${link.id}`)
                                        .attr("href", link.href)
                                        .attr("aria-current", isActive ? "page" : undefined)
                                        .on("click", AppShellMessage.ClickedMobileNavLink())
                                        .class(
                                          cn(
                                            "flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
                                            isActive
                                              ? "bg-primary-fixed text-foreground font-semibold"
                                              : "text-on-surface-variant hover:bg-surface-container hover:text-foreground",
                                          ),
                                        )
                                        .children(link.label);
                                    }),
                                  ),
                              ),
                          ),
                        ),
                    ),
                }),
              ),
            ),
        ),
      h.main
        .attr("id", "main-content")
        .class("mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8")
        .children(h.slots.children),
    );
  },
});
