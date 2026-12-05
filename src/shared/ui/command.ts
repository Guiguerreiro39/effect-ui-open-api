import * as HtmlSubscription from "@effect/ui/html/HtmlSubscription";
import * as KitCombobox from "@effect/ui-kit/Combobox";
import { cn, POPOVER_RESET } from "#shared/lib/cn";
import {
  Dialog,
  DialogEvents,
  dialogBackdropClass,
  dialogPortalClass,
  dialogViewportClass,
} from "#shared/ui/dialog";

export const CommandDialog = Dialog;
export const CommandDialogEvents = DialogEvents;
export const CommandCombobox = KitCombobox.Combobox;
export const makeCommandCombobox = KitCombobox.makeCombobox;
export const makeCommandFilter = KitCombobox.makeComboboxFilter;
export const CommandComboboxEvents = KitCombobox.ComboboxEvents;
export type CommandComboboxItem<V extends string = string> = KitCombobox.ComboboxItem<V>;
export type CommandComboboxProps<V extends string = string> = KitCombobox.ComboboxProps<V>;

/**
 * Document-level `Cmd+K` / `Ctrl+K` shortcut subscription (`ADR-0005`).
 * Matches even while typing (`whileTyping: true`) and inside modals (`whileModal: true`)
 * so pressing `Cmd+K` reliably toggles the command palette.
 */
export function commandShortcutSubscription<Msg>(message: Msg) {
  return HtmlSubscription.shortcuts([
    {
      key: "k",
      mod: true,
      whileTyping: true,
      whileModal: true,
      message,
    },
  ]);
}

export function commandPortalClass(className?: string): string {
  return cn(POPOVER_RESET, dialogPortalClass(className));
}

export function commandPositionerClass(className?: string): string {
  return cn(POPOVER_RESET, className);
}

export function commandBackdropClass(className?: string): string {
  return dialogBackdropClass(className);
}

export function commandViewportClass(className?: string): string {
  return dialogViewportClass(cn("items-start pt-[12vh]", className));
}

export function commandDialogClass(className?: string): string {
  return cn(
    "relative w-full max-w-xl overflow-hidden rounded-2xl border border-outline-variant/60 bg-popover text-popover-foreground shadow-tactile outline-none overscroll-contain",
    "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
    className,
  );
}

export function commandInputWrapperClass(className?: string): string {
  return cn(
    "flex items-center gap-2.5 border-b border-outline-variant/40 bg-surface-container-lowest px-4 py-3",
    className,
  );
}

export function commandInputClass(className?: string): string {
  return cn(
    "w-full bg-transparent text-sm text-foreground placeholder:text-on-surface-variant/75 focus-visible:outline-none",
    className,
  );
}

export function commandListClass(className?: string): string {
  return cn("max-h-80 overflow-y-auto overscroll-contain p-2 space-y-2", className);
}

export function commandGroupLabelClass(className?: string): string {
  return cn("px-2.5 py-1 text-label-sm uppercase text-on-surface-variant", className);
}

export function commandItemClass(className?: string): string {
  return cn(
    "relative flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-sm text-popover-foreground outline-none select-none",
    "transition-[background-color,color] duration-100 motion-reduce:transition-none",
    "data-highlighted:bg-surface-container data-highlighted:text-on-surface",
    "data-selected:bg-secondary-container/70 data-selected:text-on-secondary-container data-selected:font-semibold",
    "data-disabled:pointer-events-none data-disabled:opacity-50",
    className,
  );
}

export function commandEmptyClass(className?: string): string {
  return cn("py-8 text-center text-body-sm text-on-surface-variant", className);
}

export function commandFooterClass(className?: string): string {
  return cn(
    "flex items-center justify-between gap-3 border-t border-outline-variant/40 bg-surface-container-low px-4 py-2.5 text-xs text-on-surface-variant",
    className,
  );
}
