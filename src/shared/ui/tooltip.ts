import * as KitTooltip from "@effect/ui-kit/Tooltip";
import { cn, POPOVER_RESET } from "#shared/lib/cn";

export const TooltipProvider = KitTooltip.TooltipProvider;
export const Tooltip = KitTooltip.Tooltip;
export const TooltipEvents = KitTooltip.TooltipEvents;
export type TooltipProps = KitTooltip.TooltipProps;

export const tooltipPositionerClass = (className?: string): string => cn(POPOVER_RESET, className);

export const tooltipPopupClass = (className?: string): string =>
  cn(
    "rounded-xl bg-inverse-surface px-3 py-1.5 text-xs font-medium text-inverse-on-surface shadow-md",
    "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
    className,
  );
