import { datadogLogs } from "@datadog/browser-logs";
import { datadogRum } from "@datadog/browser-rum";
import * as Router from "@effect/ui/Router";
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

export interface DatadogRumSdk {
  readonly init: (config: Record<string, unknown>) => void;
  readonly addError: (error: unknown, context?: Record<string, unknown>) => void;
  readonly addAction: (name: string, context?: Record<string, unknown>) => void;
  readonly startView: (options: string | { readonly name: string }) => void;
  readonly setUser: (user: Record<string, unknown>) => void;
  readonly clearUser: () => void;
}

export interface DatadogLogsSdk {
  readonly init: (config: Record<string, unknown>) => void;
  readonly logger: {
    readonly warn: (message: string, context?: Record<string, unknown>) => void;
    readonly error: (message: string, context?: Record<string, unknown>) => void;
  };
  readonly setUser: (user: Record<string, unknown>) => void;
  readonly clearUser: () => void;
}

const defaultRumSdk: DatadogRumSdk = {
  init: (config) => datadogRum.init(config as unknown as Parameters<typeof datadogRum.init>[0]),
  addError: (error, context) => datadogRum.addError(error, context),
  addAction: (name, context) => datadogRum.addAction(name, context),
  startView: (options) =>
    typeof options === "string" ? datadogRum.startView(options) : datadogRum.startView(options),
  setUser: (user) => datadogRum.setUser(user),
  clearUser: () => datadogRum.clearUser(),
};

const defaultLogsSdk: DatadogLogsSdk = {
  init: (config) => datadogLogs.init(config as unknown as Parameters<typeof datadogLogs.init>[0]),
  logger: {
    warn: (message, context) => datadogLogs.logger.warn(message, context),
    error: (message, context) => datadogLogs.logger.error(message, context),
  },
  setUser: (user) => datadogLogs.setUser(user),
  clearUser: () => datadogLogs.clearUser(),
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

export interface DatadogBrowserLayerOptions {
  readonly rum?: DatadogRumSdk | undefined;
  readonly logs?: DatadogLogsSdk | undefined;
}

/**
 * Tier-2 optional browser Datadog RUM + Logs adapter (`ADR-0006`).
 * Dynamically imported ONLY at `src/app/entry-client.ts` when `VITE_DD_CLIENT_TOKEN` is configured.
 * - Disables vendor fetch `traceparent` injection (`allowedTracingUrls: []`) so Effect `HttpClient`
 *   remains the sole W3C `traceparent` emitter.
 * - Enforces masked Session Replay (`defaultPrivacyLevel: "mask-user-input"`).
 * - Subscribes to `ErrorReporter` (`mergeWithExisting: true`), `Logger` breadcrumbs,
 *   non-PII `SessionTelemetry` (`{ id, role } | null`), and `Router` route changes (`startView`).
 */
export function makeDatadogBrowserLayer(
  options: DatadogBrowserLayerOptions = {},
): Layer.Layer<never, never, ClientConfig | SessionTelemetry | Router.Router> {
  const rum = options.rum ?? defaultRumSdk;
  const logs = options.logs ?? defaultLogsSdk;

  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* ClientConfig;
      if (Option.isNone(config.ddClientToken)) {
        return Layer.empty;
      }

      const telemetry = yield* SessionTelemetry;
      const router = yield* Router.Router;
      const rumEnabled = Option.isSome(config.ddApplicationId);

      logs.init({
        clientToken: config.ddClientToken.value,
        site: config.ddSite,
        service: config.ddService,
        version: config.appVersion,
        forwardErrorsToLogs: false,
        sessionSampleRate: config.ddSessionSampleRate,
      });

      if (rumEnabled) {
        rum.init({
          applicationId: config.ddApplicationId.value,
          clientToken: config.ddClientToken.value,
          site: config.ddSite,
          service: config.ddService,
          version: config.appVersion,
          sessionSampleRate: config.ddSessionSampleRate,
          sessionReplaySampleRate: config.ddReplaySampleRate,
          defaultPrivacyLevel: "mask-user-input",
          allowedTracingUrls: [],
          trackViewsManually: true,
          trackUserInteractions: true,
          trackResources: true,
          trackLongTasks: true,
        });
      }

      const syncUser = (user: TelemetryUser) => {
        if (user === null) {
          if (rumEnabled) {
            rum.clearUser();
          }
          logs.clearUser();
          return;
        }
        const safeUser = { id: user.id, role: user.role };
        if (rumEnabled) {
          rum.setUser(safeUser);
        }
        logs.setUser(safeUser);
      };

      const ddErrorReporter = ErrorReporter.make(({ error, severity, attributes, fiber }) => {
        const logAnnotations = fiber.getRef(References.CurrentLogAnnotations);
        const userAttrs = toTelemetryUserAttributes(telemetry.getUserSync());
        const context = redactPii({
          severity,
          ...logAnnotations,
          ...attributes,
          ...userAttrs,
        }) as Record<string, unknown>;

        if (rumEnabled) {
          rum.addError(error, context);
        }
        logs.logger.error(error.message, context);
      });

      const ddBreadcrumbLogger = Logger.make(({ logLevel, message, fiber }) => {
        if (logLevel !== "Warn") {
          return;
        }
        const text = formatLogMessage(message);
        const annotations = fiber.getRef(References.CurrentLogAnnotations);
        const userAttrs = toTelemetryUserAttributes(telemetry.getUserSync());
        const context = redactPii({
          ...annotations,
          ...userAttrs,
        }) as Record<string, unknown>;

        if (rumEnabled) {
          rum.addAction(text, context);
        }
        logs.logger.warn(text, context);
      });

      const subscriptionsLayer = Layer.effectDiscard(
        Effect.gen(function* () {
          // Sync initial non-PII user & subscribe to SessionTelemetry changes
          const initialUser = telemetry.getUserSync();
          if (initialUser !== null) {
            syncUser(initialUser);
          }
          const unsubscribeUser = yield* telemetry.subscribe(syncUser);
          yield* Effect.addFinalizer(() => Effect.sync(unsubscribeUser));

          // Track initial view and subsequent Router transitions
          if (rumEnabled) {
            rum.startView({ name: toSafeRoutePath(router.location()) });
            yield* Effect.forkScoped(
              Stream.runForEach(router.changes, (loc) =>
                Effect.sync(() => {
                  rum.startView({ name: toSafeRoutePath(loc) });
                }),
              ),
            );
          }
        }),
      );

      return subscriptionsLayer.pipe(
        Layer.provideMerge(Logger.layer([ddBreadcrumbLogger], { mergeWithExisting: true })),
        Layer.provideMerge(ErrorReporter.layer([ddErrorReporter], { mergeWithExisting: true })),
      );
    }),
  );
}
