import * as Command from "@effect/ui/Command";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { AuthClient, AuthEnvelopeSchema } from "#shared/api/auth-client";
import { AuthSessionQuery } from "#shared/api/auth-session-query";
import { type AnyApiError, ApiErrorDetailIssueSchema } from "#shared/api/errors";
import { AuthSessionTag, UserScopedTag } from "#shared/api/query-tags";

export class AuthCommandError extends Schema.TaggedError<AuthCommandError>()("AuthCommandError", {
  status: Schema.optional(Schema.Number),
  code: Schema.String,
  message: Schema.String,
  requestId: Schema.optional(Schema.String),
  issues: Schema.Array(ApiErrorDetailIssueSchema),
}) {}

export function toAuthCommandError(error: AnyApiError): AuthCommandError {
  switch (error._tag) {
    case "ValidationError":
      return new AuthCommandError({
        status: 422,
        code: error.code,
        message: error.message,
        requestId: error.requestId,
        issues: error.issues,
      });
    case "SchemaDecodeError":
      return new AuthCommandError({
        code: "SCHEMA_DECODE_ERROR",
        message: "Received an unexpected response from the authentication service.",
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
        issues: [],
      });
    case "UnknownError":
      return new AuthCommandError({
        ...(error.status !== undefined ? { status: error.status } : {}),
        code: error.code ?? "NETWORK_ERROR",
        message: error.message || "Unable to reach the authentication service.",
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
        issues: [],
      });
    default:
      return new AuthCommandError({
        status: error.status,
        code: error.code,
        message: error.message,
        requestId: error.requestId,
        issues: [],
      });
  }
}

/**
 * Authenticates via `POST /api/auth/sign-in/email`, immediately refetches
 * `GET /api/auth/get-session`, and writes the full `{ session, user }` envelope
 * into `AuthSessionQuery`. Relies solely on `App`'s reactive `guardRoute` for redirects.
 */
export class SignInCommand extends Command.Service<SignInCommand>()("auth/SignIn", {
  args: {
    email: Schema.String,
    password: Schema.Redacted(Schema.String),
  },
  success: AuthEnvelopeSchema,
  error: AuthCommandError,
  invalidates: () => [AuthSessionTag],
  writes: (session) => [AuthSessionQuery.set({}, session)],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const authClient = yield* AuthClient;
      return ({ email, password }) =>
        Effect.gen(function* () {
          yield* authClient
            .signInEmail({ email, password })
            .pipe(Effect.mapError(toAuthCommandError));
          const session = yield* authClient.getSession().pipe(Effect.mapError(toAuthCommandError));
          if (session === null) {
            return yield* Effect.fail(
              new AuthCommandError({
                code: "SESSION_UNAVAILABLE",
                message: "Sign in succeeded, but no active session cookie was returned.",
                issues: [],
              }),
            );
          }
          return session;
        });
    }),
  );
}

/**
 * Registers via `POST /api/auth/sign-up/email`, immediately refetches
 * `GET /api/auth/get-session`, and writes the full `{ session, user }` envelope
 * into `AuthSessionQuery`. Relies solely on `App`'s reactive `guardRoute` for redirects.
 */
export class SignUpCommand extends Command.Service<SignUpCommand>()("auth/SignUp", {
  args: {
    name: Schema.String,
    email: Schema.String,
    password: Schema.Redacted(Schema.String),
  },
  success: AuthEnvelopeSchema,
  error: AuthCommandError,
  invalidates: () => [AuthSessionTag],
  writes: (session) => [AuthSessionQuery.set({}, session)],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const authClient = yield* AuthClient;
      return ({ name, email, password }) =>
        Effect.gen(function* () {
          yield* authClient
            .signUpEmail({ name, email, password })
            .pipe(Effect.mapError(toAuthCommandError));
          const session = yield* authClient.getSession().pipe(Effect.mapError(toAuthCommandError));
          if (session === null) {
            return yield* Effect.fail(
              new AuthCommandError({
                code: "SESSION_UNAVAILABLE",
                message: "Account was created, but no active session cookie was returned.",
                issues: [],
              }),
            );
          }
          return session;
        });
    }),
  );
}

/**
 * Best-effort `POST /api/auth/sign-out` clearing `AuthSessionQuery` and invalidating
 * `[UserScopedTag, AuthSessionTag]` even if the remote sign-out request fails.
 */
export class SignOutCommand extends Command.Service<SignOutCommand>()("auth/SignOut", {
  success: Schema.Boolean,
  invalidates: () => [UserScopedTag, AuthSessionTag],
  writes: () => [AuthSessionQuery.set({}, null)],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const authClient = yield* AuthClient;
      return () =>
        authClient.signOut().pipe(
          Effect.as(true),
          Effect.catch(() => Effect.succeed(false)),
        );
    }),
  );
}

export const AuthCommandsLayer = Layer.mergeAll(
  SignInCommand.layer,
  SignUpCommand.layer,
  SignOutCommand.layer,
);
