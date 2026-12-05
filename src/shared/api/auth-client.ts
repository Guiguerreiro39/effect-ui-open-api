import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { reportDomainOrDefectError } from "#shared/observability/error-reporting";
import {
  type AnyApiError,
  normalizeClientFailure,
  normalizeHttpResponseError,
  SchemaDecodeError,
} from "./errors.ts";
import { ApiHttpClient } from "./http-client.ts";

export const AuthUserSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  email: Schema.String,
  emailVerified: Schema.optional(Schema.Boolean),
  image: Schema.optional(Schema.NullOr(Schema.String)),
  role: Schema.optional(Schema.NullOr(Schema.String)),
  createdAt: Schema.optional(Schema.String),
  updatedAt: Schema.optional(Schema.String),
});
export type AuthUser = typeof AuthUserSchema.Type;

/**
 * Public-safe session metadata (`ADR-0003`).
 * Deliberately omits Better Auth's raw `token` field so decoding strips it
 * before session state can ever enter `AuthSessionQuery` or SSR hydration JSON.
 */
export const AuthSessionDataSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  expiresAt: Schema.String,
  createdAt: Schema.optional(Schema.String),
  updatedAt: Schema.optional(Schema.String),
  ipAddress: Schema.optional(Schema.NullOr(Schema.String)),
  userAgent: Schema.optional(Schema.NullOr(Schema.String)),
});
export type AuthSessionData = typeof AuthSessionDataSchema.Type;

export const AuthEnvelopeSchema = Schema.Struct({
  session: AuthSessionDataSchema,
  user: AuthUserSchema,
});
export type AuthEnvelope = typeof AuthEnvelopeSchema.Type;

export const NullableAuthEnvelopeSchema = Schema.NullOr(AuthEnvelopeSchema);
export type NullableAuthEnvelope = typeof NullableAuthEnvelopeSchema.Type;

export const SignInEmailResponseSchema = Schema.Struct({
  user: AuthUserSchema,
  redirect: Schema.optional(Schema.Boolean),
  url: Schema.optional(Schema.NullOr(Schema.String)),
});
export type SignInEmailResponse = typeof SignInEmailResponseSchema.Type;

export const SignUpEmailResponseSchema = Schema.Struct({
  user: AuthUserSchema,
});
export type SignUpEmailResponse = typeof SignUpEmailResponseSchema.Type;

export const SignOutResponseSchema = Schema.Struct({
  success: Schema.Boolean,
});
export type SignOutResponse = typeof SignOutResponseSchema.Type;

export interface SignInEmailInput {
  readonly email: string;
  readonly password: Redacted.Redacted<string>;
  readonly rememberMe?: boolean | undefined;
}

export interface SignUpEmailInput {
  readonly name: string;
  readonly email: string;
  readonly password: Redacted.Redacted<string>;
  readonly image?: string | undefined;
}

export interface AuthClientShape {
  readonly getSession: () => Effect.Effect<AuthEnvelope | null, AnyApiError>;
  readonly signInEmail: (
    input: SignInEmailInput,
  ) => Effect.Effect<SignInEmailResponse, AnyApiError>;
  readonly signUpEmail: (
    input: SignUpEmailInput,
  ) => Effect.Effect<SignUpEmailResponse, AnyApiError>;
  readonly signOut: () => Effect.Effect<SignOutResponse, AnyApiError>;
}

const decodeNullableAuthEnvelope = Schema.decodeUnknownEffect(NullableAuthEnvelopeSchema);
const decodeSignInResponse = Schema.decodeUnknownEffect(SignInEmailResponseSchema);
const decodeSignUpResponse = Schema.decodeUnknownEffect(SignUpEmailResponseSchema);
const decodeSignOutResponse = Schema.decodeUnknownEffect(SignOutResponseSchema);

function decodeAuthJson<A>(
  response: HttpClientResponse.HttpClientResponse,
  decode: (input: unknown) => Effect.Effect<A, Schema.SchemaError>,
  operationPath: string,
): Effect.Effect<A, AnyApiError> {
  return Effect.gen(function* () {
    const raw = yield* response.json.pipe(
      Effect.catch((err) =>
        Effect.flatMap(normalizeClientFailure(err, operationPath), (normalized) =>
          reportDomainOrDefectError(normalized, { operation: operationPath }).pipe(
            Effect.flatMap(() => Effect.fail(normalized)),
          ),
        ),
      ),
    );
    return yield* decode(raw).pipe(
      Effect.catch((schemaError) => {
        const decodeError = new SchemaDecodeError({
          path: operationPath,
          cause: schemaError,
          ...(typeof response.headers["x-request-id"] === "string"
            ? { requestId: response.headers["x-request-id"] }
            : {}),
        });
        return reportDomainOrDefectError(decodeError, { operation: operationPath }).pipe(
          Effect.flatMap(() => Effect.fail(decodeError)),
        );
      }),
    );
  });
}

function executeAuthRequest<A>(
  httpClient: HttpClient.HttpClient,
  request: HttpClientRequest.HttpClientRequest,
  operationPath: string,
  onSuccess: (response: HttpClientResponse.HttpClientResponse) => Effect.Effect<A, AnyApiError>,
): Effect.Effect<A, AnyApiError> {
  return Effect.gen(function* () {
    const response = yield* httpClient
      .execute(request)
      .pipe(
        Effect.catch((err) =>
          Effect.flatMap(normalizeClientFailure(err, operationPath), (normalized) =>
            reportDomainOrDefectError(normalized, { operation: operationPath }).pipe(
              Effect.flatMap(() => Effect.fail(normalized)),
            ),
          ),
        ),
      );

    if (response.status < 200 || response.status >= 300) {
      const apiError = yield* normalizeHttpResponseError(response);
      yield* reportDomainOrDefectError(apiError, { operation: operationPath });
      return yield* Effect.fail(apiError);
    }

    return yield* onSuccess(response);
  });
}

function makeAuthClient(httpClient: HttpClient.HttpClient): AuthClientShape {
  return {
    getSession: () => {
      const request = HttpClientRequest.get("/api/auth/get-session");
      return executeAuthRequest(httpClient, request, "GET /api/auth/get-session", (response) =>
        decodeAuthJson(response, decodeNullableAuthEnvelope, "GET /api/auth/get-session"),
      );
    },
    signInEmail: (input) => {
      const body = {
        email: input.email,
        password: Redacted.value(input.password),
        ...(input.rememberMe !== undefined ? { rememberMe: input.rememberMe } : {}),
      };
      const request = HttpClientRequest.post("/api/auth/sign-in/email").pipe(
        HttpClientRequest.bodyJsonUnsafe(body),
      );
      return executeAuthRequest(httpClient, request, "POST /api/auth/sign-in/email", (response) =>
        decodeAuthJson(response, decodeSignInResponse, "POST /api/auth/sign-in/email"),
      );
    },
    signUpEmail: (input) => {
      const body = {
        name: input.name,
        email: input.email,
        password: Redacted.value(input.password),
        ...(input.image !== undefined ? { image: input.image } : {}),
      };
      const request = HttpClientRequest.post("/api/auth/sign-up/email").pipe(
        HttpClientRequest.bodyJsonUnsafe(body),
      );
      return executeAuthRequest(httpClient, request, "POST /api/auth/sign-up/email", (response) =>
        decodeAuthJson(response, decodeSignUpResponse, "POST /api/auth/sign-up/email"),
      );
    },
    signOut: () => {
      const request = HttpClientRequest.post("/api/auth/sign-out").pipe(
        HttpClientRequest.bodyJsonUnsafe({}),
      );
      return executeAuthRequest(httpClient, request, "POST /api/auth/sign-out", (response) => {
        if (response.status === 204) {
          return Effect.succeed({ success: true });
        }
        return response.text.pipe(
          Effect.catch(() => Effect.succeed("")),
          Effect.flatMap((text) => {
            if (text.trim().length === 0) {
              return Effect.succeed({ success: true });
            }
            try {
              const parsed: unknown = JSON.parse(text);
              return decodeSignOutResponse(parsed).pipe(
                Effect.catch(() => Effect.succeed({ success: true })),
              );
            } catch {
              return Effect.succeed({ success: true });
            }
          }),
        );
      });
    },
  };
}

/**
 * Pure Effect `AuthClient` Service (`ADR-0003`) replacing `better-auth/client`.
 * Calls `hono-open-api`'s four active Better Auth endpoints over `ApiHttpClient`
 * using the shared multi-envelope error normalizer.
 */
export class AuthClient extends Context.Service<AuthClient, AuthClientShape>()("@app/AuthClient") {
  static readonly layer: Layer.Layer<AuthClient, never, ApiHttpClient> = Layer.effect(
    AuthClient,
    Effect.map(ApiHttpClient, makeAuthClient),
  );
}
