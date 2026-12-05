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
import { UploadFileRegistry } from "#shared/api/upload-file-registry";
import { Authorization } from "#shared/auth/rbac";
import { SessionProviderLayer } from "#shared/auth/session-provider";
import { ClientConfig, type ClientEnvRecord } from "#shared/config/client";
import { ThemeStorage, type ThemeStorageMemoryOptions } from "#shared/lib/theme";
import { AppRoute } from "#shared/routing/routes";
import { ThemeProviderLayer } from "#shared/ui/theme-provider";
import { makeTestBrowserDownload, type TestBrowserDownloadHandle } from "./browser-download.ts";
import {
  jsonResponse,
  makeTestHttpClient,
  type TestHttpClientHandle,
  type TestHttpRouteHandler,
  type TestHttpRouteRule,
  type TestHttpRoutes,
} from "./http.ts";
import {
  makeTestErrorReporter,
  makeTestSessionTelemetry,
  type TestErrorReporterHandle,
  type TestSessionTelemetryHandle,
} from "./observability.ts";
import { makeTestUploadTransport, type TestUploadTransportHandle } from "./upload.ts";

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

function makeDefaultMeResponse(session: AuthEnvelope): Response {
  return jsonResponse({
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    emailVerified: session.user.emailVerified ?? true,
    image: session.user.image ?? null,
    role: session.user.role ?? "user",
    createdAt: session.user.createdAt ?? "2026-01-15T10:00:00.000Z",
    updatedAt: session.user.updatedAt ?? "2026-01-15T10:00:00.000Z",
  });
}

function mergeDefaultSessionRoute(
  routes: TestHttpRoutes | undefined,
  auth: TestAuthPreset | undefined,
): TestHttpRoutes {
  const resolvedSession = resolveAuthPreset(auth);
  const defaultSessionHandler: TestHttpRouteHandler = () =>
    jsonResponse(withWireToken(resolvedSession));
  const defaultMeHandler: TestHttpRouteHandler | undefined =
    resolvedSession !== null ? () => makeDefaultMeResponse(resolvedSession) : undefined;

  if (routes === undefined) {
    return {
      "GET /api/auth/get-session": defaultSessionHandler,
      ...(defaultMeHandler !== undefined ? { "GET /api/v1/me": defaultMeHandler } : {}),
    };
  }

  if (Array.isArray(routes)) {
    const hasSessionRoute = routes.some((rule) => rule.label.includes("/api/auth/get-session"));
    const hasMeRoute = routes.some((rule) => rule.label.includes("/api/v1/me"));
    const appended: Array<TestHttpRouteRule> = [...routes];
    if (!hasSessionRoute) {
      appended.push({
        label: "GET /api/auth/get-session",
        match: (ctx) => ctx.method === "GET" && ctx.pathname === "/api/auth/get-session",
        handle: defaultSessionHandler,
      });
    }
    if (!hasMeRoute && defaultMeHandler !== undefined) {
      appended.push({
        label: "GET /api/v1/me",
        match: (ctx) => ctx.method === "GET" && ctx.pathname === "/api/v1/me",
        handle: defaultMeHandler,
      });
    }
    return appended;
  }

  return {
    ...(!("GET /api/auth/get-session" in routes)
      ? { "GET /api/auth/get-session": defaultSessionHandler }
      : {}),
    ...(defaultMeHandler !== undefined && !("GET /api/v1/me" in routes)
      ? { "GET /api/v1/me": defaultMeHandler }
      : {}),
    ...routes,
  };
}

export interface AppTestLayerOptions {
  readonly url?: string | undefined;
  readonly auth?: TestAuthPreset | undefined;
  readonly clientEnv?: ClientEnvRecord | undefined;
  readonly theme?: ThemeStorageMemoryOptions | undefined;
  readonly httpRoutes?: TestHttpRoutes | undefined;
  readonly httpClient?: TestHttpClientHandle | undefined;
  readonly uploadTransport?: TestUploadTransportHandle | undefined;
  readonly browserDownload?: TestBrowserDownloadHandle | undefined;
  readonly errorReporter?: TestErrorReporterHandle | undefined;
  readonly sessionTelemetry?: TestSessionTelemetryHandle | undefined;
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
  const uploadTransport = options.uploadTransport ?? makeTestUploadTransport({ mode: "auto" });
  const browserDownload = options.browserDownload ?? makeTestBrowserDownload();
  const errorReporter = options.errorReporter ?? makeTestErrorReporter();
  const sessionTelemetry = options.sessionTelemetry ?? makeTestSessionTelemetry();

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
    Authorization.layer,
    SessionProviderLayer,
    uploadTransport.layer,
    UploadFileRegistry.layer,
    browserDownload.layer,
    errorReporter.layer,
    sessionTelemetry.layer,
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
