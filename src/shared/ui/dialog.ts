import * as KitDialog from "@effect/ui-kit/Dialog";
import { cn, POPOVER_RESET } from "#shared/lib/cn";

export const Dialog = KitDialog.Dialog;
export const DialogTrigger = KitDialog.DialogTrigger;
export const DialogProps = KitDialog.DialogProps;
export const DialogEvents = KitDialog.DialogEvents;
export type DialogInteraction = KitDialog.DialogInteraction;
export type DialogDismissReason = KitDialog.DialogDismissReason;

export function dialogPortalClass(className?: string): string {
  return cn(POPOVER_RESET, "fixed inset-0", className);
}

export function dialogBackdropClass(className?: string): string {
  return cn(
    "fixed inset-0 bg-inverse-surface/45 backdrop-blur-xs",
    "transition-[opacity] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-ending-style:opacity-0",
    className,
  );
}

export function dialogViewportClass(className?: string): string {
  return cn("fixed inset-0 flex items-center justify-center p-4 overflow-y-auto", className);
}

export function dialogPopupClass(className?: string): string {
  return cn(
    "relative w-full max-w-lg rounded-2xl border border-outline-variant/50 bg-card p-6 text-card-foreground shadow-tactile outline-none overscroll-contain space-y-4",
    "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
    className,
  );
}

export function dialogTitleClass(className?: string): string {
  return cn("text-headline-sm font-display text-foreground text-balance", className);
}

export function dialogDescriptionClass(className?: string): string {
  return cn("text-body-sm text-on-surface-variant text-pretty leading-relaxed", className);
}

export function dialogFooterClass(className?: string): string {
  return cn("flex flex-wrap items-center justify-end gap-2.5 pt-2", className);
}
