import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  request as nodeHttpRequest,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { describe, expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpServer from "effect/http/HttpServer";
import * as Layer from "effect/Layer";
import * as Tracer from "effect/Tracer";
import { makeProductionHttpServerLayer } from "#app/server-runtime";
import { ServerConfig } from "#shared/config/server";

const W3C_TRACEPARENT_PATTERN = /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;

interface UpstreamFixture {
  readonly baseUrl: string;
  readonly abortObserved: () => Promise<boolean>;
  readonly seenUrls: () => ReadonlyArray<string>;
  readonly close: () => Promise<void>;
}

function createTempClientDir(): { readonly dir: string; readonly cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "effect-ui-server-test-"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(
    join(dir, "index.html"),
    '<!DOCTYPE html><html><head><title>Test</title></head><body><div id="app"><!--app-html--></div></body></html>',
    "utf8",
  );
  writeFileSync(join(dir, "assets", "bundle-abc123.js"), "console.log('immutable');", "utf8");
  writeFileSync(join(dir, "robots.txt"), "User-agent: *\nDisallow:\n", "utf8");
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function startUpstreamServer(): Promise<UpstreamFixture> {
  return new Promise((resolvePromise, rejectPromise) => {
    let resolveAbort: ((aborted: boolean) => void) | undefined;
    const abortPromise = new Promise<boolean>((r) => {
      resolveAbort = r;
    });
    const openSseResponses = new Set<ServerResponse>();
    const seenUrlsList: Array<string> = [];

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = req.url ?? "/";
      seenUrlsList.push(url);

      if (url === "/api") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ root: "api" }));
        return;
      }

      if (url === "/_storage") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ root: "storage" }));
        return;
      }

      if (url === "/api/v1/tasks/1" && req.method === "DELETE") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (url === "/api/v1/cookies") {
        res.writeHead(200, {
          "content-type": "application/json",
          "set-cookie": [
            "better-auth.session_token=tok123; Path=/; HttpOnly; SameSite=Lax",
            "better-auth.csrf_token=csrf456; Path=/; SameSite=Lax",
          ],
        });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      if (url.startsWith("/api/v1/echo")) {
        const chunks: Array<Buffer> = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          const rawBody = Buffer.concat(chunks).toString("utf8");
          res.writeHead(200, {
            "content-type": "application/json",
            "x-upstream-seen": "yes",
          });
          res.end(
            JSON.stringify({
              method: req.method,
              url,
              headers: req.headers,
              body: rawBody,
            }),
          );
        });
        return;
      }

      if (url === "/_storage/object-1") {
        res.writeHead(200, {
          "content-type": "application/octet-stream",
          "content-disposition": 'attachment; filename="hello.bin"',
        });
        res.end(Buffer.from("storage-bytes-ok"));
        return;
      }

      if (url.startsWith("/api/v1/tasks/live")) {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
        });
        openSseResponses.add(res);
        res.write('retry: 3000\nevent: init\ndata: {"data":[],"meta":{"hasMore":false}}\n\n');

        req.on("close", () => {
          openSseResponses.delete(res);
          resolveAbort?.(true);
        });
        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end(
        JSON.stringify({ error: { code: "NOT_FOUND", message: "Not found", requestId: "up" } }),
      );
    });

    server.on("error", rejectPromise);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolvePromise({
        baseUrl: `http://127.0.0.1:${address.port}`,
        seenUrls: () => [...seenUrlsList],
        abortObserved: () =>
          Promise.race([
            abortPromise,
            new Promise<boolean>((r) => setTimeout(() => r(false), 3000)),
          ]),
        close: () =>
          new Promise<void>((done) => {
            for (const sseRes of openSseResponses) {
              sseRes.destroy();
            }
            openSseResponses.clear();
            server.close(() => done());
          }),
      });
    });
  });
}

function getClosedPort(): Promise<number> {
  return new Promise((resolvePromise, rejectPromise) => {
    const tmp = createServer();
    tmp.on("error", rejectPromise);
    tmp.listen(0, "127.0.0.1", () => {
      const port = (tmp.address() as AddressInfo).port;
      tmp.close(() => resolvePromise(port));
    });
  });
}

describe("app/server production NodeHttpServer wire contract", () => {
  it.live(
    "serves /health, immutable /assets, /api/* & /_storage/* reverse proxy, multi-cookie, SSE, ClientAbort, root static, and SSR",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const clientFixture = yield* Effect.acquireRelease(
            Effect.sync(() => createTempClientDir()),
            (fixture) => Effect.sync(() => fixture.cleanup()),
          );
          const upstream = yield* Effect.acquireRelease(
            Effect.promise(() => startUpstreamServer()),
            (fixture) => Effect.promise(() => fixture.close()),
          );

          const serverLayer = makeProductionHttpServerLayer({
            clientDir: clientFixture.dir,
            host: "127.0.0.1",
            port: 0,
          }).pipe(
            Layer.provide(
              ServerConfig.layerFromRecord({
                HOST: "127.0.0.1",
                API_INTERNAL_URL: upstream.baseUrl,
              }),
            ),
            Layer.provide(NodeHttpClient.layerUndici),
            Layer.provide(NodeHttpServer.layerHttpServices),
          );

          const serverContext = yield* Layer.build(serverLayer);
          const httpServer = Context.get(serverContext, HttpServer.HttpServer);
          const address = httpServer.address;
          expect(address._tag === "InetAddressV4" || address._tag === "InetAddressV6").toBe(true);
          const port =
            address._tag === "InetAddressV4" || address._tag === "InetAddressV6" ? address.port : 0;
          const serverUrl = `http://127.0.0.1:${port}`;

          // 1. GET /health
          const healthRes = yield* Effect.promise(() => fetch(`${serverUrl}/health`));
          expect(healthRes.status).toBe(200);
          expect(healthRes.headers.get("cache-control")).toBe(
            "no-cache, no-store, must-revalidate",
          );
          const healthJson = (yield* Effect.promise(() => healthRes.json())) as { status: string };
          expect(healthJson.status).toBe("ok");

          // 2. GET /assets/* immutable
          const assetRes = yield* Effect.promise(() =>
            fetch(`${serverUrl}/assets/bundle-abc123.js`),
          );
          expect(assetRes.status).toBe(200);
          expect(assetRes.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
          expect(yield* Effect.promise(() => assetRes.text())).toBe("console.log('immutable');");

          // 3. Multi-cookie Set-Cookie preservation on /api/*
          const cookieRes = yield* Effect.promise(() => fetch(`${serverUrl}/api/v1/cookies`));
          expect(cookieRes.status).toBe(200);
          const setCookies = cookieRes.headers.getSetCookie();
          expect(setCookies).toHaveLength(2);
          expect(setCookies[0]).toContain("better-auth.session_token=tok123");
          expect(setCookies[1]).toContain("better-auth.csrf_token=csrf456");

          // 4. Streaming POST /api/* body, headers, W3C traceparent (zero b3)
          const echoRes = yield* Effect.promise(() =>
            fetch(`${serverUrl}/api/v1/echo?foo=bar`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                cookie: "session=abc",
                authorization: "Bearer xyz",
                "x-request-id": "req-proxy-1",
                b3: "11111111111111111111111111111111-2222222222222222-1",
              },
              body: JSON.stringify({ hello: "world" }),
            }),
          );
          expect(echoRes.status).toBe(200);
          const echoJson = (yield* Effect.promise(() => echoRes.json())) as {
            method: string;
            url: string;
            headers: Record<string, string | undefined>;
            body: string;
          };
          expect(echoJson.method).toBe("POST");
          expect(echoJson.url).toBe("/api/v1/echo?foo=bar");
          expect(echoJson.body).toBe(JSON.stringify({ hello: "world" }));
          expect(echoJson.headers.cookie).toBe("session=abc");
          expect(echoJson.headers.authorization).toBe("Bearer xyz");
          expect(echoJson.headers["x-request-id"]).toBe("req-proxy-1");
          expect(echoJson.headers.traceparent).toMatch(W3C_TRACEPARENT_PATTERN);
          expect(echoJson.headers.b3).toBeUndefined();

          // 5. /_storage, /_storage/*, exact /api, and 204 DELETE reverse proxy
          const apiRootRes = yield* Effect.promise(() => fetch(`${serverUrl}/api`));
          expect(apiRootRes.status).toBe(200);
          expect(yield* Effect.promise(() => apiRootRes.json())).toEqual({ root: "api" });

          const storageRootRes = yield* Effect.promise(() => fetch(`${serverUrl}/_storage`));
          expect(storageRootRes.status).toBe(200);
          expect(yield* Effect.promise(() => storageRootRes.json())).toEqual({ root: "storage" });

          const storageRes = yield* Effect.promise(() => fetch(`${serverUrl}/_storage/object-1`));
          expect(storageRes.status).toBe(200);
          expect(yield* Effect.promise(() => storageRes.text())).toBe("storage-bytes-ok");

          const deleteRes = yield* Effect.promise(() =>
            fetch(`${serverUrl}/api/v1/tasks/1`, { method: "DELETE" }),
          );
          expect(deleteRes.status).toBe(204);

          // 6 & 7. SSE streaming unbuffered + X-Accel-Buffering: no + ClientAbort propagation
          const sseAbort = new AbortController();
          const sseRes = yield* Effect.promise(() =>
            fetch(`${serverUrl}/api/v1/tasks/live`, { signal: sseAbort.signal }),
          );
          expect(sseRes.status).toBe(200);
          expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
          expect(sseRes.headers.get("x-accel-buffering")).toBe("no");
          expect(sseRes.headers.get("cache-control")).toBe("no-cache");

          const reader = sseRes.body?.getReader();
          expect(reader).toBeDefined();
          if (reader !== undefined) {
            const firstChunk = yield* Effect.promise(() => reader.read());
            expect(firstChunk.done).toBe(false);
            const chunkText = new TextDecoder().decode(firstChunk.value);
            expect(chunkText).toContain("event: init");

            // Abort client connection -> verify upstream observes abort/close!
            sseAbort.abort();
            yield* Effect.promise(() => reader.cancel().catch(() => undefined));
          }
          const abortedUpstream = yield* Effect.promise(() => upstream.abortObserved());
          expect(abortedUpstream).toBe(true);

          // 8. Root static fallback (no-cache)
          const robotsRes = yield* Effect.promise(() => fetch(`${serverUrl}/robots.txt`));
          expect(robotsRes.status).toBe(200);
          expect(robotsRes.headers.get("cache-control")).toBe("no-cache");
          expect(yield* Effect.promise(() => robotsRes.text())).toContain("User-agent: *");

          // 9. Per-request SSR fallback (200 & 404)
          const ssrOk = yield* Effect.promise(() =>
            fetch(`${serverUrl}/showcase`, { headers: { "x-request-id": "req-ssr-ok" } }),
          );
          expect(ssrOk.status).toBe(200);
          expect(ssrOk.headers.get("content-type")).toContain("text/html");
          expect(ssrOk.headers.get("cache-control")).toBe("private, no-store");
          expect(ssrOk.headers.get("x-request-id")).toBe("req-ssr-ok");
          const ssrHtml = yield* Effect.promise(() => ssrOk.text());
          expect(ssrHtml).toContain("<!DOCTYPE html>");

          const ssrNotFound = yield* Effect.promise(() => fetch(`${serverUrl}/no-such-route`));
          expect(ssrNotFound.status).toBe(404);
          expect(ssrNotFound.headers.get("content-type")).toContain("text/html");

          // 10. Unconfigured /otlp proxy returns 404
          const unconfiguredOtlp = yield* Effect.promise(() =>
            fetch(`${serverUrl}/otlp/v1/traces`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ resourceSpans: [] }),
            }),
          );
          expect(unconfiguredOtlp.status).toBe(404);

          // 11. Reverse proxy rejects raw path traversal escaping /api/* and /_storage/* with 400
          const sendRawPath = (rawPath: string) =>
            new Promise<{ readonly status: number; readonly body: string }>((resolve, reject) => {
              const req = nodeHttpRequest(
                { host: "127.0.0.1", port, path: rawPath, method: "GET" },
                (res) => {
                  const chunks: Array<Buffer> = [];
                  res.on("data", (chunk: Buffer) => chunks.push(chunk));
                  res.on("end", () =>
                    resolve({
                      status: res.statusCode ?? 0,
                      body: Buffer.concat(chunks).toString("utf8"),
                    }),
                  );
                },
              );
              req.on("error", reject);
              req.end();
            });

          const traversalApi = yield* Effect.promise(() => sendRawPath("/api/../secret-internal"));
          expect(traversalApi.status).toBe(400);
          expect(JSON.parse(traversalApi.body)).toMatchObject({
            error: { code: "BAD_REQUEST" },
          });

          const traversalStorage = yield* Effect.promise(() =>
            sendRawPath("/_storage/../secret-internal"),
          );
          expect(traversalStorage.status).toBe(400);

          const traversalEncoded = yield* Effect.promise(() =>
            sendRawPath("/api/%2e%2e/secret-internal"),
          );
          expect(traversalEncoded.status).toBe(400);

          // Upstream must NEVER have received any traversal path!
          expect(upstream.seenUrls().some((u) => u.includes("secret-internal"))).toBe(false);
        }),
      ),
  );

  it.live(
    "mounts /otlp OtlpProxy when OTEL_EXPORTER_OTLP_ENDPOINT is configured (1 MiB cap, 413, 415, server headers, untraced alongside /health)",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const clientFixture = yield* Effect.acquireRelease(
            Effect.sync(() => createTempClientDir()),
            (fixture) => Effect.sync(() => fixture.cleanup()),
          );

          const collectorReceived: Array<{
            readonly url: string;
            readonly headers: Record<string, string | string[] | undefined>;
            readonly body: string;
          }> = [];

          const collector = yield* Effect.acquireRelease(
            Effect.promise(
              () =>
                new Promise<{ readonly baseUrl: string; readonly close: () => Promise<void> }>(
                  (resolvePromise, rejectPromise) => {
                    const server = createServer((req, res) => {
                      const chunks: Array<Buffer> = [];
                      req.on("data", (chunk: Buffer) => chunks.push(chunk));
                      req.on("end", () => {
                        collectorReceived.push({
                          url: req.url ?? "",
                          headers: req.headers,
                          body: Buffer.concat(chunks).toString("utf8"),
                        });
                        res.writeHead(200, { "content-type": "application/json" });
                        res.end(JSON.stringify({ partialSuccess: {} }));
                      });
                    });
                    server.on("error", rejectPromise);
                    server.listen(0, "127.0.0.1", () => {
                      const address = server.address() as AddressInfo;
                      resolvePromise({
                        baseUrl: `http://127.0.0.1:${address.port}`,
                        close: () => new Promise<void>((done) => server.close(() => done())),
                      });
                    });
                  },
                ),
            ),
            (fixture) => Effect.promise(() => fixture.close()),
          );

          // Recording Tracer to assert /health and /otlp/* produce ZERO server spans
          const recordedSpanNames: Array<string> = [];
          const recordingTracerLayer = Layer.effect(
            Tracer.Tracer,
            Effect.map(Tracer.Tracer, (parent) =>
              Tracer.make({
                span: (options) => {
                  recordedSpanNames.push(options.name);
                  return parent.span(options);
                },
                context: parent.context,
              }),
            ),
          );

          const serverLayer = makeProductionHttpServerLayer({
            clientDir: clientFixture.dir,
            host: "127.0.0.1",
            port: 0,
          }).pipe(
            Layer.provide(
              ServerConfig.layerFromRecord({
                HOST: "127.0.0.1",
                OTEL_EXPORTER_OTLP_ENDPOINT: collector.baseUrl,
                OTEL_EXPORTER_OTLP_HEADERS: "authorization=Bearer%20server-only-token",
              }),
            ),
            Layer.provide(NodeHttpClient.layerUndici),
            Layer.provide(NodeHttpServer.layerHttpServices),
            Layer.provide(recordingTracerLayer),
          );

          const serverContext = yield* Layer.build(serverLayer);
          const httpServer = Context.get(serverContext, HttpServer.HttpServer);
          const address = httpServer.address;
          const port =
            address._tag === "InetAddressV4" || address._tag === "InetAddressV6" ? address.port : 0;
          const serverUrl = `http://127.0.0.1:${port}`;

          // 1. Valid application/json POST /otlp/v1/traces forwards with server-side auth header
          const payload = JSON.stringify({ resourceSpans: [{ scopeSpans: [] }] });
          const okRes = yield* Effect.promise(() =>
            fetch(`${serverUrl}/otlp/v1/traces`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: "Bearer client-spoofed-must-be-ignored",
              },
              body: payload,
            }),
          );
          expect(okRes.status).toBe(200);
          expect(collectorReceived).toHaveLength(1);
          expect(collectorReceived[0]?.url).toBe("/v1/traces");
          expect(collectorReceived[0]?.body).toBe(payload);
          expect(collectorReceived[0]?.headers.authorization).toBe("Bearer server-only-token");

          // 2. Unsupported media type -> 415
          const unsupportedRes = yield* Effect.promise(() =>
            fetch(`${serverUrl}/otlp/v1/logs`, {
              method: "POST",
              headers: { "content-type": "text/plain" },
              body: "not-otlp",
            }),
          );
          expect(unsupportedRes.status).toBe(415);

          // 3. Body exceeding 1 MiB (1_048_577 bytes) -> 413
          const oversizedBody = "a".repeat(1024 * 1024 + 1);
          const tooLargeRes = yield* Effect.promise(() =>
            fetch(`${serverUrl}/otlp/v1/metrics`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: oversizedBody,
            }),
          );
          expect(tooLargeRes.status).toBe(413);

          // 4. Verify /health, /health?probe=1, and /otlp/* generated ZERO server spans (no infinite span loops)
          const healthRes = yield* Effect.promise(() => fetch(`${serverUrl}/health`));
          expect(healthRes.status).toBe(200);
          const healthProbeRes = yield* Effect.promise(() => fetch(`${serverUrl}/health?probe=1`));
          expect(healthProbeRes.status).toBe(200);
          expect(
            recordedSpanNames.filter((name) => name.includes("/otlp") || name.includes("/health")),
          ).toEqual([]);
          expect(recordedSpanNames).toEqual([]);
        }),
      ),
  );

  it.live(
    "returns structured 502 Bad Gateway JSON with requestId when upstream is unreachable",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const clientFixture = yield* Effect.acquireRelease(
            Effect.sync(() => createTempClientDir()),
            (fixture) => Effect.sync(() => fixture.cleanup()),
          );
          const deadPort = yield* Effect.promise(() => getClosedPort());

          const serverLayer = makeProductionHttpServerLayer({
            clientDir: clientFixture.dir,
            host: "127.0.0.1",
            port: 0,
          }).pipe(
            Layer.provide(
              ServerConfig.layerFromRecord({
                HOST: "127.0.0.1",
                API_INTERNAL_URL: `http://127.0.0.1:${deadPort}`,
              }),
            ),
            Layer.provide(NodeHttpClient.layerUndici),
            Layer.provide(NodeHttpServer.layerHttpServices),
          );

          const serverContext = yield* Layer.build(serverLayer);
          const httpServer = Context.get(serverContext, HttpServer.HttpServer);
          const address = httpServer.address;
          expect(address._tag === "InetAddressV4" || address._tag === "InetAddressV6").toBe(true);
          const port =
            address._tag === "InetAddressV4" || address._tag === "InetAddressV6" ? address.port : 0;
          const serverUrl = `http://127.0.0.1:${port}`;

          const res = yield* Effect.promise(() =>
            fetch(`${serverUrl}/api/health`, {
              headers: { "x-request-id": "req-502-check" },
            }),
          );
          expect(res.status).toBe(502);
          expect(res.headers.get("x-request-id")).toBe("req-502-check");
          const body = (yield* Effect.promise(() => res.json())) as {
            error: { code: string; message: string; requestId: string };
          };
          expect(body).toEqual({
            error: {
              code: "BAD_GATEWAY",
              message: "Upstream service unreachable",
              requestId: "req-502-check",
            },
          });
        }),
      ),
  );
});
