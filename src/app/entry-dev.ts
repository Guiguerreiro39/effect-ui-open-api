import { document } from "virtual:@effect/ui/document";
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Layer from "effect/Layer";
import { makeAppServerRouter } from "#app/entry-server";
import { ServerConfig } from "#shared/config/server";

const ServerConfigLive = ServerConfig.layerNode.pipe(Layer.provide(NodeServices.layer));

export default makeAppServerRouter({
  renderDocument: document,
}).pipe(Layer.provide(ServerConfigLive), Layer.provide(NodeHttpClient.layerUndici));
