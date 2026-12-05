import type * as Html from "@effect/ui/html/Html";
import * as KitSeparator from "@effect/ui-kit/Separator";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "#shared/lib/cn";

export type SeparatorProps = KitSeparator.SeparatorProps;
export type SeparatorElement<Msg, R = never> = KitSeparator.SeparatorElement<Msg, R>;

export const separatorVariants = cva("shrink-0 bg-outline-variant/60", {
  variants: {
    orientation: {
      horizontal: "h-px w-full",
      vertical: "h-full min-h-5 w-px self-stretch",
    },
  },
  defaultVariants: {
    orientation: "horizontal",
  },
});

export type SeparatorVariantProps = VariantProps<typeof separatorVariants>;

export function separatorClass(
  orientation: "horizontal" | "vertical" = "horizontal",
  className?: string,
): string {
  return cn(separatorVariants({ orientation }), className);
}

export interface StyledSeparatorOptions<Msg, R = never> {
  readonly element?: SeparatorElement<Msg, R> | undefined;
  readonly props?: SeparatorProps | undefined;
  readonly decorative?: boolean | undefined;
  readonly className?: string | undefined;
}

export function Separator<Msg, R = never>(
  h: Html.H<Msg>,
  options: StyledSeparatorOptions<Msg, R> = {},
): SeparatorElement<Msg, R> {
  const { element, props, decorative, className } = options;
  const orientation = props?.orientation ?? "horizontal";
  const baseElement = decorative === true ? (element ?? h.div).attr("role", "none") : element;
  return KitSeparator.Separator<Msg, R>(h, {
    ...(baseElement !== undefined ? { element: baseElement } : {}),
    ...(props !== undefined ? { props } : {}),
  }).class(separatorClass(orientation, className));
}
