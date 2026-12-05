import * as Html from "@effect/ui/html/Html";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as Query from "@effect/ui/Query";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as References from "effect/References";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { createTasksLiveEventStream } from "#features/tasks/api/tasks";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  PayloadTooLargeError,
  parseStorageUploadError,
  RateLimitedError,
  SchemaDecodeError,
  ServiceUnavailableError,
  UnauthorizedError,
  UnknownError,
  UnsupportedMediaTypeError,
  UploadAbortedError,
  ValidationError,
} from "#shared/api/errors";
import {
  consoleErrorReporterLayer,
  effectUiCrashLoggerLayer,
  installBrowserErrorListeners,
  logExpectedDomainError,
  noopErrorReporterLayer,
  queryProblemsLoggerLayer,
  redactPii,
  serverErrorReporterLayer,
} from "#shared/observability/error-reporting";
import { SessionTelemetry } from "#shared/observability/telemetry-user";
import { makeAppTestLayer } from "#test/fakes/app-layer";
import { makeTestErrorReporter, makeTestSessionTelemetry } from "#test/fakes/observability";
import { formatSseFrame, makeStaticSseResponse } from "#test/fakes/sse";

interface CapturedLog {
  readonly level: string;
  readonly message: unknown;
  readonly annotations: Readonly<Record<string, unknown>>;
}

function makeRecordingLogger() {
  const logs: Array<CapturedLog> = [];
  const logger = Logger.make(({ logLevel, message, fiber }) => {
    logs.push({
      level: logLevel,
      message,
      annotations: fiber.getRef(References.CurrentLogAnnotations),
    });
  });
  return {
    logs,
    layer: Logger.layer([logger], { mergeWithExisting: false }),
  };
}

describe("shared/observability/error-reporting", () => {
  it.effect(
    "enforces Defect discipline across all 14 error classes (+ UploadAbortedError) through ErrorReporter",
    () => {
      const errorReporter = makeTestErrorReporter({ mergeWithExisting: false });

      const expected4xx = [
        new BadRequestError({
          status: 400,
          code: "BAD_REQUEST",
          message: "bad",
          requestId: "r400",
        }),
        new UnauthorizedError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "unauth",
          requestId: "r401",
        }),
        new ForbiddenError({
          status: 403,
          code: "FORBIDDEN",
          message: "forbid",
          requestId: "r403",
        }),
        new NotFoundError({
          status: 404,
          code: "NOT_FOUND",
          message: "missing",
          requestId: "r404",
        }),
        new ConflictError({
          status: 409,
          code: "CONFLICT",
          message: "conflict",
          requestId: "r409",
        }),
        new PayloadTooLargeError({
          status: 413,
          code: "PAYLOAD_TOO_LARGE",
          message: "large",
          requestId: "r413",
        }),
        new UnsupportedMediaTypeError({
          status: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          message: "unsupported",
          requestId: "r415",
        }),
        new ValidationError({
          status: 422,
          code: "VALIDATION_ERROR",
          message: "invalid",
          requestId: "r422",
          issues: [],
        }),
        new RateLimitedError({
          status: 429,
          code: "RATE_LIMIT_EXCEEDED",
          message: "slow",
          requestId: "r429",
        }),
        parseStorageUploadError({
          status: 403,
          responseText: "<Error><Code>AccessDenied</Code></Error>",
        }),
        new UploadAbortedError({ message: "Canceled" }),
      ] as const;

      const defects = [
        new InternalServerError({
          status: 500,
          code: "INTERNAL_SERVER_ERROR",
          message: "boom",
          requestId: "r500",
        }),
        new ServiceUnavailableError({
          status: 503,
          code: "SERVICE_UNAVAILABLE",
          message: "down",
          requestId: "r503",
        }),
        new UnknownError({
          status: 502,
          code: "BAD_GATEWAY",
          message: "gateway",
          requestId: "r502",
        }),
        new SchemaDecodeError({
          path: "/api/v1/tasks",
          cause: new Error("bad shape"),
          requestId: "rdec",
        }),
        parseStorageUploadError({
          status: 500,
          responseText: JSON.stringify({ error: { code: "DISK_FULL", message: "full" } }),
        }),
        parseStorageUploadError({ status: null, isNetworkError: true }),
      ] as const;

      return Effect.gen(function* () {
        for (const err of expected4xx) {
          yield* ErrorReporter.report(Cause.fail(err));
        }
        expect(errorReporter.reports()).toHaveLength(0);

        for (const err of defects) {
          yield* ErrorReporter.report(Cause.fail(err));
        }

        const reports = errorReporter.reports();
        expect(reports).toHaveLength(6);
        for (const report of reports) {
          expect(report.severity).toBe("Error");
        }

        // Verify StorageUploadError 5xx and network attributes strictly omit uploadUrl & originalName
        const storage500Report = reports[4];
        expect(storage500Report?.attributes).toEqual({
          "http.status_code": 500,
          "storage.error_code": "DISK_FULL",
          "storage.network_error": false,
        });
        expect(Object.keys(storage500Report?.attributes ?? {})).not.toContain("uploadUrl");
        expect(Object.keys(storage500Report?.attributes ?? {})).not.toContain("originalName");

        const storageNetReport = reports[5];
        expect(storageNetReport?.attributes).toEqual({
          "http.status_code": null,
          "storage.error_code": "NETWORK_ERROR",
          "storage.network_error": true,
        });
      }).pipe(Effect.provide(errorReporter.layer));
    },
  );

  it.effect(
    "redacts password, rawInput, token, secret, authorization, and cookie in logExpectedDomainError breadcrumbs and includes non-PII user context",
    () => {
      const recordingLogger = makeRecordingLogger();
      const sessionTelemetry = makeTestSessionTelemetry({ id: "user_42", role: "user" });

      const redacted = redactPii({
        password: "hunter2",
        rawInput: { email: "a@b.com", nestedToken: "tok_123" },
        token: "jwt-secret",
        secret: "s3cr3t",
        Authorization: "Bearer super-secret",
        cookie: "better-auth.session_token=abc",
        safeField: "keep-me",
        nested: [{ clientSecret: "top-secret", ok: 123 }],
      });

      expect(redacted).toEqual({
        password: "[REDACTED]",
        rawInput: "[REDACTED]",
        token: "[REDACTED]",
        secret: "[REDACTED]",
        Authorization: "[REDACTED]",
        cookie: "[REDACTED]",
        safeField: "keep-me",
        nested: [{ clientSecret: "[REDACTED]", ok: 123 }],
      });

      return Effect.gen(function* () {
        const validationErr = new ValidationError({
          status: 422,
          code: "VALIDATION_ERROR",
          message: "Invalid form",
          requestId: "req-val-pii",
          issues: [{ code: "too_small", path: ["password"], message: "Too short" }],
          details: {
            password: "my-plain-password",
            rawInput: "super-sensitive-input",
            token: "tok_abc",
            secret: "sec_xyz",
            authorization: "Bearer xyz",
            cookie: "sid=123",
            field: "password",
          },
        });

        yield* logExpectedDomainError(validationErr, {
          operation: "POST /api/auth/sign-in/email",
          password: "my-plain-password",
          authorization: "Bearer xyz",
          cookie: "sid=123",
        });

        expect(recordingLogger.logs).toHaveLength(1);
        const entry = recordingLogger.logs[0];
        expect(entry?.level).toBe("Warn");
        expect(entry?.annotations["user.id"]).toBe("user_42");
        expect(entry?.annotations["user.role"]).toBe("user");
        expect(entry?.annotations["user.email"]).toBeUndefined();

        const serialized = JSON.stringify(entry);
        expect(serialized).not.toContain("my-plain-password");
        expect(serialized).not.toContain("super-sensitive-input");
        expect(serialized).not.toContain("tok_abc");
        expect(serialized).not.toContain("sec_xyz");
        expect(serialized).not.toContain("Bearer xyz");
        expect(serialized).not.toContain("sid=123");
        expect(serialized).toContain("[REDACTED]");
      }).pipe(Effect.provide(Layer.mergeAll(recordingLogger.layer, sessionTelemetry.layer)));
    },
  );

  it.effect(
    "effectUiCrashLoggerLayer forwards @effect/ui component crashes to ErrorReporter with WeakSet dedup and Interrupt suppression",
    () => {
      const errorReporter = makeTestErrorReporter({ mergeWithExisting: false });
      const silentBaseLogger = Logger.layer([Logger.make(() => undefined)], {
        mergeWithExisting: false,
      });

      const CrashingChild = Html.component({
        name: "CrashingChild",
        model: Schema.Null,
        message: Schema.Never,
      }).make({
        init: () => {
          throw new Error("Unexpected UI init explosion");
        },
        update: ($) => $.model,
        view: (h) => h.div.children("unreachable"),
      });

      const RootWithFallback = Html.component({
        name: "RootWithFallback",
        model: Schema.Null,
        message: Schema.Never,
      }).make({
        init: () => null,
        update: ($) => $.model,
        view: (h) =>
          h.div.children(
            CrashingChild(h, {
              fallback: () => h.div.children("Recovered fallback"),
            }),
          ),
      });

      const layer = Layer.mergeAll(
        errorReporter.layer,
        effectUiCrashLoggerLayer.pipe(Layer.provide(silentBaseLogger)),
      ).pipe(Layer.provideMerge(TestHost.layer()));

      return Effect.gen(function* () {
        yield* HtmlPlay.make(RootWithFallback, {});
        yield* TestHost.settle;

        // Interrupt-only logError must be suppressed
        yield* Effect.logError("Interrupted fiber", Cause.interrupt(99));

        const reports = errorReporter.reports();
        expect(reports).toHaveLength(1);
        expect(reports[0]?.error.message).toContain("Unexpected UI init explosion");
      }).pipe(Effect.scoped, Effect.provide(layer));
    },
  );

  it.effect("queryProblemsLoggerLayer routes Query.Problems into Effect.logWarning", () => {
    const recordingLogger = makeRecordingLogger();
    const layer = queryProblemsLoggerLayer.pipe(Layer.provideMerge(recordingLogger.layer));

    return Effect.gen(function* () {
      const problemsSink = yield* Query.Problems;
      problemsSink({
        _tag: "UncoveredWrite",
        message: "Write target not covered by active query",
      });

      expect(recordingLogger.logs).toHaveLength(1);
      expect(recordingLogger.logs[0]?.level).toBe("Warn");
      expect(recordingLogger.logs[0]?.annotations["query.problem.tag"]).toBe("UncoveredWrite");
      expect(String(recordingLogger.logs[0]?.message)).toContain("UncoveredWrite");
    }).pipe(Effect.provide(layer));
  });

  it.effect(
    "installBrowserErrorListeners forwards window error & unhandledrejection to ErrorReporter with WeakSet dedup and Interrupt suppression",
    () => {
      const errorReporter = makeTestErrorReporter({ mergeWithExisting: false });
      const target = new EventTarget();

      return Effect.gen(function* () {
        const services = yield* Effect.context<never>();
        const dispose = installBrowserErrorListeners({
          target,
          services,
        });

        try {
          const sharedErr = new TypeError("Uncaught DOM error");
          const errorEvent = Object.assign(new Event("error"), {
            error: sharedErr,
            message: sharedErr.message,
          });
          target.dispatchEvent(errorEvent);
          // Dispatching the exact same error object again must be deduplicated via WeakSet
          target.dispatchEvent(
            Object.assign(new Event("error"), {
              error: sharedErr,
              message: sharedErr.message,
            }),
          );

          const rejectionErr = new Error("Unhandled promise failure");
          target.dispatchEvent(
            Object.assign(new Event("unhandledrejection"), {
              reason: rejectionErr,
            }),
          );

          // Effect Interrupt cause must be suppressed
          target.dispatchEvent(
            Object.assign(new Event("unhandledrejection"), {
              reason: Cause.interrupt(7),
            }),
          );

          expect(errorReporter.reports()).toHaveLength(2);
          expect(errorReporter.reports()[0]?.error.message).toContain("Uncaught DOM error");
          expect(errorReporter.reports()[1]?.error.message).toContain("Unhandled promise failure");
        } finally {
          dispose();
        }

        // After dispose, further events must not be reported
        target.dispatchEvent(
          Object.assign(new Event("error"), {
            error: new Error("After dispose"),
            message: "After dispose",
          }),
        );
        expect(errorReporter.reports()).toHaveLength(2);
      }).pipe(Effect.provide(errorReporter.layer));
    },
  );

  it.effect("reports SSE SchemaDecodeError frames into ErrorReporter", () => {
    const errorReporter = makeTestErrorReporter({ mergeWithExisting: false });
    const appLayer = makeAppTestLayer({
      auth: "user",
      errorReporter,
      httpRoutes: {
        "GET /api/v1/tasks/live": ({ request }) =>
          makeStaticSseResponse(request, [
            formatSseFrame({
              event: "init",
              data: JSON.stringify({ broken: "not-a-task-page" }),
            }),
          ]),
      },
    });

    return Effect.gen(function* () {
      const events = yield* createTasksLiveEventStream(
        { scope: "own", limit: 20 },
        { jitter: false, heartbeatTimeout: "1 second" },
      ).pipe(
        Stream.takeUntil((ev) => ev._tag === "StreamWarning"),
        Stream.runCollect,
      );

      const warning = events.find((e) => e._tag === "StreamWarning");
      expect(warning?._tag === "StreamWarning" && warning.isDecodeError).toBe(true);

      const reports = errorReporter.reports();
      expect(reports).toHaveLength(1);
      expect(reports[0]?.severity).toBe("Error");
      expect(reports[0]?.attributes).toMatchObject({
        path: "SSE /api/v1/tasks/live (init)",
      });
    }).pipe(Effect.scoped, Effect.provide(appLayer));
  });

  it.effect("supports consoleErrorReporterLayer and noopErrorReporterLayer cleanly", () =>
    Effect.gen(function* () {
      yield* ErrorReporter.report(Cause.die(new Error("noop check"))).pipe(
        Effect.provide(noopErrorReporterLayer),
      );
      const customConsoleErrors: Array<ReadonlyArray<unknown>> = [];
      const devLayer = consoleErrorReporterLayer({
        onError: (...args) => customConsoleErrors.push(args),
      }).pipe(Layer.provide(SessionTelemetry.layerNoop));

      yield* ErrorReporter.report(
        Cause.fail(
          new InternalServerError({
            status: 500,
            code: "INTERNAL_SERVER_ERROR",
            message: "Dev console check",
            requestId: "req-dev-500",
          }),
        ),
      ).pipe(Effect.provide(devLayer));

      expect(customConsoleErrors).toHaveLength(1);
      expect(JSON.stringify(customConsoleErrors[0])).toContain("Dev console check");

      const jsonLines: Array<string> = [];
      const prodLayer = serverErrorReporterLayer({
        onError: (line) => jsonLines.push(line),
      }).pipe(Layer.provide(SessionTelemetry.layerNoop));

      yield* ErrorReporter.report(
        Cause.fail(
          new InternalServerError({
            status: 500,
            code: "INTERNAL_SERVER_ERROR",
            message: "Prod server defect",
            requestId: "req-prod-500",
          }),
        ),
      ).pipe(
        Effect.annotateLogs({
          "ssr.route": "Tasks",
          password: "must-be-redacted-in-prod",
        }),
        Effect.provide(prodLayer),
      );

      expect(jsonLines).toHaveLength(1);
      const parsed = JSON.parse(jsonLines[0] ?? "{}") as Record<string, unknown>;
      expect(parsed.event).toBe("error_report");
      expect(parsed.message).toBe("Prod server defect");
      expect(parsed.severity).toBe("Error");
      expect(jsonLines[0]).not.toContain("must-be-redacted-in-prod");
      expect(jsonLines[0]).toContain("[REDACTED]");
    }),
  );
});
