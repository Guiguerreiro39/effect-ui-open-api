import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Query from "@effect/ui/Query";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { AuthCommandError, toAuthCommandError } from "#features/auth/api/commands";
import { ApiClient } from "#shared/api/client";
import type { AnyApiError } from "#shared/api/errors";
import { AuthSessionTag, UserScopedTag } from "#shared/api/query-tags";

export const MeTag = Query.Tag("me");

export const MeProfileSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  email: Schema.String,
  emailVerified: Schema.Boolean,
  image: Schema.NullOr(Schema.String),
  role: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type MeProfile = typeof MeProfileSchema.Type;

export class MeQueryError extends Schema.TaggedError<MeQueryError>()("MeQueryError", {
  code: Schema.String,
  message: Schema.String,
  status: Schema.optional(Schema.Number),
  requestId: Schema.optional(Schema.String),
}) {}

function toMeQueryError(error: AnyApiError): MeQueryError {
  switch (error._tag) {
    case "SchemaDecodeError":
      return new MeQueryError({
        code: "SCHEMA_DECODE_ERROR",
        message: `Failed to decode profile response (${error.path})`,
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
      });
    case "UnknownError":
      return new MeQueryError({
        code: error.code ?? "NETWORK_ERROR",
        message: error.message || "Unable to load profile details.",
        ...(error.status !== undefined ? { status: error.status } : {}),
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
      });
    default:
      return new MeQueryError({
        code: error.code,
        message: error.message,
        status: error.status,
        requestId: error.requestId,
      });
  }
}

function normalizeMeProfile(raw: {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly emailVerified: boolean;
  readonly image: string | null;
  readonly role: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}): MeProfile {
  return {
    id: raw.id,
    name: raw.name,
    email: raw.email,
    emailVerified: raw.emailVerified,
    image: raw.image,
    role: raw.role,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

/**
 * Authenticated user profile query (`GET /api/v1/me`) (`ADR-0010`).
 * Tagged `[UserScopedTag, MeTag]` so sign-out/401 purges it alongside user data,
 * while profile updates invalidate `[MeTag, AuthSessionTag]`.
 */
export class MeQuery extends Query.Service<MeQuery>()("auth/GetMe", {
  success: MeProfileSchema,
  error: MeQueryError,
  staleTime: "1 minute",
  tags: [UserScopedTag, MeTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      return () =>
        apiClient.getMe().pipe(Effect.map(normalizeMeProfile), Effect.mapError(toMeQueryError));
    }),
  );
}

/**
 * Updates the authenticated user's profile via `PATCH /api/v1/me` (`ADR-0010`).
 * Writes the returned `MeProfile` directly into `MeQuery` and invalidates
 * `[MeTag, AuthSessionTag]` so `SessionProvider` and `UserMenu` refresh immediately.
 */
export class UpdateProfileCommand extends Command.Service<UpdateProfileCommand>()(
  "auth/UpdateProfile",
  {
    args: {
      name: Schema.String,
      image: Schema.NullOr(Schema.String),
    },
    success: MeProfileSchema,
    error: AuthCommandError,
    invalidates: () => [MeTag, AuthSessionTag],
    writes: (profile) => [MeQuery.set({}, profile)],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      return ({ name, image }) =>
        apiClient
          .updateMe({ payload: { name, image } })
          .pipe(Effect.map(normalizeMeProfile), Effect.mapError(toAuthCommandError));
    }),
  );
}

/**
 * Invalidates `MeQuery` on demand for the non-destructive **Retry** banner.
 */
export const RetryMeCommand = Command.make("auth/RetryMe", {}, () =>
  MeQuery.invalidate({}).pipe(Effect.as(Component.noop)),
);

export const MeLayer = Layer.mergeAll(MeQuery.layer, UpdateProfileCommand.layer);
