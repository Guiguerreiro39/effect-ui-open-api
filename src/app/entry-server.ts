import * as HtmlServer from "@effect/ui/html/HtmlServer";
import * as Router from "@effect/ui/Router";
import { Toaster } from "@effect/ui-kit/Toaster";
import * as Effect from "effect/Effect";
import * as HttpMiddleware from "effect/http/HttpMiddleware";
import * as HttpRouter from "effect/http/HttpRouter";
import type * as HttpServerError from "effect/http/HttpServerError";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { App } from "#app/app";
import { ServerConfig } from "#shared/config/server";
import { ThemeStorage } from "#shared/lib/theme";
import { AppRoute } from "#shared/routing/routes";

export interface AppServerRouterOptions {
  readonly renderDocument: (rendered: HtmlServer.Rendered<unknown>) => string;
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

function resolveRequestId(request: HttpServerRequest.HttpServerRequest): string {
  const incoming = request.headers["x-request-id"];
  if (typeof incoming === "string" && incoming.trim().length > 0) {
    return incoming.trim();
  }
  return crypto.randomUUID();
}

function renderSsrResponse(
  request: HttpServerRequest.HttpServerRequest,
  renderDocument: (rendered: HtmlServer.Rendered<unknown>) => string,
  budgetMs: number,
): Effect.Effect<HttpServerResponse.HttpServerResponse> {
  return Effect.gen(function* () {
    const requestId = resolveRequestId(request);
    const resolvedOption = AppRoute.resolve(request.url);

    if (Option.isSome(resolvedOption)) {
      const resolved = resolvedOption.value;
      if (resolved.invalid.length > 0) {
        return HttpServerResponse.redirect(AppRoute.print(resolved.route), {
          status: 302,
          headers: {
            "cache-control": "no-store",
            "x-request-id": requestId,
          },
        });
      }
      if (resolved.redirected) {
        return HttpServerResponse.redirect(AppRoute.print(resolved.route), {
          status: 301,
          headers: {
            "cache-control": "no-store",
            "x-request-id": requestId,
          },
        });
      }
    }

    const isNotFound = Option.isNone(resolvedOption) || resolvedOption.value.notFound;

    const perRequestLayer = Layer.mergeAll(
      Router.static({ routes: AppRoute, url: request.url }),
      ThemeStorage.layerServer,
      Toaster.layer,
    );

    const rendered = yield* HtmlServer.renderToHtml(App, Router.props(AppRoute), {
      budget: `${budgetMs} millis`,
      includeProps: true,
    }).pipe(Effect.provide(perRequestLayer));

    const hasFailures = rendered.failures.length > 0;
    const status = hasFailures ? 500 : isNotFound ? 404 : 200;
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
 * and production Node (`server.ts`), keeping zero Vite virtual imports here.
 */
export function makeAppServerRouter(options: AppServerRouterOptions) {
  const tracerDisabledLayer = Layer.succeed(
    HttpMiddleware.TracerDisabledWhen,
    (request) => request.url === "/health" || request.url.startsWith("/otlp"),
  );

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

  const ssrFallbackRoute = Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* ServerConfig;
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
          );
        }),
      );
    }),
  );

  return Layer.mergeAll(tracerDisabledLayer, healthRoute, ssrFallbackRoute);
}
