import * as Query from "@effect/ui/Query";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { AuthClient, NullableAuthEnvelopeSchema } from "./auth-client.ts";
import type { AnyApiError } from "./errors.ts";
import { AuthSessionTag } from "./query-tags.ts";

export class AuthSessionFetchError extends Schema.TaggedError<AuthSessionFetchError>()(
  "AuthSessionFetchError",
  {
    code: Schema.String,
    message: Schema.String,
    status: Schema.optional(Schema.Number),
    requestId: Schema.optional(Schema.String),
  },
) {}

function toAuthSessionFetchError(error: AnyApiError): AuthSessionFetchError {
  switch (error._tag) {
    case "SchemaDecodeError":
      return new AuthSessionFetchError({
        code: "SCHEMA_DECODE_ERROR",
        message: `Failed to decode session response (${error.path})`,
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
      });
    case "UnknownError":
      return new AuthSessionFetchError({
        code: error.code ?? "NETWORK_ERROR",
        message: error.message,
        ...(error.status !== undefined ? { status: error.status } : {}),
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
      });
    default:
      return new AuthSessionFetchError({
        code: error.code,
        message: error.message,
        status: error.status,
        requestId: error.requestId,
      });
  }
}

/**
 * Root session `Query.Service` (`ADR-0003`):
 * - `staleTime: "5 minutes"`
 * - Tagged exclusively with `[AuthSessionTag]` (distinct from `UserScopedTag`)
 * - Hydrates from SSR with zero `session.token` in serialized cache JSON
 * - Automatically revalidates on `Query.Visibility` (tab focus) and `Query.Connectivity` (reconnect)
 */
export class AuthSessionQuery extends Query.Service<AuthSessionQuery>()("auth/GetSession", {
  success: NullableAuthEnvelopeSchema,
  error: AuthSessionFetchError,
  staleTime: "5 minutes",
  tags: [AuthSessionTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const authClient = yield* AuthClient;
      return () => authClient.getSession().pipe(Effect.mapError(toAuthSessionFetchError));
    }),
  );
}
