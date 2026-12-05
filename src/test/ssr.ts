import type * as Component from "@effect/ui/Component";
import type * as BrowserHost from "@effect/ui/html/BrowserHost";
import * as Ssr from "@effect/ui/html/testing/Ssr";
import type * as Renderer from "@effect/ui/Renderer";
import type * as View from "@effect/ui/View";
import type * as Duration from "effect/Duration";
import type * as Effect from "effect/Effect";

export interface SsrOptions {
  readonly budget?: Duration.Input | undefined;
  readonly static?: boolean | undefined;
  readonly query?: Renderer.QueryOptions | undefined;
  readonly logSize?: number | undefined;
}

/**
 * Wraps `@effect/ui/html/testing` `ssr()` to verify all 8 `SsrError` hydration invariants
 * against a caller-provided `makeAppTestLayer(...)` under `TestClock`.
 * Must be called from a test file declaring `// @vitest-environment happy-dom`.
 */
export function ssr<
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
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, L> & BrowserHost.HtmlRoot<V>,
  props: Props | Effect.Effect<Props, never, RP>,
  options: SsrOptions = {},
) {
  return Ssr.ssr(component, props, {
    budget: options.budget ?? "500 millis",
    ...(options.static !== undefined ? { static: options.static } : {}),
    ...(options.query !== undefined ? { query: options.query } : {}),
    ...(options.logSize !== undefined ? { logSize: options.logSize } : {}),
  });
}
