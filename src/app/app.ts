import * as Component from "@effect/ui/Component";
import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as Router from "@effect/ui/Router";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Schema from "effect/Schema";
import { NotFoundRoutePage } from "#routes/not-found";
import { WorkspaceRoutePage } from "#routes/workspace-page";
import { AppRoute } from "#shared/routing/routes";
import { RouteErrorView } from "#shared/ui/router-feedback";
import { ThemeProvider, ThemeProviderLayer } from "#shared/ui/theme-provider";
import { AppToastProvider } from "#shared/ui/toast";
import { TooltipProvider } from "#shared/ui/tooltip";

export const AppProps = Schema.Struct({
  route: AppRoute,
});
export type AppProps = typeof AppProps.Type;

const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
});

const AppRouterView = Html.component({
  name: "AppRouterView",
  props: AppProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    AppRoute.match(h.props.route, {
      NotFound: ({ params }) =>
        NotFoundRoutePage(h, {
          key: `not-found:${params["*"]}`,
          props: { path: params["*"] },
          fallback: () => RouteErrorView(h, {}),
        }),
      Home: (route) =>
        WorkspaceRoutePage(h, {
          key: AppRoute.printPath(route),
          props: { activeRouteTag: "Home", currentPath: AppRoute.printPath(route) },
          fallback: () => RouteErrorView(h, {}),
        }),
      Tasks: (route) =>
        WorkspaceRoutePage(h, {
          key: AppRoute.printPath(route),
          props: { activeRouteTag: "Tasks", currentPath: AppRoute.printPath(route) },
          fallback: () => RouteErrorView(h, {}),
        }),
      Files: (route) =>
        WorkspaceRoutePage(h, {
          key: AppRoute.printPath(route),
          props: { activeRouteTag: "Files", currentPath: AppRoute.printPath(route) },
          fallback: () => RouteErrorView(h, {}),
        }),
      Login: (route) =>
        WorkspaceRoutePage(h, {
          key: AppRoute.printPath(route),
          props: { activeRouteTag: "Login", currentPath: AppRoute.printPath(route) },
          fallback: () => RouteErrorView(h, {}),
        }),
      Showcase: (route) =>
        WorkspaceRoutePage(h, {
          key: AppRoute.printPath(route),
          props: { activeRouteTag: "Showcase", currentPath: AppRoute.printPath(route) },
          fallback: () => RouteErrorView(h, {}),
        }),
    }),
});

/**
 * Unprovided root component mounting the canonical `Shared Owner` hierarchy:
 * `ThemeProvider` -> `ToastProvider` (+ `ToasterRelay`) -> `TooltipProvider` -> routed view.
 */
export const AppNoDeps = Html.component({
  name: "App",
  props: AppProps,
  model: Schema.Struct({
    route: AppRoute,
  }),
  message: AppMessage,
}).make({
  init: ({ props }) => ({ route: props.route }),
  update: {
    ChangedRoute: ($, { route }) => $.set({ route }),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
  ],
  head: () => [Head.titleTemplate((title) => `${title} · Effect UI Studio`)],
  view: (h, model) =>
    ThemeProvider(h, {
      view: () =>
        AppToastProvider(h, {
          children: TooltipProvider(h, {
            view: () => AppRouterView(h, { props: { route: model.route } }),
          }),
        }),
    }),
});

export const App = Component.provide(AppNoDeps, ThemeProviderLayer);
