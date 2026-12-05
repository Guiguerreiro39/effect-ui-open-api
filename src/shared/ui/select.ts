import * as KitSelect from "@effect/ui-kit/Select";
import { cn, POPOVER_RESET } from "#shared/lib/cn";

export const Select = KitSelect.Select;
export const makeSelect = KitSelect.makeSelect;
export const SelectEvents = KitSelect.SelectEvents;
export type SelectItem<V extends string = string> = KitSelect.SelectItem<V>;
export type SelectProps<V extends string = string> = KitSelect.SelectProps<V>;

export function selectTriggerClass(className?: string): string {
  return cn(
    "flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-input bg-surface-container-lowest px-3.5 py-2 text-sm text-foreground shadow-(--inset-shadow-input)",
    "transition-[border-color,box-shadow,background-color] duration-150 motion-reduce:transition-none",
    "focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
    "data-invalid:border-destructive data-invalid:focus-visible:border-destructive data-invalid:focus-visible:ring-destructive/25",
    "data-placeholder:text-on-surface-variant/75",
    "disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50",
    className,
  );
}

export function selectPositionerClass(className?: string): string {
  return cn(POPOVER_RESET, className);
}

export function selectPopupClass(className?: string): string {
  return cn(
    "min-w-(--anchor-width) max-h-(--available-height) overflow-y-auto overscroll-contain rounded-2xl border border-outline-variant/60 bg-popover p-1.5 text-popover-foreground shadow-tactile outline-none",
    "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
    className,
  );
}

export function selectItemClass(className?: string): string {
  return cn(
    "relative flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-sm text-popover-foreground outline-none select-none",
    "transition-[background-color,color] duration-100 motion-reduce:transition-none",
    "data-highlighted:bg-surface-container data-highlighted:text-on-surface",
    "data-selected:bg-secondary-container/70 data-selected:text-on-secondary-container data-selected:font-semibold",
    "data-disabled:pointer-events-none data-disabled:opacity-50",
    className,
  );
}
