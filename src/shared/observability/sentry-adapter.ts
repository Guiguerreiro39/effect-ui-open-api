import * as Router from "@effect/ui/Router";
import * as Sentry from "@sentry/browser";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as References from "effect/References";
import * as Stream from "effect/Stream";
import { ClientConfig } from "#shared/config/client";
import { redactPii } from "#shared/observability/error-reporting";
import {
  SessionTelemetry,
  type TelemetryUser,
  toTelemetryUserAttributes,
} from "#shared/observability/telemetry-user";

export interface SentryBrowserSdk {
  readonly init: (options: Record<string, unknown>) => void;
  readonly browserTracingIntegration: (options?: Record<string, unknown>) => unknown;
  readonly replayIntegration: (options?: Record<string, unknown>) => unknown;
  readonly captureException: (error: unknown, context?: Record<string, unknown>) => unknown;
  readonly addBreadcrumb: (breadcrumb: Record<string, unknown>) => void;
  readonly setUser: (user: Record<string, unknown> | null) => void;
  readonly setTag: (key: string, value: string) => void;
}

const defaultSentrySdk: SentryBrowserSdk = {
  init: (options) => Sentry.init(options as Sentry.BrowserOptions),
  browserTracingIntegration: (options) =>
    Sentry.browserTracingIntegration(
      options as Parameters<typeof Sentry.browserTracingIntegration>[0],
    ),
  replayIntegration: (options) =>
    Sentry.replayIntegration(options as Parameters<typeof Sentry.replayIntegration>[0]),
  captureException: (error, context) =>
    Sentry.captureException(error, context as Parameters<typeof Sentry.captureException>[1]),
  addBreadcrumb: (breadcrumb) => Sentry.addBreadcrumb(breadcrumb as Sentry.Breadcrumb),
  setUser: (user) => Sentry.setUser(user as Sentry.User | null),
  setTag: (key, value) => Sentry.setTag(key, value),
};

function formatLogMessage(message: unknown): string {
  if (Array.isArray(message)) {
    return message
      .map((part) => (typeof part === "string" ? part : String(part)))
      .join(" ")
      .trim();
  }
  return typeof message === "string" ? message : String(message);
}

function toSafeRoutePath(location: Router.Location): string {
  const path = location.url.split("?")[0]?.split("#")[0];
  return path && path.length > 0 ? path : "/";
}

function toSentryUser(user: TelemetryUser): { readonly id: string; readonly role: string } | null {
  if (user === null) {
    return null;
  }
  return { id: user.id, role: user.role };
}

export interface SentryBrowserLayerOptions {
  readonly sdk?: SentryBrowserSdk | undefined;
}

/**
 * Tier-2 optional browser Sentry adapter (`ADR-0006`).
 * Dynamically imported ONLY at `src/app/entry-client.ts` when `VITE_SENTRY_DSN` is configured.
 * - Disables vendor fetch/XHR `traceparent` injection (`tracePropagationTargets: []`,
 *   `browserTracingIntegration({ traceFetch: false, traceXHR: false })`) so Effect `HttpClient`
 *   remains the sole W3C `traceparent` emitter.
 * - Enforces masked Session Replay (`maskAllText: true`, `maskAllInputs: true`, `blockAllMedia: true`).
 * - Subscribes to `ErrorReporter` (`mergeWithExisting: true`), `Logger` breadcrumbs,
 *   non-PII `SessionTelemetry` (`{ id, role } | null`), and `Router` route changes.
 */
export function makeSentryBrowserLayer(
  options: SentryBrowserLayerOptions = {},
): Layer.Layer<never, never, ClientConfig | SessionTelemetry | Router.Router> {
  const sdk = options.sdk ?? defaultSentrySdk;

  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* ClientConfig;
      if (Option.isNone(config.sentryDsn)) {
        return Layer.empty;
      }

      const telemetry = yield* SessionTelemetry;
      const router = yield* Router.Router;

      sdk.init({
        dsn: config.sentryDsn.value,
        release: config.appVersion,
        tracesSampleRate: config.sentryTracesSampleRate,
        replaysSessionSampleRate: config.sentryReplaySampleRate,
        replaysOnErrorSampleRate: 1.0,
        tracePropagationTargets: [],
        integrations: [
          sdk.browserTracingIntegration({
            traceFetch: false,
            traceXHR: false,
          }),
          sdk.replayIntegration({
            maskAllText: true,
            maskAllInputs: true,
            blockAllMedia: true,
          }),
        ],
      });

      const sentryErrorReporter = ErrorReporter.make(({ error, severity, attributes, fiber }) => {
        const logAnnotations = fiber.getRef(References.CurrentLogAnnotations);
        const userAttrs = toTelemetryUserAttributes(telemetry.getUserSync());
        const level = severity === "Fatal" ? "fatal" : severity === "Warn" ? "warning" : "error";
        sdk.captureException(error, {
          level,
          extra: redactPii({
            ...logAnnotations,
            ...attributes,
            ...userAttrs,
          }) as Record<string, unknown>,
        });
      });

      const sentryBreadcrumbLogger = Logger.make(({ logLevel, message, fiber }) => {
        if (logLevel !== "Warn" && logLevel !== "Error" && logLevel !== "Fatal") {
          return;
        }
        const annotations = fiber.getRef(References.CurrentLogAnnotations);
        const userAttrs = toTelemetryUserAttributes(telemetry.getUserSync());
        sdk.addBreadcrumb({
          category: "effect.log",
          level: logLevel === "Warn" ? "warning" : "error",
          message: formatLogMessage(message),
          data: redactPii({
            ...annotations,
            ...userAttrs,
          }) as Record<string, unknown>,
        });
      });

      const subscriptionsLayer = Layer.effectDiscard(
        Effect.gen(function* () {
          // Sync initial non-PII user & subscribe to reactive SessionTelemetry transitions
          sdk.setUser(toSentryUser(telemetry.getUserSync()));
          const unsubscribeUser = yield* telemetry.subscribe((user) => {
            sdk.setUser(toSentryUser(user));
          });
          yield* Effect.addFinalizer(() => Effect.sync(unsubscribeUser));

          // Record initial route and subscribe to Router changes
          const initialPath = toSafeRoutePath(router.location());
          sdk.setTag("route.path", initialPath);
          sdk.addBreadcrumb({
            category: "navigation",
            level: "info",
            message: initialPath,
          });

          yield* Effect.forkScoped(
            Stream.runForEach(router.changes, (loc) =>
              Effect.sync(() => {
                const nextPath = toSafeRoutePath(loc);
                sdk.setTag("route.path", nextPath);
                sdk.addBreadcrumb({
                  category: "navigation",
                  level: "info",
                  message: nextPath,
                });
              }),
            ),
          );
        }),
      );

      return subscriptionsLayer.pipe(
        Layer.provideMerge(Logger.layer([sentryBreadcrumbLogger], { mergeWithExisting: true })),
        Layer.provideMerge(ErrorReporter.layer([sentryErrorReporter], { mergeWithExisting: true })),
      );
    }),
  );
}
