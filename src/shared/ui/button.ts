import type * as Html from "@effect/ui/html/Html";
import * as KitButton from "@effect/ui-kit/Button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "#shared/lib/cn";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-[color,background-color,border-color,box-shadow,transform] duration-150 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35 disabled:pointer-events-none disabled:opacity-50 data-disabled:opacity-50 data-disabled:cursor-not-allowed cursor-pointer select-none [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground font-bold interactive-tactile hover:bg-primary-container",
        secondary:
          "bg-secondary-container text-on-secondary-container hover:bg-secondary-container/80",
        outline:
          "border border-outline-variant/60 bg-surface-container-lowest text-foreground interactive-tactile hover:bg-surface-container",
        ghost: "text-foreground hover:bg-surface-container hover:text-on-surface",
        destructive:
          "bg-destructive text-destructive-foreground font-bold interactive-tactile hover:bg-destructive/90",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8 rounded-lg px-3 text-xs",
        lg: "h-11 rounded-xl px-6 text-base",
        icon: "size-9 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export type ButtonVariantProps = VariantProps<typeof buttonVariants>;

export interface StyledButtonOptions<Msg, R = never> {
  readonly element?: KitButton.ButtonElement<Msg, R> | undefined;
  readonly props?: KitButton.ButtonProps | undefined;
  readonly onPress?: NoInfer<Msg> | undefined;
  readonly variant?: ButtonVariantProps["variant"] | undefined;
  readonly size?: ButtonVariantProps["size"] | undefined;
  readonly className?: string | undefined;
}

export function Button<Msg, R = never>(
  h: Html.H<Msg>,
  options: StyledButtonOptions<Msg, R> = {},
): KitButton.ButtonElement<Msg, R> {
  const { element, props, onPress, variant, size, className } = options;
  const builder = KitButton.Button<Msg, R>(h, {
    ...(element !== undefined ? { element } : {}),
    ...(props !== undefined ? { props } : {}),
    ...(onPress !== undefined ? { onPress } : {}),
  });
  return builder.class(cn(buttonVariants({ variant, size }), className));
}
