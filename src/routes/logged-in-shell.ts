import * as Html from "@effect/ui/html/Html";
import * as View from "@effect/ui/View";
import * as Schema from "effect/Schema";
import { UserMenu } from "#features/auth/ui/user-menu";
import { HomeRoutePage } from "#routes/home";
import { TasksRoutePage } from "#routes/tasks";
import { WorkspaceBody } from "#routes/workspace-page";
import { AppRoute, AUTHENTICATED_NAV_LINKS, ProtectedRoute } from "#shared/routing/routes";
import { AppShell } from "#shared/ui/app-shell";
import { RouteErrorView } from "#shared/ui/router-feedback";

export const LoggedInShellProps = Schema.Struct({
  route: ProtectedRoute,
});
export type LoggedInShellProps = typeof LoggedInShellProps.Type;

/**
 * Authenticated layout shell mounted by `App` with `key: session.user.id` (`ADR-0003`, `ADR-0010`).
 * Keying by `session.user.id` guarantees complete component-tree teardown on sign-out,
 * `401` session expiry, or cross-account switches so no feature state leaks across users.
 */
export const LoggedInShell = Html.component({
  name: "LoggedInShell",
  props: LoggedInShellProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const route = h.props.route;
    const currentPath = AppRoute.printPath(route);

    return AppShell(h, {
      props: {
        activeRouteTag: route._tag,
        currentPath,
        navLinks: AUTHENTICATED_NAV_LINKS,
      },
      slots: {
        userMenu: View.toNode(UserMenu(h, {})),
        children:
          route._tag === "Home"
            ? View.toNode(
                HomeRoutePage(h, {
                  key: "home",
                  fallback: () => RouteErrorView(h, {}),
                }),
              )
            : route._tag === "Tasks"
              ? View.toNode(
                  TasksRoutePage(h, {
                    key: "tasks",
                    props: {
                      ...(route.search.cursor !== undefined ? { cursor: route.search.cursor } : {}),
                      ...(route.search.limit !== undefined ? { limit: route.search.limit } : {}),
                      ...(route.search.scope !== undefined ? { scope: route.search.scope } : {}),
                      ...(route.search.userId !== undefined ? { userId: route.search.userId } : {}),
                      ...(route.search.status !== undefined ? { status: route.search.status } : {}),
                    },
                    fallback: () => RouteErrorView(h, {}),
                  }),
                )
              : View.toNode(
                  WorkspaceBody(h, {
                    key: currentPath,
                    props: { activeRouteTag: route._tag },
                    fallback: () => RouteErrorView(h, {}),
                  }),
                ),
      },
    });
  },
});
