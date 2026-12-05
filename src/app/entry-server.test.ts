import * as HtmlServer from "@effect/ui/html/HtmlServer";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import { makeAppServerRouter } from "#app/entry-server";
import { ServerConfig } from "#shared/config/server";
import { TEST_USER_SESSION } from "#test/fakes/app-layer";
import {
  jsonResponse,
  makeTestHttpClient,
  type TestHttpRoutes,
  transportError,
} from "#test/fakes/http";

const TEST_HTML_TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="color-scheme" content="light dark" />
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
});
