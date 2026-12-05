import * as KitToggleGroup from "@effect/ui-kit/ToggleGroup";
import { cn } from "#shared/lib/cn";

export const ToggleGroup = KitToggleGroup.ToggleGroup;
export const makeToggleGroup = KitToggleGroup.makeToggleGroup;
export const ToggleGroupProps = KitToggleGroup.ToggleGroupProps;
export const ToggleGroupEvents = KitToggleGroup.ToggleGroupEvents;
export type ToggleGroupItem<V extends string = string> = KitToggleGroup.ToggleGroupItem<V>;

export function toggleGroupRootClass(className?: string): string {
  return cn(
    "inline-flex items-center gap-1 rounded-2xl border border-outline-variant/50 bg-surface-container p-1",
    "data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch",
    "data-disabled:opacity-50",
    className,
  );
}

export function toggleGroupItemClass(className?: string): string {
  return cn(
    "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-on-surface-variant select-none",
    "transition-[background-color,color,box-shadow] duration-150 motion-reduce:transition-none",
    "hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
    "data-pressed:bg-surface-container-lowest data-pressed:text-foreground data-pressed:shadow-xs",
    "data-disabled:pointer-events-none data-disabled:opacity-50",
    className,
  );
}
