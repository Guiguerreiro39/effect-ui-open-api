import * as KitDrawer from "@effect/ui-kit/Drawer";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "#shared/lib/cn";

export const Sheet = KitDrawer.Drawer;
export const SheetProvider = KitDrawer.DrawerProvider;
export const SheetEvents = KitDrawer.DrawerEvents;
export type SheetProps = KitDrawer.DrawerProps;

export const sheetBackdropClass = (className?: string): string =>
  cn(
    "fixed inset-0 bg-inverse-surface/45 backdrop-blur-xs",
    "transition-[opacity] duration-200 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-ending-style:opacity-0",
    className,
  );

export const sheetViewportClass = (className?: string): string =>
  cn("fixed inset-0 flex overflow-hidden", className);

export const sheetPopupVariants = cva(
  "relative flex flex-col gap-4 border-outline-variant/60 bg-card p-6 text-card-foreground shadow-tactile outline-none overscroll-contain transition-[transform,opacity] duration-200 motion-reduce:transition-none data-starting-style:opacity-0 data-ending-style:opacity-0",
  {
    variants: {
      side: {
        right:
          "ml-auto h-full w-80 max-w-[85vw] border-l rounded-l-2xl data-starting-style:translate-x-full data-ending-style:translate-x-full",
        left: "mr-auto h-full w-80 max-w-[85vw] border-r rounded-r-2xl data-starting-style:-translate-x-full data-ending-style:-translate-x-full",
        top: "mb-auto w-full border-b rounded-b-2xl data-starting-style:-translate-y-full data-ending-style:-translate-y-full",
        bottom:
          "mt-auto w-full border-t rounded-t-2xl data-starting-style:translate-y-full data-ending-style:translate-y-full",
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
);

export type SheetSide = NonNullable<VariantProps<typeof sheetPopupVariants>["side"]>;

export const sheetPopupClass = (side: SheetSide = "right", className?: string): string =>
  cn(sheetPopupVariants({ side }), className);
