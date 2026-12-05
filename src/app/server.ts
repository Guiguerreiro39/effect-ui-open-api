import { resolve } from "node:path";
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as Layer from "effect/Layer";
import { makeProductionHttpServerLayer } from "#app/server-runtime";
import { ServerConfig } from "#shared/config/server";

const clientDir = resolve(process.cwd(), "dist/client");

const ServerLive = makeProductionHttpServerLayer({ clientDir }).pipe(
  Layer.provide(ServerConfig.layerNode),
  Layer.provide(NodeHttpClient.layerUndici),
  Layer.provide(NodeHttpServer.layerHttpServices),
);

NodeRuntime.runMain(Layer.launch(ServerLive));
