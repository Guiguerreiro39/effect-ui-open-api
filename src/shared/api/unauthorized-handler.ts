import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";
import type { UnauthorizedError } from "./errors.ts";

export interface UnauthorizedHandlerShape {
  readonly onUnauthorized: (error: UnauthorizedError) => Effect.Effect<void>;
  readonly events: Stream.Stream<UnauthorizedError>;
}

/**
 * Injected `401` reaction port (`ADR-0002`, `ADR-0003`).
 * Defaults to a no-op Layer in SSR; browser and test `Composition Root`s wire
 * `UnauthorizedHandler.live` so `401` events publish onto a scoped Effect `PubSub`
 * consumed by `SessionProvider` without global mutable bridges.
 * `403 ForbiddenError` must never invoke this handler.
 */
export class UnauthorizedHandler extends Context.Service<
  UnauthorizedHandler,
  UnauthorizedHandlerShape
>()("@app/UnauthorizedHandler") {
  static readonly layerNoop: Layer.Layer<UnauthorizedHandler> = Layer.succeed(UnauthorizedHandler, {
    onUnauthorized: () => Effect.void,
    events: Stream.never,
  });

  static readonly live: Layer.Layer<UnauthorizedHandler> = Layer.effect(
    UnauthorizedHandler,
    Effect.gen(function* () {
      const pubsub = yield* Effect.acquireRelease(PubSub.unbounded<UnauthorizedError>(), (ps) =>
        PubSub.shutdown(ps),
      );
      return {
        onUnauthorized: (error) => Effect.asVoid(PubSub.publish(pubsub, error)),
        events: Stream.fromPubSub(pubsub),
      };
    }),
  );

  static readonly layer = (
    onUnauthorized: (error: UnauthorizedError) => Effect.Effect<void>,
  ): Layer.Layer<UnauthorizedHandler> =>
    Layer.effect(
      UnauthorizedHandler,
      Effect.gen(function* () {
        const pubsub = yield* Effect.acquireRelease(PubSub.unbounded<UnauthorizedError>(), (ps) =>
          PubSub.shutdown(ps),
        );
        return {
          onUnauthorized: (error) =>
            Effect.flatMap(onUnauthorized(error), () =>
              Effect.asVoid(PubSub.publish(pubsub, error)),
            ),
          events: Stream.fromPubSub(pubsub),
        };
      }),
    );
}
