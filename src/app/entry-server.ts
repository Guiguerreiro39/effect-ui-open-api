import * as HtmlServer from "@effect/ui/html/HtmlServer";
import * as MessageLog from "@effect/ui/MessageLog";
import * as Router from "@effect/ui/Router";
import { Toaster } from "@effect/ui-kit/Toaster";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as Exit from "effect/Exit";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpMiddleware from "effect/http/HttpMiddleware";
import * as HttpRouter from "effect/http/HttpRouter";
import type * as HttpServerError from "effect/http/HttpServerError";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Socket from "effect/socket/Socket";
import { App } from "#app/app";
import { makeOtlpProxyRoutes } from "#app/otlp-proxy";
import { makeReverseProxyRoutes } from "#app/reverse-proxy";
import { AuthClient, type AuthEnvelope } from "#shared/api/auth-client";
import { AuthSessionQuery } from "#shared/api/auth-session-query";
import { ApiClient } from "#shared/api/client";
import { ApiHttpClient } from "#shared/api/http-client";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { UploadFileRegistry } from "#shared/api/upload-file-registry";
import { UploadTransport } from "#shared/api/upload-transport";
import { Authorization } from "#shared/auth/rbac";
import { ServerConfig } from "#shared/config/server";
import { BrowserDownload } from "#shared/lib/browser-download";
import { ThemeStorage } from "#shared/lib/theme";
import { queryProblemsLoggerLayer, reportSsrFailures } from "#shared/observability/error-reporting";
import { recordSsrMetrics } from "#shared/observability/metrics";
import { SessionTelemetry } from "#shared/observability/telemetry-user";
import { guardRoute, isProtectedRoute } from "#shared/routing/guards";
import { AppRoute } from "#shared/routing/routes";

export interface AppServerRouterOptions {
  readonly renderDocument: (rendered: HtmlServer.Rendered<unknown>) => string;
  readonly renderTree?:
    | ((options: {
        readonly budget: `${number} millis`;
      }) => Effect.Effect<HtmlServer.Rendered<unknown>, never, Router.Router>)
    | undefined;
  readonly tryStaticFile?:
    | ((
        request: HttpServerRequest.HttpServerRequest,
      ) => Effect.Effect<
        HttpServerResponse.HttpServerResponse,
        HttpServerError.HttpServerError,
        HttpServerRequest.HttpServerRequest
      >)
    | undefined;
}

export function normalizeDevToolsLogUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  const wsUrl = trimmed.replace(/^http:\/\//i, "ws://").replace(/^https:\/\//i, "wss://");
  return wsUrl.endsWith("/log") ? wsUrl : `${wsUrl}/log`;
}

function resolveRequestId(request: HttpServerRequest.HttpServerRequest): string {
  const incoming = request.headers["x-request-id"];
  if (typeof incoming === "string" && incoming.trim().length > 0) {
    return incoming.trim();
  }
  return `req_${crypto.randomUUID()}`;
}

function renderSsrResponse(
  request: HttpServerRequest.HttpServerRequest,
  renderDocument: (rendered: HtmlServer.Rendered<unknown>) => string,
  budgetMs: number,
  serverConfigLayer: Layer.Layer<ServerConfig>,
  sharedHttpClientLayer: Layer.Layer<HttpClient.HttpClient>,
  messageLog: MessageLog.MessageLog,
  renderTree?: AppServerRouterOptions["renderTree"],
): Effect.Effect<HttpServerResponse.HttpServerResponse> {
  return Effect.gen(function* () {
    const startMs = yield* Effect.clockWith((clock) => clock.currentTimeMillis);
    const finishSsrMetrics = (routeTag: string, status: number) =>
      Effect.clockWith((clock) => clock.currentTimeMillis).pipe(
        Effect.flatMap((endMs) =>
          recordSsrMetrics({
            route: routeTag,
            status,
            durationMs: Math.max(0, endMs - startMs),
          }),
        ),
      );

    const requestId = resolveRequestId(request);
    const resolvedOption = AppRoute.resolve(request.url);

    if (Option.isSome(resolvedOption)) {
      const resolved = resolvedOption.value;
      if (resolved.invalid.length > 0) {
        yield* finishSsrMetrics(resolved.route._tag, 302);
        return HttpServerResponse.redirect(AppRoute.print(resolved.route), {
          status: 302,
          headers: {
            "cache-control": "no-store",
            "x-request-id": requestId,
          },
        });
      }
      if (resolved.redirected) {
        yield* finishSsrMetrics(resolved.route._tag, 301);
        return HttpServerResponse.redirect(AppRoute.print(resolved.route), {
          status: 301,
          headers: {
            "cache-control": "no-store",
            "x-request-id": requestId,
          },
        });
      }
    }

    const resolvedRoute: AppRoute = Option.isSome(resolvedOption)
      ? resolvedOption.value.route
      : AppRoute.NotFound({ params: { "*": request.url.replace(/^\/+/, "") } });
    const isNotFound = Option.isNone(resolvedOption) || resolvedOption.value.notFound;

    const perRequestApiHttpLayer = ApiHttpClient.layerServerRequest({
      cookie: request.headers.cookie,
      authorization: request.headers.authorization,
      origin: request.headers.origin,
      requestId,
    }).pipe(Layer.provide(sharedHttpClientLayer), Layer.provide(serverConfigLayer));

    const perRequestAuthClientLayer = AuthClient.layer.pipe(Layer.provide(perRequestApiHttpLayer));

    const sessionExit = yield* Effect.exit(
      Effect.flatMap(AuthClient, (auth) => auth.getSession()).pipe(
        Effect.provide(perRequestAuthClientLayer),
      ),
    );

    let initialSession: AuthEnvelope | null;
    if (Exit.isFailure(sessionExit)) {
      if (isProtectedRoute(resolvedRoute)) {
        yield* ErrorReporter.report(sessionExit.cause).pipe(
          Effect.annotateLogs({
            "ssr.route": resolvedRoute._tag,
            requestId,
          }),
        );
        yield* finishSsrMetrics(resolvedRoute._tag, 503);
        return HttpServerResponse.text("Authentication service temporarily unavailable.", {
          status: 503,
          contentType: "text/plain; charset=utf-8",
          headers: {
            "cache-control": "no-store",
            "x-request-id": requestId,
          },
        });
      }
      initialSession = null;
    } else {
      initialSession = sessionExit.value;
    }

    const guardDecision = guardRoute(resolvedRoute, initialSession);
    if (guardDecision._tag === "Redirect") {
      yield* finishSsrMetrics(resolvedRoute._tag, 302);
      return HttpServerResponse.redirect(AppRoute.print(guardDecision.to), {
        status: 302,
        headers: {
          "cache-control": "no-store",
          "x-request-id": requestId,
        },
      });
    }

    const perRequestApiClientLayer = ApiClient.layer.pipe(
      Layer.provide(perRequestApiHttpLayer),
      Layer.provide(UnauthorizedHandler.layerNoop),
    );

    const perRequestSessionQueryLayer = AuthSessionQuery.toLayer(() =>
      Effect.succeed(initialSession),
    );

    const perRequestLayer = Layer.mergeAll(
      Router.static({ routes: AppRoute, url: request.url }),
      Layer.succeed(MessageLog.MessageLog, messageLog),
      ThemeStorage.layerServer,
      Toaster.layer,
      UnauthorizedHandler.layerNoop,
      SessionTelemetry.layerNoop,
      queryProblemsLoggerLayer,
      perRequestApiHttpLayer,
      perRequestApiClientLayer,
      perRequestAuthClientLayer,
      perRequestSessionQueryLayer,
      Authorization.layer,
      UploadTransport.layerServer,
      UploadFileRegistry.layer,
      BrowserDownload.layerServer,
    );

    const budget: `${number} millis` = `${budgetMs} millis`;
    const rendered = yield* (
      renderTree !== undefined
        ? renderTree({ budget })
        : HtmlServer.renderToHtml(App, Router.props(AppRoute), {
            budget,
            includeProps: true,
          })
    ).pipe(Effect.provide(perRequestLayer));

    const hasFailures = rendered.failures.length > 0;
    if (hasFailures) {
      yield* reportSsrFailures(rendered.failures, requestId);
    }

    const status = hasFailures ? 500 : isNotFound ? 404 : 200;
    yield* finishSsrMetrics(resolvedRoute._tag, status);
    const html = renderDocument(rendered);

    return HttpServerResponse.text(html, {
      status,
      contentType: "text/html; charset=utf-8",
      headers: {
        "cache-control": "private, no-store",
        "x-request-id": requestId,
      },
    });
  });
}

/**
 * Shared Effect `HttpRouter` factory used identically by Vite dev (`entry-dev.ts`)
 * and production Node (`server-runtime.ts` / `server.ts`), keeping zero Vite virtual imports here.
 */
export function makeAppServerRouter(options: AppServerRouterOptions) {
  const tracerDisabledLayer = Layer.succeed(HttpMiddleware.TracerDisabledWhen, (request) => {
    const pathname = request.url.split("?")[0] ?? request.url;
    return pathname === "/health" || pathname === "/otlp" || pathname.startsWith("/otlp/");
  });

  const healthRoute = HttpRouter.add("GET", "/health", () =>
    Effect.sync(() =>
      HttpServerResponse.jsonUnsafe(
        { status: "ok", timestamp: new Date().toISOString() },
        {
          status: 200,
          headers: {
            "cache-control": "no-cache, no-store, must-revalidate",
          },
        },
      ),
    ),
  );

  const otlpProxyRoutes = makeOtlpProxyRoutes();
  const reverseProxyRoutes = makeReverseProxyRoutes();

  const devtoolsLogLayer = Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* ServerConfig;
      if (Option.isNone(config.devtoolsLogUrl)) {
        return Layer.empty;
      }
      return MessageLog.socket(normalizeDevToolsLogUrl(config.devtoolsLogUrl.value), {
        host: "server",
      }).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal));
    }),
  );

  const ssrFallbackRoute = Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* ServerConfig;
      const sharedHttpClient = yield* HttpClient.HttpClient;
      const messageLog = yield* MessageLog.MessageLog;
      const serverConfigLayer = Layer.succeed(ServerConfig, config);
      const sharedHttpClientLayer = Layer.succeed(HttpClient.HttpClient, sharedHttpClient);

      return HttpRouter.add("GET", "*", (request) =>
        Effect.gen(function* () {
          if (options.tryStaticFile !== undefined) {
            const staticResult = yield* options.tryStaticFile(request).pipe(
              Effect.map(Option.some),
              Effect.catchTag("HttpServerError", (err) =>
                err.reason._tag === "RouteNotFound"
                  ? Effect.succeed(Option.none<HttpServerResponse.HttpServerResponse>())
                  : Effect.fail(err),
              ),
            );
            if (Option.isSome(staticResult)) {
              return staticResult.value;
            }
          }

          return yield* renderSsrResponse(
            request,
            options.renderDocument,
            config.ssrRenderBudgetMs,
            serverConfigLayer,
            sharedHttpClientLayer,
            messageLog,
            options.renderTree,
          );
        }),
      );
    }),
  ).pipe(Layer.provide(devtoolsLogLayer));

  return Layer.mergeAll(
    tracerDisabledLayer,
    healthRoute,
    otlpProxyRoutes,
    reverseProxyRoutes,
    ssrFallbackRoute,
  );
}
