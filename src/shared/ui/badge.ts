import type * as Html from "@effect/ui/html/Html";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "#shared/lib/cn";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-label-sm uppercase tracking-wider select-none",
  {
    variants: {
      variant: {
        default: "bg-primary-fixed text-primary",
        secondary: "bg-secondary-container text-on-secondary-container",
        tertiary: "bg-tertiary-fixed text-on-tertiary-container",
        outline: "border border-outline-variant/60 bg-surface-container-lowest text-foreground",
        destructive: "bg-destructive-container text-on-destructive-container",
        success: "bg-success-container text-on-success-container",
        warning: "bg-warning-container text-on-warning-container",
        info: "bg-info-container text-on-info-container",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

export function badgeClass(variant?: BadgeVariant, className?: string): string {
  return cn(badgeVariants({ variant }), className);
}

export interface StyledBadgeOptions {
  readonly variant?: BadgeVariant | undefined;
  readonly className?: string | undefined;
}

export function Badge<Msg>(h: Html.H<Msg>, options: StyledBadgeOptions = {}) {
  return h.span.class(badgeClass(options.variant, options.className));
}
