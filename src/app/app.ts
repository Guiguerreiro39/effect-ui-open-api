import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as Router from "@effect/ui/Router";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { LoggedInShell } from "#routes/logged-in-shell";
import { LoginRoutePage } from "#routes/login";
import { NotFoundRoutePage } from "#routes/not-found";
import { ShowcaseRoutePage } from "#routes/workspace-page";
import {
  SessionProvider,
  SessionProviderLayer,
  SessionSharedState,
} from "#shared/auth/session-provider";
import { guardRoute } from "#shared/routing/guards";
import { AppRoute } from "#shared/routing/routes";
import { RouteErrorView } from "#shared/ui/router-feedback";
import { Spinner } from "#shared/ui/spinner";
import { ThemeProvider, ThemeProviderLayer } from "#shared/ui/theme-provider";
import { AppToastProvider } from "#shared/ui/toast";
import { TooltipProvider } from "#shared/ui/tooltip";

export const AppProps = Schema.Struct({
  route: AppRoute,
});
export type AppProps = typeof AppProps.Type;

const AppRouterMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ChangedSession: { state: SessionSharedState },
});

/**
 * Single-source reactive router and auth guard host (`ADR-0003`, `ADR-0010`).
 * Mounted directly inside `SessionProvider`, evaluates host-agnostic `guardRoute(route, session)`
 * on route and session transitions, and keys `LoggedInShell` by `session.user.id`.
 */
const AppRouterView = Html.component({
  name: "AppRouterView",
  props: AppProps,
  model: Schema.Struct({
    route: AppRoute,
  }),
  message: AppRouterMessage,
  reads: {
    session: {
      owner: SessionProvider,
      onChange: (state) => AppRouterMessage.ChangedSession({ state }),
    },
  },
}).make({
  init: ({ props }) => ({ route: props.route }),
  update: {
    ChangedRoute: ($, { route }) => {
      const sessionState = $.reads.session;
      if (sessionState.status === "loading") {
        return $.set({ route });
      }
      const decision = guardRoute(route, sessionState.session);
      if (decision._tag === "Redirect") {
        return $.set({ route: decision.to }).run(
          Router.replace(AppRoute, decision.to).pipe(Command.asNoop),
        );
      }
      return $.set({ route });
    },
    ChangedSession: ($, { state }) => {
      if (state.status === "loading") {
        return $.model;
      }

      if (state.session === null && state.lastTransition === "sign-out") {
        if ($.model.route._tag !== "Login") {
          const loginRoute = AppRoute.Login({ search: {} });
          return $.set({ route: loginRoute }).run(
            Router.replace(AppRoute, loginRoute).pipe(Command.asNoop),
          );
        }
        return $.model;
      }

      const decision = guardRoute($.model.route, state.session);
      if (decision._tag === "Redirect") {
        return $.set({ route: decision.to }).run(
          Router.replace(AppRoute, decision.to).pipe(Command.asNoop),
        );
      }
      return $.model;
    },
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppRouterMessage.ChangedRoute({ route })),
  ],
  view: (h, model) => {
    const activeSession = h.reads.session.session;

    const renderProtected = (
      route: typeof AppRoute.Type & { readonly _tag: "Home" | "Tasks" | "Files" },
    ) => {
      if (activeSession === null) {
        return h.div
          .class(
            "min-h-screen flex items-center justify-center gap-2.5 bg-background text-body-sm text-on-surface-variant",
          )
          .children(Spinner(h, { className: "size-5 text-primary" }), "Checking session…");
      }
      return LoggedInShell(h, {
        key: activeSession.user.id,
        props: { route },
        fallback: () => RouteErrorView(h, {}),
      });
    };

    return AppRoute.match(model.route, {
      Home: (route) => renderProtected(route),
      Tasks: (route) => renderProtected(route),
      Files: (route) => renderProtected(route),
      Login: () =>
        LoginRoutePage(h, {
          key: "login",
          fallback: () => RouteErrorView(h, {}),
        }),
      Showcase: () =>
        ShowcaseRoutePage(h, {
          key: "showcase",
          fallback: () => RouteErrorView(h, {}),
        }),
      NotFound: ({ params }) =>
        NotFoundRoutePage(h, {
          key: `not-found:${params["*"]}`,
          props: { path: params["*"] },
          fallback: () => RouteErrorView(h, {}),
        }),
    });
  },
});

/**
 * Unprovided root component mounting the canonical `Shared Owner` hierarchy (`ADR-0005`):
 * `ThemeProvider` -> `ToastProvider` (+ `ToasterRelay`) -> `TooltipProvider` -> `SessionProvider` -> routed view.
 */
export const AppNoDeps = Html.component({
  name: "App",
  props: AppProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.titleTemplate((title) => `${title} · Effect UI Studio`)],
  view: (h) =>
    ThemeProvider(h, {
      view: () =>
        AppToastProvider(h, {
          children: TooltipProvider(h, {
            view: () =>
              SessionProvider(h, {
                view: () => AppRouterView(h, { props: { route: h.props.route } }),
              }),
          }),
        }),
    }),
});

export const App = Component.provide(
  AppNoDeps,
  Layer.mergeAll(ThemeProviderLayer, SessionProviderLayer),
);
