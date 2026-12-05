import * as Query from "@effect/ui/Query";
import type * as Renderer from "@effect/ui/Renderer";
import * as Cause from "effect/Cause";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as References from "effect/References";
import { SessionTelemetry, toTelemetryUserAttributes } from "#shared/observability/telemetry-user";

export const REDACTED_VALUE = "[REDACTED]";

const SENSITIVE_KEY_TOKENS = [
  "password",
  "rawinput",
  "token",
  "secret",
  "authorization",
  "cookie",
] as const;

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SENSITIVE_KEY_TOKENS.some((token) => normalized.includes(token));
}

function redactPiiInternal(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Redacted.isRedacted(value)) {
    return REDACTED_VALUE;
  }
  if (depth > 8) {
    return "[TRUNCATED]";
  }
  if (typeof value !== "object") {
    return String(value);
  }
  if (seen.has(value)) {
    return "[CIRCULAR]";
  }
  seen.add(value);

  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactPiiInternal(item, seen, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = isSensitiveKey(key) ? REDACTED_VALUE : redactPiiInternal(entry, seen, depth + 1);
  }
  return out;
}

/**
 * Recursively redacts sensitive keys (`password`, `rawInput`, `token`, `secret`,
 * `authorization`, `cookie` — case-insensitive substring match) and `Redacted` values
 * before emitting expected `4xx` domain breadcrumbs (`ADR-0006`).
 */
export function redactPii(value: unknown): unknown {
  return redactPiiInternal(value, new WeakSet<object>(), 0);
}

function readErrorSummary(error: unknown): Readonly<Record<string, unknown>> {
  if (typeof error !== "object" || error === null) {
    return { errorMessage: String(error) };
  }
  const record = error as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  if (typeof record._tag === "string") {
    summary.errorTag = record._tag;
  }
  if (typeof record.status === "number") {
    summary.status = record.status;
  }
  if (typeof record.code === "string") {
    summary.code = record.code;
  }
  if (typeof record.requestId === "string") {
    summary.requestId = record.requestId;
  }
  if (record.details !== undefined) {
    summary.details = redactPii(record.details);
  }
  return summary;
}

/**
 * Emits a PII-redacted `Effect.logWarning` breadcrumb for expected `4xx` domain failures
 * without triggering `ErrorReporter` defect alerts (`ADR-0006`).
 */
export function logExpectedDomainError(
  error: unknown,
  context?: Readonly<Record<string, unknown>>,
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const maybeTelemetry = yield* Effect.serviceOption(SessionTelemetry);
    const userAttrs = Option.isSome(maybeTelemetry)
      ? toTelemetryUserAttributes(maybeTelemetry.value.getUserSync())
      : {};
    const summary = readErrorSummary(error);
    const sanitizedContext =
      context !== undefined ? (redactPii(context) as Readonly<Record<string, unknown>>) : {};
    const message =
      typeof error === "object" &&
      error !== null &&
      "message" in error &&
      typeof error.message === "string"
        ? error.message
        : "Expected domain error";

    yield* Effect.logWarning(`Expected domain error: ${message}`).pipe(
      Effect.annotateLogs({
        ...summary,
        ...sanitizedContext,
        ...userAttrs,
      }),
    );
  });
}

/**
 * Routes expected (`[ErrorReporter.ignore] = true`) failures to PII-redacted
 * `Effect.logWarning` breadcrumbs and unexpected failures (`5xx`, network,
 * `SchemaDecodeError`, `UnknownError`) to `ErrorReporter` (`ADR-0006`).
 */
export function reportDomainOrDefectError(
  error: unknown,
  context?: Readonly<Record<string, unknown>>,
): Effect.Effect<void> {
  if (ErrorReporter.isIgnored(error)) {
    return logExpectedDomainError(error, context);
  }
  return ErrorReporter.report(Cause.fail(error));
}

function isInterruptOnlyValue(value: unknown): boolean {
  if (Cause.isCause(value)) {
    return Cause.hasInterruptsOnly(value);
  }
  if (typeof value === "object" && value !== null) {
    if ("_tag" in value && value._tag === "Interrupt") {
      return true;
    }
    if ("name" in value && value.name === "InterruptError") {
      return true;
    }
  }
  return false;
}

function makeEffectUiCrashBridgeLogger(): Logger.Logger<unknown, void> {
  const seenCauses = new WeakSet<object>();

  return Logger.make(({ logLevel, cause, fiber, date }) => {
    if (logLevel !== "Error" && logLevel !== "Fatal") {
      return;
    }
    if (cause.reasons.length === 0 || Cause.hasInterruptsOnly(cause)) {
      return;
    }
    if (seenCauses.has(cause)) {
      return;
    }
    seenCauses.add(cause);

    const reporters = fiber.getRef(ErrorReporter.CurrentErrorReporters);
    if (reporters.size === 0) {
      return;
    }
    const timestamp = BigInt(date.getTime()) * 1_000_000n;
    for (const reporter of reporters) {
      reporter.report({ cause, fiber, timestamp });
    }
  });
}

/**
 * Bridges `@effect/ui` component crash logs (`Effect.logError("${path} failed in ${where}", cause)`)
 * into all active `ErrorReporter`s with `WeakSet` deduplication and `Interrupt` suppression (`ADR-0006`).
 */
export const effectUiCrashLoggerLayer: Layer.Layer<never> = Logger.layer(
  [makeEffectUiCrashBridgeLogger()],
  { mergeWithExisting: true },
);

/**
 * Routes `@effect/ui`'s `Query.Problems` diagnostics (`Head.Conflict`, `UncoveredWrite`,
 * `HydrationDecodeFailed`, etc.) to `Effect.logWarning` instead of `console.warn` (`ADR-0006`).
 */
export const queryProblemsLoggerLayer: Layer.Layer<never> = Layer.effect(
  Query.Problems,
  Effect.gen(function* () {
    const services = yield* Effect.context<never>();
    return (problem: Query.Problem.Any) => {
      try {
        Effect.runSyncWith(services)(
          Effect.logWarning(`[Query.Problem:${problem._tag}] ${problem.message}`).pipe(
            Effect.annotateLogs({ "query.problem.tag": problem._tag }),
          ),
        );
      } catch {
        // Never throw from the framework diagnostic sink.
      }
    };
  }),
);

/**
 * No-op `ErrorReporter` Layer for unconfigured or isolated test runtimes.
 */
export const noopErrorReporterLayer: Layer.Layer<never> = ErrorReporter.layer([]);

export interface ConsoleErrorReporterOptions {
  readonly mergeWithExisting?: boolean | undefined;
  readonly onError?: ((...args: ReadonlyArray<unknown>) => void) | undefined;
}

/**
 * Concise dev-mode console `ErrorReporter` Layer enriching defects with non-PII
 * `SessionTelemetry` attributes (`user.id`, `user.role`, never `email`).
 */
export function consoleErrorReporterLayer(
  options: ConsoleErrorReporterOptions = {},
): Layer.Layer<never> {
  return ErrorReporter.layer(
    [
      Effect.gen(function* () {
        const maybeTelemetry = yield* Effect.serviceOption(SessionTelemetry);
        const logError =
          options.onError ?? ((...args: ReadonlyArray<unknown>) => console.error(...args));

        return ErrorReporter.make(({ error, severity, attributes, fiber }) => {
          const userAttrs = Option.isSome(maybeTelemetry)
            ? toTelemetryUserAttributes(maybeTelemetry.value.getUserSync())
            : {};
          const logAnnotations = fiber.getRef(References.CurrentLogAnnotations);
          logError(
            `[ErrorReporter:${severity}]`,
            error.message,
            redactPii({
              ...logAnnotations,
              ...attributes,
              ...userAttrs,
            }),
          );
        });
      }),
    ],
    { mergeWithExisting: options.mergeWithExisting ?? true },
  );
}

export interface ServerErrorReporterOptions {
  readonly mergeWithExisting?: boolean | undefined;
  readonly onError?: ((line: string) => void) | undefined;
}

/**
 * Production server structured JSON `ErrorReporter` Layer (`ADR-0006`).
 * Emits single-line PII-redacted JSON defect records directly to `console.error`
 * (avoiding any recursive loop with `effectUiCrashLoggerLayer`) so SSR `500`
 * `rendered.failures` and `503` auth outages are always observable in production.
 */
export function serverErrorReporterLayer(
  options: ServerErrorReporterOptions = {},
): Layer.Layer<never> {
  return ErrorReporter.layer(
    [
      Effect.gen(function* () {
        const maybeTelemetry = yield* Effect.serviceOption(SessionTelemetry);
        const writeLine = options.onError ?? ((line: string) => console.error(line));

        return ErrorReporter.make(({ error, severity, attributes, fiber, timestamp }) => {
          const userAttrs = Option.isSome(maybeTelemetry)
            ? toTelemetryUserAttributes(maybeTelemetry.value.getUserSync())
            : {};
          const logAnnotations = fiber.getRef(References.CurrentLogAnnotations);
          const payload = redactPii({
            timestamp: new Date(Number(timestamp / 1_000_000n)).toISOString(),
            level: "ERROR",
            event: "error_report",
            severity,
            errorName: error.name,
            message: error.message,
            annotations: logAnnotations,
            attributes,
            ...userAttrs,
          });
          writeLine(JSON.stringify(payload));
        });
      }),
    ],
    { mergeWithExisting: options.mergeWithExisting ?? true },
  );
}

export interface BrowserErrorListenersOptions {
  readonly target?: EventTarget | undefined;
  readonly services: Context.Context<never>;
}

interface ErrorEventLike extends Event {
  readonly error?: unknown;
  readonly message?: string | undefined;
}

interface PromiseRejectionEventLike extends Event {
  readonly reason?: unknown;
}

/**
 * Attaches browser `window` `"error"` and `"unhandledrejection"` listeners forwarding
 * non-Effect uncaught crashes into `ErrorReporter` with `WeakSet` deduplication and
 * Effect `Interrupt` suppression (`ADR-0006`).
 */
export function installBrowserErrorListeners(options: BrowserErrorListenersOptions): () => void {
  const target = options.target ?? (typeof window !== "undefined" ? window : undefined);
  if (target === undefined) {
    return () => undefined;
  }

  const seen = new WeakSet<object>();

  const forward = (raw: unknown) => {
    if (isInterruptOnlyValue(raw)) {
      return;
    }
    if (typeof raw === "object" && raw !== null) {
      if (seen.has(raw)) {
        return;
      }
      seen.add(raw);
    }

    const cause = Cause.isCause(raw) ? raw : Cause.die(raw);
    if (Cause.hasInterruptsOnly(cause)) {
      return;
    }

    try {
      Effect.runSyncWith(options.services)(ErrorReporter.report(cause));
    } catch {
      // Never throw inside global error handlers.
    }
  };

  const onError = (event: Event) => {
    const errorEvent = event as ErrorEventLike;
    const raw =
      errorEvent.error !== undefined && errorEvent.error !== null
        ? errorEvent.error
        : new Error(errorEvent.message ?? "Uncaught browser error");
    forward(raw);
  };

  const onUnhandledRejection = (event: Event) => {
    const rejectionEvent = event as PromiseRejectionEventLike;
    forward(rejectionEvent.reason ?? new Error("Unhandled promise rejection"));
  };

  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onUnhandledRejection);

  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onUnhandledRejection);
  };
}

/**
 * Scoped Layer installing global browser `error`/`unhandledrejection` listeners
 * and removing them automatically on `Scope` close.
 */
export const browserErrorListenersLayer: Layer.Layer<never> = Layer.effectDiscard(
  Effect.gen(function* () {
    const services = yield* Effect.context<never>();
    yield* Effect.acquireRelease(
      Effect.sync(() => installBrowserErrorListeners({ services })),
      (dispose) => Effect.sync(dispose),
    );
  }),
);

/**
 * Reports all `@effect/ui` SSR `Rendered.failures` entries to `ErrorReporter`
 * with structured SSR path/phase/requestId annotations (`ADR-0006`).
 */
export function reportSsrFailures(
  failures: ReadonlyArray<Renderer.ServerFailure>,
  requestId: string,
): Effect.Effect<void> {
  return Effect.forEach(
    failures,
    (failure) =>
      ErrorReporter.report(failure.cause).pipe(
        Effect.annotateLogs({
          "ssr.component_path": failure.path,
          "ssr.phase": failure.in,
          requestId,
        }),
      ),
    { discard: true },
  );
}
