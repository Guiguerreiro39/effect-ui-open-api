import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as Schema from "effect/Schema";
import { ArrowRight, CheckSquare, FolderUp, Layers, ShieldCheck } from "lucide";
import { ProfileCard } from "#features/auth/ui/profile-card";
import { SessionProvider } from "#shared/auth/session-provider";
import { AppRoute } from "#shared/routing/routes";
import { badgeClass } from "#shared/ui/badge";
import { Can } from "#shared/ui/can";
import { cardClass } from "#shared/ui/card";
import { Icon } from "#shared/ui/icon";
import { ThemeProvider } from "#shared/ui/theme-provider";

/**
 * Authenticated Dashboard route (`/`, `ADR-0010`).
 * Combines the workspace header, RBAC-aware quick-launch destination cards (`Tasks`, `Files`,
 * `Showcase`), and the interactive `ProfileCard` (`GET/PATCH /api/v1/me`).
 */
export const HomeRoutePage = Html.component({
  name: "HomeRoutePage",
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    session: SessionProvider,
    theme: ThemeProvider,
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Dashboard")],
  view: (h) => {
    const user = h.reads.session.user;
    const theme = h.reads.theme;
    const greetingName = user?.name ?? "Workspace Member";

    return h.div.class("space-y-8").children(
      h.section
        .class(cardClass("rounded-3xl p-6 sm:p-8 space-y-5"))
        .children(
          h.div
            .class("space-y-2.5 max-w-2xl")
            .children(
              h.h1
                .class("text-headline-xl text-foreground font-display text-balance")
                .children(`Welcome back, ${greetingName}`),
              h.p
                .class("text-body-lg text-on-surface-variant text-pretty")
                .children(
                  "Jump into realtime tasks, streaming file uploads, or the live OKLCH design system showcase.",
                ),
            ),
          h.div
            .class("flex flex-wrap items-center gap-2.5 pt-1")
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
      h.div.class("grid gap-6 lg:grid-cols-12 items-start").children(
        h.section
          .attr("aria-label", "Workspace quick launch")
          .class("lg:col-span-7 space-y-4")
          .children(
            h.div
              .class("space-y-1 px-1")
              .children(
                h.h2
                  .class("text-headline-md text-foreground font-display text-balance")
                  .children("Workspace Destinations"),
                h.p
                  .class("text-body-sm text-on-surface-variant text-pretty")
                  .children("Open a reference feature slice or inspect shared UI primitives."),
              ),
            h.div.class("grid gap-4").children(
              h.a
                .attr("href", AppRoute.Tasks.href())
                .class(
                  "group flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-outline-variant/40 bg-card p-5 text-card-foreground interactive-tactile focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
                )
                .children(
                  h.div.class("flex items-start gap-4 min-w-0").children(
                    h.span
                      .class(
                        "inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-fixed text-primary",
                      )
                      .children(Icon(h, CheckSquare, { className: "size-5" })),
                    h.div.class("min-w-0 space-y-1").children(
                      h.div.class("flex flex-wrap items-center gap-2").children(
                        h.h3.class("text-title-md text-foreground font-display").children("Tasks"),
                        Can(h, {
                          permission: { task: ["read:any"] },
                          children: () =>
                            h.span.class(badgeClass("tertiary")).children("All workspaces"),
                          fallback: () =>
                            h.span.class(badgeClass("secondary")).children("Own tasks"),
                        }),
                      ),
                      h.p
                        .class("text-body-sm text-on-surface-variant text-pretty")
                        .children(
                          "Live SSE task synchronization with cursor pagination and pure TEA optimistic updates.",
                        ),
                    ),
                  ),
                  h.span
                    .class(
                      "inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-primary",
                    )
                    .children("Open Tasks", Icon(h, ArrowRight, { className: "size-4" })),
                ),
              h.a
                .attr("href", AppRoute.Files.href())
                .class(
                  "group flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-outline-variant/40 bg-card p-5 text-card-foreground interactive-tactile focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
                )
                .children(
                  h.div.class("flex items-start gap-4 min-w-0").children(
                    h.span
                      .class(
                        "inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-secondary-container text-on-secondary-container",
                      )
                      .children(Icon(h, FolderUp, { className: "size-5" })),
                    h.div.class("min-w-0 space-y-1").children(
                      h.div.class("flex flex-wrap items-center gap-2").children(
                        h.h3.class("text-title-md text-foreground font-display").children("Files"),
                        Can(h, {
                          permission: { file: ["read:any"] },
                          children: () =>
                            h.span.class(badgeClass("tertiary")).children("All workspaces"),
                          fallback: () =>
                            h.span.class(badgeClass("secondary")).children("Own files"),
                        }),
                      ),
                      h.p
                        .class("text-body-sm text-on-surface-variant text-pretty")
                        .children(
                          "Direct multipart and three-step presigned object storage uploads with progress tracking.",
                        ),
                    ),
                  ),
                  h.span
                    .class(
                      "inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-primary",
                    )
                    .children("Open Files", Icon(h, ArrowRight, { className: "size-4" })),
                ),
              h.a
                .attr("href", AppRoute.Showcase.href())
                .class(
                  "group flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-outline-variant/40 bg-card p-5 text-card-foreground interactive-tactile focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
                )
                .children(
                  h.div
                    .class("flex items-start gap-4 min-w-0")
                    .children(
                      h.span
                        .class(
                          "inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-tertiary-fixed text-on-tertiary-container",
                        )
                        .children(Icon(h, Layers, { className: "size-5" })),
                      h.div
                        .class("min-w-0 space-y-1")
                        .children(
                          h.h3
                            .class("text-title-md text-foreground font-display")
                            .children("Showcase"),
                          h.p
                            .class("text-body-sm text-on-surface-variant text-pretty")
                            .children(
                              "Inspect all three OKLCH Theme Presets, typography scale, and @effect/ui-kit components live.",
                            ),
                        ),
                    ),
                  h.span
                    .class(
                      "inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-primary",
                    )
                    .children("Explore Showcase", Icon(h, ArrowRight, { className: "size-4" })),
                ),
            ),
          ),
        h.div.class("lg:col-span-5").children(ProfileCard(h, {})),
      ),
    );
  },
});
