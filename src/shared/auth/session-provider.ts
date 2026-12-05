import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as Subscription from "@effect/ui/Subscription";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { AuthUserSchema, NullableAuthEnvelopeSchema } from "#shared/api/auth-client";
import { AuthSessionQuery } from "#shared/api/auth-session-query";
import { AuthSessionTag, UserScopedTag } from "#shared/api/query-tags";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import { SessionTelemetry, toTelemetryUser } from "#shared/observability/telemetry-user";

export const SessionStatusSchema = Schema.Literals(["loading", "authenticated", "unauthenticated"]);
export type SessionStatus = typeof SessionStatusSchema.Type;

export const SessionTransitionSchema = Schema.Literals(["sign-out", "expired"]);
export type SessionTransition = typeof SessionTransitionSchema.Type;

export const SessionSharedState = Schema.Struct({
  status: SessionStatusSchema,
  session: NullableAuthEnvelopeSchema,
  user: Schema.NullOr(AuthUserSchema),
  lastTransition: Schema.NullOr(SessionTransitionSchema),
  signingOut: Schema.Boolean,
});
export type SessionSharedState = typeof SessionSharedState.Type;

export const SessionProviderModel = Schema.Struct({
  status: SessionStatusSchema,
  session: NullableAuthEnvelopeSchema,
  handlingExpiry: Schema.Boolean,
  signingOut: Schema.Boolean,
  lastTransition: Schema.NullOr(SessionTransitionSchema),
});
export type SessionProviderModel = typeof SessionProviderModel.Type;

export const SessionProviderMessage = UiSchema.TaggedEnum({
  SyncedSession: { session: NullableAuthEnvelopeSchema },
  FailedSessionQuery: {},
  ReceivedUnauthorized: { requestId: Schema.String },
  CompletedExpireSession: {},
  StartedSignOut: {},
  CompletedSignOut: {},
  CompletedPurgeUserQueries: {},
});
export type SessionProviderMessage = typeof SessionProviderMessage.Type;

/**
 * Purges `[UserScopedTag, AuthSessionTag]` and writes `null` into `AuthSessionQuery`
 * upon `401` session expiry or out-of-band session revocation.
 */
export class ExpireSessionCommand extends Command.Service<ExpireSessionCommand>()(
  "auth/ExpireSession",
  {
    success: SessionProviderMessage,
    invalidates: () => [UserScopedTag, AuthSessionTag],
    writes: () => [AuthSessionQuery.set({}, null)],
  },
) {
  static readonly layer = this.toLayer(() =>
    Effect.succeed(SessionProviderMessage.CompletedExpireSession()),
  );
}

/**
 * Purges `[UserScopedTag]` when a background revalidation detects a cross-account switch
 * (`prevUserId !== nextUserId`) so Account A's cached queries never bleed into Account B.
 */
export class PurgeUserQueriesCommand extends Command.Service<PurgeUserQueriesCommand>()(
  "auth/PurgeUserQueries",
  {
    success: SessionProviderMessage,
    mode: "switch",
    invalidates: () => [UserScopedTag],
  },
) {
  static readonly layer = this.toLayer(() =>
    Effect.succeed(SessionProviderMessage.CompletedPurgeUserQueries()),
  );
}

export const SessionProviderLayer = Layer.mergeAll(
  ExpireSessionCommand.layer,
  PurgeUserQueriesCommand.layer,
);

const unauthorizedEventsSubscription = Subscription.make(
  "shared/auth/unauthorized-events",
  Stream.unwrap(
    UnauthorizedHandler.use((handler) =>
      Effect.succeed(
        Stream.map(handler.events, (error) =>
          SessionProviderMessage.ReceivedUnauthorized({ requestId: error.requestId }),
        ),
      ),
    ),
  ),
);

function syncSessionTelemetrySubscription(
  model: SessionProviderModel,
): Subscription.Subscription<SessionProviderMessage> | undefined {
  if (model.status === "loading") {
    return undefined;
  }
  const telemetryUser = toTelemetryUser(model.session?.user);
  const key =
    telemetryUser === null
      ? "shared/auth/session-telemetry:anon"
      : `shared/auth/session-telemetry:${telemetryUser.id}:${telemetryUser.role}`;

  return Subscription.make(
    key,
    Stream.fromEffect(
      Effect.serviceOption(SessionTelemetry).pipe(
        Effect.flatMap((maybeTelemetry) =>
          Option.isSome(maybeTelemetry) ? maybeTelemetry.value.setUser(telemetryUser) : Effect.void,
        ),
      ),
    ).pipe(Stream.drain),
  );
}

const sessionProviderQueries = {
  session: {
    query: AuthSessionQuery,
    args: () => ({}),
    onChange: (result: AsyncResult.AsyncResult<typeof NullableAuthEnvelopeSchema.Type, unknown>) =>
      AsyncResult.match(result, {
        onInitial: () => undefined,
        onFailure: () => SessionProviderMessage.FailedSessionQuery(),
        onSuccess: ({ value }) => SessionProviderMessage.SyncedSession({ session: value }),
      }),
  },
} as const;

type SessionProviderUpdate = Component.Update<
  SessionProviderModel,
  SessionProviderMessage,
  never,
  Record<string, never>
>;

const sessionProviderConfig = {
  init: (): SessionProviderModel => ({
    status: "loading",
    session: null,
    handlingExpiry: false,
    signingOut: false,
    lastTransition: null,
  }),
  update: {
    SyncedSession: (
      $: SessionProviderUpdate,
      { session }: { readonly session: typeof NullableAuthEnvelopeSchema.Type },
    ) => {
      if ($.model.handlingExpiry) {
        return $.model;
      }

      if ($.model.signingOut) {
        if (session === null) {
          return $.set({
            status: "unauthenticated",
            session: null,
            handlingExpiry: false,
            signingOut: false,
            lastTransition: "sign-out",
          });
        }
        return $.model;
      }

      if (session === null) {
        if ($.model.session !== null) {
          return $.set({
            status: "unauthenticated",
            session: null,
            handlingExpiry: true,
            signingOut: false,
            lastTransition: "expired",
          }).run(ExpireSessionCommand.make());
        }
        return $.evolve({
          status: "unauthenticated",
          session: null,
        });
      }

      const previousUserId = $.model.session?.user.id;
      const nextModel: SessionProviderModel = {
        status: "authenticated",
        session,
        handlingExpiry: false,
        signingOut: false,
        lastTransition: null,
      };

      if (previousUserId !== undefined && previousUserId !== session.user.id) {
        return $.set(nextModel).run(PurgeUserQueriesCommand.make());
      }

      return $.set(nextModel);
    },
    FailedSessionQuery: ($: SessionProviderUpdate) => {
      if ($.model.status === "loading") {
        return $.evolve({
          status: "unauthenticated",
          session: null,
        });
      }
      return $.model;
    },
    ReceivedUnauthorized: ($: SessionProviderUpdate) => {
      if ($.model.session === null || $.model.handlingExpiry || $.model.signingOut) {
        return $.model;
      }
      return $.set({
        status: "unauthenticated",
        session: null,
        handlingExpiry: true,
        signingOut: false,
        lastTransition: "expired",
      }).run(ExpireSessionCommand.make());
    },
    CompletedExpireSession: ($: SessionProviderUpdate) => $.evolve({ handlingExpiry: false }),
    StartedSignOut: ($: SessionProviderUpdate) => {
      if ($.model.signingOut) {
        return $.model;
      }
      return $.evolve({
        signingOut: true,
        lastTransition: "sign-out",
      });
    },
    CompletedSignOut: ($: SessionProviderUpdate) =>
      $.set({
        status: "unauthenticated",
        session: null,
        handlingExpiry: $.model.handlingExpiry,
        signingOut: false,
        lastTransition: "sign-out",
      }),
    CompletedPurgeUserQueries: ($: SessionProviderUpdate) => $.model,
  },
  subscriptions: ({ model }: { readonly model: SessionProviderModel }) => {
    const telemetrySub = syncSessionTelemetrySubscription(model);
    return telemetrySub !== undefined
      ? [unauthorizedEventsSubscription, telemetrySub]
      : [unauthorizedEventsSubscription];
  },
};

/**
 * Root `Session` `Shared Owner` (`ADR-0003`, `ADR-0005`).
 * Backed by `AuthSessionQuery` (hydrated from SSR, revalidating on tab visibility and
 * network reconnect with `staleTime: "5 minutes"`) and subscribed to `UnauthorizedHandler`'s
 * `Composition Root`-scoped `PubSub` to deduplicate concurrent `401` storms.
 */
export const SessionProvider = Html.component({
  name: "SessionProvider",
  model: SessionProviderModel,
  message: SessionProviderMessage,
  restore: false,
  queries: sessionProviderQueries,
  shares: {
    value: ({ model }): SessionSharedState => ({
      status: model.status,
      session: model.session,
      user: model.session?.user ?? null,
      lastTransition: model.lastTransition,
      signingOut: model.signingOut,
    }),
    schema: SessionSharedState,
    receives: ["StartedSignOut", "CompletedSignOut"],
  },
}).make(sessionProviderConfig);

/**
 * Host-neutral view-backed mirror of `SessionProvider`'s exact state machine for
 * `Story.explore`, `Story.check`, and `Story.make` verification (`ADR-0007`).
 */
export const SessionProviderNoDeps = Component.define({
  name: "SessionProvider",
  model: SessionProviderModel,
  message: SessionProviderMessage,
  queries: sessionProviderQueries,
}).make({
  ...sessionProviderConfig,
  view: (h) => h.el("div"),
});
