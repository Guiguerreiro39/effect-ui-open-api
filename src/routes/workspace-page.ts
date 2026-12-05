import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as View from "@effect/ui/View";
import * as Schema from "effect/Schema";
import { ArrowRight, CheckSquare, FolderUp, Layers, ShieldCheck } from "lucide";
import { UserMenu } from "#features/auth/ui/user-menu";
import { SessionProvider } from "#shared/auth/session-provider";
import { cn } from "#shared/lib/cn";
import { AppRoute, AUTHENTICATED_NAV_LINKS, PUBLIC_NAV_LINKS } from "#shared/routing/routes";
import { AppShell } from "#shared/ui/app-shell";
import { buttonVariants } from "#shared/ui/button";
import { cardClass } from "#shared/ui/card";
import { Icon } from "#shared/ui/icon";
import { ThemeProvider } from "#shared/ui/theme-provider";

const ROUTE_COPY: Record<
  "Home" | "Tasks" | "Files" | "Showcase",
  { readonly title: string; readonly summary: string }
> = {
  Home: {
    title: "Effect UI OpenAPI Workspace",
    summary:
      "Zero-React Effect v4 starter with OKLCH Design Tokens, two-phase SSR hydration, and pure Layer dependency injection.",
  },
  Tasks: {
    title: "Tasks",
    summary: "Realtime SSE Live Query workspace powered by Effect Streams and TEA state.",
  },
  Files: {
    title: "Files",
    summary: "Direct and three-step Presigned Upload pipeline with streaming progress.",
  },
  Showcase: {
    title: "Design System Showcase",
    summary: "Interactive Warm Tactile Studio tokens, presets, and @effect/ui-kit catalog.",
  },
};

export const WorkspaceBody = Html.component({
  name: "WorkspaceBody",
  props: Schema.Struct({
    activeRouteTag: Schema.Literals(["Home", "Tasks", "Files", "Showcase"]),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { provider: ThemeProvider },
}).make({
  init: () => null,
  update: ($) => $.model,
  head: ({ props }) => [Head.title(ROUTE_COPY[props.activeRouteTag].title)],
  view: (h) => {
    const copy = ROUTE_COPY[h.props.activeRouteTag];
    const theme = h.reads.provider;

    return h.div.class("space-y-8").children(
      h.section
        .class(cardClass("rounded-3xl p-8 space-y-5"))
        .children(
          h.div
            .class("space-y-3 max-w-2xl")
            .children(
              h.h1
                .class("text-headline-xl text-foreground font-display text-balance")
                .children(copy.title),
              h.p.class("text-body-lg text-on-surface-variant text-pretty").children(copy.summary),
            ),
          h.div
            .class("flex flex-wrap items-center gap-3 pt-1")
            .children(
              h.span
                .class(
                  "inline-flex items-center gap-2 rounded-xl bg-secondary-container px-3 py-1.5 text-label-md text-on-secondary-container",
                )
                .children(
                  Icon(h, ShieldCheck, { className: "size-3.5" }),
                  `Preset: ${theme.preset}`,
                ),
              h.span
                .class(
                  "inline-flex items-center gap-2 rounded-xl bg-info-container px-3 py-1.5 text-label-md text-on-info-container",
                )
                .children(`Mode: ${theme.mode} (${theme.resolved})`),
            ),
        ),
      h.section
        .attr("aria-label", "Workspace destinations")
        .class("grid gap-5 md:grid-cols-3")
        .children(
          h.a
            .attr("href", AppRoute.Tasks.href())
            .class(
              "group flex flex-col justify-between gap-4 rounded-2xl border border-outline-variant/40 bg-card p-6 text-card-foreground interactive-tactile focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
            )
            .children(
              h.div
                .class("space-y-2")
                .children(
                  h.span
                    .class(
                      "inline-flex size-10 items-center justify-center rounded-xl bg-primary-fixed text-primary",
                    )
                    .children(Icon(h, CheckSquare, { className: "size-5" })),
                  h.h2.class("text-title-md text-foreground font-display").children("Tasks"),
                  h.p
                    .class("text-body-sm text-on-surface-variant")
                    .children("Live SSE task synchronization with pure TEA optimistic updates."),
                ),
              h.span
                .class("inline-flex items-center gap-1.5 text-sm font-semibold text-primary")
                .children("Open Tasks", Icon(h, ArrowRight, { className: "size-4" })),
            ),
          h.a
            .attr("href", AppRoute.Files.href())
            .class(
              "group flex flex-col justify-between gap-4 rounded-2xl border border-outline-variant/40 bg-card p-6 text-card-foreground interactive-tactile focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
            )
            .children(
              h.div
                .class("space-y-2")
                .children(
                  h.span
                    .class(
                      "inline-flex size-10 items-center justify-center rounded-xl bg-secondary-container text-on-secondary-container",
                    )
                    .children(Icon(h, FolderUp, { className: "size-5" })),
                  h.h2.class("text-title-md text-foreground font-display").children("Files"),
                  h.p
                    .class("text-body-sm text-on-surface-variant")
                    .children("Streaming multipart and three-step presigned storage uploads."),
                ),
              h.span
                .class("inline-flex items-center gap-1.5 text-sm font-semibold text-primary")
                .children("Open Files", Icon(h, ArrowRight, { className: "size-4" })),
            ),
          h.a
            .attr("href", AppRoute.Showcase.href())
            .class(
              "group flex flex-col justify-between gap-4 rounded-2xl border border-outline-variant/40 bg-card p-6 text-card-foreground interactive-tactile focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
            )
            .children(
              h.div
                .class("space-y-2")
                .children(
                  h.span
                    .class(
                      "inline-flex size-10 items-center justify-center rounded-xl bg-tertiary-fixed text-on-tertiary-container",
                    )
                    .children(Icon(h, Layers, { className: "size-5" })),
                  h.h2.class("text-title-md text-foreground font-display").children("Showcase"),
                  h.p
                    .class("text-body-sm text-on-surface-variant")
                    .children("Inspect all three OKLCH Theme Presets and UI primitives live."),
                ),
              h.span
                .class("inline-flex items-center gap-1.5 text-sm font-semibold text-primary")
                .children("Explore Showcase", Icon(h, ArrowRight, { className: "size-4" })),
            ),
        ),
    );
  },
});

/**
 * Public `/showcase` route wrapper with session-aware `AppShell` slots (`ADR-0010`):
 * - Authenticated: 4-link nav + `UserMenu`
 * - Guest: `[Showcase]` nav + `Sign In` button
 */
export const ShowcaseRoutePage = Html.component({
  name: "ShowcaseRoutePage",
  model: Schema.Null,
  message: Schema.Never,
  reads: { session: SessionProvider },
}).make({
  init: () => null,
  update: ($) => $.model,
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
        children: View.toNode(
          WorkspaceBody(h, {
            key: "/showcase",
            props: { activeRouteTag: "Showcase" },
          }),
        ),
      },
    });
  },
});
