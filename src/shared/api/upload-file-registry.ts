import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

export interface UploadFileRegistryShape {
  readonly set: (uploadId: string, file: File) => Effect.Effect<void>;
  readonly get: (uploadId: string) => Effect.Effect<Option.Option<File>>;
  readonly delete: (uploadId: string) => Effect.Effect<void>;
  readonly clear: () => Effect.Effect<void>;
  readonly size: () => Effect.Effect<number>;
}

/**
 * Scoped Effect `Service` holding non-serializable `File` handles per `Composition Root`
 * or test `Layer` (`ADR-0009`).
 * - Zero module-level singletons: each Layer build allocates a fresh instance-local `Map`.
 * - Keeps TEA `Model` strictly `Schema`-serializable while preserving one-click Retry.
 * - Automatically clears all entries when its owning `Scope` closes.
 */
export class UploadFileRegistry extends Context.Service<
  UploadFileRegistry,
  UploadFileRegistryShape
>()("@app/UploadFileRegistry") {
  static readonly make = (): Effect.Effect<UploadFileRegistryShape> =>
    Effect.sync(() => {
      const files = new Map<string, File>();
      return {
        set: (uploadId, file) =>
          Effect.sync(() => {
            files.set(uploadId, file);
          }),
        get: (uploadId) => Effect.sync(() => Option.fromNullishOr(files.get(uploadId))),
        delete: (uploadId) =>
          Effect.sync(() => {
            files.delete(uploadId);
          }),
        clear: () =>
          Effect.sync(() => {
            files.clear();
          }),
        size: () => Effect.sync(() => files.size),
      };
    });

  static readonly layer: Layer.Layer<UploadFileRegistry> = Layer.effect(
    UploadFileRegistry,
    Effect.acquireRelease(UploadFileRegistry.make(), (registry) => registry.clear()),
  );
}
