import * as Html from "@effect/ui/html/Html";
import * as Layer from "effect/Layer";

const EMPTY_RECT: Html.Rect = {
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

/**
 * Pure-Node `Html.Host` stub for `TestHost` / `HtmlPlay` tests exercising
 * `@effect/ui-kit` components that issue `HtmlCommand` ref operations
 * (e.g. `OTPField`'s `HtmlCommand.select` / `Focus` and `FormFocusInvalid`).
 */
export const TestHtmlHostLayer = Layer.succeed(Html.Host, {
  focus: () => {},
  blur: () => {},
  scrollIntoView: () => {},
  measure: () => EMPTY_RECT,
  select: () => {},
  requestSubmit: () => false,
  showPicker: () => false,
});
