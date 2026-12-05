import * as KitCheckbox from "@effect/ui-kit/Checkbox";
import { cn } from "#shared/lib/cn";

export const Checkbox = KitCheckbox.Checkbox;
export const CheckboxEvents = KitCheckbox.CheckboxEvents;
export type CheckboxProps = KitCheckbox.CheckboxProps;

export function checkboxRootClass(className?: string): string {
  return cn(
    "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-lg border-2 border-outline bg-surface-container-lowest text-foreground",
    "transition-[background-color,border-color,color,box-shadow] duration-150 motion-reduce:transition-none",
    "data-checked:border-secondary data-checked:bg-secondary data-checked:text-secondary-foreground",
    "data-indeterminate:border-secondary data-indeterminate:bg-secondary data-indeterminate:text-secondary-foreground",
    "data-invalid:border-destructive",
    "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
    "disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50",
    className,
  );
}

export function checkboxIndicatorClass(className?: string): string {
  return cn("inline-flex items-center justify-center data-unchecked:hidden", className);
}
