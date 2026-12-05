import * as KitAlertDialog from "@effect/ui-kit/AlertDialog";
import { cn, POPOVER_RESET } from "#shared/lib/cn";

export const AlertDialog = KitAlertDialog.AlertDialog;
export const AlertDialogProps = KitAlertDialog.AlertDialogProps;
export type AlertDialogParts = KitAlertDialog.AlertDialogParts;

export function alertDialogPortalClass(className?: string): string {
  return cn(POPOVER_RESET, "fixed inset-0", className);
}

export function alertDialogBackdropClass(className?: string): string {
  return cn(
    "fixed inset-0 bg-inverse-surface/45 backdrop-blur-xs",
    "transition-[opacity] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-ending-style:opacity-0",
    className,
  );
}

export function alertDialogViewportClass(className?: string): string {
  return cn("fixed inset-0 flex items-center justify-center p-4 overflow-y-auto", className);
}

export function alertDialogPopupClass(className?: string): string {
  return cn(
    "relative w-full max-w-md rounded-2xl border border-outline-variant/50 bg-card p-6 text-card-foreground shadow-tactile outline-none overscroll-contain space-y-4",
    "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
    className,
  );
}

export function alertDialogTitleClass(className?: string): string {
  return cn("text-headline-sm text-foreground font-display text-balance", className);
}

export function alertDialogDescriptionClass(className?: string): string {
  return cn("text-body-sm text-on-surface-variant text-pretty leading-relaxed", className);
}

export function alertDialogFooterClass(className?: string): string {
  return cn("flex flex-wrap items-center justify-end gap-2.5 pt-2", className);
}
