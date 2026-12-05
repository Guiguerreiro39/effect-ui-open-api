import * as KitDrawer from "@effect/ui-kit/Drawer";
import { cva, type VariantProps } from "class-variance-authority";
import { cn, POPOVER_RESET } from "#shared/lib/cn";

export const Drawer = KitDrawer.Drawer;
export const DrawerProvider = KitDrawer.DrawerProvider;
export const DrawerProps = KitDrawer.DrawerProps;
export const DrawerEvents = KitDrawer.DrawerEvents;
export type DrawerSwipeDirection = KitDrawer.DrawerSwipeDirection;
export type DrawerSnapPoint = KitDrawer.DrawerSnapPoint;

export function drawerPortalClass(className?: string): string {
  return cn(POPOVER_RESET, "fixed inset-0", className);
}

export function drawerBackdropClass(className?: string): string {
  return cn(
    "fixed inset-0 bg-inverse-surface/45 backdrop-blur-xs",
    "transition-[opacity] duration-200 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-ending-style:opacity-0",
    className,
  );
}

export function drawerViewportClass(className?: string): string {
  return cn("fixed inset-0 flex overflow-hidden", className);
}

export const drawerPopupVariants = cva(
  "relative flex flex-col gap-4 border-outline-variant/60 bg-card p-6 text-card-foreground shadow-tactile outline-none overscroll-contain transition-[transform,opacity] duration-200 motion-reduce:transition-none data-starting-style:opacity-0 data-ending-style:opacity-0",
  {
    variants: {
      direction: {
        down: "mt-auto mx-auto w-full max-w-2xl border-t border-x rounded-t-3xl data-starting-style:translate-y-full data-ending-style:translate-y-full",
        up: "mb-auto mx-auto w-full max-w-2xl border-b border-x rounded-b-3xl data-starting-style:-translate-y-full data-ending-style:-translate-y-full",
        right:
          "ml-auto h-full w-96 max-w-[90vw] border-l rounded-l-3xl data-starting-style:translate-x-full data-ending-style:translate-x-full",
        left: "mr-auto h-full w-96 max-w-[90vw] border-r rounded-r-3xl data-starting-style:-translate-x-full data-ending-style:-translate-x-full",
      },
    },
    defaultVariants: {
      direction: "down",
    },
  },
);

export type DrawerDirectionVariant = NonNullable<
  VariantProps<typeof drawerPopupVariants>["direction"]
>;

export function drawerPopupClass(
  direction: DrawerDirectionVariant = "down",
  className?: string,
): string {
  return cn(drawerPopupVariants({ direction }), className);
}

export function drawerHandleClass(className?: string): string {
  return cn("mx-auto h-1.5 w-12 shrink-0 rounded-full bg-outline-variant/70", className);
}

export function drawerTitleClass(className?: string): string {
  return cn("text-headline-sm font-display text-foreground text-balance", className);
}

export function drawerDescriptionClass(className?: string): string {
  return cn("text-body-sm text-on-surface-variant text-pretty leading-relaxed", className);
}

export function drawerFooterClass(className?: string): string {
  return cn("flex flex-wrap items-center justify-end gap-2.5 pt-2", className);
}
