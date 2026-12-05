import * as KitMenu from "@effect/ui-kit/Menu";
import { cn, POPOVER_RESET } from "#shared/lib/cn";

export const Menu = KitMenu.Menu;
export const MenuEvents = KitMenu.MenuEvents;
export const MenuTrigger = KitMenu.MenuTrigger;
export type MenuItem = KitMenu.MenuItem;
export type MenuProps = KitMenu.MenuProps;

export const menuPositionerClass = (className?: string): string => cn(POPOVER_RESET, className);

export const menuPopupClass = (className?: string): string =>
  cn(
    "min-w-56 rounded-2xl border border-outline-variant/60 bg-popover p-1.5 text-popover-foreground shadow-tactile outline-none",
    "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
    className,
  );

export const menuGroupLabelClass = (className?: string): string =>
  cn("px-2.5 py-1.5 text-label-sm uppercase text-on-surface-variant", className);

export const menuItemClass = (className?: string): string =>
  cn(
    "relative flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-popover-foreground outline-none select-none",
    "transition-[background-color,color] duration-100 motion-reduce:transition-none",
    "data-highlighted:bg-surface-container data-highlighted:text-on-surface",
    "data-checked:bg-secondary-container/70 data-checked:text-on-secondary-container data-checked:font-semibold",
    "data-disabled:pointer-events-none data-disabled:opacity-50",
    className,
  );

export const menuSeparatorClass = (className?: string): string =>
  cn("my-1.5 h-px bg-outline-variant/50", className);
