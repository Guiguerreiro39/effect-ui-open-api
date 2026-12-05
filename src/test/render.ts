import type * as Component from "@effect/ui/Component";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import type * as View from "@effect/ui/View";
import * as Effect from "effect/Effect";
import { type AppTestLayerOptions, makeAppTestLayer } from "#test/fakes/app-layer";

/**
 * Mounts an `@effect/ui` HTML component on `TestHost` with `HtmlPlay`,
 * wired to `makeAppTestLayer` inside a managed test Scope.
 */
export function renderApp<
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  L = unknown,
  RP = never,
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, L>,
  props: Props | Effect.Effect<Props, never, RP>,
  options?: AppTestLayerOptions,
) {
  return HtmlPlay.make(component, props).pipe(Effect.provide(makeAppTestLayer(options)));
}
