import { document } from "virtual:@effect/ui/document";
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Layer from "effect/Layer";
import { makeAppServerRouter } from "#app/entry-server";
import { ServerConfig } from "#shared/config/server";
import { consoleErrorReporterLayer } from "#shared/observability/error-reporting";
import { makeServerLoggerLayer, makeServerOtlpLayer } from "#shared/observability/otlp";
import { SessionTelemetry } from "#shared/observability/telemetry-user";

const ServerConfigLive = ServerConfig.layerNode.pipe(Layer.provide(NodeServices.layer));
const DevObservabilityLive = Layer.mergeAll(
  makeServerLoggerLayer({ isProduction: false }),
  makeServerOtlpLayer,
  consoleErrorReporterLayer(),
).pipe(
  Layer.provide(SessionTelemetry.layerNoop),
  Layer.provide(ServerConfigLive),
  Layer.provide(NodeHttpClient.layerUndici),
);

export default makeAppServerRouter({
  renderDocument: document,
}).pipe(
  Layer.provideMerge(DevObservabilityLive),
  Layer.provide(ServerConfigLive),
  Layer.provide(NodeHttpClient.layerUndici),
);
