import * as Html from "@effect/ui/html/Html";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { BadRequestError, InternalServerError, UnauthorizedError } from "#shared/api/errors";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { SessionProvider, SessionProviderLayer } from "#shared/auth/session-provider";
import {
  SessionTelemetry,
  type TelemetryUser,
  toTelemetryUser,
} from "#shared/observability/telemetry-user";
import { makeAppTestLayer, makeTestSession, TEST_ADMIN_SESSION } from "#test/fakes/app-layer";
import { jsonResponse } from "#test/fakes/http";
import {
  makeTestErrorReporter,
  makeTestSessionTelemetry,
  TestErrorReporter,
  TestSessionTelemetry,
} from "#test/fakes/observability";

describe("shared/observability/telemetry-user", () => {
  it("normalizes user objects to strictly non-PII TelemetryUser { id, role } | null (never email)", () => {
    expect(toTelemetryUser(null)).toBeNull();
    expect(toTelemetryUser(undefined)).toBeNull();

    const adminTelemetry = toTelemetryUser({
      id: "user_admin_1",
      role: "admin",
      email: "admin@secret.example",
      name: "Admin Secret",
    } as { readonly id: string; readonly role: string });

    expect(adminTelemetry).toEqual({ id: "user_admin_1", role: "admin" });
    expect(Object.keys(adminTelemetry ?? {})).toEqual(["id", "role"]);
    expect(JSON.stringify(adminTelemetry)).not.toContain("admin@secret.example");
    expect(JSON.stringify(adminTelemetry)).not.toContain("email");

    const unknownRoleTelemetry = toTelemetryUser({
      id: "user_basic_1",
      role: "unknown-role",
    });
    expect(unknownRoleTelemetry).toEqual({ id: "user_basic_1", role: "unknown" });

    const missingRoleTelemetry = toTelemetryUser({
      id: "user_basic_2",
      role: null,
    });
    expect(missingRoleTelemetry).toEqual({ id: "user_basic_2", role: "unknown" });
  });

  it.effect("SessionTelemetry.layerNoop returns null and ignores setUser updates", () =>
    Effect.gen(function* () {
      const telemetry = yield* SessionTelemetry;
      expect(yield* telemetry.getUser()).toBeNull();
      expect(telemetry.getUserSync()).toBeNull();

      const observed: Array<TelemetryUser> = [];
      const unsubscribe = yield* telemetry.subscribe((user) => {
        observed.push(user);
      });

      yield* telemetry.setUser({ id: "u1", role: "admin" });
      expect(yield* telemetry.getUser()).toBeNull();
      expect(telemetry.getUserSync()).toBeNull();
      expect(observed).toEqual([]);
      unsubscribe();
    }).pipe(Effect.provide(SessionTelemetry.layerNoop)),
  );

  it.effect(
    "SessionTelemetry.live stores non-PII user, deduplicates updates, and notifies subscribers",
    () =>
      Effect.gen(function* () {
        const telemetry = yield* SessionTelemetry;
        const observed: Array<TelemetryUser> = [];
        const unsubscribe = yield* telemetry.subscribe((user) => {
          observed.push(user);
        });

        yield* telemetry.setUser({ id: "u1", role: "user" });
        yield* telemetry.setUser({ id: "u1", role: "user" });
        yield* telemetry.setUser({ id: "u2", role: "admin" });
        yield* telemetry.setUser(null);
        yield* telemetry.setUser(null);

        expect(yield* telemetry.getUser()).toBeNull();
        expect(observed).toEqual([{ id: "u1", role: "user" }, { id: "u2", role: "admin" }, null]);

        unsubscribe();
        yield* telemetry.setUser({ id: "u3", role: "user" });
        expect(observed).toHaveLength(3);
        expect(telemetry.getUserSync()).toEqual({ id: "u3", role: "user" });
      }).pipe(Effect.provide(SessionTelemetry.live)),
  );

  it.effect(
    "makeTestSessionTelemetry and makeTestErrorReporter record transitions and Defect reports",
    () =>
      Effect.gen(function* () {
        const telemetryFake = yield* TestSessionTelemetry;
        const telemetry = yield* SessionTelemetry;
        const errorReporterFake = yield* TestErrorReporter;

        yield* telemetry.setUser({ id: "user_1", role: "admin" });
        yield* telemetry.setUser(null);

        expect(telemetryFake.history()).toEqual([{ id: "user_1", role: "admin" }, null]);
        expect(telemetryFake.current()).toBeNull();

        const ignored400 = new BadRequestError({
          status: 400,
          code: "BAD_REQUEST",
          message: "Bad input",
          requestId: "req-400",
        });
        const defect500 = new InternalServerError({
          status: 500,
          code: "INTERNAL_SERVER_ERROR",
          message: "Boom",
          requestId: "req-500",
        });

        yield* ErrorReporter.report(Cause.fail(ignored400));
        yield* ErrorReporter.report(Cause.interrupt(1));
        yield* ErrorReporter.report(Cause.fail(defect500));
        // Duplicate report of the same object is deduplicated via WeakSet
        yield* ErrorReporter.report(Cause.fail(defect500));

        const reports = errorReporterFake.reports();
        expect(reports).toHaveLength(1);
        expect(reports[0]?.severity).toBe("Error");
        expect(reports[0]?.attributes).toMatchObject({
          status: 500,
          code: "INTERNAL_SERVER_ERROR",
          requestId: "req-500",
        });
      }).pipe(
        Effect.provide(
          Layer.mergeAll(makeTestSessionTelemetry().layer, makeTestErrorReporter().layer),
        ),
      ),
  );

  it.effect(
    "SessionProvider propagates strictly non-PII { id, role } | null to SessionTelemetry across login and 401 expiry",
    () => {
      const TelemetryReader = Html.component({
        name: "TelemetryReader",
        model: Schema.Null,
        message: Schema.Never,
        reads: {
          session: {
            owner: SessionProvider,
            onChange: () => undefined,
          },
        },
      }).make({
        init: () => null,
        update: ($) => $.model,
        view: (h) => h.div.children(h.reads.session.user?.id ?? "anon"),
      });

      const Harness = Html.component({
        name: "TelemetryHarness",
        model: Schema.Null,
        message: Schema.Never,
      }).make({
        init: () => null,
        update: ($) => $.model,
        view: (h) =>
          SessionProvider(h, {
            view: () => TelemetryReader(h, {}),
          }),
      });

      const sessionTelemetry = makeTestSessionTelemetry();
      const customSession = makeTestSession({
        id: TEST_ADMIN_SESSION.user.id,
        email: "private-admin@secret.test",
        role: "admin",
      });

      const appLayer = makeAppTestLayer({
        auth: { session: customSession },
        sessionTelemetry,
        httpRoutes: {
          "GET /api/v1/protected-check": () =>
            jsonResponse(
              {
                error: {
                  code: "UNAUTHORIZED",
                  message: "Expired",
                  requestId: "req-401-telemetry",
                },
              },
              { status: 401 },
            ),
        },
      });

      return Effect.gen(function* () {
        yield* HtmlPlay.make(Harness, {});
        yield* TestHost.settle;

        expect(sessionTelemetry.current()).toEqual({
          id: TEST_ADMIN_SESSION.user.id,
          role: "admin",
        });
        expect(JSON.stringify(sessionTelemetry.history())).not.toContain(
          "private-admin@secret.test",
        );

        // Trigger 401 expiry via UnauthorizedHandler
        const handler = yield* UnauthorizedHandler;
        yield* handler.onUnauthorized(
          new UnauthorizedError({
            status: 401,
            code: "UNAUTHORIZED",
            message: "Session expired",
            requestId: "req-401-telemetry",
          }),
        );
        yield* TestHost.settle;

        expect(sessionTelemetry.current()).toBeNull();
        expect(sessionTelemetry.history()).toEqual([
          { id: TEST_ADMIN_SESSION.user.id, role: "admin" },
          null,
        ]);
      }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(appLayer, SessionProviderLayer)));
    },
  );
});
