import * as BrowserHost from "@effect/ui/html/BrowserHost";
import * as BrowserRouter from "@effect/ui/html/BrowserRouter";
import * as HtmlHydrate from "@effect/ui/html/HtmlHydrate";
import type * as Renderer from "@effect/ui/Renderer";
import * as Router from "@effect/ui/Router";
import { Toaster } from "@effect/ui-kit/Toaster";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { App } from "#app/app";
import { AuthClient } from "#shared/api/auth-client";
import { AuthSessionQuery } from "#shared/api/auth-session-query";
import { ApiClient } from "#shared/api/client";
import { ApiHttpClient } from "#shared/api/http-client";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { UploadFileRegistry } from "#shared/api/upload-file-registry";
import { UploadTransport } from "#shared/api/upload-transport";
import { Authorization } from "#shared/auth/rbac";
import { ClientConfig } from "#shared/config/client";
import { BrowserDownload } from "#shared/lib/browser-download";
import { ThemeStorage } from "#shared/lib/theme";
import {
  browserErrorListenersLayer,
  consoleErrorReporterLayer,
  effectUiCrashLoggerLayer,
  queryProblemsLoggerLayer,
} from "#shared/observability/error-reporting";
import { slowPhasesMetricsLayer } from "#shared/observability/metrics";
import { makeBrowserOtlpLayer } from "#shared/observability/otlp";
import { SessionTelemetry } from "#shared/observability/telemetry-user";
import { AppRoute } from "#shared/routing/routes";

function readDehydratedState(): Renderer.State | undefined {
  const script = document.getElementById("state");
  if (!script?.textContent) {
    return undefined;
  }
  try {
    return JSON.parse(script.textContent) as Renderer.State;
  } catch {
    return undefined;
  }
}

const ClientConfigLive = ClientConfig.layerBrowser.pipe(Layer.orDie);
const RouterLive = BrowserRouter.layer({ routes: AppRoute });
const SessionTelemetryLive = SessionTelemetry.live;
const UnauthorizedHandlerLive = UnauthorizedHandler.live;
const ApiHttpClientLive = ApiHttpClient.layerBrowser.pipe(Layer.provide(ClientConfigLive));
const ApiClientLive = ApiClient.layer.pipe(
  Layer.provide(ApiHttpClientLive),
  Layer.provide(UnauthorizedHandlerLive),
);
const AuthClientLive = AuthClient.layer.pipe(Layer.provide(ApiHttpClientLive));
const AuthSessionQueryLive = AuthSessionQuery.layer.pipe(Layer.provide(AuthClientLive));
const UploadTransportLive = UploadTransport.layerBrowser.pipe(
  Layer.provide(ClientConfigLive),
  Layer.provide(UnauthorizedHandlerLive),
);

const Tier1LoggersLive = effectUiCrashLoggerLayer.pipe(
  Layer.provideMerge(makeBrowserOtlpLayer().pipe(Layer.provide(ClientConfigLive))),
);

const Tier1ObservabilityLive = Layer.mergeAll(Tier1LoggersLive, slowPhasesMetricsLayer);

const Tier2ObservabilityLive: Layer.Layer<
  never,
  never,
  ClientConfig | SessionTelemetry | Router.Router
> = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ClientConfig;
    const hasSentry = Option.isSome(config.sentryDsn);
    const hasDatadog = Option.isSome(config.ddClientToken);

    if (!hasSentry && !hasDatadog) {
      return consoleErrorReporterLayer();
    }

    const adapterLayers: Array<
      Layer.Layer<never, never, ClientConfig | SessionTelemetry | Router.Router>
    > = [];

    if (hasSentry) {
      const sentryModule = yield* Effect.promise(
        () => import("#shared/observability/sentry-adapter"),
      );
      adapterLayers.push(sentryModule.makeSentryBrowserLayer());
    }

    if (hasDatadog) {
      const datadogModule = yield* Effect.promise(
        () => import("#shared/observability/datadog-adapter"),
      );
      adapterLayers.push(datadogModule.makeDatadogBrowserLayer());
    }

    return adapterLayers.reduce((acc, next) => next.pipe(Layer.provideMerge(acc)));
  }),
);

const BaseBrowserLayer = Layer.mergeAll(
  RouterLive,
  ThemeStorage.layerBrowser,
  Toaster.layer,
  ClientConfigLive,
  SessionTelemetryLive,
  UnauthorizedHandlerLive,
  ApiHttpClientLive,
  ApiClientLive,
  AuthClientLive,
  AuthSessionQueryLive,
  Authorization.layer,
  UploadTransportLive,
  UploadFileRegistry.layer,
  BrowserDownload.layerBrowser,
  Tier1ObservabilityLive,
);

const BrowserCompositionRoot = Layer.mergeAll(
  browserErrorListenersLayer,
  queryProblemsLoggerLayer,
).pipe(Layer.provideMerge(Tier2ObservabilityLive), Layer.provideMerge(BaseBrowserLayer));

const program = Effect.gen(function* () {
  const container = document.getElementById("app");
  if (!container) {
    return yield* Effect.die(new Error("Missing #app mount container."));
  }

  const state = readDehydratedState();
  if (state !== undefined) {
    const props = yield* HtmlHydrate.decodeProps(App, state).pipe(
      Effect.catch(() => Router.props(AppRoute)),
    );
    const root = yield* HtmlHydrate.hydrateEffect(App, props, container, state);
    yield* root.adopted;
    return yield* Effect.never;
  }

  yield* Layer.build(BrowserHost.mount(App, Router.props(AppRoute), container));
  return yield* Effect.never;
}).pipe(Effect.scoped, Effect.provide(BrowserCompositionRoot));

Effect.runFork(program);
