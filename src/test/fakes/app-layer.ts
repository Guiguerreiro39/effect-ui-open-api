import * as TestFiles from "@effect/ui/html/testing/TestFiles";
import * as TestGlobalEvents from "@effect/ui/html/testing/TestGlobalEvents";
import * as TestMediaQueries from "@effect/ui/html/testing/TestMediaQueries";
import * as Router from "@effect/ui/Router";
import * as TestHost from "@effect/ui/testing/TestHost";
import { Toaster } from "@effect/ui-kit/Toaster";
import * as Layer from "effect/Layer";
import { AuthClient, type AuthEnvelope } from "#shared/api/auth-client";
import { AuthSessionQuery } from "#shared/api/auth-session-query";
import { ApiClient } from "#shared/api/client";
import { ApiHttpClient } from "#shared/api/http-client";
import {
  UnauthorizedHandler,
  type UnauthorizedHandlerShape,
} from "#shared/api/unauthorized-handler";
import { SessionProviderLayer } from "#shared/auth/session-provider";
import { ClientConfig, type ClientEnvRecord } from "#shared/config/client";
import { ThemeStorage, type ThemeStorageMemoryOptions } from "#shared/lib/theme";
import { AppRoute } from "#shared/routing/routes";
import { ThemeProviderLayer } from "#shared/ui/theme-provider";
import {
  jsonResponse,
  makeTestHttpClient,
  type TestHttpClientHandle,
  type TestHttpRouteHandler,
  type TestHttpRoutes,
} from "./http.ts";

export interface TestSessionOverrides {
  readonly id?: string | undefined;
  readonly name?: string | undefined;
  readonly email?: string | undefined;
  readonly role?: "admin" | "user" | string | null | undefined;
  readonly image?: string | null | undefined;
  readonly sessionId?: string | undefined;
}

export function makeTestSession(overrides: TestSessionOverrides = {}): AuthEnvelope {
  const userId = overrides.id ?? "user_ada_1";
  return {
    session: {
      id: overrides.sessionId ?? `sess_${userId}`,
      userId,
      expiresAt: "2026-12-31T23:59:59.000Z",
    },
    user: {
      id: userId,
      name: overrides.name ?? "Ada Lovelace",
      email: overrides.email ?? "ada@example.com",
      emailVerified: true,
      image: overrides.image ?? null,
      role: overrides.role ?? "user",
    },
  };
}

export const TEST_USER_SESSION: AuthEnvelope = makeTestSession({
  id: "user_ada_1",
  name: "Ada Lovelace",
  email: "ada@example.com",
  role: "user",
});

export const TEST_ADMIN_SESSION: AuthEnvelope = makeTestSession({
  id: "user_grace_admin",
  name: "Grace Hopper",
  email: "grace@example.com",
  role: "admin",
});

export type TestAuthPreset =
  | "unauthenticated"
  | "user"
  | "admin"
  | { readonly session: AuthEnvelope | null };

function resolveAuthPreset(auth: TestAuthPreset | undefined): AuthEnvelope | null {
  if (auth === undefined || auth === "unauthenticated") {
    return null;
  }
  if (auth === "user") {
    return TEST_USER_SESSION;
  }
  if (auth === "admin") {
    return TEST_ADMIN_SESSION;
  }
  return auth.session;
}

function withWireToken(session: AuthEnvelope | null): unknown {
  if (session === null) {
    return null;
  }
  return {
    ...session,
    session: {
      ...session.session,
      token: "secret-wire-token-must-be-stripped",
    },
  };
}

function mergeDefaultSessionRoute(
  routes: TestHttpRoutes | undefined,
  auth: TestAuthPreset | undefined,
): TestHttpRoutes {
  const defaultHandler: TestHttpRouteHandler = () =>
    jsonResponse(withWireToken(resolveAuthPreset(auth)));

  if (routes === undefined) {
    return { "GET /api/auth/get-session": defaultHandler };
  }

  if (Array.isArray(routes)) {
    const hasSessionRoute = routes.some((rule) => rule.label.includes("/api/auth/get-session"));
    return hasSessionRoute
      ? routes
      : [
          ...routes,
          {
            label: "GET /api/auth/get-session",
            match: (ctx) => ctx.method === "GET" && ctx.pathname === "/api/auth/get-session",
            handle: defaultHandler,
          },
        ];
  }

  if ("GET /api/auth/get-session" in routes) {
    return routes;
  }
  return {
    ...routes,
    "GET /api/auth/get-session": defaultHandler,
  };
}

export interface AppTestLayerOptions {
  readonly url?: string | undefined;
  readonly auth?: TestAuthPreset | undefined;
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
 * `ApiHttpClient`'s real middleware so tests run real `ApiClient`, `AuthClient`,
 * `AuthSessionQuery`, `SessionProvider`, and error normalization.
 */
export function makeAppServicesLayer(options: Omit<AppTestLayerOptions, "flush"> = {}) {
  const clientConfigLayer = ClientConfig.layerFromRecord(options.clientEnv ?? {}).pipe(Layer.orDie);
  const themeStorageLayer = ThemeStorage.layerMemory(options.theme);
  const themeCommandsLayer = ThemeProviderLayer.pipe(Layer.provide(themeStorageLayer));

  const testHttp =
    options.httpClient ??
    makeTestHttpClient(mergeDefaultSessionRoute(options.httpRoutes, options.auth));
  const apiHttpClientLayer = ApiHttpClient.layerClient.pipe(
    Layer.provide(testHttp.httpClientLayer),
    Layer.provide(clientConfigLayer),
  );
  const unauthorizedHandlerLayer =
    options.onUnauthorized !== undefined
      ? UnauthorizedHandler.layer(options.onUnauthorized)
      : UnauthorizedHandler.live;
  const apiClientLayer = ApiClient.layer.pipe(
    Layer.provide(apiHttpClientLayer),
    Layer.provide(unauthorizedHandlerLayer),
  );
  const authClientLayer = AuthClient.layer.pipe(Layer.provide(apiHttpClientLayer));
  const authSessionQueryLayer = AuthSessionQuery.layer.pipe(Layer.provide(authClientLayer));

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
    authClientLayer,
    authSessionQueryLayer,
    SessionProviderLayer,
  );
}

export function makeCaseHostLayer(flush?: TestHost.Flush) {
  return Layer.mergeAll(TestMediaQueries.layer, TestGlobalEvents.layer, TestFiles.layer).pipe(
    Layer.provideMerge(TestHost.layer(flush !== undefined ? { flush } : undefined)),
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
