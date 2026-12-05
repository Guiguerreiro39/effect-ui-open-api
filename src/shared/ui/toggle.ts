import type * as Html from "@effect/ui/html/Html";
import * as KitToggle from "@effect/ui-kit/Toggle";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "#shared/lib/cn";

export type ToggleProps = KitToggle.ToggleProps;
export type ToggleElement<Msg, R = never> = KitToggle.ToggleElement<Msg, R>;

export const toggleVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold cursor-pointer select-none transition-[background-color,color,border-color,box-shadow,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35 disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-transparent text-on-surface-variant hover:bg-surface-container hover:text-foreground data-pressed:bg-secondary-container data-pressed:text-on-secondary-container",
        outline:
          "border border-outline-variant/60 bg-surface-container-lowest text-foreground hover:bg-surface-container data-pressed:border-primary data-pressed:bg-primary-fixed data-pressed:text-primary shadow-2xs",
      },
      size: {
        default: "h-9 px-3.5",
        sm: "h-8 px-2.5 text-xs",
        lg: "h-10 px-4",
      },
    },
    defaultVariants: {
      variant: "outline",
      size: "default",
    },
  },
);

export type ToggleVariantProps = VariantProps<typeof toggleVariants>;

export interface StyledToggleOptions<Msg, R = never> {
  readonly element?: ToggleElement<Msg, R> | undefined;
  readonly props: ToggleProps;
  readonly onToggle?:
    | ((event: { readonly pressed: boolean }) => NoInfer<Msg> | undefined)
    | undefined;
  readonly variant?: ToggleVariantProps["variant"] | undefined;
  readonly size?: ToggleVariantProps["size"] | undefined;
  readonly className?: string | undefined;
}

export function Toggle<Msg, R = never>(
  h: Html.H<Msg>,
  options: StyledToggleOptions<Msg, R>,
): ToggleElement<Msg, R> {
  const { element, props, onToggle, variant, size, className } = options;
  return KitToggle.Toggle<Msg, R>(h, {
    ...(element !== undefined ? { element } : {}),
    props,
    ...(onToggle !== undefined ? { onToggle } : {}),
  }).class(cn(toggleVariants({ variant, size }), className));
}
