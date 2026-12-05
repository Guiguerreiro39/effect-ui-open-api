import * as KitSwitch from "@effect/ui-kit/Switch";
import { cn } from "#shared/lib/cn";

export const Switch = KitSwitch.Switch;
export type SwitchProps = KitSwitch.SwitchProps;

export function switchRootClass(className?: string): string {
  return cn(
    "peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent p-0.5",
    "transition-[background-color,box-shadow] duration-150 motion-reduce:transition-none",
    "data-checked:bg-primary data-unchecked:bg-surface-container-highest",
    "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
    "disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50",
    className,
  );
}

export function switchThumbClass(className?: string): string {
  return cn(
    "pointer-events-none block size-4 rounded-full bg-surface-container-lowest shadow-xs",
    "transition-transform duration-150 motion-reduce:transition-none",
    "data-checked:translate-x-5 data-unchecked:translate-x-0",
    className,
  );
}
