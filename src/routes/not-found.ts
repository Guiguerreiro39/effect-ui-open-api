import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as View from "@effect/ui/View";
import * as Schema from "effect/Schema";
import { cn } from "#shared/lib/cn";
import { AppRoute, PUBLIC_NAV_LINKS } from "#shared/routing/routes";
import { AppShell } from "#shared/ui/app-shell";
import { buttonVariants } from "#shared/ui/button";
import { NotFoundView } from "#shared/ui/router-feedback";

export const NotFoundRoutePage = Html.component({
  name: "NotFoundRoutePage",
  props: Schema.Struct({
    path: Schema.String,
  }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Page Not Found")],
  view: (h) =>
    AppShell(h, {
      props: {
        activeRouteTag: "NotFound",
        currentPath: `/${h.props.path.replace(/^\/+/, "")}`,
        navLinks: PUBLIC_NAV_LINKS,
      },
      slots: {
        userMenu: View.toNode(
          h.a
            .attr("href", AppRoute.Login.href())
            .class(cn(buttonVariants({ variant: "default", size: "sm" })))
            .children("Sign In"),
        ),
        children: View.toNode(NotFoundView(h, { path: h.props.path })),
      },
    }),
});
