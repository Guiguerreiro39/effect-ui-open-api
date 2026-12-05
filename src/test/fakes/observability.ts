import type * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as Layer from "effect/Layer";
import type * as LogLevel from "effect/LogLevel";
import {
  makeLiveSessionTelemetry,
  SessionTelemetry,
  type TelemetryUser,
} from "#shared/observability/telemetry-user";

export interface RecordedErrorReport {
  readonly cause: Cause.Cause<unknown>;
  readonly error: Error;
  readonly severity: LogLevel.Severity;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly timestamp: bigint;
}

export interface TestErrorReporterHandle {
  readonly reporter: ErrorReporter.ErrorReporter;
  readonly reports: () => ReadonlyArray<RecordedErrorReport>;
  readonly clear: () => void;
  readonly layer: Layer.Layer<TestErrorReporter>;
}

export class TestErrorReporter extends Context.Service<
  TestErrorReporter,
  TestErrorReporterHandle
>()("@test/TestErrorReporter") {}

export interface MakeTestErrorReporterOptions {
  readonly mergeWithExisting?: boolean | undefined;
}

/**
 * Browser-safe in-memory recording `ErrorReporter` fake (`ADR-0006`, `ADR-0007`).
 * Preserves Effect's built-in `WeakSet` deduplication, `Interrupt` suppression,
 * `[ErrorReporter.ignore]`, `[ErrorReporter.severity]`, and `[ErrorReporter.attributes]`.
 */
export function makeTestErrorReporter(
  options: MakeTestErrorReporterOptions = {},
): TestErrorReporterHandle {
  const entries: Array<RecordedErrorReport> = [];

  const reporter = ErrorReporter.make(({ cause, error, severity, attributes, timestamp }) => {
    entries.push({
      cause,
      error,
      severity,
      attributes: { ...attributes },
      timestamp,
    });
  });

  const handle: TestErrorReporterHandle = {
    reporter,
    reports: () => [...entries],
    clear: () => {
      entries.length = 0;
    },
    layer: Layer.mergeAll(
      Layer.succeed(TestErrorReporter, {} as TestErrorReporterHandle),
      ErrorReporter.layer([reporter], {
        mergeWithExisting: options.mergeWithExisting ?? true,
      }),
    ),
  };

  // Bind the real handle instance into the service layer.
  const boundLayer = Layer.mergeAll(
    Layer.succeed(TestErrorReporter, handle),
    ErrorReporter.layer([reporter], {
      mergeWithExisting: options.mergeWithExisting ?? true,
    }),
  );

  return {
    ...handle,
    layer: boundLayer,
  };
}

export interface TestSessionTelemetryHandle {
  readonly current: () => TelemetryUser;
  readonly history: () => ReadonlyArray<TelemetryUser>;
  readonly clear: () => void;
  readonly layer: Layer.Layer<SessionTelemetry | TestSessionTelemetry>;
}

export class TestSessionTelemetry extends Context.Service<
  TestSessionTelemetry,
  TestSessionTelemetryHandle
>()("@test/TestSessionTelemetry") {}

/**
 * Browser-safe recording `SessionTelemetry` fake (`ADR-0006`, `ADR-0007`).
 * Captures every non-PII `TelemetryUser` transition while still notifying subscribers.
 */
export function makeTestSessionTelemetry(
  initialUser: TelemetryUser = null,
): TestSessionTelemetryHandle {
  const live = makeLiveSessionTelemetry(initialUser);
  const transitions: Array<TelemetryUser> = [];

  const recordingService: typeof SessionTelemetry.Service = {
    getUser: () => live.getUser(),
    getUserSync: () => live.getUserSync(),
    subscribe: (listener) => live.subscribe(listener),
    setUser: Effect.fnUntraced(function* (next: TelemetryUser) {
      const before = live.getUserSync();
      yield* live.setUser(next);
      const after = live.getUserSync();
      if (before !== after && (before?.id !== after?.id || before?.role !== after?.role)) {
        transitions.push(after);
      }
    }),
  };

  const handle: TestSessionTelemetryHandle = {
    current: () => live.getUserSync(),
    history: () => [...transitions],
    clear: () => {
      transitions.length = 0;
    },
    layer: Layer.empty as never,
  };

  const boundLayer = Layer.mergeAll(
    Layer.succeed(SessionTelemetry, recordingService),
    Layer.succeed(TestSessionTelemetry, handle),
  );

  return {
    ...handle,
    layer: boundLayer,
  };
}
