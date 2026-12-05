import * as TestFiles from "@effect/ui/html/testing/TestFiles";
import * as TestGlobalEvents from "@effect/ui/html/testing/TestGlobalEvents";
import * as TestMediaQueries from "@effect/ui/html/testing/TestMediaQueries";
import * as Router from "@effect/ui/Router";
import * as TestHost from "@effect/ui/testing/TestHost";
import { Toaster } from "@effect/ui-kit/Toaster";
import * as Layer from "effect/Layer";
import { ApiClient } from "#shared/api/client";
import { ApiHttpClient } from "#shared/api/http-client";
import {
  UnauthorizedHandler,
  type UnauthorizedHandlerShape,
} from "#shared/api/unauthorized-handler";
import { ClientConfig, type ClientEnvRecord } from "#shared/config/client";
import { ThemeStorage, type ThemeStorageMemoryOptions } from "#shared/lib/theme";
import { AppRoute } from "#shared/routing/routes";
import { ThemeProviderLayer } from "#shared/ui/theme-provider";
import { makeTestHttpClient, type TestHttpClientHandle, type TestHttpRoutes } from "./http.ts";

export interface AppTestLayerOptions {
  readonly url?: string | undefined;
  readonly clientEnv?: ClientEnvRecord | undefined;
  readonly theme?: ThemeStorageMemoryOptions | undefined;
  readonly httpRoutes?: TestHttpRoutes | undefined;
  readonly httpClient?: TestHttpClientHandle | undefined;
  readonly onUnauthorized?: UnauthorizedHandlerShape["onUnauthorized"] | undefined;
  readonly flush?: TestHost.Flush | undefined;
}

/**
 * Browser-safe service layer (no `TestHost`) suitable for both `/__workbench/` `Case`s
 * and Vitest suites. Plugs fail-closed `TestHttpClient` strictly underneath
 * `ApiHttpClient`'s real middleware so tests run real `ApiClient` and error normalization.
 */
export function makeAppServicesLayer(options: Omit<AppTestLayerOptions, "flush"> = {}) {
  const clientConfigLayer = ClientConfig.layerFromRecord(options.clientEnv ?? {}).pipe(Layer.orDie);
  const themeStorageLayer = ThemeStorage.layerMemory(options.theme);
  const themeCommandsLayer = ThemeProviderLayer.pipe(Layer.provide(themeStorageLayer));

  const testHttp = options.httpClient ?? makeTestHttpClient(options.httpRoutes);
  const apiHttpClientLayer = ApiHttpClient.layerClient.pipe(
    Layer.provide(testHttp.httpClientLayer),
    Layer.provide(clientConfigLayer),
  );
  const unauthorizedHandlerLayer =
    options.onUnauthorized !== undefined
      ? UnauthorizedHandler.layer(options.onUnauthorized)
      : UnauthorizedHandler.layerNoop;
  const apiClientLayer = ApiClient.layer.pipe(
    Layer.provide(apiHttpClientLayer),
    Layer.provide(unauthorizedHandlerLayer),
  );

  return Layer.mergeAll(
    Router.memory({ routes: AppRoute, url: options.url ?? "/" }),
    clientConfigLayer,
    themeStorageLayer,
    themeCommandsLayer,
    Toaster.layer,
    testHttp.httpClientLayer,
    testHttp.recorderLayer,
    unauthorizedHandlerLayer,
    apiHttpClientLayer,
    apiClientLayer,
  );
}

/**
 * Canonical pure-Effect `Test Harness` layer (`ADR-0007`).
 * Always places `TestHost.layer()` at the bottom via `Layer.provideMerge(TestHost.layer())`
 * so all app/test fibers share `TestExecutor` and `TestClock`.
 */
export function makeAppTestLayer(options: AppTestLayerOptions = {}) {
  return Layer.mergeAll(
    makeAppServicesLayer(options),
    TestMediaQueries.layer,
    TestGlobalEvents.layer,
    TestFiles.layer,
  ).pipe(
    Layer.provideMerge(
      TestHost.layer(options.flush !== undefined ? { flush: options.flush } : undefined),
    ),
  );
}
