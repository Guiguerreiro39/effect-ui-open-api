import type * as Html from "@effect/ui/html/Html";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "#shared/lib/cn";

export const buttonGroupVariants = cva("inline-flex w-fit items-stretch", {
  variants: {
    orientation: {
      horizontal: "flex-row",
      vertical: "flex-col",
    },
  },
  defaultVariants: {
    orientation: "horizontal",
  },
});

export type ButtonGroupOrientation = NonNullable<
  VariantProps<typeof buttonGroupVariants>["orientation"]
>;

export function buttonGroupClass(
  orientation: ButtonGroupOrientation = "horizontal",
  className?: string,
): string {
  return cn(buttonGroupVariants({ orientation }), className);
}

export function buttonGroupItemClass(
  orientation: ButtonGroupOrientation = "horizontal",
  className?: string,
): string {
  return cn(
    "focus-visible:z-10",
    orientation === "horizontal"
      ? "rounded-none first:rounded-l-xl last:rounded-r-xl not-first:-ml-px"
      : "rounded-none first:rounded-t-xl last:rounded-b-xl not-first:-mt-px",
    className,
  );
}

export interface ButtonGroupOptions {
  readonly orientation?: ButtonGroupOrientation | undefined;
  readonly ariaLabel?: string | undefined;
  readonly className?: string | undefined;
}

export function ButtonGroup<Msg>(h: Html.H<Msg>, options: ButtonGroupOptions = {}) {
  const orientation = options.orientation ?? "horizontal";
  const builder = h.div
    .attr("role", "group")
    .attr("data-orientation", orientation)
    .class(buttonGroupClass(orientation, options.className));
  return options.ariaLabel !== undefined ? builder.attr("aria-label", options.ariaLabel) : builder;
}
