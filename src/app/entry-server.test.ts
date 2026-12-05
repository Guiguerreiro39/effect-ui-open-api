import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as Html from "@effect/ui/html/Html";
import * as HtmlHead from "@effect/ui/html/HtmlHead";
import * as HtmlServer from "@effect/ui/html/HtmlServer";
import * as MessageLog from "@effect/ui/MessageLog";
import * as Router from "@effect/ui/Router";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Metric from "effect/Metric";
import * as Schema from "effect/Schema";
import { AppProps } from "#app/app";
import { makeAppServerRouter, normalizeDevToolsLogUrl } from "#app/entry-server";
import { ServerConfig } from "#shared/config/server";
import {
  SSR_RENDER_DURATION_METRIC_NAME,
  SSR_RESPONSE_STATUS_METRIC_NAME,
} from "#shared/observability/metrics";
import { AppRoute } from "#shared/routing/routes";
import { TEST_USER_SESSION } from "#test/fakes/app-layer";
import {
  jsonResponse,
  makeTestHttpClient,
  type TestHttpRoutes,
  transportError,
} from "#test/fakes/http";
import { makeTestErrorReporter } from "#test/fakes/observability";

const TEST_HTML_TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
  </head>
  <body>
    <div id="app"><!--app-html--></div>
  </body>
</html>`;

function buildWebHandler(routes: TestHttpRoutes) {
  const fakeHttp = makeTestHttpClient(routes);
  const routerLayer = makeAppServerRouter({
    renderDocument: (rendered) => HtmlServer.document(TEST_HTML_TEMPLATE, rendered),
  }).pipe(Layer.provide(ServerConfig.layerFromRecord({})), Layer.provide(fakeHttp.httpClientLayer));
  return { fakeHttp, ...HttpRouter.toWebHandler(routerLayer) };
}

describe("makeAppServerRouter (SSR pre-render auth guards & status contracts)", () => {
  it.live(
    "serves untraced GET /health, 404 NotFound, 302 auth redirects with Cache-Control: no-store, and 200 SSR HTML without session.token",
    () =>
      Effect.gen(function* () {
        const { handler, dispose } = buildWebHandler({
          "GET /api/auth/get-session": ({ headers }) => {
            if (headers.cookie?.includes("better-auth.session_token=valid")) {
              return jsonResponse({
                ...TEST_USER_SESSION,
                session: {
                  ...TEST_USER_SESSION.session,
                  token: "raw-server-token-must-never-leak",
                },
              });
            }
            return jsonResponse(null);
          },
          "GET /api/v1/me": ({ headers }) => {
            if (headers.cookie?.includes("better-auth.session_token=valid")) {
              return jsonResponse({
                id: TEST_USER_SESSION.user.id,
                name: TEST_USER_SESSION.user.name,
                email: TEST_USER_SESSION.user.email,
                emailVerified: true,
                image: null,
                role: "user",
                createdAt: "2026-01-15T10:00:00.000Z",
                updatedAt: "2026-01-15T10:00:00.000Z",
              });
            }
            return jsonResponse(
              {
                error: {
                  code: "UNAUTHORIZED",
                  message: "Authentication required",
                  requestId: "req-me-unauth",
                },
              },
              { status: 401 },
            );
          },
        });

        try {
          // 1. Health endpoint
          const healthRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost:3000/health")),
          );
          expect(healthRes.status).toBe(200);
          expect(healthRes.headers.get("cache-control")).toBe(
            "no-cache, no-store, must-revalidate",
          );

          // 2. Unauthenticated protected route -> pre-render HTTP 302 with Cache-Control: no-store
          const unauthTasksRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost:3000/tasks?scope=all&limit=20", {
                headers: { "x-request-id": "req-302-tasks" },
              }),
            ),
          );
          expect(unauthTasksRes.status).toBe(302);
          expect(unauthTasksRes.headers.get("location")).toBe(
            "/login?redirect=%2Ftasks%3Flimit%3D20%26scope%3Dall",
          );
          expect(unauthTasksRes.headers.get("cache-control")).toBe("no-store");
          expect(unauthTasksRes.headers.get("x-request-id")).toBe("req-302-tasks");

          // 3. Authenticated /login?redirect=/tasks -> HTTP 302 to /tasks; unsafe //evil -> /
          const authLoginRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost:3000/login?redirect=%2Ftasks", {
                headers: { cookie: "better-auth.session_token=valid" },
              }),
            ),
          );
          expect(authLoginRes.status).toBe(302);
          expect(authLoginRes.headers.get("location")).toBe("/tasks");
          expect(authLoginRes.headers.get("cache-control")).toBe("no-store");

          const evilLoginRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost:3000/login?redirect=%2F%2Fevil.example", {
                headers: { cookie: "better-auth.session_token=valid" },
              }),
            ),
          );
          expect(evilLoginRes.status).toBe(302);
          expect(evilLoginRes.headers.get("location")).toBe("/");

          // 4. Authenticated GET / -> 200 SSR HTML with LoggedInShell and ZERO session.token
          const homeRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost:3000/", {
                headers: { cookie: "better-auth.session_token=valid" },
              }),
            ),
          );
          expect(homeRes.status).toBe(200);
          expect(homeRes.headers.get("cache-control")).toBe("private, no-store");
          const homeHtml = yield* Effect.promise(() => homeRes.text());
          expect(homeHtml).toContain("Effect UI Studio");
          expect(homeHtml).toContain("Ada Lovelace");
          expect(homeHtml).not.toContain("raw-server-token-must-never-leak");
          expect(homeHtml).not.toContain('"token"');

          // 5. Unknown route -> 404 SSR HTML + echoed X-Request-Id
          const reqId = "req-test-404-trace";
          const notFoundRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost:3000/unknown-path", {
                headers: { "x-request-id": reqId },
              }),
            ),
          );
          expect(notFoundRes.status).toBe(404);
          expect(notFoundRes.headers.get("content-type")).toContain("text/html");
          expect(notFoundRes.headers.get("cache-control")).toBe("private, no-store");
          expect(notFoundRes.headers.get("x-request-id")).toBe(reqId);
          const notFoundHtml = yield* Effect.promise(() => notFoundRes.text());
          expect(notFoundHtml).toContain("Page Not Found");
        } finally {
          yield* Effect.promise(() => dispose());
        }
      }),
  );

  it.live(
    "returns HTTP 503 on protected routes when getSession fails, while falling back to session = null on /showcase and /login",
    () =>
      Effect.gen(function* () {
        const { handler, dispose } = buildWebHandler({
          "GET /api/auth/get-session": ({ request }) =>
            transportError(request, "Upstream auth database unreachable"),
        });

        try {
          // Protected route -> 503 (never falsely redirected to /login!)
          const protectedRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost:3000/tasks", {
                headers: { "x-request-id": "req-503-tasks" },
              }),
            ),
          );
          expect(protectedRes.status).toBe(503);
          expect(protectedRes.headers.get("cache-control")).toBe("no-store");
          expect(protectedRes.headers.get("x-request-id")).toBe("req-503-tasks");

          // Public /showcase -> graceful fallback to session = null (HTTP 200)
          const showcaseRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost:3000/showcase")),
          );
          expect(showcaseRes.status).toBe(200);
          const showcaseHtml = yield* Effect.promise(() => showcaseRes.text());
          expect(showcaseHtml).toContain("Design System Showcase");
          expect(showcaseHtml).toContain("Sign In");

          // Public /login -> graceful fallback to session = null (HTTP 200)
          const loginRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost:3000/login")),
          );
          expect(loginRes.status).toBe(200);
          const loginHtml = yield* Effect.promise(() => loginRes.text());
          expect(loginHtml).toContain("Sign in to your workspace");
        } finally {
          yield* Effect.promise(() => dispose());
        }
      }),
  );

  it.live(
    "returns HTTP 500 and reports to ErrorReporter whenever rendered.failures.length > 0, and records SSR histograms",
    () =>
      Effect.gen(function* () {
        const errorReporter = makeTestErrorReporter({ mergeWithExisting: false });
        const CrashingSsrChild = Html.component({
          name: "CrashingSsrChild",
          model: Schema.Null,
          message: Schema.Never,
        }).make({
          init: () => {
            throw new Error("SSR defect inside child init");
          },
          update: ($) => $.model,
          view: (h) => h.div.children("never"),
        });

        const CrashingSsrApp = Html.component({
          name: "CrashingSsrApp",
          props: AppProps,
          model: Schema.Null,
          message: Schema.Never,
        }).make({
          init: () => null,
          update: ($) => $.model,
          view: (h) =>
            h.div.children(
              CrashingSsrChild(h, {
                fallback: () => h.div.children("Degraded SSR shell"),
              }),
            ),
        });

        const fakeHttp = makeTestHttpClient({
          "GET /api/auth/get-session": () => jsonResponse(null),
        });
        const routerLayer = makeAppServerRouter({
          renderDocument: (rendered) => HtmlServer.document(TEST_HTML_TEMPLATE, rendered),
          renderTree: ({ budget }) =>
            HtmlServer.renderToHtml(CrashingSsrApp, Router.props(AppRoute), {
              budget,
              includeProps: true,
            }),
        }).pipe(
          Layer.provideMerge(errorReporter.layer),
          Layer.provide(ServerConfig.layerFromRecord({})),
          Layer.provide(fakeHttp.httpClientLayer),
        );
        const { handler, dispose } = HttpRouter.toWebHandler(routerLayer);

        try {
          const res = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost:3000/showcase", {
                headers: { "x-request-id": "req-ssr-500" },
              }),
            ),
          );
          expect(res.status).toBe(500);
          expect(res.headers.get("content-type")).toContain("text/html");
          expect(res.headers.get("x-request-id")).toBe("req-ssr-500");

          const reports = errorReporter.reports();
          expect(reports.length).toBeGreaterThanOrEqual(1);
          expect(
            reports.some((r) => r.error.message.includes("SSR defect inside child init")),
          ).toBe(true);

          const snapshots = yield* Metric.snapshot;
          const durationMetric = snapshots.find(
            (s) =>
              s.id === SSR_RENDER_DURATION_METRIC_NAME &&
              s.attributes?.route === "Showcase" &&
              s.attributes?.status === "500",
          );
          const statusMetric = snapshots.find(
            (s) =>
              s.id === SSR_RESPONSE_STATUS_METRIC_NAME &&
              s.attributes?.route === "Showcase" &&
              s.attributes?.status === "500",
          );
          expect(durationMetric).toBeDefined();
          expect(statusMetric).toBeDefined();
        } finally {
          yield* Effect.promise(() => dispose());
        }
      }),
  );

  it.live(
    "normalizes DEVTOOLS_LOG_URL and activates MessageLog.socket for SSR only when configured",
    () =>
      Effect.gen(function* () {
        expect(normalizeDevToolsLogUrl("ws://127.0.0.1:4774")).toBe("ws://127.0.0.1:4774/log");
        expect(normalizeDevToolsLogUrl("ws://127.0.0.1:4774/")).toBe("ws://127.0.0.1:4774/log");
        expect(normalizeDevToolsLogUrl("ws://127.0.0.1:4774/log")).toBe("ws://127.0.0.1:4774/log");
        expect(normalizeDevToolsLogUrl("http://127.0.0.1:4774")).toBe("ws://127.0.0.1:4774/log");

        const observedFlags: Array<boolean> = [];
        const probeTree = Effect.fnUntraced(function* () {
          const log = yield* MessageLog.MessageLog;
          observedFlags.push(log.enabled);
          return {
            html: "<div>ok</div>",
            state: {},
            model: undefined,
            failures: [],
            head: "",
            htmlAttributes: "",
            bodyAttributes: "",
          } satisfies HtmlServer.Rendered<unknown>;
        });

        const fakeHttp = makeTestHttpClient({
          "GET /api/auth/get-session": () => jsonResponse(null),
        });

        // Without DEVTOOLS_LOG_URL -> MessageLog.noop (enabled === false)
        const withoutLog = HttpRouter.toWebHandler(
          makeAppServerRouter({
            renderDocument: (rendered) => HtmlServer.document(TEST_HTML_TEMPLATE, rendered),
            renderTree: probeTree,
          }).pipe(
            Layer.provide(ServerConfig.layerFromRecord({})),
            Layer.provide(fakeHttp.httpClientLayer),
          ),
        );
        try {
          const res = yield* Effect.promise(() =>
            withoutLog.handler(new Request("http://localhost:3000/showcase")),
          );
          expect(res.status).toBe(200);
        } finally {
          yield* Effect.promise(() => withoutLog.dispose());
        }

        // With DEVTOOLS_LOG_URL -> MessageLog.socket (enabled === true)
        const withLog = HttpRouter.toWebHandler(
          makeAppServerRouter({
            renderDocument: (rendered) => HtmlServer.document(TEST_HTML_TEMPLATE, rendered),
            renderTree: probeTree,
          }).pipe(
            Layer.provide(
              ServerConfig.layerFromRecord({ DEVTOOLS_LOG_URL: "ws://127.0.0.1:4774" }),
            ),
            Layer.provide(fakeHttp.httpClientLayer),
          ),
        );
        try {
          const res = yield* Effect.promise(() =>
            withLog.handler(new Request("http://localhost:3000/showcase")),
          );
          expect(res.status).toBe(200);
        } finally {
          yield* Effect.promise(() => withLog.dispose());
        }

        expect(observedFlags).toEqual([false, true]);
      }),
  );

  it.live(
    "renders root index.html via HtmlServer.document with exactly one route <title>, one <meta name='color-scheme'>, and zero unmarked head duplicates",
    () =>
      Effect.gen(function* () {
        const realIndexHtml = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
        const fakeHttp = makeTestHttpClient({
          "GET /api/auth/get-session": () => jsonResponse(null),
        });
        const routerLayer = makeAppServerRouter({
          renderDocument: (rendered) => HtmlServer.document(realIndexHtml, rendered),
        }).pipe(
          Layer.provide(ServerConfig.layerFromRecord({})),
          Layer.provide(fakeHttp.httpClientLayer),
        );
        const { handler, dispose } = HttpRouter.toWebHandler(routerLayer);

        try {
          const res = yield* Effect.promise(() =>
            handler(new Request("http://localhost:3000/login")),
          );
          expect(res.status).toBe(200);
          const html = yield* Effect.promise(() => res.text());

          const titleMatches = html.match(/<title\b[^>]*>[\s\S]*?<\/title>/gi) ?? [];
          expect(titleMatches).toHaveLength(1);
          expect(titleMatches[0]).toContain("Sign In · Effect UI Studio");
          expect(titleMatches[0]).toContain(HtmlHead.marker);

          const colorSchemeMatches = html.match(/<meta\b[^>]*name="color-scheme"[^>]*>/gi) ?? [];
          expect(colorSchemeMatches).toHaveLength(1);
          expect(colorSchemeMatches[0]).toContain('content="light dark"');
          expect(colorSchemeMatches[0]).toContain(HtmlHead.marker);
        } finally {
          yield* Effect.promise(() => dispose());
        }
      }),
  );
});
