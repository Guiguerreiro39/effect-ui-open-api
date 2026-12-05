import { readFileSync } from "node:fs";
import {
  createServer,
  type OutgoingHttpHeader,
  type OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";
import { join } from "node:path";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as HtmlServer from "@effect/ui/html/HtmlServer";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpStaticServer from "effect/http/HttpStaticServer";
import * as Layer from "effect/Layer";
import { makeAppServerRouter } from "#app/entry-server";
import { ServerConfig } from "#shared/config/server";

/**
 * Normalizes string `"content-length"` headers in `writeHead` to numeric values
 * to avoid Node v23.9.0's strictContentLength string-vs-number bug (fixed in Node 23.11+ / 24+).
 */
export class CompatServerResponse extends ServerResponse {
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

export interface ProductionServerOptions {
  readonly clientDir: string;
  readonly indexHtml?: string | undefined;
  readonly host?: string | undefined;
  readonly port?: number | undefined;
}

/**
 * Composes production routes in strict 5-tier precedence (`ADR-0006`):
 * 1. `GET /health`
 * 2. `/otlp` (conditional `OtlpProxy`, `1 MiB` cap, untraced)
 * 3. `/assets` immutable static assets (`public, max-age=31536000, immutable`)
 * 4. `/api`, `/api/*`, `/_storage`, `/_storage/*` unbuffered reverse proxy
 * 5. `GET *` root static fallback (`no-cache`) -> per-request SSR
 */
export function makeProductionAppRoutesLayer(options: ProductionServerOptions) {
  const assetsDir = join(options.clientDir, "assets");
  const cachedIndexHtml =
    options.indexHtml ?? readFileSync(join(options.clientDir, "index.html"), "utf8");

  return Layer.unwrap(
    Effect.gen(function* () {
      const rootStaticApp = yield* HttpStaticServer.make({
        root: options.clientDir,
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
}

/**
 * Builds the production `NodeHttpServer` Layer (`requestTimeout: 0`, `headersTimeout: 60_000`,
 * `gracefulShutdownTimeout: "10 seconds"`). Shared by `src/app/server.ts` and
 * ephemeral port-`0` wire-level contract tests.
 */
export function makeProductionHttpServerLayer(options: ProductionServerOptions) {
  const appRoutesLayer = makeProductionAppRoutesLayer(options);

  return Layer.unwrap(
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
          host: options.host ?? config.host,
          port: options.port ?? config.port,
          gracefulShutdownTimeout: "10 seconds",
        },
      );

      return HttpRouter.serve(appRoutesLayer).pipe(Layer.provideMerge(httpServerLayer));
    }),
  );
}
