import { readFileSync } from "node:fs";
import {
  createServer,
  type OutgoingHttpHeader,
  type OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";
import { join, resolve } from "node:path";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as HtmlServer from "@effect/ui/html/HtmlServer";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpStaticServer from "effect/http/HttpStaticServer";
import * as Layer from "effect/Layer";
import { makeAppServerRouter } from "#app/entry-server";
import { ServerConfig } from "#shared/config/server";

const clientDir = resolve(process.cwd(), "dist/client");
const assetsDir = join(clientDir, "assets");
const cachedIndexHtml = readFileSync(join(clientDir, "index.html"), "utf8");

const AppRoutesLayer = Layer.unwrap(
  Effect.gen(function* () {
    const rootStaticApp = yield* HttpStaticServer.make({
      root: clientDir,
      index: undefined,
      cacheControl: "no-cache",
    });

    const assetsLayer = HttpStaticServer.layer({
      root: assetsDir,
      prefix: "/assets",
      index: undefined,
      cacheControl: "public, max-age=31536000, immutable",
    });

    const coreRouterLayer = makeAppServerRouter({
      renderDocument: (rendered) => HtmlServer.document(cachedIndexHtml, rendered),
      tryStaticFile: () => rootStaticApp,
    });

    return Layer.mergeAll(assetsLayer, coreRouterLayer);
  }),
);

/**
 * Normalizes string `"content-length"` headers in `writeHead` to numeric values
 * to avoid Node v23.9.0's strictContentLength string-vs-number bug (fixed in Node 23.11+ / 24+).
 */
class CompatServerResponse extends ServerResponse {
  override writeHead(
    statusCode: number,
    statusMessageOrHeaders?: string | OutgoingHttpHeaders | OutgoingHttpHeader[],
    headersArg?: OutgoingHttpHeaders | OutgoingHttpHeader[],
  ): this {
    const normalize = (
      headers: OutgoingHttpHeaders | OutgoingHttpHeader[] | undefined,
    ): OutgoingHttpHeaders | OutgoingHttpHeader[] | undefined => {
      if (headers === undefined || Array.isArray(headers)) {
        return headers;
      }
      const cl = headers["content-length"];
      if (typeof cl === "string" && /^\d+$/.test(cl)) {
        return { ...headers, "content-length": Number(cl) };
      }
      return headers;
    };

    if (typeof statusMessageOrHeaders === "string") {
      const normalized = normalize(headersArg);
      return normalized !== undefined
        ? super.writeHead(statusCode, statusMessageOrHeaders, normalized)
        : super.writeHead(statusCode, statusMessageOrHeaders);
    }

    if (statusMessageOrHeaders === undefined) {
      const normalized = normalize(headersArg);
      return normalized !== undefined
        ? super.writeHead(statusCode, normalized)
        : super.writeHead(statusCode);
    }

    const normalized = normalize(statusMessageOrHeaders);
    return normalized !== undefined
      ? super.writeHead(statusCode, normalized)
      : super.writeHead(statusCode);
  }
}

const ServerLive = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig;
    const httpServerLayer = NodeHttpServer.layer(
      () =>
        createServer({
          ServerResponse: CompatServerResponse,
          requestTimeout: 0,
          headersTimeout: 60_000,
        }),
      {
        host: config.host,
        port: config.port,
        gracefulShutdownTimeout: "10 seconds",
      },
    );

    return HttpRouter.serve(AppRoutesLayer).pipe(Layer.provide(httpServerLayer));
  }),
).pipe(Layer.provide(ServerConfig.layerNode), Layer.provide(NodeHttpServer.layerHttpServices));

NodeRuntime.runMain(Layer.launch(ServerLive));
