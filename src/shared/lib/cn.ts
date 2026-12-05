import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Merges conditional class names with Tailwind v4 conflict resolution.
 */
export function cn(...inputs: ReadonlyArray<ClassValue>): string {
  return twMerge(clsx(inputs));
}

/**
 * Resets user-agent top-layer `[popover]` box defaults on every anchored overlay
 * (`Menu`, `Select`, `Popover`, `Tooltip`, `Combobox`, `DatePicker`, `ToastProvider`).
 */
export const POPOVER_RESET = "m-0 border-0 bg-transparent p-0 overflow-visible";
