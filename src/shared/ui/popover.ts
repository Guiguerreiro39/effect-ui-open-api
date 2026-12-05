import * as KitPopover from "@effect/ui-kit/Popover";
import { cn, POPOVER_RESET } from "#shared/lib/cn";

export const Popover = KitPopover.Popover;
export const PopoverTrigger = KitPopover.PopoverTrigger;
export const PopoverProps = KitPopover.PopoverProps;
export const PopoverEvents = KitPopover.PopoverEvents;
export type PopoverSide = KitPopover.PopoverSide;
export type PopoverAlign = KitPopover.PopoverAlign;

export function popoverPortalClass(className?: string): string {
  return cn(POPOVER_RESET, className);
}

export function popoverPositionerClass(className?: string): string {
  return cn(POPOVER_RESET, className);
}

export function popoverPopupClass(className?: string): string {
  return cn(
    "w-72 max-w-[90vw] rounded-2xl border border-outline-variant/60 bg-popover p-4 text-popover-foreground shadow-tactile outline-none overscroll-contain space-y-2.5",
    "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
    className,
  );
}

export function popoverTitleClass(className?: string): string {
  return cn("text-sm font-semibold text-foreground text-balance", className);
}

export function popoverDescriptionClass(className?: string): string {
  return cn("text-body-sm text-on-surface-variant text-pretty leading-relaxed", className);
}

export function popoverArrowClass(className?: string): string {
  return cn("size-2.5 rotate-45 border-l border-t border-outline-variant/60 bg-popover", className);
}
