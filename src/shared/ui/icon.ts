import type * as Html from "@effect/ui/html/Html";
import type * as View from "@effect/ui/View";
import { cn } from "#shared/lib/cn";

export type LucideSvgProps = Readonly<Record<string, string | number | undefined>>;
export type LucideIconNode = ReadonlyArray<readonly [tag: string, attrs: LucideSvgProps]>;

export interface IconOptions {
  readonly className?: string | undefined;
  readonly label?: string | undefined;
  readonly strokeWidth?: number | undefined;
}

function toStringAttrs(attrs: LucideSvgProps): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined) {
      result[key] = String(value);
    }
  }
  return result;
}

function renderSvgChild<Msg>(
  h: Html.H<Msg>,
  tag: string,
  attrs: LucideSvgProps,
  index: number,
): View.Content<Msg, never> | undefined {
  const normalized = toStringAttrs(attrs);
  const key = `icon-${index}`;

  switch (tag) {
    case "path":
      return h.path.key(key).attrs(normalized);
    case "circle":
      return h.circle.key(key).attrs(normalized);
    case "ellipse":
      return h.ellipse.key(key).attrs(normalized);
    case "line":
      return h.line.key(key).attrs(normalized);
    case "polyline":
      return h.polyline.key(key).attrs(normalized);
    case "polygon":
      return h.polygon.key(key).attrs(normalized);
    case "rect":
      return h.rect.key(key).attrs(normalized);
    default:
      return undefined;
  }
}

/**
 * Renders a zero-React `lucide` `IconNode` via declarative `h.svg` builders.
 * Decorative by default (`aria-hidden="true"`); pass `label` for meaningful icons.
 */
export function Icon<Msg>(h: Html.H<Msg>, iconNode: LucideIconNode, options?: IconOptions) {
  const svg = h.svg
    .class(cn("size-4 shrink-0", options?.className))
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", String(options?.strokeWidth ?? 2))
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", options?.label ? undefined : "true")
    .attr("role", options?.label ? "img" : undefined)
    .attr("aria-label", options?.label);

  return svg.children(
    ...iconNode.map(([tag, attrs], index) => renderSvgChild(h, tag, attrs, index)),
  );
}
