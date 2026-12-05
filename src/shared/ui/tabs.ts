import * as KitTabs from "@effect/ui-kit/Tabs";
import { cn } from "#shared/lib/cn";

export const Tabs = KitTabs.Tabs;
export const makeTabs = KitTabs.makeTabs;
export const TabsEvents = KitTabs.TabsEvents;
export type TabsProps<V extends string = string> = KitTabs.TabsProps<V>;
export type TabsTab<V extends string = string> = KitTabs.TabsTab<V>;

export function tabsListClass(className?: string): string {
  return cn(
    "relative inline-grid w-full grid-cols-2 items-center gap-1 rounded-2xl bg-surface-container p-1 text-on-surface-variant",
    className,
  );
}

export function tabsTriggerClass(className?: string): string {
  return cn(
    "relative inline-flex cursor-pointer items-center justify-center rounded-xl px-3 py-2 text-sm font-semibold select-none",
    "transition-[background-color,color,box-shadow] duration-150 motion-reduce:transition-none",
    "hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
    "data-active:bg-surface-container-lowest data-active:text-foreground data-active:shadow-xs",
    "data-disabled:pointer-events-none data-disabled:opacity-50",
    className,
  );
}

export function tabsPanelClass(className?: string): string {
  return cn("pt-5 outline-none focus-visible:ring-3 focus-visible:ring-ring/35", className);
}
