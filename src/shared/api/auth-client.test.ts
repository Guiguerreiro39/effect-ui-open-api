import * as Query from "@effect/ui/Query";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import { AuthClient } from "#shared/api/auth-client";
import { AuthSessionQuery } from "#shared/api/auth-session-query";
import { UnauthorizedError } from "#shared/api/errors";
import { ApiHttpClient } from "#shared/api/http-client";
import { AuthSessionTag, UserScopedTag } from "#shared/api/query-tags";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { ClientConfig } from "#shared/config/client";
import {
  emptyResponse,
  jsonResponse,
  makeTestHttpClient,
  type TestHttpRoutes,
  transportError,
} from "#test/fakes/http";
import { makeTestErrorReporter } from "#test/fakes/observability";

function makeAuthTestLayer(routes: TestHttpRoutes) {
  const testHttp = makeTestHttpClient(routes);
  const configLayer = ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie);
  const apiHttpLayer = ApiHttpClient.layerClient.pipe(
    Layer.provide(testHttp.httpClientLayer),
    Layer.provide(configLayer),
  );
  const authClientLayer = AuthClient.layer.pipe(Layer.provide(apiHttpLayer));
  const sessionQueryLayer = AuthSessionQuery.layer.pipe(Layer.provide(authClientLayer));

  return {
    testHttp,
    layer: Layer.mergeAll(
      configLayer,
      apiHttpLayer,
      authClientLayer,
      sessionQueryLayer,
      Query.layer(),
    ),
  };
}

describe("AuthClient (ADR-0003)", () => {
  it.effect("decodes GET /api/auth/get-session 200 null as unauthenticated null", () => {
    const { layer } = makeAuthTestLayer({
      "GET /api/auth/get-session": () => jsonResponse(null),
    });

    return Effect.gen(function* () {
      const auth = yield* AuthClient;
      const session = yield* auth.getSession();
      expect(session).toBeNull();
    }).pipe(Effect.provide(layer));
  });

  it.effect(
    "decodes GET /api/auth/get-session envelope and strips raw session.token from AuthSessionDataSchema",
    () => {
      const { testHttp, layer } = makeAuthTestLayer({
        "GET /api/auth/get-session": () =>
          jsonResponse({
            session: {
              id: "sess_1",
              userId: "user_1",
              expiresAt: "2026-12-31T00:00:00.000Z",
              token: "raw-secret-session-token-must-never-leak",
            },
            user: {
              id: "user_1",
              name: "Ada Lovelace",
              email: "ada@example.com",
              emailVerified: true,
              image: null,
              role: "admin",
            },
          }),
      });

      return Effect.gen(function* () {
        const auth = yield* AuthClient;
        const envelope = yield* auth.getSession();

        expect(envelope).not.toBeNull();
        expect(envelope?.user.id).toBe("user_1");
        expect(envelope?.user.role).toBe("admin");
        expect(envelope?.session.id).toBe("sess_1");
        expect("token" in (envelope?.session ?? {})).toBe(false);
        expect(JSON.stringify(envelope)).not.toContain("raw-secret-session-token");

        const requests = yield* testHttp.recorded();
        expect(requests).toHaveLength(1);
        expect(requests[0]?.headers["x-request-id"]).toBeTruthy();
        expect(requests[0]?.headers.traceparent).toMatch(
          /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/,
        );
        expect(requests[0]?.headers.b3).toBeUndefined();
      }).pipe(Effect.provide(layer));
    },
  );

  it.effect(
    "calls POST /api/auth/sign-in/email with unwrapped Redacted password and strips token from response",
    () => {
      const { testHttp, layer } = makeAuthTestLayer({
        "POST /api/auth/sign-in/email": () =>
          jsonResponse({
            redirect: false,
            token: "secret-signin-token",
            user: {
              id: "user_1",
              name: "Ada Lovelace",
              email: "ada@example.com",
              role: "user",
            },
          }),
      });

      return Effect.gen(function* () {
        const auth = yield* AuthClient;
        const result = yield* auth.signInEmail({
          email: "ada@example.com",
          password: Redacted.make("correct-horse-battery"),
        });

        expect(result.user.email).toBe("ada@example.com");
        expect(JSON.stringify(result)).not.toContain("secret-signin-token");

        const requests = yield* testHttp.recorded();
        expect(requests[0]?.method).toBe("POST");
        expect(requests[0]?.pathname).toBe("/api/auth/sign-in/email");
        expect(requests[0]?.body).toEqual({
          email: "ada@example.com",
          password: "correct-horse-battery",
        });
      }).pipe(Effect.provide(layer));
    },
  );

  it.effect(
    "normalizes Better Auth flat 401 and Hono 422 validation envelopes through shared error normalizer",
    () => {
      const { layer } = makeAuthTestLayer({
        "POST /api/auth/sign-in/email": () =>
          jsonResponse(
            { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" },
            { status: 401, headers: { "x-request-id": "req-auth-401" } },
          ),
        "POST /api/auth/sign-up/email": () =>
          jsonResponse(
            {
              error: {
                code: "VALIDATION_ERROR",
                message: "Validation failed",
                requestId: "req-auth-422",
                details: [{ path: ["email"], message: "Email already exists" }],
              },
            },
            { status: 422 },
          ),
      });

      return Effect.gen(function* () {
        const auth = yield* AuthClient;

        const signInExit = yield* Effect.exit(
          auth.signInEmail({
            email: "ada@example.com",
            password: Redacted.make("wrong-password"),
          }),
        );
        expect(Exit.isFailure(signInExit)).toBe(true);
        if (Exit.isFailure(signInExit)) {
          const err = signInExit.cause.reasons[0];
          expect(err?._tag).toBe("Fail");
          if (err?._tag === "Fail") {
            expect(err.error._tag).toBe("UnauthorizedError");
            if (err.error._tag === "UnauthorizedError") {
              expect(err.error.code).toBe("INVALID_EMAIL_OR_PASSWORD");
              expect(err.error.message).toBe("Invalid email or password");
              expect(err.error.requestId).toBe("req-auth-401");
            }
          }
        }

        const signUpExit = yield* Effect.exit(
          auth.signUpEmail({
            name: "Ada",
            email: "ada@example.com",
            password: Redacted.make("password123"),
          }),
        );
        expect(Exit.isFailure(signUpExit)).toBe(true);
        if (Exit.isFailure(signUpExit)) {
          const err = signUpExit.cause.reasons[0];
          expect(err?._tag).toBe("Fail");
          if (err?._tag === "Fail") {
            expect(err.error._tag).toBe("ValidationError");
            if (err.error._tag === "ValidationError") {
              expect(err.error.issues).toEqual([
                { path: ["email"], message: "Email already exists" },
              ]);
            }
          }
        }
      }).pipe(Effect.provide(layer));
    },
  );

  it.effect("calls POST /api/auth/sign-out with {} JSON body and handles 200/204", () => {
    const { testHttp, layer } = makeAuthTestLayer({
      "POST /api/auth/sign-out": () => emptyResponse(204),
    });

    return Effect.gen(function* () {
      const auth = yield* AuthClient;
      const res = yield* auth.signOut();
      expect(res.success).toBe(true);

      const requests = yield* testHttp.recorded();
      expect(requests[0]?.method).toBe("POST");
      expect(requests[0]?.pathname).toBe("/api/auth/sign-out");
      expect(requests[0]?.body).toEqual({});
    }).pipe(Effect.provide(layer));
  });

  it.effect("maps transport failures on getSession to UnknownError", () => {
    const { layer } = makeAuthTestLayer({
      "GET /api/auth/get-session": ({ request }) => transportError(request, "ECONNREFUSED"),
    });

    return Effect.gen(function* () {
      const auth = yield* AuthClient;
      const exit = yield* Effect.exit(auth.getSession());
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const reason = exit.cause.reasons[0];
        expect(reason?._tag).toBe("Fail");
        if (reason?._tag === "Fail") {
          expect(reason.error._tag).toBe("UnknownError");
        }
      }
    }).pipe(Effect.provide(layer));
  });

  it.effect(
    "reports 5xx, transport, and decode defects to ErrorReporter while ignoring expected 4xx",
    () => {
      const reporter = makeTestErrorReporter({ mergeWithExisting: false });
      let sessionCalls = 0;
      const { layer } = makeAuthTestLayer({
        "GET /api/auth/get-session": ({ request }) => {
          sessionCalls += 1;
          if (sessionCalls === 1) {
            return jsonResponse(
              {
                error: { code: "INTERNAL_SERVER_ERROR", message: "Auth DB down", requestId: "a1" },
              },
              { status: 500 },
            );
          }
          if (sessionCalls === 2) {
            return transportError(request, "ECONNREFUSED");
          }
          return jsonResponse({ unexpectedShape: true }, { status: 200 });
        },
        "POST /api/auth/sign-in/email": () =>
          jsonResponse({ code: "INVALID_CREDENTIALS", message: "Bad password" }, { status: 401 }),
      });

      return Effect.gen(function* () {
        const auth = yield* AuthClient;
        yield* Effect.flip(auth.getSession());
        yield* Effect.flip(auth.getSession());
        yield* Effect.flip(auth.getSession());
        yield* Effect.flip(
          auth.signInEmail({ email: "ada@example.com", password: Redacted.make("wrong") }),
        );
        // 500 + transport + SchemaDecodeError = 3; 401 is ignored
        expect(reporter.reports()).toHaveLength(3);
      }).pipe(Effect.provide(Layer.mergeAll(layer, reporter.layer)));
    },
  );
});

describe("AuthSessionQuery & Query Tags", () => {
  it.effect(
    "tags AuthSessionQuery exclusively with AuthSessionTag (distinct from UserScopedTag)",
    () => {
      expect(AuthSessionTag.name).toBe("auth-session");
      expect(UserScopedTag.name).toBe("user-scoped");
      expect(Query.invalidatesEntry({ invalidates: [AuthSessionTag] }, AuthSessionQuery, {})).toBe(
        true,
      );
      expect(Query.invalidatesEntry({ invalidates: [UserScopedTag] }, AuthSessionQuery, {})).toBe(
        false,
      );

      const { layer } = makeAuthTestLayer({
        "GET /api/auth/get-session": () =>
          jsonResponse({
            session: {
              id: "sess_q",
              userId: "user_q",
              expiresAt: "2026-12-31T00:00:00.000Z",
              token: "never-leak",
            },
            user: {
              id: "user_q",
              name: "Grace Hopper",
              email: "grace@example.com",
              role: "user",
            },
          }),
      });

      return Effect.gen(function* () {
        const result = yield* AuthSessionQuery.get({});
        expect(result?.user.email).toBe("grace@example.com");
        expect(JSON.stringify(result)).not.toContain("never-leak");
      }).pipe(Effect.provide(layer));
    },
  );
});

describe("UnauthorizedHandler.live PubSub", () => {
  it.effect("publishes 401 UnauthorizedError events onto a Composition Root-scoped PubSub", () =>
    Effect.gen(function* () {
      const handler = yield* UnauthorizedHandler;
      const fiber = yield* Stream.take(handler.events, 2).pipe(Stream.runCollect, Effect.forkChild);

      yield* Effect.yieldNow;
      yield* handler.onUnauthorized(
        new UnauthorizedError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "Expired 1",
          requestId: "req-1",
        }),
      );
      yield* handler.onUnauthorized(
        new UnauthorizedError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "Expired 2",
          requestId: "req-2",
        }),
      );

      const collected = yield* Fiber.join(fiber);
      expect(Array.from(collected).map((e) => e.requestId)).toEqual(["req-1", "req-2"]);
    }).pipe(Effect.scoped, Effect.provide(UnauthorizedHandler.live)),
  );
});
