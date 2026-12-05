import * as Query from "@effect/ui/Query";
import * as Router from "@effect/ui/Router";
import { describe, expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as OtlpExporter from "effect/observability/OtlpExporter";
import { BadRequestError, InternalServerError } from "#shared/api/errors";
import { ClientConfig } from "#shared/config/client";
import {
  type DatadogLogsSdk,
  type DatadogRumSdk,
  makeDatadogBrowserLayer,
} from "#shared/observability/datadog-adapter";
import {
  effectUiCrashLoggerLayer,
  logExpectedDomainError,
  queryProblemsLoggerLayer,
} from "#shared/observability/error-reporting";
import { makeBrowserOtlpLayer } from "#shared/observability/otlp";
import {
  makeSentryBrowserLayer,
  type SentryBrowserSdk,
} from "#shared/observability/sentry-adapter";
import { SessionTelemetry } from "#shared/observability/telemetry-user";
import { AppRoute } from "#shared/routing/routes";
import { makeTestErrorReporter, makeTestSessionTelemetry } from "#test/fakes/observability";

describe("shared/observability Tier-2 browser adapters (Sentry & Datadog)", () => {
  it.effect(
    "Sentry adapter disables vendor fetch traceparent, enforces masked Replay, merges ErrorReporter, records redacted breadcrumbs, syncs non-PII user, and tracks route changes",
    () => {
      const initCalls: Array<Record<string, unknown>> = [];
      const tracingOptions: Array<Record<string, unknown>> = [];
      const replayOptions: Array<Record<string, unknown>> = [];
      const capturedExceptions: Array<{ readonly error: unknown; readonly context: unknown }> = [];
      const breadcrumbs: Array<Record<string, unknown>> = [];
      const setUserCalls: Array<unknown> = [];
      const setTagCalls: Array<{ readonly key: string; readonly value: string }> = [];

      const fakeSentry: SentryBrowserSdk = {
        init: (options) => {
          initCalls.push(options as Record<string, unknown>);
        },
        browserTracingIntegration: (options) => {
          tracingOptions.push((options ?? {}) as Record<string, unknown>);
          return { name: "BrowserTracing" };
        },
        replayIntegration: (options) => {
          replayOptions.push((options ?? {}) as Record<string, unknown>);
          return { name: "Replay" };
        },
        captureException: (error, context) => {
          capturedExceptions.push({ error, context });
        },
        addBreadcrumb: (breadcrumb) => {
          breadcrumbs.push(breadcrumb as Record<string, unknown>);
        },
        setUser: (user) => {
          setUserCalls.push(user);
        },
        setTag: (key, value) => {
          setTagCalls.push({ key, value });
        },
      };

      const existingReporter = makeTestErrorReporter({ mergeWithExisting: false });
      const sessionTelemetry = makeTestSessionTelemetry();
      const clientConfigLayer = ClientConfig.layerFromRecord({
        VITE_APP_VERSION: "2.3.4",
        VITE_SENTRY_DSN: "https://public@sentry.example.com/42",
        VITE_SENTRY_TRACES_SAMPLE_RATE: "0.25",
        VITE_SENTRY_REPLAY_SAMPLE_RATE: "0.15",
      }).pipe(Layer.orDie);
      const routerLayer = Router.memory({ routes: AppRoute, url: "/showcase" });

      const sentryLayer = makeSentryBrowserLayer({ sdk: fakeSentry }).pipe(
        Layer.provide(clientConfigLayer),
        Layer.provide(sessionTelemetry.layer),
        Layer.provide(routerLayer),
        Layer.provideMerge(existingReporter.layer),
      );

      const fullLayer = Layer.mergeAll(clientConfigLayer, sessionTelemetry.layer, routerLayer).pipe(
        Layer.provideMerge(sentryLayer),
      );

      return Effect.gen(function* () {
        // 1. Init config: vendor fetch traceparent disabled, Replay strictly masked
        expect(initCalls).toHaveLength(1);
        expect(initCalls[0]?.dsn).toBe("https://public@sentry.example.com/42");
        expect(initCalls[0]?.release).toBe("2.3.4");
        expect(initCalls[0]?.tracePropagationTargets).toEqual([]);
        expect(initCalls[0]?.tracesSampleRate).toBe(0.25);
        expect(initCalls[0]?.replaysSessionSampleRate).toBe(0.15);
        expect(tracingOptions[0]).toMatchObject({
          traceFetch: false,
          traceXHR: false,
        });
        expect(replayOptions[0]).toMatchObject({
          maskAllText: true,
          maskAllInputs: true,
        });

        // 2. SessionTelemetry syncs strictly { id, role } | null (never email)
        const telemetry = yield* SessionTelemetry;
        yield* telemetry.setUser({ id: "u_sentry_1", role: "admin" });
        yield* telemetry.setUser(null);
        expect(setUserCalls).toContainEqual({ id: "u_sentry_1", role: "admin" });
        expect(setUserCalls[setUserCalls.length - 1]).toBeNull();
        expect(JSON.stringify(setUserCalls)).not.toContain("email");

        // 3. ErrorReporter mergeWithExisting: both existing reporter AND Sentry receive 500; 400 ignored
        const ignored400 = new BadRequestError({
          status: 400,
          code: "BAD_REQUEST",
          message: "bad input",
          requestId: "req-sentry-400",
        });
        const defect500 = new InternalServerError({
          status: 500,
          code: "INTERNAL_SERVER_ERROR",
          message: "Sentry defect",
          requestId: "req-sentry-500",
        });
        yield* ErrorReporter.report(Cause.fail(ignored400));
        yield* ErrorReporter.report(Cause.fail(defect500));

        expect(existingReporter.reports()).toHaveLength(1);
        expect(capturedExceptions).toHaveLength(1);
        expect(JSON.stringify(capturedExceptions[0])).toContain("req-sentry-500");

        // 4. Logger warning breadcrumbs forwarded with PII redaction
        yield* logExpectedDomainError(ignored400, { password: "secret-password-sentry" });
        expect(breadcrumbs.some((b) => String(b.message).includes("bad input"))).toBe(true);
        expect(JSON.stringify(breadcrumbs)).not.toContain("secret-password-sentry");

        // 5. Route change tracking
        const router = yield* Router.Router;
        yield* router.navigate("/login");
        yield* Effect.yieldNow;
        expect(setTagCalls.some((t) => t.key === "route.path" && t.value === "/showcase")).toBe(
          true,
        );
        expect(setTagCalls.some((t) => t.key === "route.path" && t.value === "/login")).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(fullLayer));
    },
  );

  it.effect(
    "Datadog adapter disables vendor fetch traceparent, enforces mask-user-input Replay, merges ErrorReporter, records redacted breadcrumbs, syncs non-PII user, and calls startView on route changes",
    () => {
      const rumInitCalls: Array<Record<string, unknown>> = [];
      const logsInitCalls: Array<Record<string, unknown>> = [];
      const rumErrors: Array<{ readonly error: unknown; readonly context: unknown }> = [];
      const rumActions: Array<{ readonly name: string; readonly context: unknown }> = [];
      const rumViews: Array<string> = [];
      const rumUsers: Array<unknown> = [];
      const rumClearUsers: Array<number> = [];
      const logsWarns: Array<{ readonly message: string; readonly context: unknown }> = [];
      const logsErrors: Array<{ readonly message: string; readonly context: unknown }> = [];
      const logsUsers: Array<unknown> = [];
      const logsClearUsers: Array<number> = [];

      const fakeRum: DatadogRumSdk = {
        init: (config) => {
          rumInitCalls.push(config as Record<string, unknown>);
        },
        addError: (error, context) => {
          rumErrors.push({ error, context });
        },
        addAction: (name, context) => {
          rumActions.push({ name, context });
        },
        startView: (options) => {
          rumViews.push(typeof options === "string" ? options : (options.name ?? ""));
        },
        setUser: (user) => {
          rumUsers.push(user);
        },
        clearUser: () => {
          rumClearUsers.push(1);
        },
      };

      const fakeLogs: DatadogLogsSdk = {
        init: (config) => {
          logsInitCalls.push(config as Record<string, unknown>);
        },
        logger: {
          warn: (message, context) => {
            logsWarns.push({ message, context });
          },
          error: (message, context) => {
            logsErrors.push({ message, context });
          },
        },
        setUser: (user) => {
          logsUsers.push(user);
        },
        clearUser: () => {
          logsClearUsers.push(1);
        },
      };

      const existingReporter = makeTestErrorReporter({ mergeWithExisting: false });
      const sessionTelemetry = makeTestSessionTelemetry();
      const clientConfigLayer = ClientConfig.layerFromRecord({
        VITE_APP_VERSION: "3.0.1",
        VITE_DD_APPLICATION_ID: "dd-app-123",
        VITE_DD_CLIENT_TOKEN: "pub_dd_token_123",
        VITE_DD_SITE: "datadoghq.eu",
        VITE_DD_SERVICE: "effect-ui-open-api-web",
        VITE_DD_SESSION_SAMPLE_RATE: "80",
        VITE_DD_REPLAY_SAMPLE_RATE: "25",
      }).pipe(Layer.orDie);
      const routerLayer = Router.memory({ routes: AppRoute, url: "/showcase" });

      const ddLayer = makeDatadogBrowserLayer({ rum: fakeRum, logs: fakeLogs }).pipe(
        Layer.provide(clientConfigLayer),
        Layer.provide(sessionTelemetry.layer),
        Layer.provide(routerLayer),
        Layer.provideMerge(existingReporter.layer),
      );

      const fullLayer = Layer.mergeAll(clientConfigLayer, sessionTelemetry.layer, routerLayer).pipe(
        Layer.provideMerge(ddLayer),
      );

      return Effect.gen(function* () {
        // 1. Init config: vendor fetch traceparent disabled, mask-user-input enforced
        expect(rumInitCalls).toHaveLength(1);
        expect(rumInitCalls[0]).toMatchObject({
          applicationId: "dd-app-123",
          clientToken: "pub_dd_token_123",
          site: "datadoghq.eu",
          service: "effect-ui-open-api-web",
          version: "3.0.1",
          sessionSampleRate: 80,
          sessionReplaySampleRate: 25,
          defaultPrivacyLevel: "mask-user-input",
          allowedTracingUrls: [],
          trackViewsManually: true,
        });
        expect(logsInitCalls).toHaveLength(1);
        expect(logsInitCalls[0]).toMatchObject({
          clientToken: "pub_dd_token_123",
          site: "datadoghq.eu",
          service: "effect-ui-open-api-web",
          version: "3.0.1",
        });

        // 2. SessionTelemetry syncs strictly { id, role } and clears on null
        const telemetry = yield* SessionTelemetry;
        yield* telemetry.setUser({ id: "u_dd_1", role: "user" });
        yield* telemetry.setUser(null);
        expect(rumUsers).toEqual([{ id: "u_dd_1", role: "user" }]);
        expect(logsUsers).toEqual([{ id: "u_dd_1", role: "user" }]);
        expect(rumClearUsers).toHaveLength(1);
        expect(logsClearUsers).toHaveLength(1);
        expect(JSON.stringify(rumUsers)).not.toContain("email");

        // 3. ErrorReporter mergeWithExisting: both existing reporter AND Datadog receive 500; 400 ignored
        const ignored400 = new BadRequestError({
          status: 400,
          code: "BAD_REQUEST",
          message: "dd bad input",
          requestId: "req-dd-400",
        });
        const defect500 = new InternalServerError({
          status: 500,
          code: "INTERNAL_SERVER_ERROR",
          message: "Datadog defect",
          requestId: "req-dd-500",
        });
        yield* ErrorReporter.report(Cause.fail(ignored400));
        yield* ErrorReporter.report(Cause.fail(defect500));

        expect(existingReporter.reports()).toHaveLength(1);
        expect(rumErrors).toHaveLength(1);
        expect(logsErrors).toHaveLength(1);
        expect(JSON.stringify(rumErrors[0])).toContain("req-dd-500");

        // 4. Logger warning breadcrumbs forwarded with PII redaction
        yield* logExpectedDomainError(ignored400, { token: "secret-dd-token" });
        expect(rumActions.some((a) => a.name.includes("dd bad input"))).toBe(true);
        expect(logsWarns.some((w) => w.message.includes("dd bad input"))).toBe(true);
        expect(JSON.stringify(rumActions)).not.toContain("secret-dd-token");
        expect(JSON.stringify(logsWarns)).not.toContain("secret-dd-token");

        // 5. Route change tracking via startView
        const router = yield* Router.Router;
        yield* router.navigate("/tasks");
        yield* Effect.yieldNow;
        expect(rumViews).toContain("/showcase");
        expect(rumViews).toContain("/tasks");
      }).pipe(Effect.scoped, Effect.provide(fullLayer));
    },
  );

  it.effect(
    "composing BOTH Sentry and Datadog via Layer.provideMerge over Tier 1 + queryProblemsLoggerLayer delivers defects, crash logs, and Query.Problems to ALL sinks",
    () => {
      const sentryExceptions: Array<unknown> = [];
      const sentryBreadcrumbs: Array<Record<string, unknown>> = [];
      const ddRumErrors: Array<unknown> = [];
      const ddLogsWarns: Array<string> = [];
      const otlpUrls: Array<string> = [];

      const fakeFetch: typeof globalThis.fetch = async (input) => {
        otlpUrls.push(
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
        );
        return new Response(null, { status: 200 });
      };

      const fakeSentry: SentryBrowserSdk = {
        init: () => undefined,
        browserTracingIntegration: () => ({}),
        replayIntegration: () => ({}),
        captureException: (err) => {
          sentryExceptions.push(err);
        },
        addBreadcrumb: (b) => {
          sentryBreadcrumbs.push(b);
        },
        setUser: () => undefined,
        setTag: () => undefined,
      };

      const fakeRum: DatadogRumSdk = {
        init: () => undefined,
        addError: (err) => {
          ddRumErrors.push(err);
        },
        addAction: () => undefined,
        startView: () => undefined,
        setUser: () => undefined,
        clearUser: () => undefined,
      };

      const fakeLogs: DatadogLogsSdk = {
        init: () => undefined,
        logger: {
          warn: (msg) => {
            ddLogsWarns.push(msg);
          },
          error: () => undefined,
        },
        setUser: () => undefined,
        clearUser: () => undefined,
      };

      const clientConfigLayer = ClientConfig.layerFromRecord({
        VITE_OTLP_ENABLED: "true",
        VITE_SENTRY_DSN: "https://public@sentry.example.com/1",
        VITE_DD_APPLICATION_ID: "dd-app-both",
        VITE_DD_CLIENT_TOKEN: "pub_dd_both",
      }).pipe(Layer.orDie);
      const sessionTelemetry = makeTestSessionTelemetry();
      const routerLayer = Router.memory({ routes: AppRoute, url: "/showcase" });

      const tier1Layer = effectUiCrashLoggerLayer.pipe(
        Layer.provideMerge(
          makeBrowserOtlpLayer({ baseUrl: "http://localhost:3000/otlp" }).pipe(
            Layer.provide(clientConfigLayer),
          ),
        ),
        Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fakeFetch)),
      );

      const baseLayer = Layer.mergeAll(
        clientConfigLayer,
        sessionTelemetry.layer,
        routerLayer,
        tier1Layer,
      );

      const tier2BothLayer = makeDatadogBrowserLayer({ rum: fakeRum, logs: fakeLogs }).pipe(
        Layer.provideMerge(makeSentryBrowserLayer({ sdk: fakeSentry })),
      );

      const fullCompositionRoot = queryProblemsLoggerLayer.pipe(
        Layer.provideMerge(tier2BothLayer),
        Layer.provideMerge(baseLayer),
      );

      return Effect.gen(function* () {
        const reporters = yield* Effect.withFiber((f) =>
          Effect.succeed(f.getRef(ErrorReporter.CurrentErrorReporters)),
        );
        expect(reporters.size).toBeGreaterThanOrEqual(2);

        // 1. Direct 500 defect reaches BOTH Sentry and Datadog
        yield* ErrorReporter.report(
          Cause.fail(
            new InternalServerError({
              status: 500,
              code: "INTERNAL_SERVER_ERROR",
              message: "Dual sink defect",
              requestId: "req-dual-500",
            }),
          ),
        );
        expect(sentryExceptions).toHaveLength(1);
        expect(ddRumErrors).toHaveLength(1);

        // 2. Query.Problems warning flows into OTLP AND Sentry breadcrumbs AND Datadog logs
        const problemsSink = yield* Query.Problems;
        problemsSink({
          _tag: "UncoveredWrite",
          message: "Dual sink query problem",
        });

        const flusher = yield* OtlpExporter.Flusher;
        yield* flusher.flush;

        expect(
          sentryBreadcrumbs.some((b) => String(b.message).includes("Dual sink query problem")),
        ).toBe(true);
        expect(ddLogsWarns.some((m) => m.includes("Dual sink query problem"))).toBe(true);
        expect(otlpUrls.some((url) => url.endsWith("/otlp/v1/logs"))).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(fullCompositionRoot));
    },
  );
});
