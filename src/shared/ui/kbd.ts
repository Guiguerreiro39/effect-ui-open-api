import type * as Html from "@effect/ui/html/Html";
import { cn } from "#shared/lib/cn";

export function kbdClass(className?: string): string {
  return cn(
    "inline-flex min-h-6 min-w-6 items-center justify-center gap-1 rounded-md border border-outline-variant/70 bg-surface-container px-1.5 py-0.5 font-mono text-label-md text-on-surface shadow-2xs select-none",
    className,
  );
}

export interface KbdOptions {
  readonly className?: string | undefined;
}

export function Kbd<Msg>(h: Html.H<Msg>, options: KbdOptions = {}) {
  return h.kbd.attr("translate", "no").class(kbdClass(options.className));
}
