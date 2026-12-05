import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type { UnauthorizedError } from "./errors.ts";

export interface UnauthorizedHandlerShape {
  readonly onUnauthorized: (error: UnauthorizedError) => Effect.Effect<void>;
}

/**
 * Injected `401` reaction port (`ADR-0002`, `ADR-0003`).
 * Defaults to a no-op Layer in SSR and tests; browser `Composition Root` wires it
 * to invalidate the `Session` `Shared Owner` without a global mutable bridge.
 * `403 ForbiddenError` must never invoke this handler.
 */
export class UnauthorizedHandler extends Context.Service<
  UnauthorizedHandler,
  UnauthorizedHandlerShape
>()("@app/UnauthorizedHandler") {
  static readonly layerNoop: Layer.Layer<UnauthorizedHandler> = Layer.succeed(UnauthorizedHandler, {
    onUnauthorized: () => Effect.void,
  });

  static readonly layer = (
    onUnauthorized: (error: UnauthorizedError) => Effect.Effect<void>,
  ): Layer.Layer<UnauthorizedHandler> => Layer.succeed(UnauthorizedHandler, { onUnauthorized });
}
