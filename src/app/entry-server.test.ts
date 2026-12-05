import * as HtmlServer from "@effect/ui/html/HtmlServer";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import { makeAppServerRouter } from "#app/entry-server";
import { ServerConfig } from "#shared/config/server";
import { makeTestHttpClient } from "#test/fakes/http";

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

describe("makeAppServerRouter", () => {
  it.live(
    "serves untraced GET /health and per-request SSR with 404 on NotFound and echoed X-Request-Id",
    () =>
      Effect.gen(function* () {
        const fakeHttp = makeTestHttpClient();
        const routerLayer = makeAppServerRouter({
          renderDocument: (rendered) => HtmlServer.document(TEST_HTML_TEMPLATE, rendered),
        }).pipe(
          Layer.provide(ServerConfig.layerFromRecord({})),
          Layer.provide(fakeHttp.httpClientLayer),
        );

        const { handler, dispose } = HttpRouter.toWebHandler(routerLayer);

        try {
          // 1. Health endpoint
          const healthRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost:3000/health")),
          );
          expect(healthRes.status).toBe(200);
          expect(healthRes.headers.get("cache-control")).toBe(
            "no-cache, no-store, must-revalidate",
          );
          const healthBody = (yield* Effect.promise(() => healthRes.json())) as {
            status: string;
            timestamp: string;
          };
          expect(healthBody.status).toBe("ok");
          expect(typeof healthBody.timestamp).toBe("string");

          // 2. Unknown route -> 404 SSR HTML + private, no-store + echoed X-Request-Id + ~props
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
          expect(notFoundHtml).toContain("<!doctype html>");
          expect(notFoundHtml).toContain("Page Not Found");
          expect(notFoundHtml).toContain('id="state"');
          expect(notFoundHtml).toContain("~props");

          // 3. Known route -> 200 SSR HTML + generated X-Request-Id
          const homeRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost:3000/")),
          );
          expect(homeRes.status).toBe(200);
          expect(homeRes.headers.get("cache-control")).toBe("private, no-store");
          expect(homeRes.headers.get("x-request-id")).toBeTruthy();
          const homeHtml = yield* Effect.promise(() => homeRes.text());
          expect(homeHtml).toContain("Effect UI Studio");
        } finally {
          yield* Effect.promise(() => dispose());
        }
      }),
  );
});
